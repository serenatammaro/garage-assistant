import { describe, expect, it } from "vitest";
import { forSpeech } from "@/lib/speech";

describe("forSpeech", () => {
  it("reads a phone number digit by digit, group by group", () => {
    expect(forSpeech("Il numero da cui mi contatta è 347 123 4567. Posso usarlo?")).toBe(
      "Il numero da cui mi contatta è tre quattro sette, uno due tre, quattro cinque sei sette. Posso usarlo?",
    );
  });
  it("handles an international prefix and an unspaced number", () => {
    expect(forSpeech("+39 051 0000000")).toBe("più tre nove, zero cinque uno, zero zero zero zero zero zero zero");
    expect(forSpeech("3471234567")).toBe("tre quattro sette uno due tre quattro cinque sei sette");
  });
  it("leaves times, dates and short numbers alone", () => {
    const t = "1) venerdì 18 dicembre alle 09:00; 2) sabato 19 dicembre alle 14:00. Costo 120 euro.";
    expect(forSpeech(t)).toBe(t);
  });
});
