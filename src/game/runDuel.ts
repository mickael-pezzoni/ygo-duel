/**
 * Boucle de duel : fait avancer le moteur, transmet les messages aux joueurs et
 * leur demande une réponse quand le moteur attend un choix.
 */
import { OcgMessageType } from "@n1xx1/ocgcore-wasm";
import type { DuelConfig, DuelEngine, DuelMessage, DuelResponse } from "../engine/DuelEngine.ts";
import { isSelectRequest, type Player, type SelectRequest } from "../players/Player.ts";
import { DuelView } from "./DuelView.ts";

export interface DuelHooks {
  /** Chaque message du moteur (sauf les demandes de choix, voir onDecision). */
  onMessage?(msg: DuelMessage, view: DuelView): void;
  /** Chaque demande de choix et la réponse du joueur. */
  onDecision?(request: SelectRequest, response: DuelResponse, view: DuelView): void;
}

export interface DuelResult {
  /** Joueur gagnant, ou null (limite de tours atteinte ou match nul). */
  winner: 0 | 1 | null;
  /** Raison de la victoire (code moteur), si victoire. */
  reason: number | null;
  /** true si le duel a été interrompu par la limite de tours. */
  turnLimitReached: boolean;
  turns: number;
  lp: [number, number];
  decisions: number;
  /** Réponses refusées par le moteur (RETRY) : devrait rester à 0 avec des joueurs corrects. */
  retries: number;
}

export interface RunDuelOptions {
  maxTurns?: number;
  hooks?: DuelHooks;
  /** Nombre de réponses refusées (RETRY) tolérées d'affilée avant d'abandonner. */
  maxRetries?: number;
}

export function runDuel(
  engine: DuelEngine,
  config: DuelConfig,
  players: readonly [Player, Player],
  options: RunDuelOptions = {},
): DuelResult {
  const maxTurns = options.maxTurns ?? 50;
  const maxRetries = options.maxRetries ?? 20;
  const hooks = options.hooks ?? {};

  engine.create(config);
  const view = new DuelView(engine, config.startingLP);
  let winner: { player: 0 | 1; reason: number } | null = null;
  let turnLimitReached = false;
  let pending: SelectRequest | null = null;
  let retries = 0;
  let totalRetries = 0;
  let decisions = 0;

  try {
    duel: while (true) {
      const status = engine.process();

      for (const msg of engine.messages()) {
        if (msg.type === OcgMessageType.NEW_TURN && view.turn + 1 > maxTurns) {
          turnLimitReached = true;
          break duel;
        }
        view.observe(msg);
        for (const p of players) p.observe?.(msg, view);

        if (msg.type === OcgMessageType.WIN) winner = { player: msg.player as 0 | 1, reason: msg.reason };
        if (msg.type === OcgMessageType.RETRY) {
          totalRetries++;
          if (++retries > maxRetries) {
            throw new Error(`Trop de réponses refusées pour la demande ${stringify(pending)}`);
          }
        } else if (isSelectRequest(msg)) {
          pending = msg;
          retries = 0;
          continue;
        }
        hooks.onMessage?.(msg, view);
      }

      if (status === "end" || winner) break;
      if (status === "waiting") {
        if (!pending) throw new Error("Le moteur attend une réponse mais aucune demande n'a été reçue");
        const response = players[pending.player]!.respond(pending, view);
        decisions++;
        hooks.onDecision?.(pending, response, view);
        engine.respond(response);
      }
    }
  } finally {
    engine.destroy();
  }

  return {
    winner: winner?.player ?? null,
    reason: winner?.reason ?? null,
    turnLimitReached,
    turns: view.turn,
    lp: [view.lp(0), view.lp(1)],
    decisions,
    retries: totalRetries,
  };
}

function stringify(value: unknown): string {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}
