# Intelligence artificielle

## IA par simulation (celle du jeu)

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



## IA heuristique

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
