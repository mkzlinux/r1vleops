import { describe, expect, test } from "vitest";
import { seedOrders } from "@/lib/data/seed";
import { buildPortfolio, fastaCard, r1vleCard, unavailableCard, zifarmCard, type FastaRaw, type ZifarmRaw } from "@/lib/portfolio";

const up = { url: "https://example.com", up: true, status: 200, ms: 120 };
const down = { url: "https://example.com", up: false, status: 503, ms: 90 };

const fasta: FastaRaw = {
  rides_today: 2, rides_7d: 18, rides_30d: 20, completed_30d: 4, cancelled_30d: 16,
  fares_30d_cents: 2460, commission_30d_cents: 203, drivers: 4, drivers_online: 3, drivers_unverified: 1,
  riders: 5, new_users_7d: 4, topups_30d_cents: 200, withdrawals_pending: 1, withdrawals_pending_cents: 100,
  open_sos: 0, open_tickets: 0, last_activity_ms: Date.UTC(2026, 11, 4, 10),
};

const zifarm: ZifarmRaw = { organizations: 0, batches: 0, shipments: 0, scans_30d: 0, counterfeit_open: 0, leads_new: 1, leads_30d: 1, last_lead_at: "2026-11-30T08:00:00Z" };

const kpi = (card: { kpis: readonly { label: string; value: string; tone?: string }[] }, label: string) => card.kpis.find((k) => k.label === label);

describe("fasta card", () => {
  test("converts cents to dollars and reports commission as revenue", () => {
    const card = fastaCard(fasta, up);
    expect(kpi(card, "Fares, 30 days")?.value).toBe("$24.60");
    expect(kpi(card, "Commission, 30 days")?.value).toBe("$2.03");
    expect(card.revenue30dUsd).toBe(2.03);
    expect(card.status).toBe("live");
    expect(card.note).toBe("3 of 4 drivers online now");
  });

  test("flags a cancellation rate over half as bad", () => {
    const completed = kpi(fastaCard(fasta, up), "Completed, 30 days");
    expect(completed?.value).toBe("4 of 20");
    expect(completed?.tone).toBe("bad");
  });

  test("raises alerts for safety, money owed and unverified drivers", () => {
    const card = fastaCard({ ...fasta, open_sos: 1, open_tickets: 2 }, down);
    expect(card.alerts).toEqual([
      "1 SOS alert open",
      "2 support tickets open",
      "1 driver withdrawal to pay ($1)",
      "1 driver not verified yet",
      "Fasta site is down (503)",
    ]);
  });

  test("an empty database reads as pre-launch with no alerts", () => {
    const empty = Object.fromEntries(Object.keys(fasta).map((k) => [k, 0])) as unknown as FastaRaw;
    const card = fastaCard({ ...empty, last_activity_ms: null }, up);
    expect(card.status).toBe("prelaunch");
    expect(card.alerts).toEqual([]);
    expect(card.lastActivityAt).toBeNull();
  });
});

describe("zifarm card", () => {
  test("is pre-launch until an organisation or batch exists", () => {
    expect(zifarmCard(zifarm, up).status).toBe("prelaunch");
    expect(zifarmCard({ ...zifarm, organizations: 2 }, up).status).toBe("live");
  });

  test("asks for new leads and counterfeit reports to be handled", () => {
    expect(zifarmCard({ ...zifarm, counterfeit_open: 3 }, up).alerts).toEqual(["3 counterfeit reports to review", "1 new lead to contact"]);
  });
});

describe("r1vle card", () => {
  test("summarises the order book and counts recent deposits as revenue", () => {
    const orders = seedOrders();
    const latest = Math.max(...orders.map((o) => new Date(o.createdAt).getTime()));
    const card = r1vleCard(orders, 2, new Date(latest + 1000), up);
    expect(kpi(card, "Open pipeline")?.value).toBe("$2,975");
    expect(kpi(card, "New requests")?.value).toBe("1");
    expect(card.alerts).toEqual(["1 order waiting for a deposit", "2 negotiations waiting for a reply"]);
    expect(card.revenue30dUsd).toBeGreaterThan(0);
  });

  test("ignores deposits older than 30 days", () => {
    const orders = seedOrders();
    const latest = Math.max(...orders.map((o) => new Date(o.createdAt).getTime()));
    expect(r1vleCard(orders, 0, new Date(latest + 31 * 864e5), up).revenue30dUsd).toBe(0);
  });
});

describe("portfolio totals", () => {
  test("adds revenue and alerts across businesses and counts the live ones", () => {
    const p = buildPortfolio([
      fastaCard(fasta, up),
      zifarmCard(zifarm, up),
      unavailableCard("r1vle", "error", "D1 unreachable", down),
    ], new Date("2026-12-05T10:00:00Z"));
    expect(p.totals.revenue30dUsd).toBe(2.03);
    expect(p.totals.live).toBe(1);
    expect(p.totals.total).toBe(3);
    expect(p.totals.alerts).toBe(2 + 1 + 1);
    expect(p.generatedAt).toBe("2026-12-05T10:00:00.000Z");
  });
});
