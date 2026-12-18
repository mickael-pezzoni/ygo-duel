/**
 * Animations du duel dessinées par PixiJS, sur la scène du plateau (scene.ts).
 * Le plateau affiche déjà l'état final : les cartes qui « arrivent » sont cachées jusqu'à ce que
 * leur copie volante se pose, et celles qui sont déjà parties restent affichées (copies) jusqu'à leur départ.
 * Bandeaux (tour, Battle Phase…) et grande carte centrale restent en HTML (ui/fx.ts).
 */
import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, Texture } from "pixi.js";
import { OcgLocation, OcgPhase } from "@n1xx1/ocgcore-wasm";
import { DRAW_STEP, sfx } from "../ui/sounds.ts";
import { clearFx as clearDomFx, type FxContext } from "../ui/fx.ts";
import { clearChance, rollDice, tossCoins } from "../ui/chance.ts";
import { cardKind } from "../ui/text.ts";
import { quality } from "./quality.ts";
import type { FxEvent, FxRef, MoveCause, SummonStyle } from "../protocol.ts";
import { applyTilt, BoardScene, CardNode, cardFace, COLORS, EASE, GLOW, PILLAR, center as boxCenter, currentScene, pileKey, slotKey, type Proj, type Rect } from "./scene.ts";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const PILES = OcgLocation.DECK | OcgLocation.GRAVE | OcgLocation.REMOVED | OcgLocation.EXTRA;
const strip = (loc: number) => loc & ~OcgLocation.OVERLAY;
const refId = (r: FxRef) => slotKey(r.controller, strip(r.location), r.sequence);
type Pt = { x: number; y: number };
type T = (ms: number) => number;
/** Centre d'un emplacement à l'écran (perspective comprise). */
const mid = (r: Rect): Pt => currentScene()?.layout?.depth.get(r) ?? boxCenter(r);

// ---------------------------------------------------------------------------------------------
// Outils

/** Anime de 0 à 1 (fn reçoit l'avancement), image par image ; se résout à la fin, même si la scène disparaît. */
function animate(s: BoardScene, ms: number, fn: (k: number) => void, ease: (t: number) => number = EASE.linear): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0) { fn(1); resolve(); return; }
    let t = 0, done = false;
    const finish = () => { if (done) return; done = true; stop(); clearTimeout(timer); resolve(); };
    const stop = s.onFrame((dt) => {
      t += dt;
      const k = Math.min(1, t / ms);
      try { fn(ease(k)); } catch { finish(); return; }
      if (k >= 1) finish();
    });
    // Onglet en arrière-plan, scène détruite : on n'attend pas indéfiniment.
    const timer = setTimeout(finish, ms * 2 + 400);
  });
}

function rectOf(s: BoardScene, ref: FxRef): Rect | null {
  const l = s.layout;
  if (!l) return null;
  const loc = strip(ref.location);
  if (loc & PILES) {
    for (const p of [OcgLocation.DECK, OcgLocation.EXTRA, OcgLocation.GRAVE, OcgLocation.REMOVED]) {
      if (loc & p) return l.piles.get(pileKey(ref.controller, p)) ?? null;
    }
  }
  if (loc === OcgLocation.HAND) return l.hand.get(slotKey(ref.controller, loc, ref.sequence)) ?? l.hands[ref.controller as 0 | 1] ?? null;
  return l.zones.get(slotKey(ref.controller, loc, ref.sequence)) ?? null;
}

/** Échelle d'une carte à cet emplacement (main : plus grande chez nous, réduite chez l'adversaire). */
function scaleAt(s: BoardScene, ref: FxRef, r: Rect): number {
  return strip(ref.location) === OcgLocation.HAND ? r.w / s.layout!.cw : s.layout!.depth.get(r)?.k ?? 1;
}

const hidden = new Set<CardNode>();
function hide(n: CardNode | undefined | null): () => void {
  if (!n) return () => {};
  n.hiddenBy = 1;
  hidden.add(n);
  return () => reveal(n);
}
function reveal(n: CardNode) {
  n.hiddenBy = 0;
  hidden.delete(n);
}
function revealAll() {
  for (const n of hidden) n.hiddenBy = 0;
  hidden.clear();
}

/** Une carte volante (face visible si code connu, sinon dos). */
function ghost(s: BoardScene, code: number, faceDown: boolean, layer: Container = s.fxLayer): CardNode {
  const l = s.layout!;
  const g = new CardNode(l.cw, l.ch);
  g.show(code, faceDown, false, s.props!.cards);
  layer.addChild(g);
  return g;
}

// --- Particules ---

interface Particle { s: Sprite; vx: number; vy: number; life: number; max: number; g: number; drag: number; grow: number }
const particles = new WeakMap<BoardScene, Particle[]>();
function particleList(s: BoardScene): Particle[] {
  let list = particles.get(s);
  if (!list) {
    const own: Particle[] = [];
    list = own;
    particles.set(s, own);
    s.onFrame((dt) => {
      const f = dt / 16.7;
      for (let i = own.length - 1; i >= 0; i--) {
        const p = own[i]!;
        p.life += dt;
        p.vx *= p.drag ** f;
        p.vy = p.vy * p.drag ** f + p.g * f;
        p.s.x += p.vx * f;
        p.s.y += p.vy * f;
        p.s.scale.set(Math.max(0.001, p.s.scale.x + p.grow * f));
        const k = p.life / p.max;
        p.s.alpha = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
        if (p.life >= p.max || p.s.destroyed) { if (!p.s.destroyed) p.s.destroy(); own.splice(i, 1); }
      }
    });
  }
  return list;
}

interface Emit { color: number; n: number; speed?: number; size?: number; gravity?: number; life?: number; spread?: number; drag?: number; up?: number; grow?: number }
/** Gerbe de particules lumineuses (additives) autour d'un point. */
function emit(s: BoardScene, at: Pt, o: Emit) {
  const list = particleList(s);
  const unit = s.layout!.cw / 70;
  const count = Math.max(1, Math.round(o.n * quality().particles));
  for (let i = 0; i < count; i++) {
    const sp = new Sprite(GLOW);
    sp.anchor.set(0.5);
    sp.tint = o.color;
    sp.blendMode = "add";
    const a = Math.random() * Math.PI * 2;
    const v = (0.3 + Math.random()) * (o.speed ?? 5) * unit;
    const r = (o.spread ?? 0) * Math.random();
    sp.position.set(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r);
    sp.scale.set((0.06 + Math.random() * 0.14) * (o.size ?? 1) * unit);
    sp.alpha = 0;
    s.fxLayer.addChild(sp);
    list.push({ s: sp, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.up ?? 0) * unit, life: 0, max: (o.life ?? 650) * (0.6 + Math.random() * 0.6), g: (o.gravity ?? 0.1) * unit, drag: o.drag ?? 0.95, grow: o.grow ?? 0 });
  }
}

/** Particules attirées vers un point (énergie qui converge). */
function inward(s: BoardScene, at: Pt, radius: number, color: number, n: number, ms: number) {
  for (let i = 0; i < n; i++) {
    const sp = new Sprite(GLOW);
    sp.anchor.set(0.5);
    sp.tint = color;
    sp.blendMode = "add";
    const a0 = (Math.PI * 2 * i) / n + Math.random() * 0.5;
    const d = radius * (0.8 + Math.random() * 0.5);
    const spin = (Math.random() < 0.5 ? -1 : 1) * 1.2;
    const size = (0.12 + Math.random() * 0.12) * (s.layout!.cw / 70);
    s.fxLayer.addChild(sp);
    void animate(s, ms * (0.8 + Math.random() * 0.4), (k) => {
      const a = a0 + spin * k;
      const r = d * (1 - k);
      sp.position.set(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r);
      sp.scale.set(size * (1.2 - k * 0.8));
      sp.alpha = k < 0.2 ? k / 0.2 : 1 - Math.max(0, k - 0.8) / 0.2;
    }, EASE.in).then(() => sp.destroy());
  }
}

/** Anneau lumineux qui s'élargit. */
function ring(s: BoardScene, at: Pt, color: number, size: number, ms = 600, width = 5) {
  const g = new Graphics().circle(0, 0, 50).stroke({ width, color });
  g.blendMode = "add";
  g.position.set(at.x, at.y);
  s.fxLayer.addChild(g);
  const r = (s.layout!.cw * size) / 100;
  const flat = s.layout!.cos;
  void animate(s, ms, (k) => { const q = r * (0.2 + 0.8 * k); g.scale.set(q, q * flat); g.alpha = 0.95 * (1 - k); }, EASE.out).then(() => g.destroy());
}

/** Éclair (halo blanc ou coloré qui grandit et s'efface). */
function flash(s: BoardScene, at: Pt, color: number, size: number, ms = 420) {
  const f = new Sprite(GLOW);
  f.anchor.set(0.5);
  f.tint = color;
  f.blendMode = "add";
  f.position.set(at.x, at.y);
  s.fxLayer.addChild(f);
  const unit = s.layout!.cw / 128;
  void animate(s, ms, (k) => { f.scale.set(unit * size * (0.4 + 0.6 * k)); f.alpha = 1 - k; }, EASE.out).then(() => f.destroy());
}

/** Colonne de lumière qui s'élève d'une zone. */
function pillar(s: BoardScene, at: Pt, color: number, ms = 760) {
  const l = s.layout!;
  const p = new Sprite(PILLAR);
  p.anchor.set(0.5, 1);
  p.blendMode = "add";
  p.tint = color;
  p.position.set(at.x, at.y + l.ch * 0.5);
  s.fxLayer.addChild(p);
  const tall = Math.min(l.height, l.ch * 5);
  void animate(s, ms, (k) => {
    const up = Math.min(1, k / 0.35);
    p.height = l.ch * 0.3 + (tall - l.ch * 0.3) * EASE.out(up);
    p.width = l.cw * (1.5 - (k > 0.35 ? (k - 0.35) * 1.6 : 0));
    p.alpha = k < 0.35 ? 0.95 : 0.95 * (1 - (k - 0.35) / 0.65);
  }).then(() => p.destroy());
}

/** Le monstre apparaît au cœur de l'effet : il grandit depuis rien dans un éclair coloré. */
async function materialize(s: BoardScene, node: CardNode | undefined, color: number, ms: number) {
  if (!node) return wait(ms);
  reveal(node);
  const base = node.target.scale;
  node.glow.tint = color;
  await animate(s, ms, (k) => {
    const sc = k < 0.55 ? 0.2 + (1.25 - 0.2) * EASE.out(k / 0.55) : 1.25 - 0.25 * EASE.inOut((k - 0.55) / 0.45);
    node.scale.set(base * sc);
    node.alpha = Math.min(1, k / 0.3);
    node.glow.alpha = 1 - k;
  });
  node.alpha = 1;
  node.glow.alpha = 0;
  node.setState(node.state, false);
}

// ---------------------------------------------------------------------------------------------
// Copies des cartes qui quittent le terrain

type Look = { faceDown: boolean; defense: boolean };
/** Le retournement que représente cet événement (une Invocation Flip retourne aussi la carte), ou null. */
function flipOf(e: FxEvent): Extract<FxEvent, { kind: "flip" }> | null {
  if (e.kind === "flip") return e;
  if (e.kind === "summon" && e.style === "flip") {
    return { kind: "flip", code: e.code, at: e.at, fromFaceDown: true, toFaceDown: false, fromDefense: true, toDefense: false };
  }
  return null;
}

/**
 * Aspect de la carte de cet emplacement au début des animations (avant son premier retournement) : le plateau
 * montre déjà l'état final, mais un monstre posé ne doit pas apparaître face recto avant qu'on l'attaque.
 * Ne regarde que les événements entre `start` et `end`.
 */
function lookBefore(events: readonly FxEvent[], id: string, start: number, end: number): Look | null {
  for (let k = start; k < end; k++) {
    const f = flipOf(events[k]!);
    if (f && refId(f.at) === id) return { faceDown: f.fromFaceDown, defense: f.fromDefense };
  }
  return null;
}

/** Cartes du plateau montrées dans leur aspect de départ (retournées par l'animation, rétablies à la fin). */
const looked = new Set<CardNode>();
function presetLooks(s: BoardScene, events: readonly FxEvent[]) {
  const done = new Set<string>();
  events.forEach((e, i) => {
    const f = flipOf(e);
    if (!f) return;
    const id = refId(f.at);
    if (done.has(id)) return;
    done.add(id);
    // La carte part ensuite : c'est sa copie (placeStandIns) qui a cet aspect.
    if (events.some((m, j) => j > i && m.kind === "move" && refId(m.from) === id && !(m.from.location & OcgLocation.OVERLAY))) return;
    const n = s.nodes.get(id);
    if (!n) return;
    n.fxLook = { faceDown: f.fromFaceDown, defense: f.fromDefense };
    looked.add(n);
  });
  if (looked.size && s.props) s.update(s.props);
}

function clearLooks() {
  if (!looked.size) return;
  for (const n of looked) n.fxLook = null;
  looked.clear();
  const s = currentScene();
  if (s?.props) s.update(s.props);
}

const standIns = new Map<number, CardNode>();
const standInAt = new Map<string, CardNode>();
const standInsAfter = new Map<number, CardNode[]>();

function placeStandIns(s: BoardScene, events: readonly FxEvent[]) {
  const taken = new Set<string>();
  events.forEach((e, i) => {
    if (e.kind !== "move") return;
    const loc = strip(e.from.location);
    if (loc !== OcgLocation.MZONE && loc !== OcgLocation.SZONE) return;
    if (e.from.location & OcgLocation.OVERLAY) return; // matériel Xyz : sous le monstre
    const id = refId(e.from);
    if (taken.has(id)) return;
    taken.add(id);
    const r = rectOf(s, e.from);
    const shown = s.nodes.get(id);
    if (!r || (shown && shown.hiddenBy === 0)) return;
    // Arrivée plus tôt dans ces effets : la recherche de son aspect commence là.
    let arrival = -1;
    for (let k = i - 1; k >= 0; k--) {
      const a = events[k]!;
      if (a.kind === "move" && refId(a.to) === id && refId(a.from) !== id && !(a.swap && e.swap && k === i - 1)) { arrival = k; break; }
    }
    const look = lookBefore(events, id, arrival + 1, i) ?? { faceDown: e.fromFaceDown, defense: e.fromDefense };
    const g = ghost(s, e.code, look.faceDown, s.standLayer);
    g.defense = look.defense;
    g.body.rotation = look.defense ? -Math.PI / 2 : 0;
    const d = s.layout!.depth.get(r);
    const c = d ?? boxCenter(r);
    g.position.set(c.x, c.y);
    if (d) { g.scale.set(d.k); applyTilt(g.tilt, d); }
    standIns.set(i, g);
    standInAt.set(id, g);
    // La carte n'arrive dans cette zone que pendant ces effets : copie cachée jusque-là.
    if (arrival >= 0) {
      g.visible = false;
      standInsAfter.set(arrival, [...(standInsAfter.get(arrival) ?? []), g]);
    }
  });
}

function clearStandIns() {
  for (const g of standIns.values()) if (!g.destroyed) g.destroy();
  standIns.clear();
  standInAt.clear();
  standInsAfter.clear();
}

/** La carte affichée sur un emplacement, ou sa copie si elle est déjà partie. */
function nodeAt(s: BoardScene, ref: FxRef): CardNode | undefined {
  const n = s.nodes.get(refId(ref));
  if (n && n.hiddenBy === 0) return n;
  return standInAt.get(refId(ref)) ?? n;
}

// ---------------------------------------------------------------------------------------------
// Pioche, déplacements

function drawTargets(s: BoardScene, player: number, count: number, later = 0): string[] {
  const n = s.props!.board.players[player as 0 | 1].hand.length;
  const end = Math.max(0, n - later);
  const out: string[] = [];
  for (let i = Math.max(0, end - count); i < end; i++) out.push(slotKey(player, OcgLocation.HAND, i));
  return out;
}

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

function hideArrivals(s: BoardScene, events: readonly FxEvent[], later: Map<number, number>) {
  for (const [i, e] of events.entries()) {
    if (e.kind === "draw") for (const key of drawTargets(s, e.player, e.codes.length, later.get(i))) hide(s.nodes.get(key));
    else if (e.kind === "move" && !(strip(e.to.location) & PILES) && refId(e.from) !== refId(e.to)) hide(s.nodes.get(refId(e.to)));
  }
}

interface FlyOpts { fromFaceDown?: boolean; destroyed?: boolean; spent?: boolean; fromDefense?: boolean; toDefense?: boolean; fromScale?: number; toScale?: number; land?: CardNode }

/** Une copie de la carte vole d'un point à un autre en arc ; la carte d'arrivée apparaît quand elle se pose. */
async function fly(s: BoardScene, code: number, faceDown: boolean, a: Pt, b: Pt, ms: number, o: FlyOpts = {}) {
  // Face de départ différente (carte cherchée dans le Deck, renvoyée dans la main adverse…) : elle se retourne en vol.
  const turns = o.fromFaceDown !== undefined && o.fromFaceDown !== faceDown && !!code;
  const g = ghost(s, code, turns ? o.fromFaceDown! : faceDown);
  let turned = false;
  const r0 = o.fromDefense ? -Math.PI / 2 : 0;
  const r1 = o.toDefense ? -Math.PI / 2 : 0;
  const s0 = o.fromScale ?? 1, s1 = o.toScale ?? 1;
  g.position.set(a.x, a.y);
  g.scale.set(s0);
  g.body.rotation = r0;
  g.zIndex = 50;
  if (o.destroyed) {
    // Frappée : rougeoie, tremble, se fissure en étincelles.
    g.face.tint = 0xff8a7a;
    emit(s, a, { color: 0xff5a3d, n: 18, speed: 3, life: 600, gravity: -0.03, spread: s.layout!.cw * 0.35 });
    await animate(s, 320, (k) => { g.x = a.x + Math.sin(k * 40) * 5 * (1 - k); g.face.tint = k < 0.5 ? 0xff7060 : 0xffb0a0; });
  }
  if (o.spent) {
    await animate(s, 300, (k) => { const v = Math.round(255 - 110 * k); g.face.tint = (v << 16) | (v << 8) | v; g.alpha = 1 - 0.25 * k; }, EASE.out);
  }
  const lift = Math.min(s.layout!.ch * 0.7, Math.hypot(b.x - a.x, b.y - a.y) / 4);
  await animate(s, ms, (k) => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - lift;
    const u = 1 - k;
    g.x = u * u * a.x + 2 * u * k * mx + k * k * b.x;
    g.y = u * u * a.y + 2 * u * k * my + k * k * b.y;
    g.scale.set((s0 + (s1 - s0) * k) * (1 + 0.14 * Math.sin(Math.PI * k)));
    if (turns) {
      const q = Math.min(1, Math.max(0, (k - 0.3) / 0.4));
      if (q >= 0.5 && !turned) { turned = true; g.show(code, faceDown, false, s.props!.cards); }
      g.body.scale.x = Math.abs(1 - 2 * q);
    }
    g.body.rotation = r0 + (r1 - r0) * k;
    if (o.destroyed) g.alpha = 1 - 0.5 * k;
  }, EASE.inOut);
  if (o.land) reveal(o.land);
  g.destroy();
}

/**
 * Destruction : la carte encaisse (éclair, tremblement, fissures qui s'étendent), vole en éclats qui retombent
 * en tournoyant, dans un souffle de flammes et de fumée ; quelques braises filent ensuite vers la pile d'arrivée.
 */
async function shatter(s: BoardScene, code: number, faceDown: boolean, fromFaceDown: boolean, a: Pt, defense: boolean, depth: Proj | undefined, to: Pt, t: T, land?: CardNode) {
  const l = s.layout!;
  const k = depth?.k ?? 1;
  const rot = defense ? -Math.PI / 2 : 0;
  const turns = fromFaceDown && !faceDown && !!code;
  const g = ghost(s, code, turns || faceDown);
  g.position.set(a.x, a.y);
  g.scale.set(k);
  applyTilt(g.tilt, depth);
  g.body.rotation = rot;
  if (turns) {
    // Carte posée détruite : elle se retourne d'abord (on découvre ce qui part au Cimetière).
    sfx("flip");
    await animate(s, t(150), (q) => { g.body.scale.x = 1 - q; }, EASE.in);
    g.show(code, false, false, s.props!.cards);
    g.body.rotation = rot;
    await animate(s, t(170), (q) => { g.body.scale.x = q; }, EASE.out);
    g.body.scale.x = 1;
  }
  const { cw, ch } = l;

  // 1. L'impact : éclair blanc puis rouge, tremblement, fissures qui partent d'un point de la carte.
  const origin = { x: (Math.random() - 0.5) * cw * 0.4, y: (Math.random() - 0.5) * ch * 0.3 };
  const branches = Array.from({ length: 7 }, (_, i) => {
    const ang = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
    const pts = [origin];
    let p = origin;
    for (let j = 0; j < 4; j++) {
      const len = (cw * 0.18) * (0.7 + Math.random() * 0.6);
      const da = ang + (Math.random() - 0.5) * 0.9;
      p = { x: Math.max(-cw / 2, Math.min(cw / 2, p.x + Math.cos(da) * len)), y: Math.max(-ch / 2, Math.min(ch / 2, p.y + Math.sin(da) * len)) };
      pts.push(p);
    }
    return pts;
  });
  const cracks = new Graphics();
  cracks.blendMode = "add";
  g.body.addChild(cracks);
  g.glow.tint = 0xff5030;
  await animate(s, t(340), (q) => {
    g.x = a.x + Math.sin(q * 50) * 4 * (1 - q * 0.5);
    const white = q < 0.25 ? 1 - q / 0.25 : 0;
    const v = Math.round(255 - 120 * Math.min(1, q * 1.5));
    g.face.tint = white > 0 ? 0xffffff : (255 << 16) | (v << 8) | v;
    g.glow.alpha = 0.4 + 0.6 * q;
    cracks.clear();
    for (const b of branches) {
      const n = Math.max(1, Math.floor(q * (b.length - 1) * 1.4));
      cracks.moveTo(b[0]!.x, b[0]!.y);
      for (let j = 1; j <= Math.min(n, b.length - 1); j++) cracks.lineTo(b[j]!.x, b[j]!.y);
    }
    cracks.stroke({ width: 2.2, color: 0xffd0a0, alpha: 0.95 });
  }, EASE.in);

  // 2. Les éclats : la carte se brise en morceaux qui partent du point d'impact (son de verre brisé à cet instant).
  sfx("destroy");
  const tex = g.face.texture;
  const cols = 4, rows = 5;
  // Même mise en perspective que la carte : échelle, puis couchée sur la table, puis tournée si en défense.
  const holder = new Container();
  holder.position.set(a.x, a.y);
  holder.scale.set(k);
  const lay = new Container();
  applyTilt(lay, depth);
  const shards = new Container();
  shards.rotation = rot;
  lay.addChild(shards);
  holder.addChild(lay);
  s.fxLayer.addChild(holder);
  const fw = tex.frame.width / cols, fh = tex.frame.height / rows;
  const pieces: { sp: Sprite; vx: number; vy: number; vr: number }[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const sub = new Texture({ source: tex.source, frame: new Rectangle(tex.frame.x + i * fw, tex.frame.y + j * fh, fw, fh) });
      const sp = new Sprite(sub);
      sp.anchor.set(0.5);
      sp.width = cw / cols;
      sp.height = ch / rows;
      sp.x = -cw / 2 + (i + 0.5) * (cw / cols);
      sp.y = -ch / 2 + (j + 0.5) * (ch / rows);
      sp.tint = 0xffb0a0;
      shards.addChild(sp);
      const dx = sp.x - origin.x, dy = sp.y - origin.y;
      const dist = Math.hypot(dx, dy) || 1;
      const force = (cw / 70) * (3 + Math.random() * 4) * (1.2 - Math.min(1, dist / cw));
      pieces.push({ sp, vx: (dx / dist) * force + (Math.random() - 0.5) * 2, vy: (dy / dist) * force - Math.random() * 3 * (cw / 70), vr: (Math.random() - 0.5) * 0.35 });
    }
  }
  g.destroy();
  const at = { x: a.x + origin.x * k, y: a.y + origin.y * k };
  flash(s, at, 0xffa060, 5, 380);
  ring(s, a, 0xff5a30, 230, 520);
  emit(s, at, { color: 0xff5a1f, n: 34, speed: 6, life: 700, gravity: 0.08 });
  emit(s, at, { color: 0xffd27a, n: 14, speed: 4, life: 450, size: 0.6 });
  smoke(s, a, 7, cw);
  s.shake(9);
  const gravity = 0.32 * (cw / 70);
  await animate(s, t(760), (q) => {
    for (const p of pieces) {
      p.sp.x += p.vx;
      p.sp.y += p.vy;
      p.vy += gravity;
      p.vx *= 0.985;
      p.sp.rotation += p.vr;
      p.sp.alpha = q < 0.55 ? 1 : 1 - (q - 0.55) / 0.45;
      p.sp.scale.x *= 0.996;
      p.sp.scale.y *= 0.996;
    }
  });
  holder.destroy({ children: true, texture: true });

  // 3. Les restes (braises) filent vers la pile, qui s'illumine quand ils arrivent.
  const sparks = Array.from({ length: 6 }, (_, i) => {
    const sp = new Sprite(GLOW);
    sp.anchor.set(0.5);
    sp.blendMode = "add";
    sp.tint = i % 2 ? 0xff7a3d : 0xffc070;
    sp.scale.set((0.18 + Math.random() * 0.1) * (cw / 70));
    sp.alpha = 0;
    s.fxLayer.addChild(sp);
    return { sp, delay: i * 0.07, bend: (Math.random() - 0.5) * cw * 1.2 };
  });
  await animate(s, t(520), (q) => {
    for (const p of sparks) {
      const u = Math.max(0, Math.min(1, (q - p.delay) / (1 - 0.35)));
      const e = EASE.inOut(u);
      const mx = (a.x + to.x) / 2 + p.bend, my = Math.min(a.y, to.y) - cw * 0.6;
      const w1 = 1 - e;
      p.sp.x = w1 * w1 * a.x + 2 * w1 * e * mx + e * e * to.x;
      p.sp.y = w1 * w1 * a.y + 2 * w1 * e * my + e * e * to.y;
      p.sp.alpha = u <= 0 ? 0 : u < 0.9 ? 1 : 1 - (u - 0.9) / 0.1;
    }
  });
  for (const p of sparks) p.sp.destroy();
  if (land) reveal(land);
  flash(s, to, 0xff8a50, 2.5, 320);
  emit(s, to, { color: 0xff8a50, n: 8, speed: 2, life: 380 });
}

/** Fumée sombre qui s'étale et se dissipe. */
function smoke(s: BoardScene, at: Pt, n: number, cw: number) {
  for (let i = 0; i < n; i++) {
    const sp = new Sprite(GLOW);
    sp.anchor.set(0.5);
    sp.tint = 0x2a2420;
    sp.position.set(at.x + (Math.random() - 0.5) * cw * 0.6, at.y + (Math.random() - 0.5) * cw * 0.5);
    s.fxLayer.addChildAt(sp, 0);
    const size = (0.6 + Math.random() * 0.5) * (cw / 128);
    const drift = { x: (Math.random() - 0.5) * cw * 0.5, y: -cw * (0.3 + Math.random() * 0.4) };
    const x0 = sp.x, y0 = sp.y;
    void animate(s, 900 + Math.random() * 500, (q) => {
      sp.scale.set(size * (1 + 1.6 * q));
      sp.alpha = 0.55 * (q < 0.15 ? q / 0.15 : 1 - (q - 0.15) / 0.85);
      sp.position.set(x0 + drift.x * q, y0 + drift.y * q);
    }, EASE.out).then(() => sp.destroy());
  }
}

type Vanish = (s: BoardScene, code: number, faceDown: boolean, at: Pt, t: T, defense: boolean) => Promise<void>;

/** Sacrifice : la carte s'éclaircit et son âme monte en particules dorées. */
const tribute: Vanish = async (s, code, faceDown, at, t, defense) => {
  sfx("tribute");
  const g = ghost(s, code, faceDown);
  g.position.set(at.x, at.y);
  if (defense) g.body.rotation = -Math.PI / 2;
  g.glow.tint = 0xffe7a0;
  emit(s, at, { color: 0xffe08a, n: 26, speed: 1.2, gravity: -0.12, life: 1100, spread: s.layout!.cw * 0.45, drag: 0.97 });
  await animate(s, t(650), (k) => { g.y = at.y - k * s.layout!.ch * 0.25; g.alpha = 1 - k; g.glow.alpha = Math.sin(Math.PI * k); g.scale.set(1 + 0.08 * k); }, EASE.in);
  g.destroy();
};

/** Matériel (Fusion, Synchro, Lien…) : la carte tourbillonne et se dissout dans la couleur de l'invocation. */
const vortex = (color: number): Vanish => async (s, code, faceDown, at, t, defense) => {
  sfx("material");
  const g = ghost(s, code, faceDown);
  g.position.set(at.x, at.y);
  if (defense) g.body.rotation = -Math.PI / 2;
  g.glow.tint = color;
  inward(s, at, s.layout!.cw * 1.1, color, 14, t(600));
  await animate(s, t(600), (k) => { g.rotation = k * Math.PI * 2.2; g.scale.set(1 - 0.85 * k); g.alpha = 1 - k * k; g.glow.alpha = k; }, EASE.in);
  emit(s, at, { color, n: 14, speed: 3, life: 500 });
  g.destroy();
};

/** Bannissement : éclair blanc, la carte s'efface dans la lumière. */
const banish: Vanish = async (s, code, faceDown, at, t, defense) => {
  sfx("banish");
  const g = ghost(s, code, faceDown);
  g.position.set(at.x, at.y);
  if (defense) g.body.rotation = -Math.PI / 2;
  g.glow.tint = 0xffffff;
  flash(s, at, 0xe8f4ff, 4, t(500));
  emit(s, at, { color: 0xdff0ff, n: 22, speed: 4, life: 700, gravity: -0.02 });
  await animate(s, t(520), (k) => { g.alpha = 1 - k; g.scale.set(1 + 0.25 * k); g.glow.alpha = 1 - k; }, EASE.out);
  g.destroy();
};

const VANISH: Partial<Record<MoveCause, Vanish>> = {
  tribute, fusion: vortex(0xb46bff), synchro: vortex(0xeaffff), link: vortex(0x3fa0ff), material: vortex(0xffcf5a), banish,
};

// ---------------------------------------------------------------------------------------------
// Invocations

type SummonFx = (s: BoardScene, at: Pt, node: CardNode | undefined, t: T) => Promise<void>;

/** Fusion : deux anneaux violets tournent en sens contraire, l'énergie s'enroule, puis le monstre jaillit. */
const fusionFx: SummonFx = async (s, at, node, t) => {
  const w = s.layout!.cw;
  sfx("fusion");
  const rings = [0, 1].map((i) => {
    const g = new Graphics();
    const r = w * (i ? 0.95 : 1.3);
    for (let a = 0; a < 3; a++) g.arc(0, 0, r, (a * Math.PI * 2) / 3, (a * Math.PI * 2) / 3 + 1.4).stroke({ width: 5, color: i ? 0xd59bff : 0xb46bff });
    g.blendMode = "add";
    g.position.set(at.x, at.y);
    s.fxLayer.addChild(g);
    return g;
  });
  inward(s, at, w * 1.6, 0xd59bff, 26, t(800));
  void animate(s, t(1000), (k) => rings.forEach((g, i) => {
    const sc = k < 0.4 ? 0.3 + 0.7 * (k / 0.4) : 1 - 0.85 * ((k - 0.4) / 0.6);
    g.scale.set(sc);
    g.rotation = (i ? -1 : 1) * k * Math.PI * 3.5;
    g.alpha = k < 0.4 ? k / 0.4 : 1 - (k - 0.4) / 0.6;
  }), EASE.inOut).then(() => rings.forEach((g) => g.destroy()));
  await wait(t(700));
  ring(s, at, 0xb46bff, 300);
  flash(s, at, 0xc58bff, 6);
  emit(s, at, { color: 0xc58bff, n: 30, speed: 6, life: 700 });
  s.shake(6);
  await materialize(s, node, 0xb46bff, t(520));
};

/** Synchro : des anneaux (les niveaux) traversent la zone, puis un rayon blanc. */
const synchroFx: SummonFx = async (s, at, node, t) => {
  const { cw: w, ch: h } = s.layout!;
  sfx("synchro");
  for (let i = 0; i < 3; i++) {
    const g = new Graphics().ellipse(0, 0, w * 0.95, w * 0.28).stroke({ width: 4, color: 0xeaffff });
    g.blendMode = "add";
    g.position.set(at.x, at.y + h);
    g.alpha = 0;
    s.fxLayer.addChild(g);
    void wait(t(i * 150)).then(() => animate(s, t(760), (k) => {
      g.y = at.y + h * 0.9 - k * h * 1.8;
      g.scale.set(0.6 + 0.55 * k);
      g.alpha = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65;
    }, EASE.inOut)).then(() => g.destroy());
  }
  await wait(t(650));
  pillar(s, at, 0xeaffff, t(650));
  flash(s, at, 0xffffff, 6);
  ring(s, at, 0xd9fff5, 280);
  emit(s, at, { color: 0xeaffff, n: 26, speed: 5, life: 650 });
  s.shake(6);
  await materialize(s, node, 0xd9fff5, t(500));
};

/** Xyz : une galaxie tourbillonne, deux orbes en orbite, puis le monstre en sort. */
const xyzFx: SummonFx = async (s, at, node, t) => {
  const w = s.layout!.cw;
  sfx("xyz");
  const galaxy = new Container();
  galaxy.position.set(at.x, at.y);
  for (let arm = 0; arm < 3; arm++) {
    for (let i = 0; i < 16; i++) {
      const sp = new Sprite(GLOW);
      sp.anchor.set(0.5);
      sp.blendMode = "add";
      sp.tint = i % 3 ? 0xffcf5a : 0x9c7bff;
      const d = (i / 16) * w * 1.4;
      const a = arm * ((Math.PI * 2) / 3) + i * 0.32;
      sp.position.set(Math.cos(a) * d, Math.sin(a) * d * 0.75);
      sp.scale.set((0.18 - i * 0.006) * (w / 70));
      galaxy.addChild(sp);
    }
  }
  s.fxLayer.addChild(galaxy);
  void animate(s, t(1100), (k) => {
    galaxy.rotation = -k * Math.PI * 3;
    galaxy.scale.set(k < 0.45 ? k / 0.45 : 1 - 0.6 * ((k - 0.45) / 0.55));
    galaxy.alpha = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55;
  }, EASE.inOut).then(() => galaxy.destroy({ children: true }));
  const orbs = [0, 1].map(() => { const o = new Sprite(GLOW); o.anchor.set(0.5); o.blendMode = "add"; o.tint = 0xffe08a; o.scale.set(0.28 * (w / 70)); s.fxLayer.addChild(o); return o; });
  void animate(s, t(900), (k) => orbs.forEach((o, i) => {
    const a = k * Math.PI * 3 + i * Math.PI, f = 1 - k;
    o.position.set(at.x + Math.cos(a) * w * 1.05 * f, at.y + Math.sin(a) * w * 0.4 * f);
  })).then(() => orbs.forEach((o) => o.destroy()));
  await wait(t(800));
  ring(s, at, 0xffd25e, 270);
  flash(s, at, 0xffd77a, 6);
  emit(s, at, { color: 0xffcf5a, n: 26, speed: 5, life: 650 });
  s.shake(6);
  await materialize(s, node, 0xffcf5a, t(520));
};

/** Lien : des flèches bleues arrivent de toutes les directions et verrouillent le monstre. */
const linkFx: SummonFx = async (s, at, node, t) => {
  const w = s.layout!.cw;
  sfx("link");
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const g = new Graphics().poly([0, -10, 14, 0, 0, 10]).fill(0x4aa8ff);
    g.blendMode = "add";
    g.rotation = a + Math.PI;
    g.scale.set(w / 60);
    s.fxLayer.addChild(g);
    g.alpha = 0;
    void wait(t(i * 40)).then(() => animate(s, t(620), (k) => {
      const d = w * 1.9 * (1 - k) + w * 0.45 * k;
      g.position.set(at.x + Math.cos(a) * d, at.y + Math.sin(a) * d);
      g.alpha = k < 0.5 ? k * 2 : 2 - k * 2;
    }, EASE.in)).then(() => g.destroy());
  }
  await wait(t(640));
  const grid = new Graphics();
  const r = w * 1.1;
  grid.rect(-r, -r, r * 2, r * 2).stroke({ width: 3, color: 0x4aa8ff }).moveTo(-r, 0).lineTo(r, 0).moveTo(0, -r).lineTo(0, r).stroke({ width: 2, color: 0x4aa8ff });
  grid.blendMode = "add";
  grid.position.set(at.x, at.y);
  grid.rotation = Math.PI / 4;
  s.fxLayer.addChild(grid);
  void animate(s, t(650), (k) => { grid.scale.set(0.5 + 0.8 * k); grid.alpha = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7; }, EASE.out).then(() => grid.destroy());
  ring(s, at, 0x3fa0ff, 280);
  flash(s, at, 0x6fbaff, 6);
  emit(s, at, { color: 0x6fbaff, n: 24, speed: 5, life: 600 });
  s.shake(6);
  await materialize(s, node, 0x4aa8ff, t(480));
};

/** Rituel : un cercle magique se dessine sous la zone, une colonne de lumière s'élève. */
const ritualFx: SummonFx = async (s, at, node, t) => {
  const w = s.layout!.cw;
  sfx("ritual");
  const c = new Graphics();
  const R = w * 1.25;
  const tri = (flip: number) => [0, 1, 2].flatMap((i) => { const a = -Math.PI / 2 + flip * Math.PI + (i * Math.PI * 2) / 3; return [Math.cos(a) * R * 0.82, Math.sin(a) * R * 0.82]; });
  c.circle(0, 0, R).stroke({ width: 3, color: 0x7fc8ff }).circle(0, 0, R * 0.82).stroke({ width: 1.5, color: 0x7fc8ff })
    .poly(tri(0)).stroke({ width: 2, color: 0x7fc8ff }).poly(tri(1)).stroke({ width: 2, color: 0x7fc8ff })
    .circle(0, 0, R * 0.26).stroke({ width: 2, color: 0x7fc8ff });
  c.blendMode = "add";
  c.position.set(at.x, at.y);
  c.scale.y = 0.55; // couché sur le tapis
  s.fxLayer.addChild(c);
  void animate(s, t(1200), (k) => {
    c.rotation = k * Math.PI * 1.3;
    const sc = k < 0.35 ? 0.2 + 0.8 * (k / 0.35) : 1 + 0.2 * Math.max(0, k - 0.8) / 0.2;
    c.scale.set(sc, sc * 0.55);
    c.alpha = k < 0.35 ? k / 0.35 : k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1;
  }, EASE.out).then(() => c.destroy());
  await wait(t(550));
  pillar(s, at, 0x7fc8ff, t(760));
  emit(s, at, { color: 0x9fd8ff, n: 26, speed: 2, gravity: -0.1, life: 900 });
  await wait(t(200));
  s.shake(5);
  await materialize(s, node, 0x7fc8ff, t(520));
};

const SUMMON_FX: Partial<Record<SummonStyle, SummonFx>> = {
  fusion: fusionFx, synchro: synchroFx, xyz: xyzFx, link: linkFx, ritual: ritualFx,
};

/** Invocation Normale / Spéciale : onde de choc, colonne de lumière, étincelles ; la carte s'abat sur la zone. */
async function summonFx(s: BoardScene, at: Pt, node: CardNode | undefined, special: boolean, t: T) {
  const color = special ? 0x5fd3ff : 0xffd25e;
  ring(s, at, color, special ? 290 : 240);
  pillar(s, at, special ? 0x9fe4ff : 0xffe7a6, t(700));
  flash(s, at, special ? 0xbfeaff : 0xfff0c0, 4.5);
  emit(s, at, { color, n: special ? 36 : 26, speed: 6, life: 650 });
  emit(s, at, { color: 0xffffff, n: 10, speed: 3, life: 450, size: 0.7 });
  s.shake(special ? 7 : 5);
  if (!node) return wait(t(300));
  const base = node.target.scale;
  node.glow.tint = 0xffffff;
  await animate(s, t(380), (k) => { node.scale.set(base * (1.35 - 0.35 * k)); node.glow.alpha = 1 - k; }, EASE.out);
  node.glow.alpha = 0;
  node.setState(node.state, false);
}

// ---------------------------------------------------------------------------------------------
// Autres effets

async function flipFx(s: BoardScene, e: Extract<FxEvent, { kind: "flip" }>, t: T) {
  const node = nodeAt(s, e.at);
  if (!node) return;
  const r0 = e.fromDefense ? -Math.PI / 2 : 0;
  const r1 = e.toDefense ? -Math.PI / 2 : 0;
  // Nouvel aspect : la carte du plateau le garde jusqu'à la fin des animations ; une copie est redessinée.
  const setLook = (look: Look) => {
    if (looked.has(node)) { node.fxLook = look; s.update(s.props!); }
    else if (node.parent !== s.cardLayer) node.show(e.code || node.code, look.faceDown, look.defense, s.props!.cards);
  };
  if (e.fromFaceDown === e.toFaceDown) {
    sfx("set");
    await animate(s, t(320), (k) => { node.body.rotation = r0 + (r1 - r0) * k; }, EASE.inOut);
    setLook({ faceDown: e.toFaceDown, defense: e.toDefense });
    return;
  }
  // La carte se referme sur la tranche, change de face, puis se rouvre.
  sfx("flip");
  const half = (r0 + r1) / 2;
  await animate(s, t(170), (k) => { node.body.scale.x = 1 - k; node.body.rotation = r0 + (half - r0) * k; }, EASE.in);
  setLook({ faceDown: e.toFaceDown, defense: e.toDefense });
  node.body.rotation = half;
  await animate(s, t(200), (k) => { node.body.scale.x = k; node.body.rotation = half + (r1 - half) * k; }, EASE.out);
  node.body.scale.x = 1;
  node.body.rotation = r1;
}

/** Viseur qui se verrouille sur chaque carte ciblée. */
async function targetFx(s: BoardScene, refs: FxRef[], t: T) {
  sfx("target");
  const w = s.layout!.cw;
  await Promise.all(refs.map((ref) => {
    const r = rectOf(s, ref);
    if (!r) return Promise.resolve();
    const at = mid(r);
    const g = new Graphics();
    const R = w * 0.55;
    g.circle(0, 0, R).stroke({ width: 3, color: 0xff4d3d }).circle(0, 0, 4).fill(0xff4d3d);
    for (const [x1, y1, x2, y2] of [[-1.4, 0, -0.7, 0], [0.7, 0, 1.4, 0], [0, -1.4, 0, -0.7], [0, 0.7, 0, 1.4]]) g.moveTo(x1! * R, y1! * R).lineTo(x2! * R, y2! * R);
    g.stroke({ width: 3, color: 0xff4d3d });
    g.position.set(at.x, at.y);
    s.fxLayer.addChild(g);
    return animate(s, t(820), (k) => {
      if (k < 0.35) { const q = EASE.out(k / 0.35); g.scale.set(2 - q); g.rotation = -Math.PI / 2 * (1 - q); g.alpha = q; }
      else if (k < 0.55) g.scale.set(1 + 0.08 * Math.sin(((k - 0.35) / 0.2) * Math.PI));
      else if (k > 0.8) { g.alpha = 1 - (k - 0.8) / 0.2; g.scale.set(1 - 0.1 * ((k - 0.8) / 0.2)); }
    }).then(() => g.destroy());
  }));
}

/** Équipement : un trait de lumière relie la carte au monstre qui la reçoit. */
async function equipFx(s: BoardScene, from: FxRef, to: FxRef, t: T) {
  const ra = rectOf(s, from), rb = rectOf(s, to);
  if (!ra || !rb) return;
  const a = mid(ra), b = mid(rb);
  sfx("equip");
  const g = new Graphics();
  g.blendMode = "add";
  s.fxLayer.addChild(g);
  await animate(s, t(700), (k) => {
    const p = Math.min(1, k / 0.45);
    g.clear().moveTo(a.x, a.y).lineTo(a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p).stroke({ width: 4, color: 0xffd25e, alpha: k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55 });
  });
  g.destroy();
  ring(s, b, 0xffd25e, 160);
  emit(s, b, { color: 0xffd25e, n: 12, speed: 3 });
  await wait(t(150));
}

/** Mélange : quelques cartes s'écartent de la pile et s'y réinsèrent. */
async function shuffleFx(s: BoardScene, player: number, t: T) {
  const r = rectOf(s, { controller: player, location: OcgLocation.DECK, sequence: 0 });
  if (!r) return;
  const c = mid(r);
  sfx("shuffle");
  await Promise.all([0, 1, 2].map(async (i) => {
    const g = ghost(s, 0, true);
    g.position.set(c.x, c.y);
    await wait(t(i * 50));
    const dx = ((i - 1) * 26 || 14) * (s.layout!.cw / 70);
    await animate(s, t(560), (k) => {
      const q = Math.sin(k * Math.PI * 2);
      g.x = c.x + dx * q;
      g.y = c.y - Math.abs(q) * 8;
      g.rotation = q * 0.15 * (i - 1 || 0.5);
    }, EASE.inOut);
    g.destroy();
  }));
}

/**
 * Cartes qui se regroupent en un point puis regagnent leur place (main mélangée, cartes posées mélangées).
 * On déplace leur position voulue : la scène les fait glisser, et la remet d'elle-même si le plateau change.
 */
async function gather(s: BoardScene, keys: string[], to: Pt | null, t: T) {
  const nodes = keys.map((k) => s.nodes.get(k)).filter((n): n is CardNode => !!n && n.hiddenBy === 0);
  if (nodes.length < 2) return;
  const c = to ?? { x: nodes.reduce((a, n) => a + n.target.x, 0) / nodes.length, y: nodes.reduce((a, n) => a + n.target.y, 0) / nodes.length };
  sfx("shuffle");
  const saved = nodes.map((n) => ({ ...n.target }));
  const moved = nodes.map((n, i) => (n.target = { ...n.target, x: c.x + (i - (nodes.length - 1) / 2) * 3, y: c.y }));
  await wait(t(260));
  // Remises à leur place, sauf celles que le plateau a déjà replacées entre-temps.
  nodes.forEach((n, i) => { if (n.target === moved[i]) n.target = saved[i]!; });
  await wait(t(240));
}

/** Deck et Cimetière échangés : une carte de chaque pile part vers l'autre. */
async function pileSwapFx(s: BoardScene, player: number, graveTop: number, t: T) {
  const rd = rectOf(s, { controller: player, location: OcgLocation.DECK, sequence: 0 });
  const rg = rectOf(s, { controller: player, location: OcgLocation.GRAVE, sequence: 0 });
  if (!rd || !rg) return;
  sfx("slide");
  await Promise.all([
    fly(s, 0, true, mid(rd), mid(rg), t(520), { fromFaceDown: true }),
    fly(s, graveTop, !graveTop, mid(rg), mid(rd), t(520), { fromFaceDown: !graveTop }),
  ]);
}

function counterFx(s: BoardScene, ref: FxRef, delta: number, t: T) {
  const r = rectOf(s, ref);
  if (!r) return;
  const at = mid(r);
  sfx(delta > 0 ? "counter" : "slide");
  const txt = new Text({ text: `${delta > 0 ? "+" : "−"}${Math.abs(delta)}`, style: { fontFamily: "system-ui, sans-serif", fontSize: Math.round(s.layout!.cw * 0.32), fontWeight: "900", fill: delta > 0 ? 0x7fd0ff : 0xff8a7a, stroke: { color: 0x000000, width: 4 } } });
  txt.anchor.set(0.5);
  txt.position.set(at.x, at.y);
  s.fxLayer.addChild(txt);
  void animate(s, t(900), (k) => { txt.y = at.y + 6 - k * s.layout!.ch * 0.35; txt.scale.set(k < 0.3 ? 0.4 + 0.75 * (k / 0.3) : 1.15 - 0.15 * k); txt.alpha = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7; }).then(() => txt.destroy());
}

// --- Bandeaux, carte mise en avant, chaîne ---------------------------------------------------

/** Texte en relief : dégradé vertical, contour sombre, ombre nette dessous. */
function embossed(text: string, size: number, top: number, bottom: number, extra: Partial<ConstructorParameters<typeof Text>[0] & object> = {}): Text {
  const fill = new FillGradient({
    type: "linear", start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: "local",
    colorStops: [{ offset: 0, color: top }, { offset: 1, color: bottom }],
  });
  const t = new Text({
    text,
    style: {
      fontFamily: "system-ui, sans-serif", fontSize: Math.round(size), fontWeight: "900", fill,
      stroke: { color: 0x05070c, width: Math.max(3, size / 9) },
      dropShadow: { color: 0x000000, alpha: 0.85, blur: 0, distance: Math.max(2, size / 12), angle: Math.PI / 2 },
    },
    ...extra,
  });
  t.anchor.set(0.5);
  return t;
}

type BannerTone = "me" | "opp" | "battle" | "luck";
const BANNER: Record<BannerTone, { line: number; band: number; top: number; bottom: number }> = {
  me: { line: 0x4fb3ff, band: 0x0a2240, top: 0xffffff, bottom: 0x9fd4ff },
  opp: { line: 0xff6a50, band: 0x3a0c0c, top: 0xffffff, bottom: 0xffb0a0 },
  battle: { line: 0xffa040, band: 0x3a1a04, top: 0xfff3c9, bottom: 0xffa040 },
  luck: { line: 0xffd36a, band: 0x2e2306, top: 0xfffbe6, bottom: 0xffd36a },
};

/** Bandeau en travers du plateau : il s'ouvre, un reflet le traverse, puis il se referme. */
async function pxBanner(s: BoardScene, text: string, tone: BannerTone, ms: number) {
  const l = s.layout!;
  const c = BANNER[tone];
  const at = boxCenter(l.mat);
  const W = l.width, H = Math.max(46, l.ch * 0.62);
  const root = new Container();
  root.position.set(l.width / 2, at.y);
  s.topLayer.addChild(root);
  const bandFill = new FillGradient({
    type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, textureSpace: "local",
    colorStops: [{ offset: 0, color: `rgba(0,0,0,0)` }, { offset: 0.25, color: c.band }, { offset: 0.75, color: c.band }, { offset: 1, color: `rgba(0,0,0,0)` }],
  });
  const band = new Graphics().rect(-W / 2, -H / 2, W, H).fill({ fill: bandFill, alpha: 0.9 });
  const lineFill = new FillGradient({
    type: "linear", start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, textureSpace: "local",
    colorStops: [{ offset: 0, color: `rgba(0,0,0,0)` }, { offset: 0.5, color: c.line }, { offset: 1, color: `rgba(0,0,0,0)` }],
  });
  const lines = new Graphics().rect(-W / 2, -H / 2 - 1.5, W, 3).fill(lineFill).rect(-W / 2, H / 2 - 1.5, W, 3).fill(lineFill);
  const glowLine = new Sprite(GLOW);
  glowLine.anchor.set(0.5);
  glowLine.tint = c.line;
  glowLine.blendMode = "add";
  glowLine.scale.set(W / 128, (H * 1.6) / 128);
  const label = embossed(text.toUpperCase(), H * 0.52, c.top, c.bottom);
  label.style.letterSpacing = H * 0.08;
  const sweep = new Sprite(GLOW);
  sweep.anchor.set(0.5);
  sweep.blendMode = "add";
  sweep.scale.set((H * 2.4) / 128, (H * 1.1) / 128);
  root.addChild(glowLine, band, lines, sweep, label);
  await animate(s, ms, (k) => {
    const open = EASE.out(Math.min(1, k / 0.16));
    const close = k > 0.82 ? EASE.in((k - 0.82) / 0.18) : 0;
    band.scale.y = open * (1 - close);
    lines.scale.set(open, 1 - close);
    glowLine.alpha = 0.35 * open * (1 - close);
    label.alpha = Math.min(1, k / 0.12) * (1 - close);
    label.x = (1 - open) * -W * 0.08 + close * W * 0.08;
    label.scale.set(1.25 - 0.25 * open);
    const sk = (k - 0.15) / 0.6;
    sweep.visible = sk > 0 && sk < 1;
    sweep.x = -W / 2 + W * sk;
    sweep.alpha = Math.sin(Math.PI * Math.max(0, Math.min(1, sk))) * 0.5;
  });
  root.destroy({ children: true });
}

const KIND_COLOR: Partial<Record<string, number>> = { spell: 0x3fd29a, trap: 0xe0559f };

/**
 * Carte mise en avant (activation, révélation) : elle se lève de sa place sur la table (ou apparaît au centre),
 * grandit au centre du plateau devant des rayons de lumière, avec son nom, puis retourne à sa place.
 */
async function pxShowcase(s: BoardScene, code: number, label: string, ms: number, from?: FxRef) {
  const l = s.layout!;
  const meta = s.props!.cards.get(code);
  const color = (meta && KIND_COLOR[cardKind(meta.type)]) ?? COLORS.gold;
  const center = boxCenter(l.mat);
  const big = Math.min((l.height * 0.46) / l.ch, 2.6);
  const r = from ? rectOf(s, from) : null;
  const node = from ? nodeAt(s, from) : undefined;
  const d = r ? l.depth.get(r) : undefined;
  const start = r ? mid(r) : center;
  const k0 = from ? scaleAt(s, from, r!) : big * 0.6;
  const back = node ? hide(node) : () => {};
  // Rayons derrière la carte.
  const rays = new Graphics();
  rays.blendMode = "add";
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2, w = 0.07;
    const R = l.ch * big * 1.1;
    rays.poly([0, 0, Math.cos(a0 - w) * R, Math.sin(a0 - w) * R, Math.cos(a0 + w) * R, Math.sin(a0 + w) * R]).fill({ color, alpha: 0.15 });
  }
  rays.position.set(center.x, center.y);
  const halo = new Sprite(GLOW);
  halo.anchor.set(0.5);
  halo.tint = color;
  halo.blendMode = "add";
  halo.position.set(center.x, center.y);
  s.topLayer.addChild(halo, rays);
  const g = ghost(s, code, false, s.topLayer);
  g.position.set(start.x, start.y);
  g.scale.set(k0);
  if (d) applyTilt(g.tilt, d);
  const sk0 = g.tilt.skew.x, sy0 = g.tilt.scale.y;
  // Nom sous la carte.
  const plate = new Container();
  const who = embossed(label, Math.max(12, l.ch * 0.16), 0xe8eef5, 0xaab6c4);
  const name = embossed(meta?.name ?? "?", Math.max(16, l.ch * 0.26), 0xffffff, color);
  name.y = who.height * 0.9;
  plate.addChild(who, name);
  plate.position.set(center.x, center.y + (l.ch * big) / 2 + who.height * 0.9);
  s.topLayer.addChild(plate);
  const rise = 0.22, stay = 0.8;
  await animate(s, ms, (k) => {
    if (k < rise) {
      // Se lève de la table et vient au centre.
      const p = EASE.out(k / rise);
      g.position.set(start.x + (center.x - start.x) * p, start.y + (center.y - start.y) * p - Math.sin(p * Math.PI) * l.ch * 0.3);
      g.scale.set(k0 + (big - k0) * p);
      g.tilt.skew.x = sk0 * (1 - p);
      g.tilt.scale.y = sy0 + (1 - sy0) * p;
      g.rotation = (1 - p) * 0.15;
    } else if (k < stay) {
      const p = (k - rise) / (stay - rise);
      g.position.set(center.x, center.y);
      g.scale.set(big * (1 + 0.03 * Math.sin(p * Math.PI)));
      g.rotation = 0;
    } else {
      // Retourne à sa place (ou s'efface).
      const p = EASE.inOut((k - stay) / (1 - stay));
      g.position.set(center.x + (start.x - center.x) * p, center.y + (start.y - center.y) * p);
      g.scale.set(big + (k0 - big) * p);
      g.tilt.skew.x = sk0 * p;
      g.tilt.scale.y = 1 + (sy0 - 1) * p;
      if (!from) g.alpha = 1 - p;
    }
    const vis = k < rise ? k / rise : k < stay ? 1 : 1 - (k - stay) / (1 - stay);
    rays.alpha = vis;
    rays.rotation = k * 0.8;
    rays.scale.set(0.7 + 0.3 * Math.min(1, k / rise));
    halo.alpha = vis * 0.8;
    halo.scale.set((l.ch * big * 2.2 * (0.8 + 0.2 * vis)) / 128);
    plate.alpha = k < rise ? 0 : vis;
    plate.y = center.y + (l.ch * big) / 2 + who.height * 0.9 + (1 - Math.min(1, (k - rise) / 0.1)) * 10;
  });
  for (const c of [g, rays, halo, plate]) c.destroy({ children: true });
  back();
}

/** Pile des maillons de la chaîne, à côté du plateau (à partir de deux maillons) : numéro, image, nom. */
interface Link { chain: number; code: number; mine: boolean; c: Container; plate: Graphics; negated: boolean }
const links: Link[] = [];
let linksRoot: Container | null = null;
function linkGeometry(s: BoardScene) {
  const l = s.layout!;
  const w = Math.max(150, l.cw * 2.3), h = Math.max(34, l.ch * 0.42);
  const right = l.mat.x + l.mat.w + 14;
  const x = right + w <= l.width - 6 ? right + w / 2 : l.mat.x + l.mat.w - w / 2 - 6;
  return { w, h, x, y: boxCenter(l.mat).y };
}
function drawLinkPlate(g: Graphics, w: number, h: number, mine: boolean, negated: boolean) {
  const edge = negated ? 0xff4d3d : mine ? 0x4fb3ff : 0xff7a5a;
  g.clear()
    .roundRect(-w / 2, -h / 2 + 3, w, h, h * 0.3).fill({ color: 0x000000, alpha: 0.6 })
    .roundRect(-w / 2, -h / 2, w, h, h * 0.3).fill({ color: negated ? 0x2a0b0b : 0x121a26, alpha: 0.95 }).stroke({ width: 2, color: edge, alpha: 0.9 });
}
function layoutLinks(s: BoardScene, animateIn?: Link) {
  const { h, x, y } = linkGeometry(s);
  const n = links.length;
  links.forEach((lk, i) => {
    // Le maillon 1 en bas, le dernier (résolu en premier) en haut.
    const ty = y + ((n - 1) / 2 - i) * (h + 6);
    if (lk === animateIn) {
      lk.c.position.set(x + 40, ty);
      lk.c.alpha = 0;
      void animate(s, 260, (k) => { lk.c.x = x + 40 * (1 - k); lk.c.alpha = k; }, EASE.out);
    } else {
      const y0 = lk.c.y;
      void animate(s, 200, (k) => { lk.c.x = x; lk.c.y = y0 + (ty - y0) * k; }, EASE.out);
    }
  });
}
function makeLink(s: BoardScene, chain: number, code: number, mine: boolean): Link {
  const { w, h } = linkGeometry(s);
  const c = new Container();
  const plate = new Graphics();
  drawLinkPlate(plate, w, h, mine, false);
  const gem = new Graphics().circle(-w / 2 + h * 0.5, 0, h * 0.34).fill(0x1a1206).stroke({ width: 2, color: COLORS.gold });
  const num = embossed(String(chain), h * 0.42, 0xfff3c9, 0xe0b04f);
  num.position.set(-w / 2 + h * 0.5, 0);
  const art = new Sprite(Texture.WHITE);
  art.anchor.set(0.5);
  art.tint = 0x3a4a5e;
  const fit = () => { art.height = h * 0.8; art.width = art.height / 1.46; };
  // Image pas encore chargée (reprise d'un duel, première activation de la carte) : posée dès qu'elle arrive.
  const show = (t: Texture | null) => { if (t && !art.destroyed) { art.texture = t; art.tint = 0xffffff; fit(); } };
  show(cardFace(code, () => show(cardFace(code))));
  fit();
  art.position.set(-w / 2 + h * 1.25, 0);
  const meta = s.props!.cards.get(code);
  const name = new Text({ text: meta?.name ?? "?", style: { fontFamily: "system-ui, sans-serif", fontSize: Math.round(h * 0.3), fontWeight: "700", fill: 0xe6edf4, wordWrap: true, wordWrapWidth: w - h * 1.8, breakWords: true, lineHeight: h * 0.34 } });
  name.anchor.set(0, 0.5);
  name.position.set(-w / 2 + h * 1.65, 0);
  if (name.height > h * 0.9) name.scale.set((h * 0.9) / name.height);
  c.addChild(plate, gem, num, art, name);
  return { chain, code, mine, c, plate, negated: false };
}
function chainAdd(s: BoardScene, chain: number, code: number, mine: boolean) {
  if (!linksRoot || linksRoot.destroyed) { linksRoot = new Container(); s.topLayer.addChild(linksRoot); }
  const lk = makeLink(s, chain, code, mine);
  links.push(lk);
  linksRoot.addChild(lk.c);
  lk.c.visible = links.length >= 2;
  if (links.length === 2) links[0]!.c.visible = true;
  layoutLinks(s, links.length >= 2 ? lk : undefined);
}
async function chainSolve(s: BoardScene, chain: number, t: T) {
  const lk = links.find((x) => x.chain === chain);
  if (!lk || lk.c.destroyed) return;
  if (!lk.c.visible) { links.splice(links.indexOf(lk), 1); lk.c.destroy({ children: true }); return; }
  emit(s, { x: lk.c.x, y: lk.c.y }, { color: lk.negated ? 0xff4d3d : COLORS.gold, n: 12, speed: 3, life: 450 });
  const x0 = lk.c.x;
  await animate(s, t(380), (k) => {
    lk.c.scale.set(1 + 0.12 * Math.sin(Math.PI * Math.min(1, k / 0.4)));
    if (k > 0.4) { const p = (k - 0.4) / 0.6; lk.c.x = x0 + 60 * EASE.in(p); lk.c.alpha = 1 - p; }
  });
  links.splice(links.indexOf(lk), 1);
  lk.c.destroy({ children: true });
  layoutLinks(s);
}
function chainNegate(s: BoardScene, chain: number) {
  const lk = links.find((x) => x.chain === chain);
  if (!lk || lk.c.destroyed) return;
  lk.negated = true;
  const { w, h } = linkGeometry(s);
  drawLinkPlate(lk.plate, w, h, lk.mine, true);
  const cross = new Graphics().moveTo(-w / 2 + 10, 0).lineTo(w / 2 - 10, 0).stroke({ width: 3, color: 0xff4d3d, alpha: 0.9 });
  lk.c.addChild(cross);
}
function chainClear(s?: BoardScene) {
  const all = links.splice(0);
  const root = linksRoot;
  linksRoot = null;
  if (!root || root.destroyed) return;
  if (!s) { root.destroy({ children: true }); return; }
  void animate(s, 250, (k) => { root.alpha = 1 - k; }).then(() => root.destroy({ children: true }));
  void all;
}

/**
 * Numéros de chaîne posés sur les cartes activées, jusqu'à la fin de la chaîne.
 * Seul, un maillon n'a pas besoin de numéro : le « 1 » n'apparaît qu'à l'arrivée du maillon 2.
 */
const chainBadges = new Map<number, Container>();
function chainBadge(s: BoardScene, chain: number, at: Pt) {
  const size = Math.max(22, s.layout!.cw * 0.36);
  const c = new Container();
  const bg = new Graphics().circle(0, 0, size / 2).fill(0x14202c).stroke({ width: 2.5, color: COLORS.gold });
  const txt = new Text({ text: String(chain), style: { fontFamily: "system-ui, sans-serif", fontSize: Math.round(size * 0.55), fontWeight: "900", fill: COLORS.gold } });
  txt.anchor.set(0.5);
  c.addChild(bg, txt);
  c.position.set(at.x, at.y);
  s.topLayer.addChild(c);
  chainBadges.get(chain)?.destroy({ children: true });
  chainBadges.set(chain, c);
  if (chain === 1) { c.visible = false; return; }
  popBadge(s, c);
  const first = chainBadges.get(1);
  if (chain === 2 && first && !first.destroyed && !first.visible) popBadge(s, first);
}
/** Numéro de chaîne d'un maillon annulé : croix rouge. */
function negateBadge(b: Container) {
  const [bg, txt] = b.children as [Graphics, Text];
  bg.clear().circle(0, 0, b.width / 2 / b.scale.x).fill(0x3a0d0d).stroke({ width: 2.5, color: 0xff4d3d });
  txt.text = "✕";
  txt.style.fill = 0xff6a5a;
  b.visible = true;
}
function popBadge(s: BoardScene, c: Container) {
  c.visible = true;
  void animate(s, 250, (k) => { c.scale.set(2.2 - 1.2 * k); c.alpha = k; }, EASE.out);
}

/** Attaque : flèche de visée, élan, charge, impact (étincelles, secousse), retour. */
/** Issue d'une attaque, lue dans les événements qui la suivent (destructions). */
type Battle = Extract<FxEvent, { kind: "battle" }>;
interface Outcome { attackerDies: boolean; targetDies: boolean; battle?: Battle }
function battleOutcome(events: readonly FxEvent[], index: number, from: FxRef, to: FxRef | null): Outcome {
  const out: Outcome = { attackerDies: false, targetDies: false };
  for (let i = index + 1; i < events.length; i++) {
    const e = events[i]!;
    if (e.kind === "attack" || e.kind === "turn" || e.kind === "phase") break;
    if (e.kind === "battle" && to) out.battle = e;
    if (e.kind !== "move" || e.cause !== "destroy") continue;
    if (refId(e.from) === refId(from)) out.attackerDies = true;
    if (to && refId(e.from) === refId(to)) out.targetDies = true;
  }
  return out;
}

/** Une attaque plus tôt dans ces effets, dont ce calcul des dégâts est la suite. */
function attackBefore(events: readonly FxEvent[], index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const k = events[i]!.kind;
    if (k === "attack") return true;
    if (k === "battle" || k === "turn" || k === "phase") return false;
  }
  return false;
}

/** Valeur de combat au-dessus d'une carte (ATK en orange, DEF en bleu, « ? » si inconnue). */
function powerTag(s: BoardScene, n: CardNode, defense: boolean, value: string): Container {
  const l = s.layout!;
  const c = new Container();
  const t = embossed(value, Math.max(16, l.ch * 0.3), 0xffffff, defense ? 0x8fd0ff : 0xffb070);
  const tag = embossed(defense ? "DEF" : "ATK", Math.max(9, l.ch * 0.12), defense ? 0x8fd0ff : 0xffc890, defense ? 0x4f9fdf : 0xe07a30);
  tag.y = -t.height * 0.62;
  c.addChild(tag, t);
  const h = (l.ch * n.scale.y) / 2;
  c.position.set(n.x, n.y - h - t.height * 0.2);
  s.topLayer.addChild(c);
  c.alpha = 0;
  return c;
}

/** Bouclier hexagonal devant un monstre en défense ; il tient ou vole en éclats. */
function shield(s: BoardScene, at: Pt, r: number, breaks: boolean, t: T) {
  const g = new Graphics();
  g.blendMode = "add";
  g.position.set(at.x, at.y);
  s.topLayer.addChild(g);
  const hex = (rad: number) => Array.from({ length: 6 }, (_, i) => [Math.cos(Math.PI / 6 + (i * Math.PI) / 3) * rad, Math.sin(Math.PI / 6 + (i * Math.PI) / 3) * rad * 0.8]).flat();
  const cracks = Array.from({ length: 6 }, () => {
    const a = Math.random() * Math.PI * 2;
    return [Math.cos(a) * r * 0.1, Math.sin(a) * r * 0.1, Math.cos(a + 0.3) * r * 0.55, Math.sin(a + 0.3) * r * 0.45, Math.cos(a - 0.1) * r, Math.sin(a - 0.1) * r * 0.8];
  });
  return animate(s, t(breaks ? 620 : 520), (k) => {
    g.clear();
    const on = Math.min(1, k / 0.15);
    const fade = breaks ? (k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55) : k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    g.scale.set(0.7 + 0.3 * EASE.out(on) + (breaks && k > 0.45 ? (k - 0.45) * 0.6 : 0));
    g.poly(hex(r)).fill({ color: 0x4fb3ff, alpha: 0.18 * fade }).stroke({ width: 3, color: 0x9fd8ff, alpha: 0.9 * fade });
    g.poly(hex(r * 0.62)).stroke({ width: 1.5, color: 0x9fd8ff, alpha: 0.5 * fade });
    if (breaks && k > 0.2) {
      const p = Math.min(1, (k - 0.2) / 0.2);
      for (const c of cracks) g.moveTo(c[0]!, c[1]!).lineTo(c[0]! + (c[2]! - c[0]!) * p, c[1]! + (c[3]! - c[1]!) * p).lineTo(c[2]! + (c[4]! - c[2]!) * p, c[3]! + (c[5]! - c[3]!) * p).stroke({ width: 2, color: 0xffffff, alpha: fade });
    }
  }).then(() => {
    if (breaks) emit(s, at, { color: 0x9fd8ff, n: 26, speed: 6, life: 600, size: 0.9 });
    g.destroy();
  });
}

/**
 * Les deux valeurs qui s'affrontent au calcul des dégâts : ATK de l'attaquant, ATK ou DEF de la cible selon sa
 * position. Elles viennent du moteur, pas du terrain affiché : une carte détruite n'y est plus qu'une copie.
 */
function battleTags(s: BoardScene, attacker: CardNode, target: CardNode, battle: Battle, outcome: Outcome, t: T) {
  const shown = (v: number) => (v < 0 ? "?" : String(v));
  // Monstre posé face verso : « ? » jusqu'à l'impact, où sa DEF est dévoilée.
  const hidden = target.faceDown;
  const atkTag = powerTag(s, attacker, false, shown(battle.atk));
  const defTag = powerTag(s, target, battle.defense, hidden ? "?" : shown(battle.value));
  const all = [atkTag, defTag];
  // Qui perd le combat : la valeur la plus faible (égalité en ATK : les deux), même si un effet empêche la destruction.
  let atkLost = outcome.attackerDies || battle.attackerDestroyed, defLost = outcome.targetDies || battle.targetDestroyed;
  if (battle.atk >= 0 && battle.value >= 0) {
    atkLost ||= battle.defense ? battle.atk < battle.value : battle.atk <= battle.value;
    defLost ||= battle.defense ? battle.atk > battle.value : battle.value <= battle.atk;
  }
  // La valeur qui l'emporte grossit et brille ; celle qui perd ternit et tombe.
  const judge = (c: Container, lost: boolean) => {
    const y0 = c.y;
    void animate(s, t(520), (k) => {
      if (lost) { c.y = y0 + k * 14; c.rotation = k * 0.18; c.alpha = 1 - k * 0.55; for (const ch of c.children) (ch as Text).tint = 0x8a8a8a; }
      else c.scale.set(1 + 0.3 * Math.sin(Math.PI * Math.min(1, k * 1.6)));
    });
    if (!lost) emit(s, { x: c.x, y: c.y }, { color: 0xffe08a, n: 10, speed: 2.5, life: 450 });
  };
  return {
    show: () => animate(s, t(260), (k) => { for (const c of all) { c.alpha = k; c.scale.set(1.5 - 0.5 * EASE.out(k)); } }),
    reveal: () => {
      if (!hidden) return;
      const value = defTag.children[1] as Text;
      value.text = shown(battle.value);
      void animate(s, t(240), (k) => value.scale.set(1.6 - 0.6 * EASE.out(k)));
    },
    judge: () => { judge(atkTag, atkLost); judge(defTag, defLost); },
    hide: () => animate(s, t(300), (k) => { for (const c of all) if (!c.destroyed) c.alpha = Math.min(c.alpha, 1 - k); })
      .then(() => { for (const c of all) c.destroy({ children: true }); }),
  };
}

/** Calcul des dégâts arrivé après l'attaque (une réponse était attendue entre les deux) : les valeurs seules. */
async function battleFx(s: BoardScene, e: Battle, t: T) {
  const attacker = nodeAt(s, e.from), target = nodeAt(s, e.to);
  if (!attacker || !target) return;
  const tags = battleTags(s, attacker, target, e, { attackerDies: false, targetDies: false }, t);
  await tags.show();
  await wait(t(220));
  tags.reveal();
  tags.judge();
  await wait(t(620));
  await tags.hide();
}

async function attackFx(s: BoardScene, from: FxRef, to: FxRef | null, t: T, outcome: Outcome = { attackerDies: false, targetDies: false }) {
  const node = nodeAt(s, from);
  const ra = rectOf(s, from);
  const rb = to ? rectOf(s, to) : s.layout!.hands[(1 - from.controller) as 0 | 1];
  if (!node || !ra || !rb) return;
  const a = { x: node.x, y: node.y }, b = mid(rb);
  const direct = !to;
  // 1. Visée : une flèche (faisceau effilé) qui file vers la cible, pointe qui pulse,
  //    réticule qui tourne et se resserre sur la cible.
  const aim = new Graphics();
  aim.blendMode = "add";
  s.fxLayer.addChild(aim);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const nx = -uy, ny = ux;
  const stop = len - (direct ? 10 : s.layout!.cw * 0.28);
  const aimMs = t(620);
  const red = 0xff4d3d, hot = 0xffd0a0;
  await animate(s, aimMs, (k) => {
    const ms = k * aimMs;
    const grow = EASE.out(Math.min(1, k / 0.55));
    const d = stop * grow;
    const x = a.x + ux * d, y = a.y + uy * d;
    aim.clear();
    // Faisceau effilé : large et pâle, puis cœur fin et clair.
    const beam = (w: number, color: number, alpha: number) => {
      aim.poly([a.x + nx * w * 0.35, a.y + ny * w * 0.35, x + nx * w, y + ny * w, x - nx * w, y - ny * w, a.x - nx * w * 0.35, a.y - ny * w * 0.35])
        .fill({ color, alpha });
    };
    beam(9, red, 0.18);
    beam(4, red, 0.45);
    beam(1.4, hot, 0.95);
    // Pointe qui pulse.
    const pulse = 1 + 0.18 * Math.sin(ms / 55);
    const hl = 16 * pulse, hw = 9 * pulse;
    aim.poly([x + ux * hl, y + uy * hl, x + nx * hw, y + ny * hw, x - ux * 3, y - uy * 3, x - nx * hw, y - ny * hw]).fill({ color: red, alpha: 0.95 });
    aim.poly([x + ux * hl * 0.7, y + uy * hl * 0.7, x + nx * hw * 0.4, y + ny * hw * 0.4, x - nx * hw * 0.4, y - ny * hw * 0.4]).fill({ color: hot, alpha: 0.9 });
    aim.circle(x, y, 14 * pulse).fill({ color: red, alpha: 0.12 });
    // Réticule sur la cible : trois arcs qui tournent et se resserrent.
    if (!direct) {
      const lock = EASE.out(Math.min(1, k / 0.8));
      const r = s.layout!.cw * 0.5 * (1.6 - 0.6 * lock);
      const rot = ms / 260;
      for (let i = 0; i < 3; i++) {
        const a0 = rot + (i * Math.PI * 2) / 3;
        aim.moveTo(b.x + Math.cos(a0) * r, b.y + Math.sin(a0) * r * 0.8)
          .arc(b.x, b.y, r, a0, a0 + 1.3)
          .stroke({ width: 2.5, color: red, alpha: 0.9 * lock });
      }
      aim.circle(b.x, b.y, 3 + 2 * pulse).fill({ color: hot, alpha: lock });
    }
  });
  // Combat entre monstres : les valeurs du calcul des dégâts apparaissent au-dessus des deux cartes. Si le
  // moteur ne l'a pas encore fait (une réponse est attendue avant), elles viendront avec lui (battleFx).
  const target = to ? nodeAt(s, to) : undefined;
  const battle = outcome.battle;
  const defending = battle ? battle.defense : !!target?.defense;
  const tags = battle && target ? battleTags(s, node, target, battle, outcome, t) : null;
  if (tags) await tags.show();
  // 2. Une copie de la carte charge au-dessus de tout.
  const g = ghost(s, node.code, node.faceDown);
  g.body.rotation = node.body.rotation;
  g.position.set(a.x, a.y);
  g.scale.set(node.scale.x);
  const back = hide(node);
  const dx = (b.x - a.x) * 0.82, dy = (b.y - a.y) * 0.82;
  const recoil = Math.min(18, Math.hypot(dx, dy) * 0.08);
  const s0 = node.scale.x;
  await animate(s, t(220), (k) => {
    g.position.set(a.x - ux * recoil * k, a.y - uy * recoil * k);
    g.scale.set(s0 * (1 + 0.18 * k));
    g.rotation = (ux > 0 ? -0.1 : 0.1) * k;
  }, EASE.out);
  sfx("slash"); // élan : le coup part
  await animate(s, t(200), (k) => {
    g.position.set(a.x - ux * recoil * (1 - k) + dx * k, a.y - uy * recoil * (1 - k) + dy * k);
    g.scale.set(s0 * (1.18 + 0.07 * k));
    g.rotation = (ux > 0 ? -0.1 : 0.1) * (1 - k);
  }, EASE.in);
  // 3. Impact
  aim.destroy();
  // Monstre en défense qui tient : le coup est arrêté net (choc sur une armure).
  sfx(direct ? "direct" : defending && !outcome.targetDies ? "block" : "impact");
  const hit = { x: a.x + dx, y: a.y + dy };
  flash(s, hit, 0xffd38a, 6, 380);
  ring(s, b, 0xff5a4f, 260);
  emit(s, hit, { color: 0xffb347, n: 40, speed: 8, life: 600, gravity: 0.18 });
  emit(s, hit, { color: 0xffffff, n: 10, speed: 5, life: 350, size: 0.6 });
  s.shake(direct ? 14 : 11);
  if (direct) directHit(s, hit, 1 - from.controller, ux, uy);
  const tn = target;
  if (tn && !direct) {
    tags?.reveal();
    if (defending) void shield(s, { x: hit.x + (b.x - hit.x) * 0.35, y: hit.y + (b.y - hit.y) * 0.35 }, s.layout!.cw * 0.75, outcome.targetDies, t);
    else {
      // Choc frontal : éclair blanc entre les deux cartes, étincelles des deux couleurs.
      flash(s, hit, 0xffffff, 8, 420);
      emit(s, hit, { color: 0xffe08a, n: 24, speed: 9, life: 500, size: 0.8 });
    }
    tags?.judge();
  }
  if (tn) {
    const ox = tn.x, oy = tn.y;
    tn.glow.tint = 0xffffff;
    void animate(s, t(380), (k) => { tn.x = ox + Math.sin(k * 30) * 7 * (1 - k); tn.y = oy + Math.cos(k * 26) * 3 * (1 - k); tn.glow.alpha = 1 - k; })
      .then(() => { tn.glow.alpha = 0; tn.setState(tn.state, false); });
  }
  await wait(t(160));
  // 4. Retour (repoussé par un bouclier qui tient : il rebondit en arrière)
  const bounced = !!tn && !direct && defending && !outcome.targetDies;
  await animate(s, t(bounced ? 380 : 300), (k) => {
    const back = bounced ? Math.sin(Math.PI * Math.min(1, k * 1.4)) * s.layout!.ch * 0.12 : 0;
    g.position.set(hit.x + (a.x - hit.x) * k - ux * back, hit.y + (a.y - hit.y) * k - uy * back);
    g.scale.set(s0 * (1.25 - 0.25 * k));
    g.rotation = bounced ? Math.sin(k * Math.PI * 3) * 0.08 * (1 - k) : 0;
  }, EASE.inOut);
  g.destroy();
  if (tags) void tags.hide();
  back();
}

/** Attaque directe : trois entailles lumineuses, onde de choc, voile rouge sur le camp touché, éclats. */
function directHit(s: BoardScene, at: Pt, victim: number, ux: number, uy: number) {
  const l = s.layout!;
  const size = l.ch * 1.1;
  // Éclat : rayons de lumière fins et effilés qui jaillissent du point d'impact, plus longs dans le sens de la charge.
  const rays = new Graphics();
  rays.blendMode = "add";
  s.topLayer.addChild(rays);
  const list = Array.from({ length: 22 }, (_, i) => {
    const ang = (i / 22) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
    const along = Math.max(0, Math.cos(ang - Math.atan2(uy, ux)));
    return { ang, len: size * (0.45 + Math.random() * 0.35 + along * 0.7), w: 1.5 + Math.random() * 2.5, delay: Math.random() * 0.12 };
  });
  void animate(s, 560, (k) => {
    rays.clear();
    for (const r of list) {
      const p = Math.min(1, Math.max(0, (k - r.delay) / (1 - r.delay)));
      if (p <= 0) continue;
      const out = EASE.out(p);
      const r0 = size * 0.12 + r.len * 0.5 * out, r1 = size * 0.12 + r.len * out;
      const c = Math.cos(r.ang), sn = Math.sin(r.ang);
      const w = r.w * (1 - p);
      const alpha = 1 - p;
      // Losange très allongé : pointu aux deux bouts.
      const mx = at.x + c * (r0 + r1) / 2, my = at.y + sn * (r0 + r1) / 2;
      rays.poly([at.x + c * r0, at.y + sn * r0, mx - sn * w, my + c * w, at.x + c * r1, at.y + sn * r1, mx + sn * w, my - c * w])
        .fill({ color: 0xffe6c4, alpha });
    }
    // Cœur blanc net qui se contracte.
    rays.circle(at.x, at.y, size * 0.16 * (1 - k)).fill({ color: 0xffffff, alpha: 1 - k });
  }).then(() => rays.destroy());
  // Onde de choc et éclats.
  ring(s, at, 0xffffff, 380, 520, 7);
  ring(s, at, 0xff3a2a, 620, 800, 4);
  flash(s, at, 0xff4030, 12, 600);
  emit(s, at, { color: 0xff6a3d, n: 50, speed: 11, life: 800, gravity: 0.12, size: 1.2 });
  // Voile rouge sur le camp touché, qui pulse puis s'éteint.
  const half = l.halves[victim as 0 | 1];
  const veil = new Sprite(GLOW);
  veil.anchor.set(0.5);
  veil.tint = 0xff1a0a;
  veil.blendMode = "add";
  const c = mid(half);
  veil.position.set(c.x, c.y);
  veil.scale.set((half.w * 1.5) / 128, (half.h * 1.9) / 128);
  s.fxLayer.addChild(veil);
  void animate(s, 900, (k) => { veil.alpha = (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88) * 0.85; }).then(() => veil.destroy());
}

/** Où se trouve la case LP d'un joueur, en coordonnées du dessin (null si absente). */
function lpBoxAt(s: BoardScene, player: number): Pt | null {
  const box = document.querySelector(`[data-lp="${player}"]`)?.getBoundingClientRect();
  const canvas = s.app?.canvas.getBoundingClientRect();
  if (!box || !canvas || !box.width) return null;
  return { x: box.left - canvas.left + box.width * 0.55, y: box.top - canvas.top + box.height * 0.6 };
}

/**
 * Gros chiffre de perte (ou gain) de LP : il éclate au centre du camp touché, tremble, puis file vers la case LP
 * du joueur. Rend la main quand il l'atteint (le compteur de LP descend à ce moment-là).
 */
/**
 * Force d'un changement de LP, de 0 (quelques points) à 1 (4000 et plus) : la taille du chiffre, le tremblement,
 * les particules, la secousse et le voile rouge en dépendent.
 */
export const lpPower = (delta: number) => Math.min(1, Math.sqrt(Math.abs(delta) / 4000));

function lpFloat(s: BoardScene, player: number, delta: number, ms: number): Promise<void> {
  const l = s.layout!;
  const half = l.halves[player as 0 | 1];
  const at = mid(half);
  const hurt = delta < 0;
  const p = lpPower(delta);
  const mix = (a: number, b: number) => {
    const ch = (sh: number) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * p);
    return (ch(16) << 16) | (ch(8) << 8) | ch(0);
  };
  // Petits dégâts : orange ; gros dégâts : rouge vif.
  const fill = hurt ? mix(0xffa060, 0xff2a1a) : 0x6ee7a0;
  const txt = new Text({
    text: `${hurt ? "−" : "+"}${Math.abs(delta)}`,
    style: {
      fontFamily: "system-ui, sans-serif", fontSize: Math.round(l.ch * (0.3 + 0.55 * p)), fontWeight: "900",
      fill, stroke: { color: hurt ? 0x3a0000 : 0x002a12, width: 5 + 7 * p },
      dropShadow: { color: hurt ? mix(0xff7a30, 0xff1000) : 0x30ff90, blur: 6 + 14 * p, distance: 0, alpha: 0.5 + 0.45 * p, angle: 0 },
    },
  });
  txt.anchor.set(0.5);
  txt.position.set(at.x, at.y);
  s.topLayer.addChild(txt);
  const target = lpBoxAt(s, player);
  const pop = 0.18, hold = 0.62;
  if (hurt) {
    emit(s, at, { color: fill, n: Math.round(6 + 44 * p), speed: 2.5 + 8 * p, life: 500 + 400 * p, size: 0.7 + 0.6 * p });
    // Gros dégâts : le camp touché rougeoit, d'autant plus fort que la perte est grande.
    if (p > 0.35) {
      const veil = new Sprite(GLOW);
      veil.anchor.set(0.5);
      veil.tint = 0xff1a0a;
      veil.blendMode = "add";
      veil.position.set(at.x, at.y);
      veil.scale.set((half.w * 1.4) / 128, (half.h * 1.7) / 128);
      s.fxLayer.addChild(veil);
      void animate(s, 700 + 500 * p, (k) => { veil.alpha = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.8 * p; }).then(() => veil.destroy());
      if (p > 0.6) ring(s, at, 0xff3a2a, 200 + 400 * p, 700, 4);
    }
  } else emit(s, at, { color: 0x6ee7a0, n: Math.round(8 + 20 * p), speed: 3, life: 900, up: 2, gravity: -0.02 });
  return animate(s, ms, (k) => {
    if (k < pop) {
      const q = EASE.out(k / pop);
      const from = 1.6 + 1.2 * p; // les gros chiffres arrivent de plus loin (plus gros)
      txt.scale.set(from - (from - 1) * q);
      txt.alpha = q;
      txt.rotation = hurt ? (1 - q) * -0.25 * p : 0;
    } else if (k < hold) {
      // Tremblement qui s'amortit, proportionnel aux dégâts ; léger battement pour un soin.
      const q = (k - pop) / (hold - pop);
      const amp = hurt ? (1 + 9 * p) * (1 - q) : 0;
      txt.position.set(at.x + Math.sin(q * 70) * amp, at.y + Math.cos(q * 53) * amp * 0.6);
      txt.scale.set(1 + 0.05 * Math.sin(q * Math.PI));
      txt.rotation = 0;
    } else {
      const q = EASE.in((k - hold) / (1 - hold));
      if (target) {
        txt.position.set(at.x + (target.x - at.x) * q, at.y + (target.y - at.y) * q - Math.sin(q * Math.PI) * l.ch * 0.4);
        txt.scale.set(1 - 0.7 * q);
        txt.alpha = 1 - Math.max(0, q - 0.8) / 0.2;
      } else {
        txt.y = at.y - l.ch * 0.3 * q;
        txt.alpha = 1 - q;
      }
    }
  }).then(() => {
    txt.destroy();
    if (target) {
      flash(s, target, hurt ? fill : 0x4fe08a, 2.5 + 4 * p, 450);
      emit(s, target, { color: hurt ? fill : 0x6ee7a0, n: Math.round(6 + 24 * p), speed: 2 + 4 * p, life: 500 });
    }
  });
}

/** Une carte change de place : elle vole, disparaît dans sa pile, ou vole en éclats si elle est détruite. */
async function moveFx(s: BoardScene, e: Extract<FxEvent, { kind: "move" }>, index: number, t: T) {
  if (materializing.has(index)) return; // le monstre apparaîtra dans l'effet de son invocation
  const stand = standIns.get(index);
  const ra = rectOf(s, e.from), rb = rectOf(s, e.to);
  const a = stand && !stand.destroyed ? { x: stand.x, y: stand.y } : ra ? mid(ra) : null;
  if (stand) { if (!stand.destroyed) stand.destroy(); standIns.delete(index); standInAt.delete(refId(e.from)); }
  if (!a || !ra || !rb || ra === rb) return;
  const onField = e.to.location === OcgLocation.MZONE || e.to.location === OcgLocation.SZONE;
  const toPile = (strip(e.to.location) & PILES) !== 0;
  const vanish = toPile ? VANISH[e.cause] : undefined;
  if (vanish) { await vanish(s, e.code, e.faceDown, a, t, e.fromDefense); return; }
  const destroyed = e.cause === "destroy";
  // Détruite sur le terrain : elle se fissure et vole en éclats (son joué à l'éclatement) ; ses restes rejoignent la pile.
  const fromField = strip(e.from.location) === OcgLocation.MZONE || strip(e.from.location) === OcgLocation.SZONE;
  if (destroyed && fromField && toPile) {
    await shatter(s, e.code, e.faceDown, e.fromFaceDown, a, e.fromDefense, s.layout!.depth.get(ra), mid(rb), t, s.nodes.get(refId(e.to)));
    return;
  }
  if (destroyed) sfx("destroy");
  else if (!onField) sfx("slide");
  await fly(s, e.code, e.faceDown, a, mid(rb), t(destroyed ? 440 : 380), {
    fromFaceDown: e.fromFaceDown, destroyed, spent: e.cause === "spent", fromDefense: e.fromDefense, toDefense: e.toDefense,
    fromScale: scaleAt(s, e.from, ra), toScale: scaleAt(s, e.to, rb), land: s.nodes.get(refId(e.to)),
  });
  if (destroyed && toPile) emit(s, mid(rb), { color: 0xff6a3d, n: 10, speed: 2, life: 400 });
  for (const g of standInsAfter.get(index) ?? []) g.visible = true;
  standInsAfter.delete(index);
  if (onField && !destroyed) sfx(e.faceDown ? "set" : "place");
}

// ---------------------------------------------------------------------------------------------

export function clearFx() {
  clearDomFx();
  clearChance();
  revealAll();
  clearStandIns();
  clearLooks();
  for (const b of chainBadges.values()) if (!b.destroyed) b.destroy({ children: true });
  chainBadges.clear();
  chainClear();
  const s = currentScene();
  if (s) for (const c of s.fxLayer.removeChildren()) c.destroy({ children: true });
}

/** Joue les événements dans l'ordre ; se termine quand tout est posé. */
export async function playFx(events: readonly FxEvent[], ctx: FxContext): Promise<void> {
  const s = currentScene();
  if (!s?.layout || !s.props) {
    for (const e of events) if (e.kind === "lp") ctx.onLp(e.player, e.delta);
    return;
  }
  const t: T = (ms) => Math.round(ms * ctx.speed);
  const later = drawsAfter(events);
  materializing = bigSummonArrivals(events);
  hideArrivals(s, events, later);
  placeStandIns(s, events);
  presetLooks(s, events);
  try {
    let skip = -1;
    for (const [index, e] of events.entries()) {
      if (index === skip) continue;
      switch (e.kind) {
        case "turn":
          sfx(e.player === ctx.me ? "myTurn" : "oppTurn");
          await pxBanner(s, e.player === ctx.me ? "Votre tour" : (ctx.oppName ? `Tour de ${ctx.oppName}` : "Tour de l'IA"), e.player === ctx.me ? "me" : "opp", t(1100));
          break;
        case "phase":
          if (e.phase === OcgPhase.BATTLE_START) {
            sfx("battle");
            await pxBanner(s, "Battle Phase", "battle", t(850));
          }
          break;
        case "draw": {
          const deck = rectOf(s, { controller: e.player, location: OcgLocation.DECK, sequence: 0 });
          const keys = drawTargets(s, e.player, e.codes.length, later.get(index));
          if (!deck || !keys.length) break;
          await Promise.all(keys.map(async (key, i) => {
            const r = s.layout!.hand.get(key);
            if (!r) return;
            await wait(i * t(DRAW_STEP));
            sfx("draw");
            await fly(s, e.codes[i] ?? 0, e.player !== ctx.me, mid(deck), mid(r), t(440), { toScale: r.w / s.layout!.cw, land: s.nodes.get(key) });
          }));
          break;
        }
        case "move": {
          const next = events[index + 1];
          if (e.swap && next?.kind === "move" && next.swap) {
            // Échange de contrôle : les deux monstres se croisent.
            skip = index + 1;
            await Promise.all([moveFx(s, e, index, t), moveFx(s, next, index + 1, t)]);
          } else await moveFx(s, e, index, t);
          break;
        }
        case "summon": {
          const r = rectOf(s, e.at);
          if (!r) break;
          // Invocation Flip : la carte posée se retourne d'abord.
          const turn = flipOf(e);
          if (turn) await flipFx(s, turn, t);
          const node = s.nodes.get(refId(e.at));
          const big = SUMMON_FX[e.style];
          if (big) await big(s, mid(r), node, t);
          else await summonFx(s, mid(r), node, e.style === "special", t);
          break;
        }
        case "flip":
          await flipFx(s, e, t);
          break;
        case "target":
          await targetFx(s, e.cards, t);
          break;
        case "equip":
          await equipFx(s, e.card, e.target, t);
          break;
        case "shuffle":
          await shuffleFx(s, e.player, t);
          break;
        case "handShuffle": {
          const n = s.props!.board.players[e.player as 0 | 1].hand.length;
          await gather(s, Array.from({ length: n }, (_, i) => slotKey(e.player, OcgLocation.HAND, i)), null, t);
          break;
        }
        case "setShuffle":
          await gather(s, e.cards.map(refId), null, t);
          break;
        case "pileSwap":
          await pileSwapFx(s, e.player, e.graveTop, t);
          break;
        case "counter":
          counterFx(s, e.at, e.delta, t);
          await wait(t(250));
          break;
        case "reveal":
          for (const code of e.codes.slice(0, 5)) {
            await pxShowcase(s, code, e.player === ctx.me ? "Vous révélez" : (ctx.oppName ? `${ctx.oppName} révèle` : "L'IA révèle"), t(e.player === ctx.me ? 1000 : 1400));
          }
          break;
        case "activate": {
          sfx("activate");
          const r = rectOf(s, e.at);
          const node = nodeAt(s, e.at);
          if (r) {
            const at = mid(r);
            ring(s, at, COLORS.gold, 190);
            emit(s, at, { color: COLORS.gold, n: 16, speed: 3.5, life: 600 });
            if (node) {
              node.glow.tint = COLORS.gold;
              void animate(s, t(900), (k) => { node.glow.alpha = Math.sin(Math.PI * k); }).then(() => { node.glow.alpha = 0; node.setState(node.state, false); });
            }
          }
          chainAdd(s, e.chain, e.code, e.player === ctx.me);
          await pxShowcase(s, e.code, e.player === ctx.me ? "Vous activez" : (ctx.oppName ? `${ctx.oppName} active` : "L'IA active"), t(e.player === ctx.me ? 950 : 1350), r ? e.at : undefined);
          if (r) chainBadge(s, e.chain, mid(r));
          break;
        }
        case "solving": {
          void chainSolve(s, e.chain, t);
          const b = chainBadges.get(e.chain);
          if (b && !b.destroyed) {
            emit(s, { x: b.x, y: b.y }, { color: COLORS.gold, n: 10, speed: 2.5, life: 450 });
            await animate(s, t(320), (k) => b.scale.set(1 + 0.6 * Math.sin(Math.PI * k)));
          }
          break;
        }
        case "negated": {
          chainNegate(s, e.chain);
          const b = chainBadges.get(e.chain);
          sfx("negated");
          if (b && !b.destroyed) {
            negateBadge(b);
            emit(s, { x: b.x, y: b.y }, { color: 0xff4d3d, n: 12, speed: 3 });
          }
          await wait(t(300));
          break;
        }
        case "chainRestore":
          // Reprise au milieu d'une chaîne : maillons et numéros remis tels quels, sans rejouer les activations.
          for (const l of e.links) {
            chainAdd(s, l.chain, l.code, l.player === ctx.me);
            const r = rectOf(s, l.at);
            if (r) chainBadge(s, l.chain, mid(r));
            if (l.negated) {
              chainNegate(s, l.chain);
              const b = chainBadges.get(l.chain);
              if (b && !b.destroyed) negateBadge(b);
            }
          }
          break;
        case "chainEnd":
          for (const b of chainBadges.values()) {
            if (!b.destroyed) void animate(s, 250, (k) => { b.alpha = 1 - k; }).then(() => { if (!b.destroyed) b.destroy({ children: true }); });
          }
          chainBadges.clear();
          chainClear(s);
          break;
        case "attack":
          await attackFx(s, e.from, e.to, t, battleOutcome(events, index, e.from, e.to));
          break;
        case "battle":
          // Déjà montré avec l'attaque quand les deux sont dans ces mêmes effets.
          if (!attackBefore(events, index)) await battleFx(s, e, t);
          break;
        case "lp": {
          sfx(e.delta < 0 ? (e.delta <= -2000 ? "bigDamage" : "damage") : "heal");
          if (e.delta < 0 && lpPower(e.delta) > 0.3) s.shake(4 + 18 * lpPower(e.delta));
          // Le compteur descend quand le chiffre atteint la case LP (et de toute façon, même si l'effet est coupé).
          let applied = false;
          const apply = () => { if (!applied) { applied = true; ctx.onLp(e.player, e.delta); } };
          const ms = Math.max(700, t(950 + 600 * lpPower(e.delta)));
          await Promise.race([lpFloat(s, e.player, e.delta, ms), wait(ms + 400)]).finally(apply);
          break;
        }
        case "coin": {
          const n = e.results.length;
          const who = e.player === ctx.me ? "Vous lancez" : `${ctx.oppName ?? "L'IA"} lance`;
          await tossCoins(e.results, `${who} ${n > 1 ? `${n} pièces` : "une pièce"}`, t(1500), t(900));
          break;
        }
        case "dice": {
          const n = e.results.length;
          const who = e.player === ctx.me ? "Vous lancez" : `${ctx.oppName ?? "L'IA"} lance`;
          await rollDice(e.results, `${who} ${n > 1 ? `${n} dés` : "un dé"}`, t(1500), t(900));
          break;
        }
      }
    }
  } finally {
    // Une carte dont l'animation n'a pas eu lieu (emplacement introuvable…) ne doit pas rester cachée.
    revealAll();
    clearStandIns();
    clearLooks();
  }
}

// Développement : de quoi rejouer une animation à la main depuis la console (window.__fx).
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__fx = { playFx, currentScene };
