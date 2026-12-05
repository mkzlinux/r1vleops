import { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import { checkSite, getPortfolio, parseContentRange, readFasta, readZifarm, startOfHarareDay } from "@/server/portfolio";
import type { SqlClient, SqlValue } from "@/server/sql";

const now = new Date("2026-12-05T10:00:00Z");
const DAY = 864e5;

/** The Fasta tables the dashboard reads, with only the columns it uses. */
function fastaDb(): { sql: SqlClient; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE rides (id TEXT, status TEXT, created_at INTEGER, final_fare_cents INTEGER, agreed_fare_cents INTEGER, commission_amount_cents INTEGER);
    CREATE TABLE users (id TEXT, role TEXT, operating_status TEXT, kyc_status TEXT, created_at INTEGER);
    CREATE TABLE paynow_topups (id TEXT, amount_cents INTEGER, credit_applied INTEGER, created_at INTEGER);
    CREATE TABLE wallet_transactions (id TEXT, type TEXT, status TEXT, amount_cents INTEGER);
    CREATE TABLE sos_alerts (id TEXT, status TEXT);
    CREATE TABLE support_tickets (id TEXT, status TEXT);
  `);
  const sql: SqlClient = { async query<T>(q: string, p: readonly SqlValue[] = []) { return db.prepare(q).all(...p) as T[]; } };
  return { sql, db };
}

function fakeFetch(routes: (url: string, init?: RequestInit) => Response): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => routes(String(input), init)) as typeof fetch;
}

describe("startOfHarareDay", () => {
  test("is midnight in Harare (22:00 UTC the day before)", () => {
    expect(new Date(startOfHarareDay(now)).toISOString()).toBe("2026-12-04T22:00:00.000Z");
    expect(new Date(startOfHarareDay(new Date("2026-12-05T23:30:00Z"))).toISOString()).toBe("2026-12-05T22:00:00.000Z");
  });
});

describe("readFasta", () => {
  test("counts rides per window, money in cents and open issues", async () => {
    const { sql, db } = fastaDb();
    const t = now.getTime();
    const ride = db.prepare("INSERT INTO rides VALUES (?, ?, ?, ?, ?, ?)");
    ride.run("r1", "completed", t - 3600e3, 800, 700, 40); // today
    ride.run("r2", "cancelled", t - 2 * DAY, null, null, null); // this week
    ride.run("r3", "completed", t - 20 * DAY, null, 500, 25); // this month, fare falls back to agreed
    ride.run("r4", "completed", t - 40 * DAY, 9999, 9999, 999); // outside 30 days
    const user = db.prepare("INSERT INTO users VALUES (?, ?, ?, ?, ?)");
    user.run("d1", "driver", "online", "approved", t - 40 * DAY);
    user.run("d2", "driver", "offline", "not_submitted", t - DAY);
    user.run("u1", "rider", null, null, t - DAY);
    db.prepare("INSERT INTO paynow_topups VALUES ('p1', 300, 1, ?), ('p2', 500, 0, ?)").run(t - DAY, t - DAY);
    db.exec("INSERT INTO wallet_transactions VALUES ('w1', 'withdrawal', 'pending', -150), ('w2', 'withdrawal', 'completed', -900)");
    db.exec("INSERT INTO sos_alerts VALUES ('s1', 'open'), ('s2', 'resolved')");
    db.exec("INSERT INTO support_tickets VALUES ('t1', 'open')");

    const raw = await readFasta(sql, now);
    expect(raw).toMatchObject({
      rides_today: 1, rides_7d: 2, rides_30d: 3, completed_30d: 2, cancelled_30d: 1,
      fares_30d_cents: 1300, commission_30d_cents: 65,
      drivers: 2, drivers_online: 1, drivers_unverified: 1, riders: 1, new_users_7d: 2,
      topups_30d_cents: 300, withdrawals_pending: 1, withdrawals_pending_cents: 150,
      open_sos: 1, open_tickets: 1, last_activity_ms: t - 3600e3,
    });
  });

  test("an empty database gives zeros and no last activity", async () => {
    const raw = await readFasta(fastaDb().sql, now);
    expect(raw.rides_30d).toBe(0);
    expect(raw.fares_30d_cents).toBe(0);
    expect(raw.last_activity_ms).toBeNull();
  });
});

describe("readZifarm", () => {
  test("reads counts from Content-Range with the key on every request", async () => {
    const seen: string[] = [];
    const counts: Record<string, number> = { organizations: 2, batches: 7, shipments: 3, item_scans: 40, counterfeit_reports: 1 };
    const fetchFn = fakeFetch((url, init) => {
      seen.push(url);
      expect((init?.headers as Record<string, string>).apikey).toBe("svc-key");
      const table = new URL(url).pathname.split("/").pop() ?? "";
      if (init?.method === "HEAD") {
        const n = table === "contact_submissions" ? (url.includes("status=eq.NEW") ? 1 : 5) : counts[table];
        return new Response(null, { status: 200, headers: { "content-range": `*/${n}` } });
      }
      return Response.json([{ created_at: "2026-12-01T09:00:00Z" }]);
    });
    const raw = await readZifarm({ url: "https://zf.supabase.co/", key: "svc-key", fetch: fetchFn }, now);
    expect(raw).toEqual({ organizations: 2, batches: 7, shipments: 3, scans_30d: 40, counterfeit_open: 1, leads_new: 1, leads_30d: 5, last_lead_at: "2026-12-01T09:00:00Z" });
    expect(seen.every((u) => u.startsWith("https://zf.supabase.co/rest/v1/"))).toBe(true);
    expect(seen.some((u) => u.includes("organizations?select=id&status=eq.ACTIVE"))).toBe(true);
  });

  test("fails loudly on an auth error instead of showing zeros", async () => {
    const fetchFn = fakeFetch(() => new Response(null, { status: 401 }));
    await expect(readZifarm({ url: "https://zf.supabase.co", key: "bad", fetch: fetchFn }, now)).rejects.toThrow(/401/);
  });

  test("parseContentRange rejects a missing total", () => {
    expect(parseContentRange("0-0/12")).toBe(12);
    expect(() => parseContentRange("0-0/*")).toThrow();
    expect(() => parseContentRange(null)).toThrow();
  });
});

describe("checkSite", () => {
  test("treats 5xx and network errors as down, other statuses as up", async () => {
    expect((await checkSite("https://a.test", fakeFetch(() => new Response("ok")))).up).toBe(true);
    expect((await checkSite("https://a.test", fakeFetch(() => new Response("", { status: 404 })))).up).toBe(true);
    expect((await checkSite("https://a.test", fakeFetch(() => new Response("", { status: 502 })))).up).toBe(false);
    const failing = (async () => { throw new Error("ECONNREFUSED"); }) as typeof fetch;
    expect(await checkSite("https://a.test", failing)).toEqual({ url: "https://a.test", up: false, status: null, ms: null });
  });
});

describe("getPortfolio", () => {
  test("one failing source becomes an error card and the rest still load", async () => {
    const broken: SqlClient = { async query() { throw new Error("Authentication error"); } };
    const p = await getPortfolio({
      now,
      fetch: fakeFetch(() => new Response("ok")),
      r1vle: async () => ({ orders: [], openDeals: 0 }),
      fastaSql: broken,
      zifarm: null,
    });
    const byId = Object.fromEntries(p.businesses.map((b) => [b.id, b]));
    expect(byId.r1vle.status).toBe("live");
    expect(byId.fasta.status).toBe("error");
    expect(byId.fasta.note).toBe("Could not read Fasta: Authentication error");
    expect(byId.zifarm.status).toBe("not_connected");
    expect(p.businesses.map((b) => b.id)).toEqual(["r1vle", "fasta", "zifarm"]);
  });
});
