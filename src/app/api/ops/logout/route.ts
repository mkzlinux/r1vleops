import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/server/auth";
import { HttpError, requireSameOrigin } from "@/server/backend";

export async function POST() {
  try {
    await requireSameOrigin();
  } catch (err: unknown) {
    const status = err instanceof HttpError ? err.status : 500;
    return NextResponse.json({ error: "Cross-site request blocked." }, { status });
  }
  const res = NextResponse.json({ data: { ok: true } }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 0 });
  return res;
}
