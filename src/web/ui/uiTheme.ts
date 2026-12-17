/**
 * Couleur des écrans hors duel (accueil, IA, en ligne, decks, historique), au choix du joueur.
 * Mémorisée dans localStorage ; le plateau de duel n'est pas concerné. Les couleurs sont dans shell.css (data-ui).
 */
export type UiTheme = "pourpre" | "nuit" | "cramoisi" | "glacier" | "jade";

export const UI_THEMES: { id: UiTheme; name: string; swatch: string; accent: string }[] = [
  { id: "pourpre", name: "Pourpre", swatch: "#2a1a40", accent: "#d9ad55" },
  { id: "nuit", name: "Nuit", swatch: "#121826", accent: "#d9ad55" },
  { id: "cramoisi", name: "Cramoisi", swatch: "#3a1416", accent: "#d9ad55" },
  { id: "glacier", name: "Glacier", swatch: "#10243c", accent: "#4cc3ff" },
  { id: "jade", name: "Jade", swatch: "#0f2b22", accent: "#3ed6a0" },
];

const KEY = "ygo.uiTheme";

export function loadUiTheme(): UiTheme {
  try {
    const saved = localStorage.getItem(KEY);
    if (UI_THEMES.some((t) => t.id === saved)) return saved as UiTheme;
  } catch { /* stockage indisponible */ }
  return "pourpre";
}

export function saveUiTheme(theme: UiTheme): void {
  try { localStorage.setItem(KEY, theme); } catch { /* stockage indisponible */ }
}
