// Reads every business for the company view. Read-only: SELECT on Fasta's D1, HEAD/GET counts on
// ZiFarmChain's Supabase REST API, and a GET on each public site. A failing source becomes an
// "error" card; it never blocks the others.
import {
  buildPortfolio, fastaCard, r1vleCard, unavailableCard, zifarmCard,
  type BusinessCard, type FastaRaw, type Portfolio, type SiteCheck, type ZifarmRaw,
} from "@/lib/portfolio";
import type { Order } from "@/lib/types";
import type { SqlClient } from "./sql";

const DAY_MS = 24 * 3600 * 1000;
/** Harare is UTC+2 all year (no daylight saving), so "today" is fixed-offset arithmetic. */
const HARARE_OFFSET_MS = 2 * 3600 * 1000;
const SITE_TIMEOUT_MS = 6000;
const SOURCE_TIMEOUT_MS = 10000;

export const SITES = {
  r1vle: "https://www.r1vle.com",
  fasta: "https://fasta-operations-dashboard.vercel.app",
  zifarm: "https://zifarmchain.com",
} as const;

export function startOfHarareDay(now: Date): number {
  const local = now.getTime() + HARARE_OFFSET_MS;
  return local - (local % DAY_MS) - HARARE_OFFSET_MS;
}

// ---------- Fasta (Cloudflare D1, epoch-ms timestamps, cents) ----------

export const FASTA_SQL = `SELECT
  (SELECT COUNT(*) FROM rides WHERE created_at >= ?1) AS rides_today,
  (SELECT COUNT(*) FROM rides WHERE created_at >= ?2) AS rides_7d,
  (SELECT COUNT(*) FROM rides WHERE created_at >= ?3) AS rides_30d,
  (SELECT COUNT(*) FROM rides WHERE created_at >= ?3 AND status = 'completed') AS completed_30d,
  (SELECT COUNT(*) FROM rides WHERE created_at >= ?3 AND status = 'cancelled') AS cancelled_30d,
  (SELECT COALESCE(SUM(COALESCE(final_fare_cents, agreed_fare_cents, 0)), 0) FROM rides WHERE created_at >= ?3 AND status = 'completed') AS fares_30d_cents,
  (SELECT COALESCE(SUM(commission_amount_cents), 0) FROM rides WHERE created_at >= ?3 AND status = 'completed') AS commission_30d_cents,
  (SELECT COUNT(*) FROM users WHERE role = 'driver') AS drivers,
  (SELECT COUNT(*) FROM users WHERE role = 'driver' AND operating_status = 'online') AS drivers_online,
  (SELECT COUNT(*) FROM users WHERE role = 'driver' AND COALESCE(kyc_status, '') <> 'approved') AS drivers_unverified,
  (SELECT COUNT(*) FROM users WHERE role = 'rider') AS riders,
  (SELECT COUNT(*) FROM users WHERE created_at >= ?2) AS new_users_7d,
  (SELECT COALESCE(SUM(amount_cents), 0) FROM paynow_topups WHERE created_at >= ?3 AND credit_applied = 1) AS topups_30d_cents,
  (SELECT COUNT(*) FROM wallet_transactions WHERE type = 'withdrawal' AND status = 'pending') AS withdrawals_pending,
  (SELECT COALESCE(SUM(ABS(amount_cents)), 0) FROM wallet_transactions WHERE type = 'withdrawal' AND status = 'pending') AS withdrawals_pending_cents,
  (SELECT COUNT(*) FROM sos_alerts WHERE COALESCE(status, '') NOT IN ('resolved', 'closed', 'cancelled')) AS open_sos,
  (SELECT COUNT(*) FROM support_tickets WHERE COALESCE(status, '') NOT IN ('resolved', 'closed')) AS open_tickets,
  (SELECT MAX(created_at) FROM rides) AS last_activity_ms`;

export async function readFasta(sql: SqlClient, now: Date): Promise<FastaRaw> {
  const day = startOfHarareDay(now);
  const rows = await sql.query<Record<keyof FastaRaw, number | null>>(FASTA_SQL, [day, now.getTime() - 7 * DAY_MS, now.getTime() - 30 * DAY_MS]);
  const row = rows[0];
  if (!row) throw new Error("Fasta returned no data.");
  const n = (v: number | null | undefined): number => Number(v ?? 0);
  return {
    rides_today: n(row.rides_today), rides_7d: n(row.rides_7d), rides_30d: n(row.rides_30d),
    completed_30d: n(row.completed_30d), cancelled_30d: n(row.cancelled_30d),
    fares_30d_cents: n(row.fares_30d_cents), commission_30d_cents: n(row.commission_30d_cents),
    drivers: n(row.drivers), drivers_online: n(row.drivers_online), drivers_unverified: n(row.drivers_unverified),
    riders: n(row.riders), new_users_7d: n(row.new_users_7d), topups_30d_cents: n(row.topups_30d_cents),
    withdrawals_pending: n(row.withdrawals_pending), withdrawals_pending_cents: n(row.withdrawals_pending_cents),
    open_sos: n(row.open_sos), open_tickets: n(row.open_tickets),
    last_activity_ms: row.last_activity_ms == null ? null : Number(row.last_activity_ms),
  };
}

// ---------- ZiFarmChain (Supabase PostgREST) ----------

export interface SupabaseSource {
  readonly url: string;
  readonly key: string;
  readonly fetch: typeof fetch;
}

/** Row count from PostgREST's Content-Range header ("0-0/42" or "*\/42"). */
export function parseContentRange(header: string | null): number {
  const total = header?.split("/")[1];
  const n = total && total !== "*" ? Number(total) : NaN;
  if (!Number.isFinite(n)) throw new Error("ZiFarmChain did not return a count.");
  return n;
}

export async function readZifarm(src: SupabaseSource, now: Date): Promise<ZifarmRaw> {
  const base = src.url.replace(/\/+$/, "");
  const headers = { apikey: src.key, Authorization: `Bearer ${src.key}` };
  const since = encodeURIComponent(new Date(now.getTime() - 30 * DAY_MS).toISOString());
  const count = async (table: string, filter = ""): Promise<number> => {
    const res = await src.fetch(`${base}/rest/v1/${table}?select=id${filter}`, { method: "HEAD", headers: { ...headers, Prefer: "count=exact" }, cache: "no-store", redirect: "error" });
    if (!res.ok) throw new Error(`ZiFarmChain ${table}: ${res.status}`);
    return parseContentRange(res.headers.get("content-range"));
  };
  const lastLead = async (): Promise<string | null> => {
    const res = await src.fetch(`${base}/rest/v1/contact_submissions?select=created_at&order=created_at.desc&limit=1`, { headers, cache: "no-store", redirect: "error" });
    if (!res.ok) throw new Error(`ZiFarmChain contact_submissions: ${res.status}`);
    const rows = (await res.json()) as { created_at?: string }[];
    return rows[0]?.created_at ?? null;
  };
  const [organizations, batches, shipments, scans_30d, counterfeit_open, leads_new, leads_30d, last_lead_at] = await Promise.all([
    count("organizations", "&status=eq.ACTIVE"),
    count("batches"),
    count("shipments"),
    count("item_scans", `&scanned_at=gte.${since}`),
    count("counterfeit_reports", "&status=in.(NEW,REVIEWING)"),
    count("contact_submissions", "&status=eq.NEW"),
    count("contact_submissions", `&created_at=gte.${since}`),
    lastLead(),
  ]);
  return { organizations, batches, shipments, scans_30d, counterfeit_open, leads_new, leads_30d, last_lead_at };
}

// ---------- Sites ----------

export async function checkSite(url: string, fetchFn: typeof fetch): Promise<SiteCheck> {
  const started = Date.now();
  try {
    const res = await fetchFn(url, { method: "GET", redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(SITE_TIMEOUT_MS) });
    void res.body?.cancel();
    return { url, up: res.status < 500, status: res.status, ms: Date.now() - started };
  } catch {
    return { url, up: false, status: null, ms: null };
  }
}

// ---------- Assembly ----------

export interface PortfolioDeps {
  readonly now: Date;
  readonly fetch: typeof fetch;
  readonly r1vle: () => Promise<{ orders: readonly Order[]; openDeals: number }>;
  readonly fastaSql: SqlClient | null;
  readonly zifarm: SupabaseSource | null;
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : "Unknown error");

function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} took too long to answer.`)), SOURCE_TIMEOUT_MS); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

async function settle(build: () => Promise<BusinessCard>, fallback: (msg: string) => BusinessCard): Promise<BusinessCard> {
  try {
    return await build();
  } catch (err: unknown) {
    return fallback(reason(err));
  }
}

export async function getPortfolio(deps: PortfolioDeps): Promise<Portfolio> {
  const { now, fastaSql, zifarm } = deps;
  const [r1Site, fastaSite, zfSite] = await Promise.all([SITES.r1vle, SITES.fasta, SITES.zifarm].map((u) => checkSite(u, deps.fetch)));
  const cards = await Promise.all([
    settle(async () => { const r = await withTimeout(deps.r1vle(), "R1VLE"); return r1vleCard(r.orders, r.openDeals, now, r1Site); },
      (m) => unavailableCard("r1vle", "error", m, r1Site)),
    fastaSql
      ? settle(async () => fastaCard(await withTimeout(readFasta(fastaSql, now), "Fasta"), fastaSite),
        (m) => unavailableCard("fasta", "error", `Could not read Fasta: ${m}`, fastaSite))
      : Promise.resolve(unavailableCard("fasta", "not_connected", "Fasta database is not connected.", fastaSite)),
    zifarm
      ? settle(async () => zifarmCard(await withTimeout(readZifarm(zifarm, now), "ZiFarmChain"), zfSite),
        (m) => unavailableCard("zifarm", "error", `Could not read ZiFarmChain: ${m}`, zfSite))
      : Promise.resolve(unavailableCard("zifarm", "not_connected", "Add ZIFARM_SUPABASE_KEY in Vercel to show ZiFarmChain numbers.", zfSite)),
  ]);
  return buildPortfolio(cards, now);
}
