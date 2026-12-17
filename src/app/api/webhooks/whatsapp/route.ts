import { handleWhatsAppWebhook, verifySignature } from "@/lib/integrations/whatsapp/webhook";
import { json } from "@/lib/public";
import { clientIp, rateLimit } from "@/lib/ratelimit";

/** Meta webhook verification handshake. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get("hub.mode") === "subscribe" && process.env.WHATSAPP_VERIFY_TOKEN && u.searchParams.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const rl = await rateLimit(`wa:${clientIp(req.headers)}`, 120, 60_000);
  if (!rl.ok) return json({ error: "rate limited" }, 429);
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return json({ error: "invalid signature" }, 401);
  try {
    const r = await handleWhatsAppWebhook(JSON.parse(raw));
    return json({ processed: r.processed, duplicates: r.duplicates });
  } catch (e) {
    console.error("[whatsapp webhook]", e);
    // 200 avoids endless provider retries for malformed payloads; the error is logged.
    return json({ error: "unprocessable" }, 200);
  }
}
