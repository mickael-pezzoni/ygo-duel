/**
 * Chargement commun aux scripts en ligne de commande (Node) : données, moteur,
 * connaissance des cartes, decks.
 */
import { join } from "node:path";
import { OcgcoreEngine } from "../engine/OcgcoreEngine.ts";
import { loadCreateCoreNode } from "../engine/nodeCore.ts";
import type { DuelConfig, DeckList } from "../engine/DuelEngine.ts";
import { loadCardDatabase, loadDeck, loadScripts } from "../data/loadFromDisk.ts";
import type { CardDatabase } from "../data/CardDatabase.ts";
import type { ScriptStore } from "../data/ScriptStore.ts";
import { CardKnowledge } from "../players/heuristic/CardKnowledge.ts";
import { createRng } from "../players/rng.ts";

export const ROOT = join(import.meta.dirname, "../..");
export const DATA = join(ROOT, "data");
export const DEFAULT_DECKS = [join(ROOT, "decks/yuya-2016.ydk"), join(ROOT, "decks/link-strike-2017.ydk")] as const;

export interface Resources {
  cards: CardDatabase;
  scripts: ScriptStore;
  knowledge: CardKnowledge;
  engine: OcgcoreEngine;
  decks: [DeckList, DeckList];
  loadMs: number;
}

export async function loadResources(deckPaths: readonly [string, string]): Promise<Resources> {
  const t0 = performance.now();
  const [cards, scripts, deck1, deck2, engine] = await Promise.all([
    loadCardDatabase(join(DATA, "cards.cdb")),
    loadScripts(join(DATA, "CardScripts")),
    loadDeck(deckPaths[0]),
    loadDeck(deckPaths[1]),
    loadCreateCoreNode().then((createCore) => OcgcoreEngine.init(createCore)),
  ]);
  for (const code of [...deck1.main, ...deck1.extra, ...deck2.main, ...deck2.extra]) {
    if (!cards.get(code)) throw new Error(`Carte ${code} absente de cards.cdb`);
  }
  const knowledge = new CardKnowledge(cards, scripts.scriptReader, () => [...cards.all()].map((c) => c.data));
  return { cards, scripts, knowledge, engine, decks: [deck1, deck2], loadMs: Math.round(performance.now() - t0) };
}

/** Configuration de duel déterministe pour une graine donnée. */
export function duelConfig(res: Resources, seed: number, onLog?: DuelConfig["onLog"]): DuelConfig {
  const rng = createRng(seed);
  const u64 = () => (BigInt(Math.floor(rng() * 2 ** 32)) << 32n) | BigInt(Math.floor(rng() * 2 ** 32)) | 1n;
  return {
    seed: [u64(), u64(), u64(), u64()],
    decks: res.decks,
    cardReader: res.cards.cardReader,
    scriptReader: res.scripts.scriptReader,
    onLog,
  };
}
