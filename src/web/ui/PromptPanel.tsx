/** Panneau « à vous de jouer » : explique la demande en cours et propose les réponses. */
import { OcgLocation, OcgMessageType, OcgResponseType } from "@n1xx1/ocgcore-wasm";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { SelectRequest } from "../../players/Player.ts";
import type { Action, CardRef } from "./interaction.ts";
import { selectableCards } from "./interaction.ts";
import { cardName, describeEffect, hintText, POSITION_NAMES, type CardIndex } from "./text.ts";

export interface PromptPanelProps {
  request: SelectRequest | null;
  hint: number | null;
  retry: boolean;
  cards: CardIndex;
  globalActions: Action[];
  /** Indices choisis (SELECT_CARD / SELECT_TRIBUTE). */
  selected: number[];
  placesChosen: number;
  onToggle(index: number): void;
  onRespond(response: DuelResponse): void;
  onAutoPlace(): void;
  onHover(code: number | null): void;
}

const LOCATION_NAMES: Record<number, string> = {
  [OcgLocation.HAND]: "main", [OcgLocation.MZONE]: "terrain", [OcgLocation.SZONE]: "terrain",
  [OcgLocation.GRAVE]: "cimetière", [OcgLocation.REMOVED]: "bannie", [OcgLocation.DECK]: "deck",
  [OcgLocation.EXTRA]: "extra deck", [OcgLocation.OVERLAY]: "matériel",
};

export function PromptPanel(props: PromptPanelProps) {
  const { request: req, cards } = props;
  if (!req) {
    return <div className="prompt prompt--wait"><span className="spinner" /> L'IA réfléchit…</div>;
  }
  const yesNo = (type: OcgResponseType.SELECT_EFFECTYN | OcgResponseType.SELECT_YESNO) => (
    <div className="prompt__buttons">
      <button className="btn btn--primary" onClick={() => props.onRespond({ type, yes: true } as DuelResponse)}>Oui</button>
      <button className="btn" onClick={() => props.onRespond({ type, yes: false } as DuelResponse)}>Non</button>
    </div>
  );

  let title = "";
  let body: React.ReactNode = null;

  switch (req.type) {
    case OcgMessageType.SELECT_IDLECMD:
    case OcgMessageType.SELECT_BATTLECMD:
      title = req.type === OcgMessageType.SELECT_IDLECMD ? "Main Phase : à vous de jouer" : "Battle Phase : à vous de jouer";
      body = (
        <>
          <p className="prompt__help">Cliquez sur une carte en surbrillance pour voir ses actions.</p>
          <div className="prompt__buttons">
            {props.globalActions.map((a, i) => (
              <button key={i} className={`btn btn--${a.tone ?? "neutral"}`} onClick={() => props.onRespond(a.response)}>{a.label}</button>
            ))}
          </div>
        </>
      );
      break;

    case OcgMessageType.SELECT_EFFECTYN:
      title = `Activer l'effet de « ${cardName(req.code, cards)} » ?`;
      body = <>{effectText(req.description, req.code, cards)}{yesNo(OcgResponseType.SELECT_EFFECTYN)}</>;
      break;

    case OcgMessageType.SELECT_YESNO:
      title = describeEffect(req.description, cards, "Confirmer ?");
      body = yesNo(OcgResponseType.SELECT_YESNO);
      break;

    case OcgMessageType.SELECT_OPTION:
      title = hintText(props.hint, "Choisissez une option");
      body = (
        <div className="prompt__buttons prompt__buttons--col">
          {req.options.map((o, i) => (
            <button key={i} className="btn" onClick={() => props.onRespond({ type: OcgResponseType.SELECT_OPTION, index: i })}>
              {describeEffect(o, cards, `Option ${i + 1}`)}
            </button>
          ))}
        </div>
      );
      break;

    case OcgMessageType.SELECT_POSITION:
      title = `Position de « ${cardName(req.code, cards)} »`;
      body = (
        <div className="prompt__buttons">
          {POSITION_NAMES.filter(([p]) => req.positions & p).map(([p, label]) => (
            <button key={p} className="btn" onClick={() => props.onRespond({ type: OcgResponseType.SELECT_POSITION, position: p })}>{label}</button>
          ))}
        </div>
      );
      break;

    case OcgMessageType.SELECT_PLACE:
    case OcgMessageType.SELECT_DISFIELD:
      title = hintText(props.hint, req.count > 1 ? `Choisissez ${req.count} zones` : "Choisissez une zone");
      body = (
        <>
          <p className="prompt__help">Cliquez sur une zone en surbrillance{req.count > 1 ? ` (${props.placesChosen}/${req.count})` : ""}.</p>
          <div className="prompt__buttons"><button className="btn" onClick={props.onAutoPlace}>Au plus simple</button></div>
        </>
      );
      break;

    case OcgMessageType.SELECT_CHAIN:
      title = req.forced ? "Vous devez activer un effet" : "Enchaîner ?";
      body = (
        <>
          <CardList {...props} options={selectableCards(req) ?? []} render={(c, i) => (
            <button className="btn btn--primary btn--small" onClick={() => props.onRespond({ type: OcgResponseType.SELECT_CHAIN, index: i })}>
              {effectLabel(req.selects[i]!.description, cards)}
            </button>
          )} />
          {!req.forced && (
            <div className="prompt__buttons">
              <button className="btn" onClick={() => props.onRespond({ type: OcgResponseType.SELECT_CHAIN, index: null })}>Ne pas enchaîner</button>
            </div>
          )}
        </>
      );
      break;

    case OcgMessageType.SELECT_UNSELECT_CARD: {
      const options = selectableCards(req) ?? [];
      title = hintText(props.hint, "Choisissez une carte");
      body = (
        <>
          <p className="prompt__help">{req.min === req.max ? `${req.min} carte(s)` : `De ${req.min} à ${req.max} cartes`} au total — déjà choisies : {req.unselect_cards.length}</p>
          <CardList {...props} options={options} picked={(i) => i >= req.select_cards.length} onPick={(i) =>
            props.onRespond({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: i })} />
          <div className="prompt__buttons">
            {req.can_finish && <button className="btn btn--primary" onClick={() => props.onRespond({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null })}>Terminer</button>}
            {req.can_cancel && !req.can_finish && <button className="btn" onClick={() => props.onRespond({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null })}>Annuler</button>}
          </div>
        </>
      );
      break;
    }

    case OcgMessageType.SELECT_CARD:
    case OcgMessageType.SELECT_TRIBUTE: {
      const options = selectableCards(req) ?? [];
      const weight = props.selected.reduce((s, i) => s + (options[i]?.weight ?? 1), 0);
      const ok = req.type === OcgMessageType.SELECT_TRIBUTE
        ? weight >= req.min && props.selected.length <= req.max
        : props.selected.length >= req.min && props.selected.length <= req.max;
      const rtype = req.type === OcgMessageType.SELECT_CARD ? OcgResponseType.SELECT_CARD : OcgResponseType.SELECT_TRIBUTE;
      title = hintText(props.hint, req.type === OcgMessageType.SELECT_TRIBUTE ? "Choisissez les Tributs" : "Choisissez");
      body = (
        <>
          <p className="prompt__help">{req.min === req.max ? `${req.min} carte(s)` : `De ${req.min} à ${req.max} cartes`} — sélection : {props.selected.length}</p>
          <CardList {...props} options={options} picked={(i) => props.selected.includes(i)} onPick={props.onToggle} />
          <div className="prompt__buttons">
            <button className="btn btn--primary" disabled={!ok}
              onClick={() => props.onRespond({ type: rtype, indicies: [...props.selected].sort((a, b) => a - b) } as DuelResponse)}>Valider</button>
            {req.can_cancel && <button className="btn" onClick={() => props.onRespond({ type: rtype, indicies: null } as DuelResponse)}>Annuler</button>}
          </div>
        </>
      );
      break;
    }

    default:
      title = "Demande non gérée";
  }

  return (
    <div className="prompt">
      {props.retry && <div className="prompt__retry">Choix refusé par le moteur, recommencez.</div>}
      <h3 className="prompt__title">{title}</h3>
      {body}
    </div>
  );
}

function effectText(desc: bigint, code: number, cards: CardIndex) {
  const text = describeEffect(desc, cards, "");
  return <p className="prompt__help">{text || cards.get(code)?.desc}</p>;
}

function effectLabel(desc: bigint, cards: CardIndex): string {
  const text = describeEffect(desc, cards, "");
  return text ? `Activer — ${text}` : "Activer";
}

interface CardListProps extends PromptPanelProps {
  options: (CardRef & { code: number })[];
  picked?: (index: number) => boolean;
  onPick?: (index: number) => void;
  render?: (card: CardRef & { code: number }, index: number) => React.ReactNode;
}

function CardList({ options, picked, onPick, render, cards, onHover, request }: CardListProps) {
  return (
    <ul className="cardlist">
      {options.map((c, i) => (
        <li key={i}
          className={`cardlist__item ${picked?.(i) ? "is-picked" : ""} ${onPick ? "is-clickable" : ""}`}
          onClick={onPick ? () => onPick(i) : undefined}
          onMouseEnter={() => onHover(c.code)} onMouseLeave={() => onHover(null)}>
          <span className="cardlist__name">{cardName(c.code, cards)}</span>
          <span className="cardlist__where">{LOCATION_NAMES[c.location] ?? ""}{request && c.controller !== request.player ? " adverse" : ""}</span>
          {render?.(c, i)}
        </li>
      ))}
    </ul>
  );
}
