"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isCloudflareBackend } from "@/lib/data";
import { apiCaller } from "@/lib/data/httpRepository";
import { Close, WhatsApp } from "../Icons";
import { OpsFrame, OpsSky } from "./OpsFrame";

const call = apiCaller();
const POLL_MS = 15_000;

interface Thread { number: string; name: string; lastBody: string; lastAt: string; lastDirection: "in" | "out"; unread: number; canReply: boolean }
interface Message { id: string; direction: "in" | "out"; body: string; at: string }

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Harare" });

function Conversation({ thread, onClose, onSent }: { thread: Thread; onClose: () => void; onSent: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [canReply, setCanReply] = useState(thread.canReply);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(() => call<{ canReply: boolean; messages: Message[] }>(`/api/ops/whatsapp/inbox?number=${thread.number}`)
    .then((r) => { setMessages(r.messages); setCanReply(r.canReply); })
    .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't load messages.")), [thread.number]);

  useEffect(() => { void load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  const send = async () => {
    setIsBusy(true); setError(null);
    try {
      await call("/api/ops/whatsapp/inbox", { method: "POST", body: { number: thread.number, text } });
      setText(""); await load(); onSent();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "Couldn't send."); } finally { setIsBusy(false); }
  };

  return (
    <aside className="drawer wa-drawer" aria-label={`Conversation with ${thread.name || thread.number}`}>
      <header>
        <div><h2>{thread.name || "Unknown"}</h2><p className="dim mono">+{thread.number}</p></div>
        <button type="button" onClick={onClose} aria-label="Close"><Close size={16} /></button>
      </header>
      <div className="wa-log" aria-live="polite">
        {messages.map((m) => <div key={m.id} className={`wa-msg ${m.direction}`}><p>{m.body}</p><small>{when(m.at)}</small></div>)}
        <div ref={end} />
      </div>
      {canReply ? (
        <div className="g-form">
          <textarea className="g-input" placeholder="Reply on WhatsApp" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
          <div className="quick"><button type="button" disabled={isBusy || !text.trim()} onClick={send}>{isBusy ? "Sending…" : "Send reply"}</button></div>
        </div>
      ) : <p className="dim">Over 24 hours since their last message, so WhatsApp only allows templates. Use the invoice, progress or ticket updates, or wait for them to message again.</p>}
      {error && <p className="g-error" role="alert">{error}</p>}
    </aside>
  );
}

/** WhatsApp conversations with the business number. */
export function InboxView() {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => call<{ configured: boolean; threads: Thread[] }>("/api/ops/whatsapp/inbox")
    .then((r) => { setThreads(r.threads); setConfigured(r.configured); })
    .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't load the inbox.")), []);

  useEffect(() => {
    if (!isCloudflareBackend) return;
    void load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const list = threads ?? [];
  const current = list.find((t) => t.number === open) ?? null;
  const unread = list.reduce((n, t) => n + t.unread, 0);

  return (
    <OpsFrame active="whatsapp" alerts={unread}>
      <div className={`room-grid${current ? " with-drawer" : ""}`}>
        <section className="room-main">
          <OpsSky className="room-hero" accent="#25d366" strikeTarget={{ x: 0.8, y: 0.4 }}>
            <span className="ops-chip"><i />WhatsApp</span>
            <h1>{unread > 0 ? `${unread} unread` : "Inbox"}</h1>
            <p>{error ?? (configured ? "Messages clients send to your business number. Reply within 24 hours of their last message." : "WhatsApp isn't connected yet. Add the Meta settings in Vercel (see README), then redeploy.")}</p>
          </OpsSky>
          <div className="room-panel">
            <div className="g-list">
              {!isCloudflareBackend ? <p className="g-empty">The inbox works on the live (Cloudflare) backend.</p>
                : threads === null ? <p className="g-empty">Loading…</p>
                : list.length === 0 ? <p className="g-empty">No WhatsApp messages yet.</p>
                : list.map((t) => (
                  <button key={t.number} type="button" className={`g-row click${t.number === open ? " on" : ""}`} onClick={() => { setOpen(t.number); setTimeout(() => void load(), 800); }}>
                    <span className="wa-ico"><WhatsApp size={16} /></span>
                    <div className="g-grow"><b>{t.name || `+${t.number}`}{t.unread > 0 && <span className="cl-badge">{t.unread} new</span>}</b><small>{t.lastDirection === "out" ? "You: " : ""}{t.lastBody}</small></div>
                    <div className="g-row-end"><small>{when(t.lastAt)}</small><small>{t.canReply ? "Can reply" : "Template only"}</small></div>
                  </button>
                ))}
            </div>
          </div>
        </section>
        {current && <Conversation key={current.number} thread={current} onClose={() => setOpen(null)} onSent={load} />}
      </div>
    </OpsFrame>
  );
}
