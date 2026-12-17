import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { one, withSystem } from "./db";

/**
 * Dashboard authentication.
 * - DEMO / local: signed session cookie (HMAC-SHA256 with SESSION_SECRET) created by the demo login.
 * - PRODUCTION (planned, not implemented yet): Supabase Auth; the verified Supabase user id maps to
 *   app_users.auth_subject. The rest of the authorisation (memberships → tenant → RLS) is shared.
 */

const COOKIE = "ga_session";
const MAX_AGE = 60 * 60 * 12;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET (>= 32 chars) required");
    return "dev-only-session-secret-change-me-please-000";
  }
  return s;
}

export function signSession(userId: string, tenantId: string, exp = Math.floor(Date.now() / 1000) + MAX_AGE) {
  const payload = Buffer.from(JSON.stringify({ u: userId, t: tenantId, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySession(token: string | undefined): { u: string; t: string } | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; t: string; exp: number };
  if (data.exp < Date.now() / 1000) return null;
  return data;
}

export interface SessionUser {
  userId: string;
  tenantId: string;
  role: "owner" | "admin" | "staff";
  displayName: string;
  email: string;
}

export async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const s = verifySession(jar.get(COOKIE)?.value);
  if (!s) return null;
  // Membership is re-checked on every request (revocation takes effect immediately)
  return withSystem(async (tx) =>
    one<SessionUser>(
      tx,
      `select u.id as "userId", m.tenant_id as "tenantId", m.role, u.display_name as "displayName", u.email
       from memberships m join app_users u on u.id = m.user_id where m.user_id = $1 and m.tenant_id = $2`,
      [s.u, s.t],
    ),
  );
}

export async function requireSession(roles: SessionUser["role"][] = ["owner", "admin", "staff"]) {
  const s = await getSession();
  if (!s) redirect("/accedi");
  if (!roles.includes(s.role)) redirect("/dashboard?errore=permessi");
  return s;
}

export async function setSessionCookie(userId: string, tenantId: string) {
  const jar = await cookies();
  jar.set(COOKIE, signSession(userId, tenantId), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE,
  });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export const demoLoginEnabled = () => process.env.DEMO_MODE !== "false";
