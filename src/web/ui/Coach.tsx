/**
 * Bulle d'aide du tutoriel, posée sur le plateau : le reste s'assombrit, l'élément à utiliser
 * (carte, bouton de phase…) est cerclé d'or et la bulle dit quoi faire.
 */
import { ArrowRight, Check, RotateCcw, X } from "lucide-react";
import { Lueur } from "./Lueur.tsx";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** **gras** → <b>. */
function rich(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}

interface Rect { x: number; y: number; w: number; h: number }
type Pt = [number, number];
/** Une forme à montrer : son contour (polygone convexe, à l'écran) et sa boîte englobante. */
interface Shape { pts: Pt[]; box: Rect; anchor?: boolean }

/**
 * Pour chaque sélecteur, la forme qui englobe ses éléments (ceux absents de l'écran sont omis). Une zone du
 * terrain donne sa vraie forme en perspective (data-quad), les autres éléments leur rectangle (tourné compris).
 */
function measure(selectors: string[]): Shape[] {
  return selectors.map(measureOne).filter((r): r is Shape => r !== null);
}

function corners(zone: Element): Pt[] {
  // Zone occupée : la carte elle-même, pas toute la case.
  const el = zone.querySelector(":scope > .pxcard[data-quad]") ?? zone;
  const b = el.getBoundingClientRect();
  const quad = el.getAttribute("data-quad");
  if (quad) {
    const parent = (el as HTMLElement).offsetParent?.getBoundingClientRect();
    const h = el as HTMLElement;
    const ox = parent ? parent.left + h.offsetLeft : b.left, oy = parent ? parent.top + h.offsetTop : b.top;
    return quad.split(" ").map((c) => { const [x, y] = c.split(",").map(Number); return [ox + x!, oy + y!] as Pt; });
  }
  // Élément tourné (cartes en éventail dans la main) : ses quatre coins réels, autour de son centre.
  const h = el as HTMLElement;
  const t = getComputedStyle(h).transform;
  if (t && t !== "none" && h.offsetWidth) {
    const m = new DOMMatrix(t);
    const w = h.offsetWidth / 2, hh = h.offsetHeight / 2, cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    return ([[-w, -hh], [w, -hh], [w, hh], [-w, hh]] as Pt[]).map(([x, y]) => [cx + m.a * x + m.c * y, cy + m.b * x + m.d * y] as Pt);
  }
  return [[b.left, b.top], [b.right, b.top], [b.right, b.bottom], [b.left, b.bottom]];
}

function measureOne(sel: string): Shape | null {
  const pts: Pt[] = [];
  for (const el of document.querySelectorAll(sel)) {
    const b = el.getBoundingClientRect();
    if (b.width && b.height) pts.push(...corners(el));
  }
  if (!pts.length) return null;
  const hull = convexHull(pts);
  const xs = hull.map((p) => p[0]), ys = hull.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { pts: hull, box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } };
}

/** Enveloppe convexe (chaîne monotone), dans le sens des aiguilles à l'écran. */
function convexHull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [], upper: Pt[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop(); lower.push(q); }
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Polygone convexe agrandi de d pixels (chaque côté poussé vers l'extérieur). */
function inflate(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  if (n < 3) return pts;
  // Sens du polygone : les normales extérieures en dépendent.
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i]!, b = pts[(i + 1) % n]!; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1;
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % n]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const nx = (s * dy) / len, ny = (-s * dx) / len;
    return { a: [a[0] + nx * d, a[1] + ny * d] as Pt, dir: [dx, dy] as Pt };
  });
  return lines.map((l, i) => {
    const m = lines[(i + n - 1) % n]!;
    // Intersection du côté précédent (décalé) et de celui-ci (décalé).
    const det = m.dir[0] * l.dir[1] - m.dir[1] * l.dir[0];
    if (Math.abs(det) < 1e-6) return l.a;
    const t = ((l.a[0] - m.a[0]) * l.dir[1] - (l.a[1] - m.a[1]) * l.dir[0]) / det;
    return [m.a[0] + m.dir[0] * t, m.a[1] + m.dir[1] * t] as Pt;
  });
}

const pathOf = (pts: Pt[]) => `M${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L")}Z`;

export function CoachBubble({ lesson, step, total, title, text, targets, anchors = [], dim, wrong, onNext, onQuit }: {
  lesson: string;
  step: number;
  total: number;
  title: string;
  text: string;
  /** Sélecteurs CSS des éléments à montrer. */
  targets: string[];
  /**
   * Cartes mises en lumière par le plateau lui-même (elles brillent et passent au-dessus de son voile) :
   * elles ne servent qu'à placer la bulle, sans voile ni contour ici.
   */
  anchors?: string[];
  /** Assombrir le reste et montrer la bulle (pas pendant qu'un menu de carte est ouvert : il serait caché). */
  dim: boolean;
  /** Le joueur vient d'essayer autre chose : la bulle le rappelle. */
  wrong: number;
  /** Explication : bouton pour continuer. */
  onNext?: () => void;
  onQuit(): void;
}) {
  const [shapes, setShapes] = useState<Shape[]>([]);
  const bubble = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 380, h: 200 });
  const key = [...targets, "#", ...anchors].join("|");
  // Le plateau bouge (animations, cartes qui arrivent) : on suit la cible à chaque image.
  useLayoutEffect(() => {
    let raf = 0;
    let last = "";
    const tick = () => {
      const r = [...measure(targets), ...measure(anchors).map((q) => ({ ...q, anchor: true }))];
      const sig = r.map((q) => q.pts.map((p) => `${Math.round(p[0])},${Math.round(p[1])}`).join(" ")).join(";");
      if (sig !== last) { last = sig; setShapes(r); }
      const b = bubble.current?.getBoundingClientRect();
      if (b && (Math.abs(b.width - size.w) > 1 || Math.abs(b.height - size.h) > 1)) setSize({ w: b.width, h: b.height });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [key, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const vw = window.innerWidth, vh = window.innerHeight;
  const pad = 1;
  // Bulle au-dessus de la cible si elle est en bas de l'écran, sinon en dessous ; sans cible : en haut au centre.
  const rects = shapes.map((q) => q.box);
  const rect = rects[0];
  let left = (vw - size.w) / 2, top = Math.max(70, vh * 0.12), arrow: "down" | "up" | null = null, arrowX = size.w / 2;
  // Plusieurs zones montrées (les deux terrains, les deux LP) : la bulle se met à côté de l'ensemble, sans le cacher.
  const all = rects.length > 1 ? rects.reduce((u, q) => {
    const x = Math.min(u.x, q.x), y = Math.min(u.y, q.y);
    return { x, y, w: Math.max(u.x + u.w, q.x + q.w) - x, h: Math.max(u.y + u.h, q.y + q.h) - y };
  }) : null;
  const side = all && (all.x + all.w + 24 + size.w <= vw - 12 ? all.x + all.w + 24 : all.x - 24 - size.w >= 12 ? all.x - 24 - size.w : null);
  if (all && side !== null) {
    left = side;
    top = Math.min(Math.max(8, all.y + all.h / 2 - size.h / 2), vh - size.h - 8);
  } else if (rect) {
    const cx = rect.x + rect.w / 2;
    left = Math.min(Math.max(12, cx - size.w / 2), vw - size.w - 12);
    arrowX = Math.min(Math.max(24, cx - left), size.w - 24);
    if (rect.y + rect.h / 2 > vh * 0.45) { top = rect.y - pad - 18 - size.h; arrow = "down"; }
    else { top = rect.y + rect.h + pad + 18; arrow = "up"; }
    top = Math.min(Math.max(8, top), vh - size.h - 8);
  }
  // Jamais par-dessus le bandeau de décision (« Valider », « Terminer »…).
  const bar = document.querySelector(".boardprompt, .decisionbar")?.getBoundingClientRect();
  if (bar && left < bar.right && left + size.w > bar.left && top < bar.bottom && top + size.h > bar.top) {
    top = bar.top - size.h - 12 >= 8 ? bar.top - size.h - 12 : Math.min(bar.bottom + 12, vh - size.h - 8);
    if (arrow) arrow = null;
  }
  const holes = shapes.filter((q) => !q.anchor).map((q) => pathOf(inflate(q.pts, pad)));
  const spot = anchors.length > 0;
  return (
    <div className={`coach ${spot ? "coach--spot" : ""}`} aria-live="polite" data-anchors={anchors.join(", ") || undefined}>
      {dim && !spot && (
        <svg className="coach__dim" width={vw} height={vh} aria-hidden>
          <defs>
            <mask id="coach-hole">
              <rect width={vw} height={vh} fill="white" />
              {holes.map((d, i) => <path key={i} d={d} fill="black" stroke="black" strokeWidth={3} strokeLinejoin="round" />)}
            </mask>
          </defs>
          <rect width={vw} height={vh} fill="rgba(4,6,12,.62)" mask="url(#coach-hole)" />
        </svg>
      )}
      {holes.length > 0 && (
        <svg className="coach__rings" width={vw} height={vh} aria-hidden>
          {holes.map((d, i) => <path key={i} className="coach__ring" d={d} />)}
        </svg>
      )}
      {dim && <div ref={bubble} key={wrong} className={`coach__bubble ${wrong ? "coach__bubble--wrong" : ""} ${arrow ? `coach__bubble--${arrow}` : ""}`}
        style={{ left, top, "--arrow-x": `${arrowX}px` } as React.CSSProperties}>
        <Lueur className="coach__lueur" mood={wrong ? "oups" : "content"} />
        <div className="coach__eyebrow">{lesson}</div>
        <h4>{title}</h4>
        <p>{rich(text)}</p>
        <div className="coach__foot">
          {/* Barre souple (et non un point par étape) : le pied tient dans la bulle quel que soit le nombre d'étapes. */}
          <div className="coach__dots" title={`Étape ${Math.min(step + 1, total)} sur ${total}`}>
            <div className="coach__bar"><i style={{ width: `${(Math.min(step + 1, total) / total) * 100}%` }} /></div>
            <span>{Math.min(step + 1, total)} / {total}</span>
          </div>
          <button className="coach__quit" onClick={onQuit}><X size={13} aria-hidden />Quitter la leçon</button>
          {onNext && <button className="btn btn--primary coach__next" onClick={onNext}>Suivant<ArrowRight size={14} aria-hidden /></button>}
        </div>
      </div>}
    </div>
  );
}

/** Fin de la leçon. */
export function LessonDone({ title, next, onNext, onDuel, onRetry, onMenu }: {
  title: string; next?: string; onNext(): void; onDuel?(): void; onRetry(): void; onMenu(): void;
}) {
  // Dernière étape du parcours : le joueur est prêt pour un vrai duel.
  if (onDuel) return (
    <div className="overlay">
      <div className="overlay__box result result--win lessondone">
        <Lueur size={78} mood="fier" className="lessondone__icon" />
        <h2>Vous êtes prêt !</h2>
        <p>Duel guidé gagné : vous connaissez l'essentiel. Place à un vrai duel contre l'IA !</p>
        <p className="lessondone__more">Pour réviser une carte ou découvrir Rituel, Xyz, Pendule et Lien : les leçons du tutoriel.</p>
        <div className="prompt__buttons">
          <button className="btn btn--primary" onClick={onDuel}>Livrer un duel<ArrowRight size={14} aria-hidden /></button>
          <button className="btn" onClick={onMenu}>Retour au tutoriel</button>
        </div>
      </div>
    </div>
  );
  return (
    <div className="overlay">
      <div className="overlay__box result result--win lessondone">
        <Lueur size={78} mood="fier" className="lessondone__icon" />
        <h2>Leçon terminée !</h2>
        <p>« {title} » : c'est acquis.</p>
        <div className="prompt__buttons">
          {next && <button className="btn btn--primary" onClick={onNext}>Leçon suivante : {next}<ArrowRight size={14} aria-hidden /></button>}
          <button className="btn" onClick={onMenu}>Retour au tutoriel</button>
          <button className="btn" onClick={onRetry}><RotateCcw size={14} aria-hidden />Recommencer</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Duel guidé : la carte des chapitres en haut du plateau (faits en or, en cours qui brille),
 * et « Chapitre réussi ! » quelques secondes quand on passe au suivant, sans arrêter le jeu.
 */
export function ChapterMap({ names, current, done }: {
  names: string[]; current: number; done: { n: number; name: string; next?: string } | null;
}) {
  return (
    <>
      <ol className="chapmap" aria-label="Chapitres du duel guidé">
        {names.map((name, i) => (
          <li key={name} className={i < current ? "is-done" : i === current ? "is-current" : ""} aria-current={i === current ? "step" : undefined}>
            <i><span>{i < current ? <Check size={15} strokeWidth={3} aria-hidden /> : i + 1}</span></i>
            <b>{name}</b>
          </li>
        ))}
      </ol>
      {done && (
        <div className="chaptoast" role="status" key={done.n}>
          <Lueur size={46} mood="fier" />
          <div><b>Chapitre {done.n} réussi !</b>{done.next && <small>Place au chapitre suivant : {done.next}.</small>}</div>
        </div>
      )}
    </>
  );
}
