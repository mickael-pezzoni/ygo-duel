/**
 * Un joueur reçoit les demandes de choix du moteur et renvoie une réponse.
 * RandomPlayer est l'implémentation de base ; l'IA implémentera la même interface.
 */
import { OcgMessageType } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage, DuelResponse } from "../engine/DuelEngine.ts";
import type { DuelView } from "../game/DuelView.ts";

/** Types de messages qui attendent une réponse d'un joueur. */
export const SELECT_MESSAGE_TYPES = [
  OcgMessageType.SELECT_BATTLECMD,
  OcgMessageType.SELECT_IDLECMD,
  OcgMessageType.SELECT_EFFECTYN,
  OcgMessageType.SELECT_YESNO,
  OcgMessageType.SELECT_OPTION,
  OcgMessageType.SELECT_CARD,
  OcgMessageType.SELECT_CHAIN,
  OcgMessageType.SELECT_PLACE,
  OcgMessageType.SELECT_POSITION,
  OcgMessageType.SELECT_TRIBUTE,
  OcgMessageType.SORT_CHAIN,
  OcgMessageType.SELECT_COUNTER,
  OcgMessageType.SELECT_SUM,
  OcgMessageType.SELECT_DISFIELD,
  OcgMessageType.SORT_CARD,
  OcgMessageType.SELECT_UNSELECT_CARD,
  OcgMessageType.ANNOUNCE_RACE,
  OcgMessageType.ANNOUNCE_ATTRIB,
  OcgMessageType.ANNOUNCE_CARD,
  OcgMessageType.ANNOUNCE_NUMBER,
  OcgMessageType.ROCK_PAPER_SCISSORS,
] as const;

export type SelectRequest = Extract<DuelMessage, { type: (typeof SELECT_MESSAGE_TYPES)[number] }>;

const selectTypes: ReadonlySet<number> = new Set(SELECT_MESSAGE_TYPES);

export function isSelectRequest(message: DuelMessage): message is SelectRequest {
  return selectTypes.has(message.type);
}

export interface Player {
  readonly name: string;
  /** Appelé pour chaque message du duel (pour suivre l'état ; utile à l'IA). */
  observe?(message: DuelMessage, view: DuelView): void;
  /**
   * Choisit une réponse légale à la demande. `view` donne l'état de la partie
   * tel que ce joueur peut le voir (information adverse cachée masquée).
   */
  respond(request: SelectRequest, view: DuelView): DuelResponse;
}
