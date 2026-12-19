/**
 * Menu d'une pile du plateau (Extra Deck, Cimetière, bannies, Deck) : les cartes de la pile qui peuvent agir
 * maintenant (Invocation depuis l'Extra Deck, effet depuis le Cimetière…), chacune avec ses boutons.
 * Survol d'une ligne : la fiche de la carte s'affiche, comme pour une carte du terrain.
 */
import { OcgLocation, OcgResponseType, OcgType, SelectIdleCMDAction } from "@n1xx1/ocgcore-wasm";
import { ActionLabel } from "./icons.tsx";
import { Pic } from "./Pic.tsx";
import { pictureUrl, usePictures } from "./pictures.ts";
import { cardName, type CardIndex } from "./text.ts";
import type { Action } from "./interaction.ts";
import type { CardMeta } from "../protocol.ts";

const TITLES: Record<number, string> = {
  [OcgLocation.EXTRA]: "Invocation depuis l'Extra Deck",
  [OcgLocation.GRAVE]: "Depuis le Cimetière",
  [OcgLocation.REMOVED]: "Depuis les cartes bannies",
  [OcgLocation.DECK]: "Depuis le Deck",
};
const SHOW_ALL: Record<number, string> = {
  [OcgLocation.EXTRA]: "Voir tout l'Extra Deck",
  [OcgLocation.GRAVE]: "Voir tout le Cimetière",
  [OcgLocation.REMOVED]: "Voir toutes les cartes bannies",
};

/** « Synchro · Niv. 8 · 2500 / 2000 », « Lien 3 · 2300 ATK », « Magie Rapide »… */
function infoLine(c: CardMeta | undefined): string {
  if (!c) return "";
  const t = c.type;
  if (t & OcgType.SPELL) return "Magie";
  if (t & OcgType.TRAP) return "Piège";
  if (t & OcgType.LINK) return `Lien ${c.level} · ${c.attack} ATK`;
  const kind = t & OcgType.FUSION ? "Fusion " : t & OcgType.SYNCHRO ? "Synchro " : t & OcgType.XYZ ? "Xyz " : t & OcgType.RITUAL ? "Rituel " : "";
  const stars = t & OcgType.XYZ ? `Rang ${c.level}` : `Niv. ${c.level}`;
  return `${kind ? `${kind}· ` : ""}${stars} · ${c.attack} / ${c.defense}`;
}

/** Libellé court du bouton : « Invoquer » pour une Invocation depuis l'Extra Deck. */
function verbOf(a: Action, location: number): string {
  const r = a.response;
  if (location === OcgLocation.EXTRA && r.type === OcgResponseType.SELECT_IDLECMD && r.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON) return "Invoquer";
  return a.verb ?? a.label;
}

export function PileMenu({ location, actions, count, cards, align, onAction, onHover, onShowAll }: {
  location: number;
  actions: Action[];
  /** Nombre de cartes de la pile. */
  count: number;
  cards: CardIndex;
  /** Côté où s'étend le menu (il reste dans l'écran pour les piles des bords). */
  align: "left" | "right";
  onAction(a: Action): void;
  onHover(code: number | null): void;
  /** Ouvre la pile entière (absent pour le Deck). */
  onShowAll?: () => void;
}) {
  const pictures = usePictures();
  // Une ligne par carte (une carte peut avoir plusieurs actions).
  const rows = new Map<number, Action[]>();
  for (const a of actions) {
    const seq = a.from?.sequence ?? -1;
    rows.set(seq, [...(rows.get(seq) ?? []), a]);
  }
  return (
    <div className={`menu menu--up pxpilemenu pxpilemenu--${align}`} onClick={(e) => e.stopPropagation()}>
      <h4 className="pxpilemenu__title">{TITLES[location] ?? "Cartes jouables"}</h4>
      <div className="pxpilemenu__list">
        {[...rows.values()].map((list) => {
          const code = list[0]!.code ?? 0;
          const meta = cards.get(code);
          return (
            <div key={`${list[0]!.from?.sequence}`} className="pxpilemenu__row" data-code={code || undefined}
              onMouseEnter={() => code && onHover(code)} onMouseLeave={() => onHover(null)}>
              {pictures && code ? <Pic className="pxpilemenu__pic" src={pictureUrl(code)} /> : <span className="pxpilemenu__pic" />}
              <span className="pxpilemenu__text">
                <b>{cardName(code, cards)}</b>
                <small>{infoLine(meta)}</small>
              </span>
              <span className="pxpilemenu__acts">
                {list.map((a, i) => (
                  <button key={i} className="btn btn--primary" onClick={() => { onHover(null); onAction(a); }}>
                    <ActionLabel label={verbOf(a, location)} />
                  </button>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      {onShowAll && (
        <button className="pxpilemenu__all" onClick={() => onShowAll()}>{SHOW_ALL[location]} ({count})</button>
      )}
    </div>
  );
}
