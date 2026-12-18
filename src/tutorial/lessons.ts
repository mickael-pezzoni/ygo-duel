/**
 * Leçons du tutoriel : chacune est un petit duel préparé (mains, terrain et decks fixés, adversaire
 * passif) et une suite d'étapes. Une étape « action » attend un coup précis du joueur (les autres
 * sont bloqués) ; une étape sans action est une explication, avec un bouton pour continuer.
 *
 * Partagé par le Web Worker (mise en place du duel) et l'interface (bulles d'aide).
 */
import { OcgLocation, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { CardPlacement } from "../engine/DuelEngine.ts";
import type { TutorialScript } from "../players/TutorialPlayer.ts";

/** Coup attendu du joueur. Les cartes sont désignées par leur code. */
export type Expect =
  | { summon: number }
  | { set: number }
  /** Invocation Spéciale proposée par le jeu (Synchro, Xyz, Pendule, Lien) : le code du monstre invoqué ou de la carte qui la permet. */
  | { special: number }
  | { activate: number }
  | { attack: number }
  /** Choisir cette carte (cible, attaque, Sacrifice, matériel…). */
  | { pick: number }
  /** Choisir ensemble ces cartes (Sacrifices d'un Rituel : somme des Niveaux). */
  | { picks: number[] }
  /** Changer la position d'un monstre (ou le retourner s'il est face verso : Invocation Flip). */
  | { position: number }
  /** Ne pas répondre (« Laisser passer », clic droit). */
  | { pass: true }
  | { phase: "bp" | "m2" | "ep" };

export interface LessonStep {
  title: string;
  /** Texte de la bulle : **gras** permis. */
  text: string;
  expect?: Expect;
  /** Élément à montrer pour une explication : les deux terrains, la barre des phases, les LP. */
  focus?: "field" | "phases" | "lp";
  /** Duel guidé : cette étape ouvre un nouveau chapitre (son nom, sur la carte des chapitres). */
  chapter?: string;
}

/**
 * Une carte sur le terrain au début : code seul (face recto en Attaque pour un monstre, posée pour une Magie/Piège),
 * ou avec sa position (OcgPosition) et sa zone (0 à 4, de gauche à droite).
 */
export type Placed = number | { code: number; position?: number; zone?: number };

export interface LessonSide {
  /** Deck, de la carte du DESSUS (piochée en premier) à celle du dessous. */
  deck: number[];
  extra?: number[];
  hand?: number[];
  /** Zones Monstre (de gauche à droite, à partir de la 2e zone). */
  monsters?: Placed[];
  /** Zones Magie/Piège. */
  spells?: Placed[];
  grave?: number[];
}

export interface Lesson {
  id: string;
  /** guide : le duel guidé (un seul duel complet, découpé en chapitres). */
  group: "bases" | "types" | "guide";
  title: string;
  /** Sous-titre dans la liste. */
  summary: string;
  /** Carte qui illustre la leçon. */
  cover: number;
  /** Couleur du type de carte (groupe « types »). */
  color?: string;
  /** Mini-leçon d'un type de carte (id de la tuile du type, ex. « magie ») ; short : son nom sur la tuile. */
  family?: string;
  short?: string;
  /** Leçon pas encore écrite : affichée « Bientôt ». */
  soon?: true;
  setup?: {
    /** true : le joueur commence (pas d'attaque au premier tour). */
    goFirst: boolean;
    lp?: [me: number, opp: number];
    me: LessonSide;
    opp: LessonSide;
    /** Comportement de l'adversaire. */
    opponent?: TutorialScript;
  };
  steps?: LessonStep[];
  /** Graine fixe de la partie (duel guidé : on peut y entrer à une étape en rejouant des coups enregistrés). */
  seed?: number;
  /** La leçon est réussie en gagnant le duel (sinon : à la fin des étapes). */
  goal?: "win";
}

const C = {
  celtic: 91152256, // Gardien Celte, niv. 4, 1400 ATK
  ox: 5053103, // Bœuf de Combat, niv. 4, 1700 ATK
  skull: 70781052, // Crâne Invoqué, niv. 6, 2500 ATK
  blueEyes: 89631139, // Dragon Blanc aux Yeux Bleus, niv. 8
  elf: 15025844, // Elfe Mystique, niv. 4, 800 / 2000
  manEater: 54652250, // Insecte Mangeur d'Hommes (Flip)
  darkHole: 53129443, // Trou Noir
  pot: 55144522, // Pot de Cupidité
  mirror: 44095762, // Force de Miroir
  cylinder: 62279055, // Cylindre Magique
  sangan: 26202165,
  axe: 40619825, // Hache du Désespoir (Équipement, +1000 ATK)
  gaia: 6368038, // Gaïa le Chevalier Implacable, niv. 7
  darkMagician: 46986414,
  hinotama: 46130346, // 500 dommages
  trapHole: 4206964, // Trappe
  solemn: 41420027, // Jugement Solennel
  bookOfMoon: 14087893, // Le Livre de la Lune (Magie Rapide)
  banner: 10012614, // Bannière du Courage (Magie Continue)
  sogen: 86318356, // Sogen (Magie de Terrain)
  laJinn: 97590747, // La Jinn, 1800 ATK
  call: 97077563, // Appel de l'Être Hanté (Piège Continu)
  jammer: 77414722, // Brouilleur Magique (Contre-Piège)
  breaker: 71413901, // Fracas, le Guerrier Magique
  veiler: 97268402, // Illusionniste d'Effet
  ritualSpell: 55761792, // Rituel du Lustre Noir
  poly: 24094653, // Polymérisation
  curse: 28279543, // Malédiction du Dragon, niv. 5
  gaiaDragon: 66889139, // Gaïa le Dragon Champion (Fusion)
  ritual: 5405694, // Soldat du Lustre Noir
  fusion: 23995346, // Dragon Ultime aux Yeux Bleus
  stardust: 44508094,
  utopia: 84013237,
  oddEyes: 16178681,
  decode: 1861629,
  tuneWarrior: 74093656,
  garoozis: 14977074,
  stargazer: 94415058,
  timegazer: 20409757,
  linkSpider: 98978921,
  samurai: 40509732, // Destructeur Samouraï, Synchro niv. 7, 2600 ATK
} as const;

/** Cartes de remplissage du Deck (pour ne pas le vider pendant la leçon). */
const FILLER = [C.elf, C.celtic, C.elf, C.celtic, C.elf, C.celtic];

export const LESSONS: Lesson[] = [
  {
    id: "plateau",
    group: "bases",
    title: "Le plateau, les phases et l'attaque",
    summary: "Le déroulement d'un tour : piocher, Invoquer un monstre, attaquer. Le but : faire tomber les Life Points adverses de 8000 à 0.",
    cover: C.celtic,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 300],
      me: { deck: [C.ox, ...FILLER], hand: [C.blueEyes, C.elf] },
      opp: { deck: FILLER, monsters: [C.celtic] },
    },
    steps: [
      {
        title: "Les deux terrains",
        text: "En bas, **votre terrain** : vos monstres sur la première rangée, vos Magies et Pièges juste derrière. En haut, celui de l'**adversaire**, en miroir : il a déjà un monstre.",
        focus: "field",
      },
      {
        title: "Les Points de Vie",
        text: "Chaque joueur a des **Points de Vie (LP)** : les vôtres en bas, ceux de l'adversaire en haut. Le premier à 0 perd. L'adversaire n'a plus que **300 LP** : gagnons ce duel !",
        focus: "lp",
      },
      {
        title: "Les phases du tour",
        text: "Chaque tour suit les mêmes phases : **Draw** (piocher 1 carte), **Standby**, **Main 1** (jouer ses cartes), **Battle** (attaquer), **Main 2**, puis **Fin**. Vous venez de piocher **Bœuf de Combat** et vous êtes en Main Phase 1.",
        focus: "phases",
      },
      {
        title: "Invoquez votre premier monstre",
        text: "**Bœuf de Combat** est de niveau 4 : il s'Invoque sans rien sacrifier (une Invocation Normale par tour). Cliquez sur la carte puis **Invoquer**, ou glissez-la sur le terrain.",
        expect: { summon: C.ox },
      },
      {
        title: "En route pour la bataille",
        text: "Votre monstre est en Position d'Attaque. Passez en **Battle Phase** en cliquant sur **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez !",
        text: "Cliquez sur **Bœuf de Combat**, puis **Attaquer**.",
        expect: { attack: C.ox },
      },
      {
        title: "Choisissez la cible",
        text: "Visez **Gardien Celte** : 1700 ATK contre 1400 ATK. Le plus faible est détruit et son joueur perd la différence, ici **300 LP**.",
        expect: { pick: C.celtic },
      },
    ],
  },
  {
    id: "magies-pieges",
    group: "bases",
    title: "Magies et Pièges",
    summary: "Les deux autres sortes de cartes. Une Magie s'utilise pendant votre tour ; un Piège se pose face cachée et surprend l'adversaire pendant le sien.",
    cover: C.mirror,
    setup: {
      goFirst: true,
      me: { deck: FILLER, hand: [C.hinotama, C.mirror], spells: [C.trapHole] },
      opp: { deck: FILLER, hand: [C.celtic], monsters: [C.skull, C.gaia] },
      opponent: { summon: [C.celtic], attack: true },
    },
    steps: [
      {
        title: "Activer une Magie",
        text: "Les cartes au cadre **vert** sont des **Magies** : elles s'activent pendant votre Main Phase. **Hinotama** inflige 500 points de dommages à l'adversaire : activez-la.",
        expect: { activate: C.hinotama },
      },
      {
        title: "Poser un Piège",
        text: "Les cartes au cadre **rose** sont des **Pièges**. On les pose face verso, et ils ne s'activent qu'à partir du tour suivant, souvent pendant celui de l'adversaire. Posez **Force de Miroir**.",
        expect: { set: C.mirror },
      },
      {
        title: "Finissez votre tour",
        text: "L'adversaire ne voit pas ce que vous avez posé. Passez en **End Phase** (**EP**) pour lui laisser la main.",
        expect: { phase: "ep" },
      },
      {
        title: "Répondre… ou pas",
        text: "L'adversaire Invoque un monstre, et le jeu vous propose d'activer **Trappe**. Ce petit monstre n'en vaut pas la peine : cliquez **Laisser passer** (ou faites un **clic droit**).",
        expect: { pass: true },
      },
      {
        title: "Le piège se referme",
        text: "Là, il attaque ! C'est le bon moment : activez **Force de Miroir**, elle détruit tous ses monstres en Position d'Attaque.",
        expect: { activate: C.mirror },
      },
      {
        title: "Terrain nettoyé",
        text: "Tous ses monstres sont détruits et vous n'avez rien perdu. Un Piège bien placé, au bon moment, peut renverser une attaque.",
        focus: "field",
      },
    ],
  },
  {
    id: "sacrifice",
    group: "bases",
    title: "Invocation Sacrifice",
    summary: "Les monstres les plus forts (Niveau 5 et plus) demandent de sacrifier un ou deux de vos monstres pour venir sur le Terrain.",
    cover: C.skull,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 1000],
      me: { deck: FILLER, hand: [C.skull], monsters: [C.elf, C.ox] },
      opp: { deck: FILLER, monsters: [C.celtic] },
    },
    steps: [
      {
        title: "Un monstre de niveau 6",
        text: "Jusqu'au niveau 4, un monstre s'Invoque gratuitement. **Crâne Invoqué** est de niveau 6 : il faut **Sacrifier** 1 de vos monstres (2 à partir du niveau 7). Invoquez-le.",
        expect: { summon: C.skull },
      },
      {
        title: "Choisissez le Sacrifice",
        text: "Sacrifiez **Elfe Mystique**, votre monstre le plus faible en attaque. Il part au Cimetière.",
        expect: { pick: C.elf },
      },
      {
        title: "En route pour la bataille",
        text: "Passez en **Battle Phase** (**BP**).",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez avec le Crâne",
        text: "Cliquez sur **Crâne Invoqué**, puis **Attaquer**.",
        expect: { attack: C.skull },
      },
      {
        title: "Visez le Gardien",
        text: "2500 ATK contre 1400 : l'adversaire perd **1100 LP**, il ne lui en reste que 1000.",
        expect: { pick: C.celtic },
      },
    ],
  },
  {
    id: "positions",
    group: "bases",
    title: "Positions et face verso",
    summary: "Un monstre attaque ou défend. En Défense, il protège vos Life Points ; posé face cachée, il cache qui il est et peut piéger l'attaquant.",
    cover: C.manEater,
    setup: {
      goFirst: true,
      me: { deck: FILLER, hand: [C.manEater], monsters: [C.ox, { code: C.elf, position: OcgPosition.FACEUP_DEFENSE }] },
      opp: { deck: FILLER, monsters: [C.gaia] },
    },
    steps: [
      {
        title: "Attaque ou Défense",
        text: "Un monstre **debout** est en Attaque : il peut attaquer. **Couché**, il est en Défense : s'il est attaqué, vous ne perdez pas de LP. Bœuf de Combat attaque, Elfe Mystique défend.",
        focus: "field",
      },
      {
        title: "Poser un monstre",
        text: "Au lieu de l'Invoquer, vous pouvez **Poser** un monstre : face verso, en Défense. L'adversaire ne sait pas ce que c'est. Posez **Insecte Mangeur d'Hommes**.",
        expect: { set: C.manEater },
      },
      {
        title: "Finissez votre tour",
        text: "Passez en **End Phase** (**EP**).",
        expect: { phase: "ep" },
      },
      {
        title: "Retournez-le",
        text: "C'est à nouveau votre tour. Retourner un monstre posé, c'est l'**Invocation Flip** : son effet **FLIP** s'applique. Cliquez sur votre carte face verso, puis **Changer de position**.",
        expect: { position: C.manEater },
      },
      {
        title: "Effet Flip",
        text: "**Insecte Mangeur d'Hommes** détruit 1 monstre : choisissez **Gaïa le Chevalier Implacable**.",
        expect: { pick: C.gaia },
      },
      {
        title: "Changer de position",
        text: "Une fois par tour, vous pouvez changer la position d'un monstre que vous n'avez pas Invoqué ce tour. Passez **Elfe Mystique** en Attaque.",
        expect: { position: C.elf },
      },
    ],
  },
  {
    id: "chaines",
    group: "bases",
    title: "Les chaînes",
    summary: "Quand les joueurs se répondent, les cartes s'empilent et la dernière jouée s'applique en premier. C'est comme ça qu'on contre une carte.",
    cover: C.solemn,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 3000],
      // Le Piège sur le côté : la bulle qui le montre ne cache pas le Dragon.
      me: { deck: FILLER, monsters: [C.blueEyes], spells: [{ code: C.solemn, zone: 4 }] },
      opp: { deck: FILLER, hand: [C.darkHole] },
      opponent: { activate: [C.darkHole] },
    },
    steps: [
      {
        title: "Une carte s'active",
        text: "L'adversaire active **Trou Noir** : il va détruire votre Dragon. C'est le **maillon 1** d'une **chaîne**. Avant qu'il s'applique, vous pouvez répondre : activez **Jugement Solennel**, il devient le **maillon 2**.",
        expect: { activate: C.solemn },
      },
      {
        title: "La chaîne se résout à l'envers",
        text: "Les maillons se résolvent du **dernier au premier** : votre Jugement Solennel d'abord, qui annule Trou Noir. Quand Trou Noir arrive, il n'a plus d'effet. Votre Dragon est toujours là !",
        focus: "field",
      },
      {
        title: "Contre-attaque",
        text: "Passez en **Battle Phase** (**BP**).",
        expect: { phase: "bp" },
      },
      {
        title: "Attaque directe",
        text: "L'adversaire n'a plus de monstre : attaquez directement avec le **Dragon Blanc aux Yeux Bleus** (3000 ATK).",
        expect: { attack: C.blueEyes },
      },
    ],
  },
  {
    id: "magie",
    group: "types",
    title: "Magie",
    summary: "Des cartes d'action jouées pendant votre tour : détruire, piocher, renforcer un monstre… Cinq styles, d'un effet unique à un effet qui reste en jeu.",
    cover: C.pot,
    color: "#1d9e75",
  },
  {
    id: "magie-normale",
    group: "types",
    family: "magie",
    short: "Normale",
    title: "Magie Normale",
    summary: "Un effet immédiat, puis au Cimetière",
    cover: C.darkHole,
    setup: {
      goFirst: true,
      me: { deck: [C.ox, C.hinotama, ...FILLER], hand: [C.pot, C.darkHole] },
      opp: { deck: FILLER, monsters: [C.skull, C.gaia] },
    },
    steps: [
      {
        title: "Activer une Magie Normale",
        text: "Une **Magie Normale** s'active pendant votre Main Phase, applique son effet, puis part au **Cimetière**. Activez **Pot de Cupidité** : vous piochez 2 cartes.",
        expect: { activate: C.pot },
      },
      {
        title: "Faites le ménage",
        text: "L'adversaire a deux gros monstres. **Trou Noir** détruit TOUS les monstres du Terrain : activez-le.",
        expect: { activate: C.darkHole },
      },
    ],
  },
  {
    id: "magie-equipement",
    group: "types",
    family: "magie",
    short: "Équipement",
    title: "Magie d'Équipement",
    summary: "Attachée à un monstre, elle le renforce",
    cover: C.axe,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 400],
      me: { deck: FILLER, hand: [C.axe], monsters: [C.ox] },
      opp: { deck: FILLER, monsters: [C.gaia] },
    },
    steps: [
      {
        title: "Équipez votre monstre",
        text: "Une **Magie d'Équipement** reste sur le Terrain, attachée à un monstre. **Hache du Désespoir** donne **+1000 ATK** : activez-la.",
        expect: { activate: C.axe },
      },
      {
        title: "Choisissez qui l'équipe",
        text: "Équipez **Bœuf de Combat** : il passe de 1700 à **2700 ATK**.",
        expect: { pick: C.ox },
      },
      {
        title: "En route pour la bataille",
        text: "Passez en **Battle Phase** (**BP**).",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez",
        text: "Cliquez sur **Bœuf de Combat**, puis **Attaquer**.",
        expect: { attack: C.ox },
      },
      {
        title: "Visez Gaïa",
        text: "2700 contre 2300 ATK : sans la Hache, votre Bœuf aurait perdu.",
        expect: { pick: C.gaia },
      },
    ],
  },
  {
    id: "magie-rapide",
    group: "types",
    family: "magie",
    short: "Rapide",
    title: "Magie Rapide",
    summary: "Jouable aussi pendant le tour adverse",
    cover: C.bookOfMoon,
    setup: {
      goFirst: true,
      me: { deck: FILLER, hand: [C.bookOfMoon], monsters: [C.elf] },
      opp: { deck: FILLER, monsters: [C.skull] },
      opponent: { attack: true },
    },
    steps: [
      {
        title: "Posez-la",
        text: "Une **Magie Rapide** peut s'activer depuis la main pendant votre tour, mais aussi pendant le tour adverse si elle est **posée** (pas le tour où vous la posez). Posez **Le Livre de la Lune**.",
        expect: { set: C.bookOfMoon },
      },
      {
        title: "Finissez votre tour",
        text: "Passez en **End Phase** (**EP**).",
        expect: { phase: "ep" },
      },
      {
        title: "Au tour de l'adversaire",
        text: "Son **Crâne Invoqué** s'apprête à attaquer. Activez **Le Livre de la Lune** sans attendre.",
        expect: { activate: C.bookOfMoon },
      },
      {
        title: "Ciblez le Crâne",
        text: "Il est retourné face verso en Défense : il ne peut plus attaquer.",
        expect: { pick: C.skull },
      },
      {
        title: "Attaque évitée",
        text: "Le Crâne est resté retourné : votre Elfe est sauve. Les Magies Rapides servent surtout à **surprendre** l'adversaire pendant son tour.",
        focus: "field",
      },
    ],
  },
  {
    id: "magie-continue",
    group: "types",
    family: "magie",
    short: "Continue",
    title: "Magie Continue",
    summary: "Elle reste sur le Terrain, son effet dure",
    cover: C.banner,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 100],
      me: { deck: FILLER, hand: [C.banner], monsters: [C.ox] },
      opp: { deck: FILLER, monsters: [C.laJinn] },
    },
    steps: [
      {
        title: "Une Magie qui reste",
        text: "Une **Magie Continue** reste sur le Terrain après son activation : son effet dure tant qu'elle est là. Activez **Bannière du Courage**.",
        expect: { activate: C.banner },
      },
      {
        title: "En route pour la bataille",
        text: "La Bannière donne **+200 ATK** à vos monstres pendant votre Battle Phase. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez",
        text: "Bœuf de Combat a maintenant **1900 ATK**. Cliquez dessus, puis **Attaquer**.",
        expect: { attack: C.ox },
      },
      {
        title: "Visez La Jinn",
        text: "1900 contre 1800 : grâce à la Bannière, c'est gagné.",
        expect: { pick: C.laJinn },
      },
    ],
  },
  {
    id: "magie-terrain",
    group: "types",
    family: "magie",
    short: "Terrain",
    title: "Magie de Terrain",
    summary: "Sa propre zone, elle touche les deux joueurs",
    cover: C.sogen,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 300],
      me: { deck: FILLER, hand: [C.sogen], monsters: [C.ox] },
      opp: { deck: FILLER, monsters: [C.celtic] },
    },
    steps: [
      {
        title: "Activer un Terrain",
        text: "Une **Magie de Terrain** se pose dans sa propre zone, à gauche, et change tout le Terrain. **Sogen** donne +200 ATK aux Guerriers et Bêtes-Guerriers. Activez-la.",
        expect: { activate: C.sogen },
      },
      {
        title: "Pour les deux joueurs",
        text: "Attention : elle touche **tous** les monstres concernés, les vôtres comme ceux de l'adversaire. Votre Bœuf passe à 1900, son Gardien Celte à 1600. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez",
        text: "Cliquez sur **Bœuf de Combat**, puis **Attaquer**.",
        expect: { attack: C.ox },
      },
      {
        title: "Visez le Gardien",
        text: "1900 contre 1600 : l'adversaire perd ses 300 derniers LP.",
        expect: { pick: C.celtic },
      },
    ],
  },
  { id: "piege", group: "types", title: "Piège", summary: "Des cartes posées face cachée à l'avance, qui se déclenchent pendant le tour adverse pour contrer une attaque, une carte ou une Invocation.", cover: C.mirror, color: "#c0397a" },
  {
    id: "piege-normal",
    group: "types",
    family: "piege",
    short: "Normal",
    title: "Piège Normal",
    summary: "Posé à l'avance, il se déclenche une fois",
    cover: C.trapHole,
    setup: {
      goFirst: true,
      me: { deck: FILLER, spells: [C.trapHole] },
      opp: { deck: FILLER, hand: [C.ox] },
      opponent: { summon: [C.ox] },
    },
    steps: [
      {
        title: "Un Piège posé",
        text: "Un **Piège** se pose face verso et attend son moment. Votre **Trappe** est déjà posée : passez en **End Phase** (**EP**) pour laisser jouer l'adversaire.",
        expect: { phase: "ep" },
      },
      {
        title: "Il se déclenche",
        text: "L'adversaire Invoque Bœuf de Combat (1700 ATK). **Trappe** détruit un monstre de 1000 ATK ou plus qui vient d'être Invoqué : activez-la. Un Piège Normal part ensuite au Cimetière.",
        expect: { activate: C.trapHole },
      },
    ],
  },
  {
    id: "piege-continu",
    group: "types",
    family: "piege",
    short: "Continu",
    title: "Piège Continu",
    summary: "Il reste sur le Terrain après activation",
    cover: C.call,
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 3000],
      me: { deck: FILLER, spells: [{ code: C.call, zone: 4 }], grave: [C.blueEyes] },
      opp: { deck: FILLER },
    },
    steps: [
      {
        title: "Ramenez un monstre",
        text: "Votre Dragon Blanc est au Cimetière. **Appel de l'Être Hanté** l'Invoque Spécialement depuis le Cimetière : activez-le.",
        expect: { activate: C.call },
      },
      {
        title: "Choisissez le Dragon",
        text: "Ciblez le **Dragon Blanc aux Yeux Bleus**.",
        expect: { pick: C.blueEyes },
      },
      {
        title: "Un Piège qui reste",
        text: "Un **Piège Continu** reste sur le Terrain, ici lié au Dragon : si le Piège quitte le Terrain, le Dragon est détruit (survolez l'un d'eux pour voir le lien).",
        focus: "field",
      },
      {
        title: "En route pour la bataille",
        text: "Passez en **Battle Phase** (**BP**).",
        expect: { phase: "bp" },
      },
      {
        title: "Attaque directe",
        text: "L'adversaire n'a aucun monstre : attaquez avec le Dragon (3000 ATK).",
        expect: { attack: C.blueEyes },
      },
    ],
  },
  {
    id: "piege-contre",
    group: "types",
    family: "piege",
    short: "Contre-Piège",
    title: "Contre-Piège",
    summary: "Le plus rapide : il annule une activation",
    cover: C.jammer,
    setup: {
      goFirst: false,
      me: { deck: FILLER, hand: [C.elf], monsters: [C.blueEyes], spells: [{ code: C.jammer, zone: 4 }] },
      opp: { deck: FILLER, hand: [C.darkHole] },
      opponent: { activate: [C.darkHole] },
    },
    steps: [
      {
        title: "Annulez la Magie",
        text: "L'adversaire active **Trou Noir**. **Brouilleur Magique** annule l'activation d'une Magie et la détruit : activez-le.",
        expect: { activate: C.jammer },
      },
      {
        title: "Payez le coût",
        text: "Brouilleur Magique demande de **défausser 1 carte** : défaussez **Elfe Mystique**.",
        expect: { pick: C.elf },
      },
      {
        title: "Le plus rapide",
        text: "Trou Noir est annulé, votre Dragon est sauf. Un **Contre-Piège** est la carte la plus rapide du jeu : seul un autre Contre-Piège peut lui répondre.",
        focus: "field",
      },
    ],
  },
  { id: "effet", group: "types", title: "Monstre à effet", summary: "La plupart des monstres ont un pouvoir en plus de leur ATK. Selon le style, vous l'activez, il se déclenche tout seul ou il répond à l'adversaire.", cover: C.sangan, color: "#c96a2b" },
  {
    id: "effet-ignition",
    group: "types",
    family: "effet",
    short: "Ignition",
    title: "Effet d'Ignition",
    summary: "Vous l'activez quand vous voulez, pendant votre tour",
    cover: C.breaker,
    setup: {
      goFirst: true,
      me: { deck: FILLER, hand: [C.breaker] },
      opp: { deck: FILLER, spells: [C.mirror] },
    },
    steps: [
      {
        title: "Invoquez Fracas",
        text: "Les monstres au cadre **orange** ont un effet. Invoquez **Fracas, le Guerrier Magique** : en arrivant, il reçoit un **Compteur Magie**.",
        expect: { summon: C.breaker },
      },
      {
        title: "Activez son effet",
        text: "Un **effet d'Ignition** s'active quand vous le décidez, pendant votre Main Phase. Celui de Fracas retire son compteur pour détruire une Magie ou un Piège : cliquez sur Fracas, puis **Activer**.",
        expect: { activate: C.breaker },
      },
      {
        title: "Visez la carte posée",
        text: "Détruisez la carte posée de l'adversaire.",
        expect: { pick: C.mirror },
      },
    ],
  },
  {
    id: "effet-declenchement",
    group: "types",
    family: "effet",
    short: "Déclenchement",
    title: "Effet de Déclenchement",
    summary: "Se déclenche tout seul quand quelque chose arrive",
    cover: C.sangan,
    setup: {
      goFirst: true,
      me: { deck: [...FILLER, C.manEater], monsters: [C.sangan] },
      opp: { deck: FILLER, monsters: [C.gaia] },
      opponent: { attack: true },
    },
    steps: [
      {
        title: "Un effet qui attend",
        text: "**Sangan** a un **effet de Déclenchement** : il s'active tout seul quand Sangan va du Terrain au Cimetière. Passez en **End Phase** (**EP**).",
        expect: { phase: "ep" },
      },
      {
        title: "Il se déclenche",
        text: "Gaïa a détruit Sangan : son effet vous fait chercher un monstre de 1500 ATK maximum dans votre Deck. Prenez **Insecte Mangeur d'Hommes**.",
        expect: { pick: C.manEater },
      },
      {
        title: "Une perte qui rapporte",
        text: "Vous avez perdu Sangan, mais l'Insecte est dans votre main : vous pourrez le Poser pour détruire Gaïa.",
      },
    ],
  },
  {
    id: "effet-rapide",
    group: "types",
    family: "effet",
    short: "Rapide",
    title: "Effet Rapide",
    summary: "Activable pendant le tour adverse, même depuis la main",
    cover: C.veiler,
    setup: {
      goFirst: false,
      me: { deck: FILLER, hand: [C.veiler], spells: [C.mirror] },
      opp: { deck: FILLER, hand: [C.breaker] },
      opponent: { summon: [C.breaker], activate: [C.breaker] },
    },
    steps: [
      {
        title: "Répondez depuis la main",
        text: "L'adversaire Invoque **Fracas**, qui peut détruire votre Piège posé. **Illusionniste d'Effet** a un **effet Rapide** : il s'active depuis votre main, pendant le tour adverse. Activez-le.",
        expect: { activate: C.veiler },
      },
      {
        title: "Ciblez Fracas",
        text: "Ses effets sont annulés jusqu'à la fin du tour.",
        expect: { pick: C.breaker },
      },
      {
        title: "Piège sauvé",
        text: "Fracas n'a pas pu utiliser son effet : votre carte posée est toujours là.",
        focus: "field",
      },
    ],
  },
  {
    id: "rituel",
    group: "types",
    title: "Rituel",
    summary: "Des monstres puissants qui ne sortent qu'avec leur Magie de Rituel : vous sacrifiez des monstres dont les Niveaux font le total demandé.",
    cover: C.ritual,
    color: "#3e6fd1",
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 500],
      me: { deck: FILLER, hand: [C.ritualSpell, C.ritual, C.elf], monsters: [C.celtic] },
      opp: { deck: FILLER, monsters: [C.skull] },
    },
    steps: [
      {
        title: "La Magie de Rituel",
        text: "Un monstre **Rituel** (cadre **bleu**) s'Invoque avec sa **Magie de Rituel**. **Rituel du Lustre Noir** invoque le **Soldat du Lustre Noir** : activez-la.",
        expect: { activate: C.ritualSpell },
      },
      {
        title: "Le monstre à invoquer",
        text: "Choisissez le **Soldat du Lustre Noir**, dans votre main.",
        expect: { pick: C.ritual },
      },
      {
        title: "Les Sacrifices",
        text: "Il est de niveau 8 : sacrifiez des monstres dont les Niveaux font **8 au total**. **Elfe Mystique** (main) et **Gardien Celte** (terrain), 4 + 4. Cliquez sur les deux, puis **Valider**.",
        expect: { picks: [C.elf, C.celtic] },
      },
      {
        title: "En route pour la bataille",
        text: "Le Soldat du Lustre Noir est sur le Terrain avec **3000 ATK**. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez",
        text: "Cliquez sur le **Soldat du Lustre Noir**, puis **Attaquer**.",
        expect: { attack: C.ritual },
      },
      {
        title: "Visez le Crâne",
        text: "3000 contre 2500 : l'adversaire perd ses 500 derniers LP.",
        expect: { pick: C.skull },
      },
    ],
  },
  {
    id: "fusion",
    group: "types",
    title: "Fusion",
    summary: "Combiner plusieurs monstres précis en un seul, plus fort, qui sort de l'Extra Deck, le plus souvent grâce à la Magie Polymérisation.",
    cover: C.fusion,
    color: "#8b4fc7",
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 2600],
      me: { deck: FILLER, extra: [C.gaiaDragon], hand: [C.poly, C.curse], monsters: [C.gaia] },
      opp: { deck: FILLER },
    },
    steps: [
      {
        title: "Polymérisation",
        text: "Les monstres **Fusion** (cadre **violet**) attendent dans votre **Extra Deck**. **Polymérisation** en invoque un en fusionnant ses matériels : activez-la.",
        expect: { activate: C.poly },
      },
      {
        title: "Le monstre Fusion",
        text: "Choisissez **Gaïa le Dragon Champion** dans votre Extra Deck. Son texte indique ses matériels : Gaïa le Chevalier Implacable + Malédiction du Dragon.",
        expect: { pick: C.gaiaDragon },
      },
      {
        title: "Premier matériel",
        text: "Les matériels peuvent venir de la main ou du Terrain. Prenez **Malédiction du Dragon**, dans votre main.",
        expect: { pick: C.curse },
      },
      {
        title: "Second matériel",
        text: "Puis **Gaïa le Chevalier Implacable**, sur le Terrain. Les deux partent au Cimetière.",
        expect: { pick: C.gaia },
      },
      {
        title: "En route pour la bataille",
        text: "Gaïa le Dragon Champion est là, avec **2600 ATK**. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaque directe",
        text: "L'adversaire n'a aucun monstre : attaquez avec **Gaïa le Dragon Champion**.",
        expect: { attack: C.gaiaDragon },
      },
    ],
  },
  {
    id: "synchro",
    group: "types",
    title: "Synchro",
    summary: "Sans aucune Magie : un monstre Syntoniseur et d'autres monstres dont les Niveaux additionnés donnent celui d'un monstre Synchro de l'Extra Deck.",
    cover: C.stardust,
    color: "#d8d8d8",
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 2500],
      me: { deck: FILLER, extra: [C.stardust], hand: [C.tuneWarrior], monsters: [C.garoozis] },
      opp: { deck: FILLER },
    },
    steps: [
      {
        title: "Le Syntoniseur",
        text: "**Guerrier Syntoniseur** est un **Syntoniseur** (indiqué dans son type). Sans lui, pas d'Invocation Synchro. Invoquez-le.",
        expect: { summon: C.tuneWarrior },
      },
      {
        title: "Invocation Synchro",
        text: "Syntoniseur Niveau 3 + **Garoozis** Niveau 5 = 8, le Niveau de **Dragon Poussière d'Étoile** (cadre **blanc**, dans l'Extra Deck). Invoquez-le.",
        expect: { special: C.stardust },
      },
      {
        title: "Les matériels",
        text: "Choisissez les matériels : d'abord **Guerrier Syntoniseur**…",
        expect: { pick: C.tuneWarrior },
      },
      {
        title: "Les matériels",
        text: "… puis **Garoozis**. 3 + 5 = 8 : le compte est bon.",
        expect: { pick: C.garoozis },
      },
      {
        title: "En route pour la bataille",
        text: "Les deux matériels sont partis au Cimetière : le Dragon est là, avec **2500 ATK**. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaque directe",
        text: "Attaquez avec **Dragon Poussière d'Étoile**.",
        expect: { attack: C.stardust },
      },
    ],
  },
  {
    id: "xyz",
    group: "types",
    title: "Xyz",
    summary: "Plusieurs monstres de même Niveau s'empilent sous un monstre Xyz de l'Extra Deck. Ils restent sous lui et servent à payer ses effets.",
    cover: C.utopia,
    color: "#5a5a5a",
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 2500],
      me: { deck: FILLER, extra: [C.utopia], hand: [C.celtic], monsters: [C.elf] },
      opp: { deck: FILLER },
    },
    steps: [
      {
        title: "Deux monstres de même Niveau",
        text: "**Elfe Mystique** est Niveau 4. Invoquez **Gardien Celte**, Niveau 4 aussi.",
        expect: { summon: C.celtic },
      },
      {
        title: "Invocation Xyz",
        text: "**Numéro 39 : Utopie** (cadre **noir**, dans l'Extra Deck) demande 2 monstres Niveau 4. Un Xyz n'a pas de Niveau mais un **Rang**. Invoquez-le.",
        expect: { special: C.utopia },
      },
      {
        title: "Les matériels",
        text: "Choisissez **Elfe Mystique**…",
        expect: { pick: C.elf },
      },
      {
        title: "Les matériels",
        text: "… puis **Gardien Celte**. Ils ne vont pas au Cimetière : ils restent **sous** Utopie, comme matériels.",
        expect: { pick: C.celtic },
      },
      {
        title: "En route pour la bataille",
        text: "Ses effets **détachent** un matériel pour s'appliquer (ici, annuler une attaque). Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaque directe",
        text: "Attaquez avec **Numéro 39 : Utopie**, **2500 ATK**.",
        expect: { attack: C.utopia },
      },
      {
        title: "Pas contre vous-même",
        text: "Utopie propose de détacher un matériel pour annuler une attaque… mais c'est la vôtre. Répondez **Non**.",
        expect: { pass: true },
      },
    ],
  },
  {
    id: "pendule",
    group: "types",
    title: "Pendule",
    summary: "Des monstres qui se posent aussi comme des Magies, aux bords du Terrain. Avec deux d'entre eux, vous Invoquez plusieurs monstres d'un coup, à chaque tour.",
    cover: C.oddEyes,
    color: "#2fa79c",
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 4300],
      me: { deck: [C.blueEyes, ...FILLER], hand: [C.stargazer, C.timegazer, C.oddEyes, C.garoozis] },
      opp: { deck: FILLER },
    },
    steps: [
      {
        title: "Première Échelle",
        text: "Un monstre **Pendule** (moitié vert) peut s'activer comme une Magie dans une **Zone Pendule**. Activez **Magicien Observateur des Étoiles** : son **Échelle Pendule** est 1 (le chiffre dans les losanges bleu et rouge, sous l'illustration).",
        expect: { activate: C.stargazer },
      },
      {
        title: "Seconde Échelle",
        text: "Activez **Magicien Observateur du Temps** dans l'autre Zone Pendule : ses losanges affichent 8. C'est l'écart entre les **deux cartes** (1 et 8) qui compte.",
        expect: { activate: C.timegazer },
      },
      {
        title: "Invocation Pendule",
        text: "Vos deux Échelles sont 1 et 8 : vous pouvez Invoquer en une fois **tous** les monstres de votre main dont le Niveau est **entre les deux**, donc de 2 à 7. Lancez l'Invocation Pendule.",
        expect: { special: C.stargazer },
      },
      {
        title: "Les monstres",
        text: "Seuls les Niveaux 2 à 7 sont proposés : **Dragon Blanc aux Yeux Bleus**, pioché ce tour, est Niveau 8 et reste en main. Choisissez **Dragon Pendule aux Yeux Impairs** (Niveau 7)…",
        expect: { pick: C.oddEyes },
      },
      {
        title: "Les monstres",
        text: "… et **Garoozis** (Niveau 5).",
        expect: { pick: C.garoozis },
      },
      {
        title: "En route pour la bataille",
        text: "Deux monstres d'un coup, sans Sacrifice. Une fois par tour seulement. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Première attaque",
        text: "Attaquez avec **Dragon Pendule aux Yeux Impairs**.",
        expect: { attack: C.oddEyes },
      },
      {
        title: "Seconde attaque",
        text: "Puis avec **Garoozis**.",
        expect: { attack: C.garoozis },
      },
    ],
  },
  {
    id: "lien",
    group: "types",
    title: "Lien",
    summary: "Des monstres de l'Extra Deck qui s'Invoquent en envoyant d'autres monstres au Cimetière. Pas de Niveau, mais des flèches qui comptent pour leurs effets.",
    cover: C.decode,
    color: "#2e66c2",
    goal: "win",
    setup: {
      goFirst: false,
      lp: [8000, 2800],
      me: { deck: [C.blueEyes, ...FILLER], extra: [C.decode], hand: [C.elf], monsters: [C.breaker, C.veiler, C.manEater] },
      opp: { deck: FILLER },
    },
    steps: [
      {
        title: "Un monstre Lien",
        text: "**Décodeur Bavard** attend dans votre **Extra Deck** (cadre **bleu**). Sous ses ATK, **LINK-3** : il faut **3 matériels**. Son texte dit lesquels : « 2+ monstres à effet ». Vos trois monstres sur le Terrain sont des monstres à effet.",
      },
      {
        title: "Invocation Lien",
        text: "Dès que vous avez les matériels sur le Terrain, le jeu propose tout seul le bouton **Invocation Spéciale : Décodeur Bavard**, sous les phases. Cliquez dessus.",
        expect: { special: C.decode },
      },
      {
        title: "Les matériels",
        text: "Choisissez **Briseur le Magicien Guerrier**…",
        expect: { pick: C.breaker },
      },
      {
        title: "Les matériels",
        text: "… **Illusionniste d'Effet**…",
        expect: { pick: C.veiler },
      },
      {
        title: "Les matériels",
        text: "… et **Insecte Mangeur d'Hommes**. Les trois partent au Cimetière.",
        expect: { pick: C.manEater },
      },
      {
        title: "Les flèches",
        text: "Un monstre Lien n'a ni Niveau ni DEF, mais des **flèches** sur son cadre. Il se place dans une **Zone Monstre Extra**, au centre. Ses flèches désignent des zones : beaucoup d'effets Lien parlent des monstres qu'il **pointe**. Décodeur Bavard gagne **500 ATK** pour chacun.",
      },
      {
        title: "Pointer un monstre",
        text: "Invoquez **Elfe Mystique** : elle arrive dans une zone sous une flèche de Décodeur Bavard, qui passe à **2800 ATK**.",
        expect: { summon: C.elf },
      },
      {
        title: "En route pour la bataille",
        text: "Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaque directe",
        text: "Attaquez avec **Décodeur Bavard**, **2800 ATK**.",
        expect: { attack: C.decode },
      },
    ],
  },

  {
    id: "duel-guide",
    group: "guide",
    title: "Le duel guidé",
    summary: "Un vrai duel du début à la fin, chapitre par chapitre : poser, répondre, sacrifier, enchaîner, fusionner, synchroniser… et gagner.",
    cover: C.gaiaDragon,
    goal: "win",
    seed: 7,
    setup: {
      goFirst: true,
      lp: [8000, 8000],
      me: {
        // Pioches : tour 3, Pot de Cupidité (2 cartes), tour 5, tour 7.
        deck: [C.solemn, C.poly, C.gaia, C.curse, C.tuneWarrior, ...FILLER],
        extra: [C.gaiaDragon, C.samurai],
        hand: [C.ox, C.cylinder, C.skull, C.pot, C.elf],
      },
      opp: { deck: FILLER, hand: [C.laJinn, C.darkHole, C.elf, C.celtic, C.ox] },
      opponent: {
        turns: {
          2: { summon: [C.laJinn], attack: true },
          4: { activate: [C.darkHole], set: [C.elf] },
          6: { summon: [C.celtic] },
        },
      },
    },
    steps: [
      // ---------- Chapitre 1 : le plateau (tour 1, à vous) ----------
      {
        chapter: "Le plateau",
        title: "Votre premier duel",
        text: "Ce duel se joue en entier, chapitre par chapitre. En bas, **votre terrain** : les monstres devant, les Magies et Pièges derrière. En haut, celui de l'**adversaire**.",
        focus: "field",
      },
      {
        title: "Les Points de Vie",
        text: "Chacun commence avec **8000 Points de Vie (LP)**. Le premier qui tombe à 0 a perdu.",
        focus: "lp",
      },
      {
        title: "Les phases du tour",
        text: "Chaque tour suit les mêmes phases : **Draw** (piocher), **Standby**, **Main 1** (jouer ses cartes), **Battle** (attaquer), **Main 2**, puis **Fin**. Vous commencez : au tout premier tour, on ne pioche pas.",
        focus: "phases",
      },
      {
        title: "Invoquez un monstre",
        text: "**Bœuf de Combat** est de Niveau 4 : il s'Invoque sans rien sacrifier. Vous avez droit à **une Invocation Normale par tour**. Cliquez sur la carte puis **Invoquer**.",
        expect: { summon: C.ox },
      },
      {
        title: "Posez un Piège",
        text: "Un **Piège** se pose **face verso** et attend le bon moment, même pendant le tour adverse. Posez **Cylindre Magique** : il pourra renvoyer une attaque.",
        expect: { set: C.cylinder },
      },
      {
        title: "Finissez votre tour",
        text: "Celui qui commence **ne peut pas attaquer** à son premier tour. Finissez-le : cliquez sur **EP**.",
        expect: { phase: "ep" },
      },
      // ---------- Chapitre 2 : répondre (tour 2, adverse) ----------
      {
        chapter: "Répondre",
        title: "L'adversaire attaque !",
        text: "Il Invoque **La Jinn** (1800 ATK) et attaque votre Bœuf (1700). C'est le moment : activez **Cylindre Magique**. L'attaque est annulée et l'adversaire prend ses propres 1800 points.",
        expect: { activate: C.cylinder },
      },
      // ---------- Chapitre 3 : Magie et Invocation Sacrifice (tour 3, à vous) ----------
      {
        chapter: "Sacrifice",
        title: "Bien renvoyé !",
        text: "L'adversaire est tombé à **6200 LP**. C'est votre tour : vous avez pioché **Jugement Solennel**.",
        focus: "lp",
      },
      {
        title: "Une Magie",
        text: "**Pot de Cupidité** est une **Magie Normale** : elle s'applique une fois, puis part au Cimetière. Activez-la pour piocher 2 cartes.",
        expect: { activate: C.pot },
      },
      {
        title: "Un monstre plus fort",
        text: "**Crâne Invoqué** est de Niveau 6. À partir du Niveau 5, il faut **sacrifier** un de ses monstres (deux à partir du Niveau 7). Invoquez-le.",
        expect: { summon: C.skull },
      },
      {
        title: "Le Sacrifice",
        text: "Sacrifiez **Bœuf de Combat** : il part au Cimetière et laisse sa place au Crâne (2500 ATK).",
        expect: { pick: C.ox },
      },
      {
        title: "À l'attaque",
        text: "Passez en **Battle Phase** : cliquez sur **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Attaquez",
        text: "Cliquez sur **Crâne Invoqué**, puis **Attaquer**.",
        expect: { attack: C.skull },
      },
      {
        title: "Choisissez la cible",
        text: "Visez **La Jinn** : 2500 contre 1800 ATK. Elle est détruite et l'adversaire perd la différence, **700 LP**.",
        expect: { pick: C.laJinn },
      },
      {
        title: "La Main Phase 2",
        text: "Après la bataille, la **Main Phase 2** permet encore de poser des cartes. Cliquez sur **M2**.",
        expect: { phase: "m2" },
      },
      {
        title: "Un Contre-Piège",
        text: "Posez **Jugement Solennel**. C'est un **Contre-Piège** : il annule une carte adverse au moment où elle s'active.",
        expect: { set: C.solemn },
      },
      {
        title: "Fin du tour",
        text: "Cliquez sur **EP** : à l'adversaire.",
        expect: { phase: "ep" },
      },
      // ---------- Chapitre 4 : les chaînes (tour 4, adverse) ----------
      {
        chapter: "Chaînes",
        title: "Trou Noir !",
        text: "L'adversaire active **Trou Noir** : il détruirait tous les monstres. C'est le **maillon 1** d'une **chaîne**. Répondez avec **Jugement Solennel** : il devient le **maillon 2**.",
        expect: { activate: C.solemn },
      },
      {
        title: "La chaîne se résout à l'envers",
        text: "Le dernier maillon s'applique en premier : Jugement Solennel a annulé Trou Noir, votre Crâne est toujours là. Il a coûté **la moitié de vos LP**. L'adversaire a ensuite posé un monstre **face verso**.",
        focus: "field",
      },
      // ---------- Chapitre 5 : Fusion (tour 5, à vous) ----------
      {
        chapter: "Fusion",
        title: "Polymérisation",
        text: "Les monstres **Fusion** (cadre violet) attendent dans votre **Extra Deck**. **Polymérisation** en fait venir un en fusionnant ses matériels. Activez-la.",
        expect: { activate: C.poly },
      },
      {
        title: "Le monstre Fusion",
        text: "Choisissez **Gaïa le Dragon Champion**. Son texte indique ses matériels : Gaïa le Chevalier Implacable + Malédiction du Dragon.",
        expect: { pick: C.gaiaDragon },
      },
      {
        title: "Premier matériel",
        text: "Prenez **Malédiction du Dragon**, que vous venez de piocher.",
        expect: { pick: C.curse },
      },
      {
        title: "Second matériel",
        text: "Puis **Gaïa le Chevalier Implacable**. Les deux partent au Cimetière.",
        expect: { pick: C.gaia },
      },
      {
        title: "À l'attaque",
        text: "Gaïa le Dragon Champion est là, avec **2600 ATK**. Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Un monstre caché",
        text: "Attaquez avec **Gaïa le Dragon Champion**. Le monstre adverse est face verso : on ne sait pas ce que c'est avant de l'attaquer.",
        expect: { attack: C.gaiaDragon },
      },
      {
        title: "Visez-le",
        text: "Il est en **Défense** : on compare votre ATK à sa **DEF**. S'il est détruit, l'adversaire ne perd **pas** de LP.",
        expect: { pick: C.elf },
      },
      {
        title: "Attaque directe",
        text: "Plus aucun monstre en face : attaquez avec **Crâne Invoqué**. Sans monstre pour bloquer, l'adversaire prend **2500** points.",
        expect: { attack: C.skull },
      },
      {
        title: "Main Phase 2",
        text: "Cliquez sur **M2** : il vous reste votre Invocation Normale du tour.",
        expect: { phase: "m2" },
      },
      {
        title: "Poser un monstre",
        text: "Posez l'**Elfe Mystique** : face verso, en **Défense**. Elle protège sans se montrer.",
        expect: { set: C.elf },
      },
      {
        title: "Fin du tour",
        text: "Cliquez sur **EP**.",
        expect: { phase: "ep" },
      },
      // ---------- Chapitre 6 : Synchro (tour 7, à vous) ----------
      {
        chapter: "Synchro",
        title: "Retournez l'Elfe",
        text: "Un monstre posé à un tour précédent peut être **retourné** face recto : c'est l'**Invocation Flip**. Cliquez sur votre Elfe, puis **Retourner**.",
        expect: { position: C.elf },
      },
      {
        title: "Un Syntoniseur",
        text: "Vous avez pioché **Guerrier Syntoniseur**, un **Syntoniseur** (Niveau 3). Invoquez-le.",
        expect: { summon: C.tuneWarrior },
      },
      {
        title: "L'Invocation Synchro",
        text: "Un Syntoniseur + d'autres monstres dont les Niveaux font **exactement** celui du Synchro : 3 + 4 = **7**. Le bouton de **Destructeur Samouraï** (Niveau 7) est apparu sous les phases : cliquez dessus.",
        expect: { special: C.samurai },
      },
      {
        title: "Les matériels",
        text: "Choisissez **Guerrier Syntoniseur**…",
        expect: { pick: C.tuneWarrior },
      },
      {
        title: "Les matériels",
        text: "… puis l'**Elfe Mystique**. Les deux partent au Cimetière.",
        expect: { pick: C.elf },
      },
      {
        title: "La dernière bataille",
        text: "L'adversaire n'a plus que **3000 LP** et un Gardien Celte (1400 ATK). Passez en **BP**.",
        expect: { phase: "bp" },
      },
      {
        title: "Ouvrez la voie",
        text: "Attaquez avec **Gaïa le Dragon Champion**…",
        expect: { attack: C.gaiaDragon },
      },
      {
        title: "Ouvrez la voie",
        text: "… sur **Gardien Celte** : 2600 contre 1400, l'adversaire tombe à **1800 LP**.",
        expect: { pick: C.celtic },
      },
      {
        title: "Le coup final",
        text: "La voie est libre : attaquez directement avec **Destructeur Samouraï** (2600 ATK) pour gagner le duel !",
        expect: { attack: C.samurai },
      },
    ],
  },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** Zones occupées dans l'ordre : le centre d'abord. */
const ZONES = [2, 1, 3, 0, 4];

/**
 * Duel d'une leçon pour le moteur : decks (non mélangés, dessus = dernière carte) et cartes placées
 * avant le début (main, terrain, Cimetière). me : numéro moteur du joueur (0 s'il commence).
 */
export function lessonDuel(lesson: Lesson, me: 0 | 1): {
  decks: [{ main: number[]; extra: number[] }, { main: number[]; extra: number[] }];
  placements: CardPlacement[];
} {
  const setup = lesson.setup!;
  const sides: [LessonSide, LessonSide] = me === 0 ? [setup.me, setup.opp] : [setup.opp, setup.me];
  const placements: CardPlacement[] = [];
  const decks = sides.map((s, p) => {
    const player = p as 0 | 1;
    for (const code of s.hand ?? []) placements.push({ player, code, location: OcgLocation.HAND, position: OcgPosition.FACEDOWN_DEFENSE });
    (s.monsters ?? []).forEach((c, i) => placements.push({ player, location: OcgLocation.MZONE, ...placed(c, OcgPosition.FACEUP_ATTACK, ZONES[i]!) }));
    (s.spells ?? []).forEach((c, i) => placements.push({ player, location: OcgLocation.SZONE, ...placed(c, OcgPosition.FACEDOWN_DEFENSE, ZONES[i]!) }));
    for (const code of s.grave ?? []) placements.push({ player, code, location: OcgLocation.GRAVE, position: OcgPosition.FACEUP_ATTACK });
    return { main: [...s.deck].reverse(), extra: s.extra ?? [] };
  });
  return { decks: [decks[0]!, decks[1]!], placements };
}

function placed(c: Placed, position: number, sequence: number): { code: number; position: number; sequence: number } {
  return typeof c === "number" ? { code: c, position, sequence } : { code: c.code, position: c.position ?? position, sequence: c.zone ?? sequence };
}

/** Toutes les cartes d'une leçon (scripts à charger). */
export function lessonCodes(lesson: Lesson): number[] {
  const side = (s: LessonSide) => [...s.deck, ...(s.extra ?? []), ...(s.hand ?? []), ...(s.monsters ?? []), ...(s.spells ?? []), ...(s.grave ?? [])]
    .map((c) => (typeof c === "number" ? c : c.code));
  return lesson.setup ? [...new Set([...side(lesson.setup.me), ...side(lesson.setup.opp)])] : [];
}
