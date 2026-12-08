import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { doctors } from "@/data/doctors";
import { readCollection, toPublicUser } from "@/lib/server/db";
import { createReviewForUser } from "@/lib/server/services";

describe("sunucu yorum moderasyonu", () => {
  let tempDir: string;
  const prevDir = process.env.DENTRACO_DATA_DIR;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "dentraco-reviews-test-"));
    process.env.DENTRACO_DATA_DIR = tempDir;
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
    if (prevDir === undefined) delete process.env.DENTRACO_DATA_DIR;
    else process.env.DENTRACO_DATA_DIR = prevDir;
  });

  it("kişisel veri (telefon/e-posta/TCKN/IBAN) içeren yorumu sunucu tarafında engeller", async () => {
    const users = await readCollection("users");
    const demoUser = toPublicUser(users.find((u) => u.id === "u-demo")!);

    const phoneAttempt = await createReviewForUser(demoUser, {
      targetType: "doctor",
      targetId: doctors[0].id,
      rating: 4,
      title: "İletişim bilgisi",
      body: "Detaylar için 0532 123 45 67 numarasından bana ulaşabilirsiniz.",
    });
    expect(phoneAttempt.ok).toBe(false);
    if (!phoneAttempt.ok) {
      expect(phoneAttempt.status).toBe(400);
      expect(phoneAttempt.flags?.some((f) => f.type === "kisisel_veri")).toBe(true);
    }

    const emailAttempt = await createReviewForUser(demoUser, {
      targetType: "doctor",
      targetId: doctors[0].id,
      rating: 4,
      title: "Mail adresi",
      body: "Sorularınız varsa hasta@ornekposta.com adresine yazabilirsiniz.",
    });
    expect(emailAttempt).toMatchObject({ ok: false, status: 400 });
  });

  it("temiz yorumu pending olarak kaydeder, yazar adını maskeler ve mükerrer yorumu engeller", async () => {
    const users = await readCollection("users");
    const demoUser = toPublicUser(users.find((u) => u.id === "u-demo")!);

    const created = await createReviewForUser(demoUser, {
      targetType: "doctor",
      targetId: doctors[1].id,
      rating: 5,
      title: "Çok ilgili hekim",
      body: "Kanal tedavisi sürecini her adımda açıklayarak çok rahat tamamladı.",
      treatment: "kanal",
      visitDate: "2026-09",
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.review.status).toBe("pending");
    expect(created.review.authorName).toBe("Demo K.");
    expect(created.review.flags).toEqual([]);

    const duplicate = await createReviewForUser(demoUser, {
      targetType: "doctor",
      targetId: doctors[1].id,
      rating: 4,
      title: "İkinci yorum",
      body: "Aynı doktora ikinci kez yorum yazmayı deniyorum ama engellenmeli.",
    });
    expect(duplicate).toMatchObject({ ok: false, status: 409 });
  });

  it("reklam/hakaret içeren yorumu flags ile işaretleyip kuyruğa alır", async () => {
    const users = await readCollection("users");
    const demoUser = toPublicUser(users.find((u) => u.id === "u-demo")!);

    const flagged = await createReviewForUser(demoUser, {
      targetType: "doctor",
      targetId: doctors[2].id,
      rating: 2,
      title: "Kampanya tanıtımı",
      body: "Çok kötü deneyimdi ayrıca www.ornek-klinik.com sitesinde indirim var.",
    });

    expect(flagged.ok).toBe(true);
    if (!flagged.ok) return;
    expect(flagged.review.status).toBe("pending");
    expect(flagged.review.flags.some((f) => f.type === "reklam")).toBe(true);
  });
});
