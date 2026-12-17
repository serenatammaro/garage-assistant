import { DateTime } from "luxon";
import type { Queryable } from "@/lib/db";
import { getCalendarProvider, type BusyBlock } from "@/lib/integrations/calendar";
import { getOpeningHours, type OpeningHours, type Tenant } from "@/lib/tenants";
import { atLocal, isoDay, nowUtc } from "@/lib/time";

/**
 * Simple daily-capacity availability engine (deliberately not an advanced scheduler).
 *
 * A slot is a vehicle DROP-OFF time. From it we derive the estimated labour window
 * (duration in working minutes, skipping the lunch break) which occupies a workshop resource.
 * Constraints:
 *  - opening hours, lunch break, closures (holidays), blocked periods
 *  - minimum lead time and booking horizon
 *  - tenant daily appointment limit, per-service daily limit
 *  - resource concurrency (e.g. 2 lifts, 1 inspection lane)
 *  - external calendar busy blocks (when an external calendar is configured)
 * Collection time is only ever "indicative" text, never computed as a promise.
 */

export interface ServiceRow {
  id: string;
  code: string;
  name: string;
  duration_minutes: number;
  slot_interval_minutes: number;
  auto_booking: boolean;
  requires_approval: boolean;
  max_per_day: number | null;
  resource_id: string | null;
  collection_note: string | null;
  requires_plate: boolean;
  dropoff_required: boolean;
  active: boolean;
  description: string | null;
  keywords: string[];
  is_demo_value: boolean;
}

export interface ExistingAppt {
  id: string;
  service_id: string;
  resource_id: string | null;
  starts_at: string;
  work_ends_at: string;
}

export interface Slot {
  start: string; // ISO UTC
  workEnd: string;
  day: string; // local yyyy-mm-dd
}

export interface SlotInput {
  tz: string;
  service: ServiceRow;
  hours: OpeningHours[];
  closures: { starts_on: string; ends_on: string }[];
  blocked: BusyBlock[];
  externalBusy: BusyBlock[];
  existing: ExistingAppt[];
  resourceQty: Record<string, number>;
  maxPerDay: number;
  minLeadMinutes: number;
  now: DateTime;
  fromDay: string;
  days: number;
  excludeAppointmentId?: string;
}

/** Add working minutes to a start time, jumping over the lunch break. Returns null if it doesn't fit the day. */
export function addWorkingMinutes(start: DateTime, minutes: number, h: OpeningHours, tz: string): DateTime | null {
  const day = start.setZone(tz).startOf("day");
  const closes = atLocal(day, h.closes, tz);
  let end = start.plus({ minutes });
  if (h.break_start && h.break_end) {
    const bs = atLocal(day, h.break_start, tz);
    const be = atLocal(day, h.break_end, tz);
    if (start < bs && end > bs) end = end.plus(be.diff(bs));
  }
  return end <= closes ? end : null;
}

const overlaps = (aS: number, aE: number, bS: number, bE: number) => aS < bE && bS < aE;

export function computeSlots(inp: SlotInput): Slot[] {
  const { tz, service } = inp;
  const out: Slot[] = [];
  const earliest = inp.now.plus({ minutes: inp.minLeadMinutes });
  const existing = inp.existing.filter((a) => a.id !== inp.excludeAppointmentId);
  const busy = [...inp.blocked, ...inp.externalBusy].map((b) => [Date.parse(b.start), Date.parse(b.end)] as const);

  for (let i = 0; i < inp.days; i++) {
    const day = DateTime.fromISO(inp.fromDay, { zone: tz }).startOf("day").plus({ days: i });
    const dayStr = isoDay(day);
    if (inp.closures.some((c) => dayStr >= String(c.starts_on).slice(0, 10) && dayStr <= String(c.ends_on).slice(0, 10))) continue;
    const h = inp.hours.find((x) => x.weekday === day.weekday);
    if (!h) continue;

    const dayStart = day.toMillis();
    const dayEnd = day.plus({ days: 1 }).toMillis();
    const sameDay = existing.filter((a) => {
      const s = Date.parse(a.starts_at);
      return s >= dayStart && s < dayEnd;
    });
    if (sameDay.length >= inp.maxPerDay) continue;
    if (service.max_per_day != null && sameDay.filter((a) => a.service_id === service.id).length >= service.max_per_day) continue;

    const opens = atLocal(day, h.opens, tz);
    const closes = atLocal(day, h.closes, tz);
    const bs = h.break_start ? atLocal(day, h.break_start, tz) : null;
    const be = h.break_end ? atLocal(day, h.break_end, tz) : null;

    for (let t = opens; t < closes; t = t.plus({ minutes: service.slot_interval_minutes })) {
      if (bs && be && t >= bs && t < be) continue;
      if (t < earliest) continue;
      const workEnd = addWorkingMinutes(t, service.duration_minutes, h, tz);
      if (!workEnd) continue;
      const s = t.toMillis();
      const e = workEnd.toMillis();
      if (busy.some(([bS, bE]) => overlaps(s, e, bS, bE))) continue;
      if (service.resource_id) {
        const qty = inp.resourceQty[service.resource_id] ?? 1;
        const concurrent = existing.filter(
          (a) => a.resource_id === service.resource_id && overlaps(s, e, Date.parse(a.starts_at), Date.parse(a.work_ends_at)),
        ).length;
        if (concurrent >= qty) continue;
      }
      out.push({ start: t.toUTC().toISO()!, workEnd: workEnd.toUTC().toISO()!, day: dayStr });
    }
  }
  return out;
}

export async function getService(tx: Queryable, serviceId: string) {
  const [s] = await tx.query<ServiceRow>("select * from services where id = $1", [serviceId]);
  return s ?? null;
}

export async function listServices(tx: Queryable, activeOnly = true) {
  return tx.query<ServiceRow>(
    `select * from services ${activeOnly ? "where active" : ""} order by sort, name`,
  );
}

export interface AvailabilityResult {
  slots: Slot[];
  /** true when an external calendar is configured and was checked successfully, or none is configured */
  externalVerified: boolean;
  externalError?: string;
  externalProvider?: string;
}

export async function findAvailableSlots(
  tx: Queryable,
  tenant: Tenant,
  service: ServiceRow,
  opts: { fromDay?: string; days?: number; excludeAppointmentId?: string } = {},
): Promise<AvailabilityResult> {
  const tz = tenant.timezone;
  const now = nowUtc();
  const fromDay = opts.fromDay ?? isoDay(now.setZone(tz));
  const days = Math.min(opts.days ?? tenant.booking_horizon_days, 60);
  const from = DateTime.fromISO(fromDay, { zone: tz }).startOf("day");
  const to = from.plus({ days });
  const fromIso = from.toUTC().toISO()!;
  const toIso = to.toUTC().toISO()!;

  const [hours, closures, blocked, existing, resources] = await Promise.all([
    getOpeningHours(tx),
    tx.query<{ starts_on: string; ends_on: string }>(
      "select starts_on::text, ends_on::text from closures where ends_on >= $1::date and starts_on <= $2::date",
      [fromDay, isoDay(to)],
    ),
    tx.query<{ starts_at: Date; ends_at: Date }>(
      "select starts_at, ends_at from blocked_periods where starts_at < $2 and ends_at > $1",
      [fromIso, toIso],
    ),
    tx.query<ExistingAppt>(
      `select a.id, a.service_id, s.resource_id, a.starts_at, a.work_ends_at
       from appointments a join services s on s.id = a.service_id
       where a.status in ('pending','confirmed') and a.starts_at >= $1 and a.starts_at < $2`,
      [fromIso, toIso],
    ),
    tx.query<{ id: string; quantity: number }>("select id, quantity from resources"),
  ]);

  let externalBusy: BusyBlock[] = [];
  let externalVerified = true;
  let externalError: string | undefined;
  const provider = await getCalendarProvider(tx, tenant);
  if (provider && tenant.settings.external_calendar_blocks) {
    try {
      externalBusy = await provider.getBusy(tx, fromIso, toIso);
    } catch (e) {
      externalVerified = false;
      externalError = (e as Error).message;
    }
  }

  const slots = computeSlots({
    tz,
    service,
    hours,
    closures,
    blocked: blocked.map((b) => ({ start: new Date(b.starts_at).toISOString(), end: new Date(b.ends_at).toISOString() })),
    externalBusy,
    existing: existing.map((a) => ({
      ...a,
      starts_at: new Date(a.starts_at).toISOString(),
      work_ends_at: new Date(a.work_ends_at).toISOString(),
    })),
    resourceQty: Object.fromEntries(resources.map((r) => [r.id, r.quantity])),
    maxPerDay: tenant.max_appointments_per_day,
    minLeadMinutes: tenant.min_lead_minutes,
    now,
    fromDay,
    days,
    excludeAppointmentId: opts.excludeAppointmentId,
  });
  return { slots, externalVerified, externalError, externalProvider: provider?.id };
}

/** Pick a spread of slots to offer a customer (max one per half-day, earliest first). */
export function pickOffer(slots: Slot[], tz: string, n = 3): Slot[] {
  const seen = new Set<string>();
  const picked: Slot[] = [];
  for (const s of slots) {
    const dt = DateTime.fromISO(s.start).setZone(tz);
    const key = `${s.day}-${dt.hour < 13 ? "am" : "pm"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(s);
    if (picked.length >= n) break;
  }
  return picked;
}
