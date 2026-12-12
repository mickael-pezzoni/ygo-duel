/**
 * Mode spectateur : un duel en ligne regardé en direct. La salle envoie le départ et tous les coups ; un moteur à
 * part (son propre worker, comme le lecteur de replay) rejoue le duel au fil des coups. Aucune carte cachée n'est
 * montrée : ni les mains, ni les cartes posées face verso, d'aucun des deux joueurs.
 */
import { ArrowUpDown, ChevronLeft, Eye, LogOut, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatInfo } from "../formats.ts";
import {
  decodeMove, EMOTES, loadPseudo, PartyConnection, showCode, useConnection, watchToken, type EndReason, type StartInfo,
} from "../online/net.ts";
import type { StartOptions } from "../protocol.ts";
import { Duel, type OnlineDuel, type WatchDuel } from "./App.tsx";
import { useAccount } from "./account.ts";
import { CardZoom } from "./CardZoom.tsx";
import { ICON } from "./icons.tsx";
import type { Route } from "./router.ts";
import { useDuel } from "./useDuel.ts";

const WHY: Record<EndReason, string> = {
  duel: "",
  forfeit: "par abandon",
  timeout: "au temps",
  disconnect: "après une déconnexion",
};

export function WatchScreen({ code, navigate }: { code: string; navigate(r: Route): void }) {
  const account = useAccount();
  const name = account.status === "user" ? account.pseudo : loadPseudo() || "Invité";
  if (account.status === "checking") return <div className="center"><span className="spinner" /></div>;
  return <WatchLive key={`${code}-${name}`} code={code} name={name ?? "Invité"} navigate={navigate} />;
}

function WatchLive({ code, name, navigate }: { code: string; name: string; navigate(r: Route): void }) {
  const duel = useDuel();
  const { state, startOnline, remoteMove, forceEnd, endCoin } = duel;
  const conn = useMemo(() => new PartyConnection(code, watchToken(), name, true), [code, name]);
  useEffect(() => () => conn.stop(), [conn]);
  const cs = useConnection(conn);
  const party = cs.party;

  /** Joueur vu en bas du plateau (place 0 : l'hôte, 1 : l'invité). */
  const [side, setSide] = useState<0 | 1>(0);
  const startRef = useRef<StartInfo | null>(null);
  const known = useRef<string[]>([]);
  const [started, setStarted] = useState(0);
  const [end, setEnd] = useState<{ winner: 0 | 1 | null; reason: EndReason } | null>(null);
  const [bubbles, setBubbles] = useState<OnlineDuel["bubbles"]>({ me: null, opp: null });
  const sideRef = useRef(side);
  sideRef.current = side;
  const ready = state.status !== "loading" && state.status !== "error";

  /** (Re)lance le duel dans le moteur, avec tous les coups connus, vu du côté `s`. */
  const launch = (s: 0 | 1) => {
    const st = startRef.current;
    if (!st) return;
    const o = (1 - s) as 0 | 1;
    const deck = (d: StartInfo["decks"][0]) => ({ name: d.name, main: d.main, extra: d.extra });
    const options: StartOptions = {
      myDeck: deck(st.decks[s]), oppDeck: deck(st.decks[o]), goFirst: st.first === s, coinToss: false,
      ai: "heuristic", rules: formatInfo(st.settings.format).rules, seed: st.seed, aiDelay: 0,
      online: { oppName: st.names[o], meName: st.names[s], watch: true },
    };
    startOnline(options, known.current.map(decodeMove), { onMove: () => {}, onEnd: () => {} });
  };

  /** Joueur du moteur (0 : celui qui commence) d'une place. */
  const engineOf = (seat: 0 | 1) => (seat === startRef.current?.first ? 0 : 1);

  useEffect(() => conn.onEvent((e) => {
    if (e.type === "start") {
      const same = startRef.current?.number === e.start.number;
      if (same) {
        // Retour après une coupure : on complète les coups manquants.
        e.moves.forEach((r, i) => { if (known.current[i] === undefined) { known.current[i] = r; remoteMove(i, decodeMove(r)); } });
        return;
      }
      startRef.current = e.start;
      known.current = [...e.moves];
      setEnd(null);
      setBubbles({ me: null, opp: null });
      setStarted((n) => n + 1);
    } else if (e.type === "move") {
      if (known.current[e.i] !== undefined) return;
      known.current[e.i] = e.r;
      remoteMove(e.i, decodeMove(e.r));
    } else if (e.type === "end") {
      setEnd({ winner: e.winner, reason: e.reason });
      if (e.reason !== "duel" && startRef.current) forceEnd(e.winner === null ? null : engineOf(e.winner));
    } else if (e.type === "emote") {
      const text = EMOTES.find((x) => x.id === e.id)?.text ?? "";
      const who = e.seat === sideRef.current ? "me" : "opp";
      setBubbles((b) => ({ ...b, [who]: { text, key: Date.now() } }));
    }
  }), [conn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nouveau duel (ou moteur prêt) : on le lance.
  useEffect(() => { if (started && ready) launch(sideRef.current); }, [started, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Duel déjà fini à l'arrivée (abandon, temps…) : la fin vient de l'état de la salle.
  useEffect(() => {
    if (party?.status === "ended" && party.result && started && !end) {
      setEnd(party.result);
      if (party.result.reason !== "duel") forceEnd(party.result.winner === null ? null : engineOf(party.result.winner));
    }
  }, [party?.status, started]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = () => {
    const s = (1 - side) as 0 | 1;
    setSide(s);
    setBubbles({ me: null, opp: null });
    launch(s);
    if (end && end.reason !== "duel") setTimeout(() => forceEnd(end.winner === null ? null : (end.winner === startRef.current?.first ? 0 : 1)), 0);
  };

  const back = () => navigate({ page: "online" });
  const st = startRef.current;

  if (cs.status === "closed" && !st) {
    return (
      <div className="replay replay--msg">
        <p className="setup__error"><TriangleAlert {...ICON} /> {cs.error ?? "Impossible de regarder cette partie."}</p>
        <button className="btn" onClick={back}><ChevronLeft {...ICON} />Retour au hall</button>
      </div>
    );
  }
  if (!party) return <div className="center"><span className="spinner" /> Connexion à la partie…</div>;
  if (!st) {
    return (
      <div className="replay replay--msg">
        <p>Le duel de la partie {showCode(code)} n'a pas encore commencé. Il s'affichera ici dès le début.</p>
        <span className="spinner" />
        <button className="btn" onClick={back}><ChevronLeft {...ICON} />Retour au hall</button>
      </div>
    );
  }

  const me = st.names[side], opp = st.names[(1 - side) as 0 | 1];
  const watchers = party.watchers ?? [];
  const turn = state.board?.turn ?? 0;
  const winnerName = end ? (end.winner === null ? null : st.names[end.winner]) : null;
  const watch: WatchDuel = {
    me, opp, bubbles, watchers,
    result: end && (
      <div className="overlay">
        <div className="overlay__box result result--draw">
          <h2>{winnerName ? `${winnerName} gagne` : "Match nul"}</h2>
          {end.reason !== "duel" && <p>{winnerName ? `Victoire ${WHY[end.reason]}.` : WHY[end.reason]}</p>}
          {state.result && <p>Tour {state.result.turns}</p>}
          <p className="result__note">Si les joueurs lancent une revanche, elle s'affichera ici.</p>
          <div className="prompt__buttons">
            <button className="btn" onClick={back}><LogOut {...ICON} />Retour au hall</button>
          </div>
        </div>
      </div>
    ),
  };

  return (
    <div className="replay watch">
      <div className="replay__head">
        <span className="watch__badge"><Eye size={14} aria-hidden />Spectateur</span>
        <div className="replay__title">
          <b><span className="watch__a">{st.names[0]}</span> <small>contre</small> <span className="watch__b">{st.names[1]}</span></b>
          <span>{formatInfo(st.settings.format).label}{turn ? ` · Tour ${turn}` : ""}{st.number > 1 ? ` · Duel ${st.number}` : ""}</span>
        </div>
        <span className="watch__count" title={watchers.join(", ")}><Eye size={14} aria-hidden />{watchers.length} spectateur{watchers.length > 1 ? "s" : ""}</span>
        <button className="btn btn--small" onClick={flip} title="Voir le duel depuis l'autre joueur"><ArrowUpDown {...ICON} />Changer de côté</button>
        <button className="btn btn--small" onClick={back}><LogOut {...ICON} />Quitter</button>
      </div>
      {cs.status === "connecting" && <p className="replay__warn"><span className="spinner" /> Connexion perdue, reconnexion…</p>}
      <div className="replay__board">
        {state.status === "error" ? <div className="center error"><TriangleAlert {...ICON} /> {state.error}</div>
          : state.status === "loading" || state.status === "setup" || !state.board
          ? <div className="center"><span className="spinner" /> Préparation du duel…</div>
          : <Duel state={state} respond={() => {}} onCoinDone={endCoin} onReplay={() => {}} onSetup={() => {}} manualZones={false}
              watch={watch} />}
      </div>
      <CardZoom cards={state.cards} />
    </div>
  );
}
