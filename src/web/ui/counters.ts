/**
 * Noms des compteurs posés sur les cartes (identifiants ocgcore, d'après strings.conf d'EDOPro).
 * Seuls les plus courants ont un nom français ; les autres s'affichent « Compteur ».
 */
const NAMES: Record<number, string> = {
  0x1: "Compteur Magie",
  0x2: "Compteur Cale", 0x1002: "Compteur Cale",
  0x3: "Compteur Bushido",
  0x4: "Compteur Psychique",
  0x5: "Compteur Éclat",
  0x6: "Compteur Cristal",
  0x8: "Compteur Morph",
  0x9: "Compteur Venin", 0x1009: "Compteur Venin",
  0xa: "Compteur Genex",
  0xc: "Compteur Tonnerre",
  0xd: "Compteur Avidité",
  0xe: "Compteur A", 0x100e: "Compteur A",
  0xf: "Compteur Ver",
  0x10: "Compteur Plume Noire",
  0x11: "Compteur Hyper Venin",
  0x12: "Compteur Karakuri",
  0x13: "Compteur Chaos",
  0x15: "Compteur Glace", 0x1015: "Compteur Glace",
  0x17: "Compteur Noix",
  0x18: "Compteur Fleur",
  0x19: "Compteur Brouillard", 0x1019: "Compteur Brouillard",
  0x1b: "Compteur Horloge",
  0x1c: "Compteur D",
  0x1d: "Compteur Ferraille",
  0x1e: "Compteur Porte",
  0x20: "Compteur Plante",
  0x21: "Compteur Garde", 0x1021: "Compteur Garde",
  0x22: "Compteur Dragonique",
  0x23: "Compteur Océan",
  0x25: "Compteur Chronique",
  0x2b: "Compteur Destin",
  0x2e: "Compteur Requin",
  0x32: "Compteur Ballon",
  0x37: "Compteur Kaiju",
  0x38: "Compteur Cubique", 0x1038: "Compteur Cubique",
  0x41: "Compteur Prédateur", 0x1041: "Compteur Prédateur",
  0x45: "Compteur Écaille", 0x1045: "Compteur Écaille",
  0x91: "Compteur Vitesse",
  0x93: "Compteur Bête Sacrée",
  0x94: "Compteur Immortel",
  0xfb: "Compteur Trickstar",
  0x1105: "Compteur Tour",
  0x1106: "Compteur Bouclier",
  0x1113: "Compteur Charge",
};

/** Nom affiché d'un type de compteur (le bit 0x1000 d'ocgcore est ignoré si besoin). */
export function counterName(type: number): string {
  return NAMES[type] ?? NAMES[type & ~0x1000] ?? NAMES[type | 0x1000] ?? "Compteur";
}

/** Couleur de la pastille d'un type de compteur (Compteur Magie : violet ; les autres : ambre). */
export function counterColor(type: number): number {
  return (type & ~0x1000) === 0x1 ? 0x9b7bff : 0xf0b44c;
}

/** « Compteur Magie ×2 », « Compteur ×1 ». */
export function counterLabel(c: { type: number; count: number }): string {
  return `${counterName(c.type)} ×${c.count}`;
}

/** Ligne d'une liste de compteurs : « Compteur Magie ×2 · Compteur ×1 ». */
export function countersLine(list: readonly { type: number; count: number }[]): string {
  return list.map(counterLabel).join(" · ");
}
