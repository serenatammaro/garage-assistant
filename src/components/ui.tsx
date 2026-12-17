import Link from "next/link";
import type { ReactNode } from "react";

const tones = {
  gray: "bg-slate-100 text-slate-700",
  blue: "bg-blue-100 text-blue-800",
  green: "bg-emerald-100 text-emerald-800",
  amber: "bg-amber-100 text-amber-900",
  red: "bg-red-100 text-red-800",
  purple: "bg-violet-100 text-violet-800",
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${tones[tone]}`}>{children}</span>;
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {subtitle && <p className="text-sm text-slate-600">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="card text-center text-slate-500">{children}</p>;
}

export function SimTag({ label = "Simulato" }: { label?: string }) {
  return <Badge tone="purple">{label}</Badge>;
}

export function DemoBanner() {
  return (
    <div className="bg-violet-700 px-4 py-1.5 text-center text-xs font-medium text-white">
      MODALITÀ DEMO · officina fittizia · dati e integrazioni simulati
    </div>
  );
}

export function LinkCard({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="card block transition hover:ring-slate-300 active:bg-slate-50">
      {children}
    </Link>
  );
}

export const statusTone: Record<string, Tone> = {
  confirmed: "green", pending: "amber", cancelled: "gray", completed: "blue", no_show: "red",
  new: "red", in_progress: "blue", urgent: "red", high: "amber", normal: "gray", low: "gray",
  open: "red", acknowledged: "amber", resolved: "green",
  booked: "green", pending_booking: "amber", callback: "blue", info: "gray", modified: "blue", failed: "red", incomplete: "amber", handover: "purple",
};

export const channelIcon: Record<string, string> = { phone: "📞", whatsapp: "💬", web: "🌐", manual: "✍️", system: "⚙️" };
