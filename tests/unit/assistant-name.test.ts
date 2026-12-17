import { describe, expect, it as test } from "vitest";
import { it as dict } from "@/i18n/it";
import { TenantSettingsSchema } from "@/lib/tenants";

describe("assistant name", () => {
  test("greeting introduces the assistant by name and still says it is automated", () => {
    const g = dict.agent.greeting("Officina Test", "Cristina");
    expect(g).toContain("Sono Cristina, l'assistente virtuale automatico dell'officina.");
    expect(dict.agent.greetingWeb("Officina Test", "Cristina")).toContain("Sono Cristina, l'assistente virtuale automatico di Officina Test.");
  });
  test("without a name the greeting is unchanged", () => {
    expect(dict.agent.greeting("Officina Test")).toContain("Sono l'assistente virtuale automatico dell'officina.");
  });
  test("settings accept a plain name and reject odd input", () => {
    expect(TenantSettingsSchema.parse({ assistant_name: "  Cristina " }).assistant_name).toBe("Cristina");
    expect(TenantSettingsSchema.parse({}).assistant_name).toBe("");
    expect(() => TenantSettingsSchema.parse({ assistant_name: "<script>" })).toThrow();
    expect(() => TenantSettingsSchema.parse({ assistant_name: "x".repeat(31) })).toThrow();
  });
});
