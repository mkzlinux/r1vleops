import { getBackend, requireOperator, respond } from "@/server/backend";
import { getPortfolio, type SupabaseSource } from "@/server/portfolio";
import { d1HttpClient, type SqlClient } from "@/server/sql";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/** Fasta's production D1 (same Cloudflare account and API token as R1VLE's own database). */
const FASTA_D1_DEFAULT = "f9efcc8f-9b49-49b3-a0ed-67445dea5858";
const ZIFARM_URL_DEFAULT = "https://ddrqrmwvlgkzptmrqjmr.supabase.co";

function fastaSql(): SqlClient | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.FASTA_CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) return null;
  const databaseId = process.env.FASTA_D1_DATABASE_ID || FASTA_D1_DEFAULT;
  return d1HttpClient({ accountId, databaseId, apiToken, apiBase: process.env.CLOUDFLARE_API_BASE });
}

function zifarmSource(): SupabaseSource | null {
  const key = process.env.ZIFARM_SUPABASE_KEY;
  return key ? { url: process.env.ZIFARM_SUPABASE_URL || ZIFARM_URL_DEFAULT, key, fetch } : null;
}

/** Operator: one read-only summary of every business (R1VLE, Fasta, ZiFarmChain). */
export function GET() {
  return respond(async () => {
    await requireOperator();
    return getPortfolio({
      now: new Date(),
      fetch,
      r1vle: async () => {
        const backend = await getBackend();
        const [orders, quotes] = await Promise.all([backend.store.listOrders(), backend.quotes.list()]);
        return { orders, openDeals: quotes.filter((q) => q.status === "open").length };
      },
      fastaSql: fastaSql(),
      zifarm: zifarmSource(),
    });
  });
}
