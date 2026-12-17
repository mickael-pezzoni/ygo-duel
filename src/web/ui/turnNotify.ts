/**
 * Notification « À vous de jouer » : quand le duel attend une décision du joueur alors que le jeu n'est pas sous
 * ses yeux (onglet en arrière-plan, navigateur réduit, autre fenêtre au premier plan). Une seule notification par
 * absence : elle part à la première demande, puis plus rien jusqu'au retour sur le jeu.
 *
 * En plus de la notification : titre de l'onglet préfixé « ● » et pastille sur l'icône de l'application installée
 * (Windows, Android…), retirés au retour.
 *
 * Permission : demandée sur un clic du joueur (« Prêt ! » d'une partie en ligne, ou le bouton « Notifs » des
 * réglages du duel), jamais au chargement de la page. Un refus n'est pas redemandé.
 */
import { useEffect, useRef } from "react";
import type { DuelState } from "./useDuel.ts";

const KEY = "ygo.notify";
const ASKED = "ygo.notify.asked";
const TAG = "ygo-turn";

const supported = () => typeof window !== "undefined" && "Notification" in window;
let enabled = typeof localStorage !== "undefined" && localStorage.getItem(KEY) !== "0";

/** Notifications actives : voulues par le joueur et autorisées par le navigateur. */
export function notifyOn(): boolean { return enabled && supported() && Notification.permission === "granted"; }
/** Le navigateur a bloqué les notifications pour le jeu (à rétablir dans ses réglages). */
export function notifyBlocked(): boolean { return supported() && Notification.permission === "denied"; }
export const notifySupported = supported;

/** Bouton « Notifs » (clic) : active (en demandant la permission si besoin) ou coupe. Rend l'état obtenu. */
export async function toggleNotify(): Promise<boolean> {
  if (notifyOn()) { enabled = false; localStorage.setItem(KEY, "0"); return false; }
  enabled = true;
  localStorage.setItem(KEY, "1");
  if (supported() && Notification.permission === "default") {
    localStorage.setItem(ASKED, "1");
    await Notification.requestPermission().catch(() => "default");
  }
  return notifyOn();
}

/**
 * Au moment d'entrer dans un duel en ligne (clic sur « Prêt ! ») : demande la permission une fois, si le joueur
 * n'a jamais répondu ni coupé les notifications.
 */
export function askNotifyOnce() {
  if (!supported() || !enabled || Notification.permission !== "default" || localStorage.getItem(ASKED)) return;
  localStorage.setItem(ASKED, "1");
  void Notification.requestPermission().catch(() => {});
}

/** Le jeu n'est pas sous les yeux du joueur. */
const away = () => document.visibilityState === "hidden" || !document.hasFocus();

type Badged = Navigator & { setAppBadge?(n?: number): Promise<void>; clearAppBadge?(): Promise<void> };

async function show(title: string, body: string) {
  const options: NotificationOptions & { renotify?: boolean } = {
    body, tag: TAG, renotify: true, icon: "/icon-192-v2.png", badge: "/brand/badge-96.png",
  };
  // Service worker d'abord (seule voie sur Android ; clic géré par sw.js), sinon notification de la page.
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration().catch(() => undefined) : undefined;
  if (reg) { await reg.showNotification(title, options); return; }
  const n = new Notification(title, options);
  n.onclick = () => { window.focus(); n.close(); };
}

async function closeAll() {
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration().catch(() => undefined) : undefined;
  for (const n of (await reg?.getNotifications({ tag: TAG }).catch(() => [])) ?? []) n.close();
}

/** Texte de la notification : nouveau tour, ou réponse attendue pendant le tour adverse. */
export function turnMessage(state: Pick<DuelState, "board">, oppName: string): { title: string; body: string } {
  const b = state.board;
  if (b && b.turn > 0 && b.turnPlayer === b.me) return { title: "À vous de jouer !", body: `Tour ${b.turn} : c'est votre tour.` };
  return { title: "À vous de jouer !", body: `${oppName} attend votre réponse.` };
}

/**
 * Surveille le duel : à la première demande faite au joueur pendant son absence, notifie (une fois par absence).
 * oppName : nom de l'adversaire (« L'IA » contre l'ordinateur).
 */
export function useTurnNotify(state: DuelState, oppName: string) {
  /** Une notification est déjà partie pendant cette absence. */
  const sent = useRef(false);
  const baseTitle = useRef<string | null>(null);

  useEffect(() => {
    const back = () => {
      if (away()) return;
      sent.current = false;
      if (baseTitle.current !== null) { document.title = baseTitle.current; baseTitle.current = null; }
      void (navigator as Badged).clearAppBadge?.().catch(() => {});
      void closeAll();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, []);

  useEffect(() => {
    if (state.status !== "playing" || !state.request || state.replay || sent.current || !away()) return;
    sent.current = true;
    const msg = turnMessage(state, oppName);
    if (baseTitle.current === null) baseTitle.current = document.title;
    document.title = `● ${msg.title} · ${baseTitle.current}`;
    void (navigator as Badged).setAppBadge?.(1).catch(() => {});
    if (notifyOn()) void show(msg.title, msg.body).catch(() => {});
  }, [state.requestId, state.request]); // eslint-disable-line react-hooks/exhaustive-deps
}
