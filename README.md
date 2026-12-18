# ygo-duel-poc — phases 0-2

Duel Yu-Gi-Oh complet (règles EDOPro) contre une IA : phase 0 = moteur + joueurs
aléatoires (Node) ; phase 1 = IA heuristique ; phase 2 = interface React dans le
navigateur, moteur et IA dans un Web Worker.

Documentation (briques, API utilisées, données, schémas Mermaid) : [docs/](docs/README.md).

- Moteur : [`@n1xx1/ocgcore-wasm`](https://jsr.io/@n1xx1/ocgcore-wasm) (cœur d'EDOPro en WASM), variante **synchrone** (sans JSPI)
- Scripts : [ProjectIgnis/CardScripts](https://github.com/ProjectIgnis/CardScripts), préchargés dans une `Map`
- Cartes : `cards.cdb` de [ProjectIgnis/BabelCDB](https://github.com/ProjectIgnis/BabelCDB), lue avec sql.js
  (textes anglais), complétée par les noms et textes français officiels de l'API
  YGOPRODeck (`?language=fr`, ~82 % des cartes ; les autres restent en anglais).
  Les libellés de choix d'effets (« Destroy 1 monster? ») n'existent qu'en anglais.

## Lancer

```bash
nvm use 22            # Node ≥ 22
npm install
npm run fetch-data    # clone CardScripts + télécharge cards.cdb et les textes français dans data/ (ignoré par git)
npm run dev           # prépare public/data/ puis lance l'interface : http://localhost:5173
npm run duel                          # graine aléatoire, J1 heuristique contre J2 aléatoire
npm run duel -- --p1=heuristic --p2=heuristic
npm run duel -- --seed=41             # rejouer un duel précis (déterministe)
npm run duel -- --verbose             # affiche aussi indices, passes de chaîne automatiques…
npm run duel -- --max-turns=200 --deck1=decks/goat-yugi-evolution.ydk --deck2=decks/goat-kaiba-evolution.ydk
npm run bench -- --games=100 --a=heuristic --b=random   # taux de victoire (A alterne J1/J2)
npm run bench -- --a=heuristic --b=heuristic --deck1=decks/edison-5ds-2008.ydk --deck2=decks/edison-5ds-2009.ydk --log-errors
npm run typecheck
```

## Production (Docker)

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

## Comptes joueurs

Sans compte, on joue normalement : les decks restent dans le navigateur (perdus si on vide ses données).
Avec un compte, les decks sont enregistrés sur le serveur (`server/accounts.ts`, base SQLite intégrée à Node
`node:sqlite`, fichier `ygo.sqlite` dans le dossier de cache) ; à la première connexion, les decks du
navigateur sont ajoutés au compte.

- Connexion sans mot de passe : un code à 6 chiffres envoyé par e-mail (Resend), valable 10 minutes
  (5 essais, envois limités), puis cookie de session HttpOnly de 180 jours, prolongé quand le joueur revient.
  Codes et sessions sont gérés par [Better Auth](https://better-auth.com) (`server/auth.ts`, plugin emailOTP) ;
  sa clé de signature vient de `BETTER_AUTH_SECRET`, ou à défaut est tirée au hasard et gardée en base.
- Comptes sur invitation : rôles `admin` et `user` ; seuls les administrateurs invitent (menu du compte →
  « Joueurs et invitations »), changent un rôle ou suppriment un compte. Les premiers administrateurs
  viennent de `ADMIN_EMAILS`.
- Réglages : voir `.env.example` (`.env.local` en développement, `.env` à côté de `docker-compose.yml`
  en production). Sans `RESEND_API_KEY`, les e-mails sont écrits dans la console du serveur.

## Parties en ligne

Onglet « En ligne » (`/en-ligne`) : chacun joue avec son deck contre un autre joueur, en direct.
Pas besoin de compte : sans compte, on choisit un pseudo (gardé dans le navigateur).

- Créer une partie : format, publique (visible dans la liste « Parties publiques ») ou sur invitation,
  chrono par tour (aucun, 1, 2, 3 ou 5 min ; à zéro, le joueur perd), qui commence (pile ou face, moi, l'adversaire).
  On partage ensuite le lien `/partie/<CODE>` ou le code (« K7F-2QX ») ; chacun choisit son deck et clique « Prêt ! ».
- Amis (comptes seulement) : ajout par pseudo, demandes à accepter, présence (en ligne depuis moins de 3 min),
  invitation à une partie en un clic.
- Pendant le duel : émotes, abandon, revanche (le perdant commence). Un joueur déconnecté a 60 s pour revenir ;
  ensuite l'adversaire peut réclamer la victoire.

Fonctionnement : les deux navigateurs font tourner le même duel (même graine) et la salle (`server/party.ts`)
relaie dans l'ordre les réponses de chacun au moteur (« coups » numérotés) par WebSocket. Une reconnexion
rejoue tous les coups. Le serveur ne vérifie pas les coups : un tricheur pourrait voir la main adverse
(choix assumé pour commencer ; un moteur côté serveur pourrait s'appuyer sur les mêmes coups numérotés).
Sous Node, WebSocket maison sans dépendance (`server/nodeWs.ts`) et salles en SQLite ; sous Cloudflare, un
Durable Object par partie (API d'hibernation). Routes : `server/parties.ts`.

### Historique des parties et replays

Avec un compte : page « Historique » (`/historique`) avec les parties terminées (contre l'IA et en ligne), filtres
(type d'adversaire, période, deck), bilan et statistiques (dont la durée des duels : toujours en ligne, contre l'IA seulement avec un chrono). Chaque partie se revoit sur le vrai plateau (`/replay/<id>` :
lecture, pause, étape par étape, tour par tour, vitesse, cartes cachées de l'adversaire) et se partage par un lien
(`/r/<jeton>`, lisible sans compte).

Le moteur étant déterministe, un replay n'est que la graine, les decks et toutes les réponses données au moteur
(des deux joueurs). Les duels contre l'IA sont envoyés par le navigateur à la fin ; les parties en ligne sont
enregistrées par la salle (abandon, temps écoulé, déconnexion compris). Le lecteur rejoue la partie dans son propre
worker. Une mise à jour du moteur ou des scripts des cartes peut décaler un vieux replay : il le signale.
Contre l'IA, un chrono par tour est possible (désactivé par défaut) : à zéro, le duel est perdu.
Serveur : `server/matches.ts` ; interface : `ui/History.tsx`, `ui/Replay.tsx`. 500 parties gardées par compte.

## Interface web (phase 2)

`npm run dev` lance Vite. `npm run build-web-data` (appelé automatiquement) copie
dans `public/data/` la base `cards.cdb`, les scripts Lua de base + ceux des cartes
des decks (`scripts.json`) et les decks de `decks/` (`decks.json`).

- Le worker (`src/web/worker/duelWorker.ts`) fait tourner `DuelSession` pas à pas :
  l'IA répond aussitôt (avec une pause réglable pour suivre la partie), l'humain
  reçoit la demande et l'interface renvoie la réponse.
- Le journal est filtré par `redactFor` : pioches et cartes posées de l'IA restent cachées.
- Onglet « Mes decks » : éditeur sur toutes les cartes jouables de la base (~14 000 ;
  recherche par nom, type, attribut, niveau), Main / Extra / Side, règles vérifiées
  (40-60 cartes, 15 en Extra et en Side, 3 exemplaires), import / export `.ydk`.
  Bouton « Decks en ligne » : recherche dans les decks publiés sur YGOPRODeck (relais `/api/decks`
  du serveur Vite, API non documentée du site) et import en un clic ; les cartes absentes de la base sont retirées.
  Les decks sont gardés dans le navigateur, ou sur le compte du joueur s'il est connecté. Les decks de `decks/` sont de vrais
  Starter Decks Konami, deux par époque de règles (GOAT, Edison, actuelles), en lecture seule, à dupliquer pour les modifier.
- Les scripts des cartes sont servis à la demande depuis `data/CardScripts` par un
  middleware Vite (`vite.config.ts`).
- Images : téléchargées une seule fois depuis la banque d'images de YGOPRODeck puis
  gardées dans `data/pics/` (ignoré par git) ; case « Images » pour revenir aux
  cartes dessinées. Les cartes sont placées automatiquement (case « Choisir les zones »).
- Demandes gérées à la souris : actions de Main/Battle Phase (clic sur une carte
  en surbrillance), choix de cartes, Tributs, chaînes, zones, positions, oui/non,
  options, sommes (Rituel), déclarations (nom, nombre, Type, Attribut), compteurs.
  Seul l'ordre des effets déclenchés simultanément reste automatique.
- Tablette (écran tactile) : appui long sur une carte (plateau, main, journal, éditeur de deck) pour ouvrir sa fiche
  en grand, avec « Épingler » et « Monstres liés » en duel (`ui/touch.ts`, `ui/CardZoom.tsx`) ; main plus grande ;
  quand la barre du haut manque de place, les réglages du duel passent dans un menu « Réglages ».
- Application installable (PWA) : `public/manifest.webmanifest`, icônes `public/icon-*.png`, service worker
  `public/sw.js` (enregistré par `src/web/pwa.ts`, seulement dans le jeu compilé). Il garde le jeu au fil de son
  utilisation : page réseau d'abord, code compilé gardé, données des cartes servies depuis la copie et mises à jour
  en arrière-plan, images gardées (1 500 au plus), jamais `/api/*`. Hors ligne, on peut jouer contre l'IA avec ce qui
  a déjà été chargé. Lien « Installer l'application » en bas de l'accueil quand le navigateur le propose.
- Animations (case « Animations ») : le worker joint à chaque mise à jour des
  événements visuels (`worker/fxEvents.ts`) que `ui/fx.ts` joue dans l'ordre
  (pioche, déplacements, invocations, activations avec numéros de chaîne, attaques,
  dégâts, bandeaux de tour) avant de rendre la main au joueur.

## IA heuristique (phase 1)

`HeuristicPlayer` évalue le terrain visible (sans tricher : main et cartes verso
adverses masquées par `DuelView`) et note chaque action : invocation selon l'ATK
face à la menace adverse, coût des sacrifices, magies selon leurs catégories
(`SetCategory` lues dans les scripts Lua), meilleure cible d'attaque, choix de
cartes selon l'indice du moteur (détruire / défausser / équiper…). Les demandes
rares sont déléguées à `RandomPlayer`.

Résultats (200 duels, limite 50 tours, 0 réponse refusée) :

| Match | Résultat |
|---|---|
| heuristique vs aléatoire | 99 % de victoires, 2 nuls (blocages défensifs), 10,4 tours en moyenne |
| heuristique vs heuristique | 48 / 52 ; J1 gagne ~80 % des duels (avantage du premier joueur) |
| aléatoire vs aléatoire | 87 % de duels sans vainqueur à 50 tours |

## IA par simulation (seule IA proposée dans le jeu)

`SimulationPlayer` (`--a=simulation`) est l'adversaire du mode « Contre l'IA » (l'heuristique et
l'aléatoire restent pour ses simulations et le banc d'essai). Elle essaie chaque option des décisions importantes
(Main Phase, Battle Phase, chaîne, oui/non, choix d'une carte) sur une copie du moteur :
instantané de la mémoire WebAssembly (`OcgcoreEngine.snapshot/restore`, ~17 Mo), suite
jouée par l'IA heuristique pour les deux camps sur 2 débuts de tour (`--horizon`), note
de la position (`simulation/evaluate.ts`), retour à l'état réel. Avant chaque simulation,
la main, le deck et les cartes posées face verso de l'adversaire sont redistribués au hasard
(`Card.Recreate` en Lua ; une carte posée reçoit une carte du même genre) et notre deck est
mélangé : elle ne profite pas de l'information cachée (`--cheat` pour comparer).
Chaque option est jouée dans 2 tirages (`--worlds`), avec le même hasard pour toutes les options,
et l'IA ne s'écarte du choix de l'heuristique que pour une avance nette (`--margin`, 500).
La note (`evaluate.ts`) compte les points de vie de façon concave (une perte pèse plus quand
on en a peu), les monstres selon leur position et leurs effets, la main, le cimetière, la fin
de deck et la menace de coup fatal. `--plan-depth=1` essaie aussi les décisions suivantes du
même tour (planification) : ~3× plus long, sans gain mesurable, donc désactivé par défaut.
Renoncer à une attaque que l'heuristique ferait exige une avance de 3000 (`--skip-attack-margin`) :
la peur de pièges imaginés dans les cartes posées adverses suffisait sinon à ne plus attaquer
(sur 120 duels : 68 attaques abandonnées → 31, pour 140 victoires sur 180 au lieu de 142).
`--evaluator=learned` remplace la note par la note apprise (`src/learning`, entraînée par `npm run selfplay` puis `scripts/export-eval-model.py` ). C'est la note
utilisée dans le jeu (choix de Micka ; `?note=main` dans l'adresse pour l'ancienne) : 2× moins de
cibles prises dans son propre camp, mais 131 victoires sur 180.

Contre l'heuristique (60 duels, ~70 ms par décision simulée sous Node ; mesuré avec les anciens decks d'exemple, retirés depuis) :

| Decks | heuristique vs heuristique | simulation vs heuristique |
|---|---|---|
| dragons / elfes | 48 % | 67 % |
| goat-control / goat-guerriers | 46 % | 83 % |
| machines / guerriers | 47 % | 83 % |

## Structure

| Chemin | Rôle |
|---|---|
| `src/engine/DuelEngine.ts` | Interface `DuelEngine` (create / process / messages / respond / destroy) |
| `src/engine/OcgcoreEngine.ts` | Implémentation sur ocgcore-wasm (sync) ; charge `constant.lua`/`utility.lua`, mélange les decks |
| `src/players/Player.ts` | Interface `Player` (`respond(request, view) → response`, `observe?(message, view)`) |
| `src/players/heuristic/` | `HeuristicPlayer` + `CardKnowledge` (catégories d'effets, sacrifices) |
| `src/players/simulation/` | `SimulationPlayer` (prototype) + note de position |
| `src/players/createPlayer.ts` | Fabrique `random` / `heuristic` / `simulation` |
| `src/game/` | `runDuel` (boucle de duel, limite de tours, RETRY) et `DuelView` (LP, phase, terrain masqué) |
| `src/game/DuelSession.ts` | Duel pas à pas (`advance` → demande ou fin, `respond`) ; `runDuel` est bâti dessus |
| `src/game/redact.ts` | Masquage des messages pour un joueur (information cachée) |
| `server/` | Serveur (routes web, comptes, parties en ligne) et ses adaptateurs Node / Cloudflare |
| `src/web/online/` | Parties en ligne côté navigateur (connexion à la salle, amis) ; écrans dans `ui/Online.tsx` |
| `src/web/` | Interface React (`ui/` : duel, éditeur de decks `DeckBuilder`), worker du duel (`worker/`), protocole worker ↔ interface |
| `scripts/build-web-data.ts` | Prépare `public/data/` pour le navigateur |
| `src/cli/setup.ts` | Chargement des ressources et configuration commune aux CLI |
| `src/players/RandomPlayer.ts` | Réponses aléatoires légales pour tous les `SELECT_*` / `ANNOUNCE_*` |
| `src/data/` | `CardDatabase` (sql.js), `ScriptStore` (Map), parseur `.ydk`, chargement disque (Node) |
| `src/log/formatMessage.ts` | Mise en forme lisible des messages et des choix |
| `src/main.ts` | Duel commenté en console |
| `src/bench.ts` | Banc d'essai : N duels, taux de victoire par siège |
| `decks/*.ydk` | Deux decks de 40 cartes (30 monstres normaux + 10 magies simples) |

Seuls `src/data/loadFromDisk.ts`, `src/engine/nodeCore.ts`, `src/cli/`, `src/main.ts`, `src/bench.ts`
et `scripts/` dépendent de Node ; le moteur, les joueurs et la boucle de duel tournent tels quels dans le worker.

## Mentions

Projet de fan gratuit et non officiel, sans lien avec Konami. Yu-Gi-Oh!, les textes et les illustrations
des cartes appartiennent à leurs ayants droit (images servies depuis la banque d'images de YGOPRODeck).
