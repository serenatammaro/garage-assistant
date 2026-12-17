import { requireSession } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { audit } from "@/lib/history";
import { exportByPhone } from "@/lib/privacy";

/** GDPR access request by phone number (POST, so the number never appears in a URL or log line). */
export async function POST(req: Request) {
  const s = await requireSession(["owner", "admin"]);
  const form = await req.formData();
  const phone = String(form.get("phone") ?? "");
  const data = await withTenant(s.tenantId, async (tx) => {
    const d = await exportByPhone(tx, phone);
    if (d) await audit(tx, { type: "user", id: s.userId }, "privacy.phone_exported", "tenant", s.tenantId);
    return d;
  });
  if (!data) return new Response("Numero non valido", { status: 400 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="dati-numero.json"',
      "cache-control": "no-store",
    },
  });
}
