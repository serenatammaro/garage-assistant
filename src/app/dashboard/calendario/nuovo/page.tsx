import crypto from "node:crypto";
import { DateTime } from "luxon";
import { PageTitle } from "@/components/ui";
import { dash } from "@/lib/dash";
import { findAvailableSlots, listServices } from "@/lib/booking/availability";
import { fmtTime, nowUtc } from "@/lib/time";
import { createManualAppointment } from "../../../actions";

export default async function NewAppointment({ searchParams }: { searchParams: Promise<{ service?: string; date?: string; errore?: string }> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant) => {
    const services = await listServices(tx);
    const date = sp.date || nowUtc().setZone(tenant.timezone).toISODate()!;
    const svc = services.find((s) => s.id === sp.service) ?? null;
    const avail = svc ? await findAvailableSlots(tx, tenant, svc, { fromDay: date, days: 1 }) : null;
    return { tz: tenant.timezone, services, date, svc, avail };
  });
  return (
    <div className="max-w-xl">
      <PageTitle title="Nuovo appuntamento" subtitle="Inserimento manuale: aggiorna subito la disponibilità su telefono, WhatsApp e sito." />
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}
      <form method="get" className="card mb-4 grid gap-3">
        <div>
          <label className="label" htmlFor="f-service">Servizio</label>
          <select id="f-service" name="service" className="input" defaultValue={data.svc?.id ?? ""} required>
            <option value="" disabled>Scegli…</option>
            {data.services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.duration_minutes} min)</option>)}
          </select>
        </div>
        <div><label className="label" htmlFor="f-day">Giorno</label><input id="f-day" className="input" type="date" name="date" defaultValue={data.date} required /></div>
        <button className="btn-secondary">Mostra orari liberi</button>
      </form>

      {data.svc && data.avail && (
        <form action={createManualAppointment} className="card grid gap-3">
          <input type="hidden" name="serviceId" value={data.svc.id} />
          <input type="hidden" name="date" value={data.date} />
          <input type="hidden" name="idem" value={`manual-${crypto.randomUUID()}`} />
          <fieldset>
            <legend className="label">Orario di consegna veicolo – {DateTime.fromISO(data.date).setLocale("it").toFormat("cccc d LLLL")}</legend>
            {data.avail.slots.length === 0 ? (
              <p className="text-sm text-slate-600">Nessun orario libero calcolato per questo giorno.</p>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {data.avail.slots.map((s, k) => (
                  <label key={s.start} className="flex cursor-pointer items-center justify-center rounded-xl bg-slate-50 py-3 font-semibold ring-1 ring-slate-200 has-[:checked]:bg-blue-700 has-[:checked]:text-white">
                    <input type="radio" name="slot" value={s.start} className="sr-only" defaultChecked={k === 0} />
                    {fmtTime(s.start, data.tz)}
                  </label>
                ))}
              </div>
            )}
            {!data.avail.externalVerified && <p className="mt-2 text-sm text-amber-800">Calendario esterno non raggiungibile: verificare a mano.</p>}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-blue-700">Orario diverso (forzatura del titolare)</summary>
              <div className="mt-2 flex items-center gap-3">
                <input className="input w-36" type="time" name="custom_time" />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="override" /> Ignora capacità</label>
              </div>
              <p className="mt-1 text-xs text-slate-500">Se indichi un orario qui, ha la precedenza su quello selezionato sopra. Deve comunque essere nell&apos;orario di apertura.</p>
            </details>
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="f-first">Nome</label><input id="f-first" className="input" name="first_name" /></div>
            <div><label className="label" htmlFor="f-last">Cognome *</label><input id="f-last" className="input" name="last_name" required /></div>
          </div>
          <div><label className="label" htmlFor="f-phone">Telefono *</label><input id="f-phone" className="input" name="phone" type="tel" required inputMode="tel" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="f-make">Marca</label><input id="f-make" className="input" name="make" /></div>
            <div><label className="label" htmlFor="f-model">Modello</label><input id="f-model" className="input" name="model" /></div>
          </div>
          <div><label className="label" htmlFor="f-plate">Targa {data.svc.requires_plate ? "*" : "(facoltativa)"}</label><input id="f-plate" className="input uppercase" name="plate" required={data.svc.requires_plate} /></div>
          <div><label className="label" htmlFor="f-notes">Note</label><textarea id="f-notes" className="input" name="notes" rows={2} /></div>
          <button className="btn-primary">Salva appuntamento</button>
        </form>
      )}
    </div>
  );
}
