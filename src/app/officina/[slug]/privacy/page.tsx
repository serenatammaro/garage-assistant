import { notFound } from "next/navigation";
import { withTenant } from "@/lib/db";
import { currentTenant } from "@/lib/tenants";
import { tenantIdBySlug } from "@/lib/public";

export default async function Privacy({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = await tenantIdBySlug(slug);
  if (!id) notFound();
  const t = await withTenant(id, (tx) => currentTenant(tx));
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="text-2xl font-bold">Informativa privacy – {t.name}</h1>
      <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">SEGNAPOSTO: testo non definitivo, da redigere con un consulente prima dell&apos;uso reale.</p>
      <div className="mt-4 grid gap-3 text-slate-700">
        <p>{t.privacy_notice}</p>
        <p><b>Assistente automatico.</b> Telefono, WhatsApp e chat del sito possono essere gestiti da un assistente virtuale automatico, che lo dichiara all&apos;inizio della conversazione.</p>
        <p><b>Dati trattati.</b> Nome, numero di telefono, dati essenziali del veicolo e contenuto della richiesta, solo per gestire appuntamenti e richiamate.</p>
        <p><b>Conservazione.</b> Le trascrizioni sono conservate per {t.settings.privacy.retention_days} giorni{t.settings.privacy.store_transcripts ? "" : " (attualmente non salvate)"}. Le chiamate non vengono registrate.</p>
        <p><b>Diritti.</b> Per accesso, rettifica o cancellazione contattare {t.email ?? t.phone}.</p>
      </div>
    </main>
  );
}
