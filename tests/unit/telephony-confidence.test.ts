import { describe, expect, it } from "vitest";
import { isClearShortAnswer } from "@/lib/integrations/telephony";

describe("low-confidence speech", () => {
  it("accepts a short clear yes/no", () => {
    expect(isClearShortAnswer("sì", 0.3)).toBe(true);
    expect(isClearShortAnswer("Sì.", 0.2)).toBe(true);
    expect(isClearShortAnswer("no", 0.25)).toBe(true);
    expect(isClearShortAnswer("sì certo", 0.3)).toBe(true);
  });
  it("still asks to repeat anything else, or when confidence is very low", () => {
    expect(isClearShortAnswer("vorrei prenotare un tagliando", 0.3)).toBe(false);
    expect(isClearShortAnswer("Mario Rossi", 0.3)).toBe(false);
    expect(isClearShortAnswer("sì", 0.05)).toBe(false);
  });
});
