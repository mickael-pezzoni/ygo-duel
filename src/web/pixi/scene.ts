/**
 * Plateau dessiné par PixiJS (WebGL) : tapis, zones, cartes, mains, piles, surbrillances.
 * La scène suit l'état du duel (update) ; les animations (fx.ts) passent par ses emplacements et ses cartes.
 * L'interaction (clics, survol, appui long, menus) reste en HTML : des cases transparentes posées
 * par PixiBoard aux mêmes endroits (voir layout).
 */
import { Application, Assets, Container, Graphics, Mesh, MeshGeometry, RenderTexture, Sprite, TilingSprite, Text, Texture, type TextStyleOptions } from "pixi.js";
import { OcgLocation, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { BoardState, CardMeta, SeenCard, SideState } from "../protocol.ts";
import { loadPicturesSetting, missingPictures, pictureUrl } from "../ui/pictures.ts";
import { cardKind, isMonster, type CardIndex, type CardKind } from "../ui/text.ts";
import { counterColor } from "../ui/counters.ts";
import { livingMat, THEME_VEC3, type LivingMat } from "./matShader.ts";
import { onQuality, quality } from "./quality.ts";
import { averageColor, matTheme, onMatTheme, themeFromColor, type MatTheme } from "./themes.ts";

export interface Rect { x: number; y: number; w: number; h: number }
export const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Clé d'un emplacement : même forme que refKey (interaction.ts). */
export const slotKey = (controller: number, location: number, sequence: number) => `${controller}:${location}:${sequence}`;
export const pileKey = (controller: number, location: number) => `${controller}-${location}`;

export interface Layout {
  /**
   * Hauteur au-dessus du tapis (piles) : pour un point de l'écran, décalage horizontal à l'écran d'un point surélevé,
   * par pixel de montée verticale. Un objet en relief « monte » en s'écartant du centre de la vue.
   */
  rise(x: number, y: number): number;
  width: number;
  height: number;
  cw: number;
  ch: number;
  /** Côté d'une case (une carte en défense y tient). */
  cell: number;
  gap: number;
  pad: number;
  /** Tapis : boîte englobante à l'écran, et à plat (avant la perspective). */
  mat: Rect;
  flatMat: Rect;
  /** Perspective : point du tapis à plat → écran. */
  project(u: number, v: number): Proj;
  /** Échelle et écrasement au centre de chaque zone / pile (rectangles à l'écran). */
  depth: Map<Rect, Proj>;
  /** Écrasement vertical des formes couchées sur la table. */
  cos: number;
  /** Moitiés du tapis (indice = joueur moteur). */
  halves: [Rect, Rect];
  /** Zones Monstre / Magie-Piège (clé slotKey) ; les Zones Monstre Extra apparaissent pour les deux joueurs. */
  zones: Map<string, Rect>;
  flatZones: Map<string, Rect>;
  /** Case affichée pour chaque Zone Monstre Extra (gauche, droite) : la clé qu'elle montre. */
  emz: [string, string];
  /** Piles (clé pileKey) : deck, Extra, cimetière, bannies. */
  piles: Map<string, Rect>;
  flatPiles: Map<string, Rect>;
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
  /** Tutoriel : cartes mises en lumière (le reste du plateau est assombri). */
  spotlight?: ReadonlySet<string>;
}

const KIND_COLORS: Record<CardKind, number> = {
  normal: 0xc9a65a, effect: 0xc8702e, fusion: 0x8a4fb5, ritual: 0x4a76c4, synchro: 0xdedede, xyz: 0x2b2b2b,
  link: 0x1e5aa8, token: 0x9a9a9a, spell: 0x1d8c7e, trap: 0xb03a77,
};
export const COLORS = { good: 0x44d17a, warn: 0xffc54d, accent: 0x4fb3ff, opp: 0xff6050, gold: 0xffd25e };
const PILES = [OcgLocation.DECK, OcgLocation.EXTRA, OcgLocation.GRAVE, OcgLocation.REMOVED];
/**
 * Carte du dessus des piles : un peu plus petite que la case et remontée juste assez pour laisser place à l'étiquette,
 * avec la même marge au-dessus de la carte qu'entre la carte et l'étiquette (la case fait 1,03 hauteur de carte).
 */
export const PILE_SCALE = 0.7;
export const PILE_LIFT = 0.06;
const PILE_LABEL: Record<number, string> = {
  [OcgLocation.DECK]: "Deck", [OcgLocation.EXTRA]: "Extra", [OcgLocation.GRAVE]: "Cimetière", [OcgLocation.REMOVED]: "Bannies",
};

type Glyph = "field" | "grave" | "banished" | "extra" | "emz" | "pendulum";
const PILE_GLYPH: Record<number, Glyph | undefined> = {
  [OcgLocation.GRAVE]: "grave", [OcgLocation.REMOVED]: "banished", [OcgLocation.EXTRA]: "extra",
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

/** Tache de lumière au centre d'une grande case transparente (répétée sans se voir : reflet sans découpage). */
const GLARE = canvasTexture(256, 256, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 4);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.35, "rgba(255,255,255,.45)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, w, w);
});

/** Reflet holographique : bandes arc-en-ciel en diagonale, translucides (glissé sur les cartes de l'Extra Deck). */
const HOLO = canvasTexture(256, 256, (g, w, h) => {
  const l = g.createLinearGradient(0, 0, w, h);
  const hues = [0, 50, 120, 190, 260, 320, 360];
  for (let rep = 0; rep < 2; rep++) {
    hues.forEach((hue, i) => {
      const o = (rep + i / (hues.length - 1)) / 2;
      l.addColorStop(Math.min(1, o), `hsla(${hue}, 100%, 65%, ${i % 2 ? 0.85 : 0.35})`);
    });
  }
  g.fillStyle = l;
  g.fillRect(0, 0, w, h);
  // Fines stries brillantes.
  g.globalCompositeOperation = "lighter";
  for (let i = -h; i < w; i += 14) {
    g.strokeStyle = "rgba(255,255,255,.18)";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
  }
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
  // Réglage « Images » coupé : cartes dessinées, même si l'image a déjà été chargée.
  if (!loadPicturesSetting()) return null;
  const hit = faces.get(code);
  if (hit !== undefined) return hit;
  if (missingPictures.has(code)) return null;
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
  // Relief : ombre nette juste en dessous, comme un chiffre en épaisseur.
  dropShadow: { color: 0x000000, alpha: 0.85, blur: 0, distance: Math.max(1, size / 9), angle: Math.PI / 2 },
});

/** Une carte affichée (sur le terrain, en main, sur une pile, ou en vol pendant une animation). */
export class CardNode extends Container {
  /** Écrasement vertical : carte couchée sur la table (perspective). */
  readonly tilt = new Container();
  /** Contenu tourné (défense) et retourné (animations). */
  readonly body = new Container();
  readonly glow = new Sprite(GLOW);
  readonly outline = new Graphics();
  readonly shadow = new Graphics();
  readonly face = new Sprite(Texture.EMPTY);
  readonly stats = new Container();
  readonly badges = new Container();
  /** Tranche d'une pile de cartes (épaisseur), sous la carte du dessus. */
  readonly stack = new Graphics();
  private stackKey = "";
  /** Inclinaison « 3D » quand on la survole (suit le pointeur), entre la mise à plat et le contenu. */
  readonly spin = new Container();
  /**
   * Reflets (lumière qui suit le pointeur, holographique pour l'Extra Deck) : motifs répétés à la taille exacte de
   * la carte, qu'on fait glisser (pas de découpage, coûteux et source de traînées blanches).
   */
  private glare: TilingSprite;
  private holo: TilingSprite | null = null;
  get hasHolo() { return !!this.holo; }
  look = { x: 0, y: 0 };
  /** ATK / DEF affichées (monstre face recto sur le terrain), sinon null. */
  power: { atk: number; def: number } | null = null;
  private seed = Math.random() * 10;
  code = 0;
  faceDown = false;
  defense = false;
  meta: CardMeta | undefined;
  state: "" | "actionable" | "selectable" | "selected" | "spot" = "";
  /** Position voulue (la carte y glisse) ; hover : soulevée. */
  target = { x: 0, y: 0, scale: 1, rotation: 0 };
  /** Animations qui la cachent (elle n'est pas encore « arrivée »). */
  hiddenBy = 0;
  /** Aspect imposé par une animation en cours (pas encore retournée, pas encore en défense…). */
  fxLook: { faceDown: boolean; defense: boolean } | null = null;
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
    this.glare = new TilingSprite({ texture: GLARE, width: cw * 0.96, height: ch * 0.97 });
    this.glare.anchor.set(0.5);
    this.glare.blendMode = "add";
    this.glare.tileScale.set((cw * 3.2) / 256);
    this.glare.visible = false;
    this.body.addChild(this.glow, this.shadow, this.face, this.glare, this.outline, this.stats, this.badges);
    this.spin.addChild(this.body);
    this.tilt.addChild(this.stack, this.spin);
    this.addChild(this.tilt);
  }

  /**
   * Épaisseur d'une pile : la carte du dessus est soulevée et la tranche (un trait par quelques cartes) se voit
   * dessous. faceUp : tranche claire (Cimetière, bannies), sinon brune (dos des cartes).
   */
  setStack(count: number, faceUp: boolean, p?: { k: number; fy: number; lean: number }, rise = 0) {
    const layers = count <= 1 ? 0 : Math.min(14, Math.ceil(count / 3));
    const { cw, ch } = this;
    const dy = ch * 0.016;
    const T = layers * dy;
    // Montée de la carte du dessus, dans le repère penché de la carte : vers le haut de l'écran et en s'écartant du
    // centre de la vue (rise), en compensant la pente des verticales du tapis (lean), qui fuient, elles, vers le fond.
    const shear = p ? (p.fy / p.k) * (rise + p.lean) : 0;
    const dx = T * shear;
    const key = `${layers}/${faceUp}/${dx.toFixed(1)}`;
    if (key === this.stackKey) return;
    this.stackKey = key;
    // Pile centrée sur sa zone : le pied et la carte du dessus de part et d'autre du centre.
    this.body.position.set(dx / 2, -T / 2);
    this.stack.position.set(-dx / 2, T / 2);
    const g = this.stack.clear();
    if (!layers) return;
    const r = cw * 0.05;
    const base = faceUp ? 0xb9b09a : 0x3b2716, line = faceUp ? 0x6f6858 : 0x8a5a2c, light = faceUp ? 0xe8e0cc : 0x6a4424;
    // Ombre portée de la pile sur la table.
    g.roundRect(-cw / 2 + 2, -ch / 2 + 5, cw, ch, r).fill({ color: 0x000000, alpha: 0.5 });
    // Les cartes empilées, du pied vers le haut : leurs bords dessinent la tranche sur les côtés visibles.
    for (let i = 0; i < layers; i++) {
      const f = i / layers;
      g.roundRect(-cw / 2 + dx * f, -ch / 2 - T * f, cw, ch, r).fill(base)
        // Pied de la pile plus sombre.
        .stroke(i === 0 ? { width: 1.2, color: 0x000000, alpha: 0.6 } : { width: Math.max(0.6, dy * 0.45), color: i % 2 ? line : light, alpha: 0.9 });
    }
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
    const kind = this.meta && !this.faceDown ? cardKind(this.meta.type) : null;
    const foil = kind === "fusion" || kind === "synchro" || kind === "xyz" || kind === "link" || kind === "ritual";
    if (foil && !this.holo) {
      this.holo = new TilingSprite({ texture: HOLO, width: this.cw * 0.96, height: this.ch * 0.97 });
      this.holo.anchor.set(0.5);
      this.holo.blendMode = "add";
      this.holo.alpha = 0.22;
      this.holo.tileScale.set((this.cw * 2.4) / 256);
      this.holo.visible = quality().shine;
      this.body.addChildAt(this.holo, this.body.getChildIndex(this.face) + 1);
    } else if (!foil && this.holo) {
      this.holo.destroy();
      this.holo = null;
    }
  }

  /**
   * Inclinaison vers le pointeur (x, y entre -1 et 1) : la carte pivote légèrement, la lumière glisse à sa surface
   * et le reflet holographique se déplace. time : pour faire onduler le reflet même sans pointeur.
   */
  setLook(x: number, y: number, time: number) {
    this.look.x = x;
    this.look.y = y;
    const sp = this.spin;
    sp.skew.y = x * 0.09;
    sp.skew.x = -y * 0.07;
    sp.scale.set(1 - 0.08 * Math.abs(x), 1 - 0.05 * Math.abs(y));
    const strength = Math.min(1, Math.hypot(x, y) * 1.4);
    const shine = quality().shine;
    this.glare.alpha = shine ? 0.45 * strength : 0;
    this.glare.visible = this.glare.alpha > 0.01;
    // La tache de lumière est au centre de son motif : on fait glisser le motif.
    const gt = (this.cw * 3.2) / 2;
    this.glare.tilePosition.set(this.glare.width / 2 - gt + x * this.cw * 0.45, this.glare.height / 2 - gt + y * this.ch * 0.45);
    if (this.holo) {
      this.holo.visible = shine;
      this.holo.tilePosition.set(
        (-x * 0.35 + Math.sin(time * 0.35 + this.seed) * 0.18) * this.cw,
        (-y * 0.35 + Math.cos(time * 0.27 + this.seed) * 0.18) * this.ch,
      );
      this.holo.alpha = 0.2 + 0.3 * strength;
    }
  }

  private refreshStats(seen?: SeenCard) {
    // ATK/DEF « ? » (Dieux Égyptiens…) : -2, que le moteur envoie en entier non signé (d'où les « | 0 »).
    const statText = (v: number) => (v < 0 ? "?" : String(v));
    const meta = this.meta;
    const show = !!meta && !this.faceDown && isMonster(meta.type) && !!seen;
    const atk = show ? (seen!.attack || seen!.defense || seen!.level ? seen!.attack : meta!.attack) | 0 : 0;
    const def = show ? (seen!.attack || seen!.defense || seen!.level ? seen!.defense : meta!.defense) | 0 : 0;
    const key = show ? `${atk}/${def}` : "";
    this.power = show ? { atk, def } : null;
    if (key === this.statKey) return;
    this.statKey = key;
    for (const c of this.stats.removeChildren()) c.destroy();
    if (!show) return;
    const size = Math.max(9, Math.round(this.cw * 0.135));
    const color = (v: number, base: number) => (v > base ? 0x6ee7a0 : v < base ? 0xff7a6a : 0xffffff);
    const a = new Text({ text: statText(atk), style: statStyle(size, color(atk, meta!.attack | 0)) });
    const s = new Text({ text: "/", style: statStyle(size * 0.8, 0xb8c2cc) });
    const d = new Text({ text: statText(def), style: statStyle(size, color(def, meta!.defense | 0)) });
    const w = a.width + s.width + d.width + 4;
    const bar = new Graphics().roundRect(-w / 2 - 3, -size * 0.62, w + 6, size * 1.25, 3).fill({ color: 0x000000, alpha: 0.72 });
    a.anchor.set(0, 0.5); s.anchor.set(0, 0.5); d.anchor.set(0, 0.5);
    a.x = -w / 2; s.x = a.x + a.width + 2; d.x = s.x + s.width + 2;
    this.stats.addChild(bar, a, s, d);
    this.stats.y = this.ch / 2 - size * 0.75;
  }

  private refreshBadges(seen?: SeenCard) {
    const mats = seen?.materials?.length ?? 0;
    const counters = seen?.counters ?? [];
    const key = `${mats}/${counters.map((c) => `${c.type}:${c.count}`).join(",")}`;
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
    // Compteurs : pastille sombre et discrète, un point de la couleur du type puis le nombre.
    for (const c of counters) {
      const t = new Text({ text: String(c.count), style: statStyle(size, 0xffffff) });
      t.anchor.set(1, 0);
      const r = size * 0.26;
      const w = t.width + r * 2 + 9;
      const g = new Graphics()
        .roundRect(-w, -1, w + 2, t.height + 2, (t.height + 2) / 2).fill({ color: 0x000000, alpha: 0.7 })
        .roundRect(-w, -1, w + 2, t.height + 2, (t.height + 2) / 2).stroke({ width: 1, color: counterColor(c.type), alpha: 0.55 })
        .circle(-w + r + 4, t.height / 2, r).fill({ color: counterColor(c.type) });
      const box = new Container();
      box.addChild(g, t);
      box.position.set(this.cw / 2 - 3, y);
      y += t.height + 3;
      this.badges.addChild(box);
    }
  }

  /** Surbrillance : carte jouable (vert), à choisir (jaune), choisie (bleu). */
  setState(state: CardNode["state"], mine: boolean) {
    if (state === this.state && !mine) return;
    this.state = state;
    this.outline.clear();
    const color = state === "actionable" ? COLORS.good : state === "selectable" ? COLORS.warn : state === "selected" ? COLORS.accent
      : state === "spot" ? COLORS.gold : 0;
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
  constructor(private size: number) {
    super();
    // Texte fin et discret : clair, légèrement transparent, simple ombre douce pour rester lisible.
    this.txt = new Text({
      text: "",
      style: {
        fontFamily: "system-ui, sans-serif", fontSize: size, fill: 0xdde5ee, fontWeight: "500", letterSpacing: 0.4,
        dropShadow: { color: 0x000000, alpha: 0.6, blur: 2, distance: 0 },
      },
    });
    this.txt.alpha = 0.85;
    this.txt.anchor.set(0.5, 1);
    this.addChild(this.bg, this.txt);
  }
  set(text: string) {
    if (text === this.value) return;
    this.value = text;
    this.txt.text = text;
    const w = this.txt.width + 10, h = this.txt.height + 1;
    this.txt.y = 0;
    // Pastille légère et translucide, sans relief.
    this.bg.clear().roundRect(-w / 2, -h, w, h, h / 2).fill({ color: 0x0b1018, alpha: 0.45 });
  }
}

// ---------------------------------------------------------------------------------------------
// Mise en page

const MAT_PAD = 0.1;
const GAP = 0.06;
const OPP_HAND = 0.62;
/** Inclinaison du plateau (radians) : la table est vue de trois quarts. */
const TILT = 0.5;
/** Distance de la caméra, en hauteurs de tapis (plus petit : perspective plus marquée). */
const CAMERA = 2.4;

/** Point projeté : position, échelle (k), écrasement vertical (fy) et inclinaison des verticales (lean = dx/dy). */
export interface Proj { x: number; y: number; k: number; fy: number; lean: number }

/** Couche une carte sur la table : écrasée et penchée comme les bords de sa zone (fuyantes vers le fond). */
export function applyTilt(tilt: Container, p?: { k: number; fy: number; lean?: number }) {
  const sk = p ? Math.atan(p.lean ?? 0) : 0;
  tilt.skew.x = sk;
  tilt.scale.y = p ? p.fy / p.k / Math.cos(sk) : 1;
}

export function computeLayout(width: number, height: number, board: BoardState, coarse: boolean, phaseH: number): Layout {
  const me = board.me;
  const opp = (1 - me) as 0 | 1;
  let k = coarse ? 1.3 : 1.08;
  const margin = 8;
  const sin = Math.sin(TILT), cos = Math.cos(TILT);
  // Tout est proportionnel à la hauteur d'une carte : on mesure le plateau projeté pour une carte de 1 px.
  const matW1 = 8 * 1.03 + 7 * GAP + 2 * MAT_PAD;
  const matH1 = 5 * 1.03 + 4 * GAP + 2 * MAT_PAD;
  const D1 = matH1 * CAMERA, cy1 = matH1 / 2;
  const s1 = (v: number) => D1 / (D1 + (cy1 - v) * sin);
  const y1 = (v: number) => (v - cy1) * cos * s1(v);
  const projH1 = y1(matH1) - y1(0);
  const near1 = s1(matH1);
  // Hauteur : main adverse réduite, tapis projeté, barre des phases, votre main (soulevée au survol).
  const chByH = (height - 2 * margin - phaseH - 3 * 6) / (OPP_HAND * 0.75 + projH1 + k * 1.06);
  // Largeur : le bord proche du tapis (le plus large), en laissant les points de vie (à gauche) hors du tapis.
  const side = width > 900 ? Math.min(170, width * 0.11) : 0;
  const chByW = (width - 2 * side - 2 * margin) / (matW1 * near1);
  const ch = Math.max(48, Math.min(chByH, chByW, 230));
  // Écran en hauteur (portrait) : le plateau est limité par la largeur ; la place qui reste en hauteur agrandit la main.
  const spare = height - 2 * margin - phaseH - 3 * 6 - ch * (OPP_HAND * 0.75 + projH1 + k * 1.06);
  if (height > width && spare > 0) k = Math.min(k * 1.9, k + (spare * 0.75) / (ch * 1.06));
  const cw = ch / 1.46;
  const cell = ch * 1.03;
  const gap = ch * GAP;
  const pad = ch * MAT_PAD;
  const matW = 8 * cell + 7 * gap + 2 * pad;
  const matH = 5 * cell + 4 * gap + 2 * pad;
  const oppHandH = ch * OPP_HAND * 0.75;
  const handH = ch * k * 1.06;
  const total = oppHandH + 6 + projH1 * ch + 6 + phaseH + 6 + handH;
  let y = Math.max(margin, (height - total) / 2);
  const cx = width / 2;

  // Projection d'un point du tapis à plat (u, v en px depuis son coin haut gauche) vers l'écran.
  const D = matH * CAMERA, cy = matH / 2;
  const top = y + oppHandH + 6;
  const oy = top - y1(0) * ch; // ordonnée à l'écran de la ligne du milieu
  const project = (u: number, v: number): Proj => {
    const at = (vv: number) => D / (D + (cy - vv) * sin);
    const sc = at(v), s0 = at(v - 1), s1 = at(v + 1);
    const lean = ((u - matW / 2) * (s1 - s0)) / (((v + 1 - cy) * s1 - (v - 1 - cy) * s0) * cos);
    return { x: cx + (u - matW / 2) * sc, y: oy + (v - cy) * cos * sc, k: sc, fy: cos * sc, lean };
  };
  const depth = new Map<Rect, Proj>();
  /** Rectangle à plat → boîte englobante à l'écran (avec l'échelle de son centre). */
  const proj = (r: Rect): Rect => {
    const a = project(r.x, r.y), b = project(r.x + r.w, r.y), c = project(r.x + r.w, r.y + r.h), d = project(r.x, r.y + r.h);
    const x0 = Math.min(a.x, d.x), x1 = Math.max(b.x, c.x);
    const out = { x: x0, y: a.y, w: x1 - x0, h: c.y - a.y };
    depth.set(out, project(r.x + r.w / 2, r.y + r.h / 2));
    return out;
  };

  const hands: [Rect, Rect] = [{ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 0, h: 0 }];
  hands[opp] = { x: cx - matW / 2, y: y - ch * OPP_HAND * 0.25, w: matW * s1(0) / near1, h: ch * OPP_HAND };
  const flatMat: Rect = { x: 0, y: 0, w: matW, h: matH };
  const mat = proj(flatMat);
  y = mat.y + mat.h + 6;
  const phase: Rect = { x: mat.x, y, w: mat.w, h: phaseH };
  y += phaseH + 6;
  hands[me] = { x: mat.x, y, w: mat.w, h: ch * k };

  const cellAt = (col: number, row: number): Rect => ({ x: pad + col * (cell + gap), y: pad + row * (cell + gap), w: cell, h: cell });
  const flatZones = new Map<string, Rect>();
  const flatPiles = new Map<string, Rect>();
  const M = OcgLocation.MZONE, S = OcgLocation.SZONE;
  // Vous : rangée 3 = [Terrain, M0..M4, Cimetière, Bannies] ; rangée 4 = [Extra, S0..S4, Deck, —].
  flatZones.set(slotKey(me, S, 5), cellAt(0, 3));
  for (let i = 0; i < 5; i++) { flatZones.set(slotKey(me, M, i), cellAt(1 + i, 3)); flatZones.set(slotKey(me, S, i), cellAt(1 + i, 4)); }
  flatPiles.set(pileKey(me, OcgLocation.GRAVE), cellAt(6, 3));
  flatPiles.set(pileKey(me, OcgLocation.REMOVED), cellAt(7, 3));
  flatPiles.set(pileKey(me, OcgLocation.EXTRA), cellAt(0, 4));
  flatPiles.set(pileKey(me, OcgLocation.DECK), cellAt(6, 4));
  // Adversaire, en miroir (colonnes alignées sur les vôtres : votre M0 fait face à son M4) :
  // rangée 0 = [Deck, S4..S0, Extra, —] ; rangée 1 = [Cimetière, M4..M0, Terrain, Bannies].
  flatZones.set(slotKey(opp, S, 5), cellAt(6, 1));
  for (let i = 0; i < 5; i++) { flatZones.set(slotKey(opp, M, i), cellAt(5 - i, 1)); flatZones.set(slotKey(opp, S, i), cellAt(5 - i, 0)); }
  flatPiles.set(pileKey(opp, OcgLocation.GRAVE), cellAt(0, 1));
  flatPiles.set(pileKey(opp, OcgLocation.REMOVED), cellAt(7, 1));
  flatPiles.set(pileKey(opp, OcgLocation.EXTRA), cellAt(6, 0));
  flatPiles.set(pileKey(opp, OcgLocation.DECK), cellAt(0, 0));
  // Zones Monstre Extra (rangée 2, au-dessus de M1 et M3) : la gauche de l'un est la droite de l'autre.
  const left = cellAt(2, 2), right = cellAt(4, 2);
  flatZones.set(slotKey(me, M, 5), left);
  flatZones.set(slotKey(opp, M, 6), left);
  flatZones.set(slotKey(me, M, 6), right);
  flatZones.set(slotKey(opp, M, 5), right);
  const emz: [string, string] = [
    board.players[opp].mzone[6] ? slotKey(opp, M, 6) : slotKey(me, M, 5),
    board.players[opp].mzone[5] ? slotKey(opp, M, 5) : slotKey(me, M, 6),
  ];
  const projected = new Map<Rect, Rect>();
  const projOnce = (r: Rect) => { let o = projected.get(r); if (!o) { o = proj(r); projected.set(r, o); } return o; };
  const zones = new Map([...flatZones].map(([key, r]) => [key, projOnce(r)] as const));
  const piles = new Map([...flatPiles].map(([key, r]) => [key, projOnce(r)] as const));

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
  halves[opp] = proj({ x: 0, y: 0, w: matW, h: matH / 2 });
  halves[me] = proj({ x: 0, y: matH / 2, w: matW, h: matH / 2 });
  return {
    rise: (x: number, yy: number) => ((x - cx) * cos) / (sin * D - (yy - oy) * cos),
    width, height, cw, ch, cell, gap, pad, mat, flatMat, project, depth, cos, halves, zones, flatZones, emz, piles, flatPiles,
    hand, handRot, hands, phase,
  };
}

/** Contour d'un rectangle arrondi du tapis (à plat), projeté à l'écran : points d'un polygone. */
function projRoundRect(l: Layout, r: Rect, rad: number, inset = 0): number[] {
  const x0 = r.x + inset, y0 = r.y + inset, x1 = r.x + r.w - inset, y1 = r.y + r.h - inset;
  const pts: number[] = [];
  for (const [cx, cy, a0] of [[x1 - rad, y0 + rad, -90], [x1 - rad, y1 - rad, 0], [x0 + rad, y1 - rad, 90], [x0 + rad, y0 + rad, 180]] as const) {
    for (let i = 0; i <= 4; i++) {
      const a = ((a0 + i * 22.5) * Math.PI) / 180;
      const p = l.project(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      pts.push(p.x, p.y);
    }
  }
  return pts;
}

/** Grille de points couvrant le tapis, projetée (la texture suit la perspective). */
function gridGeometry(l: Layout, nx: number, ny: number, uv: (u: number, v: number) => [number, number] = (u, v) => [u, v]) {
  const { w, h } = l.flatMat;
  const positions = new Float32Array((nx + 1) * (ny + 1) * 2);
  const uvs = new Float32Array(positions.length);
  const indices = new Uint32Array(nx * ny * 6);
  let i = 0, j = 0;
  for (let y = 0; y <= ny; y++) {
    for (let x = 0; x <= nx; x++) {
      const p = l.project((x / nx) * w, (y / ny) * h);
      const [u, v] = uv(x / nx, y / ny);
      positions[i] = p.x; positions[i + 1] = p.y;
      uvs[i] = u; uvs[i + 1] = v;
      i += 2;
    }
  }
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const a = y * (nx + 1) + x, b = a + 1, c = a + nx + 1, d = c + 1;
      indices.set([a, b, d, a, d, c], j);
      j += 6;
    }
  }
  return { positions, uvs, indices };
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

/** Carte de la main tenue au pointeur (voir setDrag). */
export interface DragState {
  key: string;
  x: number;
  y: number;
  zones: readonly string[];
  over: string | null;
  /** Aperçu de la carte posée ; absent : telle qu'en main. */
  look?: { faceDown: boolean; defense: boolean } | null;
  /** Moitié de la zone visée qui décide (Attaque en haut, Défense en bas) ; null : toute la zone. */
  half?: "top" | "bottom" | null;
}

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
  private embers: { s: Sprite; v: number; p: number; a: number; twinkle: boolean }[] = [];
  readonly zoneLayer = new Container();
  readonly highlight = new Container();
  readonly cardLayer = new Container();
  /** Copies des cartes qui ont déjà quitté le terrain (animations). */
  readonly standLayer = new Container();
  readonly fxLayer = new Container();
  readonly topLayer = new Container();
  /** Voile sombre du tutoriel : sous les cartes mises en lumière, au-dessus du reste. */
  readonly spotDim = new Graphics().rect(-20000, -20000, 40000, 40000).fill({ color: 0x04060c, alpha: 0.62 });
  layout: Layout | null = null;
  props: SceneProps | null = null;
  readonly nodes = new Map<string, CardNode>();
  private pileLabels = new Map<string, PileLabel>();
  private freeGfx = new Graphics();
  private chosenGfx = new Graphics();
  /** Glisser-déposer : zones où la carte peut aller, et celle sous le pointeur. */
  private dropGfx = new Graphics();
  /** Les deux moitiés de la zone visée, dessinées par-dessus la carte tenue (on voit où passe la limite). */
  private dropHalves = new Graphics();
  private drag: DragState | null = null;
  private backdropCode = 0;
  private hover: string | null = null;
  private size = { w: 0, h: 0, phaseH: 0 };
  private time = 0;
  private mat: LivingMat | null = null;
  /** Thème choisi, et ambiance de la Magie de Terrain active (prioritaire). */
  private theme: MatTheme = matTheme();
  private fieldTheme: MatTheme | null = null;
  private offTheme: (() => void) | null = null;
  private lastTurn = 0;
  private shakeAmp = 0;
  private listeners = new Set<(dt: number) => void>();
  onLayout: ((l: Layout) => void) | null = null;

  constructor() {
    this.world.addChild(this.matLayer, this.backdrop, this.ambient, this.zoneLayer, this.highlight, this.dropHalves, this.cardLayer, this.standLayer, this.fxLayer);
    this.root.addChild(this.world, this.topLayer);
    this.highlight.addChild(this.freeGfx, this.chosenGfx, this.dropGfx);
    this.cardLayer.sortableChildren = true;
    this.spotDim.zIndex = 999;
    this.spotDim.visible = false;
    this.spotDim.eventMode = "none";
    this.cardLayer.addChild(this.spotDim);
    this.offTheme = onMatTheme((t) => { this.theme = t; this.makeEmbers(); });
    this.offQuality = onQuality(() => this.applyQuality());
  }
  private offQuality: (() => void) | null = null;
  private matRT: RenderTexture | null = null;
  private matEvery = 1;
  private matFrame = 0;
  private themeMoving = false;

  /** Qualité graphique : résolution du dessin, cadence, finesse du tapis, braises, reflets. */
  private applyQuality() {
    const q = quality();
    if (this.ready) {
      this.app.ticker.maxFPS = q.fps;
      this.app.renderer.resize(Math.max(1, this.size.w), Math.max(1, this.size.h), Math.min(window.devicePixelRatio || 1, q.resolution));
    }
    if (this.layout) { this.drawMat(); this.makeEmbers(); }
  }

  /** Ambiance affichée : celle de la Magie de Terrain active, sinon le thème choisi. */
  private ambience(): MatTheme { return this.fieldTheme ?? this.theme; }

  /** Couleurs du tapis : glissent vers celles de l'ambiance (instant : tout de suite). */
  private applyTheme(dt: number, instant = false) {
    const u = this.mat?.uniforms;
    if (!u) return;
    const t = this.ambience();
    const f = instant ? 1 : 1 - Math.exp(-dt / 500);
    let moving = false;
    for (const key of THEME_VEC3) {
      const want = t[({ uTop: "top", uMid: "mid", uBot: "bot", uMistOpp: "mistOpp", uMistMe: "mistMe", uVeinOpp: "veinOpp", uVeinMe: "veinMe", uCircle: "circle" } as const)[key]];
      const v = u[key];
      for (let i = 0; i < 3; i++) {
        const d = want[i]! - v[i]!;
        if (Math.abs(d) > 0.004) moving = true;
        v[i]! += d * f;
      }
    }
    this.themeMoving = moving;
    u.uMist += (t.mist - u.uMist) * f;
    u.uStyle = t.style;
  }

  async init(host: HTMLElement) {
    await this.app.init({
      backgroundAlpha: 0, antialias: quality().id === "haute", autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, quality().resolution),
      width: Math.max(1, this.size.w), height: Math.max(1, this.size.h), preference: "webgl",
    });
    this.app.canvas.classList.add("pxboard__canvas");
    host.prepend(this.app.canvas);
    this.app.stage.addChild(this.root);
    this.app.ticker.add((tk) => this.tick(tk.deltaMS));
    this.app.ticker.maxFPS = quality().fps;
    this.ready = true;
    // Tapis dessiné avant que le rendu soit prêt : le refaire selon la qualité (calcul à part si réduite).
    if (this.layout) this.drawMat();
  }

  destroy() {
    this.offTheme?.();
    this.offQuality?.();
    this.listeners.clear();
    if (this.mat && !this.mat.mesh.parent && !this.mat.mesh.destroyed) this.mat.mesh.destroy();
    this.matRT?.destroy(true);
    if (this.ready) this.app.destroy(true, { children: true });
    else this.root.destroy({ children: true });
  }

  /** Fonction appelée à chaque image (animations) ; rend de quoi l'arrêter. */
  onFrame(fn: (dt: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  shake(amount: number) { if (!quality().still) this.shakeAmp = Math.max(this.shakeAmp, amount); }

  resize(w: number, h: number, phaseH: number) {
    if (w === this.size.w && h === this.size.h && phaseH === this.size.phaseH) return;
    this.size = { w, h, phaseH };
    if (this.ready) this.app.renderer.resize(w, h, Math.min(window.devicePixelRatio || 1, quality().resolution));
    if (this.props) this.rebuild();
  }

  setHover(key: string | null) { this.hover = key; if (!key) this.pointer = null; }
  /** Position du pointeur sur la carte survolée (-1 à 1). */
  private pointer: { x: number; y: number } | null = null;
  setPointer(x: number, y: number) { this.pointer = { x, y }; }

  /**
   * Carte de la main tenue au pointeur (coordonnées du plateau) ; zones où la lâcher. null : relâchée.
   * Au-dessus d'une zone, elle se couche déjà comme elle sera posée.
   */
  setDrag(d: DragState | null) {
    const prev = this.drag;
    this.drag = d;
    const l = this.layout;
    if (!l) return;
    if (!d) {
      this.dropGfx.clear();
      this.dropHalves.clear();
      if (prev && this.props) this.sync();
      return;
    }
    if (!prev || prev.over !== d.over || prev.zones !== d.zones) {
      this.dropGfx.clear();
      for (const key of d.zones) {
        const r = l.flatZones.get(key);
        if (!r) continue;
        const on = key === d.over;
        this.dropGfx.poly(projRoundRect(l, r, 8, 1))
          .fill({ color: on ? COLORS.gold : COLORS.accent, alpha: on ? 0.22 : 0.16 })
          .stroke({ width: on ? 3 : 2, color: on ? COLORS.gold : COLORS.accent, alpha: 1 });
      }
      const n = this.nodes.get(d.key), r = d.over ? l.flatZones.get(d.over) : null;
      if (n) applyTilt(n.tilt, r ? l.project(r.x + r.w / 2, r.y + r.h / 2) : undefined);
    }
    if (!prev || prev.over !== d.over || prev.half !== d.half) {
      this.dropHalves.clear();
      const r = d.over ? l.flatZones.get(d.over) : null;
      if (r && d.half) {
        // Pas de second cadre (la zone est déjà détourée) : seule la moitié qui décide est teintée.
        const mid = r.y + r.h / 2;
        const on = d.half === "top" ? { x: r.x, y: r.y, w: r.w, h: r.h / 2 } : { x: r.x, y: mid, w: r.w, h: r.h / 2 };
        this.dropHalves.poly(projRoundRect(l, on, 6, 2)).fill({ color: COLORS.gold, alpha: 0.26 });
      }
    }
    // Aperçu : la carte telle qu'elle sera posée (face verso, en défense…).
    const look = d.look ?? { faceDown: false, defense: false };
    const was = prev?.key === d.key ? prev.look ?? { faceDown: false, defense: false } : { faceDown: false, defense: false };
    const n = this.nodes.get(d.key);
    if (n && this.props && (look.faceDown !== was.faceDown || look.defense !== was.defense)) {
      n.show(n.code, look.faceDown, look.defense, this.props.cards);
    }
  }

  update(props: SceneProps) {
    const prev = this.props;
    this.props = props;
    this.spotDim.visible = !!props.spotlight?.size;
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
    // Glisser en cours : zones et moitié visée redessinées à la nouvelle taille.
    if (this.drag) { const d = this.drag; this.drag = null; this.setDrag(d); }
  }

  private makeEmbers() {
    const { w, h } = this.size;
    for (const c of this.ambient.removeChildren()) c.destroy();
    this.embers = [];
    const e = this.ambience().embers;
    const n = Math.round(Math.min(70, ((w * h) / 26000) * e.amount) * quality().embers);
    for (let i = 0; i < n; i++) {
      const s = new Sprite(GLOW);
      s.anchor.set(0.5);
      s.blendMode = "add";
      s.tint = i % 3 ? e.colors[0] : e.colors[1];
      s.position.set(Math.random() * w, Math.random() * h);
      s.scale.set((e.twinkle ? 0.025 : 0.04) + Math.random() * (e.twinkle ? 0.05 : 0.07));
      s.alpha = 0.12 + Math.random() * 0.3;
      this.ambient.addChild(s);
      this.embers.push({ s, v: (0.15 + Math.random() * 0.4) * e.speed, p: Math.random() * 6, a: s.alpha, twinkle: e.twinkle });
    }
  }

  private drawMat() {
    const l = this.layout!;
    for (const c of this.matLayer.removeChildren()) c.destroy({ children: true });
    const { w, h } = l.flatMat;
    const period = l.cell + l.gap;
    const outline = projRoundRect(l, l.flatMat, 14);
    const shadow = new Graphics().poly(outline.map((v, i) => (i % 2 ? v + 12 : v))).fill({ color: 0x000000, alpha: 0.45 });
    if (this.mat && !this.mat.mesh.destroyed) this.mat.mesh.destroy();
    this.matRT?.destroy(true);
    this.matRT = null;
    this.mat = livingMat(gridGeometry(l, 24, 18), w, h, [l.pad, l.cell, l.gap], { x: l.pad + 3 * period + l.cell / 2, y: l.pad + 2 * period + l.cell / 2, r: l.cell * 1.55 });
    this.mat.uniforms.uTurn = this.turnSide();
    this.mat.uniforms.uDetail = quality().detail;
    this.applyTheme(0, true);
    // Tranche de la table (bord proche, en relief) et liseré.
    const a = l.project(0, h), b = l.project(w, h);
    const edge = new Graphics().poly([a.x, a.y, b.x, b.y, b.x, b.y + 7, a.x, a.y + 7]).fill(0x0d1a14);
    const border = new Graphics().poly(outline).stroke({ width: 1.5, color: 0x3a5f4f });
    // Qualité réduite : le tapis est calculé à part, en plus petit, puis affiché agrandi (le reste reste net).
    const q = quality().mat;
    let matView: Container = this.mat.mesh;
    if (q && this.ready) {
      this.matRT = RenderTexture.create({ width: Math.max(1, this.size.w), height: Math.max(1, this.size.h), resolution: q.resolution });
      this.matEvery = q.every;
      this.matFrame = 0;
      matView = new Sprite(this.matRT);
    }
    this.matLayer.addChild(shadow, edge, matView, border);
  }

  /** +1 : votre tour, -1 : celui de l'adversaire. */
  private turnSide(): number {
    const b = this.props?.board;
    return !b || b.turnPlayer === b.me ? 1 : -1;
  }

  private drawZones() {
    const l = this.layout!;
    const me = this.props!.board.me;
    for (const c of this.zoneLayer.removeChildren()) c.destroy({ children: true });
    for (const t of this.pileLabels.values()) t.destroy({ children: true });
    this.pileLabels.clear();
    const g = new Graphics();
    const seen = new Set<Rect>();
    const cell = (r: Rect, color: number, field: boolean) => {
      if (seen.has(r)) return;
      seen.add(r);
      g.poly(projRoundRect(l, r, 8, 1)).fill({ color: 0x000000, alpha: 0.18 }).stroke({ width: 1, color, alpha: field ? 0.32 : 0.24 });
    };
    /** Pictogramme en filigrane au centre d'une case vide (coordonnées en côtés de case, centre = 0,0). */
    const drawn = new Set<Rect>();
    const glyph = (r: Rect, kind: Glyph, color: number) => {
      if (drawn.has(r)) return;
      drawn.add(r);
      const cx = r.x + r.w / 2, cy = r.y + r.h * 0.44, u = r.w;
      const pt = (x: number, y: number) => { const p = l.project(cx + x * u, cy + y * u); return [p.x, p.y]; };
      const poly = (pts: [number, number][]) => pts.flatMap(([x, y]) => pt(x, y));
      const circle = (R: number, ox = 0, oy = 0) => poly(Array.from({ length: 32 }, (_, i) => {
        const a = (i / 32) * Math.PI * 2;
        return [ox + Math.cos(a) * R, oy + Math.sin(a) * R] as [number, number];
      }));
      const line = { width: 1.5, color, alpha: 0.3 }, fill = { color, alpha: 0.22 };
      switch (kind) {
        case "field": { // Rose des vents des Magies de Terrain.
          g.poly(circle(0.2)).stroke(line);
          g.poly(poly(Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2 - Math.PI / 2, k = i % 2 ? 0.056 : 0.27;
            return [Math.cos(a) * k, Math.sin(a) * k] as [number, number];
          }))).fill(fill);
          break;
        }
        case "grave": { // Pierre tombale avec une croix.
          const arch: [number, number][] = Array.from({ length: 13 }, (_, i) => {
            const a = Math.PI + (i / 12) * Math.PI;
            return [Math.cos(a) * 0.15, -0.06 + Math.sin(a) * 0.15];
          });
          g.poly(poly([...arch, [0.15, 0.2], [-0.15, 0.2]])).fill(fill).stroke(line);
          g.poly(poly([[-0.018, -0.14], [0.018, -0.14], [0.018, 0.1], [-0.018, 0.1]])).fill(fill);
          g.poly(poly([[-0.08, -0.06], [0.08, -0.06], [0.08, -0.025], [-0.08, -0.025]])).fill(fill);
          break;
        }
        case "banished": { // Cercle barré.
          g.poly(circle(0.2)).stroke({ ...line, width: 2.5 });
          const d = 0.2 * Math.SQRT1_2, w = 0.02;
          g.poly(poly([[-d - w, d - w], [-d + w, d + w], [d + w, -d + w], [d - w, -d - w]])).fill({ color, alpha: 0.3 });
          break;
        }
        case "extra": { // Trois cartes en éventail.
          const card = (o: number) => poly([[o - 0.1, -0.16 + Math.abs(o)], [o + 0.1, -0.16 + Math.abs(o)], [o + 0.1, 0.16 + Math.abs(o)], [o - 0.1, 0.16 + Math.abs(o)]]);
          g.poly(card(-0.07)).stroke(line);
          g.poly(card(0.07)).stroke(line);
          g.poly(card(0)).fill({ color: 0x0b0f16, alpha: 0.6 });
          g.poly(card(0)).fill(fill).stroke(line);
          break;
        }
        case "pendulum": { // Pendule : pivot, tige inclinée, masse et arc de balancier.
          const bx = 0.09, by = 0.1;
          g.poly(poly(Array.from({ length: 17 }, (_, i) => {
            const a = Math.PI / 2 + (i / 16 - 0.5) * 1.3;
            return [Math.cos(a) * 0.3, -0.16 + Math.sin(a) * 0.3] as [number, number];
          })), false).stroke(line);
          g.poly(poly([[-0.012, -0.16], [0.012, -0.16], [bx + 0.012, by], [bx - 0.012, by]])).fill({ color, alpha: 0.3 });
          g.poly(circle(0.025, 0, -0.16)).fill({ color, alpha: 0.3 });
          g.poly(circle(0.06, bx, by)).fill(fill).stroke(line);
          break;
        }
        case "emz": { // Losange (zone partagée entre les deux joueurs).
          g.poly(poly([[0, -0.22], [0.22, 0], [0, 0.22], [-0.22, 0]])).stroke(line);
          g.poly(poly([[0, -0.11], [0.11, 0], [0, 0.11], [-0.11, 0]])).fill(fill);
          break;
        }
      }
    };
    for (const [key, r] of l.flatZones) {
      const [c, loc, seq] = key.split(":").map(Number) as [number, number, number];
      const field = loc === OcgLocation.SZONE && seq === 5;
      cell(r, c === me ? 0x6eaae6 : 0xe6826e, field);
      if (loc === OcgLocation.MZONE && seq >= 5) glyph(r, "emz", 0xc8c0e8);
      // Zones Pendule (Master Rule 5) : Zones Magie/Piège des extrémités.
      if (loc === OcgLocation.SZONE && (seq === 0 || seq === 4)) glyph(r, "pendulum", c === me ? 0x9cc8f0 : 0xf0a898);
      if (!field) continue;
      glyph(r, "field", c === me ? 0x9cc8f0 : 0xf0a898);
      const p = l.project(r.x + r.w / 2, r.y + r.h - 3);
      const t = new PileLabel(Math.max(9, Math.round(l.ch * 0.095 * p.k)));
      t.position.set(p.x, p.y);
      t.set("Terrain");
      this.pileLabels.set(key, t);
    }
    for (const [key, r] of l.flatPiles) {
      const [c, loc] = key.split("-").map(Number) as [number, number];
      cell(r, c === me ? 0x6eaae6 : 0xe6826e, false);
      const kind = PILE_GLYPH[loc];
      if (kind) glyph(r, kind, c === me ? 0x9cc8f0 : 0xf0a898);
      const p = l.project(r.x + r.w / 2, r.y + r.h - 3);
      const t = new PileLabel(Math.max(9, Math.round(l.ch * 0.095 * p.k)));
      t.position.set(p.x, p.y);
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
    const want = new Map<string, { card: SeenCard; rect: Rect; defense: boolean; scale: number; z: number; hand?: boolean; rotation?: number; at?: Proj; count?: number }>();
    /** Carte couchée sur la table : position, échelle et écrasement selon la perspective. */
    const onTable = (r: Rect, dy = 0) => l.project(r.x + r.w / 2, r.y + r.h / 2 + dy);
    for (const p of [0, 1] as const) {
      const side = board.players[p];
      for (const [loc, max] of [[OcgLocation.MZONE, 7], [OcgLocation.SZONE, 6]] as const) {
        for (let s = 0; s < max; s++) {
          const card = zoneCard(side, loc, s);
          const key = slotKey(p, loc, s);
          const rect = l.flatZones.get(key);
          if (!card || !rect) continue;
          // Zones Monstre Extra : seule la carte de la case affichée.
          if (loc === OcgLocation.MZONE && s >= 5 && !l.emz.includes(key)) continue;
          // Les Magies/Pièges posées restent verticales.
          const defense = loc === OcgLocation.MZONE && (card.position & OcgPosition.DEFENSE) !== 0;
          want.set(key, { card, rect, defense, scale: 1, z: 10, at: onTable(rect) });
        }
      }
      // Étiquette « Terrain » : seulement sur la case vide, pour ne pas masquer la carte.
      const fieldLabel = this.pileLabels.get(slotKey(p, OcgLocation.SZONE, 5));
      if (fieldLabel) fieldLabel.visible = !zoneCard(side, OcgLocation.SZONE, 5);
      side.hand.forEach((card, i) => {
        const key = slotKey(p, OcgLocation.HAND, i);
        const rect = l.hand.get(key)!;
        want.set(key, { card: { ...card, position: OcgPosition.FACEUP_ATTACK }, rect, defense: false, scale: p === me ? rect.w / l.cw : OPP_HAND, z: 100 + i, hand: true, rotation: l.handRot.get(key) ?? 0 });
      });
      // Piles : la carte du dessus (deck et Extra : de dos).
      for (const loc of PILES) {
        const key = pileKey(p, loc);
        const rect = l.flatPiles.get(key)!;
        const list = loc === OcgLocation.GRAVE ? side.grave : loc === OcgLocation.REMOVED ? side.banished : loc === OcgLocation.EXTRA ? side.extra : null;
        const count = list ? list.length : side.deck;
        const label = this.pileLabels.get(key);
        label?.set(`${PILE_LABEL[loc]} ${count}`);
        if (!count) continue;
        const top = loc === OcgLocation.GRAVE || loc === OcgLocation.REMOVED ? list!.at(-1)! : { code: 0, position: OcgPosition.FACEDOWN_ATTACK, attack: 0, defense: 0, level: 0 };
        want.set(`pile:${key}`, { card: { ...top, position: top.code ? OcgPosition.FACEUP_ATTACK : OcgPosition.FACEDOWN_ATTACK }, rect, defense: false, scale: PILE_SCALE, z: 5, at: onTable(rect, -l.ch * PILE_LIFT), count });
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
      // Carte tenue au pointeur : elle garde son aperçu (posée, penchée sur la zone visée).
      const held = this.drag?.key === key ? this.drag : null;
      const look = held?.look ?? n.fxLook;
      n.show(w.card.code, look ? look.faceDown : faceDown, look ? look.defense : w.defense, cards, key.startsWith("pile:") ? undefined : w.card);
      const c = w.at ?? center(w.rect);
      const scale = w.scale * (w.at?.k ?? 1);
      n.target = { x: c.x, y: c.y, scale, rotation: w.rotation ?? 0 };
      const heldZone = held?.over ? l.flatZones.get(held.over) : null;
      applyTilt(n.tilt, heldZone ? l.project(heldZone.x + heldZone.w / 2, heldZone.y + heldZone.h / 2) : w.at);
      n.zIndex = w.z + (w.at ? Math.round(c.y / 10) : 0);
      if (fresh) { n.position.set(c.x, c.y); n.scale.set(scale); n.rotation = w.rotation ?? 0; }
      const owner = Number(key.replace("pile:", "").split(/[:-]/)[0]);
      const state = props.spotlight?.has(key) ? "spot" : props.selectable.get(key) ?? (props.actionable.has(key) ? "actionable" : "");
      n.setState(state, owner === me);
      if (key.startsWith("pile:")) n.setStack(w.count ?? 0, !!w.card.code, w.at, l.rise(c.x, c.y));
    }
    // Zones libres (choix d'une zone) et choisies.
    this.freeGfx.clear();
    this.chosenGfx.clear();
    for (const [key, s] of props.places) {
      const r = l.flatZones.get(key);
      if (!r) continue;
      (s === "free" ? this.freeGfx : this.chosenGfx).poly(projRoundRect(l, r, 8, 1))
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
    if (!code) { this.fieldTheme = null; this.makeEmbers(); }
    const old = [...this.backdrop.children];
    for (const o of old) this.tween(o, { alpha: 0 }, 500).then(() => o.destroy());
    if (!code || !loadPicturesSetting()) return;
    const l = this.layout!;
    Assets.load<Texture>({ src: pictureUrl(code, "cropped"), parser: "texture" }).then((tex) => {
      if (this.backdropCode !== code || !this.layout) return;
      const lay = this.layout;
      const { w, h } = lay.flatMat;
      // Illustration recadrée pour couvrir le tapis (comme background-size: cover), couchée sur la table.
      const sc = Math.max(w / tex.width, h / tex.height);
      const uw = w / sc / tex.width, uh = h / sc / tex.height;
      const geo = gridGeometry(lay, 12, 9, (u, v) => [(1 - uw) / 2 + u * uw, (1 - uh) * 0.35 + v * uh]);
      const mesh = new Mesh({ geometry: new MeshGeometry(geo), texture: tex });
      mesh.tint = 0x8c8c8c;
      // Toute l'ambiance du plateau prend les couleurs de l'illustration.
      const avg = averageColor(tex.source.resource as CanvasImageSource);
      if (avg) { this.fieldTheme = themeFromColor(avg, this.theme); this.makeEmbers(); }
      mesh.alpha = 0;
      this.backdrop.addChild(mesh);
      void this.tween(mesh, { alpha: 0.5 }, 1400);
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
    const still = quality().still;
    // Essentiel : les cartes vont directement à leur place, les halos ne pulsent pas.
    const f = still ? 1 : 1 - Math.exp(-dt / 70);
    const pulse = still ? 0.75 : 0.55 + 0.35 * Math.sin(this.time * 4.2);
    const l = this.layout;
    for (const [key, n] of this.nodes) {
      n.visible = n.hiddenBy === 0;
      let { x, y, scale, rotation } = n.target;
      const held = this.drag?.key === key ? this.drag : null;
      if (held && l) {
        // Tenue au pointeur ; au-dessus d'une zone, à la taille qu'elle aura posée.
        const r = held.over ? l.flatZones.get(held.over) : null;
        // Au-dessus d'une zone : elle s'y aimante (aperçu exact de la carte posée).
        const at = r ? l.project(r.x + r.w / 2, r.y + r.h / 2) : null;
        x = at ? at.x : held.x;
        y = at ? at.y : held.y;
        scale = r ? l.project(r.x + r.w / 2, r.y + r.h / 2).k * 1.08 : 1.12;
        rotation = 0;
        n.zIndex = 600;
      } else if (l && (key === this.hover || key === this.props?.openMenu) && key.includes(`:${OcgLocation.HAND}:`) && n.target.scale > 0.9) {
        y -= l.ch * 0.22;
        scale *= 1.15;
        rotation = 0;
        n.zIndex = 500;
      } else if (n.zIndex >= 500) n.zIndex = 100 + Number(key.split(":")[2]);
      // Tutoriel : la carte montrée passe au-dessus du voile sombre.
      if (this.props?.spotlight?.has(key)) n.zIndex += 1000;
      n.x += (x - n.x) * f;
      n.y += (y - n.y) * f;
      n.rotation += (rotation - n.rotation) * f;
      const s = n.scale.x + (scale - n.scale.x) * f;
      n.scale.set(s);
      if (n.state) n.glow.alpha = n.state === "selected" ? 0.75 : pulse;
      // Survolée : elle s'incline vers le pointeur ; sinon elle revient à plat.
      const look = key === this.hover && this.pointer && !still ? this.pointer : null;
      const lx = n.look.x + ((look?.x ?? 0) - n.look.x) * f * 1.5, ly = n.look.y + ((look?.y ?? 0) - n.look.y) * f * 1.5;
      if (look || Math.abs(lx) + Math.abs(ly) > 0.002 || n.hasHolo) n.setLook(lx, ly, this.time);
    }
    this.freeGfx.alpha = still ? 0.9 : 0.55 + 0.45 * Math.sin(this.time * 5.2);
    this.dropGfx.alpha = still ? 1 : 0.75 + 0.25 * Math.sin(this.time * 6);
    if (this.mat) {
      const u = this.mat.uniforms;
      u.uTime = this.time;
      const side = this.turnSide();
      if (this.props && this.props.board.turn !== this.lastTurn) { this.lastTurn = this.props.board.turn; u.uFlash = 1; }
      u.uTurn += (side - u.uTurn) * (1 - Math.exp(-dt / 450));
      u.uFlash *= Math.exp(-dt / 600);
      this.applyTheme(dt);
      if (this.matRT) {
        // Tapis fixe : redessiné seulement pendant une transition (couleurs, tour), quelques fois par seconde.
        const still = this.matEvery === 0;
        const moving = Math.abs(u.uTurn - side) > 0.01 || u.uFlash > 0.02 || this.themeMoving;
        if (still ? (this.matFrame++ === 0 || (moving && this.matFrame % 6 === 0)) : this.matFrame++ % this.matEvery === 0) {
          if (still) u.uTime = 1.75; // image figée, au moment où le cercle magique brille le plus
          this.app.renderer.render({ container: this.mat.mesh, target: this.matRT, clear: true });
        }
      }
    }
    const step = dt / 16.7;
    for (const e of this.embers) {
      e.s.y -= e.v * step;
      e.s.x += Math.sin(this.time + e.p) * 0.25 * step;
      if (e.twinkle) e.s.alpha = e.a * (0.35 + 0.65 * Math.abs(Math.sin(this.time * 1.3 + e.p * 3)));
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
