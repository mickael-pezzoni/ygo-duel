/** Application : écran de préparation, puis duel (plateau + panneau latéral). */
import { OcgLocation, OcgMessageType, OcgPhase, OcgResponseType, type SelectFieldPlace } from "@n1xx1/ocgcore-wasm";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { PlayerKind } from "../../players/createPlayer.ts";
import type { BoardState, CardMeta, DeckInfo, LogEntry, StartOptions } from "../protocol.ts";
import { Board, type PileKind } from "./Board.tsx";
import { CardView } from "./CardView.tsx";
import { commandActions, refKey, selectableCards, selectablePlaces, type Action, type CardRef } from "./interaction.ts";
import { PromptPanel } from "./PromptPanel.tsx";
import { isMonster, typeLine, type CardIndex } from "./text.ts";
import { useDuel } from "./useDuel.ts";
import { deckFromYdk, loadCustomDecks, saveCustomDecks } from "./customDecks.ts";
import { PicturesContext, loadPicturesSetting, missingPictures, pictureUrl, savePicturesSetting, usePictures } from "./pictures.ts";

const SPEEDS = [
  { label: "Lente", delay: 1100 },
  { label: "Normale", delay: 550 },
  { label: "Rapide", delay: 150 },
  { label: "Instantanée", delay: 0 },
];

export function App() {
  const { state, start, respond, setDelay, backToSetup } = useDuel();
  const [speed, setSpeed] = useState(1);
  const [manualZones, setManualZones] = useState(false);
  const [pictures, setPictures] = useState(loadPicturesSetting);
  const lastOptions = useRef<StartOptions | null>(null);

  const launch = (options: Omit<StartOptions, "seed" | "aiDelay">) => {
    const full = { ...options, seed: Math.floor(Math.random() * 2 ** 31), aiDelay: SPEEDS[speed]!.delay };
    lastOptions.current = full;
    start(full);
  };

  return (
    <PicturesContext.Provider value={pictures}>
    <div className="app">
      <header className="topbar">
        <h1>Duel <span>contre l'IA</span></h1>
        {(state.status === "playing" || state.status === "ended") && (
          <div className="topbar__tools">
            <label>Vitesse de l'IA
              <select value={speed} onChange={(e) => { const i = Number(e.target.value); setSpeed(i); setDelay(SPEEDS[i]!.delay); }}>
                {SPEEDS.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={pictures} onChange={(e) => { setPictures(e.target.checked); savePicturesSetting(e.target.checked); }} />
              Images
            </label>
            <label title="Sinon les cartes sont placées automatiquement, du centre vers les bords">
              <input type="checkbox" checked={manualZones} onChange={(e) => setManualZones(e.target.checked)} />
              Choisir les zones
            </label>
            <button className="btn" onClick={backToSetup}>Nouveau duel</button>
          </div>
        )}
      </header>

      {state.status === "loading" && <div className="center"><span className="spinner" /> Chargement du moteur et des cartes…</div>}
      {state.status === "error" && <div className="center error">⚠ {state.error}</div>}
      {state.status === "setup" && <Setup decks={state.decks} loadMs={state.loadMs} error={state.setupError} onStart={launch} />}
      {(state.status === "playing" || state.status === "ended") && (
        <Duel
          manualZones={manualZones}
          state={state}
          respond={respond}
          onReplay={() => lastOptions.current && launch(lastOptions.current)}
          onSetup={backToSetup}
        />
      )}
    </div>
    </PicturesContext.Provider>
  );
}

function Setup({ decks: builtIn, loadMs, error, onStart }: {
  decks: DeckInfo[];
  loadMs: number;
  error: string | null;
  onStart(options: Omit<StartOptions, "seed" | "aiDelay">): void;
}) {
  const [custom, setCustom] = useState<DeckInfo[]>(loadCustomDecks);
  const all = [...builtIn, ...custom];
  const [myDeck, setMyDeck] = useState(builtIn[0]?.id ?? "");
  const [oppDeck, setOppDeck] = useState(builtIn[1]?.id ?? builtIn[0]?.id ?? "");
  const [first, setFirst] = useState<"yes" | "no" | "random">("random");
  const [ai, setAi] = useState<PlayerKind>("heuristic");
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const addDecks = (added: DeckInfo[]) => {
    const next = [...custom, ...added];
    setCustom(next);
    saveCustomDecks(next);
    if (added[0]) setMyDeck(added[0].id);
    setImportMsg(added.map((d) => `« ${d.name} » ajouté (${d.main.length} cartes${d.extra.length ? ` + ${d.extra.length} Extra` : ""})`).join(" · "));
  };
  const removeDeck = (id: string) => {
    const next = custom.filter((d) => d.id !== id);
    setCustom(next);
    saveCustomDecks(next);
    if (myDeck === id) setMyDeck(builtIn[0]?.id ?? "");
    if (oppDeck === id) setOppDeck(builtIn[0]?.id ?? "");
  };
  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const added: DeckInfo[] = [];
    const rejected: string[] = [];
    for (const file of Array.from(files)) {
      const deck = deckFromYdk(file.name.replace(/\.ydk$/i, ""), await file.text());
      if (deck) added.push(deck); else rejected.push(file.name);
    }
    if (added.length) addDecks(added);
    if (rejected.length) setImportMsg(`Aucune carte trouvée dans : ${rejected.join(", ")}`);
  };
  const importPaste = () => {
    const deck = deckFromYdk(pasteName.trim() || "Deck collé", pasteText);
    if (!deck) { setImportMsg("Aucune carte trouvée : collez le contenu d'un fichier .ydk (une carte par ligne)."); return; }
    addDecks([deck]);
    setPasteText("");
    setPasteName("");
  };
  const toChoice = (id: string) => {
    const d = all.find((x) => x.id === id) ?? all[0]!;
    return { name: d.name, main: d.main, extra: d.extra };
  };
  const deckOptions = (
    <>
      <optgroup label="Decks fournis">
        {builtIn.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
      </optgroup>
      {custom.length > 0 && (
        <optgroup label="Mes decks">
          {custom.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
        </optgroup>
      )}
    </>
  );
  const sizeWarning = (id: string) => {
    const n = all.find((d) => d.id === id)?.main.length ?? 40;
    return n < 40 || n > 60 ? <small className="warn">{n} cartes (un deck fait 40 à 60 cartes)</small> : null;
  };

  return (
    <div className="setup">
      <h2>Préparer le duel</h2>
      <div className="setup__grid">
        <label>Votre deck
          <select value={myDeck} onChange={(e) => setMyDeck(e.target.value)}>{deckOptions}</select>
          {sizeWarning(myDeck)}
        </label>
        <label>Deck de l'IA
          <select value={oppDeck} onChange={(e) => setOppDeck(e.target.value)}>{deckOptions}</select>
          {sizeWarning(oppDeck)}
        </label>
        <label>Qui commence ?
          <select value={first} onChange={(e) => setFirst(e.target.value as typeof first)}>
            <option value="random">Tirage au sort</option>
            <option value="yes">Moi</option>
            <option value="no">L'IA</option>
          </select>
        </label>
        <label>Niveau de l'IA
          <select value={ai} onChange={(e) => setAi(e.target.value as PlayerKind)}>
            <option value="heuristic">Heuristique</option>
            <option value="random">Aléatoire (débutant)</option>
          </select>
        </label>
      </div>
      {error && <p className="setup__error">⚠ {error}</p>}
      <button className="btn btn--primary btn--big" onClick={() => onStart({
        myDeck: toChoice(myDeck), oppDeck: toChoice(oppDeck), ai,
        goFirst: first === "random" ? Math.random() < 0.5 : first === "yes",
      })}>Lancer le duel</button>

      <details className="import">
        <summary>Importer un deck (.ydk)</summary>
        <p className="setup__note">Format EDOPro / YGOPro, exportable depuis la plupart des éditeurs de decks (ygoprodeck…).</p>
        <label className="btn import__file">
          Choisir des fichiers .ydk…
          <input type="file" accept=".ydk,text/plain" multiple onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
        </label>
        <div className="import__paste">
          <input type="text" placeholder="Nom du deck" value={pasteName} onChange={(e) => setPasteName(e.target.value)} />
          <textarea placeholder={"#main\n89631139\n89631139\n…\n#extra\n…"} rows={4} value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
          <button className="btn" onClick={importPaste} disabled={!pasteText.trim()}>Ajouter le deck collé</button>
        </div>
        {importMsg && <p className="setup__note">{importMsg}</p>}
        {custom.length > 0 && (
          <ul className="import__list">
            {custom.map((d) => (
              <li key={d.id}>
                <span>{d.name}</span><small>{d.main.length} cartes{d.extra.length ? ` + ${d.extra.length} Extra` : ""}</small>
                <button className="btn btn--small" onClick={() => removeDeck(d.id)}>Supprimer</button>
              </li>
            ))}
          </ul>
        )}
      </details>
      <p className="setup__note">Moteur ocgcore (EDOPro) chargé en {loadMs} ms · règles Master Rule 5</p>
    </div>
  );
}

function Duel({ state, respond, onReplay, onSetup, manualZones }: {
  manualZones: boolean;
  state: ReturnType<typeof useDuel>["state"];
  respond(response: DuelResponse): void;
  onReplay(): void;
  onSetup(): void;
}) {
  const { board, request, cards } = state;
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [places, setPlaces] = useState<SelectFieldPlace[]>([]);
  const [pile, setPile] = useState<{ player: 0 | 1; kind: PileKind } | null>(null);

  // Nouvelle demande : on repart de zéro.
  useEffect(() => { setOpenMenu(null); setSelected([]); setPlaces([]); }, [state.requestId]);

  const commands = useMemo(() => (request ? commandActions(request, cards) : null), [request, cards]);
  const options = useMemo(() => (request ? selectableCards(request) : null), [request]);
  const freePlaces = useMemo(() => (request ? selectablePlaces(request) : null), [request]);

  const selectable = useMemo(() => {
    const m = new Map<string, "selectable" | "selected">();
    options?.forEach((c, i) => {
      const picked = request?.type === OcgMessageType.SELECT_UNSELECT_CARD
        ? i >= request.select_cards.length : selected.includes(i);
      m.set(refKey(c), picked ? "selected" : "selectable");
    });
    return m;
  }, [options, selected, request]);

  const placeMap = useMemo(() => {
    const m = new Map<string, "free" | "chosen">();
    freePlaces?.forEach((p) => m.set(refKey({ controller: p.player, location: p.location, sequence: p.sequence }),
      places.some((q) => q.player === p.player && q.location === p.location && q.sequence === p.sequence) ? "chosen" : "free"));
    return m;
  }, [freePlaces, places]);

  const send = (response: DuelResponse) => { setOpenMenu(null); respond(response); };

  const toggle = (i: number) => {
    if (!request) return;
    if (request.type === OcgMessageType.SELECT_UNSELECT_CARD) return send({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: i });
    if (request.type === OcgMessageType.SELECT_CHAIN) return send({ type: OcgResponseType.SELECT_CHAIN, index: i });
    const max = request.type === OcgMessageType.SELECT_CARD || request.type === OcgMessageType.SELECT_TRIBUTE ? request.max : 1;
    setSelected((s) => s.includes(i) ? s.filter((x) => x !== i) : max === 1 ? [i] : s.length < max ? [...s, i] : s);
  };

  const pickPlace = (place: SelectFieldPlace) => {
    if (!request || (request.type !== OcgMessageType.SELECT_PLACE && request.type !== OcgMessageType.SELECT_DISFIELD)) return;
    const same = (q: SelectFieldPlace) => q.player === place.player && q.location === place.location && q.sequence === place.sequence;
    const next = places.some(same) ? places.filter((q) => !same(q)) : [...places, place];
    if (next.length >= request.count) {
      const type = request.type === OcgMessageType.SELECT_PLACE ? OcgResponseType.SELECT_PLACE : OcgResponseType.SELECT_DISFIELD;
      send({ type, places: next.slice(0, request.count) } as DuelResponse);
    } else setPlaces(next);
  };

  const autoPlace = () => {
    if (!request || !freePlaces || (request.type !== OcgMessageType.SELECT_PLACE && request.type !== OcgMessageType.SELECT_DISFIELD)) return;
    // Zones du joueur d'abord (ou de l'adversaire pour rendre une zone inutilisable), du centre vers les bords.
    const mineFirst = request.type === OcgMessageType.SELECT_PLACE;
    const sorted = [...freePlaces].sort((a, b) =>
      (Number((a.player === request.player) !== mineFirst) - Number((b.player === request.player) !== mineFirst))
      || Math.abs(a.sequence - 2) - Math.abs(b.sequence - 2));
    const type = request.type === OcgMessageType.SELECT_PLACE ? OcgResponseType.SELECT_PLACE : OcgResponseType.SELECT_DISFIELD;
    send({ type, places: sorted.slice(0, request.count) } as DuelResponse);
  };

  // Placement automatique de nos propres cartes (les choix de zone adverse restent manuels).
  useEffect(() => {
    if (manualZones || request?.type !== OcgMessageType.SELECT_PLACE || !freePlaces?.length) return;
    if (freePlaces.every((p) => p.player === request.player)) autoPlace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.requestId, manualZones]);

  const onCard = (ref: CardRef) => {
    const key = refKey(ref);
    const idx = options?.findIndex((c) => refKey(c) === key) ?? -1;
    if (idx >= 0) return toggle(idx);
    if (commands?.byCard.get(key)?.length) setOpenMenu((m) => (m === key ? null : key));
    else setOpenMenu(null);
    // Clic sur une carte connue : on fige son détail.
    const side = board?.players[ref.controller as 0 | 1];
    const card = ref.location === OcgLocation.HAND ? side?.hand[ref.sequence]
      : ref.location === OcgLocation.MZONE ? side?.mzone[ref.sequence] : side?.szone[ref.sequence];
    if (card?.code) setPinned(card.code);
  };

  if (!board) return <div className="center"><span className="spinner" /> Mélange des decks…</div>;

  const shown = hover ?? pinned;
  const me = board.me;
  const opp = (1 - me) as 0 | 1;
  const myTurn = board.turnPlayer === me;

  const prompt = state.status === "playing" ? (
    <PromptPanel
      request={request} hint={state.hint} retry={state.retry} cards={cards}
      globalActions={commands?.global ?? []} selected={selected} placesChosen={places.length}
      onToggle={toggle} onRespond={send} onAutoPlace={autoPlace} onHover={setHover}
    />
  ) : null;

  return (
    <div className="duel" onClick={(e) => { if ((e.target as HTMLElement).closest(".card, .menu") === null) setOpenMenu(null); }}>
      <div className="rail">
        <LpBox label="IA" lp={board.players[opp].lp} active={!myTurn} hand={board.players[opp].hand.length} />
        <PhaseStrip phase={board.phase} turn={board.turn} myTurn={myTurn} />
        <LpBox label="Vous" lp={board.players[me].lp} active={myTurn} />
      </div>
      <main className="duel__board">
        <Board
          board={board} cards={cards} actions={commands?.byCard ?? new Map()} selectable={selectable} places={placeMap}
          openMenu={openMenu} onCard={onCard}
          onPlace={(r) => pickPlace({ player: r.controller, location: r.location as SelectFieldPlace["location"], sequence: r.sequence })}
          onAction={(a: Action) => send(a.response)} onPile={(player, kind) => setPile({ player, kind })} onHover={setHover}
          actionBar={<div className="actionbar">{prompt}</div>}
        />
      </main>
      <aside className="duel__side">
        <CardDetail code={shown} cards={cards} />
        <h4 className="side__title">Journal</h4>
        <Log entries={state.log} />
      </aside>

      {pile && <PileModal board={board} pile={pile} cards={cards} onClose={() => setPile(null)} onHover={setHover} />}
      {state.status === "ended" && state.result && (
        <div className="overlay">
          <div className="overlay__box">
            <h2>{state.result.winner === null ? "Match nul" : state.result.winner === me ? "Victoire !" : "Défaite"}</h2>
            <p>Tour {state.result.turns} · LP {state.result.lp[me]} contre {state.result.lp[opp]}</p>
            <div className="prompt__buttons">
              <button className="btn btn--primary" onClick={onReplay}>Rejouer</button>
              <button className="btn" onClick={onSetup}>Changer de decks</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const PHASES: [number[], string, string][] = [
  [[OcgPhase.DRAW], "DP", "Draw"],
  [[OcgPhase.STANDBY], "SP", "Standby"],
  [[OcgPhase.MAIN1], "M1", "Main 1"],
  [[OcgPhase.BATTLE_START, OcgPhase.BATTLE_STEP, OcgPhase.DAMAGE, OcgPhase.DAMAGE_CAL, OcgPhase.BATTLE], "BP", "Battle"],
  [[OcgPhase.MAIN2], "M2", "Main 2"],
  [[OcgPhase.END], "EP", "End"],
];

function PhaseStrip({ phase, turn, myTurn }: { phase: number; turn: number; myTurn: boolean }) {
  return (
    <div className={`phases ${myTurn ? "phases--me" : "phases--opp"}`}>
      <div className="phases__turn">Tour {turn}<b>{myTurn ? "Votre tour" : "Tour de l'IA"}</b></div>
      {PHASES.map(([ids, short, long]) => (
        <div key={short} className={`phases__item ${ids.includes(phase) ? "is-current" : ""}`} title={long}>{short}</div>
      ))}
    </div>
  );
}

function LpBox({ label, lp, active, hand }: { label: string; lp: number; active: boolean; hand?: number }) {
  // Variation de LP affichée quelques secondes (« −1900 » en rouge, « +1000 » en vert).
  const prev = useRef(lp);
  const [delta, setDelta] = useState<{ value: number; id: number } | null>(null);
  useEffect(() => {
    if (lp !== prev.current) setDelta({ value: lp - prev.current, id: Date.now() });
    prev.current = lp;
  }, [lp]);
  useEffect(() => {
    if (!delta) return;
    const t = setTimeout(() => setDelta(null), 1800);
    return () => clearTimeout(t);
  }, [delta]);
  return (
    <div className={`lp ${active ? "lp--active" : ""} ${delta ? (delta.value < 0 ? "lp--hit" : "lp--heal") : ""}`}>
      <span className="lp__label">{label}{hand !== undefined && <small> · {hand} en main</small>}</span>
      <span className="lp__value">{lp}</span>
      {delta && <span key={delta.id} className="lp__delta">{delta.value > 0 ? "+" : "−"}{Math.abs(delta.value)}</span>}
      <div className="lp__bar"><div style={{ width: `${Math.min(100, (lp / 8000) * 100)}%` }} /></div>
    </div>
  );
}

function CardDetail({ code, cards }: { code: number | null; cards: CardIndex }) {
  const card: CardMeta | undefined = code ? cards.get(code) : undefined;
  const pictures = usePictures();
  if (!card) return <div className="detail detail--empty">Survolez une carte pour lire son texte.</div>;
  return (
    <div className="detail">
      {pictures && !missingPictures.has(card.code) && (
        <img className="detail__pic" key={card.code} src={pictureUrl(card.code, "full")} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />
      )}
      <div className="detail__name">{card.name}</div>
      <div className="detail__type">{typeLine(card)}</div>
      {isMonster(card.type) && <div className="detail__stats">Niveau {card.level} · ATK {card.attack} / DEF {card.defense}</div>}
      <p className="detail__desc">{card.desc}</p>
    </div>
  );
}

function Log({ entries }: { entries: LogEntry[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }); }, [entries]);
  return (
    <div className="log" ref={ref}>
      {entries.map((e, i) => <div key={i} className={`log__line log__line--${e.kind}`}>{e.text}</div>)}
    </div>
  );
}

function PileModal({ board, pile, cards, onClose, onHover }: {
  board: BoardState; pile: { player: 0 | 1; kind: PileKind }; cards: CardIndex; onClose(): void; onHover(code: number | null): void;
}) {
  const side = board.players[pile.player];
  const list = pile.kind === "grave" ? side.grave : pile.kind === "banished" ? side.banished : side.extra;
  const title = { grave: "Cimetière", banished: "Cartes bannies", extra: "Extra Deck" }[pile.kind];
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay__box overlay__box--wide" onClick={(e) => e.stopPropagation()}>
        <h2>{title} {pile.player === board.me ? "(vous)" : "(IA)"}</h2>
        <div className="pilegrid">
          {[...list].reverse().map((c, i) => <CardView key={i} card={{ ...c, position: 1 }} cards={cards} onHover={onHover} />)}
        </div>
        <button className="btn" onClick={onClose}>Fermer</button>
      </div>
    </div>
  );
}
