/**
 * WhatsApp Business Platform (Meta Cloud API) sender.
 * Business-initiated messages must use a template Meta has approved; free text is only
 * allowed within 24 hours of the recipient last messaging the business number.
 */
export interface WhatsAppConfig {
  readonly token: string;
  readonly phoneNumberId: string;
  readonly apiVersion?: string;
  readonly fetcher?: typeof fetch;
}

export class WhatsAppError extends Error {}

const MAX_PARAM = 300;

/** Template parameters may not contain newlines, tabs or long runs of spaces (Meta rejects them). */
export function cleanParam(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_PARAM ? `${flat.slice(0, MAX_PARAM - 1)}…` : flat || "-";
}

/** Digits only, with country code, as Meta expects (e.g. 263771234567). Accepts 07… Zimbabwe numbers. */
export function toWhatsAppNumber(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("07")) d = `263${d.slice(1)}`;
  return /^[1-9]\d{8,14}$/.test(d) ? d : null;
}

export function whatsappClient(cfg: WhatsAppConfig) {
  const fetcher = cfg.fetcher ?? fetch;
  const url = `https://graph.facebook.com/${cfg.apiVersion ?? "v23.0"}/${encodeURIComponent(cfg.phoneNumberId)}/messages`;

  const send = async (to: string, payload: Record<string, unknown>): Promise<string> => {
    const number = toWhatsAppNumber(to);
    if (!number) throw new WhatsAppError("Invalid WhatsApp number.");
    const res = await fetcher(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: number, ...payload }),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok || !body.messages?.[0]?.id) {
      throw new WhatsAppError(`WhatsApp send failed (${res.status}${body.error?.code ? `/${body.error.code}` : ""}): ${body.error?.message ?? "unknown error"}`);
    }
    return body.messages[0].id;
  };

  return {
    /** An approved template with positional body variables {{1}}, {{2}}… */
    sendTemplate: (to: string, name: string, language: string, params: readonly string[]) =>
      send(to, {
        type: "template",
        template: { name, language: { code: language }, components: params.length ? [{ type: "body", parameters: params.map((p) => ({ type: "text", text: cleanParam(p) })) }] : [] },
      }),
    /** Free text; only delivered inside the 24-hour customer-service window. */
    sendText: (to: string, body: string) => send(to, { type: "text", text: { body: body.slice(0, 4000), preview_url: false } }),
  };
}

export type WhatsAppClient = ReturnType<typeof whatsappClient>;
