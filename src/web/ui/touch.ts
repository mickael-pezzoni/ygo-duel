/**
 * Écrans tactiles : appui long sur une carte (tout élément portant data-code) pour ouvrir sa fiche en grand.
 * Le survol n'existe pas au doigt : les fiches « au survol » sont ignorées quand le dernier pointeur était un doigt
 * (un tapotement simule un survol qui resterait affiché).
 */
import { useSyncExternalStore } from "react";

const HOLD_MS = 450;
const MOVE_TOLERANCE = 10;

let touch = false;
/** Le dernier pointeur utilisé est un doigt ou un stylet (pas une souris). */
export const usingTouch = () => touch;

/*
 * Fiche au survol après un court arrêt sur la carte (balayer les cartes ne fait rien clignoter). Une fois une fiche
 * affichée, passer à une carte voisine la change aussitôt ; elle se ferme un instant après qu'on a quitté les cartes.
 * Un seul pointeur : un seul survol en attente pour toute la page.
 */
const SHOW_MS = 200;
const HIDE_MS = 100;
let shown = false;
let timer = 0;

/** Filtre pour les fonctions « survol » : sans effet au doigt, et avec un court délai à la souris. */
export function hoverFilter<T>(fn: (code: T | null) => void): (code: T | null) => void {
  return (code) => {
    if (code !== null && touch) return;
    window.clearTimeout(timer);
    if (code === null) {
      timer = window.setTimeout(() => { shown = false; fn(null); }, HIDE_MS);
      return;
    }
    if (shown) { fn(code); return; }
    timer = window.setTimeout(() => { shown = true; fn(code); }, SHOW_MS);
  };
}

// --- Fiche ouverte par appui long ---

export interface ZoomAction { label: string; icon?: "pin" | "unpin" | "links" | "materials"; disabled?: boolean; run(): void }
/** Actions proposées sous la fiche (le duel y ajoute « Épingler », « Monstres liés »…). */
let zoomActions: ((code: number) => ZoomAction[]) | null = null;
export function setZoomActions(fn: ((code: number) => ZoomAction[]) | null) { zoomActions = fn; }

let zoomed: { code: number; actions: ZoomAction[] } | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
export function openZoom(code: number) { zoomed = { code, actions: zoomActions?.(code) ?? [] }; emit(); }
export function closeZoom() { zoomed = null; emit(); }
export function useZoom() {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => zoomed);
}

// --- Détection de l'appui long (une seule fois pour toute la page) ---

let installed = false;
export function installTouch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number; id: number } | null = null;
  /** Après un appui long, le clic qui suit (lâcher du doigt) ne doit pas jouer la carte. */
  let swallowUntil = 0;
  const cancel = () => { if (timer) clearTimeout(timer); timer = null; start = null; };

  window.addEventListener("pointerdown", (e) => {
    touch = e.pointerType !== "mouse";
    cancel();
    swallowUntil = 0;
    if (!touch) return;
    const el = (e.target as HTMLElement).closest?.<HTMLElement>("[data-code]");
    const code = Number(el?.dataset.code);
    if (!el || !code) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    timer = setTimeout(() => {
      timer = null;
      start = null;
      swallowUntil = Date.now() + 800;
      navigator.vibrate?.(15);
      openZoom(code);
    }, HOLD_MS);
  }, true);
  window.addEventListener("pointermove", (e) => {
    if (start && e.pointerId === start.id && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE) cancel();
  }, true);
  window.addEventListener("pointerup", cancel, true);
  window.addEventListener("pointercancel", cancel, true);
  window.addEventListener("scroll", cancel, true);
  const swallow = (e: Event) => {
    if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); swallowUntil = 0; }
  };
  window.addEventListener("click", swallow, true);
  // Menu du navigateur (ou menu « clic droit » du jeu) à l'appui long sur une carte : remplacé par la fiche.
  window.addEventListener("contextmenu", (e) => {
    if (touch && (e.target as HTMLElement).closest?.("[data-code]")) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}
