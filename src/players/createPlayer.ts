import type { Player } from "./Player.ts";
import { RandomPlayer } from "./RandomPlayer.ts";
import { HeuristicPlayer } from "./heuristic/HeuristicPlayer.ts";
import { SimulationPlayer } from "./simulation/SimulationPlayer.ts";
import type { DuelEngine } from "../engine/DuelEngine.ts";
import type { CardKnowledge } from "./heuristic/CardKnowledge.ts";
import { createRng } from "./rng.ts";

export const PLAYER_KINDS = ["random", "heuristic", "simulation"] as const;
export type PlayerKind = (typeof PLAYER_KINDS)[number];

const LABELS: Record<PlayerKind, string> = { random: "Aléatoire", heuristic: "Heuristique", simulation: "Simulation" };

export function isPlayerKind(value: string): value is PlayerKind {
  return (PLAYER_KINDS as readonly string[]).includes(value);
}

/** `engine` : moteur du duel réel, requis par l'IA « simulation » (qui le copie pour essayer ses coups). */
export function createPlayer(kind: PlayerKind, seed: number, knowledge: CardKnowledge, engine?: DuelEngine, simulation?: { horizon?: number; hideCards?: boolean; worlds?: number; margin?: number; planDepth?: number; planWidth?: number; evaluator?: "hand" | "learned"; skipAttackMargin?: number }): Player {
  const rng = createRng(seed);
  const name = LABELS[kind];
  if (kind === "simulation") {
    if (!engine) throw new Error("L'IA « simulation » a besoin du moteur du duel");
    return new SimulationPlayer({ name, knowledge, rng, engine, ...simulation });
  }
  if (kind === "heuristic") return new HeuristicPlayer({ name, knowledge, rng });
  return new RandomPlayer({ name, rng, catalog: () => knowledge.catalog() });
}
