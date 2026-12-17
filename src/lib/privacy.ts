import { z } from "zod";
import type { Queryable } from "@/lib/db";

/**
 * Data-subject requests (GDPR art. 15/20 access & portability, art. 17 erasure) for ONE customer of the
 * current tenant. Runs inside withTenant, so RLS keeps it to this workshop.
 *
 * Erasure keeps appointment rows (without personal data) for capacity/statistics, and removes or
 * blanks every place where the customer's name, phone, plate or words are stored here.
 * Copies held by external providers (Google Calendar events, WhatsApp/Meta, telephony provider)
 * must be removed there as well – see docs/SECURITY.md.
 */

const ERASED = "[dati cancellati]";

async function phoneOf(tx: Queryable, customerId: string) {
  const r = await tx.query<{ phone: string | null; name: string | null }>("select phone, name from customers where id = $1", [customerId]);
  return r[0] ?? null;
}

/** Normalise like PhoneSchema and find the customer (if any) with that number. */
export async function subjectByPhone(tx: Queryable, raw: string) {
  const phone = raw.trim().replace(/[\s\-./()]/g, "");
  if (!/^\+?\d{6,15}$/.test(phone)) return null;
  const variants = phone.startsWith("+39") ? [phone, phone.slice(3)] : phone.startsWith("+") ? [phone] : [phone, "+39" + phone];
  const c = await tx.query<{ id: string }>("select id from customers where phone = any($1::text[]) limit 1", [variants]);
  return { phone: variants[0], variants, customerId: c[0]?.id ?? null };
}

/** Erase all traces of a phone number (customer record, if any, included). */
export async function eraseByPhone(tx: Queryable, raw: string) {
  const subj = await subjectByPhone(tx, raw);
  if (!subj) return false;
  if (subj.customerId) await eraseCustomer(tx, subj.customerId);
  for (const p of subj.variants) await eraseTraces(tx, null, p, null, []);
  return true;
}

export async function exportByPhone(tx: Queryable, raw: string) {
  const subj = await subjectByPhone(tx, raw);
  if (!subj) return null;
  if (subj.customerId) return exportCustomerData(tx, subj.customerId);
  return exportTraces(tx, "00000000-0000-0000-0000-000000000000", subj.phone);
}

export async function exportCustomerData(tx: Queryable, customerId: string) {
  const id = z.uuid().parse(customerId);
  const c = await phoneOf(tx, id);
  if (!c) return null;
  return exportTraces(tx, id, c.phone ?? "__none__");
}

async function exportTraces(tx: Queryable, id: string, phone: string) {
  const interactions = await tx.query<Record<string, unknown>>(
    "select id, channel, started_at, ended_at, caller_number, category, summary, outcome from interactions where customer_id = $1 or caller_number = $2 order by started_at",
    [id, phone],
  );
  const ids = interactions.map((i) => i.id as string);
  return {
    exported_at: new Date().toISOString(),
    note: "Dati conservati da GarageAssistant per conto dell'officina (titolare del trattamento).",
    customer: (await tx.query("select id, name, phone, email, notes, created_at from customers where id = $1", [id]))[0],
    vehicles: await tx.query("select make, model, plate, year, mileage from vehicles where customer_id = $1", [id]),
    appointments: await tx.query(
      "select a.starts_at, a.status, a.source, a.notes, s.name as service from appointments a join services s on s.id = a.service_id where a.customer_id = $1 order by a.starts_at",
      [id],
    ),
    interactions: interactions.map((i) => ({ ...i })),
    messages: ids.length
      ? await tx.query("select interaction_id, role, content, created_at from interaction_messages where interaction_id = any($1::uuid[]) order by created_at", [ids])
      : [],
    callbacks: await tx.query("select created_at, name, phone, vehicle_text, reason, summary, status from callbacks where customer_id = $1 or phone = $2", [id, phone]),
    urgent_requests: await tx.query("select created_at, name, phone, location, vehicle_text, description, status from urgent_requests where customer_id = $1 or phone = $2", [id, phone]),
    messages_sent: await tx.query("select created_at, channel, body, status from outbound_messages where recipient = $1", [phone]),
  };
}

export async function eraseCustomer(tx: Queryable, customerId: string) {
  const id = z.uuid().parse(customerId);
  const c = await phoneOf(tx, id);
  if (!c) return false;
  const plates = (await tx.query<{ plate: string | null }>("select plate from vehicles where customer_id = $1", [id])).map((v) => v.plate).filter(Boolean) as string[];

  await eraseTraces(tx, id, c.phone ?? "__none__", c.name, plates);
  const appts = (await tx.query<{ id: string }>("select id from appointments where customer_id = $1", [id])).map((a) => a.id);
  if (appts.length) {
    await tx.query("update appointments set notes = null where id = any($1::uuid[])", [appts]);
    await tx.query("update calendar_sandbox_events set title = 'Appuntamento' where source_appointment_id = any($1::uuid[])", [appts]);
  }
  await tx.query("delete from customers where id = $1", [id]); // vehicles cascade, appointments keep a null customer
  return true;
}

async function eraseTraces(tx: Queryable, customerId: string | null, phone: string, name: string | null, plates: string[]) {
  const id = customerId ?? "00000000-0000-0000-0000-000000000000";
  const inter = await tx.query<{ id: string }>("select id from interactions where customer_id = $1 or caller_number = $2", [id, phone]);
  const ids = inter.map((i) => i.id);
  if (ids.length) {
    await tx.query("delete from interaction_messages where interaction_id = any($1::uuid[])", [ids]);
    await tx.query("update interaction_events set detail = '{}'::jsonb where interaction_id = any($1::uuid[])", [ids]);
    await tx.query(
      "update interactions set caller_number = null, summary = $2, state = '{}'::jsonb, external_ref = null where id = any($1::uuid[])",
      [ids, ERASED],
    );
  }
  await tx.query(
    "update callbacks set name = null, phone = $3, vehicle_text = null, reason = $3, summary = null, resolution_notes = null, customer_id = null where customer_id = $1 or phone = $2",
    [id, phone, ERASED],
  );
  await tx.query(
    "update urgent_requests set name = null, phone = null, location = null, vehicle_text = null, description = $3, customer_id = null where customer_id = $1 or phone = $2",
    [id, phone, ERASED],
  );
  await tx.query("update outbound_messages set recipient = $2, body = $2 where recipient = $1", [phone, ERASED]);
  await tx.query("update notifications set body = $2 where position($1 in body) > 0", [phone, ERASED]);
  if (name) await tx.query("update notifications set body = $2 where position($1 in body) > 0", [name, ERASED]);
  for (const p of plates) await tx.query("update notifications set body = $2 where position($1 in body) > 0", [p, ERASED]);
}
