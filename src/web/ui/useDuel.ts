/** État du duel côté interface, alimenté par le worker. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelResult } from "../../game/DuelSession.ts";
import type { SelectRequest } from "../../players/Player.ts";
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
          case "update":
          case "end": {
            const cards = msg.cards.length ? new Map(s.cards) : s.cards;
            for (const c of msg.cards) (cards as Map<number, CardMeta>).set(c.code, c);
            const log = [...s.log, ...msg.log].slice(-LOG_LIMIT);
            if (msg.type === "end") {
              return { ...s, cards, log, board: msg.board, request: null, status: "ended", result: msg.result };
            }
            return {
              ...s, cards, log, board: msg.board, request: msg.request, hint: msg.hint, retry: msg.retry, choices: msg.choices ?? [],
              requestId: msg.request ? s.requestId + 1 : s.requestId,
            };
          }
        }
      });
    };
    worker.onerror = (event) => setState((s) => ({ ...s, status: "error", error: event.message || "Erreur du worker" }));
    return () => worker.terminate();
  }, []);

  const send = (msg: ToWorker) => workerRef.current?.postMessage(msg);

  const start = useCallback((options: StartOptions) => {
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

  return { state, start, respond, setDelay, backToSetup, requestCatalog, requestCards };
}
