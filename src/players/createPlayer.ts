import type { Player } from "./Player.ts";
import { RandomPlayer } from "./RandomPlayer.ts";
import { HeuristicPlayer } from "./heuristic/HeuristicPlayer.ts";
import type { CardKnowledge } from "./heuristic/CardKnowledge.ts";
import { createRng } from "./rng.ts";

export const PLAYER_KINDS = ["random", "heuristic"] as const;
export type PlayerKind = (typeof PLAYER_KINDS)[number];

const LABELS: Record<PlayerKind, string> = { random: "Aléatoire", heuristic: "Heuristique" };

export function isPlayerKind(value: string): value is PlayerKind {
  return (PLAYER_KINDS as readonly string[]).includes(value);
}

export function createPlayer(kind: PlayerKind, seed: number, knowledge: CardKnowledge): Player {
  const rng = createRng(seed);
  const name = LABELS[kind];
  if (kind === "heuristic") return new HeuristicPlayer({ name, knowledge, rng });
  return new RandomPlayer({ name, rng, catalog: () => knowledge.catalog() });
}
