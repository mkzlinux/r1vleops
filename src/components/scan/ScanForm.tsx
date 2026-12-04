"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check as CheckIcon, Close, Search } from "@/components/Icons";
import { waLink } from "@/lib/config";
import type { Check, CheckGroup, CheckStatus } from "@/lib/securityCheck";
import type { ScanResult } from "@/server/siteProbe";

const STEPS = ["Finding the server", "Reading the certificate", "Checking browser protections", "Looking up email records", "Grading"];
const STEP_MS = 1100;

const GROUPS: { id: CheckGroup; label: string }[] = [
  { id: "connection", label: "Connection" },
  { id: "browser", label: "Browser protections" },
  { id: "email", label: "Email spoofing" },
  { id: "disclosure", label: "Disclosure" },
];

const STATUS_LABEL: Record<CheckStatus, string> = { pass: "Pass", warn: "Improve", fail: "Fix", info: "Info" };

const VERDICT: Record<string, string> = {
  A: "Strong. The basics are locked down.",
  B: "Good, with a few gaps worth closing.",
  C: "Average. Attackers look for sites like this.",
  D: "Weak. Several doors are open.",
  F: "Exposed. Fix these before someone else finds them.",
};

type State =
  | { kind: "idle" }
  | { kind: "scanning"; host: string }
  | { kind: "done"; result: ScanResult }
  | { kind: "error"; message: string };

function StatusMark({ status }: { status: CheckStatus }) {
  if (status === "pass") return <span className={`sc-mark ${status}`} aria-hidden><CheckIcon size={14} /></span>;
  if (status === "fail") return <span className={`sc-mark ${status}`} aria-hidden><Close size={14} /></span>;
  return <span className={`sc-mark ${status}`} aria-hidden>{status === "warn" ? "!" : "i"}</span>;
}

function GradeRing({ score, letter }: { score: number; letter: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className={`sc-ring g-${letter}`} role="img" aria-label={`Grade ${letter}, ${score} out of 100`}>
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle cx="60" cy="60" r={r} className="track" />
        <circle cx="60" cy="60" r={r} className="arc" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
      </svg>
      <div className="sc-ring-in">
        <b>{letter}</b>
        <span>{score}/100</span>
      </div>
    </div>
  );
}

function Scanning({ host }: { host: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), STEP_MS);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="sc-scanning" aria-live="polite">
      <div className="sc-radar" aria-hidden><i /><i /><i /></div>
      <p className="mono">{host}</p>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>{s}</li>
        ))}
      </ol>
    </div>
  );
}

function Results({ result, onShare, shared }: { result: ScanResult; onShare: () => void; shared: boolean }) {
  const { grade, checks, host } = result;
  const counts = { fail: 0, warn: 0, pass: 0 };
  for (const c of checks) if (c.status !== "info") counts[c.status]++;
  const message = `Hi R1VLE, I ran your security check on ${host} and got ${grade.letter} (${grade.score}/100). Can you help fix the findings?`;
  return (
    <div className="sc-result">
      <div className="sc-summary">
        <GradeRing score={grade.score} letter={grade.letter} />
        <div className="sc-summary-text">
          <span className="mono">{host}</span>
          <h2>{VERDICT[grade.letter]}</h2>
          <p className="sc-counts">
            <span className="fail">{counts.fail} to fix</span>
            <span className="warn">{counts.warn} to improve</span>
            <span className="pass">{counts.pass} passed</span>
          </p>
          <div className="sc-actions">
            <a className="btn btn-dark" href={waLink(message)} target="_blank" rel="noopener noreferrer">
              <span>Fix it with us</span><span className="arrow"><ArrowUpRight size={16} /></span>
            </a>
            <button type="button" className="sc-share" onClick={onShare}>{shared ? "Link copied" : "Share result"}</button>
          </div>
        </div>
      </div>

      {GROUPS.map((g) => {
        const items = checks.filter((c: Check) => c.group === g.id);
        if (!items.length) return null;
        return (
          <section key={g.id} className="sc-group">
            <h3>{g.label}</h3>
            <ul>
              {items.map((c) => (
                <li key={c.id} className={`sc-item ${c.status}`}>
                  <StatusMark status={c.status} />
                  <div>
                    <p className="t">{c.title} <em>{STATUS_LABEL[c.status]}</em></p>
                    <p className="d">{c.detail}</p>
                    {c.fix && c.status !== "pass" && <p className="f"><b>How to fix:</b> {c.fix}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <div className="sc-upsell">
        <div>
          <p className="ab-kicker light">This was the outside</p>
          <h3>Headers are the front door. A real audit checks the locks, the windows and the people.</h3>
          <p>Our Web Security Audit adds login and session testing, the OWASP Top 10 and a risk-ranked report, with a call to walk you through fixes.</p>
        </div>
        <Link href="/pricing?add=sec-audit" className="btn btn-outline-signal">See the audit</Link>
      </div>
    </div>
  );
}

export function ScanForm() {
  const [domain, setDomain] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [shared, setShared] = useState(false);
  const started = useRef(false);

  const run = useCallback(async (value: string) => {
    const host = value.trim();
    if (!host) return;
    setShared(false);
    setState({ kind: "scanning", host });
    const minDelay = new Promise((r) => setTimeout(r, STEP_MS * 2));
    try {
      const res = await fetch("/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domain: host }) });
      const json = (await res.json()) as { data?: ScanResult; error?: string };
      await minDelay;
      if (!res.ok || !json.data) return setState({ kind: "error", message: json.error ?? "The check didn't finish. Please try again." });
      setState({ kind: "done", result: json.data });
      setDomain(json.data.host);
      window.history.replaceState(null, "", `?d=${encodeURIComponent(json.data.host)}`);
    } catch {
      setState({ kind: "error", message: "Couldn't reach the checker. Check your connection and try again." });
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const d = new URLSearchParams(window.location.search).get("d");
    if (d) {
      setDomain(d);
      void run(d);
    }
  }, [run]);

  const share = async () => {
    if (state.kind !== "done") return;
    const url = `${window.location.origin}/security-check?d=${encodeURIComponent(state.result.host)}`;
    try {
      if (navigator.share) await navigator.share({ title: "Website security check", url });
      else await navigator.clipboard.writeText(url);
      setShared(true);
    } catch {
      /* share sheet dismissed */
    }
  };

  const busy = state.kind === "scanning";
  return (
    <div className="sc">
      <form className="sc-form" onSubmit={(e) => { e.preventDefault(); void run(domain); }}>
        <label htmlFor="sc-domain" className="sr-only">Website address</label>
        <span className="sc-form-ico" aria-hidden><Search size={20} /></span>
        <input
          id="sc-domain"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          placeholder="yourbusiness.co.zw"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={300}
          disabled={busy}
        />
        <button type="submit" className="btn btn-dark" disabled={busy || !domain.trim()}>{busy ? "Checking…" : "Check"}</button>
      </form>
      <p className="sc-note">Free, takes about ten seconds. We only read what your site already shows the public. Only check sites you own or may test.</p>

      {state.kind === "scanning" && <Scanning host={state.host} />}
      {state.kind === "error" && <p className="sc-error" role="alert">{state.message}</p>}
      {state.kind === "done" && <Results result={state.result} onShare={share} shared={shared} />}
    </div>
  );
}
