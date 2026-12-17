import { describe, it, expect, beforeAll } from "vitest";
import { withTenant } from "@/lib/db";
import { freshDemo } from "./helpers";

let A: string, B: string;

describe("tenant isolation (database RLS)", () => {
  beforeAll(async () => {
    ({ tenantId: A, otherTenantId: B } = await freshDemo());
  });

  it("each tenant sees only its own customers", async () => {
    const a = await withTenant(A, (tx) => tx.query<{ name: string; tenant_id: string }>("select name, tenant_id from customers"));
    const b = await withTenant(B, (tx) => tx.query<{ name: string; tenant_id: string }>("select name, tenant_id from customers"));
    expect(a.length).toBeGreaterThan(1);
    expect(a.every((r) => r.tenant_id === A)).toBe(true);
    expect(b.map((r) => r.name)).toEqual(["Cliente Segreto Altro Tenant"]);
  });

  it("cannot read another tenant's rows even by explicit id or tenant filter", async () => {
    const rows = await withTenant(A, (tx) => tx.query("select * from customers where tenant_id = $1", [B]));
    expect(rows).toHaveLength(0);
    const tenants = await withTenant(A, (tx) => tx.query<{ id: string }>("select id from tenants"));
    expect(tenants.map((t) => t.id)).toEqual([A]);
  });

  it("cannot write rows into another tenant", async () => {
    await expect(
      withTenant(A, (tx) => tx.query("insert into customers (tenant_id, name, phone) values ($1, 'x', '+390000')", [B])),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot update or delete another tenant's data", async () => {
    await withTenant(A, (tx) => tx.query("update customers set name = 'hacked' where tenant_id = $1", [B]));
    await withTenant(A, (tx) => tx.query("delete from vehicles where tenant_id = $1", [B]));
    const b = await withTenant(B, (tx) => tx.query<{ name: string }>("select name from customers"));
    expect(b[0].name).toBe("Cliente Segreto Altro Tenant");
    const v = await withTenant(B, (tx) => tx.query("select * from vehicles"));
    expect(v).toHaveLength(1);
  });

  it("system-only tables are not accessible to the app role", async () => {
    await expect(withTenant(A, (tx) => tx.query("select * from webhook_events"))).rejects.toThrow(/permission denied/);
  });

  it("rejects malformed tenant ids", async () => {
    await expect(withTenant("not-a-uuid' or 1=1 --", async () => 1)).rejects.toThrow(/Invalid tenant/);
  });
});
