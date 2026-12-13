/**
 * IA par simulation (prototype). Pour chaque décision importante (Main Phase, Battle Phase,
 * enchaînement, oui/non, choix d'une carte), elle essaie chaque option légale sur une copie
 * du moteur : elle joue la suite avec l'IA heuristique pour les deux camps jusqu'à un horizon
 * de quelques tours, note la position obtenue, puis revient à l'état réel. Elle garde l'option
 * la mieux notée. Les autres demandes (zones, positions, sommes…) vont à l'IA heuristique.
 *
 * Information cachée : la copie du moteur contient les vraies cartes cachées de l'adversaire et
 * l'ordre réel des decks. Avant chaque simulation, on redistribue donc au hasard sa main, son deck
 * et ses cartes posées face verso (l'IA ne connaît que l'ensemble des cartes, pas laquelle est
 * où), et on mélange notre deck.
 */
import { OcgMessageType, OcgResponseType, SelectBattleCMDAction, SelectIdleCMDAction } from "@n1xx1/ocgcore-wasm";
import type { DuelEngine, DuelMessage, DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelView } from "../../game/DuelView.ts";
import { isSelectRequest, type Player, type SelectRequest } from "../Player.ts";
import { HeuristicPlayer } from "../heuristic/HeuristicPlayer.ts";
import { RandomPlayer } from "../RandomPlayer.ts";
import type { CardKnowledge } from "../heuristic/CardKnowledge.ts";
import { createRng, shuffle, type Rng } from "../rng.ts";
import { OcgLocation, OcgPosition, OcgType } from "@n1xx1/ocgcore-wasm";

/** Séquence de la zone Terrain dans OcgLocation.SZONE. */
const FIELD_ZONE = 5;
import { evaluate } from "./evaluate.ts";
import { LearnedEvaluator } from "../../learning/LearnedEvaluator.ts";

/** Note apprise (logit) ramenée à l'échelle de la note à la main (marge de 500 = 0,1 de logit). */
const LOGIT_SCALE = 5000;

export interface SimulationPlayerOptions {
  name: string;
  knowledge: CardKnowledge;
  rng: Rng;
  /** Moteur du duel réel : il doit savoir faire snapshot()/restore(). */
  engine: DuelEngine;
  /** Nombre de débuts de tour à franchir avant d'arrêter une simulation (défaut : 2). */
  horizon?: number;
  /** Nombre maximal d'options essayées par décision (défaut : 12, les autres sont ignorées). */
  maxCandidates?: number;
  /** Redistribuer les cartes cachées avant chaque simulation (défaut : true ; false = l'IA triche). */
  hideCards?: boolean;
  /** Nombre de tirages des cartes cachées par décision, dont on fait la moyenne (défaut : 2). */
  worlds?: number;
  /** Avance de note exigée pour préférer une option à celle de l'heuristique (défaut : 500). */
  margin?: number;
  /**
   * Décisions suivantes du même tour essayées elles aussi (défaut : 0 = premier coup seulement).
   * Mesuré à 1 : ~3× plus long pour un gain non mesurable (143 contre 142 victoires sur 180).
   */
  planDepth?: number;
  /** Options essayées à chaque décision suivante (défaut : 6). */
  planWidth?: number;
  /**
   * Avance exigée pour renoncer à une attaque que l'heuristique ferait (défaut : 3000). Les
   * simulations imaginent des pièges dans les cartes posées adverses : avec 2 tirages seulement,
   * cette peur suffisait à ne plus attaquer, ce qui paraît absurde au joueur.
   */
  skipAttackMargin?: number;
  /** Note des positions à l'horizon : faite à la main (défaut) ou apprise (src/learning). */
  evaluator?: "hand" | "learned";
}

interface RolloutLimits {
  /** Tour de la décision réelle (la planification ne porte que sur ce tour). */
  startTurn: number;
  /** Arrêt de la simulation au début du tour qui suit celui-ci. */
  stopAtTurn: number;
}

/** Statistiques cumulées, pour le banc d'essai. */
export interface SimulationStats {
  decisions: number;
  searched: number;
  rollouts: number;
  ms: number;
  /** Décision simulée la plus longue. */
  maxMs: number;
  /** Recherches abandonnées sur erreur (choix de l'heuristique joué). */
  failures: number;
}

const MAX_ROLLOUT_STEPS = 2000;
const MAX_ROLLOUT_RETRIES = 20;

export class SimulationPlayer implements Player {
  readonly name: string;
  readonly stats: SimulationStats = { decisions: 0, searched: 0, rollouts: 0, ms: 0, maxMs: 0, failures: 0 };
  private readonly engine: DuelEngine;
  private readonly knowledge: CardKnowledge;
  private readonly rng: Rng;
  private readonly heuristic: HeuristicPlayer;
  private readonly horizon: number;
  private readonly maxCandidates: number;
  private readonly hideCards: boolean;
  private readonly worlds: number;
  private readonly margin: number;
  private readonly planDepth: number;
  private readonly planWidth: number;
  private readonly learned: LearnedEvaluator | null;
  private readonly skipAttackMargin: number;

  constructor(options: SimulationPlayerOptions) {
    if (!options.engine.snapshot || !options.engine.restore) throw new Error("Ce moteur ne sait pas faire d'instantanés");
    this.name = options.name;
    this.engine = options.engine;
    this.knowledge = options.knowledge;
    this.rng = options.rng;
    this.heuristic = new HeuristicPlayer({ name: options.name, knowledge: options.knowledge, rng: options.rng });
    this.horizon = options.horizon ?? 2;
    this.maxCandidates = options.maxCandidates ?? 12;
    this.hideCards = options.hideCards ?? true;
    this.worlds = Math.max(1, options.worlds ?? 2);
    this.margin = options.margin ?? 500;
    this.planDepth = Math.max(0, options.planDepth ?? 0);
    this.planWidth = Math.max(1, options.planWidth ?? 6);
    this.skipAttackMargin = options.skipAttackMargin ?? 3000;
    this.learned = options.evaluator === "learned" ? new LearnedEvaluator(options.knowledge) : null;
    if (this.hideCards && !options.engine.runScript) throw new Error("Ce moteur ne sait pas exécuter de script");
  }

  observe(message: DuelMessage, view: DuelView): void {
    this.heuristic.observe(message, view);
  }

  respond(req: SelectRequest, view: DuelView): DuelResponse {
    this.stats.decisions++;
    const candidates = candidatesFor(req);
    if (candidates.length < 2) return candidates[0] ?? this.heuristic.respond(req, view);

    // Le choix de l'heuristique passe en premier : c'est le choix par défaut.
    const options = this.optionsFor(req, view, this.heuristic, this.maxCandidates);
    const fallback = options[0]!;
    const limits: RolloutLimits = { startTurn: view.turn, stopAtTurn: view.turn + this.horizon };

    const t0 = performance.now();
    const snapshot = this.engine.snapshot!();
    const totals = options.map(() => 0);
    this.engine.setQuiet?.(true);
    try {
      for (let w = 0; w < this.worlds; w++) {
        // Même tirage des cartes cachées et même hasard des joueurs simulés pour toutes les
        // options : on les compare dans le même « monde », seule l'option diffère.
        const world = Math.floor(this.rng() * 2 ** 31);
        const playSeed = Math.floor(this.rng() * 2 ** 31);
        options.forEach((response, i) => {
          this.engine.restore!(snapshot);
          if (this.hideCards) this.redistributeHidden(req.player as 0 | 1, createRng(world));
          totals[i]! += this.rollout(req.player as 0 | 1, response, view, playSeed, this.planDepth, limits);
          this.stats.rollouts++;
        });
      }
    } catch (err) {
      // Une simulation qui échoue ne doit pas arrêter le vrai duel : on joue le choix de l'heuristique.
      this.stats.failures++;
      this.engine.restore!(snapshot);
      this.engine.setQuiet?.(false);
      console.warn(`IA par simulation : simulation impossible (${(err as Error).message}), choix de l'heuristique`);
      return fallback;
    } finally {
      this.engine.restore!(snapshot);
      this.engine.setQuiet?.(false);
    }
    // On ne s'écarte du choix de l'heuristique (options[0]) que pour un gain net : une seule
    // partie simulée est bruitée, un petit écart ne prouve rien.
    const base = totals[0]! / this.worlds;
    let best = { response: fallback, score: -Infinity };
    options.forEach((response, i) => {
      const score = totals[i]! / this.worlds - (i > 0 ? this.marginFor(fallback, response) : 0);
      if (i > 0 && score > Math.max(best.score, base)) best = { response, score };
    });
    this.stats.searched++;
    const ms = performance.now() - t0;
    this.stats.ms += ms;
    this.stats.maxMs = Math.max(this.stats.maxMs, ms);
    // L'heuristique a pu préparer une cible d'attaque pour SON attaquant : à oublier si on en joue un autre.
    if (best.response !== fallback) this.heuristic.forgetPlan();
    return best.response;
  }

  /** Avance exigée pour jouer `response` plutôt que le choix de l'heuristique. */
  private marginFor(fallback: DuelResponse, response: DuelResponse): number {
    const attacks = (r: DuelResponse) => r.type === OcgResponseType.SELECT_BATTLECMD && r.action === SelectBattleCMDAction.SELECT_BATTLE;
    return attacks(fallback) && !attacks(response) ? this.skipAttackMargin : this.margin;
  }

  /**
   * Redistribue au hasard les cartes adverses que l'IA ne voit pas (main, deck, cartes posées
   * face verso) et mélange notre deck : les simulations ne profitent plus de ce que l'IA ne
   * peut pas savoir. Une carte posée reçoit une carte du même genre : monstre dans la zone
   * Monstre, Magie ou Piège dans la zone Magie/Piège, Magie de Terrain dans la zone Terrain.
   */
  private redistributeHidden(me: 0 | 1, rng: Rng): void {
    const opp = (1 - me) as 0 | 1;
    const cards = (p: 0 | 1, loc: number) => this.engine.queryLocation(p, loc)
      .flatMap((c, sequence) => (c ? [{ code: c.code, sequence, faceDown: (c.position & OcgPosition.FACEDOWN) !== 0 }] : []));
    const set = [
      ...cards(opp, OcgLocation.MZONE).filter((c) => c.faceDown)
        .map((c) => ({ ...c, loc: "LOCATION_MZONE", fits: (code: number) => this.knowledge.isMonster(code) })),
      ...cards(opp, OcgLocation.SZONE).filter((c) => c.faceDown)
        .map((c) => ({ ...c, loc: "LOCATION_SZONE", fits: (code: number) => c.sequence === FIELD_ZONE
          ? this.knowledge.isType(code, OcgType.FIELD)
          : this.knowledge.isType(code, OcgType.SPELL | OcgType.TRAP) && !this.knowledge.isType(code, OcgType.FIELD) })),
    ];
    const handAndDeck = [...cards(opp, OcgLocation.HAND), ...cards(opp, OcgLocation.DECK)].map((c) => c.code);
    const pool = shuffle(rng, [...handAndDeck, ...set.map((c) => c.code)]);
    const take = (i: number) => pool.splice(i, 1)[0]!;
    // Les cartes posées d'abord ; sans carte du bon genre dans le tas, la carte garde son identité.
    const setCodes = set.map((c) => {
      const i = pool.findIndex((code) => c.fits(code));
      if (i >= 0) return take(i);
      // Aucune carte du bon genre : la carte garde son identité (retirée du tas si elle y est encore).
      const own = pool.indexOf(c.code);
      if (own >= 0) take(own);
      return c.code;
    });
    const myDeck = shuffle(rng, cards(me, OcgLocation.DECK).map((c) => c.code));

    // Card.Recreate change l'identité d'une carte (code, stats, effets) sans la déplacer :
    // contrairement à un retrait/ajout, c'est permis hors résolution d'effet.
    const recreate = (card: string, code: string | number) =>
      `if ${card}:GetOriginalCode()~=${code} then ${card}:Recreate(${code},nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,true) end\n`;
    const assign = (p: 0 | 1, locs: string, list: number[]) => `do
  local codes={${list.join(",")}}
  local g=Duel.GetFieldGroup(${p},${locs},0)
  local i=1
  local c=g:GetFirst()
  while c do
    ${recreate("c", "codes[i]")}    i=i+1
    c=g:GetNext()
  end
end
`;
    const script = set.map((c, i) => recreate(`Duel.GetFieldCard(${opp},${c.loc},${c.sequence})`, setCodes[i]!)).join("")
      + assign(opp, "LOCATION_HAND|LOCATION_DECK", pool) + assign(me, "LOCATION_DECK", myDeck);
    if (!this.engine.runScript!("simulation.lua", script)) throw new Error("Redistribution des cartes cachées impossible");
  }

  /**
   * Joue `first` puis la suite (heuristique des deux côtés) sur le moteur courant, jusqu'à
   * l'horizon ou la fin du duel, et renvoie la note de la position pour `me`.
   * Planification du tour : tant que `depth` > 0, une nouvelle décision de `me` dans le même tour
   * n'est pas laissée à l'heuristique : ses options sont essayées à leur tour (voir plan) et la
   * meilleure suite donne la note. L'IA compare ainsi des suites de coups, pas seulement le premier.
   */
  private rollout(me: 0 | 1, first: DuelResponse, startView: DuelView, seed: number, depth: number, limits: RolloutLimits): number {
    const view = startView.fork();
    const players = [0, 1].map((p) => new HeuristicPlayer({ name: `sim${p}`, knowledge: this.knowledge, rng: createRng(seed + p) }));
    // Réponse refusée en cours de simulation : on retente au hasard (le moteur ne renvoie pas la demande).
    const retryPlayer = new RandomPlayer({ name: "sim-retry", rng: createRng(seed + 2), catalog: () => this.knowledge.catalog() });
    let winner: 0 | 1 | null = null;
    let retries = 0;
    let pending: SelectRequest | null = null;

    this.engine.respond(first);
    for (let steps = 0; steps < MAX_ROLLOUT_STEPS; steps++) {
      const status = this.engine.process();
      let retry = false;
      for (const msg of this.engine.messages()) {
        if (msg.type === OcgMessageType.NEW_TURN && view.turn + 1 > limits.stopAtTurn) return this.horizonScore(view, me);
        view.observe(msg);
        if (msg.type === OcgMessageType.WIN) winner = msg.player as 0 | 1;
        if (msg.type === OcgMessageType.RETRY) {
          // Réponse refusée dès le premier coup : l'option n'est pas jouable.
          if (steps === 0) return -Infinity;
          retry = true;
          continue;
        }
        if (isSelectRequest(msg)) pending = msg;
        else for (const p of players) p.observe(msg, view);
      }
      if (status === "end" || winner !== null) return evaluate(this.engine, view, me, winner, view.turn - limits.startTurn);
      if (status === "waiting") {
        if (!pending) break;
        if (retry && ++retries > MAX_ROLLOUT_RETRIES) break;
        if (!retry && depth > 0 && pending.player === me && view.turn === limits.startTurn) {
          const options = this.optionsFor(pending, view, players[me]!, this.planWidth);
          if (options.length > 1) return this.plan(me, options, view, seed, depth - 1, limits);
        }
        this.engine.respond(retry ? retryPlayer.respond(pending) : players[pending.player]!.respond(pending, view));
      }
    }
    return this.horizonScore(view, me);
  }

  /** Note d'une position à l'horizon (partie pas finie). */
  private horizonScore(view: DuelView, me: 0 | 1): number {
    return this.learned ? this.learned.logit(this.engine, view, me) * LOGIT_SCALE : evaluate(this.engine, view, me, null);
  }

  /** Meilleure note parmi `options`, chacune jouée depuis l'état courant du moteur (restauré entre deux). */
  private plan(me: 0 | 1, options: DuelResponse[], view: DuelView, seed: number, depth: number, limits: RolloutLimits): number {
    const snapshot = this.engine.snapshot!();
    let best = -Infinity;
    for (const option of options) {
      this.engine.restore!(snapshot);
      best = Math.max(best, this.rollout(me, option, view, seed, depth, limits));
      this.stats.rollouts++;
    }
    return best;
  }

  /** Options à essayer : le choix de l'heuristique d'abord, puis les autres options légales (au plus `max`). */
  private optionsFor(req: SelectRequest, view: DuelView, heuristic: HeuristicPlayer, max: number): DuelResponse[] {
    const candidates = candidatesFor(req);
    if (candidates.length < 2) return candidates;
    const first = heuristic.respond(req, view);
    return [first, ...candidates.filter((c) => !sameResponse(c, first))].slice(0, max);
  }

}

/** Options légales d'une demande qu'on sait énumérer ; [] = laisser l'heuristique décider. */
export function candidatesFor(req: SelectRequest): DuelResponse[] {
  switch (req.type) {
    case OcgMessageType.SELECT_IDLECMD: {
      const out: DuelResponse[] = [];
      const add = (action: SelectIdleCMDAction, list: readonly unknown[]) =>
        list.forEach((_, index) => out.push({ type: OcgResponseType.SELECT_IDLECMD, action, index }));
      add(SelectIdleCMDAction.SELECT_SUMMON, req.summons);
      add(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, req.special_summons);
      add(SelectIdleCMDAction.SELECT_MONSTER_SET, req.monster_sets);
      add(SelectIdleCMDAction.SELECT_ACTIVATE, req.activates);
      add(SelectIdleCMDAction.SELECT_SPELL_SET, req.spell_sets);
      add(SelectIdleCMDAction.SELECT_POS_CHANGE, req.pos_changes);
      if (req.to_bp) out.push({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null });
      if (req.to_ep) out.push({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null });
      return out;
    }
    case OcgMessageType.SELECT_BATTLECMD: {
      const out: DuelResponse[] = [];
      req.attacks.forEach((_, index) => out.push({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index }));
      req.chains.forEach((_, index) => out.push({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index }));
      if (req.to_m2) out.push({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null });
      if (req.to_ep) out.push({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null });
      return out;
    }
    case OcgMessageType.SELECT_CHAIN: {
      const out: DuelResponse[] = req.selects.map((_, index) => ({ type: OcgResponseType.SELECT_CHAIN, index }));
      if (!req.forced) out.push({ type: OcgResponseType.SELECT_CHAIN, index: null });
      return out;
    }
    case OcgMessageType.SELECT_EFFECTYN:
      return [true, false].map((yes) => ({ type: OcgResponseType.SELECT_EFFECTYN, yes }));
    case OcgMessageType.SELECT_YESNO:
      return [true, false].map((yes) => ({ type: OcgResponseType.SELECT_YESNO, yes }));
    case OcgMessageType.SELECT_OPTION:
      return req.options.map((_, index) => ({ type: OcgResponseType.SELECT_OPTION, index }));
    case OcgMessageType.SELECT_CARD:
      // Choix d'une seule carte (cible d'attaque, d'effet…) : chaque carte est une option.
      // (Une sélection annulable, comme la cible d'attaque, est essayée sans l'option « annuler ».)
      return req.min === 1 && req.max === 1
        ? req.selects.map((_, index) => ({ type: OcgResponseType.SELECT_CARD, indicies: [index] }))
        : [];
    default:
      return [];
  }
}

function sameResponse(a: DuelResponse, b: DuelResponse): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
