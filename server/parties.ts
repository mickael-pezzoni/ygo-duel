/**
 * Parties en ligne et amis (routes HTTP ; le temps réel passe par la salle, server/party.ts).
 *
 *   POST   /api/parties { name?, settings }     crée une partie : { code, token } (jeton de l'hôte)
 *   GET    /api/parties                         parties publiques en attente d'un adversaire
 *   GET    /api/parties/live                    duels publics en cours, ouverts à tous les spectateurs
 *   GET    /api/parties/<code>                  infos d'une partie (avant de la rejoindre)
 *   GET    /api/parties/<code>/ws?token&name[&watch=1]  connexion temps réel (WebSocket) ; watch : en spectateur
 *   POST   /api/parties/<code>/invite { to }    invite un ami (compte)
 *
 * Amis (comptes seulement) :
 *   GET    /api/friends                         amis (en ligne ou non), demandes reçues et envoyées, invitations
 *   POST   /api/friends { name }                demande d'ami (par pseudo) ; acceptée d'office si l'autre l'avait demandé
 *   POST   /api/friends/<id>/accept             accepte une demande
 *   DELETE /api/friends/<id>                    retire un ami, refuse ou annule une demande
 *   DELETE /api/invites/<code>                  écarte une invitation reçue
 *
 * Sans compte, on joue sous un pseudo choisi (gardé dans le navigateur) ; avec un compte, sous son pseudo.
 */
import { cleanPseudo, displayName, PSEUDO, type Accounts } from "./accounts.ts";
import { cleanSettings, PartyRoom, type Identity, type PartyConn, type PartyRow, type PartyStore, type RoomState } from "./party.ts";
import type { App, Db, Platform } from "./platform.ts";
import { clientIp, hourlyLimit, json, jsonOnly, readJson, sha256, token } from "./util.ts";

export const PARTY_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS parties (
    code TEXT PRIMARY KEY,
    host_token TEXT NOT NULL,
    host_name TEXT NOT NULL,
    host_user INTEGER,
    settings TEXT NOT NULL,
    status TEXT NOT NULL,
    guest_name TEXT,
    host_online INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS parties_open ON parties (status, updated_at)",
  `CREATE TABLE IF NOT EXISTS friends (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, friend_id)
  )`,
  `CREATE TABLE IF NOT EXISTS party_invites (
    to_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    from_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (to_user, code)
  )`,
  // Salles des parties sous Node (sur Cloudflare : stockage du Durable Object).
  "CREATE TABLE IF NOT EXISTS party_rooms (code TEXT PRIMARY KEY, state TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS party_moves (code TEXT NOT NULL, i INTEGER NOT NULL, move TEXT NOT NULL, PRIMARY KEY (code, i))",
];

/** Codes de partie : 6 caractères sans ambiguïté (ni 0/O, ni 1/I/L). */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PARTY_CODE = /^[A-HJKMNP-Z2-9]{6}$/;
const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ALPHABET[b % ALPHABET.length]).join("");

/** Ami « en ligne » : vu il y a moins de 3 minutes. */
const ONLINE = 3 * 60_000;
/** Une partie en attente disparaît de la liste après 2 heures sans nouvelles. */
const STALE = 2 * 3_600_000;
const MAX_FRIENDS = 300;

export interface Parties {
  app: App;
  db(): Promise<Db>;
  /** Joueur d'une connexion temps réel (jeton et pseudo dans l'adresse, compte par le cookie), ou une réponse d'erreur. */
  identity(req: Request): Promise<Identity | Response>;
}

export function partiesService(p: Platform, acc: Accounts): Parties {
  let ready: Promise<Db> | null = null;
  const db = () => {
    if (!ready) {
      ready = acc.db().then(async (d) => {
        for (const sql of PARTY_SCHEMA) await d.run(sql);
        // Colonnes ajoutées après coup (mode spectateur).
        const cols = (await d.all<{ name: string }>("PRAGMA table_info(parties)")).map((c) => c.name);
        if (!cols.includes("guest_user")) await d.run("ALTER TABLE parties ADD COLUMN guest_user INTEGER");
        if (!cols.includes("live")) await d.run("ALTER TABLE parties ADD COLUMN live TEXT");
        return d;
      });
      ready.catch(() => { ready = null; });
    }
    return ready;
  };
  const createLimit = hourlyLimit(30);
  const friendLimit = hourlyLimit(60);

  const identity = async (req: Request): Promise<Identity | Response> => {
    const url = new URL(req.url);
    const t = url.searchParams.get("token") ?? "";
    if (!/^[\w-]{32,64}$/.test(t)) return json(400, { error: "Jeton invalide" });
    const watch = url.searchParams.get("watch") === "1";
    const user = await acc.userOf(req);
    if (user) return { token: t, name: displayName(user), userId: user.id, watch };
    const name = cleanPseudo(url.searchParams.get("name"));
    return { token: t, name: PSEUDO.test(name) ? name : "Invité", userId: null, watch };
  };

  const create = async (req: Request) => {
    if (!createLimit(clientIp(req))) return json(429, { error: "Trop de parties créées : réessayez plus tard" });
    const body = await readJson(req, 16 * 1024);
    const settings = cleanSettings(body?.settings);
    if (!settings) return json(400, { error: "Réglages invalides" });
    const user = await acc.userOf(req);
    const name = user ? displayName(user) : cleanPseudo(body?.name);
    if (!PSEUDO.test(name)) return json(400, { error: "Choisissez un pseudo (2 à 20 caractères)" });
    const d = await db();
    const now = Date.now();
    // Ménage : parties anciennes.
    await d.run("DELETE FROM parties WHERE updated_at < ?", now - 7 * 86_400_000);
    await d.run("DELETE FROM party_invites WHERE created_at < ?", now - 86_400_000);
    const hostToken = token();
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = newCode();
      if (await d.get("SELECT 1 AS x FROM parties WHERE code = ?", code)) continue;
      await d.run(`INSERT INTO parties (code, host_token, host_name, host_user, settings, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)`, code, await sha256(hostToken), name, user?.id ?? null, JSON.stringify(settings), now, now);
      return json(200, { code, token: hostToken, name });
    }
    return json(503, { error: "Réessayez" });
  };

  const list = async () => {
    const rows = await (await db()).all<PartyRow>(
      `SELECT code, host_name, settings, created_at, updated_at FROM parties
       WHERE status = 'waiting' AND guest_name IS NULL AND host_online = 1 AND updated_at > ?
         AND json_extract(settings, '$.public') = 1
       ORDER BY created_at DESC LIMIT 50`, Date.now() - STALE);
    return rows.map((r) => ({ code: r.code, host: r.host_name, settings: JSON.parse(r.settings) as unknown, createdAt: r.created_at }));
  };

  /** Duels publics en cours que tout le monde peut regarder. */
  const live = async () => {
    const rows = await (await db()).all<PartyRow>(
      `SELECT code, host_name, guest_name, settings, live, created_at, updated_at FROM parties
       WHERE status = 'playing' AND updated_at > ? AND json_extract(settings, '$.public') = 1
         AND COALESCE(json_extract(settings, '$.spectators'), 'all') = 'all'
       ORDER BY updated_at DESC LIMIT 30`, Date.now() - STALE);
    return rows.map((r) => {
      const l = r.live ? JSON.parse(r.live) as { turn?: number; lp?: [number, number] | null; watchers?: number } : {};
      return {
        code: r.code, host: r.host_name, guest: r.guest_name ?? "", settings: JSON.parse(r.settings) as unknown,
        turn: l.turn ?? 0, lp: l.lp ?? null, watchers: l.watchers ?? 0,
      };
    });
  };

  const info = async (code: string) => {
    const r = await (await db()).get<PartyRow>("SELECT * FROM parties WHERE code = ?", code);
    if (!r || r.status === "closed") return json(404, { error: "Cette partie n'existe pas ou est terminée." });
    return json(200, {
      code, host: r.host_name, guest: r.guest_name, status: r.status, hostOnline: !!r.host_online,
      spectators: (JSON.parse(r.settings) as { spectators?: string }).spectators ?? "all",
      settings: JSON.parse(r.settings) as unknown,
    });
  };

  // --- Amis ---

  type Friend = { id: number; email: string; name: string | null; last_seen: number | null };
  const person = (f: Friend, now: number) => ({ id: f.id, name: displayName(f), online: !!f.last_seen && now - f.last_seen < ONLINE });

  const friends = async (userId: number) => {
    const d = await db();
    const now = Date.now();
    await d.run("UPDATE users SET last_seen = ? WHERE id = ?", now, userId);
    const accepted = await d.all<Friend>(
      `SELECT u.id, u.email, u.name, u.last_seen FROM friends f JOIN users u
         ON u.id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
       WHERE (f.user_id = ? OR f.friend_id = ?) AND f.status = 'accepted'`, userId, userId, userId);
    const incoming = await d.all<Friend>(
      "SELECT u.id, u.email, u.name, u.last_seen FROM friends f JOIN users u ON u.id = f.user_id WHERE f.friend_id = ? AND f.status = 'pending'", userId);
    const outgoing = await d.all<Friend>(
      "SELECT u.id, u.email, u.name, u.last_seen FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.status = 'pending'", userId);
    const invites = await d.all<{ code: string; from_user: number; created_at: number; name: string | null; email: string }>(
      `SELECT i.code, i.from_user, i.created_at, u.name, u.email FROM party_invites i
         JOIN parties p ON p.code = i.code JOIN users u ON u.id = i.from_user
       WHERE i.to_user = ? AND p.status = 'waiting' AND p.guest_name IS NULL AND p.updated_at > ?
       ORDER BY i.created_at DESC`, userId, now - STALE);
    // Amis en plein duel (partie qui accepte des spectateurs) : on peut aller les regarder.
    const playing = new Map<number, string>();
    if (accepted.length) {
      const ids = accepted.map((f) => f.id);
      const marks = ids.map(() => "?").join(", ");
      const rows = await d.all<{ code: string; host_user: number | null; guest_user: number | null }>(
        `SELECT code, host_user, guest_user FROM parties
         WHERE status = 'playing' AND updated_at > ? AND COALESCE(json_extract(settings, '$.spectators'), 'all') != 'none'
           AND (host_user IN (${marks}) OR guest_user IN (${marks}))`, now - STALE, ...ids, ...ids);
      for (const r of rows) for (const u of [r.host_user, r.guest_user]) if (u !== null && ids.includes(u)) playing.set(u, r.code);
    }
    return {
      friends: accepted.map((f) => ({ ...person(f, now), ...(playing.has(f.id) ? { playing: playing.get(f.id) } : {}) })).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)),
      incoming: incoming.map((f) => person(f, now)),
      outgoing: outgoing.map((f) => person(f, now)),
      invites: invites.map((i) => ({ code: i.code, from: displayName(i), at: i.created_at })),
    };
  };

  const addFriend = async (userId: number, req: Request) => {
    if (!friendLimit(String(userId))) return json(429, { error: "Trop de demandes : réessayez plus tard" });
    const name = cleanPseudo((await readJson(req, 4096))?.name);
    if (!name) return json(400, { error: "Indiquez un pseudo" });
    const d = await db();
    const target = await d.get<{ id: number }>("SELECT id FROM users WHERE name = ? COLLATE NOCASE", name);
    if (!target) return json(404, { error: "Aucun joueur avec ce pseudo" });
    if (target.id === userId) return json(400, { error: "C'est vous !" });
    const n = (await d.get<{ n: number }>("SELECT COUNT(*) AS n FROM friends WHERE user_id = ? OR friend_id = ?", userId, userId))?.n ?? 0;
    if (n >= MAX_FRIENDS) return json(400, { error: "Liste d'amis pleine" });
    const theirs = await d.get<{ status: string }>("SELECT status FROM friends WHERE user_id = ? AND friend_id = ?", target.id, userId);
    if (theirs) {
      if (theirs.status === "pending") await d.run("UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ?", target.id, userId);
      return json(200, { status: "accepted" });
    }
    const mine = await d.get<{ status: string }>("SELECT status FROM friends WHERE user_id = ? AND friend_id = ?", userId, target.id);
    if (mine) return json(200, { status: mine.status });
    await d.run("INSERT INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)", userId, target.id, Date.now());
    return json(200, { status: "pending" });
  };

  const areFriends = async (a: number, b: number) => !!(await (await db()).get(
    "SELECT 1 AS x FROM friends WHERE status = 'accepted' AND ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))", a, b, b, a));

  const app: App = async (req) => {
    const path = new URL(req.url).pathname;
    if (!path.startsWith("/api/parties") && !path.startsWith("/api/friends") && !path.startsWith("/api/invites/")) return null;
    if (!jsonOnly(req)) return json(415, { error: "JSON attendu" });
    const method = req.method;
    try {
      if (path === "/api/parties" && method === "POST") return await create(req);
      if (path === "/api/parties" && method === "GET") return json(200, await list());
      if (path === "/api/parties/live" && method === "GET") return json(200, await live());
      const pm = /^\/api\/parties\/([A-Z0-9]{6})(\/ws|\/invite)?$/.exec(path);
      if (pm && !PARTY_CODE.test(pm[1]!)) return json(404, { error: "Code de partie invalide" });
      if (pm && !pm[2] && method === "GET") return await info(pm[1]!);
      if (pm && pm[2] === "/ws") {
        if ((req.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") return json(426, { error: "WebSocket attendu" });
        if (!p.partySocket) return json(501, { error: "Temps réel indisponible" });
        const id = await identity(req);
        if (id instanceof Response) return id;
        if (!(await (await db()).get("SELECT 1 AS x FROM parties WHERE code = ?", pm[1]!))) return json(404, { error: "Partie introuvable" });
        return await p.partySocket(req, pm[1]!, id);
      }
      const user = await acc.userOf(req);
      if (!user) return json(401, { error: "Non connecté" });
      if (pm && pm[2] === "/invite" && method === "POST") {
        const to = (await readJson(req, 1024))?.to;
        if (typeof to !== "number" || !(await areFriends(user.id, to))) return json(400, { error: "Vous ne pouvez inviter que vos amis" });
        const party = await (await db()).get<PartyRow>("SELECT status FROM parties WHERE code = ?", pm[1]!);
        if (!party || party.status !== "waiting") return json(400, { error: "Cette partie n'attend plus personne" });
        await (await db()).run(`INSERT INTO party_invites (to_user, code, from_user, created_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(to_user, code) DO UPDATE SET created_at = excluded.created_at`, to, pm[1]!, user.id, Date.now());
        return json(200, { ok: true });
      }
      const im = /^\/api\/invites\/([A-Z0-9]{6})$/.exec(path);
      if (im && method === "DELETE") {
        await (await db()).run("DELETE FROM party_invites WHERE to_user = ? AND code = ?", user.id, im[1]!);
        return json(200, { ok: true });
      }
      if (path === "/api/friends" && method === "GET") return json(200, await friends(user.id));
      if (path === "/api/friends" && method === "POST") return await addFriend(user.id, req);
      const fm = /^\/api\/friends\/(\d+)(\/accept)?$/.exec(path);
      if (fm && fm[2] && method === "POST") {
        await (await db()).run("UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ? AND status = 'pending'", Number(fm[1]), user.id);
        return json(200, { ok: true });
      }
      if (fm && !fm[2] && method === "DELETE") {
        const other = Number(fm[1]);
        await (await db()).run("DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)", user.id, other, other, user.id);
        return json(200, { ok: true });
      }
      return json(404, { error: "Inconnu" });
    } catch (err) {
      console.error("[parties]", err);
      return json(500, { error: "Erreur du serveur" });
    }
  };

  return { app, db, identity };
}

/** Stockage d'une salle dans la base SQLite (Node). */
export function sqlStore(db: () => Promise<Db>, code: string): PartyStore {
  return {
    load: async () => {
      const row = await (await db()).get<{ state: string }>("SELECT state FROM party_rooms WHERE code = ?", code);
      return row ? (JSON.parse(row.state) as RoomState) : null;
    },
    save: async (s) => {
      await (await db()).run("INSERT INTO party_rooms (code, state) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET state = excluded.state", code, JSON.stringify(s));
    },
    moves: async () => (await (await db()).all<{ move: string }>("SELECT move FROM party_moves WHERE code = ? ORDER BY i", code)).map((r) => r.move),
    append: async (i, move) => { await (await db()).run("INSERT OR IGNORE INTO party_moves (code, i, move) VALUES (?, ?, ?)", code, i, move); },
    clearMoves: async () => { await (await db()).run("DELETE FROM party_moves WHERE code = ?", code); },
  };
}

/** Salles tenues en mémoire par ce processus (Node) ; leur état est gardé dans la base. */
export function localRooms(db: () => Promise<Db>) {
  const rooms = new Map<string, { room: PartyRoom; conns: Set<PartyConn> }>();
  return {
    get(code: string) {
      let entry = rooms.get(code);
      if (!entry) {
        const conns = new Set<PartyConn>();
        entry = { room: new PartyRoom(code, { store: sqlStore(db, code), db, conns: () => [...conns] }), conns };
        rooms.set(code, entry);
      }
      return entry;
    },
    /** Salle sans plus personne : oubliée (elle sera relue depuis la base au besoin). */
    release(code: string) {
      const entry = rooms.get(code);
      if (entry && entry.conns.size === 0) rooms.delete(code);
    },
  };
}
