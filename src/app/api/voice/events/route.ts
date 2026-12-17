import { demoLoginEnabled } from "@/lib/auth";
import { one, withSystem } from "@/lib/db";
import { handleCallEvent } from "@/lib/integrations/telephony";
import { json } from "@/lib/public";
import { safeEqual } from "@/lib/crypto";
import { clientIp, rateLimit } from "@/lib/ratelimit";

/**
 * Normalised telephony events (call.started / call.transcript / call.ended).
 * Demo tenants: open (used by the browser phone simulator). Real tenants: require the shared secret
 * header that a voice-provider adapter would send.
 */
export async function POST(req: Request) {
  const rl = await rateLimit(`voice:${clientIp(req.headers)}`, 60, 60_000);
  if (!rl.ok) return json({ error: "Troppe richieste" }, 429);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.tenant_slug !== "string") return json({ error: "bad request" }, 400);
  const t = await withSystem((tx) => one<{ is_demo: boolean }>(tx, "select is_demo from tenants where slug = $1", [body.tenant_slug]));
  if (!t) return json({ error: "not found" }, 404);
  if (!t.is_demo || !demoLoginEnabled()) {
    const secret = process.env.VOICE_WEBHOOK_SECRET;
    const got = req.headers.get("x-ga-voice-secret") ?? "";
    if (!secret || !safeEqual(got, secret)) return json({ error: "unauthorized" }, 401);
  }
  try {
    return json(await handleCallEvent(body));
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 200) }, 400);
  }
}
