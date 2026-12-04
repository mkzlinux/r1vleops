import type { NextRequest } from "next/server";
import { normalizeTarget } from "@/lib/securityCheck";
import { BackendNotConfigured, clientIp, HttpError, rateLimit, readJson, requireSameOrigin, respond } from "@/server/backend";
import { ProbeBlocked, scanSite, SiteNotFound } from "@/server/siteProbe";

export const runtime = "nodejs";
export const maxDuration = 30;

const MINUTE = 60 * 1000;
const BURST = { limit: 6, windowMs: 10 * MINUTE };
const DAILY = { limit: 40, windowMs: 24 * 60 * MINUTE };
const FALLBACK_MAX_KEYS = 5000;

/** Best-effort per-instance limiter, used only when the shared database limiter isn't configured. */
const fallbackHits = new Map<string, { count: number; resetAt: number }>();

function fallbackLimit(key: string, { limit, windowMs }: { limit: number; windowMs: number }, now = Date.now()): void {
  if (fallbackHits.size > FALLBACK_MAX_KEYS) fallbackHits.clear();
  const prev = fallbackHits.get(key);
  const entry = prev && prev.resetAt > now ? { ...prev, count: prev.count + 1 } : { count: 1, resetAt: now + windowMs };
  fallbackHits.set(key, entry);
  if (entry.count > limit) throw new HttpError(429, "Too many checks. Please wait a few minutes and try again.");
}

async function limit(): Promise<void> {
  try {
    await rateLimit("scan", BURST);
    await rateLimit("scan-day", DAILY);
  } catch (err: unknown) {
    if (!(err instanceof BackendNotConfigured)) throw err;
    const ip = await clientIp();
    fallbackLimit(`scan:${ip}`, BURST);
    fallbackLimit(`scan-day:${ip}`, DAILY);
  }
}

/** Free passive website check: POST { domain } → grade and findings. */
export function POST(req: NextRequest) {
  return respond(async () => {
    await requireSameOrigin();
    const body = await readJson<{ domain?: unknown }>(req, 1_000);
    const target = normalizeTarget(typeof body.domain === "string" ? body.domain : "");
    if (!target.ok) throw new HttpError(400, target.error);
    await limit();
    try {
      return await scanSite(target.host);
    } catch (err: unknown) {
      if (err instanceof ProbeBlocked) throw new HttpError(400, "Only public websites can be checked.");
      if (err instanceof SiteNotFound) throw new HttpError(404, `We couldn't find a website at ${target.host}. Check the spelling.`);
      throw err;
    }
  });
}
