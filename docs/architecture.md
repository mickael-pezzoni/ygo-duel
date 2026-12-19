# Architecture

## Vue d'ensemble des briques

```mermaid
flowchart LR
  subgraph Navigateur
    direction LR
    subgraph UI["Interface React (thread principal)"]
      Setup["Écran de préparation"]
      Board["Plateau de duel<br/>+ animations"]
      Builder["Éditeur de decks<br/>+ decks en ligne"]
      LS[("localStorage<br/>decks perso, réglages")]
      Online["En ligne, historique,<br/>compte"]
    end
    subgraph Worker["Web Worker de duel"]
      Session["DuelSession<br/>(boucle du duel)"]
      Engine["Moteur ocgcore<br/>(WebAssembly)"]
      AI["IA par simulation<br/>(+ heuristique)"]
      DB["CardDatabase<br/>(sql.js / SQLite WASM)"]
      Scripts["ScriptStore<br/>(scripts Lua)"]
    end
  end

  subgraph Serveur["Serveur (Node : Vite ou Docker ; ou Cloudflare Workers)"]
    Static["Fichiers statiques<br/>public/data/*"]
    MwScripts["/data/scripts/…<br/>scripts à la demande"]
    MwPics["/data/pics/…<br/>images (cache disque)"]
    MwDecks["/api/decks<br/>/api/cardnames"]
    Api["/api/auth, /api/me, /api/parties,<br/>/api/matches…<br/>comptes, en ligne, historique"]
  end

  subgraph Externe["Services externes"]
    YPD["YGOPRODeck<br/>API + images"]
    GH["GitHub ProjectIgnis<br/>CardScripts, BabelCDB"]
  end

  Setup & Board & Builder <-->|"postMessage<br/>(protocol.ts)"| Session
  Builder --- LS
  Session --> Engine
  Session --> AI
  Engine -->|"lecture des cartes"| DB
  Engine -->|"lecture des scripts"| Scripts
  DB -.->|"cards.cdb, cards-fr.json"| Static
  Scripts -.->|"scripts.json"| Static
  Scripts -.->|"cartes des decks importés"| MwScripts
  Board & Builder -.->|"&lt;img&gt;"| MwPics
  Builder -.->|"fetch"| MwDecks
  MwPics -->|"1er affichage seulement"| YPD
  MwDecks --> YPD
  Online <-->|"fetch, WebSocket"| Api
  GH -->|"npm run fetch-data<br/>(une fois)"| Static
```

Points clés :

- **Le duel tourne côté navigateur.** Le serveur sert les fichiers, relaie des appels vers YGOPRODeck, gère les comptes et l'historique, et relaie les coups des parties en ligne ; il ne calcule pas le duel lui-même (voir [comptes-et-en-ligne.md](comptes-et-en-ligne.md)).
- **Le moteur de règles est celui d'EDOPro** (ocgcore, en C++ compilé en WebAssembly via le paquet `@n1xx1/ocgcore-wasm`). Il applique les règles officielles (Master Rule 5) et les effets des cartes à partir de leurs scripts Lua.
- **Le worker isole le calcul** : le moteur et l'IA peuvent réfléchir sans figer l'affichage ni les animations.
- **L'humain et l'IA sont interchangeables** : le moteur pose des « demandes » (choisir une carte, activer un effet…) ; c'est soit l'IA, soit l'interface qui répond. L'interface ne peut envoyer que des réponses que le moteur a proposées.

## Le code par dossier

```mermaid
flowchart TB
  web["src/web/ui<br/>React : App, Board, PickModal,<br/>DeckBuilder, OnlineDecks, fx"]
  worker["src/web/worker<br/>duelWorker, webLog, fxEvents"]
  proto["src/web/protocol.ts<br/>messages UI ⇄ worker"]
  game["src/game<br/>DuelSession, DuelView, redact"]
  engine["src/engine<br/>DuelEngine, OcgcoreEngine"]
  players["src/players<br/>SimulationPlayer, HeuristicPlayer, RandomPlayer"]
  data["src/data<br/>CardDatabase, ScriptStore, ydk"]
  cli["src/main.ts, src/bench.ts<br/>duels en ligne de commande (Node)"]

  web --> proto
  worker --> proto
  worker --> game
  worker --> players
  game --> engine
  players --> game
  engine --> data
  cli --> game
  cli --> players
```

Le même cœur (`engine`, `game`, `players`, `data`) sert à la fois au navigateur et aux outils en ligne de commande (`npm run duel`, `npm run bench`), qui permettent de faire jouer l'IA contre elle-même sur des milliers de duels pour tester.

## Déroulement d'une action

Exemple : le joueur active une carte, l'IA répond.

```mermaid
sequenceDiagram
  autonumber
  actor J as Joueur
  participant UI as Interface (React)
  participant W as Worker de duel
  participant M as Moteur ocgcore
  participant IA as IA

  M-->>W: demande « SELECT_IDLECMD »<br/>(actions possibles)
  W-->>UI: update (plateau, journal, animations, demande)
  UI->>J: cartes jouables en surbrillance
  J->>UI: clic « Activer »
  UI->>W: respond (réponse choisie parmi celles proposées)
  W->>M: réponse
  M-->>W: messages (déplacements, chaîne…)<br/>puis demande à l'IA
  W->>IA: demande + vue du duel (cartes cachées masquées)
  IA-->>W: réponse
  W->>M: réponse
  M-->>W: messages… puis demande au joueur
  W-->>UI: update
  UI->>UI: applique le plateau,<br/>joue les animations dans l'ordre,<br/>puis affiche la demande
```

Le worker **masque les informations cachées** avant de les envoyer (`redact.ts`) : la main et les cartes posées de l'IA ne sont jamais transmises à l'interface, et l'IA ne voit pas non plus celles du joueur.

## Interface : où se font les choix

Toutes les décisions se prennent sur le plateau ; le panneau de droite ne sert qu'à l'information (fiche de carte, journal).

```mermaid
flowchart LR
  R{"Demande du moteur"} -->|"jouer / attaquer"| A["Cartes en surbrillance<br/>+ menu sur la carte"]
  R -->|"changer de phase"| P["Barre des phases<br/>sous le terrain"]
  R -->|"répondre (chaîne), oui/non,<br/>choisir une zone"| B["Bandeau au centre<br/>du terrain"]
  R -->|"cartes sur le terrain"| C["Clic sur les cartes<br/>+ bandeau Valider"]
  R -->|"cartes hors terrain<br/>(deck, cimetière…)"| D["Fenêtre de choix<br/>(PickModal)"]
  R -->|"option, position,<br/>déclaration…"| E["Panneau central<br/>(PromptPanel)"]
```

## Fichiers principaux

| Chemin | Rôle |
|---|---|
| `src/engine/DuelEngine.ts` | Interface `DuelEngine` (create / process / messages / respond / destroy) |
| `src/engine/OcgcoreEngine.ts` | Implémentation sur ocgcore-wasm (sync) ; charge `constant.lua`/`utility.lua`, mélange les decks |
| `src/players/Player.ts` | Interface `Player` (`respond(request, view) → response`, `observe?(message, view)`) |
| `src/players/heuristic/` | `HeuristicPlayer` + `CardKnowledge` (catégories d'effets, sacrifices) |
| `src/players/simulation/` | `SimulationPlayer` (IA du jeu) + note de position |
| `src/learning/` | Note de position apprise (`LearnedEvaluator`, modèle `model.json`, entraînement `npm run selfplay`) |
| `src/tutorial/` | Leçons et chapitres du tutoriel |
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
| `decks/*.ydk` | Decks préréglés : vrais Starter Decks Konami, deux par époque de règles |

Seuls `src/data/loadFromDisk.ts`, `src/engine/nodeCore.ts`, `src/cli/`, `src/main.ts`, `src/bench.ts`
et `scripts/` dépendent de Node ; le moteur, les joueurs et la boucle de duel tournent tels quels dans le worker.
