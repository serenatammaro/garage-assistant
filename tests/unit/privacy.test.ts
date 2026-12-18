import { describe, it, expect, beforeEach } from "vitest";
import { withSystem, withTenant, one } from "@/lib/db";
import { exportCustomerData, eraseCustomer, eraseByPhone, exportByPhone } from "@/lib/privacy";
import { audit } from "@/lib/history";
import { startConversation, handleCustomerMessage } from "@/lib/ai/receptionist";
import { freshDemo } from "./helpers";

let tenantId: string;
let otherTenantId: string;
const PHONE = "+393331112233";

async function bookViaChat() {
  // Leaves a customer, vehicle, interaction with messages and a callback behind.
  const conv = await startConversation({ tenantId, channel: "whatsapp", callerNumber: PHONE });
  for (const text of ["Sento un rumore strano quando freno", "Gino", "Prova", "sì", "Fiat Panda ZZ999ZZ", "sì"]) {
    const r = await handleCustomerMessage({ tenantId, interactionId: conv.interactionId, text });
    if (r.end) break;
  }
  return conv.interactionId;
}

describe("GDPR: customer export and erasure", () => {
  beforeEach(async () => {
    ({ tenantId, otherTenantId } = await freshDemo());
  });

  it("exports everything linked to a customer and erases it, keeping appointments anonymous", async () => {
    const c = await withTenant(tenantId, (tx) => one<{ id: string; phone: string }>(tx, "select c.id, c.phone from customers c where exists (select 1 from appointments a where a.customer_id = c.id) limit 1"));
    const exp = await withTenant(tenantId, (tx) => exportCustomerData(tx, c!.id));
    expect(exp!.customer).toBeTruthy();
    expect(exp!.appointments.length).toBeGreaterThan(0);
    const nAppts = exp!.appointments.length;

    await withTenant(tenantId, (tx) => eraseCustomer(tx, c!.id));
    const left = await withTenant(tenantId, async (tx) => ({
      customer: await one(tx, "select 1 from customers where id = $1", [c!.id]),
      appts: await tx.query("select 1 from appointments where customer_id is null"),
      phoneHits: await tx.query(
        `select 1 from interactions where caller_number = $1
         union all select 1 from callbacks where phone = $1
         union all select 1 from outbound_messages where recipient = $1
         union all select 1 from notifications where position($1 in body) > 0`,
        [c!.phone],
      ),
    }));
    expect(left.customer).toBeNull();
    expect(left.appts.length).toBeGreaterThanOrEqual(nAppts);
    expect(left.phoneHits).toHaveLength(0);
  });

  it("phone-only request: exports and erases transcripts and callbacks of a caller who never booked", async () => {
    const iid = await bookViaChat();
    const exp = await withTenant(tenantId, (tx) => exportByPhone(tx, "333 111 2233"));
    expect(exp!.messages.length).toBeGreaterThan(0);
    expect(exp!.callbacks.length).toBeGreaterThan(0);
    expect(await withTenant(tenantId, (tx) => eraseByPhone(tx, "+39 333 111 2233"))).toBe(true);
    const msgs = await withTenant(tenantId, (tx) => tx.query("select 1 from interaction_messages where interaction_id = $1", [iid]));
    const cb = await withTenant(tenantId, (tx) => tx.query("select 1 from callbacks where name ilike '%Gino%' or phone = $1", [PHONE]));
    const it = await withTenant(tenantId, (tx) => one<{ caller_number: string | null }>(tx, "select caller_number from interactions where id = $1", [iid]));
    expect(msgs).toHaveLength(0);
    expect(cb).toHaveLength(0);
    expect(it!.caller_number).toBeNull();
  });

  it("cannot export or erase another workshop's customer", async () => {
    const foreign = await withTenant(otherTenantId, (tx) => one<{ id: string }>(tx, "select id from customers limit 1"));
    expect(await withTenant(tenantId, (tx) => exportCustomerData(tx, foreign!.id))).toBeNull();
    expect(await withTenant(tenantId, (tx) => eraseCustomer(tx, foreign!.id))).toBe(false);
    expect(await withTenant(otherTenantId, (tx) => one(tx, "select 1 from customers where id = $1", [foreign!.id]))).toBeTruthy();
  });

  it("audit log is append-only for the application role", async () => {
    await withTenant(tenantId, (tx) => audit(tx, { type: "system" }, "test.event", "tenant", tenantId));
    await expect(withTenant(tenantId, (tx) => tx.query("delete from audit_log"))).rejects.toThrow();
    await expect(withTenant(tenantId, (tx) => tx.query("update audit_log set action = 'x'"))).rejects.toThrow();
    const n = await withSystem((tx) => one<{ n: number }>(tx, "select count(*)::int n from audit_log where tenant_id = $1 and action = 'test.event'", [tenantId]));
    expect(n!.n).toBe(1);
  });
});
