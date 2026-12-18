import { describe, expect, it } from "vitest";
import { withTenant } from "@/lib/db";
import { SURNAME_ORDER } from "@/lib/customers-order";
import { freshDemo } from "./helpers";

describe("customer list order", () => {
  it("sorts by surname, keeping particles, unnamed last", async () => {
    const { tenantId } = await freshDemo();
    const names = await withTenant(tenantId, async (tx) => {
      await tx.query("delete from customers");
      for (const n of ["Mario Rossi", "anna de luca", "Luca Bianchi", null, "Giulia Della Valle", "Paolo Conti", "Sara D'Amico"])
        await tx.query("insert into customers (tenant_id, name, phone) values (app_current_tenant(), $1, '+390000000000')", [n]);
      return (await tx.query<{ name: string | null }>(`select c.name from customers c order by ${SURNAME_ORDER}`)).map((r) => r.name);
    });
    expect(names).toEqual(["Luca Bianchi", "Paolo Conti", "Sara D'Amico", "anna de luca", "Giulia Della Valle", "Mario Rossi", null]);
  });
});
