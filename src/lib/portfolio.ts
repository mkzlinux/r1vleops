// Company view: one card per business R1VLE runs, built from raw counts.
// Pure functions only; the server module (src/server/portfolio.ts) does the reading.
import { formatUsd, orderTotals } from "./orders";
import { summarize } from "./opsStats";
import type { Order } from "./types";

export type BusinessId = "r1vle" | "fasta" | "zifarm";
/** live: trading; prelaunch: built, no customers yet; not_connected: no credentials; error: read failed. */
export type BusinessStatus = "live" | "prelaunch" | "not_connected" | "error";
export type Tone = "good" | "warn" | "bad";

export interface Kpi {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly tone?: Tone;
}

export interface SiteCheck {
  readonly url: string;
  readonly up: boolean;
  readonly status: number | null;
  readonly ms: number | null;
}

export interface BusinessCard {
  readonly id: BusinessId;
  readonly name: string;
  readonly tagline: string;
  readonly status: BusinessStatus;
  readonly note: string;
  readonly kpis: readonly Kpi[];
  readonly alerts: readonly string[];
  readonly site: SiteCheck | null;
  readonly lastActivityAt: string | null;
  /** Money that reached R1VLE in the last 30 days, in USD. */
  readonly revenue30dUsd: number;
}

export interface Portfolio {
  readonly generatedAt: string;
  readonly businesses: readonly BusinessCard[];
  readonly totals: { readonly revenue30dUsd: number; readonly alerts: number; readonly live: number; readonly total: number };
}

export const BUSINESSES: Record<BusinessId, { name: string; tagline: string }> = {
  r1vle: { name: "R1VLE Studio", tagline: "Security, software and creative services" },
  fasta: { name: "Fasta", tagline: "Keke hailing" },
  zifarm: { name: "ZiFarmChain", tagline: "Agri supply-chain traceability" },
};

const DAY_MS = 24 * 3600 * 1000;
const usd = (n: number): string => formatUsd(n).replace(".00", "");
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
const iso = (ms: number | null): string | null => (ms && Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const siteAlert = (id: BusinessId, site: SiteCheck | null): string[] =>
  site && !site.up ? [`${BUSINESSES[id].name} site is down (${site.status ?? "no response"})`] : [];

/** A business we could not read: shown with the reason instead of numbers. */
export function unavailableCard(id: BusinessId, status: "not_connected" | "error", note: string, site: SiteCheck | null): BusinessCard {
  return { id, ...BUSINESSES[id], status, note, kpis: [], alerts: siteAlert(id, site), site, lastActivityAt: null, revenue30dUsd: 0 };
}

// ---------- R1VLE ----------

export function r1vleCard(orders: readonly Order[], openDeals: number, now: Date, site: SiteCheck | null): BusinessCard {
  const s = summarize(orders);
  const since = now.getTime() - 30 * DAY_MS;
  const recent = orders.filter((o) => new Date(o.createdAt).getTime() >= since);
  const collected30d = recent.filter((o) => o.stage !== "awaiting_deposit").reduce((sum, o) => sum + orderTotals(o).deposit, 0);
  const latest = orders.reduce((max, o) => Math.max(max, new Date(o.createdAt).getTime()), 0);
  return {
    id: "r1vle", ...BUSINESSES.r1vle,
    status: "live",
    note: s.active > 0 ? `${plural(s.active, "project")} in production` : "No projects in production",
    kpis: [
      { label: "Open pipeline", value: usd(s.pipelineUsd) },
      { label: "Deposits, 30 days", value: usd(collected30d), tone: collected30d > 0 ? "good" : undefined },
      { label: "New requests", value: String(s.requests), tone: s.requests > 0 ? "warn" : undefined },
      { label: "In production", value: String(s.active) },
      { label: "Delivered", value: String(s.delivered) },
      { label: "Clients", value: String(s.clients) },
    ],
    alerts: [
      ...(s.requests > 0 ? [`${plural(s.requests, "order")} waiting for a deposit`] : []),
      ...(openDeals > 0 ? [`${plural(openDeals, "negotiation")} waiting for a reply`] : []),
      ...siteAlert("r1vle", site),
    ],
    site,
    lastActivityAt: iso(latest),
    revenue30dUsd: collected30d,
  };
}

// ---------- Fasta ----------

/** Aggregates read from the Fasta database (amounts in cents, times in epoch ms). */
export interface FastaRaw {
  readonly rides_today: number;
  readonly rides_7d: number;
  readonly rides_30d: number;
  readonly completed_30d: number;
  readonly cancelled_30d: number;
  readonly fares_30d_cents: number;
  readonly commission_30d_cents: number;
  readonly drivers: number;
  readonly drivers_online: number;
  readonly drivers_unverified: number;
  readonly riders: number;
  readonly new_users_7d: number;
  readonly topups_30d_cents: number;
  readonly withdrawals_pending: number;
  readonly withdrawals_pending_cents: number;
  readonly open_sos: number;
  readonly open_tickets: number;
  readonly last_activity_ms: number | null;
}

const cancelTone = (rate: number): Tone | undefined => (rate > 50 ? "bad" : rate > 25 ? "warn" : undefined);

export function fastaCard(raw: FastaRaw, site: SiteCheck | null): BusinessCard {
  const dollars = (c: number): number => Math.round(c) / 100;
  const cancelRate = raw.rides_30d > 0 ? Math.round((raw.cancelled_30d / raw.rides_30d) * 100) : 0;
  return {
    id: "fasta", ...BUSINESSES.fasta,
    status: raw.rides_30d > 0 || raw.drivers > 0 ? "live" : "prelaunch",
    note: `${raw.drivers_online} of ${plural(raw.drivers, "driver")} online now`,
    kpis: [
      { label: "Rides today", value: String(raw.rides_today) },
      { label: "Rides, 7 days", value: String(raw.rides_7d) },
      { label: "Completed, 30 days", value: `${raw.completed_30d} of ${raw.rides_30d}`, hint: `${cancelRate}% cancelled`, tone: cancelTone(cancelRate) },
      { label: "Fares, 30 days", value: usd(dollars(raw.fares_30d_cents)) },
      { label: "Commission, 30 days", value: usd(dollars(raw.commission_30d_cents)), tone: raw.commission_30d_cents > 0 ? "good" : undefined },
      { label: "Wallet top-ups, 30 days", value: usd(dollars(raw.topups_30d_cents)) },
      { label: "Riders", value: String(raw.riders), hint: `${raw.new_users_7d} new users this week` },
      { label: "Drivers", value: String(raw.drivers), hint: `${raw.drivers_unverified} not verified`, tone: raw.drivers_unverified > 0 ? "warn" : undefined },
    ],
    alerts: [
      ...(raw.open_sos > 0 ? [`${plural(raw.open_sos, "SOS alert")} open`] : []),
      ...(raw.open_tickets > 0 ? [`${plural(raw.open_tickets, "support ticket")} open`] : []),
      ...(raw.withdrawals_pending > 0 ? [`${plural(raw.withdrawals_pending, "driver withdrawal")} to pay (${usd(dollars(raw.withdrawals_pending_cents))})`] : []),
      ...(raw.drivers_unverified > 0 ? [`${plural(raw.drivers_unverified, "driver")} not verified yet`] : []),
      ...siteAlert("fasta", site),
    ],
    site,
    lastActivityAt: iso(raw.last_activity_ms),
    revenue30dUsd: dollars(raw.commission_30d_cents),
  };
}

// ---------- ZiFarmChain ----------

export interface ZifarmRaw {
  readonly organizations: number;
  readonly batches: number;
  readonly shipments: number;
  readonly scans_30d: number;
  readonly counterfeit_open: number;
  readonly leads_new: number;
  readonly leads_30d: number;
  readonly last_lead_at: string | null;
}

export function zifarmCard(raw: ZifarmRaw, site: SiteCheck | null): BusinessCard {
  const isLive = raw.organizations > 0 || raw.batches > 0;
  return {
    id: "zifarm", ...BUSINESSES.zifarm,
    status: isLive ? "live" : "prelaunch",
    note: isLive ? `${plural(raw.organizations, "organisation")} on the network` : "Pre-launch: no organisations onboarded yet",
    kpis: [
      { label: "Organisations", value: String(raw.organizations) },
      { label: "Batches tracked", value: String(raw.batches) },
      { label: "Shipments", value: String(raw.shipments) },
      { label: "Pack scans, 30 days", value: String(raw.scans_30d) },
      { label: "Counterfeit reports", value: String(raw.counterfeit_open), tone: raw.counterfeit_open > 0 ? "bad" : undefined },
      { label: "Leads, 30 days", value: String(raw.leads_30d), hint: `${raw.leads_new} not contacted`, tone: raw.leads_new > 0 ? "warn" : undefined },
    ],
    alerts: [
      ...(raw.counterfeit_open > 0 ? [`${plural(raw.counterfeit_open, "counterfeit report")} to review`] : []),
      ...(raw.leads_new > 0 ? [`${plural(raw.leads_new, "new lead")} to contact`] : []),
      ...siteAlert("zifarm", site),
    ],
    site,
    lastActivityAt: raw.last_lead_at,
    revenue30dUsd: 0,
  };
}

// ---------- Totals ----------

export function buildPortfolio(businesses: readonly BusinessCard[], now: Date): Portfolio {
  return {
    generatedAt: now.toISOString(),
    businesses,
    totals: {
      revenue30dUsd: Math.round(businesses.reduce((sum, b) => sum + b.revenue30dUsd, 0) * 100) / 100,
      alerts: businesses.reduce((sum, b) => sum + b.alerts.length, 0),
      live: businesses.filter((b) => b.status === "live").length,
      total: businesses.length,
    },
  };
}
