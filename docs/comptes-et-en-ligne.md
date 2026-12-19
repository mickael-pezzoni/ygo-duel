# Comptes, parties en ligne et historique

## Comptes joueurs

Sans compte, on joue normalement : les decks restent dans le navigateur (perdus si on vide ses données).
Avec un compte, les decks sont enregistrés sur le serveur (`server/accounts.ts`, base SQLite intégrée à Node
`node:sqlite`, fichier `ygo.sqlite` dans le dossier de cache) ; à la première connexion, les decks du
navigateur sont ajoutés au compte.

- Connexion sans mot de passe : un code à 6 chiffres envoyé par e-mail (Resend), valable 10 minutes
  (5 essais, envois limités), puis cookie de session HttpOnly de 180 jours, prolongé quand le joueur revient.
  Codes et sessions sont gérés par [Better Auth](https://better-auth.com) (`server/auth.ts`, plugin emailOTP) ;
  sa clé de signature vient de `BETTER_AUTH_SECRET`, ou à défaut est tirée au hasard et gardée en base.
- Demande de compte : depuis la fenêtre de connexion, on peut demander un compte ; les administrateurs sont prévenus
  par e-mail et acceptent ou refusent la demande (« Joueurs et invitations »).
- Comptes sur invitation : rôles `admin` et `user` ; seuls les administrateurs invitent (menu du compte →
  « Joueurs et invitations »), changent un rôle ou suppriment un compte. Les premiers administrateurs
  viennent de `ADMIN_EMAILS`.
- Réglages : voir `.env.example` (`.env.local` en développement, `.env` à côté de `docker-compose.yml`
  en production). Sans `RESEND_API_KEY`, les e-mails sont écrits dans la console du serveur.

## Parties en ligne

Onglet « En ligne » (`/en-ligne`) : chacun joue avec son deck contre un autre joueur, en direct.
Pas besoin de compte : sans compte, on choisit un pseudo (gardé dans le navigateur).

- Créer une partie : format, publique (visible dans la liste « Parties publiques ») ou sur invitation,
  chrono par tour (aucun, 1, 2, 3 ou 5 min ; à zéro, le joueur perd), qui commence (pile ou face, moi, l'adversaire).
  On partage ensuite le lien `/partie/<CODE>` ou le code (« K7F-2QX ») ; chacun choisit son deck et clique « Prêt ! ».
- Amis (comptes seulement) : ajout par pseudo, demandes à accepter, présence (en ligne depuis moins de 3 min),
  invitation à une partie en un clic.
- Spectateurs : à la création, on choisit si la partie accepte des spectateurs (tous, amis seulement, aucun).
  Les duels publics en cours sont listés dans « Parties publiques » (`/api/parties/live`) et on peut aller regarder
  un ami en plein duel. Le spectateur voit le duel en direct, sans les cartes cachées (`ui/Watch.tsx`).
- Pendant le duel : émotes, abandon, revanche (le perdant commence). Un joueur déconnecté a 60 s pour revenir ;
  ensuite l'adversaire peut réclamer la victoire.

Fonctionnement : les deux navigateurs font tourner le même duel (même graine) et la salle (`server/party.ts`)
relaie dans l'ordre les réponses de chacun au moteur (« coups » numérotés) par WebSocket. Une reconnexion
rejoue tous les coups. Le serveur ne vérifie pas les coups : un tricheur pourrait voir la main adverse
(choix assumé pour commencer ; un moteur côté serveur pourrait s'appuyer sur les mêmes coups numérotés).
Sous Node, WebSocket maison sans dépendance (`server/nodeWs.ts`) et salles en SQLite ; sous Cloudflare, un
Durable Object par partie (API d'hibernation). Routes : `server/parties.ts`.

## Historique des parties et replays

Avec un compte : page « Historique » (`/historique`) avec les parties terminées (contre l'IA et en ligne), filtres
(type d'adversaire, période, deck), bilan et statistiques (dont la durée des duels : toujours en ligne, contre l'IA seulement avec un chrono). Chaque partie se revoit sur le vrai plateau (`/replay/<id>` :
lecture, pause, étape par étape, tour par tour, vitesse, cartes cachées de l'adversaire) et se partage par un lien
(`/r/<jeton>`, lisible sans compte).

Le moteur étant déterministe, un replay n'est que la graine, les decks et toutes les réponses données au moteur
(des deux joueurs). Les duels contre l'IA sont envoyés par le navigateur à la fin ; les parties en ligne sont
enregistrées par la salle (abandon, temps écoulé, déconnexion compris). Le lecteur rejoue la partie dans son propre
worker. Une mise à jour du moteur ou des scripts des cartes peut décaler un vieux replay : il le signale.
Contre l'IA, un chrono par tour est possible (désactivé par défaut) : à zéro, le duel est perdu.
Serveur : `server/matches.ts` ; interface : `ui/History.tsx`, `ui/Replay.tsx`. 500 parties gardées par compte.
