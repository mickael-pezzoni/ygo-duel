# Documentation

Simulateur de duel Yu-Gi-Oh : moteur de règles et IA dans le navigateur, serveur pour les comptes et les parties en ligne.

| Document | Contenu |
|---|---|
| [developpement.md](developpement.md) | Lancer le jeu en local, duels et bancs d'essai en ligne de commande |
| [architecture.md](architecture.md) | Les briques de l'application, comment elles communiquent, fichiers principaux |
| [interface.md](interface.md) | Interface web : worker du duel, éditeur de decks, tactile, PWA, animations |
| [ia.md](ia.md) | IA par simulation (celle du jeu) et IA heuristique, résultats mesurés |
| [comptes-et-en-ligne.md](comptes-et-en-ligne.md) | Comptes joueurs, parties en ligne, historique et replays |
| [deploiement.md](deploiement.md) | Mise en production : Docker ou Cloudflare Workers |
| [api.md](api.md) | API externes utilisées, points d'accès du serveur, messages entre l'interface et le moteur |
| [donnees.md](donnees.md) | D'où viennent les données (cartes, scripts, textes, images), où elles sont stockées, comment elles sont préparées |

## Briques externes

- Moteur : [`@n1xx1/ocgcore-wasm`](https://jsr.io/@n1xx1/ocgcore-wasm) (cœur d'EDOPro en WASM), variante **synchrone** (sans JSPI)
- Scripts : [ProjectIgnis/CardScripts](https://github.com/ProjectIgnis/CardScripts), préchargés dans une `Map`
- Cartes : `cards.cdb` de [ProjectIgnis/BabelCDB](https://github.com/ProjectIgnis/BabelCDB), lue avec sql.js
  (textes anglais), complétée par les noms et textes français officiels de l'API
  YGOPRODeck (`?language=fr`, ~82 % des cartes ; les autres restent en anglais).
  Les libellés de choix d'effets (« Destroy 1 monster? ») n'existent qu'en anglais.

## En une phrase par brique

- **Interface** (React) : accueil, plateau, éditeur de decks, animations.
- **Worker de duel** (Web Worker) : fait tourner le moteur de règles et l'IA sans bloquer l'interface.
- **Moteur de règles** : ocgcore d'EDOPro compilé en WebAssembly ; applique toutes les règles officielles.
- **Scripts de cartes** : un script Lua par carte (ProjectIgnis), lu par le moteur.
- **Base de cartes** : fichier SQLite `cards.cdb` (BabelCDB), lu directement dans le navigateur avec sql.js.
- **IA** : joueur « par simulation » qui essaie ses options sur une copie du moteur ; il répond aux mêmes demandes que l'humain.
- **Serveur** (Node avec Vite ou Docker, ou Cloudflare Workers) : sert l'application, les comptes, les parties en ligne, et relaie quelques appels vers YGOPRODeck.

Les schémas s'affichent directement sur GitHub et dans la plupart des éditeurs Markdown.
