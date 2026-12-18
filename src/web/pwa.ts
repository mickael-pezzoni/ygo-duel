/**
 * Application installable (PWA) : enregistrement du service worker (public/sw.js, seulement dans le jeu compilé)
 * et bouton « Installer l'application » (Chrome, Edge… ; sur iPhone / iPad, l'installation passe par le menu Partager).
 */
import { useSyncExternalStore } from "react";

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function setupPwa() {
  if (typeof window === "undefined") return;
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js").catch(() => {}); });
  }
  // Le navigateur propose l'installation : on garde la proposition pour notre propre bouton.
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallPrompt; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; emit(); });
  if (import.meta.env.PROD) watchUpdates();
}

/* Nouvelle version en ligne alors que le jeu tourne encore sur l'ancienne (onglet ou application restés ouverts) :
   un bandeau propose de recharger. On compare le script principal de la page en ligne à celui qui tourne. */
let updateReady = false;
const updateListeners = new Set<() => void>();
const scriptOf = (html: string) => /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1] ?? null;

function flagUpdate() {
  if (updateReady) return;
  updateReady = true;
  for (const l of updateListeners) l();
}

async function checkUpdate() {
  if (updateReady || !navigator.onLine) return;
  const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
  if (!current) return;
  try {
    const res = await fetch("/", { cache: "no-store" });
    if (!res.ok) return;
    const online = scriptOf(await res.text());
    if (online && online !== current) flagUpdate();
  } catch { /* hors ligne */ }
}

function watchUpdates() {
  // Au retour sur le jeu, et toutes les 15 minutes s'il reste au premier plan.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkUpdate(); });
  window.setInterval(() => { if (document.visibilityState === "visible") void checkUpdate(); }, 15 * 60_000);
  // Morceau de code de l'ancienne version introuvable (supprimé par la mise en ligne) : même remède.
  window.addEventListener("vite:preloadError", (e) => { e.preventDefault(); flagUpdate(); });
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore((fn) => { updateListeners.add(fn); return () => { updateListeners.delete(fn); }; }, () => updateReady);
}

/** Le jeu tourne déjà comme application installée. */
const standalone = () => window.matchMedia("(display-mode: standalone)").matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
/** iPhone / iPad (Safari) : pas de proposition d'installation, seulement « Sur l'écran d'accueil ». */
const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export type InstallState = "prompt" | "ios" | null;
export function useInstall(): InstallState {
  const can = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => deferred !== null);
  if (standalone()) return null;
  if (can) return "prompt";
  return ios() ? "ios" : null;
}

export async function install() {
  const d = deferred;
  if (!d) return;
  await d.prompt();
  await d.userChoice.catch(() => null);
  deferred = null;
  emit();
}
