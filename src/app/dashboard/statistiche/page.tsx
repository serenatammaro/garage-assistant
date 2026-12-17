import Link from "next/link";
import { Badge, PageTitle, Section } from "@/components/ui";
import { getDict } from "@/i18n";
import { getAnalytics, type Period } from "@/lib/analytics";
import { dash } from "@/lib/dash";

const d = getDict("it");

export default async function Stats({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const sp = await searchParams;
  const period = (["day", "week", "month"].includes(sp.periodo ?? "") ? sp.periodo : "week") as Period;
  const a = await dash((tx) => getAnalytics(tx, period));
  const m = a.measured;
  const max = Math.max(1, ...m.daily.map((x) => x.n));
  const Tile = ({ label, value }: { label: string; value: string | number }) => (
    <div className="card"><p className="text-2xl font-bold">{value}</p><p className="text-sm text-slate-600">{label}</p></div>
  );
  return (
    <div>
      <PageTitle title="Statistiche" subtitle={`${a.from} → ${a.to}`} />
      <div className="mb-4 flex gap-2">
        {([["day", "Oggi"], ["week", "7 giorni"], ["month", "30 giorni"]] as const).map(([p, l]) => (
          <Link key={p} href={`?periodo=${p}`} className={p === period ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>{l}</Link>
        ))}
      </div>
      {a.containsDemoData && <p className="mb-4 rounded-xl bg-violet-50 p-3 text-sm text-violet-900">Include <b>dati dimostrativi</b>: i numeri non rappresentano un&apos;attività reale.</p>}
      <Section title="Valori misurati" action={<Badge tone="green">misurato</Badge>}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Contatti totali" value={m.totalInteractions} />
          <Tile label="📞 Telefonate" value={m.phone} />
          <Tile label="💬 WhatsApp" value={m.whatsapp} />
          <Tile label="🌐 Sito web" value={m.web} />
          <Tile label="Appuntamenti automatici" value={m.autoAppointments} />
          <Tile label="Appuntamenti manuali" value={m.manualAppointments} />
          <Tile label="Richiamate" value={m.callbacks} />
          <Tile label="Urgenze" value={m.urgent} />
          <Tile label="Risolte" value={m.resolved} />
          <Tile label="Passate al titolare" value={m.escalated} />
          <Tile label="Incomplete/fallite" value={m.failed} />
          <Tile label="Durata media" value={`${Math.floor(m.avgDurationSeconds / 60)}m ${m.avgDurationSeconds % 60}s`} />
        </div>
        <p className="mt-2 text-sm text-slate-600">Minuti di conversazione gestiti dall&apos;assistente: <b>{m.totalConversationMinutes}</b>. <span className="text-xs">Non equivalgono necessariamente a tempo risparmiato dal personale.</span></p>
      </Section>
      <Section title="Contatti per giorno">
        <div className="card flex h-40 items-end gap-1">
          {m.daily.map((x) => (
            <div key={x.day} className="flex flex-1 flex-col items-center gap-1" title={`${x.day}: ${x.n}`}>
              <span className="text-xs font-semibold">{x.n}</span>
              <div className="w-full rounded-t bg-blue-600" style={{ height: `${(x.n / max) * 100}px` }} />
              <span className="text-[10px] text-slate-500">{x.day.slice(8)}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Servizi più richiesti">
        <ul className="card grid gap-1 text-sm">{m.topServices.length ? m.topServices.map((s) => <li key={s.name} className="flex justify-between"><span>{s.name}</span><b>{s.n}</b></li>) : <li>—</li>}</ul>
      </Section>
      <Section title="Esiti">
        <ul className="card grid gap-1 text-sm">{Object.entries(m.outcomes).map(([k, v]) => <li key={k} className="flex justify-between"><span>{d.status.outcome[k as "info"] ?? "In corso"}</span><b>{v}</b></li>)}</ul>
      </Section>
      <Section title="Costi e consumi" action={<Badge tone="amber">stima</Badge>}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Costo stimato (€)" value={a.estimated.costEur.toFixed(2)} />
          <Tile label="Richieste AI" value={a.estimated.aiRequests} />
          <Tile label="Minuti telefono" value={a.estimated.phoneMinutes} />
          <Tile label="Messaggi inviati" value={a.estimated.messages} />
        </div>
        <p className="mt-2 text-xs text-slate-500">Stime basate su tariffe configurabili; in demo i servizi simulati hanno costo zero.</p>
      </Section>
    </div>
  );
}
