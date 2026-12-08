"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CalendarCheck2, CheckCircle2, Clock } from "lucide-react";
import { treatmentById } from "@/data/specialties";
import { permanentTeeth } from "@/data/teeth";
import { toast } from "@/components/ui/toast";
import { doctorName } from "@/lib/format";
import { repo, useHydrated, useSession } from "@/lib/repo";
import type { Doctor } from "@/lib/types";

const TIME_SLOTS = ["09:30", "10:30", "11:30", "13:30", "14:30", "15:30", "16:30", "17:30"];

function todayLocalDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function AppointmentRequestCard({ doctor }: { doctor: Doctor }) {
  const hydrated = useHydrated();
  const me = useSession();
  const pathname = usePathname();
  const minDate = todayLocalDate();

  const [date, setDate] = useState(minDate);
  const [time, setTime] = useState(TIME_SLOTS[0]);
  const [complaint, setComplaint] = useState("");
  const [toothFdi, setToothFdi] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<{ date: string; time: string; complaint: string } | null>(null);

  const shell = "mt-12 rounded-[var(--radius-panel)] border border-line bg-enamel p-6 sm:p-8 scroll-mt-24";

  if (!hydrated) {
    return <div id="randevu-talebi" className={`${shell} h-56 animate-pulse opacity-80`} aria-hidden="true" />;
  }

  return (
    <section id="randevu-talebi" aria-labelledby="randevu-baslik" className={shell}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-curing-deep uppercase">
            <CalendarCheck2 className="size-4" /> Online Randevu Talebi
          </p>
          <h2 id="randevu-baslik" className="display-tight mt-1 text-2xl font-semibold sm:text-3xl">
            {doctorName(doctor)} için randevu talep edin
          </h2>
          <p className="mt-1 text-sm text-ink-soft">
            Çalışma günleri: {doctor.workingDays.join(", ")}. Talebiniz klinik/yönetici onayından sonra kesinleşir.
          </p>
        </div>
      </div>

      {!me ? (
        <div className="mt-6 rounded-[var(--radius-control)] bg-porcelain p-5">
          <p className="text-sm text-ink-soft">Online randevu talebi oluşturmak ve durumunu takip etmek için üye girişi yapmanız gerekir.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href={`/giris?next=${encodeURIComponent(pathname + "#randevu-talebi")}`}
              className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white hover:bg-curing"
            >
              Giriş yap
            </Link>
            <Link
              href={`/kayit?next=${encodeURIComponent(pathname + "#randevu-talebi")}`}
              className="rounded-full border border-line bg-enamel px-5 py-2.5 text-sm font-medium hover:border-ink"
            >
              Üye ol
            </Link>
          </div>
        </div>
      ) : submitted ? (
        <div className="mt-6 rounded-[var(--radius-control)] bg-porcelain p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-fluoride-deep" />
            <div>
              <h3 className="font-semibold">Randevu talebiniz alındı</h3>
              <p className="mt-1 text-sm text-ink-soft">
                {submitted.date} tarihinde saat {submitted.time} için “{submitted.complaint}” talebiniz beklemede olarak kaydedildi.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href="/profil#randevularim" className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-curing">
                  Randevularımı görüntüle
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(null);
                    setComplaint("");
                    setToothFdi("");
                    setNote("");
                    setError("");
                  }}
                  className="rounded-full border border-line bg-enamel px-4 py-2 text-sm font-medium hover:border-ink"
                >
                  Yeni talep oluştur
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <form
          className="mt-6 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            if (complaint.trim().length < 5) {
              setError("Lütfen şikayetinizi veya işlem talebinizi en az 5 karakter olarak yazın.");
              return;
            }
            setBusy(true);
            const res = await repo.createAppointment({
              doctorId: doctor.id,
              date,
              time,
              complaint: complaint.trim(),
              toothFdi: toothFdi ? Number(toothFdi) : undefined,
              note: note.trim() || undefined,
            });
            setBusy(false);
            if (!res.ok) {
              setError(res.error);
              return;
            }
            toast("Randevu talebiniz alındı.");
            setSubmitted({ date, time, complaint: complaint.trim() });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`randevu-tarih-${doctor.id}`} className="mb-1.5 block text-sm font-medium">
                Tercih edilen tarih
              </label>
              <input
                id={`randevu-tarih-${doctor.id}`}
                type="date"
                required
                min={minDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputLight}
              />
            </div>

            <div>
              <label htmlFor={`randevu-saat-${doctor.id}`} className="mb-1.5 block text-sm font-medium">
                Tercih edilen saat
              </label>
              <div className="relative">
                <Clock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
                <select
                  id={`randevu-saat-${doctor.id}`}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className={`${inputLight} pl-9`}
                >
                  {TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
            <div>
              <label htmlFor={`randevu-sikayet-${doctor.id}`} className="mb-1.5 block text-sm font-medium">
                Şikayet / işlem talebi
              </label>
              <input
                id={`randevu-sikayet-${doctor.id}`}
                type="text"
                required
                maxLength={300}
                value={complaint}
                onChange={(e) => setComplaint(e.target.value)}
                placeholder="Örn. Sağ alt azı dişinde soğuk hassasiyeti"
                className={inputLight}
              />
              {doctor.focus.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {doctor.focus.slice(0, 4).map((tid) => {
                    const label = treatmentById[tid]?.name;
                    if (!label) return null;
                    return (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => setComplaint(label)}
                        className="rounded-full border border-line bg-porcelain px-2.5 py-1 text-xs text-ink-soft hover:border-curing hover:text-curing-deep"
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label htmlFor={`randevu-dis-${doctor.id}`} className="mb-1.5 block text-sm font-medium">
                İlgili diş no <span className="font-normal text-ink-faint">(isteğe bağlı)</span>
              </label>
              <select
                id={`randevu-dis-${doctor.id}`}
                value={toothFdi}
                onChange={(e) => setToothFdi(e.target.value)}
                className={inputLight}
              >
                <option value="">Belirtilmedi</option>
                {permanentTeeth.map((t) => (
                  <option key={t.fdi} value={String(t.fdi)}>
                    {t.fdi} — {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={`randevu-not-${doctor.id}`} className="mb-1.5 block text-sm font-medium">
              Ek not <span className="font-normal text-ink-faint">(isteğe bağlı)</span>
            </label>
            <textarea
              id={`randevu-not-${doctor.id}`}
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Alerji, kullandığınız ilaçlar veya uygun saat aralığınız…"
              className={`${inputLight} h-auto py-2.5`}
            />
          </div>

          {error && <p className="rounded-[var(--radius-control)] bg-gum-soft px-3.5 py-2.5 text-sm text-gum">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-ink-faint">Talebiniz {me.name} ({me.email}) adına oluşturulur.</p>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-curing px-6 text-sm font-medium text-white transition-colors hover:bg-curing-deep disabled:opacity-50"
            >
              <CalendarCheck2 className="size-4" />
              {busy ? "Gönderiliyor…" : "Randevu talebi gönder"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

const inputLight =
  "h-11 w-full rounded-[var(--radius-control)] border border-line bg-porcelain px-3 text-[0.9375rem] text-ink placeholder:text-ink-faint focus:border-curing focus:outline-none";
