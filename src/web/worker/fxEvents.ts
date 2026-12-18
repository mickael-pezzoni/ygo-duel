/**
 * Événements visuels : traduction des messages du moteur (déjà masqués pour
 * le joueur humain) en animations à jouer par l'interface.
 */
import { OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage } from "../../engine/DuelEngine.ts";
import type { FxEvent, FxRef, MoveCause, SummonStyle } from "../protocol.ts";

const ref = (c: { controller: number; location: number; sequence: number }): FxRef =>
  ({ controller: c.controller, location: c.location, sequence: c.sequence });

const ON_FIELD = OcgLocation.MZONE | OcgLocation.SZONE;

/** Raisons des déplacements (REASON_* d'ocgcore ; lues grâce à scripts/patch-ocgcore.mjs). */
const REASON = {
  DESTROY: 0x1, RELEASE: 0x2, MATERIAL: 0x8, RULE: 0x400,
  FUSION: 0x40000, SYNCHRO: 0x80000, RITUAL: 0x100000, XYZ: 0x200000, LINK: 0x10000000,
} as const;

function causeOf(reason: number | undefined, leavesField: boolean, to: number): MoveCause {
  // Raison inconnue (correctif non appliqué) : comme avant, toute carte qui quitte le terrain pour le cimetière est détruite.
  if (reason === undefined) return leavesField && to === OcgLocation.GRAVE ? "destroy" : "plain";
  if (reason & REASON.RELEASE) return "tribute";
  if (reason & REASON.MATERIAL) {
    if (reason & REASON.FUSION) return "fusion";
    if (reason & REASON.SYNCHRO) return "synchro";
    if (reason & REASON.LINK) return "link";
    return "material";
  }
  if (leavesField && (reason & REASON.DESTROY)) return "destroy";
  if (leavesField && to === OcgLocation.REMOVED) return "banish";
  // Magie/Piège qui a fini son effet (ou équipement / continue qui n'a plus de cible) : envoyée par la règle.
  if (leavesField && to === OcgLocation.GRAVE && (reason & REASON.RULE)) return "spent";
  return "plain";
}

/** Invocation que préparent ces matériels (le moteur ne dit pas le type d'une Invocation Spéciale). */
function summonStyleOf(reason: number): SummonStyle | null {
  if (!(reason & (REASON.MATERIAL | REASON.RELEASE))) return null;
  if (reason & REASON.FUSION) return "fusion";
  if (reason & REASON.SYNCHRO) return "synchro";
  if (reason & REASON.XYZ) return "xyz";
  if (reason & REASON.LINK) return "link";
  if (reason & REASON.RITUAL) return "ritual";
  return null;
}

const onField = (location: number) => (location & ~OcgLocation.OVERLAY & ON_FIELD) !== 0;

/**
 * Traduit les messages du moteur en événements visuels, un duel à la fois. Garde en mémoire les
 * matériels qui viennent de partir : l'Invocation Spéciale qui suit est une Fusion, une Synchro…
 */
export class FxTranslator {
  private pending: SummonStyle | null = null;
  /** LP suivis ici : LPUPDATE donne la nouvelle valeur, l'animation montre l'écart. */
  private readonly lp: [number, number];
  /** Code de la carte du dessus de chaque Cimetière (pour l'échange Deck / Cimetière). */
  private readonly grave: [number[], number[]] = [[], []];

  /** me : le joueur humain (seules les cartes qu'on lui montre sont révélées à l'écran). */
  constructor(private readonly me: number, startingLP: number | [number, number] = 8000) {
    this.lp = typeof startingLP === "object" ? [startingLP[0], startingLP[1]] : [startingLP, startingLP];
  }

  /** Tient à jour les LP et le Cimetière vus par l'animation. */
  private track(msg: DuelMessage) {
    switch (msg.type) {
      case OcgMessageType.DAMAGE:
      case OcgMessageType.PAY_LPCOST:
        this.lp[msg.player as 0 | 1] = Math.max(0, this.lp[msg.player as 0 | 1] - msg.amount);
        break;
      case OcgMessageType.RECOVER:
        this.lp[msg.player as 0 | 1] += msg.amount;
        break;
      case OcgMessageType.MOVE: {
        const { from, to } = msg;
        if (from.location === OcgLocation.GRAVE) this.grave[from.controller as 0 | 1].splice(from.sequence, 1);
        if (to.location === OcgLocation.GRAVE) this.grave[to.controller as 0 | 1].splice(to.sequence, 0, msg.card);
        break;
      }
    }
  }

  /** Les événements visuels de ce message (souvent aucun, parfois deux : échange de contrôle). */
  translate(msg: DuelMessage): FxEvent[] {
    const fx = this.one(msg);
    this.track(msg);
    return !fx ? [] : Array.isArray(fx) ? fx : [fx];
  }

  private one(msg: DuelMessage): FxEvent | FxEvent[] | null {
    if (msg.type === OcgMessageType.MOVE) {
      const style = summonStyleOf((msg as { reason?: number }).reason ?? 0);
      if (style) this.pending = style;
    }
    if (msg.type === OcgMessageType.SPSUMMONING) {
      const style = this.pending ?? "special";
      this.pending = null;
      return { kind: "summon", code: msg.code, at: ref(msg), style };
    }
    if (msg.type === OcgMessageType.CHAIN_END || msg.type === OcgMessageType.NEW_TURN) this.pending = null;
    if (msg.type === OcgMessageType.CONFIRM_DECKTOP || msg.type === OcgMessageType.CONFIRM_EXTRATOP) {
      // Cartes du dessus du Deck (ou de l'Extra Deck) dévoilées : publiques, montrées aux deux joueurs.
      const codes = msg.cards.map((c) => c.code).filter(Boolean);
      return codes.length ? { kind: "reveal", player: msg.player, codes } : null;
    }
    if (msg.type === OcgMessageType.CONFIRM_CARDS) {
      // `player` est celui à qui on montre les cartes : l'IA qui regarde son propre deck ne révèle rien.
      // Nos propres cartes montrées à l'adversaire (révélées depuis la main…) : on les voit passer aussi.
      const codes = msg.cards.map((c) => c.code).filter(Boolean);
      const owner = msg.cards[0]?.controller;
      if (!codes.length || (msg.player !== this.me && owner !== this.me)) return null;
      return { kind: "reveal", player: owner!, codes };
    }
    if (msg.type === OcgMessageType.LPUPDATE) {
      // LP fixés par un effet (« vos LP deviennent… ») : montrés comme un dégât ou un soin.
      const p = msg.player as 0 | 1;
      const delta = msg.lp - this.lp[p];
      this.lp[p] = msg.lp;
      return delta ? { kind: "lp", player: p, delta } : null;
    }
    if (msg.type === OcgMessageType.SWAP_GRAVE_DECK) {
      const p = msg.player as 0 | 1;
      const graveTop = this.grave[p].at(-1) ?? 0;
      this.grave[p] = []; // le nouveau Cimetière (l'ancien Deck) n'est pas connu ici
      return { kind: "pileSwap", player: p, graveTop };
    }
    if (msg.type === OcgMessageType.SWAP) {
      // Échange de contrôle de deux monstres : les deux cartes traversent le terrain en même temps.
      const a = msg.card1, b = msg.card2;
      return [a, b].map((c, i) => {
        const to = i === 0 ? b : a;
        const hidden = (c.position & OcgPosition.FACEDOWN) !== 0 && c.controller !== this.me;
        return {
          kind: "move", code: hidden ? 0 : c.code, from: ref(c), to: ref(to), swap: true,
          fromFaceDown: (c.position & OcgPosition.FACEDOWN) !== 0, faceDown: (c.position & OcgPosition.FACEDOWN) !== 0, cause: "plain",
          fromDefense: (c.position & OcgPosition.DEFENSE) !== 0, toDefense: (c.position & OcgPosition.DEFENSE) !== 0,
        } satisfies FxEvent;
      });
    }
    return fxFor(msg, this.me);
  }
}

/**
 * La carte à cet endroit se montre-t-elle face verso à `me` ? Main : cachée chez l'adversaire (le moteur dit
 * « face verso » pour toutes les cartes en main) ; Deck : de dos ; ailleurs, selon sa position.
 */
function backAt(place: { controller: number; location: number; position: number }, me: number): boolean {
  if (place.location & OcgLocation.HAND) return place.controller !== me;
  if (place.location & OcgLocation.DECK) return true;
  return (place.position & OcgPosition.FACEDOWN) !== 0;
}

/** L'événement visuel correspondant à ce message, ou null. */
function fxFor(msg: DuelMessage, me: number): FxEvent | null {
  switch (msg.type) {
    case OcgMessageType.NEW_TURN:
      return { kind: "turn", player: msg.player };
    case OcgMessageType.NEW_PHASE:
      return { kind: "phase", phase: msg.phase };
    case OcgMessageType.DRAW:
      return { kind: "draw", player: msg.player, codes: msg.drawn.map((d) => d.code) };
    case OcgMessageType.MOVE: {
      // Les matériels Xyz qui changent de monstre et les cartes qui ne bougent pas ne s'animent pas.
      if ((msg.from.location & OcgLocation.OVERLAY) && (msg.to.location & OcgLocation.OVERLAY)) return null;
      if (msg.from.location === msg.to.location && msg.from.controller === msg.to.controller
        && msg.from.sequence === msg.to.sequence) return null;
      if ((msg.from.location as number) === 0) return null; // jetons créés : l'invocation s'en charge
      const leavesField = (msg.from.location & ON_FIELD) !== 0 && !(msg.from.location & OcgLocation.OVERLAY)
        && (msg.to.location & ON_FIELD) === 0;
      return {
        kind: "move", code: msg.card, from: ref(msg.from), to: ref(msg.to),
        // Face de départ et d'arrivée (la carte volante se retourne en chemin si elles diffèrent).
        fromFaceDown: msg.card === 0 || backAt(msg.from, me),
        faceDown: msg.card === 0 || backAt(msg.to, me),
        cause: causeOf((msg as { reason?: number }).reason, leavesField, msg.to.location),
        // Monstre couché (défense) au départ ou à l'arrivée : la carte volante pivote en conséquence.
        fromDefense: msg.from.location === OcgLocation.MZONE && (msg.from.position & OcgPosition.DEFENSE) !== 0,
        toDefense: msg.to.location === OcgLocation.MZONE && (msg.to.position & OcgPosition.DEFENSE) !== 0,
      };
    }
    case OcgMessageType.SUMMONING:
      return { kind: "summon", code: msg.code, at: ref(msg), style: "normal" };
    case OcgMessageType.FLIPSUMMONING:
      return { kind: "summon", code: msg.code, at: ref(msg), style: "flip" };
    case OcgMessageType.POS_CHANGE: {
      // Retournement (face recto / verso) ou passage attaque ↔ défense d'une carte du terrain.
      if (!onField(msg.location)) return null;
      const down = (p: number) => (p & OcgPosition.FACEDOWN) !== 0;
      const def = (p: number) => msg.location === OcgLocation.MZONE && (p & OcgPosition.DEFENSE) !== 0;
      if (down(msg.prev_position) === down(msg.position) && def(msg.prev_position) === def(msg.position)) return null;
      return {
        kind: "flip", code: msg.code, at: ref(msg),
        fromFaceDown: down(msg.prev_position), toFaceDown: down(msg.position),
        fromDefense: def(msg.prev_position), toDefense: def(msg.position),
      };
    }
    case OcgMessageType.BECOME_TARGET: {
      const cards = msg.cards.map(ref).filter((c) => c.location);
      return cards.length ? { kind: "target", cards } : null;
    }
    case OcgMessageType.RANDOM_SELECTED: {
      // Carte choisie au hasard (défausse aléatoire…) : marquée comme une cible.
      const cards = msg.cards.map(ref).filter((c) => c.location);
      return cards.length ? { kind: "target", cards } : null;
    }
    case OcgMessageType.EQUIP:
      return { kind: "equip", card: ref(msg.card), target: ref(msg.target) };
    case OcgMessageType.CARD_TARGET:
      // Cible durable (Appel de l'Être Hanté…) : même trait de lumière qu'un équipement.
      return { kind: "equip", card: ref(msg.card), target: ref(msg.target) };
    case OcgMessageType.SHUFFLE_DECK:
      return { kind: "shuffle", player: msg.player };
    case OcgMessageType.SHUFFLE_HAND:
      return msg.cards.length > 1 ? { kind: "handShuffle", player: msg.player } : null;
    case OcgMessageType.SHUFFLE_SET_CARD: {
      const cards = msg.cards.map((c) => ref(c.to)).filter((c) => c.location);
      return cards.length > 1 ? { kind: "setShuffle", cards } : null;
    }
    case OcgMessageType.DECK_TOP:
      // Carte du dessus du Deck face recto (Deck retourné…) : publique, montrée aux deux joueurs.
      if (!msg.code || !(msg.position & OcgPosition.FACEUP) || msg.count !== 0) return null;
      return { kind: "reveal", player: msg.player, codes: [msg.code] };
    case OcgMessageType.ADD_COUNTER:
    case OcgMessageType.REMOVE_COUNTER:
      if (!onField(msg.location)) return null;
      return { kind: "counter", at: ref(msg), delta: msg.type === OcgMessageType.ADD_COUNTER ? msg.count : -msg.count };
    case OcgMessageType.CHAINING:
      return { kind: "activate", code: msg.code, player: msg.controller, at: ref(msg), chain: msg.chain_size };
    case OcgMessageType.CHAIN_SOLVING:
      return { kind: "solving", chain: msg.chain_size };
    case OcgMessageType.CHAIN_END:
      return { kind: "chainEnd" };
    case OcgMessageType.CHAIN_NEGATED:
    case OcgMessageType.CHAIN_DISABLED:
      return { kind: "negated", chain: msg.chain_size };
    case OcgMessageType.ATTACK:
      return { kind: "attack", from: ref(msg.card), to: msg.target ? ref(msg.target) : null };
    case OcgMessageType.BATTLE: {
      const t = msg.target;
      if (!t || !t.location) return null; // attaque directe : rien à comparer
      // ATK/DEF « ? » (-2) arrivent en entier non signé : ramenées à -1.
      const stat = (v: number) => ((v | 0) < 0 ? -1 : v | 0);
      const defense = (t.position & OcgPosition.DEFENSE) !== 0;
      return {
        kind: "battle", from: ref(msg.card), to: ref(t), atk: stat(msg.card.attack), value: stat(defense ? t.defense : t.attack), defense,
        attackerDestroyed: msg.card.destroyed, targetDestroyed: t.destroyed,
      };
    }
    case OcgMessageType.DAMAGE:
    case OcgMessageType.PAY_LPCOST:
      return { kind: "lp", player: msg.player, delta: -msg.amount };
    case OcgMessageType.RECOVER:
      return { kind: "lp", player: msg.player, delta: msg.amount };
    case OcgMessageType.TOSS_COIN:
      return { kind: "coin", player: msg.player, results: msg.results };
    case OcgMessageType.TOSS_DICE:
      return { kind: "dice", player: msg.player, results: msg.results };
    default:
      return null;
  }
}
