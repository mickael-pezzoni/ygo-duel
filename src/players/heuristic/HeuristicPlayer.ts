/**
 * IA heuristique : pour chaque demande, elle note les options légales avec des
 * règles simples (valeur des cartes, menace adverse, rentabilité des combats)
 * et choisit la mieux notée. Les demandes rares sont déléguées à un RandomPlayer.
 *
 * Elle ne voit que ce que DuelView lui montre : main et cartes verso adverses sont masquées.
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgPhase,
  OcgPosition,
  OcgResponseType,
  OcgType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  ocgPositionParse,
} from "@n1xx1/ocgcore-wasm";
import type { DuelMessage, DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelView, VisibleCard } from "../../game/DuelView.ts";
import type { Player, SelectRequest } from "../Player.ts";
import { RandomPlayer } from "../RandomPlayer.ts";
import { freePlaces } from "../fieldPlaces.ts";
import type { Rng } from "../rng.ts";
import { CardKnowledge, Category, MASS_REMOVAL } from "./CardKnowledge.ts";

type Req<T extends OcgMessageType> = Extract<SelectRequest, { type: T }>;
type CardRef = { code: number; controller: number; location: number; sequence: number };

/** Indices HINTMSG_* (constant.lua) envoyés avant une sélection. */
const Hint = {
  RELEASE: 500, DISCARD: 501, DESTROY: 502, REMOVE: 503, TOGRAVE: 504, RTOHAND: 505,
  TODECK: 507, FMATERIAL: 511, SMATERIAL: 512, XMATERIAL: 513, EQUIP: 518, CONTROL: 520,
  POSCHANGE: 528, TRIBUTE: 531, LMATERIAL: 533, ATTACKTARGET: 549, TARGET: 551, NEGATE: 575,
} as const;

/** On sélectionne à contrecœur : nos cartes sont un coût. */
const COST_HINTS = new Set<number>([Hint.RELEASE, Hint.DISCARD, Hint.TRIBUTE,
  Hint.FMATERIAL, Hint.SMATERIAL, Hint.XMATERIAL, Hint.LMATERIAL]);
/** On sélectionne pour nuire : les cartes adverses sont la bonne cible. */
const HARM_HINTS = new Set<number>([Hint.DESTROY, Hint.REMOVE, Hint.TOGRAVE, Hint.RTOHAND, Hint.TODECK,
  Hint.CONTROL, Hint.POSCHANGE, Hint.ATTACKTARGET, Hint.TARGET, Hint.NEGATE]);
/** On sélectionne pour renforcer : nos propres monstres sont la bonne cible. */
const BUFF_HINTS = new Set<number>([Hint.EQUIP]);

/** Valeur supposée d'une carte adverse cachée. */
const UNKNOWN_MONSTER_VALUE = 1500;
const SPELL_VALUE = 800;

export interface HeuristicPlayerOptions {
  name: string;
  knowledge: CardKnowledge;
  /** Pour les cas non gérés (délégués au hasard). */
  rng: Rng;
}

export class HeuristicPlayer implements Player {
  readonly name: string;
  private readonly cards: CardKnowledge;
  private readonly fallback: RandomPlayer;
  /** Cible prévue au moment de déclarer une attaque (utilisée au choix de cible). */
  private plannedTarget: { controller: number; sequence: number } | null = null;
  /** Attaque en cours (déclarée, pas encore résolue) : ATK de l'attaquant et son contrôleur. */
  private pendingAttack: { controller: number; attack: number; direct: boolean } | null = null;

  constructor(options: HeuristicPlayerOptions) {
    this.name = options.name;
    this.cards = options.knowledge;
    this.fallback = new RandomPlayer({ name: `${options.name} (repli)`, rng: options.rng, catalog: () => options.knowledge.catalog() });
  }

  /** Oublie la cible d'attaque prévue (quand un autre joueur a choisi l'attaquant à sa place). */
  forgetPlan(): void {
    this.plannedTarget = null;
  }

  observe(msg: DuelMessage, view: DuelView): void {
    switch (msg.type) {
      case OcgMessageType.ATTACK: {
        const attacker = view.cardAt(msg.card.controller === 0 ? 1 : 0, msg.card.controller, msg.card.location, msg.card.sequence);
        this.pendingAttack = { controller: msg.card.controller, attack: attacker?.attack ?? 0, direct: !msg.target };
        break;
      }
      case OcgMessageType.BATTLE:
      case OcgMessageType.ATTACK_DISABLED:
      case OcgMessageType.NEW_PHASE:
      case OcgMessageType.DAMAGE_STEP_END:
        this.pendingAttack = null;
        break;
    }
  }

  respond(req: SelectRequest, view: DuelView): DuelResponse {
    const board = new Board(view, req.player as 0 | 1, this.cards);
    switch (req.type) {
      case OcgMessageType.SELECT_IDLECMD: return this.idle(req, board);
      case OcgMessageType.SELECT_BATTLECMD: return this.battle(req, board);
      case OcgMessageType.SELECT_CARD: return this.selectCard(req, board, view);
      case OcgMessageType.SELECT_TRIBUTE: return this.selectTribute(req, board);
      case OcgMessageType.SELECT_UNSELECT_CARD: return this.selectUnselect(req, board, view);
      case OcgMessageType.SELECT_CHAIN: return this.chain(req, board);
      case OcgMessageType.SELECT_EFFECTYN: return { type: OcgResponseType.SELECT_EFFECTYN, yes: true };
      case OcgMessageType.SELECT_YESNO: return { type: OcgResponseType.SELECT_YESNO, yes: true };
      case OcgMessageType.SELECT_OPTION: return { type: OcgResponseType.SELECT_OPTION, index: 0 };
      case OcgMessageType.SELECT_POSITION: return this.position(req, board);
      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD: return this.place(req);
      default: return this.fallback.respond(req);
    }
  }

  // ── Main Phase ────────────────────────────────────────────────────────────

  private idle(req: Req<OcgMessageType.SELECT_IDLECMD>, b: Board): DuelResponse {
    const options: { action: SelectIdleCMDAction; index: number | null; score: number }[] = [];
    const add = (action: SelectIdleCMDAction, index: number | null, score: number) => options.push({ action, index, score });

    req.summons.forEach((c, i) => add(SelectIdleCMDAction.SELECT_SUMMON, i, this.scoreSummon(c.code, "attack", b)));
    req.monster_sets.forEach((c, i) => add(SelectIdleCMDAction.SELECT_MONSTER_SET, i, this.scoreSummon(c.code, "set", b)));
    req.special_summons.forEach((_, i) => add(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, i, 65));
    req.activates.forEach((c, i) => add(SelectIdleCMDAction.SELECT_ACTIVATE, i, this.scoreActivation(c, b)));
    req.spell_sets.forEach((c, i) => add(SelectIdleCMDAction.SELECT_SPELL_SET, i, this.scoreSpellSet(c.code)));
    req.pos_changes.forEach((c, i) => add(SelectIdleCMDAction.SELECT_POS_CHANGE, i, this.scorePosChange(c, b)));
    if (req.to_bp) add(SelectIdleCMDAction.TO_BP, null, b.myMonsters.some(isAttackPosition) ? 10 : -1);
    if (req.to_ep) add(SelectIdleCMDAction.TO_EP, null, 0);

    const best = options.reduce((a, o) => (o.score > a.score ? o : a));
    return { type: OcgResponseType.SELECT_IDLECMD, action: best.action, index: best.index };
  }

  /** Invocation Normale (ATK recto) ou pose (DEF verso) d'un monstre de la main. */
  private scoreSummon(code: number, mode: "attack" | "set", b: Board): number {
    const data = this.cards.data(code);
    if (!data) return -1;
    const tributes = this.cards.tributesNeeded(code);
    if (tributes > 0) {
      // Ne sacrifier que si le nouveau monstre vaut plus que ce qu'il coûte.
      const cost = b.myMonsters.map((m) => b.value(m)).sort((x, y) => x - y).slice(0, tributes);
      if (cost.length < tributes || data.attack <= cost.reduce((s, v) => s + v, 0)) return -1;
    }
    const strong = data.attack >= b.oppThreat;
    if (mode === "attack") return strong ? 60 + data.attack / 1000 : 25 + data.attack / 1000;
    return strong ? 30 : 55 + data.defense / 1000;
  }

  /** Activation d'une carte/effet, d'après ses catégories et l'état du terrain. */
  private scoreActivation(c: CardRef, b: Board): number {
    const mass = MASS_REMOVAL[c.code];
    if (mass) {
      const zone = mass.zone === "monsters" ? OcgLocation.MZONE : OcgLocation.SZONE;
      const theirLoss = b.sum(b.cardsOf(b.opp, zone));
      // La carte activée elle-même ne compte pas dans nos pertes.
      const ourLoss = mass.sides === "both"
        ? b.sum(b.cardsOf(b.me, zone).filter((x) => !(x.location === c.location && x.sequence === c.sequence)))
        : 0;
      return theirLoss > ourLoss ? 70 + (theirLoss - ourLoss) / 1000 : -1;
    }

    const has = (cat: number) => this.cards.has(c.code, cat);
    // Effet de monstre : en général bénéfique, sauf une destruction sans cible adverse
    // (Breaker sans Magie/Piège adverse détruirait une de nos cartes).
    if (c.location === OcgLocation.MZONE) {
      // (Catégories de toute la carte : un monstre qui pioche, cherche ou invoque garde son 30.)
      if (!has(Category.DESTROY) || has(Category.DRAW | Category.SEARCH | Category.TOHAND | Category.SPECIAL_SUMMON)) return 30;
      const targets = this.cards.targetsSpellTrapsOnly(c.code) ? b.cardsOf(b.opp, OcgLocation.SZONE) : b.oppField;
      return targets.length > 0 ? 30 : -1;
    }
    if (has(Category.DRAW)) return 100;
    if (has(Category.DESTROY) || has(Category.REMOVE) || has(Category.TOHAND) && has(Category.TODECK)) {
      return b.oppField.length > 0 ? 80 : -1;
    }
    if (has(Category.CONTROL)) return b.oppMonsters.length > 0 ? 75 : -1;
    // Le moteur ne propose une Fusion que si elle est possible : c'est presque toujours un gros monstre.
    if (has(Category.FUSION_SUMMON)) return b.myMonsters.length < 5 ? 85 : -1;
    if (has(Category.SPECIAL_SUMMON)) {
      const best = Math.max(0, ...b.graveMonsters.map((m) => m.attack));
      return best >= 1000 && b.myMonsters.length < 5 ? 65 + best / 1000 : -1;
    }
    if (this.cards.isType(c.code, OcgType.EQUIP) || has(Category.ATKCHANGE)) {
      return b.myMonsters.some((m) => m.known && !(m.position & OcgPosition.FACEDOWN)) ? 50 : -1;
    }
    if (has(Category.POSITION)) return b.oppMonsters.length > 0 ? 45 : -1;
    if (has(Category.DAMAGE)) return 40;
    if (has(Category.RECOVER)) return 35;
    return 30;
  }

  private scoreSpellSet(code: number): number {
    if (this.cards.isType(code, OcgType.TRAP)) return 45;
    if (this.cards.isType(code, OcgType.QUICKPLAY)) return 15;
    return -1; // une Magie Normale posée ne sert à rien de plus qu'activée
  }

  private scorePosChange(c: CardRef, b: Board): number {
    const m = b.myMonsters.find((x) => x.sequence === c.sequence);
    if (!m) return -1;
    const inAttack = isAttackPosition(m);
    if (b.view.phase === OcgPhase.MAIN1) {
      // Passer en attaque (ou retourner) un monstre capable de battre la menace.
      return !inAttack && m.attack > b.oppThreat && m.attack >= 1000 ? 35 : -1;
    }
    // Main Phase 2 : protéger un monstre trop faible.
    return inAttack && m.attack < b.oppThreat && m.defense > m.attack ? 35 : -1;
  }

  // ── Battle Phase ──────────────────────────────────────────────────────────

  private battle(req: Req<OcgMessageType.SELECT_BATTLECMD>, b: Board): DuelResponse {
    let best = { index: -1, score: 0, target: null as { controller: number; sequence: number } | null };
    req.attacks.forEach((a, index) => {
      const attacker = b.myMonsters.find((m) => m.sequence === a.sequence);
      if (!attacker) return;
      const plan = this.bestTarget(attacker.attack, a.can_direct, b);
      if (plan.score > best.score) best = { index, ...plan };
    });

    if (best.index >= 0) {
      this.plannedTarget = best.target;
      return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: best.index };
    }
    const action = req.to_m2 ? SelectBattleCMDAction.TO_M2 : SelectBattleCMDAction.TO_EP;
    return { type: OcgResponseType.SELECT_BATTLECMD, action, index: null };
  }

  /** Meilleure cible pour un attaquant (null = attaque directe), et son intérêt (> 0 : rentable). */
  private bestTarget(atk: number, canDirect: boolean, b: Board) {
    let best = { score: -1, target: null as { controller: number; sequence: number } | null };
    if (b.oppMonsters.length === 0 || canDirect) best = { score: atk + (atk >= b.view.lp(b.opp) ? 10000 : 0), target: null };
    for (const t of b.oppMonsters) {
      let score: number;
      if (!t.known) score = atk >= 1900 ? 300 + atk / 10 : -1; // verso : DEF supposée ~1500
      else if (isAttackPosition(t)) {
        score = atk > t.attack ? 1000 + t.attack + (atk - t.attack) : atk === t.attack ? 100 : -1;
      } else score = atk > t.defense ? 500 + t.attack : -1;
      if (score > best.score) best = { score, target: { controller: t.controller, sequence: t.sequence } };
    }
    return best;
  }

  // ── Sélections ────────────────────────────────────────────────────────────

  /** Intérêt de sélectionner une carte, selon ce que la sélection va lui faire. */
  private selectionScore(c: CardRef, hint: number | null, b: Board): number {
    const v = b.value(b.resolve(c));
    const mine = c.controller === b.me;
    if (hint !== null && BUFF_HINTS.has(hint)) return mine ? v + 10000 : -v;
    if (hint !== null && (COST_HINTS.has(hint) || HARM_HINTS.has(hint))) return mine ? -v : v;
    return v; // gain (récupérer, invoquer…) : la meilleure carte, d'où qu'elle vienne
  }

  /** Nombre de cartes à prendre : le minimum pour un coût, sinon toutes les bonnes dans la limite. */
  private pickCount(scores: number[], min: number, max: number, hint: number | null): number {
    if (hint !== null && COST_HINTS.has(hint)) return min;
    return Math.max(min, Math.min(max, scores.filter((s) => s > 0).length));
  }

  private selectCard(req: Req<OcgMessageType.SELECT_CARD>, b: Board, view: DuelView): DuelResponse {
    const hint = view.lastSelectHint(b.me);
    if (hint === Hint.ATTACKTARGET && this.plannedTarget) {
      const t = this.plannedTarget;
      const i = req.selects.findIndex((c) => c.controller === t.controller && c.sequence === t.sequence);
      this.plannedTarget = null;
      if (i >= 0) return { type: OcgResponseType.SELECT_CARD, indicies: [i] };
    }
    const scored = req.selects.map((c, i) => ({ i, s: this.selectionScore(c, hint, b) })).sort((x, y) => y.s - x.s);
    const count = this.pickCount(scored.map((x) => x.s), req.min, Math.min(req.max, req.selects.length), hint);
    return { type: OcgResponseType.SELECT_CARD, indicies: scored.slice(0, count).map((x) => x.i) };
  }

  private selectTribute(req: Req<OcgMessageType.SELECT_TRIBUTE>, b: Board): DuelResponse {
    const order = req.selects.map((c, i) => ({ i, c, s: this.selectionScore(c, Hint.RELEASE, b) })).sort((x, y) => y.s - x.s);
    const chosen: number[] = [];
    let total = 0;
    for (const { i, c } of order) {
      if (total >= req.min) break;
      chosen.push(i);
      total += c.release_param;
    }
    return { type: OcgResponseType.SELECT_TRIBUTE, indicies: chosen };
  }

  private selectUnselect(req: Req<OcgMessageType.SELECT_UNSELECT_CARD>, b: Board, view: DuelView): DuelResponse {
    const hint = view.lastSelectHint(b.me);
    const scoreOf = (c: CardRef) => this.selectionScore(c, hint, b);
    const all = [...req.select_cards, ...req.unselect_cards].map(scoreOf);
    const wanted = this.pickCount(all, req.min, req.max, hint);
    const selected = req.unselect_cards.length;
    const candidates = req.select_cards.map((c, i) => ({ i, s: scoreOf(c) })).sort((x, y) => y.s - x.s);
    if (req.can_finish && (selected >= wanted || candidates.length === 0)) {
      return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
    }
    if (candidates.length === 0) return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
    return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: candidates[0]!.i };
  }

  private chain(req: Req<OcgMessageType.SELECT_CHAIN>, b: Board): DuelResponse {
    if (req.selects.length === 0) return { type: OcgResponseType.SELECT_CHAIN, index: null };
    const attack = this.pendingAttack;
    const underAttack = attack !== null && attack.controller !== req.player && (attack.direct ? attack.attack >= 1000 : attack.attack >= 1500);
    const scored = req.selects.map((c, i) => {
      let s = this.scoreActivation(c, b);
      // Pièges de réaction (Negate Attack, Mirror Force…) : à garder pour une attaque qui fait mal.
      if (this.cards.respondsToAttack(c.code)) s = underAttack ? Math.max(s, 70) : Math.min(s, 20);
      return { i, s };
    }).sort((x, y) => y.s - x.s);
    const best = scored[0]!;
    const index = req.forced || best.s >= 40 ? best.i : null;
    return { type: OcgResponseType.SELECT_CHAIN, index };
  }

  private position(req: Req<OcgMessageType.SELECT_POSITION>, b: Board): DuelResponse {
    const options = ocgPositionParse(req.positions);
    const data = this.cards.data(req.code);
    const attack = !data || data.attack >= data.defense || data.attack >= b.oppThreat;
    const preferred = attack
      ? [OcgPosition.FACEUP_ATTACK, OcgPosition.FACEUP_DEFENSE]
      : [OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_ATTACK];
    const position = preferred.find((p) => options.includes(p as (typeof options)[number])) ?? options[0]!;
    return { type: OcgResponseType.SELECT_POSITION, position };
  }

  private place(req: Req<OcgMessageType.SELECT_PLACE | OcgMessageType.SELECT_DISFIELD>): DuelResponse {
    // Placer chez soi ; neutraliser une zone chez l'adversaire.
    const wantOwnSide = req.type === OcgMessageType.SELECT_PLACE;
    const places = freePlaces(req.player, req.field_mask)
      .sort((x, y) => Number((y.player === req.player) === wantOwnSide) - Number((x.player === req.player) === wantOwnSide))
      .slice(0, req.count);
    return req.type === OcgMessageType.SELECT_PLACE
      ? { type: OcgResponseType.SELECT_PLACE, places }
      : { type: OcgResponseType.SELECT_DISFIELD, places };
  }
}

function isAttackPosition(c: VisibleCard): boolean {
  return (c.position & OcgPosition.ATTACK) !== 0;
}

/** Instantané du terrain du point de vue d'un joueur, pour une décision. */
class Board {
  readonly opp: 0 | 1;
  readonly myMonsters: VisibleCard[];
  readonly oppMonsters: VisibleCard[];
  readonly oppField: VisibleCard[];
  readonly graveMonsters: VisibleCard[];
  /** ATK du plus fort monstre adverse visible (0 si aucun). */
  readonly oppThreat: number;

  constructor(readonly view: DuelView, readonly me: 0 | 1, private readonly cards: CardKnowledge) {
    this.opp = (1 - me) as 0 | 1;
    this.myMonsters = this.cardsOf(me, OcgLocation.MZONE);
    this.oppMonsters = this.cardsOf(this.opp, OcgLocation.MZONE);
    this.oppField = [...this.oppMonsters, ...this.cardsOf(this.opp, OcgLocation.SZONE)];
    this.graveMonsters = [...this.cardsOf(me, OcgLocation.GRAVE), ...this.cardsOf(this.opp, OcgLocation.GRAVE)]
      .filter((c) => (c.type & OcgType.MONSTER) !== 0);
    this.oppThreat = Math.max(0, ...this.oppMonsters.filter((m) => m.known).map((m) => m.attack));
  }

  cardsOf(controller: 0 | 1, location: number): VisibleCard[] {
    return this.view.cards(this.me, controller, location);
  }

  /** Valeur approximative d'une carte (≈ ATK pour un monstre). */
  value(c: VisibleCard): number {
    if (!c.known) return c.location === OcgLocation.MZONE ? UNKNOWN_MONSTER_VALUE : SPELL_VALUE;
    if (c.type & OcgType.MONSTER) return Math.max(c.attack, 100);
    return SPELL_VALUE;
  }

  sum(cards: VisibleCard[]): number {
    return cards.reduce((s, c) => s + this.value(c), 0);
  }

  /** État visible d'une carte désignée dans une demande (terrain via le moteur, ailleurs via la base). */
  resolve(c: CardRef): VisibleCard {
    const controller = c.controller as 0 | 1;
    if (c.location === OcgLocation.MZONE || c.location === OcgLocation.SZONE || c.location === OcgLocation.GRAVE) {
      const seen = this.view.cardAt(this.me, controller, c.location, c.sequence);
      if (seen) return seen;
    }
    const data = controller === this.me || c.location === OcgLocation.GRAVE ? this.cards.data(c.code) : undefined;
    return data
      ? { controller, location: c.location, sequence: c.sequence, known: true, code: c.code,
          position: 0, type: data.type, level: data.level, attack: data.attack, defense: data.defense, materials: [], counters: 0 }
      : { controller, location: c.location, sequence: c.sequence, known: false, code: 0,
          position: 0, type: 0, level: 0, attack: 0, defense: 0, materials: [], counters: 0 };
  }
}
