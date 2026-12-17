import Link from "next/link";
import { DateTime } from "luxon";
import { Badge, channelIcon, Empty, Section, statusTone } from "@/components/ui";
import { getDict } from "@/i18n";
import { dash } from "@/lib/dash";
import { fmtTime, nowUtc } from "@/lib/time";
import { changeUrgentStatus, markNotificationsRead, setCallbackStatus } from "../actions";

const d = getDict("it");

export default async function Home({ searchParams }: { searchParams: Promise<{ notifiche?: string; reset?: string }> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant) => {
    const now = nowUtc().setZone(tenant.timezone);
    const from = now.startOf("day").toUTC().toISO();
    const to = now.endOf("day").toUTC().toISO();
    return {
      tenant,
      today: await tx.query<Record<string, any>>(
        `select a.*, s.name as service_name, c.name as customer_name, c.phone, v.make, v.model, v.plate
         from appointments a join services s on s.id = a.service_id left join customers c on c.id = a.customer_id left join vehicles v on v.id = a.vehicle_id
         where a.starts_at between $1 and $2 and a.status <> 'cancelled' order by a.starts_at`, [from, to]),
      pending: await tx.query<Record<string, any>>(
        `select a.*, s.name as service_name, c.name as customer_name from appointments a join services s on s.id = a.service_id
         left join customers c on c.id = a.customer_id where a.status = 'pending' and a.starts_at > now() order by a.starts_at limit 5`),
      urgent: await tx.query<Record<string, any>>("select * from urgent_requests where status <> 'resolved' order by created_at desc"),
      callbacks: await tx.query<Record<string, any>>("select * from callbacks where status in ('new','pending','in_progress') order by created_at limit 5"),
      recent: await tx.query<Record<string, any>>(
        "select i.*, c.name as customer_name from interactions i left join customers c on c.id = i.customer_id order by started_at desc limit 6"),
      notifications: await tx.query<Record<string, any>>("select * from notifications where channel = 'dashboard' order by created_at desc limit 10"),
    };
  });
  const tz = data.tenant.timezone;
  const modeLabel = { unanswered: "Chiamate senza risposta", after_hours: "Fuori orario e pausa pranzo", full: "Receptionist completa" }[data.tenant.receptionist_mode];

  return (
    <div>
      {sp.reset && <p className="mb-4 rounded-xl bg-emerald-50 p-3 text-emerald-800">Dati demo ripristinati.</p>}
      {sp.notifiche && (
        <Section title="Notifiche" action={<form action={markNotificationsRead}><button className="text-sm text-blue-700 underline">Segna come lette</button></form>}>
          <ul className="grid gap-2">
            {data.notifications.map((n) => (
              <li key={n.id} className={`card ${n.read_at ? "opacity-60" : ""}`}>
                <p className="font-semibold">{n.title}</p>
                <p className="whitespace-pre-line text-sm text-slate-600">{n.body}</p>
                <p className="mt-1 text-xs text-slate-400">{DateTime.fromJSDate(new Date(n.created_at)).setZone(tz).toFormat("dd/MM HH:mm")}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {data.urgent.length > 0 && (
        <Section title={`🚨 Urgenze (${data.urgent.length})`}>
          <ul className="grid gap-2">
            {data.urgent.map((u) => (
              <li key={u.id} className="card border-l-4 border-red-600">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{u.name ?? "Cliente"} {u.vehicle_text ? `· ${u.vehicle_text}` : ""}</p>
                  <Badge tone={statusTone[u.status]}>{d.status.urgent[u.status as "open"]}</Badge>
                </div>
                <p className="mt-1 text-sm">{u.description}</p>
                {u.location && <p className="text-sm text-slate-600">📍 {u.location}</p>}
                {u.notification_failed && <p className="mt-1 text-sm font-semibold text-red-700">⚠ Notifica esterna non consegnata</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {u.phone && <a href={`tel:${u.phone}`} className="btn-danger btn-sm">📞 Chiama {u.phone}</a>}
                  {u.status === "open" && (
                    <form action={changeUrgentStatus}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="status" value="acknowledged" /><button className="btn-secondary btn-sm">Presa in carico</button></form>
                  )}
                  <form action={changeUrgentStatus}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="status" value="resolved" /><button className="btn-secondary btn-sm">Risolta</button></form>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3">
        <Link href="/dashboard/calendario/nuovo" className="btn-primary">＋ Nuovo appuntamento</Link>
        <Link href="/dashboard/richiamate#nuova" className="btn-secondary">＋ Richiamata</Link>
      </div>

      <Section title={`Oggi · ${nowUtc().setZone(tz).setLocale("it").toFormat("cccc d LLLL")}`} action={<Link className="text-sm text-blue-700 underline" href="/dashboard/calendario">Calendario</Link>}>
        {data.today.length === 0 ? <Empty>Nessun appuntamento oggi.</Empty> : (
          <ul className="grid gap-2">
            {data.today.map((a) => (
              <li key={a.id} className="card flex items-center gap-3">
                <p className="w-14 text-lg font-bold">{fmtTime(a.starts_at, tz)}</p>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{a.service_name}</p>
                  <p className="truncate text-sm text-slate-600">{a.customer_name} · {[a.make, a.model, a.plate].filter(Boolean).join(" ")}</p>
                </div>
                <Badge tone={statusTone[a.status]}>{d.status.appointment[a.status as "pending"]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {data.pending.length > 0 && (
        <Section title="Prenotazioni da confermare">
          <ul className="grid gap-2">
            {data.pending.map((a) => (
              <li key={a.id}><Link href={`/dashboard/calendario?date=${DateTime.fromJSDate(new Date(a.starts_at)).setZone(tz).toISODate()}`} className="card block">
                <p className="font-semibold">{a.service_name} · {DateTime.fromJSDate(new Date(a.starts_at)).setZone(tz).setLocale("it").toFormat("ccc d LLL HH:mm")}</p>
                <p className="text-sm text-slate-600">{a.customer_name} — {a.pending_reason}</p>
              </Link></li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Clienti da richiamare" action={<Link className="text-sm text-blue-700 underline" href="/dashboard/richiamate">Tutte</Link>}>
        {data.callbacks.length === 0 ? <Empty>Nessuna richiamata in attesa. 👍</Empty> : (
          <ul className="grid gap-2">
            {data.callbacks.map((c) => (
              <li key={c.id} className="card">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{c.name ?? c.phone}</p>
                  <Badge tone={statusTone[c.priority]}>{d.status.priority[c.priority as "normal"]}</Badge>
                </div>
                <p className="text-sm text-slate-600">{c.reason}</p>
                <div className="mt-2 flex gap-2">
                  <a href={`tel:${c.phone}`} className="btn-primary btn-sm flex-1">📞 Chiama</a>
                  <form action={setCallbackStatus} className="flex-1"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="completed" /><button className="btn-success btn-sm w-full">✓ Fatto</button></form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Attività recente" action={<Link className="text-sm text-blue-700 underline" href="/dashboard/storico">Storico</Link>}>
        <ul className="grid gap-2">
          {data.recent.map((i) => (
            <li key={i.id}><Link href={`/dashboard/storico/${i.id}`} className="card flex items-start gap-3">
              <span className="text-xl" aria-hidden>{channelIcon[i.channel]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{i.customer_name ?? i.caller_number ?? "Sconosciuto"}</p>
                <p className="line-clamp-2 text-sm text-slate-600">{i.summary ?? "In corso…"}</p>
              </div>
              {i.outcome && <Badge tone={statusTone[i.outcome]}>{d.status.outcome[i.outcome as "info"]}</Badge>}
            </Link></li>
          ))}
        </ul>
      </Section>

      <Section title="Assistente virtuale">
        <div className="card text-sm">
          <p>Stato: <b>{data.tenant.receptionist_enabled ? "attivo" : "in pausa"}</b> · Prenotazione automatica: <b>{data.tenant.auto_booking_enabled ? "sì" : "no (solo richieste)"}</b></p>
          <p>Modalità: <b>{modeLabel}</b></p>
        </div>
      </Section>
    </div>
  );
}
