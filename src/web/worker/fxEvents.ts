/**
 * Événements visuels : traduction des messages du moteur (déjà masqués pour
 * le joueur humain) en animations à jouer par l'interface.
 */
import { OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage } from "../../engine/DuelEngine.ts";
import type { FxEvent, FxRef } from "../protocol.ts";

const ref = (c: { controller: number; location: number; sequence: number }): FxRef =>
  ({ controller: c.controller, location: c.location, sequence: c.sequence });

const ON_FIELD = OcgLocation.MZONE | OcgLocation.SZONE;

/** L'événement visuel correspondant à ce message, ou null. */
export function fxFor(msg: DuelMessage): FxEvent | null {
  switch (msg.type) {
    case OcgMessageType.NEW_TURN:
      return { kind: "turn", player: msg.player };
    case OcgMessageType.NEW_PHASE:
      return { kind: "phase", phase: msg.phase };
    case OcgMessageType.DRAW:
      return { kind: "draw", player: msg.player, codes: msg.drawn.map((d) => d.code) };
    case OcgMessageType.MOVE: {
      // Les matériels Xyz qui changent de monstre et les cartes qui ne bougent pas ne s'animent pas.
      if ((msg.from.location & OcgLocation.OVERLAY) && (msg.to.location & OcgLocation.OVERLAY)) return null;
      if (msg.from.location === msg.to.location && msg.from.controller === msg.to.controller
        && msg.from.sequence === msg.to.sequence) return null;
      if ((msg.from.location as number) === 0) return null; // jetons créés : l'invocation s'en charge
      const leavesField = (msg.from.location & ON_FIELD) !== 0 && !(msg.from.location & OcgLocation.OVERLAY)
        && (msg.to.location & ON_FIELD) === 0;
      return {
        kind: "move", code: msg.card, from: ref(msg.from), to: ref(msg.to),
        faceDown: (msg.to.position & OcgPosition.FACEDOWN) !== 0 || msg.card === 0,
        destroyed: leavesField && msg.to.location === OcgLocation.GRAVE,
        // Monstre couché (défense) au départ ou à l'arrivée : la carte volante pivote en conséquence.
        fromDefense: msg.from.location === OcgLocation.MZONE && (msg.from.position & OcgPosition.DEFENSE) !== 0,
        toDefense: msg.to.location === OcgLocation.MZONE && (msg.to.position & OcgPosition.DEFENSE) !== 0,
      };
    }
    case OcgMessageType.SUMMONING:
      return { kind: "summon", code: msg.code, at: ref(msg), special: false };
    case OcgMessageType.SPSUMMONING:
      return { kind: "summon", code: msg.code, at: ref(msg), special: true };
    case OcgMessageType.FLIPSUMMONING:
      return { kind: "summon", code: msg.code, at: ref(msg), special: false };
    case OcgMessageType.CHAINING:
      return { kind: "activate", code: msg.code, player: msg.controller, at: ref(msg), chain: msg.chain_size };
    case OcgMessageType.CHAIN_SOLVING:
      return { kind: "solving", chain: msg.chain_size };
    case OcgMessageType.CHAIN_END:
      return { kind: "chainEnd" };
    case OcgMessageType.CHAIN_NEGATED:
    case OcgMessageType.CHAIN_DISABLED:
      return { kind: "negated", chain: msg.chain_size };
    case OcgMessageType.ATTACK:
      return { kind: "attack", from: ref(msg.card), to: msg.target ? ref(msg.target) : null };
    case OcgMessageType.DAMAGE:
    case OcgMessageType.PAY_LPCOST:
      return { kind: "lp", player: msg.player, delta: -msg.amount };
    case OcgMessageType.RECOVER:
      return { kind: "lp", player: msg.player, delta: msg.amount };
    case OcgMessageType.TOSS_COIN:
      return { kind: "coin", player: msg.player, results: msg.results };
    case OcgMessageType.TOSS_DICE:
      return { kind: "dice", player: msg.player, results: msg.results };
    default:
      return null;
  }
}
