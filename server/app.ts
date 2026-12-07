/**
 * Toutes les routes du serveur, quelle que soit la plateforme (Node ou Cloudflare, voir server/platform.ts) :
 * contenu (server/routes.ts) et comptes joueurs (server/accounts.ts).
 */
import { accounts } from "./accounts.ts";
import type { App, Platform } from "./platform.ts";
import { contentRoutes } from "./routes.ts";

export function createApp(platform: Platform): App {
  const routes = [...contentRoutes(platform), accounts(platform)];
  return async (req) => {
    for (const route of routes) {
      const res = await route(req);
      if (res) return res;
    }
    return null;
  };
}
