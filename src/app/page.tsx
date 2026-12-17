import Link from "next/link";
import { DEMO_SLUG } from "@/lib/demo/seed";

export default function Home() {
  return (
    <main className="mx-auto max-w-xl px-5 py-10">
      <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">GarageAssistant</p>
      <h1 className="mt-1 text-3xl font-bold">Voi lavorate. Noi rispondiamo.</h1>
      <p className="mt-3 text-slate-600">
        Receptionist virtuale per officine: risponde al telefono e su WhatsApp, prenota appuntamenti, raccoglie richieste di
        richiamata e segnala subito le urgenze al titolare.
      </p>
      <div className="mt-8 grid gap-3">
        <Link className="btn-primary" href="/accedi">Entra nella dashboard (demo)</Link>
        <Link className="btn-secondary" href={`/officina/${DEMO_SLUG}`}>Sito pubblico dell&apos;officina demo</Link>
        <Link className="btn-secondary" href="/demo/telefono">📞 Simula una telefonata</Link>
        <Link className="btn-secondary" href="/demo/whatsapp">💬 Simula WhatsApp</Link>
      </div>
      <p className="mt-8 rounded-xl bg-violet-50 p-3 text-sm text-violet-900">
        Modalità dimostrativa: l&apos;officina, i clienti e tutte le integrazioni (telefono, WhatsApp, calendario esterno, notifiche) sono
        simulati. Nessun dato reale viene usato.
      </p>
    </main>
  );
}
