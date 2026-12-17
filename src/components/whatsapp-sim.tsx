"use client";
import { useEffect, useRef, useState } from "react";

type Msg = { role: string; content: string };

export function WhatsAppSim({ slug }: { slug: string }) {
  const [from, setFrom] = useState("+393381234567");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  async function load(n = from) {
    const r = await fetch(`/api/demo/whatsapp?slug=${slug}&from=${encodeURIComponent(n)}`).then((r) => r.json());
    setMsgs(r.messages ?? []);
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const t = text.trim();
    setText("");
    setMsgs((m) => [...m, { role: "customer", content: t }]);
    setBusy(true);
    const r = await fetch("/api/demo/whatsapp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, from, text: t }) }).then((r) => r.json());
    setBusy(false);
    if (r.error) setMsgs((m) => [...m, { role: "system", content: r.error }]);
    else await load();
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="card mb-3 flex items-end gap-2">
        <div className="flex-1"><label className="label" htmlFor="f-x29">Il tuo numero (simulato)</label><input id="f-x29" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <button className="btn-secondary btn-sm" onClick={() => load()}>Carica</button>
      </div>
      <div className="overflow-hidden rounded-[2rem] bg-slate-900 p-3 shadow-xl">
        <div className="rounded-t-[1.5rem] bg-emerald-800 px-4 py-3 text-white"><p className="font-semibold">Officina (demo)</p><p className="text-xs opacity-80">account WhatsApp Business simulato</p></div>
        <div className="h-[26rem] space-y-2 overflow-y-auto bg-[#e5ddd5] p-3" data-testid="wa-log">
          {msgs.map((m, i) => (
            <div key={i} className={`max-w-[85%] whitespace-pre-line rounded-xl px-3 py-2 text-sm shadow-sm ${m.role === "customer" ? "ml-auto bg-[#dcf8c6]" : m.role === "system" ? "mx-auto bg-amber-100 text-xs" : "bg-white"}`}>{m.content}</div>
          ))}
          {busy && <div className="w-12 rounded-xl bg-white px-3 py-2 text-sm">…</div>}
          <div ref={endRef} />
        </div>
        <form onSubmit={send} className="flex gap-2 rounded-b-[1.5rem] bg-slate-100 p-2">
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Messaggio" data-testid="wa-input" />
          <button className="btn-success" disabled={busy}>➤</button>
        </form>
      </div>
      <p className="mt-2 text-xs text-slate-500">I messaggi passano dal webhook WhatsApp con firma HMAC verificata e de-duplicazione, come per l&apos;API reale. Nessun account WhatsApp reale è collegato.</p>
    </div>
  );
}
