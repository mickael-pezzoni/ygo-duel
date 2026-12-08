/**
 * Animations du duel, jouées par-dessus le plateau (calque #fx-layer) avec la
 * Web Animations API. Le plateau affiche déjà l'état final : les cartes qui
 * « arrivent » sont masquées jusqu'à ce que leur fantôme se pose.
 */
import { OcgLocation, OcgPhase } from "@n1xx1/ocgcore-wasm";
import { DRAW_STEP, sfx } from "./sounds.ts";
import type { FxEvent, FxRef, MoveCause, SummonStyle } from "../protocol.ts";
import { loadPicturesSetting, missingPictures, pictureUrl } from "./pictures.ts";
import type { CardIndex } from "./text.ts";

export interface FxContext {
  cards: CardIndex;
  me: number;
  /** Pseudo de l'adversaire en ligne (null : l'IA). */
  oppName: string | null;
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
/**
 * Emplacements de main d'une pioche. La main affichée est déjà l'état final : une pioche suivie
 * d'autres dans les mêmes effets (main de départ puis pioche du tour 1) arrive avant leurs cartes.
 */
function drawTargets(player: number, count: number, later = 0): HTMLElement[] {
  const slots = [...document.querySelectorAll<HTMLElement>(`[data-hand="${player}"] [data-ref]`)];
  const end = Math.max(0, slots.length - later);
  return slots.slice(Math.max(0, end - count), end);
}

/** Pour chaque pioche (indice de l'événement) : cartes piochées ensuite par le même joueur. */
function drawsAfter(events: readonly FxEvent[]): Map<number, number> {
  const out = new Map<number, number>();
  const pending = new Map<number, number>();
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.kind !== "draw") continue;
    out.set(i, pending.get(e.player) ?? 0);
    pending.set(e.player, (pending.get(e.player) ?? 0) + e.codes.length);
  }
  return out;
}

/**
 * Le plateau est déjà à jour quand les effets commencent : on cache tout de suite
 * les cartes qui vont arriver (pioches, déplacements vers une zone ou la main),
 * sinon elles seraient visibles pendant les effets qui précèdent (bandeau de tour…).
 */
/**
 * Cartes qui quittent le terrain pendant les effets : le plateau est déjà à jour, leur zone
 * est donc vide. Une copie reste affichée à leur place jusqu'à leur départ (indice de l'événement).
 */
const standIns = new Map<number, HTMLElement>();
/** Copie présente sur une zone (pour la cible d'une attaque). */
const standInAt = new Map<string, HTMLElement>();
/**
 * Copies dont la carte n'arrive sur le terrain que pendant ces mêmes effets (Magie activée depuis la main
 * puis envoyée au cimetière) : invisibles jusqu'à l'atterrissage de la carte (indice de ce déplacement).
 */
const standInsAfter = new Map<number, HTMLElement[]>();
const refId = (r: { controller: number; location: number; sequence: number }) => `${r.controller}-${r.location & ~OcgLocation.OVERLAY}-${r.sequence}`;

function placeStandIns(events: readonly FxEvent[]) {
  const taken = new Set<string>();
  events.forEach((e, i) => {
    if (e.kind !== "move") return;
    const loc = e.from.location & ~OcgLocation.OVERLAY;
    if (loc !== OcgLocation.MZONE && loc !== OcgLocation.SZONE) return;
    if ((e.from.location & OcgLocation.OVERLAY) !== 0) return; // matériel Xyz : sous le monstre
    const id = refId(e.from);
    if (taken.has(id)) return;
    taken.add(id);
    const zone = find(e.from);
    // Une carte y est encore affichée (sauf si elle n'y arrive qu'ensuite : monstre invoqué à la place d'un sacrifié).
    const shown = zone?.querySelector<HTMLElement>(":scope > .card");
    if (!zone || (shown && shown.style.visibility !== "hidden")) return;
    const r = zone.getBoundingClientRect();
    const g = ghost(e.code, e.faceDown);
    g.classList.add("fxstandin");
    if (e.fromDefense) g.style.transform = "rotate(-90deg)";
    place(g, r.left + r.width / 2, r.top + r.height / 2);
    standIns.set(i, g);
    standInAt.set(id, g);
    // La carte arrive-t-elle d'abord dans cette zone pendant ces effets ? Copie cachée jusque-là.
    for (let k = i - 1; k >= 0; k--) {
      const a = events[k]!;
      if (a.kind === "move" && refId(a.to) === id && refId(a.from) !== id) {
        g.style.visibility = "hidden";
        standInsAfter.set(k, [...(standInsAfter.get(k) ?? []), g]);
        break;
      }
    }
  });
}

function clearStandIns() {
  for (const g of standIns.values()) g.remove();
  standIns.clear();
  standInAt.clear();
  standInsAfter.clear();
}

/** Déplacements vers le terrain suivis de l'invocation Fusion / Synchro / Xyz / Lien / Rituel du même monstre. */
let materializing = new Set<number>();
function bigSummonArrivals(events: readonly FxEvent[]): Set<number> {
  const out = new Set<number>();
  events.forEach((e, i) => {
    if (e.kind !== "summon" || !SUMMON_FX[e.style]) return;
    for (let k = i - 1; k >= 0 && k >= i - 4; k--) {
      const m = events[k]!;
      if (m.kind === "move" && refId(m.to) === refId(e.at)) { out.add(k); break; }
    }
  });
  return out;
}

function hideArrivals(events: readonly FxEvent[], later: Map<number, number>) {
  for (const [i, e] of events.entries()) {
    if (e.kind === "draw") drawTargets(e.player, e.codes.length, later.get(i)).forEach(hideCard);
    else if (e.kind === "move" && !((e.to.location & ~OcgLocation.OVERLAY) & PILES) && find(e.from) !== find(e.to)) hideCard(find(e.to));
  }
}

async function fly(code: number, faceDown: boolean, from: HTMLElement, to: HTMLElement, ms: number,
  opts: { destroyed?: boolean; spent?: boolean; fromDefense?: boolean; toDefense?: boolean } = {}) {
  const r0 = opts.fromDefense ? -90 : 0;
  const r1 = opts.toDefense ? -90 : 0;
  const a = center(from);
  const b = center(to);
  const g = ghost(code, faceDown);
  place(g, a.x, a.y);
  g.style.transform = `rotate(${r0}deg)`;
  const reveal = hideCard(to);
  if (opts.destroyed) {
    g.classList.add("fxcard--destroyed");
    await g.animate([
      { transform: `translateX(0) rotate(${r0}deg)`, filter: "brightness(1)" },
      { transform: `translateX(-5px) rotate(${r0}deg)`, filter: "brightness(2) sepia(1) hue-rotate(-40deg) saturate(4)" },
      { transform: `translateX(5px) rotate(${r0}deg)` },
      { transform: `translateX(-3px) rotate(${r0}deg)` },
      { transform: `translateX(0) rotate(${r0}deg)`, filter: "brightness(1.4) sepia(1) hue-rotate(-40deg) saturate(3)" },
    ], { duration: 320 }).finished;
  }
  if (opts.spent) {
    g.classList.add("fxcard--spent");
    // Effet terminé : la carte pâlit doucement avant de partir (rien de violent, elle n'est pas détruite).
    await g.animate([
      { filter: "brightness(1.25) saturate(1)" },
      { filter: "brightness(.8) saturate(.25)" },
    ], { duration: 300, easing: "ease-out", fill: "forwards" }).finished;
    g.style.filter = "brightness(.8) saturate(.25)";
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lift = Math.min(60, Math.hypot(dx, dy) / 5);
  await g.animate([
    { transform: `translate(0,0) scale(1) rotate(${r0}deg)`, opacity: 1 },
    { transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(1.12) rotate(${(r0 + r1) / 2}deg)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(1) rotate(${r1}deg)`, opacity: opts.destroyed ? 0.5 : opts.spent ? 0.7 : 1 },
  ], { duration: ms, easing: "cubic-bezier(.45,.05,.35,1)", fill: "forwards" }).finished;
  reveal();
  g.remove();
}

type Vanish = (code: number, faceDown: boolean, from: HTMLElement, t: (ms: number) => number, defense: boolean) => Promise<void>;

/** Particules lumineuses qui montent (âme d'un monstre sacrifié). */
function motes(at: { x: number; y: number }, spread: number, color: string, n: number, ms: number) {
  for (let i = 0; i < n; i++) {
    const m = document.createElement("div");
    m.className = "fxmote";
    m.style.setProperty("--fx-color", color);
    layer().appendChild(m);
    const x0 = at.x + (Math.random() - 0.5) * spread;
    const y0 = at.y + (Math.random() - 0.3) * spread * 1.2;
    m.style.left = `${x0 - 3}px`;
    m.style.top = `${y0 - 3}px`;
    const rise = 70 + Math.random() * 90;
    const drift = (Math.random() - 0.5) * 40;
    void m.animate([
      { transform: "translate(0,0) scale(.4)", opacity: 0 },
      { transform: `translate(${drift / 3}px, ${-rise / 4}px) scale(1)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${drift}px, ${-rise}px) scale(.3)`, opacity: 0 },
    ], { duration: ms * (0.7 + Math.random() * 0.6), delay: Math.random() * ms * 0.35, easing: "ease-out", fill: "backwards" })
      .finished.then(() => m.remove());
  }
}

/** Sacrifice : la carte s'illumine, s'élève et se dissout en lumière (pas d'explosion : elle est offerte). */
const tribute: Vanish = async (code, faceDown, from, t, defense) => {
  const r0 = defense ? -90 : 0;
  const a = center(from);
  const { w } = cardSize();
  const g = ghost(code, faceDown);
  g.classList.add("fxcard--tribute");
  place(g, a.x, a.y);
  sfx("tribute");
  await g.animate([
    { transform: `translateY(0) rotate(${r0}deg) scale(1)`, filter: "brightness(1) saturate(1)" },
    { transform: `translateY(-6px) rotate(${r0}deg) scale(1.06)`, filter: "brightness(1.7) saturate(.6) sepia(.5)" },
  ], { duration: t(320), easing: "ease-out", fill: "forwards" }).finished;
  motes(a, w * 0.9, "#ffe7a3", 26, t(1000));
  await g.animate([
    { transform: `translateY(-6px) rotate(${r0}deg) scale(1.06)`, filter: "brightness(1.7) saturate(.6) sepia(.5) blur(0)", opacity: 1 },
    { transform: `translateY(-46px) rotate(${r0}deg) scale(.92)`, filter: "brightness(3) saturate(0) blur(3px)", opacity: 0 },
  ], { duration: t(560), easing: "ease-in", fill: "forwards" }).finished;
  g.remove();
};

/** Matériel (Fusion, Synchro, Lien…) : la carte tourbillonne et se fond dans un vortex de couleur. */
const vortex = (color: string): Vanish => async (code, faceDown, from, t, defense) => {
  const r0 = defense ? -90 : 0;
  const a = center(from);
  const g = ghost(code, faceDown);
  g.style.setProperty("--fx-color", color);
  g.classList.add("fxcard--material");
  place(g, a.x, a.y);
  sfx("material");
  burst(from, color, 1.6);
  await g.animate([
    { transform: `rotate(${r0}deg) scale(1)`, opacity: 1, filter: "brightness(1)" },
    { transform: `rotate(${r0 + 200}deg) scale(.7)`, opacity: 1, filter: "brightness(1.6)", offset: 0.5 },
    { transform: `rotate(${r0 + 540}deg) scale(0)`, opacity: 0, filter: "brightness(2.4)" },
  ], { duration: t(620), easing: "cubic-bezier(.5,0,.75,.4)", fill: "forwards" }).finished;
  g.remove();
};

/** Bannie : la carte blanchit, s'aplatit en une fente lumineuse et disparaît (hors du jeu). */
const banish: Vanish = async (code, faceDown, from, t, defense) => {
  const r0 = defense ? -90 : 0;
  const a = center(from);
  const g = ghost(code, faceDown);
  g.classList.add("fxcard--banish");
  place(g, a.x, a.y);
  sfx("banish");
  await g.animate([
    { transform: `rotate(${r0}deg) scale(1, 1)`, filter: "brightness(1) saturate(1)", opacity: 1 },
    { transform: `rotate(${r0}deg) scale(1.05, 1.05)`, filter: "brightness(2.2) saturate(0) hue-rotate(160deg)", opacity: 1, offset: 0.35 },
    { transform: `rotate(${r0}deg) scale(1.25, .02)`, filter: "brightness(4) saturate(0)", opacity: 0.9, offset: 0.8 },
    { transform: `rotate(${r0}deg) scale(0, .02)`, filter: "brightness(4) saturate(0)", opacity: 0 },
  ], { duration: t(560), easing: "ease-in", fill: "forwards" }).finished;
  g.remove();
};

const VANISH: Partial<Record<MoveCause, Vanish>> = {
  tribute,
  fusion: vortex("#b46bff"),
  synchro: vortex("#e8f4ff"),
  link: vortex("#3fa0ff"),
  material: vortex("#ffd25e"),
  banish,
};

/* ---------------------------------------------------------------------
   Invocations, retournements, cibles, équipements, mélanges, compteurs
   --------------------------------------------------------------------- */

/** Élément centré sur `at`, ajouté au calque des effets. */
function fxEl(cls: string, at: { x: number; y: number }, w: number, h = w): HTMLElement {
  const el = document.createElement("div");
  el.className = cls;
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  layer().appendChild(el);
  el.style.left = `${at.x - w / 2}px`;
  el.style.top = `${at.y - h / 2}px`;
  return el;
}

/** La carte affichée dans une zone, ou sa copie si elle a déjà quitté le terrain. */
function cardIn(ref: FxRef): HTMLElement | null {
  return find(ref)?.querySelector<HTMLElement>(":scope > .card") ?? standInAt.get(refId(ref)) ?? null;
}

/** Montre une carte cachée en attendant son animation (sans attendre la fin des effets). */
function unhide(card: HTMLElement | null) {
  if (!card) return;
  card.style.visibility = "";
  hidden.delete(card);
}

/** Particules attirées vers un point (énergie qui converge). */
function inward(at: { x: number; y: number }, radius: number, color: string, n: number, ms: number) {
  for (let i = 0; i < n; i++) {
    const m = document.createElement("div");
    m.className = "fxmote";
    m.style.setProperty("--fx-color", color);
    layer().appendChild(m);
    m.style.left = `${at.x - 4}px`;
    m.style.top = `${at.y - 4}px`;
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.5;
    const d = radius * (0.8 + Math.random() * 0.5);
    const spin = (Math.random() < 0.5 ? -1 : 1) * 0.9;
    void m.animate([
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(1.2)`, opacity: 0 },
      { transform: `translate(${Math.cos(a + spin / 2) * d * 0.55}px, ${Math.sin(a + spin / 2) * d * 0.55}px) scale(1)`, opacity: 1, offset: 0.45 },
      { transform: `translate(0,0) scale(.3)`, opacity: 0 },
    ], { duration: ms * (0.8 + Math.random() * 0.4), easing: "cubic-bezier(.5,0,.8,.6)", fill: "backwards" }).finished.then(() => m.remove());
  }
}

/** Le monstre apparaît au cœur de l'effet : il grandit depuis rien dans un éclair coloré. */
async function materialize(card: HTMLElement | null, color: string, ms: number, defense: boolean) {
  if (!card) return wait(ms);
  unhide(card);
  const r = defense ? "rotate(-90deg) " : "";
  await card.animate([
    { transform: `${r}scale(.2)`, filter: `brightness(4) drop-shadow(0 0 18px ${color})`, opacity: 0 },
    { transform: `${r}scale(1.25)`, filter: `brightness(2) drop-shadow(0 0 22px ${color})`, opacity: 1, offset: 0.55 },
    { transform: `${r}scale(1)`, filter: "brightness(1) drop-shadow(0 0 0 transparent)", opacity: 1 },
  ], { duration: ms, easing: "cubic-bezier(.2,.8,.3,1)" }).finished;
}

type SummonFx = (zone: HTMLElement, card: HTMLElement | null, t: (ms: number) => number, defense: boolean) => Promise<void>;

/** Fusion : deux anneaux violets tournent en sens contraire, l'énergie s'enroule puis le monstre jaillit. */
const fusionFx: SummonFx = async (zone, card, t, defense) => {
  const c = center(zone);
  const { w } = cardSize();
  sfx("fusion");
  const rings = [fxEl("fxswirl fxswirl--fusion", c, w * 2.6), fxEl("fxswirl fxswirl--fusion fxswirl--rev", c, w * 1.9)];
  rings.forEach((r, i) => void r.animate([
    { transform: "scale(.3) rotate(0deg)", opacity: 0 },
    { transform: `scale(1) rotate(${i ? -220 : 220}deg)`, opacity: 1, offset: 0.4 },
    { transform: `scale(.15) rotate(${i ? -620 : 620}deg)`, opacity: 0 },
  ], { duration: t(1000), easing: "ease-in-out" }).finished.then(() => r.remove()));
  inward(c, w * 1.5, "#d59bff", 22, t(800));
  await wait(t(700));
  burst(zone, "#b46bff", 3);
  await materialize(card, "#b46bff", t(520), defense);
};

/** Synchro : des anneaux lumineux (étoiles des niveaux) traversent la zone, puis un rayon blanc. */
const synchroFx: SummonFx = async (zone, card, t, defense) => {
  const c = center(zone);
  const { w, h } = cardSize();
  sfx("synchro");
  for (let i = 0; i < 3; i++) {
    const ring = fxEl("fxsyncring", c, w * 1.9, w * 0.55);
    void ring.animate([
      { transform: `translateY(${h * 0.9}px) scale(.6)`, opacity: 0 },
      { transform: `translateY(${h * 0.2}px) scale(1)`, opacity: 1, offset: 0.35 },
      { transform: `translateY(${-h * 0.9}px) scale(1.15)`, opacity: 0 },
    ], { duration: t(760), delay: t(i * 150), easing: "ease-in-out", fill: "backwards" }).finished.then(() => ring.remove());
  }
  await wait(t(650));
  const beam = fxEl("fxbeam", { x: c.x, y: c.y - h * 1.4 }, w * 0.9, h * 3.2);
  void beam.animate([{ opacity: 0, transform: "scaleX(.2)" }, { opacity: 1, transform: "scaleX(1)", offset: 0.3 }, { opacity: 0, transform: "scaleX(.6)" }],
    { duration: t(600), easing: "ease-out" }).finished.then(() => beam.remove());
  burst(zone, "#eaffff", 2.8);
  await materialize(card, "#d9fff5", t(500), defense);
};

/** Xyz : une spirale galactique s'ouvre, les matériels tournent autour en orbite, puis le monstre en sort. */
const xyzFx: SummonFx = async (zone, card, t, defense) => {
  const c = center(zone);
  const { w } = cardSize();
  sfx("xyz");
  const galaxy = fxEl("fxgalaxy", c, w * 2.8);
  void galaxy.animate([
    { transform: "scale(0) rotate(0deg)", opacity: 0 },
    { transform: "scale(1) rotate(-180deg)", opacity: 1, offset: 0.45 },
    { transform: "scale(.4) rotate(-540deg)", opacity: 0 },
  ], { duration: t(1100), easing: "ease-in-out" }).finished.then(() => galaxy.remove());
  for (let i = 0; i < 2; i++) {
    const orb = fxEl("fxorb", c, 12);
    const rx = w * 1.05, ry = w * 0.4;
    const frames = Array.from({ length: 13 }, (_, k) => {
      const a = (k / 12) * Math.PI * 2 * 1.5 + i * Math.PI;
      const f = 1 - k / 14;
      return { transform: `translate(${Math.cos(a) * rx * f}px, ${Math.sin(a) * ry * f}px)`, opacity: k === 12 ? 0 : 1 };
    });
    void orb.animate(frames, { duration: t(900), easing: "linear" }).finished.then(() => orb.remove());
  }
  await wait(t(800));
  burst(zone, "#ffd25e", 2.6);
  await materialize(card, "#ffcf5a", t(520), defense);
};

/** Lien : des flèches bleues arrivent de toutes les directions et verrouillent le monstre. */
const linkFx: SummonFx = async (zone, card, t, defense) => {
  const c = center(zone);
  const { w } = cardSize();
  sfx("link");
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const arrow = fxEl("fxlinkarrow", c, 26);
    const d = w * 1.8;
    const deg = (a * 180) / Math.PI + 180;
    void arrow.animate([
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${deg}deg)`, opacity: 0 },
      { transform: `translate(${Math.cos(a) * d * 0.5}px, ${Math.sin(a) * d * 0.5}px) rotate(${deg}deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${Math.cos(a) * w * 0.45}px, ${Math.sin(a) * w * 0.45}px) rotate(${deg}deg)`, opacity: 0 },
    ], { duration: t(620), delay: t(i * 40), easing: "cubic-bezier(.6,0,.9,.5)", fill: "backwards" }).finished.then(() => arrow.remove());
  }
  await wait(t(640));
  const grid = fxEl("fxlinkgrid", c, w * 2.4);
  void grid.animate([{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "scale(1)", offset: 0.3 }, { opacity: 0, transform: "scale(1.3)" }],
    { duration: t(650), easing: "ease-out" }).finished.then(() => grid.remove());
  burst(zone, "#3fa0ff", 2.8);
  await materialize(card, "#4aa8ff", t(480), defense);
};

/** Rituel : un cercle magique se dessine sous la zone, une colonne de lumière s'élève. */
const ritualFx: SummonFx = async (zone, card, t, defense) => {
  const c = center(zone);
  const { w, h } = cardSize();
  sfx("ritual");
  const circle = fxEl("fxritual", c, w * 2.5);
  circle.innerHTML = `<svg viewBox="-50 -50 100 100"><circle r="46"/><circle r="38" class="d"/>
    <polygon points="0,-38 33,19 -33,19"/><polygon points="0,38 33,-19 -33,-19"/><circle r="12"/></svg>`;
  void circle.animate([
    { transform: "scale(.2) rotate(0deg)", opacity: 0 },
    { transform: "scale(1) rotate(90deg)", opacity: 1, offset: 0.35 },
    { transform: "scale(1.05) rotate(200deg)", opacity: 1, offset: 0.8 },
    { transform: "scale(1.2) rotate(240deg)", opacity: 0 },
  ], { duration: t(1200), easing: "ease-out" }).finished.then(() => circle.remove());
  await wait(t(550));
  const pillar = fxEl("fxpillar", { x: c.x, y: c.y - h }, w * 1.1, h * 2.6);
  void pillar.animate([{ opacity: 0, transform: "scaleY(.1)" }, { opacity: 1, transform: "scaleY(1)", offset: 0.35 }, { opacity: 0, transform: "scaleY(1)" }],
    { duration: t(700), easing: "ease-out" }).finished.then(() => pillar.remove());
  await wait(t(200));
  await materialize(card, "#7fc8ff", t(520), defense);
};

const SUMMON_FX: Partial<Record<SummonStyle, SummonFx>> = {
  fusion: fusionFx, synchro: synchroFx, xyz: xyzFx, link: linkFx, ritual: ritualFx,
};

/** Retournement face recto/verso (la carte pivote sur elle-même) ou passage attaque ↔ défense. */
async function flip(e: Extract<FxEvent, { kind: "flip" }>, t: (ms: number) => number) {
  const card = cardIn(e.at);
  if (!card) return;
  const r0 = e.fromDefense ? -90 : 0;
  const r1 = e.toDefense ? -90 : 0;
  if (e.fromFaceDown === e.toFaceDown) {
    sfx("set");
    await card.animate([{ transform: `rotate(${r0}deg)` }, { transform: `rotate(${r1}deg)` }],
      { duration: t(320), easing: "cubic-bezier(.3,.7,.3,1)" }).finished;
    return;
  }
  // Première moitié : l'ancienne face (copie) se referme ; seconde moitié : la nouvelle s'ouvre.
  sfx("flip");
  const r = card.getBoundingClientRect();
  const g = ghost(e.code, e.fromFaceDown);
  place(g, r.left + r.width / 2, r.top + r.height / 2);
  const reveal = hideCard(card);
  const mid = (r0 + r1) / 2;
  await g.animate([
    { transform: `rotate(${r0}deg) scaleX(1)`, filter: "brightness(1)" },
    { transform: `rotate(${mid}deg) scaleX(0)`, filter: "brightness(1.8)" },
  ], { duration: t(170), easing: "ease-in", fill: "forwards" }).finished;
  g.remove();
  reveal();
  await card.animate([
    { transform: `rotate(${mid}deg) scaleX(0)`, filter: "brightness(1.8)" },
    { transform: `rotate(${r1}deg) scaleX(1)`, filter: "brightness(1)" },
  ], { duration: t(200), easing: "ease-out" }).finished;
}

/** Viseur qui se verrouille sur chaque carte ciblée. */
async function target(refs: FxRef[], t: (ms: number) => number) {
  const { w } = cardSize();
  sfx("target");
  const all = refs.map((ref) => {
    const at = find(ref);
    if (!at) return Promise.resolve();
    const el = fxEl("fxtarget", center(at), w * 1.25);
    el.innerHTML = `<svg viewBox="-50 -50 100 100"><circle r="34"/><circle r="6" class="dot"/>
      <line x1="-48" y1="0" x2="-24" y2="0"/><line x1="24" y1="0" x2="48" y2="0"/>
      <line x1="0" y1="-48" x2="0" y2="-24"/><line x1="0" y1="24" x2="0" y2="48"/></svg>`;
    return el.animate([
      { transform: "scale(2) rotate(-90deg)", opacity: 0 },
      { transform: "scale(1) rotate(0deg)", opacity: 1, offset: 0.35 },
      { transform: "scale(1.08) rotate(0deg)", opacity: 1, offset: 0.55 },
      { transform: "scale(1) rotate(0deg)", opacity: 1, offset: 0.8 },
      { transform: "scale(.9) rotate(0deg)", opacity: 0 },
    ], { duration: t(820), easing: "ease-out" }).finished.then(() => el.remove());
  });
  await Promise.all(all);
}

/** Équipement : un trait de lumière relie la carte d'équipement au monstre qui la reçoit. */
async function equip(from: FxRef, to: FxRef, t: (ms: number) => number) {
  const a0 = find(from), b0 = find(to);
  if (!a0 || !b0) return;
  const a = center(a0), b = center(b0);
  sfx("equip");
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  const line = document.createElement("div");
  line.className = "fxequip";
  layer().appendChild(line);
  line.style.left = `${a.x}px`;
  line.style.top = `${a.y - 2}px`;
  line.style.width = `${len}px`;
  line.style.transform = `rotate(${ang}deg) scaleX(0)`;
  await line.animate([
    { transform: `rotate(${ang}deg) scaleX(0)`, opacity: 1 },
    { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 1, offset: 0.45 },
    { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 0 },
  ], { duration: t(700), easing: "ease-out" }).finished;
  line.remove();
  burst(b0, "#ffd25e", 1.6);
  await wait(t(150));
}

/** Mélange du deck : quelques cartes s'écartent et se réinsèrent, la pile tremble. */
async function shuffle(player: number, t: (ms: number) => number) {
  const deck = find({ controller: player, location: OcgLocation.DECK, sequence: 0 });
  if (!deck) return;
  const c = center(deck);
  sfx("shuffle");
  const cards = [0, 1, 2].map(() => { const g = ghost(0, true); place(g, c.x, c.y); return g; });
  await Promise.all(cards.map((g, i) => g.animate([
    { transform: "translate(0,0) rotate(0deg)" },
    { transform: `translate(${(i - 1) * 26 || 14}px, ${-8 - i * 6}px) rotate(${(i - 1) * 12 || 6}deg)`, offset: 0.35 },
    { transform: `translate(${(1 - i) * 20 || -12}px, ${-4}px) rotate(${(1 - i) * 8 || -5}deg)`, offset: 0.7 },
    { transform: "translate(0,0) rotate(0deg)" },
  ], { duration: t(560), delay: t(i * 50), easing: "ease-in-out" }).finished.then(() => g.remove())));
}

/** Compteur posé ou retiré : un jeton +n / −n jaillit de la carte. */
function counter(ref: FxRef, delta: number, t: (ms: number) => number) {
  const at = find(ref);
  if (!at) return;
  const c = center(at);
  const el = fxEl(`fxcounter ${delta > 0 ? "" : "fxcounter--minus"}`, c, 30);
  el.textContent = `${delta > 0 ? "+" : "−"}${Math.abs(delta)}`;
  sfx(delta > 0 ? "counter" : "slide");
  void el.animate([
    { transform: "translateY(6px) scale(.4)", opacity: 0 },
    { transform: "translateY(-14px) scale(1.15)", opacity: 1, offset: 0.3 },
    { transform: "translateY(-30px) scale(1)", opacity: 0 },
  ], { duration: t(900), easing: "ease-out" }).finished.then(() => el.remove());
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

/** Flèche de visée de l'attaquant vers sa cible, avec un viseur sur la cible. */
function aimArrow(a: { x: number; y: number }, b: { x: number; y: number }, direct: boolean): HTMLElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "fxaim");
  svg.setAttribute("width", String(window.innerWidth));
  svg.setAttribute("height", String(window.innerHeight));
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const end = { x: b.x - ux * 18, y: b.y - uy * 18 };
  svg.innerHTML = `
    <defs><marker id="fxaim-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#ff4d3d"/></marker></defs>
    <line class="fxaim__line" x1="${a.x}" y1="${a.y}" x2="${end.x}" y2="${end.y}" marker-end="url(#fxaim-head)"
      style="stroke-dasharray:${len};stroke-dashoffset:${len}"/>
    ${direct ? "" : `<g class="fxaim__reticle" transform="translate(${b.x} ${b.y})">
      <circle r="26"/><line x1="-36" y1="0" x2="-16" y2="0"/><line x1="16" y1="0" x2="36" y2="0"/>
      <line x1="0" y1="-36" x2="0" y2="-16"/><line x1="0" y1="16" x2="0" y2="36"/></g>`}`;
  layer().appendChild(svg);
  return svg as unknown as HTMLElement;
}

/** Étincelles projetées depuis un point d'impact. */
function sparks(at: { x: number; y: number }, n = 14) {
  for (let i = 0; i < n; i++) {
    const s = document.createElement("div");
    s.className = "fxspark";
    layer().appendChild(s);
    s.style.left = `${at.x - 3}px`;
    s.style.top = `${at.y - 3}px`;
    const angle = (Math.PI * 2 * i) / n + Math.random() * 0.4;
    const dist = 50 + Math.random() * 70;
    void s.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) scale(.2)`, opacity: 0 },
    ], { duration: 420 + Math.random() * 200, easing: "cubic-bezier(.2,.7,.3,1)" }).finished.then(() => s.remove());
  }
}

/** Attaque : visée, élan, charge au-dessus du plateau, impact, retour. */
async function attack(card: HTMLElement, target: HTMLElement, direct: boolean, t: (ms: number) => number, stand?: HTMLElement) {
  const r = card.getBoundingClientRect();
  const a = center(card);
  const b = center(target);
  // 1. Visée
  card.classList.add("is-attacking");
  const arrow = aimArrow(a, b, direct);
  await wait(t(420));
  // 2. Une copie de la carte charge au-dessus de tout (le plateau défile et coupe les débordements).
  const clone = card.cloneNode(true) as HTMLElement;
  clone.classList.add("fxattacker");
  Object.assign(clone.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0" });
  layer().appendChild(clone);
  const reveal = hideCard(card);
  const dx = (b.x - a.x) * 0.82;
  const dy = (b.y - a.y) * 0.82;
  const back = Math.min(18, Math.hypot(dx, dy) * 0.08);
  const ux = dx / (Math.hypot(dx, dy) || 1), uy = dy / (Math.hypot(dx, dy) || 1);
  await clone.animate([
    { transform: "translate(0,0) scale(1) rotate(0deg)" },
    { transform: `translate(${-ux * back}px, ${-uy * back}px) scale(1.18) rotate(${ux > 0 ? -6 : 6}deg)` },
  ], { duration: t(220), easing: "ease-out", fill: "forwards" }).finished;
  await clone.animate([
    { transform: `translate(${-ux * back}px, ${-uy * back}px) scale(1.18) rotate(${ux > 0 ? -6 : 6}deg)` },
    { transform: `translate(${dx}px, ${dy}px) scale(1.25) rotate(0deg)` },
  ], { duration: t(200), easing: "cubic-bezier(.5,0,1,.6)", fill: "forwards" }).finished;
  // 3. Impact
  arrow.remove();
  sfx(direct ? "direct" : "impact");
  burst(target, "#ff5a4f", 2.4);
  sparks({ x: a.x + dx, y: a.y + dy });
  const tc = target.querySelector<HTMLElement>(":scope > .card") ?? stand ?? null;
  const base = tc ? getComputedStyle(tc).transform : "none";
  const tr = base === "none" ? "" : base;
  tc?.animate([
    { transform: `${tr} translate(0,0)`, filter: "brightness(3) saturate(0)" },
    { transform: `${tr} translate(-7px,3px)` }, { transform: `${tr} translate(6px,-3px)` },
    { transform: `${tr} translate(-4px,2px)` }, { transform: `${tr} translate(0,0)`, filter: "brightness(1)" },
  ], { duration: t(380) });
  document.querySelector(".field")?.animate(
    [{ transform: "translate(0,0)" }, { transform: "translate(-4px,2px)" }, { transform: "translate(3px,-2px)" }, { transform: "translate(0,0)" }],
    { duration: t(260) });
  await wait(t(160));
  // 4. Retour
  await clone.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(1.25)` },
    { transform: "translate(0,0) scale(1)" },
  ], { duration: t(300), easing: "ease-in-out", fill: "forwards" }).finished;
  clone.remove();
  reveal();
  card.classList.remove("is-attacking");
}

/** Bandeau central (début de tour, Battle Phase…). */
/** Gros chiffre de perte (ou gain) de LP au centre du camp du joueur concerné. */
function lpFloat(player: number, delta: number, ms: number) {
  const mine = document.querySelector(`.lpcorner--me [data-lp="${player}"]`) !== null;
  const half = document.querySelector(mine ? ".half--me" : ".half--opp");
  if (!half) return;
  const { x, y } = center(half);
  const el = document.createElement("div");
  el.className = `fxlp ${delta < 0 ? "fxlp--hit" : "fxlp--heal"} ${Math.abs(delta) >= 2000 ? "fxlp--big" : ""}`;
  el.textContent = `${delta < 0 ? "−" : "+"}${Math.abs(delta)}`;
  layer().appendChild(el);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.animate([
    { opacity: 0, transform: "translate(-50%,-50%) scale(2.2)" },
    { opacity: 1, transform: "translate(-50%,-50%) scale(1)", offset: 0.12 },
    { opacity: 1, transform: "translate(-50%,-50%) scale(1.04)", offset: 0.7 },
    { opacity: 0, transform: `translate(-50%,${mine ? "-20%" : "-80%"}) scale(.96)` },
  ], { duration: ms, easing: "ease-out" }).finished.then(() => el.remove(), () => el.remove());
}

export async function banner(text: string, cls: string, ms: number) {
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
export async function showcase(code: number, ctx: FxContext, player: number, ms: number, label?: string) {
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
  name.textContent = `${label ?? (player === ctx.me ? "Vous activez" : (ctx.oppName ? `${ctx.oppName} active` : "L'IA active"))} « ${ctx.cards.get(code)?.name ?? "?"} »`;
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
  clearStandIns();
  for (const b of chainBadges.values()) b.remove();
  chainBadges.clear();
  document.getElementById("fx-layer")?.replaceChildren();
}

/** Joue les événements dans l'ordre ; se termine quand tout est posé. */
export async function playFx(events: readonly FxEvent[], ctx: FxContext): Promise<void> {
  const t = (ms: number) => Math.round(ms * ctx.speed);
  const later = drawsAfter(events);
  materializing = bigSummonArrivals(events);
  hideArrivals(events, later);
  placeStandIns(events);
  try {
  for (const [index, e] of events.entries()) {
    switch (e.kind) {
      case "turn":
        sfx(e.player === ctx.me ? "myTurn" : "oppTurn");
        await banner(e.player === ctx.me ? "Votre tour" : (ctx.oppName ? `Tour de ${ctx.oppName}` : "Tour de l'IA"), e.player === ctx.me ? "fxbanner--me" : "fxbanner--opp", t(1000));
        break;
      case "phase":
        if (e.phase === OcgPhase.BATTLE_START) sfx("battle");
        if (e.phase === OcgPhase.BATTLE_START) await banner("Battle Phase", "fxbanner--battle", t(700));
        break;
      case "draw": {
        const deck = find({ controller: e.player, location: OcgLocation.DECK, sequence: 0 });
        const targets = drawTargets(e.player, e.codes.length, later.get(index));
        if (!deck || targets.length === 0) break;
        await Promise.all(targets.map(async (slot, i) => {
          await wait(i * t(DRAW_STEP));
          sfx("draw");
          await fly(e.codes[i] ?? 0, e.player !== ctx.me, deck, slot, t(420));
        }));
        break;
      }
      case "move": {
        if (materializing.has(index)) break; // le monstre apparaîtra dans l'effet de son invocation
        const stand = standIns.get(index);
        if (stand) { stand.remove(); standIns.delete(index); standInAt.delete(refId(e.from)); }
        const from = find(e.from);
        const to = find(e.to);
        if (!from || !to || from === to) break;
        const onField = e.to.location === OcgLocation.MZONE || e.to.location === OcgLocation.SZONE;
        const toPile = ((e.to.location & ~OcgLocation.OVERLAY) & PILES) !== 0;
        // Sacrifice, matériel, bannissement : la carte disparaît sur place (la pile est déjà à jour).
        const vanish = toPile ? VANISH[e.cause] : undefined;
        if (vanish) {
          await vanish(e.code, e.faceDown, from, t, e.fromDefense);
          break;
        }
        const destroyed = e.cause === "destroy";
        if (destroyed) sfx("destroy");
        else if (!onField) sfx("slide");
        await fly(e.code, e.faceDown, from, to, t(destroyed ? 420 : 380), { destroyed, spent: e.cause === "spent", fromDefense: e.fromDefense, toDefense: e.toDefense });
        // La carte vient d'atterrir : sa copie (elle repartira plus tard dans ces effets) prend le relais.
        for (const g of standInsAfter.get(index) ?? []) g.style.visibility = "";
        standInsAfter.delete(index);
        if (onField && !destroyed) sfx(e.faceDown ? "set" : "place");
        break;
      }
      case "summon": {
        const at = find(e.at);
        if (!at) break;
        const big = SUMMON_FX[e.style];
        if (big) {
          await big(at, cardIn(e.at), t, at.querySelector(".card")?.classList.contains("card--def") ?? false);
          break;
        }
        const special = e.style === "special";
        burst(at, special ? "#5fd3ff" : "#ffd25e", special ? 2.8 : 2.2);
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
      case "flip":
        await flip(e, t);
        break;
      case "target":
        await target(e.cards, t);
        break;
      case "equip":
        await equip(e.card, e.target, t);
        break;
      case "shuffle":
        await shuffle(e.player, t);
        break;
      case "counter":
        counter(e.at, e.delta, t);
        await wait(t(250));
        break;
      case "reveal":
        for (const code of e.codes.slice(0, 5)) {
          await showcase(code, ctx, e.player, t(e.player === ctx.me ? 900 : 1300), e.player === ctx.me ? "Vous révélez" : (ctx.oppName ? `${ctx.oppName} révèle` : "L'IA révèle"));
        }
        break;
      case "activate": {
        sfx("activate");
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
        sfx("negated");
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
        await attack(card, target, !e.to, t, e.to ? standInAt.get(refId(e.to)) : undefined);
        break;
      }
      case "lp": {
        ctx.onLp(e.player, e.delta);
        sfx(e.delta < 0 ? (e.delta <= -2000 ? "bigDamage" : "damage") : "heal");
        lpFloat(e.player, e.delta, Math.max(900, t(1700)));
        if (e.delta <= -2000) document.querySelector(".field")?.animate(
          [{ transform: "translate(0,0)" }, { transform: "translate(-6px,3px)" }, { transform: "translate(5px,-3px)" }, { transform: "translate(-3px,2px)" }, { transform: "translate(0,0)" }],
          { duration: 350 });
        await wait(t(500));
        break;
      }
      case "coin":
        sfx("chance");
        await banner(`Pièce : ${e.results.map((r) => (r ? "Face" : "Pile")).join(", ")}`, "fxbanner--luck", t(1100));
        break;
      case "dice":
        sfx("chance");
        await banner(`Dé : ${e.results.join(", ")}`, "fxbanner--luck", t(1100));
        break;
    }
  }
  } finally {
    // Une carte dont l'animation n'a pas eu lieu (emplacement introuvable…) ne doit pas rester cachée.
    revealAll();
    clearStandIns();
  }
}
