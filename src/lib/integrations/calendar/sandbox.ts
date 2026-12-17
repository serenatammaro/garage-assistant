import type { Queryable } from "@/lib/db";
import { CalendarUnavailableError, type CalendarProvider } from "./types";

/** SIMULATED external calendar stored in the local DB. Can be told to fail (demo settings). */
export class SandboxCalendar implements CalendarProvider {
  id = "sandbox";
  label = "Calendario sandbox (simulato)";
  simulated = true;
  constructor(private failing: boolean) {}

  private check() {
    if (this.failing) throw new CalendarUnavailableError("Calendario sandbox: errore simulato");
  }

  async getBusy(tx: Queryable, fromIso: string, toIso: string) {
    this.check();
    const rows = await tx.query<{ starts_at: Date; ends_at: Date; title: string }>(
      `select starts_at, ends_at, title from calendar_sandbox_events
       where source_appointment_id is null and starts_at < $2 and ends_at > $1`,
      [fromIso, toIso],
    );
    return rows.map((r) => ({ start: new Date(r.starts_at).toISOString(), end: new Date(r.ends_at).toISOString(), title: r.title }));
  }

  async upsertEvent(tx: Queryable, ev: Parameters<CalendarProvider["upsertEvent"]>[1]) {
    this.check();
    if (ev.externalId) {
      await tx.query("update calendar_sandbox_events set title=$2, starts_at=$3, ends_at=$4 where id=$1", [
        ev.externalId, ev.title, ev.start, ev.end,
      ]);
      return { externalId: ev.externalId };
    }
    const [row] = await tx.query<{ id: string }>(
      `insert into calendar_sandbox_events (tenant_id, title, starts_at, ends_at, source_appointment_id)
       values (app_current_tenant(), $1, $2, $3, $4) returning id`,
      [ev.title, ev.start, ev.end, ev.appointmentId],
    );
    return { externalId: row.id };
  }

  async deleteEvent(tx: Queryable, externalId: string) {
    this.check();
    await tx.query("delete from calendar_sandbox_events where id = $1", [externalId]);
  }
}
