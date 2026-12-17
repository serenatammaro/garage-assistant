import crypto from "node:crypto";
import { one, withSystem } from "./db";

export async function tenantIdBySlug(slug: string): Promise<string | null> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  return withSystem(async (tx) => (await one<{ id: string }>(tx, "select id from tenants where slug = $1", [slug]))?.id ?? null);
}

function key() {
  return process.env.SESSION_SECRET ?? "dev-only-session-secret-change-me-please-000";
}
/** Capability token binding a browser to one web-chat conversation. */
export const chatToken = (interactionId: string) => crypto.createHmac("sha256", key()).update(`chat:${interactionId}`).digest("base64url");
export const checkChatToken = (id: string, token: string) => {
  const exp = chatToken(id);
  return token.length === exp.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(exp));
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
}
