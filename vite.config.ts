import { fileURLToPath } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Connect, type Plugin } from "vite";

// Le paquet npm généré par JSR ré-exporte avec `export *` et perd l'export par
// défaut createCore : on pointe directement vers son vrai fichier d'entrée.
const ocgcoreEntry = fileURLToPath(new URL("./node_modules/@n1xx1/ocgcore-wasm/dist/index.js", import.meta.url));

const SCRIPTS_DIR = fileURLToPath(new URL("./data/CardScripts/", import.meta.url));

/**
 * Sert /data/scripts/<official|pre-release>/cXXXX.lua depuis data/CardScripts :
 * le worker y récupère à la demande les scripts des cartes des decks importés.
 */
function cardScripts(): Plugin {
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    const match = /^\/data\/scripts\/(official|pre-release)\/(c\d+\.lua)$/.exec(req.url?.split("?")[0] ?? "");
    if (!match) return next();
    try {
      const source = await readFile(normalize(join(SCRIPTS_DIR, match[1]!, match[2]!)), "utf8");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(source);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  };
  return {
    name: "card-scripts",
    configureServer: (server) => { server.middlewares.use(middleware); },
    configurePreviewServer: (server) => { server.middlewares.use(middleware); },
  };
}

const PICS_DIR = fileURLToPath(new URL("./data/pics/", import.meta.url));
const PIC_SOURCES = {
  small: "https://images.ygoprodeck.com/images/cards_small/",
  full: "https://images.ygoprodeck.com/images/cards/",
} as const;

/**
 * Sert /data/pics/<small|full>/<code>.jpg : image prise dans le cache local
 * data/pics/, ou téléchargée une seule fois depuis la banque d'images de
 * YGOPRODeck (qui demande qu'on héberge ses propres copies) puis mise en cache.
 */
function cardPictures(): Plugin {
  const pending = new Map<string, Promise<Buffer | null>>();
  let active = 0;
  const waiters: (() => void)[] = [];
  // Au plus 4 téléchargements simultanés, pour rester poli avec le serveur d'images.
  const limited = async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= 4) await new Promise<void>((r) => waiters.push(r));
    active++;
    try { return await job(); } finally { active--; waiters.shift()?.(); }
  };
  const fetchPicture = (size: keyof typeof PIC_SOURCES, code: string) => {
    const key = `${size}/${code}`;
    let job = pending.get(key);
    if (!job) {
      const file = join(PICS_DIR, size, `${code}.jpg`);
      job = readFile(file).catch(() => limited(async () => {
        const res = await fetch(`${PIC_SOURCES[size]}${code}.jpg`, { headers: { "User-Agent": "ygo-duel-local" } });
        if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
        const data = Buffer.from(await res.arrayBuffer());
        await mkdir(join(PICS_DIR, size), { recursive: true });
        await writeFile(file, data);
        return data;
      })).catch(() => null);
      pending.set(key, job);
      void job.then((data) => { if (!data) pending.delete(key); });
    }
    return job;
  };
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    const match = /^\/data\/pics\/(small|full)\/(\d+)\.jpg$/.exec(req.url?.split("?")[0] ?? "");
    if (!match) return next();
    const data = await fetchPicture(match[1] as keyof typeof PIC_SOURCES, match[2]!);
    if (!data) { res.statusCode = 404; res.end(); return; }
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.end(data);
  };
  return {
    name: "card-pictures",
    configureServer: (server) => { server.middlewares.use(middleware); },
    configurePreviewServer: (server) => { server.middlewares.use(middleware); },
  };
}

export default defineConfig({
  plugins: [react(), cardScripts(), cardPictures()],
  resolve: {
    alias: [{ find: /^@n1xx1\/ocgcore-wasm$/, replacement: ocgcoreEntry }],
  },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@n1xx1/ocgcore-wasm"] },
  build: { target: "es2022" },
});
