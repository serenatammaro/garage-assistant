import { one, type Queryable } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import type { Tenant } from "@/lib/tenants";
import { GoogleCalendar } from "./google";
import { SandboxCalendar } from "./sandbox";
import type { CalendarProvider } from "./types";

export * from "./types";

/** Returns the tenant's external calendar provider, or null when only the internal calendar is used. */
export async function getCalendarProvider(tx: Queryable, tenant: Tenant): Promise<CalendarProvider | null> {
  const cfg = await one<{ provider: string; enabled: boolean; config: Record<string, string>; secrets_encrypted: string | null }>(
    tx,
    "select provider, enabled, config, secrets_encrypted from integration_configs where kind = 'calendar'",
  );
  if (!cfg || !cfg.enabled) return null;
  if (cfg.provider === "sandbox") return new SandboxCalendar(tenant.settings.demo.fail_calendar);
  if (cfg.provider === "google") {
    const s = decryptSecret(cfg.secrets_encrypted);
    return new GoogleCalendar({
      calendarId: cfg.config.calendarId ?? "primary",
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      refreshToken: s.refreshToken ?? "",
    });
  }
  return null; // caldav / outlook: not implemented yet
}
