import "server-only";
import { cookies, headers } from "next/headers";
import { NextResponse, after } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "./auth";
import { r2Client, r2SecretFromToken } from "./r2";
import { hitRateLimit, ipRateKey, type RateLimitOptions } from "./rateLimit";
import { d1HttpClient, type SqlClient } from "./sql";
import { EVM_CHAIN_IDS, USDC_CHAINS, USDC_CHAIN_IDS, type UsdcChain } from "@/lib/payments";
import { regionFromCountry } from "@/lib/pricing";
import type { Region } from "@/lib/types";
import { createPaymentService, type PaymentService } from "./paymentService";
import { createMfaStore, type MfaStore } from "./mfaStore";
import { paynowClient } from "./paynow";
import { createQuoteStore, type QuoteStore } from "./quoteStore";
import { createAgreementStore, type AgreementStore, type SigningContext } from "./agreementStore";
import { createClientMessenger, type ClientMessenger } from "./clientMessages";
import { createNotifier, type Notifier, type OpsEvent } from "./notify";
import { createWaInbox, type WaInbox } from "./waInbox";
import { whatsappClient, type WhatsAppClient } from "./whatsapp";
import { StoreError, createSqlStore, type SqlStore } from "./sqlStore";

/** Required server env for the Cloudflare backend. Values never reach the browser. */
function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new BackendNotConfigured(name);
  return v;
}

export class BackendNotConfigured extends Error {
  constructor(name: string) { super(`Server is missing ${name}.`); }
}
export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

interface Backend { sql: SqlClient; store: SqlStore; r2: ReturnType<typeof r2Client>; payments: PaymentService; quotes: QuoteStore; mfa: MfaStore; agreements: AgreementStore; notifier: Notifier; messenger: ClientMessenger; whatsapp: WhatsAppClient | null; inbox: WaInbox }
let backend: Promise<Backend> | null = null;

export function getBackend(): Promise<Backend> {
  backend ??= (async () => {
    const accountId = env("CLOUDFLARE_ACCOUNT_ID");
    const apiToken = env("CLOUDFLARE_API_TOKEN");
    const sql = d1HttpClient({ accountId, databaseId: env("CLOUDFLARE_D1_DATABASE_ID"), apiToken, apiBase: process.env.CLOUDFLARE_API_BASE });
    const r2 = r2Client({ accountId, bucket: process.env.R2_BUCKET || "r1vleops-order-files", accessKeyId: env("CLOUDFLARE_API_TOKEN_ID"), secretAccessKey: await r2SecretFromToken(apiToken) });
    const store = createSqlStore(sql, { blobs: r2.blobs });
    const whatsapp = whatsappFromEnv();
    const notifier = notifierFromEnv(whatsapp);
    const messenger = messengerFromEnv(whatsapp);
    return { sql, r2, store, notifier, messenger, whatsapp, inbox: createWaInbox(sql), payments: paymentServiceFor(store, notifier, messenger), quotes: createQuoteStore(sql, store), mfa: createMfaStore(sql, process.env.OPS_SESSION_SECRET ?? ""), agreements: createAgreementStore(sql) };
  })().catch((err: unknown) => { backend = null; throw err; });
  return backend;
}

/**
 * Where the visitor is, from Vercel's IP geolocation. This, not anything the browser sends,
 * decides Zimbabwe vs international prices. (VPNs can mask a location; the country is stored
 * on each order so the operator can see it.)
 */
export async function requestLocation(): Promise<{ country: string | null; region: Region }> {
  const country = (await headers()).get("x-vercel-ip-country")?.toUpperCase() || null;
  return { country, region: regionFromCountry(country) };
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Rate-limit identity: IPv6 collapsed to its /64 prefix (see ipRateKey) so a client can't rotate within its allocation to reset a bucket. Kept separate from clientIp() so signing evidence records the exact address. */
export async function rateLimitIp(): Promise<string> {
  return ipRateKey(await clientIp());
}

/** IP, browser and country of the current request, recorded with a signature. */
export async function signingContext(): Promise<SigningContext> {
  const h = await headers();
  return { ip: await clientIp(), userAgent: h.get("user-agent") ?? "", country: (await requestLocation()).country };
}

/**
 * Keeps evidence that the client accepted the Terms. A failure here is logged, not shown:
 * the order or ticket already exists and the client ticked the box.
 */
export async function recordTermsAcceptance(client: { name: string; email: string; company: string }, refCode: string): Promise<void> {
  try {
    await (await getBackend()).agreements.acceptTerms(client, refCode, await signingContext());
  } catch (err: unknown) {
    console.error("Could not record Terms acceptance for", refCode, err);
  }
}

export async function rateLimit(bucket: string, opts: RateLimitOptions): Promise<void> {
  const { sql } = await getBackend();
  if (!(await hitRateLimit(sql, `${bucket}:${await rateLimitIp()}`, opts))) throw new HttpError(429, "Too many requests. Please wait a minute and try again.");
}

/** A cap shared by every caller, independent of IP: bounds total load on an expensive endpoint even under a distributed set of addresses. */
export async function rateLimitGlobal(bucket: string, opts: RateLimitOptions, message = "This service is busy right now. Please try again shortly."): Promise<void> {
  const { sql } = await getBackend();
  if (!(await hitRateLimit(sql, `${bucket}:all`, opts))) throw new HttpError(429, message);
}

export async function requireOperator(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!(await verifySessionToken(process.env.OPS_SESSION_SECRET ?? "", token, new Date()))) throw new HttpError(401, "Sign in to continue.");
}

/** Same-origin check for state-changing requests (CSRF defence alongside SameSite cookies). */
export async function requireSameOrigin(): Promise<void> {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("x-forwarded-host") || h.get("host");
  if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Cross-site request blocked.");
  // Fetch Metadata: browsers label cross-site requests even when Origin is stripped.
  const site = h.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "same-site" && site !== "none") throw new HttpError(403, "Cross-site request blocked.");
}

/** JSON bodies only (a cross-site HTML form can't send application/json without a CORS preflight), size-capped. */
export async function readJson<T>(req: Request, maxBytes = 64_000): Promise<T> {
  if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) throw new HttpError(415, "Send JSON.");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, "Request too large.");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "Request too large.");
  try { return JSON.parse(text) as T; } catch { throw new HttpError(400, "Invalid JSON."); }
}

/** Wraps a route handler: consistent { data } / { error } envelope, no internal details leaked. */
export async function respond<T>(fn: () => Promise<T>, status = 200): Promise<NextResponse> {
  try {
    return NextResponse.json({ data: await fn() }, { status, headers: { "Cache-Control": "no-store" } });
  } catch (err: unknown) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message, ...err.extra }, { status: err.status });
    if (err instanceof BackendNotConfigured) {
      console.error(err.message);
      return NextResponse.json({ error: "Ordering is temporarily unavailable. Please message us on WhatsApp." }, { status: 503 });
    }
    if (err instanceof StoreError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("API error", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ADDRESS_FORMAT: Record<"evm" | "solana" | "stellar" | "xrpl", RegExp> = {
  evm: EVM_ADDRESS,
  solana: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  stellar: /^G[A-Z2-7]{55}$/,
  xrpl: /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/,
};
const envName = (chain: UsdcChain) => `USDC_WALLET_${chain.toUpperCase()}`;

/**
 * Receiving wallets. USDC_WALLET_EVM is used on every EVM network listed in USDC_EVM_CHAINS
 * (default: all); USDC_WALLET_<CHAIN> overrides one network. Invalid addresses disable that network.
 */
function usdcWallets(): Partial<Record<UsdcChain, string>> {
  // USDC is off unless explicitly switched on (paused 2026-11 pending SECZim guidance on accepting crypto).
  if (process.env.USDC_PAYMENTS !== "on") return {};
  const evmDefault = process.env.USDC_WALLET_EVM?.trim();
  const enabledEvm = (process.env.USDC_EVM_CHAINS?.split(",").map((x) => x.trim().toLowerCase()) ?? EVM_CHAIN_IDS) as string[];
  const out: Partial<Record<UsdcChain, string>> = {};
  for (const chain of USDC_CHAIN_IDS) {
    const kind = USDC_CHAINS[chain].kind;
    const value = process.env[envName(chain)]?.trim() || (kind === "evm" && enabledEvm.includes(chain) ? evmDefault : undefined);
    if (!value) continue;
    if (!ADDRESS_FORMAT[kind].test(value)) { console.error(`${envName(chain)} is not a valid ${kind} address; ${chain} disabled.`); continue; }
    out[chain] = value;
  }
  return out;
}

/** Paynow and USDC are each enabled only when their settings are present. */
/**
 * WhatsApp alerts to the operator. On only when all of these are set:
 * WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, OPS_WHATSAPP_TO (+ optional WHATSAPP_ALERT_TEMPLATE, WHATSAPP_TEMPLATE_LANG).
 */
function whatsappFromEnv(): WhatsAppClient | null {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  return token && phoneNumberId ? whatsappClient({ token, phoneNumberId, apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || undefined }) : null;
}

const siteUrl = () => (process.env.SITE_URL || "https://www.r1vle.com").replace(/\/$/, "");

/** Client updates go out only with WHATSAPP_CLIENT_UPDATES=on, i.e. after Meta approved the templates. */
function messengerFromEnv(whatsapp: WhatsAppClient | null): ClientMessenger {
  return createClientMessenger({ whatsapp, isEnabled: process.env.WHATSAPP_CLIENT_UPDATES === "on", siteUrl: siteUrl(), language: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "en" });
}

function notifierFromEnv(whatsapp: WhatsAppClient | null): Notifier {
  return createNotifier({
    whatsapp,
    to: process.env.OPS_WHATSAPP_TO?.trim() || null,
    template: process.env.WHATSAPP_ALERT_TEMPLATE?.trim() || "r1vle_ops_alert",
    language: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "en",
  });
}

/** Sends an operator alert after the response has gone out, so clients never wait on WhatsApp. */
export function alertOperator(event: OpsEvent): void {
  after(async () => {
    try { await (await getBackend()).notifier.notify(event); } catch (err: unknown) { console.error("alert failed", err); }
  });
}

/** Sends a client WhatsApp update after the response (no-op unless enabled and the client opted in). */
export function messageClient(send: (m: ClientMessenger) => Promise<boolean>): void {
  after(async () => {
    try { await send((await getBackend()).messenger); } catch (err: unknown) { console.error("client message failed", err); }
  });
}

function paymentServiceFor(store: SqlStore, notifier: Notifier, messenger: ClientMessenger): PaymentService {
  const id = process.env.PAYNOW_INTEGRATION_ID?.trim();
  const key = process.env.PAYNOW_INTEGRATION_KEY?.trim();
  return createPaymentService({
    store,
    siteUrl: siteUrl(),
    paynow: id && key ? paynowClient({ integrationId: id, integrationKey: key }) : null,
    paynowTestEmail: process.env.PAYNOW_MODE === "test" ? process.env.PAYNOW_TEST_EMAIL?.trim() || null : null,
    wallets: usdcWallets(),
    rpc: Object.fromEntries(USDC_CHAIN_IDS.map((c) => [c, process.env[`USDC_RPC_${c.toUpperCase()}`] ?? ""])),
    onPaid: (order, p) => Promise.all([
      notifier.notify({ kind: "payment", order, amountUsd: p.amountUsd, paymentKind: p.kind, via: p.via }),
      messenger.paymentReceived(order, p.amountUsd, p.kind),
    ]),
  });
}
