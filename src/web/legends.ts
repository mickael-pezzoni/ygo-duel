/**
 * Légendes : les duellistes de l'animé et leurs decks, rangés par série.
 * Decks « officiels » : la liste exacte (avec le nombre d'exemplaires, d'après Yugipedia) d'un produit Konami
 * consacré au personnage : Starter Deck ou Structure Deck. Duel Monsters se joue avec les règles de l'époque (GOAT),
 * sans banlist ; les autres séries avec les règles actuelles, sans banlist.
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
  /** Adversaire proposé par défaut (un autre duelliste, de la série si possible). */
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

/** Deck d'un duelliste. Un exemplaire de la carte phare (si elle est dans le Main Deck) passe en tête : c'est elle que montrent les éventails de decks. */
const legendDeck = (id: string, name: string, ace: number, format: "goat" | undefined, main: number[], extra: number[] = []): DeckInfo => {
  const i = main.indexOf(ace);
  const ordered = i < 0 ? main : [ace, ...main.slice(0, i), ...main.slice(i + 1)];
  return { id: `legende-${id}`, name, main: ordered, extra, ...(format ? { format, ignoreBanlist: true } : {}) };
};

const DUEL_MONSTERS: Duelist[] = [
  {
    id: "yugi", name: "Yugi Muto", short: "Yugi", ace: 46986414, rival: "kaiba", source: "Starter Deck Yugi (2002)",
    blurb: "Le Magicien Sombre, des guerriers fidèles et des pièges pour retourner le duel.",
    deck: legendDeck("yugi", "Yugi · Starter Deck Yugi (2002)", 46986414, "goat", [
      15025844, 41392891, 87796900, 70781052, 32452818, 46986414, 6368038, 28279543, 91152256, 40374923, 13429800,
      90357090, 13039848, 66672569, 16972957, 48365709, 36304921, 41218256, 47060154, 37120512, 91595718, 53129443,
      84257639, 93221206, 46474915, 66788016, 4206964, 83887306, 19159413, 83764718, 17814387, 4031928, 87557188,
      13945283, 50930991, 86325596, 13723605, 49218300, 85602018, 12607053, 68005187, 72892473, 46461247, 50045299,
      59197169, 54652250, 77622396, 51482758, 44209392, 80604091,
    ], []),
  },
  {
    id: "kaiba", name: "Seto Kaiba", short: "Kaiba", ace: 89631139, rival: "yugi", source: "Starter Deck Kaiba (2002)",
    blurb: "Le Dragon Blanc aux Yeux Bleus, le Seigneur des D. et la Flûte pour l'appeler.",
    deck: legendDeck("kaiba", "Kaiba · Starter Deck Kaiba (2002)", 89631139, "goat", [
      89631139, 76184692, 15303296, 6285791, 5053103, 67724379, 30113682, 91939608, 1184620, 1784619, 31122090,
      68516705, 63308047, 89494469, 41949033, 75499502, 97360116, 47060154, 45121025, 4614116, 98374133, 53129443,
      19523799, 24611934, 50005633, 97590747, 26378150, 73481154, 10202894, 81057959, 21263083, 66788016, 4206964,
      83887306, 19159413, 83764718, 81820689, 17814387, 17092736, 24068492, 17985575, 43973174, 54098121, 46461247,
      86318356, 7089711, 77622396, 51482758, 44209392, 80604091,
    ], []),
  },
  {
    id: "joey", name: "Joey Wheeler", short: "Joey", ace: 74677422, rival: "kaiba", source: "Starter Deck Joey (2003)",
    blurb: "Le Dragon Noir aux Yeux Rouges, des Fusions et un peu de chance.",
    deck: legendDeck("joey", "Joey · Starter Deck Joey (2003)", 74677422, "goat", [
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
    deck: legendDeck("pegasus", "Pegasus · Starter Deck Pegasus (2003)", 64631466, "goat", [
      64631466, 65570596, 2964201, 28546905, 91939608, 1784619, 13039848, 85639257, 59383041, 7089711, 57617178,
      90020065, 28933734, 78010363, 54652250, 46657337, 13215230, 9076207, 81863068, 53183600, 91842653, 38369349,
      65458948, 15259703, 65169794, 53129443, 84257639, 66788016, 19159413, 4031928, 63102017, 5318639, 70046172,
      51482758, 83764718, 5758500, 59197169, 41426869, 20436034, 79571449, 4206964, 17814387, 44209392, 12607053,
      3819470, 80604091, 88279736, 77414722, 96355986, 55608151,
    ], []),
  },
];

const GX: Duelist[] = [
  {
    id: "jaden", name: "Jaden Yuki", short: "Jaden", ace: 20721928, rival: "zane", source: "Starter Deck Jaden Yuki (2007)",
    blurb: "Les HÉROS Élémentaires, et de quoi les faire revenir au combat.",
    deck: legendDeck("jaden", "Jaden · Starter Deck Jaden Yuki (2007)", 20721928, undefined, [
      89252153, 48766543, 69140098, 11321183, 84696266, 21844576, 58932615, 84327329, 20721928, 43716289, 28933734,
      74131780, 90790253, 22609617, 4041838, 16956455, 20939559, 79979666, 59793705, 86188410, 96428622, 70046172,
      42703248, 55226821, 19613556, 10012614, 97169186, 48576971, 74848038, 69162969, 87910978, 37318031, 34664411,
      60082869, 4206964, 77414722, 56120475, 94192409, 43250041, 14315573, 62279055,
    ], []),
  },
  {
    id: "syrus", name: "Syrus Truesdale", short: "Syrus", ace: 44729197, rival: "zane", source: "Starter Deck Syrus Truesdale (2007)",
    blurb: "Des machines-véhicules qui foncent et se relaient.",
    deck: legendDeck("syrus", "Syrus · Starter Deck Syrus Truesdale (2007)", 44729197, undefined, [
      984114, 48766543, 44203504, 11321183, 47372349, 49881766, 45945685, 23635815, 7459013, 43716289, 28933734,
      87621407, 16956455, 71930383, 18325492, 44729197, 71218746, 99861526, 36378213, 24311595, 12694768, 65169794,
      70046172, 42703248, 19613556, 14087893, 97169186, 98045062, 82828051, 49140998, 69162969, 87910978, 4206964,
      77414722, 3819470, 56120475, 36361633, 14315573, 62279055, 78211862, 97705809,
    ], []),
  },
  {
    id: "zane", name: "Zane Truesdale", short: "Zane", ace: 1546123, rival: "jaden", source: "Structure Deck Cyber Strike (2021)",
    blurb: "Les Dragons Cyber et le Cyberdark, pour des Fusions écrasantes.",
    deck: legendDeck("zane", "Zane · Structure Deck Cyber Strike (2021)", 1546123, undefined, [
      79875526, 5370235, 70095154, 5373478, 59281922, 29975188, 1142880, 23893227, 56364287, 29719112, 3657444,
      3370104, 41230939, 77625948, 3019642, 45078193, 82562802, 70298454, 63941210, 71197066, 16229315, 32768230,
      64753988, 86686671, 60600126, 55704856, 80033124, 44352516, 77565204, 6498706, 59432181, 63995093, 23171610,
      1157683, 18597560, 10045474, 76403456, 97077563, 98414735, 82428674, 63031396, 37630732, 3659803,
    ], [1546123, 64599569, 18967507, 37542782, 40418351]),
  },
  {
    id: "jesse", name: "Jesse Anderson", short: "Jesse", ace: 79856792, rival: "jaden", source: "Structure Deck Legend of the Crystal Beasts (2022)",
    blurb: "Les sept Bêtes Cristallines et le Dragon Arc-en-Ciel.",
    deck: legendDeck("jesse", "Jesse · Structure Deck Legend of the Crystal Beasts (2022)", 79856792, undefined, [
      32710364, 32933942, 68215963, 95600067, 69937550, 21698716, 7093411, 79407975, 87475570, 14469229, 32491822,
      91800273, 87170768, 14558127, 73642296, 12877076, 58371671, 34487429, 63945693, 95326659, 35486099, 72881007,
      8275702, 47408488, 10004783, 60876124, 40854824, 12644061, 48800175, 35726888, 8267140, 85766789, 11155484,
      47149093, 47121070, 87259933, 36328300, 11136371, 31044787, 89208725, 79856792, 36795102, 10938846, 9334391,
    ], [84544192, 37440988]),
  },
];

const FIVE_DS: Duelist[] = [
  {
    id: "yusei", name: "Yusei Fudo", short: "Yusei", ace: 60800381, rival: "jaden", source: "Starter Deck Yu-Gi-Oh! 5D's (2008)",
    blurb: "Junk Synchron et les premières Invocations Synchro.",
    deck: legendDeck("yusei", "Yusei · Starter Deck Yu-Gi-Oh! 5D's (2008)", 60800381, undefined, [
      74093656, 487395, 48305365, 11321183, 13179332, 35322812, 32626733, 60606759, 26976414, 36472900, 63977008,
      9365703, 36750412, 62154416, 26376390, 60806437, 83011277, 2460565, 74131780, 98143165, 35537860, 61032879,
      95281259, 97169186, 70046172, 74848038, 69162969, 45939841, 43422537, 78794994, 36361633, 98427577, 34815282,
      18807108, 36280194, 4206964, 56120475, 49010598, 3819470, 35539880,
    ], [60800381, 97204936, 23693634]),
  },
];

const ZEXAL: Duelist[] = [
  {
    id: "yuma", name: "Yuma Tsukumo", short: "Yuma", ace: 84013237, rival: "yusei", source: "Starter Deck Dawn of the Xyz (2011)",
    blurb: "Ses premiers Xyz, avec Numéro 39 : Utopie en tête.",
    deck: legendDeck("yuma", "Yuma · Starter Deck Dawn of the Xyz (2011)", 84013237, undefined, [
      80770678, 17658803, 11321183, 69247929, 97896503, 24291651, 50785356, 86174055, 23168060, 59563768, 86952477,
      97017120, 95956346, 39507162, 2460565, 32918479, 26046205, 89529919, 20474741, 5438492, 22346472, 58441120,
      85839825, 5318639, 66788016, 72302403, 95281259, 10012614, 8842266, 34664411, 11224934, 58628539, 60082869,
      4206964, 3819470, 44095762, 4178474, 3244563, 27551, 10118318,
    ], [84013237, 10002346, 47506081]),
  },
];

const ARC_V: Duelist[] = [
  {
    id: "yuya", name: "Yuya Sakaki", short: "Yuya", ace: 16178681, rival: "yuma", source: "Starter Deck Yuya (2016)",
    blurb: "Les Performapal et Odd-Eyes, pour ses premières Invocations Pendule.",
    deck: legendDeck("yuya", "Yuya · Starter Deck Yuya (2016)", 16178681, undefined, [
      20403123, 67808837, 93892436, 20281581, 56675280, 92170894, 29169993, 16178681, 94415058, 20409757, 70479321,
      15978426, 41440148, 43785278, 57624336, 69247929, 78651105, 88975532, 76066541, 97017120, 55553602, 2099841,
      18027138, 41367003, 5318639, 69162969, 14087893, 34664411, 44947065, 68833958, 92958307, 36415522, 58169731,
      36468556, 4178474, 43250041, 36361633, 77538567, 4923662, 77826734,
    ], []),
  },
];

const VRAINS: Duelist[] = [
  {
    id: "yusaku", name: "Yusaku Fujiki", short: "Playmaker", ace: 1861629, rival: "soulburner", source: "Starter Deck Codebreaker (2018)",
    blurb: "Les Cyberses de Playmaker et ses premiers monstres Lien.",
    deck: legendDeck("yusaku", "Playmaker · Starter Deck Codebreaker (2018)", 1861629, undefined, [
      47226949, 74210057, 10705656, 46104361, 36211150, 9190563, 35595518, 63528891, 35911108, 45778242, 36694815,
      21615956, 78651105, 70095154, 63749102, 8814959, 31305911, 21502796, 19665973, 18964575, 73558460, 61583217,
      73915051, 83764718, 53129443, 5318639, 14087893, 56747793, 48712195, 44947065, 73178098, 17626381, 19943114,
      29267084, 97077563, 44095762, 53582587, 29401950, 83133491, 94192409,
    ], [46947713, 72336818, 1861629, 98978921, 41999284]),
  },
  {
    id: "soulburner", name: "Takeru Homura", short: "Soulburner", ace: 41463181, rival: "yusaku", source: "Structure Deck Soulburner (2019)",
    blurb: "Les Salamangreat, des bêtes de feu qui renaissent de leurs Liens.",
    deck: legendDeck("soulburner", "Soulburner · Structure Deck Soulburner (2019)", 41463181, undefined, [
      53490455, 89484053, 26889158, 52277807, 89662401, 25166510, 67225377, 94620082, 20618081, 56003780, 13173832,
      59577547, 86962245, 96746083, 93332803, 23297235, 97396380, 74823665, 14558127, 40975574, 33365932, 50366775,
      52155219, 88540324, 1295111, 64178424, 74848038, 59388357, 5288597, 51335426, 1073952, 14934922, 51339637,
      20788863, 46652477, 36361633, 56526564, 82705573, 53334471,
    ], [41463181, 41463181, 87327776, 14812471, 49847524, 37880706]),
  },
];

export const SERIES: Series[] = [
  { id: "duel-monsters", name: "Duel Monsters", year: 1998, color: "#d9ad55", ace: 46986414,
    blurb: "Yugi, Kaiba, Joey et Pegasus. Là où tout a commencé.", duelists: DUEL_MONSTERS },
  { id: "gx", name: "GX", year: 2004, color: "#e0483c", ace: 89943723, blurb: "Jaden, Syrus, Zane et Jesse, à l'Académie des Duels.", duelists: GX },
  { id: "5ds", name: "5D's", year: 2008, color: "#e8743a", ace: 44508094, blurb: "Yusei et ses premières Synchros.", duelists: FIVE_DS },
  { id: "zexal", name: "ZEXAL", year: 2011, color: "#4cc3ff", ace: 84013237, blurb: "Yuma et ses premiers Xyz.", duelists: ZEXAL },
  { id: "arc-v", name: "ARC-V", year: 2014, color: "#3ed6a0", ace: 16178681, blurb: "Yuya et l'Invocation Pendule.", duelists: ARC_V },
  { id: "vrains", name: "VRAINS", year: 2017, color: "#36d0e0", ace: 1861629, blurb: "Playmaker et Soulburner, les duellistes du réseau.", duelists: VRAINS },
];

/** Decks de tous les duellistes (proposés aussi dans l'écran « Contre l'IA »). */
export const LEGEND_DECKS: DeckInfo[] = SERIES.flatMap((s) => s.duelists.map((d) => d.deck));

export const seriesById = (id: string | null | undefined) => SERIES.find((s) => s.id === id);

/** Duel culte : deux duellistes qui se sont affrontés dans la série, chacun avec son deck. */
export interface LegendDuel {
  id: string;
  series: string;
  title: string;
  /** Où et quand. */
  arc: string;
  /** Les deux duellistes (ids de Duelist) : vous jouez le premier, l'IA le second (inversable). */
  a: string;
  b: string;
}

export const LEGEND_DUELS: LegendDuel[] = [
  { id: "yugi-kaiba", series: "duel-monsters", title: "Le rival de toujours", arc: "Royaume des Duellistes · Bataille-Ville", a: "yugi", b: "kaiba" },
  { id: "yugi-pegasus", series: "duel-monsters", title: "La finale du Royaume", arc: "Royaume des Duellistes", a: "yugi", b: "pegasus" },
  { id: "joey-kaiba", series: "duel-monsters", title: "Le chiot contre le dragon", arc: "Bataille-Ville", a: "joey", b: "kaiba" },
  { id: "yugi-joey", series: "duel-monsters", title: "Duel sur les quais", arc: "Bataille-Ville", a: "yugi", b: "joey" },
  { id: "jaden-zane", series: "gx", title: "La remise des diplômes", arc: "Saison 1", a: "jaden", b: "zane" },
  { id: "syrus-zane", series: "gx", title: "Le duel des frères", arc: "Saison 2", a: "syrus", b: "zane" },
  { id: "jaden-jesse", series: "gx", title: "Deux amis face à face", arc: "Saison 3", a: "jaden", b: "jesse" },
];

export const duelistById = (id: string) => SERIES.flatMap((s) => s.duelists).find((d) => d.id === id);
