import { describe, expect, it } from "vitest";
import { withTenant } from "@/lib/db";
import { SURNAME_ORDER } from "@/lib/customers-order";
import { upsertCustomer } from "@/lib/booking/appointments";
import { joinName, splitFullName } from "@/lib/names";
import { freshDemo } from "./helpers";

describe("splitFullName", () => {
  it.each([
    ["Mario Rossi", "Mario", "Rossi"],
    ["Maria Grazia De Luca", "Maria Grazia", "De Luca"],
    ["Giulia Della Valle", "Giulia", "Della Valle"],
    ["Sara D'Amico", "Sara", "D'Amico"],
    ["Nicolò Pérez-García", "Nicolò", "Pérez-García"],
    ["Paolo Conti", "Paolo", "Conti"],
    ["Rossi", null, "Rossi"],
  ])("%s", (full, first, last) => expect(splitFullName(full)).toEqual({ firstName: first, lastName: last }));

  it("joinName", () => {
    expect(joinName("Anna", "De Luca")).toBe("Anna De Luca");
    expect(joinName(null, "Rossi")).toBe("Rossi");
    expect(joinName(" ", "")).toBeNull();
  });
});

describe("customers with separate first name and surname", () => {
  it("are saved split and listed by surname, unnamed last", async () => {
    const { tenantId } = await freshDemo();
    const rows = await withTenant(tenantId, async (tx) => {
      await tx.query("delete from customers");
      await upsertCustomer(tx, { name: "Mario Rossi", phone: "+393330000101" });
      await upsertCustomer(tx, { firstName: "Anna", lastName: "de Luca", phone: "+393330000102" });
      await upsertCustomer(tx, { name: "Luca Bianchi", phone: "+393330000103" });
      await upsertCustomer(tx, { phone: "+393330000104" });
      await upsertCustomer(tx, { name: "Giulia Della Valle", phone: "+393330000105" });
      await upsertCustomer(tx, { firstName: "Sara", lastName: "D'Amico", phone: "+393330000106" });
      return tx.query<{ name: string | null; first_name: string | null; last_name: string | null }>(
        `select c.name, c.first_name, c.last_name from customers c order by ${SURNAME_ORDER}`);
    });
    expect(rows.map((r) => r.last_name)).toEqual(["Bianchi", "D'Amico", "de Luca", "Della Valle", "Rossi", null]);
    expect(rows[2]).toEqual({ name: "Anna de Luca", first_name: "Anna", last_name: "de Luca" });
  });
});
