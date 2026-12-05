// Passive website check: reads only what any browser or mail server would see.
// Every connection resolves the name itself and refuses non-public addresses at
// connect time, so the tool can't be pointed at private networks (incl. DNS rebinding).
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction, Socket } from "node:net";
import type { TLSSocket } from "node:tls";
import {
  analyzeCookies,
  analyzeEmail,
  analyzeHeaders,
  analyzeHttpRedirect,
  analyzeSecurityTxt,
  analyzeTls,
  emailDomain,
  grade,
  isPublicIp,
  normalizeTarget,
  type Check,
  type EmailFacts,
  type Grade,
  type TlsFacts,
} from "@/lib/securityCheck";

// Worst case: (1 + MAX_REDIRECTS) home hops then security.txt, all under the route's 30 s maxDuration.
const REQUEST_TIMEOUT_MS = 5000;
const DNS_DEADLINE_MS = 5000;
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 32 * 1024;
const USER_AGENT = "R1VLE-SecurityCheck/1.0 (+https://www.r1vle.com/security-check)";

export interface ScanResult {
  host: string;
  finalUrl: string | null;
  checks: Check[];
  grade: Grade;
  scannedAt: string;
}

/** The name points at a private or reserved address; we refuse to connect. */
export class ProbeBlocked extends Error {}

type AllCallback = (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void;

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, family: options.family ?? 0 }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    if (!addresses.length || !addresses.every((a) => isPublicIp(a.address))) {
      return callback(new ProbeBlocked(`${hostname} resolves to a non-public address`), "", 0);
    }
    if (options.all) return (callback as unknown as AllCallback)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

interface Hop {
  status: number;
  headers: http.IncomingHttpHeaders;
  tls?: TlsFacts;
  body?: string;
}

function tlsFacts(socket: Socket): TlsFacts {
  const s = socket as TLSSocket;
  const cert = s.getPeerCertificate?.();
  const err = s.authorizationError;
  return {
    reachable: true,
    authorized: s.authorized,
    protocol: s.getProtocol?.() ?? undefined,
    validTo: cert?.valid_to ? new Date(cert.valid_to).toISOString() : undefined,
    error: err ? String(err) : undefined,
  };
}

function request(url: URL, readBody = false): Promise<Hop> {
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, {
      method: "GET",
      lookup: safeLookup,
      timeout: REQUEST_TIMEOUT_MS,
      rejectUnauthorized: false, // trust is reported, not enforced, so a bad cert still gets graded
      agent: false,
      headers: { "user-agent": USER_AGENT, accept: "text/html,*/*;q=0.5" },
    });
    const timer = setTimeout(() => req.destroy(new Error("timeout")), REQUEST_TIMEOUT_MS);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
    req.on("response", (res) => {
      const tls = url.protocol === "https:" ? tlsFacts(res.socket) : undefined;
      const base = { status: res.statusCode ?? 0, headers: res.headers, tls };
      if (!readBody) {
        clearTimeout(timer);
        res.destroy();
        return resolve(base);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) return void res.destroy();
        chunks.push(c);
      });
      const done = () => { clearTimeout(timer); resolve({ ...base, body: Buffer.concat(chunks).toString("utf8") }); };
      res.on("end", done);
      res.on("close", done);
    });
    req.end();
  });
}

/** Follows redirects over HTTPS only, re-validating each hop's host. */
async function fetchHome(host: string): Promise<{ hops: Hop[]; finalUrl: URL | null }> {
  let url = new URL(`https://${host}/`);
  let fetched: URL | null = null;
  const hops: Hop[] = [];
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const hop = await request(url);
    hops.push(hop);
    fetched = url; // the last page we actually reached
    const loc = hop.headers.location;
    if (hop.status < 300 || hop.status >= 400 || !loc) break;
    let next: URL;
    try {
      next = new URL(loc, url);
    } catch {
      break; // malformed Location header: stop at the last page we fetched
    }
    const target = normalizeTarget(next.href);
    if (next.protocol !== "https:" || !target.ok) break;
    url = new URL(`https://${target.host}${next.pathname}${next.search}`);
  }
  return { hops, finalUrl: fetched };
}

async function httpRedirect(host: string): Promise<{ status: number; location?: string } | null> {
  try {
    const hop = await request(new URL(`http://${host}/`));
    return { status: hop.status, location: hop.headers.location };
  } catch (e: unknown) {
    if (e instanceof ProbeBlocked) throw e;
    return null; // port 80 closed or unreachable
  }
}

async function hasSecurityTxt(host: string): Promise<boolean> {
  try {
    const hop = await request(new URL(`https://${host}/.well-known/security.txt`), true);
    const body = hop.body ?? "";
    return hop.status === 200 && /^contact:/im.test(body) && !/<html/i.test(body);
  } catch {
    return false;
  }
}

/** "No such record" answers are real answers; anything else means DNS itself failed. */
const ABSENT = new Set(["ENODATA", "ENOTFOUND"]);

async function emailFacts(domain: string): Promise<EmailFacts> {
  const r = dns.promises;
  let failed = false;
  // A hung resolver would otherwise stall the whole scan; a timeout is treated as "couldn't verify", not "no record".
  const deadline = <T>(p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error("dns timeout")), DNS_DEADLINE_MS); });
    return Promise.race([p, late]).finally(() => clearTimeout(timer));
  };
  const settle = <T>(p: Promise<T>, empty: T): Promise<T> =>
    deadline(p).catch((e: NodeJS.ErrnoException) => {
      if (!ABSENT.has(e.code ?? "")) failed = true;
      return empty;
    });
  const [txt, dmarc, mx] = await Promise.all([
    settle(r.resolveTxt(domain), [] as string[][]),
    settle(r.resolveTxt(`_dmarc.${domain}`), [] as string[][]),
    settle(r.resolveMx(domain), [] as dns.MxRecord[]),
  ]);
  return { txt: txt.map((c) => c.join("")), dmarc: dmarc.map((c) => c.join("")), mx: mx.length, failed };
}

function flatHeaders(h: http.IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : v ?? ""]));
}

/** The name doesn't exist in DNS, so there is no website to grade. */
export class SiteNotFound extends Error {}

async function homeOrNothing(host: string): Promise<{ hops: Hop[]; finalUrl: URL | null }> {
  try {
    return await fetchHome(host);
  } catch (e: unknown) {
    if (e instanceof ProbeBlocked) throw e;
    if ((e as NodeJS.ErrnoException).code === "ENOTFOUND") throw new SiteNotFound(host);
    return { hops: [], finalUrl: null };
  }
}

/** Runs every passive check against a host that normalizeTarget already accepted. */
export async function scanSite(host: string, now: Date = new Date()): Promise<ScanResult> {
  const [home, redirect, email] = await Promise.all([homeOrNothing(host), httpRedirect(host), emailFacts(emailDomain(host))]);
  const first = home.hops[0];
  const last = home.hops[home.hops.length - 1];
  const securityTxt = first ? await hasSecurityTxt(home.finalUrl?.hostname ?? host) : false;

  const checks: Check[] = [
    ...analyzeTls(first?.tls ?? { reachable: false }, now),
    analyzeHttpRedirect(redirect),
    ...(last ? analyzeHeaders(flatHeaders(last.headers)) : []),
    ...(first ? [analyzeCookies(home.hops.flatMap((h) => h.headers["set-cookie"] ?? []))] : []),
    ...analyzeEmail(email),
    analyzeSecurityTxt(securityTxt),
  ];
  return { host, finalUrl: first ? home.finalUrl?.href ?? null : null, checks, grade: grade(checks), scannedAt: now.toISOString() };
}
