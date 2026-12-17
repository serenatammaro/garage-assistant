import { z } from "zod";
import { DateTime } from "luxon";
import { one, type Queryable } from "./db";
import { PhoneSchema, upsertCustomer } from "./booking/appointments";
import { addEvent, audit, updateInteraction, type Actor } from "./history";
import { currentTenant } from "./tenants";

export const CallbackStatus = z.enum(["new", "pending", "in_progress", "completed", "cancelled"]);
export const CallbackInput = z.object({
  name: z.string().trim().max(120).optional().nullable(),
  phone: PhoneSchema,
  vehicleText: z.string().trim().max(200).optional().nullable(),
  reason: z.string().trim().min(3).max(500),
  summary: z.string().trim().max(2000).optional().nullable(),
  channel: z.enum(["phone", "whatsapp", "web", "manual"]),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  interactionId: z.string().uuid().optional().nullable(),
});

export interface Callback {
  id: string;
  customer_id: string | null;
  name: string | null;
  phone: string;
  vehicle_text: string | null;
  reason: string;
  summary: string | null;
  channel: string;
  priority: string;
  assigned_employee_id: string | null;
  status: z.infer<typeof CallbackStatus>;
  resolution_notes: string | null;
  remind_at: Date | null;
  interaction_id: string | null;
  created_at: Date;
  completed_at: Date | null;
}

export async function createCallback(tx: Queryable, raw: z.input<typeof CallbackInput>, actor: Actor): Promise<Callback> {
  const input = CallbackInput.parse(raw);
  const t = await currentTenant(tx);
  const customerId = await upsertCustomer(tx, { name: input.name, phone: input.phone });
  const remindMin = t.settings.notifications.callback_reminder_minutes;
  const remindAt = remindMin > 0 ? DateTime.utc().plus({ minutes: remindMin }).toISO() : null;
  const cb = await one<Callback>(
    tx,
    `insert into callbacks (tenant_id, customer_id, name, phone, vehicle_text, reason, summary, channel, priority, interaction_id, remind_at)
     values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
    [customerId, input.name ?? null, input.phone, input.vehicleText ?? null, input.reason, input.summary ?? null,
     input.channel, input.priority, input.interactionId ?? null, remindAt],
  );
  await audit(tx, actor, "callback.created", "callback", cb!.id, { priority: input.priority, channel: input.channel });
  if (input.interactionId) {
    await addEvent(tx, input.interactionId, "callback.created", { callback_id: cb!.id, reason: input.reason });
    await updateInteraction(tx, input.interactionId, { callback_id: cb!.id, customer_id: customerId });
  }
  return cb!;
}

export async function updateCallback(
  tx: Queryable,
  id: string,
  patch: { status?: z.infer<typeof CallbackStatus>; resolution_notes?: string | null; assigned_employee_id?: string | null },
  actor: Actor,
) {
  const status = patch.status ? CallbackStatus.parse(patch.status) : undefined;
  const cb = await one<Callback>(
    tx,
    `update callbacks set status = coalesce($2, status), resolution_notes = coalesce($3, resolution_notes),
       assigned_employee_id = case when $5 then $4::uuid else assigned_employee_id end,
       completed_at = case when $2 = 'completed' then now() else completed_at end
     where id = $1 returning *`,
    [id, status ?? null, patch.resolution_notes ?? null, patch.assigned_employee_id ?? null, "assigned_employee_id" in patch],
  );
  if (!cb) throw new Error("Callback not found");
  await audit(tx, actor, "callback.updated", "callback", id, { status, notes: !!patch.resolution_notes });
  if (status === "completed" && cb.interaction_id) {
    await updateInteraction(tx, cb.interaction_id, { resolution_status: "resolved" });
    await addEvent(tx, cb.interaction_id, "callback.completed", { callback_id: id });
  }
  return cb;
}

export async function listCallbacks(tx: Queryable, statuses: string[] = ["new", "pending", "in_progress"]) {
  return tx.query<Callback & { employee_name: string | null }>(
    `select cb.*, e.name as employee_name from callbacks cb left join employees e on e.id = cb.assigned_employee_id
     where cb.status = any($1) order by case cb.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, cb.created_at`,
    [statuses],
  );
}
