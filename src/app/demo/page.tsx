import Link from "next/link";
import { DemoBanner } from "@/components/ui";
import { DEMO_SLUG } from "@/lib/demo/seed";

const scenarios = [
  ["1. Prenotazione tagliando al telefono", "/demo/telefono", "Di': “Vorrei prenotare un tagliando”, scegli un orario, conferma il numero."],
  ["2. Revisione via WhatsApp", "/demo/whatsapp", "Scrivi: “Devo fare la revisione”. Serve anche la targa (es. AB123CD)."],
  ["3. Guasto urgente in pausa pranzo", "/demo/telefono", "Di': “Il carro attrezzi aspetta, posso portare l'auto da voi?”"],
  ["4. Rumore strano", "/demo/telefono", "Di': “Sento un rumore strano quando freno”. Nessuna diagnosi, si crea una richiamata."],
  ["5. Appuntamento manuale", "/dashboard/calendario/nuovo", "Il titolare aggiunge un appuntamento: lo slot sparisce da telefono, WhatsApp e sito."],
  ["6. Storico", "/dashboard/storico", "Apri le conversazioni e verifica le azioni eseguite dall'assistente."],
];

export default function DemoHub() {
  return (
    <>
      <DemoBanner />
      <main className="mx-auto max-w-2xl px-5 py-8">
        <h1 className="text-2xl font-bold">Simulatori demo</h1>
        <p className="mt-1 text-slate-600">Officina fittizia “{DEMO_SLUG}”. Tutto è simulato e si può ripristinare da Impostazioni → Strumenti demo.</p>
        <div className="mt-6 grid gap-3">
          {scenarios.map(([t, href, h]) => (
            <Link key={t} href={href} className="card block"><p className="font-semibold">{t}</p><p className="text-sm text-slate-600">{h}</p></Link>
          ))}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Link href={`/officina/${DEMO_SLUG}`} className="btn-secondary">Sito pubblico</Link>
          <Link href="/accedi" className="btn-primary">Dashboard</Link>
        </div>
      </main>
    </>
  );
}
