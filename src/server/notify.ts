import { KIND_LABEL, type Agreement } from "@/lib/agreements";
import { formatUsd, orderTotals } from "@/lib/orders";
import type { Quote } from "@/lib/quotes";
import type { Order } from "@/lib/types";
import type { WhatsAppClient } from "./whatsapp";

/** Things the operator wants to hear about the moment they happen. */
export type OpsEvent =
  | { readonly kind: "order"; readonly order: Order }
  | { readonly kind: "payment"; readonly order: Order; readonly amountUsd: number; readonly paymentKind: "deposit" | "balance"; readonly via: string }
  | { readonly kind: "ticket"; readonly quote: Quote }
  | { readonly kind: "agreement"; readonly agreement: Agreement }
  | { readonly kind: "whatsapp"; readonly name: string; readonly number: string; readonly body: string }
  | { readonly kind: "test" };

export interface Alert { readonly headline: string; readonly details: string }

const who = (c: { name: string; company: string }) => (c.company ? `${c.name} (${c.company})` : c.name);

/**
 * Two short lines that fill the approved template:
 * "New on R1VLE: {{1}}. {{2}}. Review it in your dashboard."
 */
export function describeEvent(e: OpsEvent): Alert {
  switch (e.kind) {
    case "order": {
      const t = orderTotals(e.order);
      const items = e.order.lines.map((l) => (l.qty > 1 ? `${l.qty}x ${l.name}` : l.name)).join(", ");
      return { headline: `order ${e.order.trackingCode} from ${who(e.order.client)}`, details: `${items}; total ${formatUsd(t.total)}, deposit ${formatUsd(t.deposit)} due` };
    }
    case "payment":
      return {
        headline: `${e.paymentKind} of ${formatUsd(e.amountUsd)} received for ${e.order.trackingCode}`,
        details: `${who(e.order.client)} paid via ${e.via}${e.paymentKind === "deposit" ? "; work can start" : "; invoice paid in full"}`,
      };
    case "ticket": {
      const q = e.quote;
      const ask = q.kind === "custom" ? `custom request "${q.title ?? ""}"` : `negotiation on a ${formatUsd(q.listTotal)} bucket`;
      const offer = q.proposedTotal > 0 ? `budget ${formatUsd(q.proposedTotal)}` : "no budget given";
      return { headline: `ticket ${q.code} from ${who(q.client)}`, details: `${ask}; ${offer}` };
    }
    case "agreement": {
      const a = e.agreement;
      return { headline: `${KIND_LABEL[a.kind]} signed by ${who(a.signer)}`, details: `agreement ${a.code}${a.refCode ? ` for ${a.refCode}` : ""}` };
    }
    case "whatsapp":
      return { headline: `WhatsApp from ${e.name || "a client"} (+${e.number})`, details: `"${e.body}". Reply from the Ops inbox` };
    case "test":
      return { headline: "test alert", details: "WhatsApp alerts are connected" };
  }
}

export interface NotifierConfig {
  readonly whatsapp: WhatsAppClient | null;
  /** The operator's own WhatsApp number. */
  readonly to: string | null;
  readonly template: string;
  readonly language: string;
}

/** Sends an alert; never throws, so a WhatsApp outage can't break an order or payment. */
export function createNotifier(cfg: NotifierConfig) {
  const isEnabled = !!cfg.whatsapp && !!cfg.to;
  return {
    isEnabled,
    async notify(e: OpsEvent): Promise<boolean> {
      if (!cfg.whatsapp || !cfg.to) return false;
      const a = describeEvent(e);
      try {
        await cfg.whatsapp.sendTemplate(cfg.to, cfg.template, cfg.language, [a.headline, a.details]);
        return true;
      } catch (err: unknown) {
        console.error("WhatsApp alert failed:", err instanceof Error ? err.message : err);
        return false;
      }
    },
  };
}

export type Notifier = ReturnType<typeof createNotifier>;
