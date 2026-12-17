import { z } from "zod";
import { one, type Queryable } from "./db";
import { PhoneSchema, upsertCustomer } from "./booking/appointments";
import { addEvent, audit, updateInteraction, type Actor } from "./history";
import { notifyOwner } from "./notifications";
import { currentTenant } from "./tenants";

export const UrgentInput = z.object({
  name: z.string().trim().max(120).optional().nullable(),
  phone: PhoneSchema.optional().nullable(),
  location: z.string().trim().max(300).optional().nullable(),
  vehicleText: z.string().trim().max(200).optional().nullable(),
  description: z.string().trim().min(3).max(2000),
  dangerToPeople: z.boolean().default(false),
  interactionId: z.string().uuid().optional().nullable(),
});

/**
 * Creates an urgent request and notifies the owner IMMEDIATELY (never batched into summaries).
 * It never authorises vehicle delivery or promises assistance — that is the owner's decision.
 */
export async function createUrgentRequest(tx: Queryable, raw: z.input<typeof UrgentInput>, actor: Actor) {
  const input = UrgentInput.parse(raw);
  const t = await currentTenant(tx);
  const customerId = input.phone ? await upsertCustomer(tx, { name: input.name, phone: input.phone }) : null;
  const u = await one<{ id: string }>(
    tx,
    `insert into urgent_requests (tenant_id, customer_id, name, phone, location, vehicle_text, description, danger_to_people, interaction_id)
     values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [customerId, input.name ?? null, input.phone ?? null, input.location ?? null, input.vehicleText ?? null,
     input.description, input.dangerToPeople, input.interactionId ?? null],
  );
  await audit(tx, actor, "urgent.created", "urgent_request", u!.id, { danger: input.dangerToPeople });
  if (input.interactionId) {
    await addEvent(tx, input.interactionId, "urgent.created", { urgent_id: u!.id });
    await updateInteraction(tx, input.interactionId, { urgent_id: u!.id, escalated: true, customer_id: customerId });
  }

  let notified = null;
  if (t.settings.notifications.urgent_immediate) {
    notified = await notifyOwner(tx, {
      kind: "urgent",
      title: `🚨 URGENTE – ${input.name ?? "Cliente"} ${input.phone ?? ""}`.trim(),
      body: [
        input.description,
        input.vehicleText ? `Veicolo: ${input.vehicleText}` : null,
        input.location ? `Posizione: ${input.location}` : null,
        input.dangerToPeople ? "Il cliente è stato indirizzato al 112." : null,
        "Nessuna autorizzazione è stata data al cliente: decide il titolare.",
      ].filter(Boolean).join("\n"),
      relatedType: "urgent_request",
      relatedId: u!.id,
    });
    await tx.query(
      "update urgent_requests set notified_at = case when $2 then now() end, notification_failed = not $2 where id = $1",
      [u!.id, notified.delivered],
    );
    if (input.interactionId) {
      await addEvent(tx, input.interactionId, notified.delivered ? "notification.sent" : "notification.failed", {
        attempts: notified.attempts,
      });
    }
  }
  return { id: u!.id, notified };
}

export async function setUrgentStatus(tx: Queryable, id: string, status: "acknowledged" | "resolved", actor: Actor) {
  await tx.query(
    "update urgent_requests set status = $2, resolved_at = case when $2 = 'resolved' then now() end where id = $1",
    [id, status],
  );
  const u = await one<{ interaction_id: string | null }>(tx, "select interaction_id from urgent_requests where id = $1", [id]);
  if (status === "resolved" && u?.interaction_id) await updateInteraction(tx, u.interaction_id, { resolution_status: "resolved" });
  await audit(tx, actor, `urgent.${status}`, "urgent_request", id);
}
