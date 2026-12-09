/**
 * Pièces et dés lancés par les effets des cartes (messages TOSS_COIN / TOSS_DICE du moteur) : la même pièce en relief
 * que le pile ou face du début de duel (CoinToss), et des dés en 3D. Plusieurs lancers : côte à côte.
 * Affichés en HTML au-dessus du plateau ; se résolvent une fois le résultat montré.
 */
import { sfx } from "./sounds.ts";

/** Épaisseur de la pièce (voir CoinToss.tsx). */
const HALF = 7;
const live = new Set<HTMLElement>();

function el(tag: string, cls: string, html = ""): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

function overlay(caption: string): { root: HTMLElement; row: HTMLElement; result: HTMLElement } {
  const root = el("div", "cointoss cointoss--fx");
  const rule = el("p", "cointoss__rule");
  rule.textContent = caption;
  const row = el("div", "chance__row");
  const result = el("h2", "cointoss__result");
  root.append(rule, row, result);
  // Sur le plateau seulement : la main, les LP et les consignes restent visibles.
  const board = document.querySelector(".duel__board")?.getBoundingClientRect();
  if (board) Object.assign(root.style, { inset: "auto", left: `${board.left}px`, top: `${board.top}px`, width: `${board.width}px`, height: `${board.height}px` });
  document.body.append(root);
  live.add(root);
  return { root, row, result };
}

const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function finish(root: HTMLElement, result: HTMLElement, text: string, flip: number, show: number) {
  await later(flip);
  if (!root.isConnected) return;
  sfx("place");
  result.textContent = text;
  result.classList.add("cointoss__result--shown");
  await later(show);
  root.classList.add("cointoss--out");
  await later(220);
  root.remove();
  live.delete(root);
}

/** Pièces : true = Face. */
export async function tossCoins(results: readonly boolean[], caption: string, flip: number, show: number) {
  const { root, row, result } = overlay(caption);
  results.forEach((face, i) => {
    const stage = el("div", "cointoss__stage chance__stage");
    const tilt = el("div", "cointoss__tilt");
    const coin = el("div", `cointoss__coin ${face ? "cointoss__coin--face" : "cointoss__coin--pile"}`);
    coin.style.animationDuration = `${flip}ms`;
    coin.style.animationDelay = `${i * 90}ms`;
    for (let z = -HALF + 1; z < HALF; z++) {
      const edge = el("div", "cointoss__edge");
      edge.style.transform = `translateZ(${z}px)`;
      coin.append(edge);
    }
    coin.append(el("div", "cointoss__side cointoss__side--face", "<b>Face</b>"), el("div", "cointoss__side cointoss__side--pile", "<b>Pile</b>"));
    tilt.append(coin);
    const shadow = el("div", "cointoss__shadow");
    shadow.style.animationDuration = `${flip}ms`;
    shadow.style.animationDelay = `${i * 90}ms`;
    stage.append(tilt, shadow);
    row.append(stage);
  });
  const text = results.map((r) => (r ? "Face" : "Pile")).join(" · ");
  await finish(root, result, `${text} !`, flip + (results.length - 1) * 90, show);
}

/** Points de chaque face (grille 3 × 3, cases allumées). */
const PIPS: Record<number, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
/** Orientation de chaque face sur le cube, et rotation du cube qui la montre devant. */
const FACE: Record<number, string> = { 1: "rotateY(0deg)", 2: "rotateY(90deg)", 3: "rotateY(180deg)", 4: "rotateY(-90deg)", 5: "rotateX(90deg)", 6: "rotateX(-90deg)" };
const SHOW: Record<number, [number, number]> = { 1: [0, 0], 2: [0, -90], 3: [0, -180], 4: [0, 90], 5: [-90, 0], 6: [90, 0] };

/** Dés : valeurs de 1 à 6. */
export async function rollDice(results: readonly number[], caption: string, flip: number, show: number) {
  const { root, row, result } = overlay(caption);
  results.forEach((value, i) => {
    const v = Math.min(6, Math.max(1, Math.round(value)));
    const stage = el("div", "cointoss__stage chance__stage chance__stage--die");
    const tilt = el("div", "chance__dietilt");
    const die = el("div", "chance__die");
    for (let f = 1; f <= 6; f++) {
      const face = el("div", "chance__face");
      face.style.transform = `${FACE[f]} translateZ(var(--half))`;
      for (let c = 0; c < 9; c++) face.append(el("i", PIPS[f]!.includes(c) ? "on" : ""));
      die.append(face);
    }
    tilt.append(die);
    const shadow = el("div", "cointoss__shadow");
    shadow.style.animationDuration = `${flip}ms`;
    stage.append(tilt, shadow);
    row.append(stage);
    const [x, y] = SHOW[v]!;
    // Quelques tours complets en plus, différents d'un dé à l'autre, puis la bonne face devant.
    const spinX = x + 360 * (2 + (i % 2)), spinY = y + 360 * (2 + ((i + 1) % 2));
    const at = (k: number, lift: number) => `translateY(${-lift}px) rotateX(${x + (spinX - x) * (1 - k)}deg) rotateY(${y + (spinY - y) * (1 - k)}deg)`;
    die.animate([
      { transform: at(0, 0), offset: 0 },
      { transform: at(0.55, 110), offset: 0.42 },
      { transform: at(1, 0), offset: 0.82, easing: "ease-out" },
      { transform: at(1, 12), offset: 0.9 },
      { transform: at(1, 0), offset: 1 },
    ], { duration: flip, delay: i * 90, easing: "cubic-bezier(.2,.7,.3,1)", fill: "both" });
  });
  await finish(root, result, `${results.join(" · ")} !`, flip + (results.length - 1) * 90, show);
}

/** Fin du duel ou nouveau duel : on retire ce qui est encore affiché. */
export function clearChance() {
  for (const e of live) e.remove();
  live.clear();
}
