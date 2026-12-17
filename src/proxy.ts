import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";

/**
 * Optional site-wide password (HTTP Basic auth) for a pre-production instance that is reachable
 * from the internet (tunnel or test deploy). Enabled only when GA_SITE_PASSWORD is set.
 * Provider callbacks keep their own authentication (signatures / secrets) and stay reachable.
 */
const OPEN_PREFIXES = ["/api/webhooks/", "/api/voice/events", "/api/cron/"];

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function proxy(request: NextRequest) {
  const password = process.env.GA_SITE_PASSWORD;
  if (!password) return NextResponse.next();
  if (OPEN_PREFIXES.some((p) => request.nextUrl.pathname.startsWith(p))) return NextResponse.next();
  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const [, pass = ""] = Buffer.from(header.slice(6), "base64").toString("utf8").split(/:(.*)/s);
    if (same(pass, password)) return NextResponse.next();
  }
  return new NextResponse("Accesso riservato", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="GarageAssistant", charset="UTF-8"' } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
