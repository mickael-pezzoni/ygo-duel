/** Règles de construction d'un deck (Master Rule) et utilitaires de l'éditeur. */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import type { DeckInfo } from "../protocol.ts";

export type Section = "main" | "extra" | "side";

export const LIMITS = { mainMin: 40, mainMax: 60, extraMax: 15, sideMax: 15, copies: 3 } as const;

const EXTRA_TYPES = OcgType.FUSION | OcgType.SYNCHRO | OcgType.XYZ | OcgType.LINK;

/** Monstre de l'Extra Deck (Fusion, Synchro, Xyz, Lien). */
export const isExtraDeck = (type: number) => (type & EXTRA_TYPES) !== 0;

/** Exemplaires d'une carte dans tout le deck (Main + Extra + Side). */
export function copies(deck: DeckInfo, code: number): number {
  return [...deck.main, ...deck.extra, ...(deck.side ?? [])].filter((c) => c === code).length;
}

/** Contraintes d'un format (voir useFormat) : exemplaires autorisés par carte, cartes autorisées. */
export interface CardLimits {
  limit(code: number): number;
  legal(code: number): boolean;
}
const NO_FORMAT: CardLimits = { limit: () => LIMITS.copies, legal: () => true };

/** Ajoute une carte ; renvoie le nouveau deck ou un message d'erreur. */
export function addCard(deck: DeckInfo, code: number, type: number, toSide: boolean, rules: CardLimits = NO_FORMAT): DeckInfo | string {
  if (!rules.legal(code)) return "Carte hors format : sortie après la période de ce format";
  const max = rules.limit(code);
  if (max === 0) return "Carte interdite dans ce format (banlist)";
  if (copies(deck, code) >= max) return max < LIMITS.copies ? `Banlist : ${max} exemplaire${max > 1 ? "s" : ""} au maximum` : `${max} exemplaires au maximum par carte`;
  if (toSide) {
    const side = deck.side ?? [];
    if (side.length >= LIMITS.sideMax) return `Side Deck plein (${LIMITS.sideMax} cartes)`;
    return { ...deck, side: [...side, code] };
  }
  if (isExtraDeck(type)) {
    if (deck.extra.length >= LIMITS.extraMax) return `Extra Deck plein (${LIMITS.extraMax} cartes)`;
    return { ...deck, extra: [...deck.extra, code] };
  }
  if (deck.main.length >= LIMITS.mainMax) return `Main Deck plein (${LIMITS.mainMax} cartes)`;
  return { ...deck, main: [...deck.main, code] };
}

export function removeCard(deck: DeckInfo, section: Section, code: number): DeckInfo {
  const list = section === "side" ? deck.side ?? [] : deck[section];
  const i = list.lastIndexOf(code);
  if (i < 0) return deck;
  const next = [...list.slice(0, i), ...list.slice(i + 1)];
  return { ...deck, [section]: next };
}

/** Problèmes qui rendent le deck non conforme (le duel reste possible). */
export function deckProblems(deck: DeckInfo, rules: CardLimits = NO_FORMAT): string[] {
  const out: string[] = [];
  if (deck.main.length < LIMITS.mainMin) out.push(`Main Deck : ${deck.main.length}/${LIMITS.mainMin} cartes minimum`);
  if (deck.main.length > LIMITS.mainMax) out.push(`Main Deck : ${LIMITS.mainMax} cartes maximum`);
  if (deck.extra.length > LIMITS.extraMax) out.push(`Extra Deck : ${LIMITS.extraMax} cartes maximum`);
  if ((deck.side ?? []).length > LIMITS.sideMax) out.push(`Side Deck : ${LIMITS.sideMax} cartes maximum`);
  const counts = new Map<number, number>();
  for (const c of [...deck.main, ...deck.extra, ...(deck.side ?? [])]) counts.set(c, (counts.get(c) ?? 0) + 1);
  let forbidden = 0, over = 0, outside = 0;
  for (const [code, n] of counts) {
    const max = rules.limit(code);
    if (!rules.legal(code)) outside++;
    else if (max === 0) forbidden++;
    else if (n > max) over++;
  }
  if (forbidden) out.push(`${forbidden} carte(s) interdite(s)`);
  if (over) out.push(`${over} carte(s) au-delà de la limite${rules === NO_FORMAT ? ` de ${LIMITS.copies} exemplaires` : " (banlist)"}`);
  if (outside) out.push(`${outside} carte(s) hors format`);
  return out;
}

/** Contenu .ydk (format EDOPro / YGOPro). */
export function toYdk(deck: DeckInfo): string {
  return [
    `#created by ygo-duel — ${deck.name}`,
    "#main", ...deck.main.map(String),
    "#extra", ...deck.extra.map(String),
    "!side", ...(deck.side ?? []).map(String),
    "",
  ].join("\n");
}

/** Normalise pour la recherche : minuscules, sans accents. */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
