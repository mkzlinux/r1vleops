import { formatUsd, orderTotals, stageLabel } from "@/lib/orders";
import type { Quote } from "@/lib/quotes";
import type { Client, Order } from "@/lib/types";
import { toWhatsAppNumber, type WhatsAppClient } from "./whatsapp";

/**
 * Template names (Utility category). Each must be approved in WhatsApp Manager with exactly
 * these variables; the wording to submit is in the README.
 */
export interface ClientTemplates {
  readonly invoice: string;
  readonly paymentReceived: string;
  readonly progress: string;
  readonly ticketReply: string;
}

export const DEFAULT_CLIENT_TEMPLATES: ClientTemplates = {
  invoice: "r1vle_invoice",
  paymentReceived: "r1vle_payment_received",
  progress: "r1vle_progress",
  ticketReply: "r1vle_ticket_reply",
};

export interface ClientMessengerConfig {
  readonly whatsapp: WhatsAppClient | null;
  /** Switched on only after Meta has approved the templates. */
  readonly isEnabled: boolean;
  readonly siteUrl: string;
  readonly language: string;
  readonly templates?: ClientTemplates;
}

const firstName = (c: Client) => c.name.trim().split(/\s+/)[0] || "there";

/** Template messages to clients who opted in. Never throws: a WhatsApp problem must not block the work. */
export function createClientMessenger(cfg: ClientMessengerConfig) {
  const t = cfg.templates ?? DEFAULT_CLIENT_TEMPLATES;

  const send = async (client: Client, template: string, params: string[]): Promise<boolean> => {
    if (!cfg.isEnabled || !cfg.whatsapp || client.whatsappUpdates !== true) return false;
    const to = toWhatsAppNumber(client.whatsapp);
    if (!to) return false;
    try {
      await cfg.whatsapp.sendTemplate(to, template, cfg.language, params);
      return true;
    } catch (err: unknown) {
      console.error(`WhatsApp ${template} failed:`, err instanceof Error ? err.message : err);
      return false;
    }
  };

  const invoiceUrl = (o: Order) => `${cfg.siteUrl}/invoice/${o.trackingCode}`;

  return {
    isEnabled: cfg.isEnabled && !!cfg.whatsapp,

    /** "Hi {{1}}, your R1VLE invoice {{2}} is ready: total {{3}}, deposit {{4}} to start. Pay and track it here: {{5}} …" */
    invoice(order: Order) {
      const { total, deposit } = orderTotals(order);
      return send(order.client, t.invoice, [firstName(order.client), order.invoiceNo, formatUsd(total), formatUsd(deposit), invoiceUrl(order)]);
    },

    /** "Hi {{1}}, we received your {{2}} of {{3}} for {{4}}. Thank you. Track your project here: {{5}} …" */
    paymentReceived(order: Order, amountUsd: number, kind: "deposit" | "balance") {
      return send(order.client, t.paymentReceived, [firstName(order.client), kind, formatUsd(amountUsd), order.invoiceNo, invoiceUrl(order)]);
    },

    /** "Hi {{1}}, an update on your R1VLE project {{2}}: {{3}} Progress: {{4}}. Details: {{5}} …" */
    progress(order: Order, note: string) {
      const update = note.trim() ? `${stageLabel(order.stage)}. ${note.trim()}` : `${stageLabel(order.stage)}.`;
      return send(order.client, t.progress, [firstName(order.client), order.trackingCode, update, `${order.progress}%`, `${cfg.siteUrl}/track?code=${order.trackingCode}`]);
    },

    /** "Hi {{1}}, we have replied to your R1VLE ticket {{2}}: {{3}} View it and accept here: {{4}} …" */
    ticketReply(quote: Quote) {
      const reply = quote.status === "declined"
        ? `we can't do this one. ${quote.reply}`.trim()
        : `${quote.offerTotal !== null ? `our price is ${formatUsd(quote.offerTotal)}. ` : ""}${quote.reply}`.trim();
      return send(quote.client, t.ticketReply, [firstName(quote.client), quote.code, reply || "see the details", `${cfg.siteUrl}/quote/${quote.code}`]);
    },
  };
}

export type ClientMessenger = ReturnType<typeof createClientMessenger>;
