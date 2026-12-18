import { purgeOldUnrecognized } from "@/lib/unrecognized";
import { DateTime } from "luxon";
import { withSystem, withTenant, type Queryable } from "./db";
import { reconcileCalendar } from "./booking/appointments";
import { notifyOwner, retryFailedNotifications } from "./notifications";
import { currentTenant } from "./tenants";
import { fmtTime, nowUtc } from "./time";

/**
 * Server-side scheduled jobs. Triggered by /api/cron/tick (Vercel Cron, an external scheduler,
 * or the in-process scheduler started in instrumentation.ts for local/self-hosted use).
 * Each job run is recorded in scheduled_job_runs so a tick can be repeated safely (idempotent).
 */

async function claimRun(tx: Queryable, job: string, key: string) {
  const r = await tx.query(
    "insert into scheduled_job_runs (tenant_id, job, run_key) values (app_current_tenant(), $1, $2) on conflict do nothing returning job",
    [job, key],
  );
  return r.length > 0;
}

export async function runCallbackSummary(tenantId: string, now = nowUtc()) {
  return withTenant(tenantId, async (tx) => {
    const t = await currentTenant(tx);
    const local = now.setZone(t.timezone);
    const sent: string[] = [];
    for (const hhmm of t.settings.notifications.summary_times) {
      const [h, m] = hhmm.split(":").map(Number);
      const due = local.set({ hour: h, minute: m, second: 0, millisecond: 0 });
      if (local < due || local > due.plus({ hours: 6 })) continue;
      if (!(await claimRun(tx, "callback_summary", `${local.toISODate()}-${hhmm}`))) continue;
      const cbs = await tx.query<{ id: string; name: string | null; phone: string; reason: string; created_at: Date; priority: string }>(
        `select id, name, phone, reason, created_at, priority from callbacks
         where included_in_summary_at is null and status in ('new','pending') and priority <> 'urgent' order by created_at`,
      );
      if (!cbs.length) continue;
      const lines = cbs.map((c) => `• ${fmtTime(c.created_at, t.timezone)} ${c.name ?? "Cliente"} ${c.phone}: ${c.reason}`);
      await notifyOwner(tx, {
        kind: "summary",
        title: `Riepilogo richiamate (${cbs.length}) – ore ${hhmm}`,
        body: lines.join("\n"),
      });
      await tx.query("update callbacks set included_in_summary_at = now() where id = any($1)", [cbs.map((c) => c.id)]);
      sent.push(hhmm);
    }
    return sent;
  });
}

export async function runCallbackReminders(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const due = await tx.query<{ id: string; name: string | null; phone: string; reason: string }>(
      `select id, name, phone, reason from callbacks
       where remind_at <= now() and reminded_at is null and status in ('new','pending') limit 20`,
    );
    for (const c of due) {
      await notifyOwner(tx, {
        kind: "callback_reminder",
        title: `Promemoria: richiamare ${c.name ?? c.phone}`,
        body: `${c.phone} – ${c.reason}`,
        relatedType: "callback",
        relatedId: c.id,
      });
      await tx.query("update callbacks set reminded_at = now() where id = $1", [c.id]);
    }
    return due.length;
  });
}

export async function runRetention(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const t = await currentTenant(tx);
    const days = String(t.settings.privacy.retention_days);
    const a = await tx.query("delete from interaction_messages where created_at < now() - ($1 || ' days')::interval returning id", [days]);
    const b = await tx.query(
      "update outbound_messages set body = '[rimosso per policy di conservazione]' where created_at < now() - ($1 || ' days')::interval and body not like '[rimosso%' returning id",
      [days],
    );
    return { transcriptsDeleted: a.length, messagesRedacted: b.length };
  });
}

export async function runTenantJobs(id: string, now = nowUtc()) {
  try {
    return {
      summaries: await runCallbackSummary(id, now),
      reminders: await runCallbackReminders(id),
      retention: await runRetention(id),
      calendar: await reconcileCalendar(id),
      notifications: await withTenant(id, (tx) => retryFailedNotifications(tx)),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function runAllJobs(now = nowUtc()) {
  const tenants = await withSystem((tx) => tx.query<{ id: string }>("select id from tenants"));
  const report: Record<string, unknown> = {};
  for (const { id } of tenants) report[id] = await runTenantJobs(id, now);
  await withSystem((tx) => tx.query("delete from rate_limits where window_start < now() - interval '1 day'"));
  await purgeOldUnrecognized();
  return { ranAt: now.toISO(), tenants: report };
}

export { DateTime };
