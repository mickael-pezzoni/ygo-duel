/**
 * Liens entre une carte et les monstres de l'Extra Deck, déduits du texte français :
 * la ligne de matériaux (« "Dragon du Tonnerre" + "Dragon du Tonnerre" », « 2 monstres de Niveau 4 »,
 * « 1 monstre TERRE »…) et les noms cités ailleurs dans l'effet.
 */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import type { CardMeta } from "../protocol.ts";
import { ATTRIBUTES, RACES } from "./text.ts";

export const EXTRA_TYPES = OcgType.FUSION | OcgType.SYNCHRO | OcgType.XYZ | OcgType.LINK;
export const isExtraType = (type: number) => (type & EXTRA_TYPES) !== 0;
const isMonsterType = (type: number) => (type & OcgType.MONSTER) !== 0;

export interface Link {
  /** Lien fort : la carte est nommée (nom ou archétype) ; faible : elle remplit une condition générique. */
  strong: boolean;
  reason: string;
}

/** Ligne de matériaux d'un monstre de l'Extra Deck (première ligne qui n'est pas une parenthèse). */
export function materialsLine(card: CardMeta): string {
  if (!isExtraType(card.type)) return "";
  return card.desc.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("(")) ?? "";
}

const quoted = (text: string) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]!.trim());

/** Noms cités dans une ligne de matériaux ; `group` : précédé d'un nombre (« 1 "HÉROS" », « 2 monstres "X" ») = archétype. */
const materialNames = (line: string) => [...line.matchAll(/"([^"]+)"/g)].map((m) => ({
  name: m[1]!.trim(),
  group: /\d\+?\s*(?:monstres?\s*)?$/.test(line.slice(Math.max(0, m.index! - 14), m.index!)),
}));

/** Noms sous lesquels la carte compte : son nom, « toujours traitée comme "X" », « le nom de cette carte devient "X" ». */
function namesOf(card: CardMeta): string[] {
  const aliases = [...card.desc.matchAll(/(?:traitée comme|nom de cette carte devient) "([^"]+)"/g)].map((m) => m[1]!);
  return [card.name, ...aliases];
}

/** Pourquoi `card` est liée au monstre de l'Extra Deck `extra` (null si aucun lien). */
export function linkBetween(card: CardMeta, extra: CardMeta): Link | null {
  if (card.code === extra.code) return null;
  const line = materialsLine(extra);
  const rest = extra.desc.slice(extra.desc.indexOf(line) + line.length);
  const names = namesOf(card);
  // 1. Nommée comme matériel (nom exact ou archétype contenu dans le nom).
  for (const { name: q, group } of materialNames(line)) {
    if (names.includes(q)) return { strong: true, reason: q === card.name ? "Matériel nommé" : `Matériel nommé : compte comme « ${q} »` };
    if (group && names.some((n) => n.includes(q))) return { strong: true, reason: `Matériel de l'archétype « ${q} »` };
  }
  // 2. Citée dans l'effet.
  for (const q of quoted(rest)) {
    if (names.includes(q)) return { strong: true, reason: "Mentionne cette carte dans son effet" };
  }
  if (!isMonsterType(card.type)) return null;
  // 3. Conditions génériques de la ligne de matériaux.
  const level = card.level & 0xff;
  const xyz = line.match(/(\d+)\+? monstres? de Niveau (\d+)/);
  if (extra.type & OcgType.XYZ && xyz && !(card.type & (OcgType.XYZ | OcgType.LINK)) && Number(xyz[2]) === level) {
    return { strong: false, reason: `Xyz : ${xyz[1]} monstres de Niveau ${level}` };
  }
  const attr = ATTRIBUTES[card.attribute];
  if (attr && new RegExp(`monstres? ${attr}(?![\\p{L}])`, "u").test(line)) return { strong: false, reason: `Matériel : monstre ${attr}` };
  const race = RACES.find(([bit]) => card.race & bit)?.[1];
  if (race && new RegExp(`monstres? ${race}(?![\\p{L}-])`, "u").test(line)) return { strong: false, reason: `Matériel : monstre ${race}` };
  if (extra.type & OcgType.SYNCHRO && /Syntoniseur/.test(line) && !(card.type & (OcgType.XYZ | OcgType.LINK))) {
    const target = extra.level & 0xff;
    if (level > 0 && level < target) {
      return { strong: false, reason: card.type & OcgType.TUNER
        ? `Synchro Niveau ${target} : peut servir de Syntoniseur`
        : `Synchro Niveau ${target} : peut servir de non-Syntoniseur` };
    }
  }
  return null;
}

export interface Linked { card: CardMeta; link: Link }

/** Monstres de l'Extra Deck liés à `card`, les liens forts d'abord. */
export function linkedExtra(card: CardMeta, extra: CardMeta[]): Linked[] {
  const seen = new Set<number>();
  const out: Linked[] = [];
  for (const e of extra) {
    if (seen.has(e.code)) continue;
    seen.add(e.code);
    const link = linkBetween(card, e);
    if (link) out.push({ card: e, link });
  }
  return out.sort((a, b) => Number(b.link.strong) - Number(a.link.strong));
}
