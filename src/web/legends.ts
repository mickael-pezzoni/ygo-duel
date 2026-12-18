/**
 * Légendes : les duellistes de l'animé et leurs decks, rangés par série.
 * Decks « officiels » : la liste exacte des produits Konami à leur nom (Starter Decks de 2002-2003,
 * un exemplaire de chaque carte). Ils se jouent avec les règles de l'époque (GOAT), sans banlist.
 */
import type { DeckInfo } from "./protocol.ts";

export interface Duelist {
  id: string;
  name: string;
  /** Nom court (sous son losange). */
  short: string;
  /** Carte phare : son illustration représente le duelliste. */
  ace: number;
  /** Une phrase sur le deck. */
  blurb: string;
  /** Produit d'origine du deck. */
  source: string;
  /** Adversaire proposé par défaut (un autre duelliste de la série). */
  rival: string;
  deck: DeckInfo;
}

export interface Series {
  id: string;
  name: string;
  year: number;
  /** Couleur de la série (affiche, liseré). */
  color: string;
  ace: number;
  blurb: string;
  duelists: Duelist[];
}

/** La carte phare passe en tête : c'est elle que montrent les éventails de decks (un exemplaire de chaque carte). */
const legendDeck = (id: string, name: string, ace: number, main: number[], extra: number[] = []): DeckInfo =>
  ({ id: `legende-${id}`, name, main: [ace, ...main.filter((c) => c !== ace)], extra, format: "goat", ignoreBanlist: true });

const DUEL_MONSTERS: Duelist[] = [
  {
    id: "yugi", name: "Yugi Muto", short: "Yugi", ace: 46986414, rival: "kaiba", source: "Starter Deck Yugi (2002)",
    blurb: "Le Magicien Sombre, des guerriers fidèles et des pièges pour retourner le duel.",
    deck: legendDeck("yugi", "Yugi (Starter Deck)", 46986414, [
      15025844, 41392891, 87796900, 32452818, 46986414, 6368038, 28279543, 91152256, 40374923, 13429800, 90357090,
      13039848, 66672569, 16972957, 48365709, 36304921, 41218256, 47060154, 37120512, 91595718, 53129443, 84257639,
      93221206, 46474915, 66788016, 4206964, 83887306, 19159413, 83764718, 17814387, 4031928, 87557188, 13945283,
      50930991, 86325596, 13723605, 49218300, 85602018, 12607053, 68005187, 72892473, 46461247, 50045299, 59197169,
      54652250, 77622396, 51482758, 44209392, 80604091, 70781052,
    ]),
  },
  {
    id: "kaiba", name: "Seto Kaiba", short: "Kaiba", ace: 89631139, rival: "yugi", source: "Starter Deck Kaiba (2002)",
    blurb: "Le Dragon Blanc aux Yeux Bleus, le Seigneur des D. et la Flûte pour l'appeler.",
    deck: legendDeck("kaiba", "Kaiba (Starter Deck)", 89631139, [
      89631139, 76184692, 15303296, 6285791, 5053103, 67724379, 30113682, 91939608, 1184620, 1784619, 31122090,
      68516705, 63308047, 89494469, 41949033, 75499502, 97360116, 47060154, 45121025, 4614116, 98374133, 53129443,
      19523799, 24611934, 50005633, 97590747, 26378150, 73481154, 10202894, 81057959, 21263083, 66788016, 4206964,
      83887306, 19159413, 83764718, 81820689, 17814387, 17092736, 24068492, 17985575, 43973174, 54098121, 46461247,
      86318356, 7089711, 77622396, 51482758, 44209392, 80604091,
    ]),
  },
  {
    id: "joey", name: "Joey Wheeler", short: "Joey", ace: 74677422, rival: "kaiba", source: "Starter Deck Joey (2003)",
    blurb: "Le Dragon Noir aux Yeux Rouges, des Fusions et un peu de chance.",
    deck: legendDeck("joey", "Joey (Starter Deck)", 74677422, [
      74677422, 3573512, 88819587, 80770678, 4042268, 34460851, 44287299, 23771716, 15480588, 5388481, 30532390,
      423705, 23289281, 7489323, 71625222, 93013676, 31560081, 16768387, 26202165, 51371017, 15150365, 93920745,
      99597615, 53129443, 84257639, 66788016, 19159413, 4031928, 25880422, 42703248, 16430187, 51482758, 83764718,
      24094653, 50913601, 1435851, 95051344, 52097679, 73915051, 24068492, 4206964, 17814387, 44209392, 12607053,
      80604091, 3819470, 3027001, 77622396,
    ], [41462083, 45231177]),
  },
  {
    id: "pegasus", name: "Pegasus", short: "Pegasus", ace: 64631466, rival: "yugi", source: "Starter Deck Pegasus (2003)",
    blurb: "Le Monde Toon, ses monstres farceurs et le rituel du Renoncé.",
    deck: legendDeck("pegasus", "Pegasus (Starter Deck)", 64631466, [
      64631466, 65570596, 2964201, 28546905, 91939608, 1784619, 13039848, 85639257, 59383041, 7089711, 57617178,
      90020065, 28933734, 78010363, 54652250, 46657337, 13215230, 9076207, 81863068, 53183600, 91842653, 38369349,
      65458948, 15259703, 65169794, 53129443, 84257639, 66788016, 19159413, 4031928, 63102017, 5318639, 70046172,
      51482758, 83764718, 5758500, 59197169, 41426869, 20436034, 79571449, 4206964, 17814387, 44209392, 12607053,
      3819470, 80604091, 88279736, 77414722, 96355986, 55608151,
    ]),
  },
];

export const SERIES: Series[] = [
  { id: "duel-monsters", name: "Duel Monsters", year: 1998, color: "#d9ad55", ace: 46986414,
    blurb: "Yugi, Kaiba, Joey et Pegasus. Là où tout a commencé.", duelists: DUEL_MONSTERS },
  { id: "gx", name: "GX", year: 2004, color: "#e0483c", ace: 89943723, blurb: "", duelists: [] },
  { id: "5ds", name: "5D's", year: 2008, color: "#e8743a", ace: 44508094, blurb: "", duelists: [] },
  { id: "zexal", name: "ZEXAL", year: 2011, color: "#4cc3ff", ace: 84013237, blurb: "", duelists: [] },
  { id: "arc-v", name: "ARC-V", year: 2014, color: "#3ed6a0", ace: 16178681, blurb: "", duelists: [] },
  { id: "vrains", name: "VRAINS", year: 2017, color: "#36d0e0", ace: 1861629, blurb: "", duelists: [] },
];

/** Decks de tous les duellistes (proposés aussi dans l'écran « Contre l'IA »). */
export const LEGEND_DECKS: DeckInfo[] = SERIES.flatMap((s) => s.duelists.map((d) => d.deck));

export const seriesById = (id: string | null | undefined) => SERIES.find((s) => s.id === id);
