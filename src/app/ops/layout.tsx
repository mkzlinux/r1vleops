import type { Metadata } from "next";
import "@/components/site/site.css";
import "@/components/client/client.css";
import "@/components/ops/ops.css";
import { OpsGate } from "@/components/ops/OpsShell";

export const metadata: Metadata = { title: "Ops", robots: { index: false, follow: false } };

// Rendered per request so the CSP nonce from src/middleware.ts is stamped onto every script;
// without this the operator pages would prerender statically and the nonce CSP would block them.
export const dynamic = "force-dynamic";

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return <OpsGate>{children}</OpsGate>;
}
