/**
 * Messages échangés entre l'interface (thread principal) et le worker du duel.
 * Tout passe par structured clone (les bigint sont acceptés).
 */
import type { FormatId, RulesId } from "./formats.ts";
import type { DuelResponse } from "../engine/DuelEngine.ts";
import type { DuelResult } from "../game/DuelSession.ts";
import type { SelectRequest } from "../players/Player.ts";
import type { PlayerKind } from "../players/createPlayer.ts";

export interface DeckInfo {
  id: string;
  name: string;
  main: number[];
  extra: number[];
  side?: number[];
  /** Cartes d'un deck importé absentes de notre base, à remplacer dans l'éditeur. */
  missing?: MissingCard[];
  /** Format du deck (absent : libre). */
  format?: FormatId;
  /** Banlist du format ignorée (cartes et règles d'époque gardées). */
  ignoreBanlist?: boolean;
}

export interface MissingCard {
  code: number;
  section: "main" | "extra" | "side";
  count: number;
  /** Nom (français si connu), nom anglais, texte et type, d'après YGOPRODeck. */
  name: string;
  nameEn: string;
  desc: string;
  kind: string;
}

/** Entrée du catalogue (toutes les cartes jouables, sans texte : il est demandé à part). */
export interface CatalogCard {
  code: number;
  name: string;
  /** Nom anglais, pour chercher dans les deux langues. */
  nameEn: string;
  type: number;
  level: number;
  attribute: number;
  race: number;
  attack: number;
  defense: number;
}

/** Infos d'une carte utiles à l'affichage. */
export interface CardMeta {
  code: number;
  name: string;
  desc: string;
  type: number;
  level: number;
  attribute: number;
  race: number;
  attack: number;
  defense: number;
  strings: string[];
}

/** Une carte telle que l'humain la voit (code 0 = cachée). */
export interface SeenCard {
  code: number;
  position: number;
  attack: number;
  defense: number;
  level: number;
  /** Matériels Xyz (codes). */
  materials?: number[];
  /** Compteurs posés, par type (identifiant ocgcore, ex. 0x1 = Compteur Magie). */
  counters?: { type: number; count: number }[];
  /** Cartes du terrain liées à celle-ci : celle qu'elle équipe, ou qu'elle cible en continu (Appel de l'Être Hanté…). */
  links?: { controller: 0 | 1; location: number; sequence: number }[];
}

export interface SideState {
  lp: number;
  deck: number;
  hand: SeenCard[];
  /** Indexé par séquence (0-4 principales, 5-6 zones Extra), null = vide. */
  mzone: (SeenCard | null)[];
  /** Indexé par séquence (0-4 magie/piège, 5 terrain), null = vide. */
  szone: (SeenCard | null)[];
  grave: SeenCard[];
  banished: SeenCard[];
  extra: SeenCard[];
}

export interface BoardState {
  /** Joueur moteur contrôlé par l'humain. */
  me: 0 | 1;
  turn: number;
  turnPlayer: number;
  phase: number;
  players: [SideState, SideState];
}

/** Emplacement d'une carte (joueur, zone, séquence) pour les animations. */
export interface FxRef {
  controller: number;
  location: number;
  sequence: number;
}

/** Événement visuel à animer (voir worker/fxEvents.ts). */
export type FxEvent =
  | { kind: "turn"; player: number }
  | { kind: "phase"; phase: number }
  | { kind: "draw"; player: number; codes: number[] }
  /** fromFaceDown / faceDown : la carte se montre de dos au départ / à l'arrivée. swap : échange de contrôle (par paire). */
  | { kind: "move"; code: number; from: FxRef; to: FxRef; fromFaceDown: boolean; faceDown: boolean; cause: MoveCause; fromDefense: boolean; toDefense: boolean; swap?: boolean }
  | { kind: "summon"; code: number; at: FxRef; style: SummonStyle }
  /** Retournement face recto/verso ou changement de position (attaque / défense) sur le terrain. */
  | { kind: "flip"; code: number; at: FxRef; fromFaceDown: boolean; toFaceDown: boolean; fromDefense: boolean; toDefense: boolean }
  /** Cartes ciblées par l'effet qui vient d'être activé. */
  | { kind: "target"; cards: FxRef[] }
  | { kind: "equip"; card: FxRef; target: FxRef }
  | { kind: "shuffle"; player: number }
  /** Main mélangée (les cartes se regroupent puis se redistribuent). */
  | { kind: "handShuffle"; player: number }
  /** Cartes posées face verso mélangées entre leurs zones. */
  | { kind: "setShuffle"; cards: FxRef[] }
  /** Deck et Cimetière échangés. */
  | { kind: "pileSwap"; player: number; graveTop: number }
  | { kind: "counter"; at: FxRef; delta: number }
  /** Cartes de `player` montrées à l'humain (révélées depuis la main ou le deck adverse, ou les siennes). */
  | { kind: "reveal"; player: number; codes: number[] }
  | { kind: "activate"; code: number; player: number; at: FxRef; chain: number }
  | { kind: "solving"; chain: number }
  | { kind: "negated"; chain: number }
  | { kind: "chainEnd" }
  /** Reprise d'un duel au milieu d'une chaîne : ses maillons encore ouverts, réaffichés sans animation. */
  | { kind: "chainRestore"; links: { chain: number; code: number; player: number; at: FxRef; negated: boolean }[] }
  | { kind: "attack"; from: FxRef; to: FxRef | null }
  /**
   * Calcul des dégâts d'un combat entre monstres (après le retournement d'un monstre posé) : ATK de l'attaquant,
   * ATK ou DEF de la cible selon sa position à ce moment, destructions prévues. -1 : valeur « ? ».
   */
  | { kind: "battle"; from: FxRef; to: FxRef; atk: number; value: number; defense: boolean; attackerDestroyed: boolean; targetDestroyed: boolean }
  | { kind: "lp"; player: number; delta: number }
  | { kind: "coin"; player: number; results: boolean[] }
  | { kind: "dice"; player: number; results: number[] };

/** Manière dont un monstre arrive sur le terrain (le type d'Invocation Spéciale vient de ses matériels). */
export type SummonStyle = "normal" | "flip" | "special" | "fusion" | "synchro" | "xyz" | "link" | "ritual";

/**
 * Pourquoi une carte bouge, pour l'animer en conséquence : détruite, sacrifiée (Invocation Sacrifice,
 * coût, Rituel), utilisée comme matériel (Fusion, Synchro, Lien…), bannie depuis le terrain, Magie/Piège
 * envoyée au cimetière après sa résolution (« spent »), ou rien de spécial.
 */
export type MoveCause = "plain" | "spent" | "destroy" | "tribute" | "fusion" | "synchro" | "link" | "material" | "banish";

/** Pictogramme d'une ligne du journal. */
export type LogIcon =
  | "draw" | "summon" | "special" | "flip" | "set" | "activate" | "chain" | "negate" | "attack" | "destroy"
  | "damage" | "heal" | "cost" | "tribute" | "material" | "banish" | "grave" | "hand" | "deck" | "position"
  | "control" | "random" | "counter" | "equip" | "xyz" | "win" | "reveal";

export interface LogEntry {
  /** Texte ; les noms de cartes sont entre « », dans l'ordre de `codes`. */
  text: string;
  kind: "turn" | "phase" | "info" | "me" | "opp" | "damage" | "heal" | "win";
  icon?: LogIcon;
  /** Codes des cartes nommées dans le texte (« … »), dans l'ordre. */
  codes?: number[];
  /** Qui agit (couleur de la ligne). */
  actor?: "me" | "opp";
  /** Numéro de maillon : activation dans une chaîne de plusieurs maillons. */
  chain?: number;
  /** Conséquence de la résolution d'un effet (affichée en retrait sous l'activation). */
  nested?: boolean;
}

/** Deck choisi pour un duel (fourni ou importé par l'utilisateur). */
export interface DeckChoice {
  name: string;
  main: number[];
  extra: number[];
}

export interface StartOptions {
  myDeck: DeckChoice;
  oppDeck: DeckChoice;
  /** true : l'humain joue en premier. */
  goFirst: boolean;
  /** Le premier joueur a été tiré à pile ou face : animation de la pièce au début du duel. */
  coinToss?: boolean;
  ai: PlayerKind;
  /** IA par simulation : note des positions (essai : ?note=main dans l'adresse). Absent : apprise. */
  aiEvaluator?: "hand" | "learned";
  /** Règles du moteur (format du deck de l'humain). Absent : Master Rule 5. */
  rules?: RulesId;
  /** Format du deck de l'humain (pour l'historique). */
  format?: FormatId;
  seed: number;
  /** Pause (ms) après chaque action de l'IA, pour suivre la partie. */
  aiDelay: number;
  /**
   * Partie en ligne : l'adversaire est un autre joueur. Chaque navigateur fait tourner le même duel (même graine) ;
   * les réponses de chacun (« coups », numérotés dans l'ordre du duel) passent par le serveur.
   */
  /** watch : spectateur (les deux joueurs sont ailleurs ; meName : nom du joueur vu en bas, aucune carte cachée montrée). */
  online?: { oppName: string; watch?: boolean; meName?: string };
  /** Contre l'IA : chrono, secondes de réflexion par tour (absent ou 0 : sans chrono). */
  timer?: number;
  /** Début du duel (horodatage), pour sa durée dans l'historique. */
  startedAt?: number;
  /** Leçon du tutoriel (id de src/tutorial/lessons.ts) : duel préparé, adversaire passif, decks de la leçon. */
  tutorial?: string;
}

export type ToWorker =
  /** replay : réponses de l'humain déjà données (reprise d'un duel après rechargement de la page). */
  | { type: "start"; options: StartOptions; replay?: DuelResponse[] }
  | { type: "respond"; response: DuelResponse }
  /** Partie en ligne : coup de l'adversaire (numéro dans l'ordre du duel). */
  | { type: "remoteMove"; index: number; response: DuelResponse }
  | { type: "setDelay"; aiDelay: number }
  /** Contre l'IA : votre chrono est à zéro, vous perdez le duel. */
  | { type: "timeout" }
  /** Replay : charge une partie enregistrée (options de départ, toutes les réponses données au moteur). */
  | { type: "replayLoad"; options: StartOptions; moves: DuelResponse[] }
  /** Replay : va à l'étape pos (animate : étape suivante, avec ses animations). */
  | { type: "replaySeek"; pos: number; animate: boolean }
  /** Replay : montre ou cache les cartes cachées de l'adversaire. */
  | { type: "replayReveal"; on: boolean }
  | { type: "catalog" }
  | { type: "cardInfo"; codes: number[] };

export type FromWorker =
  | { type: "ready"; decks: DeckInfo[]; loadMs: number }
  | {
      type: "update";
      /** Cartes pas encore transmises apparues dans cette mise à jour. */
      cards: CardMeta[];
      board: BoardState;
      log: LogEntry[];
      fx: FxEvent[];
      /** Demande à laquelle l'humain doit répondre (null : l'IA joue). */
      request: SelectRequest | null;
      /** Dernier indice HINTMSG_* reçu par l'humain. */
      hint: number | null;
      retry: boolean;
      /** ANNOUNCE_CARD : noms de cartes déclarables. */
      choices?: { code: number; name: string }[];
      /** Partie en ligne : on attend la réponse de l'adversaire. */
      waiting?: boolean;
      /** Replay : étape affichée. */
      replayPos?: number;
    }
  /** Replay chargé : étapes (tour, nombre de lignes du journal à la fin de l'étape), journal complet, problème éventuel. */
  | { type: "replayInfo"; steps: { turn: number; log: number }[]; log: LogEntry[]; error: string | null }
  /** Partie en ligne : coup du joueur, à transmettre à l'adversaire. */
  | { type: "move"; index: number; response: DuelResponse }
  /** moves : toutes les réponses données au moteur (de quoi revoir le duel). */
  | { type: "end"; cards: CardMeta[]; board: BoardState; log: LogEntry[]; fx: FxEvent[]; result: DuelResult; moves: DuelResponse[] }
  | { type: "catalog"; cards: CatalogCard[] }
  | { type: "cards"; cards: CardMeta[] }
  | { type: "error"; message: string }
  /** Le duel n'a pas pu démarrer (deck invalide…) : on reste sur l'écran de préparation. */
  | { type: "startError"; message: string };
