# Déploiement

Deux façons de mettre le jeu en ligne : une image Docker (Node seul) ou Cloudflare Workers.

## Docker

```bash
docker compose up -d --build      # ou : docker build -t ygo-duel . && docker run -p 8080:8080 -v ygo-cache:/app/cache ygo-duel
```

L'image télécharge elle-même les données (CardScripts, cards.cdb, textes français), compile le jeu
et le sert avec `server/main.ts` (Node seul, sans dépendance) sur le port `PORT` (8080). Les routes
serveur (scripts des cartes, images, relais YGOPRODeck, formats, comptes) sont dans `server/` (`app.ts`), partagées
avec le serveur de développement. Le volume `/app/cache` garde les images des cartes et les banlists ;
les sons se déposent dans `/app/cache/sounds/*.mp3` (jamais inclus dans l'image). Santé : `GET /healthz`.
Sans Docker : `npm run build && node server/main.ts` (Node ≥ 22.18).

## Cloudflare (Workers)

Le même serveur tourne aussi sur Cloudflare : les routes (`server/app.ts`) n'utilisent que les API du web,
et deux adaptateurs les branchent — `server/node.ts` (Vite, Docker : SQLite, fichiers sur disque) et
`server/worker.ts` (Cloudflare : base D1, images en cache ou dans R2). Le jeu compilé et les scripts Lua
des cartes sont publiés comme fichiers statiques (`npm run build:cf` prépare `dist-cf/`, ~14 000 fichiers).

Première mise en place :

```bash
npx wrangler login                       # autorise Wrangler sur votre compte Cloudflare
npx wrangler d1 create ygo-duel          # son database_id va dans wrangler.jsonc (binding DB)
# dans wrangler.jsonc : vars MAIL_FROM (et APP_URL une fois l'adresse connue)
npx wrangler secret put RESEND_API_KEY   # clé Resend, chiffrée chez Cloudflare
npx wrangler secret put ADMIN_EMAILS     # adresses des administrateurs (séparées par des virgules)
```

Ensuite :

- `npm run cf:dev` : le Worker en local (D1 simulée ; réglages locaux dans `.dev.vars`, non versionné) ;
- `npm run cf:preview` : déploie la branche en cours dans sa propre preview (adresse de test, base D1 `ygo-duel-preview`,
  parties en ligne à part ; réglages dans le bloc `previews` de `wrangler.jsonc`). Sur GitHub, l'action
  `.github/workflows/preview.yml` le fait à chaque push sur une branche autre que `main` (secret `CLOUDFLARE_API_TOKEN`) ;
- `npm run cf:deploy` : publie en production. Sur GitHub, l'action `.github/workflows/deploy.yml` le fait à chaque push
  sur `main`.

Stockage R2 (bucket `ygo-duel`, binding `BLOBS`) : les images des cartes y sont gardées après le premier
téléchargement, et les bruitages s'y déposent à la main (jamais dans le dépôt) :
`npx wrangler r2 object put ygo-duel/sounds/draw.mp3 --file data/sounds/draw.mp3 --remote`.
Sans R2, les images passent par le cache de Cloudflare (efficace seulement sur un domaine personnalisé) et il n'y a pas de bruitages.

Parties en ligne : chaque partie est un Durable Object (`PartyRoomDO`, binding `PARTIES`, stockage SQLite intégré,
disponible sur le plan gratuit). Déclaré dans `wrangler.jsonc` avec sa migration (`v1`) : le premier `cf:deploy` le crée.
