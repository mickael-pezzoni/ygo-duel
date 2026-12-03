/**
 * Duel complet entre deux joueurs automatiques (réponse immédiate), au-dessus de DuelSession.
 */
import type { DuelConfig, DuelEngine, DuelMessage, DuelResponse } from "../engine/DuelEngine.ts";
import type { Player, SelectRequest } from "../players/Player.ts";
import { DuelSession, type DuelResult } from "./DuelSession.ts";
import type { DuelView } from "./DuelView.ts";

export type { DuelResult } from "./DuelSession.ts";

export interface DuelHooks {
  /** Chaque message du moteur (sauf les demandes de choix, voir onDecision). */
  onMessage?(msg: DuelMessage, view: DuelView): void;
  /** Chaque demande de choix et la réponse du joueur. */
  onDecision?(request: SelectRequest, response: DuelResponse, view: DuelView): void;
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
  const hooks = options.hooks ?? {};
  const session = new DuelSession(engine, config, {
    maxTurns: options.maxTurns ?? 50,
    maxRetries: options.maxRetries,
    onMessage(msg, view) {
      for (const p of players) p.observe?.(msg, view);
      hooks.onMessage?.(msg, view);
    },
  });
  try {
    while (true) {
      const step = session.advance();
      if (step.kind === "end") return step.result;
      const { request } = step;
      for (const p of players) p.observe?.(request, session.view);
      const response = players[request.player]!.respond(request, session.view);
      hooks.onDecision?.(request, response, session.view);
      session.respond(response);
    }
  } finally {
    session.close();
  }
}
