import { withSystem } from "./db";

/**
 * Fixed-window rate limiter stored in Postgres (table rate_limits), so limits hold across
 * server instances. One atomic upsert per request. If the database is unavailable the request
 * is allowed (fail-open) – the endpoints behind it are themselves validated and tenant-scoped.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<{ ok: boolean; retryAfter: number }> {
  try {
    const rows = await withSystem((tx) =>
      tx.query<{ count: number; age_ms: number }>(
        `insert into rate_limits (key, window_start, count) values ($1, now(), 1)
         on conflict (key) do update set
           count = case when rate_limits.window_start < now() - ($2 || ' milliseconds')::interval then 1 else rate_limits.count + 1 end,
           window_start = case when rate_limits.window_start < now() - ($2 || ' milliseconds')::interval then now() else rate_limits.window_start end
         returning count, (extract(epoch from (now() - window_start)) * 1000)::int as age_ms`,
        [key.slice(0, 200), String(windowMs)],
      ),
    );
    const { count, age_ms } = rows[0];
    return count > limit ? { ok: false, retryAfter: Math.max(1, Math.ceil((windowMs - age_ms) / 1000)) } : { ok: true, retryAfter: 0 };
  } catch (e) {
    console.error("rateLimit: store unavailable, allowing request", (e as Error).message);
    return { ok: true, retryAfter: 0 };
  }
}

export function clientIp(h: Headers) {
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}
