import { Badge, PageTitle } from "@/components/ui";
import { dash } from "@/lib/dash";
import { listServices } from "@/lib/booking/availability";
import { saveService } from "../../actions";

export default async function Services({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  const { services, canEdit, resources } = await dash(async (tx, _t, s) => ({
    services: await listServices(tx, false),
    canEdit: s.role !== "staff",
    resources: Object.fromEntries((await tx.query<{ id: string; name: string; quantity: number }>("select * from resources")).map((r) => [r.id, `${r.name} ×${r.quantity}`])),
  }));
  return (
    <div className="max-w-2xl">
      <PageTitle title="Servizi" subtitle="Durate e capacità: i valori contrassegnati “demo” sono dimostrativi e vanno verificati con l'officina." />
      {ok && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">Servizio aggiornato.</p>}
      <ul className="grid gap-3">
        {services.map((s) => (
          <li key={s.id} className="card">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-lg font-semibold">{s.name}</p>
              {s.is_demo_value && <Badge tone="purple">valori demo</Badge>}
              {s.auto_booking && !s.requires_approval ? <Badge tone="green">Prenotabile in automatico</Badge> : <Badge tone="amber">Serve il titolare</Badge>}
              {!s.active && <Badge>Disattivato</Badge>}
            </div>
            <p className="text-sm text-slate-600">{s.description}</p>
            <p className="mt-1 text-sm">Lavoro stimato: <b>{s.duration_minutes} min</b> · Max/giorno: <b>{s.max_per_day ?? "—"}</b> · Risorsa: {s.resource_id ? resources[s.resource_id] : "—"}</p>
            <p className="text-sm text-slate-600">Consegna veicolo: all&apos;orario prenotato. Ritiro (indicativo): {s.collection_note ?? "—"}</p>
            {canEdit && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-blue-700">Modifica</summary>
                <form action={saveService} className="mt-2 grid gap-2">
                  <input type="hidden" name="id" value={s.id} />
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className="label" htmlFor="f-duration_minutes">Durata lavoro (min)</label><input id="f-duration_minutes" className="input" name="duration_minutes" type="number" min={5} defaultValue={s.duration_minutes} /></div>
                    <div><label className="label" htmlFor="f-max_per_day">Max al giorno</label><input id="f-max_per_day" className="input" name="max_per_day" type="number" min={0} defaultValue={s.max_per_day ?? ""} /></div>
                  </div>
                  <div><label className="label" htmlFor="f-collection_note">Nota ritiro indicativo</label><input id="f-collection_note" className="input" name="collection_note" defaultValue={s.collection_note ?? ""} /></div>
                  <label className="flex items-center gap-2"><input type="checkbox" name="auto_booking" defaultChecked={s.auto_booking} /> Prenotazione automatica consentita</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="requires_approval" defaultChecked={s.requires_approval} /> Richiede approvazione del titolare</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={s.active} /> Attivo</label>
                  <button className="btn-primary">Salva</button>
                </form>
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
