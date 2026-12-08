import { z } from "zod";
import { moderate } from "@/lib/moderation";
import type { Article, Doctor, Hospital, PublicUser, Review, Role, User } from "@/lib/types";
import { appendActivity, mutateCollection, readAllCollections, resetCollections, toPublicUser } from "./db";

export interface AdminStatePayload {
  users: PublicUser[];
  hospitals: Hospital[];
  doctors: Doctor[];
  reviews: Review[];
  articles: Article[];
  appointments: Awaited<ReturnType<typeof readAllCollections>>["appointments"];
  activity: Awaited<ReturnType<typeof readAllCollections>>["activity"];
}

export async function getAdminStateSnapshot(): Promise<AdminStatePayload> {
  const all = await readAllCollections();
  return {
    users: all.users.map(toPublicUser),
    hospitals: all.hospitals,
    doctors: all.doctors,
    reviews: all.reviews,
    articles: all.articles,
    appointments: all.appointments,
    activity: all.activity,
  };
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [item, ...list];
  const next = [...list];
  next[idx] = item;
  return next;
}

const hospitalSchema = z.object({
  id: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  name: z.string().trim().min(1),
  type: z.enum(["Diş Hastanesi", "Ağız ve Diş Sağlığı Merkezi", "Diş Polikliniği", "Diş Kliniği"]),
  city: z.string().trim().min(1),
  district: z.string().trim().min(1),
  neighborhood: z.string().default(""),
  address: z.string().trim().min(1),
  phone: z.string().default(""),
  email: z.string().default(""),
  website: z.string().default(""),
  coords: z.tuple([z.number(), z.number()]),
  founded: z.number(),
  chairs: z.number(),
  summary: z.string().default(""),
  about: z.array(z.string()),
  treatments: z.array(z.string()),
  amenities: z.array(z.string()),
  hours: z.array(z.object({ days: z.string(), hours: z.string() })),
  uniformColor: z.string().default("navy scrubs"),
  shade: z.string().default("#F3EAD7"),
  image: z.string().default(""),
  interiorImage: z.string().default(""),
});

const doctorSchema = z.object({
  id: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  title: z.enum(["Dt.", "Uzm. Dt.", "Dr. Dt.", "Dr. Öğr. Üyesi", "Doç. Dr.", "Prof. Dr."]),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  gender: z.enum(["kadın", "erkek"]),
  specialty: z.enum(["cerrahi", "radyoloji", "endodonti", "ortodonti", "pedodonti", "periodontoloji", "protetik", "restoratif", "genel"]),
  hospitalId: z.string().trim().min(1),
  birthYear: z.number(),
  graduationYear: z.number(),
  languages: z.array(z.string()),
  headline: z.string().default(""),
  about: z.array(z.string()),
  education: z.array(z.object({ degree: z.string(), institution: z.string(), start: z.number(), end: z.number(), note: z.string().optional() })),
  thesis: z.string().optional(),
  experience: z.array(z.object({ role: z.string(), place: z.string(), start: z.number(), end: z.number().nullable(), detail: z.string().optional() })),
  certificates: z.array(z.object({ name: z.string(), issuer: z.string(), year: z.number() })),
  memberships: z.array(z.string()),
  publications: z.array(z.string()),
  focus: z.array(z.string()),
  workingDays: z.array(z.string()),
  appearance: z.string().default(""),
  image: z.string().default(""),
});

const articleSchema = z.object({
  id: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  title: z.string().trim().min(1),
  summary: z.string().default(""),
  category: z.string().trim().min(1),
  reviewerId: z.string().trim().min(1),
  updatedAt: z.string().default(""),
  readingMinutes: z.number().default(1),
  cover: z.string().default(""),
  body: z.string().default(""),
  sources: z.array(z.object({ label: z.string(), url: z.string() })),
  published: z.boolean(),
});

export const adminPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("moderateReview"),
    id: z.string().trim().min(1),
    status: z.enum(["pending", "published", "rejected"]),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("editReview"),
    id: z.string().trim().min(1),
    patch: z.object({
      title: z.string().trim().min(1).max(120).optional(),
      body: z.string().trim().min(1).max(1500).optional(),
      rating: z.number().int().min(1).max(5).optional(),
    }),
  }),
  z.object({
    action: z.literal("upsertHospital"),
    hospital: hospitalSchema,
  }),
  z.object({
    action: z.literal("upsertDoctor"),
    doctor: doctorSchema,
  }),
  z.object({
    action: z.literal("upsertArticle"),
    article: articleSchema,
  }),
  z.object({
    action: z.literal("setUserRole"),
    id: z.string().trim().min(1),
    role: z.enum(["user", "admin"]),
  }),
  z.object({
    action: z.literal("setUserSuspended"),
    id: z.string().trim().min(1),
    suspended: z.boolean(),
  }),
  z.object({
    action: z.literal("resetDemo"),
  }),
]);

export const adminDeleteSchema = z.object({
  kind: z.enum(["review", "hospital", "doctor", "article"]),
  id: z.string().trim().min(1),
});

export async function applyAdminPatch(
  actor: User,
  payload: z.infer<typeof adminPatchSchema>,
): Promise<{ ok: true; state: AdminStatePayload } | { ok: false; status: number; error: string }> {
  switch (payload.action) {
    case "moderateReview": {
      const updated = await mutateCollection("reviews", (list) => {
        const target = list.find((r) => r.id === payload.id);
        if (!target) return { next: list, result: null };
        const next = list.map((r) =>
          r.id === payload.id
            ? {
                ...r,
                status: payload.status,
                rejectReason: payload.status === "rejected" ? payload.reason : undefined,
                moderatedBy: actor.name,
                moderatedAt: new Date().toISOString(),
              }
            : r,
        );
        return { next, result: target };
      });
      if (!updated) return { ok: false, status: 404, error: "Yorum bulunamadı." };
      const label =
        payload.status === "published" ? "onaylandı" : payload.status === "rejected" ? "reddedildi" : "beklemeye alındı";
      await appendActivity(actor.name, `“${updated.title}” ${label}`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "editReview": {
      const found = await mutateCollection("reviews", (list) => {
        const target = list.find((r) => r.id === payload.id);
        if (!target) return { next: list, result: false };
        const next = list.map((r) => {
          if (r.id !== payload.id) return r;
          const merged = { ...r, ...payload.patch };
          return { ...merged, flags: moderate(`${merged.title}\n${merged.body}`) };
        });
        return { next, result: true };
      });
      if (!found) return { ok: false, status: 404, error: "Yorum bulunamadı." };
      await appendActivity(actor.name, "Bir yorum düzenlendi");
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "upsertHospital": {
      const hospital = payload.hospital as Hospital;
      const isNew = await mutateCollection("hospitals", (list) => {
        const created = !list.some((x) => x.id === hospital.id);
        return { next: upsert(list, hospital), result: created };
      });
      await appendActivity(actor.name, `${hospital.name} ${isNew ? "eklendi" : "güncellendi"}`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "upsertDoctor": {
      const doctor = payload.doctor as Doctor;
      const isNew = await mutateCollection("doctors", (list) => {
        const created = !list.some((x) => x.id === doctor.id);
        return { next: upsert(list, doctor), result: created };
      });
      await appendActivity(actor.name, `${doctor.title} ${doctor.firstName} ${doctor.lastName} ${isNew ? "eklendi" : "güncellendi"}`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "upsertArticle": {
      const article = payload.article as Article;
      const isNew = await mutateCollection("articles", (list) => {
        const created = !list.some((x) => x.id === article.id);
        return { next: upsert(list, article), result: created };
      });
      await appendActivity(actor.name, `“${article.title}” ${isNew ? "eklendi" : "güncellendi"}`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "setUserRole": {
      if (payload.id === actor.id) {
        return { ok: false, status: 400, error: "Kendi rolünüzü değiştiremezsiniz." };
      }
      const found = await mutateCollection("users", (list) => {
        if (!list.some((u) => u.id === payload.id)) return { next: list, result: false };
        return {
          next: list.map((u) => (u.id === payload.id ? { ...u, role: payload.role as Role } : u)),
          result: true,
        };
      });
      if (!found) return { ok: false, status: 404, error: "Kullanıcı bulunamadı." };
      await appendActivity(actor.name, `Kullanıcı rolü “${payload.role === "admin" ? "yönetici" : "kullanıcı"}” yapıldı`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "setUserSuspended": {
      if (payload.id === actor.id) {
        return { ok: false, status: 400, error: "Kendi hesabınızı askıya alamazsınız." };
      }
      const found = await mutateCollection("users", (list) => {
        if (!list.some((u) => u.id === payload.id)) return { next: list, result: false };
        return {
          next: list.map((u) => (u.id === payload.id ? { ...u, suspended: payload.suspended } : u)),
          result: true,
        };
      });
      if (!found) return { ok: false, status: 404, error: "Kullanıcı bulunamadı." };
      await appendActivity(actor.name, payload.suspended ? "Bir kullanıcı askıya alındı" : "Bir kullanıcının askısı kaldırıldı");
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "resetDemo": {
      await resetCollections();
      return { ok: true, state: await getAdminStateSnapshot() };
    }
  }
}

export async function applyAdminDelete(
  actor: User,
  payload: z.infer<typeof adminDeleteSchema>,
): Promise<{ ok: true; state: AdminStatePayload } | { ok: false; status: number; error: string }> {
  switch (payload.kind) {
    case "review": {
      const removed = await mutateCollection("reviews", (list) => {
        const exists = list.some((r) => r.id === payload.id);
        return { next: list.filter((r) => r.id !== payload.id), result: exists };
      });
      if (!removed) return { ok: false, status: 404, error: "Yorum bulunamadı." };
      await appendActivity(actor.name, "Bir yorum silindi");
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "hospital": {
      const hospital = await mutateCollection("hospitals", (list) => {
        const target = list.find((h) => h.id === payload.id) ?? null;
        return { next: list.filter((h) => h.id !== payload.id), result: target };
      });
      if (!hospital) return { ok: false, status: 404, error: "Hastane bulunamadı." };
      const removedDoctorIds = new Set<string>();
      await mutateCollection("doctors", (list) => {
        for (const d of list) {
          if (d.hospitalId === payload.id) removedDoctorIds.add(d.id);
        }
        return { next: list.filter((d) => d.hospitalId !== payload.id), result: null };
      });
      await mutateCollection("reviews", (list) => ({
        next: list.filter(
          (r) => !(r.targetType === "hospital" && r.targetId === payload.id) && !(r.targetType === "doctor" && removedDoctorIds.has(r.targetId)),
        ),
        result: null,
      }));
      await mutateCollection("appointments", (list) => ({
        next: list.filter((a) => a.hospitalId !== payload.id && !removedDoctorIds.has(a.doctorId)),
        result: null,
      }));
      await appendActivity(actor.name, `${hospital.name} silindi`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "doctor": {
      const doctor = await mutateCollection("doctors", (list) => {
        const target = list.find((d) => d.id === payload.id) ?? null;
        return { next: list.filter((d) => d.id !== payload.id), result: target };
      });
      if (!doctor) return { ok: false, status: 404, error: "Doktor bulunamadı." };
      await mutateCollection("reviews", (list) => ({
        next: list.filter((r) => !(r.targetType === "doctor" && r.targetId === payload.id)),
        result: null,
      }));
      await mutateCollection("appointments", (list) => ({
        next: list.filter((a) => a.doctorId !== payload.id),
        result: null,
      }));
      await appendActivity(actor.name, `${doctor.title} ${doctor.firstName} ${doctor.lastName} silindi`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }

    case "article": {
      const article = await mutateCollection("articles", (list) => {
        const target = list.find((a) => a.id === payload.id) ?? null;
        return { next: list.filter((a) => a.id !== payload.id), result: target };
      });
      if (!article) return { ok: false, status: 404, error: "Yazı bulunamadı." };
      await appendActivity(actor.name, `“${article.title}” silindi`);
      return { ok: true, state: await getAdminStateSnapshot() };
    }
  }
}
