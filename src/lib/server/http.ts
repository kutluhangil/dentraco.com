import { NextResponse } from "next/server";

export async function readJsonBody(req: Request): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data = await req.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: "Geçersiz JSON gövdesi." }, { status: 400 }),
    };
  }
}
