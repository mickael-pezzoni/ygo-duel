/**
 * Parties en ligne, côté navigateur : routes du serveur (server/parties.ts), connexion temps réel à une partie
 * (server/party.ts), pseudo et jetons de place gardés dans le navigateur.
 */
import { useSyncExternalStore } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { FormatId } from "../formats.ts";

export type FirstRule = "random" | "host" | "guest";
/** Qui peut regarder le duel : tout le monde, les amis de l'un des joueurs, personne. */
export type SpectatorRule = "all" | "friends" | "none";
export interface PartySettings { format: FormatId; timer: number; first: FirstRule; public: boolean; spectators?: SpectatorRule }
export const TIMERS: { value: number; label: string }[] = [
  { value: 0, label: "Sans chrono" }, { value: 60, label: "1 min" }, { value: 120, label: "2 min" },
  { value: 180, label: "3 min" }, { value: 300, label: "5 min" },
];
export const EMOTES: { id: string; text: string }[] = [
  { id: "hello", text: "Bonjour !" }, { id: "gg", text: "Bien joué !" }, { id: "think", text: "Hmm…" },
  { id: "wow", text: "Wow !" }, { id: "oops", text: "Oups…" }, { id: "hurry", text: "On y va ?" },
];

export interface WireDeck { name: string; main: number[]; extra: number[]; format?: string }
export type EndReason = "duel" | "forfeit" | "timeout" | "disconnect";

export interface SeatView {
  name: string;
  userId: number | null;
  ready: boolean;
  deck: WireDeck | null;
  online: boolean;
  leftAt: number | null;
}
export interface PartyView {
  code: string;
  settings: PartySettings;
  status: "waiting" | "playing" | "ended" | "closed";
  seats: [SeatView, SeatView | null];
  game: { first: 0 | 1; number: number } | null;
  result: { winner: 0 | 1 | null; reason: EndReason } | null;
  rematch: [boolean, boolean];
  /** Pseudos des spectateurs. */
  watchers?: string[];
}
export interface StartInfo {
  seed: number;
  first: 0 | 1;
  number: number;
  /** Premier joueur tiré à pile ou face. */
  coin?: boolean;
  decks: [WireDeck, WireDeck];
  names: [string, string];
  settings: PartySettings;
}
export interface PublicParty { code: string; host: string; settings: PartySettings; createdAt: number }
export interface PartyInfo { code: string; host: string; guest: string | null; status: string; hostOnline: boolean; settings: PartySettings; spectators?: SpectatorRule }
/** Duel public en cours (liste « En cours »). */
export interface LiveParty { code: string; host: string; guest: string; settings: PartySettings; turn: number; lp: [number, number] | null; watchers: number }
/** playing : code de la partie que l'ami est en train de jouer (on peut la regarder). */
export interface Person { id: number; name: string; online: boolean; playing?: string }
export interface FriendsData { friends: Person[]; incoming: Person[]; outgoing: Person[]; invites: { code: string; from: string; at: number }[] }

/** Code affiché : « K7F-2QX ». */
export const showCode = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`;
/** Code saisi (avec ou sans tiret, minuscules) ; null s'il n'est pas valide. */
export const readCode = (text: string) => {
  const c = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-HJKMNP-Z2-9]{6}$/.test(c) ? c : null;
};

// --- Coups (réponses au moteur) : JSON, les BigInt sous la forme { "$big": "…" } ---

export const encodeMove = (r: DuelResponse) => JSON.stringify(r, (_, v) => (typeof v === "bigint" ? { $big: v.toString() } : v));
export const decodeMove = (s: string) =>
  JSON.parse(s, (_, v) => (v && typeof v === "object" && typeof v.$big === "string" ? BigInt(v.$big) : v)) as DuelResponse;

// --- Pseudo et jetons (navigateur) ---

const PSEUDO_KEY = "ygo.pseudo";
const TOKENS_KEY = "ygo.partyTokens";
export const PSEUDO = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,19}$/u;

export function loadPseudo(): string {
  try { return localStorage.getItem(PSEUDO_KEY) ?? ""; } catch { return ""; }
}
export function savePseudo(name: string) {
  try { localStorage.setItem(PSEUDO_KEY, name.trim()); } catch { /* rien */ }
}

/** A-t-on déjà une place (un jeton) dans cette partie ? */
export function hasPartyToken(code: string): boolean {
  try { return !!(JSON.parse(localStorage.getItem(TOKENS_KEY) ?? "{}") as Record<string, unknown>)[code]; } catch { return false; }
}

/** Jeton jetable pour regarder une partie (jamais gardé : on ne prend aucune place). */
export function watchToken(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Jeton de place dans une partie : celui de l'hôte (donné à la création), sinon tiré au hasard. */
export function partyToken(code: string, given?: string): string {
  let all: Record<string, { t: string; at: number }> = {};
  try { all = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? "{}") as typeof all; } catch { /* rien */ }
  let t = given ?? all[code]?.t;
  if (!t) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    t = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  all[code] = { t, at: Date.now() };
  // Les plus anciens sont oubliés.
  const kept = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 30);
  try { localStorage.setItem(TOKENS_KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* rien */ }
  return t;
}

// --- Routes ---

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(data.error ?? `Erreur ${r.status}`);
  return data as T;
}

export const api = {
  create: (settings: PartySettings, name: string) => call<{ code: string; token: string; name: string }>("POST", "/api/parties", { settings, name }),
  list: () => call<PublicParty[]>("GET", "/api/parties"),
  live: () => call<LiveParty[]>("GET", "/api/parties/live"),
  info: (code: string) => call<PartyInfo>("GET", `/api/parties/${code}`),
  invite: (code: string, to: number) => call("POST", `/api/parties/${code}/invite`, { to }),
  dismissInvite: (code: string) => call("DELETE", `/api/invites/${code}`),
  friends: () => call<FriendsData>("GET", "/api/friends"),
  addFriend: (name: string) => call<{ status: string }>("POST", "/api/friends", { name }),
  acceptFriend: (id: number) => call("POST", `/api/friends/${id}/accept`, {}),
  removeFriend: (id: number) => call("DELETE", `/api/friends/${id}`),
  setPseudo: (name: string) => call<{ name: string }>("PUT", "/api/me/name", { name }),
};

// --- Connexion temps réel ---

export interface PartyConnState {
  /** connecting : (re)connexion en cours ; open : connecté ; closed : partie fermée ou refusée (voir error). */
  status: "connecting" | "open" | "closed";
  error: string | null;
  seat: 0 | 1 | null;
  /** Connecté en spectateur. */
  watching: boolean;
  party: PartyView | null;
}

export type PartyEvent =
  | { type: "start"; start: StartInfo; moves: string[] }
  | { type: "move"; i: number; r: string }
  | { type: "end"; winner: 0 | 1 | null; reason: EndReason }
  | { type: "emote"; seat: 0 | 1; id: string };

/**
 * Connexion à une partie : reconnexion automatique (la salle renvoie alors l'état et tous les coups),
 * battement de cœur toutes les 25 s.
 */
export class PartyConnection {
  private ws: WebSocket | null = null;
  private state: PartyConnState = { status: "connecting", error: null, seat: null, watching: false, party: null };
  private listeners = new Set<() => void>();
  private events = new Set<(e: PartyEvent) => void>();
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  /** watch : en spectateur. */
  constructor(readonly code: string, private readonly token: string, readonly name: string, readonly watch = false) {
    this.connect();
  }

  get snapshot() { return this.state; }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  onEvent(fn: (e: PartyEvent) => void) { this.events.add(fn); return () => { this.events.delete(fn); }; }

  private set(patch: Partial<PartyConnState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
  private emit(e: PartyEvent) { for (const fn of this.events) fn(e); }

  private connect() {
    if (this.stopped) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${location.host}/api/parties/${this.code}/ws?token=${encodeURIComponent(this.token)}&name=${encodeURIComponent(this.name)}${this.watch ? "&watch=1" : ""}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    this.set({ status: "connecting" });
    ws.onopen = () => {
      this.retry = 0;
      this.heartbeat = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send("ping"); }, 25_000);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(String(e.data)) as Record<string, unknown>; } catch { return; }
      switch (msg.type) {
        case "welcome":
          this.set({ status: "open", error: null, seat: (msg.seat ?? null) as 0 | 1 | null, watching: !!msg.watching, party: msg.party as PartyView });
          if (msg.start) this.emit({ type: "start", start: msg.start as StartInfo, moves: (msg.moves as string[]) ?? [] });
          break;
        case "party": this.set({ party: msg.party as PartyView }); break;
        case "start": this.emit({ type: "start", start: msg as unknown as StartInfo, moves: [] }); break;
        case "move": this.emit({ type: "move", i: msg.i as number, r: msg.r as string }); break;
        case "end": this.emit({ type: "end", winner: msg.winner as 0 | 1 | null, reason: msg.reason as EndReason }); break;
        case "emote": this.emit({ type: "emote", seat: msg.seat as 0 | 1, id: msg.id as string }); break;
        case "closed": this.stopped = true; this.set({ status: "closed", error: "L'hôte a fermé la partie." }); break;
        case "error":
          // Refus définitif (partie introuvable ou complète) : la fermeture suit.
          this.set({ error: msg.message as string });
          break;
      }
    };
    ws.onclose = (e) => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = null;
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped || e.code === 4404 || e.code === 4409 || e.code === 4403 || (e.code === 1000 && e.reason)) {
        this.stopped = true;
        this.set({ status: "closed" });
        return;
      }
      this.set({ status: "connecting" });
      const delay = Math.min(10_000, 500 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }

  send(msg: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Quitte la partie (prévient la salle) et ferme la connexion. */
  leave() {
    this.send({ type: "leave" });
    this.stop();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000);
  }
}

export function useConnection(conn: PartyConnection): PartyConnState {
  return useSyncExternalStore(conn.subscribe, () => conn.snapshot);
}
