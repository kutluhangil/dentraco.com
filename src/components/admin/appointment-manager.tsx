"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarDays, Check, Clock, X } from "lucide-react";
import { useQueryState } from "@/components/filters/filter-ui";
import { toast } from "@/components/ui/toast";
import { doctorName, formatDate } from "@/lib/format";
import { repo, useAppointments, useDoctors, useHospitals } from "@/lib/repo";
import { matchesQuery } from "@/lib/search";
import type { Appointment, AppointmentStatus } from "@/lib/types";
import { AdminTitle, btn, field } from "./admin-shell";

const tabs: { value: AppointmentStatus; label: string }[] = [
  { value: "pending", label: "Bekleyen" },
  { value: "confirmed", label: "Onaylanan" },
  { value: "cancelled", label: "İptal edilen" },
];

const statusMeta: Record<AppointmentStatus, { label: string; cls: string }> = {
  pending: { label: "Onay bekliyor", cls: "bg-amber-soft text-[#8a5a12]" },
  confirmed: { label: "Onaylandı", cls: "bg-fluoride/40 text-fluoride-deep" },
  cancelled: { label: "İptal edildi", cls: "bg-gum-soft text-gum" },
};

export function AppointmentManager() {
  const appointments = useAppointments();
  const doctors = useDoctors();
  const hospitals = useHospitals();
  const { get, set } = useQueryState();
  const status = (get("durum") || "pending") as AppointmentStatus;
  const [q, setQ] = useState("");

  const list = useMemo(
    () =>
      appointments
        .filter((a) => a.status === status)
        .filter((a) => {
          if (!q) return true;
          const doc = doctors.find((d) => d.id === a.doctorId);
          return matchesQuery([a.patientName, a.patientEmail, a.complaint, doc ? doctorName(doc) : ""], q);
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [appointments, doctors, status, q],
  );

  const counts = Object.fromEntries(tabs.map((t) => [t.value, appointments.filter((a) => a.status === t.value).length]));

  return (
    <>
      <AdminTitle title="Randevu talepleri" sub="Hekim profillerinden gelen online randevu taleplerini onaylayın veya iptal edin." />

      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" className="flex gap-1 rounded-full bg-porcelain-deep p-1">
          {tabs.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={status === t.value}
              onClick={() => set({ durum: t.value === "pending" ? null : t.value })}
              className={`h-9 rounded-full px-4 text-sm ${status === t.value ? "bg-enamel font-medium shadow-sm" : "text-ink-soft"}`}
            >
              {t.label} <span className="tabular text-ink-faint">{counts[t.value]}</span>
            </button>
          ))}
        </div>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Hasta, hekim ya da şikayet ara"
          aria-label="Randevularda ara"
          className={`${field} max-w-72`}
        />
      </div>

      {list.length === 0 ? (
        <div className="mt-6 rounded-[var(--radius-panel)] border border-dashed border-line p-10 text-center">
          <p className="font-semibold">{status === "pending" ? "Bekleyen randevu talebi yok" : "Bu listede randevu yok"}</p>
          <p className="mt-1 text-sm text-ink-soft">Yeni talepler geldiğinde burada listelenir.</p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {list.map((a) => (
            <AppointmentCard
              key={a.id}
              appointment={a}
              doctor={doctors.find((d) => d.id === a.doctorId)}
              hospital={hospitals.find((h) => h.id === a.hospitalId)}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function AppointmentCard({
  appointment: a,
  doctor,
  hospital,
}: {
  appointment: Appointment;
  doctor?: ReturnType<typeof useDoctors>[number];
  hospital?: ReturnType<typeof useHospitals>[number];
}) {
  const [adminNote, setAdminNote] = useState(a.adminNote ?? "");
  const [busy, setBusy] = useState(false);
  const meta = statusMeta[a.status];

  const changeStatus = async (next: AppointmentStatus) => {
    setBusy(true);
    const res = await repo.updateAppointmentStatus(a.id, next, adminNote);
    setBusy(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    toast(next === "confirmed" ? "Randevu onaylandı." : next === "cancelled" ? "Randevu iptal edildi." : "Randevu beklemeye alındı.");
  };

  return (
    <li className="rounded-[var(--radius-panel)] bg-enamel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{a.patientName}</span>
            <span className="text-ink-soft">({a.patientEmail})</span>
            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.cls}`}>{meta.label}</span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            {doctor ? (
              <Link href={`/doktorlar/${doctor.slug}`} className="font-medium text-curing-deep hover:underline">
                {doctorName(doctor)}
              </Link>
            ) : (
              "Silinmiş hekim"
            )}
            {hospital && ` · ${hospital.name}`}
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm font-medium">
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-4 text-ink-soft" /> {a.date}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-4 text-ink-soft" /> {a.time}
          </span>
        </div>
      </div>

      <p className="mt-3 text-[0.9375rem]">{a.complaint}</p>
      <div className="mt-1.5 flex flex-wrap gap-3 text-xs text-ink-soft">
        {a.toothFdi && <span>Diş No (FDI): {a.toothFdi}</span>}
        {a.note && <span>Hasta notu: {a.note}</span>}
        <span>Oluşturma: {formatDate(a.createdAt)}</span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Klinik notu (isteğe bağlı)"
          aria-label="Klinik notu"
          className={`${field} max-w-xs`}
        />
        {a.status !== "confirmed" && (
          <button type="button" disabled={busy} onClick={() => void changeStatus("confirmed")} className={btn.approve}>
            <Check className="size-4" /> Onayla
          </button>
        )}
        {a.status !== "cancelled" && (
          <button type="button" disabled={busy} onClick={() => void changeStatus("cancelled")} className={btn.danger}>
            <X className="size-4" /> İptal et
          </button>
        )}
        {a.status !== "pending" && (
          <button type="button" disabled={busy} onClick={() => void changeStatus("pending")} className={btn.ghost}>
            Beklemeye al
          </button>
        )}
      </div>
    </li>
  );
}
