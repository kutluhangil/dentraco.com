import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/server/http";
import { loginInputSchema, loginWithPassword, publicUserFrom } from "@/lib/server/services";

export async function POST(req: Request) {
  const body = await readJsonBody(req);
  if (!body.ok) return body.response;

  const parsed = loginInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz giriş bilgileri." },
      { status: 400 },
    );
  }

  const result = await loginWithPassword(parsed.data.email, parsed.data.password);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  const res = NextResponse.json({ ok: true, user: publicUserFrom(result.user) });
  return setSessionCookie(res, result.user);
}
