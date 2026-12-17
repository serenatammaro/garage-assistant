import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { withSystem, withTenant, one } from "@/lib/db";
import { updateTenantSettings } from "@/lib/tenants";
import { notifyOwner, retryFailedNotifications } from "@/lib/notifications";
import { rateLimit } from "@/lib/ratelimit";
import { LIMIT_ALERT_TITLE } from "@/lib/usage";
import { startConversation, handleCustomerMessage } from "@/lib/ai/receptionist";
import { freshDemo } from "./helpers";

let tenantId: string;

describe("phase 4: outbox, shared rate limit, spending alert", () => {
  beforeEach(async () => {
    ({ tenantId } = await freshDemo());
  });
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("an undelivered owner notification is queued and retried until it is sent", async () => {
    await withTenant(tenantId, (tx) =>
      updateTenantSettings(tx, (s) => ({ ...s, notifications: { ...s.notifications, preferred_channel: "whatsapp", fallback_channel: "dashboard" }, demo: { ...s.demo, fail_notifications: true } })),
    );
    const r = await withTenant(tenantId, (tx) => notifyOwner(tx, { kind: "urgent", title: "Test", body: "Auto ferma" }));
    expect(r.delivered).toBe(false);
    const queued = await withTenant(tenantId, (tx) => one<{ id: string; next_attempt_at: Date | null; attempts: number }>(tx, "select id, next_attempt_at, attempts from notifications where channel = 'whatsapp' and title = 'Test'"));
    expect(queued!.next_attempt_at).not.toBeNull();
    expect(queued!.attempts).toBe(1);

    // not due yet → nothing happens
    expect((await withTenant(tenantId, (tx) => retryFailedNotifications(tx))).retried).toBe(0);

    // provider back up, retry due
    await withTenant(tenantId, async (tx) => {
      await updateTenantSettings(tx, (s) => ({ ...s, demo: { ...s.demo, fail_notifications: false } }));
      await tx.query("update notifications set next_attempt_at = now() - interval '1 minute' where id = $1", [queued!.id]);
    });
    expect(await withTenant(tenantId, (tx) => retryFailedNotifications(tx))).toEqual({ retried: 1, sent: 1 });
    const after = await withTenant(tenantId, (tx) => one<{ status: string; attempts: number; next_attempt_at: Date | null }>(tx, "select status, attempts, next_attempt_at from notifications where id = $1", [queued!.id]));
    expect(after).toMatchObject({ status: "sent", attempts: 2, next_attempt_at: null });
  });

  it("retries stop after the maximum number of attempts", async () => {
    await withTenant(tenantId, (tx) =>
      updateTenantSettings(tx, (s) => ({ ...s, notifications: { ...s.notifications, preferred_channel: "whatsapp", fallback_channel: "dashboard" }, demo: { ...s.demo, fail_notifications: true } })),
    );
    await withTenant(tenantId, (tx) => notifyOwner(tx, { kind: "urgent", title: "Test2", body: "x" }));
    for (let i = 0; i < 6; i++) {
      await withTenant(tenantId, (tx) => tx.query("update notifications set next_attempt_at = now() - interval '1 minute' where title = 'Test2' and next_attempt_at is not null"));
      await withTenant(tenantId, (tx) => retryFailedNotifications(tx));
    }
    const n = await withTenant(tenantId, (tx) => one<{ attempts: number; next_attempt_at: Date | null; status: string }>(tx, "select attempts, next_attempt_at, status from notifications where title = 'Test2' and channel = 'whatsapp'"));
    expect(n).toMatchObject({ attempts: 4, next_attempt_at: null, status: "failed" });
  });

  it("rate limit is shared through the database and resets after the window", async () => {
    const key = "test:" + Math.random();
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await rateLimit(key, 3, 60_000)).ok);
    expect(results).toEqual([true, true, true, false]);
    await withSystem((tx) => tx.query("update rate_limits set window_start = now() - interval '2 minutes' where key = $1", [key]));
    expect((await rateLimit(key, 3, 60_000)).ok).toBe(true);
  });

  it("when the AI spending limit is reached the owner is told once and the assistant keeps working", async () => {
    process.env.ANTHROPIC_API_KEY = "test-not-used";
    await withTenant(tenantId, async (tx) => {
      await tx.query("update integration_configs set provider = 'anthropic', enabled = true where kind = 'ai'");
      await updateTenantSettings(tx, (s) => ({ ...s, usage_limits: { ...s.usage_limits, monthly_budget_eur: 0 } }));
    });
    for (let i = 0; i < 2; i++) {
      const c = await startConversation({ tenantId, channel: "web" });
      const r = await handleCustomerMessage({ tenantId, interactionId: c.interactionId, text: "A che ora aprite?" });
      expect(r.reply).toMatch(/\d{1,2}[:.]\d{2}/);
    }
    const alerts = await withTenant(tenantId, (tx) => tx.query("select 1 from notifications where channel = 'dashboard' and title = $1", [LIMIT_ALERT_TITLE]));
    expect(alerts).toHaveLength(1);
  });
});
