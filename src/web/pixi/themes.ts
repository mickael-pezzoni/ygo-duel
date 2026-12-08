/**
 * Thèmes du tapis : couleurs du fond, de la brume, des veines et du cercle, et braises d'ambiance.
 * Choisi dans les réglages (gardé dans le navigateur) ; une Magie de Terrain active le remplace par une ambiance
 * tirée des couleurs de son illustration.
 */
type RGB = [number, number, number];

export interface MatTheme {
  id: string;
  name: string;
  /** Fond : haut (adversaire), milieu, bas (vous). */
  top: RGB;
  mid: RGB;
  bot: RGB;
  /** Brume : teinte côté adversaire et de votre côté, intensité. */
  mistOpp: RGB;
  mistMe: RGB;
  mist: number;
  /** Motif animé du tapis : 0 losanges, 1 feuillage, 2 lave, 3 eau, 4 étoiles. */
  style: number;
  veinOpp: RGB;
  veinMe: RGB;
  circle: RGB;
  /** Particules d'ambiance : couleurs, vitesse de montée, scintillement (étoiles), quantité relative. */
  embers: { colors: [number, number]; speed: number; twinkle: boolean; amount: number };
}

const hex = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

export const THEMES: MatTheme[] = [
  {
    id: "arcane", style: 0, name: "Arcane",
    top: [0.15, 0.088, 0.1], mid: [0.075, 0.16, 0.128], bot: [0.07, 0.125, 0.205],
    mistOpp: [1, 0.55, 0.45], mistMe: [0.45, 0.8, 1], mist: 0.16,
    veinOpp: [1, 0.55, 0.45], veinMe: [0.42, 0.78, 1], circle: [1, 0.82, 0.37],
    embers: { colors: [0xff9a45, 0x4fb3ff], speed: 1, twinkle: false, amount: 1 },
  },
  {
    id: "foret", style: 1, name: "Forêt",
    top: [0.07, 0.11, 0.06], mid: [0.06, 0.15, 0.08], bot: [0.05, 0.13, 0.1],
    mistOpp: [0.75, 0.95, 0.45], mistMe: [0.45, 1, 0.7], mist: 0.2,
    veinOpp: [0.85, 1, 0.5], veinMe: [0.5, 1, 0.75], circle: [0.75, 1, 0.55],
    embers: { colors: [0xd8ff6a, 0x9dffb0], speed: 0.35, twinkle: true, amount: 0.9 },
  },
  {
    id: "volcan", style: 2, name: "Volcan",
    top: [0.16, 0.04, 0.03], mid: [0.11, 0.05, 0.04], bot: [0.09, 0.06, 0.06],
    mistOpp: [1, 0.4, 0.1], mistMe: [1, 0.55, 0.15], mist: 0.3,
    veinOpp: [1, 0.35, 0.1], veinMe: [1, 0.6, 0.2], circle: [1, 0.5, 0.15],
    embers: { colors: [0xff6a1a, 0xffb347], speed: 2.2, twinkle: false, amount: 1.6 },
  },
  {
    id: "ocean", style: 3, name: "Océan",
    top: [0.03, 0.08, 0.14], mid: [0.02, 0.12, 0.16], bot: [0.02, 0.09, 0.2],
    mistOpp: [0.35, 0.85, 1], mistMe: [0.3, 0.7, 1], mist: 0.24,
    veinOpp: [0.4, 0.9, 1], veinMe: [0.35, 0.75, 1], circle: [0.55, 0.95, 1],
    embers: { colors: [0xbfefff, 0x6fd3ff], speed: 0.8, twinkle: false, amount: 1.1 },
  },
  {
    id: "cosmos", style: 4, name: "Cosmos",
    top: [0.06, 0.03, 0.1], mid: [0.04, 0.03, 0.09], bot: [0.03, 0.04, 0.12],
    mistOpp: [0.95, 0.35, 0.9], mistMe: [0.45, 0.45, 1], mist: 0.26,
    veinOpp: [1, 0.5, 0.95], veinMe: [0.6, 0.6, 1], circle: [0.85, 0.7, 1],
    embers: { colors: [0xffffff, 0xc9b8ff], speed: 0, twinkle: true, amount: 1.8 },
  },
];

const KEY = "ygo.terrain";
let current: MatTheme = (() => {
  try { return THEMES.find((t) => t.id === localStorage.getItem(KEY)) ?? THEMES[0]!; } catch { return THEMES[0]!; }
})();
const listeners = new Set<(t: MatTheme) => void>();

export const matTheme = () => current;
export function setMatTheme(id: string) {
  current = THEMES.find((t) => t.id === id) ?? THEMES[0]!;
  try { localStorage.setItem(KEY, current.id); } catch { /* stockage indisponible */ }
  for (const fn of listeners) fn(current);
}
export function onMatTheme(fn: (t: MatTheme) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Ambiance tirée de la couleur moyenne d'une illustration (Magie de Terrain). */
export function themeFromColor(avg: RGB, base: MatTheme): MatTheme {
  const max = Math.max(...avg, 0.001);
  const c: RGB = [avg[0] / max, avg[1] / max, avg[2] / max]; // teinte pure, pleine luminosité
  const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
  const light = mix(c, [1, 1, 1], 0.35);
  const toHex = (a: RGB) => (Math.round(a[0] * 255) << 16) | (Math.round(a[1] * 255) << 8) | Math.round(a[2] * 255);
  return {
    ...base,
    id: "field", style: 0, name: "Magie de Terrain",
    top: mix(scale(c, 0.13), hex(0x2a1010), 0.3), mid: scale(c, 0.15), bot: mix(scale(c, 0.13), hex(0x0f1a30), 0.3),
    mistOpp: light, mistMe: light, mist: 0.26,
    veinOpp: light, veinMe: light, circle: light,
    embers: { colors: [toHex(light), toHex(mix(c, [1, 1, 1], 0.7))], speed: 0.9, twinkle: false, amount: 1.2 },
  };
}

/** Couleur moyenne d'une image (réduite à quelques pixels). */
export function averageColor(source: CanvasImageSource): RGB | null {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(source, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data;
    let r = 0, gr = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      // Les pixels très sombres ou très clairs disent peu de la couleur dominante.
      const lum = d[i]! + d[i + 1]! + d[i + 2]!;
      if (lum < 60 || lum > 700) continue;
      r += d[i]!; gr += d[i + 1]!; b += d[i + 2]!; n++;
    }
    if (!n) return null;
    return [r / n / 255, gr / n / 255, b / n / 255];
  } catch {
    return null;
  }
}
