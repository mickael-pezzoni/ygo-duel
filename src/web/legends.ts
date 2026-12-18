/**
 * Légendes : les duellistes de l'animé et leurs decks, rangés par série.
 * Decks de l'animé : ceux que joue le personnage dans Yu-Gi-Oh! Legacy of the Duelist: Link Evolution (Konami),
 * où chaque deck reprend un duel de la série. Listes exactes (avec le nombre d'exemplaires) d'après Yugipedia,
 * pages « <Personnage> (Legacy of the Duelist) ». Règles actuelles, sans banlist (les decks de l'animé
 * mêlent des cartes de toutes les époques).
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
  /** D'où vient le deck dans l'animé (duel repris, ou thème). */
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
const legendDeck = (id: string, name: string, ace: number, main: number[], extra: number[] = []): DeckInfo => {
  const i = main.indexOf(ace);
  const ordered = i < 0 ? main : [ace, ...main.slice(0, i), ...main.slice(i + 1)];
  return { id: `legende-${id}`, name, main: ordered, extra };
};

const DUEL_MONSTERS: Duelist[] = [
  {
    id: "yugi", name: "Yugi Muto", short: "Yugi", ace: 46986414, rival: "kaiba", source: "Duel contre Bakura, Bataille-Ville",
    blurb: "Le Magicien Sombre et la Magicienne des Ténèbres, épaulés par ses guerriers magnétiques.",
    deck: legendDeck("yugi", "Yugi · Dark Magicians", 46986414, [
      99785935, 39256679, 91152256, 46986414, 46986414, 46986414, 41392891, 11549357, 5818798, 13039848, 74677422,
      90357090, 70781052, 77207191, 65240384, 78193831, 38033121, 38033121, 38033121, 40640057, 10000020, 87910978,
      72892473, 26725158, 79571449, 67227834, 67227834, 83764718, 40703222, 25774450, 13604200, 68005187, 72302403,
      7565547, 49587034, 62279055, 81210420, 44095762, 3819470, 18807108,
    ], []),
  },
  {
    id: "kaiba", name: "Seto Kaiba", short: "Kaiba", ace: 89631139, rival: "yugi", source: "Duel contre Yugi, Royaume des Duellistes",
    blurb: "Trois Dragons Blancs aux Yeux Bleus, et la Fusion vers l'Ultime.",
    deck: legendDeck("kaiba", "Kaiba · The Ultimate Dragon", 89631139, [
      85639257, 5053103, 5053103, 89631139, 89631139, 89631139, 2906250, 76184692, 97590747, 97590747, 24611934,
      24611934, 66602787, 66602787, 66602787, 50005633, 54912977, 79814787, 79814787, 79814787, 13945283, 13945283,
      13945283, 19159413, 19159413, 19159413, 26902560, 26902560, 26902560, 83764718, 24094653, 24094653, 24094653,
      55144522, 79816536, 79816536, 79816536, 57728570, 98299011, 98299011,
    ], [23995346]),
  },
  {
    id: "joey", name: "Joey Wheeler", short: "Joey", ace: 74677422, rival: "kaiba", source: "Ses Fusions classiques",
    blurb: "Le Dragon Noir aux Yeux Rouges, le Magicien du Temps et ses Fusions.",
    deck: legendDeck("joey", "Joey · Classic Fusion", 74677422, [
      88819587, 88819587, 88819587, 34460851, 34460851, 34460851, 14977074, 89272878, 89272878, 89272878, 44287299,
      44287299, 44287299, 10071456, 10071456, 10071456, 74677422, 74677422, 74677422, 70781052, 70781052, 70781052,
      26376390, 71625222, 71625222, 71625222, 26902560, 26902560, 79571449, 24094653, 24094653, 24094653, 52097679,
      60082869, 60082869, 61705417, 61705417, 37390589, 56120475, 4206964,
    ], [11901678, 11901678, 11901678, 45231177, 45231177, 51828629, 51828629, 41462083, 41462083, 41462083]),
  },
  {
    id: "pegasus", name: "Pegasus", short: "Pegasus", ace: 64631466, rival: "yugi", source: "Le Monde Toon",
    blurb: "Le Monde Toon et ses farceurs, le Renoncé et l'Idole aux Mille Yeux.",
    deck: legendDeck("pegasus", "Pegasus · Entering Toon World", 64631466, [
      27125110, 27125110, 27125110, 26376390, 38369349, 95492061, 95492061, 95492061, 79875176, 42386471, 42386471,
      42386471, 15270885, 15270885, 16392422, 65458948, 65458948, 91842653, 91842653, 38247752, 64631466, 64631466,
      64631466, 41426869, 41426869, 41426869, 83764718, 5318639, 24094653, 24094653, 72302403, 89997728, 89997728,
      15259703, 15259703, 15259703, 77538567, 44095762, 38296564, 38296564,
    ], [63519819]),
  },
];

const GX: Duelist[] = [
  {
    id: "jaden", name: "Jaden Yuki", short: "Jaden", ace: 20721928, rival: "zane", source: "Premier duel contre Zane, saison 1",
    blurb: "Les HÉROS Élémentaires, leurs Fusions et le Kuriboh Ailé.",
    deck: legendDeck("jaden", "Jaden · Transcendent Wings", 20721928, [
      21844576, 21844576, 21844576, 58932615, 58932615, 58932615, 84327329, 84327329, 84327329, 20721928, 20721928,
      20721928, 6480253, 6480253, 79979666, 79979666, 57116033, 57116033, 57116033, 98585345, 33550694, 26902560,
      83764718, 24094653, 24094653, 24094653, 55144522, 32807846, 63035430, 63035430, 63035430, 73628505, 95281259,
      25573054, 25573054, 25573054, 21597117, 22020907, 44095762, 44095762,
    ], [35809262, 35809262, 35809262, 61204971, 61204971, 61204971, 52031567, 52031567, 52031567]),
  },
  {
    id: "syrus", name: "Syrus Truesdale", short: "Syrus", ace: 44729197, rival: "zane", source: "Les Véhicroïdes",
    blurb: "Des machines-véhicules qui fusionnent en engins géants.",
    deck: legendDeck("syrus", "Syrus · Vehicle-roid Bond", 44729197, [
      45945685, 45945685, 36378213, 36378213, 36378213, 71218746, 71218746, 71218746, 984114, 984114, 984114,
      24311595, 24311595, 24311595, 98049038, 98049038, 98049038, 44729197, 44729197, 44729197, 99861526, 99861526,
      99861526, 61538782, 61538782, 61538782, 95286165, 95286165, 53046408, 55144522, 37630732, 37630732, 37630732,
      86780027, 23299957, 62279055, 62279055, 97705809, 97705809, 97705809,
    ], [98927491, 98927491, 98927491, 16114248, 16114248, 16114248, 3897065, 3897065, 3897065, 36256625, 36256625, 36256625]),
  },
  {
    id: "zane", name: "Zane Truesdale", short: "Zane", ace: 1546123, rival: "jaden", source: "Les Dragons Cyber",
    blurb: "Les Dragons Cyber, pour des Fusions écrasantes.",
    deck: legendDeck("zane", "Zane · Cyber Dragons", 1546123, [
      70095154, 70095154, 70095154, 23893227, 23893227, 23893227, 59281922, 59281922, 59281922, 5373478, 5373478,
      5373478, 35050257, 35050257, 35050257, 3370104, 3370104, 3370104, 26439287, 26439287, 26439287, 86686671,
      86686671, 86686671, 95286165, 11961740, 11961740, 11961740, 33550694, 33550694, 26902560, 26902560, 83764718,
      5318639, 33782437, 24094653, 24094653, 24094653, 37630732, 37630732,
    ], [1546123, 1546123, 1546123, 74157028, 74157028, 74157028]),
  },
  {
    id: "jesse", name: "Jesse Anderson", short: "Jesse", ace: 79856792, rival: "jaden", source: "Les Bêtes Cristallines",
    blurb: "Les sept Bêtes Cristallines et le Dragon Arc-en-Ciel.",
    deck: legendDeck("jesse", "Jesse · Rainbow Crystals", 79856792, [
      69937550, 69937550, 69937550, 32933942, 32933942, 32933942, 21698716, 21698716, 21698716, 68215963, 68215963,
      68215963, 32710364, 32710364, 32710364, 7093411, 7093411, 7093411, 95600067, 95600067, 95600067, 79856792,
      18964575, 18964575, 34487429, 34487429, 34487429, 72881007, 72881007, 95326659, 95326659, 95326659, 35486099,
      10004783, 53129443, 53129443, 60876124, 47121070, 97970833, 97970833,
    ], []),
  },
];

const FIVE_DS: Duelist[] = [
  {
    id: "yusei", name: "Yusei Fudo", short: "Yusei", ace: 60800381, rival: "jack", source: "Finale de la Fortune Cup contre Jack",
    blurb: "Junk Synchron, Junk Warrior et Stardust Dragon.",
    deck: legendDeck("yusei", "Yusei · Stardust Junk", 60800381, [
      23571046, 23571046, 23571046, 95360850, 28859794, 28859794, 28859794, 9365703, 9365703, 9365703, 92676637,
      92676637, 92676637, 88559132, 60187739, 40348946, 40348946, 40348946, 63977008, 63977008, 63977008, 32807846,
      32807846, 35537860, 96363153, 96363153, 96363153, 42079445, 42079445, 55465441, 30459350, 30459350, 30459350,
      56856951, 56856951, 98427577, 89563150, 89563150, 16674846, 94634433,
    ], [60800381, 60800381, 60800381, 44508094, 44508094, 44508094]),
  },
  {
    id: "jack", name: "Jack Atlas", short: "Jack", ace: 70902743, rival: "yusei", source: "Son dragon rouge",
    blurb: "Ses Résonateurs et son dragon rouge : la puissance avant tout.",
    deck: legendDeck("jack", "Jack · Red Dragon Majesty", 70902743, [
      14430063, 19665973, 1434352, 8487449, 8487449, 8487449, 94664694, 94664694, 94664694, 82670878, 55063681,
      40225398, 40225398, 54343893, 54343893, 54343893, 77087109, 77087109, 77087109, 97021916, 97021916, 97021916,
      21159309, 21159309, 21159309, 53129443, 53129443, 58441120, 58441120, 58441120, 5318639, 2295440, 23008320,
      97077563, 97077563, 97077563, 24673894, 66518841, 97151365, 24545464,
    ], [67030233, 67030233, 67030233, 70902743, 70902743, 70902743]),
  },
];

const ZEXAL: Duelist[] = [
  {
    id: "yuma", name: "Yuma Tsukumo", short: "Yuma", ace: 84013237, rival: "kite", source: "Duel contre Nistro",
    blurb: "Les Gagaga, et Numéro 39 : Utopie jusqu'à ses formes les plus fortes.",
    deck: legendDeck("yuma", "Yuma · Utopian Champion", 84013237, [
      9583383, 9583383, 9583383, 94203886, 94203886, 94203886, 44250812, 12423762, 12423762, 12423762, 3606728,
      3606728, 3606728, 26082117, 26082117, 26082117, 25259669, 25259669, 25259669, 62476815, 62476815, 62476815,
      46961802, 46961802, 17494901, 17494901, 17494901, 917796, 5318639, 48333324, 48333324, 48333324, 32807846,
      32807846, 8339504, 8339504, 8339504, 94192409, 80036543, 49204190,
    ], [12533811, 12014404, 60645181, 60645181, 19333131, 69610924, 32003338, 84013237, 84013237, 84013237, 56840427, 56840427, 87911394, 87911394, 60992364]),
  },
  {
    id: "kite", name: "Kite Tenjo", short: "Kite", ace: 93717133, rival: "yuma", source: "Les monstres Photon",
    blurb: "Les monstres Photon et Galaxie, au service de son grand dragon.",
    deck: legendDeck("kite", "Kite · Photon Galaxies", 93717133, [
      35950025, 35950025, 35950025, 24658418, 24658418, 98555327, 98555327, 98555327, 93717133, 93717133, 93717133,
      13492423, 13492423, 13492423, 1362589, 1362589, 1362589, 65367484, 65367484, 65367484, 34838437, 34838437,
      34838437, 81439173, 60222582, 60222582, 60222582, 97617181, 97617181, 97617181, 17418744, 17418744, 17418744,
      72302403, 97077563, 97077563, 97077563, 57115864, 57115864, 44095762,
    ], [39272762]),
  },
];

const ARC_V: Duelist[] = [
  {
    id: "yuya", name: "Yuya Sakaki", short: "Yuya", ace: 16178681, rival: "declan", source: "Duel contre Crow",
    blurb: "Les Performapal et ses dragons Odd-Eyes, en Invocation Pendule.",
    deck: legendDeck("yuya", "Yuya · Odd-Eyes Rebellion", 16178681, [
      37745740, 37745740, 88358139, 88358139, 88358139, 15978426, 15978426, 15978426, 42562690, 42562690, 42562690,
      79967395, 79967395, 79967395, 16178681, 16178681, 16178681, 26270847, 40318957, 40318957, 40318957, 71692913,
      71692913, 71692913, 17086528, 17086528, 17086528, 83764718, 53208660, 53208660, 53208660, 46066477, 46066477,
      71705144, 27813661, 27813661, 27813661, 43898403, 5672432, 26708437,
    ], [16195942, 16195942, 16195942, 45627618, 45627618, 45627618]),
  },
  {
    id: "declan", name: "Declan Akaba", short: "Declan", ace: 47198668, rival: "yuya", source: "Les Rois D/D/D",
    blurb: "Les D/D/D et leurs Contrats Sombres, jusqu'aux Rois Armageddon.",
    deck: legendDeck("declan", "Declan · D/D/D Super Doom King", 47198668, [
      19808608, 19808608, 19808608, 72291412, 72291412, 45206713, 45206713, 59123937, 59123937, 59123937, 33334269,
      33334269, 33334269, 48210156, 48210156, 48210156, 46796664, 19302550, 19302550, 19302550, 47198668, 47198668,
      47198668, 46372010, 46372010, 46372010, 73360025, 73360025, 73360025, 53129443, 43898403, 43898403, 29401950,
      94192409, 811734, 811734, 811734, 72648577, 9765723, 9765723,
    ], [8463720, 8463720, 72402069, 72402069, 18897163, 18897163]),
  },
];

const VRAINS: Duelist[] = [
  {
    id: "yusaku", name: "Yusaku Fujiki", short: "Playmaker", ace: 1861629, rival: "soulburner", source: "Les Cyberses",
    blurb: "Les Cyberses de Playmaker, Decode Talker et Firewall Dragon.",
    deck: legendDeck("yusaku", "Playmaker · Firewall in Cyberse", 1861629, [
      36211150, 36211150, 36211150, 63528891, 63528891, 63528891, 8567955, 8567955, 8567955, 36033786, 36033786,
      36033786, 18789533, 62706865, 62706865, 62706865, 35595518, 35595518, 9190563, 9190563, 9190563, 62306203,
      9523599, 9523599, 57160136, 57160136, 61583217, 61583217, 61583217, 83764718, 91665064, 73628505, 97077563,
      97077563, 97077563, 27664101, 27664101, 70238111, 70238111, 70238111,
    ], [1861629, 1861629, 1861629, 6622715, 6622715, 6622715, 5043010, 5043010, 5043010, 34472920, 34472920, 67231737, 67231737, 98978921, 98978921]),
  },
  {
    id: "soulburner", name: "Takeru Homura", short: "Soulburner", ace: 41463181, rival: "yusaku", source: "Les Salamangreat",
    blurb: "Les Salamangreat, des bêtes de feu qui renaissent de leurs Liens.",
    deck: legendDeck("soulburner", "Soulburner · Salamangreat Blaze", 41463181, [
      63528891, 63528891, 63528891, 74010769, 74010769, 1409474, 1409474, 20618081, 20618081, 20618081, 26889158,
      26889158, 26889158, 56003780, 56003780, 56003780, 67225377, 67225377, 67225377, 52277807, 52277807, 52277807,
      57160136, 57160136, 57160136, 83764718, 69279219, 69279219, 66947913, 52155219, 52155219, 52155219, 88540324,
      88540324, 1295111, 1295111, 78474168, 97077563, 97077563, 97077563,
    ], [87327776, 87327776, 87327776, 14812471, 14812471, 14812471, 41463181, 41463181, 41463181, 87871125, 87871125, 87871125]),
  },
];
/** Decks joués dans un duel culte précis (quand le jeu en a un pour ce duel). */
const DUEL_DECKS: Record<string, DeckInfo> = {
  "yugi-bc": legendDeck("yugi-bc", "Yugi · The Sky Dragon", 46986414, [
      99785935, 39256679, 46986414, 11549357, 5818798, 90876561, 25652259, 25652259, 25652259, 74677422, 70781052,
      65240384, 78193831, 64788463, 64788463, 64788463, 40640057, 10000020, 10000020, 10000020, 87910978, 72892473,
      4031928, 95286165, 87880531, 24096228, 5556668, 67227834, 83764718, 24094653, 55144522, 32807846, 54447022,
      79816536, 72302403, 72302403, 49587034, 81210420, 44095762, 18807108,
    ], [11901678, 98502113]),
  "kaiba-bc": legendDeck("kaiba-bc", "Kaiba · The Tormentor", 89631139, [
      89631139, 89631139, 89631139, 14898066, 62651957, 62651957, 62651957, 39507162, 39507162, 52824910, 17444133,
      17444133, 17444133, 17985575, 17985575, 17985575, 10000000, 10000000, 10000000, 65622692, 65622692, 65622692,
      64500000, 64500000, 64500000, 23265313, 98045062, 83764718, 24094653, 55144522, 42534368, 68005187, 68005187,
      68005187, 79816536, 43973174, 43973174, 86871614, 52503575, 36261276,
    ], [23995346, 91998119, 91998119, 91998119]),
  "yugi-dk": legendDeck("yugi-dk", "Yugi · Magician of Chaos", 46986414, [
      32452818, 91152256, 28279543, 46986414, 41392891, 6368038, 13039848, 53829412, 69669405, 40374923, 15025844,
      90357090, 70781052, 80813021, 87796900, 95727991, 40640057, 30208479, 30208479, 30208479, 46052429, 46052429,
      76792184, 87910978, 79571449, 79571449, 64047146, 83764718, 40703222, 25774450, 24094653, 93260132, 93260132,
      93260132, 72302403, 23924608, 23924608, 81210420, 44095762, 18807108,
    ], [66889139]),
  "jaden-grad": legendDeck("jaden-grad", "Jaden · Future HERO", 20721928, [
      21844576, 21844576, 21844576, 58932615, 58932615, 58932615, 84327329, 84327329, 84327329, 20721928, 20721928,
      20721928, 59793705, 59793705, 79979666, 86188410, 86188410, 86188410, 29612557, 95286165, 53046408, 18511384,
      77565204, 79571449, 45906428, 45906428, 45906428, 24094653, 24094653, 55144522, 32807846, 95281259, 42233477,
      42233477, 42233477, 43250041, 61411502, 89719143, 22020907, 44095762,
    ], [29343734, 35809262, 35809262, 52031567, 52031567, 47737087, 47737087, 25366484, 83121692, 83121692, 61204971, 61204971, 10526791, 10526791]),
  "zane-dark": legendDeck("zane-dark", "Zane · Cyberdark Impact", 1546123, [
      96005454, 96005454, 96005454, 77625948, 77625948, 77625948, 41230939, 41230939, 41230939, 3019642, 3019642,
      3019642, 51925772, 51925772, 51925772, 20586572, 20586572, 20586572, 29618570, 47754278, 47754278, 39191307,
      39191307, 39191307, 43586926, 43586926, 43586926, 80033124, 80033124, 80033124, 95286165, 79571449, 79571449,
      79571449, 67169062, 55144522, 37630732, 37630732, 73026394, 73026394,
    ], [1546123, 1546123, 1546123, 74157028, 74157028, 74157028, 40418351, 40418351, 40418351, 99267150, 99267150, 99267150]),
  "jaden-neos": legendDeck("jaden-neos", "Jaden · HERO Air Neos", 20721928, [
      89943723, 89943723, 89943723, 17363041, 42682609, 42682609, 16241441, 16241441, 42239546, 43751755, 29246354,
      54959865, 54959865, 17955766, 17955766, 43237273, 89621922, 89621922, 89621922, 17732278, 80344569, 80368942,
      82639107, 53129443, 53129443, 213326, 213326, 213326, 78387742, 78387742, 79571449, 42015635, 42015635,
      42015635, 63703130, 63703130, 73628505, 73628505, 97077563, 97077563,
    ], [11502550, 11502550, 55171412, 55171412, 28677304, 28677304, 81566151, 81566151, 85507811, 85507811, 48996569, 48996569]),
  "yuya-ep12": legendDeck("yuya-ep12", "Yuya · Peformapal Boost", 16178681, [
      96606246, 41440148, 15452043, 15452043, 15452043, 79967395, 79967395, 79967395, 16178681, 16178681, 16178681,
      44481227, 44481227, 44481227, 17857780, 17857780, 17857780, 33823832, 33823832, 33823832, 69211541, 69211541,
      69211541, 94415058, 94415058, 94415058, 20409757, 20409757, 20409757, 73178098, 18027138, 18027138, 18027138,
      27813661, 27813661, 27813661, 22765132, 22765132, 22765132, 36415522,
    ], []),
  "declan-ep12": legendDeck("declan-ep12", "Declan · DDDanger", 47198668, [
      19808608, 19808608, 19808608, 72291412, 72291412, 72291412, 45206713, 45206713, 45206713, 59546797, 59546797,
      74605254, 74605254, 74605254, 11609969, 11609969, 11609969, 74069667, 74069667, 74069667, 92536468, 92536468,
      92536468, 48976825, 46372010, 46372010, 46372010, 73360025, 73360025, 73360025, 46259438, 46259438, 46259438,
      72648577, 72648577, 72648577, 37209439, 9765723, 9765723, 9765723,
    ], [82956492, 82956492, 82956492, 3758046, 3758046, 3758046]),
};

export const SERIES: Series[] = [
  { id: "duel-monsters", name: "Duel Monsters", year: 1998, color: "#d9ad55", ace: 46986414,
    blurb: "Yugi, Kaiba, Joey et Pegasus. Là où tout a commencé.", duelists: DUEL_MONSTERS },
  { id: "gx", name: "GX", year: 2004, color: "#e0483c", ace: 89943723, blurb: "Jaden, Syrus, Zane et Jesse, à l'Académie des Duels.", duelists: GX },
  { id: "5ds", name: "5D's", year: 2008, color: "#e8743a", ace: 44508094, blurb: "Yusei et Jack, les rois du Turbo Duel.", duelists: FIVE_DS },
  { id: "zexal", name: "ZEXAL", year: 2011, color: "#4cc3ff", ace: 84013237, blurb: "Yuma et Kite, à la chasse aux Numéros.", duelists: ZEXAL },
  { id: "arc-v", name: "ARC-V", year: 2014, color: "#3ed6a0", ace: 16178681, blurb: "Yuya et Declan, et l'Invocation Pendule.", duelists: ARC_V },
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
  /** Deck joué dans ce duel précis (clé de DUEL_DECKS), à la place du deck habituel du duelliste. */
  deckA?: string;
  deckB?: string;
}

export const LEGEND_DUELS: LegendDuel[] = [
  { id: "yugi-kaiba", series: "duel-monsters", title: "Le rival de toujours", arc: "Bataille-Ville · le duel des Dieux", a: "yugi", b: "kaiba", deckA: "yugi-bc", deckB: "kaiba-bc" },
  { id: "yugi-pegasus", series: "duel-monsters", title: "La finale du Royaume", arc: "Royaume des Duellistes", a: "yugi", b: "pegasus", deckA: "yugi-dk" },
  { id: "joey-kaiba", series: "duel-monsters", title: "Le chiot contre le dragon", arc: "Bataille-Ville", a: "joey", b: "kaiba" },
  { id: "yugi-joey", series: "duel-monsters", title: "Duel sur les quais", arc: "Bataille-Ville", a: "yugi", b: "joey" },
  { id: "jaden-zane", series: "gx", title: "La remise des diplômes", arc: "Saison 1", a: "jaden", b: "zane", deckA: "jaden-grad" },
  { id: "syrus-zane", series: "gx", title: "Le duel des frères", arc: "Saison 2", a: "syrus", b: "zane", deckB: "zane-dark" },
  { id: "jaden-jesse", series: "gx", title: "Deux amis face à face", arc: "Saison 3", a: "jaden", b: "jesse", deckA: "jaden-neos" },
  { id: "yusei-jack", series: "5ds", title: "La finale de la Fortune Cup", arc: "Fortune Cup", a: "yusei", b: "jack" },
  { id: "yuma-kite", series: "zexal", title: "Le chasseur de Numéros", arc: "Saison 1", a: "yuma", b: "kite" },
  { id: "yuya-declan", series: "arc-v", title: "Sous le chapiteau", arc: "Épisode 12", a: "yuya", b: "declan", deckA: "yuya-ep12", deckB: "declan-ep12" },
];

export const duelistById = (id: string) => SERIES.flatMap((s) => s.duelists).find((d) => d.id === id);

/** Deck joué par un duelliste dans un duel culte : celui du duel s'il y en a un, sinon son deck habituel. */
export const duelDeck = (duel: LegendDuel, side: "a" | "b"): DeckInfo => {
  const key = side === "a" ? duel.deckA : duel.deckB;
  return (key && DUEL_DECKS[key]) || duelistById(duel[side])!.deck;
};
