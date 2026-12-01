import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { createClientMessenger } from "@/server/clientMessages";
import { createWaInbox, parseInbound, verifyMetaSignature } from "@/server/waInbox";
import type { WhatsAppClient } from "@/server/whatsapp";
import type { Order } from "@/lib/types";
import type { Quote } from "@/lib/quotes";
import { sqliteClient } from "./helpers";

function recorder() {
  const sent: { to: string; name: string; params: readonly string[] }[] = [];
  const wa = {
    sendTemplate: async (to: string, name: string, _lang: string, params: readonly string[]) => { sent.push({ to, name, params }); return "wamid.x"; },
    sendText: async () => "wamid.t",
  } as unknown as WhatsAppClient;
  return { sent, wa };
}

const optedIn = { name: "Tari Moyo", company: "", email: "t@x.com", whatsapp: "0771234567", whatsappUpdates: true };
const order = { trackingCode: "R1V-ABCD-EFGH", invoiceNo: "R1VLE-INV-2026-005", client: optedIn, lines: [{ serviceId: "cre-logo", name: "Logo", qty: 1, rateUsd: 243 }], depositPct: 50, stage: "in_progress", progress: 40 } as unknown as Order;

describe("client WhatsApp updates", () => {
  test("invoice, payment and progress messages go to opted-in clients with the right variables", async () => {
    const { sent, wa } = recorder();
    const m = createClientMessenger({ whatsapp: wa, isEnabled: true, siteUrl: "https://r1vle.co.zw", language: "en" });
    expect(await m.invoice(order)).toBe(true);
    expect(sent[0]).toEqual({ to: "263771234567", name: "r1vle_invoice", params: ["Tari", "R1VLE-INV-2026-005", "$243.00", "$121.50", "https://r1vle.co.zw/invoice/R1V-ABCD-EFGH"] });
    await m.paymentReceived(order, 121.5, "deposit");
    expect(sent[1].params).toEqual(["Tari", "deposit", "$121.50", "R1VLE-INV-2026-005", "https://r1vle.co.zw/invoice/R1V-ABCD-EFGH"]);
    await m.progress(order, "First logo concepts are ready.");
    expect(sent[2].params[2]).toBe("In progress. First logo concepts are ready.");
    expect(sent[2].params[3]).toBe("40%");
  });

  test("no consent, switched off, or a bad number means no message", async () => {
    const { sent, wa } = recorder();
    const on = createClientMessenger({ whatsapp: wa, isEnabled: true, siteUrl: "https://x", language: "en" });
    expect(await on.invoice({ ...order, client: { ...optedIn, whatsappUpdates: undefined } } as Order)).toBe(false);
    expect(await on.invoice({ ...order, client: { ...optedIn, whatsapp: "123" } } as Order)).toBe(false);
    const off = createClientMessenger({ whatsapp: wa, isEnabled: false, siteUrl: "https://x", language: "en" });
    expect(await off.invoice(order)).toBe(false);
    expect(sent).toHaveLength(0);
  });

  test("ticket replies mention the offer, and a failing send never throws", async () => {
    const { sent, wa } = recorder();
    const m = createClientMessenger({ whatsapp: wa, isEnabled: true, siteUrl: "https://x", language: "en" });
    await m.ticketReply({ code: "R1Q-AAAA-BBBB", client: optedIn, status: "countered", offerTotal: 400, reply: "Meet halfway?" } as unknown as Quote);
    expect(sent[0].params).toEqual(["Tari", "R1Q-AAAA-BBBB", "our price is $400.00. Meet halfway?", "https://x/quote/R1Q-AAAA-BBBB"]);
    const broken = createClientMessenger({ whatsapp: { sendTemplate: async () => { throw new Error("131026"); } } as unknown as WhatsAppClient, isEnabled: true, siteUrl: "https://x", language: "en" });
    expect(await broken.invoice(order)).toBe(false);
  });
});

const webhook = (id: string, ts = "1796112000") => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: "263771234567", profile: { name: "Tari" } }], messages: [{ id, from: "263771234567", timestamp: ts, type: "text", text: { body: "Hi, is the logo ready?" } }] } }] }],
});

describe("incoming WhatsApp webhook", () => {
  test("only accepts bodies signed with the app secret", async () => {
    const raw = JSON.stringify(webhook("wamid.1"));
    const sig = "sha256=" + createHmac("sha256", "app-secret").update(raw).digest("hex");
    expect(await verifyMetaSignature(raw, sig, "app-secret")).toBe(true);
    expect(await verifyMetaSignature(raw + " ", sig, "app-secret")).toBe(false);
    expect(await verifyMetaSignature(raw, sig, "other-secret")).toBe(false);
    expect(await verifyMetaSignature(raw, null, "app-secret")).toBe(false);
    expect(await verifyMetaSignature(raw, sig, "")).toBe(false);
  });

  test("parses messages, ignores status updates, and stores each message once", async () => {
    const parsed = parseInbound(webhook("wamid.1"));
    expect(parsed).toEqual([{ id: "wamid.1", direction: "in", number: "263771234567", name: "Tari", body: "Hi, is the logo ready?", type: "text", at: new Date(1796112000 * 1000).toISOString() }]);
    expect(parseInbound({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.9", status: "read" }] } }] }] })).toEqual([]);
    expect(parseInbound("garbage")).toEqual([]);

    const now = () => new Date(1796112000 * 1000 + 60_000);
    const inbox = createWaInbox(sqliteClient(), now);
    expect(await inbox.record(parsed[0])).toBe(true);
    expect(await inbox.record(parsed[0])).toBe(false); // Meta retry
    const [t] = await inbox.threads();
    expect(t).toMatchObject({ number: "263771234567", name: "Tari", unread: 1, canReply: true });
    await inbox.markRead("263771234567");
    expect((await inbox.threads())[0].unread).toBe(0);
  });

  test("free-text replies are only allowed within 24 hours of the client's last message", async () => {
    const clock = { t: new Date(1796112000 * 1000) };
    const inbox = createWaInbox(sqliteClient(), () => clock.t);
    expect(await inbox.canReply("263771234567")).toBe(false);
    await inbox.record(parseInbound(webhook("wamid.2"))[0]);
    expect(await inbox.canReply("263771234567")).toBe(true);
    clock.t = new Date(clock.t.getTime() + 25 * 60 * 60 * 1000);
    expect(await inbox.canReply("263771234567")).toBe(false);
  });
});
