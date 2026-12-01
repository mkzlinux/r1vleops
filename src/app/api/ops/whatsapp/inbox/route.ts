import { HttpError, getBackend, rateLimit, readJson, requireOperator, requireSameOrigin, respond } from "@/server/backend";
import { toWhatsAppNumber } from "@/server/whatsapp";

export const dynamic = "force-dynamic";

/** Operator: conversation list, or one conversation with ?number=263… (marks it read). */
export function GET(req: Request) {
  return respond(async () => {
    await requireOperator();
    const { inbox, whatsapp } = await getBackend();
    const raw = new URL(req.url).searchParams.get("number");
    if (!raw) return { configured: !!whatsapp, threads: await inbox.threads() };
    const number = toWhatsAppNumber(raw);
    if (!number) throw new HttpError(400, "Invalid number.");
    const messages = await inbox.thread(number);
    await inbox.markRead(number);
    return { number, canReply: await inbox.canReply(number), messages };
  });
}

/** Operator: free-text reply, allowed within 24 hours of the client's last message. */
export function POST(req: Request) {
  return respond(async () => {
    await requireSameOrigin();
    await requireOperator();
    await rateLimit("wa-reply", { limit: 60, windowMs: 10 * 60 * 1000 });
    const body = await readJson<{ number?: unknown; text?: unknown }>(req, 8000);
    const number = typeof body.number === "string" ? toWhatsAppNumber(body.number) : null;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!number) throw new HttpError(400, "Invalid number.");
    if (!text || text.length > 4000) throw new HttpError(400, "Write a message (4000 characters max).");
    const { inbox, whatsapp } = await getBackend();
    if (!whatsapp) throw new HttpError(503, "WhatsApp is not connected yet.");
    if (!(await inbox.canReply(number))) throw new HttpError(409, "More than 24 hours since their last message. WhatsApp only allows a template message now.");
    let id: string;
    try { id = await whatsapp.sendText(number, text); } catch (err: unknown) { throw new HttpError(502, err instanceof Error ? err.message : "WhatsApp send failed."); }
    await inbox.record({ id, direction: "out", number, name: "", body: text, type: "text", at: new Date().toISOString() });
    return { id };
  });
}
