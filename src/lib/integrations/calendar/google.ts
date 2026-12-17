import type { Queryable } from "@/lib/db";
import { CalendarUnavailableError, type CalendarEventInput, type CalendarProvider } from "./types";

/**
 * Google Calendar adapter (REST v3 via fetch, OAuth2 refresh-token flow).
 * STATUS: implemented and unit-tested against a mocked fetch only. NOT yet verified against
 * a real Google account — requires GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET and a per-tenant
 * refresh token (see INTEGRATIONS.md).
 */
export interface GoogleCalendarConfig {
  calendarId: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

type FetchFn = typeof fetch;

export class GoogleCalendar implements CalendarProvider {
  id = "google";
  label = "Google Calendar";
  simulated = false;
  private token: { value: string; exp: number } | null = null;

  constructor(private cfg: GoogleCalendarConfig, private fetchFn: FetchFn = fetch) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 30_000) return this.token.value;
    const res = await this.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        refresh_token: this.cfg.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(8000),
    }).catch((e) => {
      throw new CalendarUnavailableError(`Google token request failed: ${(e as Error).message}`);
    });
    if (!res.ok) throw new CalendarUnavailableError(`Google token error ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }

  private async call(path: string, init: RequestInit = {}) {
    const tok = await this.accessToken();
    const res = await this.fetchFn(`https://www.googleapis.com/calendar/v3${path}`, {
      ...init,
      headers: { authorization: `Bearer ${tok}`, "content-type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(8000),
    }).catch((e) => {
      throw new CalendarUnavailableError(`Google Calendar unreachable: ${(e as Error).message}`);
    });
    if (!res.ok && res.status !== 410 && res.status !== 404) {
      throw new CalendarUnavailableError(`Google Calendar error ${res.status}`);
    }
    return res.status === 204 || init.method === "DELETE" ? null : res.json();
  }

  async getBusy(_tx: Queryable, fromIso: string, toIso: string) {
    const j = (await this.call("/freeBusy", {
      method: "POST",
      body: JSON.stringify({ timeMin: fromIso, timeMax: toIso, items: [{ id: this.cfg.calendarId }] }),
    })) as { calendars: Record<string, { busy: { start: string; end: string }[]; errors?: unknown[] }> };
    const cal = j.calendars?.[this.cfg.calendarId];
    if (!cal || cal.errors?.length) throw new CalendarUnavailableError("Google freeBusy returned errors");
    return cal.busy.map((b) => ({ start: b.start, end: b.end }));
  }

  async upsertEvent(_tx: Queryable, ev: CalendarEventInput) {
    const body = JSON.stringify({
      summary: ev.title,
      description: ev.description,
      start: { dateTime: ev.start, timeZone: ev.timezone },
      end: { dateTime: ev.end, timeZone: ev.timezone },
      // Mark our own events so freeBusy reconciliation can ignore them
      extendedProperties: { private: { garageAssistantAppointmentId: ev.appointmentId } },
      transparency: "transparent",
    });
    const cal = encodeURIComponent(this.cfg.calendarId);
    const j = (ev.externalId
      ? await this.call(`/calendars/${cal}/events/${encodeURIComponent(ev.externalId)}`, { method: "PUT", body })
      : await this.call(`/calendars/${cal}/events`, { method: "POST", body })) as { id: string };
    return { externalId: j.id };
  }

  async deleteEvent(_tx: Queryable, externalId: string) {
    await this.call(`/calendars/${encodeURIComponent(this.cfg.calendarId)}/events/${encodeURIComponent(externalId)}`, {
      method: "DELETE",
    });
  }
}
