/**
 * Fenêtre de choix de cartes hors du terrain (deck, cimetière, bannies, Extra Deck,
 * matériels Xyz…) : grandes images rangées par zone, clic pour choisir.
 * Elle peut être réduite pour regarder le terrain, puis rouverte.
 */
import { Maximize2, Minimize2 } from "lucide-react";
import { ICON } from "./icons.tsx";
import { OcgLocation, OcgMessageType, OcgPosition, OcgResponseType } from "@n1xx1/ocgcore-wasm";
import type { SelectRequest } from "../../players/Player.ts";
import { useEffect, useState, type ReactNode } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import { CardView } from "./CardView.tsx";
import type { CardRef, Selection } from "./interaction.ts";
import type { CardIndex } from "./text.ts";

type Option = CardRef & { code: number };

const ZONES: [number, string][] = [
  [OcgLocation.OVERLAY, "matériels Xyz"], [OcgLocation.DECK, "deck"], [OcgLocation.EXTRA, "Extra Deck"], [OcgLocation.GRAVE, "cimetière"],
  [OcgLocation.REMOVED, "cartes bannies"], [OcgLocation.HAND, "main"], [OcgLocation.MZONE, "terrain"],
  [OcgLocation.SZONE, "terrain"],
];

function zoneLabel(location: number, mine: boolean): string {
  const name = ZONES.find(([bit]) => location & bit)?.[1] ?? "autre";
  if (!mine) return `Adversaire — ${name}`;
  return name.startsWith("cartes") || name.startsWith("matériels") ? `Vos ${name}` : `Votre ${name}`;
}

export function PickModal({ request, title, options, picked, selection, cards, extra, coach, onPick, onRespond, onHover }: {
  request: SelectRequest;
  title: string;
  options: Option[];
  picked(i: number): boolean;
  /** État de la sélection (SELECT_CARD / TRIBUTE / SUM) ; null pour SELECT_UNSELECT_CARD. */
  selection: Selection | null;
  cards: CardIndex;
  /** Texte sous une carte (valeur pour une somme…). */
  extra?: (i: number) => ReactNode;
  /** Tutoriel : la carte attendue (elle brille, les autres s'effacent). */
  coach?: (i: number) => boolean;
  onPick(i: number): void;
  onRespond(r: DuelResponse): void;
  onHover(code: number | null): void;
}) {
  const [reduced, setReduced] = useState(false);
  useEffect(() => setReduced(false), [request]);

  // Regroupement par zone, dans l'ordre des zones puis des indices.
  const groups = new Map<string, number[]>();
  options.forEach((c, i) => {
    const key = zoneLabel(c.location, c.controller === request.player);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });

  const unselect = request.type === OcgMessageType.SELECT_UNSELECT_CARD ? request : null;
  const pickedCount = options.filter((_, i) => picked(i)).length;
  const progress = selection
    ? (selection.single ? "Cliquez sur une carte puis validez" : `Sélection : ${selection.progress}`)
    : unselect ? `${unselect.min === unselect.max ? unselect.min : `${unselect.min} à ${unselect.max}`} carte(s) — choisies : ${pickedCount}` : "";

  const buttons = (
    <>
      {selection && (
        <button className="btn btn--primary" disabled={!selection.ok} onClick={() => onRespond(selection.submit)}>Valider</button>
      )}
      {selection?.cancel && <button className="btn" onClick={() => onRespond(selection.cancel!)}>Annuler</button>}
      {unselect?.can_finish && (
        <button className="btn btn--primary" onClick={() => onRespond({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null })}>Terminer</button>
      )}
      {unselect?.can_cancel && !unselect.can_finish && (
        <button className="btn" onClick={() => onRespond({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null })}>Annuler</button>
      )}
    </>
  );

  if (reduced) {
    return (
      <div className="pickmodal__pill">
        <span>{title}</span>
        <button className="btn btn--primary" onClick={() => setReduced(false)}><Maximize2 {...ICON} />Revenir au choix</button>
      </div>
    );
  }

  return (
    <div className="pickmodal">
      <div className="pickmodal__box">
        <header className="pickmodal__head">
          <div>
            <h3>{title}</h3>
            <span className="pickmodal__progress">{progress}</span>
          </div>
          <button className="btn" onClick={() => setReduced(true)} title="Réduire pour regarder le terrain"><Minimize2 {...ICON} />Voir le terrain</button>
        </header>
        <div className="pickmodal__body">
          {[...groups].map(([label, indices]) => (
            <section key={label}>
              <h4 className="pickmodal__zone">{label} <small>{indices.length}</small></h4>
              <div className="pickmodal__cards">
                {indices.map((i) => {
                  const c = options[i]!;
                  const on = picked(i);
                  return (
                    <div key={i} className={`pickmodal__item ${coach ? (coach(i) ? "pickmodal__item--coach" : "pickmodal__item--muted") : ""}`}>
                      <CardView card={{ code: c.code, position: OcgPosition.FACEUP_ATTACK, attack: 0, defense: 0, level: 0 }} cards={cards}
                        className={on ? "is-selected" : "is-selectable"} onClick={() => onPick(i)} onHover={onHover} />
                      <span className="pickmodal__name" title={cards.get(c.code)?.name}>{cards.get(c.code)?.name ?? `#${c.code}`}</span>
                      {extra?.(i)}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <footer className="pickmodal__foot">{buttons}</footer>
      </div>
    </div>
  );
}
