import Link from "next/link";
import { extraNav } from "@/components/nav";
import { logout } from "../../actions";

export default function Altro() {
  return (
    <div className="grid gap-3">
      {extraNav.map(([href, icon, label]) => (
        <Link key={href} href={href} className="card flex items-center gap-3 text-lg font-semibold">
          <span aria-hidden>{icon}</span> {label}
        </Link>
      ))}
      <Link href="/demo" className="card flex items-center gap-3 text-lg font-semibold"><span aria-hidden>🧪</span> Simulatori demo</Link>
      <form action={logout}><button className="btn-secondary w-full">Esci</button></form>
    </div>
  );
}
