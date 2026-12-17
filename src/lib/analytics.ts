import { DateTime } from "luxon";
import { one, type Queryable } from "./db";
import { currentTenant } from "./tenants";
import { nowUtc } from "./time";

export type Period = "day" | "week" | "month";

/**
 * Activity analytics. Values are MEASURED from recorded events unless labelled as estimates.
 * Conversation minutes are NOT presented as employee time saved.
 */
export async function getAnalytics(tx: Queryable, period: Period) {
  const t = await currentTenant(tx);
  const end = nowUtc().setZone(t.timezone);
  const start = period === "day" ? end.startOf("day") : period === "week" ? end.minus({ days: 6 }).startOf("day") : end.minus({ days: 29 }).startOf("day");
  const p = [start.toUTC().toISO()];
  const q = async (sql: string) => Number((await one<{ n: string | null }>(tx, sql, p))?.n ?? 0);

  const byChannel = await tx.query<{ channel: string; n: string }>(
    "select channel, count(*) as n from interactions where started_at >= $1 group by channel", p,
  );
  const byOutcome = await tx.query<{ outcome: string | null; n: string }>(
    "select outcome, count(*) as n from interactions where started_at >= $1 group by outcome", p,
  );
  const topServices = await tx.query<{ name: string; n: string }>(
    `select s.name, count(*) as n from appointments a join services s on s.id = a.service_id
     where a.created_at >= $1 and a.status <> 'cancelled' group by s.name order by n desc limit 5`, p,
  );
  const daily = await tx.query<{ day: string; n: string }>(
    `select to_char(started_at at time zone $2, 'YYYY-MM-DD') as day, count(*) as n from interactions
     where started_at >= $1 group by 1 order by 1`, [p[0], t.timezone],
  );
  const ch = Object.fromEntries(byChannel.map((r) => [r.channel, Number(r.n)]));
  const oc = Object.fromEntries(byOutcome.map((r) => [r.outcome ?? "open", Number(r.n)]));
  const total = Object.values(ch).reduce((a, b) => a + b, 0);
  const demoCount = await q("select count(*) as n from interactions where started_at >= $1 and is_demo");

  return {
    period,
    from: start.toISODate(),
    to: end.toISODate(),
    containsDemoData: demoCount > 0 || t.is_demo,
    measured: {
      totalInteractions: total,
      phone: ch.phone ?? 0,
      whatsapp: ch.whatsapp ?? 0,
      web: ch.web ?? 0,
      autoAppointments: await q("select count(*) as n from appointments where created_at >= $1 and source <> 'manual'"),
      manualAppointments: await q("select count(*) as n from appointments where created_at >= $1 and source = 'manual'"),
      callbacks: await q("select count(*) as n from callbacks where created_at >= $1"),
      urgent: await q("select count(*) as n from urgent_requests where created_at >= $1"),
      resolved: await q("select count(*) as n from interactions where started_at >= $1 and resolution_status = 'resolved'"),
      escalated: await q("select count(*) as n from interactions where started_at >= $1 and (escalated or callback_id is not null)"),
      failed: (oc.failed ?? 0) + (oc.incomplete ?? 0),
      avgDurationSeconds: await q("select round(avg(duration_seconds)) as n from interactions where started_at >= $1 and duration_seconds is not null"),
      totalConversationMinutes: Math.round((await q("select sum(duration_seconds) as n from interactions where started_at >= $1")) / 60),
      outcomes: oc,
      topServices: topServices.map((r) => ({ name: r.name, n: Number(r.n) })),
      daily: daily.map((r) => ({ day: r.day, n: Number(r.n) })),
    },
    estimated: {
      costEur: await q("select coalesce(sum(cost_estimate_eur),0) as n from usage_events where created_at >= $1"),
      aiRequests: await q("select coalesce(sum(quantity),0) as n from usage_events where created_at >= $1 and kind = 'ai_request'"),
      phoneMinutes: await q("select coalesce(sum(quantity),0) as n from usage_events where created_at >= $1 and kind = 'phone_minutes'"),
      messages: await q("select coalesce(sum(quantity),0) as n from usage_events where created_at >= $1 and kind in ('whatsapp_message','sms','email')"),
    },
  };
}
export { DateTime };
