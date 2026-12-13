/**
 * Description d'une position en chiffres, pour une note apprise (IA par apprentissage).
 *
 * Les cartes ne sont jamais décrites par leur numéro, mais par ce qu'elles sont (stats, type,
 * position) et ce qu'elles font (catégories d'effet et genres d'effet lus dans leur script) :
 * le modèle apprend des réflexes valables pour des cartes qu'il n'a jamais vues.
 * Tout est vu par `me` : main adverse et cartes adverses face verso restent cachées.
 */
import { OcgLocation, OcgPosition, OcgType } from "@n1xx1/ocgcore-wasm";
import type { DuelView, VisibleCard } from "../game/DuelView.ts";
import { Category, type CardKnowledge } from "../players/heuristic/CardKnowledge.ts";

const CATEGORIES = Object.values(Category);

/** Genres d'effet repérés dans le script (quand / comment la carte agit). */
const EFFECT_TAGS: [string, RegExp][] = [
  ["quick", /EFFECT_TYPE_QUICK_[OF]/],
  ["trigger", /EFFECT_TYPE_TRIGGER_[OF]/],
  ["ignition", /EFFECT_TYPE_IGNITION/],
  ["flip", /EFFECT_TYPE_FLIP/],
  ["continuous", /EFFECT_TYPE_FIELD|EFFECT_TYPE_EQUIP/],
  ["indestructible", /EFFECT_INDESTRUCTABLE/],
  ["cannotTarget", /EFFECT_CANNOT_BE_EFFECT_TARGET/],
  ["piercing", /EFFECT_PIERCE/],
  ["directAttack", /EFFECT_DIRECT_ATTACK/],
  ["extraAttack", /EFFECT_EXTRA_ATTACK/],
  ["onDestroyed", /EVENT_DESTROYED|EVENT_TO_GRAVE/],
  ["onSummon", /EVENT_SUMMON_SUCCESS|EVENT_SPSUMMON_SUCCESS/],
  ["onAttack", /EVENT_ATTACK_ANNOUNCE|EVENT_BE_BATTLE_TARGET/],
  ["counter", /AddCounter|COUNTER_/],
];

/** Nombre de monstres décrits un par un de chaque côté (les plus forts d'abord). */
const MONSTER_SLOTS = 5;

/** Profil d'une carte : ce qu'elle fait, indépendamment de son numéro. */
export class CardProfiles {
  private readonly cache = new Map<number, number[]>();
  constructor(private readonly knowledge: CardKnowledge, private readonly scriptReader: (name: string) => string | null) {}

  /** Catégories d'effet (bits) puis genres d'effet, en 0/1. */
  effects(code: number): number[] {
    let out = this.cache.get(code);
    if (!out) {
      const source = this.scriptReader(`c${code}.lua`) ?? "";
      const cats = this.knowledge.categories(code);
      out = [...CATEGORIES.map((bit) => ((cats & bit) ? 1 : 0)), ...EFFECT_TAGS.map(([, re]) => (re.test(source) ? 1 : 0))];
      this.cache.set(code, out);
    }
    return out;
  }

  get width(): number {
    return CATEGORIES.length + EFFECT_TAGS.length;
  }
}

/** Noms des colonnes, dans l'ordre de `positionFeatures` (pour l'entraînement). */
export function featureNames(profiles: CardProfiles): string[] {
  const effectNames = [...Object.keys(Category).map((k) => `cat_${k}`), ...EFFECT_TAGS.map(([k]) => `tag_${k}`)];
  const monster = (p: string, i: number) => [
    "present", "faceup", "attackPos", "atk", "def", "level", "effectMonster", "extraType",
    ...effectNames,
  ].map((n) => `${p}_m${i}_${n}`);
  const sideNames = (p: string) => [
    `${p}_lp`, `${p}_hand`, `${p}_deck`, `${p}_graveMonsters`, `${p}_graveSpells`, `${p}_banished`, `${p}_extra`,
    `${p}_monsters`, `${p}_attackPower`, `${p}_maxAtk`, `${p}_setSpellTraps`, `${p}_faceupSpellTraps`,
    ...effectNames.map((n) => `${p}_backrow_${n}`),
    ...Array.from({ length: MONSTER_SLOTS }, (_, i) => monster(p, i)).flat(),
  ];
  const handNames = ["monsters", "spells", "traps", "maxAtk", ...effectNames].map((n) => `me_hand_${n}`);
  if (effectNames.length !== profiles.width) throw new Error("featureNames : largeur incohérente");
  return ["myTurn", "turn", ...sideNames("me"), ...sideNames("opp"), ...handNames];
}

/** La position vue par `me`, en un vecteur de nombres de taille fixe (voir featureNames). */
export function positionFeatures(view: DuelView, me: 0 | 1, profiles: CardProfiles, knowledge: CardKnowledge): number[] {
  const opp = (1 - me) as 0 | 1;
  const zero = () => new Array<number>(profiles.width).fill(0);
  const isExtra = (type: number) => (type & (OcgType.FUSION | OcgType.SYNCHRO | OcgType.XYZ | OcgType.LINK)) !== 0;

  const monsterRow = (c: VisibleCard | undefined): number[] => {
    if (!c) return new Array<number>(8 + profiles.width).fill(0);
    const faceUp = c.known && !(c.position & OcgPosition.FACEDOWN);
    return [
      1, faceUp ? 1 : 0, (c.position & OcgPosition.ATTACK) ? 1 : 0,
      c.known ? c.attack / 3000 : 0, c.known ? c.defense / 3000 : 0, c.known ? c.level / 12 : 0,
      c.known && (c.type & OcgType.EFFECT) ? 1 : 0, c.known && isExtra(c.type) ? 1 : 0,
      ...(c.known ? profiles.effects(c.code) : zero()),
    ];
  };

  const sideFeatures = (p: 0 | 1): number[] => {
    const cards = (loc: number) => view.cards(me, p, loc);
    const monsters = cards(OcgLocation.MZONE).sort((a, b) => b.attack - a.attack);
    const backrow = cards(OcgLocation.SZONE);
    const grave = cards(OcgLocation.GRAVE);
    const faceUpBackrow = backrow.filter((c) => c.known && !(c.position & OcgPosition.FACEDOWN));
    const backrowEffects = zero();
    for (const c of faceUpBackrow) profiles.effects(c.code).forEach((v, i) => { backrowEffects[i]! += v; });
    const attackers = monsters.filter((c) => c.known && !(c.position & OcgPosition.FACEDOWN) && (c.position & OcgPosition.ATTACK));
    return [
      view.lp(p) / 8000, cards(OcgLocation.HAND).length / 10, cards(OcgLocation.DECK).length / 40,
      grave.filter((c) => c.type & OcgType.MONSTER).length / 20, grave.filter((c) => !(c.type & OcgType.MONSTER)).length / 20,
      cards(OcgLocation.REMOVED).length / 20, cards(OcgLocation.EXTRA).length / 15,
      monsters.length / 5, attackers.reduce((s, c) => s + c.attack, 0) / 8000,
      Math.max(0, ...monsters.filter((c) => c.known).map((c) => c.attack)) / 3000,
      backrow.length - faceUpBackrow.length, faceUpBackrow.length,
      ...backrowEffects,
      ...Array.from({ length: MONSTER_SLOTS }, (_, i) => monsterRow(monsters[i])).flat(),
    ];
  };

  // Notre main (connue) : composition et effets cumulés.
  const hand = view.cards(me, me, OcgLocation.HAND);
  const handEffects = zero();
  for (const c of hand) profiles.effects(c.code).forEach((v, i) => { handEffects[i]! += v; });
  const handType = (t: number) => hand.filter((c) => (knowledge.data(c.code)?.type ?? 0) & t).length;
  const handFeatures = [
    handType(OcgType.MONSTER), handType(OcgType.SPELL), handType(OcgType.TRAP),
    Math.max(0, ...hand.map((c) => knowledge.data(c.code)?.attack ?? 0)) / 3000,
    ...handEffects,
  ];

  return [view.turnPlayer === me ? 1 : 0, Math.min(view.turn, 40) / 40, ...sideFeatures(me), ...sideFeatures(opp), ...handFeatures];
}
