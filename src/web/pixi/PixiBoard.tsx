/**
 * Plateau du duel dessiné par PixiJS (voir scene.ts). Mêmes propriétés que l'ancien plateau HTML (Board).
 * Par-dessus le dessin : des cases HTML transparentes aux mêmes endroits, pour les clics, le survol,
 * l'appui long (fiche en grand) et les menus d'actions.
 */
import { OcgLocation, OcgResponseType, SelectIdleCMDAction } from "@n1xx1/ocgcore-wasm";
import { Star } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type CSSProperties, type ReactNode } from "react";
import { ActionLabel } from "../ui/icons.tsx";
import type { BoardProps } from "../ui/Board.tsx";
import { dropActions, dropChoice, type Action, type CardRef, type DropChoice } from "../ui/interaction.ts";
import type { SeenCard } from "../protocol.ts";
import { useTips, zoneTip } from "../ui/cardTips.ts";
import { PileMenu } from "../ui/PileMenu.tsx";
import { BoardScene, PILE_LIFT, PILE_SCALE, setCurrentScene, slotKey, type Layout, type Rect } from "./scene.ts";

const rectStyle = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });

/**
 * Forme réelle d'une zone à l'écran (quadrilatère en perspective), coins relatifs à sa case : « x,y x,y x,y x,y ».
 * Sert au tutoriel pour détourer les zones au plus près.
 */
interface QuadLayout { flatZones: Map<string, Rect>; flatPiles: Map<string, Rect>; cw: number; ch: number; project(u: number, v: number): { x: number; y: number } }

function quadOf(layout: QuadLayout, key: string, r: Rect, card?: { defense: boolean }): string | undefined {
  let f = layout.flatZones.get(key) ?? layout.flatPiles.get(key);
  if (!f) return undefined;
  // Carte posée dans la zone : couchée sur la table, centrée, à sa taille (en travers en Défense), comme la dessine la scène.
  if (card) {
    const w = card.defense ? layout.ch : layout.cw, h = card.defense ? layout.cw : layout.ch;
    f = { x: f.x + f.w / 2 - w / 2, y: f.y + f.h / 2 - h / 2, w, h };
  }
  return [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]]
    .map(([u, v]) => { const p = layout.project(u!, v!); return `${Math.round((p.x - r.x) * 10) / 10},${Math.round((p.y - r.y) * 10) / 10}`; }).join(" ");
}
/**
 * Coin haut droit, à l'écran, de la carte du dessus d'une pile (relatif à sa case), comme la dessine la scène :
 * réduite (PILE_SCALE), remontée (PILE_LIFT) et soulevée par l'épaisseur de la pile (voir CardNode.setStack).
 */
function pileCardCorner(layout: QuadLayout, key: string, r: Rect, count: number): [number, number] {
  const f = layout.flatPiles.get(key);
  if (!f) return [r.w, 0];
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2 - layout.ch * PILE_LIFT;
  const c = layout.project(cx, cy);
  const p = layout.project(cx + (layout.cw * PILE_SCALE) / 2, cy - (layout.ch * PILE_SCALE) / 2);
  const layers = count <= 1 ? 0 : Math.min(14, Math.ceil(count / 3));
  const k = Math.hypot(p.x - c.x, p.y - c.y) / Math.hypot((layout.cw * PILE_SCALE) / 2, (layout.ch * PILE_SCALE) / 2);
  const rise = (layers * layout.ch * 0.016 * PILE_SCALE * k) / 2;
  return [p.x - r.x, p.y - r.y - rise];
}
const parseKey = (key: string): CardRef => {
  const [controller, location, sequence] = key.split(":").map(Number) as [number, number, number];
  return { controller, location, sequence };
};

const NONE: ReadonlySet<string> = new Set();
const NO_SEL = new Map();

export function PixiBoard(props: BoardProps) {
  const { board, cards } = props;
  const host = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const coarse = useMemo(() => window.matchMedia("(pointer: coarse)").matches, []);
  const readyRef = useRef(props.onReady);
  readyRef.current = props.onReady;

  useLayoutEffect(() => {
    const el = host.current!;
    const scene = new BoardScene();
    sceneRef.current = scene;
    setCurrentScene(scene);
    scene.onLayout = setLayout;
    const measure = () => scene.resize(el.clientWidth, el.clientHeight, phaseRef.current?.offsetHeight ?? 0);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (phaseRef.current) ro.observe(phaseRef.current);
    let alive = true;
    void scene.init(el).then(() => {
      if (!alive) return scene.destroy();
      measure();
      // Prêt quand la première image du terrain est à l'écran (une image dessinée, puis affichée par le navigateur).
      scene.app.ticker.addOnce(() => requestAnimationFrame(() => { if (alive) readyRef.current?.(); }));
    }, () => { if (alive) readyRef.current?.(); });
    return () => {
      alive = false;
      ro.disconnect();
      scene.onLayout = null;
      setCurrentScene(null);
      if (scene.ready) scene.destroy();
    };
  }, []);

  // Liens d'équipement / de cible continue entre cartes du terrain : [carte source, carte liée].
  const [linkHover, setLinkHover] = useState<string | null>(null);
  const links = useMemo(() => {
    const out: [string, string][] = [];
    for (const p of [0, 1] as const) {
      const side = board.players[p];
      for (const [loc, zone] of [[OcgLocation.MZONE, side.mzone], [OcgLocation.SZONE, side.szone]] as const) {
        zone.forEach((c, seq) => {
          for (const l of c?.links ?? []) out.push([slotKey(p, loc, seq), slotKey(l.controller, l.location, l.sequence)]);
        });
      }
    }
    return out;
  }, [board]);
  const shownLinks = linkHover ? links.filter(([a, b]) => a === linkHover || b === linkHover) : [];
  /** Cartes qui équipent / ciblent (l'icône se pose sur elles). */
  const linkSources = new Set(shownLinks.map(([a]) => a));

  const actionable = useMemo(() => {
    const s = new Set<string>();
    for (const [key, list] of props.actions) if (list.length) s.add(key);
    // Pile dont une carte peut agir (Invocation depuis l'Extra Deck…) : sa carte du dessus brille comme une carte jouable.
    for (const [key, list] of props.pileActions ?? []) if (list.length) s.add(`pile:${key}`);
    return s;
  }, [props.actions, props.pileActions]);

  // Hauteur de la barre des phases, pour y poser les consignes de choix (elles ne cachent alors aucune carte).
  useLayoutEffect(() => {
    const parent = host.current?.parentElement;
    if (!parent || !layout) return;
    parent.style.setProperty("--px-phase-y", `${layout.phase.y + (phaseRef.current?.offsetHeight ?? 0) / 2}px`);
  }, [layout]);

  useLayoutEffect(() => {
    sceneRef.current?.update({ board, cards, actionable: props.plain ? NONE : actionable, selectable: props.plain ? NO_SEL : props.selectable, spotlight: props.spotlight, places: props.places, openMenu: props.openMenu, coarse });
  });

  const me = board.me;

  // --- Glisser-déposer d'une carte de la main sur une zone ---
  const drag = useRef<{
    key: string; id: number; sx: number; sy: number; active: boolean;
    zones: string[]; over: string | null; acts: Map<string, Action[]>; choice: DropChoice | null;
  } | null>(null);
  /** Ce que donnera le lâcher, affiché sous la carte tenue (zone visée, texte, autre possibilité). */
  // Option « Conseils » : à quoi sert une zone vide ou une pile, après un court survol.
  const tipsEnabled = useTips();
  const [zoneHover, setZoneHover] = useState<{ key: string; r: Rect; location: number; sequence: number; mine: boolean } | null>(null);
  const zoneTimer = useRef(0);
  const hoverZone = (z: typeof zoneHover) => {
    window.clearTimeout(zoneTimer.current);
    if (!z) { setZoneHover(null); return; }
    zoneTimer.current = window.setTimeout(() => setZoneHover(z), 300);
  };
  useEffect(() => () => window.clearTimeout(zoneTimer.current), []);
  const [hint, setHint] = useState<{ zone: string; label: string; other: string | null } | null>(null);
  /** Fin d'un glisser : le clic qui suit ne doit pas ouvrir le menu de la carte. */
  const dropped = useRef(0);
  /** Plusieurs actions possibles sur la zone visée (Invoquer, Poser…) : petit menu sur la zone. */
  const [dropMenu, setDropMenu] = useState<{ zone: string; actions: Action[]; positions: (number | null)[] } | null>(null);
  /** Carte lâchée sur une zone : elle y reste jusqu'à la réponse du moteur (ou l'abandon du menu). */
  const held = useRef(false);
  const release = () => { if (held.current) sceneRef.current?.setDrag(null); held.current = false; };
  useEffect(() => { setDropMenu(null); release(); }, [props.actions]);
  useEffect(() => {
    if (!dropMenu) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".menu")) { setDropMenu(null); release(); } };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [dropMenu]);

  /** Zones libres de notre terrain où cette carte de la main peut aller. */
  const dropInfo = (key: string, card: SeenCard) => {
    const list = props.actions.get(key);
    const meta = card.code ? cards.get(card.code) : undefined;
    if (!list?.length || !meta || !props.onDrop || !layout) return null;
    const side = board.players[me];
    const zones: string[] = [];
    const acts = new Map<string, Action[]>();
    for (const zk of layout.zones.keys()) {
      const z = parseKey(zk);
      if (z.controller !== me) continue;
      let here = dropActions(list, meta.type, z.location, z.sequence);
      const taken = (z.location === OcgLocation.MZONE ? side.mzone : side.szone)[z.sequence];
      if (taken) {
        if (z.location === OcgLocation.MZONE) {
          // Invocation Sacrifice (ou Pose) d'un monstre de niveau 5 ou plus : la zone d'un monstre sacrifié se libère.
          here = (meta.level & 0xff) >= 5 ? here.filter((a) => a.response.type === OcgResponseType.SELECT_IDLECMD
            && (a.response.action === SelectIdleCMDAction.SELECT_SUMMON || a.response.action === SelectIdleCMDAction.SELECT_MONSTER_SET)) : [];
        } else if (z.sequence !== 5) here = []; // Zone Terrain : une nouvelle Magie de Terrain remplace l'ancienne.
      }
      if (!here.length) continue;
      zones.push(zk);
      acts.set(zk, here);
    }
    return zones.length ? { acts, zones } : null;
  };
  const local = (e: ReactPointerEvent) => {
    const r = host.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const zoneAt = (x: number, y: number, zones: readonly string[]) => zones.find((k) => {
    const r = layout?.zones.get(k);
    return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }) ?? null;
  const dragHandlers = (key: string, card: SeenCard) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const info = dropInfo(key, card);
      drag.current = info ? { key, id: e.pointerId, sx: e.clientX, sy: e.clientY, active: false, over: null, choice: null, ...info } : null;
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      // Bouton relâché hors de la carte (avant le début du glisser) : rien n'est tenu.
      if (e.buttons === 0) { if (d.active) { sceneRef.current?.setDrag(null); setHint(null); } drag.current = null; return; }
      if (!d.active) {
        // Au-delà de la tolérance de l'appui long (touch.ts), pour que la fiche agrandie ne s'ouvre pas en plein glisser.
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 12) return;
        d.active = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDropMenu(null);
        sceneRef.current?.setHover(null);
        props.onHover(null);
      }
      const p = local(e);
      d.over = zoneAt(p.x, p.y, d.zones);
      // Moitié haute de la zone : face recto (Attaque, Activer) ; moitié basse : Poser, ou Défense.
      // Limite : le milieu de la zone sur la table (projeté), là où la moitié teintée s'arrête.
      const r = d.over ? layout?.flatZones.get(d.over) : null;
      const bottom = !!r && p.y > layout!.project(r.x + r.w / 2, r.y + r.h / 2).y;
      const choice = d.over && r ? dropChoice(d.acts.get(d.over) ?? [], bottom) : null;
      d.choice = choice;
      sceneRef.current?.setDrag({
        key: d.key, x: p.x, y: p.y, zones: d.zones, over: d.over, look: choice && { faceDown: choice.faceDown, defense: choice.defense },
        // Deux possibilités sur la zone : ses deux moitiés sont dessinées.
        half: choice?.other ? (bottom ? "bottom" : "top") : null,
      });
      setHint((h) => {
        if (!choice || !d.over) return null;
        return h?.zone === d.over && h.label === choice.label ? h : { zone: d.over, label: choice.label, other: choice.other };
      });
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      if (!d.active) return;
      dropped.current = Date.now();
      setHint(null);
      const zone = d.over, choice = d.choice;
      const at = zone ? parseKey(zone) : null;
      const r = zone ? layout?.zones.get(zone) : null;
      if (!zone || !at || !choice || !r) return sceneRef.current?.setDrag(null);
      // Posée sur la zone, telle qu'elle sera, en attendant.
      held.current = true;
      sceneRef.current?.setDrag({ key: d.key, x: r.x + r.w / 2, y: r.y + r.h / 2, zones: [zone], over: zone, look: { faceDown: choice.faceDown, defense: choice.defense } });
      if (choice.actions.length === 1) props.onDrop!(choice.actions[0]!, at, choice.positions[0]);
      else setDropMenu({ zone, actions: choice.actions, positions: choice.positions });
    },
    onPointerCancel: () => {
      if (drag.current?.active) { sceneRef.current?.setDrag(null); setHint(null); }
      drag.current = null;
    },
  });

  const menu = (key: string, at: CardRef): ReactNode => {
    if (dropMenu?.zone === key) {
      return (
        <div className="menu menu--up">
          {dropMenu.actions.map((a: Action, i) => (
            <button key={i} className={`btn btn--${a.tone ?? "neutral"}`} onClick={(e) => { e.stopPropagation(); props.onDrop!(a, at, dropMenu.positions[i]); }}>
              <ActionLabel label={a.label} />
            </button>
          ))}
        </div>
      );
    }
    const actions = props.actions.get(key);
    if (props.openMenu !== key || !actions?.length) return null;
    return (
      <div className={`menu ${at.controller === me ? "menu--up" : "menu--down"}`}>
        {actions.map((a: Action, i) => (
          <button key={i} className={`btn btn--${a.tone ?? "neutral"}`} onClick={(e) => { e.stopPropagation(); props.onAction(a); }}>
            <ActionLabel label={a.label} />
          </button>
        ))}
      </div>
    );
  };
  /** Case transparente d'une carte : clic, survol, appui long (data-code), clic droit (.card). */
  const cardHit = (card: SeenCard, at: CardRef, key: string) => {
    const known = card.code && cards.has(card.code) ? card.code : 0;
    return (
      <div className="card pxcard" data-code={known || undefined} data-hand={at.location === OcgLocation.HAND || undefined}
        data-quad={layout && at.location !== OcgLocation.HAND
          ? quadOf(layout, key, layout.zones.get(key)!, { defense: at.location === OcgLocation.MZONE && (card.position & 0xc) !== 0 }) : undefined}
        data-state={props.selectable.get(key) ?? (props.actions.get(key)?.length ? "actionable" : undefined)}
        onClick={() => { if (Date.now() - dropped.current > 400) props.onCard(at); }}
        onMouseEnter={() => { sceneRef.current?.setHover(key); setLinkHover(key); props.onHoverCounters?.(card.counters ?? null); if (known) props.onHover(known); }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          sceneRef.current?.setPointer(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
        }}
        onMouseLeave={() => { sceneRef.current?.setHover(null); setLinkHover(null); props.onHoverCounters?.(null); if (known) props.onHover(null); }} />
    );
  };

  const hits: ReactNode[] = [];
  if (layout) {
    for (const [key, r] of layout.zones) {
      const at = parseKey(key);
      if (at.location === OcgLocation.MZONE && at.sequence >= 5 && !layout.emz.includes(key)) continue;
      const side = board.players[at.controller as 0 | 1];
      const card = (at.location === OcgLocation.MZONE ? side.mzone : side.szone)[at.sequence] ?? null;
      const place = props.places.get(key);
      hits.push(
        <div key={key} data-ref={`${at.controller}-${at.location}-${at.sequence}`} data-quad={quadOf(layout, key, r)} style={rectStyle(r)}
          className={`pxhit ${place ? "pxhit--place" : ""} ${props.openMenu === key || dropMenu?.zone === key ? "is-open" : ""}`}
          onClick={place ? () => props.onPlace(at) : undefined}
          onMouseEnter={tipsEnabled && !card ? () => hoverZone({ key, r, location: at.location, sequence: at.sequence, mine: at.controller === me }) : undefined}
          onMouseLeave={() => hoverZone(null)}>
          {card && cardHit(card, at, key)}
          {card && linkSources.has(key) && <EquipMark />}
          {menu(key, at)}
        </div>,
      );
    }
    // Zone survolée occupée entre-temps (Invocation, carte posée) : plus de conseil, la carte a sa fiche.
    const hovered = zoneHover && !zoneHover.key.startsWith("pile-") ? parseKey(zoneHover.key) : null;
    const filled = hovered && (hovered.location === OcgLocation.MZONE ? board.players[hovered.controller as 0 | 1].mzone : board.players[hovered.controller as 0 | 1].szone)[hovered.sequence];
    const tip = zoneHover && tipsEnabled && !hint && !dropMenu && !filled ? zoneTip(zoneHover.location, zoneHover.sequence, zoneHover.mine) : null;
    if (tip && zoneHover) {
      const zr = zoneHover.r;
      hits.push(
        // Rangées du haut : en dessous de la zone, pour ne pas sortir de l'écran.
        <div key="zonetip" className={`pxzonetip ${zr.y < 140 ? "pxzonetip--below" : ""}`} style={{ left: zr.x + zr.w / 2, top: zr.y < 140 ? zr.y + zr.h + 8 : zr.y - 8 }}>
          <b>{tip.label}</b>
          <span>{tip.text}</span>
        </div>,
      );
    }
    const hr = hint ? layout.zones.get(hint.zone) : null;
    if (hint && hr) {
      hits.push(
        <div key="drophint" className="pxdrophint" style={{ left: hr.x + hr.w / 2, top: hr.y - 10 }}>
          <b>{hint.label}</b>
          {hint.other && <small>{hint.other}</small>}
        </div>,
      );
    }
    for (const p of [0, 1] as const) {
      const side = board.players[p];
      side.hand.forEach((card, i) => {
        const key = slotKey(p, OcgLocation.HAND, i);
        const r = layout.hand.get(key);
        if (!r) return;
        const at = { controller: p, location: OcgLocation.HAND, sequence: i };
        hits.push(
          <div key={key} data-ref={`${p}-${OcgLocation.HAND}-${i}`}
            style={{ ...rectStyle(r), zIndex: props.openMenu === key ? 30 : 2 + i, transform: `rotate(${layout.handRot.get(key) ?? 0}rad)` }}
            className={`pxhit pxhit--hand ${props.openMenu === key ? "is-open" : ""}`}
            {...(p === me ? dragHandlers(key, card) : {})}>
            {cardHit(card, at, key)}
            {/* Menu droit, même sur une carte inclinée. */}
            <div className="pxhit__upright" style={{ transform: `rotate(${-(layout.handRot.get(key) ?? 0)}rad)` }}>{menu(key, at)}</div>
          </div>,
        );
      });
      const pile = (loc: number, kind: "grave" | "banished" | "extra" | null, list: SeenCard[] | null, count: number) => {
        const r = layout.piles.get(`${p}-${loc}`);
        if (!r) return;
        const top = list?.at(-1);
        const known = loc !== OcgLocation.EXTRA && top?.code && cards.has(top.code) ? top.code : 0;
        const key = `${p}-${loc}`;
        const show = kind && count ? () => props.onPile(p, kind) : undefined;
        // Cartes de la pile qui peuvent agir : pastille « ★ N » (nombre de cartes) et menu au clic.
        const acts = props.pileActions?.get(key);
        const menuKey = `pile:${key}`;
        const quad = quadOf(layout, key, r);
        const corner = pileCardCorner(layout, key, r, count);
        const n = acts ? new Set(acts.map((a) => `${a.from?.sequence}`)).size : 0;
        const open = acts?.length && props.onPileMenu ? () => props.onPileMenu!(menuKey) : show;
        hits.push(
          <div key={`pile-${key}`} data-pile={key} data-quad={quad} style={rectStyle(r)}
            className={`pxhit ${open ? "pxhit--open" : ""} ${acts?.length ? "pxhit--acts" : ""} ${props.openMenu === menuKey ? "is-open" : ""}`}
            onClick={open} data-code={known || undefined}
            onMouseEnter={() => { if (known) props.onHover(known); if (tipsEnabled && !acts?.length) hoverZone({ key: `pile-${key}`, r, location: loc, sequence: 0, mine: p === me }); }}
            onMouseLeave={() => { if (known) props.onHover(null); hoverZone(null); }}>
            {n > 0 && (
              <span className="pxpilebadge" style={{ left: corner[0], top: corner[1] }} title={`${n} carte${n > 1 ? "s" : ""} jouable${n > 1 ? "s" : ""}`}>
                <Star size={11} fill="currentColor" strokeWidth={0} />{n}
              </span>
            )}
            {acts?.length && props.openMenu === menuKey ? (
              <PileMenu location={loc} actions={acts} count={count} cards={cards} align={r.x + r.w / 2 < layout.width / 2 ? "left" : "right"}
                onAction={props.onAction} onHover={props.onHover} onShowAll={show && (() => { props.onPileMenu?.(menuKey); show(); })} />
            ) : null}
          </div>,
        );
      };
      pile(OcgLocation.GRAVE, "grave", side.grave, side.grave.length);
      pile(OcgLocation.REMOVED, "banished", side.banished, side.banished.length);
      pile(OcgLocation.EXTRA, "extra", side.extra, side.extra.length);
      pile(OcgLocation.DECK, null, null, side.deck);
    }
  }

  return (
    <div className="pxboard" ref={host}>
      <div className="pxboard__hits">
        {layout && shownLinks.length > 0 && <LinkLines links={shownLinks} zones={layout.zones} />}
        {hits}
        {layout && [0, 1].map((p) => <div key={`hand-${p}`} data-hand={p} className="pxhand" style={rectStyle(layout.hands[p]!)} />)}
        {layout && [0, 1].map((p) => <div key={`half-${p}`} className={`pxhalf ${p === me ? "half--me" : "half--opp"}`} style={rectStyle(layout.halves[p]!)} />)}
      </div>
      <div className="pxboard__phase" ref={phaseRef}
        style={layout ? { top: layout.phase.y, left: layout.phase.x, width: layout.phase.w } : { visibility: "hidden", bottom: 0 }}>
        {props.phaseBar}
      </div>
    </div>
  );
}

/**
 * Traits entre une carte et celles auxquelles elle est liée (Magie d'Équipement → monstre équipé, Appel de
 * l'Être Hanté → monstre ramené…), affichés au survol de l'une ou l'autre. Flèche vers la carte équipée/ciblée.
 */
function LinkLines({ links, zones }: { links: [string, string][]; zones: Map<string, Rect> }) {
  const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  return (
    <svg className="pxlinks" aria-hidden="true">
      <defs>
        <marker id="pxlink-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M1,1 L9,5 L1,9" fill="none" stroke="rgba(255, 236, 190, .7)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      {links.map(([from, to]) => {
        const ra = zones.get(from), rb = zones.get(to);
        if (!ra || !rb) return null;
        const a = center(ra), b = center(rb);
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        // On s'arrête au bord des cartes (approximé par un cercle) pour que la flèche reste visible.
        const ia = Math.min(ra.w, ra.h) * 0.42, ib = Math.min(rb.w, rb.h) * 0.48;
        const sa = { x: a.x + (dx / len) * ia, y: a.y + (dy / len) * ia };
        const sb = { x: b.x - (dx / len) * ib, y: b.y - (dy / len) * ib };
        // Légère courbe, pour ne pas confondre le trait avec le quadrillage du tapis.
        const bend = Math.min(40, len * 0.15);
        const c = { x: (sa.x + sb.x) / 2 - (dy / len) * bend, y: (sa.y + sb.y) / 2 + (dx / len) * bend };
        const d = `M${sa.x},${sa.y} Q${c.x},${c.y} ${sb.x},${sb.y}`;
        return (
          <g key={`${from}>${to}`}>
            <path d={d} className="pxlinks__line" markerEnd="url(#pxlink-head)" />
          </g>
        );
      })}
    </svg>
  );
}

/** Icône d'équipement (la croix des Magies d'Équipement), en filigrane sur la carte qui équipe ou cible. */
function EquipMark() {
  return (
    <svg className="pxequipmark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9.6 2.5h4.8v7.1h7.1v4.8h-7.1v7.1H9.6v-7.1H2.5V9.6h7.1z" />
    </svg>
  );
}
