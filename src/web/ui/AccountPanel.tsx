/**
 * Compte joueur dans l'interface : bouton de la barre du haut (connexion / menu du compte),
 * fenêtre de connexion par code reçu par e-mail, et rappel « decks gardés dans ce navigateur ».
 */
import { Check, CloudOff, CloudUpload, Inbox, LogIn, LogOut, Mail, Send, ShieldCheck, Trash2, UserPlus, UserRound, Users, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ICON } from "./icons.tsx";
import { adminApi, closeLogin, logout, openLogin, requestCode, requestSignup, setPending, useAccount, verifyCode, type AccountRow, type Role, type SignupRequest } from "./account.ts";

export function AccountButton({ compact }: { compact?: boolean }) {
  const account = useAccount();
  const [menu, setMenu] = useState(false);
  const [admin, setAdmin] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);
  // Lien des e-mails de demande de compte (…/#joueurs) : ouvre directement l'écran des joueurs.
  useEffect(() => {
    if (account.role === "admin" && window.location.hash === "#joueurs") {
      setAdmin(true);
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [account.role]);

  return (
    <div className="account" ref={ref}>
      {account.status === "user" ? (
        <button className={`account__btn ${menu ? "is-open" : ""}`} onClick={() => setMenu(!menu)} title={account.email ?? ""}>
          <span className="account__avatar">{(account.email ?? "?")[0]!.toUpperCase()}</span>
          {!compact && <span className="account__email">{account.email}</span>}
          {account.syncError && <CloudOff size={14} className="account__warn" aria-label="Enregistrement en échec" />}
          {account.role === "admin" && account.pending > 0 && (
            <span className="account__badge" title={`${account.pending} demande(s) de compte en attente`}>{account.pending}</span>
          )}
        </button>
      ) : (
        <button className="account__btn account__btn--login" onClick={() => openLogin()} disabled={account.status === "checking"}>
          <LogIn {...ICON} />{!compact && "Se connecter"}
        </button>
      )}
      {menu && account.status === "user" && (
        <div className="account__menu">
          <div className="account__who"><UserRound size={16} aria-hidden /><span>{account.email}</span>
            {account.role === "admin" && <span className="role role--admin">Admin</span>}</div>
          <p className={account.syncError ? "account__state account__state--bad" : "account__state"}>
            {account.syncError
              ? <><CloudOff {...ICON} />Enregistrement impossible : {account.syncError}</>
              : <><CloudUpload {...ICON} />{account.decks.length} deck{account.decks.length > 1 ? "s" : ""} enregistré{account.decks.length > 1 ? "s" : ""} sur votre compte</>}
          </p>
          {account.role === "admin" && (
            <button className="btn" onClick={() => { setMenu(false); setAdmin(true); }}><Users {...ICON} />Joueurs et invitations
              {account.pending > 0 && <span className="account__badge">{account.pending}</span>}</button>
          )}
          <button className="btn" onClick={() => { setMenu(false); void logout(); }}><LogOut {...ICON} />Se déconnecter</button>
        </div>
      )}
      {account.loginOpen && <LoginModal mode={account.loginMode} />}
      {admin && account.role === "admin" && <AdminModal me={account.email ?? ""} onClose={() => setAdmin(false)} />}
    </div>
  );
}

/** Fenêtre de connexion (adresse e-mail, puis code à 6 chiffres) ou de demande de compte. */
function LoginModal({ mode }: { mode: "login" | "signup" }) {
  const [step, setStep] = useState<"email" | "code" | "signup" | "requested">(mode === "signup" ? "signup" : "email");
  const [noAccount, setNoAccount] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, [step]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") closeLogin(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // Compte à rebours avant de pouvoir redemander un code.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setError(null); setNoAccount(false);
    try {
      await requestCode(email);
      setStep("code"); setCode(""); setWait(45);
    } catch (err) {
      setError((err as Error).message);
      setNoAccount((err as { body?: { noAccount?: boolean } }).body?.noAccount === true);
      const retry = (err as { body?: { retryIn?: number } }).body?.retryIn;
      if (retry) { setWait(retry); if (step === "email") setStep("code"); }
    } finally { setBusy(false); }
  };
  const check = async (value: string) => {
    setBusy(true); setError(null);
    try {
      await verifyCode(email, value);
      closeLogin();
    } catch (err) {
      setError((err as Error).message);
      setCode("");
      if ((err as { body?: { expired?: boolean } }).body?.expired) setWait(0);
    } finally { setBusy(false); }
  };
  const askAccount = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setError(null); setNoAccount(false);
    try {
      await requestSignup(email);
      setStep("requested");
    } catch (err) {
      setError((err as Error).message);
      if ((err as { body?: { hasAccount?: boolean } }).body?.hasAccount) setStep("email");
    } finally { setBusy(false); }
  };
  const tab = (to: "email" | "signup") => { setStep(to); setError(null); setNoAccount(false); };
  const typeCode = (v: string) => {
    const digits = v.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !busy) void check(digits);
  };

  return (
    <div className="overlay overlay--top" onMouseDown={closeLogin}>
      <div className="overlay__box login" role="dialog" aria-labelledby="login-title" onMouseDown={(e) => e.stopPropagation()}>
        <button className="login__close" onClick={closeLogin} title="Fermer"><X size={18} /></button>
        {(step === "email" || step === "signup") && (
          <div className="login__tabs" role="tablist">
            <button role="tab" className={step === "email" ? "is-on" : ""} onClick={() => tab("email")}><LogIn size={15} aria-hidden />Se connecter</button>
            <button role="tab" className={step === "signup" ? "is-on" : ""} onClick={() => tab("signup")}><UserPlus size={15} aria-hidden />Créer un compte</button>
          </div>
        )}
        <div className="login__icon" aria-hidden>{step === "signup" ? <UserPlus size={24} /> : step === "requested" ? <Check size={24} /> : <Mail size={24} />}</div>
        {step === "email" ? (
          <form onSubmit={send} className="login__form">
            <h2 id="login-title">Se connecter</h2>
            <p>Recevez un code par e-mail : pas de mot de passe. Vos decks seront enregistrés sur votre compte et vous les retrouverez partout.</p>
            <input ref={input} className="login__input" type="email" autoComplete="email" placeholder="vous@exemple.fr" required
              value={email} onChange={(e) => setEmail(e.target.value)} />
            {error && <div className="login__error">{error}</div>}
            {noAccount ? (
              <button type="button" className="btn btn--primary login__submit" disabled={busy} onClick={() => void askAccount()}>
                <UserPlus {...ICON} />Demander un compte avec cette adresse
              </button>
            ) : (
              <button className="btn btn--primary login__submit" disabled={busy || !email}>{busy ? "Envoi…" : "Recevoir un code"}</button>
            )}
          </form>
        ) : step === "signup" ? (
          <form onSubmit={askAccount} className="login__form">
            <h2 id="login-title">Créer un compte</h2>
            <p>Laissez votre adresse : un administrateur valide la demande, puis vous recevez un e-mail pour vous connecter.</p>
            <input ref={input} className="login__input" type="email" autoComplete="email" placeholder="vous@exemple.fr" required
              value={email} onChange={(e) => setEmail(e.target.value)} />
            {error && <div className="login__error">{error}</div>}
            <button className="btn btn--primary login__submit" disabled={busy || !email}>{busy ? "Envoi…" : "Demander un compte"}</button>
          </form>
        ) : step === "requested" ? (
          <div className="login__form">
            <h2 id="login-title">Demande envoyée</h2>
            <p>Votre demande pour <b>{email}</b> a bien été transmise. Vous recevrez un e-mail dès qu'elle sera acceptée ; en attendant, vous pouvez jouer sans compte.</p>
            <button className="btn btn--primary login__submit" onClick={closeLogin}>Compris</button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) void check(code); }} className="login__form">
            <h2 id="login-title">Saisissez le code</h2>
            <p>Un code à 6 chiffres a été envoyé à <b>{email}</b>. Il est valable 10 minutes.</p>
            <input ref={input} className="login__input login__code" inputMode="numeric" autoComplete="one-time-code" placeholder="••••••"
              value={code} onChange={(e) => typeCode(e.target.value)} disabled={busy} />
            {error && <div className="login__error">{error}</div>}
            <button className="btn btn--primary login__submit" disabled={busy || code.length !== 6}>{busy ? "Vérification…" : "Se connecter"}</button>
            <div className="login__links">
              <button type="button" className="linkbtn" onClick={() => { setStep("email"); setError(null); }}>Changer d'adresse</button>
              <button type="button" className="linkbtn" disabled={wait > 0 || busy} onClick={() => void send()}>
                {wait > 0 ? `Renvoyer un code (${wait} s)` : "Renvoyer un code"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** Rappel dans « Mes decks » : sans compte, les decks ne sont gardés que dans ce navigateur. */
export function GuestNotice() {
  const account = useAccount();
  if (account.status !== "guest" || account.decks.length === 0) return null;
  return (
    <div className="guestnote">
      <CloudOff size={16} aria-hidden />
      <span>Vos decks ne sont gardés que dans ce navigateur : vider ses données les effacerait. Connectez-vous pour les enregistrer sur un compte.</span>
      <button className="btn btn--small btn--primary" onClick={() => openLogin()}><LogIn {...ICON} />Se connecter</button>
    </div>
  );
}

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const ROLE_LABEL: Record<Role, string> = { admin: "Admin", user: "Joueur" };

/** Administration : inviter un joueur, changer un rôle, supprimer un compte. */
function AdminModal({ me, onClose }: { me: string; onClose(): void }) {
  const [users, setUsers] = useState<AccountRow[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [requests, setRequests] = useState<SignupRequest[]>([]);
  const [requestRole, setRequestRole] = useState<Record<string, Role>>({});
  const gotRequests = (list: SignupRequest[]) => { setRequests(list); setPending(list.length); };
  const run = async <T,>(job: () => Promise<T>, done: (r: T) => void) => {
    setBusy(true); setMessage(null);
    try { done(await job()); } catch (err) { setMessage({ text: (err as Error).message, bad: true }); } finally { setBusy(false); }
  };
  useEffect(() => { void run(adminApi.users, setUsers); void adminApi.requests().then(gotRequests).catch(() => {}); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const invite = (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim();
    void run(() => adminApi.invite(to, role), (r) => {
      setUsers(r.users); setEmail(""); setRole("user");
      setMessage(r.sent ? { text: `Invitation envoyée à ${to}` } : { text: `Compte créé, mais l'e-mail d'invitation n'a pas pu partir : prévenez ${to} vous-même`, bad: true });
    });
  };

  return (
    <div className="overlay overlay--top" onMouseDown={onClose}>
      <div className="overlay__box admin" role="dialog" aria-labelledby="admin-title" onMouseDown={(e) => e.stopPropagation()}>
        <button className="login__close" onClick={onClose} title="Fermer"><X size={18} /></button>
        <h2 id="admin-title"><Users size={20} aria-hidden />Joueurs</h2>
        <form className="admin__invite" onSubmit={invite}>
          <input className="login__input" type="email" placeholder="adresse@exemple.fr" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <select className="admin__role" value={role} onChange={(e) => setRole(e.target.value as Role)} title="Rôle du nouveau compte">
            <option value="user">Joueur</option>
            <option value="admin">Admin</option>
          </select>
          <button className="btn btn--primary" disabled={busy || !email.trim()}><Send {...ICON} />Inviter</button>
        </form>
        <p className="admin__help">La personne reçoit un e-mail avec le lien du jeu ; elle se connecte ensuite avec cette adresse (code par e-mail).</p>
        {message && <div className={`admin__msg ${message.bad ? "admin__msg--bad" : ""}`}>{message.text}</div>}
        {requests.length > 0 && (
          <div className="admin__requests">
            <h3><Inbox size={16} aria-hidden />Demandes en attente <span className="account__badge">{requests.length}</span></h3>
            {requests.map((q) => (
              <div key={q.email} className="admin__row admin__row--request">
                <span className="account__avatar account__avatar--pending">{q.email[0]!.toUpperCase()}</span>
                <div className="admin__who"><b>{q.email}</b><small>Demandé le {DATE.format(q.createdAt)}</small></div>
                <select className="admin__role" value={requestRole[q.email] ?? "user"} disabled={busy}
                  onChange={(e) => setRequestRole({ ...requestRole, [q.email]: e.target.value as Role })}>
                  <option value="user">Joueur</option>
                  <option value="admin">Admin</option>
                </select>
                <button className="btn btn--small btn--primary" disabled={busy} onClick={() => void run(() => adminApi.accept(q.email, requestRole[q.email] ?? "user"), (r) => {
                  setUsers(r.users); gotRequests(r.requests);
                  setMessage(r.sent ? { text: `Compte créé : ${q.email} a été prévenu par e-mail` } : { text: `Compte créé, mais l'e-mail n'a pas pu partir : prévenez ${q.email} vous-même`, bad: true });
                })}><Check {...ICON} />Accepter</button>
                <button className="btn btn--small" disabled={busy} onClick={() => void run(() => adminApi.reject(q.email), (r) => {
                  setUsers(r.users); gotRequests(r.requests); setMessage({ text: `Demande de ${q.email} refusée` });
                })}>Refuser</button>
              </div>
            ))}
          </div>
        )}
        <div className="admin__list">
          {!users && <div className="admin__empty"><span className="spinner" /> Chargement…</div>}
          {users?.map((u) => {
            const self = u.email === me;
            return (
              <div key={u.id} className="admin__row">
                <span className="account__avatar">{u.email[0]!.toUpperCase()}</span>
                <div className="admin__who">
                  <b>{u.email}{self && <small> (vous)</small>}</b>
                  <small>
                    {u.lastLogin ? `Dernière connexion le ${DATE.format(u.lastLogin)}` : "Jamais connecté"}
                    {` · ${u.decks} deck${u.decks > 1 ? "s" : ""}`}
                    {u.invitedBy ? ` · invité par ${u.invitedBy}` : ""}
                  </small>
                </div>
                {self ? <span className={`role role--${u.role}`}>{u.role === "admin" && <ShieldCheck size={12} aria-hidden />}{ROLE_LABEL[u.role]}</span> : (
                  <select className="admin__role" value={u.role} disabled={busy}
                    onChange={(e) => void run(() => adminApi.setRole(u.id, e.target.value as Role), setUsers)}>
                    <option value="user">Joueur</option>
                    <option value="admin">Admin</option>
                  </select>
                )}
                {!self && (confirm === u.id ? (
                  <span className="admin__confirm">
                    <button className="btn btn--small btn--danger" disabled={busy}
                      onClick={() => void run(() => adminApi.remove(u.id), (r) => { setUsers(r); setConfirm(null); })}>Supprimer</button>
                    <button className="btn btn--small" onClick={() => setConfirm(null)}>Non</button>
                  </span>
                ) : (
                  <button className="admin__delete" title="Supprimer ce compte et ses decks" onClick={() => setConfirm(u.id)}><Trash2 size={15} /></button>
                ))}
                {self && <span className="admin__delete-pad" />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Bandeau de l'écran d'accueil : invitation à se connecter (sans compte), ou accueil du joueur connecté.
 * Même hauteur dans tous les cas : l'écran ne bouge pas quand l'état du compte arrive.
 */
export function AccountBanner({ onManageDecks }: { onManageDecks(): void }) {
  const account = useAccount();
  if (account.status === "user") {
    const n = account.decks.length;
    return (
      <div className="banner banner--user">
        <span className="account__avatar banner__avatar">{(account.email ?? "?")[0]!.toUpperCase()}</span>
        <div className="banner__text">
          <b>Bon retour{account.email ? `, ${account.email.split("@")[0]}` : ""} !</b>
          <small>{n ? `${n} deck${n > 1 ? "s" : ""} enregistré${n > 1 ? "s" : ""} sur votre compte` : "Aucun deck sur votre compte pour l'instant"}</small>
        </div>
        <button className="btn banner__btn" onClick={onManageDecks}>Mes decks</button>
      </div>
    );
  }
  return (
    <div className="banner" style={account.status === "checking" ? { visibility: "hidden" } : undefined}>
      <span className="banner__icon" aria-hidden><CloudUpload size={22} /></span>
      <div className="banner__text">
        <b>Gardez vos decks partout</b>
        <small>Sans compte, ils ne restent que dans ce navigateur. Connexion par simple code reçu par e-mail.</small>
      </div>
      <div className="banner__actions">
        <button className="banner__login" onClick={() => openLogin()}><LogIn size={17} aria-hidden />Se connecter</button>
        <button className="linkbtn banner__signup" onClick={() => openLogin("signup")}>Pas de compte ? En demander un</button>
      </div>
    </div>
  );
}
