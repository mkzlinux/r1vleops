import { alertOperator, getBackend, messageClient, rateLimit, requireSameOrigin, respond } from "@/server/backend";

export const dynamic = "force-dynamic";

/** Public: take the agreed price and create the order (idempotent per ticket). */
export function POST(_req: Request, ctx: { params: Promise<{ code: string }> }) {
  return respond(async () => {
    await requireSameOrigin();
    await rateLimit("quotecheckout", { limit: 10, windowMs: 10 * 60 * 1000 });
    const { quotes } = await getBackend();
    const code = (await ctx.params).code;
    const isFirstCheckout = (await quotes.findByCode(code))?.status !== "converted"; // checkout is idempotent; message once
    const order = await quotes.checkout(code);
    if (isFirstCheckout) {
      alertOperator({ kind: "order", order });
      messageClient((m) => m.invoice(order));
    }
    return { ...order, client: { ...order.client, email: "", whatsapp: "" }, brief: "" };
  }, 201);
}
