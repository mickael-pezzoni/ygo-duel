import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { nodeHandler } from "./server/node.ts";

// Le paquet npm généré par JSR ré-exporte avec `export *` et perd l'export par
// défaut createCore : on pointe directement vers son vrai fichier d'entrée.
const ocgcoreEntry = fileURLToPath(new URL("./node_modules/@n1xx1/ocgcore-wasm/dist/index.js", import.meta.url));

// Réglages des comptes (administrateurs, envoi des e-mails) : .env.local, jamais versionné.
const env = loadEnv("development", fileURLToPath(new URL(".", import.meta.url)), "");
for (const key of ["ADMIN_EMAILS", "RESEND_API_KEY", "MAIL_FROM", "APP_URL", "DB_PATH"]) {
  if (env[key] && !process.env[key]) process.env[key] = env[key];
}

/** Routes serveur (scripts des cartes, images, relais YGOPRODeck, comptes, parties en ligne) : voir server/app.ts. */
function api(): Plugin {
  const handler = nodeHandler({
    scripts: fileURLToPath(new URL("./data/CardScripts/", import.meta.url)),
    cache: fileURLToPath(new URL("./data/", import.meta.url)),
    db: process.env.DB_PATH,
  });
  return {
    name: "ygo-api",
    configureServer: (server) => {
      server.middlewares.use(handler);
      // Parties en ligne : WebSocket (la connexion de rechargement à chaud de Vite n'est pas concernée).
      server.httpServer?.on("upgrade", handler.upgrade);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(handler);
      server.httpServer.on("upgrade", handler.upgrade);
    },
  };
}

export default defineConfig({
  plugins: [react(), api()],
  resolve: {
    alias: [{ find: /^@n1xx1\/ocgcore-wasm$/, replacement: ocgcoreEntry }],
  },
  worker: { format: "es" },
  // Build Cloudflare et état local de Wrangler : rien à surveiller.
  server: { watch: { ignored: ["**/dist-cf/**", "**/.wrangler/**"] } },
  optimizeDeps: { exclude: ["@n1xx1/ocgcore-wasm"] },
  build: { target: "es2022" },
});
