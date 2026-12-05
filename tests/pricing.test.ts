import { describe, expect, test } from "vitest";
import { annualPrice, priceNote, regionFromCountry, unitPrice } from "@/lib/pricing";
import { SERVICES, serviceById } from "@/lib/catalog";

const flyer = serviceById("cre-flyer")!;
const logo = serviceById("cre-logo")!;
const app = serviceById("int-app")!;

describe("regional pricing", () => {
  test("Zimbabwe flyers: $25 for one, $20 each for 2+", () => {
    expect(unitPrice(flyer, "zw", 1)).toBe(25);
    expect(unitPrice(flyer, "zw", 2)).toBe(20);
    expect(unitPrice(flyer, "zw", 10)).toBe(20);
  });

  test("international keeps the list price", () => {
    expect(unitPrice(flyer, "intl", 1)).toBe(60);
    expect(unitPrice(flyer, "intl", 5)).toBe(60);
    expect(unitPrice(logo, "intl", 1)).toBe(250);
  });

  test("Zimbabwe keeps its local list; international uses market rates", () => {
    expect(unitPrice(logo, "zw", 1)).toBe(120);
    expect(unitPrice(app, "zw", 1)).toBe(1486);
    expect(unitPrice(app, "intl", 1)).toBe(7436);
  });

  test("every service has a Zimbabwe price at or below the international one", () => {
    for (const s of SERVICES) {
      expect(s.regional?.zw?.length, s.id).toBeGreaterThan(0);
      expect(unitPrice(s, "zw", 1), s.id).toBeLessThanOrEqual(s.priceUsd);
    }
  });

  test("describes volume discounts", () => {
    expect(priceNote(flyer, "zw")).toBe("$20 each for 2+");
    expect(priceNote(flyer, "intl")).toBeNull();
  });

  test("maps countries to regions", () => {
    expect(regionFromCountry("ZW")).toBe("zw");
    expect(regionFromCountry("zw")).toBe("zw");
    expect(regionFromCountry("ZA")).toBe("intl");
    expect(regionFromCountry(null)).toBe("intl");
  });

});

describe("motion graphics per 30 seconds", () => {
  test("a 90-second video is three 30s blocks", async () => {
    const { priceBucket } = await import("@/lib/bucket");
    const { maxQtyFor } = await import("@/lib/catalog");
    const motion = serviceById("cre-motion")!;
    expect(motion).toMatchObject({ unit: "each", per: "30s" });
    expect(priceBucket([{ serviceId: "cre-motion", qty: 1 }], SERVICES).total).toBe(600);
    expect(priceBucket([{ serviceId: "cre-motion", qty: 3 }], SERVICES).total).toBe(3 * 450);
    expect(priceBucket([{ serviceId: "cre-motion", qty: 1 }], SERVICES, "zw").total).toBe(250);
    expect(priceBucket([{ serviceId: "cre-motion", qty: 3 }], SERVICES, "zw").total).toBe(3 * 200);
    expect(priceNote(motion, "intl")).toBe("$450 per 30s from 2 blocks");
    expect(maxQtyFor(motion)).toBe(20);
  });
});

describe("price list rules", () => {
  const precise = SERVICES.filter((s) => s.departmentId !== "creative");
  const regions = ["intl", "zw"] as const;

  test("security and intelligence prices are spread apart, so each reads as calculated", () => {
    for (const region of regions) {
      const prices = precise.map((s) => ({ id: s.id, p: unitPrice(s, region, 1) })).sort((a, b) => a.p - b.p);
      for (let i = 1; i < prices.length; i++) {
        expect(prices[i].p - prices[i - 1].p, `${region}: ${prices[i - 1].id} vs ${prices[i].id}`).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test("security and intelligence prices carry a what-you-get line", () => {
    for (const s of precise) expect(s.basis, s.id).toMatch(/\w/);
  });

  test("creative prices are round", () => {
    for (const s of SERVICES.filter((x) => x.departmentId === "creative")) {
      for (const region of regions) {
        for (const tier of s.regional?.[region] ?? [{ minQty: 1, priceUsd: s.priceUsd }]) expect(tier.priceUsd % 5, `${s.id} ${region}`).toBe(0);
      }
    }
  });

  test("retainers come in three plans, and a year costs ten months", () => {
    const retainers = SERVICES.filter((s) => s.unit === "monthly");
    expect(retainers.map((s) => s.id)).toEqual(["sec-watch", "sec-guard", "sec-shield"]);
    const guard = serviceById("sec-guard")!;
    expect(unitPrice(guard, "intl", 1)).toBe(447);
    expect(unitPrice(guard, "zw", 1)).toBe(146);
    expect(annualPrice(guard, "intl")).toBe(4470);
    expect(annualPrice(guard, "zw")).toBe(1460);
    expect(annualPrice(logo, "intl")).toBeNull();
  });
});
