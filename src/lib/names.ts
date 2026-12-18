/** Helpers for people's names: first name and surname are stored separately. */

const PARTICLES = new Set(["de", "di", "da", "del", "della", "dello", "delle", "degli", "dal", "dalla", "lo", "la", "le", "van", "von", "mc"]);

/**
 * Splits a full name said or typed in one go ("Maria Grazia De Luca") into first name and surname.
 * The surname is the last word, keeping a preceding particle. It is a best guess: the owner can
 * correct it on the customer card.
 */
export function splitFullName(full: string): { firstName: string | null; lastName: string | null } {
  const w = full.trim().split(/\s+/).filter(Boolean);
  if (w.length === 0) return { firstName: null, lastName: null };
  if (w.length === 1) return { firstName: null, lastName: w[0] };
  const k = w.length >= 3 && PARTICLES.has(w[w.length - 2].toLowerCase()) ? 2 : 1;
  return { firstName: w.slice(0, w.length - k).join(" "), lastName: w.slice(w.length - k).join(" ") };
}

export function joinName(firstName?: string | null, lastName?: string | null): string | null {
  const s = [firstName, lastName].map((x) => x?.trim()).filter(Boolean).join(" ");
  return s || null;
}
