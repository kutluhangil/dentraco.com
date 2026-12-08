import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demoCredentials } from "@/data/users";
import {
  SESSION_COOKIE_NAME,
  getSessionUser,
  hashPassword,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "@/lib/server/auth";
import { mutateCollection, readCollection } from "@/lib/server/db";
import { loginWithPassword, registerNewUser } from "@/lib/server/services";

describe("sunucu auth (scrypt + HMAC-SHA256)", () => {
  let tempDir: string;
  const prevDir = process.env.DENTRACO_DATA_DIR;
  const prevSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "dentraco-auth-test-"));
    process.env.DENTRACO_DATA_DIR = tempDir;
    process.env.SESSION_SECRET = "test-session-secret-key-32-bytes-minimum";
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
    if (prevDir === undefined) delete process.env.DENTRACO_DATA_DIR;
    else process.env.DENTRACO_DATA_DIR = prevDir;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  });

  it("rastgele 16-byte tuz ile scrypt hash üretir ve timingSafeEqual ile doğrular", () => {
    const h1 = hashPassword("GizliSifre123!");
    const h2 = hashPassword("GizliSifre123!");

    expect(h1).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(h1).not.toBe(h2);

    expect(verifyPassword("GizliSifre123!", h1)).toEqual({ valid: true, needsMigration: false });
    expect(verifyPassword("YanlisSifre!", h1)).toEqual({ valid: false, needsMigration: false });
  });

  it("seed kullanıcıların ilk girişinde SHA-256 özetini doğrular ve scrypt'e migrate eder", async () => {
    const beforeUsers = await readCollection("users");
    const adminBefore = beforeUsers.find((u) => u.id === "admin");
    expect(adminBefore?.passwordHash).not.toMatch(/^scrypt\$/);

    const loginRes = await loginWithPassword(demoCredentials.admin.email, demoCredentials.admin.password);
    expect(loginRes.ok).toBe(true);

    const afterUsers = await readCollection("users");
    const adminAfter = afterUsers.find((u) => u.id === "admin");
    expect(adminAfter?.passwordHash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    // İkinci girişte artık migrasyon gerekmez
    expect(verifyPassword(demoCredentials.admin.password, adminAfter?.passwordHash)).toEqual({
      valid: true,
      needsMigration: false,
    });
  });

  it("imzalı oturum token'ını doğrular ve kurcalanmış token'ı reddeder", () => {
    const token = signSessionToken({ id: "u-demo", role: "user" });
    const payload = verifySessionToken(token);
    expect(payload?.sub).toBe("u-demo");
    expect(payload?.role).toBe("user");

    const tampered = `${token.slice(0, -2)}aa`;
    expect(verifySessionToken(tampered)).toBeNull();
    expect(verifySessionToken("gecersiz")).toBeNull();
  });

  it("Request çerezinden oturumu ve admin/askı kontrollerini uygular", async () => {
    const reg = await registerNewUser({ name: "Ayşe Yılmaz", email: "ayse@ornek.com", password: "Sifre2026!" });
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;

    const userToken = signSessionToken(reg.user);
    const userReq = new Request("http://localhost/api/test", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(userToken)}` },
    });

    const authUser = await requireAuth(userReq);
    expect(authUser.ok).toBe(true);

    const adminCheckForUser = await requireAdmin(userReq);
    expect(adminCheckForUser).toEqual({
      ok: false,
      status: 403,
      error: "Bu işlem için yönetici yetkisi gerekiyor.",
    });

    // Askıya alınan kullanıcı oturumu reddedilir
    await mutateCollection("users", (list) => ({
      next: list.map((u) => (u.id === reg.user.id ? { ...u, suspended: true } : u)),
      result: null,
    }));
    const suspendedSession = await getSessionUser(userReq);
    expect(suspendedSession).toEqual({ user: null, suspended: true });
    expect(await requireAuth(userReq)).toEqual({
      ok: false,
      status: 403,
      error: "Hesabınız yönetici tarafından askıya alınmış.",
    });
  });
});
