/**
 * Replaces "il titolare" in the assistant's replies with the owner's name set in the settings
 * ("Ho avvisato subito il titolare" → "Ho avvisato subito Marco"). Without a name the text is unchanged.
 */
export function withOwnerName(text: string, ownerName: string | null | undefined): string {
  const n = ownerName?.trim();
  if (!n) return text;
  return text
    .replace(/\bdal titolare\b/g, `da ${n}`)
    .replace(/\bal titolare\b/g, `a ${n}`)
    .replace(/\bdel titolare\b/g, `di ${n}`)
    .replace(/\bcon il titolare\b/g, `con ${n}`)
    .replace(/\b[Ii]l titolare\b/g, n);
}
