import { it, type Dict } from "./it";

const dictionaries: Record<string, Dict> = { it };

export function getDict(locale = "it"): Dict {
  return dictionaries[locale] ?? it;
}
export type { Dict };
