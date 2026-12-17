import Link from "next/link";
import { DateTime } from "luxon";
import { Badge, channelIcon, Empty, PageTitle, statusTone } from "@/components/ui";
import { getDict } from "@/i18n";
import { dash } from "@/lib/dash";
import { searchInteractions } from "@/lib/history";

const d = getDict("it");

export default async function History({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant) => ({
    tz: tenant.timezone,
    rows: await searchInteractions(tx, {
      from: sp.dal || undefined, to: sp.al || undefined, channel: sp.canale || undefined, outcome: sp.esito || undefined,
      resolution: sp.stato || undefined, q: sp.q || undefined, priority: sp.priorita || undefined, category: sp.tipo || undefined,
    }),
  }));
  return (
    <div>
      <PageTitle title="Storico conversazioni" subtitle="Telefono, WhatsApp, sito e attività manuali. Non è lo storico riparazioni del veicolo." />
      <form className="card mb-4 grid gap-2" method="get">
        <div className="flex gap-2">
          <input className="input" name="q" defaultValue={sp.q} placeholder="Cerca cliente, telefono, targa, testo…" />
          <button className="btn-primary">Cerca</button>
        </div>
        <details open={Object.keys(sp).some((k) => k !== "q" && sp[k])}>
        <summary className="cursor-pointer py-1 text-sm font-medium text-blue-700">Filtri</summary>
        <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        <select className="input" name="canale" defaultValue={sp.canale ?? ""}>
          <option value="">Tutti i canali</option>
          {Object.entries(d.status.channel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" name="esito" defaultValue={sp.esito ?? ""}>
          <option value="">Tutti gli esiti</option>
          {Object.entries(d.status.outcome).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" name="tipo" defaultValue={sp.tipo ?? ""}>
          <option value="">Tutti i tipi</option>
          {[["booking", "Prenotazione"], ["faq", "Informazioni"], ["technical_enquiry", "Domanda tecnica"], ["price_enquiry", "Prezzi"], ["urgent", "Urgenza"], ["cancellation", "Disdetta"], ["reschedule", "Spostamento"], ["callback", "Richiamata"]].map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" name="stato" defaultValue={sp.stato ?? ""}>
          <option value="">Aperte e risolte</option><option value="open">Da risolvere</option><option value="resolved">Risolte</option>
        </select>
        <select className="input" name="priorita" defaultValue={sp.priorita ?? ""}>
          <option value="">Ogni priorità</option><option value="urgent">Solo urgenze</option>
        </select>
        <input className="input" type="date" name="dal" defaultValue={sp.dal} aria-label="Dal" />
        <input className="input" type="date" name="al" defaultValue={sp.al} aria-label="Al" />
        <button className="btn-primary">Filtra</button>
        <Link href="/dashboard/storico" className="btn-secondary">Azzera</Link>
        </div>
        </details>
      </form>
      {data.rows.length === 0 ? <Empty>Nessuna conversazione trovata.</Empty> : (
        <ul className="grid gap-2">
          {data.rows.map((i) => (
            <li key={i.id}>
              <Link href={`/dashboard/storico/${i.id}`} className="card flex items-start gap-3">
                <span className="text-2xl" aria-hidden>{channelIcon[i.channel]}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{i.customer_name ?? i.caller_number ?? "Sconosciuto"}</p>
                    {i.outcome && <Badge tone={statusTone[i.outcome]}>{d.status.outcome[i.outcome]}</Badge>}
                    {i.escalated && <Badge tone="red">Escalation</Badge>}
                    {i.resolution_status === "open" && <Badge tone="amber">Da risolvere</Badge>}
                    {i.is_demo && <Badge tone="purple">Demo</Badge>}
                  </div>
                  <p className="line-clamp-2 text-sm text-slate-600">{i.summary ?? "—"}</p>
                  <p className="text-xs text-slate-500">
                    {DateTime.fromJSDate(new Date(i.started_at)).setZone(data.tz).setLocale("it").toFormat("ccc d LLL yyyy HH:mm")}
                    {i.duration_seconds != null && ` · ${Math.floor(i.duration_seconds / 60)}m ${i.duration_seconds % 60}s`}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
