import type { SqlClient } from "./sql";

export interface RateLimitOptions { readonly limit: number; readonly windowMs: number }

/**
 * Rate-limit identity for an IP. IPv6 is collapsed to its /64 prefix: a single client is
 * routinely handed a whole /64 and could otherwise rotate addresses within it to reset a
 * per-IP bucket. IPv4 (one address per client) and "unknown" pass through unchanged, and an
 * address we can't parse is returned as-is so a bad value never widens a bucket.
 */
export function ipRateKey(raw: string): string {
  if (!raw.includes(":")) return raw; // IPv4 or "unknown"
  const bare = raw.replace(/%.*$/, "").replace(/^\[|\]$/g, ""); // drop zone id and brackets
  const segs = bare.split("::");
  if (segs.length > 2) return raw; // more than one "::" is not a valid address
  const [head, tail = ""] = segs;
  const parts = [...(head ? head.split(":") : []), ...(tail ? tail.split(":") : [])];
  if (parts.length > 8 || parts.some((p) => !/^[0-9a-fA-F]{0,4}$/.test(p))) return raw; // not parseable
  const fill = bare.includes("::") ? Array(8 - parts.length).fill("0") : [];
  const headParts = head ? head.split(":") : [];
  const full = [...headParts, ...fill, ...(tail ? tail.split(":") : [])];
  return `${full.slice(0, 4).map((p) => p || "0").join(":")}::/64`;
}

/** Fixed-window counter in D1. Returns true when the request is allowed. */
export async function hitRateLimit(sql: SqlClient, key: string, opts: RateLimitOptions, now: Date = new Date()): Promise<boolean> {
  const windowStart = Math.floor(now.getTime() / opts.windowMs) * opts.windowMs;
  const [row] = await sql.query<{ count: number }>(
    "INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1 RETURNING count",
    [key, windowStart],
  );
  if (Math.random() < 0.02) await sql.query("DELETE FROM rate_limits WHERE window_start < ?", [windowStart - opts.windowMs]);
  return (row?.count ?? 1) <= opts.limit;
}
