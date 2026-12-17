import { z } from "zod";
import { DateTime } from "luxon";
import type { Queryable } from "@/lib/db";

/** Opening hours, closures (holidays) and blocked periods – validated writes, tenant-scoped via RLS. */

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Orario non valido (HH:MM)");
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export const DayHoursSchema = z
  .object({
    weekday: z.number().int().min(1).max(7),
    open: z.boolean(),
    opens: Time.optional(),
    closes: Time.optional(),
    break_start: Time.optional(),
    break_end: Time.optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.open) return;
    if (!d.opens || !d.closes) return ctx.addIssue({ code: "custom", message: "Indica apertura e chiusura" });
    if (toMin(d.closes) <= toMin(d.opens)) ctx.addIssue({ code: "custom", message: "La chiusura deve essere dopo l'apertura" });
    if (!!d.break_start !== !!d.break_end) ctx.addIssue({ code: "custom", message: "Pausa: indica inizio e fine" });
    if (d.break_start && d.break_end) {
      const [o, c, bs, be] = [d.opens, d.closes, d.break_start, d.break_end].map(toMin);
      if (!(bs > o && be < c && be > bs)) ctx.addIssue({ code: "custom", message: "La pausa deve stare dentro l'orario di apertura" });
    }
  });
export type DayHours = z.infer<typeof DayHoursSchema>;

export async function saveOpeningHours(tx: Queryable, days: DayHours[]) {
  const parsed = z.array(DayHoursSchema).length(7).parse(days);
  await tx.query("delete from opening_hours");
  for (const d of parsed.filter((x) => x.open)) {
    await tx.query(
      `insert into opening_hours (tenant_id, weekday, opens, closes, break_start, break_end)
       values (app_current_tenant(), $1, $2, $3, $4, $5)`,
      [d.weekday, d.opens, d.closes, d.break_start ?? null, d.break_end ?? null],
    );
  }
}

export const ClosureSchema = z
  .object({
    starts_on: z.iso.date(),
    ends_on: z.iso.date(),
    reason: z.string().trim().max(120).optional(),
  })
  .refine((c) => c.ends_on >= c.starts_on, "La data di fine deve essere uguale o successiva all'inizio");

export async function addClosure(tx: Queryable, input: z.input<typeof ClosureSchema>) {
  const c = ClosureSchema.parse(input);
  const row = await tx.query<{ id: string }>(
    "insert into closures (tenant_id, starts_on, ends_on, reason) values (app_current_tenant(), $1, $2, $3) returning id",
    [c.starts_on, c.ends_on, c.reason || null],
  );
  return row[0].id;
}

export const BlockedSchema = z.object({
  date: z.iso.date(),
  from: Time,
  to: Time,
  reason: z.string().trim().max(120).optional(),
});

/** Blocked period on one local day (e.g. "Tuesday 14:00–16:00, mechanic at a course"). */
export async function addBlockedPeriod(tx: Queryable, tz: string, input: z.input<typeof BlockedSchema>) {
  const b = BlockedSchema.parse(input);
  const start = DateTime.fromISO(`${b.date}T${b.from}`, { zone: tz });
  const end = DateTime.fromISO(`${b.date}T${b.to}`, { zone: tz });
  if (end <= start) throw new z.ZodError([{ code: "custom", message: "L'ora di fine deve essere dopo l'inizio", path: ["to"], input: b.to }]);
  const row = await tx.query<{ id: string }>(
    "insert into blocked_periods (tenant_id, starts_at, ends_at, reason) values (app_current_tenant(), $1, $2, $3) returning id",
    [start.toUTC().toISO(), end.toUTC().toISO(), b.reason || null],
  );
  return row[0].id;
}

export async function deleteClosure(tx: Queryable, id: string) {
  await tx.query("delete from closures where id = $1", [z.uuid().parse(id)]);
}
export async function deleteBlockedPeriod(tx: Queryable, id: string) {
  await tx.query("delete from blocked_periods where id = $1", [z.uuid().parse(id)]);
}

export async function listSchedule(tx: Queryable) {
  const hours = await tx.query<{ weekday: number; opens: string; closes: string; break_start: string | null; break_end: string | null }>(
    "select weekday, to_char(opens,'HH24:MI') opens, to_char(closes,'HH24:MI') closes, to_char(break_start,'HH24:MI') break_start, to_char(break_end,'HH24:MI') break_end from opening_hours order by weekday",
  );
  const closures = await tx.query<{ id: string; starts_on: string; ends_on: string; reason: string | null }>(
    "select id, starts_on::text, ends_on::text, reason from closures where ends_on >= current_date - 1 order by starts_on",
  );
  const blocked = await tx.query<{ id: string; starts_at: string; ends_at: string; reason: string | null }>(
    `select id, to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') starts_at, to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') ends_at, reason from blocked_periods where ends_at >= now() order by starts_at`,
  );
  return { hours, closures, blocked };
}
