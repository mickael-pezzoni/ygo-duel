/**
 * Événements visuels : traduction des messages du moteur (déjà masqués pour
 * le joueur humain) en animations à jouer par l'interface.
 */
import { OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage } from "../../engine/DuelEngine.ts";
import type { FxEvent, FxRef, MoveCause } from "../protocol.ts";

const ref = (c: { controller: number; location: number; sequence: number }): FxRef =>
  ({ controller: c.controller, location: c.location, sequence: c.sequence });

const ON_FIELD = OcgLocation.MZONE | OcgLocation.SZONE;

/** Raisons des déplacements (REASON_* d'ocgcore ; lues grâce à scripts/patch-ocgcore.mjs). */
const REASON = {
  DESTROY: 0x1, RELEASE: 0x2, MATERIAL: 0x8, RULE: 0x400,
  FUSION: 0x40000, SYNCHRO: 0x80000, LINK: 0x10000000,
} as const;

function causeOf(reason: number | undefined, leavesField: boolean, to: number): MoveCause {
  // Raison inconnue (correctif non appliqué) : comme avant, toute carte qui quitte le terrain pour le cimetière est détruite.
  if (reason === undefined) return leavesField && to === OcgLocation.GRAVE ? "destroy" : "plain";
  if (reason & REASON.RELEASE) return "tribute";
  if (reason & REASON.MATERIAL) {
    if (reason & REASON.FUSION) return "fusion";
    if (reason & REASON.SYNCHRO) return "synchro";
    if (reason & REASON.LINK) return "link";
    return "material";
  }
  if (leavesField && (reason & REASON.DESTROY)) return "destroy";
  if (leavesField && to === OcgLocation.REMOVED) return "banish";
  // Magie/Piège qui a fini son effet (ou équipement / continue qui n'a plus de cible) : envoyée par la règle.
  if (leavesField && to === OcgLocation.GRAVE && (reason & REASON.RULE)) return "spent";
  return "plain";
}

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
        cause: causeOf((msg as { reason?: number }).reason, leavesField, msg.to.location),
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
