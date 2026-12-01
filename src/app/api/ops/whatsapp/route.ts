import { getBackend, rateLimit, requireOperator, requireSameOrigin, respond } from "@/server/backend";

export const dynamic = "force-dynamic";

/** Operator: is WhatsApp alerting configured? */
export function GET() {
  return respond(async () => { await requireOperator(); return { enabled: (await getBackend()).notifier.isEnabled }; });
}

/** Operator: send a test alert to the configured number. */
export function POST() {
  return respond(async () => {
    await requireSameOrigin();
    await requireOperator();
    await rateLimit("wa-test", { limit: 5, windowMs: 10 * 60 * 1000 });
    const { notifier } = await getBackend();
    if (!notifier.isEnabled) return { sent: false, reason: "WhatsApp is not configured yet." };
    const sent = await notifier.notify({ kind: "test" });
    return { sent, reason: sent ? null : "Meta refused the message. Check the template name is approved and the token is valid (see Vercel logs)." };
  });
}
