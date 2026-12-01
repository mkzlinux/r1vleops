import { NextResponse } from "next/server";
import { alertOperator, getBackend } from "@/server/backend";
import { parseInbound, verifyMetaSignature } from "@/server/waInbox";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

/** Meta's one-time webhook verification: echo hub.challenge when the verify token matches. */
export function GET(req: Request) {
  const url = new URL(req.url);
  const expected = process.env.WHATSAPP_VERIFY_TOKEN ?? "";
  if (expected && url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === expected) {
    return new NextResponse(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/** Incoming WhatsApp messages. Only bodies signed with the Meta app secret are accepted. */
export async function POST(req: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET ?? "";
  if (!secret) return new NextResponse("Not configured", { status: 503 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return new NextResponse("Too large", { status: 413 });
  if (!(await verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), secret))) return new NextResponse("Bad signature", { status: 401 });

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return new NextResponse("Bad JSON", { status: 400 }); }

  try {
    const { inbox } = await getBackend();
    for (const m of parseInbound(payload)) {
      if (await inbox.record(m)) alertOperator({ kind: "whatsapp", name: m.name, number: m.number, body: m.body });
    }
  } catch (err: unknown) {
    console.error("WhatsApp webhook failed:", err);
    return new NextResponse("Error", { status: 500 }); // Meta retries later
  }
  return new NextResponse("OK", { status: 200 });
}
