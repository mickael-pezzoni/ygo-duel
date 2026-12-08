/**
 * Qualité graphique du plateau (réglages du duel, gardée dans le navigateur). Par défaut : « Moyenne » sur un écran
 * tactile (tablette), « Haute » ailleurs.
 */
export type QualityId = "haute" | "moyenne" | "basse" | "essentiel";

export interface Quality {
  id: QualityId;
  name: string;
  /** Résolution maximale du dessin (1 = un point par pixel CSS ; l'écran peut en avoir 2 ou 3). Cartes et textes
   *  restent nets à toutes les qualités. */
  resolution: number;
  /**
   * Tapis vivant (le plus coûteux) : null, calculé à pleine résolution à chaque image ; sinon calculé à part, à
   * cette résolution, une image sur `every`, puis agrandi (il est flou par nature, ça ne se voit pas).
   * every = 0 : tapis fixe (pas d'animation), redessiné seulement quand il change (tour, thème, Magie de Terrain).
   */
  mat: { resolution: number; every: number } | null;
  /** Images par seconde au plus (0 : autant que l'écran). */
  fps: number;
  /** Quantité de particules des animations, et de braises d'ambiance. */
  particles: number;
  embers: number;
  /** Finesse du tapis vivant : couches de brume (1 à 4) ; motif du thème seulement à partir de 2. */
  detail: number;
  /** Reflets sur les cartes (lumière au survol, holographique). */
  shine: boolean;
  /**
   * Essentiel : rien ne bouge. Pas d'animations des actions (déplacements, invocations, attaques…), pas de halos
   * qui pulsent, pas de secousses ni d'inclinaison ; les cartes vont directement à leur place.
   */
  still: boolean;
}

export const QUALITIES: Quality[] = [
  { id: "haute", name: "Haute", resolution: 2, mat: null, fps: 0, particles: 1, embers: 1, detail: 4, shine: true, still: false },
  { id: "moyenne", name: "Moyenne", resolution: 2, mat: { resolution: 0.75, every: 1 }, fps: 45, particles: 0.55, embers: 0.5, detail: 2, shine: true, still: false },
  { id: "basse", name: "Basse", resolution: 2, mat: { resolution: 0.6, every: 0 }, fps: 30, particles: 0.3, embers: 0, detail: 1, shine: false, still: false },
  { id: "essentiel", name: "Essentiel", resolution: 2, mat: { resolution: 0.6, every: 0 }, fps: 30, particles: 0, embers: 0, detail: 1, shine: false, still: true },
];

const KEY = "ygo.quality";
let current: Quality = (() => {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* stockage indisponible */ }
  const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  // Ancien réglage « Animations » coupé : il est remplacé par la qualité Essentiel.
  let noAnim = false;
  try { noAnim = localStorage.getItem("ygo.animations") === "off"; } catch { /* stockage indisponible */ }
  return QUALITIES.find((q) => q.id === saved) ?? (noAnim ? QUALITIES[3]! : QUALITIES[coarse ? 1 : 0]!);
})();
const listeners = new Set<(q: Quality) => void>();

export const quality = () => current;
export function setQuality(id: QualityId) {
  current = QUALITIES.find((q) => q.id === id) ?? QUALITIES[0]!;
  try { localStorage.setItem(KEY, current.id); } catch { /* stockage indisponible */ }
  for (const fn of listeners) fn(current);
}
export function onQuality(fn: (q: Quality) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
