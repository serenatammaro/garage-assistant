/**
 * Text-to-speech helpers. Shared by the browser phone simulator and, later, by any real
 * voice provider adapter: what is shown on screen stays unchanged, only what is spoken
 * is adapted.
 */

const DIGITS = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove"];

/** Spells one group of digits: "347" → "tre quattro sette". */
function spell(group: string): string {
  return [...group].map((d) => DIGITS[Number(d)]).join(" ");
}

/**
 * Phone numbers are read digit by digit, with a short pause between groups, so the caller
 * hears "tre quattro sette, uno due tre…" instead of "trecentoquarantasette…".
 * Only sequences with at least 6 digits are touched: times (09:00), days and prices are not.
 */
export function forSpeech(text: string): string {
  return text.replace(/\+?\d[\d ]{4,}\d/g, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 6) return m;
    const prefix = m.startsWith("+") ? "più " : "";
    const groups = m.replace(/^\+/, "").trim().split(/ +/);
    return prefix + groups.map(spell).join(", ");
  });
}
