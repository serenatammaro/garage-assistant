import { describe, expect, it } from "vitest";
import { withOwnerName } from "@/lib/ai/owner-name";
import { TenantSettingsSchema } from "@/lib/tenants";

describe("owner name in replies", () => {
  it("replaces every form of 'il titolare'", () => {
    expect(withOwnerName("Ho avvisato subito il titolare, che la ricontatterà.", "Marco")).toBe("Ho avvisato subito Marco, che la ricontatterà.");
    expect(withOwnerName("La faccio richiamare dal titolare.", "Marco")).toBe("La faccio richiamare da Marco.");
    expect(withOwnerName("Lascio i dettagli al titolare.", "Marco")).toBe("Lascio i dettagli a Marco.");
    expect(withOwnerName("Serve una valutazione del titolare.", "Marco")).toBe("Serve una valutazione di Marco.");
    expect(withOwnerName("Meglio parlare con il titolare.", "Marco")).toBe("Meglio parlare con Marco.");
    expect(withOwnerName("Il titolare la richiamerà.", "Marco")).toBe("Marco la richiamerà.");
  });
  it("leaves the text alone without a name", () => {
    expect(withOwnerName("Ho avvisato il titolare.", "")).toBe("Ho avvisato il titolare.");
  });
  it("validates the setting", () => {
    expect(TenantSettingsSchema.parse({ owner_name: " Marco " }).owner_name).toBe("Marco");
    expect(() => TenantSettingsSchema.parse({ owner_name: "<b>" })).toThrow();
  });
});
