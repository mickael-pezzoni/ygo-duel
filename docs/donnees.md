# Données

Aucune donnée de cartes n'est versionnée dans git : elles sont téléchargées puis préparées sur la machine. Les cartes sont des fichiers lus par le navigateur ; la base du serveur (SQLite sous Node, D1 sous Cloudflare) ne garde que les comptes, leurs decks, les parties en ligne et l'historique.

## Préparation

```mermaid
flowchart LR
  subgraph Sources
    CS["GitHub ProjectIgnis/CardScripts<br/>scripts Lua"]
    BC["GitHub ProjectIgnis/BabelCDB<br/>cards.cdb"]
    YF["API YGOPRODeck<br/>textes français"]
  end

  subgraph data["data/ (ignoré par git)"]
    D1["CardScripts/"]
    D2["cards.cdb (~8 Mo)"]
    D3["cards-fr.raw.json"]
    D4["pics/ (images en cache)"]
  end

  subgraph pub["public/data/ (ignoré par git)"]
    P1["cards.cdb"]
    P2["scripts.json<br/>scripts de base + cartes des Starter Decks"]
    P3["decks.json<br/>decks/*.ydk"]
    P4["cards-fr.json<br/>{ code: [nom, texte] }"]
  end

  CS -->|"npm run fetch-data"| D1
  BC -->|"npm run fetch-data"| D2
  YF -->|"npm run fetch-data"| D3
  D1 -->|"npm run build-web-data"| P2
  D2 -->|"npm run build-web-data"| P1
  D3 -->|"npm run build-web-data"| P4
  DK["decks/*.ydk (versionnés)"] -->|"npm run build-web-data"| P3
```

- `npm run fetch-data` : à lancer une fois (puis de temps en temps pour avoir les nouvelles cartes).
- `npm run build-web-data` : lancé automatiquement par `npm run dev` et `npm run build`.

## Chargement dans le navigateur

```mermaid
flowchart TB
  W["Worker de duel au démarrage"] --> A["cards.cdb → sql.js<br/>(SQLite en WebAssembly, en mémoire)"]
  W --> B["scripts.json → ScriptStore"]
  W --> C["decks.json → Starter Decks"]
  W --> D["cards-fr.json → noms et textes<br/>français appliqués à la base"]
  E["Lancement d'un duel avec un deck importé"] -->|"scripts manquants"| F["/data/scripts/…/cXXXX.lua<br/>(et ceux qu'ils chargent)"]
  G["Affichage d'une carte"] --> H["/data/pics/…/code.jpg"]
```

- **cards.cdb** est un vrai fichier SQLite. Le worker le télécharge entier et l'ouvre en mémoire avec sql.js ; le moteur y lit les caractéristiques des cartes (type, niveau, ATK/DEF…).
- **Textes français** : environ 82 % des cartes jouables ont un nom et un texte français officiels ; les autres restent en anglais. Les libellés d'options d'effets (« Ajouter à la main »…) viennent des scripts et restent en anglais.
- Les scripts nécessaires à un deck importé sont récupérés **avant** le début du duel, pour que le moteur ne manque de rien.

## Stockage côté navigateur

Dans le `localStorage` du navigateur (propre à chaque navigateur et à chaque adresse) :

| Clé | Contenu |
|---|---|
| `ygo.customDecks.v1` | Decks créés ou importés : nom, Main / Extra / Side, et cartes « à remplacer » des decks en ligne |
| `ygo.animations` | Animations activées ou non |
| `ygo.pictures` | Images des cartes affichées ou non |
| `ygo.sounds`, `ygo.quality`, `ygo.terrain`, `ygo.uiTheme`… | Autres réglages (sons, qualité, terrain, thème) |
| `ygo.duel.v1` | Duel en cours contre l'IA (reprise après rechargement de la page) |
| `ygo.pseudo`, `ygo.partyTokens` | Pseudo et jetons des parties en ligne sans compte |
| `ygo.tutoriel` | Progression du tutoriel |

Sans compte, vider les données du site efface les decks personnels : pensez à les **exporter en .ydk**, ou connectez-vous pour les garder sur le serveur.

## Format .ydk

Format texte standard des simulateurs (EDOPro, YGOPro) : un code de carte par ligne, sous trois sections.

```text
#main
89631139
89631139
#extra
44508094
!side
46986414
```

## Cartes absentes de notre base

Un deck en ligne peut contenir des cartes plus récentes que `cards.cdb`. À l'import :

```mermaid
flowchart LR
  I["Import d'un deck en ligne"] --> K{"Carte connue<br/>de cards.cdb ?"}
  K -->|oui| M["Ajoutée au deck"]
  K -->|non| N["/api/cardnames<br/>nom FR/EN + texte"] --> X["Section « À remplacer »<br/>du deck"]
  X -->|"clic sur la carte"| S["Recherche pré-remplie<br/>avec son nom"]
  S -->|"clic sur un équivalent"| M
```

Mettre à jour les données (`npm run fetch-data` puis relancer) fait entrer les nouvelles cartes dans la base.
