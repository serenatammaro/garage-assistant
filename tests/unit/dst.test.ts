import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { computeSlots, type ServiceRow } from "@/lib/booking/availability";

const tz = "Europe/Rome";
const service: ServiceRow = {
  id: "svc", code: "olio", name: "Cambio olio", duration_minutes: 60, slot_interval_minutes: 60,
  auto_booking: true, requires_approval: false, max_per_day: null, resource_id: null, collection_note: null,
  requires_plate: false, dropoff_required: true, active: true, description: null, keywords: [], is_demo_value: true,
};
const hours = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opens: "08:00:00", closes: "12:00:00", break_start: null, break_end: null }));

function firstSlots(fromDay: string, days: number) {
  const slots = computeSlots({
    tz, service, hours, closures: [], blocked: [], externalBusy: [], existing: [], resourceQty: {},
    maxPerDay: 99, minLeadMinutes: 0, now: DateTime.fromISO("2026-01-01T00:00:00Z"), fromDay, days,
  });
  const byDay = new Map<string, string[]>();
  for (const s of slots) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s.start]);
  return byDay;
}

describe("Europe/Rome daylight saving time", () => {
  it("spring forward (29 Mar 2026): 08:00 local stays 08:00, UTC offset moves from +1 to +2", () => {
    const d = firstSlots("2026-03-28", 3);
    expect(DateTime.fromISO(d.get("2026-03-28")![0]).toUTC().toFormat("HH:mm")).toBe("07:00");
    expect(DateTime.fromISO(d.get("2026-03-29")![0]).toUTC().toFormat("HH:mm")).toBe("06:00");
    expect(DateTime.fromISO(d.get("2026-03-30")![0]).toUTC().toFormat("HH:mm")).toBe("06:00");
    for (const day of d.values()) {
      expect(day.map((s) => DateTime.fromISO(s, { zone: tz }).toFormat("HH:mm"))).toEqual(["08:00", "09:00", "10:00", "11:00"]);
    }
  });

  it("fall back (25 Oct 2026): same local slots, UTC offset moves from +2 to +1", () => {
    const d = firstSlots("2026-10-24", 3);
    expect(DateTime.fromISO(d.get("2026-10-24")![0]).toUTC().toFormat("HH:mm")).toBe("06:00");
    expect(DateTime.fromISO(d.get("2026-10-25")![0]).toUTC().toFormat("HH:mm")).toBe("07:00");
    for (const day of d.values()) expect(day).toHaveLength(4);
  });
});
