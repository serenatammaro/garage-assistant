"use client";
import { useEffect, useRef, useState } from "react";

type Msg = { role: "assistant" | "customer"; text: string };

export function ChatWidget({ slug, brand }: { slug: string; brand: string }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [session, setSession] = useState<{ interactionId: string; token: string } | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs]);

  async function start() {
    setOpen(true);
    if (session) return;
    setBusy(true);
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug }) }).then((r) => r.json());
    setBusy(false);
    if (r.interactionId) {
      setSession({ interactionId: r.interactionId, token: r.token });
      setMsgs([{ role: "assistant", text: r.reply }]);
    } else setMsgs([{ role: "assistant", text: r.error ?? "Servizio non disponibile." }]);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !session || busy) return;
    const t = text.trim();
    setText("");
    setMsgs((m) => [...m, { role: "customer", text: t }]);
    setBusy(true);
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, ...session, text: t }) })
      .then((r) => r.json())
      .catch(() => ({ error: "Connessione non riuscita." }));
    setBusy(false);
    setMsgs((m) => [...m, { role: "assistant", text: r.reply ?? r.error }]);
  }

  if (!open)
    return (
      <button onClick={start} className="fixed bottom-4 right-4 z-30 rounded-full px-5 py-4 font-semibold text-white shadow-lg" style={{ background: brand }} data-testid="chat-open">
        💬 Scrivici
      </button>
    );
  return (
    <div className="fixed inset-x-2 bottom-2 z-30 flex max-h-[80dvh] flex-col rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 sm:left-auto sm:right-4 sm:w-96">
      <div className="flex items-center justify-between rounded-t-2xl px-4 py-3 text-white" style={{ background: brand }}>
        <div>
          <p className="font-semibold">Assistente virtuale</p>
          <p className="text-xs opacity-90">Risposte automatiche · nessun prezzo o diagnosi</p>
        </div>
        <button onClick={() => setOpen(false)} aria-label="Chiudi" className="text-2xl">×</button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3" data-testid="chat-log">
        {msgs.map((m, i) => (
          <div key={i} className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm ${m.role === "customer" ? "ml-auto bg-blue-600 text-white" : "bg-slate-100"}`}>{m.text}</div>
        ))}
        {busy && <div className="w-12 rounded-2xl bg-slate-100 px-3 py-2 text-sm">…</div>}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t p-2">
        <input value={text} onChange={(e) => setText(e.target.value)} className="input" placeholder="Scrivi un messaggio" aria-label="Messaggio" data-testid="chat-input" />
        <button className="btn-primary" disabled={busy}>Invia</button>
      </form>
      <p className="px-3 pb-2 text-[10px] text-slate-500">Stai parlando con un assistente automatico. <a className="underline" href={`/officina/${slug}/privacy`}>Privacy</a></p>
    </div>
  );
}
