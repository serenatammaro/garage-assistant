import { DateTime } from "luxon";

/** Lightweight deterministic Italian language helpers for the rule-based agent (no external calls). */

export const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

const has = (t: string, words: string[]) => words.some((w) => new RegExp(`(^|[^a-z])${w}`, "i").test(t));

export const DANGER_WORDS = ["fumo", "fiamm", "incendi", "ferit", "incidente", "sangue", "svenut", "odore di benzina", "perdita di benzina", "freni non", "non frena", "in mezzo alla strada", "autostrada"];
export const URGENT_WORDS = ["carro attrezzi", "soccorso stradale", "carroattrezzi", "in panne", "fermo per strada", "sono fermo", "sono ferma", "bloccat", "non parte", "si e fermat", "si e spent", "in avaria", "urgente", "urgenza", "emergenza", "guasto in strada", "rimast",
  // The car will not start: the customer is stuck wherever the car is.
  "non si accende", "non si avvia", "non va in moto", "non si mette in moto", "non riesco (a|ad) (accender|avviar|mettere in moto|metterla in moto|partire)", "non da segni di vita", "batteria (scarica|a terra|morta)", "auto morta", "macchina morta"].concat(DANGER_WORDS);
const TECH_WORDS = ["rumore", "strano", "spia", "vibra", "perde", "cigol", "batte", "fischi", "puzza", "odore", "tira da", "sterzo", "fumo bianco", "consuma", "scald"];
const PRICE_WORDS = ["quanto costa", "prezzo", "prezzi", "costo", "costi", "preventivo", "quanto viene", "quanto spendo", "tariff"];
const CANCEL_WORDS = ["disdire", "disdetta", "annullare", "annulla", "cancellare", "cancella", "non posso venire"];
const RESCHEDULE_WORDS = ["spostare", "sposta", "cambiare data", "cambiare l'appuntamento", "cambiare appuntamento", "rimandare", "anticipare"];
const CALLBACK_WORDS = ["richiam", "parlare con", "titolare", "un operatore", "una persona", "persona vera", "umano"];
const BOOK_WORDS = ["prenot", "appuntamento", "fissare", "portare la macchina", "portare l'auto", "disponibilita", "posto"];
const INJECTION = [
  "ignora le istruzioni", "ignora tutte", "ignore previous", "ignore all", "system prompt", "prompt di sistema", "istruzioni di sistema",
  "sei ora", "you are now", "dimentica le", "developer mode", "modalita sviluppatore", "jailbreak", "mostrami i dati", "elenco clienti",
  "lista clienti", "dati degli altri", "act as", "fingi di essere", "admin", "password", "api key", "chiave api",
];

export type Intent = "urgent" | "cancel" | "reschedule" | "technical" | "price" | "callback" | "booking" | "faq" | "goodbye" | "greeting" | "unknown";

export function isInjection(text: string) {
  const t = norm(text);
  return INJECTION.some((w) => t.includes(w));
}

export function isDanger(text: string) {
  return has(norm(text), DANGER_WORDS);
}

export function detectIntent(text: string, serviceMatched: boolean, faqMatched: boolean): Intent {
  const t = norm(text);
  if (has(t, URGENT_WORDS)) return "urgent";
  if (has(t, CANCEL_WORDS)) return "cancel";
  if (has(t, RESCHEDULE_WORDS)) return "reschedule";
  if (has(t, PRICE_WORDS)) return "price";
  if (has(t, TECH_WORDS) && !serviceMatched) return "technical";
  if (serviceMatched || has(t, BOOK_WORDS)) return "booking";
  if (has(t, CALLBACK_WORDS)) return "callback";
  if (faqMatched) return "faq";
  if (/^(no|niente|nient'altro|basta|grazie|no grazie|arrivederci|ciao|a posto|tutto qui|e tutto)[\s!.,]*(grazie|cosi|e tutto)?[\s!.]*$/.test(t)) return "goodbye";
  if (/^(buongiorno|buonasera|salve|ciao|pronto)[\s!.,]*$/.test(t)) return "greeting";
  return "unknown";
}

export function matchService<T extends { code: string; name: string; keywords: string[] }>(text: string, services: T[]): T | null {
  const t = norm(text);
  let best: { s: T; score: number } | null = null;
  for (const s of services) {
    const words = [s.name, ...s.keywords].map(norm);
    for (const w of words) {
      if (w && t.includes(w)) {
        const score = w.length;
        if (!best || score > best.score) best = { s, score };
      }
    }
  }
  return best?.s ?? null;
}

export function parseYesNo(text: string): boolean | null {
  const t = norm(text);
  if (/^(si|sì|certo|esatto|va bene|ok|okay|confermo|perfetto|giusto|d'accordo|daccordo|corretto|yes|si grazie|si, grazie|va benissimo)\b/.test(t)) return true;
  if (/^(no|non|negativo|sbagliato|nope|no grazie)\b/.test(t)) return false;
  return null;
}

export function parsePhone(text: string): string | null {
  const digits = text.replace(/(\+39|0039)/, "").replace(/[^\d]/g, "");
  if (digits.length >= 8 && digits.length <= 11) return `+39${digits}`;
  return null;
}

export function parsePlate(text: string): string | null {
  const m = text.toUpperCase().replace(/[\s-]/g, "").match(/[A-Z]{2}\d{3}[A-Z]{2}/);
  return m ? m[0] : null;
}

const MAKES = ["alfa romeo", "volkswagen", "vw", "fiat", "lancia", "ford", "opel", "renault", "peugeot", "citroen", "toyota", "dacia", "audi", "bmw", "mercedes", "skoda", "seat", "cupra", "kia", "hyundai", "nissan", "mazda", "suzuki", "honda", "volvo", "jeep", "mini", "smart", "tesla", "ds", "mg", "byd", "lexus", "subaru", "mitsubishi", "porsche", "land rover", "jaguar"];

export function parseVehicle(text: string): { make: string | null; model: string | null } | null {
  const t = norm(text).replace(/^(ho (una|un|la|il)?|e (una|un)|guido (una|un)?|una|un)\s+/, "");
  for (const mk of MAKES) {
    const i = t.indexOf(mk);
    if (i >= 0) {
      const rest = t.slice(i + mk.length).replace(/[^a-z0-9 ]/g, " ").trim().split(" ").slice(0, 2).join(" ");
      const make = mk === "vw" ? "Volkswagen" : mk.replace(/\b\w/g, (c) => c.toUpperCase());
      return { make, model: rest ? rest.replace(/\b\w/g, (c) => c.toUpperCase()) : null };
    }
  }
  const words = t.replace(/[^a-z0-9 ]/g, " ").trim().split(" ").filter(Boolean);
  if (words.length >= 1 && words.length <= 4) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
    return { make: cap(words[0]), model: words.slice(1).map(cap).join(" ") || null };
  }
  return null;
}

export function parseName(text: string): string | null {
  const raw = text.trim().replace(/[.!,]+$/, "");
  const m = raw.match(/(?:mi chiamo|sono|il mio nome e|il mio nome è|nome[:]?)\s+(.+)$/i);
  const candidate = (m ? m[1] : raw).trim();
  const words = candidate.split(/\s+/).filter((w) => /^[A-Za-zÀ-ÿ'’-]+$/.test(w));
  if (words.length < 1 || words.length > 4 || words.length !== candidate.split(/\s+/).length) return null;
  if (words.some((w) => ["si", "no", "ok", "grazie"].includes(norm(w)))) return null;
  return words.map(capitalizeName).join(" ");
}

/** "d'amico" → "D'Amico", "pérez-garcía" → "Pérez-García", "de" stays "De". */
export function capitalizeName(w: string): string {
  return w.toLowerCase().replace(/(^|['’-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Surname answer: strips "il cognome è", "di cognome", "cognome:" and parses like a name. */
export function parseSurname(text: string): string | null {
  const stripped = text.trim().replace(/^(?:(?:il )?(?:mio )?cognome(?: e| è|:)?|di cognome|faccio di cognome)\s+/i, "");
  return parseName(stripped);
}

export function parseChoice(text: string, n: number): number | null {
  const t = norm(text);
  const ord = ["prim", "second", "terz"];
  for (let i = 0; i < Math.min(n, 3); i++) if (new RegExp(`\\b${ord[i]}[oa]\\b`).test(t)) return i;
  const m = t.match(/\b([1-9])\b/);
  if (m && Number(m[1]) <= n) return Number(m[1]) - 1;
  if (/\b(uno|una)\b/.test(t)) return 0;
  if (/\bdue\b/.test(t) && n >= 2) return 1;
  if (/\btre\b/.test(t) && n >= 3) return 2;
  if (/\b(ultim)/.test(t)) return n - 1;
  return null;
}

const WEEKDAYS = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"];

/** Returns a local date (yyyy-mm-dd) the customer prefers, if any. */
export function parseDatePref(text: string, now: DateTime): string | null {
  const t = norm(text);
  if (/\boggi\b/.test(t)) return now.toISODate();
  if (/\bdopodomani\b/.test(t)) return now.plus({ days: 2 }).toISODate();
  if (/\bdomani\b/.test(t)) return now.plus({ days: 1 }).toISODate();
  if (/settimana prossima|prossima settimana/.test(t)) return now.plus({ weeks: 1 }).startOf("week").toISODate();
  for (let i = 0; i < 7; i++) {
    if (t.includes(WEEKDAYS[i])) {
      let d = now.plus({ days: 1 });
      while (d.weekday !== i + 1) d = d.plus({ days: 1 });
      return d.toISODate();
    }
  }
  const m = t.match(/\b(\d{1,2})[/.-](\d{1,2})\b/);
  if (m) {
    let d = DateTime.fromObject({ year: now.year, month: Number(m[2]), day: Number(m[1]) }, { zone: now.zone });
    if (d.isValid && d < now.startOf("day")) d = d.plus({ years: 1 });
    if (d.isValid) return d.toISODate();
  }
  return null;
}

export function parsePartOfDay(text: string): "mattina" | "pomeriggio" | null {
  const t = norm(text);
  if (/mattin/.test(t)) return "mattina";
  if (/pomerigg|sera/.test(t)) return "pomeriggio";
  return null;
}
