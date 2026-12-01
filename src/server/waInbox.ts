import type { SqlClient } from "./sql";

export interface WaMessage {
  readonly id: string;
  readonly direction: "in" | "out";
  readonly number: string;
  readonly name: string;
  readonly body: string;
  readonly type: string;
  readonly at: string;
  readonly readAt: string | null;
}

export interface WaThread {
  readonly number: string;
  readonly name: string;
  readonly lastBody: string;
  readonly lastAt: string;
  readonly lastDirection: "in" | "out";
  readonly unread: number;
  /** Free-text replies are only allowed within 24h of the client's last message (Meta rule). */
  readonly canReply: boolean;
}

interface Row { id: string; direction: "in" | "out"; number: string; name: string; body: string; type: string; at: string; read_at: string | null }
const toMessage = (r: Row): WaMessage => ({ id: r.id, direction: r.direction, number: r.number, name: r.name, body: r.body, type: r.type, at: r.at, readAt: r.read_at });

export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Stores WhatsApp messages. Inbound ids are Meta's wamid, so webhook retries are ignored. */
export function createWaInbox(sql: SqlClient, now: () => Date = () => new Date()) {
  return {
    /** Returns false if this message was already stored (Meta retries webhooks). */
    async record(m: Omit<WaMessage, "readAt">): Promise<boolean> {
      const [seen] = await sql.query<{ id: string }>("SELECT id FROM wa_messages WHERE id = ?", [m.id]);
      if (seen) return false;
      await sql.query("INSERT INTO wa_messages (id, direction, number, name, body, type, at, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [m.id, m.direction, m.number, m.name.slice(0, 120), m.body.slice(0, 4096), m.type, m.at, m.direction === "out" ? m.at : null]);
      return true;
    },

    async threads(): Promise<WaThread[]> {
      const rows = await sql.query<Row>("SELECT * FROM wa_messages ORDER BY at DESC LIMIT 1000");
      const byNumber = new Map<string, Row[]>();
      for (const r of rows) byNumber.set(r.number, [...(byNumber.get(r.number) ?? []), r]);
      const t = now().getTime();
      return [...byNumber.entries()].map(([number, list]) => {
        const lastIn = list.find((r) => r.direction === "in");
        return {
          number,
          name: list.find((r) => r.name)?.name ?? "",
          lastBody: list[0].body,
          lastAt: list[0].at,
          lastDirection: list[0].direction,
          unread: list.filter((r) => r.direction === "in" && !r.read_at).length,
          canReply: !!lastIn && t - new Date(lastIn.at).getTime() < REPLY_WINDOW_MS,
        };
      });
    },

    async thread(number: string): Promise<WaMessage[]> {
      const rows = await sql.query<Row>("SELECT * FROM wa_messages WHERE number = ? ORDER BY at ASC LIMIT 500", [number]);
      return rows.map(toMessage);
    },

    async markRead(number: string): Promise<void> {
      await sql.query("UPDATE wa_messages SET read_at = ? WHERE number = ? AND direction = 'in' AND read_at IS NULL", [now().toISOString(), number]);
    },

    async canReply(number: string): Promise<boolean> {
      const [r] = await sql.query<{ at: string }>("SELECT at FROM wa_messages WHERE number = ? AND direction = 'in' ORDER BY at DESC LIMIT 1", [number]);
      return !!r && now().getTime() - new Date(r.at).getTime() < REPLY_WINDOW_MS;
    },
  };
}

export type WaInbox = ReturnType<typeof createWaInbox>;

/** The parts of Meta's webhook payload we use. */
interface MetaWebhook {
  entry?: { changes?: { field?: string; value?: {
    contacts?: { wa_id?: string; profile?: { name?: string } }[];
    messages?: { id?: string; from?: string; timestamp?: string; type?: string; text?: { body?: string }; button?: { text?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } }; image?: { caption?: string }; document?: { filename?: string; caption?: string } }[];
  } }[] }[];
}

/** Turns a Cloud API webhook into inbound messages (status updates and unknown shapes are skipped). */
export function parseInbound(payload: unknown): Omit<WaMessage, "readAt">[] {
  const out: Omit<WaMessage, "readAt">[] = [];
  for (const entry of (payload as MetaWebhook)?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      const names = new Map((v?.contacts ?? []).map((c) => [c.wa_id ?? "", c.profile?.name ?? ""]));
      for (const m of v?.messages ?? []) {
        if (!m.id || !m.from) continue;
        const type = m.type ?? "unknown";
        const body = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
          ?? m.image?.caption ?? m.document?.caption ?? (m.document?.filename ? `[document] ${m.document.filename}` : `[${type}]`);
        const ts = Number(m.timestamp);
        out.push({ id: m.id, direction: "in", number: m.from, name: names.get(m.from) ?? "", body, type, at: new Date(Number.isFinite(ts) ? ts * 1000 : Date.now()).toISOString() });
      }
    }
  }
  return out;
}

/** Meta signs webhook bodies: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). */
export async function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = header.slice(7).toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
