import { z } from "zod";
import { hmacSha256Hex, safeEqual } from "@/lib/crypto";
import { one, withSystem, withTenant } from "@/lib/db";
import { findOpenInteraction } from "@/lib/history";
import { handleCustomerMessage, startConversation } from "@/lib/ai/receptionist";
import { currentTenant } from "@/lib/tenants";
import { sendMessage } from "../messaging";

/**
 * Inbound WhatsApp Business Cloud API webhook (also used by the demo simulator, which signs
 * its payloads with the same app secret). Verifies X-Hub-Signature-256, de-duplicates by
 * message id, resolves the tenant from the receiving phone_number_id, then routes the text to
 * the shared receptionist and replies through the configured sender (mock or Cloud API).
 */

export function verifySignature(rawBody: string, header: string | null, secret = process.env.WHATSAPP_APP_SECRET) {
  if (!secret || !header?.startsWith("sha256=")) return false;
  return safeEqual(header.slice(7), hmacSha256Hex(secret, rawBody));
}

const Payload = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            metadata: z.object({ phone_number_id: z.string(), display_phone_number: z.string().optional() }),
            contacts: z.array(z.object({ profile: z.object({ name: z.string() }).partial().optional(), wa_id: z.string() })).optional(),
            messages: z
              .array(z.object({ id: z.string(), from: z.string(), type: z.string(), text: z.object({ body: z.string() }).optional(), timestamp: z.string().optional() }))
              .optional(),
            statuses: z.array(z.unknown()).optional(),
          }),
        }),
      ),
    }),
  ),
});

export interface InboundResult {
  processed: number;
  duplicates: number;
  replies: { to: string; text: string }[];
}

async function resolveTenant(phoneNumberId: string) {
  return withSystem(async (tx) => {
    const r = await one<{ tenant_id: string }>(
      tx,
      `select tenant_id from integration_configs where kind = 'whatsapp' and enabled and config->>'phoneNumberId' = $1`,
      [phoneNumberId],
    );
    if (r) return r.tenant_id;
    // Demo simulator: phone_number_id = "demo:<slug>"
    if (phoneNumberId.startsWith("demo:")) {
      const t = await one<{ id: string }>(tx, "select id from tenants where slug = $1 and is_demo", [phoneNumberId.slice(5)]);
      return t?.id ?? null;
    }
    return null;
  });
}

/** Returns true if this event id was seen before (and records it otherwise). */
export async function seenBefore(provider: string, eventId: string, tenantId: string | null) {
  return withSystem(async (tx) => {
    const r = await tx.query("insert into webhook_events (provider, event_id, tenant_id) values ($1, $2, $3) on conflict do nothing returning event_id", [
      provider, eventId, tenantId,
    ]);
    return r.length === 0;
  });
}

export async function handleWhatsAppWebhook(json: unknown): Promise<InboundResult> {
  const p = Payload.parse(json);
  const out: InboundResult = { processed: 0, duplicates: 0, replies: [] };
  for (const entry of p.entry)
    for (const change of entry.changes) {
      const v = change.value;
      if (!v.messages?.length) continue; // delivery statuses etc.
      const tenantId = await resolveTenant(v.metadata.phone_number_id);
      if (!tenantId) continue;
      for (const m of v.messages) {
        if (await seenBefore("whatsapp", m.id, tenantId)) {
          out.duplicates++;
          continue;
        }
        const from = `+${m.from.replace(/^\+/, "")}`;
        const text = m.type === "text" ? m.text?.body ?? "" : "";
        const existing = await withTenant(tenantId, (tx) => findOpenInteraction(tx, "whatsapp", from, 24));
        let interactionId = existing?.id;
        const replies: string[] = [];
        if (!interactionId) {
          const s = await startConversation({ tenantId, channel: "whatsapp", callerNumber: from, threadKey: from });
          interactionId = s.interactionId;
          replies.push(s.greeting);
        }
        const r = text
          ? await handleCustomerMessage({ tenantId, interactionId, text })
          : { reply: "Al momento posso gestire solo messaggi di testo. Mi scriva la sua richiesta, per favore.", end: false };
        replies.push(r.reply);
        const body = replies.join("\n\n");
        await withTenant(tenantId, async (tx) => {
          const t = await currentTenant(tx);
          const sent = await sendMessage(tx, t, "whatsapp", from, body, { simulatedOnly: v.metadata.phone_number_id.startsWith("demo:"), replyToInbound: true });
          if (!sent.ok) {
            await tx.query(
              "insert into interaction_events (tenant_id, interaction_id, type, detail) values (app_current_tenant(), $1, 'whatsapp.reply_failed', $2)",
              [interactionId, JSON.stringify({ error: sent.error })],
            );
          }
        });
        out.replies.push({ to: from, text: body });
        out.processed++;
      }
    }
  return out;
}
