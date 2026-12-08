/**
 * Plateau dessiné par PixiJS (WebGL) : tapis, zones, cartes, mains, piles, surbrillances.
 * La scène suit l'état du duel (update) ; les animations (fx.ts) passent par ses emplacements et ses cartes.
 * L'interaction (clics, survol, appui long, menus) reste en HTML : des cases transparentes posées
 * par PixiBoard aux mêmes endroits (voir layout).
 */
import { Application, Assets, Container, Graphics, Sprite, Text, Texture, type TextStyleOptions } from "pixi.js";
import { OcgLocation, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { BoardState, CardMeta, SeenCard, SideState } from "../protocol.ts";
import { loadPicturesSetting, missingPictures, pictureUrl } from "../ui/pictures.ts";
import { cardKind, isMonster, type CardIndex, type CardKind } from "../ui/text.ts";

export interface Rect { x: number; y: number; w: number; h: number }
export const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Clé d'un emplacement : même forme que refKey (interaction.ts). */
export const slotKey = (controller: number, location: number, sequence: number) => `${controller}:${location}:${sequence}`;
export const pileKey = (controller: number, location: number) => `${controller}-${location}`;

export interface Layout {
  width: number;
  height: number;
  cw: number;
  ch: number;
  /** Côté d'une case (une carte en défense y tient). */
  cell: number;
  /** Tapis. */
  mat: Rect;
  /** Moitiés du tapis (indice = joueur moteur). */
  halves: [Rect, Rect];
  /** Zones Monstre / Magie-Piège (clé slotKey) ; les Zones Monstre Extra apparaissent pour les deux joueurs. */
  zones: Map<string, Rect>;
  /** Case affichée pour chaque Zone Monstre Extra (gauche, droite) : la clé qu'elle montre. */
  emz: [string, string];
  /** Piles (clé pileKey) : deck, Extra, cimetière, bannies. */
  piles: Map<string, Rect>;
  /** Cartes en main (clé slotKey, location HAND), et zone de chaque main. */
  hand: Map<string, Rect>;
  /** Inclinaison des cartes en main (éventail), en radians. */
  handRot: Map<string, number>;
  hands: [Rect, Rect];
  /** Bande de la barre des phases (HTML). */
  phase: Rect;
}

export interface SceneProps {
  board: BoardState;
  cards: CardIndex;
  /** Cartes qui ont une action (clé slotKey). */
  actionable: ReadonlySet<string>;
  selectable: ReadonlyMap<string, "selectable" | "selected">;
  places: ReadonlyMap<string, "free" | "chosen">;
  /** Menu ouvert sur cette carte : elle reste soulevée. */
  openMenu: string | null;
  /** Main tactile : cartes plus grandes. */
  coarse: boolean;
}

const KIND_COLORS: Record<CardKind, number> = {
  normal: 0xc9a65a, effect: 0xc8702e, fusion: 0x8a4fb5, ritual: 0x4a76c4, synchro: 0xdedede, xyz: 0x2b2b2b,
  link: 0x1e5aa8, token: 0x9a9a9a, spell: 0x1d8c7e, trap: 0xb03a77,
};
export const COLORS = { good: 0x44d17a, warn: 0xffc54d, accent: 0x4fb3ff, opp: 0xff6050, gold: 0xffd25e };
const PILES = [OcgLocation.DECK, OcgLocation.EXTRA, OcgLocation.GRAVE, OcgLocation.REMOVED];
const PILE_LABEL: Record<number, string> = {
  [OcgLocation.DECK]: "Deck", [OcgLocation.EXTRA]: "Extra", [OcgLocation.GRAVE]: "Cimetière", [OcgLocation.REMOVED]: "Bannies",
};

// ---------------------------------------------------------------------------------------------
// Textures

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): Texture {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  draw(c.getContext("2d")!, c.width, c.height);
  return Texture.from(c);
}

/** Halo doux (dégradé radial blanc, teinté à l'usage). */
export const GLOW = canvasTexture(128, 128, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.3, "rgba(255,255,255,.5)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, w, w);
});

/** Colonne de lumière (fondue sur les bords et vers le haut). */
export const PILLAR = canvasTexture(64, 256, (g, w, h) => {
  const l = g.createLinearGradient(0, 0, w, 0);
  l.addColorStop(0, "rgba(255,255,255,0)");
  l.addColorStop(0.5, "rgba(255,255,255,1)");
  l.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = l;
  g.fillRect(0, 0, w, h);
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, "rgba(0,0,0,1)");
  v.addColorStop(0.45, "rgba(0,0,0,0)");
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
});

/** Dos de carte dessiné, en attendant (ou à défaut de) l'image. */
const BACK_DRAWN = canvasTexture(140, 204, (g, w, h) => {
  g.fillStyle = "#2a1408";
  g.fillRect(0, 0, w, h);
  const r = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w * 0.55);
  r.addColorStop(0, "#1a0a02");
  r.addColorStop(0.3, "#c46a1c");
  r.addColorStop(0.5, "#3a1806");
  r.addColorStop(1, "#1a0a02");
  g.fillStyle = r;
  g.fillRect(4, 4, w - 8, h - 8);
});
let backTexture: Texture = BACK_DRAWN;
let backRequested = false;
const backWaiters = new Set<() => void>();
export function cardBack(onReady?: () => void): Texture {
  if (!backRequested) {
    backRequested = true;
    Assets.load<Texture>({ src: pictureUrl(0, "full").replace(/0\.jpg$/, "back_high.jpg"), parser: "texture" })
      .then((t) => { backTexture = t; for (const f of backWaiters) f(); backWaiters.clear(); })
      .catch(() => { /* dos dessiné */ });
  }
  if (backTexture === BACK_DRAWN && onReady) backWaiters.add(onReady);
  return backTexture;
}

const faces = new Map<number, Texture | null>();
const loading = new Map<number, Set<() => void>>();
/** Image d'une carte : tout de suite si elle est chargée, sinon null et onReady une fois arrivée. */
export function cardFace(code: number, onReady?: () => void): Texture | null {
  const hit = faces.get(code);
  if (hit !== undefined) return hit;
  if (!loadPicturesSetting() || missingPictures.has(code)) return null;
  let waiters = loading.get(code);
  if (!waiters) {
    waiters = new Set();
    loading.set(code, waiters);
    Assets.load<Texture>({ src: pictureUrl(code), parser: "texture" })
      .then((t) => { faces.set(code, t); })
      .catch(() => { missingPictures.add(code); faces.set(code, null); })
      .finally(() => { for (const f of loading.get(code) ?? []) f(); loading.delete(code); });
  }
  if (onReady) waiters.add(onReady);
  return null;
}

/** Carte sans image : cadre aux couleurs de son type, nom, niveau ou « MAGIE » / « PIÈGE ». */
const drawnFaces = new Map<number, Texture>();
function drawnFace(meta: CardMeta): Texture {
  let t = drawnFaces.get(meta.code);
  if (t) return t;
  const kind = cardKind(meta.type);
  t = canvasTexture(140, 204, (g, w, h) => {
    const hex = `#${KIND_COLORS[kind].toString(16).padStart(6, "0")}`;
    g.fillStyle = hex;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(0,0,0,.35)";
    g.fillRect(8, 30, w - 16, h * 0.5);
    g.fillStyle = kind === "synchro" ? "#111" : "#fff";
    g.font = "bold 13px system-ui, sans-serif";
    const words = meta.name.split(" ");
    let line = "", y = 20;
    for (const word of words) {
      if (g.measureText(`${line} ${word}`).width > w - 14 && line) { g.fillText(line, 7, y); line = word; y += 14; if (y > 34) break; }
      else line = line ? `${line} ${word}` : word;
    }
    if (y <= 34) g.fillText(line, 7, y);
    g.font = "bold 16px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillStyle = "#ffd25e";
    g.fillText(isMonster(meta.type) ? "★".repeat(Math.min(meta.level, 12)) : kind === "spell" ? "MAGIE" : "PIÈGE", w / 2, h * 0.58, w - 16);
  });
  drawnFaces.set(meta.code, t);
  return t;
}

// ---------------------------------------------------------------------------------------------
// Carte

const statStyle = (size: number, fill: number): TextStyleOptions => ({
  fontFamily: "system-ui, sans-serif", fontSize: size, fontWeight: "800", fill, stroke: { color: 0x000000, width: Math.max(2, size / 5) },
});

/** Une carte affichée (sur le terrain, en main, sur une pile, ou en vol pendant une animation). */
export class CardNode extends Container {
  /** Contenu tourné (défense) et retourné (animations). */
  readonly body = new Container();
  readonly glow = new Sprite(GLOW);
  readonly outline = new Graphics();
  readonly shadow = new Graphics();
  readonly face = new Sprite(Texture.EMPTY);
  readonly stats = new Container();
  readonly badges = new Container();
  code = 0;
  faceDown = false;
  defense = false;
  meta: CardMeta | undefined;
  state: "" | "actionable" | "selectable" | "selected" = "";
  /** Position voulue (la carte y glisse) ; hover : soulevée. */
  target = { x: 0, y: 0, scale: 1, rotation: 0 };
  /** Animations qui la cachent (elle n'est pas encore « arrivée »). */
  hiddenBy = 0;
  private statKey = "";
  private badgeKey = "";
  private destroyed_ = false;

  constructor(readonly cw: number, readonly ch: number) {
    super();
    this.glow.anchor.set(0.5);
    this.glow.blendMode = "add";
    this.glow.alpha = 0;
    this.glow.width = cw * 2;
    this.glow.height = ch * 1.75;
    this.shadow.roundRect(-cw / 2 + 2, -ch / 2 + 4, cw, ch, cw * 0.05).fill({ color: 0x000000, alpha: 0.45 });
    this.face.anchor.set(0.5);
    this.body.addChild(this.glow, this.shadow, this.face, this.outline, this.stats, this.badges);
    this.addChild(this.body);
  }

  /** Montre une carte (code 0 : dos). own : posée par nous (on la voit, mais de dos). */
  show(code: number, faceDown: boolean, defense: boolean, cards: CardIndex, seen?: SeenCard) {
    this.code = code;
    this.faceDown = faceDown || !code;
    this.defense = defense;
    this.meta = code ? cards.get(code) : undefined;
    this.body.rotation = defense ? -Math.PI / 2 : 0;
    this.refreshFace();
    this.refreshStats(seen);
    this.refreshBadges(seen);
  }

  refreshFace() {
    if (this.destroyed_) return;
    const again = () => this.refreshFace();
    let tex: Texture;
    if (this.faceDown || !this.meta) tex = cardBack(again);
    else tex = cardFace(this.code, again) ?? drawnFace(this.meta);
    this.face.texture = tex;
    this.face.width = this.cw;
    this.face.height = this.ch;
  }

  private refreshStats(seen?: SeenCard) {
    const meta = this.meta;
    const show = !!meta && !this.faceDown && isMonster(meta.type) && !!seen;
    const atk = show ? (seen!.attack || seen!.defense || seen!.level ? seen!.attack : meta!.attack) : 0;
    const def = show ? (seen!.attack || seen!.defense || seen!.level ? seen!.defense : meta!.defense) : 0;
    const key = show ? `${atk}/${def}` : "";
    if (key === this.statKey) return;
    this.statKey = key;
    for (const c of this.stats.removeChildren()) c.destroy();
    if (!show) return;
    const size = Math.max(9, Math.round(this.cw * 0.135));
    const color = (v: number, base: number) => (v > base ? 0x6ee7a0 : v < base ? 0xff7a6a : 0xffffff);
    const a = new Text({ text: String(atk), style: statStyle(size, color(atk, meta!.attack)) });
    const s = new Text({ text: "/", style: statStyle(size * 0.8, 0xb8c2cc) });
    const d = new Text({ text: String(def), style: statStyle(size, color(def, meta!.defense)) });
    const w = a.width + s.width + d.width + 4;
    const bar = new Graphics().roundRect(-w / 2 - 3, -size * 0.62, w + 6, size * 1.25, 3).fill({ color: 0x000000, alpha: 0.72 });
    a.anchor.set(0, 0.5); s.anchor.set(0, 0.5); d.anchor.set(0, 0.5);
    a.x = -w / 2; s.x = a.x + a.width + 2; d.x = s.x + s.width + 2;
    this.stats.addChild(bar, a, s, d);
    this.stats.y = this.ch / 2 - size * 0.75;
  }

  private refreshBadges(seen?: SeenCard) {
    const mats = seen?.materials?.length ?? 0;
    const counters = seen?.counters ?? 0;
    const key = `${mats}/${counters}`;
    if (key === this.badgeKey) return;
    this.badgeKey = key;
    for (const c of this.badges.removeChildren()) c.destroy();
    const size = Math.max(9, Math.round(this.cw * 0.14));
    let y = -this.ch / 2 + size * 0.2;
    const badge = (text: string, color: number) => {
      const t = new Text({ text, style: statStyle(size, 0xffffff) });
      t.anchor.set(1, 0);
      const bg = new Graphics().roundRect(-t.width - 6, -1, t.width + 8, t.height + 2, 4).fill({ color, alpha: 0.9 });
      const c = new Container();
      c.addChild(bg, t);
      t.x = 0;
      c.position.set(this.cw / 2 - 2, y);
      y += t.height + 3;
      this.badges.addChild(c);
    };
    if (mats) badge(`◈${mats}`, 0x6b4a10);
    if (counters) badge(`●${counters}`, 0x1d4f7a);
  }

  /** Surbrillance : carte jouable (vert), à choisir (jaune), choisie (bleu). */
  setState(state: CardNode["state"], mine: boolean) {
    if (state === this.state && !mine) return;
    this.state = state;
    this.outline.clear();
    const color = state === "actionable" ? COLORS.good : state === "selectable" ? COLORS.warn : state === "selected" ? COLORS.accent : 0;
    if (color) {
      this.outline.roundRect(-this.cw / 2 - 1.5, -this.ch / 2 - 1.5, this.cw + 3, this.ch + 3, this.cw * 0.06).stroke({ width: 2.5, color });
      this.glow.tint = color;
    } else if (mine && this.faceDown && this.code) {
      // Nos cartes posées : liseré bleu discret (on sait ce que c'est).
      this.outline.roundRect(-this.cw / 2, -this.ch / 2, this.cw, this.ch, this.cw * 0.05).stroke({ width: 1, color: COLORS.accent, alpha: 0.55 });
    }
    this.glow.alpha = color ? this.glow.alpha : 0;
  }

  override destroy() {
    this.destroyed_ = true;
    super.destroy({ children: true });
  }
}

/** Étiquette d'une pile (« Cimetière 3 ») sur un fond sombre. */
class PileLabel extends Container {
  private bg = new Graphics();
  private txt: Text;
  private value = "";
  constructor(size: number) {
    super();
    this.txt = new Text({ text: "", style: { fontFamily: "system-ui, sans-serif", fontSize: size, fill: 0xdfe7ee, fontWeight: "700" } });
    this.txt.anchor.set(0.5, 1);
    this.addChild(this.bg, this.txt);
  }
  set(text: string) {
    if (text === this.value) return;
    this.value = text;
    this.txt.text = text;
    const w = this.txt.width + 10, h = this.txt.height + 2;
    this.bg.clear().roundRect(-w / 2, -h, w, h, 4).fill({ color: 0x000000, alpha: 0.65 });
  }
}

// ---------------------------------------------------------------------------------------------
// Mise en page

const MAT_PAD = 0.1;
const GAP = 0.06;
const OPP_HAND = 0.62;

export function computeLayout(width: number, height: number, board: BoardState, coarse: boolean, phaseH: number): Layout {
  const me = board.me;
  const opp = (1 - me) as 0 | 1;
  const k = coarse ? 1.3 : 1.08;
  const margin = 8;
  // Hauteur : main adverse réduite, 5 rangées de cases, barre des phases, votre main (soulevée au survol).
  const rowsH = 5 * 1.03 + 4 * GAP + 2 * MAT_PAD;
  const chByH = (height - 2 * margin - phaseH - 3 * 6) / (OPP_HAND * 0.8 + rowsH + k * 1.06);
  // Largeur : 8 colonnes, de quoi laisser les points de vie (à gauche) hors du tapis.
  const side = width > 900 ? Math.min(170, width * 0.11) : 0;
  const chByW = (width - 2 * side - 2 * margin) / (8 * 1.03 + 7 * GAP + 2 * MAT_PAD);
  const ch = Math.max(48, Math.min(chByH, chByW, 230));
  const cw = ch / 1.46;
  const cell = ch * 1.03;
  const gap = ch * GAP;
  const pad = ch * MAT_PAD;
  const matW = 8 * cell + 7 * gap + 2 * pad;
  const matH = 5 * cell + 4 * gap + 2 * pad;
  const oppHandH = ch * OPP_HAND * 0.8;
  const handH = ch * k * 1.06;
  const total = oppHandH + 6 + matH + 6 + phaseH + 6 + handH;
  let y = Math.max(margin, (height - total) / 2);
  const cx = width / 2;

  const hands: [Rect, Rect] = [{ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 0, h: 0 }];
  hands[opp] = { x: cx - matW / 2, y: y - ch * OPP_HAND * 0.2, w: matW, h: ch * OPP_HAND };
  y += oppHandH + 6;
  const mat: Rect = { x: cx - matW / 2, y, w: matW, h: matH };
  y += matH + 6;
  const phase: Rect = { x: mat.x, y, w: matW, h: phaseH };
  y += phaseH + 6;
  hands[me] = { x: cx - matW / 2, y, w: matW, h: ch * k };

  const colX = (i: number) => mat.x + pad + i * (cell + gap);
  const rowY = (i: number) => mat.y + pad + i * (cell + gap);
  const cellAt = (col: number, row: number): Rect => ({ x: colX(col), y: rowY(row), w: cell, h: cell });
  const zones = new Map<string, Rect>();
  const piles = new Map<string, Rect>();
  const M = OcgLocation.MZONE, S = OcgLocation.SZONE;
  // Vous : rangée 3 = [Terrain, M0..M4, Cimetière, Bannies] ; rangée 4 = [Extra, S0..S4, Deck, —].
  zones.set(slotKey(me, S, 5), cellAt(0, 3));
  for (let s = 0; s < 5; s++) { zones.set(slotKey(me, M, s), cellAt(1 + s, 3)); zones.set(slotKey(me, S, s), cellAt(1 + s, 4)); }
  piles.set(pileKey(me, OcgLocation.GRAVE), cellAt(6, 3));
  piles.set(pileKey(me, OcgLocation.REMOVED), cellAt(7, 3));
  piles.set(pileKey(me, OcgLocation.EXTRA), cellAt(0, 4));
  piles.set(pileKey(me, OcgLocation.DECK), cellAt(6, 4));
  // Adversaire, en miroir : rangée 0 = [—, Deck, S4..S0, Extra] ; rangée 1 = [Bannies, Cimetière, M4..M0, Terrain].
  zones.set(slotKey(opp, S, 5), cellAt(7, 1));
  for (let s = 0; s < 5; s++) { zones.set(slotKey(opp, M, s), cellAt(5 - s, 1)); zones.set(slotKey(opp, S, s), cellAt(5 - s, 0)); }
  piles.set(pileKey(opp, OcgLocation.GRAVE), cellAt(1, 1));
  piles.set(pileKey(opp, OcgLocation.REMOVED), cellAt(0, 1));
  piles.set(pileKey(opp, OcgLocation.EXTRA), cellAt(7, 0));
  piles.set(pileKey(opp, OcgLocation.DECK), cellAt(1, 0));
  // Zones Monstre Extra (rangée 2, au-dessus de M1 et M3) : la gauche de l'un est la droite de l'autre.
  const left = cellAt(2, 2), right = cellAt(4, 2);
  zones.set(slotKey(me, M, 5), left);
  zones.set(slotKey(opp, M, 6), left);
  zones.set(slotKey(me, M, 6), right);
  zones.set(slotKey(opp, M, 5), right);
  const emz: [string, string] = [
    board.players[opp].mzone[6] ? slotKey(opp, M, 6) : slotKey(me, M, 5),
    board.players[opp].mzone[5] ? slotKey(opp, M, 5) : slotKey(me, M, 6),
  ];

  // Mains en éventail : cartes superposées, inclinées et posées sur un arc ; resserrées si elles ne tiennent pas.
  const hand = new Map<string, Rect>();
  const handRot = new Map<string, number>();
  for (const p of [me, opp] as const) {
    const n = board.players[p].hand.length;
    const scale = p === me ? k : OPP_HAND;
    const w = cw * scale, h = ch * scale;
    const area = hands[p];
    const step = n > 1 ? Math.min(w * (p === me ? 0.78 : 0.7), (Math.min(width - 2 * side, area.w * 1.1) - w) / (n - 1)) : 0;
    const x0 = cx - (step * (n - 1) + w) / 2;
    const tilt = Math.min(0.07, 0.36 / Math.max(n, 1));
    for (let i = 0; i < n; i++) {
      const off = i - (n - 1) / 2;
      const key = slotKey(p, OcgLocation.HAND, i);
      const drop = off * off * h * (p === me ? 0.016 : -0.02);
      hand.set(key, { x: x0 + i * step, y: area.y + (area.h - h) / 2 + drop, w, h });
      handRot.set(key, (p === me ? 1 : -1) * off * tilt);
    }
  }
  const halves: [Rect, Rect] = [{ ...mat }, { ...mat }];
  halves[opp] = { x: mat.x, y: mat.y, w: matW, h: matH / 2 };
  halves[me] = { x: mat.x, y: mat.y + matH / 2, w: matW, h: matH / 2 };
  return { width, height, cw, ch, cell, mat, halves, zones, emz, piles, hand, handRot, hands, phase };
}

function layoutSignature(l: Layout): string {
  return `${l.width}x${l.height}|${l.emz.join()}|${[...l.hand].map(([k, r]) => `${k}@${r.x.toFixed(1)},${r.w.toFixed(1)}`).join(";")}`;
}

/** Carte (vue par l'humain) d'une case du plateau. */
function zoneCard(side: SideState, location: number, sequence: number): SeenCard | null {
  return (location === OcgLocation.MZONE ? side.mzone : side.szone)[sequence] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Scène

export class BoardScene {
  readonly app = new Application();
  ready = false;
  readonly root = new Container();
  /** Tout ce qui tremble avec le plateau. */
  readonly world = new Container();
  readonly matLayer = new Container();
  readonly backdrop = new Container();
  /** Braises qui montent doucement (ambiance). */
  readonly ambient = new Container();
  private embers: { s: Sprite; v: number; p: number }[] = [];
  readonly zoneLayer = new Container();
  readonly highlight = new Container();
  readonly cardLayer = new Container();
  /** Copies des cartes qui ont déjà quitté le terrain (animations). */
  readonly standLayer = new Container();
  readonly fxLayer = new Container();
  readonly topLayer = new Container();
  layout: Layout | null = null;
  props: SceneProps | null = null;
  readonly nodes = new Map<string, CardNode>();
  private pileLabels = new Map<string, PileLabel>();
  private freeGfx = new Graphics();
  private chosenGfx = new Graphics();
  private backdropCode = 0;
  private hover: string | null = null;
  private size = { w: 0, h: 0, phaseH: 0 };
  private time = 0;
  private shakeAmp = 0;
  private listeners = new Set<(dt: number) => void>();
  onLayout: ((l: Layout) => void) | null = null;

  constructor() {
    this.world.addChild(this.matLayer, this.backdrop, this.ambient, this.zoneLayer, this.highlight, this.cardLayer, this.standLayer, this.fxLayer);
    this.root.addChild(this.world, this.topLayer);
    this.highlight.addChild(this.freeGfx, this.chosenGfx);
    this.cardLayer.sortableChildren = true;
  }

  async init(host: HTMLElement) {
    await this.app.init({
      backgroundAlpha: 0, antialias: true, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2),
      width: Math.max(1, this.size.w), height: Math.max(1, this.size.h), preference: "webgl",
    });
    this.app.canvas.classList.add("pxboard__canvas");
    host.prepend(this.app.canvas);
    this.app.stage.addChild(this.root);
    this.app.ticker.add((tk) => this.tick(tk.deltaMS));
    this.ready = true;
  }

  destroy() {
    this.listeners.clear();
    if (this.ready) this.app.destroy(true, { children: true });
    else this.root.destroy({ children: true });
  }

  /** Fonction appelée à chaque image (animations) ; rend de quoi l'arrêter. */
  onFrame(fn: (dt: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  shake(amount: number) { this.shakeAmp = Math.max(this.shakeAmp, amount); }

  resize(w: number, h: number, phaseH: number) {
    if (w === this.size.w && h === this.size.h && phaseH === this.size.phaseH) return;
    this.size = { w, h, phaseH };
    if (this.ready) this.app.renderer.resize(w, h);
    if (this.props) this.rebuild();
  }

  setHover(key: string | null) { this.hover = key; }

  update(props: SceneProps) {
    const prev = this.props;
    this.props = props;
    if (!this.layout || !prev || prev.coarse !== props.coarse || prev.board.me !== props.board.me) return this.rebuild();
    // Mains et Zones Monstre Extra suivent l'état ; le tapis et les zones ne changent qu'avec la taille.
    const next = computeLayout(this.size.w, this.size.h, props.board, props.coarse, this.size.phaseH);
    // Pas de nouvelle mise en page si rien n'a bougé (PixiBoard se redessinerait sans fin).
    if (layoutSignature(next) !== layoutSignature(this.layout)) {
      this.layout = next;
      this.onLayout?.(next);
    }
    this.sync();
  }

  /** Tout redessiner (taille changée). */
  private rebuild() {
    const props = this.props;
    if (!props || this.size.w < 10 || this.size.h < 10) return;
    for (const n of this.nodes.values()) n.destroy();
    this.nodes.clear();
    this.layout = computeLayout(this.size.w, this.size.h, props.board, props.coarse, this.size.phaseH);
    this.drawMat();
    this.drawZones();
    this.makeEmbers();
    this.backdropCode = -1;
    this.onLayout?.(this.layout);
    this.sync();
  }

  private makeEmbers() {
    const { w, h } = this.size;
    for (const c of this.ambient.removeChildren()) c.destroy();
    this.embers = [];
    const n = Math.round(Math.min(45, (w * h) / 26000));
    for (let i = 0; i < n; i++) {
      const s = new Sprite(GLOW);
      s.anchor.set(0.5);
      s.blendMode = "add";
      s.tint = i % 3 ? 0xff9a45 : 0x4fb3ff;
      s.position.set(Math.random() * w, Math.random() * h);
      s.scale.set(0.04 + Math.random() * 0.07);
      s.alpha = 0.12 + Math.random() * 0.3;
      this.ambient.addChild(s);
      this.embers.push({ s, v: 0.15 + Math.random() * 0.4, p: Math.random() * 6 });
    }
  }

  private drawMat() {
    const l = this.layout!;
    for (const c of this.matLayer.removeChildren()) c.destroy({ children: true, texture: true });
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = l.mat;
    const tex = canvasTexture(w * res, h * res, (g, W, H) => {
      const r = 14 * res;
      g.beginPath();
      g.roundRect(0, 0, W, H, r);
      g.clip();
      const lin = g.createLinearGradient(0, 0, 0, H);
      lin.addColorStop(0, "#24171a");
      lin.addColorStop(0.46, "#152a22");
      lin.addColorStop(0.54, "#152a22");
      lin.addColorStop(1, "#142233");
      g.fillStyle = lin;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = "rgba(255,255,255,.022)";
      g.lineWidth = 2 * res;
      const step = 22 * res;
      for (let x = -H; x < W + H; x += step) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H * 0.577, H); g.stroke();
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x - H * 0.577, H); g.stroke();
      }
      const v = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      v.addColorStop(0, "rgba(0,0,0,0)");
      v.addColorStop(1, "rgba(0,0,0,.45)");
      g.fillStyle = v;
      g.fillRect(0, 0, W, H);
      // Ligne de séparation dorée au milieu.
      const mid = g.createLinearGradient(W * 0.04, 0, W * 0.96, 0);
      mid.addColorStop(0, "rgba(255,210,94,0)");
      mid.addColorStop(0.5, "rgba(255,210,94,.35)");
      mid.addColorStop(1, "rgba(255,210,94,0)");
      g.fillStyle = mid;
      g.fillRect(W * 0.04, H / 2 - res / 2, W * 0.92, res);
    });
    const shadow = new Graphics().roundRect(l.mat.x, l.mat.y + 10, w, h, 14).fill({ color: 0x000000, alpha: 0.4 });
    const mat = new Sprite(tex);
    mat.position.set(l.mat.x, l.mat.y);
    mat.width = w;
    mat.height = h;
    const border = new Graphics().roundRect(l.mat.x, l.mat.y, w, h, 14).stroke({ width: 1, color: 0x2c4a3d });
    this.matLayer.addChild(shadow, mat, border);
  }

  private drawZones() {
    const l = this.layout!;
    const me = this.props!.board.me;
    for (const c of this.zoneLayer.removeChildren()) c.destroy({ children: true });
    for (const t of this.pileLabels.values()) t.destroy({ children: true });
    this.pileLabels.clear();
    const g = new Graphics();
    const seen = new Set<string>();
    const cell = (r: Rect, color: number, dashed: boolean) => {
      const id = `${r.x},${r.y}`;
      if (seen.has(id)) return;
      seen.add(id);
      g.roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 8).fill({ color: 0x000000, alpha: 0.16 })
        .stroke({ width: 1, color, alpha: dashed ? 0.3 : 0.22 });
    };
    for (const [key, r] of l.zones) {
      const [c, loc, seq] = key.split(":").map(Number) as [number, number, number];
      cell(r, c === me ? 0x6eaae6 : 0xe6826e, loc === OcgLocation.SZONE && seq === 5);
    }
    for (const [key, r] of l.piles) {
      cell(r, Number(key.split("-")[0]) === me ? 0x6eaae6 : 0xe6826e, false);
      const t = new PileLabel(Math.max(10, Math.round(l.ch * 0.11)));
      t.position.set(r.x + r.w / 2, r.y + r.h - 3);
      this.pileLabels.set(key, t);
    }
    this.zoneLayer.addChild(g);
    // Étiquettes au-dessus des cartes des piles.
    for (const t of this.pileLabels.values()) this.topLayer.addChild(t);
  }

  /** Met les cartes à jour (créées, changées, retirées) et leurs surbrillances. */
  private sync() {
    const props = this.props!, l = this.layout!;
    const { board, cards } = props;
    const me = board.me;
    const want = new Map<string, { card: SeenCard; rect: Rect; defense: boolean; scale: number; z: number; hand?: boolean; rotation?: number }>();
    for (const p of [0, 1] as const) {
      const side = board.players[p];
      for (const [loc, max] of [[OcgLocation.MZONE, 7], [OcgLocation.SZONE, 6]] as const) {
        for (let s = 0; s < max; s++) {
          const card = zoneCard(side, loc, s);
          const key = slotKey(p, loc, s);
          const rect = l.zones.get(key);
          if (!card || !rect) continue;
          // Zones Monstre Extra : seule la carte de la case affichée.
          if (loc === OcgLocation.MZONE && s >= 5 && !l.emz.includes(key)) continue;
          // Les Magies/Pièges posées restent verticales.
          const defense = loc === OcgLocation.MZONE && (card.position & OcgPosition.DEFENSE) !== 0;
          want.set(key, { card, rect, defense, scale: 1, z: 10 });
        }
      }
      side.hand.forEach((card, i) => {
        const key = slotKey(p, OcgLocation.HAND, i);
        const rect = l.hand.get(key)!;
        want.set(key, { card: { ...card, position: OcgPosition.FACEUP_ATTACK }, rect, defense: false, scale: p === me ? rect.w / l.cw : OPP_HAND, z: 100 + i, hand: true, rotation: l.handRot.get(key) ?? 0 });
      });
      // Piles : la carte du dessus (deck et Extra : de dos).
      for (const loc of PILES) {
        const key = pileKey(p, loc);
        const rect = l.piles.get(key)!;
        const list = loc === OcgLocation.GRAVE ? side.grave : loc === OcgLocation.REMOVED ? side.banished : loc === OcgLocation.EXTRA ? side.extra : null;
        const count = list ? list.length : side.deck;
        const label = this.pileLabels.get(key);
        label?.set(`${PILE_LABEL[loc]} ${count}`);
        if (!count) continue;
        const top = loc === OcgLocation.GRAVE || loc === OcgLocation.REMOVED ? list!.at(-1)! : { code: 0, position: OcgPosition.FACEDOWN_ATTACK, attack: 0, defense: 0, level: 0 };
        want.set(`pile:${key}`, { card: { ...top, position: top.code ? OcgPosition.FACEUP_ATTACK : OcgPosition.FACEDOWN_ATTACK }, rect: { ...rect, y: rect.y - l.ch * 0.07 }, defense: false, scale: 0.8, z: 5 });
      }
    }
    for (const [key, n] of this.nodes) {
      if (!want.has(key)) { n.destroy(); this.nodes.delete(key); }
    }
    for (const [key, w] of want) {
      let n = this.nodes.get(key);
      const fresh = !n;
      if (!n) {
        n = new CardNode(l.cw, l.ch);
        this.nodes.set(key, n);
        this.cardLayer.addChild(n);
      }
      const faceDown = (w.card.position & OcgPosition.FACEDOWN) !== 0;
      n.show(w.card.code, faceDown, w.defense, cards, key.startsWith("pile:") ? undefined : w.card);
      const c = center(w.rect);
      n.target = { x: c.x, y: c.y, scale: w.scale, rotation: w.rotation ?? 0 };
      n.zIndex = w.z;
      if (fresh) { n.position.set(c.x, c.y); n.scale.set(w.scale); n.rotation = w.rotation ?? 0; }
      const owner = Number(key.replace("pile:", "").split(/[:-]/)[0]);
      const state = props.selectable.get(key) ?? (props.actionable.has(key) ? "actionable" : "");
      n.setState(state, owner === me);
    }
    // Zones libres (choix d'une zone) et choisies.
    this.freeGfx.clear();
    this.chosenGfx.clear();
    for (const [key, s] of props.places) {
      const r = l.zones.get(key);
      if (!r) continue;
      (s === "free" ? this.freeGfx : this.chosenGfx).roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 8)
        .fill({ color: s === "free" ? COLORS.warn : COLORS.accent, alpha: s === "free" ? 0.1 : 0.2 })
        .stroke({ width: 2, color: s === "free" ? COLORS.warn : COLORS.accent });
    }
    this.syncBackdrop();
  }

  /** Magie de Terrain face recto : son illustration en fond du tapis (la plus récente l'emporte). */
  private fieldCodes: number[] = [];
  private syncBackdrop() {
    const { board } = this.props!;
    const codes = board.players.map((p) => {
      const c = p.szone[5];
      return c && c.code && (c.position & OcgPosition.FACEUP) ? c.code : 0;
    }).filter((c) => c);
    const arrived = codes.filter((c) => !this.fieldCodes.includes(c));
    let code = this.backdropCode;
    if (arrived.length) code = arrived.at(-1)!;
    else if (!codes.includes(code)) code = codes[0] ?? 0;
    this.fieldCodes = codes;
    if (code === this.backdropCode) return;
    this.backdropCode = code;
    const old = [...this.backdrop.children];
    for (const o of old) this.tween(o, { alpha: 0 }, 500).then(() => o.destroy());
    if (!code || !loadPicturesSetting()) return;
    const l = this.layout!;
    Assets.load<Texture>({ src: pictureUrl(code, "cropped"), parser: "texture" }).then((tex) => {
      if (this.backdropCode !== code || !this.layout) return;
      const s = new Sprite(tex);
      const m = this.layout.mat;
      const scale = Math.max(m.w / tex.width, m.h / tex.height);
      s.anchor.set(0.5, 0.35);
      s.position.set(m.x + m.w / 2, m.y + m.h * 0.35);
      s.scale.set(scale * 1.12);
      s.alpha = 0;
      s.tint = 0x8c8c8c;
      const mask = new Graphics().roundRect(m.x, m.y, m.w, m.h, 14).fill(0xffffff);
      const c = new Container();
      c.addChild(s, mask);
      s.mask = mask;
      this.backdrop.addChild(c);
      void this.tween(s, { alpha: 0.5, scale: scale * 1.0 }, 1400);
    }).catch(() => { void l; });
  }

  // --- Animations -----------------------------------------------------------------------------

  private tweens = new Set<{ obj: Record<string, unknown>; from: Record<string, number>; to: Record<string, number>; ms: number; t: number; ease: (t: number) => number; done: () => void }>();

  /** Fait glisser des propriétés numériques (x, y, alpha, rotation, scale…) ; se résout à la fin. */
  tween(obj: object, to: Record<string, number>, ms: number, ease: (t: number) => number = EASE.out): Promise<void> {
    const o = obj as Record<string, unknown>;
    return new Promise((done) => {
      const from: Record<string, number> = {};
      for (const k in to) from[k] = k === "scale" || k === "scaleX" ? (o.scale as { x: number }).x : (o[k] as number);
      if (ms <= 0) { apply(o, to); done(); return; }
      this.tweens.add({ obj: o, from, to, ms, t: 0, ease, done });
    });
  }

  private tick(dt: number) {
    this.time += dt / 1000;
    for (const tw of this.tweens) {
      if ((tw.obj as { destroyed?: boolean }).destroyed) { this.tweens.delete(tw); tw.done(); continue; }
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.ms), e = tw.ease(k);
      const now: Record<string, number> = {};
      for (const key in tw.to) now[key] = tw.from[key]! + (tw.to[key]! - tw.from[key]!) * e;
      apply(tw.obj, now);
      if (k >= 1) { this.tweens.delete(tw); tw.done(); }
    }
    for (const fn of this.listeners) fn(dt);
    // Cartes : glissent vers leur place ; la carte survolée de la main se soulève.
    const f = 1 - Math.exp(-dt / 70);
    const pulse = 0.55 + 0.35 * Math.sin(this.time * 4.2);
    const l = this.layout;
    for (const [key, n] of this.nodes) {
      n.visible = n.hiddenBy === 0;
      let { x, y, scale, rotation } = n.target;
      if (l && (key === this.hover || key === this.props?.openMenu) && key.includes(`:${OcgLocation.HAND}:`) && n.target.scale > 0.9) {
        y -= l.ch * 0.22;
        scale *= 1.15;
        rotation = 0;
        n.zIndex = 500;
      } else if (n.zIndex === 500) n.zIndex = 100 + Number(key.split(":")[2]);
      n.x += (x - n.x) * f;
      n.y += (y - n.y) * f;
      n.rotation += (rotation - n.rotation) * f;
      const s = n.scale.x + (scale - n.scale.x) * f;
      n.scale.set(s);
      if (n.state) n.glow.alpha = n.state === "selected" ? 0.75 : pulse;
    }
    this.freeGfx.alpha = 0.55 + 0.45 * Math.sin(this.time * 5.2);
    const step = dt / 16.7;
    for (const e of this.embers) {
      e.s.y -= e.v * step;
      e.s.x += Math.sin(this.time + e.p) * 0.25 * step;
      if (e.s.y < -10) { e.s.y = this.size.h + 10; e.s.x = Math.random() * this.size.w; }
    }
    if (this.shakeAmp > 0.2) {
      this.world.position.set((Math.random() - 0.5) * this.shakeAmp, (Math.random() - 0.5) * this.shakeAmp);
      this.shakeAmp *= Math.exp(-dt / 70);
    } else if (this.world.x || this.world.y) {
      this.world.position.set(0, 0);
      this.shakeAmp = 0;
    }
  }

  /** Arrête les animations en cours (fin du duel, nouveau duel). */
  stopTweens() {
    for (const tw of this.tweens) tw.done();
    this.tweens.clear();
  }
}

function apply(o: Record<string, unknown>, v: Record<string, number>) {
  for (const k in v) {
    if (k === "scale") (o.scale as { set(x: number): void }).set(v[k]!);
    else if (k === "scaleX") (o.scale as { x: number }).x = v[k]!;
    else o[k] = v[k];
  }
}

export const EASE = {
  linear: (t: number) => t,
  out: (t: number) => 1 - (1 - t) ** 3,
  in: (t: number) => t * t * t,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
};

/** Scène affichée (une seule à la fois) : utilisée par les animations. */
let current: BoardScene | null = null;
export const currentScene = () => current;
export const setCurrentScene = (s: BoardScene | null) => { current = s; };
