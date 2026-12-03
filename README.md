# ygo-duel-poc — phases 0-1

Duel Yu-Gi-Oh complet (règles EDOPro) en Node + TypeScript, sans interface :
phase 0 = moteur + joueurs aléatoires ; phase 1 = IA heuristique.

- Moteur : [`@n1xx1/ocgcore-wasm`](https://jsr.io/@n1xx1/ocgcore-wasm) (cœur d'EDOPro en WASM), variante **synchrone** (sans JSPI)
- Scripts : [ProjectIgnis/CardScripts](https://github.com/ProjectIgnis/CardScripts), préchargés dans une `Map`
- Cartes : `cards.cdb` de [ProjectIgnis/BabelCDB](https://github.com/ProjectIgnis/BabelCDB), lue avec sql.js

## Lancer

```bash
nvm use 22            # Node ≥ 22
npm install
npm run fetch-data    # clone CardScripts + télécharge cards.cdb dans data/ (ignoré par git)
npm run duel                          # graine aléatoire, J1 heuristique contre J2 aléatoire
npm run duel -- --p1=heuristic --p2=heuristic
npm run duel -- --seed=41             # rejouer un duel précis (déterministe)
npm run duel -- --verbose             # affiche aussi indices, passes de chaîne automatiques…
npm run duel -- --max-turns=200 --deck1=decks/dragons.ydk --deck2=decks/elfes.ydk
npm run bench -- --games=100 --a=heuristic --b=random   # taux de victoire (A alterne J1/J2)
npm run typecheck
```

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

## Structure

| Chemin | Rôle |
|---|---|
| `src/engine/DuelEngine.ts` | Interface `DuelEngine` (create / process / messages / respond / destroy) |
| `src/engine/OcgcoreEngine.ts` | Implémentation sur ocgcore-wasm (sync) ; charge `constant.lua`/`utility.lua`, mélange les decks |
| `src/players/Player.ts` | Interface `Player` (`respond(request, view) → response`, `observe?(message, view)`) |
| `src/players/heuristic/` | `HeuristicPlayer` + `CardKnowledge` (catégories d'effets, sacrifices) |
| `src/players/createPlayer.ts` | Fabrique `random` / `heuristic` |
| `src/game/` | `runDuel` (boucle de duel, limite de tours, RETRY) et `DuelView` (LP, phase, terrain masqué) |
| `src/cli/setup.ts` | Chargement des ressources et configuration commune aux CLI |
| `src/players/RandomPlayer.ts` | Réponses aléatoires légales pour tous les `SELECT_*` / `ANNOUNCE_*` |
| `src/data/` | `CardDatabase` (sql.js), `ScriptStore` (Map), parseur `.ydk`, chargement disque (Node) |
| `src/log/formatMessage.ts` | Mise en forme lisible des messages et des choix |
| `src/main.ts` | Duel commenté en console |
| `src/bench.ts` | Banc d'essai : N duels, taux de victoire par siège |
| `decks/*.ydk` | Deux decks de 40 cartes (30 monstres normaux + 10 magies simples) |

Seuls `src/data/loadFromDisk.ts`, `src/cli/`, `src/main.ts` et `src/bench.ts` dépendent de Node ; le reste est
prévu pour être déplacé tel quel dans un Web Worker.
