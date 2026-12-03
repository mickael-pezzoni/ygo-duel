/**
 * Duel piloté pas à pas : `advance()` fait tourner le moteur jusqu'à la prochaine
 * demande de choix (ou la fin), `respond()` transmet la réponse. Contrairement à
 * runDuel, rien n'oblige à répondre immédiatement : c'est ce qui permet à un humain
 * (interface, Web Worker) de prendre son temps.
 */
import { OcgMessageType } from "@n1xx1/ocgcore-wasm";
import type { DuelConfig, DuelEngine, DuelMessage, DuelResponse } from "../engine/DuelEngine.ts";
import { isSelectRequest, type SelectRequest } from "../players/Player.ts";
import { DuelView } from "./DuelView.ts";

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

export type DuelStep =
  | { kind: "request"; request: SelectRequest; /** true si le moteur a refusé la réponse précédente. */ retry: boolean }
  | { kind: "end"; result: DuelResult };

export interface DuelSessionOptions {
  /** Le duel s'arrête avant le début du tour maxTurns + 1 (défaut : aucune limite). */
  maxTurns?: number;
  /** Nombre de réponses refusées (RETRY) tolérées d'affilée avant d'abandonner. */
  maxRetries?: number;
  /** Chaque message du moteur, dans l'ordre (sauf les demandes de choix). */
  onMessage?(msg: DuelMessage, view: DuelView): void;
}

export class DuelSession {
  readonly view: DuelView;
  private readonly maxTurns: number;
  private readonly maxRetries: number;
  private pending: SelectRequest | null = null;
  private awaitingResponse = false;
  private result: DuelResult | null = null;
  private winner: { player: 0 | 1; reason: number } | null = null;
  private turnLimitReached = false;
  private consecutiveRetries = 0;
  private totalRetries = 0;
  private decisions = 0;

  constructor(private readonly engine: DuelEngine, config: DuelConfig, private readonly options: DuelSessionOptions = {}) {
    this.maxTurns = options.maxTurns ?? Infinity;
    this.maxRetries = options.maxRetries ?? 20;
    engine.create(config);
    this.view = new DuelView(engine, config.startingLP);
  }

  /** Demande en attente de réponse (null si aucune). */
  get request(): SelectRequest | null {
    return this.awaitingResponse ? this.pending : null;
  }

  /** Fait avancer le duel jusqu'à la prochaine demande ou la fin. */
  advance(): DuelStep {
    if (this.result) return { kind: "end", result: this.result };
    if (this.awaitingResponse && this.pending) return { kind: "request", request: this.pending, retry: false };

    let retry = false;
    try {
      while (true) {
        const status = this.engine.process();
        for (const msg of this.engine.messages()) {
          if (msg.type === OcgMessageType.NEW_TURN && this.view.turn + 1 > this.maxTurns) {
            this.turnLimitReached = true;
            return this.finish();
          }
          this.view.observe(msg);
          if (msg.type === OcgMessageType.WIN) this.winner = { player: msg.player as 0 | 1, reason: msg.reason };
          if (msg.type === OcgMessageType.RETRY) {
            retry = true;
            this.totalRetries++;
            if (++this.consecutiveRetries > this.maxRetries) {
              throw new Error(`Trop de réponses refusées pour la demande ${stringify(this.pending)}`);
            }
          } else if (isSelectRequest(msg)) {
            this.pending = msg;
            if (!retry) this.consecutiveRetries = 0;
            continue;
          }
          this.options.onMessage?.(msg, this.view);
        }

        if (status === "end" || this.winner) return this.finish();
        if (status === "waiting") {
          if (!this.pending) throw new Error("Le moteur attend une réponse mais aucune demande n'a été reçue");
          this.awaitingResponse = true;
          return { kind: "request", request: this.pending, retry };
        }
      }
    } catch (err) {
      this.engine.destroy();
      throw err;
    }
  }

  respond(response: DuelResponse): void {
    if (!this.awaitingResponse || !this.pending) throw new Error("Aucune demande en attente");
    this.awaitingResponse = false;
    this.decisions++;
    this.engine.respond(response);
  }

  /** Arrête le duel (s'il est en cours) et libère le moteur. */
  close(): void {
    if (!this.result) this.finish();
    this.engine.destroy();
  }

  /** Fin du duel : le moteur reste interrogeable (état final du terrain) jusqu'à close(). */
  private finish(): DuelStep {
    this.awaitingResponse = false;
    this.result = {
      winner: this.winner?.player ?? null,
      reason: this.winner?.reason ?? null,
      turnLimitReached: this.turnLimitReached,
      turns: this.view.turn,
      lp: [this.view.lp(0), this.view.lp(1)],
      decisions: this.decisions,
      retries: this.totalRetries,
    };
    return { kind: "end", result: this.result };
  }
}

function stringify(value: unknown): string {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}
