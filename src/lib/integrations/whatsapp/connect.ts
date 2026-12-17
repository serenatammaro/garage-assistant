import { z } from "zod";
import { one, withSystem, type Queryable } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";

/**
 * Connect / disconnect the tenant's WhatsApp Cloud API number. The access token is stored
 * encrypted and never returned to the browser. Works with Meta's free TEST number, so the
 * workshop's existing WhatsApp Business account is never touched.
 */
export const ConnectSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{6,20}$/, "Phone number ID non valido (solo cifre, lo trovi in Meta → WhatsApp → API Setup)"),
  accessToken: z.string().trim().min(20, "Token di accesso mancante o troppo corto").max(1000),
  displayNumber: z.string().trim().max(30).optional(),
});

/** Caller must check numberUsedElsewhere() first (outside the tenant transaction); a unique index also enforces it. */
export async function connectWhatsApp(tx: Queryable, input: z.input<typeof ConnectSchema>) {
  const v = ConnectSchema.parse(input);
  await tx.query(
    `insert into integration_configs (tenant_id, kind, provider, enabled, config, secrets_encrypted, updated_at)
     values (app_current_tenant(), 'whatsapp', 'cloud_api', true, $1, $2, now())
     on conflict (tenant_id, kind) do update set provider = 'cloud_api', enabled = true,
       config = excluded.config || jsonb_build_object('allowedRecipients', coalesce(integration_configs.config->'allowedRecipients', '[]'::jsonb)),
       secrets_encrypted = excluded.secrets_encrypted, updated_at = now()`,
    [JSON.stringify({ phoneNumberId: v.phoneNumberId, displayNumber: v.displayNumber || null }), encryptSecret({ accessToken: v.accessToken })],
  );
}

/** True if another tenant already uses this phone_number_id (each number must route to one workshop). */
export async function numberUsedElsewhere(phoneNumberId: string, tenantId: string) {
  return withSystem(async (tx) =>
    !!(await one(tx, "select 1 from integration_configs where kind = 'whatsapp' and config->>'phoneNumberId' = $1 and tenant_id <> $2", [phoneNumberId, tenantId])),
  );
}

export async function disconnectWhatsApp(tx: Queryable) {
  await tx.query(
    `update integration_configs set provider = 'mock', enabled = true, config = '{}'::jsonb, secrets_encrypted = null, updated_at = now()
     where kind = 'whatsapp'`,
  );
}

export async function whatsAppStatus(tx: Queryable) {
  const r = await one<{ provider: string; enabled: boolean; config: { phoneNumberId?: string; displayNumber?: string | null; allowedRecipients?: string[] }; has_secret: boolean; updated_at: Date }>(
    tx,
    "select provider, enabled, config, secrets_encrypted is not null as has_secret, updated_at from integration_configs where kind = 'whatsapp'",
  );
  return {
    allowedRecipients: ((r?.config as { allowedRecipients?: string[] } | undefined)?.allowedRecipients ?? []) as string[],
    connected: r?.provider === "cloud_api" && r.enabled && r.has_secret,
    phoneNumberId: r?.config?.phoneNumberId ?? null,
    displayNumber: r?.config?.displayNumber ?? null,
    updatedAt: r?.updated_at ?? null,
    env: {
      appSecret: !!process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_APP_SECRET !== "demo-app-secret",
      verifyToken: !!process.env.WHATSAPP_VERIFY_TOKEN,
      encryptionKey: !!process.env.ENCRYPTION_KEY,
    },
  };
}

/** Demo workshops: enable real WhatsApp delivery to one number the owner typed (e.g. their own phone). */
export async function allowRecipient(tx: Queryable, phone: string) {
  await tx.query(
    `update integration_configs set config = jsonb_set(config, '{allowedRecipients}',
       (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements_text(coalesce(config->'allowedRecipients', '[]'::jsonb) || to_jsonb($1::text)) x))
     where kind = 'whatsapp'`,
    [phone],
  );
}
