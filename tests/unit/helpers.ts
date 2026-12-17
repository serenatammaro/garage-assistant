import { resetDriverForTests, withSystem, one } from "@/lib/db";
import { resetDemoData, DEMO_SLUG, DEMO_SLUG_2 } from "@/lib/demo/seed";

export async function freshDemo() {
  await resetDriverForTests();
  await resetDemoData();
  return withSystem(async (tx) => {
    const t1 = await one<{ id: string }>(tx, "select id from tenants where slug = $1", [DEMO_SLUG]);
    const t2 = await one<{ id: string }>(tx, "select id from tenants where slug = $1", [DEMO_SLUG_2]);
    return { tenantId: t1!.id, otherTenantId: t2!.id };
  });
}

export async function serviceId(tenantId: string, code: string) {
  return withSystem(async (tx) => (await one<{ id: string }>(tx, "select id from services where tenant_id = $1 and code = $2", [tenantId, code]))!.id);
}
