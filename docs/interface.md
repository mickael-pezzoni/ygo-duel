# Interface web

`npm run dev` lance Vite. `npm run build-web-data` (appelé automatiquement) copie
dans `public/data/` la base `cards.cdb`, les scripts Lua de base + ceux des cartes
des decks (`scripts.json`) et les decks de `decks/` (`decks.json`).

- Le worker (`src/web/worker/duelWorker.ts`) fait tourner `DuelSession` pas à pas :
  l'IA répond aussitôt (avec une pause réglable pour suivre la partie), l'humain
  reçoit la demande et l'interface renvoie la réponse.
- Le journal est filtré par `redactFor` : pioches et cartes posées de l'IA restent cachées.
- Onglet « Mes decks » : éditeur sur toutes les cartes jouables de la base (~14 000 ;
  recherche par nom, type, attribut, niveau), Main / Extra / Side, règles vérifiées
  (40-60 cartes, 15 en Extra et en Side, 3 exemplaires), import / export `.ydk`.
  Bouton « Decks en ligne » : recherche dans les decks publiés sur YGOPRODeck (relais `/api/decks`
  du serveur Vite, API non documentée du site) et import en un clic ; les cartes absentes de la base sont retirées.
  Les decks sont gardés dans le navigateur, ou sur le compte du joueur s'il est connecté. Les decks de `decks/` sont de vrais
  Starter Decks Konami, deux par époque de règles (GOAT, Edison, actuelles), en lecture seule, à dupliquer pour les modifier.
- Les scripts des cartes sont servis à la demande depuis `data/CardScripts` par un
  middleware Vite (`vite.config.ts`).
- Images : téléchargées une seule fois depuis la banque d'images de YGOPRODeck puis
  gardées dans `data/pics/` (ignoré par git) ; case « Images » pour revenir aux
  cartes dessinées. Les cartes sont placées automatiquement (case « Choisir les zones »).
- Demandes gérées à la souris : actions de Main/Battle Phase (clic sur une carte
  en surbrillance), choix de cartes, Tributs, chaînes, zones, positions, oui/non,
  options, sommes (Rituel), déclarations (nom, nombre, Type, Attribut), compteurs.
  Seul l'ordre des effets déclenchés simultanément reste automatique.
- Tablette (écran tactile) : appui long sur une carte (plateau, main, journal, éditeur de deck) pour ouvrir sa fiche
  en grand, avec « Épingler » et « Monstres liés » en duel (`ui/touch.ts`, `ui/CardZoom.tsx`) ; main plus grande ;
  quand la barre du haut manque de place, les réglages du duel passent dans un menu « Réglages ».
- Application installable (PWA) : `public/manifest.webmanifest`, icônes `public/icon-*.png`, service worker
  `public/sw.js` (enregistré par `src/web/pwa.ts`, seulement dans le jeu compilé). Il garde le jeu au fil de son
  utilisation : page réseau d'abord, code compilé gardé, données des cartes servies depuis la copie et mises à jour
  en arrière-plan, images gardées (1 500 au plus), jamais `/api/*`. Hors ligne, on peut jouer contre l'IA avec ce qui
  a déjà été chargé. Lien « Installer l'application » en bas de l'accueil quand le navigateur le propose.
- Animations (case « Animations ») : le worker joint à chaque mise à jour des
  événements visuels (`worker/fxEvents.ts`) que `ui/fx.ts` joue dans l'ordre
  (pioche, déplacements, invocations, activations avec numéros de chaîne, attaques,
  dégâts, bandeaux de tour) avant de rendre la main au joueur.
