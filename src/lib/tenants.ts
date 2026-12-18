import { z } from "zod";
import { one, type Queryable } from "./db";

export const NotificationChannel = z.enum(["dashboard", "whatsapp", "sms", "email"]);
export type NotificationChannel = z.infer<typeof NotificationChannel>;

export const TenantSettingsSchema = z.object({
  notifications: z
    .object({
      owner_phone: z.string().optional(),
      owner_email: z.string().optional(),
      preferred_channel: NotificationChannel.default("whatsapp"),
      fallback_channel: NotificationChannel.default("sms"),
      urgent_immediate: z.boolean().default(true),
      /** Local times (HH:MM) at which ordinary callbacks collected so far are summarised. */
      summary_times: z.array(z.string().regex(/^\d{2}:\d{2}$/)).default(["14:00", "19:00"]),
      callback_reminder_minutes: z.number().int().min(0).max(1440).default(60),
    })
    .prefault({}),
  privacy: z
    .object({
      store_transcripts: z.boolean().default(true),
      record_audio: z.boolean().default(false),
      retention_days: z.number().int().min(1).max(3650).default(90),
    })
    .prefault({}),
  usage_limits: z
    .object({
      monthly_budget_eur: z.number().min(0).default(20),
      ai_requests_per_day: z.number().int().min(0).default(500),
    })
    .prefault({}),
  /** Name the assistant introduces itself with (e.g. "Cristina"); empty = no name. */
  assistant_name: z
    .string()
    .trim()
    .max(30)
    .regex(/^[\p{L} '’-]*$/u)
    .default(""),
  /** Owner's name the assistant uses instead of "il titolare" (e.g. "Marco"); empty = "il titolare". */
  owner_name: z
    .string()
    .trim()
    .max(40)
    .regex(/^[\p{L} '’.-]*$/u)
    .default(""),
  external_calendar_blocks: z.boolean().default(true),
  interrupted_call_callback: z.boolean().default(true),
  faq: z.array(z.object({ q: z.string(), a: z.string(), keywords: z.array(z.string()).default([]) })).default([]),
  demo: z
    .object({
      fail_calendar: z.boolean().default(false),
      fail_whatsapp: z.boolean().default(false),
      fail_ai: z.boolean().default(false),
      fail_notifications: z.boolean().default(false),
    })
    .prefault({}),
});
export type TenantSettings = z.infer<typeof TenantSettingsSchema>;

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  business_type: string;
  timezone: string;
  locale: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  logo_url: string | null;
  brand_color: string;
  tagline: string | null;
  description: string | null;
  privacy_notice: string | null;
  is_demo: boolean;
  receptionist_enabled: boolean;
  auto_booking_enabled: boolean;
  receptionist_mode: "unanswered" | "after_hours" | "full";
  max_appointments_per_day: number;
  min_lead_minutes: number;
  booking_horizon_days: number;
  settings: TenantSettings;
}

export function parseTenant(row: Record<string, unknown>): Tenant {
  return { ...(row as unknown as Tenant), settings: TenantSettingsSchema.parse(row.settings ?? {}) };
}

/** Inside withTenant: RLS guarantees only the current tenant is visible. */
export async function currentTenant(tx: Queryable): Promise<Tenant> {
  const row = await one(tx, "select * from tenants where id = app_current_tenant()");
  if (!row) throw new Error("Tenant not found");
  return parseTenant(row);
}

export async function updateTenantSettings(tx: Queryable, patch: (s: TenantSettings) => TenantSettings) {
  const t = await currentTenant(tx);
  const next = TenantSettingsSchema.parse(patch(t.settings));
  await tx.query("update tenants set settings = $1 where id = app_current_tenant()", [JSON.stringify(next)]);
  return next;
}

export interface OpeningHours {
  weekday: number;
  opens: string;
  closes: string;
  break_start: string | null;
  break_end: string | null;
}

export async function getOpeningHours(tx: Queryable): Promise<OpeningHours[]> {
  return tx.query<OpeningHours>(
    "select weekday, opens::text, closes::text, break_start::text, break_end::text from opening_hours order by weekday",
  );
}
