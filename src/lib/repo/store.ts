"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { articles as seedArticles } from "@/data/articles";
import { doctors as seedDoctors } from "@/data/doctors";
import { hospitals as seedHospitals } from "@/data/hospitals";
import { sampleReviews } from "@/data/reviews";
import type {
  ActivityItem,
  Appointment,
  AppointmentStatus,
  Article,
  Doctor,
  Hospital,
  PublicUser,
  Review,
  ReviewStatus,
  TargetType,
  TreatmentId,
  User,
} from "@/lib/types";

export const STORE_KEY = "dentraco-v1";
const STORE_VERSION = 3;

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

export interface NewReviewInput {
  targetType: TargetType;
  targetId: string;
  rating: number;
  title: string;
  body: string;
  treatment?: TreatmentId;
  visitDate?: string;
}

export interface NewAppointmentInput {
  doctorId: string;
  date: string;
  time: string;
  complaint: string;
  toothFdi?: number;
  note?: string;
}

export type { ActivityItem };

interface Data {
  users: User[];
  sessionUserId: string | null;
  reviews: Review[];
  hospitals: Hospital[];
  doctors: Doctor[];
  articles: Article[];
  appointments: Appointment[];
  activity: ActivityItem[];
}

interface Actions {
  syncFromServer(): Promise<void>;
  register(input: { name: string; email: string; password: string }): Promise<ActionResult>;
  login(email: string, password: string): Promise<ActionResult>;
  logout(): Promise<void>;
  updateProfile(name: string): Promise<ActionResult>;
  deleteAccount(): Promise<ActionResult>;
  addReview(input: NewReviewInput): Promise<ActionResult>;
  createAppointment(input: NewAppointmentInput): Promise<ActionResult>;
  updateAppointmentStatus(id: string, status: AppointmentStatus, adminNote?: string): Promise<ActionResult>;
  moderateReview(id: string, status: ReviewStatus, reason?: string): Promise<ActionResult>;
  editReview(id: string, patch: Partial<Pick<Review, "title" | "body" | "rating">>): Promise<ActionResult>;
  deleteReview(id: string): Promise<ActionResult>;
  upsertHospital(h: Hospital): Promise<ActionResult>;
  deleteHospital(id: string): Promise<ActionResult>;
  upsertDoctor(d: Doctor): Promise<ActionResult>;
  deleteDoctor(id: string): Promise<ActionResult>;
  upsertArticle(a: Article): Promise<ActionResult>;
  deleteArticle(id: string): Promise<ActionResult>;
  setUserRole(id: string, role: User["role"]): Promise<ActionResult>;
  setUserSuspended(id: string, suspended: boolean): Promise<ActionResult>;
  resetDemo(): Promise<ActionResult>;
}

export type Store = Data & Actions & { hydrated: boolean };

function seed(): Data {
  return {
    users: [],
    sessionUserId: null,
    reviews: sampleReviews,
    hospitals: seedHospitals,
    doctors: seedDoctors,
    articles: seedArticles,
    appointments: [],
    activity: [],
  };
}

/** Seed kayıtlarını yeni sürümle değiştirir; yöneticinin eklediği kayıtlar korunur. */
function refreshSeed<T extends { id: string }>(stored: T[] | undefined, seedList: T[]) {
  const ids = new Set(seedList.map((x) => x.id));
  return [...(stored ?? []).filter((x) => !ids.has(x.id)), ...seedList];
}

interface ApiDataResponse {
  ok: boolean;
  me?: PublicUser | null;
  users?: PublicUser[];
  hospitals?: Hospital[];
  doctors?: Doctor[];
  articles?: Article[];
  reviews?: Review[];
  appointments?: Appointment[];
  activity?: ActivityItem[];
  error?: string;
}

interface AdminStateResponse {
  ok: boolean;
  state?: {
    users: PublicUser[];
    hospitals: Hospital[];
    doctors: Doctor[];
    reviews: Review[];
    articles: Article[];
    appointments: Appointment[];
    activity: ActivityItem[];
  };
  error?: string;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<{ status: number; data: T | null }> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  let data: T | null = null;
  try {
    data = (await res.json()) as T;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const applyAdminState = (state: NonNullable<AdminStateResponse["state"]>) => {
        set({
          users: state.users,
          hospitals: state.hospitals,
          doctors: state.doctors,
          reviews: state.reviews,
          articles: state.articles,
          appointments: state.appointments,
          activity: state.activity,
        });
      };

      const adminPatch = async (payload: Record<string, unknown>): Promise<ActionResult> => {
        const { status, data } = await apiFetch<AdminStateResponse>("/api/admin/state", {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (status >= 400 || !data?.ok || !data.state) {
          return { ok: false, error: data?.error ?? "Yönetim işlemi başarısız." };
        }
        applyAdminState(data.state);
        return { ok: true };
      };

      const adminDelete = async (kind: "review" | "hospital" | "doctor" | "article", id: string): Promise<ActionResult> => {
        const { status, data } = await apiFetch<AdminStateResponse>(
          `/api/admin/state?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        if (status >= 400 || !data?.ok || !data.state) {
          return { ok: false, error: data?.error ?? "Silme işlemi başarısız." };
        }
        applyAdminState(data.state);
        return { ok: true };
      };

      return {
        ...seed(),
        hydrated: false,

        async syncFromServer() {
          if (typeof window === "undefined") return;
          try {
            const { status, data } = await apiFetch<ApiDataResponse>("/api/data", {
              method: "GET",
              cache: "no-store",
            });
            if (status >= 400 || !data?.ok) {
              set({ hydrated: true });
              return;
            }
            set({
              sessionUserId: data.me?.id ?? null,
              users: data.users ?? [],
              hospitals: data.hospitals ?? seedHospitals,
              doctors: data.doctors ?? seedDoctors,
              articles: data.articles ?? seedArticles,
              reviews: data.reviews ?? sampleReviews,
              appointments: data.appointments ?? [],
              activity: data.activity ?? [],
              hydrated: true,
            });
          } catch {
            set({ hydrated: true });
          }
        },

        async register({ name, email, password }) {
          const { status, data } = await apiFetch<{ ok: boolean; user?: PublicUser; error?: string }>("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({ name, email, password }),
          });
          if (status >= 400 || !data?.ok || !data.user) {
            return { ok: false, error: data?.error ?? "Kayıt işlemi başarısız oldu." };
          }
          const user = data.user;
          set((s) => ({
            users: [...s.users.filter((u) => u.id !== user.id), user],
            sessionUserId: user.id,
          }));
          await get().syncFromServer();
          return { ok: true, id: user.id };
        },

        async login(email, password) {
          const { status, data } = await apiFetch<{ ok: boolean; user?: PublicUser; error?: string }>("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password }),
          });
          if (status >= 400 || !data?.ok || !data.user) {
            return { ok: false, error: data?.error ?? "E-posta adresi ya da şifre hatalı." };
          }
          const user = data.user;
          set((s) => ({
            users: [...s.users.filter((u) => u.id !== user.id), user],
            sessionUserId: user.id,
          }));
          await get().syncFromServer();
          return { ok: true, id: user.id };
        },

        async logout() {
          await apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" }).catch(() => {});
          set({ sessionUserId: null, appointments: [], activity: [] });
          await get().syncFromServer();
        },

        async updateProfile(name) {
          const { status, data } = await apiFetch<{ ok: boolean; user?: PublicUser; error?: string }>("/api/auth/me", {
            method: "PATCH",
            body: JSON.stringify({ name }),
          });
          if (status >= 400 || !data?.ok || !data.user) {
            return { ok: false, error: data?.error ?? "Profil güncellenemedi." };
          }
          const updated = data.user;
          set((s) => ({
            users: s.users.map((u) => (u.id === updated.id ? updated : u)),
          }));
          return { ok: true, id: updated.id };
        },

        async deleteAccount() {
          const { status, data } = await apiFetch<{ ok: boolean; error?: string }>("/api/auth/me", {
            method: "DELETE",
          });
          if (status >= 400 || !data?.ok) {
            return { ok: false, error: data?.error ?? "Hesap silinemedi." };
          }
          set({ sessionUserId: null, appointments: [], activity: [] });
          await get().syncFromServer();
          return { ok: true };
        },

        async addReview(input) {
          const { status, data } = await apiFetch<{ ok: boolean; review?: Review; error?: string }>("/api/reviews", {
            method: "POST",
            body: JSON.stringify(input),
          });
          if (status >= 400 || !data?.ok || !data.review) {
            return { ok: false, error: data?.error ?? "Yorum gönderilemedi." };
          }
          const review = data.review;
          set((s) => ({ reviews: [review, ...s.reviews] }));
          return { ok: true, id: review.id };
        },

        async createAppointment(input) {
          const { status, data } = await apiFetch<{ ok: boolean; appointment?: Appointment; error?: string }>(
            "/api/appointments",
            {
              method: "POST",
              body: JSON.stringify(input),
            },
          );
          if (status >= 400 || !data?.ok || !data.appointment) {
            return { ok: false, error: data?.error ?? "Randevu talebi oluşturulamadı." };
          }
          const appointment = data.appointment;
          set((s) => ({ appointments: [appointment, ...s.appointments] }));
          return { ok: true, id: appointment.id };
        },

        async updateAppointmentStatus(id, nextStatus, adminNote) {
          const { status, data } = await apiFetch<{ ok: boolean; appointment?: Appointment; error?: string }>(
            "/api/appointments",
            {
              method: "PATCH",
              body: JSON.stringify({ id, status: nextStatus, adminNote }),
            },
          );
          if (status >= 400 || !data?.ok || !data.appointment) {
            return { ok: false, error: data?.error ?? "Randevu güncellenemedi." };
          }
          const updated = data.appointment;
          set((s) => ({
            appointments: s.appointments.map((a) => (a.id === updated.id ? updated : a)),
          }));
          return { ok: true, id: updated.id };
        },

        moderateReview(id, status, reason) {
          return adminPatch({ action: "moderateReview", id, status, reason });
        },

        editReview(id, patch) {
          return adminPatch({ action: "editReview", id, patch });
        },

        deleteReview(id) {
          return adminDelete("review", id);
        },

        upsertHospital(hospital) {
          return adminPatch({ action: "upsertHospital", hospital });
        },

        deleteHospital(id) {
          return adminDelete("hospital", id);
        },

        upsertDoctor(doctor) {
          return adminPatch({ action: "upsertDoctor", doctor });
        },

        deleteDoctor(id) {
          return adminDelete("doctor", id);
        },

        upsertArticle(article) {
          return adminPatch({ action: "upsertArticle", article });
        },

        deleteArticle(id) {
          return adminDelete("article", id);
        },

        setUserRole(id, role) {
          return adminPatch({ action: "setUserRole", id, role });
        },

        setUserSuspended(id, suspended) {
          return adminPatch({ action: "setUserSuspended", id, suspended });
        },

        async resetDemo() {
          const res = await adminPatch({ action: "resetDemo" });
          if (res.ok) {
            set({ sessionUserId: null, appointments: [], activity: [] });
          }
          return res;
        },
      };
    },
    {
      name: STORE_KEY,
      version: STORE_VERSION,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      // v2: hastaneler İstanbul/Fatih'e taşındı; v3: sunucu tabanlı kalıcı depo ve randevular eklendi.
      migrate: (persisted, version) => {
        const data = (persisted ?? {}) as Partial<Data>;
        if (version < 2) {
          data.hospitals = refreshSeed(data.hospitals, seedHospitals);
          data.doctors = refreshSeed(data.doctors, seedDoctors);
        }
        if (version < 3) {
          data.users = [];
          data.sessionUserId = null;
          data.appointments = [];
        }
        return data as Store;
      },
      partialize: ({ hydrated: _h, ...rest }) => {
        void _h;
        const data: Partial<Store> = {};
        for (const [k, v] of Object.entries(rest)) {
          if (typeof v === "function") continue;
          if (k === "users") {
            data.users = (v as User[]).map(({ passwordHash: _p, ...u }) => {
              void _p;
              return u;
            });
            continue;
          }
          Object.assign(data, { [k]: v });
        }
        return data;
      },
      onRehydrateStorage: () => () => {
        useStore.setState({ hydrated: true });
      },
    },
  ),
);
