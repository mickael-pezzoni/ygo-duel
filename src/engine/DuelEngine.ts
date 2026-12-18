/**
 * Frontière du moteur de duel.
 *
 * Tout ce qui est au-dessus (boucle de jeu, joueurs/IA, futur front React) ne
 * dépend que de cette interface. L'implémentation actuelle (OcgcoreEngine)
 * tourne en synchrone dans le même thread ; plus tard elle pourra vivre dans un
 * Web Worker (ou un process Node) derrière un proxy postMessage, car toutes les
 * données qui traversent la frontière sont des objets simples clonables
 * (structured clone gère les bigint).
 */
import type { OcgCardData, OcgMessage, OcgResponse } from "@n1xx1/ocgcore-wasm";

export type DuelMessage = OcgMessage;
export type DuelResponse = OcgResponse;
export type CardData = OcgCardData;

/** Résultat d'un pas de process(). */
export type ProcessStatus =
  /** Le moteur a encore du travail : rappeler process(). */
  | "continue"
  /** Le moteur attend une réponse (message SELECT_* / ANNOUNCE_* en fin de lot). */
  | "waiting"
  /** Le duel est terminé. */
  | "end";

/** État d'une carte tel que renvoyé par le moteur (vue omnisciente : rien n'est masqué ici). */
/** Emplacement d'une carte sur le terrain (zone OcgLocation et séquence). */
export interface CardPlace {
  controller: 0 | 1;
  location: number;
  sequence: number;
}

export interface CardState {
  code: number;
  position: number;
  type: number;
  level: number;
  attack: number;
  defense: number;
  /** Matériels Xyz attachés (codes). */
  materials: number[];
  /** Nombre total de compteurs posés sur la carte. */
  counters: number;
  /** Détail des compteurs par type (identifiant ocgcore, ex. 0x1 = Compteur Magie → nombre). */
  counterTypes?: Record<number, number>;
  /** Carte de la main montrée en continu à l'adversaire (ex. L'Œil de la Vérité). */
  isPublic?: boolean;
  /** Carte à laquelle celle-ci est équipée (Magie d'Équipement, monstre Union…). */
  equipTarget?: CardPlace;
  /** Cartes ciblées en continu par celle-ci (Appel de l'Être Hanté, Piège Continu qui « équipe »…). */
  targets?: CardPlace[];
}

/** Instantané opaque du moteur (voir DuelEngine.snapshot). */
export interface EngineSnapshot {
  readonly bytes: Uint8Array;
}

export interface DeckList {
  main: number[];
  extra: number[];
  side: number[];
}

export interface CardPlacement {
  player: 0 | 1;
  code: number;
  /** OcgLocation (HAND, MZONE, SZONE, GRAVE, REMOVED…). */
  location: number;
  /** Emplacement sur le terrain (zones de 0 à 4, 5 = Zone Terrain pour SZONE) ; 0 ailleurs. */
  sequence?: number;
  /** OcgPosition (défaut : face recto en Attaque sur le terrain, face verso ailleurs). */
  position?: number;
}

export interface DuelConfig {
  /** Graine Xoshiro256** (ne pas utiliser [0,0,0,0]). */
  seed: [bigint, bigint, bigint, bigint];
  /** decks[0] = joueur 0 (commence), decks[1] = joueur 1. */
  decks: [DeckList, DeckList];
  /** Points de Vie de départ : les mêmes pour les deux joueurs, ou [joueur 0, joueur 1] (tutoriel). */
  startingLP?: number | [number, number];
  startingHand?: number;
  drawPerTurn?: number;
  /** Mélanger les decks principaux avant le duel (défaut : true, déterministe selon la graine). */
  shuffleDecks?: boolean;
  /**
   * Cartes placées directement avant le début du duel (main, terrain, cimetière…) : situations
   * préparées du tutoriel. Le dessus du Deck est la DERNIÈRE carte de decks[p].main quand shuffleDecks est false.
   */
  placements?: CardPlacement[];
  /** Règles (OcgDuelMode). Par défaut : Master Rule 5. */
  flags?: bigint;
  /** Lecture synchrone des stats d'une carte (passcode → données), null si inconnue. */
  cardReader: (code: number) => CardData | null;
  /** Lecture synchrone d'un script Lua par nom ("c89631139.lua", "constant.lua"…). */
  scriptReader: (name: string) => string | null;
  /** Erreurs / logs émis par le moteur ou les scripts. */
  onLog?: (type: "error" | "script" | "debug" | "other", text: string) => void;
}

export interface DuelEngine {
  /** Crée le duel, place les decks et démarre la partie. */
  create(config: DuelConfig): void;
  /** Avance le moteur d'un pas. */
  process(): ProcessStatus;
  /** Messages produits par le dernier process() (vidés à chaque appel). */
  messages(): DuelMessage[];
  /** Répond à la demande en attente (après process() === "waiting"). */
  respond(response: DuelResponse): void;
  /**
   * Cartes d'un joueur dans une zone (OcgLocation). L'indice du tableau est la séquence ;
   * null = emplacement vide (zones du terrain).
   */
  queryLocation(controller: 0 | 1, location: number): (CardState | null)[];
  /**
   * Instantané de l'état complet du moteur (pour simuler des coups puis revenir en arrière),
   * si l'implémentation le permet. À prendre et restaurer uniquement entre deux appels
   * (moteur en attente d'une réponse), sur le même moteur.
   */
  snapshot?(): EngineSnapshot;
  /** Remet le moteur dans l'état d'un instantané pris par snapshot(). */
  restore?(snapshot: EngineSnapshot): void;
  /**
   * Exécute un script Lua dans le duel en cours (API Duel/Debug des scripts de cartes), si
   * l'implémentation le permet. Renvoie false si le script a échoué.
   */
  runScript?(name: string, source: string): boolean;
  /** Coupe (true) ou rétablit les journaux du moteur (onLog), par ex. pendant des simulations. */
  setQuiet?(quiet: boolean): void;
  /** Libère la mémoire du duel. */
  destroy(): void;
}
