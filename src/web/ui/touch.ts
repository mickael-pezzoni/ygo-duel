/**
 * Écrans tactiles : appui long sur une carte (tout élément portant data-code) pour ouvrir sa fiche en grand.
 * Sur le terrain (case portant data-slot), l'appui long montre d'abord ce que montre le survol à la souris (liens
 * d'équipement, carte soulevée) tant que le doigt reste posé ; la fiche s'ouvre au lâcher.
 * Le survol n'existe pas au doigt : les fiches « au survol » sont ignorées quand le dernier pointeur était un doigt
 * (un tapotement simule un survol qui resterait affiché).
 */
import { useSyncExternalStore } from "react";

const HOLD_MS = 450;
const MOVE_TOLERANCE = 10;

let touch = false;
/** Le dernier pointeur utilisé est un doigt ou un stylet (pas une souris). */
export const usingTouch = () => touch;

/** Filtre pour les fonctions « survol » : sans effet au doigt. */
export function hoverFilter<T>(fn: (code: T | null) => void): (code: T | null) => void {
  return (code) => { if (code === null || !touch) fn(code); };
}

// --- Fiche ouverte par appui long ---

/** Compteurs posés sur la carte (lus dans data-counters, JSON), montrés sous la fiche. */
export type ZoomCounters = { type: number; count: number }[];

export interface ZoomAction { label: string; icon?: "pin" | "unpin" | "links" | "materials"; disabled?: boolean; run(): void }
/** Actions proposées sous la fiche (le duel y ajoute « Épingler », « Monstres liés »…). */
let zoomActions: ((code: number) => ZoomAction[]) | null = null;
export function setZoomActions(fn: ((code: number) => ZoomAction[]) | null) { zoomActions = fn; }

let zoomed: { code: number; actions: ZoomAction[]; counters: ZoomCounters } | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
export function openZoom(code: number, counters: ZoomCounters = []) { zoomed = { code, actions: zoomActions?.(code) ?? [], counters }; emit(); }
export function closeZoom() { zoomed = null; emit(); }
export function useZoom() {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => zoomed);
}

// --- Aperçu pendant l'appui long sur le terrain (équivalent du survol) ---

/** Case du terrain (data-slot) sous le doigt pendant l'appui long, ou null. */
let peeked: string | null = null;
const peekListeners = new Set<() => void>();
function setPeek(slot: string | null) {
  if (peeked === slot) return;
  peeked = slot;
  for (const l of peekListeners) l();
}
export function usePeek() {
  return useSyncExternalStore((fn) => { peekListeners.add(fn); return () => { peekListeners.delete(fn); }; }, () => peeked);
}
function readCounters(el: HTMLElement): ZoomCounters {
  try { return el.dataset.counters ? JSON.parse(el.dataset.counters) as ZoomCounters : []; } catch { return []; }
}

// --- Détection de l'appui long (une seule fois pour toute la page) ---

let installed = false;
export function installTouch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number; id: number } | null = null;
  /** Appui long en cours sur une case du terrain : la fiche s'ouvrira au lâcher. */
  let pending: { code: number; counters: ZoomCounters; id: number; x: number; y: number } | null = null;
  /** Après un appui long, le clic qui suit (lâcher du doigt) ne doit pas jouer la carte. */
  let swallowUntil = 0;
  const cancel = () => { if (timer) clearTimeout(timer); timer = null; start = null; };
  const dropPeek = () => { pending = null; setPeek(null); };

  window.addEventListener("pointerdown", (e) => {
    touch = e.pointerType !== "mouse";
    cancel();
    dropPeek();
    swallowUntil = 0;
    if (!touch) return;
    const el = (e.target as HTMLElement).closest?.<HTMLElement>("[data-code]");
    const code = Number(el?.dataset.code);
    if (!el || !code) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    timer = setTimeout(() => {
      const at = start ?? { x: 0, y: 0, id: -1 };
      timer = null;
      start = null;
      swallowUntil = Date.now() + 800;
      navigator.vibrate?.(15);
      const slot = el.dataset.slot;
      if (slot && el.isConnected) {
        // Sur le terrain : aperçu tant que le doigt reste posé, fiche au lâcher.
        pending = { code, counters: readCounters(el), ...at };
        setPeek(slot);
      } else openZoom(code, readCounters(el));
    }, HOLD_MS);
  }, true);
  window.addEventListener("pointermove", (e) => {
    if (start && e.pointerId === start.id && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE) cancel();
    // Le doigt glisse après l'aperçu (carte de la main traînée vers une zone…) : on n'ouvre pas la fiche.
    if (pending && e.pointerId === pending.id && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > MOVE_TOLERANCE * 2) {
      dropPeek();
      swallowUntil = 0;
    }
  }, true);
  /** Fin de l'appui : ouvre la fiche si un aperçu était en cours. */
  const release = (e: PointerEvent) => {
    cancel();
    if (!pending || e.pointerId !== pending.id) return;
    const { code, counters } = pending;
    dropPeek();
    swallowUntil = Date.now() + 800;
    openZoom(code, counters);
  };
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("scroll", () => { cancel(); dropPeek(); }, true);
  const swallow = (e: Event) => {
    if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); swallowUntil = 0; }
  };
  window.addEventListener("click", swallow, true);
  // Menu du navigateur (ou menu « clic droit » du jeu) à l'appui long sur une carte : remplacé par la fiche.
  window.addEventListener("contextmenu", (e) => {
    if (touch && (e.target as HTMLElement).closest?.("[data-code]")) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}
