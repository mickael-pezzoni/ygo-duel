/** Panneau « à vous de jouer » : explique la demande en cours et propose les réponses. */
import { Wand2 } from "lucide-react";
import { ActionLabel, ICON } from "./icons.tsx";
import { OcgLocation, OcgMessageType, OcgResponseType, ocgAttributeParse, ocgRaceParse } from "@n1xx1/ocgcore-wasm";
import { useMemo, useState } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { SelectRequest } from "../../players/Player.ts";
import type { Action, CardRef } from "./interaction.ts";
import { selectableCards, selectionState } from "./interaction.ts";
import { isAtLeastMode, isValidSum, currentSum } from "../../players/sumSelect.ts";
import { ATTRIBUTES, cardName, describeEffect, hintText, POSITION_NAMES, RACES, type CardIndex } from "./text.ts";
import { CardView } from "./CardView.tsx";

export interface PromptPanelProps {
  request: SelectRequest | null;
  /** Change à chaque nouvelle demande (remet à zéro les choix en cours). */
  requestId: number;
  hint: number | null;
  retry: boolean;
  cards: CardIndex;
  globalActions: Action[];
  /** ANNOUNCE_CARD : noms déclarables. */
  choices: { code: number; name: string }[];
  /** Indices choisis (SELECT_CARD / SELECT_TRIBUTE). */
  selected: number[];
  placesChosen: number;
  onToggle(index: number): void;
  onRespond(response: DuelResponse): void;
  /** Bouton global (changement de phase…). */
  onGlobal(action: Action): void;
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
          <p className="prompt__help">Jouez une carte en surbrillance, ou changez de phase sous le terrain.</p>
          <div className="prompt__buttons">
            {props.globalActions.map((a, i) => (
              <button key={i} className={`btn btn--${a.tone ?? "neutral"}`} onClick={() => props.onGlobal(a)}><ActionLabel label={a.label} /></button>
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
        <div className="positions">
          {POSITION_NAMES.filter(([p]) => req.positions & p).map(([p, label]) => (
            <button key={p} className="positions__opt" title={label}
              onClick={() => props.onRespond({ type: OcgResponseType.SELECT_POSITION, position: p })}>
              <span className="positions__slot">
                <CardView card={{ code: req.code, position: p, attack: 0, defense: 0, level: 0 }} cards={cards} onHover={props.onHover} />
              </span>
              <span className="positions__label">{label}</span>
            </button>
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
          <div className="prompt__buttons"><button className="btn" onClick={props.onAutoPlace}><Wand2 {...ICON} />Au plus simple</button></div>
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
      const sel = selectionState(req, props.selected)!;
      title = hintText(props.hint, req.type === OcgMessageType.SELECT_TRIBUTE ? "Choisissez les Tributs" : "Choisissez");
      body = (
        <>
          <p className="prompt__help">
            {sel.single ? "Cliquez sur la carte (sur le terrain ou ci-dessous)." : `Sélection : ${sel.progress} — cliquez sur les cartes puis validez.`}
          </p>
          <CardList {...props} options={options} picked={(i) => props.selected.includes(i)} onPick={props.onToggle} />
          <div className="prompt__buttons">
            {!sel.single && <button className="btn btn--primary" disabled={!sel.ok} onClick={() => props.onRespond(sel.submit)}>Valider</button>}
            {sel.cancel && <button className="btn" onClick={() => props.onRespond(sel.cancel!)}>Annuler</button>}
          </div>
        </>
      );
      break;
    }

    case OcgMessageType.SELECT_SUM: {
      const options = selectableCards(req) ?? [];
      const atLeast = isAtLeastMode(req);
      const ok = isValidSum(req, props.selected);
      const value = (amount: number) => (amount >>> 16 ? `${amount & 0xffff} ou ${amount >>> 16}` : `${amount & 0xffff}`);
      title = hintText(props.hint, "Choisissez les cartes");
      body = (
        <>
          <p className="prompt__help">
            Total {atLeast ? "d'au moins" : "exactement égal à"} <b>{req.amount}</b> — actuel : <b>{currentSum(req, props.selected)}</b>
            {!atLeast && req.max > 0 && ` (${req.min === req.max ? req.min : `${req.min} à ${req.max}`} carte(s))`}
          </p>
          {req.selects_must.length > 0 && (
            <p className="prompt__help">Déjà compté{req.selects_must.length > 1 ? "s" : ""} : {req.selects_must.map((c) => `${cardName(c.code, cards)} (${value(c.amount)})`).join(", ")}</p>
          )}
          <CardList {...props} options={options} picked={(i) => props.selected.includes(i)} onPick={props.onToggle}
            render={(_, i) => <span className="cardlist__value">{value(req.selects[i]!.amount)}</span>} />
          <div className="prompt__buttons">
            <button className="btn btn--primary" disabled={!ok}
              onClick={() => props.onRespond({ type: OcgResponseType.SELECT_SUM, indicies: [...props.selected].sort((a, b) => a - b) })}>Valider</button>
          </div>
        </>
      );
      break;
    }

    case OcgMessageType.ANNOUNCE_NUMBER:
      title = hintText(props.hint, "Déclarez un nombre");
      body = (
        <div className="prompt__buttons">
          {req.options.map((n, i) => (
            <button key={i} className="btn" onClick={() => props.onRespond({ type: OcgResponseType.ANNOUNCE_NUMBER, value: i })}>{String(n)}</button>
          ))}
        </div>
      );
      break;

    case OcgMessageType.ANNOUNCE_RACE:
    case OcgMessageType.ANNOUNCE_ATTRIB:
      title = req.type === OcgMessageType.ANNOUNCE_RACE
        ? `Déclarez ${req.count > 1 ? `${req.count} Types` : "un Type"} de monstre`
        : `Déclarez ${req.count > 1 ? `${req.count} Attributs` : "un Attribut"}`;
      body = <AnnounceFlags key={props.requestId} request={req} onRespond={props.onRespond} />;
      break;

    case OcgMessageType.ANNOUNCE_CARD:
      title = hintText(props.hint, "Déclarez un nom de carte");
      body = <AnnounceCard key={props.requestId} choices={props.choices} onRespond={props.onRespond} onHover={props.onHover} />;
      break;

    case OcgMessageType.SELECT_COUNTER:
      title = `Retirez ${req.count} compteur${req.count > 1 ? "s" : ""}`;
      body = <CounterPicker key={props.requestId} request={req} cards={cards} onRespond={props.onRespond} />;
      break;

    case OcgMessageType.ROCK_PAPER_SCISSORS:
      title = "Pierre, feuille, ciseaux";
      body = (
        <div className="prompt__buttons">
          {(["Pierre", "Feuille", "Ciseaux"] as const).map((label, i) => (
            <button key={label} className="btn" onClick={() => props.onRespond({ type: OcgResponseType.ROCK_PAPER_SCISSORS, value: [2, 3, 1][i] as 1 | 2 | 3 })}>{label}</button>
          ))}
        </div>
      );
      break;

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
          data-code={c.code} onMouseEnter={() => onHover(c.code)} onMouseLeave={() => onHover(null)}>
          <span className="cardlist__name">{cardName(c.code, cards)}</span>
          <span className="cardlist__where">{LOCATION_NAMES[c.location] ?? ""}{request && c.controller !== request.player ? " adverse" : ""}</span>
          {render?.(c, i)}
        </li>
      ))}
    </ul>
  );
}

type FlagsRequest = Extract<SelectRequest, { type: OcgMessageType.ANNOUNCE_RACE | OcgMessageType.ANNOUNCE_ATTRIB }>;

/** Choix de Types ou d'Attributs (exactement `count`). */
function AnnounceFlags({ request, onRespond }: { request: FlagsRequest; onRespond(r: DuelResponse): void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const race = request.type === OcgMessageType.ANNOUNCE_RACE;
  const flags: number[] = race ? ocgRaceParse(request.available).map(Number) : ocgAttributeParse(request.available).map(Number);
  const label = (f: number) => (race ? RACES.find(([bit]) => bit === f)?.[1] : ATTRIBUTES[f]) ?? `#${f.toString(16)}`;
  const toggle = (f: number) => setPicked((p) => p.includes(f) ? p.filter((x) => x !== f) : p.length < request.count ? [...p, f] : request.count === 1 ? [f] : p);
  const submit = () => onRespond(race
    ? { type: OcgResponseType.ANNOUNCE_RACE, races: picked.map((f) => BigInt(f)) } as DuelResponse
    : { type: OcgResponseType.ANNOUNCE_ATTRIB, attributes: picked } as DuelResponse);
  return (
    <>
      <div className="prompt__buttons prompt__buttons--wrap">
        {flags.map((f) => (
          <button key={f} className={`btn btn--small ${picked.includes(f) ? "btn--primary" : ""}`} onClick={() => toggle(f)}>{label(f)}</button>
        ))}
      </div>
      <div className="prompt__buttons">
        <button className="btn btn--primary" disabled={picked.length !== request.count} onClick={submit}>Valider</button>
      </div>
    </>
  );
}

/** Recherche d'un nom de carte parmi les cartes déclarables. */
function AnnounceCard({ choices, onRespond, onHover }: { choices: { code: number; name: string }[]; onRespond(r: DuelResponse): void; onHover(code: number | null): void }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? choices.filter((c) => c.name.toLowerCase().includes(q)) : choices).slice(0, 60);
  }, [choices, query]);
  return (
    <>
      <input className="prompt__search" autoFocus placeholder={`Rechercher parmi ${choices.length} cartes…`}
        value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="cardlist">
        {shown.map((c) => (
          <li key={c.code} className="cardlist__item is-clickable" onClick={() => onRespond({ type: OcgResponseType.ANNOUNCE_CARD, card: c.code })}
            data-code={c.code} onMouseEnter={() => onHover(c.code)} onMouseLeave={() => onHover(null)}>
            <span className="cardlist__name">{c.name}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

type CounterRequest = Extract<SelectRequest, { type: OcgMessageType.SELECT_COUNTER }>;

/** Répartition des compteurs à retirer entre les cartes qui en portent. */
function CounterPicker({ request, cards, onRespond }: { request: CounterRequest; cards: CardIndex; onRespond(r: DuelResponse): void }) {
  const [counts, setCounts] = useState(() => request.cards.map(() => 0));
  const total = counts.reduce((s, n) => s + n, 0);
  const change = (i: number, d: number) => setCounts((c) => c.map((n, j) => (j === i ? Math.max(0, Math.min(request.cards[i]!.count, n + d)) : n)));
  return (
    <>
      <ul className="cardlist">
        {request.cards.map((c, i) => (
          <li key={i} className="cardlist__item">
            <span className="cardlist__name">{cardName(c.code, cards)} ({c.count})</span>
            <span className="cardlist__counter">
              <button className="btn btn--small" onClick={() => change(i, -1)}>−</button>
              <b>{counts[i]}</b>
              <button className="btn btn--small" disabled={total >= request.count} onClick={() => change(i, 1)}>+</button>
            </span>
          </li>
        ))}
      </ul>
      <div className="prompt__buttons">
        <button className="btn btn--primary" disabled={total !== request.count}
          onClick={() => onRespond({ type: OcgResponseType.SELECT_COUNTER, counters: counts })}>Valider</button>
      </div>
    </>
  );
}
