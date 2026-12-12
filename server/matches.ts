/**
 * Historique des parties (comptes connectés seulement) et replays.
 *
 *   GET  /api/matches                 parties du compte (les plus récentes, sans les replays)
 *   GET  /api/matches/<id>/replay     de quoi rejouer une partie : graine, decks, réponses données au moteur
 *   POST /api/matches                 enregistre un duel contre l'IA (joué dans le navigateur)
 *   POST /api/matches/<id>/share      lien de partage du replay (créé une fois, toujours le même ensuite)
 *   GET  /api/replays/<jeton>         replay partagé : lisible par tous ceux qui ont le lien, sans compte
 *
 * Les parties en ligne sont enregistrées par la salle elle-même, à la fin du duel (server/party.ts), pour les deux
 * joueurs qui ont un compte : le résultat y est celui de la salle (abandon, temps écoulé, déconnexion compris).
 *
 * Replay : le moteur est déterministe. La graine, les decks et la liste de toutes les réponses données au moteur
 * (des deux joueurs) redonnent exactement le même duel. Une mise à jour du moteur ou des scripts des cartes peut
 * décaler un vieux replay : le lecteur le détecte (réponse refusée) et le dit.
 */
import type { Accounts } from "./accounts.ts";
import type { App, Db } from "./platform.ts";
import { hourlyLimit, json, readJson, token } from "./util.ts";

export const MATCH_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    opponent TEXT NOT NULL,
    opponent_user INTEGER,
    result TEXT NOT NULL,
    reason TEXT NOT NULL,
    my_deck TEXT NOT NULL,
    opp_deck TEXT NOT NULL,
    format TEXT,
    went_first INTEGER NOT NULL,
    turns INTEGER,
    my_lp INTEGER,
    opp_lp INTEGER,
    played_at INTEGER NOT NULL,
    replay TEXT,
    share_token TEXT,
    duration INTEGER,
    timer INTEGER
  )`,
  "CREATE INDEX IF NOT EXISTS matches_user ON matches (user_id, played_at)",
  "CREATE UNIQUE INDEX IF NOT EXISTS matches_share ON matches (share_token)",
];

/** Colonnes ajoutées après la création de la table (bases déjà créées) : ajoutées si elles manquent. */
const MATCH_COLUMNS_ADDED = ["duration INTEGER", "timer INTEGER"];

/** Parties gardées par compte (les plus anciennes partent). */
const MAX_MATCHES = 500;
/** Taille maximale d'un replay (JSON). Un duel ordinaire fait quelques dizaines de Ko. */
const MAX_REPLAY = 600 * 1024;
const MAX_MOVES = 20_000;

export type MatchKind = "ai" | "online";
export type MatchResult = "win" | "loss" | "draw";
/** duel : fin normale ; turns : limite de tours ; forfeit, timeout, disconnect : parties en ligne. */
export type MatchReason = "duel" | "turns" | "forfeit" | "timeout" | "disconnect";

export interface ReplayDeck { name: string; main: number[]; extra: number[] }

/** De quoi rejouer un duel, vu par le joueur du compte. */
export interface ReplayData {
  v: 1;
  seed: number;
  goFirst: boolean;
  /** Règles du moteur (contre l'IA) ; en ligne : déduites du format. */
  rules?: string;
  format?: string;
  myDeck: ReplayDeck;
  oppDeck: ReplayDeck;
  oppName: string;
  /** Toutes les réponses données au moteur, dans l'ordre (JSON, BigInt sous la forme { "$big": "…" }). */
  moves: string[];
}

export interface MatchInsert {
  userId: number;
  kind: MatchKind;
  opponent: string;
  opponentUser: number | null;
  result: MatchResult;
  reason: MatchReason;
  myDeck: string;
  oppDeck: string;
  format: string | null;
  wentFirst: boolean;
  turns: number | null;
  myLp: number | null;
  oppLp: number | null;
  /** Durée du duel, en secondes. */
  duration: number | null;
  /** Chrono : secondes de réflexion par tour (0 : sans chrono). */
  timer: number;
  replay: ReplayData | null;
}

let prepared: Promise<void> | null = null;
/** Tables créées une fois par instance (le Worker et chaque salle de partie peuvent y écrire les premiers). */
export function prepareMatches(db: Db): Promise<void> {
  if (!prepared) {
    prepared = (async () => {
      for (const sql of MATCH_SCHEMA) await db.run(sql);
      const have = new Set((await db.all<{ name: string }>("PRAGMA table_info(matches)")).map((c) => c.name));
      for (const col of MATCH_COLUMNS_ADDED) if (!have.has(col.split(" ")[0]!)) await db.run(`ALTER TABLE matches ADD COLUMN ${col}`);
    })();
    prepared.catch(() => { prepared = null; });
  }
  return prepared;
}

export async function insertMatch(db: Db, m: MatchInsert): Promise<number | null> {
  await prepareMatches(db);
  const replay = m.replay ? JSON.stringify(m.replay) : null;
  const row = await db.get<{ id: number }>(
    `INSERT INTO matches (user_id, kind, opponent, opponent_user, result, reason, my_deck, opp_deck, format, went_first, turns, my_lp, opp_lp, played_at, replay, duration, timer)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    m.userId, m.kind, m.opponent.slice(0, 40), m.opponentUser, m.result, m.reason, m.myDeck.slice(0, 80), m.oppDeck.slice(0, 80),
    m.format, m.wentFirst ? 1 : 0, m.turns, m.myLp, m.oppLp, Date.now(), replay && replay.length <= MAX_REPLAY ? replay : null,
    m.duration, m.timer);
  // Au-delà de MAX_MATCHES : les plus anciennes disparaissent.
  await db.run(
    `DELETE FROM matches WHERE user_id = ? AND id NOT IN (SELECT id FROM matches WHERE user_id = ? ORDER BY played_at DESC LIMIT ${MAX_MATCHES})`,
    m.userId, m.userId);
  return row?.id ?? null;
}

interface MatchRow {
  id: number; kind: MatchKind; opponent: string; opponent_user: number | null; result: MatchResult; reason: MatchReason;
  my_deck: string; opp_deck: string; format: string | null; went_first: number; turns: number | null; my_lp: number | null;
  opp_lp: number | null; played_at: number; has_replay: number; share_token: string | null; duration: number | null; timer: number | null;
}

const summary = (r: MatchRow) => ({
  id: r.id, kind: r.kind, opponent: r.opponent, result: r.result, reason: r.reason, myDeck: r.my_deck, oppDeck: r.opp_deck,
  format: r.format, wentFirst: !!r.went_first, turns: r.turns, myLp: r.my_lp, oppLp: r.opp_lp, playedAt: r.played_at, replay: !!r.has_replay,
  shared: r.share_token, duration: r.duration, timer: r.timer ?? 0,
});

/** Colonnes du résumé d'une partie (table nommée m dans les requêtes). */
const COLUMNS = `m.id, m.kind, m.opponent, m.opponent_user, m.result, m.reason, m.my_deck, m.opp_deck, m.format, m.went_first, m.turns,
  m.my_lp, m.opp_lp, m.played_at, m.replay IS NOT NULL AS has_replay, m.share_token, m.duration, m.timer`;

// --- Vérification d'un duel contre l'IA envoyé par le navigateur ---

const str = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
const codes = (v: unknown, max: number) =>
  Array.isArray(v) && v.length <= max && v.every((c) => typeof c === "number" && Number.isInteger(c) && c > 0 && c < 2 ** 31) ? (v as number[]) : null;

function cleanDeck(v: unknown): ReplayDeck | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  const name = str(d.name, 80), main = codes(d.main, 90), extra = codes(d.extra, 30);
  return name && main && extra ? { name, main, extra } : null;
}

export function cleanReplay(v: unknown): ReplayData | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const seed = int(r.seed, 0, 2 ** 31), myDeck = cleanDeck(r.myDeck), oppDeck = cleanDeck(r.oppDeck), oppName = str(r.oppName, 40);
  const moves = Array.isArray(r.moves) && r.moves.length <= MAX_MOVES && r.moves.every((m) => typeof m === "string" && m.length <= 4000) ? (r.moves as string[]) : null;
  if (seed === null || !myDeck || !oppDeck || !oppName || !moves || typeof r.goFirst !== "boolean") return null;
  const out: ReplayData = { v: 1, seed, goFirst: r.goFirst, myDeck, oppDeck, oppName, moves };
  const rules = str(r.rules, 10), format = str(r.format, 20);
  if (rules) out.rules = rules;
  if (format) out.format = format;
  return out;
}

const RESULTS: MatchResult[] = ["win", "loss", "draw"];

export function matchesService(acc: Accounts): App {
  const postLimit = hourlyLimit(120);
  const db = async () => {
    const d = await acc.db();
    await prepareMatches(d);
    return d;
  };

  return async (req) => {
    const path = new URL(req.url).pathname;
    const shared = /^\/api\/replays\/([\w-]{20,64})$/.exec(path);
    if (!shared && path !== "/api/matches" && !path.startsWith("/api/matches/")) return null;
    if (req.method !== "GET" && !(req.headers.get("content-type") ?? "").startsWith("application/json")) return json(415, { error: "JSON attendu" });
    try {
      // Replay partagé : public (le jeton du lien suffit).
      if (shared) {
        if (req.method !== "GET") return json(405, { error: "Méthode non permise" });
        const row = await (await db()).get<MatchRow & { replay: string | null; name: string | null }>(
          `SELECT ${COLUMNS}, m.replay, u.name
           FROM matches m JOIN users u ON u.id = m.user_id WHERE m.share_token = ?`, shared[1]!);
        if (!row?.replay) return json(404, { error: "Ce replay n'existe pas ou n'est plus partagé" });
        const { shared: _token, ...match } = summary(row);
        // Lien public : le pseudo seulement, jamais une partie de l'adresse e-mail.
        return json(200, { match, owner: row.name || "Un joueur", replay: JSON.parse(row.replay) as unknown });
      }
      const user = await acc.userOf(req);
      if (!user) return json(401, { error: "Connectez-vous pour garder l'historique de vos parties" });
      const d = await db();
      if (path === "/api/matches" && req.method === "GET") {
        const rows = await d.all<MatchRow>(`SELECT ${COLUMNS} FROM matches m WHERE m.user_id = ? ORDER BY played_at DESC LIMIT ${MAX_MATCHES}`, user.id);
        return json(200, { matches: rows.map(summary) });
      }
      const m = /^\/api\/matches\/(\d{1,12})\/replay$/.exec(path);
      if (m && req.method === "GET") {
        const row = await d.get<MatchRow & { replay: string | null }>(`SELECT ${COLUMNS}, m.replay FROM matches m WHERE m.id = ? AND m.user_id = ?`, Number(m[1]), user.id);
        if (!row) return json(404, { error: "Partie introuvable" });
        if (!row.replay) return json(404, { error: "Pas de replay pour cette partie" });
        return json(200, { match: summary(row), replay: JSON.parse(row.replay) as unknown });
      }
      const sh = /^\/api\/matches\/(\d{1,12})\/share$/.exec(path);
      if (sh && req.method === "POST") {
        const row = await d.get<{ share_token: string | null; ok: number }>(
          "SELECT share_token, replay IS NOT NULL AS ok FROM matches WHERE id = ? AND user_id = ?", Number(sh[1]), user.id);
        if (!row) return json(404, { error: "Partie introuvable" });
        if (!row.ok) return json(400, { error: "Pas de replay pour cette partie" });
        if (row.share_token) return json(200, { token: row.share_token });
        // Deux demandes en même temps : la première écrite gagne, les deux renvoient le même jeton.
        await d.run("UPDATE matches SET share_token = ? WHERE id = ? AND user_id = ? AND share_token IS NULL", token(), Number(sh[1]), user.id);
        const saved = await d.get<{ share_token: string }>("SELECT share_token FROM matches WHERE id = ? AND user_id = ?", Number(sh[1]), user.id);
        return json(200, { token: saved!.share_token });
      }
      if (path === "/api/matches" && req.method === "POST") {
        if (!postLimit(String(user.id))) return json(429, { error: "Trop de parties enregistrées : réessayez plus tard" });
        const body = await readJson(req, MAX_REPLAY + 16 * 1024);
        const ai = body?.ai === "simulation" || body?.ai === "heuristic" || body?.ai === "random" ? body.ai : null;
        const result = RESULTS.find((x) => x === body?.result) ?? null;
        const reason = body?.reason === "turns" || body?.reason === "timeout" ? body.reason : "duel";
        const replay = cleanReplay(body?.replay);
        if (!ai || !result || !replay) return json(400, { error: "Partie invalide" });
        // Contre l'IA, la durée n'a de sens qu'avec un chrono ; en ligne, elle est toujours mesurée (par la salle).
        const timer = int(body?.timer, 0, 3600) ?? 0;
        const id = await insertMatch(d, {
          userId: user.id, kind: "ai", opponent: ai, opponentUser: null, result, reason,
          myDeck: replay.myDeck.name, oppDeck: replay.oppDeck.name, format: str(body?.format, 20), wentFirst: replay.goFirst,
          turns: int(body?.turns, 0, 10_000), myLp: int(body?.myLp, 0, 10_000_000), oppLp: int(body?.oppLp, 0, 10_000_000),
          timer, duration: timer ? int(body?.duration, 0, 7 * 86_400) : null, replay,
        });
        return json(200, { id });
      }
      return json(404, { error: "Inconnu" });
    } catch (err) {
      console.error("[historique]", err);
      return json(500, { error: "Erreur du serveur" });
    }
  };
}
