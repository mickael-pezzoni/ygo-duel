/**
 * Traduit une demande du moteur en actions présentables : actions attachées à
 * une carte du plateau (menu au clic), boutons globaux, zones cliquables.
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgResponseType,
  SelectBattleCMDAction,
  OcgPosition,
  OcgType,
  SelectIdleCMDAction,
  type SelectFieldPlace,
} from "@n1xx1/ocgcore-wasm";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { SelectRequest } from "../../players/Player.ts";
import { freePlaces } from "../../players/fieldPlaces.ts";
import { cardName, describeEffect, type CardIndex } from "./text.ts";
import { currentSum, isValidSum } from "../../players/sumSelect.ts";

export interface Action {
  label: string;
  response: DuelResponse;
  /** Style du bouton. */
  tone?: "primary" | "neutral" | "danger";
  /** Entrer en Battle Phase puis passer aussitôt en Main Phase 2 (sans attaquer). */
  skipBattle?: boolean;
  /** Activation d'un monstre Pendule de la main comme Échelle Pendule (texte système 1160). */
  pendulum?: boolean;
  /** Carte hors du terrain (Extra Deck…) que vise une action globale. */
  code?: number;
  /** Carte hors du terrain : où elle est (sa pile), et l'action sans le nom de la carte (menu de la pile). */
  from?: CardRef;
  verb?: string;
}

export interface CardRef {
  controller: number;
  location: number;
  sequence: number;
}

export const refKey = (c: CardRef) => `${c.controller}:${c.location}:${c.sequence}`;

/** Zones visibles sur le plateau (main, terrain) : le reste passe par des boutons. */
export function onBoard(location: number): boolean {
  return location === OcgLocation.HAND || location === OcgLocation.MZONE || location === OcgLocation.SZONE;
}

export interface CommandActions {
  /** Actions par carte (clé refKey). */
  byCard: Map<string, Action[]>;
  /** Actions des cartes hors plateau (cimetière…) et changements de phase. */
  global: Action[];
}

/** Description système de l'activation d'un monstre Pendule comme Échelle (proc_pendulum.lua). */
const PENDULUM_SCALE = 1160n;

/** Actions d'une demande SELECT_IDLECMD / SELECT_BATTLECMD. */
export function commandActions(req: SelectRequest, cards: CardIndex): CommandActions | null {
  const byCard = new Map<string, Action[]>();
  const global: Action[] = [];
  const add = (card: CardRef & { code: number }, action: Action) => {
    if (onBoard(card.location)) {
      const key = refKey(card);
      byCard.set(key, [...(byCard.get(key) ?? []), action]);
    } else {
      global.push({
        ...action, label: `${action.label} : ${cardName(card.code, cards)}`, code: card.code, verb: action.label,
        from: { controller: card.controller, location: card.location, sequence: card.sequence },
      });
    }
  };
  const activateLabel = (c: { code: number; description: bigint }) =>
    `Activer${c.description >> 20n ? ` — ${describeEffect(c.description, cards, "")}` : ""}`.replace(/ — $/, "");

  if (req.type === OcgMessageType.SELECT_IDLECMD) {
    const idle = (action: SelectIdleCMDAction, index: number | null): DuelResponse =>
      ({ type: OcgResponseType.SELECT_IDLECMD, action, index });
    req.activates.forEach((c, i) => add(c, c.description === PENDULUM_SCALE
      ? { label: "Activer en Zone Pendule", response: idle(SelectIdleCMDAction.SELECT_ACTIVATE, i), tone: "primary", pendulum: true }
      : { label: activateLabel(c), response: idle(SelectIdleCMDAction.SELECT_ACTIVATE, i), tone: "primary" }));
    req.summons.forEach((c, i) => add(c, { label: "Invoquer", response: idle(SelectIdleCMDAction.SELECT_SUMMON, i), tone: "primary" }));
    req.special_summons.forEach((c, i) => add(c, { label: "Invocation Spéciale", response: idle(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, i), tone: "primary" }));
    req.monster_sets.forEach((c, i) => add(c, { label: "Poser", response: idle(SelectIdleCMDAction.SELECT_MONSTER_SET, i) }));
    req.spell_sets.forEach((c, i) => add(c, { label: "Poser", response: idle(SelectIdleCMDAction.SELECT_SPELL_SET, i) }));
    req.pos_changes.forEach((c, i) => add(c, { label: "Changer de position", response: idle(SelectIdleCMDAction.SELECT_POS_CHANGE, i) }));
    if (req.to_bp) global.push({ label: "Battle Phase", response: idle(SelectIdleCMDAction.TO_BP, null), tone: "primary" });
    if (req.to_ep) global.push({ label: "Fin du tour", response: idle(SelectIdleCMDAction.TO_EP, null) });
    return { byCard, global };
  }
  if (req.type === OcgMessageType.SELECT_BATTLECMD) {
    const battle = (action: SelectBattleCMDAction, index: number | null): DuelResponse =>
      ({ type: OcgResponseType.SELECT_BATTLECMD, action, index });
    req.attacks.forEach((c, i) => add(c, { label: c.can_direct ? "Attaquer (directement possible)" : "Attaquer", response: battle(SelectBattleCMDAction.SELECT_BATTLE, i), tone: "danger" }));
    req.chains.forEach((c, i) => add(c, { label: activateLabel(c), response: battle(SelectBattleCMDAction.SELECT_CHAIN, i), tone: "primary" }));
    if (req.to_m2) global.push({ label: "Main Phase 2", response: battle(SelectBattleCMDAction.TO_M2, null), tone: "primary" });
    if (req.to_ep) global.push({ label: "Fin du tour", response: battle(SelectBattleCMDAction.TO_EP, null) });
    return { byCard, global };
  }
  return null;
}

/**
 * Glisser-déposer d'une carte de la main sur l'une de nos zones : actions possibles sur cette zone.
 * Monstres (Invoquer, Invocation Spéciale, Poser) → Zones Monstre principales ;
 * Magies/Pièges (Activer, Poser) → Zones Magie/Piège, ou la Zone Terrain pour une Magie de Terrain ;
 * monstre Pendule activé comme Échelle → Zones Pendule (Zones Magie/Piège des extrémités, Master Rule 5).
 */
export function dropActions(actions: readonly Action[], type: number, location: number, sequence: number): Action[] {
  const field = (type & OcgType.FIELD) !== 0;
  return actions.filter((a) => {
    const r = a.response;
    if (r.type !== OcgResponseType.SELECT_IDLECMD) return false;
    switch (r.action) {
      case SelectIdleCMDAction.SELECT_SUMMON:
      case SelectIdleCMDAction.SELECT_SPECIAL_SUMMON:
      case SelectIdleCMDAction.SELECT_MONSTER_SET:
        return location === OcgLocation.MZONE && sequence < 5;
      case SelectIdleCMDAction.SELECT_SPELL_SET:
      case SelectIdleCMDAction.SELECT_ACTIVATE:
        // Effet d'un monstre activé depuis la main : il ne se pose nulle part, sauf un Pendule en Zone Pendule.
        if (r.action === SelectIdleCMDAction.SELECT_ACTIVATE && (type & OcgType.MONSTER))
          return !!a.pendulum && location === OcgLocation.SZONE && (sequence === 0 || sequence === 4);
        return location === OcgLocation.SZONE && (field ? sequence === 5 : sequence < 5);
      default:
        return false;
    }
  });
}

/** Choix fait par un glisser-déposer, selon la moitié de la zone visée. */
export interface DropChoice {
  /** Une action ; plusieurs (Invocation Normale ou Spéciale) : petit menu au lâcher. */
  actions: Action[];
  /** Ce qui va se passer (affiché sous la carte), et l'autre possibilité de la zone. */
  label: string;
  other: string | null;
  /** Aperçu de la carte posée. */
  faceDown: boolean;
  defense: boolean;
  /** Position imposée pour chaque action (Invocation Spéciale) : réponse toute faite quand le moteur la demande. */
  positions: (number | null)[];
}

/**
 * Glisser-déposer : moitié haute de la zone = face recto (Invocation en Attaque, Activer), moitié basse = Poser
 * (face verso), ou Défense face recto pour une Invocation Spéciale. Une seule possibilité : toute la zone la donne.
 */
export function dropChoice(acts: readonly Action[], bottom: boolean): DropChoice | null {
  const by = (k: SelectIdleCMDAction) => acts.find((a) => a.response.type === OcgResponseType.SELECT_IDLECMD && a.response.action === k);
  const ns = by(SelectIdleCMDAction.SELECT_SUMMON), ss = by(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON);
  const mset = by(SelectIdleCMDAction.SELECT_MONSTER_SET), sset = by(SelectIdleCMDAction.SELECT_SPELL_SET), act = by(SelectIdleCMDAction.SELECT_ACTIVATE);
  type Opt = Omit<DropChoice, "other">;
  let top: Opt | null = null, low: Opt | null = null;
  if (ns || ss || mset) {
    const summons = [ns, ss].filter((a): a is Action => !!a);
    if (summons.length) top = { actions: summons, label: ns && !ss ? "Invocation · Attaque" : ss && !ns ? "Invocation Spéciale · Attaque" : "Invocation · Attaque",
      faceDown: false, defense: false, positions: summons.map((a) => (a === ss ? OcgPosition.FACEUP_ATTACK : null)) };
    if (mset) low = { actions: [mset], label: "Poser · Défense face verso", faceDown: true, defense: true, positions: [null] };
    else if (ss) low = { actions: [ss], label: "Invocation Spéciale · Défense", faceDown: false, defense: true, positions: [OcgPosition.FACEUP_DEFENSE] };
  } else {
    if (act) top = { actions: [act], label: act.pendulum ? "Activer en Zone Pendule" : "Activer", faceDown: false, defense: false, positions: [null] };
    if (sset) low = { actions: [sset], label: "Poser face verso", faceDown: true, defense: false, positions: [null] };
  }
  const pick = (bottom ? low : top) ?? top ?? low;
  if (!pick) return null;
  const alt = pick === top ? low : top;
  return { ...pick, other: alt ? `${pick === top ? "Plus bas" : "Plus haut"} : ${alt.label}` : null };
}

/** Cartes proposées par une demande de sélection, dans l'ordre des indices de réponse. */
export function selectableCards(req: SelectRequest): (CardRef & { code: number; weight: number })[] | null {
  switch (req.type) {
    case OcgMessageType.SELECT_CARD:
      return req.selects.map((c) => ({ ...c, weight: 1 }));
    case OcgMessageType.SELECT_TRIBUTE:
      return req.selects.map((c) => ({ ...c, weight: c.release_param }));
    case OcgMessageType.SELECT_UNSELECT_CARD:
      return [...req.select_cards, ...req.unselect_cards].map((c) => ({ ...c, weight: 1 }));
    case OcgMessageType.SELECT_CHAIN:
      return req.selects.map((c) => ({ ...c, weight: 1 }));
    case OcgMessageType.SELECT_SUM:
      return req.selects.map((c) => ({ ...c, weight: 1 }));
    default:
      return null;
  }
}

/** Zones proposées par SELECT_PLACE / SELECT_DISFIELD. */
export function selectablePlaces(req: SelectRequest): SelectFieldPlace[] | null {
  if (req.type !== OcgMessageType.SELECT_PLACE && req.type !== OcgMessageType.SELECT_DISFIELD) return null;
  // Zones affichées par le plateau : 5 principales + 2 Extra, 5 magie/piège + terrain.
  return freePlaces(req.player, req.field_mask).filter((p) =>
    p.location === OcgLocation.MZONE ? p.sequence <= 6 : p.sequence <= 5);
}

/** État d'une sélection multiple (cartes, Tributs, somme) : validable ? que répondre ? */
export interface Selection {
  ok: boolean;
  /** Une seule carte à choisir : un clic suffit. */
  single: boolean;
  /** Avancement affiché (« 1/2 », « somme 6/8 »…). */
  progress: string;
  submit: DuelResponse;
  cancel: DuelResponse | null;
}

export function selectionState(req: SelectRequest, selected: readonly number[]): Selection | null {
  const indicies = [...selected].sort((a, b) => a - b);
  switch (req.type) {
    case OcgMessageType.SELECT_CARD:
      return {
        ok: selected.length >= req.min && selected.length <= req.max,
        single: req.max === 1,
        progress: req.min === req.max ? `${selected.length}/${req.max}` : `${selected.length} (de ${req.min} à ${req.max})`,
        submit: { type: OcgResponseType.SELECT_CARD, indicies },
        cancel: req.can_cancel ? { type: OcgResponseType.SELECT_CARD, indicies: null } : null,
      };
    case OcgMessageType.SELECT_TRIBUTE: {
      const weight = selected.reduce((s, i) => s + (req.selects[i]?.release_param ?? 1), 0);
      return {
        ok: weight >= req.min && selected.length <= req.max,
        single: req.max === 1,
        progress: `${weight}/${req.min}`,
        submit: { type: OcgResponseType.SELECT_TRIBUTE, indicies },
        cancel: req.can_cancel ? { type: OcgResponseType.SELECT_TRIBUTE, indicies: null } : null,
      };
    }
    case OcgMessageType.SELECT_SUM:
      return {
        ok: isValidSum(req, selected),
        single: false,
        progress: `total ${currentSum(req, selected)}/${req.amount}`,
        submit: { type: OcgResponseType.SELECT_SUM, indicies },
        cancel: null,
      };
    default:
      return null;
  }
}
