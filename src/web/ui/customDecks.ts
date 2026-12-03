/**
 * Decks importés par l'utilisateur (.ydk), gardés dans le stockage local du navigateur.
 * Le stockage peut être indisponible (navigation privée…) : tout est protégé.
 */
import { parseYdk } from "../../data/ydk.ts";
import type { DeckInfo } from "../protocol.ts";

const KEY = "ygo.customDecks.v1";

export function loadCustomDecks(): DeckInfo[] {
  try {
    const raw = localStorage.getItem(KEY);
    const decks = raw ? (JSON.parse(raw) as DeckInfo[]) : [];
    return Array.isArray(decks) ? decks.filter((d) => d && typeof d.id === "string" && Array.isArray(d.main)) : [];
  } catch {
    return [];
  }
}

export function saveCustomDecks(decks: DeckInfo[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(decks));
  } catch {
    // stockage indisponible : les decks restent valables pour cette session
  }
}

/** Construit un deck à partir du texte d'un .ydk ; null si aucune carte. */
export function deckFromYdk(name: string, text: string): DeckInfo | null {
  const list = parseYdk(text);
  if (list.main.length === 0 && list.extra.length === 0) return null;
  return { id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name, main: list.main, extra: list.extra };
}
