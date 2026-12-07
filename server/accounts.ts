/**
 * Comptes joueurs : connexion par code à usage unique envoyé par e-mail (Resend), session par cookie,
 * et decks rattachés au compte. Base SQLite intégrée à Node (node:sqlite) : aucune dépendance.
 *
 *   POST   /api/auth/code    { email }         envoie un code à 6 chiffres (valable 10 min)
 *   POST   /api/auth/verify  { email, code }   ouvre la session (cookie HttpOnly)
 *   POST   /api/auth/logout                    ferme la session
 *   GET    /api/me                             { email, role } ou 401
 *   GET    /api/me/decks                       decks du compte
 *   PUT    /api/me/decks/<id>   deck           crée ou remplace un deck
 *   DELETE /api/me/decks/<id>                  supprime un deck
 *
 * Comptes sur invitation : seuls les administrateurs créent des comptes (rôle « admin » ou « user »).
 *   GET    /api/admin/users                    comptes
 *   POST   /api/admin/invite { email, role }   crée le compte et prévient la personne par e-mail
 *   PATCH  /api/admin/users/<id> { role }      change le rôle
 *   DELETE /api/admin/users/<id>               supprime le compte (et ses decks)
 *
 * Variables d'environnement :
 *   ADMIN_EMAILS    adresses administratrices, séparées par des virgules (comptes créés au démarrage)
 *   RESEND_API_KEY  clé Resend ; sans elle, les e-mails sont écrits dans la console du serveur (développement)
 *   MAIL_FROM       expéditeur, sur un domaine vérifié chez Resend (« Duel <duel@mondomaine.fr> »)
 *   APP_URL         adresse publique du jeu, pour le lien des invitations (sinon : déduite de la requête)
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Handler } from "./api.ts";

const CODE_TTL = 10 * 60_000;
const CODE_ATTEMPTS = 5;
/** Délai minimal entre deux envois de code à la même adresse, et nombre maximal par heure. */
const RESEND_DELAY = 45_000;
const CODES_PER_HOUR = 6;
const SESSION_TTL = 180 * 86_400_000;
const COOKIE = "ygo_session";
const MAX_DECKS = 500;
const MAX_BODY = 256 * 1024;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function openDb(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_login INTEGER,
      role TEXT NOT NULL DEFAULT 'user',
      invited_by INTEGER
    );
    CREATE TABLE IF NOT EXISTS login_codes (
      email TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      sent_at INTEGER NOT NULL,
      sent_count INTEGER NOT NULL DEFAULT 1,
      window_start INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS decks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, id)
    );
  `);
  // Base créée avant les rôles.
  const cols = (db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("role")) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
  if (!cols.includes("invited_by")) db.exec("ALTER TABLE users ADD COLUMN invited_by INTEGER");
  // Administrateurs déclarés par l'environnement.
  for (const email of (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e))) {
    db.prepare(`INSERT INTO users (email, created_at, role) VALUES (?, ?, 'admin') ON CONFLICT(email) DO UPDATE SET role = 'admin'`).run(email, Date.now());
  }
  return db;
}

/** Envoie un e-mail (Resend), ou l'écrit dans la console si aucune clé n'est configurée. */
async function sendMail(to: string, subject: string, html: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`[comptes] e-mail pour ${to} (RESEND_API_KEY absente : non envoyé)\n  ${subject}\n  ${text.replace(/\n/g, "\n  ")}`);
    return true;
  }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.MAIL_FROM ?? "Duel <onboarding@resend.dev>", to: [to], subject, html, text }),
    });
    if (!r.ok) console.error(`[comptes] Resend a refusé l'envoi (${r.status}) : ${await r.text()}`);
    return r.ok;
  } catch (err) {
    console.error("[comptes] envoi impossible :", err);
    return false;
  }
}

const mailBox = (inner: string) => `<div style="font-family:system-ui,sans-serif;max-width:440px;margin:auto;padding:24px;color:#222">${inner}</div>`;
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const sendCode = (email: string, code: string) => sendMail(email, `${code} : votre code de connexion`,
  mailBox(`<h2 style="margin:0 0 12px">Votre code de connexion</h2>
    <p>Saisissez ce code dans le jeu pour vous connecter :</p>
    <p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:18px 0">${code}</p>
    <p style="color:#777;font-size:13px">Il expire dans 10 minutes. Si vous n'avez rien demandé, ignorez simplement ce message.</p>`),
  `Votre code de connexion : ${code}\nIl expire dans 10 minutes.`);

const sendInvite = (email: string, by: string, url: string) => sendMail(email, "Invitation à jouer à Duel",
  mailBox(`<h2 style="margin:0 0 12px">Vous êtes invité·e à jouer</h2>
    <p>${escapeHtml(by)} vous a créé un compte sur Duel, le simulateur de duels Yu-Gi-Oh! contre l'IA.</p>
    <p style="margin:22px 0"><a href="${escapeHtml(url)}" style="background:#1d4f7a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Ouvrir le jeu</a></p>
    <p style="color:#777;font-size:13px">Pour vous connecter, cliquez sur « Se connecter » et saisissez cette adresse : vous recevrez un code par e-mail.</p>`),
  `${by} vous a créé un compte sur Duel : ${url}\nPour vous connecter, cliquez sur « Se connecter » et saisissez cette adresse : vous recevrez un code par e-mail.`);

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("trop gros")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
};

function cookies(req: IncomingMessage): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim()));
  }
  return out;
}

/** Cookie « Secure » derrière HTTPS (directement ou via un proxy). */
const isHttps = (req: IncomingMessage) =>
  (req.socket as { encrypted?: boolean }).encrypted === true || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]!.trim() === "https";

function setSession(req: IncomingMessage, res: ServerResponse, token: string, maxAge: number) {
  res.setHeader("Set-Cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge / 1000)}${isHttps(req) ? "; Secure" : ""}`);
}

const normEmail = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/** Deck reçu du navigateur, vérifié et réduit aux champs connus ; null s'il est invalide. */
function cleanDeck(id: string, v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  const codes = (x: unknown, max: number) => Array.isArray(x) && x.length <= max && x.every((c) => Number.isInteger(c) && c >= 0 && c < 2 ** 32);
  if (typeof d.name !== "string" || d.name.length > 120 || !codes(d.main, 200) || !codes(d.extra, 60)) return null;
  if (d.side !== undefined && !codes(d.side, 60)) return null;
  const out: Record<string, unknown> = { id, name: d.name, main: d.main, extra: d.extra };
  if (d.side !== undefined) out.side = d.side;
  if (typeof d.format === "string" && /^[a-z]{1,20}$/.test(d.format)) out.format = d.format;
  if (d.ignoreBanlist === true) out.ignoreBanlist = true;
  if (Array.isArray(d.missing) && d.missing.length <= 100 && JSON.stringify(d.missing).length < 20_000) out.missing = d.missing;
  return out;
}

type Role = "admin" | "user";
interface User { id: number; email: string; role: Role }
const ROLES: Role[] = ["admin", "user"];

/** Adresse publique du jeu (lien des invitations). */
const appUrl = (req: IncomingMessage) =>
  process.env.APP_URL ?? `${isHttps(req) ? "https" : "http"}://${String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost")}/`;

export function accounts(dbPath: string): Handler {
  let db: DatabaseSync | null = null;
  const q = () => {
    if (!db) db = openDb(dbPath);
    return db;
  };
  /** Demandes de code par adresse IP (en mémoire) : limite les envois en masse. */
  const perIp = new Map<string, number[]>();

  const userOf = (req: IncomingMessage): User | null => {
    const token = cookies(req).get(COOKIE);
    if (!token) return null;
    const row = q().prepare(
      "SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    ).get(sha256(token), Date.now()) as User | undefined;
    return row ?? null;
  };
  const NO_ACCOUNT = "Cette adresse n'a pas de compte : les comptes sont créés sur invitation d'un administrateur.";

  const requestCode = async (req: IncomingMessage, res: ServerResponse) => {
    const body = (await readBody(req)) as { email?: unknown } | null;
    const email = normEmail(body?.email);
    if (!EMAIL.test(email) || email.length > 254) return json(res, 400, { error: "Adresse e-mail invalide" });
    if (!q().prepare("SELECT 1 FROM users WHERE email = ?").get(email)) return json(res, 403, { error: NO_ACCOUNT });
    const now = Date.now();
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim();
    const recent = (perIp.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= 20) return json(res, 429, { error: "Trop de demandes : réessayez plus tard" });
    const prev = q().prepare("SELECT sent_at, sent_count, window_start FROM login_codes WHERE email = ?").get(email) as
      { sent_at: number; sent_count: number; window_start: number } | undefined;
    if (prev && now - prev.sent_at < RESEND_DELAY) {
      return json(res, 429, { error: "Un code vient d'être envoyé : patientez un peu avant d'en redemander un", retryIn: Math.ceil((RESEND_DELAY - (now - prev.sent_at)) / 1000) });
    }
    const sameWindow = prev && now - prev.window_start < 3_600_000;
    if (sameWindow && prev.sent_count >= CODES_PER_HOUR) return json(res, 429, { error: "Trop de codes demandés : réessayez dans une heure" });
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    q().prepare(`INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at, sent_count, window_start)
      VALUES (?, ?, ?, 0, ?, 1, ?)
      ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0,
        sent_at = excluded.sent_at, sent_count = ?, window_start = ?`)
      .run(email, sha256(`${email}:${code}`), now + CODE_TTL, now, now, sameWindow ? prev.sent_count + 1 : 1, sameWindow ? prev.window_start : now);
    recent.push(now);
    perIp.set(ip, recent);
    if (perIp.size > 10_000) perIp.clear();
    if (!(await sendCode(email, code))) return json(res, 502, { error: "L'e-mail n'a pas pu être envoyé : réessayez" });
    json(res, 200, { ok: true });
  };

  const verify = async (req: IncomingMessage, res: ServerResponse) => {
    const body = (await readBody(req)) as { email?: unknown; code?: unknown } | null;
    const email = normEmail(body?.email);
    const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";
    const row = q().prepare("SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = ?").get(email) as
      { code_hash: string; expires_at: number; attempts: number } | undefined;
    const now = Date.now();
    if (!row || row.expires_at < now || row.attempts >= CODE_ATTEMPTS) {
      return json(res, 400, { error: "Code expiré : demandez-en un nouveau", expired: true });
    }
    const ok = /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256(`${email}:${code}`)));
    if (!ok) {
      q().prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?").run(email);
      const left = CODE_ATTEMPTS - row.attempts - 1;
      return json(res, 400, left > 0 ? { error: `Code incorrect (${left} essai${left > 1 ? "s" : ""} restant${left > 1 ? "s" : ""})` } : { error: "Code incorrect : demandez-en un nouveau", expired: true });
    }
    // Code utilisé : il ne sert plus (mais on garde l'historique des envois pour les limites).
    q().prepare("UPDATE login_codes SET expires_at = 0 WHERE email = ?").run(email);
    const user = q().prepare("SELECT id, role FROM users WHERE email = ?").get(email) as { id: number; role: Role } | undefined;
    if (!user) return json(res, 403, { error: NO_ACCOUNT });
    q().prepare("UPDATE users SET last_login = ? WHERE id = ?").run(now, user.id);
    const token = randomBytes(32).toString("base64url");
    q().prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(sha256(token), user.id, now, now + SESSION_TTL);
    q().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    setSession(req, res, token, SESSION_TTL);
    json(res, 200, { email, role: user.role });
  };

  const listUsers = () => q().prepare(`SELECT u.id, u.email, u.role, u.created_at AS createdAt, u.last_login AS lastLogin,
      i.email AS invitedBy, (SELECT COUNT(*) FROM decks d WHERE d.user_id = u.id) AS decks
    FROM users u LEFT JOIN users i ON i.id = u.invited_by ORDER BY u.created_at`).all();

  /** Routes d'administration (l'appelant est administrateur). */
  const admin = async (req: IncomingMessage, res: ServerResponse, path: string, method: string, me: User) => {
    if (path === "/api/admin/users" && method === "GET") return json(res, 200, listUsers());
    if (path === "/api/admin/invite" && method === "POST") {
      const body = (await readBody(req)) as { email?: unknown; role?: unknown } | null;
      const email = normEmail(body?.email);
      const role: Role = body?.role === "admin" ? "admin" : "user";
      if (!EMAIL.test(email) || email.length > 254) return json(res, 400, { error: "Adresse e-mail invalide" });
      if (q().prepare("SELECT 1 FROM users WHERE email = ?").get(email)) return json(res, 409, { error: "Cette adresse a déjà un compte" });
      q().prepare("INSERT INTO users (email, created_at, role, invited_by) VALUES (?, ?, ?, ?)").run(email, Date.now(), role, me.id);
      const sent = await sendInvite(email, me.email, appUrl(req));
      return json(res, 200, { users: listUsers(), sent });
    }
    const m = /^\/api\/admin\/users\/(\d+)$/.exec(path);
    if (!m) return json(res, 404, { error: "Inconnu" });
    const id = Number(m[1]);
    if (id === me.id) return json(res, 400, { error: "Impossible sur votre propre compte" });
    if (method === "PATCH") {
      const body = (await readBody(req)) as { role?: unknown } | null;
      if (!ROLES.includes(body?.role as Role)) return json(res, 400, { error: "Rôle inconnu" });
      q().prepare("UPDATE users SET role = ? WHERE id = ?").run(body!.role as Role, id);
      return json(res, 200, listUsers());
    }
    if (method === "DELETE") {
      q().prepare("DELETE FROM users WHERE id = ?").run(id);
      return json(res, 200, listUsers());
    }
    json(res, 404, { error: "Inconnu" });
  };

  const logout = (req: IncomingMessage, res: ServerResponse) => {
    const token = cookies(req).get(COOKIE);
    if (token) q().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
    setSession(req, res, "", 0);
    json(res, 200, { ok: true });
  };

  return async (req, res, next) => {
    const path = (req.url ?? "/").split("?")[0]!;
    if (!path.startsWith("/api/auth/") && path !== "/api/me" && !path.startsWith("/api/me/") && !path.startsWith("/api/admin/")) return next();
    const method = req.method ?? "GET";
    // Requêtes qui modifient : JSON uniquement (un autre site ne peut pas en envoyer sans autorisation).
    if (method !== "GET" && method !== "HEAD" && !(req.headers["content-type"] ?? "").startsWith("application/json")) {
      return json(res, 415, { error: "JSON attendu" });
    }
    try {
      if (path === "/api/auth/code" && method === "POST") return await requestCode(req, res);
      if (path === "/api/auth/verify" && method === "POST") return await verify(req, res);
      if (path === "/api/auth/logout" && method === "POST") return logout(req, res);
      const user = userOf(req);
      if (path === "/api/me" && method === "GET") return user ? json(res, 200, { email: user.email, role: user.role }) : json(res, 401, { error: "Non connecté" });
      if (!user) return json(res, 401, { error: "Non connecté" });
      if (path.startsWith("/api/admin/")) {
        if (user.role !== "admin") return json(res, 403, { error: "Réservé aux administrateurs" });
        return await admin(req, res, path, method, user);
      }
      if (path === "/api/me/decks" && method === "GET") {
        const rows = q().prepare("SELECT data FROM decks WHERE user_id = ? ORDER BY updated_at").all(user.id) as { data: string }[];
        return json(res, 200, rows.map((r) => JSON.parse(r.data)));
      }
      const m = /^\/api\/me\/decks\/([\w-]{1,80})$/.exec(path);
      if (m && method === "PUT") {
        const deck = cleanDeck(m[1]!, await readBody(req));
        if (!deck) return json(res, 400, { error: "Deck invalide" });
        const exists = q().prepare("SELECT 1 FROM decks WHERE user_id = ? AND id = ?").get(user.id, m[1]!);
        if (!exists) {
          const { n } = q().prepare("SELECT COUNT(*) AS n FROM decks WHERE user_id = ?").get(user.id) as { n: number };
          if (n >= MAX_DECKS) return json(res, 400, { error: `Pas plus de ${MAX_DECKS} decks par compte` });
        }
        q().prepare(`INSERT INTO decks (user_id, id, data, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
          .run(user.id, m[1]!, JSON.stringify(deck), Date.now());
        return json(res, 200, { ok: true });
      }
      if (m && method === "DELETE") {
        q().prepare("DELETE FROM decks WHERE user_id = ? AND id = ?").run(user.id, m[1]!);
        return json(res, 200, { ok: true });
      }
      json(res, 404, { error: "Inconnu" });
    } catch (err) {
      console.error("[comptes]", err);
      if (!res.headersSent) json(res, 500, { error: "Erreur du serveur" });
    }
  };
}
