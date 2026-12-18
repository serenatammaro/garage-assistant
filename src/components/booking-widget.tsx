"use client";
import { useState } from "react";

type Day = { label: string; slots: { start: string; time: string }[] };

export function BookingWidget({ slug, services }: { slug: string; services: { code: string; name: string }[] }) {
  const [service, setService] = useState("");
  const [days, setDays] = useState<Day[] | null>(null);
  const [requiresPlate, setRequiresPlate] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok?: boolean; error?: string; status?: string; when?: string; service?: string; collection?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [idem] = useState(() => crypto.randomUUID());

  async function pick(code: string) {
    setService(code);
    setStart(null);
    setDays(null);
    setResult(null);
    const r = await fetch(`/api/booking/slots?slug=${slug}&service=${code}`).then((r) => r.json());
    setDays(r.days ?? []);
    setRequiresPlate(!!r.requiresPlate);
    setNote(r.externalVerified === false ? "Il calendario non è verificabile in questo momento: la richiesta dovrà essere confermata dall'officina." : null);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const r = await fetch("/api/booking", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug, service, start, idempotencyKey: idem, privacy: f.get("privacy") === "on",
        firstName: f.get("first_name"), lastName: f.get("last_name"), phone: f.get("phone"), make: f.get("make"), model: f.get("model"), plate: f.get("plate") || undefined,
      }),
    }).then((r) => r.json());
    setBusy(false);
    setResult(r);
    if (r.code === "SLOT_UNAVAILABLE") pick(service);
  }

  if (result?.ok)
    return (
      <div className="card bg-emerald-50 ring-emerald-200" data-testid="booking-result">
        <p className="text-lg font-semibold">{result.status === "confirmed" ? "✅ Prenotazione confermata" : "🕐 Richiesta inviata"}</p>
        <p className="mt-1">{result.service} – consegna veicolo {result.when}.</p>
        {result.status !== "confirmed" && <p className="text-sm">L&apos;officina deve ancora confermare: verrai ricontattato.</p>}
        {result.collection && <p className="text-sm text-slate-600">{result.collection}</p>}
      </div>
    );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {services.map((s) => (
          <button key={s.code} type="button" onClick={() => pick(s.code)} className={service === s.code ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>{s.name}</button>
        ))}
      </div>
      {note && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{note}</p>}
      {days && days.length === 0 && <p className="text-slate-600">Nessuna disponibilità online nei prossimi giorni. Chiamaci o scrivici.</p>}
      {days && days.length > 0 && (
        <div className="grid gap-3">
          {days.map((d) => (
            <div key={d.label}>
              <p className="mb-1 text-sm font-semibold capitalize">{d.label}</p>
              <div className="flex flex-wrap gap-2">
                {d.slots.map((s) => (
                  <button key={s.start} type="button" onClick={() => setStart(s.start)} className={`rounded-lg px-3 py-2 text-sm font-semibold ring-1 ${start === s.start ? "bg-blue-700 text-white ring-blue-700" : "bg-white ring-slate-300"}`}>{s.time}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {start && (
        <form onSubmit={submit} className="card grid gap-3">
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="f-first">Nome *</label><input id="f-first" className="input" name="first_name" autoComplete="given-name" required /></div>
            <div><label className="label" htmlFor="f-last">Cognome *</label><input id="f-last" className="input" name="last_name" autoComplete="family-name" required /></div>
          </div>
          <div><label className="label" htmlFor="f-phone">Telefono *</label><input id="f-phone" className="input" name="phone" type="tel" required /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="f-make">Marca</label><input id="f-make" className="input" name="make" /></div>
            <div><label className="label" htmlFor="f-model">Modello</label><input id="f-model" className="input" name="model" /></div>
          </div>
          {requiresPlate && <div><label className="label" htmlFor="f-plate">Targa *</label><input id="f-plate" className="input uppercase" name="plate" required /></div>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="privacy" required className="mt-1" /> Ho letto l&apos;<a className="underline" href={`/officina/${slug}/privacy`} target="_blank">informativa privacy</a> *</label>
          {result?.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{result.error}</p>}
          <button className="btn-primary" disabled={busy}>{busy ? "Invio…" : "Prenota"}</button>
        </form>
      )}
    </div>
  );
}
