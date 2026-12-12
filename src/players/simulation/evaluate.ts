/**
 * Note d'une position à la fin d'une simulation, du point de vue de `me` : écart de points
 * de vie + écart de « matériel » (monstres, Magies/Pièges posés, cartes en main).
 * Volontairement simple : c'est le premier réglage à affiner une fois le prototype validé.
 */
import { OcgLocation, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { CardState, DuelEngine } from "../../engine/DuelEngine.ts";
import type { DuelView } from "../../game/DuelView.ts";

const WIN = 100_000;
/** Prix d'un tour de plus avant la victoire (ou de moins avant la défaite). */
const WIN_TURN = 5_000;
const HAND_CARD = 600;
const SPELL_TRAP = 700;
const FACEDOWN_MONSTER = 1500;

function monsterValue(c: CardState): number {
  if (c.position & OcgPosition.FACEDOWN) return FACEDOWN_MONSTER;
  return Math.max(c.attack, c.defense, 300);
}

function material(engine: DuelEngine, player: 0 | 1): number {
  const present = (cards: (CardState | null)[]) => cards.filter((c): c is CardState => c !== null);
  const monsters = present(engine.queryLocation(player, OcgLocation.MZONE));
  const backrow = present(engine.queryLocation(player, OcgLocation.SZONE));
  const hand = present(engine.queryLocation(player, OcgLocation.HAND));
  return monsters.reduce((s, c) => s + monsterValue(c), 0) + backrow.length * SPELL_TRAP + hand.length * HAND_CARD;
}

/**
 * Une victoire (ou défaite) garde aussi l'écart de matériel : sans cela, quand tous les coups
 * gagnent, ils sont à égalité et l'IA peut gâcher une carte pour rien (ex. Breaker qui détruit
 * sa propre carte posée). Gagner plus tôt vaut mieux : `turnsTaken` est retranché.
 */
export function evaluate(engine: DuelEngine, view: DuelView, me: 0 | 1, winner: 0 | 1 | null, turnsTaken = 0): number {
  const opp = (1 - me) as 0 | 1;
  const position = view.lp(me) - view.lp(opp) + material(engine, me) - material(engine, opp);
  if (winner === me) return WIN - turnsTaken * WIN_TURN + position;
  if (winner === opp) return -WIN + turnsTaken * WIN_TURN + position;
  return position;
}
