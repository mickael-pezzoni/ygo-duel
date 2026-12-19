# Développement

Lancer le jeu en local et faire tourner les outils en ligne de commande.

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
