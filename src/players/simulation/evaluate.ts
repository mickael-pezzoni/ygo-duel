/**
 * Note d'une position à la fin d'une simulation, du point de vue de `me` : points de vie
 * (une perte compte plus quand on en a peu) + « matériel » (monstres selon leur force et leur
 * position, Magies/Pièges, cartes en main, monstres au cimetière comme ressource) + menace de
 * coup fatal au prochain tour.
 */
import { OcgLocation, OcgPosition, OcgType } from "@n1xx1/ocgcore-wasm";
import type { CardState, DuelEngine } from "../../engine/DuelEngine.ts";
import type { DuelView } from "../../game/DuelView.ts";

const WIN = 100_000;
/** Prix d'un tour de plus avant la victoire (ou de moins avant la défaite). */
const WIN_TURN = 5_000;
const HAND_CARD = 700;
const SET_SPELL_TRAP = 600;
const FACEUP_SPELL_TRAP = 400;
const FACEDOWN_MONSTER = 1300;
/** Présence d'un monstre sur le terrain (bloque une attaque directe, sert de sacrifice…). */
const MONSTER_PRESENCE = 400;
const EFFECT_MONSTER = 300;
const GRAVE_MONSTER = 80;
/** Fin de deck proche : chaque carte manquante sous ce seuil coûte DECK_OUT. */
const DECK_LOW = 5;
const DECK_OUT = 1500;
/** Adversaire capable de nous achever au prochain tour (ATK en attaque ≥ nos LP, terrain vide). */
const LETHAL_THREAT = 4000;
const STARTING_LP = 8000;

const present = (cards: (CardState | null)[]) => cards.filter((c): c is CardState => c !== null);

/** Valeur des points de vie : concave, perdre 1000 LP à 2000 coûte plus qu'à 8000. */
function lifeValue(lp: number): number {
  return STARTING_LP * Math.sqrt(Math.max(0, lp) / STARTING_LP);
}

function monsterValue(c: CardState): number {
  if (c.position & OcgPosition.FACEDOWN) return FACEDOWN_MONSTER;
  const stat = (c.position & OcgPosition.DEFENSE) ? Math.max(c.defense, c.attack * 0.6) : Math.max(c.attack, c.defense * 0.6);
  return MONSTER_PRESENCE + stat + ((c.type & OcgType.EFFECT) ? EFFECT_MONSTER : 0);
}

interface Side {
  monsters: CardState[];
  material: number;
  /** Total d'ATK des monstres recto en position d'attaque. */
  attackPower: number;
}

function side(engine: DuelEngine, player: 0 | 1): Side {
  const monsters = present(engine.queryLocation(player, OcgLocation.MZONE));
  const backrow = present(engine.queryLocation(player, OcgLocation.SZONE));
  const hand = engine.queryLocation(player, OcgLocation.HAND).length;
  const grave = present(engine.queryLocation(player, OcgLocation.GRAVE)).filter((c) => c.type & OcgType.MONSTER).length;
  const deck = engine.queryLocation(player, OcgLocation.DECK).length;
  const material = monsters.reduce((s, c) => s + monsterValue(c), 0)
    + backrow.reduce((s, c) => s + ((c.position & OcgPosition.FACEDOWN) ? SET_SPELL_TRAP : FACEUP_SPELL_TRAP), 0)
    + hand * HAND_CARD + grave * GRAVE_MONSTER - Math.max(0, DECK_LOW - deck) * DECK_OUT;
  const attackPower = monsters
    .filter((c) => !(c.position & OcgPosition.FACEDOWN) && (c.position & OcgPosition.ATTACK))
    .reduce((s, c) => s + c.attack, 0);
  return { monsters, material, attackPower };
}

/**
 * Une victoire (ou défaite) garde aussi l'écart de position : sans cela, quand tous les coups
 * gagnent, ils sont à égalité et l'IA peut gâcher une carte pour rien (ex. Breaker qui détruit
 * sa propre carte posée). Gagner plus tôt vaut mieux : `turnsTaken` est retranché.
 */
export function evaluate(engine: DuelEngine, view: DuelView, me: 0 | 1, winner: 0 | 1 | null, turnsTaken = 0): number {
  const opp = (1 - me) as 0 | 1;
  const mine = side(engine, me), theirs = side(engine, opp);
  const threat = (attacker: Side, defender: Side, lp: number) =>
    defender.monsters.length === 0 && attacker.attackPower >= lp ? LETHAL_THREAT : 0;
  const position = lifeValue(view.lp(me)) - lifeValue(view.lp(opp)) + mine.material - theirs.material
    - threat(theirs, mine, view.lp(me)) + threat(mine, theirs, view.lp(opp));
  if (winner === me) return WIN - turnsTaken * WIN_TURN + position;
  if (winner === opp) return -WIN + turnsTaken * WIN_TURN + position;
  return position;
}
