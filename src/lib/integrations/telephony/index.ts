import { z } from "zod";
import { withSystem, one } from "@/lib/db";
import { endConversation, handleCustomerMessage, startConversation } from "@/lib/ai/receptionist";
import { seenBefore } from "../whatsapp/webhook";
import { parseYesNo } from "@/lib/ai/nlu";

/**
 * Provider-independent telephony event handling. A real voice provider (Vapi, Retell, Twilio +
 * realtime speech) would translate its webhooks into these normalised events; the demo browser
 * phone sends them directly. Speech-to-text / text-to-speech happen in the provider (or browser).
 *
 * Events are de-duplicated by event_id, so provider retries are harmless.
 */
export const CallEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("call.started"), event_id: z.string(), call_id: z.string(), tenant_slug: z.string(), caller_number: z.string().nullable().optional() }),
  z.object({ type: z.literal("call.transcript"), event_id: z.string(), call_id: z.string(), tenant_slug: z.string(), text: z.string().max(1500), confidence: z.number().min(0).max(1).optional() }),
  z.object({ type: z.literal("call.ended"), event_id: z.string(), call_id: z.string(), tenant_slug: z.string(), reason: z.enum(["hangup", "disconnected", "timeout", "completed"]) }),
]);
export type CallEvent = z.infer<typeof CallEvent>;

async function tenantBySlug(slug: string) {
  return withSystem(async (tx) => (await one<{ id: string }>(tx, "select id from tenants where slug = $1", [slug]))?.id ?? null);
}

async function interactionByCall(callId: string) {
  return withSystem(async (tx) => (await one<{ id: string }>(tx, "select id from interactions where channel = 'phone' and external_ref = $1", [callId]))?.id ?? null);
}

/**
 * Speech recognisers give one-word answers ("sì", "no") a low confidence score even when they are
 * heard correctly. A short, unambiguous yes/no is accepted down to a lower floor instead of making
 * the caller repeat it.
 */
export function isClearShortAnswer(text: string, confidence: number) {
  return confidence >= 0.15 && text.trim().split(/\s+/).length <= 3 && parseYesNo(text) !== null;
}

const LOW_CONFIDENCE = "Mi scusi, la linea è disturbata e non ho capito bene. Può ripetere più lentamente?";

export async function handleCallEvent(raw: unknown): Promise<{ say?: string; hangup?: boolean; duplicate?: boolean; interactionId?: string }> {
  const ev = CallEvent.parse(raw);
  const tenantId = await tenantBySlug(ev.tenant_slug);
  if (!tenantId) throw new Error("Unknown tenant");
  if (await seenBefore("telephony", ev.event_id, tenantId)) return { duplicate: true };

  if (ev.type === "call.started") {
    const caller = ev.caller_number && /^\+?\d{6,15}$/.test(ev.caller_number.replace(/\s/g, "")) ? ev.caller_number.replace(/\s/g, "") : null;
    const s = await startConversation({ tenantId, channel: "phone", externalRef: ev.call_id, callerNumber: caller });
    return { say: s.greeting, interactionId: s.interactionId, hangup: s.paused };
  }
  const interactionId = await interactionByCall(ev.call_id);
  if (!interactionId) throw new Error("Unknown call");
  if (ev.type === "call.transcript") {
    if (ev.confidence != null && ev.confidence < 0.45 && !isClearShortAnswer(ev.text, ev.confidence))
      return { say: LOW_CONFIDENCE, interactionId };
    const r = await handleCustomerMessage({ tenantId, interactionId, text: ev.text });
    return { say: r.reply, hangup: r.end, interactionId };
  }
  await endConversation({ tenantId, interactionId, reason: ev.reason });
  return { hangup: true, interactionId };
}
