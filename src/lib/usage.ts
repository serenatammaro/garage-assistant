import { DateTime } from "luxon";
import { one, type Queryable } from "./db";
import { currentTenant } from "./tenants";

/**
 * Usage tracking and spending limits. Unit costs are ESTIMATES (configurable via env),
 * used only to show indicative spend and stop paid usage at the configured limit.
 */
export const UNIT_COST_EUR: Record<string, number> = {
  ai_request: 0,
  ai_input_tokens: Number(process.env.COST_AI_INPUT_PER_MTOK_EUR ?? 3.7) / 1_000_000,
  ai_output_tokens: Number(process.env.COST_AI_OUTPUT_PER_MTOK_EUR ?? 18.5) / 1_000_000,
  phone_minutes: Number(process.env.COST_PHONE_MINUTE_EUR ?? 0.12),
  whatsapp_message: Number(process.env.COST_WHATSAPP_MESSAGE_EUR ?? 0),
  sms: Number(process.env.COST_SMS_EUR ?? 0.08),
  email: 0,
};

export type UsageKind = "ai_request" | "ai_input_tokens" | "ai_output_tokens" | "phone_minutes" | "whatsapp_message" | "sms" | "email";

export async function recordUsage(tx: Queryable, kind: UsageKind, quantity: number, provider?: string) {
  const simulated = provider?.startsWith("mock") || provider === "rules" || provider === "simulated";
  const cost = simulated ? 0 : quantity * (UNIT_COST_EUR[kind] ?? 0);
  await tx.query(
    "insert into usage_events (tenant_id, kind, quantity, cost_estimate_eur, provider) values (app_current_tenant(), $1, $2, $3, $4)",
    [kind, quantity, cost, provider ?? null],
  );
}

export async function monthSpendEur(tx: Queryable): Promise<number> {
  const t = await currentTenant(tx);
  const start = DateTime.now().setZone(t.timezone).startOf("month").toUTC().toISO();
  const r = await one<{ s: string | null }>(tx, "select sum(cost_estimate_eur) as s from usage_events where created_at >= $1", [start]);
  return Number(r?.s ?? 0);
}

/** True when paid AI usage must stop (monthly budget or daily request cap reached). */
export async function aiBudgetExceeded(tx: Queryable): Promise<boolean> {
  const t = await currentTenant(tx);
  const spend = await monthSpendEur(tx);
  if (spend >= t.settings.usage_limits.monthly_budget_eur) return true;
  const r = await one<{ n: string }>(
    tx,
    "select count(*) as n from usage_events where kind = 'ai_request' and provider <> 'rules' and created_at > now() - interval '1 day'",
  );
  return Number(r?.n ?? 0) >= t.settings.usage_limits.ai_requests_per_day;
}

/** Tell the owner once per day that paid AI was paused because a spending limit was reached. */
export async function alertLimitReachedOnce(tx: Queryable) {
  const seen = await one<{ n: string }>(
    tx,
    "select count(*) as n from notifications where kind = 'system' and channel = 'dashboard' and title = $1 and created_at > now() - interval '1 day'",
    [LIMIT_ALERT_TITLE],
  );
  if (Number(seen?.n ?? 0) > 0) return false;
  const { notifyOwner } = await import("./notifications");
  await notifyOwner(tx, {
    kind: "system",
    title: LIMIT_ALERT_TITLE,
    body: "Raggiunto il limite di spesa o di richieste IA. L'assistente continua a rispondere in modalità base (gratuita). Puoi cambiare i limiti in Impostazioni.",
  });
  return true;
}
export const LIMIT_ALERT_TITLE = "Limite di spesa IA raggiunto";
