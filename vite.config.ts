import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { createApi } from "./server/api.ts";

// Le paquet npm généré par JSR ré-exporte avec `export *` et perd l'export par
// défaut createCore : on pointe directement vers son vrai fichier d'entrée.
const ocgcoreEntry = fileURLToPath(new URL("./node_modules/@n1xx1/ocgcore-wasm/dist/index.js", import.meta.url));

/** Routes serveur (scripts des cartes, images, sons, relais YGOPRODeck) : voir server/api.ts. */
function api(): Plugin {
  const handler = createApi({
    scripts: fileURLToPath(new URL("./data/CardScripts/", import.meta.url)),
    cache: fileURLToPath(new URL("./data/", import.meta.url)),
  });
  return {
    name: "ygo-api",
    configureServer: (server) => { server.middlewares.use(handler); },
    configurePreviewServer: (server) => { server.middlewares.use(handler); },
  };
}

export default defineConfig({
  plugins: [react(), api()],
  resolve: {
    alias: [{ find: /^@n1xx1\/ocgcore-wasm$/, replacement: ocgcoreEntry }],
  },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@n1xx1/ocgcore-wasm"] },
  build: { target: "es2022" },
});
