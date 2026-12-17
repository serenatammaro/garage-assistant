import Link from "next/link";
import { headers } from "next/headers";
import { Badge, PageTitle, Section } from "@/components/ui";
import { dash } from "@/lib/dash";
import { whatsAppStatus } from "@/lib/integrations/whatsapp/connect";
import { connectWhatsAppAction, disconnectWhatsAppAction, sendWhatsAppTestAction } from "../../../actions";

const OK_MSG: Record<string, string> = {
  collegato: "WhatsApp collegato.",
  scollegato: "WhatsApp scollegato: l'officina torna al simulatore.",
  inviato: "Messaggio di prova inviato tramite Meta. Controlla il telefono.",
  simulato: "Messaggio registrato nel simulatore (WhatsApp reale non collegato).",
};

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className="flex items-start gap-2"><span aria-hidden>{ok ? "✅" : "⬜️"}</span><span>{children}</span></li>;
}

export default async function WhatsAppSettings({ searchParams }: { searchParams: Promise<{ ok?: string; errore?: string }> }) {
  const sp = await searchParams;
  const data = await dash(async (tx, tenant) => ({ tenant, st: await whatsAppStatus(tx) }), ["owner", "admin"]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3100";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const base = `${proto}://${host}`;
  const isPublic = proto === "https" && !host.startsWith("localhost") && !host.startsWith("127.");
  const { st } = data;

  return (
    <div className="max-w-2xl">
      <Link href="/dashboard/impostazioni" className="text-sm text-blue-700 underline">‹ Impostazioni</Link>
      <PageTitle title="WhatsApp" subtitle="Collegamento all'API ufficiale di Meta (WhatsApp Cloud API)." action={<Badge tone={st.connected ? "green" : "gray"}>{st.connected ? "collegato" : "simulatore"}</Badge>} />
      {sp.ok && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-emerald-800">{OK_MSG[sp.ok] ?? "Fatto."}</p>}
      {sp.errore && <p className="mb-3 rounded-xl bg-red-50 p-3 text-red-800">{sp.errore}</p>}

      <Section title="Prima di iniziare">
        <div className="card grid gap-2 text-sm">
          <p>Per una prova usa il <b>numero di test gratuito di Meta</b>: il tuo WhatsApp personale scrive a quel numero e l&apos;assistente risponde. Il WhatsApp Business dell&apos;officina <b>non viene toccato</b>.</p>
          <p>Non collegare il numero WhatsApp Business già in uso: passarlo all&apos;API lo toglie dall&apos;app WhatsApp Business.</p>
        </div>
      </Section>

      <Section title="Stato">
        <ul className="card grid gap-2 text-sm">
          <Check ok={st.env.verifyToken}>Token di verifica webhook impostato (<code>WHATSAPP_VERIFY_TOKEN</code>)</Check>
          <Check ok={st.env.appSecret}>App Secret di Meta impostato (<code>WHATSAPP_APP_SECRET</code>) – serve per verificare le firme</Check>
          <Check ok={st.env.encryptionKey}>Chiave di cifratura dei segreti (<code>ENCRYPTION_KEY</code>){!st.env.encryptionKey && " – in sviluppo si usa una chiave di prova"}</Check>
          <Check ok={isPublic}>Indirizzo pubblico HTTPS raggiungibile da Meta{!isPublic && " – ora l'app è su localhost: serve un tunnel o un deploy"}</Check>
          <Check ok={st.connected}>Numero collegato{st.phoneNumberId && <> (ID {st.phoneNumberId}{st.displayNumber && `, ${st.displayNumber}`})</>}</Check>
        </ul>
      </Section>

      <Section title="Dati da inserire in Meta (Webhook)">
        <div className="card grid gap-1 text-sm">
          <p>Callback URL: <code className="break-all">{base}/api/webhooks/whatsapp</code></p>
          <p>Verify token: il valore di <code>WHATSAPP_VERIFY_TOKEN</code></p>
          <p>Campo da sottoscrivere: <code>messages</code></p>
        </div>
      </Section>

      <Section title={st.connected ? "Aggiorna collegamento" : "Collega il numero"}>
        <form action={connectWhatsAppAction} className="card grid gap-2">
          <label className="label" htmlFor="f-pnid">Phone number ID</label>
          <input id="f-pnid" name="phoneNumberId" className="input" inputMode="numeric" defaultValue={st.phoneNumberId ?? ""} required />
          <label className="label" htmlFor="f-disp">Numero visualizzato (facoltativo)</label>
          <input id="f-disp" name="displayNumber" className="input" placeholder="Es. +1 555 …" defaultValue={st.displayNumber ?? ""} />
          <label className="label" htmlFor="f-tok">Token di accesso</label>
          <input id="f-tok" name="accessToken" type="password" className="input" autoComplete="off" required />
          <p className="text-xs text-slate-500">Il token viene salvato cifrato sul server e non viene più mostrato. Il token temporaneo di Meta dura 24 ore.</p>
          <button className="btn-primary">{st.connected ? "Aggiorna" : "Collega"}</button>
        </form>
      </Section>

      <Section title="Messaggio di prova">
        <form action={sendWhatsAppTestAction} className="card grid gap-2">
          <label className="label" htmlFor="f-to">Invia a (il tuo numero, aggiunto tra i destinatari di test in Meta)</label>
          <input id="f-to" name="to" type="tel" className="input" placeholder="+39 3…" required />
          <button className="btn-secondary">Invia messaggio di prova</button>
          {data.tenant.is_demo && (
            <p className="text-xs text-slate-500">
              Officina demo: i messaggi reali partono solo verso i numeri abilitati qui (e come risposta a chi scrive). Gli avvisi al titolare
              arrivano sul tuo WhatsApp se imposti il tuo numero in Impostazioni → Notifiche e lo abiliti qui.
              {st.allowedRecipients.length > 0 && <> Numeri abilitati: {st.allowedRecipients.join(", ")}.</>}
            </p>
          )}
        </form>
      </Section>

      {st.connected && (
        <form action={disconnectWhatsAppAction}><button className="btn-danger w-full">Scollega WhatsApp</button></form>
      )}
    </div>
  );
}
