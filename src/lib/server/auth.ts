import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { Role, User } from "@/lib/types";
import { readCollection } from "./db";

export const SESSION_COOKIE_NAME = "dentraco_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 gün

interface SessionPayload {
  sub: string;
  role: Role;
  iat: number;
  exp: number;
}

const globalForAuth = globalThis as typeof globalThis & {
  __dentracoSessionSecret?: string;
  __dentracoSessionSecretWarned?: boolean;
};

export function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) return envSecret;

  if (!globalForAuth.__dentracoSessionSecret) {
    globalForAuth.__dentracoSessionSecret = randomBytes(32).toString("hex");
  }
  if (process.env.NODE_ENV === "production" && !globalForAuth.__dentracoSessionSecretWarned) {
    globalForAuth.__dentracoSessionSecretWarned = true;
    console.warn("[dentraco/auth] SESSION_SECRET tanımlı değil; süreç içi geçici anahtar kullanılıyor. Üretimde kalıcı SESSION_SECRET ayarlayın.");
  }
  return globalForAuth.__dentracoSessionSecret;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash?: string): { valid: boolean; needsMigration: boolean } {
  if (!storedHash) return { valid: false, needsMigration: false };

  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return { valid: false, needsMigration: false };
    const [, salt, hashHex] = parts;
    if (!salt || !hashHex || !/^[0-9a-f]+$/i.test(hashHex)) return { valid: false, needsMigration: false };
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(password, salt, expected.length);
    if (expected.length !== actual.length) return { valid: false, needsMigration: false };
    return { valid: timingSafeEqual(expected, actual), needsMigration: false };
  }

  // Seed / legacy SHA-256("dentraco:<password>") formatı için güvenli doğrulama ve migrasyon işareti
  if (/^[0-9a-f]{64}$/i.test(storedHash)) {
    const expected = Buffer.from(storedHash, "hex");
    const actual = createHash("sha256").update(`dentraco:${password}`).digest();
    const valid = expected.length === actual.length && timingSafeEqual(expected, actual);
    return { valid, needsMigration: valid };
  }

  return { valid: false, needsMigration: false };
}

export function signSessionToken(user: Pick<User, "id" | "role">): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + SESSION_TTL_SECONDS;
  const payload: SessionPayload = { sub: user.id, role: user.role, iat, exp };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", getSessionSecret()).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const encodedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !encodedSig || encodedSig.includes(".")) return null;

  const expectedSig = createHmac("sha256", getSessionSecret()).update(encodedPayload).digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(encodedSig, "base64url");
  } catch {
    return null;
  }
  if (providedSig.length !== expectedSig.length || !timingSafeEqual(providedSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (!parsed.sub || (parsed.role !== "user" && parsed.role !== "admin") || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

function readCookieFromHeader(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return undefined;
}

export async function readSessionToken(req?: Request): Promise<string | undefined> {
  if (req) {
    return readCookieFromHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  }
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}

export async function getSessionUser(req?: Request): Promise<{ user: User | null; suspended: boolean }> {
  const token = await readSessionToken(req);
  const payload = verifySessionToken(token);
  if (!payload) return { user: null, suspended: false };

  const users = await readCollection("users");
  const found = users.find((u) => u.id === payload.sub);
  if (!found) return { user: null, suspended: false };
  if (found.suspended) return { user: null, suspended: true };
  return { user: found, suspended: false };
}

export type AuthCheckResult =
  | { ok: true; user: User }
  | { ok: false; status: 401 | 403; error: string };

export async function requireAuth(req?: Request): Promise<AuthCheckResult> {
  const { user, suspended } = await getSessionUser(req);
  if (suspended) {
    return { ok: false, status: 403, error: "Hesabınız yönetici tarafından askıya alınmış." };
  }
  if (!user) {
    return { ok: false, status: 401, error: "Bu işlem için giriş yapmanız gerekiyor." };
  }
  return { ok: true, user };
}

export async function requireAdmin(req?: Request): Promise<AuthCheckResult> {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth;
  if (auth.user.role !== "admin") {
    return { ok: false, status: 403, error: "Bu işlem için yönetici yetkisi gerekiyor." };
  }
  return auth;
}

export function authErrorResponse(result: Extract<AuthCheckResult, { ok: false }>) {
  return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
}

export function setSessionCookie(response: NextResponse, user: Pick<User, "id" | "role">): NextResponse {
  const token = signSessionToken(user);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
  return response;
}
