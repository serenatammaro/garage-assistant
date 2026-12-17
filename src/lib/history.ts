import { one, type Queryable } from "./db";
import { currentTenant } from "./tenants";

/**
 * Interaction history (communication history) + audit log.
 * Communication history is NOT vehicle repair history: nothing here records which
 * mechanical work was performed.
 */

export type Channel = "phone" | "whatsapp" | "web" | "manual" | "system";
export type Outcome =
  | "booked"
  | "pending_booking"
  | "callback"
  | "urgent"
  | "info"
  | "cancelled"
  | "modified"
  | "failed"
  | "incomplete"
  | "handover";

export interface Actor {
  type: "user" | "ai" | "system" | "customer";
  id?: string;
}

export async function audit(
  tx: Queryable,
  actor: Actor,
  action: string,
  entity: string | null,
  entityId: string | null,
  detail: Record<string, unknown> = {},
) {
  await tx.query(
    `insert into audit_log (tenant_id, actor_type, actor_id, action, entity, entity_id, detail)
     values (app_current_tenant(), $1, $2, $3, $4, $5, $6)`,
    [actor.type, actor.id ?? null, action, entity, entityId, JSON.stringify(detail)],
  );
}

export interface Interaction {
  id: string;
  channel: Channel;
  customer_id: string | null;
  external_ref: string | null;
  caller_number: string | null;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  category: string | null;
  summary: string | null;
  outcome: Outcome | null;
  escalated: boolean;
  resolution_status: "open" | "resolved";
  appointment_id: string | null;
  callback_id: string | null;
  urgent_id: string | null;
  state: Record<string, unknown>;
  agent: string | null;
  is_demo: boolean;
}

export async function startInteraction(
  tx: Queryable,
  input: { channel: Channel; externalRef?: string | null; callerNumber?: string | null; isDemo?: boolean },
): Promise<Interaction> {
  if (input.externalRef) {
    const existing = await one<Interaction>(
      tx,
      "select * from interactions where channel = $1 and external_ref = $2",
      [input.channel, input.externalRef],
    );
    if (existing) return existing;
  }
  const row = await one<Interaction>(
    tx,
    `insert into interactions (tenant_id, channel, external_ref, caller_number, is_demo)
     values (app_current_tenant(), $1, $2, $3, $4) returning *`,
    [input.channel, input.externalRef ?? null, input.callerNumber ?? null, input.isDemo ?? false],
  );
  await addEvent(tx, row!.id, "interaction.started", { channel: input.channel, caller_id_present: !!input.callerNumber });
  return row!;
}

export async function getInteraction(tx: Queryable, id: string) {
  return one<Interaction>(tx, "select * from interactions where id = $1", [id]);
}

/** Open (not ended) conversation for a channel + external thread (e.g. WhatsApp sender). */
export async function findOpenInteraction(tx: Queryable, channel: Channel, threadKey: string, maxAgeHours = 24) {
  return one<Interaction>(
    tx,
    `select * from interactions where channel = $1 and state->>'thread' = $2 and ended_at is null
       and started_at > now() - ($3 || ' hours')::interval
     order by started_at desc limit 1`,
    [channel, threadKey, String(maxAgeHours)],
  );
}

export async function addEvent(tx: Queryable, interactionId: string, type: string, detail: Record<string, unknown> = {}) {
  await tx.query(
    `insert into interaction_events (tenant_id, interaction_id, type, detail) values (app_current_tenant(), $1, $2, $3)`,
    [interactionId, type, JSON.stringify(detail)],
  );
}

export async function addMessage(tx: Queryable, interactionId: string, role: "customer" | "assistant" | "staff", content: string) {
  const t = await currentTenant(tx);
  if (!t.settings.privacy.store_transcripts) return;
  await tx.query(
    `insert into interaction_messages (tenant_id, interaction_id, role, content) values (app_current_tenant(), $1, $2, $3)`,
    [interactionId, role, content.slice(0, 4000)],
  );
}

export async function updateInteraction(
  tx: Queryable,
  id: string,
  patch: Partial<Pick<Interaction, "customer_id" | "category" | "summary" | "outcome" | "escalated" | "resolution_status" | "appointment_id" | "callback_id" | "urgent_id" | "state" | "agent">>,
) {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 2}`);
  const vals = keys.map((k) => (k === "state" ? JSON.stringify(patch[k]) : patch[k]));
  await tx.query(`update interactions set ${sets.join(", ")} where id = $1`, [id, ...vals]);
}

export async function endInteraction(tx: Queryable, id: string, fallbackOutcome: Outcome = "incomplete") {
  const it = await getInteraction(tx, id);
  if (!it || it.ended_at) return it;
  await tx.query(
    `update interactions set ended_at = now(),
       duration_seconds = greatest(0, extract(epoch from now() - started_at))::int,
       outcome = coalesce(outcome, $2)
     where id = $1`,
    [id, fallbackOutcome],
  );
  await addEvent(tx, id, "interaction.ended", { outcome: it.outcome ?? fallbackOutcome });
  return getInteraction(tx, id);
}

export interface HistoryFilter {
  from?: string;
  to?: string;
  channel?: string;
  outcome?: string;
  resolution?: string;
  q?: string;
  priority?: string;
  category?: string;
  limit?: number;
}

export async function searchInteractions(tx: Queryable, f: HistoryFilter) {
  const where: string[] = ["true"];
  const p: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    p.push(v);
    where.push(sql.replace("?", `$${p.length}`));
  };
  if (f.from) add("i.started_at >= ?::date", f.from);
  if (f.to) add("i.started_at < (?::date + 1)", f.to);
  if (f.channel) add("i.channel = ?", f.channel);
  if (f.outcome) add("i.outcome = ?", f.outcome);
  if (f.resolution) add("i.resolution_status = ?", f.resolution);
  if (f.category) add("i.category = ?", f.category);
  if (f.priority === "urgent") where.push("i.urgent_id is not null");
  if (f.q) {
    p.push(`%${f.q.toLowerCase()}%`);
    const n = `$${p.length}`;
    where.push(`(lower(coalesce(i.summary,'')) like ${n} or lower(coalesce(c.name,'')) like ${n}
      or coalesce(i.caller_number,'') like ${n} or coalesce(c.phone,'') like ${n}
      or exists (select 1 from vehicles v where v.customer_id = c.id and lower(coalesce(v.plate,'') || ' ' || coalesce(v.make,'') || ' ' || coalesce(v.model,'')) like ${n}))`);
  }
  p.push(f.limit ?? 100);
  return tx.query<Interaction & { customer_name: string | null }>(
    `select i.*, c.name as customer_name from interactions i left join customers c on c.id = i.customer_id
     where ${where.join(" and ")} order by i.started_at desc limit $${p.length}`,
    p,
  );
}
