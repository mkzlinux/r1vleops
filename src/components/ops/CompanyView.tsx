"use client";

import { useCallback, useEffect, useState } from "react";
import { formatUsd } from "@/lib/orders";
import type { BusinessCard, BusinessStatus, Portfolio } from "@/lib/portfolio";
import { OpsFrame, OpsSky } from "./OpsFrame";
import "./company.css";

const REFRESH_MS = 60_000;

const STATUS_LABEL: Record<BusinessStatus, string> = {
  live: "Live",
  prelaunch: "Pre-launch",
  not_connected: "Not connected",
  error: "Can't read",
};

const usd = (n: number): string => formatUsd(n).replace(".00", "");

function since(iso: string | null, now: Date): string {
  if (!iso) return "No activity yet";
  const mins = Math.round((now.getTime() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function headline(p: Portfolio): string {
  if (p.totals.alerts === 0) return "Everything is running. Nothing needs you.";
  return `${p.totals.alerts} thing${p.totals.alerts === 1 ? "" : "s"} need${p.totals.alerts === 1 ? "s" : ""} you today.`;
}

function SitePill({ card }: { card: BusinessCard }) {
  if (!card.site) return null;
  const host = new URL(card.site.url).host.replace(/^www\./, "");
  return (
    <a className={`co-site${card.site.up ? " up" : " down"}`} href={card.site.url} target="_blank" rel="noopener noreferrer">
      <i />{host} · {card.site.up ? `${card.site.ms} ms` : card.site.status ? `down (${card.site.status})` : "no response"}
    </a>
  );
}

function BusinessPanel({ card, now }: { card: BusinessCard; now: Date }) {
  return (
    <article className={`co-card co-${card.id}`} aria-labelledby={`co-${card.id}-name`}>
      <header className="co-card-head">
        <span className="co-mark" aria-hidden="true">{card.name.slice(0, 2)}</span>
        <div className="co-grow">
          <h3 id={`co-${card.id}-name`}>{card.name}</h3>
          <small>{card.tagline}</small>
        </div>
        <span className={`co-status s-${card.status}`}>{STATUS_LABEL[card.status]}</span>
      </header>
      <p className="co-note">{card.note}</p>
      {card.kpis.length > 0 && (
        <dl className="co-kpis">
          {card.kpis.map((k) => (
            <div key={k.label} className={k.tone ? `t-${k.tone}` : undefined}>
              <dt>{k.label}</dt>
              <dd>{k.value}</dd>
              {k.hint && <small>{k.hint}</small>}
            </div>
          ))}
        </dl>
      )}
      {card.alerts.length > 0 && (
        <ul className="co-alerts" aria-label={`${card.name} needs attention`}>
          {card.alerts.map((a) => <li key={a}>{a}</li>)}
        </ul>
      )}
      <footer className="co-foot">
        <SitePill card={card} />
        <span className="dim">Last activity: {since(card.lastActivityAt, now)}</span>
      </footer>
    </article>
  );
}

export function CompanyView() {
  const [data, setData] = useState<Portfolio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/ops/portfolio", { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as { data?: Portfolio; error?: string };
      if (!res.ok || !body.data) throw new Error(body.error ?? `Request failed (${res.status})`);
      setData(body.data);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load the company view.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => { void load(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const now = data ? new Date(data.generatedAt) : new Date();
  const alerts = data?.businesses.flatMap((b) => b.alerts.map((a) => ({ business: b.name, text: a }))) ?? [];

  return (
    <OpsFrame active="company" alerts={data?.totals.alerts ?? 0}>
      <div className="ops-head">
        <div>
          <span className="eyebrow">R1VLE group · {data ? `${data.totals.live} of ${data.totals.total} businesses live` : "Loading"}</span>
          <h2 className="ops-title">One company, <span className="accent mark">every business.</span></h2>
        </div>
        <button type="button" className="btn btn-dark" onClick={() => void load()} disabled={isLoading}>
          <span>{isLoading ? "Refreshing…" : "Refresh"}</span>
        </button>
      </div>

      <OpsSky className="co-hero">
        <span className="ops-chip"><i />Company pulse</span>
        <h1>{data ? headline(data) : error ? "Couldn't load the company view." : "Reading every business…"}</h1>
        <p>{error ?? (data ? `${usd(data.totals.revenue30dUsd)} reached R1VLE in the last 30 days: studio deposits plus Fasta commission.` : "R1VLE, Fasta and ZiFarmChain in one place.")}</p>
        {alerts.length > 0 && (
          <ul className="co-needs" aria-label="Needs you">
            {alerts.map((a) => <li key={a.business + a.text}><b>{a.business}</b>{a.text}</li>)}
          </ul>
        )}
      </OpsSky>

      <section className="co-grid" aria-label="Businesses">
        {data?.businesses.map((b) => <BusinessPanel key={b.id} card={b} now={now} />)}
      </section>

      {data && <p className="dim co-updated">Updated {new Date(data.generatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}. Refreshes every minute.</p>}
    </OpsFrame>
  );
}
