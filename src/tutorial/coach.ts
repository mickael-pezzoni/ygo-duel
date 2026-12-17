/**
 * Le « coach » du tutoriel : pour une demande du moteur et l'étape en cours, quelles réponses sont
 * attendues (les autres sont refusées) et quelles cartes montrer.
 */
import { OcgMessageType, OcgResponseType, SelectBattleCMDAction, SelectIdleCMDAction } from "@n1xx1/ocgcore-wasm";
import type { DuelResponse } from "../engine/DuelEngine.ts";
import type { SelectRequest } from "../players/Player.ts";
import type { Expect, LessonStep } from "./lessons.ts";

export interface CardSpot {
  controller: number;
  location: number;
  sequence: number;
}

export interface Coaching {
  /** La réponse fait-elle avancer la leçon ? */
  allow(response: DuelResponse): boolean;
  /** Cartes à montrer. */
  focus: CardSpot[];
  /** Bouton de phase à montrer. */
  phase?: "bp" | "m2" | "ep";
  /** Montrer le bouton « Laisser passer ». */
  pass?: boolean;
}

/** Demandes « de commande » (Main Phase, Battle Phase) : là où s'affichent les explications. */
export function isCommand(req: SelectRequest): boolean {
  return req.type === OcgMessageType.SELECT_IDLECMD || req.type === OcgMessageType.SELECT_BATTLECMD;
}

/**
 * Ce que l'étape attend de cette demande, ou null si elle ne la concerne pas (la demande est alors
 * libre : choix d'une zone, d'une position…).
 */
export function coach(step: LessonStep, req: SelectRequest): Coaching | null {
  const e = step.expect;
  if (!e) return null;
  // Plusieurs cartes ensemble (somme des Niveaux d'un Rituel) : la bonne combinaison, dans n'importe quel ordre.
  if ("picks" in e && req.type === OcgMessageType.SELECT_SUM) {
    const want = [...e.picks].sort().join(",");
    return {
      allow: (r) => r.type === OcgResponseType.SELECT_SUM && !!r.indicies
        && r.indicies.map((i) => req.selects[i]?.code ?? 0).sort().join(",") === want,
      // Une seule carte par Sacrifice attendu, même si la main en contient plusieurs exemplaires.
      focus: e.picks.flatMap((code, k) => {
        const same = req.selects.filter((c) => c.code === code);
        const c = same[e.picks.slice(0, k).filter((x) => x === code).length];
        return c ? [spot(c)] : [];
      }),
      pass: false,
    };
  }
  const choices = options(e, req);
  if (!choices.length) return null;
  const keys = new Set(choices.map((c) => key(c.response)));
  return {
    allow: (r) => keys.has(key(r)),
    focus: choices.flatMap((c) => (c.card ? [c.card] : [])),
    phase: "phase" in e ? e.phase : undefined,
    pass: "pass" in e,
  };
}

interface Choice { response: DuelResponse; card?: CardSpot }

const spot = (c: CardSpot): CardSpot => ({ controller: c.controller, location: c.location, sequence: c.sequence });

function options(e: Expect, req: SelectRequest): Choice[] {
  const out: Choice[] = [];
  if (req.type === OcgMessageType.SELECT_IDLECMD) {
    const idle = (action: SelectIdleCMDAction, list: readonly (CardSpot & { code: number })[], code: number) =>
      list.forEach((c, index) => { if (c.code === code) out.push({ response: { type: OcgResponseType.SELECT_IDLECMD, action, index }, card: spot(c) }); });
    if ("summon" in e) idle(SelectIdleCMDAction.SELECT_SUMMON, req.summons, e.summon);
    if ("special" in e) idle(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, req.special_summons, e.special);
    if ("set" in e) { idle(SelectIdleCMDAction.SELECT_MONSTER_SET, req.monster_sets, e.set); idle(SelectIdleCMDAction.SELECT_SPELL_SET, req.spell_sets, e.set); }
    if ("activate" in e) idle(SelectIdleCMDAction.SELECT_ACTIVATE, req.activates, e.activate);
    if ("position" in e) idle(SelectIdleCMDAction.SELECT_POS_CHANGE, req.pos_changes, e.position);
    if ("phase" in e && e.phase === "bp" && req.to_bp) out.push({ response: { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null } });
    if ("phase" in e && e.phase === "ep" && req.to_ep) out.push({ response: { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null } });
  } else if (req.type === OcgMessageType.SELECT_BATTLECMD) {
    if ("attack" in e) req.attacks.forEach((c, index) => {
      if (c.code === e.attack) out.push({ response: { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index }, card: spot(c) });
    });
    if ("activate" in e) req.chains.forEach((c, index) => {
      if (c.code === e.activate) out.push({ response: { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index }, card: spot(c) });
    });
    if ("phase" in e && e.phase === "m2" && req.to_m2) out.push({ response: { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null } });
    if ("phase" in e && e.phase === "ep" && req.to_ep) out.push({ response: { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null } });
  } else if (req.type === OcgMessageType.SELECT_CHAIN) {
    if ("pass" in e && !req.forced) out.push({ response: { type: OcgResponseType.SELECT_CHAIN, index: null } });
    if ("activate" in e) req.selects.forEach((c, index) => {
      if (c.code === e.activate) out.push({ response: { type: OcgResponseType.SELECT_CHAIN, index }, card: spot(c) });
    });
  } else if (req.type === OcgMessageType.SELECT_EFFECTYN) {
    if ("pass" in e) out.push({ response: { type: OcgResponseType.SELECT_EFFECTYN, yes: false } });
    if ("activate" in e && req.code === e.activate) out.push({ response: { type: OcgResponseType.SELECT_EFFECTYN, yes: true }, card: spot(req) });
  } else if (req.type === OcgMessageType.SELECT_UNSELECT_CARD) {
    if ("pass" in e && req.can_finish) out.push({ response: { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null } });
    if ("pick" in e) req.select_cards.forEach((c, index) => {
      if (c.code === e.pick) out.push({ response: { type: OcgResponseType.SELECT_UNSELECT_CARD, index }, card: spot(c) });
    });
  } else if (req.type === OcgMessageType.SELECT_CARD || req.type === OcgMessageType.SELECT_TRIBUTE) {
    if ("pick" in e && req.min <= 1) {
      const type = req.type === OcgMessageType.SELECT_CARD ? OcgResponseType.SELECT_CARD : OcgResponseType.SELECT_TRIBUTE;
      req.selects.forEach((c, i) => { if (c.code === e.pick) out.push({ response: { type, indicies: [i] }, card: spot(c) }); });
    }
  }
  return out;
}

/** Clé d'une réponse, indépendante de l'ordre des champs. */
const key = (r: DuelResponse) => JSON.stringify(Object.entries(r).sort(([a], [b]) => a.localeCompare(b)),
  (_k, v) => (typeof v === "bigint" ? v.toString() : v));
