import { DateTime } from "luxon";
import { PageTitle, Section, Empty } from "@/components/ui";
import { dash } from "@/lib/dash";
import { listSchedule } from "@/lib/schedule";
import { saveHours, scheduleChange } from "../../actions";

const DAYS = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

export default async function Orari({ searchParams }: { searchParams: Promise<{ ok?: string; errore?: string }> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant, s) => ({ tz: tenant.timezone, role: s.role, ...(await listSchedule(tx)) }));
  const canEdit = data.role !== "staff";
  const fmtDay = (d: string) => DateTime.fromISO(d).setLocale("it").toFormat("ccc d LLL yyyy");
  const fmtTs = (d: string, f: string) => DateTime.fromISO(d).setZone(data.tz).setLocale("it").toFormat(f);

  return (
    <div className="max-w-2xl">
      <PageTitle title="Orari e chiusure" subtitle="Valgono subito per telefono, WhatsApp e sito." />
      {sp.ok && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">Salvato.</p>}
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}
      {!canEdit && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-amber-900">Solo il titolare può modificare gli orari.</p>}

      <Section title="Orario settimanale">
        <form action={saveHours} className="grid gap-3">
          {DAYS.map((name, i) => {
            const d = i + 1;
            const h = data.hours.find((x) => x.weekday === d);
            return (
              <fieldset key={d} className="rounded-xl border border-slate-200 p-3">
                <legend className="px-1 font-semibold">{name}</legend>
                <label className="mb-2 flex items-center gap-2">
                  <input type="checkbox" name={`open_${d}`} defaultChecked={!!h} disabled={!canEdit} /> Aperto
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="label">Apre<input className="input mt-1" type="time" name={`opens_${d}`} defaultValue={h?.opens ?? "08:00"} disabled={!canEdit} /></label>
                  <label className="label">Chiude<input className="input mt-1" type="time" name={`closes_${d}`} defaultValue={h?.closes ?? "18:00"} disabled={!canEdit} /></label>
                  <label className="label">Pausa da<input className="input mt-1" type="time" name={`bs_${d}`} defaultValue={h?.break_start ?? ""} disabled={!canEdit} /></label>
                  <label className="label">Pausa a<input className="input mt-1" type="time" name={`be_${d}`} defaultValue={h?.break_end ?? ""} disabled={!canEdit} /></label>
                </div>
              </fieldset>
            );
          })}
          {canEdit && <button className="btn-primary">Salva orari</button>}
        </form>
      </Section>

      <Section title="Chiusure e ferie">
        {data.closures.length === 0 ? <Empty>Nessuna chiusura programmata.</Empty> : (
          <ul className="mb-3 grid gap-2">
            {data.closures.map((c) => (
              <li key={c.id} className="card flex items-center justify-between gap-2">
                <span>{fmtDay(c.starts_on)}{c.ends_on !== c.starts_on && ` → ${fmtDay(c.ends_on)}`}{c.reason && <span className="text-slate-600"> · {c.reason}</span>}</span>
                {canEdit && (
                  <form action={scheduleChange}>
                    <input type="hidden" name="op" value="del_closure" /><input type="hidden" name="id" value={c.id} />
                    <button className="btn-secondary btn-sm" aria-label={`Elimina chiusura ${fmtDay(c.starts_on)}`}>Elimina</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form action={scheduleChange} className="card grid gap-2">
            <input type="hidden" name="op" value="add_closure" />
            <div className="grid grid-cols-2 gap-2">
              <label className="label">Dal<input className="input mt-1" type="date" name="starts_on" required /></label>
              <label className="label">Al (incluso)<input className="input mt-1" type="date" name="ends_on" /></label>
            </div>
            <label className="label">Motivo<input className="input mt-1" name="reason" placeholder="Es. ferie estive" maxLength={120} /></label>
            <button className="btn-secondary">Aggiungi chiusura</button>
          </form>
        )}
      </Section>

      <Section title="Fasce bloccate">
        <p className="mb-2 text-sm text-slate-600">Per bloccare solo alcune ore (es. corso di formazione, meccanico assente).</p>
        {data.blocked.length === 0 ? <Empty>Nessuna fascia bloccata.</Empty> : (
          <ul className="mb-3 grid gap-2">
            {data.blocked.map((b) => (
              <li key={b.id} className="card flex items-center justify-between gap-2">
                <span>{fmtTs(b.starts_at, "ccc d LLL, HH:mm")}–{fmtTs(b.ends_at, "HH:mm")}{b.reason && <span className="text-slate-600"> · {b.reason}</span>}</span>
                {canEdit && (
                  <form action={scheduleChange}>
                    <input type="hidden" name="op" value="del_block" /><input type="hidden" name="id" value={b.id} />
                    <button className="btn-secondary btn-sm">Elimina</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form action={scheduleChange} className="card grid gap-2">
            <input type="hidden" name="op" value="add_block" />
            <label className="label">Giorno<input className="input mt-1" type="date" name="date" required /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="label">Dalle<input className="input mt-1" type="time" name="from" required /></label>
              <label className="label">Alle<input className="input mt-1" type="time" name="to" required /></label>
            </div>
            <label className="label">Motivo<input className="input mt-1" name="reason" maxLength={120} /></label>
            <button className="btn-secondary">Blocca fascia</button>
          </form>
        )}
      </Section>
    </div>
  );
}
