/**
 * Plateau vu par l'humain : adversaire en haut (miroir), nous en bas.
 * Les cartes jouables brillent ; un clic ouvre le menu d'actions de la carte.
 */
import { ActionLabel } from "./icons.tsx";
import { OcgLocation, OcgPosition } from "@n1xx1/ocgcore-wasm";
import { useRef, type ReactNode } from "react";
import { missingPictures, pictureUrl, usePictures } from "./pictures.ts";
import type { BoardState, SeenCard, SideState } from "../protocol.ts";
import { CardView } from "./CardView.tsx";
import { refKey, type Action, type CardRef } from "./interaction.ts";
import type { CardIndex } from "./text.ts";

export type PileKind = "grave" | "banished" | "extra";

export interface BoardProps {
  /** Pas de halo vert/jaune sur les cartes jouables (tutoriel : le contour doré les montre). */
  plain?: boolean;
  /** Tutoriel : cartes à mettre en lumière (clés slotKey), le reste du plateau assombri. */
  spotlight?: ReadonlySet<string>;
  board: BoardState;
  cards: CardIndex;
  /** Actions par carte (menu au clic). */
  actions: Map<string, Action[]>;
  /** Cartes sélectionnables (clé → état). */
  selectable: Map<string, "selectable" | "selected">;
  /** Zones cliquables (clé → état). */
  places: Map<string, "free" | "chosen">;
  openMenu: string | null;
  onCard(ref: CardRef): void;
  onPlace(ref: CardRef): void;
  onAction(action: Action): void;
  /** Carte de la main glissée sur l'une de nos zones : l'action choisie, la zone où la poser, et sa position s'il faut la choisir. */
  onDrop?(action: Action, place: CardRef, position?: number | null): void;
  onPile(player: 0 | 1, pile: PileKind): void;
  /** Actions des cartes des piles (clé « joueur-location ») : la pile s'allume, un clic ouvre leur menu (clé openMenu « pile:… »). */
  pileActions?: Map<string, Action[]>;
  onPileMenu?(key: string): void;
  onHover(code: number | null): void;
  /** Compteurs de la carte du terrain survolée (pour la fiche de survol). */
  onHoverCounters?(counters: SeenCard["counters"] | null): void;
  /** Barre affichée entre le terrain et notre main (phases). */
  phaseBar?: ReactNode;
  /** Premier dessin du terrain affiché (le rendu graphique peut mettre un moment à démarrer). */
  onReady?(): void;
}

export function Board(props: BoardProps) {
  const { board } = props;
  const me = board.me;
  const opp = (1 - me) as 0 | 1;
  return (
    <div className="board">
      <HandRow {...props} player={opp} side={board.players[opp]} />
      <div className="field">
        <FieldBackdrop board={board} />
        <FieldHalf {...props} player={opp} side={board.players[opp]} mirrored />
        <ExtraMonsterRow {...props} />
        <FieldHalf {...props} player={me} side={board.players[me]} />
      </div>
      {props.phaseBar}
      <HandRow {...props} player={me} side={board.players[me]} />
    </div>
  );
}

/** Magie de Terrain face recto (zone Terrain) de chaque joueur, ou 0. */
const fieldSpell = (side: SideState) => {
  const c = side.szone[5];
  return c && c.code && (c.position & OcgPosition.FACEUP) ? c.code : 0;
};

/**
 * Fond du tapis aux couleurs de la Magie de Terrain active : son illustration, assombrie, en fondu.
 * Si chaque joueur en a une, la plus récente l'emporte.
 */
function FieldBackdrop({ board }: { board: BoardState }) {
  const pictures = usePictures();
  const before = useRef<number[]>([]);
  const current = useRef(0);
  const codes = board.players.map(fieldSpell).filter((c) => c !== 0);
  const arrived = codes.filter((c) => !before.current.includes(c));
  if (arrived.length) current.current = arrived[arrived.length - 1]!;
  else if (!codes.includes(current.current)) current.current = codes[0] ?? 0;
  before.current = codes;
  const code = current.current;
  if (!pictures || !code || missingPictures.has(code)) return null;
  // La clé relance le fondu à chaque nouvelle Magie de Terrain.
  return (
    <div key={code} className="field__backdrop" aria-hidden>
      <div className="field__art" style={{ backgroundImage: `url(${pictureUrl(code, "cropped")})` }} />
    </div>
  );
}

interface SideProps extends BoardProps {
  player: 0 | 1;
  side: SideState;
  mirrored?: boolean;
}

function HandRow(props: SideProps) {
  const { side, player, board } = props;
  return (
    <div data-hand={player} className={`hand ${player === board.me ? "hand--me" : "hand--opp"}`}>
      {side.hand.map((card, i) => (
        // En main, la position renvoyée par le moteur n'a pas de sens : on montre la carte droite.
        <Slot key={i} {...props} at={{ controller: player, location: OcgLocation.HAND, sequence: i }}
          card={{ ...card, position: OcgPosition.FACEUP_ATTACK }} />
      ))}
      {side.hand.length === 0 && <div className="hand__empty">{player === board.me ? "Main vide" : ""}</div>}
    </div>
  );
}

function FieldHalf(props: SideProps) {
  const { side, player, mirrored } = props;
  const order = [0, 1, 2, 3, 4];
  const zone = (location: number, sequence: number) => {
    let card = (location === OcgLocation.MZONE ? side.mzone : side.szone)[sequence] ?? null;
    // Les Magies/Pièges posées restent verticales (le moteur les dit « en défense »).
    if (card && location === OcgLocation.SZONE) {
      card = { ...card, position: card.position & OcgPosition.FACEDOWN ? OcgPosition.FACEDOWN_ATTACK : OcgPosition.FACEUP_ATTACK };
    }
    return <Slot key={`${location}-${sequence}`} {...props} at={{ controller: player, location, sequence }} card={card} zone />;
  };
  const top = side.grave.at(-1);
  const piles = {
    field: zone(OcgLocation.SZONE, 5),
    grave: <Pile key="grave" {...props} pile={`${player}-${OcgLocation.GRAVE}`} label="Cimetière" count={side.grave.length} top={top} onClick={() => props.onPile(player, "grave")} />,
    banished: <Pile key="ban" {...props} pile={`${player}-${OcgLocation.REMOVED}`} label="Bannies" count={side.banished.length} top={side.banished.at(-1)} onClick={() => props.onPile(player, "banished")} />,
    deck: <Pile key="deck" {...props} pile={`${player}-${OcgLocation.DECK}`} label="Deck" count={side.deck} back />,
    extra: <Pile key="extra" {...props} pile={`${player}-${OcgLocation.EXTRA}`} label="Extra" count={side.extra.length} back onClick={side.extra.length ? () => props.onPile(player, "extra") : undefined} />,
  };
  const monsters = [piles.field, ...order.map((s) => zone(OcgLocation.MZONE, s)), piles.grave, piles.banished];
  const spells = [piles.extra, ...order.map((s) => zone(OcgLocation.SZONE, s)), piles.deck, <div key="pad" />];
  // L'adversaire est en face : ses rangées sont inversées (sa zone 0 est à notre droite).
  const rows = mirrored ? [spells.slice().reverse(), monsters.slice().reverse()] : [monsters, spells];
  return (
    <div className={`half ${mirrored ? "half--opp" : "half--me"}`}>
      {rows.map((row, i) => <div className="row" key={i}>{row}</div>)}
    </div>
  );
}

/** Zones Monstre Extra (séquences 5 et 6, partagées) entre les deux terrains. */
function ExtraMonsterRow(props: BoardProps) {
  const me = props.board.me;
  const opp = (1 - me) as 0 | 1;
  const cell = (player: 0 | 1, seq: number) => {
    const card = props.board.players[player].mzone[seq] ?? null;
    return <Slot key={`${player}-${seq}`} {...props} at={{ controller: player, location: OcgLocation.MZONE, sequence: seq }} card={card} zone />;
  };
  // La zone gauche de l'un est la zone droite de l'autre.
  const left = props.board.players[opp].mzone[6] ? cell(opp, 6) : cell(me, 5);
  const right = props.board.players[opp].mzone[5] ? cell(opp, 5) : cell(me, 6);
  return (
    <div className="row row--emz">
      <div /><div />{left}<div className="emz__gap" />{right}<div /><div /><div />
    </div>
  );
}

function Slot(props: BoardProps & { at: CardRef; card: SeenCard | null; zone?: boolean }) {
  const { at, card } = props;
  const key = refKey(at);
  const actions = props.actions.get(key);
  const sel = props.selectable.get(key);
  const place = props.places.get(key);
  const classes = [
    actions?.length ? "is-actionable" : "",
    sel === "selectable" ? "is-selectable" : sel === "selected" ? "is-selected" : "",
  ].join(" ");
  const menu: ReactNode = props.openMenu === key && actions?.length ? (
    <div className={`menu ${at.controller === props.board.me ? "menu--up" : "menu--down"}`}>
      {actions.map((a, i) => (
        <button key={i} className={`btn btn--${a.tone ?? "neutral"}`} onClick={(e) => { e.stopPropagation(); props.onAction(a); }}>
          <ActionLabel label={a.label} />
        </button>
      ))}
    </div>
  ) : null;

  if (props.zone) {
    return (
      <div
        data-ref={`${at.controller}-${at.location}-${at.sequence}`}
        className={`zone ${place === "free" ? "zone--free" : place === "chosen" ? "zone--chosen" : ""} ${at.location === OcgLocation.SZONE && at.sequence === 5 ? "zone--field" : ""}`}
        onClick={place ? () => props.onPlace(at) : undefined}
      >
        {card && <CardView card={card} cards={props.cards} className={classes} onClick={() => props.onCard(at)} onHover={props.onHover} />}
        {menu}
      </div>
    );
  }
  return (
    <div className={`slot ${props.openMenu === key ? "is-open" : ""}`} data-ref={`${at.controller}-${at.location}-${at.sequence}`}>
      {card && <CardView card={card} cards={props.cards} className={classes} onClick={() => props.onCard(at)} onHover={props.onHover} />}
      {menu}
    </div>
  );
}

function Pile(props: BoardProps & { label: string; count: number; top?: SeenCard; back?: boolean; onClick?: () => void; pile: string }) {
  return (
    <div data-pile={props.pile} className={`zone pile ${props.onClick && props.count ? "pile--open" : ""}`} onClick={props.count ? props.onClick : undefined}>
      {props.count > 0 && (props.back || !props.top
        ? <div className="card card--back" />
        : <CardView card={{ ...props.top, position: 1 }} cards={props.cards} onHover={props.onHover} />)}
      <div className="pile__label">{props.label} <b>{props.count}</b></div>
    </div>
  );
}
