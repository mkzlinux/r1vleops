import { NextResponse, type NextRequest } from "next/server";
import { isOpsSurface, opsCsp, PUBLIC_CSP } from "@/lib/csp";

// Owns the Content-Security-Policy header so the operator app can carry a per-request nonce
// (no 'unsafe-inline') while the public marketing pages stay statically rendered with the
// static policy. Every other security header still comes from next.config.ts.

export function middleware(req: NextRequest): NextResponse {
  const host = req.headers.get("host");
  if (!isOpsSurface(host, req.nextUrl.pathname)) {
    const res = NextResponse.next();
    res.headers.set("content-security-policy", PUBLIC_CSP);
    return res;
  }

  // Operator surface: mint a nonce, hand it to the renderer via the request header (Next.js
  // reads it there and stamps every framework <script>), and enforce it on the response.
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const csp = opsCsp(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = {
  // HTML documents and API routes only; skip Next internals and files with an extension.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.[^/]+$).*)"],
};
