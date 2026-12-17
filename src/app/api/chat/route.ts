import { z } from "zod";
import { handleCustomerMessage, startConversation } from "@/lib/ai/receptionist";
import { withTenant } from "@/lib/db";
import { getInteraction } from "@/lib/history";
import { chatToken, checkChatToken, json, tenantIdBySlug } from "@/lib/public";
import { clientIp, rateLimit } from "@/lib/ratelimit";

const Body = z.object({
  slug: z.string(),
  interactionId: z.string().uuid().optional(),
  token: z.string().optional(),
  text: z.string().max(1000).optional(),
});

export async function POST(req: Request) {
  const rl = await rateLimit(`chat:${clientIp(req.headers)}`, 30, 60_000);
  if (!rl.ok) return json({ error: "Troppe richieste, riprova tra poco." }, 429, { "retry-after": String(rl.retryAfter) });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Richiesta non valida" }, 400);
  const b = parsed.data;
  const tenantId = await tenantIdBySlug(b.slug);
  if (!tenantId) return json({ error: "Officina non trovata" }, 404);

  if (!b.interactionId) {
    const s = await startConversation({ tenantId, channel: "web" });
    return json({ interactionId: s.interactionId, token: chatToken(s.interactionId), reply: s.greeting });
  }
  if (!b.token || !checkChatToken(b.interactionId, b.token)) return json({ error: "Sessione non valida" }, 403);
  const it = await withTenant(tenantId, (tx) => getInteraction(tx, b.interactionId!));
  if (!it || it.channel !== "web") return json({ error: "Sessione non valida" }, 403);
  const r = await handleCustomerMessage({ tenantId, interactionId: b.interactionId, text: b.text ?? "" });
  return json({ reply: r.reply, end: r.end });
}
