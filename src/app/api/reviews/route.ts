import { NextResponse } from "next/server";
import { authErrorResponse, getSessionUser, requireAuth } from "@/lib/server/auth";
import { readCollection, toPublicUser } from "@/lib/server/db";
import { readJsonBody } from "@/lib/server/http";
import { createReviewForUser, createReviewInputSchema } from "@/lib/server/services";

export async function GET(req: Request) {
  const { user } = await getSessionUser();
  const { searchParams } = new URL(req.url);
  const targetType = searchParams.get("targetType");
  const targetId = searchParams.get("targetId");
  const isAdmin = user?.role === "admin";

  const list = await readCollection("reviews");
  const filtered = list
    .filter((r) => isAdmin || r.status === "published" || (user && r.userId === user.id))
    .filter((r) => !targetType || r.targetType === targetType)
    .filter((r) => !targetId || r.targetId === targetId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return NextResponse.json({ ok: true, reviews: filtered });
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return authErrorResponse(auth);

  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = createReviewInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz yorum verisi." },
      { status: 400 },
    );
  }

  const result = await createReviewForUser(toPublicUser(auth.user), parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, flags: result.flags },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true, review: result.review }, { status: 201 });
}
