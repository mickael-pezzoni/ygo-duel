/**
 * Journal de l'interface : phrases courtes, du point de vue de l'humain
 * (« Vous » / « L'IA »). Les messages techniques sont ignorés. Reçoit des
 * messages déjà masqués (redactFor).
 */
import { OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage } from "../../engine/DuelEngine.ts";
import { BoardTracker } from "../../log/formatMessage.ts";
import type { LogEntry } from "../protocol.ts";

type NameOf = (code: number) => string;

const DESTINATIONS: Record<number, string> = {
  [OcgLocation.GRAVE]: "au Cimetière",
  [OcgLocation.REMOVED]: "est bannie",
  [OcgLocation.HAND]: "en main",
  [OcgLocation.DECK]: "dans le Deck",
  [OcgLocation.EXTRA]: "dans l'Extra Deck",
};

export class WebLog {
  private readonly board = new BoardTracker();
  /** Zones des cartes Magie/Piège activées : leur passage au Cimetière après résolution est sous-entendu. */
  private readonly resolved = new Set<string>();
  /** Monstres détruits au combat : leur envoi au Cimetière est déjà raconté. */
  private readonly destroyed = new Set<string>();

  constructor(private readonly me: number, private readonly nameOf: NameOf) {}

  private who(p: number) { return p === this.me ? "Vous" : "L'IA"; }
  private kind(p: number): LogEntry["kind"] { return p === this.me ? "me" : "opp"; }
  private card(code: number) { return code ? `« ${this.nameOf(code)} »` : "une carte"; }
  private at(c: { controller: number; location: number; sequence: number }) {
    return this.card(this.board.codeAt(c) ?? 0);
  }

  /** Une entrée de journal pour ce message, ou null s'il n'y a rien d'intéressant à dire. */
  entry(msg: DuelMessage, turn: number): LogEntry | null {
    const e = this.describe(msg, turn);
    this.board.observe(msg);
    return e;
  }

  private describe(msg: DuelMessage, turn: number): LogEntry | null {
    switch (msg.type) {
      case OcgMessageType.NEW_TURN:
        return { kind: "turn", text: `Tour ${turn} — ${msg.player === this.me ? "à vous" : "à l'IA"}` };
      case OcgMessageType.DRAW: {
        const n = msg.drawn.length;
        if (msg.player !== this.me) return { kind: "opp", text: `L'IA pioche ${n > 1 ? `${n} cartes` : "une carte"}` };
        return { kind: "me", text: `Vous piochez ${msg.drawn.map((d) => this.card(d.code)).join(", ")}` };
      }
      case OcgMessageType.SUMMONING:
        return { kind: this.kind(msg.controller), text: `${this.who(msg.controller)} ${msg.controller === this.me ? "invoquez" : "invoque"} ${this.card(msg.code)}` };
      case OcgMessageType.SPSUMMONING:
        return { kind: this.kind(msg.controller), text: `${this.who(msg.controller)} ${msg.controller === this.me ? "invoquez" : "invoque"} spécialement ${this.card(msg.code)}` };
      case OcgMessageType.FLIPSUMMONING:
        return { kind: this.kind(msg.controller), text: `${this.who(msg.controller)} ${msg.controller === this.me ? "retournez" : "retourne"} ${this.card(msg.code)}` };
      case OcgMessageType.SET: {
        const what = msg.location === OcgLocation.MZONE ? "un monstre" : "une carte Magie/Piège";
        const shown = msg.controller === this.me && msg.code ? ` (${this.card(msg.code)})` : "";
        return { kind: this.kind(msg.controller), text: `${this.who(msg.controller)} ${msg.controller === this.me ? "posez" : "pose"} ${what}${shown}` };
      }
      case OcgMessageType.CHAINING:
        if (msg.location === OcgLocation.SZONE) this.resolved.add(`${msg.controller}:${msg.sequence}`);
        return { kind: this.kind(msg.controller), text: `${this.who(msg.controller)} ${msg.controller === this.me ? "activez" : "active"} ${this.card(msg.code)}` };
      case OcgMessageType.CHAIN_NEGATED:
      case OcgMessageType.CHAIN_DISABLED:
        return { kind: "info", text: "→ effet annulé" };
      case OcgMessageType.POS_CHANGE: {
        const wasDown = (msg.prev_position & OcgPosition.FACEDOWN) !== 0;
        const nowUp = (msg.position & OcgPosition.FACEUP) !== 0;
        if (wasDown && nowUp && msg.location === OcgLocation.MZONE && (msg.position & OcgPosition.DEFENSE)) {
          return { kind: "info", text: `${this.card(msg.code)} est retourné face recto` };
        }
        if (msg.location !== OcgLocation.MZONE || (wasDown && nowUp)) return null;
        const pos = msg.position & OcgPosition.ATTACK ? "en Attaque" : "en Défense";
        return { kind: this.kind(msg.controller), text: `${this.card(msg.code)} passe ${pos}` };
      }
      case OcgMessageType.ATTACK:
        return {
          kind: this.kind(msg.card.controller),
          text: `${this.at(msg.card)} attaque ${msg.target ? this.at(msg.target) : "directement"}`,
        };
      case OcgMessageType.BATTLE: {
        const lost = [msg.card, msg.target].filter((c) => c && c.location && c.destroyed);
        for (const c of lost) this.destroyed.add(`${c!.controller}:${c!.location}:${c!.sequence}`);
        return lost.length ? { kind: "info", text: `→ ${lost.map((c) => this.at(c!)).join(" et ")} ${lost.length > 1 ? "sont détruits" : "est détruit"}` } : null;
      }
      case OcgMessageType.ATTACK_DISABLED:
        return { kind: "info", text: "→ attaque annulée" };
      case OcgMessageType.DAMAGE:
        return { kind: "damage", text: `${msg.player === this.me ? "Vous perdez" : "L'IA perd"} ${msg.amount} LP` };
      case OcgMessageType.PAY_LPCOST:
        return { kind: "info", text: `${msg.player === this.me ? "Vous payez" : "L'IA paie"} ${msg.amount} LP` };
      case OcgMessageType.RECOVER:
        return { kind: "heal", text: `${msg.player === this.me ? "Vous gagnez" : "L'IA gagne"} ${msg.amount} LP` };
      case OcgMessageType.EQUIP:
        return { kind: "info", text: `${this.at(msg.card)} est équipée à ${this.at(msg.target)}` };
      case OcgMessageType.MOVE: {
        if (this.destroyed.delete(`${msg.from.controller}:${msg.from.location}:${msg.from.sequence}`)
          && msg.to.location === OcgLocation.GRAVE) return null;
        if (msg.from.location === OcgLocation.MZONE && msg.to.location === OcgLocation.MZONE && msg.from.controller !== msg.to.controller) {
          const taker = msg.to.controller === this.me ? "Vous prenez" : "L'IA prend";
          return { kind: this.kind(msg.to.controller), text: `${taker} le contrôle de ${this.card(msg.card)}` };
        }
        if (msg.to.location & OcgLocation.OVERLAY) {
          return (msg.from.location & OcgLocation.OVERLAY) ? null
            : { kind: "info", text: `${this.card(msg.card)} devient Matériel Xyz` };
        }
        if (msg.from.location & OcgLocation.OVERLAY) {
          return { kind: "info", text: `Matériel Xyz ${this.card(msg.card)} détaché` };
        }
        // On ne raconte que les sorties du terrain (destructions, renvois…) et les ajouts en main visibles.
        const fromField = msg.from.location === OcgLocation.MZONE || msg.from.location === OcgLocation.SZONE;
        if (fromField && msg.to.location !== OcgLocation.MZONE && msg.to.location !== OcgLocation.SZONE) {
          const key = `${msg.from.controller}:${msg.from.sequence}`;
          if (msg.from.location === OcgLocation.SZONE && this.resolved.delete(key) && msg.to.location === OcgLocation.GRAVE) return null;
          const reason = (msg as { reason?: number }).reason ?? 0;
          if (reason & 0x2) return { kind: "info", text: `Sacrifice de ${this.card(msg.card)}` };
          if (reason & 0x8) {
            const kind = reason & 0x40000 ? " de Fusion" : reason & 0x80000 ? " de Synchro" : reason & 0x10000000 ? " de Lien" : "";
            return { kind: "info", text: `${this.card(msg.card)} sert de matériel${kind}` };
          }
          if ((reason & 0x1) && msg.to.location === OcgLocation.GRAVE) return { kind: "info", text: `Destruction de ${this.card(msg.card)}` };
          const dest = DESTINATIONS[msg.to.location];
          if (!dest) return null;
          const verb = msg.to.location === OcgLocation.REMOVED ? dest : `va ${dest}`;
          return { kind: "info", text: `${this.card(msg.card)} ${verb}` };
        }
        if (msg.to.location === OcgLocation.HAND && msg.from.location !== OcgLocation.DECK && msg.card) {
          return { kind: this.kind(msg.to.controller), text: `${this.card(msg.card)} retourne en main` };
        }
        return null;
      }
      case OcgMessageType.TOSS_COIN: {
        const r = msg.results.map((h) => (h ? "Face" : "Pile")).join(", ");
        return { kind: "info", text: `${this.who(msg.player)} ${msg.player === this.me ? "lancez" : "lance"} une pièce : ${r}` };
      }
      case OcgMessageType.TOSS_DICE:
        return { kind: "info", text: `${this.who(msg.player)} ${msg.player === this.me ? "lancez" : "lance"} un dé : ${msg.results.join(", ")}` };
      case OcgMessageType.ADD_COUNTER:
        return { kind: "info", text: `${msg.count} compteur${msg.count > 1 ? "s" : ""} sur ${this.at(msg)}` };
      case OcgMessageType.REMOVE_COUNTER:
        return { kind: "info", text: `${msg.count} compteur${msg.count > 1 ? "s" : ""} retiré${msg.count > 1 ? "s" : ""} de ${this.at(msg)}` };
      case OcgMessageType.WIN:
        return { kind: "win", text: msg.player === this.me ? "Vous remportez le duel !" : "L'IA remporte le duel." };
      default:
        return null;
    }
  }
}
