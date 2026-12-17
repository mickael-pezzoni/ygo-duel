/** État du duel côté interface, alimenté par le worker. */
import { OcgPosition } from "@n1xx1/ocgcore-wasm";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelResult } from "../../game/DuelSession.ts";
import type { SelectRequest } from "../../players/Player.ts";
import { flushSync } from "react-dom";
import { clearFx, playFx } from "../pixi/fx.ts";
import { quality } from "../pixi/quality.ts";
import { sfxForEvents } from "./sounds.ts";
import { coinTossMs } from "./CoinToss.tsx";
import type { BoardState, SideState, CardMeta, CatalogCard, DeckInfo, FromWorker, LogEntry, StartOptions, ToWorker } from "../protocol.ts";

// Note de l'IA : apprise par défaut ; ?note=main dans l'adresse à l'ouverture de la page
// pour essayer la note faite à la main (retenu pour l'onglet ; ?note=apprise pour revenir).
{
  const note = new URLSearchParams(location.search).get("note");
  if (note) sessionStorage.setItem("ygo.note", note);
}

export type DuelStatus = "loading" | "setup" | "playing" | "ended" | "error";

export interface DuelState {
  status: DuelStatus;
  error: string | null;
  /** Problème au lancement (deck invalide…), affiché sur l'écran de préparation. */
  setupError: string | null;
  loadMs: number;
  decks: DeckInfo[];
  cards: ReadonlyMap<number, CardMeta>;
  board: BoardState | null;
  log: LogEntry[];
  request: SelectRequest | null;
  hint: number | null;
  retry: boolean;
  /** ANNOUNCE_CARD : noms déclarables. */
  choices: { code: number; name: string }[];
  result: DuelResult | null;
  /** Catalogue de toutes les cartes (chargé à la première ouverture de l'éditeur). */
  catalog: CatalogCard[] | null;
  /** Numéro de la demande courante : change à chaque nouvelle demande (pour réinitialiser les sélections). */
  requestId: number;
  /** Partie en ligne : on attend la réponse de l'adversaire. */
  waiting: boolean;
  /** Partie en ligne en cours (sinon : duel contre l'IA). */
  online: boolean;
  /** Pile ou face du début de duel à montrer (le duel attend la fin de l'animation). */
  coin: { id: number; meFirst: boolean; board: BoardState } | null;
  /** Replay en cours de lecture (voir loadReplay). */
  replay: ReplayState | null;
}

export interface ReplayState {
  /** Étapes : tour, et nombre de lignes du journal complet à la fin de chacune. */
  steps: { turn: number; log: number }[];
  /** Journal complet de la partie. */
  log: LogEntry[];
  error: string | null;
  /** Étape affichée (-1 : chargement). */
  pos: number;
  /** Étape affichée et animations terminées : on peut passer à la suivante. */
  settled: boolean;
}

const initial: DuelState = {
  status: "loading", error: null, setupError: null, loadMs: 0, decks: [], cards: new Map(), board: null, log: [],
  request: null, hint: null, retry: false, choices: [], result: null, requestId: 0, catalog: null, waiting: false, online: false, coin: null, replay: null,
};

const LOG_LIMIT = 400;

export function useDuel() {
  const [state, setState] = useState<DuelState>(initial);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    const worker = new Worker(new URL("../worker/duelWorker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      if (msg.type === "move") { onMove.current?.(msg.index, msg.response); return; }
      if (msg.type === "end") { if (!saved.current?.options.online) clearSavedDuel(); endMoves.current = msg.moves; onEnd.current?.(msg.result); }
      if (msg.type === "update" || msg.type === "end") {
        // Mis en file : joués dans l'ordre, animations comprises (voir pump).
        queue.current.push(msg);
        void pump();
        return;
      }
      setState((s) => {
        switch (msg.type) {
          case "ready":
            return { ...s, status: "setup", decks: msg.decks, loadMs: msg.loadMs };
          case "error":
            return { ...s, status: "error", error: msg.message };
          case "replayInfo":
            return { ...s, replay: { steps: msg.steps, log: msg.log, error: msg.error, pos: -1, settled: false } };
          case "catalog":
            return { ...s, catalog: msg.cards };
          case "cards": {
            const cards = new Map(s.cards);
            for (const c of msg.cards) cards.set(c.code, c);
            return { ...s, cards };
          }
          case "startError":
            clearSavedDuel();
            coinGate.current?.open();
            coinGate.current = null;
            if (coinTimer.current) clearTimeout(coinTimer.current);
            return { ...s, status: "setup", setupError: msg.message, coin: null };
          default:
            return s;
        }
      });
    };
    worker.onerror = (event) => setState((s) => ({ ...s, status: "error", error: event.message || "Erreur du worker" }));
    return () => worker.terminate();
  }, []);

  const send = (msg: ToWorker) => workerRef.current?.postMessage(msg);

  /**
   * Mises à jour du duel en attente. Chacune est appliquée (plateau, journal),
   * puis ses animations sont jouées, et seulement ensuite la demande éventuelle
   * est présentée : on ne peut pas répondre pendant une animation.
   */
  const queue = useRef<Extract<FromWorker, { type: "update" | "end" }>[]>([]);
  /** Partie en ligne : coups du joueur à transmettre, et fin du duel vue par le moteur. */
  const onMove = useRef<((index: number, response: DuelResponse) => void) | null>(null);
  const onEnd = useRef<((result: DuelResult) => void) | null>(null);
  /** Toutes les réponses données au moteur pendant le dernier duel terminé (de quoi le revoir). */
  const endMoves = useRef<DuelResponse[] | null>(null);
  const busy = useRef(false);
  /** Vitesse des animations (replay : ×0,5 à ×4). */
  const speed = useRef(1);
  const generation = useRef(0);
  const cardsRef = useRef<Map<number, CardMeta>>(new Map());
  /** Duel en cours tel qu'il est sauvegardé : options de départ et réponses de l'humain. */
  const saved = useRef<SavedDuel | null>(null);
  /**
   * Pile ou face du début : les mises à jour du duel attendent que la pièce soit retombée (endCoin).
   */
  const coinGate = useRef<{ done: Promise<void>; open(): void } | null>(null);
  const coinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coinId = useRef(0);
  const endCoin = useCallback(() => {
    if (coinTimer.current) clearTimeout(coinTimer.current);
    coinTimer.current = null;
    coinGate.current?.open();
    coinGate.current = null;
    // Le terrain vide reste affiché jusqu'au premier vrai plateau : le plateau n'est pas recréé entre les deux, et la
    // pioche de départ est animée (sinon les cartes apparaîtraient en main avant leur animation).
    setState((s) => (s.coin ? { ...s, coin: null, board: s.board ?? (s.status === "playing" ? s.coin.board : null) } : s));
  }, []);

  const pump = useCallback(async () => {
    if (busy.current) return;
    const msg = queue.current.shift();
    if (!msg) return;
    busy.current = true;
    const gen = generation.current;
    // Pile ou face en cours : le duel (pioche de départ comprise) attend que la pièce soit retombée.
    if (coinGate.current) await coinGate.current.done;
    if (generation.current !== gen) { busy.current = false; void pump(); return; }
    for (const c of msg.cards) cardsRef.current.set(c.code, c);
    // Animations des actions : toutes, sauf en qualité Essentiel.
    const playing = !quality().still && msg.fx.length > 0;
    const replayPos = msg.type === "update" ? msg.replayPos : undefined;
    const apply = (s: DuelState): DuelState => {
      const cards = msg.cards.length ? new Map(s.cards) : s.cards;
      for (const c of msg.cards) (cards as Map<number, CardMeta>).set(c.code, c);
      // Replay : le journal est celui de la partie entière, jusqu'à l'étape affichée.
      const rp = replayPos !== undefined && s.replay ? s.replay : null;
      const log = rp ? rp.log.slice(0, rp.steps[replayPos!]?.log ?? 0) : [...s.log, ...msg.log].slice(-LOG_LIMIT);
      const replay = rp ? { ...rp, pos: replayPos!, settled: false } : s.replay;
      // Pendant les animations, les LP restent ceux d'avant : chaque dégât est montré au bon moment.
      let board = msg.board;
      if (playing && s.board) {
        board = withLp(msg.board, [s.board.players[0].lp, s.board.players[1].lp]);
      }
      return { ...s, cards, log, board, request: null, replay };
    };
    // Avec animations : plateau appliqué tout de suite, pour que playFx cache les cartes
    // qui arrivent avant le prochain affichage (sinon on les voit avant leur animation).
    if (playing) flushSync(() => setState(apply));
    else setState(apply);
    // Sans animations : un son par type d'action, d'un coup.
    if (!playing && msg.fx.length) sfxForEvents(msg.fx, msg.board.me);
    if (playing) {
      try {
        await playFx(msg.fx, {
          cards: cardsRef.current,
          me: msg.board.me,
          oppName: saved.current?.options.online?.oppName ?? null,
          // Durées multipliées par speed (replay : ×4 → 1/4). Mise à jour périmée (replay : on est allé ailleurs) :
          // ses animations finissent aussitôt, sans couper celles en cours (le plateau serait abîmé).
          get speed() { return generation.current !== gen ? 0 : 1 / speed.current; },
          onLp: (player, delta) => {
            if (generation.current !== gen) return;
            setState((s) => {
              if (!s.board) return s;
              const lp: [number, number] = [s.board.players[0].lp, s.board.players[1].lp];
              lp[player as 0 | 1] = Math.max(0, lp[player as 0 | 1] + delta);
              return { ...s, board: withLp(s.board, lp) };
            });
          },
        });
      } catch (e) {
        console.warn("animation interrompue", e);
      }
    }
    if (generation.current === gen) {
      setState((s) => {
        if (msg.type === "end") return { ...s, board: msg.board, request: null, status: "ended", result: msg.result };
        return {
          ...s, board: msg.board, request: msg.request, hint: msg.hint, retry: msg.retry, choices: msg.choices ?? [],
          requestId: msg.request ? s.requestId + 1 : s.requestId, waiting: !!msg.waiting,
          replay: s.replay && msg.replayPos !== undefined ? { ...s.replay, settled: true } : s.replay,
        };
      });
    }
    busy.current = false;
    void pump();
  }, []);

  /** Lance un duel ; replay : reprise d'un duel sauvegardé (réponses déjà données). */
  /** resumed : reprise d'un duel déjà commencé (rechargement de la page), sans pile ou face. */
  const start = useCallback((options: StartOptions, replay?: DuelResponse[], resumed = false) => {
    saved.current = { options, responses: replay ? [...replay] : [] };
    // En ligne, c'est le serveur qui garde la partie (reprise : tous les coups sont renvoyés).
    // Spectateur : rien à garder (et surtout pas effacer le duel contre l'IA sauvegardé).
    // Leçon du tutoriel : pas gardée non plus (elle se relance depuis le tutoriel).
    if (options.online?.watch || options.tutorial) { /* rien */ } else if (options.online) clearSavedDuel(); else storeDuel(saved.current);
    if (!options.online) { onMove.current = null; onEnd.current = null; }
    generation.current++;
    queue.current = [];
    clearFx();
    coinGate.current?.open();
    if (coinTimer.current) clearTimeout(coinTimer.current);
    coinTimer.current = null;
    // Pas de pièce à la reprise d'un duel déjà commencé.
    const coin = options.coinToss && !resumed && !replay?.length ? { id: ++coinId.current, meFirst: options.goFirst, board: emptyBoard(options) } : null;
    let open = () => {};
    coinGate.current = coin ? { done: new Promise<void>((r) => { open = r; }), open: () => open() } : null;
    if (coin) coinTimer.current = setTimeout(endCoin, coinTossMs());
    setState((s) => ({
      ...s, status: "playing", setupError: null, board: null, log: [], request: null, result: null, retry: false,
      waiting: false, online: !!options.online, coin,
    }));
    const aiEvaluator = sessionStorage.getItem("ygo.note") === "main" ? "hand" as const : undefined;
    send({ type: "start", options: aiEvaluator ? { ...options, aiEvaluator } : options, replay });
  }, [endCoin]);

  /**
   * Partie en ligne : lance (ou reprend, avec les coups déjà joués) le duel. Les coups du joueur sont confiés à
   * onMove (vers le serveur) ; la fin vue par le moteur, à onEnd.
   */
  const startOnline = useCallback((options: StartOptions, moves: DuelResponse[], handlers: {
    onMove(index: number, response: DuelResponse): void; onEnd(result: DuelResult): void;
  }) => {
    onMove.current = handlers.onMove;
    onEnd.current = handlers.onEnd;
    start(options, moves);
  }, [start]);

  /** Partie en ligne : coup de l'adversaire. */
  const remoteMove = useCallback((index: number, response: DuelResponse) => send({ type: "remoteMove", index, response }), []);

  /** Partie en ligne terminée hors du moteur (abandon, temps écoulé, déconnexion) : winner = joueur moteur gagnant. */
  const forceEnd = useCallback((winner: 0 | 1 | null) => {
    generation.current++;
    queue.current = [];
    clearFx();
    endCoin();
    setState((s) => {
      if (s.status !== "playing") return s;
      const lp: [number, number] = s.board ? [s.board.players[0].lp, s.board.players[1].lp] : [0, 0];
      return {
        ...s, status: "ended", request: null, waiting: false,
        result: { winner, reason: null, turnLimitReached: false, turns: s.board?.turn ?? 0, lp, decisions: 0, retries: 0 },
      };
    });
  }, []);

  /** Reprend le duel sauvegardé (après un rechargement de la page). Faux s'il n'y en a pas. */
  const resume = useCallback((): boolean => {
    const s = loadSavedDuel();
    if (!s) return false;
    start(s.options, s.responses, true);
    return true;
  }, [start]);

  const respond = useCallback((response: DuelResponse) => {
    if (saved.current && !saved.current.options.online && !saved.current.options.tutorial) { saved.current.responses.push(response); storeDuel(saved.current); }
    setState((s) => ({ ...s, request: null, retry: false }));
    send({ type: "respond", response });
  }, []);

  const requestCatalog = useCallback(() => send({ type: "catalog" }), []);
  /** Demande le texte complet de cartes (pour le détail), si on ne l'a pas déjà. */
  const requestCards = useCallback((codes: number[]) => send({ type: "cardInfo", codes }), []);
  const setDelay = useCallback((aiDelay: number) => send({ type: "setDelay", aiDelay }), []);
  /** Contre l'IA : chrono à zéro, le duel est perdu. */
  const timeout = useCallback(() => send({ type: "timeout" }), []);
  const backToSetup = useCallback(() => {
    saved.current = null;
    clearSavedDuel();
    endCoin();
    setState((s) => ({ ...s, status: "setup" }));
  }, [endCoin]);

  /** Options du duel en cours ou qui vient de finir (aussi après une reprise sur rechargement de la page). */
  const currentOptions = useCallback((): StartOptions | null => saved.current?.options ?? null, []);
  /** Réponses données au moteur pendant le duel qui vient de finir. */
  const finishedMoves = useCallback((): DuelResponse[] | null => endMoves.current, []);

  /**
   * Replay : charge une partie enregistrée. Le plateau suit ensuite les étapes demandées par seekReplay ;
   * l'IA ne joue pas (ses réponses font partie de l'enregistrement).
   */
  const loadReplay = useCallback((options: StartOptions, moves: DuelResponse[]) => {
    saved.current = { options, responses: [] };
    generation.current++;
    queue.current = [];
    clearFx();
    setState((s) => ({ ...s, status: "playing", board: null, log: [], request: null, result: null, online: false, coin: null, replay: null }));
    send({ type: "replayLoad", options, moves });
  }, []);
  /** Replay : va à l'étape pos ; animate : étape suivante, jouée avec ses animations. */
  const seekReplay = useCallback((pos: number, animate: boolean) => {
    if (!animate) { generation.current++; queue.current = []; }
    send({ type: "replaySeek", pos, animate });
  }, []);
  const revealReplay = useCallback((on: boolean) => send({ type: "replayReveal", on }), []);
  const setSpeed = useCallback((v: number) => { speed.current = v; }, []);

  return {
    state, start, startOnline, endCoin, remoteMove, forceEnd, resume, currentOptions, finishedMoves, respond, setDelay, timeout, backToSetup,
    requestCatalog, requestCards, loadReplay, seekReplay, revealReplay, setSpeed,
  };
}


/**
 * Terrain avant la première pioche (decks pleins, mains vides) : affiché sous la pièce du pile ou face.
 * Le moteur donne le premier joueur le numéro 0 (voir duelWorker).
 */
function emptyBoard(options: StartOptions): BoardState {
  const me: 0 | 1 = options.goFirst ? 0 : 1;
  const side = (deck: { main: number[]; extra: number[] }): SideState => ({
    lp: 8000, deck: deck.main.length, hand: [], mzone: Array(7).fill(null), szone: Array(6).fill(null), grave: [], banished: [],
    extra: deck.extra.map(() => ({ code: 0, position: OcgPosition.FACEDOWN_ATTACK, attack: 0, defense: 0, level: 0 })),
  });
  const players: [SideState, SideState] = me === 0 ? [side(options.myDeck), side(options.oppDeck)] : [side(options.oppDeck), side(options.myDeck)];
  return { me, turn: 0, turnPlayer: 0, phase: 0, players };
}

function withLp(board: BoardState, lp: readonly [number, number]): BoardState {
  return {
    ...board,
    players: [{ ...board.players[0], lp: lp[0] }, { ...board.players[1], lp: lp[1] }],
  };
}

/**
 * Sauvegarde du duel en cours (localStorage) : de quoi le rejouer à l'identique au rechargement.
 * Les réponses peuvent contenir des BigInt, écrits sous la forme { "$big": "…" }.
 */
interface SavedDuel { options: StartOptions; responses: DuelResponse[] }
const DUEL_KEY = "ygo.duel.v1";
function storeDuel(d: SavedDuel) {
  try {
    localStorage.setItem(DUEL_KEY, JSON.stringify(d, (_, v) => (typeof v === "bigint" ? { $big: v.toString() } : v)));
  } catch { /* stockage indisponible ou plein : pas de reprise possible */ }
}
export function loadSavedDuel(): SavedDuel | null {
  try {
    const raw = localStorage.getItem(DUEL_KEY);
    if (!raw) return null;
    return JSON.parse(raw, (_, v) => (v && typeof v === "object" && typeof v.$big === "string" ? BigInt(v.$big) : v)) as SavedDuel;
  } catch { return null; }
}
function clearSavedDuel() {
  try { localStorage.removeItem(DUEL_KEY); } catch { /* rien */ }
}
