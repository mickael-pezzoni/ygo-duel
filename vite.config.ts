import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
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

export default defineConfig({
  plugins: [react(), cardScripts()],
  resolve: {
    alias: [{ find: /^@n1xx1\/ocgcore-wasm$/, replacement: ocgcoreEntry }],
  },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@n1xx1/ocgcore-wasm"] },
  build: { target: "es2022" },
});
