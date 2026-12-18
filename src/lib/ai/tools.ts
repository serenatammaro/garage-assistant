import crypto from "node:crypto";
import { z } from "zod";
import { DateTime } from "luxon";
import { withTenant, type Queryable } from "@/lib/db";
import {
  BookingError, bookAppointment, cancelAppointment, findAppointmentsForVerifiedCustomer, PhoneSchema, PlateSchema,
  rescheduleAppointment, syncAppointmentToCalendar,
} from "@/lib/booking/appointments";
import { findAvailableSlots, listServices, pickOffer } from "@/lib/booking/availability";
import { createCallback } from "@/lib/callbacks";
import { addEvent, getInteraction, updateInteraction, type Channel } from "@/lib/history";
import { currentTenant, getOpeningHours, type Tenant } from "@/lib/tenants";
import { fmtDateTimeIt } from "@/lib/time";
import { createUrgentRequest } from "@/lib/urgent";

/**
 * Validated backend tools shared by every agent (rule-based or LLM) and every channel.
 * The AI never writes to the database directly: it can only call these functions, whose
 * arguments are validated with zod and checked against server-side conversation state
 * (e.g. a booking must reference a slot the server actually offered).
 */

export interface ToolContext {
  tenantId: string;
  interactionId: string;
  channel: Exclude<Channel, "system">;
  callerNumber: string | null;
}

export interface ConvState {
  offered?: Record<string, { start: string; serviceId: string; serviceName: string; label: string }>;
  verified?: Record<string, { appointmentId: string; label: string; serviceId: string }>;
  [k: string]: unknown;
}

export async function loadState(tx: Queryable, interactionId: string): Promise<ConvState> {
  const it = await getInteraction(tx, interactionId);
  return (it?.state ?? {}) as ConvState;
}

export async function patchState(tx: Queryable, interactionId: string, patch: Partial<ConvState>) {
  const s = await loadState(tx, interactionId);
  await updateInteraction(tx, interactionId, { state: { ...s, ...patch } });
}

const WD = ["", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

export async function hoursText(tx: Queryable): Promise<string> {
  const hours = await getOpeningHours(tx);
  const parts = hours.map((h) => {
    const t = (s: string) => s.slice(0, 5);
    return h.break_start
      ? `${WD[h.weekday]} ${t(h.opens)}–${t(h.break_start)} e ${t(h.break_end!)}–${t(h.closes)}`
      : `${WD[h.weekday]} ${t(h.opens)}–${t(h.closes)}`;
  });
  const closedDays = [1, 2, 3, 4, 5, 6, 7].filter((d) => !hours.some((h) => h.weekday === d)).map((d) => WD[d]);
  return `${parts.join("; ")}${closedDays.length ? `. Chiuso: ${closedDays.join(", ")}` : ""}.`;
}

export async function businessInfo(tx: Queryable, tenant: Tenant) {
  const services = await listServices(tx);
  const hours = await hoursText(tx);
  const closures = await tx.query<{ starts_on: string; ends_on: string; reason: string | null }>(
    "select starts_on::text, ends_on::text, reason from closures where ends_on >= current_date order by starts_on limit 5",
  );
  return {
    name: tenant.name,
    address: [tenant.address, tenant.city].filter(Boolean).join(", "),
    phone: tenant.phone,
    opening_hours: hours,
    upcoming_closures: closures,
    services: services.map((s) => ({
      code: s.code, name: s.name, description: s.description, can_book_automatically: s.auto_booking && !s.requires_approval,
      requires_plate: s.requires_plate, indicative_collection: s.collection_note,
    })),
    approved_faq: tenant.settings.faq.map((f) => ({ q: f.q, a: f.a === "__HOURS__" ? hours : f.a })),
  };
}

const shortId = () => crypto.randomBytes(3).toString("hex").toUpperCase();

// ----------------------------------------------------------------- tool schemas
export const toolSchemas = {
  get_business_info: z.object({}).strict(),
  check_availability: z
    .object({
      service_code: z.string().min(2).max(40),
      preferred_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      part_of_day: z.enum(["mattina", "pomeriggio", "qualsiasi"]).optional(),
    })
    .strict(),
  book_appointment: z
    .object({
      slot_id: z.string().min(3).max(20),
      customer_name: z.string().min(2).max(120),
      /** Asked separately; when given they are stored as-is (no guessing of the split). */
      customer_first_name: z.string().min(1).max(60).optional(),
      customer_last_name: z.string().min(1).max(60).optional(),
      phone: z.string().min(6).max(20),
      vehicle_make: z.string().max(60).optional(),
      vehicle_model: z.string().max(60).optional(),
      plate: z.string().max(12).optional(),
      mileage: z.number().int().min(0).max(2_000_000).optional(),
      notes: z.string().max(500).optional(),
    })
    .strict(),
  find_my_appointment: z.object({ phone: z.string().min(6).max(20), plate: z.string().min(5).max(12) }).strict(),
  cancel_appointment: z.object({ appointment_ref: z.string().min(3).max(20) }).strict(),
  reschedule_appointment: z.object({ appointment_ref: z.string().min(3).max(20), slot_id: z.string().min(3).max(20) }).strict(),
  create_callback: z
    .object({
      name: z.string().max(120).optional(),
      phone: z.string().min(6).max(20),
      reason: z.string().min(3).max(500),
      summary: z.string().max(1500).optional(),
      vehicle: z.string().max(200).optional(),
      priority: z.enum(["low", "normal", "high"]).optional(),
    })
    .strict(),
  create_urgent_request: z
    .object({
      name: z.string().max(120).optional(),
      phone: z.string().min(6).max(20).optional(),
      location: z.string().max(300).optional(),
      vehicle: z.string().max(200).optional(),
      description: z.string().min(3).max(1500),
      danger_to_people: z.boolean(),
    })
    .strict(),
  record_summary: z
    .object({
      summary: z.string().min(3).max(1000),
      category: z.enum(["booking", "faq", "technical_enquiry", "price_enquiry", "urgent", "cancellation", "reschedule", "callback", "other"]),
    })
    .strict(),
} as const;

export type ToolName = keyof typeof toolSchemas;

export const toolDescriptions: Record<ToolName, string> = {
  get_business_info: "Returns approved business information: name, address, opening hours, closures, service catalogue and approved FAQ answers. The ONLY source for business facts.",
  check_availability: "Checks REAL appointment availability for a service and returns up to 3 slots with slot_id. Never propose a time that was not returned here.",
  book_appointment: "Books a slot previously returned by check_availability in this conversation. Requires customer name and a confirmed phone number. Result status may be 'confirmed' or 'pending' (needs owner confirmation) - tell the customer exactly which.",
  find_my_appointment: "Finds the customer's upcoming appointments. Requires BOTH phone number and vehicle plate (identity verification). Returns appointment_ref values usable for cancel/reschedule.",
  cancel_appointment: "Cancels an appointment identified by an appointment_ref returned by find_my_appointment in this conversation. Only after the customer explicitly confirmed.",
  reschedule_appointment: "Moves a verified appointment (appointment_ref) to a slot_id returned by check_availability.",
  create_callback: "Creates a callback request for the workshop owner (technical questions, prices, anything needing a human).",
  create_urgent_request: "Creates an URGENT request and immediately notifies the owner (breakdowns, tow truck waiting, unsafe vehicle). Does not authorise anything.",
  record_summary: "Records a short Italian summary and category of the conversation for the owner's history. Call it once the request is handled.",
};

export class ToolError extends Error {}

type R = Record<string, unknown> & { ok: boolean };
const ok = (data: Record<string, unknown>): R => ({ ok: true, ...data });
const fail = (error: string, extra: Record<string, unknown> = {}): R => ({ ok: false, error, ...extra });

// ----------------------------------------------------------------- execution
export async function executeTool(ctx: ToolContext, name: string, rawArgs: unknown): Promise<Record<string, unknown>> {
  if (!(name in toolSchemas)) return fail(`Unknown tool ${name}`);
  const parsed = toolSchemas[name as ToolName].safeParse(rawArgs ?? {});
  if (!parsed.success) return fail("Invalid arguments", { issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  const args = parsed.data as never;
  try {
    const result = await TOOL_IMPL[name as ToolName](ctx, args);
    await withTenant(ctx.tenantId, (tx) =>
      addEvent(tx, ctx.interactionId, `tool.${name}`, { ok: result.ok, args: redact(name, parsed.data as Record<string, unknown>) }),
    );
    return result;
  } catch (e) {
    const msg = e instanceof BookingError || e instanceof ToolError ? e.message : "Errore interno";
    await withTenant(ctx.tenantId, (tx) => addEvent(tx, ctx.interactionId, `tool.${name}.error`, { error: (e as Error).message }));
    return fail(msg);
  }
}

function redact(name: string, args: Record<string, unknown>) {
  if (name === "get_business_info" || name === "record_summary") return args;
  const out = { ...args };
  for (const k of ["phone", "plate"]) if (typeof out[k] === "string") out[k] = String(out[k]).slice(0, 4) + "…";
  return out;
}

type Impl = { [K in ToolName]: (ctx: ToolContext, a: z.infer<(typeof toolSchemas)[K]>) => Promise<Record<string, unknown>> };

const TOOL_IMPL: Impl = {
  async get_business_info(ctx) {
    return withTenant(ctx.tenantId, async (tx) => ok(await businessInfo(tx, await currentTenant(tx))));
  },

  async check_availability(ctx, a) {
    return withTenant(ctx.tenantId, async (tx) => {
      const tenant = await currentTenant(tx);
      const services = await listServices(tx);
      const svc = services.find((s) => s.code === a.service_code);
      if (!svc) return fail("Servizio sconosciuto", { valid_codes: services.map((s) => s.code) });
      if (!svc.auto_booking || svc.requires_approval) {
        return ok({ requires_human: true, message: `${svc.name} richiede valutazione del titolare: crea una richiesta di richiamata.` });
      }
      const res = await findAvailableSlots(tx, tenant, svc, { fromDay: a.preferred_date });
      let slots = res.slots;
      if (a.part_of_day && a.part_of_day !== "qualsiasi") {
        slots = slots.filter((s) => {
          const h = DateTime.fromISO(s.start).setZone(tenant.timezone).hour;
          return a.part_of_day === "mattina" ? h < 13 : h >= 13;
        });
      }
      const offer = pickOffer(slots, tenant.timezone, 3);
      const state = await loadState(tx, ctx.interactionId);
      const offered = { ...(state.offered ?? {}) };
      const out = offer.map((s) => {
        const id = `S${shortId()}`;
        const label = fmtDateTimeIt(s.start, tenant.timezone);
        offered[id] = { start: s.start, serviceId: svc.id, serviceName: svc.name, label };
        return { slot_id: id, label, start: s.start };
      });
      await patchState(tx, ctx.interactionId, { offered });
      await addEvent(tx, ctx.interactionId, "availability.checked", { service: svc.name, offered: out.length, external_verified: res.externalVerified });
      return ok({
        service: svc.name,
        timezone: tenant.timezone,
        slots: out,
        external_calendar_verified: res.externalVerified,
        note: res.externalVerified ? undefined : "Calendario esterno non verificabile: le prenotazioni resteranno in attesa di conferma.",
        indicative_collection: svc.collection_note,
      });
    });
  },

  async book_appointment(ctx, a) {
    const phone = PhoneSchema.safeParse(a.phone);
    if (!phone.success) return fail("Numero di telefono non valido");
    let plate: string | undefined;
    if (a.plate) {
      const p = PlateSchema.safeParse(a.plate);
      if (!p.success) return fail("Targa non valida");
      plate = p.data;
    }
    const result = await withTenant(ctx.tenantId, async (tx) => {
      const tenant = await currentTenant(tx);
      const state = await loadState(tx, ctx.interactionId);
      const slot = state.offered?.[a.slot_id];
      if (!slot) return fail("slot_id non valido: usa solo slot restituiti da check_availability in questa conversazione");
      const services = await listServices(tx);
      const svc = services.find((s) => s.id === slot.serviceId)!;
      if (svc.requires_plate && !plate) return fail("Per questo servizio serve la targa");
      const r = await bookAppointment(
        tx,
        {
          serviceId: slot.serviceId,
          start: slot.start,
          customer: a.customer_last_name
            ? { firstName: a.customer_first_name, lastName: a.customer_last_name, phone: phone.data }
            : { name: a.customer_name, phone: phone.data },
          vehicle: { make: a.vehicle_make ?? null, model: a.vehicle_model ?? null, plate: plate ?? null, mileage: a.mileage ?? null },
          source: ctx.channel === "manual" ? "phone" : ctx.channel,
          idempotencyKey: `${ctx.interactionId}:${a.slot_id}`,
          notes: a.notes ?? null,
          interactionId: ctx.interactionId,
        },
        { type: "ai", id: ctx.interactionId },
      );
      await updateInteraction(tx, ctx.interactionId, {
        appointment_id: r.appointment.id,
        customer_id: r.appointment.customer_id,
        outcome: r.status === "confirmed" ? "booked" : "pending_booking",
        resolution_status: r.status === "confirmed" ? "resolved" : "open",
        category: "booking",
      });
      return ok({
        status: r.status,
        pending_reason: r.pendingReason,
        service: svc.name,
        when: fmtDateTimeIt(r.appointment.starts_at, tenant.timezone),
        indicative_collection: svc.collection_note,
        appointment_id: r.appointment.id,
      });
    }).catch(async (e) => {
      if (e instanceof BookingError && e.code === "SLOT_UNAVAILABLE") {
        return fail("Lo slot non è più disponibile: ricontrolla la disponibilità", { slot_taken: true });
      }
      throw e;
    });
    if (result.ok && typeof result.appointment_id === "string") {
      await syncAppointmentToCalendar(ctx.tenantId, result.appointment_id);
      await sendCustomerConfirmation(ctx, result);
    }
    return result;
  },

  async find_my_appointment(ctx, a) {
    return withTenant(ctx.tenantId, async (tx) => {
      const tenant = await currentTenant(tx);
      const appts = await findAppointmentsForVerifiedCustomer(tx, a.phone, a.plate);
      await addEvent(tx, ctx.interactionId, "verification.attempt", { success: appts.length > 0 });
      if (!appts.length) return ok({ found: false, message: "Nessun appuntamento futuro corrisponde a telefono + targa. Non fornire altre informazioni." });
      const state = await loadState(tx, ctx.interactionId);
      const verified = { ...(state.verified ?? {}) };
      const list = appts.map((ap) => {
        const ref = `A${shortId()}`;
        const label = `${ap.service_name} ${fmtDateTimeIt(ap.starts_at, tenant.timezone)} (${ap.status === "pending" ? "da confermare" : "confermato"})`;
        verified[ref] = { appointmentId: ap.id, label, serviceId: ap.service_id };
        return { appointment_ref: ref, description: label };
      });
      await patchState(tx, ctx.interactionId, { verified });
      return ok({ found: true, appointments: list });
    });
  },

  async cancel_appointment(ctx, a) {
    const r = await withTenant(ctx.tenantId, async (tx) => {
      const state = await loadState(tx, ctx.interactionId);
      const v = state.verified?.[a.appointment_ref];
      if (!v) return fail("Appuntamento non verificato in questa conversazione");
      await cancelAppointment(tx, v.appointmentId, { type: "ai", id: ctx.interactionId }, "Richiesta del cliente", ctx.interactionId);
      await updateInteraction(tx, ctx.interactionId, { outcome: "cancelled", resolution_status: "resolved", appointment_id: v.appointmentId, category: "cancellation" });
      return ok({ cancelled: true, appointment_id: v.appointmentId });
    });
    if (r.ok) await syncAppointmentToCalendar(ctx.tenantId, r.appointment_id as string);
    return r;
  },

  async reschedule_appointment(ctx, a) {
    const r = await withTenant(ctx.tenantId, async (tx) => {
      const tenant = await currentTenant(tx);
      const state = await loadState(tx, ctx.interactionId);
      const v = state.verified?.[a.appointment_ref];
      const slot = state.offered?.[a.slot_id];
      if (!v) return fail("Appuntamento non verificato in questa conversazione");
      if (!slot || slot.serviceId !== v.serviceId) return fail("slot_id non valido per questo appuntamento");
      const appt = await rescheduleAppointment(tx, v.appointmentId, slot.start, { type: "ai", id: ctx.interactionId }, { interactionId: ctx.interactionId });
      await updateInteraction(tx, ctx.interactionId, { outcome: "modified", resolution_status: "resolved", appointment_id: v.appointmentId, category: "reschedule" });
      return ok({ rescheduled: true, when: fmtDateTimeIt(appt!.starts_at, tenant.timezone), appointment_id: v.appointmentId });
    }).catch((e) => {
      if (e instanceof BookingError) return fail(e.message);
      throw e;
    });
    if (r.ok) await syncAppointmentToCalendar(ctx.tenantId, r.appointment_id as string);
    return r;
  },

  async create_callback(ctx, a) {
    const phone = PhoneSchema.safeParse(a.phone);
    if (!phone.success) return fail("Numero di telefono non valido");
    return withTenant(ctx.tenantId, async (tx) => {
      const cb = await createCallback(
        tx,
        {
          name: a.name ?? null, phone: phone.data, reason: a.reason, summary: a.summary ?? null, vehicleText: a.vehicle ?? null,
          channel: ctx.channel === "manual" ? "manual" : ctx.channel, priority: a.priority ?? "normal", interactionId: ctx.interactionId,
        },
        { type: "ai", id: ctx.interactionId },
      );
      const it = await getInteraction(tx, ctx.interactionId);
      if (!it?.outcome || it.outcome === "info" || it.outcome === "failed")
        await updateInteraction(tx, ctx.interactionId, { outcome: "callback", resolution_status: "open" });
      return ok({ callback_id: cb.id, message: "Richiesta registrata. Non promettere orari precisi di richiamata." });
    });
  },

  async create_urgent_request(ctx, a) {
    const phone = a.phone ? PhoneSchema.safeParse(a.phone) : null;
    if (phone && !phone.success) return fail("Numero di telefono non valido");
    return withTenant(ctx.tenantId, async (tx) => {
      const r = await createUrgentRequest(
        tx,
        {
          name: a.name ?? null, phone: phone?.data ?? null, location: a.location ?? null, vehicleText: a.vehicle ?? null,
          description: a.description, dangerToPeople: a.danger_to_people, interactionId: ctx.interactionId,
        },
        { type: "ai", id: ctx.interactionId },
      );
      await updateInteraction(tx, ctx.interactionId, { outcome: "urgent", escalated: true, resolution_status: "open", category: "urgent" });
      return ok({
        urgent_id: r.id,
        owner_notified: r.notified?.delivered ?? false,
        instructions: "Non autorizzare la consegna del veicolo e non promettere assistenza immediata: decide il titolare.",
      });
    });
  },

  async record_summary(ctx, a) {
    return withTenant(ctx.tenantId, async (tx) => {
      await updateInteraction(tx, ctx.interactionId, { summary: a.summary, category: a.category });
      return ok({ recorded: true });
    });
  },
};

/** Booking confirmation back to the customer on WhatsApp (mock or real). Phone: spoken; web: shown on screen. */
async function sendCustomerConfirmation(ctx: ToolContext, r: Record<string, unknown>) {
  if (ctx.channel !== "whatsapp" || !ctx.callerNumber) return;
  // The conversational reply already contains the confirmation on WhatsApp; nothing extra is sent to avoid duplicates.
  await withTenant(ctx.tenantId, (tx) => addEvent(tx, ctx.interactionId, "confirmation.included_in_reply", { status: r.status }));
}

export function anthropicToolDefs() {
  return (Object.keys(toolSchemas) as ToolName[]).map((name) => ({
    name,
    description: toolDescriptions[name],
    input_schema: z.toJSONSchema(toolSchemas[name]) as { type: "object"; [k: string]: unknown },
  }));
}
