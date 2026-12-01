import { describe, expect, test } from "vitest";
import { createNotifier, describeEvent } from "@/server/notify";
import { cleanParam, toWhatsAppNumber, whatsappClient } from "@/server/whatsapp";
import type { Order } from "@/lib/types";

function fakeMeta(status = 200, reply: unknown = { messages: [{ id: "wamid.1" }] }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return Response.json(reply, { status }); }) as unknown as typeof fetch;
  return { calls, fetcher };
}

const order = {
  trackingCode: "R1V-ABCD-EFGH", client: { name: "Tari Moyo", company: "Moyo Pay", email: "t@x.com", whatsapp: "0771234567" },
  lines: [{ serviceId: "cre-flyer", name: "Flyer", qty: 3, rateUsd: 17 }], depositPct: 50,
} as unknown as Order;

describe("WhatsApp Cloud API client", () => {
  test("sends an approved template with body parameters to Meta", async () => {
    const meta = fakeMeta();
    const wa = whatsappClient({ token: "TOKEN", phoneNumberId: "12345", fetcher: meta.fetcher });
    expect(await wa.sendTemplate("+263 77 123 4567", "r1vle_ops_alert", "en", ["order R1V-1", "line\nbreak  and\ttabs"])).toBe("wamid.1");
    const { url, init } = meta.calls[0];
    expect(url).toBe("https://graph.facebook.com/v23.0/12345/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer TOKEN");
    expect(JSON.parse(String(init.body))).toEqual({
      messaging_product: "whatsapp", recipient_type: "individual", to: "263771234567", type: "template",
      template: { name: "r1vle_ops_alert", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "order R1V-1" }, { type: "text", text: "line break and tabs" }] }] },
    });
  });

  test("surfaces Meta's error and refuses bad numbers", async () => {
    const wa = whatsappClient({ token: "T", phoneNumberId: "1", fetcher: fakeMeta(400, { error: { message: "Template name does not exist", code: 132001 } }).fetcher });
    await expect(wa.sendTemplate("263771234567", "nope", "en", [])).rejects.toThrow(/132001.*Template name does not exist/);
    await expect(wa.sendText("12", "hi")).rejects.toThrow(/Invalid WhatsApp number/);
  });

  test("normalises numbers and template parameters", () => {
    expect(toWhatsAppNumber("0771234567")).toBe("263771234567");
    expect(toWhatsAppNumber("+263 71 361 9305")).toBe("263713619305");
    expect(toWhatsAppNumber("00447700900123")).toBe("447700900123");
    expect(toWhatsAppNumber("abc")).toBeNull();
    expect(cleanParam("a\n\nb\t c     d")).toBe("a b c d");
    expect(cleanParam("")).toBe("-");
    expect(cleanParam("x".repeat(500))).toHaveLength(300);
  });
});

describe("operator alerts", () => {
  test("describe each event in two short lines", () => {
    expect(describeEvent({ kind: "order", order })).toEqual({ headline: "order R1V-ABCD-EFGH from Tari Moyo (Moyo Pay)", details: "3x Flyer; total $51.00, deposit $25.50 due" });
    expect(describeEvent({ kind: "payment", order, amountUsd: 25.5, paymentKind: "deposit", via: "EcoCash" }).headline).toBe("deposit of $25.50 received for R1V-ABCD-EFGH");
  });

  test("never throws when WhatsApp fails, and is off without settings", async () => {
    const failing = createNotifier({ whatsapp: whatsappClient({ token: "T", phoneNumberId: "1", fetcher: fakeMeta(500, {}).fetcher }), to: "263771234567", template: "t", language: "en" });
    expect(await failing.notify({ kind: "test" })).toBe(false);
    const off = createNotifier({ whatsapp: null, to: null, template: "t", language: "en" });
    expect(off.isEnabled).toBe(false);
    expect(await off.notify({ kind: "test" })).toBe(false);
  });
});
