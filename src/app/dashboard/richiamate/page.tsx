import Link from "next/link";
import { DateTime } from "luxon";
import { Badge, channelIcon, Empty, PageTitle, Section, statusTone } from "@/components/ui";
import { getDict } from "@/i18n";
import { listCallbacks } from "@/lib/callbacks";
import { dash } from "@/lib/dash";
import { createManualCallback, setCallbackStatus } from "../../actions";

const d = getDict("it");

export default async function Callbacks({ searchParams }: { searchParams: Promise<{ vista?: string; ok?: string; errore?: string }> }) {
  const sp = await searchParams;
  const closed = sp.vista === "chiuse";
  const data = await dash(async (tx, tenant) => ({
    tz: tenant.timezone,
    list: await listCallbacks(tx, closed ? ["completed", "cancelled"] : ["new", "pending", "in_progress"]),
    employees: await tx.query<{ id: string; name: string }>("select id, name from employees where active order by name"),
  }));
  return (
    <div>
      <PageTitle title="Richiamate" subtitle="Clienti che aspettano di essere ricontattati" />
      {sp.ok && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">Richiamata registrata.</p>}
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}
      <div className="mb-4 flex gap-2">
        <Link href="/dashboard/richiamate" className={closed ? "btn-secondary btn-sm" : "btn-primary btn-sm"}>Da fare</Link>
        <Link href="/dashboard/richiamate?vista=chiuse" className={closed ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>Chiuse</Link>
      </div>
      {data.list.length === 0 ? <Empty>Nessuna richiamata.</Empty> : (
        <ul className="grid gap-3">
          {data.list.map((c) => (
            <li key={c.id} className={`card ${c.priority === "high" || c.priority === "urgent" ? "border-l-4 border-amber-500" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-lg font-semibold">{c.name ?? "Cliente"} <span className="text-base font-normal text-slate-600">{c.phone}</span></p>
                <div className="flex gap-1">
                  <Badge tone={statusTone[c.priority]}>{d.status.priority[c.priority as "normal"]}</Badge>
                  <Badge tone={c.status === "completed" ? "green" : c.status === "new" ? "red" : "blue"}>{d.status.callback[c.status]}</Badge>
                </div>
              </div>
              <p className="mt-1">{c.reason}</p>
              {c.vehicle_text && <p className="text-sm text-slate-600">🚗 {c.vehicle_text}</p>}
              {c.summary && c.summary !== c.reason && <p className="mt-1 text-sm text-slate-600">{c.summary}</p>}
              <p className="mt-1 text-xs text-slate-500">
                {channelIcon[c.channel]} {d.status.channel[c.channel as "phone"]} · {DateTime.fromJSDate(new Date(c.created_at)).setZone(data.tz).setLocale("it").toFormat("ccc d LLL HH:mm")}
                {c.employee_name && ` · assegnata a ${c.employee_name}`}
                {c.interaction_id && <> · <Link className="underline" href={`/dashboard/storico/${c.interaction_id}`}>conversazione</Link></>}
              </p>
              {c.resolution_notes && <p className="mt-1 rounded-lg bg-slate-50 p-2 text-sm">📝 {c.resolution_notes}</p>}
              {!closed && (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <a href={`tel:${c.phone}`} className="btn-primary">📞 Chiama</a>
                    <form action={setCallbackStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="completed" /><button className="btn-success w-full">✓ Completata</button></form>
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm text-blue-700">Altre azioni</summary>
                    <form action={setCallbackStatus} className="mt-2 grid gap-2">
                      <input type="hidden" name="id" value={c.id} />
                      <select name="status" className="input" defaultValue={c.status}>
                        {(["new", "pending", "in_progress", "completed", "cancelled"] as const).map((s) => <option key={s} value={s}>{d.status.callback[s]}</option>)}
                      </select>
                      <select name="employee" className="input" defaultValue={c.assigned_employee_id ?? ""}>
                        <option value="">Non assegnata</option>
                        {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                      </select>
                      <textarea name="notes" className="input" rows={2} placeholder="Note di esito (es. richiamato, preventivo inviato)" />
                      <button className="btn-secondary">Aggiorna</button>
                    </form>
                  </details>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <Section title="Registra una richiamata">
        <form id="nuova" action={createManualCallback} className="card grid gap-3">
          <div><label className="label" htmlFor="f-name">Nome</label><input id="f-name" className="input" name="name" /></div>
          <div><label className="label" htmlFor="f-phone">Telefono *</label><input id="f-phone" className="input" name="phone" type="tel" required /></div>
          <div><label className="label" htmlFor="f-reason">Motivo *</label><input id="f-reason" className="input" name="reason" required minLength={3} /></div>
          <div><label className="label" htmlFor="f-priority">Priorità</label>
            <select id="f-priority" name="priority" className="input" defaultValue="normal">
              <option value="low">Bassa</option><option value="normal">Normale</option><option value="high">Alta</option>
            </select>
          </div>
          <button className="btn-primary">Salva</button>
        </form>
      </Section>
    </div>
  );
}
