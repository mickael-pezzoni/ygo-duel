/**
 * Entrée Cloudflare Workers (voir wrangler.jsonc et le README) :
 *   - le jeu compilé et les scripts Lua des cartes sont des fichiers statiques (dossier dist-cf/) ;
 *   - les routes /api/* et /data/pics|sounds/* passent par ce Worker (server/app.ts) ;
 *   - base des comptes : D1 (binding DB) ;
 *   - images des cartes, banlists et bruitages : R2 si un bucket est lié (binding BLOBS), sinon le cache de
 *     Cloudflare (et pas de bruitages) ;
 *   - parties en ligne : un Durable Object par partie (binding PARTIES, classe PartyRoomDO), WebSocket en veille
 *     (« hibernation ») quand personne ne joue.
 */
import { createApp } from "./app.ts";
import { PartyRoom, type Identity, type PartyConn, type PartyStore, type RoomState } from "./party.ts";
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
interface DurableObjectNamespace { idFromName(name: string): unknown; get(id: unknown): Fetcher }
interface CfWebSocket {
  accept(): void;
  send(text: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
}
interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
}
interface DurableObjectState {
  storage: DurableObjectStorage;
  acceptWebSocket(ws: CfWebSocket): void;
  getWebSockets(): CfWebSocket[];
  setWebSocketAutoResponse(pair: unknown): void;
}
declare const WebSocketPair: new () => { 0: CfWebSocket; 1: CfWebSocket };
declare const WebSocketRequestResponsePair: new (request: string, response: string) => unknown;

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BLOBS?: R2Bucket;
  PARTIES?: DurableObjectNamespace;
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
        authDb: () => env.DB,
        blobs: withSnapshot(blobStore(env), env.ASSETS),
        // Bruitages déposés à la main dans R2 (sounds/<nom>.mp3).
        sound: env.BLOBS ? async (name) => { const o = await env.BLOBS!.get(`sounds/${name}.mp3`); return o ? new Uint8Array(await o.arrayBuffer()) : null; } : undefined,
        partySocket: env.PARTIES ? async (req, code, id) => {
          const ns = env.PARTIES!;
          const headers = new Headers(req.headers);
          headers.set("x-party-code", code);
          headers.set("x-party-id", JSON.stringify(id));
          return ns.get(ns.idFromName(code)).fetch(new Request(req.url, { headers }));
        } : undefined,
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

/** Stockage d'une salle dans celui du Durable Object : l'état, et un coup par clé (« m:000042 »). */
function doStore(storage: DurableObjectStorage): PartyStore {
  const key = (i: number) => `m:${String(i).padStart(6, "0")}`;
  return {
    load: async () => (await storage.get<RoomState>("state")) ?? null,
    save: (s) => storage.put("state", s),
    moves: async () => [...(await storage.list<string>({ prefix: "m:" })).values()],
    append: (i, move) => storage.put(key(i), move),
    clearMoves: async () => {
      const keys = [...(await storage.list<string>({ prefix: "m:" })).keys()];
      for (let i = 0; i < keys.length; i += 128) await storage.delete(keys.slice(i, i + 128));
    },
  };
}

interface Attachment { code: string; seat: 0 | 1 | null; watcher?: string | null }

/**
 * Une partie en ligne. Les connexions sont confiées au runtime (hibernation) : l'objet peut être déchargé
 * entre deux messages, la salle est alors reconstruite d'après son stockage et les pièces jointes des connexions.
 */
export class PartyRoomDO {
  private room: PartyRoom | null = null;
  private readonly conns = new WeakMap<CfWebSocket, PartyConn>();

  constructor(private readonly ctx: DurableObjectState, private readonly env: Env) {
    // Battements de cœur du navigateur : réponse automatique, sans réveiller l'objet.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private conn(ws: CfWebSocket): PartyConn {
    let c = this.conns.get(ws);
    if (!c) {
      c = {
        get seat() { return (ws.deserializeAttachment() as Attachment | null)?.seat ?? null; },
        set seat(seat) { ws.serializeAttachment({ ...(ws.deserializeAttachment() as Attachment), seat }); },
        get watcher() { return (ws.deserializeAttachment() as Attachment | null)?.watcher ?? null; },
        set watcher(watcher) { ws.serializeAttachment({ ...(ws.deserializeAttachment() as Attachment), watcher }); },
        send: (text) => ws.send(text),
        close: (code, reason) => ws.close(code, reason),
      };
      this.conns.set(ws, c);
    }
    return c;
  }

  private roomFor(code: string): PartyRoom {
    this.room ??= new PartyRoom(code, {
      store: doStore(this.ctx.storage),
      db: async () => d1(this.env.DB),
      conns: () => this.ctx.getWebSockets().map((ws) => this.conn(ws)),
    });
    return this.room;
  }

  async fetch(req: Request): Promise<Response> {
    const code = req.headers.get("x-party-code") ?? "";
    const id = JSON.parse(req.headers.get("x-party-id") ?? "null") as Identity | null;
    if (!code || !id) return new Response(null, { status: 400 });
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ code, seat: null } satisfies Attachment);
    await this.roomFor(code).open(this.conn(server), id);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    const code = (ws.deserializeAttachment() as Attachment | null)?.code;
    if (code) await this.roomFor(code).message(this.conn(ws), message);
  }

  async webSocketClose(ws: CfWebSocket, code: number) {
    const room = (ws.deserializeAttachment() as Attachment | null)?.code;
    if (room) await this.roomFor(room).close(this.conn(ws));
    try { ws.close(code === 1005 ? 1000 : code, "fermée"); } catch { /* déjà fermée */ }
  }

  async webSocketError(ws: CfWebSocket) {
    const room = (ws.deserializeAttachment() as Attachment | null)?.code;
    if (room) await this.roomFor(room).close(this.conn(ws));
  }
}
