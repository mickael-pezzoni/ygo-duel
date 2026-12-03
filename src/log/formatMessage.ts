/**
 * Mise en forme lisible (en français) des messages du moteur et des réponses des joueurs.
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgPhase,
  OcgPosition,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  ocgHintString,
  ocgMessageTypeStrings,
  type OcgLocPos,
} from "@n1xx1/ocgcore-wasm";
import type { DuelMessage, DuelResponse } from "../engine/DuelEngine.ts";
import type { SelectRequest } from "../players/Player.ts";

export type NameOf = (code: number) => string;

const LOCATIONS: Record<number, string> = {
  [OcgLocation.DECK]: "deck",
  [OcgLocation.HAND]: "main",
  [OcgLocation.MZONE]: "zone monstre",
  [OcgLocation.SZONE]: "zone magie/piège",
  [OcgLocation.GRAVE]: "cimetière",
  [OcgLocation.REMOVED]: "bannissement",
  [OcgLocation.EXTRA]: "extra deck",
  [OcgLocation.OVERLAY]: "matériel Xyz",
  [OcgLocation.FZONE]: "zone terrain",
  [OcgLocation.PZONE]: "zone pendule",
};

const POSITIONS: Record<number, string> = {
  [OcgPosition.FACEUP_ATTACK]: "ATK recto",
  [OcgPosition.FACEDOWN_ATTACK]: "ATK verso",
  [OcgPosition.FACEUP_DEFENSE]: "DEF recto",
  [OcgPosition.FACEDOWN_DEFENSE]: "DEF verso",
  [OcgPosition.FACEUP]: "recto",
  [OcgPosition.FACEDOWN]: "verso",
};

const PHASES: Record<number, string> = {
  [OcgPhase.DRAW]: "Draw Phase",
  [OcgPhase.STANDBY]: "Standby Phase",
  [OcgPhase.MAIN1]: "Main Phase 1",
  [OcgPhase.BATTLE_START]: "Battle Phase",
  [OcgPhase.BATTLE_STEP]: "Battle Step",
  [OcgPhase.DAMAGE]: "Damage Step",
  [OcgPhase.DAMAGE_CAL]: "Calcul des dégâts",
  [OcgPhase.BATTLE]: "Fin de la Battle Phase",
  [OcgPhase.MAIN2]: "Main Phase 2",
  [OcgPhase.END]: "End Phase",
};

const WIN_REASONS: Record<number, string> = {
  0x0: "abandon",
  0x1: "LP de l'adversaire à 0",
  0x2: "l'adversaire ne peut plus piocher",
  0x3: "temps écoulé",
  0x4: "déconnexion",
};

export const P = (player: number) => `J${player + 1}`;
const defaultPlayerLabel = P;
const loc = (l: number) => LOCATIONS[l] ?? `lieu ${l}`;
const pos = (p: number) => POSITIONS[p] ?? `position ${p}`;
const typeName = (t: number) => (ocgMessageTypeStrings.get(t as OcgMessageType) ?? `msg ${t}`).toUpperCase();

/**
 * Le moteur désigne souvent une carte par sa zone (attaque, combat…) :
 * on garde la correspondance zone → passcode pour les cartes sur le terrain.
 */
export class BoardTracker {
  private readonly field = new Map<string, number>();

  private static key(c: { controller: number; location: number; sequence: number }) {
    return `${c.controller}:${c.location}:${c.sequence}`;
  }

  private static onField(location: number) {
    return (location & (OcgLocation.MZONE | OcgLocation.SZONE | OcgLocation.FZONE | OcgLocation.PZONE)) !== 0
      && (location & OcgLocation.OVERLAY) === 0;
  }

  observe(msg: DuelMessage): void {
    if (msg.type === OcgMessageType.MOVE) {
      if (BoardTracker.onField(msg.from.location)) this.field.delete(BoardTracker.key(msg.from));
      if (BoardTracker.onField(msg.to.location)) this.field.set(BoardTracker.key(msg.to), msg.card);
    } else if (msg.type === OcgMessageType.SWAP) {
      const k1 = BoardTracker.key(msg.card1);
      const k2 = BoardTracker.key(msg.card2);
      this.field.set(k1, msg.card2.code);
      this.field.set(k2, msg.card1.code);
    } else if (
      (msg.type === OcgMessageType.POS_CHANGE || msg.type === OcgMessageType.FLIPSUMMONING || msg.type === OcgMessageType.CHAINING)
      && msg.code && BoardTracker.onField(msg.location)
    ) {
      // Une carte verso révélée (retournement, activation) : on apprend son code.
      this.field.set(BoardTracker.key(msg), msg.code);
    }
  }

  codeAt(c: { controller: number; location: number; sequence: number }): number | undefined {
    return this.field.get(BoardTracker.key(c));
  }
}

export class MessageFormatter {
  constructor(
    private readonly nameOf: NameOf,
    private readonly board: BoardTracker,
    /** Nom affiché des joueurs (par défaut J1 / J2). */
    private readonly P: (player: number) => string = defaultPlayerLabel,
  ) {}

  private card(code: number): string {
    return code ? `« ${this.nameOf(code)} »` : "une carte cachée";
  }

  private at(c: OcgLocPos | { controller: number; location: number; sequence: number }): string {
    const code = this.board.codeAt(c);
    const where = `${loc(c.location)} ${c.sequence + 1} de ${this.P(c.controller)}`;
    return code ? `${this.card(code)} (${where})` : where;
  }

  /** Formate un message ; renvoie null pour les messages purement techniques en mode silencieux. */
  format(msg: DuelMessage, verbose: boolean): string | null {
    switch (msg.type) {
      case OcgMessageType.START: return "Début du duel";
      case OcgMessageType.NEW_TURN: return `${this.P(msg.player)} commence son tour`;
      case OcgMessageType.NEW_PHASE: return `── ${PHASES[msg.phase] ?? `phase ${msg.phase}`}`;
      case OcgMessageType.DRAW:
        return `${this.P(msg.player)} pioche ${msg.drawn.map((d) => this.card(d.code)).join(", ")}`;
      case OcgMessageType.MOVE: {
        const what = this.card(msg.card);
        if ((msg.from.location as number) === 0) return `${what} apparaît en ${loc(msg.to.location)} de ${this.P(msg.to.controller)}`;
        if ((msg.to.location as number) === 0) return `${what} est retirée du jeu (${loc(msg.from.location)})`;
        return `${what} : ${loc(msg.from.location)} de ${this.P(msg.from.controller)} → ${loc(msg.to.location)} de ${this.P(msg.to.controller)}`
          + (msg.to.location === OcgLocation.MZONE ? ` [${pos(msg.to.position)}]` : "");
      }
      case OcgMessageType.SUMMONING:
        return `${this.P(msg.controller)} Invocation Normale de ${this.card(msg.code)} en ${pos(msg.position)}`;
      case OcgMessageType.SPSUMMONING:
        return `${this.P(msg.controller)} Invocation Spéciale de ${this.card(msg.code)} en ${pos(msg.position)}`;
      case OcgMessageType.FLIPSUMMONING:
        return `${this.P(msg.controller)} Invocation Flip de ${this.card(msg.code)}`;
      case OcgMessageType.SET:
        return `${this.P(msg.controller)} pose une carte en ${loc(msg.location)} ${msg.sequence + 1}`;
      case OcgMessageType.POS_CHANGE:
        return `${this.card(msg.code)} : ${pos(msg.prev_position)} → ${pos(msg.position)}`;
      case OcgMessageType.CHAINING:
        return `${this.P(msg.controller)} active ${this.card(msg.code)} (maillon ${msg.chain_size})`;
      case OcgMessageType.CHAIN_SOLVING: return `   résolution du maillon ${msg.chain_size}`;
      case OcgMessageType.CHAIN_NEGATED: return `   maillon ${msg.chain_size} annulé`;
      case OcgMessageType.CHAIN_DISABLED: return `   effet du maillon ${msg.chain_size} annulé`;
      case OcgMessageType.CHAIN_END: return verbose ? "   fin de la chaîne" : null;
      case OcgMessageType.ATTACK:
        return `${this.at(msg.card)} attaque ${msg.target ? this.at(msg.target) : "directement"}`;
      case OcgMessageType.BATTLE: {
        const side = (c: NonNullable<typeof msg.target>) =>
          `${this.at(c)} ${c.attack}/${c.defense}${c.destroyed ? " (détruit)" : ""}`;
        const target = msg.target && msg.target.location ? ` contre ${side(msg.target)}` : " (attaque directe)";
        return `   combat : ${side(msg.card)}${target}`;
      }
      case OcgMessageType.ATTACK_DISABLED: return "   attaque annulée";
      case OcgMessageType.DAMAGE: return `${this.P(msg.player)} subit ${msg.amount} points de dégâts`;
      case OcgMessageType.RECOVER: return `${this.P(msg.player)} gagne ${msg.amount} LP`;
      case OcgMessageType.PAY_LPCOST: return `${this.P(msg.player)} paie ${msg.amount} LP`;
      case OcgMessageType.LPUPDATE: return `${this.P(msg.player)} a maintenant ${msg.lp} LP`;
      case OcgMessageType.EQUIP: return `${this.at(msg.card)} est équipée à ${this.at(msg.target)}`;
      case OcgMessageType.BECOME_TARGET:
        return `   cible : ${msg.cards.map((c) => this.at(c)).join(", ")}`;
      case OcgMessageType.SHUFFLE_DECK: return `${this.P(msg.player)} mélange son deck`;
      case OcgMessageType.SHUFFLE_HAND: return verbose ? `${this.P(msg.player)} mélange sa main` : null;
      case OcgMessageType.WIN:
        return `★ ${this.P(msg.player)} remporte le duel (${WIN_REASONS[msg.reason] ?? `raison ${msg.reason}`})`;
      case OcgMessageType.RETRY: return "⚠ réponse refusée par le moteur, nouvelle demande";
      case OcgMessageType.HINT:
        return verbose ? `   · indice ${ocgHintString.get(msg.hint_type) ?? msg.hint_type} pour ${this.P(msg.player)} : ${msg.hint}` : null;
      case OcgMessageType.WAITING:
      case OcgMessageType.UPDATE_DATA:
      case OcgMessageType.UPDATE_CARD:
      case OcgMessageType.SUMMONED:
      case OcgMessageType.SPSUMMONED:
      case OcgMessageType.FLIPSUMMONED:
      case OcgMessageType.CHAINED:
      case OcgMessageType.CHAIN_SOLVED:
      case OcgMessageType.DAMAGE_STEP_START:
      case OcgMessageType.DAMAGE_STEP_END:
        return verbose ? `   · ${typeName(msg.type)}` : null;
      default:
        return `   · ${typeName(msg.type)} ${compactJson(msg)}`;
    }
  }

  /** Résume une demande de choix. */
  describeRequest(req: SelectRequest): string {
    const who = this.P(req.player);
    switch (req.type) {
      case OcgMessageType.SELECT_IDLECMD: {
        const parts = [
          counted(req.summons.length, "invocation"), counted(req.special_summons.length, "inv. spéciale"),
          counted(req.monster_sets.length, "pose monstre"), counted(req.spell_sets.length, "pose magie/piège"),
          counted(req.activates.length, "activation"), counted(req.pos_changes.length, "changement de position"),
          req.to_bp ? "Battle Phase" : "", req.to_ep ? "End Phase" : "",
        ].filter(Boolean);
        return `${who} ? action de Main Phase parmi : ${parts.join(", ")}`;
      }
      case OcgMessageType.SELECT_BATTLECMD: {
        const parts = [
          counted(req.attacks.length, "attaque"), counted(req.chains.length, "activation"),
          req.to_m2 ? "Main Phase 2" : "", req.to_ep ? "End Phase" : "",
        ].filter(Boolean);
        return `${who} ? action de Battle Phase parmi : ${parts.join(", ")}`;
      }
      case OcgMessageType.SELECT_CHAIN:
        return `${who} ? enchaîner (${req.selects.length} possibilité(s)${req.forced ? ", obligatoire" : ""})`;
      case OcgMessageType.SELECT_CARD:
        return `${who} ? choisir ${req.min}-${req.max} carte(s) parmi ${req.selects.map((c) => this.card(c.code)).join(", ")}`;
      case OcgMessageType.SELECT_TRIBUTE:
        return `${who} ? choisir le(s) Tribut(s) (${req.min}-${req.max}) parmi ${req.selects.map((c) => this.card(c.code)).join(", ")}`;
      case OcgMessageType.SELECT_UNSELECT_CARD:
        return `${who} ? choisir une carte (${req.min}-${req.max} au total) parmi ${req.select_cards.map((c) => this.card(c.code)).join(", ")}`
          + (req.unselect_cards.length ? ` ; déjà choisies : ${req.unselect_cards.map((c) => this.card(c.code)).join(", ")}` : "")
          + (req.can_finish ? " ; peut terminer" : "");
      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD:
        return `${who} ? choisir ${req.count} zone(s)`;
      case OcgMessageType.SELECT_POSITION:
        return `${who} ? choisir la position de ${this.card(req.code)}`;
      case OcgMessageType.SELECT_EFFECTYN:
        return `${who} ? activer l'effet de ${this.card(req.code)} ?`;
      default:
        return `${who} ? ${typeName(req.type)}`;
    }
  }

  /** Décrit la réponse choisie, dans le contexte de la demande. */
  describeResponse(req: SelectRequest, res: DuelResponse): string {
    if (req.type === OcgMessageType.SELECT_IDLECMD && res.type === OcgResponseType.SELECT_IDLECMD) {
      const i = res.index ?? 0;
      switch (res.action) {
        case SelectIdleCMDAction.SELECT_SUMMON: return `Invocation Normale de ${this.card(req.summons[i]!.code)}`;
        case SelectIdleCMDAction.SELECT_SPECIAL_SUMMON: return `Invocation Spéciale de ${this.card(req.special_summons[i]!.code)}`;
        case SelectIdleCMDAction.SELECT_POS_CHANGE: return `change la position de ${this.card(req.pos_changes[i]!.code)}`;
        case SelectIdleCMDAction.SELECT_MONSTER_SET: return `pose ${this.card(req.monster_sets[i]!.code)}`;
        case SelectIdleCMDAction.SELECT_SPELL_SET: return `pose ${this.card(req.spell_sets[i]!.code)}`;
        case SelectIdleCMDAction.SELECT_ACTIVATE: return `active ${this.card(req.activates[i]!.code)}`;
        case SelectIdleCMDAction.TO_BP: return "passe en Battle Phase";
        case SelectIdleCMDAction.TO_EP: return "passe en End Phase";
        default: return "mélange sa main";
      }
    }
    if (req.type === OcgMessageType.SELECT_BATTLECMD && res.type === OcgResponseType.SELECT_BATTLECMD) {
      const i = res.index ?? 0;
      switch (res.action) {
        case SelectBattleCMDAction.SELECT_BATTLE: return `attaque avec ${this.card(req.attacks[i]!.code)}`;
        case SelectBattleCMDAction.SELECT_CHAIN: return `active ${this.card(req.chains[i]!.code)}`;
        case SelectBattleCMDAction.TO_M2: return "passe en Main Phase 2";
        default: return "passe en End Phase";
      }
    }
    if (req.type === OcgMessageType.SELECT_CHAIN && res.type === OcgResponseType.SELECT_CHAIN) {
      return res.index === null ? "n'enchaîne pas" : `enchaîne avec ${this.card(req.selects[res.index]!.code)}`;
    }
    if ((req.type === OcgMessageType.SELECT_CARD || req.type === OcgMessageType.SELECT_TRIBUTE)
      && (res.type === OcgResponseType.SELECT_CARD || res.type === OcgResponseType.SELECT_TRIBUTE)) {
      return res.indicies ? `choisit ${res.indicies.map((i) => this.card(req.selects[i]!.code)).join(", ")}` : "annule";
    }
    if (req.type === OcgMessageType.SELECT_UNSELECT_CARD && res.type === OcgResponseType.SELECT_UNSELECT_CARD) {
      if (res.index === null) return "termine la sélection";
      const all = [...req.select_cards, ...req.unselect_cards];
      return `${res.index < req.select_cards.length ? "choisit" : "retire"} ${this.card(all[res.index]!.code)}`;
    }
    if (res.type === OcgResponseType.SELECT_POSITION) return `choisit ${pos(res.position)}`;
    if (res.type === OcgResponseType.SELECT_PLACE || res.type === OcgResponseType.SELECT_DISFIELD) {
      return `choisit ${res.places.map((p) => `${loc(p.location)} ${p.sequence + 1} de ${this.P(p.player)}`).join(", ")}`;
    }
    if (res.type === OcgResponseType.SELECT_EFFECTYN || res.type === OcgResponseType.SELECT_YESNO) {
      return res.yes ? "oui" : "non";
    }
    return compactJson(res);
  }
}

function counted(n: number, label: string): string {
  return n ? `${n} ${label}` : "";
}

function compactJson(value: unknown): string {
  return JSON.stringify(value, (k, v) => (k === "type" ? undefined : typeof v === "bigint" ? v.toString() : v));
}
