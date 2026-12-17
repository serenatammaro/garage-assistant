import { requireSession } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { audit } from "@/lib/history";
import { exportCustomerData } from "@/lib/privacy";

/** GDPR access/portability: JSON export of everything stored about one customer (owner/admin only). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession(["owner", "admin"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const data = await withTenant(s.tenantId, async (tx) => {
    const d = await exportCustomerData(tx, id);
    if (d) await audit(tx, { type: "user", id: s.userId }, "customer.exported", "customer", id);
    return d;
  });
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="cliente-${id.slice(0, 8)}.json"`,
      "cache-control": "no-store",
    },
  });
}
