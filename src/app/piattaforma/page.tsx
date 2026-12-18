import { DateTime } from "luxon";
import { isPlatformUser, platformEnabled } from "@/lib/platform-auth";
import { listUnrecognized } from "@/lib/unrecognized";
import { platformLogin, platformLogout, toggleReviewed } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Piattaforma – richieste non capite", robots: { index: false } };

export default async function Platform({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { errore } = await searchParams;
  if (!platformEnabled())
    return <main className="mx-auto max-w-md px-5 py-12"><h1 className="text-xl font-bold">Area superadmin disattivata</h1><p className="mt-2 text-slate-600">Imposta GA_PLATFORM_PASSWORD per attivarla.</p></main>;

  if (!(await isPlatformUser()))
    return (
      <main className="mx-auto max-w-md px-5 py-12">
        <h1 className="text-2xl font-bold">Area superadmin</h1>
        <p className="mt-1 text-slate-600">Riservata a chi gestisce GarageAssistant, non alle officine.</p>
        {errore && <p className="mt-3 rounded-lg bg-red-50 p-3 text-red-800">{errore === "troppi" ? "Troppi tentativi, riprova tra qualche minuto." : "Password non corretta."}</p>}
        <form action={platformLogin} className="mt-6 grid gap-3">
          <label className="label" htmlFor="p-pass">Password</label>
          <input id="p-pass" name="password" type="password" className="input" autoComplete="current-password" required />
          <button className="btn-primary">Entra</button>
        </form>
      </main>
    );

  const rows = await listUnrecognized();
  const open = rows.filter((r) => !r.reviewed_at);
  // Same sentence said more than once is shown once, with a count.
  const counts = new Map<string, number>();
  for (const r of open) counts.set(r.text.toLowerCase(), (counts.get(r.text.toLowerCase()) ?? 0) + 1);
  const f = (d: string) => DateTime.fromJSDate(new Date(d)).setZone("Europe/Rome").setLocale("it").toFormat("d LLL HH:mm");
  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Richieste non capite</h1>
          <p className="text-sm text-slate-600">
            Frasi a cui l&apos;assistente ha risposto proponendo una richiamata. Numeri, targhe, email e nomi dopo “mi chiamo / sono” sono rimossi;
            non sono collegate alla conversazione né al cliente e si cancellano dopo 180 giorni.
          </p>
        </div>
        <form action={platformLogout}><button className="btn-secondary btn-sm">Esci</button></form>
      </div>
      <h2 className="mt-6 mb-2 font-semibold">Da guardare ({open.length})</h2>
      {open.length === 0 && <p className="card text-slate-600">Nessuna richiesta nuova.</p>}
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={r.id} className={`card flex items-start justify-between gap-3 ${r.reviewed_at ? "opacity-50" : ""}`}>
            <div>
              <p>“{r.text}”{!r.reviewed_at && (counts.get(r.text.toLowerCase()) ?? 0) > 1 && <span className="ml-2 text-xs text-slate-500">×{counts.get(r.text.toLowerCase())}</span>}</p>
              <p className="text-xs text-slate-500">{f(r.created_at)} · {({ phone: "telefono", whatsapp: "WhatsApp", web: "sito" } as Record<string, string>)[r.channel] ?? r.channel} · {r.workshop ?? "officina eliminata"}</p>
            </div>
            <form action={toggleReviewed}>
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="reviewed" value={String(!r.reviewed_at)} />
              <button className="btn-secondary btn-sm whitespace-nowrap">{r.reviewed_at ? "Riapri" : "Vista ✓"}</button>
            </form>
          </li>
        ))}
      </ul>
    </main>
  );
}
