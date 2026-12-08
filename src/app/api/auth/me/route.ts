import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, clearSessionCookie, getSessionUser, requireAuth } from "@/lib/server/auth";
import { mutateCollection, toPublicUser } from "@/lib/server/db";
import { readJsonBody } from "@/lib/server/http";

const updateProfileSchema = z.object({
  name: z.string().trim().min(3, "Ad en az 3 karakter olmalı.").max(60, "Ad en fazla 60 karakter olabilir."),
});

export async function GET() {
  const { user } = await getSessionUser();
  return NextResponse.json({ ok: true, user: user ? toPublicUser(user) : null });
}

export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return authErrorResponse(auth);

  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = updateProfileSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ad." },
      { status: 400 },
    );
  }

  const updated = await mutateCollection("users", (list) => {
    let target = auth.user;
    const next = list.map((u) => {
      if (u.id !== auth.user.id) return u;
      target = { ...u, name: parsed.data.name };
      return target;
    });
    return { next, result: target };
  });

  return NextResponse.json({ ok: true, user: toPublicUser(updated) });
}

export async function DELETE() {
  const auth = await requireAuth();
  if (!auth.ok) return authErrorResponse(auth);
  if (auth.user.role === "admin") {
    return NextResponse.json({ ok: false, error: "Yönetici hesapları buradan silinemez." }, { status: 403 });
  }

  await mutateCollection("users", (list) => ({
    next: list.filter((u) => u.id !== auth.user.id),
    result: null,
  }));
  await mutateCollection("reviews", (list) => ({
    next: list.filter((r) => r.userId !== auth.user.id),
    result: null,
  }));
  await mutateCollection("appointments", (list) => ({
    next: list.filter((a) => a.userId !== auth.user.id),
    result: null,
  }));

  const res = NextResponse.json({ ok: true });
  return clearSessionCookie(res);
}
