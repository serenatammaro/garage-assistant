import { describe, expect, it } from "vitest";
import { withSystem, withTenant } from "@/lib/db";
import { handleCustomerMessage, startConversation } from "@/lib/ai/receptionist";
import { redactForReview } from "@/lib/unrecognized";
import { freshDemo } from "./helpers";

describe("not-understood requests", () => {
  it("removes numbers, plates, e-mails and the stated name", () => {
    expect(redactForReview("Mi chiamo Paola Serena, il numero è 347 123 4567 e la targa AB 123 CD, mail paola@example.com"))
      .toBe("Mi chiamo [nome], il numero è [numero] e la targa [targa], mail [email]");
    expect(redactForReview("pratica assicurazione n. 20231234")).toBe("pratica assicurazione n. [numero]");
  });

  it("are collected for the superadmin (cleaned, not linked) and labelled for the workshop", async () => {
    const { tenantId } = await freshDemo();
    const { interactionId } = await startConversation({ tenantId, channel: "phone", callerNumber: "+393471112233" });
    for (const t of ["Volevo sapere della pratica 20231234 con l'assicurazione", "È per il sinistro di martedì", "Anna", "Galli", "sì", "non lo so"])
      await handleCustomerMessage({ tenantId, interactionId, text: t });
    const rows = await withSystem((tx) => tx.query<Record<string, any>>("select * from unrecognized_requests"));
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toBe("Volevo sapere della pratica [numero] con l'assicurazione");
    expect(Object.keys(rows[0])).not.toContain("interaction_id");
    const cb = await withTenant(tenantId, async (tx) => (await tx.query<Record<string, any>>("select * from callbacks where interaction_id = $1", [interactionId]))[0]);
    expect(cb.reason).toMatch(/^Non capita dall'assistente: /);
  });

  it("workshops cannot read the superadmin list", async () => {
    const { tenantId } = await freshDemo();
    await expect(withTenant(tenantId, (tx) => tx.query("select * from unrecognized_requests"))).rejects.toThrow();
  });
});
