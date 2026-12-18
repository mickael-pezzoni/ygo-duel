/**
 * Ce que le serveur attend de la plateforme qui le fait tourner. Deux implémentations :
 *   - server/node.ts   : Node (serveur de développement Vite, image Docker) — SQLite intégré, fichiers sur disque ;
 *   - server/worker.ts : Cloudflare Workers — D1, R2 ou cache de Cloudflare, fichiers statiques.
 * Le reste du serveur (server/app.ts et suivants) n'utilise que les API standard du web (Request, Response, fetch, crypto).
 */

/** Base SQL (SQLite) : requêtes préparées à paramètres positionnels (?). */
export interface Db {
  get<T>(sql: string, ...params: SqlValue[]): Promise<T | undefined>;
  all<T>(sql: string, ...params: SqlValue[]): Promise<T[]>;
  run(sql: string, ...params: SqlValue[]): Promise<void>;
}
export type SqlValue = string | number | null;

/** Petits fichiers gardés par le serveur (images des cartes, banlists) : clé du genre « pics/small/123.jpg ». */
export interface BlobStore {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
}

export interface Platform {
  /** Variables de configuration (ADMIN_EMAILS, RESEND_API_KEY…). */
  env(name: string): string | undefined;
  db(): Db;
  /** La même base, brute, pour Better Auth (server/auth.ts) : DatabaseSync de node:sqlite ou binding D1. */
  authDb(): unknown;
  blobs: BlobStore;
  /** Script Lua d'une carte ; absent : servi ailleurs (fichiers statiques). */
  script?(folder: "official" | "pre-release", file: string): Promise<string | null>;
  /** Bruitage déposé à la main ; absent : pas de sons. */
  sound?(name: string): Promise<Uint8Array | null>;
  /**
   * Plusieurs requêtes peuvent-elles attendre le même téléchargement en cours (et une file d'attente commune) ?
   * Oui sous Node. Non sur Cloudflare Workers : chaque requête doit faire ses propres entrées-sorties, sinon une
   * requête annulée fait échouer (ou bloque) celles qui l'attendaient.
   */
  sharedIo?: boolean;
  /**
   * Connexion temps réel à une partie en ligne (WebSocket) ; absent : traitée ailleurs (Node : événement « upgrade »).
   * Cloudflare : transmise au Durable Object de la partie.
   */
  partySocket?(req: Request, code: string, id: import("./party.ts").Identity): Promise<Response>;
  /** Travail à finir après la réponse (rafraîchissement en arrière-plan). */
  waitUntil(job: Promise<unknown>): void;
}

/** Routes du serveur : une réponse, ou null si la requête ne les concerne pas (fichiers du jeu). */
export type App = (req: Request) => Promise<Response | null>;
