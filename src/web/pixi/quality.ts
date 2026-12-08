/**
 * Qualité graphique du plateau (réglages du duel, gardée dans le navigateur). Par défaut : « Moyenne » sur un écran
 * tactile (tablette), « Haute » ailleurs.
 */
export type QualityId = "haute" | "moyenne" | "basse";

export interface Quality {
  id: QualityId;
  name: string;
  /** Résolution maximale du dessin (1 = un point par pixel CSS ; l'écran peut en avoir 2 ou 3). */
  resolution: number;
  /** Images par seconde au plus (0 : autant que l'écran). */
  fps: number;
  /** Quantité de particules des animations, et de braises d'ambiance. */
  particles: number;
  embers: number;
  /** Finesse du tapis vivant : couches de brume (1 à 4) ; motif du thème seulement à partir de 2. */
  detail: number;
  /** Reflets sur les cartes (lumière au survol, holographique). */
  shine: boolean;
}

export const QUALITIES: Quality[] = [
  { id: "haute", name: "Haute", resolution: 2, fps: 0, particles: 1, embers: 1, detail: 4, shine: true },
  { id: "moyenne", name: "Moyenne", resolution: 1.25, fps: 45, particles: 0.55, embers: 0.5, detail: 2, shine: true },
  { id: "basse", name: "Basse", resolution: 1, fps: 30, particles: 0.3, embers: 0, detail: 1, shine: false },
];

const KEY = "ygo.quality";
let current: Quality = (() => {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* stockage indisponible */ }
  const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  return QUALITIES.find((q) => q.id === saved) ?? QUALITIES[coarse ? 1 : 0]!;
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
