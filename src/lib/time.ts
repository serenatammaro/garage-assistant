import { DateTime } from "luxon";

/** All business-time computations go through luxon with an explicit IANA zone (DST-safe). */

export const DEFAULT_TZ = "Europe/Rome";

export function nowUtc(): DateTime {
  const fixed = process.env.GA_FIXED_NOW; // tests / deterministic demos
  return fixed ? DateTime.fromISO(fixed, { zone: "utc" }) : DateTime.utc();
}

export function localDate(isoDate: string, tz: string): DateTime {
  return DateTime.fromISO(isoDate, { zone: tz }).startOf("day");
}

/** Combine a local calendar date (yyyy-mm-dd) and a "HH:MM[:SS]" wall-clock time in tz. */
export function atLocal(day: DateTime, hhmm: string, tz: string): DateTime {
  const [h, m] = hhmm.split(":").map(Number);
  return DateTime.fromObject(
    { year: day.year, month: day.month, day: day.day, hour: h, minute: m },
    { zone: tz },
  );
}

export function fmtDateTimeIt(d: Date | string | DateTime, tz: string): string {
  const dt = toDT(d).setZone(tz).setLocale("it");
  return dt.toFormat("cccc d LLLL 'alle' HH:mm");
}

export function fmtDateIt(d: Date | string | DateTime, tz: string): string {
  return toDT(d).setZone(tz).setLocale("it").toFormat("cccc d LLLL");
}

export function fmtTime(d: Date | string | DateTime, tz: string): string {
  return toDT(d).setZone(tz).toFormat("HH:mm");
}

export function toDT(d: Date | string | DateTime): DateTime {
  if (DateTime.isDateTime(d)) return d;
  if (d instanceof Date) return DateTime.fromJSDate(d);
  return DateTime.fromISO(d);
}

export function isoDay(d: DateTime): string {
  return d.toISODate()!;
}
