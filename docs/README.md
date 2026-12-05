# Documentation

Simulateur de duel Yu-Gi-Oh contre une IA, entièrement dans le navigateur.

| Document | Contenu |
|---|---|
| [architecture.md](architecture.md) | Les briques de l'application et comment elles communiquent (schémas Mermaid) |
| [api.md](api.md) | API externes utilisées, points d'accès du serveur local, messages entre l'interface et le moteur |
| [donnees.md](donnees.md) | D'où viennent les données (cartes, scripts, textes, images), où elles sont stockées, comment elles sont préparées |

## En une phrase par brique

- **Interface** (React) : écran de préparation, plateau, éditeur de decks, animations.
- **Worker de duel** (Web Worker) : fait tourner le moteur de règles et l'IA sans bloquer l'interface.
- **Moteur de règles** : ocgcore d'EDOPro compilé en WebAssembly ; applique toutes les règles officielles.
- **Scripts de cartes** : un script Lua par carte (ProjectIgnis), lu par le moteur.
- **Base de cartes** : fichier SQLite `cards.cdb` (BabelCDB), lu directement dans le navigateur avec sql.js.
- **IA** : joueur « heuristique » (ou aléatoire) qui répond aux mêmes demandes que l'humain.
- **Serveur local** (Vite) : sert l'application et relaie quelques appels vers YGOPRODeck (images, decks en ligne, noms de cartes).

Les schémas s'affichent directement sur GitHub et dans la plupart des éditeurs Markdown.
