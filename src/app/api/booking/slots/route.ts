import { withTenant } from "@/lib/db";
import { findAvailableSlots, listServices } from "@/lib/booking/availability";
import { currentTenant } from "@/lib/tenants";
import { json, tenantIdBySlug } from "@/lib/public";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { fmtTime } from "@/lib/time";
import { DateTime } from "luxon";

export async function GET(req: Request) {
  const rl = await rateLimit(`slots:${clientIp(req.headers)}`, 60, 60_000);
  if (!rl.ok) return json({ error: "Troppe richieste" }, 429);
  const url = new URL(req.url);
  const tenantId = await tenantIdBySlug(url.searchParams.get("slug") ?? "");
  if (!tenantId) return json({ error: "Officina non trovata" }, 404);
  const code = url.searchParams.get("service") ?? "";
  return withTenant(tenantId, async (tx) => {
    const tenant = await currentTenant(tx);
    const svc = (await listServices(tx)).find((s) => s.code === code && s.auto_booking && !s.requires_approval);
    if (!svc) return json({ error: "Servizio non prenotabile online" }, 400);
    const res = await findAvailableSlots(tx, tenant, svc, { days: 14 });
    const days: Record<string, { label: string; slots: { start: string; time: string }[] }> = {};
    for (const s of res.slots) {
      days[s.day] ??= { label: DateTime.fromISO(s.day).setLocale("it").toFormat("cccc d LLLL"), slots: [] };
      days[s.day].slots.push({ start: s.start, time: fmtTime(s.start, tenant.timezone) });
    }
    return json({ service: svc.name, requiresPlate: svc.requires_plate, externalVerified: res.externalVerified, days: Object.values(days).slice(0, 7) });
  });
}
