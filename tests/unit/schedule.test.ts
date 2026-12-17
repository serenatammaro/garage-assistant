import { describe, it, expect, beforeEach } from "vitest";
import { DateTime } from "luxon";
import { withTenant } from "@/lib/db";
import { findAvailableSlots, getService } from "@/lib/booking/availability";
import { currentTenant } from "@/lib/tenants";
import { addBlockedPeriod, addClosure, deleteClosure, listSchedule, saveOpeningHours, type DayHours } from "@/lib/schedule";
import { freshDemo, serviceId } from "./helpers";

let tenantId: string;
let otherTenantId: string;

async function slotDays(code = "olio") {
  const sid = await serviceId(tenantId, code);
  return withTenant(tenantId, async (tx) => {
    const t = await currentTenant(tx);
    const r = await findAvailableSlots(tx, t, (await getService(tx, sid))!);
    return r.slots;
  });
}

const week = (over: Partial<Record<number, Partial<DayHours>>> = {}): DayHours[] =>
  [1, 2, 3, 4, 5, 6, 7].map((d) => ({ weekday: d, open: d <= 5, opens: "08:00", closes: "18:00", break_start: "12:00", break_end: "14:00", ...over[d] }));

describe("opening hours, closures and blocked periods", () => {
  beforeEach(async () => {
    ({ tenantId, otherTenantId } = await freshDemo());
  });

  it("saves the weekly schedule and the engine follows it (Saturday closed)", async () => {
    await withTenant(tenantId, (tx) => saveOpeningHours(tx, week()));
    const slots = await slotDays();
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => DateTime.fromISO(s.start).setZone("Europe/Rome").weekday <= 5)).toBe(true);
  });

  it("rejects a lunch break outside opening hours and keeps the old schedule", async () => {
    await expect(withTenant(tenantId, (tx) => saveOpeningHours(tx, week({ 1: { break_start: "19:00", break_end: "20:00" } })))).rejects.toThrow();
    const { hours } = await withTenant(tenantId, (tx) => listSchedule(tx));
    expect(hours.find((h) => h.weekday === 6)).toBeTruthy(); // seeded Saturday still there: transaction rolled back
  });

  it("a closure removes every slot on those days; deleting it restores them", async () => {
    const before = await slotDays();
    const day = before[0].day;
    const id = await withTenant(tenantId, (tx) => addClosure(tx, { starts_on: day, ends_on: day, reason: "Test" }));
    expect((await slotDays()).some((s) => s.day === day)).toBe(false);
    await withTenant(tenantId, (tx) => deleteClosure(tx, id));
    expect((await slotDays()).some((s) => s.day === day)).toBe(true);
  });

  it("a blocked period removes only the overlapping slots", async () => {
    const before = await slotDays();
    const first = before[0];
    const local = DateTime.fromISO(first.start).setZone("Europe/Rome");
    await withTenant(tenantId, (tx) =>
      addBlockedPeriod(tx, "Europe/Rome", { date: first.day, from: local.toFormat("HH:mm"), to: local.plus({ hours: 1 }).toFormat("HH:mm") }),
    );
    const after = await slotDays();
    expect(after.some((s) => s.start === first.start)).toBe(false);
    expect(after.some((s) => s.day === first.day)).toBe(true);
  });

  it("rejects an end time before the start time", async () => {
    await expect(withTenant(tenantId, (tx) => addBlockedPeriod(tx, "Europe/Rome", { date: "2027-02-02", from: "15:00", to: "14:00" }))).rejects.toThrow();
  });

  it("cannot delete another workshop's closure", async () => {
    const id = await withTenant(otherTenantId, (tx) => addClosure(tx, { starts_on: "2027-02-02", ends_on: "2027-02-02" }));
    await withTenant(tenantId, (tx) => deleteClosure(tx, id));
    const { closures } = await withTenant(otherTenantId, (tx) => listSchedule(tx));
    expect(closures.some((c) => c.id === id)).toBe(true);
  });
});
