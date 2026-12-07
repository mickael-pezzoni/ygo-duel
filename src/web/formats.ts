/**
 * Formats de jeu : cartes autorisées, banlist et règles d'époque.
 * « Libre » : toutes les cartes, sans banlist, règles actuelles.
 * Les données (banlist, cartes autorisées) viennent de /api/format/<id> (voir server/routes.ts).
 */
export type FormatId = "libre" | "tcg" | "ocg" | "edison" | "goat";

/** Règles du moteur : Master Rule 5 (actuelles), Master Rule 1 (2008-2011), règles GOAT (2005). */
export type RulesId = "MR5" | "MR1" | "GOAT";

export interface FormatInfo {
  id: FormatId;
  label: string;
  /** Étiquette courte (boîte de deck). */
  short: string;
  description: string;
  rules: RulesId;
  /** Banlist et/ou liste de cartes à charger. */
  remote: boolean;
}

export const FORMATS: FormatInfo[] = [
  { id: "libre", label: "Libre", short: "Libre", description: "Toutes les cartes, sans banlist, règles actuelles.", rules: "MR5", remote: false },
  { id: "tcg", label: "TCG actuel", short: "TCG", description: "Banlist TCG en vigueur, règles actuelles (Master Rule 5).", rules: "MR5", remote: true },
  { id: "ocg", label: "OCG actuel", short: "OCG", description: "Banlist OCG (Japon) en vigueur, règles actuelles.", rules: "MR5", remote: true },
  { id: "edison", label: "Edison (2010)", short: "Edison", description: "Cartes sorties jusqu'en mars 2010, banlist de l'époque, Master Rule 1 (Synchro, pas de Xyz).", rules: "MR1", remote: true },
  { id: "goat", label: "GOAT (2005)", short: "GOAT", description: "Cartes sorties jusqu'en avril 2005, banlist de l'époque, règles de l'époque (ni Synchro ni Xyz).", rules: "GOAT", remote: true },
];

export const RULES_LABEL: Record<RulesId, string> = { MR5: "Master Rule 5", MR1: "Master Rule 1", GOAT: "règles GOAT" };

export const formatInfo = (id: FormatId | undefined): FormatInfo => FORMATS.find((f) => f.id === id) ?? FORMATS[0]!;

/** Données brutes servies par /api/format/<id>. */
export interface FormatPayload {
  id: FormatId;
  updated: string;
  /** [code, limite (0 interdite, 1 limitée, 2 semi-limitée), nom anglais] */
  banlist: [number, number, string][];
  /** Cartes autorisées [code, nom anglais], ou null : toutes. */
  pool: [number, string][] | null;
}
