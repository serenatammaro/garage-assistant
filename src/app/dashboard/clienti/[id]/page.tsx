import Link from "next/link";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { Badge, channelIcon, PageTitle, Section, SimTag, statusTone } from "@/components/ui";
import { getDict } from "@/i18n";
import { dash } from "@/lib/dash";
import { MockWmsProvider } from "@/lib/integrations/wms";
import { eraseCustomerAction, updateCustomerName } from "../../../actions";

const d = getDict("it");

export default async function Customer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ errore?: string; ok?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await dash(async (tx, tenant, s) => {
    const [c] = await tx.query<Record<string, any>>("select * from customers where id = $1", [id]);
    if (!c) return null;
    return {
      tz: tenant.timezone, isDemo: tenant.is_demo, c, canEdit: s.role !== "staff",
      vehicles: await tx.query<Record<string, any>>("select * from vehicles where customer_id = $1", [id]),
      appts: await tx.query<Record<string, any>>("select a.*, s.name as service_name from appointments a join services s on s.id = a.service_id where customer_id = $1 order by starts_at desc", [id]),
      interactions: await tx.query<Record<string, any>>("select * from interactions where customer_id = $1 order by started_at desc limit 20", [id]),
    };
  });
  if (!data) notFound();
  const wms = new MockWmsProvider();
  const histories = data.isDemo ? await Promise.all(data.vehicles.map(async (v) => ({ plate: v.plate, items: v.plate ? await wms.getVehicleHistory(v.plate) : [] }))) : [];
  const f = (x: Date) => DateTime.fromJSDate(new Date(x)).setZone(data.tz).setLocale("it").toFormat("d LLL yyyy HH:mm");
  return (
    <div className="max-w-2xl">
      <Link href="/dashboard/clienti" className="text-sm text-blue-700 underline">‹ Clienti</Link>
      <PageTitle title={data.c.name ?? "Cliente"} subtitle={data.c.phone} action={<a href={`tel:${data.c.phone}`} className="btn-primary btn-sm">📞 Chiama</a>} />
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}
      {sp.ok && <p className="mb-3 rounded-xl bg-green-50 p-3 text-green-800">Nome salvato.</p>}
      {data.c.notes && <p className="card mb-4 text-sm">{data.c.notes}</p>}
      <details className="card mb-4">
        <summary className="cursor-pointer text-sm font-semibold">Modifica nome e cognome</summary>
        <form action={updateCustomerName} className="mt-3 grid gap-2">
          <input type="hidden" name="id" value={data.c.id} />
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="c-first">Nome</label><input id="c-first" className="input" name="first_name" maxLength={60} defaultValue={data.c.first_name ?? ""} /></div>
            <div><label className="label" htmlFor="c-last">Cognome *</label><input id="c-last" className="input" name="last_name" maxLength={60} required defaultValue={data.c.last_name ?? ""} /></div>
          </div>
          <p className="text-xs text-slate-500">Vanno bene cognomi di più parole e con accenti o apostrofi (es. De Luca, D&apos;Amico, Nicolò).</p>
          <button className="btn-secondary btn-sm justify-self-start">Salva</button>
        </form>
      </details>
      <Section title="Veicoli">
        <ul className="grid gap-2">{data.vehicles.map((v) => (
          <li key={v.id} className="card text-sm"><b>{v.make} {v.model}</b> {v.plate && `· ${v.plate}`} {v.year && `· ${v.year}`} {v.mileage && `· ${v.mileage.toLocaleString("it")} km`}</li>
        ))}</ul>
      </Section>
      <Section title="Appuntamenti">
        <ul className="grid gap-2">{data.appts.map((a) => (
          <li key={a.id} className="card flex items-center justify-between text-sm"><span>{a.service_name} · {f(a.starts_at)}</span><Badge tone={statusTone[a.status]}>{d.status.appointment[a.status as "pending"]}</Badge></li>
        ))}</ul>
      </Section>
      <Section title="Comunicazioni">
        <ul className="grid gap-2">{data.interactions.map((i) => (
          <li key={i.id}><Link href={`/dashboard/storico/${i.id}`} className="card block text-sm">{channelIcon[i.channel]} {f(i.started_at)} — {i.summary ?? "—"}</Link></li>
        ))}</ul>
      </Section>
      {data.isDemo && (
        <Section title="Storico lavori dal gestionale" action={<SimTag label="Integrazione simulata" />}>
          <div className="card text-sm">
            {histories.every((h) => h.items.length === 0) ? <p className="text-slate-500">Nessun dato nel gestionale simulato.</p> : histories.map((h) => h.items.map((it, k) => (
              <p key={`${h.plate}-${k}`}>{h.plate} · {it.date} · {it.description}</p>
            )))}
            <p className="mt-2 text-xs text-slate-500">Dati FITTIZI. Nessun collegamento reale con il gestionale dell&apos;officina. L&apos;assistente non usa questi dati nelle risposte.</p>
          </div>
        </Section>
      )}
      {data.canEdit && (
        <Section title="Privacy (GDPR)">
          <div className="card grid gap-3 text-sm">
            <a href={`/dashboard/clienti/${data.c.id}/export`} className="btn-secondary">Scarica tutti i dati del cliente (JSON)</a>
            <details>
              <summary className="cursor-pointer font-semibold text-red-700">Cancella i dati del cliente…</summary>
              <form action={eraseCustomerAction} className="mt-2 grid gap-2">
                <p>Elimina nome, telefono, veicoli, messaggi e richiamate di questo cliente. Gli appuntamenti restano senza dati personali. <b>Non si può annullare.</b> Le copie su calendari o servizi esterni vanno rimosse anche lì.</p>
                <input type="hidden" name="id" value={data.c.id} />
                <label className="label" htmlFor="f-confirm">Scrivi CANCELLA per confermare</label>
                <input id="f-confirm" name="confirm" className="input" autoComplete="off" required />
                <button className="btn-danger">Cancella definitivamente</button>
              </form>
            </details>
          </div>
        </Section>
      )}
    </div>
  );
}
