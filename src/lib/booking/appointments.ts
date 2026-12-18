import { z } from "zod";
import { joinName, splitFullName } from "@/lib/names";
import { DateTime } from "luxon";
import { one, withTenant, type Queryable } from "@/lib/db";
import { addEvent, audit, type Actor } from "@/lib/history";
import { getCalendarProvider } from "@/lib/integrations/calendar";
import { currentTenant, getOpeningHours, type Tenant } from "@/lib/tenants";
import { atLocal, fmtDateTimeIt } from "@/lib/time";
import { addWorkingMinutes, findAvailableSlots, getService, type ServiceRow } from "./availability";

export const PhoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s\-./()]/g, ""))
  .refine((s) => /^\+?\d{6,15}$/.test(s), "Numero di telefono non valido");

export const PlateSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ""))
  .refine((s) => /^[A-Z0-9]{5,10}$/.test(s), "Targa non valida");

export const CustomerInput = z
  .object({
    /** Full name in one go (assistant); split into first name and surname when those are not given. */
    name: z.string().trim().min(2).max(120).optional(),
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    phone: PhoneSchema,
    email: z.string().trim().email().max(200).optional().nullable(),
  })
  .refine((c) => !!c.name || !!c.lastName, { message: "Nome mancante" });

export const VehicleInput = z
  .object({
    make: z.string().trim().max(60).optional().nullable(),
    model: z.string().trim().max(60).optional().nullable(),
    plate: PlateSchema.optional().nullable(),
    year: z.number().int().min(1950).max(2100).optional().nullable(),
    mileage: z.number().int().min(0).max(2_000_000).optional().nullable(),
  })
  .partial();

export const BookingInput = z.object({
  serviceId: z.string().uuid(),
  start: z.string().datetime({ offset: true }),
  customer: CustomerInput,
  vehicle: VehicleInput.optional().nullable(),
  source: z.enum(["phone", "whatsapp", "web", "manual"]),
  idempotencyKey: z.string().min(8).max(200),
  notes: z.string().max(2000).optional().nullable(),
  /** Owner-only: allow a time outside computed availability (still inside opening hours). */
  allowOverride: z.boolean().optional(),
  interactionId: z.string().uuid().optional().nullable(),
});
export type BookingInput = z.infer<typeof BookingInput>;

export interface Appointment {
  id: string;
  customer_id: string | null;
  vehicle_id: string | null;
  service_id: string;
  starts_at: Date;
  work_ends_at: Date;
  collection_note: string | null;
  status: "pending" | "confirmed" | "cancelled" | "completed" | "no_show";
  pending_reason: string | null;
  source: string;
  notes: string | null;
  calendar_sync_status: string;
  external_event_id: string | null;
  created_at: Date;
}

export class BookingError extends Error {
  constructor(public code: "SLOT_UNAVAILABLE" | "SERVICE_INACTIVE" | "INVALID" | "NOT_FOUND" | "OUTSIDE_HOURS", message: string) {
    super(message);
  }
}

export async function upsertCustomer(
  tx: Queryable,
  c: { name?: string | null; firstName?: string | null; lastName?: string | null; phone: string; email?: string | null },
): Promise<string> {
  const split = c.lastName ? { firstName: c.firstName ?? null, lastName: c.lastName } : c.name ? splitFullName(c.name) : { firstName: null, lastName: null };
  const full = joinName(split.firstName, split.lastName);
  // Same phone is not enough: a family member or colleague may call from it. A customer is the
  // same person only if the name matches too (ignoring case, accents, spaces and apostrophes).
  // A customer saved without a name can be completed. Otherwise a new customer is created.
  const samePhone = await tx.query<{ id: string; name: string | null; first_name: string | null; last_name: string | null }>(
    "select id, name, first_name, last_name from customers where phone = $1 order by created_at",
    [c.phone],
  );
  const key = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const wanted = key(full);
  const existing = wanted
    ? samePhone.find((r) => key(joinName(r.first_name, r.last_name) ?? r.name) === wanted) ?? samePhone.find((r) => !r.name)
    : samePhone[0];
  if (existing) {
    if (full && !existing.name)
      await tx.query("update customers set name = $2, first_name = $3, last_name = $4 where id = $1", [existing.id, full, split.firstName, split.lastName]);
    if (c.email) await tx.query("update customers set email = coalesce(email, $2) where id = $1", [existing.id, c.email]);
    return existing.id;
  }
  const row = await one<{ id: string }>(
    tx,
    "insert into customers (tenant_id, name, first_name, last_name, phone, email) values (app_current_tenant(), $1, $2, $3, $4, $5) returning id",
    [full, split.firstName, split.lastName, c.phone, c.email ?? null],
  );
  return row!.id;
}

export async function upsertVehicle(tx: Queryable, customerId: string, v: z.infer<typeof VehicleInput> | null | undefined) {
  if (!v || (!v.make && !v.model && !v.plate)) return null;
  const existing = v.plate
    ? await one<{ id: string }>(tx, "select id from vehicles where customer_id = $1 and plate = $2", [customerId, v.plate])
    : await one<{ id: string }>(
        tx,
        "select id from vehicles where customer_id = $1 and lower(coalesce(make,'')) = lower($2) and lower(coalesce(model,'')) = lower($3)",
        [customerId, v.make ?? "", v.model ?? ""],
      );
  if (existing) {
    await tx.query(
      "update vehicles set mileage = coalesce($2, mileage), year = coalesce($3, year), plate = coalesce(plate, $4) where id = $1",
      [existing.id, v.mileage ?? null, v.year ?? null, v.plate ?? null],
    );
    return existing.id;
  }
  const row = await one<{ id: string }>(
    tx,
    `insert into vehicles (tenant_id, customer_id, make, model, plate, year, mileage)
     values (app_current_tenant(), $1, $2, $3, $4, $5, $6) returning id`,
    [customerId, v.make ?? null, v.model ?? null, v.plate ?? null, v.year ?? null, v.mileage ?? null],
  );
  return row!.id;
}

async function lockDay(tx: Queryable, tenantId: string, day: string) {
  // Serialises concurrent bookings for the same tenant+day across phone / WhatsApp / web / manual.
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`booking:${tenantId}:${day}`]);
}

function decideStatus(tenant: Tenant, service: ServiceRow, source: BookingInput["source"], externalVerified: boolean) {
  if (source === "manual") return { status: "confirmed" as const, reason: null };
  if (!tenant.auto_booking_enabled) return { status: "pending" as const, reason: "Prenotazione automatica disattivata dal titolare" };
  if (!service.auto_booking || service.requires_approval)
    return { status: "pending" as const, reason: "Il servizio richiede conferma del titolare" };
  if (!externalVerified)
    return { status: "pending" as const, reason: "Calendario esterno non verificabile: richiesta in attesa di conferma" };
  return { status: "confirmed" as const, reason: null };
}

export interface BookingResult {
  appointment: Appointment;
  created: boolean;
  status: Appointment["status"];
  pendingReason: string | null;
}

/**
 * Transactional, idempotent booking. Must be called inside withTenant.
 * Re-checks availability under a per-day advisory lock, so two channels can never take the last slot.
 */
export async function bookAppointment(tx: Queryable, raw: BookingInput, actor: Actor): Promise<BookingResult> {
  const input = BookingInput.parse(raw);
  const tenant = await currentTenant(tx);
  const prior = await one<Appointment>(tx, "select * from appointments where idempotency_key = $1", [input.idempotencyKey]);
  if (prior) return { appointment: prior, created: false, status: prior.status, pendingReason: prior.pending_reason };

  const service = await getService(tx, input.serviceId);
  if (!service || !service.active) throw new BookingError("SERVICE_INACTIVE", "Servizio non disponibile");

  const start = DateTime.fromISO(input.start).toUTC();
  const localDay = start.setZone(tenant.timezone).toISODate()!;
  await lockDay(tx, tenant.id, localDay);

  // Idempotency re-check after acquiring the lock (a concurrent duplicate may have just committed)
  const prior2 = await one<Appointment>(tx, "select * from appointments where idempotency_key = $1", [input.idempotencyKey]);
  if (prior2) return { appointment: prior2, created: false, status: prior2.status, pendingReason: prior2.pending_reason };

  const avail = await findAvailableSlots(tx, tenant, service, { fromDay: localDay, days: 1 });
  let slot = avail.slots.find((s) => DateTime.fromISO(s.start).toMillis() === start.toMillis());
  if (!slot) {
    if (!(input.source === "manual" && input.allowOverride)) {
      throw new BookingError("SLOT_UNAVAILABLE", "L'orario richiesto non è più disponibile");
    }
    const hours = (await getOpeningHours(tx)).find((h) => h.weekday === start.setZone(tenant.timezone).weekday);
    const workEnd = hours ? addWorkingMinutes(start, service.duration_minutes, hours, tenant.timezone) : null;
    const opens = hours ? atLocal(start.setZone(tenant.timezone).startOf("day"), hours.opens, tenant.timezone) : null;
    if (!hours || !workEnd || !opens || start < opens) {
      throw new BookingError("OUTSIDE_HOURS", "Orario fuori dall'orario di apertura");
    }
    slot = { start: start.toISO()!, workEnd: workEnd.toUTC().toISO()!, day: localDay };
  }

  const { status, reason } = decideStatus(tenant, service, input.source, avail.externalVerified);
  const customerId = await upsertCustomer(tx, input.customer);
  const vehicleId = await upsertVehicle(tx, customerId, input.vehicle);
  const appt = await one<Appointment>(
    tx,
    `insert into appointments (tenant_id, customer_id, vehicle_id, service_id, starts_at, work_ends_at, collection_note,
        status, pending_reason, source, notes, idempotency_key, calendar_sync_status, created_by)
     values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning *`,
    [
      customerId, vehicleId, service.id, slot.start, slot.workEnd, service.collection_note, status, reason,
      input.source, input.notes ?? null, input.idempotencyKey, avail.externalProvider ? "pending" : "not_required",
      `${actor.type}:${actor.id ?? ""}`,
    ],
  );
  await audit(tx, actor, "appointment.created", "appointment", appt!.id, {
    status, source: input.source, service: service.code, start: slot.start, override: !!input.allowOverride,
  });
  if (input.interactionId) {
    await addEvent(tx, input.interactionId, status === "confirmed" ? "appointment.confirmed" : "appointment.pending", {
      appointment_id: appt!.id, service: service.name, start: slot.start, reason,
    });
  }
  return { appointment: appt!, created: true, status, pendingReason: reason };
}

export async function cancelAppointment(tx: Queryable, id: string, actor: Actor, reason?: string, interactionId?: string) {
  const appt = await one<Appointment>(tx, "select * from appointments where id = $1", [id]);
  if (!appt) throw new BookingError("NOT_FOUND", "Appuntamento non trovato");
  if (appt.status === "cancelled") return appt;
  await tx.query(
    `update appointments set status = 'cancelled', cancelled_at = now(), updated_at = now(),
       calendar_sync_status = case when external_event_id is not null then 'pending' else calendar_sync_status end
     where id = $1`,
    [id],
  );
  await audit(tx, actor, "appointment.cancelled", "appointment", id, { reason: reason ?? null });
  if (interactionId) await addEvent(tx, interactionId, "appointment.cancelled", { appointment_id: id });
  return one<Appointment>(tx, "select * from appointments where id = $1", [id]);
}

export async function rescheduleAppointment(
  tx: Queryable,
  id: string,
  newStartIso: string,
  actor: Actor,
  opts: { allowOverride?: boolean; interactionId?: string } = {},
) {
  const tenant = await currentTenant(tx);
  const appt = await one<Appointment>(tx, "select * from appointments where id = $1", [id]);
  if (!appt || appt.status === "cancelled") throw new BookingError("NOT_FOUND", "Appuntamento non trovato");
  const service = (await getService(tx, appt.service_id))!;
  const start = DateTime.fromISO(newStartIso).toUTC();
  const day = start.setZone(tenant.timezone).toISODate()!;
  await lockDay(tx, tenant.id, day);
  const avail = await findAvailableSlots(tx, tenant, service, { fromDay: day, days: 1, excludeAppointmentId: id });
  const slot = avail.slots.find((s) => DateTime.fromISO(s.start).toMillis() === start.toMillis());
  let workEnd = slot?.workEnd;
  if (!slot) {
    if (!opts.allowOverride) throw new BookingError("SLOT_UNAVAILABLE", "L'orario richiesto non è disponibile");
    const hours = (await getOpeningHours(tx)).find((h) => h.weekday === start.setZone(tenant.timezone).weekday);
    const we = hours ? addWorkingMinutes(start, service.duration_minutes, hours, tenant.timezone) : null;
    if (!we) throw new BookingError("OUTSIDE_HOURS", "Orario fuori dall'orario di apertura");
    workEnd = we.toUTC().toISO()!;
  }
  await tx.query(
    `update appointments set starts_at = $2, work_ends_at = $3, updated_at = now(),
       calendar_sync_status = case when calendar_sync_status = 'not_required' then 'not_required' else 'pending' end
     where id = $1`,
    [id, start.toISO(), workEnd],
  );
  await audit(tx, actor, "appointment.rescheduled", "appointment", id, { from: appt.starts_at, to: start.toISO() });
  if (opts.interactionId) await addEvent(tx, opts.interactionId, "appointment.modified", { appointment_id: id, start: start.toISO() });
  return one<Appointment>(tx, "select * from appointments where id = $1", [id]);
}

export async function setAppointmentStatus(tx: Queryable, id: string, status: Appointment["status"], actor: Actor) {
  if (status === "cancelled") return cancelAppointment(tx, id, actor);
  await tx.query("update appointments set status = $2, pending_reason = null, updated_at = now() where id = $1", [id, status]);
  await audit(tx, actor, `appointment.${status}`, "appointment", id);
  return one<Appointment>(tx, "select * from appointments where id = $1", [id]);
}

/**
 * Customer self-service verification: an appointment is only disclosed/changed when BOTH the phone
 * number and the vehicle plate match. Caller ID alone is never treated as proof of identity.
 */
export async function findAppointmentsForVerifiedCustomer(tx: Queryable, phoneRaw: string, plateRaw: string) {
  const phone = PhoneSchema.safeParse(phoneRaw);
  const plate = PlateSchema.safeParse(plateRaw);
  if (!phone.success || !plate.success) return [];
  return tx.query<Appointment & { service_name: string }>(
    `select a.*, s.name as service_name from appointments a
       join customers c on c.id = a.customer_id
       join vehicles v on v.id = a.vehicle_id
       join services s on s.id = a.service_id
     where c.phone = $1 and v.plate = $2 and a.status in ('pending','confirmed') and a.starts_at > now()
     order by a.starts_at`,
    [phone.data, plate.data],
  );
}

/** Push pending appointment changes to the external calendar. Runs outside the booking transaction. */
export async function syncAppointmentToCalendar(tenantId: string, appointmentId: string) {
  return withTenant(tenantId, async (tx) => {
    const tenant = await currentTenant(tx);
    const provider = await getCalendarProvider(tx, tenant);
    const a = await one<Appointment & { service_name: string; customer_name: string | null; customer_phone: string | null }>(
      tx,
      `select a.*, s.name as service_name, c.name as customer_name, c.phone as customer_phone
       from appointments a join services s on s.id = a.service_id left join customers c on c.id = a.customer_id where a.id = $1`,
      [appointmentId],
    );
    if (!a || !provider || a.calendar_sync_status === "not_required") return a?.calendar_sync_status ?? null;
    try {
      if (a.status === "cancelled") {
        if (a.external_event_id) await provider.deleteEvent(tx, a.external_event_id);
        await tx.query("update appointments set calendar_sync_status = 'synced', external_event_id = null where id = $1", [a.id]);
      } else {
        const { externalId } = await provider.upsertEvent(tx, {
          appointmentId: a.id,
          title: `${a.status === "pending" ? "[DA CONFERMARE] " : ""}${a.service_name} – ${a.customer_name ?? "Cliente"}`,
          description: `Consegna veicolo: ${fmtDateTimeIt(a.starts_at, tenant.timezone)}\nTel: ${a.customer_phone ?? "-"}\nCreato da GarageAssistant`,
          start: new Date(a.starts_at).toISOString(),
          end: new Date(a.work_ends_at).toISOString(),
          timezone: tenant.timezone,
          externalId: a.external_event_id,
        });
        await tx.query("update appointments set calendar_sync_status = 'synced', external_event_id = $2 where id = $1", [a.id, externalId]);
      }
      return "synced";
    } catch (e) {
      await tx.query("update appointments set calendar_sync_status = 'failed' where id = $1", [a.id]);
      await audit(tx, { type: "system" }, "calendar.sync_failed", "appointment", a.id, { error: (e as Error).message });
      return "failed";
    }
  });
}

/** Reconciliation: retry all appointments whose external sync is pending or failed. */
export async function reconcileCalendar(tenantId: string) {
  const ids = await withTenant(tenantId, (tx) =>
    tx.query<{ id: string }>("select id from appointments where calendar_sync_status in ('pending','failed') limit 50"),
  );
  const results = [];
  for (const { id } of ids) results.push(await syncAppointmentToCalendar(tenantId, id));
  return results;
}
