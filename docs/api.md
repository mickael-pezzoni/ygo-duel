# API et échanges

## API externes

| Service | Adresse | Utilisé pour | Quand | Par qui |
|---|---|---|---|---|
| YGOPRODeck — cartes | `https://db.ygoprodeck.com/api/v7/cardinfo.php?language=fr` | Noms et textes français officiels de toutes les cartes | Une seule requête, à la préparation des données | `scripts/fetch-data.sh` |
| YGOPRODeck — cartes | `https://db.ygoprodeck.com/api/v7/cardinfo.php?id=…[&language=fr]` | Nom et texte des cartes **absentes de notre base** (decks importés) | À la demande | Serveur local, `/api/cardnames` |
| YGOPRODeck — images | `https://images.ygoprodeck.com/images/cards/<code>.jpg` (et `cards_small/`) | Illustrations des cartes et dos de carte (`back_high.jpg`) | Au premier affichage d'une carte, puis cache disque | Serveur local, `/data/pics/…` |
| YGOPRODeck — decks | `https://ygoprodeck.com/api/decks/getDecks.php?name=&format=&offset=` | Recherche dans les decks publiés par les joueurs | Fenêtre « Decks en ligne » | Serveur local, `/api/decks` |
| GitHub — ProjectIgnis/CardScripts | `https://github.com/ProjectIgnis/CardScripts` | Scripts Lua des cartes (effets) | Clonage à la préparation des données | `scripts/fetch-data.sh` |
| GitHub — ProjectIgnis/BabelCDB | `https://raw.githubusercontent.com/ProjectIgnis/BabelCDB/master/cards.cdb` | Base SQLite des cartes (stats, types, textes anglais) | Téléchargement à la préparation des données | `scripts/fetch-data.sh` |

Remarques :

- L'API de **decks** de YGOPRODeck n'est pas documentée officiellement (c'est celle qu'utilise leur site) : elle peut changer sans prévenir. Elle renvoie 20 decks par page.
- YGOPRODeck demande de **ne pas charger les images directement depuis leur serveur** : le serveur local télécharge chaque image une seule fois et la garde dans `data/pics/`.
- Toutes les requêtes sortantes s'identifient avec l'en-tête `User-Agent: ygo-duel-local`. Aucune donnée personnelle n'est envoyée.

## Pourquoi un relais par le serveur

```mermaid
flowchart LR
  B["Navigateur"] -->|"/api/decks<br/>/api/cardnames<br/>/data/pics/…"| V["Serveur<br/>(server/routes.ts)"]
  V -->|"User-Agent: ygo-duel"| Y["YGOPRODeck"]
  V --- C[("Caches<br/>mémoire : decks 10 min, noms<br/>images : disque (Node) ou R2 (Cloudflare)")]
```

- Les sites de YGOPRODeck n'autorisent pas les appels directs depuis une page web (pas d'en-têtes CORS) : le serveur fait l'appel à la place du navigateur.
- Le relais ne laisse passer que les paramètres attendus (nom, format, page ; liste d'identifiants numériques).
- Conséquence : **la recherche de decks en ligne et le téléchargement des images passent par le serveur**. Hors ligne, le duel contre l'IA fonctionne avec ce qui a déjà été chargé.

## Points d'accès du serveur

Toutes les routes sont dans `server/` (assemblées par `server/app.ts`), les mêmes sous Node (`npm run dev`, Docker) et sous Cloudflare. En développement, Vite les branche par son plugin `ygo-api` (`vite.config.ts`).

| Chemin | Réponse | Détail |
|---|---|---|
| `/data/cards.cdb`, `/data/scripts.json`, `/data/decks.json`, `/data/cards-fr.json` | Fichiers statiques | Préparés par `npm run build-web-data` dans `public/data/` |
| `/data/scripts/<official\|pre-release>/c<code>.lua` | Script Lua | Pour les cartes des decks importés absentes de `scripts.json` (`server/routes.ts`) |
| `/data/pics/<small\|full\|cropped>/<code>.jpg` | Image JPEG | Copie gardée, sinon téléchargée chez YGOPRODeck ; `cropped` : illustration seule ; `back_high` : dos de carte |
| `/data/sounds/<nom>.mp3` | Bruitage | Déposés à la main (jamais dans le dépôt) |
| `/api/decks?name=&format=&offset=` | Liste JSON de decks | Relais vers YGOPRODeck, cache 10 minutes |
| `/api/cardnames?ids=1,2,…` | `{ code: { name, nameEn, desc, kind } }` | Relais vers YGOPRODeck (anglais + français), 80 cartes max par appel |
| `/api/format/<id>` | Banlist et cartes autorisées d'un format | Téléchargé puis gardé, rafraîchi après 7 jours |
| `/api/auth/…`, `/api/me`, `/api/me/…`, `/api/admin/…` | Connexion par code, compte, decks du compte, administration | `server/accounts.ts`, `server/auth.ts` (Better Auth) |
| `/api/parties…`, `/api/friends…`, `/api/invites/…` | Parties en ligne (création, liste, parties en direct, salle par WebSocket), amis, invitations | `server/parties.ts`, `server/party.ts` |
| `/api/matches…`, `/api/replays/<jeton>` | Historique, replays, replay partagé (page `/r/<jeton>`) | `server/matches.ts` |
| `/healthz` | `ok` | Santé du serveur (Docker) |

## Messages entre l'interface et le worker

Définis dans `src/web/protocol.ts`, échangés avec `postMessage`.

```mermaid
sequenceDiagram
  participant UI as Interface
  participant W as Worker

  W-->>UI: ready (Starter Decks, temps de chargement)
  UI->>W: start (decks, IA, qui commence, graine)
  alt deck invalide
    W-->>UI: startError
  end
  loop pendant le duel
    W-->>UI: update (plateau, journal, animations, cartes nouvelles, demande)
    UI->>W: respond (réponse)
  end
  UI->>W: setDelay (vitesse de l'IA)
  W-->>UI: end (résultat)
  UI->>W: catalog / cardInfo (éditeur de decks)
  W-->>UI: catalog / cards
```

| Sens | Message | Contenu |
|---|---|---|
| Worker → UI | `ready` | Starter Decks, temps de chargement du moteur |
| UI → Worker | `start` | Deck du joueur, deck de l'IA, type d'IA, qui commence, graine aléatoire, délai de l'IA |
| Worker → UI | `update` | État du plateau vu par le joueur, nouvelles lignes du journal, événements d'animation, fiches des cartes nouvellement visibles, demande en attente (ou `null` si l'IA joue) |
| UI → Worker | `respond` | Réponse à la demande (format de `@n1xx1/ocgcore-wasm`) |
| UI → Worker | `setDelay` | Pause entre les actions de l'IA |
| Worker → UI | `end` | Résultat (vainqueur, tours, LP) |
| UI → Worker | `catalog` / `cardInfo` | Liste de toutes les cartes jouables / fiches complètes de cartes |
| Worker → UI | `catalog` / `cards` | Réponses correspondantes |
| Worker → UI | `startError` / `error` | Problème au lancement / erreur du moteur |
| UI → Worker | `timeout` | Contre l'IA : chrono à zéro, le duel est perdu |
| Worker → UI / UI → Worker | `move` / `remoteMove` | Partie en ligne : coup du joueur à transmettre / coup de l'adversaire reçu |
| UI → Worker | `replayLoad` / `replaySeek` / `replayReveal` | Replay : charger une partie, aller à une étape, montrer les cartes cachées |
| Worker → UI | `replayInfo` | Replay : étapes et journal complet |

## Bibliothèques principales

| Bibliothèque | Rôle |
|---|---|
| `@n1xx1/ocgcore-wasm` | Moteur de règles ocgcore (EDOPro) en WebAssembly, avec ses types de messages et de réponses |
| `sql.js` | SQLite compilé en WebAssembly : lecture de `cards.cdb` dans le worker |
| `react`, `react-dom` | Interface |
| `vite` | Serveur de développement et build |
| `better-auth` | Connexion par code e-mail et sessions des comptes |
| `pixi.js` | Dessin du terrain |
| `tsx` | Exécution des scripts TypeScript en Node (préparation des données, duels en ligne de commande) |
