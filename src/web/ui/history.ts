/**
 * Historique des parties (comptes connectés) : liste, statistiques, replays et liens de partage.
 * Le serveur garde les parties (server/matches.ts) ; les duels contre l'IA, joués dans le navigateur, lui sont envoyés à la fin.
 */
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelResult } from "../../game/DuelSession.ts";
import { formatInfo, type FormatId, type RulesId } from "../formats.ts";
import { decodeMove, encodeMove } from "../online/net.ts";
import type { StartOptions } from "../protocol.ts";

export type MatchKind = "ai" | "online";
export type MatchResult = "win" | "loss" | "draw";
export type MatchReason = "duel" | "turns" | "forfeit" | "timeout" | "disconnect";

export interface MatchSummary {
  id: number;
  kind: MatchKind;
  /** Contre l'IA : son niveau (heuristic, random) ; en ligne : le pseudo de l'adversaire. */
  opponent: string;
  result: MatchResult;
  reason: MatchReason;
  myDeck: string;
  oppDeck: string;
  format: string | null;
  wentFirst: boolean;
  turns: number | null;
  myLp: number | null;
  oppLp: number | null;
  playedAt: number;
  /** Replay disponible. */
  replay: boolean;
  /** Jeton du lien de partage (null : pas encore partagé). */
  shared?: string | null;
  /** Durée du duel en secondes (null : partie enregistrée avant qu'on la mesure). */
  duration: number | null;
  /** Chrono : secondes de réflexion par tour (0 : sans chrono). */
  timer: number;
}

export interface ReplayData {
  v: 1;
  seed: number;
  goFirst: boolean;
  rules?: string;
  format?: string;
  myDeck: { name: string; main: number[]; extra: number[] };
  oppDeck: { name: string; main: number[]; extra: number[] };
  oppName: string;
  moves: string[];
}

async function api<T>(path: string, init?: { method?: string; json?: unknown }): Promise<T> {
  const r = await fetch(path, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const body = await r.json().catch(() => null) as (T & { error?: string }) | null;
  if (!r.ok) throw new Error(body?.error ?? `Erreur ${r.status}`);
  return body as T;
}

export const fetchMatches = () => api<{ matches: MatchSummary[] }>("/api/matches").then((r) => r.matches);
export const fetchReplay = (id: number) => api<{ match: MatchSummary; replay: ReplayData }>(`/api/matches/${id}/replay`);
export const fetchShared = (token: string) => api<{ match: MatchSummary; owner: string; replay: ReplayData }>(`/api/replays/${encodeURIComponent(token)}`);
export const shareMatch = (id: number) => api<{ token: string }>(`/api/matches/${id}/share`, { method: "POST", json: {} }).then((r) => r.token);
/** Lien de partage ; turn : la lecture démarre au début de ce tour (?turn=N). */
export const shareUrl = (token: string, turn?: number) =>
  `${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/r/${token}${turn && turn > 1 ? `?turn=${turn}` : ""}`;

/** Duel contre l'IA terminé : ajouté à l'historique du compte (échec silencieux : l'historique n'est pas vital). */
export function recordAiMatch(options: StartOptions, result: DuelResult, moves: DuelResponse[], format: FormatId | undefined, timedOut = false) {
  const me = options.goFirst ? 0 : 1;
  const replay: ReplayData = {
    v: 1, seed: options.seed, goFirst: options.goFirst, rules: options.rules, format,
    myDeck: deckOf(options.myDeck), oppDeck: deckOf(options.oppDeck), oppName: "L'IA", moves: moves.map(encodeMove),
  };
  return api("/api/matches", {
    method: "POST",
    json: {
      ai: options.ai, result: result.winner === null ? "draw" : result.winner === me ? "win" : "loss",
      reason: timedOut ? "timeout" : result.turnLimitReached ? "turns" : "duel", format, timer: options.timer ?? 0,
      // Sans chrono, la durée ne veut rien dire (on peut réfléchir sans limite, reprendre plus tard) : pas mesurée.
      duration: options.timer && options.startedAt ? Math.round((Date.now() - options.startedAt) / 1000) : undefined, turns: result.turns, myLp: result.lp[me], oppLp: result.lp[1 - me], replay,
    },
  }).catch((err) => console.warn("historique : partie non enregistrée", err));
}

const deckOf = (d: { name: string; main: number[]; extra: number[] }) => ({ name: d.name, main: d.main, extra: d.extra });

/** Options de départ du duel enregistré (vu par le joueur du compte), et toutes ses réponses. */
export function replayOptions(r: ReplayData, kind: MatchKind): { options: StartOptions; moves: DuelResponse[] } {
  const rules = (r.rules as RulesId | undefined) ?? formatInfo(r.format as FormatId | undefined).rules;
  const options: StartOptions = {
    myDeck: r.myDeck, oppDeck: r.oppDeck, goFirst: r.goFirst, ai: "heuristic", rules, seed: r.seed, aiDelay: 0,
    online: kind === "online" ? { oppName: r.oppName } : undefined,
  };
  return { options, moves: r.moves.map(decodeMove) };
}

/** Durée lisible : « 42 s », « 12 min », « 1 h 05 ». */
export function durationText(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** simulation : la seule IA proposée aujourd'hui ; les deux autres restent pour les parties plus anciennes. */
export const AI_LABEL: Record<string, string> = { simulation: "L'IA", heuristic: "IA Stratège", random: "IA Débutant" };
export const opponentLabel = (m: Pick<MatchSummary, "kind" | "opponent">) => (m.kind === "ai" ? AI_LABEL[m.opponent] ?? "IA" : m.opponent);
