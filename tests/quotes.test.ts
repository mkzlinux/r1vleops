import { describe, expect, test } from "vitest";
import { SERVICES } from "@/lib/catalog";
import { buildQuote, canCheckoutQuote, discountLine, isValidQuoteCode, respondToQuote, validateQuoteRequest } from "@/lib/quotes";

const client = { name: "Tari Moyo", company: "", email: "tari@example.com", whatsapp: "+263771234567" };
const request = { client, items: [{ serviceId: "cre-logo", qty: 1 }, { serviceId: "cre-flyer", qty: 4 }], region: "intl" as const, proposedTotal: 300, note: "Startup budget" };
const T0 = new Date("2026-11-28T09:00:00Z");
let seq = 0;
const random = () => ((seq = (seq * 9301 + 49297) % 233280) / 233280);

describe("negotiation tickets", () => {
  test("validates the request: details, items and a sensible budget", () => {
    expect(validateQuoteRequest(request, 490)).toEqual([]);
    expect(validateQuoteRequest({ ...request, proposedTotal: 0 }, 490).join()).toMatch(/budget/i);
    expect(validateQuoteRequest({ ...request, proposedTotal: 600 }, 490).join()).toMatch(/less than/i);
    expect(validateQuoteRequest({ ...request, items: [] }, 0).join()).toMatch(/at least one/i);
    expect(validateQuoteRequest({ ...request, client: { ...client, email: "x" } }, 490).join()).toMatch(/email/i);
  });

  test("prices the bucket server-side and opens with a ticket code", () => {
    const q = buildQuote(request, { services: SERVICES, now: T0, random });
    expect(q.listTotal).toBe(250 + 4 * 60);
    expect(q.proposedTotal).toBe(300);
    expect(q.status).toBe("open");
    expect(isValidQuoteCode(q.code)).toBe(true);
    expect(canCheckoutQuote(q, T0)).toBe(false);
  });

  test("operator can accept, counter or decline; an offer is valid for 14 days", () => {
    const q = buildQuote(request, { services: SERVICES, now: T0, random });
    const accepted = respondToQuote(q, { action: "accept", message: "Deal" }, T0);
    expect(accepted).toMatchObject({ status: "accepted", offerTotal: 300, reply: "Deal" });
    const countered = respondToQuote(q, { action: "counter", amount: 400, message: "Meet halfway?" }, T0);
    expect(countered).toMatchObject({ status: "countered", offerTotal: 400 });
    expect(canCheckoutQuote(countered, new Date("2026-12-10T00:00:00Z"))).toBe(true);
    expect(canCheckoutQuote(countered, new Date("2026-12-13T00:00:00Z"))).toBe(false);
    const declined = respondToQuote(q, { action: "decline", message: "Can't go that low" }, T0);
    expect(declined.status).toBe("declined");
    expect(canCheckoutQuote(declined, T0)).toBe(false);
  });

  test("counter must sit between the client's budget and the list price", () => {
    const q = buildQuote(request, { services: SERVICES, now: T0, random });
    expect(() => respondToQuote(q, { action: "counter", amount: 1000, message: "" }, T0)).toThrow(/list price/i);
    expect(() => respondToQuote(q, { action: "counter", amount: 0, message: "" }, T0)).toThrow();
  });

  test("the agreed price becomes a discount line against current prices", () => {
    const q = respondToQuote(buildQuote(request, { services: SERVICES, now: T0, random }), { action: "counter", amount: 400, message: "" }, T0);
    expect(discountLine(q, 490)).toEqual({ serviceId: "negotiated-discount", name: `Negotiated price (${q.code})`, qty: 1, rateUsd: -90 });
    expect(discountLine(q, 380)).toBeNull();
  });
});

import { adjustmentLine, buildOffer } from "@/lib/quotes";

describe("operator-made offers and invoices", () => {
  test("an agreed total becomes a negative adjustment line; none when at or above list", () => {
    expect(adjustmentLine(475, 400, "Agreed price")).toEqual({ serviceId: "price-adjustment", name: "Agreed price", qty: 1, rateUsd: -75 });
    expect(adjustmentLine(475, 475, "x")).toBeNull();
    expect(() => adjustmentLine(475, 0, "x")).toThrow();
  });

  test("an operator offer starts accepted at the chosen price, valid 14 days", () => {
    const now = new Date("2026-11-28T09:00:00Z");
    const q = buildOffer({ client, items: [{ serviceId: "cre-logo", qty: 1 }], region: "zw", note: "Walk-in client" }, { offerTotal: null, message: "As discussed" }, { services: SERVICES, now, random });
    expect(q).toMatchObject({ status: "accepted", listTotal: 120, offerTotal: 120, reply: "As discussed" });
    expect(canCheckoutQuote(q, now)).toBe(true);
    const cheaper = buildOffer({ client, items: [{ serviceId: "cre-flyer", qty: 4 }], region: "intl", note: "" }, { offerTotal: 200, message: "" }, { services: SERVICES, now, random });
    expect(cheaper.offerTotal).toBe(200);
    expect(() => buildOffer({ client, items: [{ serviceId: "cre-logo", qty: 1 }], region: "intl", note: "" }, { offerTotal: 999, message: "" }, { services: SERVICES, now, random })).toThrow(/list/i);
  });
});

import { buildCustomQuote, validateCustomRequest } from "@/lib/quotes";

describe("custom requests (things not on the price list)", () => {
  const req = { client, title: "Drone light show visuals", description: "3D visuals for a 200-drone show at a product launch in Harare.", departmentId: "creative" as const, budget: 1800, timeline: "6 weeks", region: "intl" as const };
  const now = new Date("2026-11-28T09:00:00Z");

  test("validates title, description and an optional budget", () => {
    expect(validateCustomRequest(req)).toEqual([]);
    expect(validateCustomRequest({ ...req, budget: null })).toEqual([]);
    expect(validateCustomRequest({ ...req, title: "x" }).join()).toMatch(/title/i);
    expect(validateCustomRequest({ ...req, description: "short" }).join()).toMatch(/describe/i);
    expect(validateCustomRequest({ ...req, budget: -5 }).join()).toMatch(/budget/i);
  });

  test("opens as a custom ticket with no list price; any counter-offer is allowed", () => {
    const q = buildCustomQuote(req, { now, random });
    expect(q).toMatchObject({ kind: "custom", title: "Drone light show visuals", departmentId: "creative", listTotal: 0, proposedTotal: 1800, status: "open", lines: [] });
    expect(isValidQuoteCode(q.code)).toBe(true);
    expect(respondToQuote(q, { action: "counter", amount: 2400, message: "Includes 3 revisions" }, now)).toMatchObject({ status: "countered", offerTotal: 2400 });
    expect(respondToQuote(q, { action: "accept", message: "" }, now).offerTotal).toBe(1800);
  });

  test("with no budget, accepting needs a price: counter instead", () => {
    const q = buildCustomQuote({ ...req, budget: null }, { now, random });
    expect(q.proposedTotal).toBe(0);
    expect(() => respondToQuote(q, { action: "accept", message: "" }, now)).toThrow(/counter/i);
  });

  test("checks out as a single custom line at the agreed price", () => {
    const q = respondToQuote(buildCustomQuote(req, { now, random }), { action: "counter", amount: 2400, message: "" }, now);
    expect(customOrderLine(q)).toEqual({ serviceId: "custom", name: "Custom: Drone light show visuals", qty: 1, rateUsd: 2400 });
  });
});

import { customOrderLine } from "@/lib/quotes";
