"use client";
import { useEffect, useRef, useState } from "react";
import { forSpeech } from "@/lib/speech";

type Line = { who: "assistant" | "customer" | "system"; text: string };
type SR = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: (e: { results: { 0: { transcript: string; confidence: number } }[] }) => void; onerror: (e: { error: string }) => void; onend: () => void };

const uid = () => crypto.randomUUID();

export function PhoneSim({ slug }: { slug: string }) {
  const [caller, setCaller] = useState("+393471234567");
  const [hidden, setHidden] = useState(false);
  const [call, setCall] = useState<{ id: string; interactionId?: string } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [voice, setVoice] = useState(true);
  const [busy, setBusy] = useState(false);
  const recRef = useRef<SR | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [hasSR, setHasSR] = useState(false);
  useEffect(() => {
    setHasSR("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines]);

  function speak(t: string) {
    if (!voice || typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(forSpeech(t));
    u.lang = "it-IT";
    const it = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("it"));
    if (it) u.voice = it;
    window.speechSynthesis.speak(u);
  }

  async function event(body: Record<string, unknown>) {
    setBusy(true);
    const r = await fetch("/api/voice/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenant_slug: slug, event_id: uid(), ...body }) })
      .then((r) => r.json())
      .catch(() => ({ error: "rete" }));
    setBusy(false);
    return r as { say?: string; hangup?: boolean; interactionId?: string; error?: string };
  }

  async function start() {
    const id = uid();
    setLines([{ who: "system", text: `📞 Chiamata in corso${hidden ? " (numero nascosto)" : ` da ${caller}`}…` }]);
    const r = await event({ type: "call.started", call_id: id, caller_number: hidden ? null : caller });
    setCall({ id, interactionId: r.interactionId });
    if (r.say) {
      setLines((l) => [...l, { who: "assistant", text: r.say! }]);
      speak(r.say);
    }
  }

  async function say(t: string, confidence?: number) {
    if (!call || !t.trim()) return;
    setLines((l) => [...l, { who: "customer", text: t }]);
    const r = await event({ type: "call.transcript", call_id: call.id, text: t, ...(confidence != null ? { confidence } : {}) });
    if (r.error) {
      setLines((l) => [...l, { who: "system", text: "⚠ La chiamata si è interrotta (per esempio perché i dati demo sono stati ripristinati). Premi Riaggancia e richiama." }]);
      return;
    }
    if (r.say) {
      setLines((l) => [...l, { who: "assistant", text: r.say! }]);
      speak(r.say);
    }
    if (r.hangup) await end("completed");
  }

  async function end(reason: "hangup" | "disconnected" | "completed") {
    if (!call) return;
    recRef.current?.stop();
    window.speechSynthesis?.cancel();
    await event({ type: "call.ended", call_id: call.id, reason });
    setLines((l) => [...l, { who: "system", text: reason === "disconnected" ? "⚠ Linea caduta (simulata)" : "Chiamata terminata" }]);
    setCall((c) => (c ? { ...c, id: "" } : c));
  }

  function listen() {
    const Ctor = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition: new () => SR }).webkitSpeechRecognition;
    const rec = new Ctor();
    rec.lang = "it-IT";
    rec.interimResults = false;
    rec.continuous = false;
    let heard = false;
    rec.onresult = (e) => {
      heard = true;
      const r = e.results[0][0];
      say(r.transcript, r.confidence || undefined);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => {
      setListening(false);
      if (!heard) setLines((l) => [...l, { who: "system", text: "🎙 Non ho sentito niente: premi di nuovo Parla, oppure scrivi la risposta." }]);
    };
    recRef.current = rec;
    window.speechSynthesis?.cancel();
    setListening(true);
    rec.start();
  }

  const active = !!call?.id;
  return (
    <div className="mx-auto max-w-md">
      <div className="card mb-3 grid gap-2">
        <label className="label" htmlFor="f-x30">Numero del chiamante (ID chiamante simulato)</label>
        <input id="f-x30" className="input" value={caller} onChange={(e) => setCaller(e.target.value)} disabled={active || hidden} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} disabled={active} /> Numero nascosto</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> Leggi le risposte ad alta voce</label>
      </div>
      <div className="rounded-[2rem] bg-slate-900 p-3 shadow-xl">
        <div className="h-[26rem] space-y-2 overflow-y-auto rounded-[1.5rem] bg-slate-800 p-3" data-testid="call-log">
          {lines.length === 0 && <p className="pt-32 text-center text-slate-400">Premi “Chiama l&apos;officina” per iniziare</p>}
          {lines.map((l, i) => (
            <div key={i} className={l.who === "system" ? "text-center text-xs text-slate-400" : `max-w-[85%] rounded-2xl px-3 py-2 text-sm ${l.who === "customer" ? "ml-auto bg-emerald-600 text-white" : "bg-slate-100"}`}>
              {l.who === "assistant" && <span className="block text-[10px] font-semibold text-slate-500">Assistente virtuale</span>}
              {l.text}
            </div>
          ))}
          <div ref={endRef} />
        </div>
        {!active ? (
          <button onClick={start} disabled={busy} className="btn-success mt-3 w-full" data-testid="call-start">📞 Chiama l&apos;officina</button>
        ) : (
          <div className="mt-3 grid gap-2">
            {hasSR && (
              <button onClick={listen} disabled={listening || busy} className="btn-primary w-full">{listening ? "🎙 In ascolto…" : "🎙 Parla"}</button>
            )}
            <form onSubmit={(e) => { e.preventDefault(); say(text); setText(""); }} className="flex gap-2">
              <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="…oppure scrivi cosa dici" data-testid="call-input" />
              <button className="btn-secondary" disabled={busy}>Invia</button>
            </form>
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => say("[audio incomprensibile]", 0.2)} className="btn-secondary btn-sm text-xs">Audio disturbato</button>
              <button onClick={() => end("disconnected")} className="btn-secondary btn-sm text-xs">Linea caduta</button>
              <button onClick={() => end("hangup")} className="btn-danger btn-sm text-xs" data-testid="call-hangup">Riaggancia</button>
            </div>
          </div>
        )}
      </div>
      {!hasSR && <p className="mt-2 text-xs text-slate-500">Riconoscimento vocale non disponibile in questo browser (usa Chrome desktop/Android): scrivi le frasi.</p>}
      {call?.interactionId && <a className="mt-3 block text-center text-sm text-blue-700 underline" href={`/dashboard/storico/${call.interactionId}`}>Apri questa chiamata nello storico</a>}
    </div>
  );
}
