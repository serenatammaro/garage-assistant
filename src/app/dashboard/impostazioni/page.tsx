import { Badge, PageTitle, Section, SimTag } from "@/components/ui";
import { dash } from "@/lib/dash";
import { hoursText } from "@/lib/ai/tools";
import { monthSpendEur } from "@/lib/usage";
import { erasePhoneAction, resetDemo, runJobsNow, saveSettings, setDemoFailure, toggleReceptionist } from "../../actions";

const INTEGRATION_LABEL: Record<string, string> = {
  calendar: "Calendario esterno", telephony: "Telefonia / voce", whatsapp: "WhatsApp Business", ai: "Intelligenza artificiale", wms: "Gestionale officina",
};
const PROVIDER_LABEL: Record<string, [string, boolean]> = {
  sandbox: ["Calendario sandbox", true], google: ["Google Calendar", false], mock: ["Simulatore", true], simulated: ["Chiamate simulate nel browser", true],
  rules: ["Assistente base a regole (gratuito, offline)", false], anthropic: ["Claude (Anthropic)", false], cloud_api: ["WhatsApp Cloud API", false],
};

export default async function Settings({ searchParams }: { searchParams: Promise<{ ok?: string; errore?: string }> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant, s) => ({
    tenant, role: s.role,
    hours: await hoursText(tx),
    integrations: await tx.query<{ kind: string; provider: string; enabled: boolean }>("select kind, provider, enabled from integration_configs order by kind"),
    spend: await monthSpendEur(tx),
  }));
  const { tenant } = data;
  const n = tenant.settings.notifications;
  const canEdit = data.role !== "staff";
  const Toggle = ({ field, value, on, off }: { field: string; value: boolean; on: string; off: string }) => (
    <form action={toggleReceptionist}>
      <input type="hidden" name="field" value={field} />
      <input type="hidden" name="value" value={String(!value)} />
      <button disabled={!canEdit} className={`${value ? "btn-success" : "btn-danger"} w-full`}>{value ? on : off}</button>
    </form>
  );
  return (
    <div className="max-w-2xl">
      <PageTitle title="Impostazioni" />
      {sp.ok && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">Impostazioni salvate.</p>}
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}
      {!canEdit && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-amber-900">Solo il titolare può modificare le impostazioni.</p>}

      <Section title="Assistente virtuale">
        <div className="grid gap-2">
          <Toggle field="receptionist_enabled" value={tenant.receptionist_enabled} on="● Assistente attivo – tocca per mettere in pausa" off="❚❚ Assistente in pausa – tocca per attivare" />
          <Toggle field="auto_booking_enabled" value={tenant.auto_booking_enabled} on="Prenotazione automatica ATTIVA" off="Prenotazione automatica DISATTIVATA (solo richieste)" />
        </div>
      </Section>

      <form action={saveSettings} className="grid gap-6">
        <Section title="Quando risponde l'assistente">
          <div className="card grid gap-2">
            <div>
              <label className="label" htmlFor="f-assistant_name">Nome dell&apos;assistente</label>
              <input id="f-assistant_name" className="input" name="assistant_name" maxLength={30} placeholder="es. Cristina" defaultValue={tenant.settings.assistant_name} disabled={!canEdit} />
              <p className="mt-1 text-xs text-slate-500">Si presenta così: “Sono Cristina, l&apos;assistente virtuale automatico dell&apos;officina”. Lascia vuoto per nessun nome.</p>
            </div>
            {[
              ["unanswered", "Chiamate senza risposta", "Il telefono squilla normalmente; se nessuno risponde la chiamata passa all'assistente (richiede inoltro su mancata risposta dall'operatore)."],
              ["after_hours", "Fuori orario e pausa pranzo", "Risponde durante pause, sera, festivi e chiusure."],
              ["full", "Receptionist completa", "Risponde sempre per primo e passa al titolare le richieste selezionate."],
            ].map(([v, l, h]) => (
              <label key={v} className="flex gap-3 rounded-xl p-2 ring-1 ring-slate-200 has-[:checked]:ring-2 has-[:checked]:ring-blue-600">
                <input type="radio" name="receptionist_mode" value={v} defaultChecked={tenant.receptionist_mode === v} disabled={!canEdit} />
                <span><b>{l}</b><br /><span className="text-sm text-slate-600">{h}</span></span>
              </label>
            ))}
            <p className="text-xs text-slate-500">La modalità definisce la configurazione telefonica richiesta: l&apos;inoltro reale dipende dall&apos;operatore e non è ancora attivo.</p>
          </div>
        </Section>

        <Section title="Dati dell'officina">
          <div className="card grid gap-3">
            <div>
              <label className="label" htmlFor="f-owner_name">Nome del titolare</label>
              <input id="f-owner_name" className="input" name="owner_name" maxLength={40} placeholder="es. Marco" defaultValue={tenant.settings.owner_name} disabled={!canEdit} />
              <p className="mt-1 text-xs text-slate-500">L&apos;assistente lo usa al posto di “il titolare”, per esempio “Ho avvisato subito Marco”. Lascia vuoto per dire “il titolare”.</p>
            </div>
            <div><label className="label" htmlFor="f-address">Indirizzo</label><input id="f-address" className="input" name="address" maxLength={120} placeholder="es. Viale Cadorna 14" defaultValue={tenant.address ?? ""} disabled={!canEdit} /></div>
            <div><label className="label" htmlFor="f-city">Città</label><input id="f-city" className="input" name="city" maxLength={80} placeholder="es. Treviso (TV)" defaultValue={tenant.city ?? ""} disabled={!canEdit} /></div>
            <p className="text-xs text-slate-500">Compare sul sito (con il link a Google Maps) e l&apos;assistente lo comunica a chi lo chiede.</p>
          </div>
        </Section>

        <Section title="Agenda">
          <div className="card grid gap-3">
            <p className="text-sm">Orari: {data.hours} <Badge tone="purple">valori demo</Badge></p>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label" htmlFor="f-max_appointments_per_day">Max appuntamenti al giorno</label><input id="f-max_appointments_per_day" className="input" name="max_appointments_per_day" type="number" defaultValue={tenant.max_appointments_per_day} /></div>
              <div><label className="label" htmlFor="f-min_lead_minutes">Preavviso minimo (min)</label><input id="f-min_lead_minutes" className="input" name="min_lead_minutes" type="number" defaultValue={tenant.min_lead_minutes} /></div>
            </div>
          </div>
        </Section>

        <Section title="Notifiche al titolare">
          <div className="card grid gap-3">
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label" htmlFor="f-owner_phone">Cellulare titolare</label><input id="f-owner_phone" className="input" name="owner_phone" defaultValue={n.owner_phone} /></div>
              <div><label className="label" htmlFor="f-owner_email">Email titolare</label><input id="f-owner_email" className="input" name="owner_email" defaultValue={n.owner_email} /></div>
              <div><label className="label" htmlFor="f-preferred_channel">Canale preferito</label>
                <select id="f-preferred_channel" className="input" name="preferred_channel" defaultValue={n.preferred_channel}>
                  <option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">Email</option><option value="dashboard">Solo dashboard</option>
                </select></div>
              <div><label className="label" htmlFor="f-fallback_channel">Canale di riserva</label>
                <select id="f-fallback_channel" className="input" name="fallback_channel" defaultValue={n.fallback_channel}>
                  <option value="sms">SMS</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="dashboard">Solo dashboard</option>
                </select></div>
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" name="urgent_immediate" defaultChecked={n.urgent_immediate} /> Urgenze notificate subito</label>
            <div><label className="label" htmlFor="f-summary_times">Orari riepilogo richiamate (es. 14:00, 19:00)</label><input id="f-summary_times" className="input" name="summary_times" defaultValue={n.summary_times.join(", ")} /></div>
            <div><label className="label" htmlFor="f-callback_reminder_minutes">Promemoria richiamata dopo (minuti, 0 = mai)</label><input id="f-callback_reminder_minutes" className="input" name="callback_reminder_minutes" type="number" defaultValue={n.callback_reminder_minutes} /></div>
            <p className="text-xs text-slate-500">In demo WhatsApp, SMS ed email sono simulati <SimTag />. Le notifiche restano sempre visibili in dashboard.</p>
          </div>
        </Section>

        <Section title="Privacy e conservazione">
          <div className="card grid gap-3">
            <label className="flex items-center gap-2"><input type="checkbox" name="store_transcripts" defaultChecked={tenant.settings.privacy.store_transcripts} /> Salva le trascrizioni delle conversazioni</label>
            <p className="text-sm">Registrazione audio delle chiamate: <b>disattivata</b> (non disponibile).</p>
            <div><label className="label" htmlFor="f-retention_days">Conserva trascrizioni per (giorni)</label><input id="f-retention_days" className="input" name="retention_days" type="number" min={1} defaultValue={tenant.settings.privacy.retention_days} /></div>
            <label className="flex items-center gap-2"><input type="checkbox" name="interrupted_call_callback" defaultChecked={tenant.settings.interrupted_call_callback} /> Crea una richiamata se la chiamata cade</label>
          </div>
        </Section>

        <Section title="Limiti di spesa">
          <div className="card grid gap-3">
            <p className="text-sm">Spesa stimata questo mese: <b>€ {data.spend.toFixed(2)}</b> <Badge tone="amber">stima</Badge></p>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label" htmlFor="f-monthly_budget_eur">Budget mensile (€)</label><input id="f-monthly_budget_eur" className="input" name="monthly_budget_eur" type="number" step="1" defaultValue={tenant.settings.usage_limits.monthly_budget_eur} /></div>
              <div><label className="label" htmlFor="f-ai_requests_per_day">Richieste AI al giorno</label><input id="f-ai_requests_per_day" className="input" name="ai_requests_per_day" type="number" defaultValue={tenant.settings.usage_limits.ai_requests_per_day} /></div>
            </div>
            <p className="text-xs text-slate-500">Al raggiungimento del limite l&apos;assistente passa alla modalità base gratuita (a regole).</p>
          </div>
        </Section>
        {canEdit && <button className="btn-primary sticky bottom-20 md:bottom-4">Salva impostazioni</button>}
      </form>

      {canEdit && (
        <Section title="Richieste privacy per numero di telefono">
          <div className="card grid gap-3 text-sm">
            <p className="text-slate-600">Per chi ha chiamato o scritto ma non è in anagrafica. Per i clienti in anagrafica usa la scheda cliente.</p>
            <form method="post" action="/dashboard/privacy/export" className="grid gap-2">
              <label className="label" htmlFor="f-pphone">Numero di telefono</label>
              <input id="f-pphone" name="phone" type="tel" className="input" required />
              <button className="btn-secondary">Scarica i dati (JSON)</button>
            </form>
            <details>
              <summary className="cursor-pointer font-semibold text-red-700">Cancella i dati di un numero…</summary>
              <form action={erasePhoneAction} className="mt-2 grid gap-2">
                <p>Elimina conversazioni, richiamate, urgenze, messaggi e l&apos;eventuale scheda cliente collegati al numero. <b>Non si può annullare.</b></p>
                <label className="label" htmlFor="f-ephone">Numero di telefono</label>
                <input id="f-ephone" name="phone" type="tel" className="input" required />
                <label className="label" htmlFor="f-econfirm">Scrivi CANCELLA per confermare</label>
                <input id="f-econfirm" name="confirm" className="input" autoComplete="off" required />
                <button className="btn-danger">Cancella definitivamente</button>
              </form>
            </details>
          </div>
        </Section>
      )}

      <Section title="Integrazioni">
        <ul className="grid gap-2">
          {data.integrations.map((i) => {
            const [label, sim] = PROVIDER_LABEL[i.provider] ?? [i.provider, false];
            return (
              <li key={i.kind} className="card flex items-center justify-between gap-2 text-sm">
                <span><b>{INTEGRATION_LABEL[i.kind] ?? i.kind}</b><br />{label}</span>
                {sim ? <SimTag /> : <Badge tone={i.enabled ? "green" : "gray"}>{i.enabled ? "attiva" : "non attiva"}</Badge>}
              </li>
            );
          })}
        </ul>
        {canEdit && <a href="/dashboard/impostazioni/whatsapp" className="btn-secondary mt-3 w-full">Collega WhatsApp (Meta Cloud API)</a>}
        <p className="mt-2 text-xs text-slate-500">Telefono reale e Google Calendar richiedono configurazione e approvazione (vedi INTEGRATIONS.md).</p>
      </Section>

      {tenant.is_demo && canEdit && (
        <Section title="Strumenti demo">
          <div className="card grid gap-2">
            <p className="text-sm text-slate-600">Simula guasti per mostrare il comportamento di riserva:</p>
            {([
              ["fail_calendar", "Calendario esterno non raggiungibile"],
              ["fail_whatsapp", "WhatsApp non funzionante"],
              ["fail_ai", "Fornitore AI non disponibile"],
              ["fail_notifications", "Canale notifiche preferito in errore"],
            ] as const).map(([k, label]) => {
              const on = tenant.settings.demo[k];
              return (
                <form key={k} action={setDemoFailure} className="flex items-center justify-between gap-2">
                  <input type="hidden" name="key" value={k} />
                  <input type="hidden" name="value" value={String(!on)} />
                  <span className="text-sm">{label}</span>
                  <button className={on ? "btn-danger btn-sm" : "btn-secondary btn-sm"}>{on ? "GUASTO ATTIVO" : "Simula guasto"}</button>
                </form>
              );
            })}
            <form action={runJobsNow}><button className="btn-secondary w-full">Esegui ora i job pianificati (riepiloghi, promemoria)</button></form>
            <form action={resetDemo}><button className="btn-danger w-full">Ripristina dati demo</button></form>
          </div>
        </Section>
      )}
    </div>
  );
}
