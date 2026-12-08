import { NextResponse } from "next/server";
import { adminDeleteSchema, adminPatchSchema, applyAdminDelete, applyAdminPatch, getAdminStateSnapshot } from "@/lib/server/admin-service";
import { authErrorResponse, clearSessionCookie, requireAdmin } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/server/http";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return authErrorResponse(auth);

  const state = await getAdminStateSnapshot();
  return NextResponse.json({ ok: true, state });
}

export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return authErrorResponse(auth);

  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = adminPatchSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz yönetim işlemi." },
      { status: 400 },
    );
  }

  const result = await applyAdminPatch(auth.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  const res = NextResponse.json({ ok: true, state: result.state });
  if (parsed.data.action === "resetDemo") {
    return clearSessionCookie(res);
  }
  return res;
}

export async function DELETE(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return authErrorResponse(auth);

  const { searchParams } = new URL(req.url);
  const queryKind = searchParams.get("kind");
  const queryId = searchParams.get("id");

  let rawInput: unknown;
  if (queryKind && queryId) {
    rawInput = { kind: queryKind, id: queryId };
  } else {
    const body = await readJsonBody(req);
    if (!body.ok) return body.response;
    rawInput = body.data;
  }

  const parsed = adminDeleteSchema.safeParse(rawInput);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz silme isteği." },
      { status: 400 },
    );
  }

  const result = await applyAdminDelete(auth.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, state: result.state });
}
