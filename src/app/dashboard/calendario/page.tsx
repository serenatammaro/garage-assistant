import Link from "next/link";
import { DateTime } from "luxon";
import { Badge, Empty, PageTitle, statusTone } from "@/components/ui";
import { getDict } from "@/i18n";
import { dash } from "@/lib/dash";
import { fmtTime, nowUtc } from "@/lib/time";
import { changeAppointmentStatus, moveAppointment } from "../../actions";

const d = getDict("it");

export default async function Calendar({ searchParams }: { searchParams: Promise<{ date?: string; ok?: string; errore?: string }> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant) => {
    const tz = tenant.timezone;
    const day = sp.date && DateTime.fromISO(sp.date, { zone: tz }).isValid ? DateTime.fromISO(sp.date, { zone: tz }) : nowUtc().setZone(tz).startOf("day");
    const weekStart = day.startOf("week");
    const counts = await tx.query<{ d: string; n: string }>(
      `select to_char(starts_at at time zone $3, 'YYYY-MM-DD') as d, count(*) as n from appointments
       where starts_at >= $1 and starts_at < $2 and status <> 'cancelled' group by 1`,
      [weekStart.toUTC().toISO(), weekStart.plus({ days: 7 }).toUTC().toISO(), tz],
    );
    const appts = await tx.query<Record<string, any>>(
      `select a.*, s.name as service_name, c.name as customer_name, c.phone, v.make, v.model, v.plate
       from appointments a join services s on s.id = a.service_id left join customers c on c.id = a.customer_id left join vehicles v on v.id = a.vehicle_id
       where a.starts_at >= $1 and a.starts_at < $2 order by a.starts_at`,
      [day.toUTC().toISO(), day.plus({ days: 1 }).toUTC().toISO()],
    );
    const closure = await tx.query<{ reason: string }>("select reason from closures where $1::date between starts_on and ends_on", [day.toISODate()]);
    const external = await tx.query<{ title: string; starts_at: Date; ends_at: Date }>(
      "select title, starts_at, ends_at from calendar_sandbox_events where source_appointment_id is null and starts_at < $2 and ends_at > $1",
      [day.toUTC().toISO(), day.plus({ days: 1 }).toUTC().toISO()],
    );
    return { tz, day, weekStart, counts: Object.fromEntries(counts.map((c) => [c.d, Number(c.n)])), appts, closure: closure[0]?.reason, external };
  });
  const { tz, day } = data;
  const link = (dt: DateTime) => `/dashboard/calendario?date=${dt.toISODate()}`;

  return (
    <div>
      <PageTitle title="Calendario" subtitle="Le prenotazioni di tutti i canali (telefono, WhatsApp, sito, manuali)" action={<Link href={`/dashboard/calendario/nuovo?date=${day.toISODate()}`} className="btn-primary btn-sm">＋ Nuovo</Link>} />
      {sp.ok && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">Appuntamento salvato.</p>}
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}
      <div className="mb-3 flex items-center justify-between">
        <Link href={link(day.minus({ weeks: 1 }))} className="btn-secondary btn-sm">‹ Sett.</Link>
        <p className="font-semibold capitalize">{day.setLocale("it").toFormat("LLLL yyyy")}</p>
        <Link href={link(day.plus({ weeks: 1 }))} className="btn-secondary btn-sm">Sett. ›</Link>
      </div>
      <div className="mb-4 grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, i) => data.weekStart.plus({ days: i })).map((dt) => {
          const sel = dt.hasSame(day, "day");
          const n = data.counts[dt.toISODate()!] ?? 0;
          return (
            <Link key={i(dt)} href={link(dt)} className={`flex flex-col items-center rounded-xl py-2 text-sm ${sel ? "bg-blue-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>
              <span className="text-xs uppercase">{dt.setLocale("it").toFormat("ccc")}</span>
              <span className="text-lg font-bold">{dt.day}</span>
              <span className={`text-[10px] ${sel ? "text-blue-100" : "text-slate-500"}`}>{n > 0 ? `${n} app.` : " "}</span>
            </Link>
          );
        })}
      </div>
      {data.closure && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-amber-900">Officina chiusa: {data.closure}</p>}
      {data.external.map((e, k) => (
        <p key={k} className="mb-2 rounded-xl bg-violet-50 p-3 text-sm text-violet-900">
          🗓 {fmtTime(e.starts_at, tz)}–{fmtTime(e.ends_at, tz)} {e.title}
        </p>
      ))}
      {data.appts.length === 0 ? <Empty>Nessun appuntamento.</Empty> : (
        <ul className="grid gap-2">
          {data.appts.map((a) => (
            <li key={a.id} className={`card ${a.status === "cancelled" ? "opacity-50" : ""}`}>
              <div className="flex items-start gap-3">
                <div className="w-16 shrink-0">
                  <p className="text-lg font-bold">{fmtTime(a.starts_at, tz)}</p>
                  <p className="text-xs text-slate-500">lavoro fino {fmtTime(a.work_ends_at, tz)}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{a.service_name}</p>
                    <Badge tone={statusTone[a.status]}>{d.status.appointment[a.status as "pending"]}</Badge>
                    <Badge>{d.status.source[a.source as "phone"]}</Badge>
                    {a.calendar_sync_status === "failed" && <Badge tone="red">Sync calendario fallita</Badge>}
                  </div>
                  <p className="text-sm text-slate-700">{a.customer_name} {a.phone && <a className="text-blue-700 underline" href={`tel:${a.phone}`}>{a.phone}</a>}</p>
                  <p className="text-sm text-slate-600">{[a.make, a.model, a.plate].filter(Boolean).join(" ") || "Veicolo non indicato"}</p>
                  {a.collection_note && <p className="text-xs text-slate-500">Ritiro: {a.collection_note}</p>}
                  {a.pending_reason && <p className="text-xs text-amber-800">{a.pending_reason}</p>}
                </div>
              </div>
              {a.status !== "cancelled" && a.status !== "completed" && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium text-blue-700">Gestisci</summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {a.status === "pending" && <StatusBtn id={a.id} status="confirmed" label="✓ Conferma" cls="btn-success" />}
                    <StatusBtn id={a.id} status="completed" label="Completato" cls="btn-secondary" />
                    <StatusBtn id={a.id} status="no_show" label="Non presentato" cls="btn-secondary" />
                    <StatusBtn id={a.id} status="cancelled" label="Annulla" cls="btn-danger" />
                  </div>
                  <form action={moveAppointment} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={a.id} />
                    <div><label className="label">Nuova data<input className="input mt-1" type="date" name="date" defaultValue={day.toISODate()!} required /></label></div>
                    <div><label className="label">Ora<input className="input mt-1" type="time" name="time" defaultValue={fmtTime(a.starts_at, tz)} required /></label></div>
                    <button className="btn-secondary btn-sm">Sposta</button>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const i = (dt: DateTime) => dt.toISODate()!;

function StatusBtn({ id, status, label, cls }: { id: string; status: string; label: string; cls: string }) {
  return (
    <form action={changeAppointmentStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button className={`${cls} btn-sm`}>{label}</button>
    </form>
  );
}
