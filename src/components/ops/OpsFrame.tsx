"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { isCloudflareBackend, isSupabaseConfigured } from "@/lib/data";
import { Chip, Coin, Film, Plus, Shield, Users, WhatsApp } from "../Icons";
import { Brand } from "../site/SiteChrome";
import { OpsBackground } from "./OpsBackground";

export type OpsNavId = "overview" | "company" | "security" | "intelligence" | "creative" | "deals" | "hq" | "agreements" | "whatsapp" | "new" | "settings";

const NAV: readonly { id: OpsNavId; href: string; label: string; icon: ReactNode }[] = [
  { id: "overview", href: "/ops", label: "Overview", icon: <GridIcon /> },
  { id: "company", href: "/ops/company", label: "Company", icon: <CompanyIcon /> },
  { id: "security", href: "/ops/security", label: "Security", icon: <Shield size={18} /> },
  { id: "intelligence", href: "/ops/intelligence", label: "Intelligence", icon: <Chip size={18} /> },
  { id: "creative", href: "/ops/creative", label: "Creative Studio", icon: <Film size={18} /> },
  { id: "deals", href: "/ops/deals", label: "Deals", icon: <Coin size={18} /> },
  { id: "whatsapp", href: "/ops/whatsapp", label: "WhatsApp", icon: <WhatsApp size={18} /> },
  { id: "agreements", href: "/ops/agreements", label: "Agreements", icon: <DocIcon /> },
  { id: "hq", href: "/ops/hq", label: "Team & HQ", icon: <Users size={18} /> },
];

function GridIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></svg>;
}

function CompanyIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V9l5-3v14M9 20V4l7 3v13M16 20v-8l4 2v6M3 20h18" /></svg>;
}

function DocIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h4" /></svg>;
}

function BellIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>;
}

function LockIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
}

function ExitIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l-4-4 4-4M6 12h10" /></svg>;
}

interface OpsFrameProps {
  readonly active: OpsNavId;
  readonly alerts?: number;
  readonly children: ReactNode;
}

/** Ops shell in the landing page's language: paper page, pill nav, white and metal cards. */
export function OpsFrame({ active, alerts = 0, children }: OpsFrameProps) {
  const isLive = isSupabaseConfigured || isCloudflareBackend;
  return (
    <div className="ops-page">
      <header className="ops-nav">
        <div className="ops-nav-inner">
          <div className="ops-brand"><Brand href="/ops" height={20} /><span className="ops-tag">Ops</span></div>
          <nav className="ops-links" aria-label="Dashboard">
            {NAV.map((n) => (
              <Link key={n.id} href={n.href} className={active === n.id ? "on" : ""} aria-current={active === n.id ? "page" : undefined} title={n.label}>
                {n.icon}<span>{n.label}</span>
              </Link>
            ))}
          </nav>
          <div className="ops-actions">
            <span className={`ops-mode${isLive ? " live" : ""}`}><i />{isLive ? "Live" : "Demo"}</span>
            <Link href="/ops/new" className={`ops-round${active === "new" ? " on" : ""}`} aria-label="New invoice or offer" title="New invoice or offer"><Plus size={18} /></Link>
            <Link href="/ops#requests" className="ops-round" aria-label={`${alerts} new requests`} title="New requests"><BellIcon />{alerts > 0 && <span className="ops-dot">{alerts}</span>}</Link>
            <Link href="/ops/settings" className={`ops-round${active === "settings" ? " on" : ""}`} aria-label="Security settings" title="Security settings"><LockIcon /></Link>
            <Link href="/" className="ops-round hide-sm" aria-label="Public site" title="Public site"><ExitIcon /></Link>
            {isCloudflareBackend
              ? <button type="button" className="ops-avatar" title="Sign out" aria-label="Sign out" onClick={() => { fetch("/api/ops/logout", { method: "POST" }).finally(() => window.location.reload()); }}>R1</button>
              : <span className="ops-avatar" aria-hidden="true">R1</span>}
          </div>
        </div>
      </header>
      <main className="ops-main">{children}</main>
    </div>
  );
}

/** Dark metal feature card with the animated tech background (the dashboard's "hero"). */
export function OpsSky({ accent, strikeTarget, className = "", children }: { accent?: string; strikeTarget?: { readonly x: number; readonly y: number }; className?: string; children: ReactNode }) {
  return (
    <section className={`ops-sky ${className}`}>
      <OpsBackground accent={accent} strikeTarget={strikeTarget} />
      <div className="ops-veil" aria-hidden="true" />
      <div className="ops-sky-body">{children}</div>
    </section>
  );
}
