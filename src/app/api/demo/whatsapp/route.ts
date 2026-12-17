import { demoLoginEnabled } from "@/lib/auth";
import crypto from "node:crypto";
import { z } from "zod";
import { hmacSha256Hex } from "@/lib/crypto";
import { one, withSystem, withTenant } from "@/lib/db";
import { handleWhatsAppWebhook, verifySignature } from "@/lib/integrations/whatsapp/webhook";
import { json, tenantIdBySlug } from "@/lib/public";
import { clientIp, rateLimit } from "@/lib/ratelimit";

/**
 * DEMO WhatsApp simulator. Builds a payload in Meta's Cloud API format, signs it with the
 * webhook app secret and passes it through the same verification + handler as real webhooks.
 * Only works for demo tenants.
 */
const demoSecret = () => process.env.WHATSAPP_APP_SECRET || "demo-app-secret";

async function demoTenant(slug: string) {
  if (!demoLoginEnabled()) return null;
  const id = await tenantIdBySlug(slug);
  if (!id) return null;
  const t = await withSystem((tx) => one<{ is_demo: boolean }>(tx, "select is_demo from tenants where id = $1", [id]));
  return t?.is_demo ? id : null;
}

export async function POST(req: Request) {
  const rl = await rateLimit(`demo-wa:${clientIp(req.headers)}`, 40, 60_000);
  if (!rl.ok) return json({ error: "Troppe richieste" }, 429);
  const b = z.object({ slug: z.string(), from: z.string().regex(/^\+?\d{8,15}$/), text: z.string().min(1).max(1000) }).safeParse(await req.json().catch(() => null));
  if (!b.success) return json({ error: "Dati non validi" }, 400);
  if (!(await demoTenant(b.data.slug))) return json({ error: "Solo per officine demo" }, 403);
  const payload = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: {
      metadata: { phone_number_id: `demo:${b.data.slug}` },
      contacts: [{ wa_id: b.data.from.replace("+", ""), profile: { name: "Cliente demo" } }],
      messages: [{ id: `wamid.demo.${crypto.randomUUID()}`, from: b.data.from.replace("+", ""), type: "text", text: { body: b.data.text }, timestamp: String(Math.floor(Date.now() / 1000)) }],
    } }] }],
  });
  const signature = `sha256=${hmacSha256Hex(demoSecret(), payload)}`;
  if (!verifySignature(payload, signature, demoSecret())) return json({ error: "firma" }, 500);
  const r = await handleWhatsAppWebhook(JSON.parse(payload));
  return json({ replies: r.replies.map((x) => x.text), signatureVerified: true });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const tenantId = await demoTenant(u.searchParams.get("slug") ?? "");
  const from = u.searchParams.get("from") ?? "";
  if (!tenantId || !/^\+\d{8,15}$/.test(from)) return json({ messages: [] });
  const messages = await withTenant(tenantId, (tx) =>
    tx.query<{ role: string; content: string; created_at: Date }>(
      `select m.role, m.content, m.created_at from interaction_messages m join interactions i on i.id = m.interaction_id
       where i.channel = 'whatsapp' and i.caller_number = $1 order by m.created_at, m.id limit 200`,
      [from],
    ),
  );
  return json({ messages });
}
