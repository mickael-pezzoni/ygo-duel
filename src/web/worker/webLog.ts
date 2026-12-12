/**
 * Journal de l'interface : phrases courtes, du point de vue de l'humain
 * (« Vous » / « L'IA »). Les messages techniques sont ignorés. Reçoit des
 * messages déjà masqués (redactFor).
 *
 * Chaque ligne porte un pictogramme, qui agit, les cartes nommées (survolables dans
 * l'interface), et sa place dans la chaîne : activation (maillon n) ou conséquence
 * d'un effet en cours de résolution (en retrait).
 */
import { OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage } from "../../engine/DuelEngine.ts";
import { BoardTracker } from "../../log/formatMessage.ts";
import type { LogEntry, LogIcon } from "../protocol.ts";
import { PHASE_NAMES } from "../ui/text.ts";

type NameOf = (code: number) => string;
type Draft = Omit<LogEntry, "codes" | "nested">;

const DESTINATIONS: Record<number, [string, LogIcon]> = {
  [OcgLocation.GRAVE]: ["va au Cimetière", "grave"],
  [OcgLocation.REMOVED]: ["est bannie", "banish"],
  [OcgLocation.HAND]: ["retourne en main", "hand"],
  [OcgLocation.DECK]: ["retourne dans le Deck", "deck"],
  [OcgLocation.EXTRA]: ["retourne dans l'Extra Deck", "deck"],
};

export class WebLog {
  private readonly board = new BoardTracker();
  /** Zones des cartes Magie/Piège activées : leur passage au Cimetière après résolution est sous-entendu. */
  private readonly resolved = new Set<string>();
  /** Monstres détruits au combat : leur envoi au Cimetière est déjà raconté. */
  private readonly destroyed = new Set<string>();
  /** Cartes nommées dans la ligne en cours. */
  private codes: number[] = [];
  /** Taille de la chaîne en cours, et résolution en cours. */
  private chainSize = 0;
  private solving = false;
  private lastPhase = "";

  /**
   * opp : nom de l'adversaire (« L'IA », ou le pseudo d'un joueur en ligne).
   * meName : spectateur, nom du joueur `me` (tout est alors dit à la troisième personne).
   */
  constructor(private readonly me: number, private readonly nameOf: NameOf, private readonly opp = "L'IA", private readonly meName?: string) {}

  /** Joueur à qui l'on parle (« Vous ») : aucun pour un spectateur. */
  private you(p: number) { return p === this.me && this.meName === undefined; }
  private who(p: number) { return p === this.me ? this.meName ?? "Vous" : this.opp; }
  /** « à l'IA » / « à Bob ». */
  private toOpp() { return this.opp === "L'IA" ? "à l'IA" : `à ${this.opp}`; }
  private actor(p: number): "me" | "opp" { return p === this.me ? "me" : "opp"; }
  private kind(p: number): LogEntry["kind"] { return p === this.me ? "me" : "opp"; }
  /** Verbe conjugué : « Vous invoquez » / « L'IA invoque ». */
  private verb(p: number, vous: string, il: string) { return `${this.who(p)} ${this.you(p) ? vous : il}`; }
  private card(code: number) {
    if (!code) return "une carte";
    this.codes.push(code);
    return `« ${this.nameOf(code)} »`;
  }
  private at(c: { controller: number; location: number; sequence: number }) {
    return this.card(this.board.codeAt(c) ?? 0);
  }

  /** Une entrée de journal pour ce message, ou null s'il n'y a rien d'intéressant à dire. */
  entry(msg: DuelMessage, turn: number): LogEntry | null {
    this.codes = [];
    const nested = this.solving;
    const e = this.describe(msg, turn);
    this.board.observe(msg);
    if (!e) return null;
    const out: LogEntry = { ...e };
    if (this.codes.length) out.codes = this.codes;
    if (nested && e.kind !== "turn" && e.kind !== "phase" && e.icon !== "chain") out.nested = true;
    return out;
  }

  private describe(msg: DuelMessage, turn: number): Draft | null {
    switch (msg.type) {
      case OcgMessageType.NEW_TURN:
        this.lastPhase = "";
        return { kind: "turn", actor: this.actor(msg.player), text: `Tour ${turn} — ${this.you(msg.player) ? "à vous" : msg.player === this.me ? `à ${this.meName}` : this.toOpp()}` };
      case OcgMessageType.NEW_PHASE: {
        const name = PHASE_NAMES[msg.phase];
        // Les étapes de la Battle Phase ne font qu'une seule section.
        if (!name || name === this.lastPhase) return null;
        this.lastPhase = name;
        return { kind: "phase", text: name };
      }
      case OcgMessageType.DRAW: {
        const n = msg.drawn.length;
        if (!this.you(msg.player)) return { kind: this.kind(msg.player), actor: this.actor(msg.player), icon: "draw", text: `${this.who(msg.player)} pioche ${n > 1 ? `${n} cartes` : "une carte"}` };
        return { kind: "me", actor: "me", icon: "draw", text: `Vous piochez ${msg.drawn.map((d) => this.card(d.code)).join(", ")}` };
      }
      case OcgMessageType.CONFIRM_DECKTOP:
      case OcgMessageType.CONFIRM_EXTRATOP: {
        // Dévoilées à tous (ex. « Dévoilez les 2 cartes du dessus de votre Deck »).
        const shown = msg.cards.map((c) => c.code).filter(Boolean);
        if (!shown.length) return null;
        const pile = msg.type === OcgMessageType.CONFIRM_EXTRATOP ? "de l'Extra Deck" : "du Deck";
        return { kind: this.kind(msg.player), actor: this.actor(msg.player), icon: "reveal", text: `${this.verb(msg.player, "dévoilez", "dévoile")} ${shown.map((c) => this.card(c)).join(", ")} (dessus ${pile})` };
      }
      case OcgMessageType.CONFIRM_CARDS: {
        // Cartes montrées à l'humain par l'adversaire (celles qu'il se montre à lui-même ne disent rien de neuf).
        const shown = msg.cards.map((c) => c.code).filter(Boolean);
        const owner = msg.cards[0]?.controller;
        if (!this.you(msg.player) || owner === undefined || owner === this.me || !shown.length) return null;
        return { kind: "opp", actor: "opp", icon: "reveal", text: `${this.opp} dévoile ${shown.map((c) => this.card(c)).join(", ")}` };
      }
      case OcgMessageType.SUMMONING:
        return { kind: this.kind(msg.controller), actor: this.actor(msg.controller), icon: "summon", text: `${this.verb(msg.controller, "invoquez", "invoque")} ${this.card(msg.code)}` };
      case OcgMessageType.SPSUMMONING:
        return { kind: this.kind(msg.controller), actor: this.actor(msg.controller), icon: "special", text: `${this.verb(msg.controller, "invoquez", "invoque")} spécialement ${this.card(msg.code)}` };
      case OcgMessageType.FLIPSUMMONING:
        return { kind: this.kind(msg.controller), actor: this.actor(msg.controller), icon: "flip", text: `${this.verb(msg.controller, "retournez", "retourne")} ${this.card(msg.code)}` };
      case OcgMessageType.SET: {
        const what = msg.location === OcgLocation.MZONE ? "un monstre" : "une carte Magie/Piège";
        const shown = this.you(msg.controller) && msg.code ? ` (${this.card(msg.code)})` : "";
        return { kind: this.kind(msg.controller), actor: this.actor(msg.controller), icon: "set", text: `${this.verb(msg.controller, "posez", "pose")} ${what}${shown}` };
      }
      case OcgMessageType.CHAINING: {
        if (msg.location === OcgLocation.SZONE) this.resolved.add(`${msg.controller}:${msg.sequence}`);
        this.chainSize = msg.chain_size;
        const e: Draft = { kind: this.kind(msg.controller), actor: this.actor(msg.controller), icon: "activate", text: `${this.verb(msg.controller, "activez", "active")} ${this.card(msg.code)}` };
        if (msg.chain_size > 1) e.chain = msg.chain_size;
        return e;
      }
      case OcgMessageType.CHAIN_SOLVING:
        this.solving = true;
        // Plusieurs maillons : on précise lequel se résout (dans l'ordre inverse des activations).
        return this.chainSize > 1 ? { kind: "info", icon: "chain", text: `Résolution du maillon ${msg.chain_size}` } : null;
      case OcgMessageType.CHAIN_END:
        this.solving = false;
        this.chainSize = 0;
        return null;
      case OcgMessageType.CHAIN_NEGATED:
        return { kind: "info", icon: "negate", text: "Activation annulée" };
      case OcgMessageType.CHAIN_DISABLED:
        return { kind: "info", icon: "negate", text: "Effet annulé" };
      case OcgMessageType.POS_CHANGE: {
        const wasDown = (msg.prev_position & OcgPosition.FACEDOWN) !== 0;
        const nowUp = (msg.position & OcgPosition.FACEUP) !== 0;
        if (wasDown && nowUp && msg.location === OcgLocation.MZONE && (msg.position & OcgPosition.DEFENSE)) {
          return { kind: "info", actor: this.actor(msg.controller), icon: "flip", text: `${this.card(msg.code)} est retourné face recto` };
        }
        if (msg.location !== OcgLocation.MZONE || (wasDown && nowUp)) return null;
        const pos = msg.position & OcgPosition.ATTACK ? "en Attaque" : "en Défense";
        return { kind: this.kind(msg.controller), actor: this.actor(msg.controller), icon: "position", text: `${this.card(msg.code)} passe ${pos}` };
      }
      case OcgMessageType.ATTACK:
        return {
          kind: this.kind(msg.card.controller), actor: this.actor(msg.card.controller), icon: "attack",
          text: `${this.at(msg.card)} attaque ${msg.target ? this.at(msg.target) : "directement"}`,
        };
      case OcgMessageType.BATTLE: {
        const lost = [msg.card, msg.target].filter((c) => c && c.location && c.destroyed);
        for (const c of lost) this.destroyed.add(`${c!.controller}:${c!.location}:${c!.sequence}`);
        return lost.length
          ? { kind: "info", icon: "destroy", text: `${lost.map((c) => this.at(c!)).join(" et ")} ${lost.length > 1 ? "sont détruits" : "est détruit"} au combat` }
          : null;
      }
      case OcgMessageType.ATTACK_DISABLED:
        return { kind: "info", icon: "negate", text: "Attaque annulée" };
      case OcgMessageType.DAMAGE:
        return { kind: "damage", actor: this.actor(msg.player), icon: "damage", text: `${this.verb(msg.player, "perdez", "perd")} ${msg.amount} LP` };
      case OcgMessageType.PAY_LPCOST:
        return { kind: "info", actor: this.actor(msg.player), icon: "cost", text: `${this.verb(msg.player, "payez", "paie")} ${msg.amount} LP` };
      case OcgMessageType.RECOVER:
        return { kind: "heal", actor: this.actor(msg.player), icon: "heal", text: `${this.verb(msg.player, "gagnez", "gagne")} ${msg.amount} LP` };
      case OcgMessageType.EQUIP:
        return { kind: "info", icon: "equip", text: `${this.at(msg.card)} est équipée à ${this.at(msg.target)}` };
      case OcgMessageType.MOVE: {
        if (this.destroyed.delete(`${msg.from.controller}:${msg.from.location}:${msg.from.sequence}`)
          && msg.to.location === OcgLocation.GRAVE) return null;
        if (msg.from.location === OcgLocation.MZONE && msg.to.location === OcgLocation.MZONE && msg.from.controller !== msg.to.controller) {
          return { kind: this.kind(msg.to.controller), actor: this.actor(msg.to.controller), icon: "control", text: `${this.verb(msg.to.controller, "prenez", "prend")} le contrôle de ${this.card(msg.card)}` };
        }
        if (msg.to.location & OcgLocation.OVERLAY) {
          return (msg.from.location & OcgLocation.OVERLAY) ? null
            : { kind: "info", icon: "xyz", text: `${this.card(msg.card)} devient Matériel Xyz` };
        }
        if (msg.from.location & OcgLocation.OVERLAY) {
          return { kind: "info", icon: "xyz", text: `Matériel Xyz ${this.card(msg.card)} détaché` };
        }
        // On ne raconte que les sorties du terrain (destructions, renvois…) et les ajouts en main visibles.
        const fromField = msg.from.location === OcgLocation.MZONE || msg.from.location === OcgLocation.SZONE;
        const owner = this.actor(msg.from.controller);
        if (fromField && msg.to.location !== OcgLocation.MZONE && msg.to.location !== OcgLocation.SZONE) {
          const key = `${msg.from.controller}:${msg.from.sequence}`;
          if (msg.from.location === OcgLocation.SZONE && this.resolved.delete(key) && msg.to.location === OcgLocation.GRAVE) return null;
          const reason = (msg as { reason?: number }).reason ?? 0;
          if (reason & 0x2) return { kind: "info", actor: owner, icon: "tribute", text: `Sacrifice de ${this.card(msg.card)}` };
          if (reason & 0x8) {
            const kind = reason & 0x40000 ? " de Fusion" : reason & 0x80000 ? " de Synchro" : reason & 0x10000000 ? " de Lien" : "";
            return { kind: "info", actor: owner, icon: "material", text: `${this.card(msg.card)} sert de matériel${kind}` };
          }
          if ((reason & 0x1) && msg.to.location === OcgLocation.GRAVE) return { kind: "info", actor: owner, icon: "destroy", text: `Destruction de ${this.card(msg.card)}` };
          const dest = DESTINATIONS[msg.to.location];
          if (!dest) return null;
          return { kind: "info", actor: owner, icon: dest[1], text: `${this.card(msg.card)} ${dest[0]}` };
        }
        if (msg.to.location === OcgLocation.HAND && msg.from.location !== OcgLocation.DECK && msg.card) {
          return { kind: this.kind(msg.to.controller), actor: this.actor(msg.to.controller), icon: "hand", text: `${this.card(msg.card)} retourne en main` };
        }
        if (msg.to.location === OcgLocation.HAND && msg.from.location === OcgLocation.DECK && msg.card && !this.drawing(msg as { reason?: number })) {
          return { kind: this.kind(msg.to.controller), actor: this.actor(msg.to.controller), icon: "hand", text: `${this.card(msg.card)} est ajoutée à la main depuis le Deck` };
        }
        return null;
      }
      case OcgMessageType.TOSS_COIN: {
        const r = msg.results.map((h) => (h ? "Face" : "Pile")).join(", ");
        return { kind: "info", actor: this.actor(msg.player), icon: "random", text: `${this.verb(msg.player, "lancez", "lance")} une pièce : ${r}` };
      }
      case OcgMessageType.TOSS_DICE:
        return { kind: "info", actor: this.actor(msg.player), icon: "random", text: `${this.verb(msg.player, "lancez", "lance")} un dé : ${msg.results.join(", ")}` };
      case OcgMessageType.ADD_COUNTER:
        return { kind: "info", icon: "counter", text: `${msg.count} compteur${msg.count > 1 ? "s" : ""} sur ${this.at(msg)}` };
      case OcgMessageType.REMOVE_COUNTER:
        return { kind: "info", icon: "counter", text: `${msg.count} compteur${msg.count > 1 ? "s" : ""} retiré${msg.count > 1 ? "s" : ""} de ${this.at(msg)}` };
      case OcgMessageType.WIN:
        return { kind: "win", actor: this.actor(msg.player), icon: "win", text: this.you(msg.player) ? "Vous remportez le duel !" : `${this.who(msg.player)} remporte le duel.` };
      default:
        return null;
    }
  }

  /** Pioche normale (raison DRAW) : déjà racontée par le message DRAW. */
  private drawing(msg: { reason?: number }) {
    return ((msg.reason ?? 0) & 0x2000000) !== 0;
  }
}
