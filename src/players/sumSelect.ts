/**
 * SELECT_SUM : choisir des cartes dont la somme d'un paramètre (souvent le
 * niveau) atteint une valeur. Règles reprises de ocgcore (playerop.cpp,
 * Processors::SelectSum) :
 *
 *  - mode « exact » (`select_max` = 0 dans le message, le script a donné un max) :
 *    entre min et max cartes choisies (hors cartes imposées), et la somme
 *    imposées + choisies vaut exactement `amount` ;
 *  - mode « au moins » (`select_max` = 1, ex. Tributs de Rituel) : nombre libre,
 *    somme maximale ≥ amount, et aucune carte superflue (retirer la plus petite
 *    fait passer sous amount).
 *
 * Chaque carte apporte `amount & 0xffff`, ou au choix `amount >>> 16` si non nul.
 */
import type { SelectRequest } from "./Player.ts";
import type { OcgMessageType } from "@n1xx1/ocgcore-wasm";

export type SumRequest = Extract<SelectRequest, { type: OcgMessageType.SELECT_SUM }>;

const options = (param: number) => {
  const o1 = param & 0xffff;
  const o2 = param >>> 16;
  return o2 > 0 ? [o1, o2] : [o1];
};

/** true si le mode est « au moins » (pas de limite de nombre). */
export const isAtLeastMode = (req: SumRequest) => req.select_max !== 0;

/** La sélection (indices dans `selects`) serait-elle acceptée par le moteur ? */
export function isValidSum(req: SumRequest, picked: readonly number[]): boolean {
  if (new Set(picked).size !== picked.length || picked.some((i) => i < 0 || i >= req.selects.length)) return false;
  const params = [...req.selects_must.map((c) => c.amount), ...picked.map((i) => req.selects[i]!.amount)];
  if (!isAtLeastMode(req)) {
    if (picked.length < req.min || picked.length > Math.max(req.max, req.min)) return false;
    return exactSum(params, 0, req.amount);
  }
  if (params.length === 0) return false;
  let sum = 0, max = 0, smallest = Infinity;
  for (const p of params) {
    const o = options(p);
    const low = Math.min(...o);
    sum += low;
    max += Math.max(...o);
    smallest = Math.min(smallest, low);
  }
  return max >= req.amount && sum - smallest < req.amount;
}

function exactSum(params: number[], index: number, acc: number): boolean {
  if (index === params.length) return acc === 0;
  return options(params[index]!).some((v) => v <= acc && exactSum(params, index + 1, acc - v));
}

/** Somme affichable (valeurs principales) d'une sélection, cartes imposées comprises. */
export function currentSum(req: SumRequest, picked: readonly number[]): number {
  return [...req.selects_must.map((c) => c.amount), ...picked.map((i) => req.selects[i]!.amount)]
    .reduce((s, p) => s + (p & 0xffff), 0);
}

/**
 * Trouve une sélection valide en essayant les cartes dans l'ordre donné
 * (ordre de préférence : les premières sont prises en priorité). null si aucune.
 */
export function solveSum(req: SumRequest, order: readonly number[]): number[] | null {
  const limit = isAtLeastMode(req) ? order.length : Math.max(req.max, req.min);
  let found: number[] | null = null;
  let steps = 0;
  const search = (k: number, picked: number[]): boolean => {
    if (++steps > 20000) return false; // garde-fou : les sélections réelles sont petites
    if (picked.length >= (isAtLeastMode(req) ? 1 : req.min) && isValidSum(req, picked)) {
      found = picked;
      return true;
    }
    if (k >= order.length || picked.length >= limit) return false;
    return search(k + 1, [...picked, order[k]!]) || search(k + 1, picked);
  };
  search(0, []);
  return found;
}
