import { one, type Queryable } from "./db";
import { sendMessage } from "./integrations/messaging";
import { currentTenant, type NotificationChannel } from "./tenants";

export type NotificationKind = "urgent" | "summary" | "callback_reminder" | "booking" | "system";

interface NotifyInput {
  kind: NotificationKind;
  title: string;
  body: string;
  relatedType?: string;
  relatedId?: string;
}

export interface NotifyResult {
  delivered: boolean; // delivered on an external channel (preferred or fallback)
  channel: NotificationChannel | null;
  attempts: { channel: NotificationChannel; ok: boolean; error?: string }[];
}

async function record(
  tx: Queryable,
  n: NotifyInput,
  channel: NotificationChannel,
  status: "sent" | "failed" | "skipped",
  recipient: string | null,
  error?: string,
  fallbackOf?: string,
) {
  const row = await one<{ id: string }>(
    tx,
    `insert into notifications (tenant_id, kind, channel, recipient, title, body, status, error, fallback_of, related_type, related_id)
     values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [n.kind, channel, recipient, n.title, n.body, status, error ?? null, fallbackOf ?? null, n.relatedType ?? null, n.relatedId ?? null],
  );
  return row!.id;
}

/**
 * Notify the business owner. Always writes a dashboard notification, then tries the preferred
 * external channel and, if that fails, the configured fallback. Every attempt is recorded.
 */
export async function notifyOwner(tx: Queryable, n: NotifyInput): Promise<NotifyResult> {
  const t = await currentTenant(tx);
  const cfg = t.settings.notifications;
  await record(tx, n, "dashboard", "sent", null);
  const attempts: NotifyResult["attempts"] = [];
  const chain = [cfg.preferred_channel, cfg.fallback_channel].filter(
    (c, i, a): c is "whatsapp" | "sms" | "email" => c !== "dashboard" && a.indexOf(c) === i,
  );
  let previousId: string | undefined;
  for (const [i, channel] of chain.entries()) {
    const to = channel === "email" ? cfg.owner_email : cfg.owner_phone;
    if (!to) {
      previousId = await record(tx, n, channel, "skipped", null, "Destinatario non configurato", previousId);
      attempts.push({ channel, ok: false, error: "Destinatario non configurato" });
      continue;
    }
    const forceFail = i === 0 && t.settings.demo.fail_notifications;
    const res = await sendMessage(tx, t, channel, to, `${n.title}\n${n.body}`, { forceFail });
    previousId = await record(tx, n, channel, res.ok ? "sent" : "failed", to, res.error, previousId);
    attempts.push({ channel, ok: res.ok, error: res.error });
    if (res.ok) return { delivered: true, channel, attempts };
  }
  return { delivered: false, channel: null, attempts };
}

export async function unreadNotifications(tx: Queryable, limit = 20) {
  return tx.query<{ id: string; kind: string; title: string; body: string; created_at: Date; related_type: string | null; related_id: string | null }>(
    "select * from notifications where channel = 'dashboard' and read_at is null order by created_at desc limit $1",
    [limit],
  );
}
