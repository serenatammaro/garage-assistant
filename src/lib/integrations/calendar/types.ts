import type { Queryable } from "@/lib/db";

export interface BusyBlock {
  start: string; // ISO
  end: string;
  title?: string;
}

export interface CalendarEventInput {
  appointmentId: string;
  title: string;
  description: string;
  start: string;
  end: string;
  timezone: string;
  externalId?: string | null;
}

export class CalendarUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarUnavailableError";
  }
}

/**
 * External calendar provider. The internal `appointments` table is always the source of truth;
 * providers only (a) report external busy time and (b) mirror our appointments.
 * Future: CalDAV (iCloud), Microsoft Graph (Outlook) implement this same interface.
 */
export interface CalendarProvider {
  id: string;
  label: string;
  simulated: boolean;
  getBusy(tx: Queryable, fromIso: string, toIso: string): Promise<BusyBlock[]>;
  upsertEvent(tx: Queryable, ev: CalendarEventInput): Promise<{ externalId: string }>;
  deleteEvent(tx: Queryable, externalId: string): Promise<void>;
}
