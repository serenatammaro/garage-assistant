"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const main = [
  ["/dashboard", "🏠", "Home"],
  ["/dashboard/calendario", "📅", "Calendario"],
  ["/dashboard/richiamate", "📞", "Richiamate"],
  ["/dashboard/storico", "🕘", "Storico"],
  ["/dashboard/altro", "☰", "Altro"],
] as const;
const extra = [
  ["/dashboard/clienti", "👥", "Clienti"],
  ["/dashboard/servizi", "🔧", "Servizi"],
  ["/dashboard/orari", "🕗", "Orari e chiusure"],
  ["/dashboard/statistiche", "📊", "Statistiche"],
  ["/dashboard/impostazioni", "⚙️", "Impostazioni"],
] as const;

const isActive = (path: string, href: string) => (href === "/dashboard" ? path === href : path.startsWith(href));

export function BottomNav({ badge }: { badge: number }) {
  const p = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
      {main.map(([href, icon, label]) => (
        <Link key={href} href={href} className={`relative flex flex-col items-center py-2 text-xs ${isActive(p, href) ? "font-bold text-blue-700" : "text-slate-600"}`}>
          <span className="text-xl" aria-hidden>{icon}</span>
          {label}
          {href === "/dashboard/richiamate" && badge > 0 && (
            <span className="absolute right-3 top-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{badge}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function SideNav() {
  const p = usePathname();
  return (
    <nav className="hidden w-56 shrink-0 md:block">
      <ul className="sticky top-4 grid gap-1">
        {[...main.filter(([h]) => h !== "/dashboard/altro"), ...extra].map(([href, icon, label]) => (
          <li key={href}>
            <Link href={href} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${isActive(p, href) ? "bg-blue-50 font-semibold text-blue-800" : "text-slate-700 hover:bg-slate-100"}`}>
              <span aria-hidden>{icon}</span> {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const extraNav = extra;
