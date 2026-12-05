/**
 * Animations du duel, jouées par-dessus le plateau (calque #fx-layer) avec la
 * Web Animations API. Le plateau affiche déjà l'état final : les cartes qui
 * « arrivent » sont masquées jusqu'à ce que leur fantôme se pose.
 */
import { OcgLocation, OcgPhase } from "@n1xx1/ocgcore-wasm";
import type { FxEvent, FxRef } from "../protocol.ts";
import { loadPicturesSetting, missingPictures, pictureUrl } from "./pictures.ts";
import type { CardIndex } from "./text.ts";

export interface FxContext {
  cards: CardIndex;
  me: number;
  /** Variation de LP à appliquer à l'affichage au moment où l'animation la montre. */
  onLp(player: number, delta: number): void;
  /** Multiplicateur de durée (1 = normal). */
  speed: number;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const PILES = OcgLocation.DECK | OcgLocation.GRAVE | OcgLocation.REMOVED | OcgLocation.EXTRA;

function layer(): HTMLElement {
  let el = document.getElementById("fx-layer");
  if (!el) {
    el = document.createElement("div");
    el.id = "fx-layer";
    document.body.appendChild(el);
  }
  return el;
}

/** Élément du plateau correspondant à un emplacement (zone, carte en main, pile). */
function find(ref: FxRef): HTMLElement | null {
  const loc = ref.location & ~OcgLocation.OVERLAY; // un matériel Xyz est sous son monstre
  if (loc & PILES) return document.querySelector<HTMLElement>(`[data-pile="${ref.controller}-${loc}"]`);
  const exact = document.querySelector<HTMLElement>(`[data-ref="${ref.controller}-${loc}-${ref.sequence}"]`);
  if (exact) return exact;
  if (loc === OcgLocation.HAND) return document.querySelector<HTMLElement>(`[data-hand="${ref.controller}"]`);
  return null;
}

function center(el: Element) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function cardSize() {
  const board = document.querySelector(".duel__board");
  const cw = board ? parseFloat(getComputedStyle(board).getPropertyValue("--cw")) : NaN;
  const w = Number.isFinite(cw) ? cw : 70;
  return { w, h: w * 1.46 };
}

/** Une carte volante (face visible si code connu, sinon dos). */
function ghost(code: number, faceDown: boolean, scale = 1): HTMLElement {
  const { w, h } = cardSize();
  const el = document.createElement("div");
  el.className = "fxcard";
  el.style.width = `${w * scale}px`;
  el.style.height = `${h * scale}px`;
  if (code && !faceDown && loadPicturesSetting() && !missingPictures.has(code)) {
    const img = document.createElement("img");
    img.src = pictureUrl(code);
    img.draggable = false;
    el.appendChild(img);
  } else {
    el.classList.add(code && !faceDown ? "fxcard--face" : "fxcard--back");
  }
  layer().appendChild(el);
  return el;
}

function place(el: HTMLElement, x: number, y: number) {
  el.style.left = `${x - el.offsetWidth / 2}px`;
  el.style.top = `${y - el.offsetHeight / 2}px`;
}

/** Masque la carte affichée dans `el` le temps de l'animation (rend une fonction pour la réafficher). */
const hidden = new Set<HTMLElement>();

function hideCard(el: HTMLElement | null): () => void {
  const card = el?.querySelector<HTMLElement>(":scope > .card") ?? (el?.classList.contains("card") ? el : null);
  if (!card) return () => {};
  card.style.visibility = "hidden";
  hidden.add(card);
  return () => { card.style.visibility = ""; hidden.delete(card); };
}

function revealAll() {
  for (const card of hidden) card.style.visibility = "";
  hidden.clear();
}

/** Cartes de main piochées par un événement (les dernières de la main). */
function drawTargets(player: number, count: number): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[data-hand="${player}"] [data-ref]`)].slice(-count);
}

/**
 * Le plateau est déjà à jour quand les effets commencent : on cache tout de suite
 * les cartes qui vont arriver (pioches, déplacements vers une zone ou la main),
 * sinon elles seraient visibles pendant les effets qui précèdent (bandeau de tour…).
 */
function hideArrivals(events: readonly FxEvent[]) {
  for (const e of events) {
    if (e.kind === "draw") drawTargets(e.player, e.codes.length).forEach(hideCard);
    else if (e.kind === "move" && !((e.to.location & ~OcgLocation.OVERLAY) & PILES) && find(e.from) !== find(e.to)) hideCard(find(e.to));
  }
}

async function fly(code: number, faceDown: boolean, from: HTMLElement, to: HTMLElement, ms: number, opts: { destroyed?: boolean } = {}) {
  const a = center(from);
  const b = center(to);
  const g = ghost(code, faceDown);
  place(g, a.x, a.y);
  const reveal = hideCard(to);
  if (opts.destroyed) {
    g.classList.add("fxcard--destroyed");
    await g.animate([
      { transform: "translateX(0)", filter: "brightness(1)" },
      { transform: "translateX(-5px)", filter: "brightness(2) sepia(1) hue-rotate(-40deg) saturate(4)" },
      { transform: "translateX(5px)" },
      { transform: "translateX(-3px)" },
      { transform: "translateX(0)", filter: "brightness(1.4) sepia(1) hue-rotate(-40deg) saturate(3)" },
    ], { duration: 320 }).finished;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lift = Math.min(60, Math.hypot(dx, dy) / 5);
  await g.animate([
    { transform: "translate(0,0) scale(1)", opacity: 1 },
    { transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(1.12)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: opts.destroyed ? 0.5 : 1 },
  ], { duration: ms, easing: "cubic-bezier(.45,.05,.35,1)", fill: "forwards" }).finished;
  reveal();
  g.remove();
}

function burst(at: HTMLElement, color: string, size = 2.2) {
  const { x, y } = center(at);
  const { w } = cardSize();
  const ring = document.createElement("div");
  ring.className = "fxring";
  ring.style.setProperty("--fx-color", color);
  ring.style.width = ring.style.height = `${w * size}px`;
  layer().appendChild(ring);
  place(ring, x, y);
  void ring.animate([
    { transform: "scale(.2)", opacity: 0.9 },
    { transform: "scale(1)", opacity: 0 },
  ], { duration: 600, easing: "ease-out" }).finished.then(() => ring.remove());
}

/** Bandeau central (début de tour, Battle Phase…). */
async function banner(text: string, cls: string, ms: number) {
  const board = document.querySelector(".duel__board");
  if (!board) return;
  const { y } = center(board);
  const el = document.createElement("div");
  el.className = `fxbanner ${cls}`;
  el.innerHTML = `<span>${text}</span>`;
  layer().appendChild(el);
  el.style.left = `${board.getBoundingClientRect().left}px`;
  el.style.width = `${board.getBoundingClientRect().width}px`;
  el.style.top = `${y - el.offsetHeight / 2}px`;
  await el.animate([
    { opacity: 0, transform: "scaleY(0)" },
    { opacity: 1, transform: "scaleY(1)", offset: 0.15 },
    { opacity: 1, transform: "scaleY(1)", offset: 0.8 },
    { opacity: 0, transform: "scaleY(.4)" },
  ], { duration: ms, easing: "ease-out" }).finished;
  el.remove();
}

/** Grande carte au centre : « X active Y ». */
async function showcase(code: number, ctx: FxContext, player: number, ms: number) {
  const board = document.querySelector(".duel__board");
  if (!board) return;
  const { x, y } = center(board);
  const wrap = document.createElement("div");
  wrap.className = `fxshow ${player === ctx.me ? "fxshow--me" : "fxshow--opp"}`;
  const g = ghost(code, false, 2.3);
  g.remove();
  wrap.appendChild(g);
  const name = document.createElement("div");
  name.className = "fxshow__name";
  name.textContent = `${player === ctx.me ? "Vous activez" : "L'IA active"} « ${ctx.cards.get(code)?.name ?? "?"} »`;
  wrap.appendChild(name);
  layer().appendChild(wrap);
  place(wrap, x, y);
  await wrap.animate([
    { opacity: 0, transform: "scale(.6)" },
    { opacity: 1, transform: "scale(1.04)", offset: 0.15 },
    { opacity: 1, transform: "scale(1)", offset: 0.85 },
    { opacity: 0, transform: "scale(.96)" },
  ], { duration: ms, easing: "ease-out" }).finished;
  wrap.remove();
}

/** Numéros de chaîne affichés sur les cartes activées, jusqu'à la fin de la chaîne. */
const chainBadges = new Map<number, HTMLElement>();

function chainBadge(chain: number, at: HTMLElement) {
  const r = at.getBoundingClientRect();
  const el = document.createElement("div");
  el.className = "fxchain";
  el.textContent = String(chain);
  layer().appendChild(el);
  el.style.left = `${r.left + r.width / 2 - 13}px`;
  el.style.top = `${r.top + r.height / 2 - 13}px`;
  void el.animate([{ transform: "scale(2.2)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 250, easing: "ease-out" });
  chainBadges.get(chain)?.remove();
  chainBadges.set(chain, el);
}

export function clearFx() {
  revealAll();
  for (const b of chainBadges.values()) b.remove();
  chainBadges.clear();
  document.getElementById("fx-layer")?.replaceChildren();
}

/** Joue les événements dans l'ordre ; se termine quand tout est posé. */
export async function playFx(events: readonly FxEvent[], ctx: FxContext): Promise<void> {
  const t = (ms: number) => Math.round(ms * ctx.speed);
  hideArrivals(events);
  try {
  for (const e of events) {
    switch (e.kind) {
      case "turn":
        await banner(e.player === ctx.me ? "Votre tour" : "Tour de l'IA", e.player === ctx.me ? "fxbanner--me" : "fxbanner--opp", t(1000));
        break;
      case "phase":
        if (e.phase === OcgPhase.BATTLE_START) await banner("Battle Phase", "fxbanner--battle", t(700));
        break;
      case "draw": {
        const deck = find({ controller: e.player, location: OcgLocation.DECK, sequence: 0 });
        const targets = drawTargets(e.player, e.codes.length);
        if (!deck || targets.length === 0) break;
        await Promise.all(targets.map(async (slot, i) => {
          await wait(i * t(110));
          await fly(e.codes[i] ?? 0, e.player !== ctx.me, deck, slot, t(420));
        }));
        break;
      }
      case "move": {
        const from = find(e.from);
        const to = find(e.to);
        if (!from || !to || from === to) break;
        await fly(e.code, e.faceDown, from, to, t(e.destroyed ? 420 : 380), { destroyed: e.destroyed });
        break;
      }
      case "summon": {
        const at = find(e.at);
        if (!at) break;
        burst(at, e.special ? "#5fd3ff" : "#ffd25e", e.special ? 2.8 : 2.2);
        const card = at.querySelector<HTMLElement>(":scope > .card");
        if (card) {
          const base = getComputedStyle(card).transform;
          const tr = base === "none" ? "" : base;
          await card.animate([
            { transform: `${tr} scale(1.35)`, filter: "brightness(2.2)" },
            { transform: `${tr} scale(1)`, filter: "brightness(1)" },
          ], { duration: t(380), easing: "ease-out" }).finished;
        } else await wait(t(250));
        break;
      }
      case "activate": {
        const at = find(e.at);
        if (at) {
          at.querySelector(".card")?.animate(
            [{ boxShadow: "0 0 0 0 rgba(255,210,94,0)" }, { boxShadow: "0 0 24px 8px rgba(255,210,94,.9)" }, { boxShadow: "0 0 0 0 rgba(255,210,94,0)" }],
            { duration: t(900) });
          burst(at, "#ffd25e", 1.8);
        }
        await showcase(e.code, ctx, e.player, t(e.player === ctx.me ? 750 : 1150));
        if (at) chainBadge(e.chain, at);
        break;
      }
      case "solving": {
        const b = chainBadges.get(e.chain);
        if (b) await b.animate([{ transform: "scale(1)" }, { transform: "scale(1.6)" }, { transform: "scale(1)" }], { duration: t(320) }).finished;
        break;
      }
      case "negated": {
        const b = chainBadges.get(e.chain);
        if (b) { b.classList.add("fxchain--negated"); b.textContent = "✕"; }
        await wait(t(300));
        break;
      }
      case "chainEnd":
        for (const b of chainBadges.values()) {
          void b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 }).finished.then(() => b.remove());
        }
        chainBadges.clear();
        break;
      case "attack": {
        const from = find(e.from);
        const card = from?.querySelector<HTMLElement>(":scope > .card");
        if (!from || !card) break;
        const target = e.to ? find(e.to) : document.querySelector<HTMLElement>(`[data-hand="${1 - e.from.controller}"]`);
        if (!target) break;
        const a = center(from);
        const b = center(target);
        const dx = (b.x - a.x) * 0.75;
        const dy = (b.y - a.y) * 0.75;
        card.style.zIndex = "20";
        const lunge = card.animate([
          { transform: "translate(0,0) scale(1)" },
          { transform: `translate(${-dx * 0.08}px, ${-dy * 0.08}px) scale(1.12)`, offset: 0.3 },
          { transform: `translate(${dx}px, ${dy}px) scale(1.12)`, offset: 0.6 },
          { transform: "translate(0,0) scale(1)" },
        ], { duration: t(650), easing: "ease-in-out" });
        await wait(t(390));
        burst(target, "#ff5a4f", 1.6);
        const tc = target.querySelector<HTMLElement>(":scope > .card");
        tc?.animate([{ transform: tc.style.transform }, { filter: "brightness(2.5)" }, { filter: "brightness(1)" }], { duration: t(250) });
        await lunge.finished;
        card.style.zIndex = "";
        break;
      }
      case "lp": {
        ctx.onLp(e.player, e.delta);
        if (e.delta <= -2000) document.querySelector(".field")?.animate(
          [{ transform: "translate(0,0)" }, { transform: "translate(-6px,3px)" }, { transform: "translate(5px,-3px)" }, { transform: "translate(-3px,2px)" }, { transform: "translate(0,0)" }],
          { duration: 350 });
        await wait(t(500));
        break;
      }
      case "coin":
        await banner(`Pièce : ${e.results.map((r) => (r ? "Face" : "Pile")).join(", ")}`, "fxbanner--luck", t(1100));
        break;
      case "dice":
        await banner(`Dé : ${e.results.join(", ")}`, "fxbanner--luck", t(1100));
        break;
    }
  }
  } finally {
    // Une carte dont l'animation n'a pas eu lieu (emplacement introuvable…) ne doit pas rester cachée.
    revealAll();
  }
}
