import { z } from "zod";
import { withTenant } from "@/lib/db";
import { BookingError, bookAppointment, syncAppointmentToCalendar } from "@/lib/booking/appointments";
import { listServices } from "@/lib/booking/availability";
import { addEvent, startInteraction, updateInteraction } from "@/lib/history";
import { currentTenant } from "@/lib/tenants";
import { fmtDateTimeIt } from "@/lib/time";
import { json, tenantIdBySlug } from "@/lib/public";
import { clientIp, rateLimit } from "@/lib/ratelimit";

const Body = z.object({
  slug: z.string(),
  service: z.string(),
  start: z.string(),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  phone: z.string(),
  make: z.string().optional(),
  model: z.string().optional(),
  plate: z.string().optional(),
  privacy: z.literal(true),
  idempotencyKey: z.string().min(8).max(100),
});

export async function POST(req: Request) {
  const rl = await rateLimit(`booking:${clientIp(req.headers)}`, 10, 60_000);
  if (!rl.ok) return json({ error: "Troppe richieste" }, 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Compila tutti i campi obbligatori e accetta l'informativa privacy." }, 400);
  const b = parsed.data;
  const tenantId = await tenantIdBySlug(b.slug);
  if (!tenantId) return json({ error: "Officina non trovata" }, 404);
  try {
    const r = await withTenant(tenantId, async (tx) => {
      const tenant = await currentTenant(tx);
      const svc = (await listServices(tx)).find((s) => s.code === b.service && s.auto_booking && !s.requires_approval);
      if (!svc) throw new BookingError("SERVICE_INACTIVE", "Servizio non prenotabile online");
      if (svc.requires_plate && !b.plate) throw new BookingError("INVALID", "Per questo servizio serve la targa");
      const it = await startInteraction(tx, { channel: "web", externalRef: `form:${b.idempotencyKey}`, isDemo: tenant.is_demo });
      const r = await bookAppointment(
        tx,
        {
          serviceId: svc.id, start: b.start, source: "web", idempotencyKey: `web:${b.idempotencyKey}`, interactionId: it.id,
          customer: { firstName: b.firstName, lastName: b.lastName, phone: b.phone },
          vehicle: { make: b.make || null, model: b.model || null, plate: b.plate || null },
        },
        { type: "customer" },
      );
      const when = fmtDateTimeIt(r.appointment.starts_at, tenant.timezone);
      await addEvent(tx, it.id, "privacy.accepted", {});
      await updateInteraction(tx, it.id, {
        appointment_id: r.appointment.id, customer_id: r.appointment.customer_id, category: "booking",
        outcome: r.status === "confirmed" ? "booked" : "pending_booking", resolution_status: r.status === "confirmed" ? "resolved" : "open",
        summary: `Prenotazione dal modulo web: ${svc.name} ${when} (${r.status === "confirmed" ? "confermata" : "da confermare"}).`, agent: "form",
      });
      await tx.query("update interactions set ended_at = coalesce(ended_at, now()), duration_seconds = 0 where id = $1", [it.id]);
      return { id: r.appointment.id, status: r.status, when, service: svc.name, collection: svc.collection_note, pendingReason: r.pendingReason };
    });
    await syncAppointmentToCalendar(tenantId, r.id);
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof BookingError) return json({ error: e.message, code: e.code }, 409);
    if (e instanceof z.ZodError) return json({ error: "Dati non validi: controlla nome, telefono e targa." }, 400);
    console.error(e);
    return json({ error: "Errore imprevisto" }, 500);
  }
}
