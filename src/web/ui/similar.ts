/**
 * Cartes « proches » d'une carte absente de notre base (deck en ligne trop récent) : mêmes mots
 * dans le nom (en français comme en anglais), les mots rares comptant plus que les mots courants,
 * l'archétype (début du nom) davantage encore, et les noms cités entre guillemets dans son texte.
 * Seules les cartes de la même famille sont proposées (Extra Deck, Magie, Piège ou monstre).
 */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import type { CatalogCard, MissingCard } from "../protocol.ts";
import { fold, isExtraDeck } from "./deckRules.ts";

const STOP = new Set([
  "the", "of", "and", "with", "from", "for", "card", "cards", "monster", "monsters",
  "les", "des", "une", "aux", "pour", "avec", "dans", "carte", "cartes", "monstre", "monstres",
]);

const words = (s: string): string[] =>
  fold(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));

type Family = "extra" | "spell" | "trap" | "monster";
function familyOfKind(kind: string): Family | null {
  if (/spell/i.test(kind)) return "spell";
  if (/trap/i.test(kind)) return "trap";
  if (/fusion|synchro|xyz|link/i.test(kind)) return "extra";
  if (/monster/i.test(kind)) return "monster";
  return null;
}
function familyOf(type: number): Family {
  if (type & OcgType.SPELL) return "spell";
  if (type & OcgType.TRAP) return "trap";
  return isExtraDeck(type) ? "extra" : "monster";
}

/** Rareté de chaque mot dans le catalogue (calculée une fois). */
let idfCache: { catalog: CatalogCard[]; idf: Map<string, number>; tokens: Map<number, Set<string>> } | null = null;
function index(catalog: CatalogCard[]) {
  if (idfCache?.catalog === catalog) return idfCache;
  const df = new Map<string, number>();
  const tokens = new Map<number, Set<string>>();
  for (const c of catalog) {
    const set = new Set([...words(c.name), ...words(c.nameEn)]);
    tokens.set(c.code, set);
    for (const w of set) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  for (const [w, n] of df) idf.set(w, Math.log(catalog.length / n));
  idfCache = { catalog, idf, tokens };
  return idfCache;
}

export function similarCards(missing: MissingCard, catalog: CatalogCard[], limit = 30): CatalogCard[] {
  const { idf, tokens } = index(catalog);
  const family = familyOfKind(missing.kind);
  // Mots du nom (poids plein), puis des noms cités dans le texte (« "Elemental HERO" » : demi-poids).
  const weights = new Map<string, number>();
  for (const w of [...words(missing.nameEn), ...words(missing.name)]) weights.set(w, 1);
  const quotes: string[] = [];
  for (const quoted of missing.desc.matchAll(/["“«]\s*([^"”»]{3,60}?)\s*["”»]/g)) {
    quotes.push(fold(quoted[1]!));
    for (const w of words(quoted[1]!)) if (!weights.has(w)) weights.set(w, 0.5);
  }
  if (!weights.size) return [];
  // Archétype : les deux premiers mots du nom, dans l'ordre.
  const head = words(missing.nameEn || missing.name).slice(0, 2).join(" ");
  const scored: [CatalogCard, number][] = [];
  for (const c of catalog) {
    if (family && familyOf(c.type) !== family) continue;
    const mine = tokens.get(c.code)!;
    let score = 0;
    for (const [w, weight] of weights) if (mine.has(w)) score += weight * (idf.get(w) ?? 0);
    if (score <= 0) continue;
    const en = fold(c.nameEn), fr = fold(c.name);
    if (head.includes(" ") && (en.includes(head) || fr.includes(head))) score *= 1.5;
    // Carte nommée telle quelle dans le texte (« "Dark Magician" ») : en tête.
    for (const q of quotes) if (en === q || fr === q) score += 12; else if (en.includes(q) || fr.includes(q)) score += 4;
    scored.push([c, score]);
  }
  return scored.sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name)).slice(0, limit).map(([c]) => c);
}
