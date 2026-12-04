// Pure grading logic for the free website security check. No network here:
// src/server/siteProbe.ts collects what a site shows publicly, this file judges it.
import { isIP } from "node:net";

export type CheckStatus = "pass" | "warn" | "fail" | "info";
export type CheckGroup = "connection" | "browser" | "email" | "disclosure";

export interface Check {
  id: string;
  group: CheckGroup;
  title: string;
  status: CheckStatus;
  detail: string;
  fix?: string;
  weight: number;
}

export type Target = { ok: true; host: string } | { ok: false; error: string };
export type Headers = Readonly<Record<string, string | undefined>>;

const BLOCKED_SUFFIXES = [".local", ".internal", ".localhost", ".home.arpa", ".lan", ".corp", ".test", ".example", ".invalid", ".onion", ".intranet"];
const MAX_HOST = 253;
const MAX_LABEL = 63;
const HSTS_MIN_SECONDS = 180 * 24 * 3600;
const CERT_WARN_DAYS = 14;
const DAY_MS = 24 * 3600 * 1000;

const bad = (error: string): Target => ({ ok: false, error });

/** Turns whatever the visitor typed into a public hostname, or explains why not. */
export function normalizeTarget(input: string): Target {
  const raw = input.trim();
  if (!raw || raw.length > 300) return bad("Enter a website address, like example.co.zw.");
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return bad("That doesn't look like a website address.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return bad("Only website addresses can be checked.");
  if (url.username || url.password) return bad("Leave out any username or password.");
  if (url.port) return bad("Only standard web ports can be checked.");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || isIP(host)) return bad("Enter a domain name, not an IP address.");
  if (host.length > MAX_HOST) return bad("That name is too long.");
  const labels = host.split(".");
  if (labels.length < 2) return bad("Enter a full domain, like example.co.zw.");
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return bad("Only public websites can be checked.");
  const labelOk = (l: string) => l.length > 0 && l.length <= MAX_LABEL && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(l);
  if (!labels.every(labelOk)) return bad("That doesn't look like a valid domain.");
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) return bad("That doesn't look like a valid domain.");
  return { ok: true, host };
}

function ipv4Public(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function expandIpv6(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const p = v4[1].split(".").map(Number);
    s = s.slice(0, -v4[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const fill = s.includes("::") ? 8 - h.length - t.length : 0;
  const parts = [...h, ...Array<string>(Math.max(fill, 0)).fill("0"), ...t];
  if (parts.length !== 8) return null;
  return parts.map((x) => parseInt(x, 16));
}

/** True only for globally routable unicast addresses. Used to refuse probes into private networks. */
export function isPublicIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return ipv4Public(ip);
  if (kind !== 6) return false;
  const w = expandIpv6(ip);
  if (!w) return false;
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) {
    return ipv4Public(`${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`);
  }
  if ((w[0] & 0xe000) !== 0x2000) return false; // only 2000::/3 is global unicast
  if (w[0] === 0x2001 && (w[1] === 0x0db8 || w[1] === 0)) return false; // documentation, Teredo
  if (w[0] === 0x2002) return false; // 6to4 can wrap private IPv4
  return true;
}

/** Mail records live on the registered name; strip a leading www. */
export function emailDomain(host: string): string {
  return host.startsWith("www.") ? host.slice(4) : host;
}

const hv = (headers: Headers, name: string) => headers[name]?.trim() || undefined;

function hstsCheck(headers: Headers): Check {
  const base = { id: "hsts", group: "connection" as const, title: "Forces secure connections (HSTS)", weight: 3 };
  const v = hv(headers, "strict-transport-security");
  const fix = "Send Strict-Transport-Security: max-age=31536000; includeSubDomains from your server or CDN.";
  if (!v) return { ...base, status: "fail", detail: "Browsers aren't told to always use HTTPS, so a first visit can be downgraded.", fix };
  const age = Number(v.match(/max-age=(\d+)/i)?.[1] ?? 0);
  if (age < HSTS_MIN_SECONDS) return { ...base, status: "warn", detail: `HSTS is on, but only for ${Math.round(age / 86400)} days.`, fix };
  return { ...base, status: "pass", detail: `Browsers remember to use HTTPS for ${Math.round(age / 86400)} days.` };
}

function cspCheck(headers: Headers): Check {
  const base = { id: "csp", group: "browser" as const, title: "Content Security Policy", weight: 3 };
  const v = hv(headers, "content-security-policy");
  if (!v) return { ...base, status: "fail", detail: "No policy limits which scripts can run, so one injected script can do real damage.", fix: "Add a Content-Security-Policy header, starting with default-src 'self' and listing the services you use." };
  if (/script-src[^;]*'unsafe-inline'/i.test(v) && !/'nonce-|'strict-dynamic'/i.test(v)) {
    return { ...base, status: "warn", detail: "A policy exists, but it still lets inline scripts run.", fix: "Replace 'unsafe-inline' in script-src with nonces or hashes." };
  }
  return { ...base, status: "pass", detail: "The site limits which scripts the browser will run." };
}

function framingCheck(headers: Headers): Check {
  const base = { id: "framing", group: "browser" as const, title: "Clickjacking protection", weight: 2 };
  const csp = hv(headers, "content-security-policy") ?? "";
  if (/frame-ancestors/i.test(csp) || /^(deny|sameorigin)$/i.test(hv(headers, "x-frame-options") ?? "")) {
    return { ...base, status: "pass", detail: "Other sites can't hide your pages inside a frame." };
  }
  return { ...base, status: "fail", detail: "Another site could load your pages in an invisible frame and trick visitors into clicking.", fix: "Send X-Frame-Options: DENY, or frame-ancestors 'none' in your CSP." };
}

interface HeaderRule {
  id: string;
  name: string;
  title: string;
  ok: (v: string) => boolean;
  missing: Pick<Check, "status" | "detail" | "fix">;
  passDetail: string;
  weight: number;
}

function headerRule(headers: Headers, r: HeaderRule): Check {
  const v = hv(headers, r.name);
  const base = { id: r.id, group: "browser" as const, title: r.title, weight: r.weight };
  return v && r.ok(v) ? { ...base, status: "pass", detail: r.passDetail } : { ...base, ...r.missing };
}

const HEADER_RULES: readonly HeaderRule[] = [
  { id: "nosniff", name: "x-content-type-options", title: "MIME sniffing blocked", ok: (v) => /nosniff/i.test(v), weight: 1,
    missing: { status: "fail", detail: "Browsers may guess file types, which lets an upload run as a script.", fix: "Send X-Content-Type-Options: nosniff." },
    passDetail: "Browsers use the file types you declare." },
  { id: "referrer", name: "referrer-policy", title: "Referrer policy", ok: (v) => !/unsafe-url|no-referrer-when-downgrade/i.test(v), weight: 1,
    missing: { status: "warn", detail: "Full page addresses may leak to other sites your pages link to.", fix: "Send Referrer-Policy: strict-origin-when-cross-origin." },
    passDetail: "Page addresses aren't leaked to other sites." },
  { id: "permissions", name: "permissions-policy", title: "Device permissions policy", ok: () => true, weight: 1,
    missing: { status: "warn", detail: "No policy restricts camera, microphone or location use by embedded content.", fix: "Send a Permissions-Policy header, e.g. camera=(), microphone=(), geolocation=()." },
    passDetail: "Device features are restricted." },
];

function disclosureCheck(headers: Headers): Check {
  const base = { id: "disclosure", group: "disclosure" as const, title: "Software versions hidden", weight: 1 };
  const leaks = ["server", "x-powered-by", "x-aspnet-version", "x-aspnetmvc-version"]
    .map((n) => hv(headers, n))
    .filter((v): v is string => !!v && /\d+\.\d+/.test(v));
  if (leaks.length) return { ...base, status: "warn", detail: `Your server announces ${leaks.join(", ")}. Attackers match versions against known bugs.`, fix: "Turn off version banners (ServerTokens Prod, expose_php Off, remove X-Powered-By)." };
  return { ...base, status: "pass", detail: "Headers don't reveal software versions." };
}

export function analyzeHeaders(headers: Headers): Check[] {
  return [hstsCheck(headers), cspCheck(headers), framingCheck(headers), ...HEADER_RULES.map((r) => headerRule(headers, r)), disclosureCheck(headers)];
}

export interface TlsFacts {
  reachable: boolean;
  authorized?: boolean;
  protocol?: string;
  validTo?: string;
  error?: string;
}

export function analyzeTls(t: TlsFacts, now: Date = new Date()): Check[] {
  const https = { id: "https", group: "connection" as const, title: "HTTPS available", weight: 4 };
  const cert = { id: "certificate", group: "connection" as const, title: "Valid certificate", weight: 4 };
  if (!t.reachable) {
    return [
      { ...https, status: "fail", detail: "The site didn't answer over HTTPS.", fix: "Install a free certificate (Let's Encrypt or your CDN) and serve the site over HTTPS." },
      { ...cert, status: "fail", detail: "No certificate could be read." },
    ];
  }
  const old = /^TLSv1(\.1)?$/.test(t.protocol ?? "");
  const httpsCheck: Check = old
    ? { ...https, status: "fail", detail: `The site negotiated ${t.protocol}, which browsers have retired.`, fix: "Disable TLS 1.0 and 1.1; allow only TLS 1.2 and 1.3." }
    : { ...https, status: "pass", detail: `Encrypted with ${t.protocol ?? "TLS"}.` };
  const daysLeft = t.validTo ? Math.floor((Date.parse(t.validTo) - now.getTime()) / DAY_MS) : NaN;
  let certCheck: Check;
  if (!t.authorized) certCheck = { ...cert, status: "fail", detail: `Browsers will show a warning${t.error ? ` (${t.error})` : ""}.`, fix: "Renew or reissue the certificate and include the full chain." };
  else if (daysLeft < CERT_WARN_DAYS) certCheck = { ...cert, status: "warn", detail: `The certificate expires in ${daysLeft} days.`, fix: "Renew now and turn on automatic renewal." };
  else certCheck = { ...cert, status: "pass", detail: Number.isFinite(daysLeft) ? `Trusted, ${daysLeft} days until renewal.` : "Trusted by browsers." };
  return [httpsCheck, certCheck];
}

export function analyzeHttpRedirect(r: { status: number; location?: string } | null): Check {
  const base = { id: "redirect", group: "connection" as const, title: "HTTP sends visitors to HTTPS", weight: 2 };
  if (!r) return { ...base, status: "pass", detail: "Plain HTTP isn't served at all." };
  if (r.status >= 300 && r.status < 400 && /^https:\/\//i.test(r.location ?? "")) return { ...base, status: "pass", detail: "Plain HTTP visits are redirected to HTTPS." };
  return { ...base, status: "fail", detail: "Typing the address without https:// loads an unencrypted page.", fix: "Redirect every http:// request to https:// with a 301." };
}

export function analyzeCookies(setCookies: readonly string[]): Check {
  const base = { id: "cookies", group: "browser" as const, title: "Cookies marked Secure", weight: 1 };
  const weak = setCookies.filter((c) => !/;\s*secure/i.test(c)).map((c) => c.split("=")[0].trim());
  if (weak.length) return { ...base, status: "warn", detail: `Cookie${weak.length > 1 ? "s" : ""} ${weak.slice(0, 3).join(", ")} can travel over unencrypted connections.`, fix: "Add Secure (and HttpOnly where scripts don't need it) to every cookie." };
  return { ...base, status: "pass", detail: setCookies.length ? "Cookies are only sent over HTTPS." : "No cookies set on the home page." };
}

export interface EmailFacts {
  txt: readonly string[];
  dmarc: readonly string[];
  mx: number;
  /** DNS itself failed (timeout, server failure): we can't tell whether records exist. */
  failed?: boolean;
}

function spfCheck(txt: readonly string[]): Check {
  const base = { id: "spf", group: "email" as const, title: "SPF: who may send your email", weight: 2 };
  const spf = txt.filter((t) => /^v=spf1\b/i.test(t.trim()));
  if (!spf.length) return { ...base, status: "fail", detail: "Anyone can send email that claims to be from your domain.", fix: "Publish a TXT record like v=spf1 include:<your mail provider> -all." };
  if (/[+?]all\b/i.test(spf[0]) || !/[-~]all\b/i.test(spf[0])) return { ...base, status: "fail", detail: "Your SPF record allows any server to send as you.", fix: "End the record with -all (or ~all while testing)." };
  if (spf.length > 1) return { ...base, status: "warn", detail: "There are two SPF records; receivers treat that as an error.", fix: "Merge them into one TXT record." };
  return { ...base, status: "pass", detail: "Only your listed servers may send as you." };
}

function dmarcCheck(dmarc: readonly string[]): Check {
  const base = { id: "dmarc", group: "email" as const, title: "DMARC: blocks fake email from you", weight: 3 };
  const rec = dmarc.find((t) => /^v=DMARC1\b/i.test(t.trim()));
  const policy = rec?.match(/\bp=(\w+)/i)?.[1]?.toLowerCase();
  if (!rec) return { ...base, status: "fail", detail: "Mailboxes aren't told to reject email forged in your name.", fix: "Publish _dmarc TXT v=DMARC1; p=quarantine; rua=mailto:<you>, then move to p=reject." };
  if (policy === "reject" || policy === "quarantine") return { ...base, status: "pass", detail: `Forged email is ${policy === "reject" ? "rejected" : "sent to spam"}.` };
  return { ...base, status: "warn", detail: "DMARC is only monitoring; forged email still gets delivered.", fix: "Once reports look clean, change p=none to p=quarantine or p=reject." };
}

export function analyzeEmail(e: EmailFacts): Check[] {
  if (e.failed) {
    return [{ id: "email-dns", group: "email", title: "Email spoofing defences", weight: 0, status: "info", detail: "We couldn't read this domain's DNS records just now, so SPF and DMARC weren't graded. Try again in a minute." }];
  }
  const mx: Check = { id: "mx", group: "email", title: "Receives email", weight: 0, status: "info", detail: e.mx ? `${e.mx} mail server${e.mx > 1 ? "s" : ""} listed.` : "No mail servers listed for this domain." };
  return [spfCheck(e.txt), dmarcCheck(e.dmarc), mx];
}

export function analyzeSecurityTxt(found: boolean): Check {
  const base = { id: "securitytxt", group: "disclosure" as const, title: "Security contact published", weight: 1 };
  return found
    ? { ...base, status: "pass", detail: "Researchers know how to report a problem (security.txt)." }
    : { ...base, status: "warn", detail: "There's no /.well-known/security.txt, so people who find a flaw don't know whom to tell.", fix: "Publish /.well-known/security.txt with a Contact: line." };
}

export interface Grade {
  score: number;
  letter: "A" | "B" | "C" | "D" | "F";
}

const CREDIT: Record<CheckStatus, number> = { pass: 1, warn: 0.5, fail: 0, info: 0 };

export function grade(checks: readonly Check[]): Grade {
  const scored = checks.filter((c) => c.status !== "info" && c.weight > 0);
  const total = scored.reduce((s, c) => s + c.weight, 0);
  const got = scored.reduce((s, c) => s + c.weight * CREDIT[c.status], 0);
  const score = total ? Math.round((got / total) * 100) : 0;
  const letter = score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F";
  return { score, letter };
}
