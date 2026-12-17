import { describe, it, expect, beforeEach } from "vitest";
import { DateTime } from "luxon";
import { withTenant, withSystem } from "@/lib/db";
import { findAvailableSlots, getService } from "@/lib/booking/availability";
import { bookAppointment, cancelAppointment, rescheduleAppointment, BookingError, syncAppointmentToCalendar } from "@/lib/booking/appointments";
import { currentTenant, updateTenantSettings } from "@/lib/tenants";
import { freshDemo, serviceId } from "./helpers";

let tenantId: string;
const actor = { type: "ai" as const };
const customer = { name: "Mario Test", phone: "+39 333 123 4567" };

async function slots(code: string) {
  const sid = await serviceId(tenantId, code);
  return withTenant(tenantId, async (tx) => {
    const t = await currentTenant(tx);
    const s = (await getService(tx, sid))!;
    return { sid, res: await findAvailableSlots(tx, t, s) };
  });
}

describe("booking engine", () => {
  beforeEach(async () => {
    ({ tenantId } = await freshDemo());
  });

  it("offers slots only inside opening hours, never in the lunch break", async () => {
    const { res } = await slots("tagliando");
    expect(res.slots.length).toBeGreaterThan(0);
    for (const s of res.slots) {
      const dt = DateTime.fromISO(s.start).setZone("Europe/Rome");
      const mins = dt.hour * 60 + dt.minute;
      expect(mins >= 12 * 60 && mins < 14 * 60).toBe(false);
      expect(dt.weekday).toBeLessThanOrEqual(6);
      expect(mins).toBeGreaterThanOrEqual(8 * 60);
    }
  });

  it("books a confirmed appointment and is idempotent", async () => {
    const { sid, res } = await slots("tagliando");
    const input = { serviceId: sid, start: res.slots[0].start, customer, source: "phone" as const, idempotencyKey: "test-key-0001" };
    const a = await withTenant(tenantId, (tx) => bookAppointment(tx, input, actor));
    expect(a.created).toBe(true);
    expect(a.status).toBe("confirmed");
    const b = await withTenant(tenantId, (tx) => bookAppointment(tx, input, actor));
    expect(b.created).toBe(false);
    expect(b.appointment.id).toBe(a.appointment.id);
  });

  it("prevents double booking under simultaneous requests (resource = 1 lane)", async () => {
    const { sid, res } = await slots("revisione");
    const start = res.slots[0].start;
    const attempts = await Promise.allSettled(
      ["a", "b", "c"].map((k) =>
        withTenant(tenantId, (tx) =>
          bookAppointment(tx, { serviceId: sid, start, customer: { ...customer, phone: `+3933300000${k === "a" ? 11 : k === "b" ? 12 : 13}` }, source: "whatsapp", idempotencyKey: `concurrent-${k}-123` }, actor),
        ),
      ),
    );
    expect(attempts.filter((r) => r.status === "fulfilled").length).toBe(1);
    const rejected = attempts.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected.every((r) => r.reason instanceof BookingError && r.reason.code === "SLOT_UNAVAILABLE")).toBe(true);
  });

  it("service requiring approval is created as pending", async () => {
    const { sid, res } = await slots("diagnosi");
    const r = await withTenant(tenantId, (tx) =>
      bookAppointment(tx, { serviceId: sid, start: res.slots[0].start, customer, source: "web", idempotencyKey: "pending-key-1" }, actor),
    );
    expect(r.status).toBe("pending");
  });

  it("external calendar failure → booking becomes a pending request, never auto-confirmed", async () => {
    await withTenant(tenantId, (tx) => updateTenantSettings(tx, (s) => ({ ...s, demo: { ...s.demo, fail_calendar: true } })));
    const { sid, res } = await slots("olio");
    expect(res.externalVerified).toBe(false);
    const r = await withTenant(tenantId, (tx) =>
      bookAppointment(tx, { serviceId: sid, start: res.slots[0].start, customer, source: "phone", idempotencyKey: "calfail-key-1" }, actor),
    );
    expect(r.status).toBe("pending");
    expect(r.pendingReason).toMatch(/Calendario esterno/);
    expect(await syncAppointmentToCalendar(tenantId, r.appointment.id)).toBe("failed");
  });

  it("external busy block removes slots; sync mirrors the booking into the sandbox calendar", async () => {
    const { sid, res } = await slots("tagliando");
    const busy = await withSystem((tx) => tx.query<{ starts_at: Date; ends_at: Date }>("select starts_at, ends_at from calendar_sandbox_events where tenant_id = $1", [tenantId]));
    const [b] = busy;
    for (const s of res.slots) {
      const st = Date.parse(s.start), en = Date.parse(s.workEnd);
      expect(st < +new Date(b.ends_at) && +new Date(b.starts_at) < en).toBe(false);
    }
    const r = await withTenant(tenantId, (tx) => bookAppointment(tx, { serviceId: sid, start: res.slots[0].start, customer, source: "web", idempotencyKey: "sync-key-001" }, actor));
    expect(await syncAppointmentToCalendar(tenantId, r.appointment.id)).toBe("synced");
  });

  it("no availability when the daily limits are exhausted", async () => {
    await withSystem((tx) => tx.query("update tenants set max_appointments_per_day = 0 where id = $1", [tenantId]));
    const { res } = await slots("tagliando");
    expect(res.slots).toHaveLength(0);
  });

  it("manual appointment reduces availability for all channels", async () => {
    const { sid, res } = await slots("revisione");
    const target = res.slots[0].start;
    await withTenant(tenantId, (tx) =>
      bookAppointment(tx, { serviceId: sid, start: target, customer, source: "manual", idempotencyKey: "manual-key-1" }, { type: "user" }),
    );
    const after = await slots("revisione");
    expect(after.res.slots.find((s) => s.start === target)).toBeUndefined();
  });

  it("modify and cancel", async () => {
    const { sid, res } = await slots("olio");
    const r = await withTenant(tenantId, (tx) => bookAppointment(tx, { serviceId: sid, start: res.slots[0].start, customer, source: "web", idempotencyKey: "mod-key-001" }, actor));
    const moved = await withTenant(tenantId, (tx) => rescheduleAppointment(tx, r.appointment.id, res.slots[3].start, actor));
    expect(new Date(moved!.starts_at).toISOString()).toBe(new Date(res.slots[3].start).toISOString());
    const c = await withTenant(tenantId, (tx) => cancelAppointment(tx, r.appointment.id, actor, "test"));
    expect(c!.status).toBe("cancelled");
  });

  it("rejects invalid customer data", async () => {
    const { sid, res } = await slots("olio");
    await expect(
      withTenant(tenantId, (tx) => bookAppointment(tx, { serviceId: sid, start: res.slots[0].start, customer: { name: "X", phone: "abc" }, source: "web", idempotencyKey: "bad-key-001" }, actor)),
    ).rejects.toThrow();
  });
});
