/** État du duel côté interface, alimenté par le worker. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelResult } from "../../game/DuelSession.ts";
import type { SelectRequest } from "../../players/Player.ts";
import { flushSync } from "react-dom";
import { clearFx, playFx } from "./fx.ts";
import { sfxForEvents } from "./sounds.ts";
import type { BoardState, CardMeta, CatalogCard, DeckInfo, FromWorker, LogEntry, StartOptions, ToWorker } from "../protocol.ts";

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
}

const initial: DuelState = {
  status: "loading", error: null, setupError: null, loadMs: 0, decks: [], cards: new Map(), board: null, log: [],
  request: null, hint: null, retry: false, choices: [], result: null, requestId: 0, catalog: null,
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
          case "catalog":
            return { ...s, catalog: msg.cards };
          case "cards": {
            const cards = new Map(s.cards);
            for (const c of msg.cards) cards.set(c.code, c);
            return { ...s, cards };
          }
          case "startError":
            return { ...s, status: "setup", setupError: msg.message };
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
  const busy = useRef(false);
  const generation = useRef(0);
  const cardsRef = useRef<Map<number, CardMeta>>(new Map());
  const animations = useRef(loadAnimationsSetting());

  const pump = useCallback(async () => {
    if (busy.current) return;
    const msg = queue.current.shift();
    if (!msg) return;
    busy.current = true;
    const gen = generation.current;
    for (const c of msg.cards) cardsRef.current.set(c.code, c);
    const playing = animations.current && msg.fx.length > 0;
    const apply = (s: DuelState): DuelState => {
      const cards = msg.cards.length ? new Map(s.cards) : s.cards;
      for (const c of msg.cards) (cards as Map<number, CardMeta>).set(c.code, c);
      const log = [...s.log, ...msg.log].slice(-LOG_LIMIT);
      // Pendant les animations, les LP restent ceux d'avant : chaque dégât est montré au bon moment.
      let board = msg.board;
      if (playing && s.board) {
        board = withLp(msg.board, [s.board.players[0].lp, s.board.players[1].lp]);
      }
      return { ...s, cards, log, board, request: null };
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
          speed: 1,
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
          requestId: msg.request ? s.requestId + 1 : s.requestId,
        };
      });
    }
    busy.current = false;
    void pump();
  }, []);

  const setAnimations = useCallback((on: boolean) => {
    animations.current = on;
    saveAnimationsSetting(on);
  }, []);

  const start = useCallback((options: StartOptions) => {
    generation.current++;
    queue.current = [];
    clearFx();
    setState((s) => ({ ...s, status: "playing", setupError: null, board: null, log: [], request: null, result: null, retry: false }));
    send({ type: "start", options });
  }, []);

  const respond = useCallback((response: DuelResponse) => {
    setState((s) => ({ ...s, request: null, retry: false }));
    send({ type: "respond", response });
  }, []);

  const requestCatalog = useCallback(() => send({ type: "catalog" }), []);
  /** Demande le texte complet de cartes (pour le détail), si on ne l'a pas déjà. */
  const requestCards = useCallback((codes: number[]) => send({ type: "cardInfo", codes }), []);
  const setDelay = useCallback((aiDelay: number) => send({ type: "setDelay", aiDelay }), []);
  const backToSetup = useCallback(() => setState((s) => ({ ...s, status: "setup" })), []);

  return { state, start, respond, setDelay, backToSetup, requestCatalog, requestCards, setAnimations, animationsOn: animations.current };
}


function withLp(board: BoardState, lp: readonly [number, number]): BoardState {
  return {
    ...board,
    players: [{ ...board.players[0], lp: lp[0] }, { ...board.players[1], lp: lp[1] }],
  };
}

const ANIM_KEY = "ygo.animations";
export function loadAnimationsSetting(): boolean {
  try { return localStorage.getItem(ANIM_KEY) !== "off"; } catch { return true; }
}
function saveAnimationsSetting(on: boolean) {
  try { localStorage.setItem(ANIM_KEY, on ? "on" : "off"); } catch { /* stockage indisponible */ }
}
