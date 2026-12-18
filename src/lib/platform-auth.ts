import crypto from "node:crypto";
import { cookies } from "next/headers";

/**
 * Access to the platform team's pages (not the workshops'): a separate password in
 * GA_PLATFORM_PASSWORD. Without it the pages are disabled. A signed cookie lasts 8 hours.
 */
const COOKIE = "ga_platform";
const HOURS = 8;

const secret = () => process.env.SESSION_SECRET || "dev-only-session-secret-change-me-please-000";
const sign = (exp: number) => crypto.createHmac("sha256", secret()).update(`platform:${exp}`).digest("base64url");

export const platformEnabled = () => !!process.env.GA_PLATFORM_PASSWORD;

export function checkPlatformPassword(given: string): boolean {
  const want = process.env.GA_PLATFORM_PASSWORD;
  if (!want) return false;
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function setPlatformCookie() {
  const exp = Math.floor(Date.now() / 1000) + HOURS * 3600;
  (await cookies()).set(COOKIE, `${exp}.${sign(exp)}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/piattaforma", maxAge: HOURS * 3600 });
}

export async function clearPlatformCookie() {
  (await cookies()).delete({ name: COOKIE, path: "/piattaforma" });
}

export async function isPlatformUser(): Promise<boolean> {
  if (!platformEnabled()) return false;
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v) return false;
  const [expS, sig] = v.split(".");
  const exp = Number(expS);
  if (!exp || exp < Date.now() / 1000 || !sig) return false;
  const want = sign(exp);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
