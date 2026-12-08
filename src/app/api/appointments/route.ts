import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/server/auth";
import { readCollection, toPublicUser } from "@/lib/server/db";
import { readJsonBody } from "@/lib/server/http";
import {
  createAppointmentForUser,
  createAppointmentInputSchema,
  updateAppointmentInputSchema,
  updateAppointmentStatusForUser,
} from "@/lib/server/services";

export async function GET() {
  const auth = await requireAuth();
  if (!auth.ok) return authErrorResponse(auth);

  const list = await readCollection("appointments");
  const visible =
    auth.user.role === "admin" ? list : list.filter((a) => a.userId === auth.user.id);
  const sorted = [...visible].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return NextResponse.json({ ok: true, appointments: sorted });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return authErrorResponse(auth);

  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = createAppointmentInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz randevu talebi." },
      { status: 400 },
    );
  }

  const result = await createAppointmentForUser(toPublicUser(auth.user), parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, appointment: result.appointment }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return authErrorResponse(auth);

  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = updateAppointmentInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz güncelleme." },
      { status: 400 },
    );
  }

  const result = await updateAppointmentStatusForUser(toPublicUser(auth.user), parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, appointment: result.appointment });
}
