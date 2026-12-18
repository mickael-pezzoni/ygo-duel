/**
 * Plateforme Node (serveur de développement Vite, image Docker) : base node:sqlite, fichiers sur disque,
 * et adaptateur entre le serveur HTTP de Node et les routes écrites en Request/Response.
 */
import { mkdirSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { createServices } from "./app.ts";
import { acceptWebSocket } from "./nodeWs.ts";
import type { PartyConn } from "./party.ts";
import { localRooms, PARTY_CODE } from "./parties.ts";
import type { Duplex } from "node:stream";
import type { Db, Platform } from "./platform.ts";

export interface NodeDirs {
  /** Clone de ProjectIgnis/CardScripts (sous-dossiers official/ et pre-release/). */
  scripts: string;
  /** Dossier inscriptible : pics/, sounds/, formats/ et la base des comptes. */
  cache: string;
  /** Base SQLite des comptes (défaut : <cache>/ygo.sqlite). */
  db?: string;
}

function sqlite(path: string): { db: Db; raw: DatabaseSync } {
  mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const args = (p: unknown[]) => p as SQLInputValue[];
  const db: Db = {
    get: async <T>(sql: string, ...p: unknown[]) => raw.prepare(sql).get(...args(p)) as T | undefined,
    all: async <T>(sql: string, ...p: unknown[]) => raw.prepare(sql).all(...args(p)) as T[],
    run: async (sql: string, ...p: unknown[]) => { raw.prepare(sql).run(...args(p)); },
  };
  return { db, raw };
}

/** Chemin sous `root` uniquement (pas de « ../ »). */
const inside = (root: string, rel: string) => {
  const full = normalize(join(root, rel));
  return full.startsWith(resolve(root) + sep) ? full : null;
};

export function nodePlatform(dirs: NodeDirs, env: Record<string, string | undefined> = process.env): Platform {
  let base: ReturnType<typeof sqlite> | null = null;
  const open = () => (base ??= sqlite(dirs.db ?? join(dirs.cache, "ygo.sqlite")));
  return {
    env: (name) => env[name],
    db: () => open().db,
    authDb: () => open().raw,
    blobs: {
      get: async (key) => {
        const file = inside(dirs.cache, key);
        const data = file ? await readFile(file).catch(() => null) : null;
        return data ? new Uint8Array(data) : null;
      },
      put: async (key, data) => {
        const file = inside(dirs.cache, key);
        if (!file) return;
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, data);
      },
    },
    script: async (folder, file) => readFile(join(dirs.scripts, folder, file), "utf8").catch(() => null),
    sound: async (name) => { const b = await readFile(join(dirs.cache, "sounds", `${name}.mp3`)).catch(() => null); return b ? new Uint8Array(b) : null; },
    sharedIo: true,
    waitUntil: (job) => { void job.catch(() => {}); },
  };
}

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
/** Demande de passage en WebSocket (événement « upgrade » du serveur HTTP) : traitée si elle concerne une partie. */
type Upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean;

/** Requête Node → Request standard. */
function toRequest(req: IncomingMessage, withBody: boolean): Request {
  const encrypted = (req.socket as { encrypted?: boolean }).encrypted === true;
  const url = `${encrypted ? "https" : "http"}://${req.headers.host ?? "localhost"}${req.url ?? "/"}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || k.startsWith(":")) continue;
    headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  }
  // Adresse du client vue par Node (en-tête interne : celui envoyé par le client est remplacé).
  headers.delete("cf-connecting-ip");
  headers.set("x-client-ip", req.socket.remoteAddress ?? "");
  const hasBody = withBody && req.method !== "GET" && req.method !== "HEAD" && (req.url ?? "").startsWith("/api/");
  return new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
    ...(hasBody ? { duplex: "half" } : {}),
  } as RequestInit);
}

/**
 * Branche les routes du serveur sur un serveur HTTP Node (ou un middleware Connect, comme celui de Vite).
 * `upgrade` : à brancher sur l'événement « upgrade » du serveur HTTP (parties en ligne).
 */
export function nodeHandler(dirs: NodeDirs): Middleware & { upgrade: Upgrade } {
  const { app, parties } = createServices(nodePlatform(dirs));
  const rooms = localRooms(parties.db);
  const handler: Middleware = (req, res, next) => {
    void (async () => {
      const response = await app(toRequest(req, true));
      if (!response) return next();
      res.statusCode = response.status;
      response.headers.forEach((value, key) => { if (key !== "set-cookie") res.setHeader(key, value); });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader("Set-Cookie", cookies);
      const body = response.body ? Buffer.from(await response.arrayBuffer()) : null;
      if (body) res.setHeader("Content-Length", body.length);
      res.end(req.method === "HEAD" ? undefined : body);
    })().catch((err) => {
      console.error("[serveur]", err);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  };
  const upgrade: Upgrade = (req, socket) => {
    const m = /^\/api\/parties\/([A-Z0-9]{6})\/ws(?:\?|$)/.exec(req.url ?? "");
    if (!m) return false;
    const code = m[1]!;
    const refuse = (status: number) => { socket.end(`HTTP/1.1 ${status} Refus\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
    void (async () => {
      if (!PARTY_CODE.test(code)) return refuse(404);
      const id = await parties.identity(toRequest(req, false));
      if (id instanceof Response) return refuse(id.status);
      if (!(await (await parties.db()).get("SELECT 1 AS x FROM parties WHERE code = ?", code))) return refuse(404);
      const ws = acceptWebSocket(req, socket);
      if (!ws) return refuse(400);
      const { room, conns } = rooms.get(code);
      const conn: PartyConn = { seat: null, watcher: null, send: (t) => ws.send(t), close: (c, r) => ws.close(c, r) };
      conns.add(conn);
      ws.onMessage = (text) => { void room.message(conn, text); };
      ws.onClose = () => {
        void room.close(conn).finally(() => { conns.delete(conn); rooms.release(code); });
      };
      await room.open(conn, id);
    })().catch((err) => {
      console.error("[parties]", err);
      socket.destroy();
    });
    return true;
  };
  return Object.assign(handler, { upgrade });
}
