/**
 * Serveur de production : sert le jeu compilé (dist/) et les routes du serveur (server/app.ts).
 * Aucune dépendance npm ; lancé directement par Node (types TypeScript effacés à la volée) :
 *
 *   node server/main.ts
 *
 * Variables d'environnement :
 *   PORT          port d'écoute (8080)
 *   DIST_DIR      jeu compilé (./dist)
 *   SCRIPTS_DIR   clone de ProjectIgnis/CardScripts (./data/CardScripts)
 *   CACHE_DIR     dossier inscriptible : images des cartes, formats, sons (./data)
 *   DB_PATH       base SQLite des comptes (<CACHE_DIR>/ygo.sqlite)
 *   RESEND_API_KEY, MAIL_FROM  envoi des codes de connexion (voir server/accounts.ts)
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { nodeHandler } from "./node.ts";

const ROOT = resolve(import.meta.dirname, "..");
const PORT = Number(process.env.PORT ?? 8080);
const DIST = resolve(process.env.DIST_DIR ?? join(ROOT, "dist"));
const api = nodeHandler({
  scripts: resolve(process.env.SCRIPTS_DIR ?? join(ROOT, "data/CardScripts")),
  cache: resolve(process.env.CACHE_DIR ?? join(ROOT, "data")),
  db: process.env.DB_PATH ? resolve(process.env.DB_PATH) : undefined,
});

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".cdb": "application/octet-stream",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".wasm", ".cdb", ".webmanifest"]);

/** Fichiers lus (et compressés) une seule fois : le contenu de dist/ ne change pas pendant que le serveur tourne. */
const files = new Map<string, Promise<{ raw: Buffer; gz: Buffer | null; etag: string } | null>>();
function load(path: string) {
  let job = files.get(path);
  if (!job) {
    job = (async () => {
      const s = await stat(path).catch(() => null);
      if (!s?.isFile()) return null;
      const raw = await readFile(path);
      const gz = COMPRESSIBLE.has(extname(path)) && raw.length > 1024 ? gzipSync(raw, { level: 6 }) : null;
      return { raw, gz, etag: `"${createHash("sha1").update(raw).digest("base64url").slice(0, 16)}"` };
    })();
    files.set(path, job);
    void job.then((f) => { if (!f) files.delete(path); });
  }
  return job;
}

const server = createServer((req, res) => {
  if (req.url === "/healthz") { res.end("ok"); return; }
  api(req, res, async () => {
    // Hors API : fichiers du jeu, en lecture seule.
    if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 405; res.end(); return; }
    let path = decodeURIComponent((req.url ?? "/").split("?")[0]!);
    let file = normalize(join(DIST, path));
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.statusCode = 403; res.end(); return; }
    let hit = path.endsWith("/") ? null : await load(file);
    // Routes de l'application (/decks…) : c'est index.html qui s'en charge.
    if (!hit && !extname(path)) { file = join(DIST, "index.html"); path = "/index.html"; hit = await load(file); }
    if (!hit) { res.statusCode = 404; res.end(); return; }
    res.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
    // Fichiers de Vite (nom avec empreinte) : gardés indéfiniment ; le reste : revalidé.
    res.setHeader("Cache-Control", path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("ETag", hit.etag);
    if (req.headers["if-none-match"] === hit.etag) { res.statusCode = 304; res.end(); return; }
    const gzip = hit.gz && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    if (gzip) res.setHeader("Content-Encoding", "gzip");
    const body = gzip ? hit.gz! : hit.raw;
    res.setHeader("Content-Length", body.length);
    res.end(req.method === "HEAD" ? undefined : body);
  });
});

// Parties en ligne : connexions WebSocket.
server.on("upgrade", (req, socket, head) => { if (!api.upgrade(req, socket, head)) socket.destroy(); });

server.listen(PORT, () => console.log(`ygo-duel : http://localhost:${PORT}`));
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
