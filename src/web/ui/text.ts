/** Textes français de l'interface : phases, indices, types, descriptions d'effets. */
import { OcgPhase, OcgPosition, OcgType } from "@n1xx1/ocgcore-wasm";
import type { CardMeta } from "../protocol.ts";

export type CardIndex = ReadonlyMap<number, CardMeta>;

export const PHASE_NAMES: Record<number, string> = {
  [OcgPhase.DRAW]: "Draw Phase",
  [OcgPhase.STANDBY]: "Standby Phase",
  [OcgPhase.MAIN1]: "Main Phase 1",
  [OcgPhase.BATTLE_START]: "Battle Phase",
  [OcgPhase.BATTLE_STEP]: "Battle Phase",
  [OcgPhase.DAMAGE]: "Damage Step",
  [OcgPhase.DAMAGE_CAL]: "Damage Step",
  [OcgPhase.BATTLE]: "Battle Phase",
  [OcgPhase.MAIN2]: "Main Phase 2",
  [OcgPhase.END]: "End Phase",
};

/** Indices HINTMSG_* (constant.lua) : ce que le moteur demande de sélectionner. */
const HINTS: Record<number, string> = {
  500: "Choisissez le(s) monstre(s) à Sacrifier",
  501: "Choisissez la ou les carte(s) à défausser",
  502: "Choisissez la ou les carte(s) à détruire",
  503: "Choisissez la ou les carte(s) à bannir",
  504: "Choisissez la ou les carte(s) à envoyer au Cimetière",
  505: "Choisissez la ou les carte(s) à renvoyer dans la main",
  506: "Choisissez la ou les carte(s) à ajouter à votre main",
  507: "Choisissez la ou les carte(s) à renvoyer dans le Deck",
  508: "Choisissez le monstre à Invoquer Normalement",
  509: "Choisissez le(s) monstre(s) à Invoquer Spécialement",
  510: "Choisissez la ou les carte(s) à Poser",
  511: "Choisissez les Matériels de Fusion",
  512: "Choisissez les Matériels de Synchro",
  513: "Choisissez les Matériels Xyz",
  514: "Choisissez une carte face recto",
  515: "Choisissez une carte face verso",
  516: "Choisissez un monstre en Position d'Attaque",
  517: "Choisissez un monstre en Position de Défense",
  518: "Choisissez la carte à équiper",
  519: "Choisissez le(s) Matériel(s) Xyz à détacher",
  520: "Choisissez le monstre dont vous prenez le contrôle",
  521: "Choisissez la carte à détruire à la place",
  526: "Choisissez la ou les carte(s) à révéler",
  527: "Choisissez la ou les carte(s) à placer sur le Terrain",
  528: "Choisissez le(s) monstre(s) dont changer la position",
  529: "Choisissez une de vos cartes",
  530: "Choisissez une carte de l'adversaire",
  531: "Choisissez le(s) monstre(s) à Sacrifier",
  533: "Choisissez les Matériels de Lien",
  549: "Choisissez la cible de l'attaque",
  550: "Choisissez l'effet à activer",
  551: "Choisissez la ou les cible(s)",
  555: "Choisissez une option",
  560: "Choisissez",
  561: "Choisissez la position",
  566: "Choisissez l'effet à activer",
  569: "Choisissez une zone",
  570: "Choisissez la zone à rendre inutilisable",
  571: "Choisissez la zone de destination",
  575: "Choisissez la carte à annuler",
  577: "Choisissez la carte à laquelle appliquer l'effet",
};

export function hintText(hint: number | null, fallback: string): string {
  return (hint !== null && HINTS[hint]) || fallback;
}

export const POSITION_NAMES: [OcgPosition, string][] = [
  [OcgPosition.FACEUP_ATTACK, "Attaque recto"],
  [OcgPosition.FACEDOWN_ATTACK, "Attaque verso"],
  [OcgPosition.FACEUP_DEFENSE, "Défense recto"],
  [OcgPosition.FACEDOWN_DEFENSE, "Défense verso"],
];

export const ATTRIBUTES: Record<number, string> = {
  0x1: "TERRE", 0x2: "EAU", 0x4: "FEU", 0x8: "VENT", 0x10: "LUMIÈRE", 0x20: "TÉNÈBRES", 0x40: "DIVIN",
};

export const RACES: [number, string][] = [
  [0x1, "Guerrier"], [0x2, "Magicien"], [0x4, "Elfe"], [0x8, "Démon"], [0x10, "Zombie"], [0x20, "Machine"],
  [0x40, "Aqua"], [0x80, "Pyro"], [0x100, "Rocher"], [0x200, "Bête Ailée"], [0x400, "Plante"], [0x800, "Insecte"],
  [0x1000, "Tonnerre"], [0x2000, "Dragon"], [0x4000, "Bête"], [0x8000, "Bête-Guerrier"], [0x10000, "Dinosaure"],
  [0x20000, "Poisson"], [0x40000, "Serpent de Mer"], [0x80000, "Reptile"], [0x100000, "Psychique"],
  [0x200000, "Bête Divine"], [0x400000, "Dieu Créateur"], [0x800000, "Wyrm"], [0x1000000, "Cyberse"],
];

export type CardKind = "normal" | "effect" | "fusion" | "ritual" | "synchro" | "xyz" | "link" | "token" | "spell" | "trap";

export function cardKind(type: number): CardKind {
  if (type & OcgType.SPELL) return "spell";
  if (type & OcgType.TRAP) return "trap";
  if (type & OcgType.TOKEN) return "token";
  if (type & OcgType.LINK) return "link";
  if (type & OcgType.XYZ) return "xyz";
  if (type & OcgType.SYNCHRO) return "synchro";
  if (type & OcgType.FUSION) return "fusion";
  if (type & OcgType.RITUAL) return "ritual";
  if (type & OcgType.EFFECT) return "effect";
  return "normal";
}

export const isMonster = (type: number) => (type & OcgType.MONSTER) !== 0;

/** Ligne de type à la manière des cartes : « [Dragon / Normal] » ou « Magie Rapide ». */
export function typeLine(card: CardMeta): string {
  const t = card.type;
  if (t & OcgType.SPELL) {
    const sub = t & OcgType.QUICKPLAY ? " Jeu-Rapide" : t & OcgType.CONTINUOUS ? " Continue"
      : t & OcgType.EQUIP ? " d'Équipement" : t & OcgType.FIELD ? " de Terrain" : t & OcgType.RITUAL ? " Rituelle" : " Normale";
    return `Carte Magie${sub}`;
  }
  if (t & OcgType.TRAP) {
    const sub = t & OcgType.COUNTER ? " Contre-Piège" : t & OcgType.CONTINUOUS ? " Continue" : " Normale";
    return `Carte Piège${sub}`;
  }
  const race = RACES.find(([bit]) => card.race & bit)?.[1] ?? "?";
  const kinds = [
    t & OcgType.FUSION ? "Fusion" : "", t & OcgType.RITUAL ? "Rituel" : "", t & OcgType.SYNCHRO ? "Synchro" : "",
    t & OcgType.XYZ ? "Xyz" : "", t & OcgType.LINK ? "Lien" : "", t & OcgType.PENDULUM ? "Pendule" : "", t & OcgType.TUNER ? "Syntoniseur" : "",
    t & OcgType.FLIP ? "Flip" : "", t & OcgType.GEMINI ? "Gémeau" : "", t & OcgType.SPIRIT ? "Spirit" : "",
    t & OcgType.EFFECT ? "Effet" : "Normal",
  ].filter(Boolean);
  return `${ATTRIBUTES[card.attribute] ?? ""} · [${race} / ${kinds.join(" / ")}]`;
}

/** Texte d'une description d'effet (aux.Stringid(code, i) = code << 20 | i). */
export function describeEffect(desc: bigint, cards: CardIndex, fallback: string): string {
  const code = Number(desc >> 20n);
  const index = Number(desc & 0xfffffn);
  const text = code ? cards.get(code)?.strings[index] : undefined;
  return text || fallback;
}

export function cardName(code: number, cards: CardIndex): string {
  return code ? cards.get(code)?.name ?? `#${code}` : "Carte cachée";
}
