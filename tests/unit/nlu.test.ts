import { describe, expect, it } from "vitest";
import { detectIntent } from "@/lib/ai/nlu";

describe("detectIntent: car that will not start", () => {
  for (const s of [
    "Non si accende la macchina",
    "la mia auto non va in moto",
    "Stamattina non riesco ad accenderla",
    "credo di avere la batteria scarica",
    "La macchina non si avvia, cosa faccio?",
  ])
    it(`"${s}" is handled as urgent`, () => expect(detectIntent(s, false, false)).toBe("urgent"));

  it("ordinary booking is unaffected", () => {
    expect(detectIntent("vorrei prenotare un tagliando", true, false)).toBe("booking");
  });
});
