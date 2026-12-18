import { SURNAME_ORDER } from "@/lib/customers-order";
import Link from "next/link";
import { Empty, PageTitle } from "@/components/ui";
import { dash } from "@/lib/dash";

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; cancellato?: string }> }) {
  const { q, cancellato } = await searchParams;
  const rows = await dash((tx) =>
    tx.query<Record<string, any>>(
      `select c.*, (select string_agg(coalesce(v.make,'') || ' ' || coalesce(v.model,'') || coalesce(' ' || v.plate, ''), ', ') from vehicles v where v.customer_id = c.id) as vehicles,
         (select count(*) from appointments a where a.customer_id = c.id) as n_appts
       from customers c
       where $1::text is null or lower(coalesce(c.name,'') || ' ' || coalesce(c.phone,'')) like '%' || lower($1) || '%'
         or exists (select 1 from vehicles v where v.customer_id = c.id and lower(coalesce(v.plate,'') || coalesce(v.make,'') || coalesce(v.model,'')) like '%' || lower($1) || '%')
       order by ${SURNAME_ORDER} limit 200`,
      [q || null],
    ),
  );
  return (
    <div>
      <PageTitle title="Clienti" subtitle="Anagrafica essenziale: solo i dati necessari al servizio." />
      {cancellato && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">Dati del cliente cancellati.</p>}
      <form className="mb-4 flex gap-2"><input className="input" name="q" aria-label="Cerca cliente" defaultValue={q} placeholder="Nome, telefono o targa" /><button className="btn-primary">Cerca</button></form>
      {rows.length === 0 ? <Empty>Nessun cliente.</Empty> : (
        <ul className="grid gap-2">
          {rows.map((c) => (
            <li key={c.id}><Link href={`/dashboard/clienti/${c.id}`} className="card block">
              <p className="font-semibold">{c.last_name ? <>{c.last_name} <span className="font-normal">{c.first_name}</span></> : (c.name ?? "Senza nome")} <span className="font-normal text-slate-600">{c.phone}</span></p>
              <p className="text-sm text-slate-600">{c.vehicles?.trim() || "Nessun veicolo"} · {c.n_appts} appuntamenti</p>
            </Link></li>
          ))}
        </ul>
      )}
    </div>
  );
}
