// Content Security Policy, shared by the static public pages and the operator app's
// per-request nonce. Directives other than script-src are identical for both, so the only
// difference between a public and an operator response is how inline scripts are trusted.

const BASE = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.r2.cloudflarestorage.com",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
];

/**
 * Public pages are statically rendered, so Next.js's inline bootstrap scripts can't carry a
 * per-request nonce; 'unsafe-inline' is the unavoidable cost of keeping them cacheable.
 */
export const PUBLIC_CSP = ["script-src 'self' 'unsafe-inline'", ...BASE].join("; ");

/**
 * The operator app renders per-request, so every script is pinned to a one-time nonce and
 * 'unsafe-inline' is dropped. 'strict-dynamic' lets those nonced scripts load Next's chunks.
 */
export function opsCsp(nonce: string): string {
  return [`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`, ...BASE].join("; ");
}

/** The operator dashboard lives on its own host, and on any host under the /ops path. */
export const OPS_HOST = "ops.r1vle.com";

export function isOpsSurface(host: string | null, pathname: string): boolean {
  const h = (host ?? "").split(":")[0].toLowerCase();
  return h === OPS_HOST || pathname === "/ops" || pathname.startsWith("/ops/");
}
