import { notFound } from "next/navigation";
import { withTenant } from "@/lib/db";
import { businessInfo } from "@/lib/ai/tools";
import { currentTenant } from "@/lib/tenants";
import { tenantIdBySlug } from "@/lib/public";
import { BookingWidget } from "@/components/booking-widget";
import { ChatWidget } from "@/components/chat-widget";
import { DemoBanner } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function PublicSite({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = await tenantIdBySlug(slug);
  if (!id) notFound();
  const { tenant, info } = await withTenant(id, async (tx) => {
    const tenant = await currentTenant(tx);
    return { tenant, info: await businessInfo(tx, tenant) };
  });
  const wa = tenant.whatsapp?.replace(/\D/g, "");
  const mapQ = encodeURIComponent(info.address);
  return (
    <div style={{ ["--brand" as string]: tenant.brand_color }}>
      {tenant.is_demo && <DemoBanner />}
      <header className="px-5 pb-8 pt-10 text-white" style={{ background: tenant.brand_color }}>
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 text-2xl font-bold">{tenant.name.charAt(0)}</div>
          <h1 className="text-3xl font-bold">{tenant.name}</h1>
          {tenant.tagline && <p className="mt-1 opacity-90">{tenant.tagline}</p>}
          <p className="mt-1 text-sm opacity-80">{info.address}</p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:max-w-md">
            {tenant.phone && <a href={`tel:${tenant.phone}`} className="btn bg-white text-slate-900">📞 Chiama</a>}
            {wa && <a href={`https://wa.me/${wa}`} className="btn bg-white text-slate-900" target="_blank" rel="noopener">💬 WhatsApp</a>}
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-8 px-5 py-8">
        {tenant.description && <p className="text-slate-700">{tenant.description}</p>}
        <section id="prenota">
          <h2 className="mb-3 text-xl font-bold">Prenota online</h2>
          <BookingWidget slug={slug} services={info.services.filter((s) => s.can_book_automatically).map((s) => ({ code: s.code, name: s.name }))} />
          <p className="mt-2 text-xs text-slate-500">Per riparazioni e diagnosi scrivici o chiamaci: serve una valutazione del titolare.</p>
        </section>
        <section>
          <h2 className="mb-3 text-xl font-bold">Servizi</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {info.services.map((s) => (
              <li key={s.code} className="card"><p className="font-semibold">{s.name}</p><p className="text-sm text-slate-600">{s.description}</p></li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-3 text-xl font-bold">Orari</h2>
          <p className="card">{info.opening_hours}</p>
          {info.upcoming_closures.length > 0 && (
            <p className="mt-2 text-sm text-slate-600">Chiusure: {info.upcoming_closures.map((c) => `${c.reason ?? "chiuso"} (${c.starts_on} → ${c.ends_on})`).join("; ")}</p>
          )}
        </section>
        <section>
          <h2 className="mb-3 text-xl font-bold">Dove siamo</h2>
          <p className="card">{info.address}<br /><a className="text-blue-700 underline" target="_blank" rel="noopener" href={`https://www.google.com/maps/search/?api=1&query=${mapQ}`}>Apri in Google Maps</a></p>
        </section>
        <footer className="border-t pt-4 text-sm text-slate-500">
          <a className="underline" href={`/officina/${slug}/privacy`}>Informativa privacy</a> · Su questo sito risponde un assistente virtuale automatico.
        </footer>
      </main>
      <ChatWidget slug={slug} brand={tenant.brand_color} />
    </div>
  );
}
