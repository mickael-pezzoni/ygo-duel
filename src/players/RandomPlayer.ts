/**
 * Joueur qui répond au hasard, parmi les options légales annoncées par le moteur.
 * Si une réponse est malgré tout refusée (RETRY), la boucle de jeu redemande
 * et on retire au hasard.
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  cardMatchesOpcode,
  ocgAttributeParse,
  ocgPositionParse,
  ocgRaceParse,
  type SelectFieldPlace,
} from "@n1xx1/ocgcore-wasm";
import type { CardData, DuelResponse } from "../engine/DuelEngine.ts";
import type { Player, SelectRequest } from "./Player.ts";
import { type Rng, pick, sample, shuffle } from "./rng.ts";

export interface RandomPlayerOptions {
  name: string;
  rng: Rng;
  /** Catalogue de cartes, nécessaire pour ANNOUNCE_CARD (« déclarez un nom de carte »). */
  catalog?: () => Iterable<CardData>;
}

export class RandomPlayer implements Player {
  readonly name: string;
  private readonly rng: Rng;
  private readonly catalog: () => Iterable<CardData>;

  constructor(options: RandomPlayerOptions) {
    this.name = options.name;
    this.rng = options.rng;
    this.catalog = options.catalog ?? (() => []);
  }

  respond(req: SelectRequest): DuelResponse {
    const rng = this.rng;
    switch (req.type) {
      case OcgMessageType.SELECT_IDLECMD: {
        const options: (readonly [SelectIdleCMDAction, number | null])[] = [
          ...req.summons.map((_, i) => [SelectIdleCMDAction.SELECT_SUMMON, i] as const),
          ...req.special_summons.map((_, i) => [SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, i] as const),
          ...req.pos_changes.map((_, i) => [SelectIdleCMDAction.SELECT_POS_CHANGE, i] as const),
          ...req.monster_sets.map((_, i) => [SelectIdleCMDAction.SELECT_MONSTER_SET, i] as const),
          ...req.spell_sets.map((_, i) => [SelectIdleCMDAction.SELECT_SPELL_SET, i] as const),
          ...req.activates.map((_, i) => [SelectIdleCMDAction.SELECT_ACTIVATE, i] as const),
        ];
        if (req.to_bp) options.push([SelectIdleCMDAction.TO_BP, null]);
        if (req.to_ep) options.push([SelectIdleCMDAction.TO_EP, null]);
        const [action, index] = pick(rng, options);
        return { type: OcgResponseType.SELECT_IDLECMD, action, index };
      }

      case OcgMessageType.SELECT_BATTLECMD: {
        const options: (readonly [SelectBattleCMDAction, number | null])[] = [
          ...req.chains.map((_, i) => [SelectBattleCMDAction.SELECT_CHAIN, i] as const),
          ...req.attacks.map((_, i) => [SelectBattleCMDAction.SELECT_BATTLE, i] as const),
        ];
        if (req.to_m2) options.push([SelectBattleCMDAction.TO_M2, null]);
        if (req.to_ep) options.push([SelectBattleCMDAction.TO_EP, null]);
        const [action, index] = pick(rng, options);
        return { type: OcgResponseType.SELECT_BATTLECMD, action, index };
      }

      case OcgMessageType.SELECT_EFFECTYN:
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: rng() < 0.5 };

      case OcgMessageType.SELECT_YESNO:
        return { type: OcgResponseType.SELECT_YESNO, yes: rng() < 0.5 };

      case OcgMessageType.SELECT_OPTION:
        return { type: OcgResponseType.SELECT_OPTION, index: randInt(rng, 0, req.options.length - 1) };

      case OcgMessageType.SELECT_CARD: {
        const max = Math.min(req.max, req.selects.length);
        const count = randInt(rng, Math.min(req.min, max), max);
        return { type: OcgResponseType.SELECT_CARD, indicies: sample(rng, indices(req.selects.length), count) };
      }

      case OcgMessageType.SELECT_CHAIN: {
        // null = ne pas enchaîner (interdit si l'activation est obligatoire).
        const options: (number | null)[] = indices(req.selects.length);
        if (!req.forced || options.length === 0) options.push(null);
        return { type: OcgResponseType.SELECT_CHAIN, index: pick(rng, options) };
      }

      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD: {
        const places = sample(rng, freePlaces(req.player, req.field_mask), req.count);
        return req.type === OcgMessageType.SELECT_PLACE
          ? { type: OcgResponseType.SELECT_PLACE, places }
          : { type: OcgResponseType.SELECT_DISFIELD, places };
      }

      case OcgMessageType.SELECT_POSITION:
        return { type: OcgResponseType.SELECT_POSITION, position: pick(rng, ocgPositionParse(req.positions)) };

      case OcgMessageType.SELECT_TRIBUTE: {
        // min/max portent sur la valeur de Tribut cumulée (release_param : 1, ou 2 pour un double Tribut).
        const chosen: number[] = [];
        let total = 0;
        for (const i of shuffle(rng, indices(req.selects.length))) {
          if (total >= req.min) break;
          chosen.push(i);
          total += req.selects[i]!.release_param;
        }
        return { type: OcgResponseType.SELECT_TRIBUTE, indicies: chosen };
      }

      case OcgMessageType.SELECT_UNSELECT_CARD: {
        // Indices : d'abord select_cards, puis unselect_cards ; null = terminer/annuler.
        const finish = req.can_finish || (req.select_cards.length === 0 && req.can_cancel);
        if (req.select_cards.length === 0 || (req.can_finish && rng() < 0.5)) {
          if (finish) return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
        }
        return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: randInt(rng, 0, req.select_cards.length - 1) };
      }

      case OcgMessageType.SELECT_SUM:
        return { type: OcgResponseType.SELECT_SUM, indicies: selectSum(rng, req) };

      case OcgMessageType.SELECT_COUNTER: {
        // Répartit `count` compteurs à retirer parmi les cartes, dans la limite de ce que chacune porte.
        const counters = req.cards.map(() => 0);
        for (let left = req.count; left > 0; left--) {
          const candidates = indices(req.cards.length).filter((i) => counters[i]! < req.cards[i]!.count);
          if (candidates.length === 0) break;
          counters[pick(rng, candidates)]!++;
        }
        return { type: OcgResponseType.SELECT_COUNTER, counters };
      }

      case OcgMessageType.SORT_CARD:
      case OcgMessageType.SORT_CHAIN:
        // null = garder l'ordre proposé par le moteur.
        return { type: OcgResponseType.SORT_CARD, order: null };

      case OcgMessageType.ANNOUNCE_RACE:
        return { type: OcgResponseType.ANNOUNCE_RACE, races: sample(rng, ocgRaceParse(req.available), req.count) };

      case OcgMessageType.ANNOUNCE_ATTRIB:
        return {
          type: OcgResponseType.ANNOUNCE_ATTRIB,
          attributes: sample(rng, ocgAttributeParse(req.available), req.count),
        };

      case OcgMessageType.ANNOUNCE_CARD: {
        const candidates = [...this.catalog()].filter((c) => cardMatchesOpcode(c, req.opcodes));
        if (candidates.length === 0) throw new Error("ANNOUNCE_CARD : aucune carte ne correspond");
        return { type: OcgResponseType.ANNOUNCE_CARD, card: pick(rng, candidates).code };
      }

      case OcgMessageType.ANNOUNCE_NUMBER:
        // La réponse est l'indice de l'option choisie.
        return { type: OcgResponseType.ANNOUNCE_NUMBER, value: randInt(rng, 0, req.options.length - 1) };

      case OcgMessageType.ROCK_PAPER_SCISSORS:
        return { type: OcgResponseType.ROCK_PAPER_SCISSORS, value: randInt(rng, 1, 3) as 1 | 2 | 3 };
    }
  }
}

function indices(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

function randInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * Zones libres d'après field_mask (bit à 1 = zone indisponible), relatif au joueur qui choisit :
 * bits 0-6 Zones Monstre, 8-15 Zones Magie/Piège (13 = Terrain, 14-15 = Pendule), +16 pour l'adversaire.
 */
function freePlaces(player: number, mask: number): SelectFieldPlace[] {
  const places: SelectFieldPlace[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if (mask & (1 << bit)) continue;
    const local = bit % 16;
    if (local === 7) continue; // bit inutilisé
    places.push({
      player: bit < 16 ? player : 1 - player,
      location: local < 8 ? OcgLocation.MZONE : OcgLocation.SZONE,
      sequence: local < 8 ? local : local - 8,
    });
  }
  return places;
}

type SumRequest = Extract<SelectRequest, { type: OcgMessageType.SELECT_SUM }>;

/**
 * Cherche (au hasard) un sous-ensemble dont la somme atteint la cible.
 * Chaque carte peut compter pour deux valeurs (16 bits bas / 16 bits hauts).
 * select_max = 0 : somme exacte ; sinon somme >= cible.
 */
function selectSum(rng: Rng, req: SumRequest): number[] {
  const values = (amount: number) => [amount & 0xffff, amount >>> 16].filter((v, i) => v > 0 || i === 0);
  const mustTotal = req.selects_must.reduce((s, c) => s + (c.amount & 0xffff), 0);
  const target = req.amount - mustTotal;
  const order = shuffle(rng, indices(req.selects.length));
  const exact = req.select_max === 0;

  const search = (k: number, sum: number, picked: number[]): number[] | null => {
    const ok = exact ? sum === target : sum >= target;
    if (ok && picked.length >= req.min) return picked;
    if (k >= order.length || picked.length >= req.max || (exact && sum > target)) return null;
    const i = order[k]!;
    for (const v of values(req.selects[i]!.amount)) {
      const found = search(k + 1, sum + v, [...picked, i]);
      if (found) return found;
    }
    return search(k + 1, sum, picked);
  };
  return search(0, 0, []) ?? [];
}
