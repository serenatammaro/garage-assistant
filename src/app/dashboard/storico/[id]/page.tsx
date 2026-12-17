import Link from "next/link";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { Badge, channelIcon, PageTitle, Section, statusTone } from "@/components/ui";
import { getDict } from "@/i18n";
import { dash } from "@/lib/dash";

const d = getDict("it");

const EVENT_LABEL: Record<string, string> = {
  "interaction.started": "Conversazione iniziata",
  "interaction.ended": "Conversazione conclusa",
  "availability.checked": "Disponibilità verificata",
  "appointment.confirmed": "Appuntamento confermato",
  "appointment.pending": "Richiesta di appuntamento (da confermare)",
  "appointment.cancelled": "Appuntamento annullato",
  "appointment.modified": "Appuntamento spostato",
  "callback.created": "Richiamata creata",
  "callback.completed": "Richiamata completata",
  "urgent.created": "Urgenza creata",
  "notification.sent": "Titolare avvisato",
  "notification.failed": "Notifica al titolare NON consegnata",
  "faq.answered": "Risposta da FAQ approvate",
  "intent.detected": "Richiesta riconosciuta",
  "security.prompt_injection_detected": "Tentativo di manipolazione bloccato",
  "verification.attempt": "Verifica identità (telefono + targa)",
  "ai.failed": "Errore del fornitore AI – passaggio a modalità di riserva",
  "ai.turn": "Risposta AI",
  "call.disconnected": "Chiamata caduta",
  "call.hangup": "Il cliente ha riagganciato",
  "call.timeout": "Timeout",
  "whatsapp.reply_failed": "Risposta WhatsApp non inviata",
  "usage.limit_reached": "Limite di spesa raggiunto – modalità base",
  "privacy.accepted": "Informativa privacy accettata",
};

export default async function InteractionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await dash(async (tx, tenant) => {
    const [it] = await tx.query<Record<string, any>>(
      `select i.*, c.name as customer_name, c.phone as customer_phone from interactions i left join customers c on c.id = i.customer_id where i.id = $1`, [id]);
    if (!it) return null;
    return {
      tz: tenant.timezone,
      it,
      messages: await tx.query<Record<string, any>>("select * from interaction_messages where interaction_id = $1 order by created_at, id", [id]),
      events: (await tx.query<Record<string, any>>("select * from interaction_events where interaction_id = $1 order by created_at, id", [id])).filter(
        (e) => !(e.type.startsWith("tool.") && !e.type.endsWith(".error")) && e.type !== "confirmation.included_in_reply" && e.type !== "ai.turn",
      ),
    };
  });
  if (!data) notFound();
  const { it, tz } = data;
  const f = (x: Date) => DateTime.fromJSDate(new Date(x)).setZone(tz).toFormat("HH:mm:ss");
  return (
    <div className="max-w-2xl">
      <Link href="/dashboard/storico" className="text-sm text-blue-700 underline">‹ Storico</Link>
      <PageTitle title={`${channelIcon[it.channel]} ${it.customer_name ?? it.caller_number ?? "Sconosciuto"}`} subtitle={DateTime.fromJSDate(new Date(it.started_at)).setZone(tz).setLocale("it").toFormat("cccc d LLLL yyyy, HH:mm")} />
      <div className="card mb-4 grid gap-2 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge>{d.status.channel[it.channel as "phone"]}</Badge>
          {it.outcome && <Badge tone={statusTone[it.outcome]}>{d.status.outcome[it.outcome as "info"]}</Badge>}
          <Badge tone={it.resolution_status === "resolved" ? "green" : "amber"}>{it.resolution_status === "resolved" ? "Risolta" : "Da risolvere"}</Badge>
          {it.escalated && <Badge tone="red">Escalation al titolare</Badge>}
          {it.is_demo && <Badge tone="purple">Dato dimostrativo</Badge>}
        </div>
        <p><b>Riepilogo:</b> {it.summary ?? "—"}</p>
        <p><b>Categoria:</b> {it.category ?? "—"} · <b>Durata:</b> {it.duration_seconds != null ? `${it.duration_seconds}s` : "in corso"} · <b>Agente:</b> {it.agent === "anthropic" ? "AI (Claude)" : it.agent === "rules" ? "Assistente base (regole)" : it.agent ?? "—"}</p>
        <p><b>Numero chiamante:</b> {it.caller_number ?? "non disponibile"} <span className="text-xs text-slate-500">(l&apos;ID chiamante non è una prova d&apos;identità)</span></p>
        <div className="flex flex-wrap gap-3">
          {it.appointment_id && <Link className="text-blue-700 underline" href="/dashboard/calendario">Appuntamento collegato</Link>}
          {it.callback_id && <Link className="text-blue-700 underline" href="/dashboard/richiamate">Richiamata collegata</Link>}
          {it.customer_id && <Link className="text-blue-700 underline" href={`/dashboard/clienti/${it.customer_id}`}>Scheda cliente</Link>}
          {(it.customer_phone ?? it.caller_number) && <a className="text-blue-700 underline" href={`tel:${it.customer_phone ?? it.caller_number}`}>📞 Chiama</a>}
        </div>
      </div>
      <Section title="Cronologia azioni">
        <ol className="card relative grid gap-3 border-l-2 border-slate-200 pl-4">
          {data.events.map((e) => (
            <li key={e.id} className="text-sm">
              <span className="font-mono text-xs text-slate-500">{f(e.created_at)}</span>{" "}
              <span className={e.type.includes("fail") || e.type.includes("security") ? "font-semibold text-red-700" : ""}>{EVENT_LABEL[e.type] ?? (e.type.endsWith(".error") ? `Errore azione: ${e.type.slice(5, -6)}` : e.type)}</span>
              {e.detail?.service && <span className="text-slate-600"> · {e.detail.service}</span>}
            </li>
          ))}
        </ol>
      </Section>
      <Section title="Trascrizione">
        {data.messages.length === 0 ? <p className="card text-sm text-slate-500">Trascrizione non disponibile (non registrata o rimossa per policy di conservazione).</p> : (
          <div className="card grid gap-2">
            {data.messages.map((m) => (
              <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.role === "customer" ? "justify-self-end bg-blue-600 text-white" : "bg-slate-100"}`}>
                {m.content}
                <div className={`mt-0.5 text-[10px] ${m.role === "customer" ? "text-blue-100" : "text-slate-400"}`}>{f(m.created_at)}</div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-xs text-slate-500">Registrazione audio: disattivata.</p>
      </Section>
    </div>
  );
}
