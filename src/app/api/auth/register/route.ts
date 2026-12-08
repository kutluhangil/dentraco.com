import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/server/http";
import { publicUserFrom, registerInputSchema, registerNewUser } from "@/lib/server/services";

export async function POST(req: Request) {
  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = registerInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz kayıt bilgileri." },
      { status: 400 },
    );
  }

  const result = await registerNewUser(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  const res = NextResponse.json({ ok: true, user: publicUserFrom(result.user) }, { status: 201 });
  return setSessionCookie(res, result.user);
}
