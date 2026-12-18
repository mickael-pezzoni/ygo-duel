/**
 * Adversaire des leçons du tutoriel : passif (il ne fait que ce que la leçon lui demande),
 * pour que la situation préparée se déroule comme prévu.
 *  - Ses tours : il invoque les monstres de `summon`, puis active les cartes de `activate`, puis finit son tour
 *    (il n'attaque que si `attack` est vrai).
 *  - En réponse : il n'active que les cartes de `activate` (pièges, effets), et dit non au reste.
 *  - Les choix de détail (cibles, zones, positions…) sont laissés à l'heuristique.
 */
import { OcgMessageType, OcgResponseType, SelectBattleCMDAction, SelectIdleCMDAction } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage, DuelResponse } from "../engine/DuelEngine.ts";
import type { DuelView } from "../game/DuelView.ts";
import type { Player, SelectRequest } from "./Player.ts";

export interface TutorialScript {
  /** Cartes que l'adversaire active dès qu'il le peut (Main Phase, chaîne, « activer l'effet ? »). */
  activate?: number[];
  /** Monstres qu'il invoque normalement pendant son tour. */
  summon?: number[];
  /** Cartes qu'il pose face verso pendant son tour (monstres en Défense, Magies et Pièges). */
  set?: number[];
  /** Il attaque avec ses monstres pendant son tour. */
  attack?: boolean;
  /** Cibles qu'il choisit en priorité (parmi ses propres cartes d'abord) : par ex. le monstre à équiper. */
  pick?: number[];
  /**
   * Duel guidé (plusieurs tours) : un script par tour (numéro de tour du duel, à partir de 1).
   * Il remplace le script général pendant ce tour.
   */
  turns?: Record<number, Omit<TutorialScript, "turns">>;
}

export class TutorialPlayer implements Player {
  readonly name = "Tutoriel";
  /** Cartes déjà activées : chacune une seule fois (sinon une carte toujours activable bloquerait le duel). */
  private readonly used = new Set<string>();

  constructor(private readonly script: TutorialScript, private readonly details: Player) {}

  observe(message: DuelMessage, view: DuelView): void {
    this.details.observe?.(message, view);
  }

  /** kind : ce qu'il en fait (une carte posée au tour 2 peut encore être activée au tour 4). */
  private wants(code: number, list: number[] | undefined, kind = "activate"): boolean {
    return !!list?.includes(code) && !this.used.has(`${kind}:${code}`);
  }
  private use(code: number, kind = "activate") { this.used.add(`${kind}:${code}`); }

  respond(req: SelectRequest, view: DuelView): DuelResponse {
    const s = this.script.turns ? (this.script.turns[view.turn] ?? {}) : this.script;
    switch (req.type) {
      case OcgMessageType.SELECT_IDLECMD: {
        // D'abord ses monstres, puis ses cartes (une Magie d'Équipement a besoin du monstre à équiper).
        const sum = req.summons.findIndex((c) => this.wants(c.code, s.summon, "summon"));
        if (sum >= 0) { this.use(req.summons[sum]!.code, "summon"); return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SUMMON, index: sum }; }
        const act = req.activates.findIndex((c) => this.wants(c.code, s.activate));
        if (act >= 0) { this.use(req.activates[act]!.code); return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: act }; }
        const set = req.monster_sets.findIndex((c) => this.wants(c.code, s.set, "set"));
        if (set >= 0) { this.use(req.monster_sets[set]!.code, "set"); return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_MONSTER_SET, index: set }; }
        const setSpell = req.spell_sets.findIndex((c) => this.wants(c.code, s.set, "set"));
        if (setSpell >= 0) { this.use(req.spell_sets[setSpell]!.code, "set"); return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPELL_SET, index: setSpell }; }
        if (s.attack && req.to_bp) return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null };
        return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null };
      }
      case OcgMessageType.SELECT_BATTLECMD: {
        const act = req.chains.findIndex((c) => this.wants(c.code, s.activate));
        if (act >= 0) { this.use(req.chains[act]!.code); return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index: act }; }
        if (s.attack && req.attacks.length) return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: 0 };
        return req.to_m2
          ? { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null }
          : { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null };
      }
      case OcgMessageType.SELECT_CHAIN: {
        const act = req.selects.findIndex((c) => this.wants(c.code, s.activate));
        if (act >= 0) { this.use(req.selects[act]!.code); return { type: OcgResponseType.SELECT_CHAIN, index: act }; }
        if (req.forced && req.selects.length) return { type: OcgResponseType.SELECT_CHAIN, index: 0 };
        return { type: OcgResponseType.SELECT_CHAIN, index: null };
      }
      case OcgMessageType.SELECT_CARD: {
        const want = (mine: boolean) => req.selects.findIndex((c) => !!s.pick?.includes(c.code) && (c.controller === req.player) === mine);
        const i = want(true) >= 0 ? want(true) : want(false);
        if (i >= 0 && req.min <= 1) return { type: OcgResponseType.SELECT_CARD, indicies: [i] };
        return this.details.respond(req, view);
      }
      case OcgMessageType.SELECT_EFFECTYN:
        if (this.wants(req.code, s.activate)) { this.use(req.code); return { type: OcgResponseType.SELECT_EFFECTYN, yes: true }; }
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      default:
        return this.details.respond(req, view);
    }
  }
}
