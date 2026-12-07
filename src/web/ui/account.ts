/**
 * Compte joueur et « mes decks ».
 *
 * Sans compte : les decks restent dans le stockage local du navigateur (perdus si on le vide).
 * Avec un compte (connexion par code reçu par e-mail) : les decks sont sur le serveur ; une copie locale
 * permet d'afficher la liste tout de suite au démarrage. À la connexion, les decks locaux absents du
 * compte y sont ajoutés.
 */
import { useSyncExternalStore } from "react";
import type { DeckInfo } from "../protocol.ts";
import { loadCustomDecks, saveCustomDecks } from "./customDecks.ts";

export type Role = "admin" | "user";

export interface AccountState {
  /** "checking" : on ne sait pas encore si une session est ouverte. */
  status: "checking" | "guest" | "user";
  email: string | null;
  role: Role | null;
  decks: DeckInfo[];
  /** Dernier échec d'enregistrement sur le serveur (réessayé à la prochaine modification). */
  syncError: string | null;
  /** Fenêtre de connexion ouverte (et sur quel onglet). */
  loginOpen: boolean;
  loginMode: "login" | "signup";
  /** Administrateurs : demandes de compte en attente. */
  pending: number;
  /** Identifiant du compte, nom affiché aux autres joueurs, et pseudo choisi (null : pas encore choisi). */
  id: number | null;
  name: string | null;
  pseudo: string | null;
}

const CACHE_KEY = "ygo.accountDecks.v1";
const EMAIL_KEY = "ygo.accountEmail";
const ROLE_KEY = "ygo.accountRole";

const store = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string | null) {
    try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* indisponible */ }
  },
};

function cachedAccount(): AccountState {
  const email = store.get(EMAIL_KEY);
  if (!email) return { status: "checking", email: null, role: null, decks: loadCustomDecks(), syncError: null, loginOpen: false, loginMode: "login", pending: 0, id: null, name: null, pseudo: null };
  let decks: DeckInfo[] = [];
  try { decks = JSON.parse(store.get(CACHE_KEY) ?? "[]") as DeckInfo[]; } catch { /* copie abîmée */ }
  return { status: "checking", email, role: store.get(ROLE_KEY) === "admin" ? "admin" : "user", decks: Array.isArray(decks) ? decks : [], syncError: null, loginOpen: false, loginMode: "login", pending: 0, id: null, name: null, pseudo: null };
}

let state: AccountState = cachedAccount();
const listeners = new Set<() => void>();
function setState(next: Partial<AccountState>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

/** Ce que le serveur a déjà de chaque deck (JSON), pour n'envoyer que les decks modifiés. */
let remote = new Map<string, string>();

async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: init?.json !== undefined || (init?.method && init.method !== "GET") ? { "Content-Type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const body = await r.json().catch(() => null) as (T & { error?: string }) | null;
  if (!r.ok) throw Object.assign(new Error(body?.error ?? `Erreur ${r.status}`), { status: r.status, body });
  return body as T;
}

function becomeUser(email: string, role: Role, decks: DeckInfo[], pending = 0) {
  remote = new Map(decks.map((d) => [d.id, JSON.stringify(d)]));
  store.set(EMAIL_KEY, email);
  store.set(ROLE_KEY, role);
  store.set(CACHE_KEY, JSON.stringify(decks));
  setState({ status: "user", email, role, decks, syncError: null, pending });
}

function becomeGuest() {
  remote = new Map();
  store.set(EMAIL_KEY, null);
  store.set(ROLE_KEY, null);
  store.set(CACHE_KEY, null);
  setState({ status: "guest", email: null, role: null, decks: loadCustomDecks(), syncError: null, id: null, name: null, pseudo: null });
}

interface Me { id?: number; email: string; role: Role; pending?: number; name?: string; pseudo?: string | null }

/** Choisit le pseudo du compte (affiché aux autres joueurs, unique). */
export async function setAccountPseudo(name: string): Promise<void> {
  const r = await api<{ name: string }>("/api/me/name", { method: "PUT", json: { name } });
  setState({ name: r.name, pseudo: r.name });
}

/** Au démarrage : session ouverte ? */
async function check() {
  try {
    const me = await api<Me>("/api/me");
    becomeUser(me.email, me.role, await api<DeckInfo[]>("/api/me/decks"), me.pending ?? 0);
    setState({ id: me.id ?? null, name: me.name ?? null, pseudo: me.pseudo ?? null });
  } catch (err) {
    // Serveur injoignable : on garde la copie locale du compte, sans rien perdre.
    if ((err as { status?: number }).status === 401) becomeGuest();
    else setState({ status: state.email ? "user" : "guest", decks: state.email ? state.decks : loadCustomDecks() });
  }
}
void check();

/** Envoie les decks modifiés ou supprimés depuis le dernier enregistrement. */
let syncing: Promise<void> = Promise.resolve();
function sync(decks: DeckInfo[]) {
  syncing = syncing.then(async () => {
    try {
      const ids = new Set(decks.map((d) => d.id));
      for (const d of decks) {
        const json = JSON.stringify(d);
        if (remote.get(d.id) === json) continue;
        await api(`/api/me/decks/${encodeURIComponent(d.id)}`, { method: "PUT", json: d });
        remote.set(d.id, json);
      }
      for (const id of [...remote.keys()]) {
        if (ids.has(id)) continue;
        await api(`/api/me/decks/${encodeURIComponent(id)}`, { method: "DELETE", json: {} });
        remote.delete(id);
      }
      if (state.syncError) setState({ syncError: null });
    } catch (err) {
      if ((err as { status?: number }).status === 401) { becomeGuest(); return; }
      setState({ syncError: (err as Error).message });
    }
  });
}

let pending: ReturnType<typeof setTimeout> | undefined;

/** Remplace la liste de « mes decks » (compte ou stockage local). */
export function saveMyDecks(decks: DeckInfo[]) {
  if (state.status === "user") {
    store.set(CACHE_KEY, JSON.stringify(decks));
    setState({ decks });
    // Saisie (nom du deck…) : on attend une courte pause avant d'enregistrer sur le serveur.
    clearTimeout(pending);
    pending = setTimeout(() => { pending = undefined; sync(state.decks); }, 700);
  } else {
    saveCustomDecks(decks);
    setState({ decks });
  }
}

export function useAccount(): AccountState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

export const openLogin = (mode: "login" | "signup" = "login") => setState({ loginOpen: true, loginMode: mode });
export const setPending = (pending: number) => setState({ pending });

/** Demande de compte : les administrateurs sont prévenus et l'acceptent (ou non). */
export async function requestSignup(email: string): Promise<void> {
  await api("/api/auth/signup", { method: "POST", json: { email } });
}
export const closeLogin = () => setState({ loginOpen: false });

/** Demande l'envoi d'un code de connexion. */
export async function requestCode(email: string): Promise<void> {
  await api("/api/auth/code", { method: "POST", json: { email } });
}

/**
 * Vérifie le code et ouvre la session. Les decks locaux absents du compte y sont ajoutés.
 * Renvoie le nombre de decks ajoutés.
 */
export async function verifyCode(email: string, code: string): Promise<number> {
  const me = await api<{ email: string; role: Role }>("/api/auth/verify", { method: "POST", json: { email, code } });
  const decks = await api<DeckInfo[]>("/api/me/decks");
  becomeUser(me.email, me.role, decks);
  void api<Me>("/api/me").then((m) => setState({ pending: m.pending ?? 0, id: m.id ?? null, name: m.name ?? null, pseudo: m.pseudo ?? null })).catch(() => {});
  const known = new Set(decks.map((d) => d.id));
  const added = loadCustomDecks().filter((d) => !known.has(d.id));
  if (added.length) { saveMyDecks([...decks, ...added]); flush(); }
  await syncing;
  return added.length;
}

/** Enregistre tout de suite ce qui attend (avant de quitter, de se déconnecter…). */
function flush() {
  if (pending === undefined) return;
  clearTimeout(pending);
  pending = undefined;
  if (state.status === "user") sync(state.decks);
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flush);

export async function logout(): Promise<void> {
  flush();
  await syncing;
  await api("/api/auth/logout", { method: "POST", json: {} }).catch(() => {});
  becomeGuest();
}

/** Administration des comptes (réservée aux administrateurs). */
export interface SignupRequest { email: string; createdAt: number }
export interface AccountRow { id: number; email: string; role: Role; createdAt: number; lastLogin: number | null; invitedBy: string | null; decks: number }
export const adminApi = {
  users: () => api<AccountRow[]>("/api/admin/users"),
  invite: (email: string, role: Role) => api<{ users: AccountRow[]; sent: boolean }>("/api/admin/invite", { method: "POST", json: { email, role } }),
  setRole: (id: number, role: Role) => api<AccountRow[]>(`/api/admin/users/${id}`, { method: "PATCH", json: { role } }),
  remove: (id: number) => api<AccountRow[]>(`/api/admin/users/${id}`, { method: "DELETE", json: {} }),
  requests: () => api<SignupRequest[]>("/api/admin/requests"),
  accept: (email: string, role: Role) => api<{ users: AccountRow[]; requests: SignupRequest[]; sent: boolean }>("/api/admin/requests/accept", { method: "POST", json: { email, role } }),
  reject: (email: string) => api<{ users: AccountRow[]; requests: SignupRequest[] }>("/api/admin/requests/reject", { method: "POST", json: { email } }),
};
