/**
 * Service worker de l'application installable (PWA) : garde le jeu pour qu'il démarre vite, et même hors ligne
 * pour ce qui a déjà été chargé (un duel contre l'IA avec des cartes déjà vues). Rien n'est téléchargé d'avance :
 * les fichiers sont gardés au fil de leur utilisation.
 *
 *   - page du jeu (navigation) : réseau d'abord (toujours la dernière version), copie gardée hors ligne ;
 *   - /assets/* (code compilé, nom avec empreinte) : gardé, jamais redemandé ;
 *   - /data/* (base des cartes, scripts, formats, decks) : copie gardée servie tout de suite, mise à jour en arrière-plan ;
 *   - /data/pics/*, /data/sounds/* (images, bruitages) : gardés (images : nombre limité) ;
 *   - /api/* (comptes, parties en ligne) et le reste : jamais gardés.
 *
 * Changer VERSION efface les anciennes copies.
 */
const VERSION = "v2";
const PAGES = `duel-pages-${VERSION}`;
const CODE = `duel-code-${VERSION}`;
const DATA = `duel-data-${VERSION}`;
const PICS = `duel-pics-${VERSION}`;
const MAX_PICS = 1500;
const MAX_CODE = 60;

self.addEventListener("install", (event) => {
  // La page d'accueil, pour pouvoir démarrer hors ligne dès la première visite.
  event.waitUntil(caches.open(PAGES).then((c) => c.add("/")).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  const keep = new Set([PAGES, CODE, DATA, PICS]);
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("duel-") && !keep.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

/** Garde au plus max entrées (les plus anciennes partent). */
async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function store(name, request, response, max) {
  if (!response || !response.ok || response.type === "opaque") return;
  const cache = await caches.open(name);
  await cache.put(request, response);
  if (max) await trim(name, max);
}

/** Réseau d'abord ; hors ligne, la copie gardée (pour toutes les adresses du jeu : la page d'accueil). */
async function page(event) {
  try {
    const res = await fetch(event.request);
    if (res.ok) event.waitUntil(store(PAGES, "/", res.clone()));
    return res;
  } catch {
    return (await caches.match("/", { cacheName: PAGES })) ?? Response.error();
  }
}

/** Copie gardée si elle existe, sinon réseau (et la réponse est gardée). */
async function cacheFirst(event, name, max) {
  const hit = await caches.match(event.request, { cacheName: name });
  if (hit) return hit;
  const res = await fetch(event.request);
  event.waitUntil(store(name, event.request, res.clone(), max));
  return res;
}

/** Copie gardée servie tout de suite, mise à jour en arrière-plan ; sans copie, réseau. */
async function staleWhileRevalidate(event, name) {
  const hit = await caches.match(event.request, { cacheName: name });
  const update = fetch(event.request).then(async (res) => { await store(name, event.request, res.clone()); return res; });
  if (hit) {
    event.waitUntil(update.catch(() => {}));
    return hit;
  }
  return update;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  // Pages à part (tests, prototypes) : jamais gardées (elles remplaceraient la page du jeu gardée pour le hors ligne).
  if (path.startsWith("/api/") || path === "/healthz" || path.startsWith("/son-test") || path.startsWith("/proto")) return;
  // Requêtes partielles (lecture audio/vidéo) : laissées au navigateur.
  if (req.headers.has("range")) return;

  if (req.mode === "navigate") return event.respondWith(page(event));
  if (path.startsWith("/assets/")) return event.respondWith(cacheFirst(event, CODE, MAX_CODE));
  if (path.startsWith("/data/pics/")) return event.respondWith(cacheFirst(event, PICS, MAX_PICS));
  if (path.startsWith("/data/sounds/")) return event.respondWith(cacheFirst(event, DATA));
  if (path.startsWith("/data/")) return event.respondWith(staleWhileRevalidate(event, DATA));
});

// Notification « À vous de jouer » (src/web/ui/turnNotify.ts) : un clic ramène sur le jeu (fenêtre déjà ouverte de
// préférence, sinon une nouvelle).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = wins.find((c) => c.visibilityState === "visible") ?? wins[0];
    if (win) return win.focus();
    return self.clients.openWindow("/");
  })());
});
