/**
 * Entrée Cloudflare Workers (voir wrangler.jsonc et le README) :
 *   - le jeu compilé et les scripts Lua des cartes sont des fichiers statiques (dossier dist-cf/) ;
 *   - les routes /api/* et /data/pics|sounds/* passent par ce Worker (server/app.ts) ;
 *   - base des comptes : D1 (binding DB) ;
 *   - images des cartes, banlists et bruitages : R2 si un bucket est lié (binding BLOBS), sinon le cache de
 *     Cloudflare (et pas de bruitages).
 */
import { createApp } from "./app.ts";
import type { App, BlobStore, Db, Platform } from "./platform.ts";

// Types minimaux des services Cloudflare utilisés (évite d'imposer les types globaux des Workers au projet).
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
interface D1Database { prepare(sql: string): D1Statement }
interface R2Bucket {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
}
interface Fetcher { fetch(req: Request): Promise<Response> }
interface ExecutionContext { waitUntil(p: Promise<unknown>): void }

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BLOBS?: R2Bucket;
  [name: string]: unknown;
}

function d1(db: D1Database): Db {
  return {
    get: async <T>(sql: string, ...p: unknown[]) => (await db.prepare(sql).bind(...p).first<T>()) ?? undefined,
    all: async <T>(sql: string, ...p: unknown[]) => (await db.prepare(sql).bind(...p).all<T>()).results,
    run: async (sql: string, ...p: unknown[]) => { await db.prepare(sql).bind(...p).run(); },
  };
}

/** Stockage des images et banlists : R2 s'il est configuré, sinon le cache de Cloudflare (domaine personnalisé requis). */
function blobStore(env: Env): BlobStore {
  if (env.BLOBS) {
    const bucket = env.BLOBS;
    return {
      get: async (key) => { const o = await bucket.get(key); return o ? new Uint8Array(await o.arrayBuffer()) : null; },
      put: async (key, data, contentType) => { await bucket.put(key, data, { httpMetadata: { contentType } }); },
    };
  }
  const cacheKey = (key: string) => new Request(`https://ygo-duel.cache/${key}`);
  const cache = () => (globalThis as unknown as { caches: { default: Cache } }).caches.default;
  return {
    get: async (key) => { const r = await cache().match(cacheKey(key)); return r ? new Uint8Array(await r.arrayBuffer()) : null; },
    put: async (key, data, contentType) => {
      await cache().put(cacheKey(key), new Response(data as unknown as BodyInit, { headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=31536000" } }));
    },
  };
}

/** Banlists : à défaut de copie gardée, l'instantané publié avec le jeu (dist-cf/data/formats, voir scripts/build-cf.ts). */
function withSnapshot(store: BlobStore, assets: Fetcher): BlobStore {
  return {
    put: store.put,
    get: async (key) => {
      const kept = await store.get(key);
      if (kept || !/^formats\/[a-z]+\.json$/.test(key)) return kept;
      const r = await assets.fetch(new Request(`https://assets.local/data/${key}`));
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    },
  };
}

/** Les routes gardent un peu d'état en mémoire (téléchargements en cours, limites) : une instance par isolat. */
let app: App | null = null;
let context: ExecutionContext | null = null;

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    context = ctx;
    if (!app) {
      const platform: Platform = {
        env: (name) => (typeof env[name] === "string" ? (env[name] as string) : undefined),
        db: () => d1(env.DB),
        blobs: withSnapshot(blobStore(env), env.ASSETS),
        // Bruitages déposés à la main dans R2 (sounds/<nom>.mp3).
        sound: env.BLOBS ? async (name) => { const o = await env.BLOBS!.get(`sounds/${name}.mp3`); return o ? new Uint8Array(await o.arrayBuffer()) : null; } : undefined,
        waitUntil: (job) => { try { context?.waitUntil(job.catch(() => {})); } catch { /* requête déjà terminée */ } },
      };
      app = createApp(platform);
    }
    const path = new URL(req.url).pathname;
    if (path === "/healthz") return new Response("ok");
    const res = await app(req);
    if (res) return res;
    // Route serveur inconnue ou fichier de données absent : 404 (et non la page du jeu).
    if (path.startsWith("/api/") || path.startsWith("/data/")) return new Response(null, { status: 404 });
    return env.ASSETS.fetch(req);
  },
};
