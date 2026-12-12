/**
 * Toutes les routes du serveur, quelle que soit la plateforme (Node ou Cloudflare, voir server/platform.ts) :
 * contenu (server/routes.ts), comptes joueurs (server/accounts.ts), parties en ligne et amis (server/parties.ts),
 * historique des parties et replays (server/matches.ts).
 */
import { accountsService, type Accounts } from "./accounts.ts";
import { matchesService } from "./matches.ts";
import { partiesService, type Parties } from "./parties.ts";
import type { App, Platform } from "./platform.ts";
import { contentRoutes } from "./routes.ts";

export interface Services {
  app: App;
  accounts: Accounts;
  parties: Parties;
}

export function createServices(platform: Platform): Services {
  const accounts = accountsService(platform);
  const parties = partiesService(platform, accounts);
  const routes = [...contentRoutes(platform), accounts.app, parties.app, matchesService(accounts)];
  const app: App = async (req) => {
    for (const route of routes) {
      const res = await route(req);
      if (res) return res;
    }
    return null;
  };
  return { app, accounts, parties };
}

export function createApp(platform: Platform): App {
  return createServices(platform).app;
}
