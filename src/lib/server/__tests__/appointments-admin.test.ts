import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { doctors } from "@/data/doctors";
import { applyAdminDelete, applyAdminPatch, getAdminStateSnapshot } from "@/lib/server/admin-service";
import { readAllCollections, readCollection, toPublicUser } from "@/lib/server/db";
import { createAppointmentForUser, updateAppointmentStatusForUser } from "@/lib/server/services";

describe("kalıcı depo, randevu CRUD ve admin işlemleri", () => {
  let tempDir: string;
  const prevDir = process.env.DENTRACO_DATA_DIR;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "dentraco-db-test-"));
    process.env.DENTRACO_DATA_DIR = tempDir;
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
    if (prevDir === undefined) delete process.env.DENTRACO_DATA_DIR;
    else process.env.DENTRACO_DATA_DIR = prevDir;
  });

  it("ilk açılışta tüm koleksiyonları seed verisinden başlatıp diske atomik yazar", async () => {
    const all = await readAllCollections();
    expect(all.hospitals).toHaveLength(8);
    expect(all.doctors).toHaveLength(40);
    expect(all.appointments).toEqual([]);

    for (const file of ["users.json", "doctors.json", "hospitals.json", "reviews.json", "articles.json", "appointments.json"]) {
      expect(existsSync(path.join(tempDir, file))).toBe(true);
    }
  });

  it("kullanıcı randevu oluşturur, çakışmayı/geçersiz veriyi reddeder ve admin onaylar", async () => {
    const users = await readCollection("users");
    const demoUser = toPublicUser(users.find((u) => u.id === "u-demo")!);
    const adminUser = users.find((u) => u.id === "admin")!;
    const doctor = doctors[0];

    // Geçmiş tarih reddedilir
    const past = await createAppointmentForUser(demoUser, {
      doctorId: doctor.id,
      date: "2020-01-01",
      time: "10:30",
      complaint: "Kontrol muayenesi",
    });
    expect(past).toMatchObject({ ok: false, status: 400 });

    // Geçersiz FDI reddedilir
    const badTooth = await createAppointmentForUser(demoUser, {
      doctorId: doctor.id,
      date: "2027-05-15",
      time: "10:30",
      complaint: "Ağrı şikayeti",
      toothFdi: 99,
    });
    expect(badTooth).toMatchObject({ ok: false, status: 400 });

    // Geçerli talep oluşturulur
    const created = await createAppointmentForUser(demoUser, {
      doctorId: doctor.id,
      date: "2027-05-15",
      time: "10:30",
      complaint: "Sağ üst azı dişimde ağrı",
      toothFdi: 16,
      note: "Sabah saatleri uygun",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.appointment.status).toBe("pending");
    expect(created.appointment.hospitalId).toBe(doctor.hospitalId);

    // Aynı tarih ve saat için mükerrer randevu 409 döner
    const dup = await createAppointmentForUser(demoUser, {
      doctorId: doctor.id,
      date: "2027-05-15",
      time: "10:30",
      complaint: "Tekrar talep",
    });
    expect(dup).toMatchObject({ ok: false, status: 409 });

    // Normal kullanıcı kendi randevusunu onaylayamaz (403)
    const userConfirm = await updateAppointmentStatusForUser(demoUser, {
      id: created.appointment.id,
      status: "confirmed",
    });
    expect(userConfirm).toMatchObject({ ok: false, status: 403 });

    // Admin onaylar ve not ekler
    const adminConfirm = await updateAppointmentStatusForUser(toPublicUser(adminUser), {
      id: created.appointment.id,
      status: "confirmed",
      adminNote: "10:30 için onaylandı",
    });
    expect(adminConfirm.ok).toBe(true);
    if (!adminConfirm.ok) return;
    expect(adminConfirm.appointment.status).toBe("confirmed");
    expect(adminConfirm.appointment.adminNote).toBe("10:30 için onaylandı");

    // Normal kullanıcı kendi randevusunu iptal edebilir
    const userCancel = await updateAppointmentStatusForUser(demoUser, {
      id: created.appointment.id,
      status: "cancelled",
    });
    expect(userCancel.ok).toBe(true);
    if (userCancel.ok) {
      expect(userCancel.appointment.status).toBe("cancelled");
    }

    // Kalıcılık kontrolü
    const persisted = await readCollection("appointments");
    expect(persisted).toHaveLength(1);
    expect(persisted[0].status).toBe("cancelled");
  });

  it("admin state CRUD ve resetDemo işlemlerini kalıcı olarak uygular", async () => {
    const users = await readCollection("users");
    const adminUser = users.find((u) => u.id === "admin")!;
    const before = await getAdminStateSnapshot();
    const targetReview = before.reviews[0];

    const moderated = await applyAdminPatch(adminUser, {
      action: "moderateReview",
      id: targetReview.id,
      status: "rejected",
      reason: "Test ret nedeni",
    });
    expect(moderated.ok).toBe(true);
    if (moderated.ok) {
      expect(moderated.state.reviews.find((r) => r.id === targetReview.id)?.status).toBe("rejected");
    }

    const deleted = await applyAdminDelete(adminUser, { kind: "review", id: targetReview.id });
    expect(deleted.ok).toBe(true);
    if (deleted.ok) {
      expect(deleted.state.reviews.some((r) => r.id === targetReview.id)).toBe(false);
    }

    const reset = await applyAdminPatch(adminUser, { action: "resetDemo" });
    expect(reset.ok).toBe(true);
    if (reset.ok) {
      expect(reset.state.reviews.some((r) => r.id === targetReview.id)).toBe(true);
    }
  });
});
