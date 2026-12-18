/**
 * Comptes joueurs : connexion par code à usage unique envoyé par e-mail (Resend), session par cookie,
 * et decks rattachés au compte. Base SQLite : node:sqlite (Node) ou D1 (Cloudflare), voir server/platform.ts.
 * Codes et sessions : Better Auth (server/auth.ts) ; ce fichier garde les comptes sur invitation, le pseudo et les decks.
 *
 *   POST   /api/auth/code    { email }         envoie un code à 6 chiffres (valable 10 min)
 *   POST   /api/auth/verify  { email, code }   ouvre la session (cookie HttpOnly)
 *   POST   /api/auth/logout                    ferme la session
 *   POST   /api/auth/signup  { email }         demande de compte : les administrateurs sont prévenus par e-mail
 *   GET    /api/me                             { id, email, role, name, pseudo, pending } ou 401 (note la présence)
 *   PUT    /api/me/name      { name }          pseudo (parties en ligne, amis) ; 409 s'il est pris
 *   GET    /api/me/decks                       decks du compte
 *   PUT    /api/me/decks/<id>   deck           crée ou remplace un deck
 *   DELETE /api/me/decks/<id>                  supprime un deck
 *
 * Comptes sur invitation : seuls les administrateurs créent des comptes (rôle « admin » ou « user »).
 *   GET    /api/admin/users                    comptes
 *   POST   /api/admin/invite { email, role }   crée le compte et prévient la personne par e-mail
 *   PATCH  /api/admin/users/<id> { role }      change le rôle
 *   DELETE /api/admin/users/<id>               supprime le compte (et ses decks)
 *   GET    /api/admin/requests                 demandes de compte en attente
 *   POST   /api/admin/requests/accept { email, role }   crée le compte et prévient la personne
 *   POST   /api/admin/requests/reject { email }         refuse la demande (sans prévenir)
 *
 * Configuration (voir .env.example) :
 *   ADMIN_EMAILS    adresses administratrices, séparées par des virgules (comptes créés au démarrage)
 *   RESEND_API_KEY  clé Resend ; sans elle, les e-mails sont écrits dans la console du serveur (développement)
 *   MAIL_FROM       expéditeur, sur un domaine vérifié chez Resend (« Duel <duel@mondomaine.fr> »)
 *   APP_URL         adresse publique du jeu, pour le lien des invitations (sinon : déduite de la requête)
 *   BETTER_AUTH_SECRET  clé de signature des cookies de session ; sans elle, une clé tirée au hasard est gardée en base
 */
import { isAPIError } from "better-auth/api";
import { createAuth, type Auth } from "./auth.ts";
import type { App, Db, Platform } from "./platform.ts";
import { clientIp, cookie, isHttps, json, readJson as readJsonRaw, sha256, token } from "./util.ts";

const readJson = (req: Request) => readJsonRaw(req, MAX_BODY);

/** Délai minimal entre deux envois de code à la même adresse, et nombre maximal par heure. */
const RESEND_DELAY = 45_000;
const CODES_PER_HOUR = 6;
/** Cookie de l'ancien système de sessions (avant Better Auth) : repris à la visite suivante, voir adoptLegacy. */
const LEGACY_COOKIE = "ygo_session";
const MAX_DECKS = 500;
const MAX_BODY = 256 * 1024;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Tables (créées au premier appel ; même schéma pour SQLite et D1). Les colonnes email_verified, image et updated_at
 * de users, et les tables auth_*, sont celles qu'attend Better Auth (server/auth.ts) ; ses dates (DATE) sont en texte ISO.
 */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    last_login INTEGER,
    role TEXT NOT NULL DEFAULT 'user',
    invited_by INTEGER,
    email_verified INTEGER NOT NULL DEFAULT 0,
    image TEXT,
    updated_at DATE
  )`,
  `CREATE TABLE IF NOT EXISTS auth_session (
    id INTEGER PRIMARY KEY,
    expiresAt DATE NOT NULL,
    token TEXT NOT NULL UNIQUE,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL,
    ipAddress TEXT,
    userAgent TEXT,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS auth_session_userId_idx ON auth_session (userId)`,
  `CREATE TABLE IF NOT EXISTS auth_account (
    id INTEGER PRIMARY KEY,
    accountId TEXT NOT NULL,
    providerId TEXT NOT NULL,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    accessToken TEXT,
    refreshToken TEXT,
    idToken TEXT,
    accessTokenExpiresAt DATE,
    refreshTokenExpiresAt DATE,
    scope TEXT,
    password TEXT,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS auth_account_userId_idx ON auth_account (userId)`,
  `CREATE TABLE IF NOT EXISTS auth_verification (
    id INTEGER PRIMARY KEY,
    identifier TEXT NOT NULL,
    value TEXT NOT NULL,
    expiresAt DATE NOT NULL,
    createdAt DATE NOT NULL,
    updatedAt DATE NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS auth_verification_identifier_idx ON auth_verification (identifier)`,
  /** Envois de codes par adresse (limites : délai entre deux envois, nombre par heure). */
  `CREATE TABLE IF NOT EXISTS login_throttle (
    email TEXT PRIMARY KEY,
    sent_at INTEGER NOT NULL,
    sent_count INTEGER NOT NULL DEFAULT 1,
    window_start INTEGER NOT NULL
  )`,
  /** Réglages gardés par le serveur (clé de Better Auth à défaut de BETTER_AUTH_SECRET). */
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  // Ancien système (avant Better Auth) : sessions encore ouvertes, reprises une à une à la visite suivante.
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS signup_requests (
    email TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS decks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  )`,
];

async function prepare(db: Db, adminEmails: string | undefined) {
  for (const sql of SCHEMA) await db.run(sql);
  // Base créée avant les rôles.
  const cols = (await db.all<{ name: string }>("PRAGMA table_info(users)")).map((c) => c.name);
  if (!cols.includes("role")) await db.run("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
  if (!cols.includes("invited_by")) await db.run("ALTER TABLE users ADD COLUMN invited_by INTEGER");
  // Pseudo (affiché aux autres joueurs, unique) et dernière activité (amis « en ligne »).
  if (!cols.includes("name")) await db.run("ALTER TABLE users ADD COLUMN name TEXT");
  if (!cols.includes("last_seen")) await db.run("ALTER TABLE users ADD COLUMN last_seen INTEGER");
  await db.run("CREATE UNIQUE INDEX IF NOT EXISTS users_name ON users (name COLLATE NOCASE)");
  // Passage à Better Auth : colonnes qu'il attend. Une adresse qui s'est déjà connectée par code est vérifiée.
  if (!cols.includes("email_verified")) {
    await db.run("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0");
    await db.run("UPDATE users SET email_verified = 1 WHERE last_login IS NOT NULL");
  }
  if (!cols.includes("image")) await db.run("ALTER TABLE users ADD COLUMN image TEXT");
  if (!cols.includes("updated_at")) {
    await db.run("ALTER TABLE users ADD COLUMN updated_at DATE");
    await db.run("UPDATE users SET updated_at = ?", new Date().toISOString());
  }
  // Codes de l'ancien système : remplacés par auth_verification (Better Auth) et login_throttle.
  await db.run("DROP TABLE IF EXISTS login_codes");
  // Administrateurs déclarés par la configuration.
  for (const email of (adminEmails ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e))) {
    await db.run("INSERT INTO users (email, created_at, role) VALUES (?, ?, 'admin') ON CONFLICT(email) DO UPDATE SET role = 'admin'", email, Date.now());
  }
}

// --- Petits outils ---

/** Efface le cookie de l'ancien système. */
const legacyCookieGone = (req: Request) => `${LEGACY_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? "; Secure" : ""}`;

/** Réponse JSON avec des cookies (plusieurs en-têtes Set-Cookie). */
const withCookies = (res: Response, cookies: string[]) => {
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
};

/** Message d'une erreur de Better Auth pour le joueur ; expired : il faut redemander un code. */
const codeError = (err: unknown): { error: string; expired?: boolean } | null => {
  if (!isAPIError(err)) return null;
  const code = (err.body as { code?: string } | undefined)?.code;
  if (code === "INVALID_OTP") return { error: "Code incorrect : vérifiez-le, ou demandez-en un nouveau" };
  if (code === "OTP_EXPIRED" || code === "TOO_MANY_ATTEMPTS") return { error: "Code expiré : demandez-en un nouveau", expired: true };
  return null;
};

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
export interface User { id: number; email: string; role: Role; name: string | null }

/** Pseudo valide : 2 à 20 caractères, lettres, chiffres, espaces et « _ . - ' ». */
export const PSEUDO = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,19}$/u;
export const cleanPseudo = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
/** Nom affiché d'un compte : son pseudo, sinon le début de son adresse. */
export const displayName = (u: { name: string | null; email: string }) => u.name || u.email.split("@")[0]!.slice(0, 20);
const ROLES: Role[] = ["admin", "user"];
const NO_ACCOUNT = "Cette adresse n'a pas encore de compte : vous pouvez en demander un.";
/** Demandes de compte en attente, au plus (au-delà : refusées en attendant que les administrateurs fassent le tri). */
const MAX_REQUESTS = 200;

// --- E-mails ---

const mailBox = (inner: string) => `<div style="font-family:system-ui,sans-serif;max-width:440px;margin:auto;padding:24px;color:#222">${inner}</div>`;
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface Accounts {
  app: App;
  /** Base prête (tables des comptes créées). */
  db(): Promise<Db>;
  /** Compte connecté (cookie de session), ou null. */
  userOf(req: Request): Promise<User | null>;
}

export function accounts(p: Platform): App {
  return accountsService(p).app;
}

export function accountsService(p: Platform): Accounts {
  let ready: Promise<Db> | null = null;
  /** Base prête (tables créées) : une seule fois par instance du serveur. */
  const db = () => {
    if (!ready) {
      const d = p.db();
      ready = prepare(d, p.env("ADMIN_EMAILS")).then(() => d);
      ready.catch(() => { ready = null; });
    }
    return ready;
  };
  /** Demandes de code par adresse IP (en mémoire) : limite les envois en masse. */
  const perIp = new Map<string, number[]>();

  /** Clé de Better Auth : BETTER_AUTH_SECRET, sinon tirée au hasard une fois et gardée en base. */
  const authSecret = async (d: Db) => {
    const fixed = p.env("BETTER_AUTH_SECRET");
    if (fixed) return fixed;
    await d.run("INSERT INTO settings (key, value) VALUES ('auth_secret', ?) ON CONFLICT(key) DO NOTHING", token());
    return (await d.get<{ value: string }>("SELECT value FROM settings WHERE key = 'auth_secret'"))!.value;
  };
  /** Better Auth, une instance par protocole (cookie « __Secure- » en HTTPS). */
  const auths = new Map<boolean, Promise<Auth>>();
  const authFor = (req: Request) => {
    const secure = isHttps(req);
    let a = auths.get(secure);
    if (!a) {
      a = db().then(async (d) => createAuth({
        database: p.authDb(),
        secret: await authSecret(d),
        baseURL: p.env("APP_URL") || undefined,
        secure,
        sendCode: async (email, code) => { if (!(await sendCode(email, code))) throw new Error("e-mail non envoyé"); },
      }));
      a.catch(() => auths.delete(secure));
      auths.set(secure, a);
    }
    return a;
  };

  /** Envoie un e-mail (Resend), ou l'écrit dans la console si aucune clé n'est configurée. */
  const sendMail = async (to: string, subject: string, html: string, text: string): Promise<boolean> => {
    const key = p.env("RESEND_API_KEY");
    if (!key) {
      console.log(`[comptes] e-mail pour ${to} (RESEND_API_KEY absente : non envoyé)\n  ${subject}\n  ${text.replace(/\n/g, "\n  ")}`);
      return true;
    }
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: p.env("MAIL_FROM") || "Duel <onboarding@resend.dev>", to: [to], subject, html, text }),
      });
      if (!r.ok) console.error(`[comptes] Resend a refusé l'envoi (${r.status}) : ${await r.text()}`);
      return r.ok;
    } catch (err) {
      console.error("[comptes] envoi impossible :", err);
      return false;
    }
  };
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

  const sendWelcome = (email: string, url: string) => sendMail(email, "Votre compte Duel est prêt",
    mailBox(`<h2 style="margin:0 0 12px">Votre compte est prêt</h2>
      <p>Votre demande de compte sur Duel a été acceptée.</p>
      <p style="margin:22px 0"><a href="${escapeHtml(url)}" style="background:#1d4f7a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Ouvrir le jeu</a></p>
      <p style="color:#777;font-size:13px">Pour vous connecter, cliquez sur « Se connecter » et saisissez cette adresse : vous recevrez un code par e-mail.</p>`),
    `Votre demande de compte sur Duel a été acceptée : ${url}\nPour vous connecter, cliquez sur « Se connecter » et saisissez cette adresse : vous recevrez un code par e-mail.`);
  const sendRequestToAdmins = async (email: string, url: string) => {
    const admins = await (await db()).all<{ email: string }>("SELECT email FROM users WHERE role = 'admin'");
    const link = `${url}#joueurs`;
    await Promise.all(admins.map((a) => sendMail(a.email, `Demande de compte : ${email}`,
      mailBox(`<h2 style="margin:0 0 12px">Nouvelle demande de compte</h2>
        <p><b>${escapeHtml(email)}</b> demande un compte sur Duel.</p>
        <p style="margin:22px 0"><a href="${escapeHtml(link)}" style="background:#1d4f7a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Accepter ou refuser</a></p>
        <p style="color:#777;font-size:13px">La demande attend dans « Joueurs et invitations » (menu de votre compte).</p>`),
      `${email} demande un compte sur Duel.\nAccepter ou refuser : ${link} (menu du compte, « Joueurs et invitations »).`)));
  };

  /** Adresse publique du jeu (lien des invitations). */
  const appUrl = (req: Request) => {
    const fixed = p.env("APP_URL");
    if (fixed) return fixed;
    const host = req.headers.get("x-forwarded-host") ?? new URL(req.url).host;
    return `${isHttps(req) ? "https" : "http"}://${host}/`;
  };

  /** Compte d'une session de l'ancien système (cookie ygo_session), encore valable. */
  const legacyUser = async (req: Request): Promise<User | null> => {
    const t = cookie(req, LEGACY_COOKIE);
    if (!t) return null;
    const row = await (await db()).get<User>(
      "SELECT u.id, u.email, u.role, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
      await sha256(t), Date.now());
    return row ?? null;
  };

  /** Session Better Auth : compte et cookies à renvoyer (session prolongée). */
  const sessionOf = async (req: Request): Promise<{ user: User; cookies: string[] } | null> => {
    const { headers, response } = await (await authFor(req)).api.getSession({ headers: req.headers, returnHeaders: true });
    if (!response) return null;
    const u = response.user as { id: number | string; email: string; role?: string | null; name?: string | null };
    const user: User = { id: Number(u.id), email: u.email, role: u.role === "admin" ? "admin" : "user", name: u.name || null };
    return { user, cookies: headers.getSetCookie() };
  };

  const userOf = async (req: Request): Promise<User | null> => (await sessionOf(req))?.user ?? (await legacyUser(req));

  /**
   * Joueur encore connecté avec l'ancien système : session Better Auth ouverte à sa place (cookies renvoyés), sans
   * ressaisir de code ; l'ancienne session est supprimée.
   */
  const adoptLegacy = async (req: Request, user: User): Promise<string[]> => {
    const { headers } = await (await authFor(req)).api.adoptLegacySession({ body: { userId: user.id } as never, returnHeaders: true });
    const t = cookie(req, LEGACY_COOKIE);
    if (t) await (await db()).run("DELETE FROM sessions WHERE token_hash = ?", await sha256(t));
    return [...headers.getSetCookie(), legacyCookieGone(req)];
  };

  const requestCode = async (req: Request) => {
    const d = await db();
    const email = normEmail((await readJson(req))?.email);
    if (!EMAIL.test(email) || email.length > 254) return json(400, { error: "Adresse e-mail invalide" });
    if (!(await d.get("SELECT 1 AS x FROM users WHERE email = ?", email))) return json(403, { error: NO_ACCOUNT, noAccount: true });
    const now = Date.now();
    const prev = await d.get<{ sent_at: number; sent_count: number; window_start: number }>(
      "SELECT sent_at, sent_count, window_start FROM login_throttle WHERE email = ?", email);
    if (prev && now - prev.sent_at < RESEND_DELAY) {
      return json(429, { error: "Un code vient d'être envoyé : patientez un peu avant d'en redemander un", retryIn: Math.ceil((RESEND_DELAY - (now - prev.sent_at)) / 1000) });
    }
    const sameWindow = prev && now - prev.window_start < 3_600_000;
    if (sameWindow && prev.sent_count >= CODES_PER_HOUR) return json(429, { error: "Trop de codes demandés : réessayez dans une heure" });
    if (!ipAllowed(req, 20)) return json(429, { error: "Trop de demandes : réessayez plus tard" });
    await d.run(`INSERT INTO login_throttle (email, sent_at, sent_count, window_start) VALUES (?, ?, 1, ?)
      ON CONFLICT(email) DO UPDATE SET sent_at = excluded.sent_at, sent_count = ?, window_start = ?`,
      email, now, now, sameWindow ? prev.sent_count + 1 : 1, sameWindow ? prev.window_start : now);
    // Code tiré, gardé (haché) et envoyé par Better Auth ; l'envoi passe par sendCode.
    try {
      await (await authFor(req)).api.sendVerificationOTP({ body: { email, type: "sign-in" }, headers: req.headers });
    } catch (err) {
      console.error("[comptes] code non envoyé :", err);
      return json(502, { error: "L'e-mail n'a pas pu être envoyé : réessayez" });
    }
    return json(200, { ok: true });
  };

  /** Adresse IP sous la limite de demandes (codes, inscriptions) ? L'enregistre. */
  const ipAllowed = (req: Request, max: number) => {
    const now = Date.now();
    const ip = clientIp(req);
    const recent = (perIp.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= max) return false;
    recent.push(now);
    perIp.set(ip, recent);
    if (perIp.size > 10_000) perIp.clear();
    return true;
  };

  const signup = async (req: Request) => {
    const d = await db();
    const email = normEmail((await readJson(req))?.email);
    if (!EMAIL.test(email) || email.length > 254) return json(400, { error: "Adresse e-mail invalide" });
    if (await d.get("SELECT 1 AS x FROM users WHERE email = ?", email)) return json(409, { error: "Cette adresse a déjà un compte : connectez-vous", hasAccount: true });
    // Demande déjà faite : rien de plus (pas de nouvel e-mail aux administrateurs).
    if (await d.get("SELECT 1 AS x FROM signup_requests WHERE email = ?", email)) return json(200, { ok: true });
    if (!ipAllowed(req, 20)) return json(429, { error: "Trop de demandes : réessayez plus tard" });
    const n = (await d.get<{ n: number }>("SELECT COUNT(*) AS n FROM signup_requests"))?.n ?? 0;
    if (n >= MAX_REQUESTS) return json(429, { error: "Trop de demandes en attente : réessayez plus tard" });
    await d.run("INSERT INTO signup_requests (email, created_at) VALUES (?, ?)", email, Date.now());
    p.waitUntil(sendRequestToAdmins(email, appUrl(req)));
    return json(200, { ok: true });
  };

  const verify = async (req: Request) => {
    const d = await db();
    const body = await readJson(req);
    const email = normEmail(body?.email);
    const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";
    if (!email || !/^\d{6}$/.test(code)) return json(400, { error: "Code incorrect : 6 chiffres attendus" });
    const user = await d.get<{ id: number; role: Role }>("SELECT id, role FROM users WHERE email = ?", email);
    if (!user) return json(403, { error: NO_ACCOUNT, noAccount: true });
    let cookies: string[];
    try {
      const { headers } = await (await authFor(req)).api.signInEmailOTP({ body: { email, otp: code }, headers: req.headers, returnHeaders: true });
      cookies = headers.getSetCookie();
    } catch (err) {
      const e = codeError(err);
      if (!e) throw err;
      // Plus aucun code en attente (déjà utilisé, ou remplacé) : il faut en redemander un.
      if (!e.expired && !(await d.get("SELECT 1 AS x FROM auth_verification WHERE identifier = ?", `sign-in-otp-${email}`))) {
        return json(400, { error: "Code expiré : demandez-en un nouveau", expired: true });
      }
      return json(400, e);
    }
    const now = Date.now();
    await d.run("UPDATE users SET last_login = ? WHERE id = ?", now, user.id);
    // Sessions de l'ancien système arrivées à échéance.
    await d.run("DELETE FROM sessions WHERE expires_at < ?", now);
    if (cookie(req, LEGACY_COOKIE)) cookies.push(legacyCookieGone(req));
    return withCookies(json(200, { email, role: user.role }), cookies);
  };

  const logout = async (req: Request) => {
    const t = cookie(req, LEGACY_COOKIE);
    if (t) await (await db()).run("DELETE FROM sessions WHERE token_hash = ?", await sha256(t));
    const { headers } = await (await authFor(req)).api.signOut({ headers: req.headers, returnHeaders: true })
      .catch(() => ({ headers: new Headers() }));
    return withCookies(json(200, { ok: true }), [...headers.getSetCookie(), ...(t ? [legacyCookieGone(req)] : [])]);
  };

  const listUsers = async () => (await db()).all(`SELECT u.id, u.email, u.role, u.created_at AS createdAt, u.last_login AS lastLogin,
      i.email AS invitedBy, (SELECT COUNT(*) FROM decks d WHERE d.user_id = u.id) AS decks
    FROM users u LEFT JOIN users i ON i.id = u.invited_by ORDER BY u.created_at`);

  const listRequests = async () => (await db()).all("SELECT email, created_at AS createdAt FROM signup_requests ORDER BY created_at");

  /** Routes d'administration (l'appelant est administrateur). */
  const admin = async (req: Request, path: string, me: User) => {
    const d = await db();
    if (path === "/api/admin/users" && req.method === "GET") return json(200, await listUsers());
    if (path === "/api/admin/invite" && req.method === "POST") {
      const body = await readJson(req);
      const email = normEmail(body?.email);
      const role: Role = body?.role === "admin" ? "admin" : "user";
      if (!EMAIL.test(email) || email.length > 254) return json(400, { error: "Adresse e-mail invalide" });
      if (await d.get("SELECT 1 AS x FROM users WHERE email = ?", email)) return json(409, { error: "Cette adresse a déjà un compte" });
      await d.run("INSERT INTO users (email, created_at, role, invited_by) VALUES (?, ?, ?, ?)", email, Date.now(), role, me.id);
      await d.run("DELETE FROM signup_requests WHERE email = ?", email);
      const sent = await sendInvite(email, me.email, appUrl(req));
      return json(200, { users: await listUsers(), sent });
    }
    if (path === "/api/admin/requests" && req.method === "GET") return json(200, await listRequests());
    if ((path === "/api/admin/requests/accept" || path === "/api/admin/requests/reject") && req.method === "POST") {
      const body = await readJson(req);
      const email = normEmail(body?.email);
      if (!(await d.get("SELECT 1 AS x FROM signup_requests WHERE email = ?", email))) return json(404, { error: "Demande introuvable (déjà traitée ?)" });
      await d.run("DELETE FROM signup_requests WHERE email = ?", email);
      let sent = true;
      if (path.endsWith("/accept")) {
        const role: Role = body?.role === "admin" ? "admin" : "user";
        await d.run("INSERT INTO users (email, created_at, role, invited_by) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING", email, Date.now(), role, me.id);
        sent = await sendWelcome(email, appUrl(req));
      }
      return json(200, { users: await listUsers(), requests: await listRequests(), sent });
    }
    const m = /^\/api\/admin\/users\/(\d+)$/.exec(path);
    if (!m) return json(404, { error: "Inconnu" });
    const id = Number(m[1]);
    if (id === me.id) return json(400, { error: "Impossible sur votre propre compte" });
    if (req.method === "PATCH") {
      const role = (await readJson(req))?.role as Role;
      if (!ROLES.includes(role)) return json(400, { error: "Rôle inconnu" });
      await d.run("UPDATE users SET role = ? WHERE id = ?", role, id);
      return json(200, await listUsers());
    }
    if (req.method === "DELETE") {
      // Données liées supprimées explicitement (les clés étrangères ne sont pas actives partout).
      await d.run("DELETE FROM decks WHERE user_id = ?", id);
      await d.run("DELETE FROM sessions WHERE user_id = ?", id);
      await d.run("DELETE FROM auth_session WHERE userId = ?", id);
      await d.run("DELETE FROM auth_account WHERE userId = ?", id);
      await d.run("DELETE FROM users WHERE id = ?", id);
      return json(200, await listUsers());
    }
    return json(404, { error: "Inconnu" });
  };

  const app: App = async (req) => {
    const path = new URL(req.url).pathname;
    if (!path.startsWith("/api/auth/") && path !== "/api/me" && !path.startsWith("/api/me/") && !path.startsWith("/api/admin/")) return null;
    const method = req.method;
    // Requêtes qui modifient : JSON uniquement (un autre site ne peut pas en envoyer sans autorisation).
    if (method !== "GET" && method !== "HEAD" && !(req.headers.get("content-type") ?? "").startsWith("application/json")) {
      return json(415, { error: "JSON attendu" });
    }
    try {
      if (path === "/api/auth/code" && method === "POST") return await requestCode(req);
      if (path === "/api/auth/verify" && method === "POST") return await verify(req);
      if (path === "/api/auth/logout" && method === "POST") return await logout(req);
      if (path === "/api/auth/signup" && method === "POST") return await signup(req);
      if (path === "/api/me" && method === "GET") {
        // Session prolongée (cookies renvoyés), ou reprise d'une session de l'ancien système.
        const session = await sessionOf(req);
        const legacy = session ? null : await legacyUser(req);
        const user = session?.user ?? legacy;
        if (!user) return json(401, { error: "Non connecté" });
        const cookies = session ? session.cookies : await adoptLegacy(req, user);
        const pending = user.role === "admin" ? ((await (await db()).get<{ n: number }>("SELECT COUNT(*) AS n FROM signup_requests"))?.n ?? 0) : 0;
        // Dernière activité, au plus une écriture par minute.
        await (await db()).run("UPDATE users SET last_seen = ? WHERE id = ? AND (last_seen IS NULL OR last_seen < ?)", Date.now(), user.id, Date.now() - 60_000);
        return withCookies(json(200, { id: user.id, email: user.email, role: user.role, name: displayName(user), pseudo: user.name, pending }), cookies);
      }
      const user = await userOf(req);
      if (path === "/api/me/name" && method === "PUT") {
        if (!user) return json(401, { error: "Non connecté" });
        const name = cleanPseudo((await readJson(req))?.name);
        if (!PSEUDO.test(name)) return json(400, { error: "Pseudo : 2 à 20 caractères (lettres, chiffres, espaces, _ . - ')" });
        const taken = await (await db()).get("SELECT 1 AS x FROM users WHERE name = ? COLLATE NOCASE AND id <> ?", name, user.id);
        if (taken) return json(409, { error: "Ce pseudo est déjà pris" });
        await (await db()).run("UPDATE users SET name = ? WHERE id = ?", name, user.id);
        return json(200, { name });
      }
      if (!user) return json(401, { error: "Non connecté" });
      if (path.startsWith("/api/admin/")) {
        if (user.role !== "admin") return json(403, { error: "Réservé aux administrateurs" });
        return await admin(req, path, user);
      }
      const d = await db();
      if (path === "/api/me/decks" && method === "GET") {
        const rows = await d.all<{ data: string }>("SELECT data FROM decks WHERE user_id = ? ORDER BY updated_at", user.id);
        return json(200, rows.map((r) => JSON.parse(r.data) as unknown));
      }
      const m = /^\/api\/me\/decks\/([\w-]{1,80})$/.exec(path);
      if (m && method === "PUT") {
        const deck = cleanDeck(m[1]!, await readJson(req));
        if (!deck) return json(400, { error: "Deck invalide" });
        if (!(await d.get("SELECT 1 AS x FROM decks WHERE user_id = ? AND id = ?", user.id, m[1]!))) {
          const n = (await d.get<{ n: number }>("SELECT COUNT(*) AS n FROM decks WHERE user_id = ?", user.id))?.n ?? 0;
          if (n >= MAX_DECKS) return json(400, { error: `Pas plus de ${MAX_DECKS} decks par compte` });
        }
        await d.run(`INSERT INTO decks (user_id, id, data, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
          user.id, m[1]!, JSON.stringify(deck), Date.now());
        return json(200, { ok: true });
      }
      if (m && method === "DELETE") {
        await d.run("DELETE FROM decks WHERE user_id = ? AND id = ?", user.id, m[1]!);
        return json(200, { ok: true });
      }
      return json(404, { error: "Inconnu" });
    } catch (err) {
      console.error("[comptes]", err);
      return json(500, { error: "Erreur du serveur" });
    }
  };
  return { app, db, userOf };
}
