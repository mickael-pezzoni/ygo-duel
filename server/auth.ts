/**
 * Connexion des joueurs avec Better Auth (https://better-auth.com) : code à usage unique par e-mail (plugin emailOTP)
 * et sessions par cookie. Les routes du jeu (server/accounts.ts) l'appellent côté serveur (auth.api.*) : les routes HTTP
 * de Better Auth ne sont pas exposées, le navigateur garde les mêmes adresses (/api/auth/code, /api/auth/verify…).
 *
 * Tables :
 *   - users (celle du jeu, identifiants numériques gardés : decks, historique et amis y restent rattachés) ;
 *   - auth_session, auth_account, auth_verification (propres à Better Auth, créées par server/accounts.ts).
 */
import { betterAuth } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { emailOTP } from "better-auth/plugins/email-otp";

/** Durée des codes (secondes) et nombre d'essais par code. */
export const CODE_TTL_S = 10 * 60;
export const CODE_ATTEMPTS = 5;
/** Session : 180 jours, prolongée au plus une fois par jour quand le joueur revient. */
const SESSION_TTL_S = 180 * 86_400;

export interface AuthSetup {
  /** Base brute : DatabaseSync (node:sqlite) ou binding D1, reconnus par Better Auth. */
  database: unknown;
  secret: string;
  /** Adresse publique du jeu (APP_URL), si elle est fixée. */
  baseURL?: string;
  /** Adresse en HTTPS : cookie « __Secure- » et attribut Secure. */
  secure: boolean;
  /** Envoie le code ; lève une erreur si l'e-mail n'est pas parti. */
  sendCode(email: string, code: string): Promise<void>;
}

/**
 * Sessions de l'ancien système (cookie ygo_session) : le joueur encore connecté reçoit une session Better Auth à sa
 * prochaine visite, sans ressaisir de code. Point d'entrée réservé au serveur (aucune route HTTP).
 */
const legacySessions = () => ({
  id: "ygo-legacy-sessions",
  endpoints: {
    adoptLegacySession: createAuthEndpoint.serverOnly({ method: "POST" }, async (ctx) => {
      const userId = Number((ctx.body as { userId?: unknown } | undefined)?.userId);
      const user = Number.isInteger(userId) ? await ctx.context.internalAdapter.findUserById(userId as never) : null;
      if (!user) return ctx.json({ ok: false });
      const session = await ctx.context.internalAdapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ ok: true });
    }),
  },
});

export function createAuth(s: AuthSetup) {
  return betterAuth({
    appName: "Duel",
    secret: s.secret,
    basePath: "/api/auth",
    baseURL: s.baseURL,
    logger: {
      // Avertissements sans objet ici : pas d'adresse fixe (déduite de chaque requête), et aucune des vérifications
      // à usage unique concernées (SAML, DPoP…) avec des identifiants numériques.
      log: (level, message, ...args) => {
        if (level === "warn" && /Base URL is not set|Single-use checks/.test(message)) return;
        (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(`[Better Auth] ${message}`, ...args);
      },
    },
    database: s.database as never,
    // Pas de mot de passe : connexion par code uniquement.
    emailAndPassword: { enabled: false },
    // Limites gérées par server/accounts.ts (en base : elles tiennent sur Cloudflare où la mémoire n'est pas partagée).
    rateLimit: { enabled: false },
    user: {
      modelName: "users",
      fields: { name: "name", emailVerified: "email_verified", image: "image", createdAt: "created_at", updatedAt: "updated_at" },
      additionalFields: {
        // Rôle du jeu (« admin » ou « user ») : lu avec la session, jamais modifiable par le joueur.
        role: { type: "string", required: false, input: false, defaultValue: "user" },
      },
    },
    session: { modelName: "auth_session", expiresIn: SESSION_TTL_S, updateAge: 86_400 },
    account: { modelName: "auth_account" },
    verification: { modelName: "auth_verification" },
    advanced: {
      cookiePrefix: "ygo",
      useSecureCookies: s.secure,
      // Identifiants numériques (INTEGER PRIMARY KEY) comme la table users d'origine.
      database: { generateId: "serial", validateSchema: false },
    },
    plugins: [
      emailOTP({
        // Comptes sur invitation : pas de création de compte à la connexion.
        disableSignUp: true,
        otpLength: 6,
        expiresIn: CODE_TTL_S,
        allowedAttempts: CODE_ATTEMPTS,
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type === "sign-in") await s.sendCode(email, otp);
        },
      }),
      legacySessions(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
