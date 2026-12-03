# ygo-duel-poc — phase 0

Preuve de concept du moteur : duel Yu-Gi-Oh complet (règles EDOPro) entre deux
joueurs aléatoires, en Node + TypeScript, sans interface.

- Moteur : [`@n1xx1/ocgcore-wasm`](https://jsr.io/@n1xx1/ocgcore-wasm) (cœur d'EDOPro en WASM), variante **synchrone** (sans JSPI)
- Scripts : [ProjectIgnis/CardScripts](https://github.com/ProjectIgnis/CardScripts), préchargés dans une `Map`
- Cartes : `cards.cdb` de [ProjectIgnis/BabelCDB](https://github.com/ProjectIgnis/BabelCDB), lue avec sql.js

## Lancer

```bash
nvm use 22            # Node ≥ 22
npm install
npm run fetch-data    # clone CardScripts + télécharge cards.cdb dans data/ (ignoré par git)
npm run duel                          # graine aléatoire
npm run duel -- --seed=41             # rejouer un duel précis (déterministe)
npm run duel -- --verbose             # affiche aussi indices, passes de chaîne automatiques…
npm run duel -- --max-turns=200 --deck1=decks/dragons.ydk --deck2=decks/elfes.ydk
npm run typecheck
```

## Structure

| Chemin | Rôle |
|---|---|
| `src/engine/DuelEngine.ts` | Interface `DuelEngine` (create / process / messages / respond / destroy) |
| `src/engine/OcgcoreEngine.ts` | Implémentation sur ocgcore-wasm (sync) ; charge `constant.lua`/`utility.lua`, mélange les decks |
| `src/players/Player.ts` | Interface `Player` (`respond(request) → response`, `observe?(message)`) |
| `src/players/RandomPlayer.ts` | Réponses aléatoires légales pour tous les `SELECT_*` / `ANNOUNCE_*` |
| `src/data/` | `CardDatabase` (sql.js), `ScriptStore` (Map), parseur `.ydk`, chargement disque (Node) |
| `src/log/formatMessage.ts` | Mise en forme lisible des messages et des choix |
| `src/main.ts` | Boucle de duel, limite de tours, résumé |
| `decks/*.ydk` | Deux decks de 40 cartes (30 monstres normaux + 10 magies simples) |

Seuls `src/data/loadFromDisk.ts` et `src/main.ts` dépendent de Node ; le reste est
prévu pour être déplacé tel quel dans un Web Worker.
