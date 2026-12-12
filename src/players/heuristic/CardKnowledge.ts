/**
 * Ce que l'IA sait des cartes, indépendamment de l'état du duel :
 * stats (base .cdb) et catégories d'effet, lues dans les scripts Lua
 * (`e:SetCategory(CATEGORY_DRAW+CATEGORY_DAMAGE)`), qui font foi.
 */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import type { CardLookup } from "../../data/CardDatabase.ts";
import type { CardData } from "../../engine/DuelEngine.ts";

/** Sous-ensemble des CATEGORY_* de constant.lua utilisés par l'IA. */
export const Category = {
  DESTROY: 0x1,
  RELEASE: 0x2,
  REMOVE: 0x4,
  TOHAND: 0x8,
  TODECK: 0x10,
  TOGRAVE: 0x20,
  HANDES: 0x80,
  SPECIAL_SUMMON: 0x200,
  POSITION: 0x1000,
  CONTROL: 0x2000,
  DISABLE: 0x4000,
  DRAW: 0x10000,
  SEARCH: 0x20000,
  EQUIP: 0x40000,
  DAMAGE: 0x80000,
  RECOVER: 0x100000,
  ATKCHANGE: 0x200000,
  DEFCHANGE: 0x400000,
  NEGATE: 0x10000000,
  FUSION_SUMMON: 0x40000000,
} as const;

const CATEGORY_BY_NAME: Record<string, number> = Object.fromEntries(
  Object.entries(Category).map(([name, bit]) => [`CATEGORY_${name}`, bit]),
);

/**
 * Destructions de masse : leur intérêt dépend de qui perd le plus.
 * `sides: "both"` = touche aussi nos propres cartes.
 */
export const MASS_REMOVAL: Record<number, { zone: "monsters" | "spells"; sides: "both" | "opponent" }> = {
  53129443: { zone: "monsters", sides: "both" }, // Dark Hole
  12580477: { zone: "monsters", sides: "opponent" }, // Raigeki
  19613556: { zone: "spells", sides: "both" }, // Heavy Storm
  18144506: { zone: "spells", sides: "opponent" }, // Harpie's Feather Duster
};

export class CardKnowledge {
  private readonly categoryCache = new Map<number, number>();
  private readonly attackResponseCache = new Map<number, boolean>();
  private readonly spellTrapTargetCache = new Map<number, boolean>();

  constructor(
    private readonly cards: CardLookup,
    private readonly scriptReader: (name: string) => string | null,
    private readonly allCards: () => Iterable<CardData> = () => [],
  ) {}

  /** Toutes les cartes connues (pour ANNOUNCE_CARD). */
  catalog(): Iterable<CardData> {
    return this.allCards();
  }

  data(code: number): CardData | undefined {
    return this.cards.get(code)?.data;
  }

  /** Union des catégories déclarées par les effets du script de la carte. */
  categories(code: number): number {
    let cats = this.categoryCache.get(code);
    if (cats === undefined) {
      cats = 0;
      const source = this.scriptReader(`c${code}.lua`) ?? "";
      for (const call of source.matchAll(/SetCategory\(([^)]*)\)/g)) {
        for (const name of call[1]!.matchAll(/CATEGORY_[A-Z_]+/g)) cats |= CATEGORY_BY_NAME[name[0]] ?? 0;
      }
      // Effets construits par les procédures génériques (proc_fusion_spell.lua, proc_ritual.lua…).
      if (/Fusion\.(RegisterSummonEff|CreateSummonEff)/.test(source)) cats |= Category.SPECIAL_SUMMON | Category.FUSION_SUMMON;
      this.categoryCache.set(code, cats);
    }
    return cats;
  }

  /** La carte s'active en réponse à une déclaration d'attaque (Negate Attack, Mirror Force…). */
  respondsToAttack(code: number): boolean {
    let yes = this.attackResponseCache.get(code);
    if (yes === undefined) {
      yes = /EVENT_ATTACK_ANNOUNCE|EVENT_BE_BATTLE_TARGET/.test(this.scriptReader(`c${code}.lua`) ?? "");
      this.attackResponseCache.set(code, yes);
    }
    return yes;
  }

  /** Le script ne cible que des Magies/Pièges (Breaker, Mystical Space Typhoon…). */
  targetsSpellTrapsOnly(code: number): boolean {
    let yes = this.spellTrapTargetCache.get(code);
    if (yes === undefined) {
      const source = this.scriptReader(`c${code}.lua`) ?? "";
      yes = /SelectTarget\([^)]*Card\.IsSpellTrap/.test(source) && !/IsMonster|TYPE_MONSTER/.test(source);
      this.spellTrapTargetCache.set(code, yes);
    }
    return yes;
  }

  has(code: number, category: number): boolean {
    return (this.categories(code) & category) !== 0;
  }

  isType(code: number, type: number): boolean {
    return ((this.data(code)?.type ?? 0) & type) !== 0;
  }

  isMonster(code: number): boolean { return this.isType(code, OcgType.MONSTER); }

  /** Nombre de Tributs pour une Invocation Normale (niveau 5-6 : 1, niveau 7+ : 2). */
  tributesNeeded(code: number): number {
    const level = this.data(code)?.level ?? 0;
    return level >= 7 ? 2 : level >= 5 ? 1 : 0;
  }
}
