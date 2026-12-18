import { withSystem } from "@/lib/db";

/**
 * Not-understood requests, collected for the platform team so the assistant can be improved.
 * Personal data is removed before storing: phone numbers and other long numbers, plates, e-mails,
 * and the name after "mi chiamo / sono". Names said elsewhere in a sentence cannot be recognised
 * reliably, so the text is also shortened, kept apart from the conversation and deleted after 180 days.
 */
export function redactForReview(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b[A-Za-z]{2}\s?\d{3}\s?[A-Za-z]{2}\b/g, "[targa]")
    .replace(/\+?\d[\d\s./-]{4,}\d/g, "[numero]")
    .replace(/\d{4,}/g, "[numero]")
    .replace(/\b(mi chiamo|sono|il mio nome è|il mio nome e|nome)\s+[\p{L}'’-]+(\s+[\p{L}'’-]+)?/giu, "$1 [nome]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** Never throws: collecting feedback must not break a customer conversation. */
export async function logUnrecognized(tenantId: string, channel: string, text: string) {
  const clean = redactForReview(text);
  if (!clean) return;
  try {
    await withSystem((tx) => tx.query("insert into unrecognized_requests (tenant_id, channel, text) values ($1, $2, $3)", [tenantId, channel, clean]));
  } catch (e) {
    console.error("[unrecognized] not saved", (e as Error).message);
  }
}

export async function listUnrecognized(limit = 300) {
  return withSystem((tx) =>
    tx.query<{ id: number; text: string; channel: string; created_at: string; reviewed_at: string | null; workshop: string | null }>(
      `select u.id, u.text, u.channel, u.created_at, u.reviewed_at, t.name as workshop
         from unrecognized_requests u left join tenants t on t.id = u.tenant_id
        order by u.reviewed_at nulls first, u.created_at desc limit $1`,
      [limit],
    ),
  );
}

export async function markReviewed(id: number, reviewed: boolean) {
  await withSystem((tx) => tx.query("update unrecognized_requests set reviewed_at = $2 where id = $1", [id, reviewed ? new Date().toISOString() : null]));
}

export async function purgeOldUnrecognized() {
  await withSystem((tx) => tx.query("delete from unrecognized_requests where created_at < now() - interval '180 days'"));
}
