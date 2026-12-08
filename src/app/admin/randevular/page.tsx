import { Suspense } from "react";
import { AppointmentManager } from "@/components/admin/appointment-manager";

export const metadata = { title: "Randevular" };

export default function AdminAppointmentsPage() {
  return (
    <Suspense>
      <AppointmentManager />
    </Suspense>
  );
}
