import Link from "next/link";
import { BottomNav, SideNav } from "@/components/nav";
import { DemoBanner } from "@/components/ui";
import { dash } from "@/lib/dash";
import { logout, toggleReceptionist } from "../actions";

export const dynamic = "force-dynamic";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const { tenant, session, openCallbacks, unread } = await dash(async (tx, tenant, session) => ({
    tenant,
    session,
    openCallbacks: Number((await tx.query<{ n: string }>("select count(*) as n from callbacks where status in ('new','pending','in_progress')"))[0].n),
    unread: Number((await tx.query<{ n: string }>("select count(*) as n from notifications where channel = 'dashboard' and read_at is null"))[0].n),
  }));
  const canEdit = session.role !== "staff";
  return (
    <div style={{ ["--brand" as string]: tenant.brand_color }} className="min-h-dvh pb-20 md:pb-6">
      {tenant.is_demo && <DemoBanner />}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5">
          <Link href="/dashboard" className="min-w-0">
            <p className="truncate font-bold leading-tight">{tenant.name}</p>
            <p className="truncate text-xs text-slate-500">{session.displayName} · {session.role === "owner" ? "Titolare" : session.role === "admin" ? "Amministratore" : "Staff"}</p>
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/dashboard?notifiche=1" className="relative rounded-full p-2 text-xl" aria-label="Notifiche">
              🔔{unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
            </Link>
            <form action={toggleReceptionist}>
              <input type="hidden" name="field" value="receptionist_enabled" />
              <input type="hidden" name="value" value={String(!tenant.receptionist_enabled)} />
              <button
                disabled={!canEdit}
                className={`rounded-full px-3 py-2 text-xs font-bold ${tenant.receptionist_enabled ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}
                title="Attiva/metti in pausa l'assistente"
              >
                {tenant.receptionist_enabled ? "● Assistente attivo" : "❚❚ In pausa"}
              </button>
            </form>
            <form action={logout} className="hidden md:block">
              <button className="text-sm text-slate-500 underline">Esci</button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-6xl gap-6 px-4 pt-4">
        <SideNav />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <BottomNav badge={openCallbacks} />
    </div>
  );
}
