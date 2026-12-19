# YGO Duel

Jeu de duel Yu-Gi-Oh! qui se joue directement dans le navigateur, contre une IA ou contre un ami en ligne.
Toutes les règles officielles sont appliquées automatiquement : il suffit de cliquer sur ses cartes.

![Un duel contre l'IA](docs/captures/duel.jpg)

## Ce qu'on peut faire

- **Jouer contre l'IA**, avec un deck préréglé ou le sien.
- **Jouer en ligne** contre un autre joueur : partie publique ou sur invitation, avec un simple lien.
- **Regarder** les parties publiques en direct.
- **Construire ses decks** parmi ~14 000 cartes, ou en importer depuis YGOPRODeck.
- **Apprendre** avec le tutoriel : des mini-duels guidés, des bases aux types de cartes.
- **Découvrir les Légendes** : les decks des personnages de l'animé et leurs duels cultes.
- **Revoir ses parties** (avec un compte) : historique, statistiques et replays à partager.

| Accueil | Mes decks | Légendes |
|---|---|---|
| ![Accueil](docs/captures/home.jpg) | ![Mes decks](docs/captures/decks.jpg) | ![Légendes](docs/captures/legendes.jpg) |

Le jeu s'installe aussi comme une application (ordinateur, tablette) et fonctionne contre l'IA hors ligne.
Cartes en français pour la plupart (textes officiels), sinon en anglais.

## Lancer le jeu en local

```bash
npm install
npm run fetch-data   # télécharge les cartes et leurs scripts (une seule fois)
npm run dev          # http://localhost:5173
```

Il faut Node 22 ou plus.

## Documentation

Tout le détail technique (architecture, IA, déploiement, comptes…) est dans le dossier [docs/](docs/README.md).

## Mentions

Projet de fan gratuit et non officiel, sans lien avec Konami. Yu-Gi-Oh!, les textes et les illustrations
des cartes appartiennent à leurs ayants droit (images servies depuis la banque d'images de YGOPRODeck).
