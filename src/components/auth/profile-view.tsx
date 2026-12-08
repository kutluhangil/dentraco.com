"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarDays, LayoutDashboard, Trash2, XCircle } from "lucide-react";
import { ShadeTabs } from "@/components/rating/shade-rating";
import { StatusBadge } from "@/components/ui/badges";
import { toast } from "@/components/ui/toast";
import { doctorName, formatDate } from "@/lib/format";
import { repo, useDoctors, useHospitals, useHydrated, useMyAppointments, useMyReviews, useSession } from "@/lib/repo";
import type { AppointmentStatus } from "@/lib/types";

const appointmentStatusMeta: Record<AppointmentStatus, { label: string; cls: string }> = {
  pending: { label: "Onay bekliyor", cls: "bg-amber-soft text-[#8a5a12]" },
  confirmed: { label: "Onaylandı", cls: "bg-fluoride/40 text-fluoride-deep" },
  cancelled: { label: "İptal edildi", cls: "bg-gum-soft text-gum" },
};

export function ProfileView() {
  const hydrated = useHydrated();
  const me = useSession();
  const reviews = useMyReviews();
  const appointments = useMyAppointments();
  const doctors = useDoctors();
  const hospitals = useHospitals();
  const router = useRouter();
  const [name, setName] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAptId, setBusyAptId] = useState<string | null>(null);

  if (!hydrated) return <div className="page h-[60vh]" />;
  if (!me) {
    return (
      <div className="page py-20">
        <h1 className="display-tight text-5xl font-semibold">Profilim</h1>
        <p className="mt-3 text-ink-soft">Randevularınızı ve yorumlarınızı görmek için giriş yapın.</p>
        <Link href="/giris?next=/profil" className="mt-6 inline-flex rounded-full bg-ink px-5 py-3 text-sm font-medium text-white">
          Giriş yap
        </Link>
      </div>
    );
  }

  const targetOf = (type: string, id: string) => {
    if (type === "doctor") {
      const d = doctors.find((x) => x.id === id);
      return d ? { label: doctorName(d), href: `/doktorlar/${d.slug}` } : { label: "Silinmiş profil", href: "#" };
    }
    const h = hospitals.find((x) => x.id === id);
    return h ? { label: h.name, href: `/hastaneler/${h.slug}` } : { label: "Silinmiş profil", href: "#" };
  };
  const counts = {
    pending: reviews.filter((r) => r.status === "pending").length,
    published: reviews.filter((r) => r.status === "published").length,
    rejected: reviews.filter((r) => r.status === "rejected").length,
  };

  return (
    <div className="page grid gap-12 py-12 lg:grid-cols-[320px_1fr] lg:py-16">
      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-[var(--radius-panel)] bg-enamel p-5">
          <p className="text-sm text-ink-soft">{me.role === "admin" ? "Yönetici hesabı" : "Üye"}</p>
          <h1 className="display-tight mt-1 text-4xl font-semibold">{me.name}</h1>
          <p className="mt-1 text-sm text-ink-soft">{me.email}</p>
          <p className="mt-1 text-xs text-ink-faint">Üyelik: {formatDate(me.createdAt)}</p>
          <form
            className="mt-5 border-t border-line pt-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name || name.trim().length < 3) return;
              const res = await repo.updateProfile(name);
              if (!res.ok) {
                toast(res.error, "error");
                return;
              }
              setName(null);
              toast("Adınız güncellendi.");
            }}
          >
            <label htmlFor="ad" className="text-sm font-medium">
              Görünen ad
            </label>
            <div className="mt-1.5 flex gap-2">
              <input id="ad" value={name ?? me.name} onChange={(e) => setName(e.target.value)} className="h-10 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line px-3" />
              <button type="submit" disabled={name === null || name.trim().length < 3} className="h-10 rounded-full bg-ink px-4 text-sm text-white disabled:opacity-40">
                Kaydet
              </button>
            </div>
          </form>
        </div>
        {me.role === "admin" && (
          <Link href="/admin" className="flex items-center gap-2 rounded-[var(--radius-panel)] bg-ink p-4 text-sm font-medium text-white hover:bg-curing">
            <LayoutDashboard className="size-4" /> Yönetim paneline git
          </Link>
        )}
        <div className="rounded-[var(--radius-panel)] border border-dashed border-gum/40 p-4">
          {confirmDelete ? (
            <>
              <p className="text-sm">Hesabınız, tüm randevularınız ve yorumlarınız kalıcı olarak silinecek. Emin misiniz?</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await repo.deleteAccount();
                    if (!res.ok) {
                      toast(res.error, "error");
                      return;
                    }
                    toast("Hesabınız silindi.", "info");
                    router.push("/");
                  }}
                  className="rounded-full bg-gum px-4 py-2 text-sm text-white"
                >
                  Hesabı sil
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-full border border-line px-4 py-2 text-sm">
                  Vazgeç
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} disabled={me.role === "admin"} className="flex items-center gap-2 text-sm text-gum disabled:opacity-40" title={me.role === "admin" ? "Yönetici hesapları buradan silinemez" : undefined}>
              <Trash2 className="size-4" /> Hesabımı sil
            </button>
          )}
        </div>
      </aside>

      <div className="space-y-14">
        <section id="randevularim" aria-labelledby="randevularim-baslik" className="scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="randevularim-baslik" className="display-tight text-4xl font-semibold">
              Randevularım
            </h2>
            <Link href="/doktorlar" className="text-sm font-medium text-curing-deep hover:underline">
              Yeni randevu talebi oluştur
            </Link>
          </div>
          {appointments.length === 0 ? (
            <div className="mt-6 rounded-[var(--radius-panel)] border border-dashed border-line p-8">
              <p className="font-semibold">Henüz randevu talebiniz yok.</p>
              <p className="mt-1 text-ink-soft">Bir hekimin profil sayfasındaki online randevu formundan talep oluşturabilirsiniz.</p>
              <Link href="/doktorlar" className="mt-4 inline-flex rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white">
                Doktorlara göz at
              </Link>
            </div>
          ) : (
            <ul className="mt-6 space-y-3">
              {appointments.map((a) => {
                const d = doctors.find((x) => x.id === a.doctorId);
                const h = hospitals.find((x) => x.id === a.hospitalId);
                const badge = appointmentStatusMeta[a.status];
                return (
                  <li key={a.id} className="rounded-[var(--radius-panel)] bg-enamel p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {d ? (
                            <Link href={`/doktorlar/${d.slug}`} className="font-semibold text-curing-deep hover:underline">
                              {doctorName(d)}
                            </Link>
                          ) : (
                            <span className="font-semibold">Silinmiş hekim</span>
                          )}
                          {h && (
                            <Link href={`/hastaneler/${h.slug}`} className="text-sm text-ink-soft hover:underline">
                              · {h.name}
                            </Link>
                          )}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-ink">
                          <CalendarDays className="size-4 text-ink-soft" />
                          {a.date} · {a.time}
                        </p>
                      </div>
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}>{badge.label}</span>
                    </div>

                    <p className="mt-3 text-[0.9375rem]">{a.complaint}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-soft">
                      {a.toothFdi && <span>Diş No (FDI): {a.toothFdi}</span>}
                      {a.note && <span>Not: {a.note}</span>}
                    </div>
                    {a.adminNote && (
                      <p className="mt-3 rounded-[var(--radius-control)] bg-porcelain px-3 py-2 text-sm text-ink-soft">
                        Klinik notu: {a.adminNote}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-ink-faint">Talep: {formatDate(a.createdAt)}</span>
                      {a.status !== "cancelled" && (
                        <button
                          type="button"
                          disabled={busyAptId === a.id}
                          onClick={async () => {
                            setBusyAptId(a.id);
                            const res = await repo.updateAppointmentStatus(a.id, "cancelled");
                            setBusyAptId(null);
                            if (!res.ok) {
                              toast(res.error, "error");
                              return;
                            }
                            toast("Randevu talebiniz iptal edildi.", "info");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-gum/30 px-3 py-1 text-xs font-medium text-gum hover:bg-gum-soft disabled:opacity-40"
                        >
                          <XCircle className="size-3.5" /> Talebi iptal et
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="yorumlarim">
          <h2 id="yorumlarim" className="display-tight text-4xl font-semibold">
            Yorumlarım
          </h2>
          <dl className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-[var(--radius-panel)] bg-line">
            {(
              [
                ["Onay bekliyor", counts.pending],
                ["Yayında", counts.published],
                ["Reddedildi", counts.rejected],
              ] as const
            ).map(([l, c]) => (
              <div key={l} className="bg-enamel p-4">
                <dt className="text-xs text-ink-faint">{l}</dt>
                <dd className="tabular mt-1 text-2xl font-semibold">{c}</dd>
              </div>
            ))}
          </dl>
          {reviews.length === 0 ? (
            <div className="mt-6 rounded-[var(--radius-panel)] border border-dashed border-line p-8">
              <p className="font-semibold">Henüz yorum yazmadınız.</p>
              <p className="mt-1 text-ink-soft">Bir hekimin ya da kliniğin profil sayfasının altından deneyiminizi paylaşabilirsiniz.</p>
              <Link href="/doktorlar" className="mt-4 inline-flex rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white">
                Doktorlara göz at
              </Link>
            </div>
          ) : (
            <ul className="mt-6 space-y-3">
              {reviews.map((r) => {
                const t = targetOf(r.targetType, r.targetId);
                return (
                  <li key={r.id} className="rounded-[var(--radius-panel)] bg-enamel p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={t.href} className="text-sm text-curing-deep hover:underline">
                        {t.label}
                      </Link>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <ShadeTabs value={r.rating} size="sm" />
                      <h3 className="font-semibold">{r.title}</h3>
                    </div>
                    <p className="reading mt-2 text-[1rem]">{r.body}</p>
                    <p className="mt-2 text-xs text-ink-faint">Gönderildi: {formatDate(r.createdAt)}</p>
                    {r.status === "rejected" && (
                      <p className="mt-3 rounded-[var(--radius-control)] bg-gum-soft px-3 py-2 text-sm text-gum">Ret nedeni: {r.rejectReason ?? "Yorum ilkelerine uygun bulunmadı."}</p>
                    )}
                    {r.status === "pending" && <p className="mt-3 text-sm text-ink-soft">Yönetici incelemesinden sonra yayımlanacak. Bu süre içinde puan ortalamasına katılmaz.</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
