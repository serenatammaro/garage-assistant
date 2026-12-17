import { demoLogin } from "../actions";
import { DEMO_OWNER_EMAIL, DEMO_OWNER2_EMAIL } from "@/lib/demo/seed";
import { demoLoginEnabled } from "@/lib/auth";

export default async function Login({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { errore } = await searchParams;
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-2xl font-bold">Accedi</h1>
      {errore && <p className="mt-3 rounded-lg bg-red-50 p-3 text-red-800">Accesso non riuscito.</p>}
      {demoLoginEnabled() ? (
        <div className="mt-6 grid gap-3">
          <p className="text-slate-600">Accesso dimostrativo, senza password. Scegli un profilo:</p>
          {[
            [DEMO_OWNER_EMAIL, "Marco Rossi – Titolare (Officina demo)"],
            ["accettazione@demo.garageassistant.local", "Giulia Verdi – Accettazione (Officina demo)"],
            [DEMO_OWNER2_EMAIL, "Titolare – Gommista Demo Due (altro tenant)"],
          ].map(([email, label]) => (
            <form key={email} action={demoLogin}>
              <input type="hidden" name="email" value={email} />
              <button className="btn-secondary w-full justify-start">{label}</button>
            </form>
          ))}
          <p className="text-xs text-slate-500">
            In produzione l&apos;accesso avverrà con Supabase Auth (email). Non ancora implementato: vedi ROADMAP.md.
          </p>
        </div>
      ) : (
        <p className="mt-6 text-slate-600">Accesso demo disabilitato. Configurare Supabase Auth (vedi documentazione).</p>
      )}
    </main>
  );
}
