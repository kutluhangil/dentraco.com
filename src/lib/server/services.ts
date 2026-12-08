import { z } from "zod";
import { permanentTeeth, primaryTeeth } from "@/data/teeth";
import { hasBlockingFlags, moderate } from "@/lib/moderation";
import type { Appointment, AppointmentStatus, ModerationFlag, PublicUser, Review, TreatmentId, User } from "@/lib/types";
import { hashPassword, verifyPassword } from "./auth";
import { appendActivity, mutateCollection, readCollection, toPublicUser } from "./db";

const validFdiSet = new Set<number>([...permanentTeeth, ...primaryTeeth].map((t) => t.fdi));

export const loginInputSchema = z.object({
  email: z.string().trim().email("Geçerli bir e-posta adresi girin."),
  password: z.string().min(1, "Şifrenizi girin."),
});

export const registerInputSchema = z.object({
  name: z.string().trim().min(3, "Adınızı ve soyadınızı yazın.").max(60, "Ad en fazla 60 karakter olabilir."),
  email: z.string().trim().email("Geçerli bir e-posta adresi girin."),
  password: z
    .string()
    .min(8, "Şifre en az 8 karakter olmalı.")
    .regex(/[0-9]/, "Şifre en az bir rakam içermeli.")
    .regex(/[A-ZÇĞİÖŞÜ]/, "Şifre en az bir büyük harf içermeli."),
});

export const createReviewInputSchema = z.object({
  targetType: z.enum(["doctor", "hospital"]),
  targetId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().min(4, "Başlık en az 4 karakter olmalı.").max(80, "Başlık en fazla 80 karakter olabilir."),
  body: z.string().trim().min(30, "Yorum en az 30 karakter olmalı.").max(1000, "Yorum en fazla 1000 karakter olabilir."),
  treatment: z.string().trim().optional(),
  visitDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, "Ziyaret ayı YYYY-AA biçiminde olmalıdır.")
    .optional(),
});

export const createAppointmentInputSchema = z.object({
  doctorId: z.string().trim().min(1, "Hekim seçimi zorunludur."),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Geçerli bir tarih seçin (YYYY-AA-GG)."),
  time: z.string().trim().regex(/^\d{2}:\d{2}$/, "Geçerli bir saat seçin (SS:DD)."),
  complaint: z.string().trim().min(5, "Şikayet veya işlem talebini en az 5 karakter yazın.").max(300, "Şikayet en fazla 300 karakter olabilir."),
  toothFdi: z.number().int().optional(),
  note: z.string().trim().max(500, "Not en fazla 500 karakter olabilir.").optional(),
});

export const updateAppointmentInputSchema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(["pending", "confirmed", "cancelled"]),
  adminNote: z.string().trim().max(300).optional(),
});

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function maskAuthorName(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p : `${p[0]}.`))
    .join(" ");
}

function todayIstanbul(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
    new Date(),
  );
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export async function loginWithPassword(
  emailRaw: string,
  password: string,
): Promise<{ ok: true; user: User } | { ok: false; status: number; error: string }> {
  const email = emailRaw.trim().toLocaleLowerCase("tr-TR");
  const users = await readCollection("users");
  const found = users.find((u) => u.email.toLocaleLowerCase("tr-TR") === email);
  if (!found) {
    return { ok: false, status: 401, error: "E-posta adresi ya da şifre hatalı." };
  }

  const check = verifyPassword(password, found.passwordHash);
  if (!check.valid) {
    return { ok: false, status: 401, error: "E-posta adresi ya da şifre hatalı." };
  }
  if (found.suspended) {
    return { ok: false, status: 403, error: "Bu hesap yönetici tarafından askıya alınmış." };
  }

  if (check.needsMigration) {
    const upgradedHash = hashPassword(password);
    const updated = await mutateCollection("users", (list) => {
      let target = found;
      const next = list.map((u) => {
        if (u.id !== found.id) return u;
        target = { ...u, passwordHash: upgradedHash };
        return target;
      });
      return { next, result: target };
    });
    return { ok: true, user: updated };
  }

  return { ok: true, user: found };
}

export async function registerNewUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: true; user: User } | { ok: false; status: number; error: string }> {
  const normalizedEmail = input.email.trim().toLocaleLowerCase("tr-TR");
  const passwordHash = hashPassword(input.password);

  type RegisterResult = { ok: true; user: User } | { ok: false; status: number; error: string };
  return mutateCollection<"users", RegisterResult>("users", (list) => {
    if (list.some((u) => u.email.toLocaleLowerCase("tr-TR") === normalizedEmail)) {
      return {
        next: list,
        result: {
          ok: false as const,
          status: 409,
          error: "Bu e-posta adresiyle kayıtlı bir hesap var. Giriş yapmayı deneyin.",
        },
      };
    }

    const user: User = {
      id: uid("u"),
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: "user",
      createdAt: new Date().toISOString(),
      suspended: false,
    };

    return {
      next: [...list, user],
      result: { ok: true as const, user },
    };
  });
}

export async function createReviewForUser(
  user: PublicUser,
  rawInput: z.infer<typeof createReviewInputSchema>,
): Promise<{ ok: true; review: Review } | { ok: false; status: number; error: string; flags?: ModerationFlag[] }> {
  if (user.suspended) {
    return { ok: false, status: 403, error: "Hesabınız askıya alındığı için yorum yapamazsınız." };
  }

  if (rawInput.targetType === "doctor") {
    const doctors = await readCollection("doctors");
    if (!doctors.some((d) => d.id === rawInput.targetId)) {
      return { ok: false, status: 404, error: "Hekim bulunamadı." };
    }
  } else {
    const hospitals = await readCollection("hospitals");
    if (!hospitals.some((h) => h.id === rawInput.targetId)) {
      return { ok: false, status: 404, error: "Hastane bulunamadı." };
    }
  }

  type ReviewCreateResult = { ok: true; review: Review } | { ok: false; status: number; error: string; flags?: ModerationFlag[] };
  return mutateCollection<"reviews", ReviewCreateResult>("reviews", (list) => {
    const existing = list.find(
      (r) => r.userId === user.id && r.targetType === rawInput.targetType && r.targetId === rawInput.targetId,
    );
    if (existing) {
      return {
        next: list,
        result: {
          ok: false as const,
          status: 409,
          error: "Bu profil için zaten bir yorumunuz var. Profil sayfanızdan takip edebilirsiniz.",
        },
      };
    }

    const previousBodies = list.filter((r) => r.userId === user.id).map((r) => r.body);
    const title = rawInput.title.trim();
    const body = rawInput.body.trim();
    const flags = moderate(`${title}\n${body}`, previousBodies);
    if (hasBlockingFlags(flags)) {
      return {
        next: list,
        result: {
          ok: false as const,
          status: 400,
          error: "Yorumunuz kişisel veri içeriyor. Lütfen telefon, e-posta, kimlik ya da IBAN bilgisini kaldırın.",
          flags,
        },
      };
    }

    const review: Review = {
      id: uid("r"),
      targetType: rawInput.targetType,
      targetId: rawInput.targetId,
      userId: user.id,
      authorName: maskAuthorName(user.name),
      rating: rawInput.rating,
      title,
      body,
      treatment: rawInput.treatment as TreatmentId | undefined,
      visitDate: rawInput.visitDate || undefined,
      createdAt: new Date().toISOString(),
      status: "pending",
      flags,
      isSample: false,
    };

    return {
      next: [review, ...list],
      result: { ok: true as const, review },
    };
  });
}

export async function createAppointmentForUser(
  user: PublicUser,
  rawInput: z.infer<typeof createAppointmentInputSchema>,
): Promise<{ ok: true; appointment: Appointment } | { ok: false; status: number; error: string }> {
  if (user.suspended) {
    return { ok: false, status: 403, error: "Hesabınız askıya alındığı için randevu talebi oluşturamazsınız." };
  }

  if (rawInput.date < todayIstanbul()) {
    return { ok: false, status: 400, error: "Geçmiş bir tarih için randevu talebi oluşturulamaz." };
  }

  if (rawInput.toothFdi !== undefined && !validFdiSet.has(rawInput.toothFdi)) {
    return { ok: false, status: 400, error: "Geçersiz FDI diş numarası." };
  }

  const doctors = await readCollection("doctors");
  const doctor = doctors.find((d) => d.id === rawInput.doctorId);
  if (!doctor) {
    return { ok: false, status: 404, error: "Seçilen hekim bulunamadı." };
  }

  type AppointmentResult = { ok: true; appointment: Appointment } | { ok: false; status: number; error: string };
  const created = await mutateCollection<"appointments", AppointmentResult>("appointments", (list) => {
    const duplicate = list.find(
      (a) =>
        a.userId === user.id &&
        a.doctorId === doctor.id &&
        a.date === rawInput.date &&
        a.time === rawInput.time &&
        a.status !== "cancelled",
    );
    if (duplicate) {
      return {
        next: list,
        result: {
          ok: false as const,
          status: 409,
          error: "Bu tarih ve saat için zaten aktif bir randevu talebiniz bulunuyor.",
        },
      };
    }

    const now = new Date().toISOString();
    const appointment: Appointment = {
      id: uid("apt"),
      userId: user.id,
      patientName: user.name,
      patientEmail: user.email,
      doctorId: doctor.id,
      hospitalId: doctor.hospitalId,
      date: rawInput.date,
      time: rawInput.time,
      complaint: rawInput.complaint.trim(),
      toothFdi: rawInput.toothFdi,
      note: rawInput.note?.trim() || undefined,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };

    return {
      next: [appointment, ...list],
      result: { ok: true as const, appointment },
    };
  });

  if (created.ok) {
    await appendActivity(user.name, `${doctor.title} ${doctor.firstName} ${doctor.lastName} için randevu talebi oluşturdu (${rawInput.date} ${rawInput.time})`);
  }

  return created;
}

export async function updateAppointmentStatusForUser(
  user: PublicUser,
  rawInput: { id: string; status: AppointmentStatus; adminNote?: string },
): Promise<{ ok: true; appointment: Appointment } | { ok: false; status: number; error: string }> {
  type AppointmentResult = { ok: true; appointment: Appointment } | { ok: false; status: number; error: string };
  const result = await mutateCollection<"appointments", AppointmentResult>("appointments", (list) => {
    const existing = list.find((a) => a.id === rawInput.id);
    if (!existing) {
      return {
        next: list,
        result: { ok: false as const, status: 404, error: "Randevu talebi bulunamadı." },
      };
    }

    if (user.role !== "admin") {
      if (existing.userId !== user.id) {
        return {
          next: list,
          result: { ok: false as const, status: 403, error: "Bu randevuyu güncelleme yetkiniz yok." },
        };
      }
      if (rawInput.status !== "cancelled") {
        return {
          next: list,
          result: { ok: false as const, status: 403, error: "Yalnızca kendi randevunuzu iptal edebilirsiniz." },
        };
      }
    }

    const updated: Appointment = {
      ...existing,
      status: rawInput.status,
      adminNote: user.role === "admin" ? (rawInput.adminNote?.trim() || existing.adminNote) : existing.adminNote,
      updatedAt: new Date().toISOString(),
    };

    return {
      next: list.map((a) => (a.id === existing.id ? updated : a)),
      result: { ok: true as const, appointment: updated },
    };
  });

  if (result.ok) {
    const label =
      rawInput.status === "confirmed" ? "onayladı" : rawInput.status === "cancelled" ? "iptal etti" : "beklemeye aldı";
    await appendActivity(user.name, `Randevu talebini (${result.appointment.date} ${result.appointment.time}) ${label}`);
  }

  return result;
}

export function publicUserFrom(user: User): PublicUser {
  return toPublicUser(user);
}
