/**
 * Parties en ligne : le hall (créer, rejoindre, parties publiques, amis) et l'écran d'une partie
 * (salle d'attente, puis duel). Voir src/web/online/net.ts et server/party.ts.
 */
import { routePath } from "./router.ts";
import { WireGlobe } from "./WireGlobe.tsx";
import { Check, Copy, Crown, Eye, Globe, Link2, Lock, LogIn, LogOut, Plus, RefreshCw, Swords, Timer, UserPlus, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import type { DuelResult } from "../../game/DuelSession.ts";
import { FORMATS, formatInfo, type FormatId } from "../formats.ts";
import { refreshFriends, useFriends } from "../online/friends.ts";
import {
  api, decodeMove, EMOTES, encodeMove, hasPartyToken, loadPseudo, partyToken, PartyConnection, PSEUDO, readCode, savePseudo, showCode, TIMERS,
  useConnection, type EndReason, type FirstRule, type LiveParty, type PartySettings, type PartyView, type PublicParty, type SpectatorRule, type StartInfo, type WireDeck,
} from "../online/net.ts";
import type { DeckInfo, StartOptions } from "../protocol.ts";
import { openLogin, setAccountPseudo, useAccount } from "./account.ts";
import { DeckFan, DeckPicker, Segmented, type OnlineDuel } from "./App.tsx";
import { ICON } from "./icons.tsx";
import type { useDuel } from "./useDuel.ts";
import { useTurnClock } from "./turnClock.ts";
import { askNotifyOnce } from "./turnNotify.ts";

type DuelApi = ReturnType<typeof useDuel>;


const FIRST_LABEL: Record<FirstRule, string> = { random: "Pile ou face", host: "L'hôte commence", guest: "L'invité commence" };
const timerLabel = (t: number) => (t ? `${TIMERS.find((x) => x.value === t)?.label ?? `${t} s`} par tour` : "Sans chrono");
const SPECTATORS_LABEL: Record<SpectatorRule, string> = { all: "Spectateurs acceptés", friends: "Spectateurs : amis seulement", none: "Sans spectateurs" };
const settingsLine = (s: PartySettings) => `${formatInfo(s.format).label} · ${timerLabel(s.timer)} · ${FIRST_LABEL[s.first]} · ${SPECTATORS_LABEL[s.spectators ?? "all"]}`;
const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60_000);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : `il y a ${Math.floor(m / 60)} h`;
};

/** Nom sous lequel on joue : pseudo du compte, ou pseudo gardé dans le navigateur (null : à choisir). */
export function usePlayerName(): { name: string | null; account: boolean } {
  const account = useAccount();
  const [local, setLocal] = useState(loadPseudo);
  useEffect(() => {
    const onStorage = () => setLocal(loadPseudo());
    window.addEventListener("ygo-pseudo", onStorage);
    return () => window.removeEventListener("ygo-pseudo", onStorage);
  }, []);
  if (account.status === "user") return { name: account.pseudo, account: true };
  return { name: PSEUDO.test(local) ? local : null, account: false };
}

/** Choix du pseudo : celui du compte (unique, enregistré) ou celui du navigateur (sans compte). */
function PseudoForm({ account, initial, onDone, compact }: { account: boolean; initial?: string; onDone?(): void; compact?: boolean }) {
  const [value, setValue] = useState(initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const name = value.trim().replace(/\s+/g, " ");
    if (!PSEUDO.test(name)) return setError("2 à 20 caractères : lettres, chiffres, espaces, _ . - '");
    setBusy(true);
    try {
      if (account) await setAccountPseudo(name);
      else { savePseudo(name); window.dispatchEvent(new Event("ygo-pseudo")); }
      setError(null);
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={`pseudo ${compact ? "pseudo--compact" : ""}`} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <input className="pseudo__input" value={value} maxLength={20} placeholder="Votre pseudo" autoFocus={!compact}
        onChange={(e) => { setValue(e.target.value); setError(null); }} />
      <button className="btn btn--primary" disabled={busy}><Check {...ICON} />{account ? "Enregistrer" : "Valider"}</button>
      {error && <span className="pseudo__error">{error}</span>}
    </form>
  );
}

function PseudoGate({ account, children }: { account: boolean; children?: ReactNode }) {
  return (
    <div className="online__gate">
      <h3>Choisissez votre pseudo</h3>
      <p>{account
        ? "C'est le nom que verront vos adversaires, et celui que vos amis chercheront pour vous ajouter."
        : "C'est le nom que verront vos adversaires. Pas besoin de compte pour jouer en ligne."}</p>
      <PseudoForm account={account} />
      {children}
    </div>
  );
}

// ======================================================================
// Hall
// ======================================================================

export function OnlineLobby({ onOpenParty, onWatch }: { onOpenParty(code: string): void; onWatch(code: string): void }) {
  const account = useAccount();
  const { name, account: isUser } = usePlayerName();
  const [parties, setParties] = useState<PublicParty[] | null>(null);
  const [live, setLive] = useState<LiveParty[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const [p, l] = await Promise.all([api.list(), api.live().catch(() => [])]);
      setParties(p); setLive(l); setListError(null);
    } catch (err) { setListError((err as Error).message); }
  }, []);
  /** Code saisi : une partie déjà commencée (dont on n'est pas joueur) se regarde en spectateur. */
  const openCode = useCallback(async (code: string) => {
    if (hasPartyToken(code)) return onOpenParty(code);
    const info = await api.info(code).catch(() => null);
    if (info && (info.status === "playing" || info.status === "ended") && info.spectators !== "none") onWatch(code);
    else onOpenParty(code);
  }, [onOpenParty, onWatch]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  if (account.status === "checking") return <div className="center"><span className="spinner" /></div>;
  const narrow = window.innerWidth < 720;

  return (
    <div className="lobby">
      <div className={`online__hero ${name ? "" : "online__hero--big"}`}>
        <WireGlobe size={name ? (narrow ? 120 : 170) : (narrow ? 190 : 260)} />
        <div className="online__title">
          <h2>Jouer en ligne</h2>
          <p>Affrontez un ami ou un autre joueur : chacun avec son deck, en direct.</p>
        </div>
      </div>
      {!name ? (
        <PseudoGate account={isUser}>
          {!isUser && <p className="online__hint">Avec un compte, vous pourrez aussi ajouter des amis et les inviter. <button className="linkbtn" onClick={() => openLogin()}>Se connecter</button></p>}
        </PseudoGate>
      ) : (
        <div className="online__grid">
          <div className="online__col">
            <CreateParty name={name} account={isUser} onCreated={onOpenParty} />
            <JoinByCode onJoin={(code) => void openCode(code)} />
          </div>
          <div className="online__col">
            <section className="opanel">
              <h3><Globe {...ICON} />Parties publiques <button className="iconbtn" title="Actualiser" onClick={() => void refresh()}><RefreshCw size={14} aria-hidden /></button></h3>
              {listError && <p className="online__error">{listError}</p>}
              {parties === null ? <p className="online__empty"><span className="spinner" /></p>
                : parties.length === 0 ? <p className="online__empty">Aucune partie publique pour l'instant. Créez la vôtre !</p>
                : (
                  <ul className="publist">
                    {parties.map((p) => (
                      <li key={p.code} className="publist__item">
                        <span className="publist__host"><Crown size={14} aria-hidden />{p.host}</span>
                        <span className="publist__meta">{formatInfo(p.settings.format).label} · {timerLabel(p.settings.timer)} · {ago(p.createdAt)}</span>
                        <button className="btn btn--small btn--primary" onClick={() => onOpenParty(p.code)}><Swords size={14} aria-hidden />Rejoindre</button>
                      </li>
                    ))}
                  </ul>
                )}
            </section>
            <LiveList live={live} onWatch={onWatch} />
            <FriendsPanel onJoin={onOpenParty} onWatch={onWatch} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Duels publics en cours, à regarder. */
function LiveList({ live, onWatch }: { live: LiveParty[] | null; onWatch(code: string): void }) {
  if (!live || live.length === 0) return null;
  return (
    <section className="opanel livelist">
      <h3><span className="livelist__dot" aria-hidden />En cours <small>duels à regarder</small></h3>
      <ul className="publist">
        {live.map((p) => (
          <li key={p.code} className="publist__item livelist__item">
            <span className="livelist__who"><b className="livelist__a">{p.host}</b> <small>contre</small> <b className="livelist__b">{p.guest}</b></span>
            <span className="publist__meta">
              {formatInfo(p.settings.format).label}{p.turn ? ` · tour ${p.turn}` : ""}{p.lp ? ` · ${p.lp[0]} / ${p.lp[1]} LP` : ""}
            </span>
            <span className="livelist__eye" title="Spectateurs"><Eye size={13} aria-hidden />{p.watchers}</span>
            <button className="btn btn--small" onClick={() => onWatch(p.code)}><Eye size={14} aria-hidden />Regarder</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CreateParty({ name, account, onCreated }: { name: string; account: boolean; onCreated(code: string): void }) {
  const [settings, setSettings] = useState<PartySettings>(() => {
    try { return { format: "libre", timer: 0, first: "random", public: true, spectators: "all", ...JSON.parse(localStorage.getItem("ygo.partySettings") ?? "{}") as Partial<PartySettings> }; }
    catch { return { format: "libre", timer: 0, first: "random", public: true, spectators: "all" }; }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const set = (patch: Partial<PartySettings>) => setSettings((s) => ({ ...s, ...patch }));
  const create = async () => {
    setBusy(true);
    try {
      localStorage.setItem("ygo.partySettings", JSON.stringify(settings));
      const r = await api.create(settings, name);
      partyToken(r.code, r.token);
      onCreated(r.code);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <section className="opanel create">
      <h3><Plus {...ICON} />Créer une partie</h3>
      <div className="create__who">
        {renaming
          ? <PseudoForm account={account} initial={name} compact onDone={() => setRenaming(false)} />
          : <>Vous jouez sous le nom <b>{name}</b> <button className="linkbtn" onClick={() => setRenaming(true)}>changer</button></>}
      </div>
      <PartySettingsForm settings={settings} onChange={set} />
      {error && <p className="online__error">{error}</p>}
      <button className="duelbtn create__go" disabled={busy} onClick={() => void create()}>Créer la partie</button>
    </section>
  );
}

function PartySettingsForm({ settings, onChange }: { settings: PartySettings; onChange(patch: Partial<PartySettings>): void }) {
  return (
    <div className="psettings">
      <label className="psettings__row">
        <span>Format</span>
        <select value={settings.format} onChange={(e) => onChange({ format: e.target.value as FormatId })}>
          {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </label>
      <div className="psettings__row">
        <span>Visibilité</span>
        <Segmented<"public" | "private"> label="Visibilité" value={settings.public ? "public" : "private"}
          onChange={(v) => onChange({ public: v === "public" })} options={[["public", "Publique"], ["private", "Sur invitation"]]} />
      </div>
      <div className="psettings__row">
        <span>Chrono</span>
        <Segmented<string> label="Chrono" value={String(settings.timer)} onChange={(v) => onChange({ timer: Number(v) })}
          options={TIMERS.map((t) => [String(t.value), t.value ? t.label : "Aucun"])} />
      </div>
      <div className="psettings__row">
        <span>Qui commence</span>
        <Segmented<FirstRule> label="Qui commence" value={settings.first} onChange={(v) => onChange({ first: v })}
          options={[["random", "Pile ou face"], ["host", "Moi"], ["guest", "L'adversaire"]]} />
      </div>
      <div className="psettings__row">
        <span>Spectateurs</span>
        <Segmented<SpectatorRule> label="Spectateurs" value={settings.spectators ?? "all"} onChange={(v) => onChange({ spectators: v })}
          options={[["all", "Tout le monde"], ["friends", "Amis"], ["none", "Personne"]]} />
      </div>
      {settings.timer > 0 && <p className="psettings__note"><Timer size={13} aria-hidden /> Chaque joueur dispose de ce temps de réflexion à chaque tour ; à zéro, il perd le duel.</p>}
    </div>
  );
}

function JoinByCode({ onJoin }: { onJoin(code: string): void }) {
  const [text, setText] = useState("");
  const code = readCode(text);
  return (
    <section className="opanel">
      <h3><Link2 {...ICON} />Rejoindre avec un code</h3>
      <form className="joincode" onSubmit={(e) => { e.preventDefault(); if (code) onJoin(code); }}>
        <input className="joincode__input" value={text} placeholder="K7F-2QX" maxLength={8} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn--primary" disabled={!code}><Swords {...ICON} />Rejoindre</button>
      </form>
      <p className="online__hint">Un lien de partie ouvre directement la bonne page.</p>
    </section>
  );
}

/** Amis (comptes) ; inviteCode : dans une partie, bouton « Inviter » à côté de chaque ami. */
function FriendsPanel({ onJoin, onWatch, inviteCode }: { onJoin?(code: string): void; onWatch?(code: string): void; inviteCode?: string }) {
  const account = useAccount();
  const isUser = account.status === "user";
  const { data, error } = useFriends(isUser);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [invited, setInvited] = useState<Set<number>>(new Set());
  if (!isUser) {
    return (
      <section className="opanel">
        <h3><Users {...ICON} />Amis</h3>
        <p className="online__empty">Avec un compte, ajoutez vos amis, voyez qui est en ligne et invitez-les en un clic.</p>
        <button className="btn" onClick={() => openLogin()}><LogIn {...ICON} />Se connecter</button>
      </section>
    );
  }
  const add = async () => {
    try {
      const r = await api.addFriend(name.trim());
      setMsg(r.status === "accepted" ? "Vous êtes maintenant amis !" : "Demande envoyée.");
      setName("");
      void refreshFriends();
    } catch (err) { setMsg((err as Error).message); }
  };
  const act = async (job: Promise<unknown>) => { try { await job; } catch (err) { setMsg((err as Error).message); } void refreshFriends(); };
  return (
    <section className="opanel friends">
      <h3><Users {...ICON} />Amis {data && data.friends.length > 0 && <small>{data.friends.filter((f) => f.online).length} en ligne</small>}</h3>
      {!inviteCode && data?.invites.map((i) => (
        <div key={i.code} className="friends__invite">
          <span><b>{i.from}</b> vous invite à un duel</span>
          <button className="btn btn--small btn--primary" onClick={() => { void api.dismissInvite(i.code).catch(() => {}); onJoin?.(i.code); }}>Rejoindre</button>
          <button className="iconbtn" title="Ignorer" onClick={() => void act(api.dismissInvite(i.code))}><X size={14} aria-hidden /></button>
        </div>
      ))}
      {data?.incoming.map((f) => (
        <div key={f.id} className="friends__row friends__row--request">
          <span className="friends__name">{f.name} <small>veut être votre ami</small></span>
          <button className="btn btn--small btn--primary" onClick={() => void act(api.acceptFriend(f.id))}>Accepter</button>
          <button className="iconbtn" title="Refuser" onClick={() => void act(api.removeFriend(f.id))}><X size={14} aria-hidden /></button>
        </div>
      ))}
      {error && <p className="online__error">{error}</p>}
      {data && data.friends.length === 0 && data.incoming.length === 0 && <p className="online__empty">Pas encore d'amis : ajoutez-en avec leur pseudo.</p>}
      <ul className="friends__list">
        {data?.friends.map((f) => (
          <li key={f.id} className="friends__row">
            <span className={`pdot ${f.online ? "dot--on" : ""}`} title={f.online ? "En ligne" : "Hors ligne"} />
            <span className="friends__name">{f.name}{f.playing && <small className="friends__playing"> en duel</small>}</span>
            {!inviteCode && f.playing && onWatch && (
              <button className="btn btn--small" onClick={() => onWatch(f.playing!)}><Eye size={14} aria-hidden />Regarder</button>
            )}
            {inviteCode && (
              invited.has(f.id)
                ? <span className="friends__done"><Check size={14} aria-hidden />Invité</span>
                : <button className="btn btn--small btn--primary" onClick={() => void api.invite(inviteCode, f.id).then(() => setInvited((s) => new Set(s).add(f.id))).catch((err: Error) => setMsg(err.message))}>Inviter</button>
            )}
            {!inviteCode && <button className="iconbtn friends__remove" title="Retirer de mes amis" onClick={() => void act(api.removeFriend(f.id))}><X size={13} aria-hidden /></button>}
          </li>
        ))}
        {data?.outgoing.map((f) => (
          <li key={f.id} className="friends__row friends__row--pending">
            <span className="pdot" />
            <span className="friends__name">{f.name} <small>demande envoyée</small></span>
            <button className="iconbtn" title="Annuler la demande" onClick={() => void act(api.removeFriend(f.id))}><X size={13} aria-hidden /></button>
          </li>
        ))}
      </ul>
      {!inviteCode && (
        <form className="friends__add" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void add(); }}>
          <input value={name} placeholder="Pseudo d'un ami" maxLength={20} onChange={(e) => { setName(e.target.value); setMsg(null); }} />
          <button className="btn" disabled={!name.trim()}><UserPlus {...ICON} />Ajouter</button>
        </form>
      )}
      {msg && <p className="friends__msg">{msg}</p>}
    </section>
  );
}

/** Invitations reçues, pour la pastille de l'onglet « En ligne ». */
export function useInviteCount(): number {
  const account = useAccount();
  const { data } = useFriends(account.status === "user");
  return (data?.invites.length ?? 0) + (data?.incoming.length ?? 0);
}

// ======================================================================
// Partie
// ======================================================================

const DECK_KEY = "ygo.onlineDeck";

export function PartyScreen({ code, builtIn, duel, renderDuel, onLeave, onActive, onWatch }: {
  code: string;
  /** La partie a déjà ses deux joueurs : on la regarde en spectateur. */
  onWatch(): void;
  builtIn: DeckInfo[];
  duel: DuelApi;
  renderDuel(online: OnlineDuel): ReactNode;
  onLeave(): void;
  /** Partie active (pour revenir au duel depuis les autres onglets). */
  onActive(code: string | null): void;
}) {
  const account = useAccount();
  const { name, account: isUser } = usePlayerName();
  if (account.status === "checking") return <div className="center"><span className="spinner" /></div>;
  if (!name) {
    return (
      <div className="lobby">
        <div className="online__title"><h2>Partie {showCode(code)}</h2></div>
        <PseudoGate account={isUser} />
      </div>
    );
  }
  return <PartyRoomScreen key={`${code}-${name}`} code={code} name={name} builtIn={builtIn} duel={duel} renderDuel={renderDuel} onLeave={onLeave} onActive={onActive} onWatch={onWatch} />;
}

type RoomProps = {
  code: string; name: string; builtIn: DeckInfo[]; duel: DuelApi; renderDuel(online: OnlineDuel): ReactNode; onLeave(): void; onActive(code: string | null): void;
  onWatch(): void;
};

/** Connexion à la partie, ouverte tant que l'écran est affiché. */
function PartyRoomScreen(props: RoomProps) {
  const [conn, setConn] = useState<PartyConnection | null>(null);
  useEffect(() => {
    const c = new PartyConnection(props.code, partyToken(props.code), props.name);
    setConn(c);
    return () => c.stop();
  }, [props.code, props.name]);
  if (!conn) return <div className="center"><span className="spinner" /> Connexion à la partie…</div>;
  return <PartyRoomLive key={conn.code + conn.name} conn={conn} {...props} />;
}

function PartyRoomLive({ conn, code, builtIn, duel, renderDuel, onLeave, onActive, onWatch }: RoomProps & { conn: PartyConnection }) {
  const cs = useConnection(conn);
  // Partie complète, duel commencé : la salle nous a fait entrer en spectateur.
  useEffect(() => { if (cs.watching) { conn.stop(); onWatch(); } }, [cs.watching]); // eslint-disable-line react-hooks/exhaustive-deps
  const party = cs.party;
  const seat = cs.seat;

  // --- Duel : départ, coups, fin ---
  const startRef = useRef<StartInfo | null>(null);
  /** Coups connus (les miens et ceux de l'adversaire), par numéro, sérialisés. */
  const known = useRef<(string | undefined)[]>([]);
  const mine = useRef<Set<number>>(new Set());
  const [endReason, setEndReason] = useState<EndReason | null>(null);
  const [bubbles, setBubbles] = useState<OnlineDuel["bubbles"]>({ me: null, opp: null });
  const [started, setStarted] = useState(0);
  const seatRef = useRef(seat);
  seatRef.current = seat;

  const engineOf = (s: 0 | 1) => (s === startRef.current?.first ? 0 : 1);
  const seatOfEngine = (p: 0 | 1) => (p === 0 ? startRef.current!.first : ((1 - startRef.current!.first) as 0 | 1));

  useEffect(() => conn.onEvent((e) => {
    const me = seatRef.current;
    if (e.type === "start") {
      const st = e.start;
      if (me === null) return;
      // Retour après une coupure, duel déjà en cours ici : on complète les coups au lieu de tout relancer.
      const running = startRef.current?.number === st.number && duel.state.online && duel.state.status !== "setup";
      if (running) {
        e.moves.forEach((r, i) => {
          if (known.current[i] === undefined) { known.current[i] = r; duel.remoteMove(i, decodeMove(r)); }
        });
        // Mes coups perdus pendant la coupure : renvoyés dans l'ordre.
        for (let i = e.moves.length; i < known.current.length; i++) {
          if (mine.current.has(i) && known.current[i]) conn.send({ type: "move", i, r: known.current[i] });
        }
        return;
      }
      startRef.current = st;
      known.current = [...e.moves];
      mine.current = new Set();
      setEndReason(null);
      setBubbles({ me: null, opp: null });
      setStarted((n) => n + 1);
      const opp = (1 - me) as 0 | 1;
      const toChoice = (d: WireDeck) => ({ name: d.name, main: d.main, extra: d.extra });
      const options: StartOptions = {
        myDeck: toChoice(st.decks[me]), oppDeck: toChoice(st.decks[opp]), goFirst: st.first === me,
        coinToss: !!st.coin && e.moves.length === 0 && !coinSeen(code, st.number),
        ai: "heuristic", rules: formatInfo(st.settings.format).rules, seed: st.seed, aiDelay: 0,
        online: { oppName: st.names[opp] },
      };
      duel.startOnline(options, e.moves.map(decodeMove), {
        onMove: (i: number, r: DuelResponse) => {
          const text = encodeMove(r);
          known.current[i] = text;
          mine.current.add(i);
          conn.send({ type: "move", i, r: text });
        },
        onEnd: (result: DuelResult) => {
          // Tour et LP de la fin (le coup final n'est passé par aucune mise à jour « stats »).
          const lp = [0, 1].map((seat) => result.lp[engineOf(seat as 0 | 1)]);
          conn.send({ type: "result", winner: result.winner === null ? null : seatOfEngine(result.winner), turn: result.turns, lp });
        },
      });
    } else if (e.type === "move") {
      if (known.current[e.i] !== undefined) return;
      known.current[e.i] = e.r;
      duel.remoteMove(e.i, decodeMove(e.r));
    } else if (e.type === "end") {
      setEndReason(e.reason);
      if (e.reason !== "duel" && startRef.current) duel.forceEnd(e.winner === null ? null : engineOf(e.winner));
    } else if (e.type === "emote") {
      const text = EMOTES.find((x) => x.id === e.id)?.text ?? "";
      setBubbles((b) => ({ ...b, opp: { text, key: Date.now() } }));
    }
  }), [conn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tour et LP transmis à la salle quand ils changent : ils iront dans l'historique des parties (abandon compris).
  const board = duel.state.online && duel.state.status === "playing" ? duel.state.board : null;
  const statsKey = board && startRef.current ? `${board.turn}:${board.players[0].lp}:${board.players[1].lp}` : null;
  useEffect(() => {
    if (!board || !startRef.current || board.turn === 0) return;
    const lp = [0, 1].map((seat) => board.players[engineOf(seat as 0 | 1)].lp);
    conn.send({ type: "stats", turn: board.turn, lp });
  }, [statsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fin connue par la salle (au retour après une coupure, par exemple).
  useEffect(() => {
    if (party?.result && party.status === "ended") setEndReason(party.result.reason);
  }, [party?.status, party?.result]);

  useEffect(() => { onActive(code); }, [code, onActive]);

  const inDuel = started > 0 && duel.state.online && (duel.state.status === "playing" || duel.state.status === "ended") && party?.status !== "waiting";

  // --- Chrono ---
  const timer = startRef.current?.settings.timer ?? 0;
  const clock = useTurnClock(timer, inDuel ? duel.state : null, {
    mine: () => conn.send({ type: "timeout" }),
    opp: () => conn.send({ type: "claim", reason: "timeout" }),
  });

  // --- Adversaire déconnecté ---
  const oppSeat = seat === null ? null : ((1 - seat) as 0 | 1);
  const opp = party && oppSeat !== null ? party.seats[oppSeat] : null;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!opp || opp.online) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [opp?.online]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => {
    conn.leave();
    if (duel.state.online) duel.backToSetup();
    onActive(null);
    onLeave();
  };

  if (cs.status === "closed" && !inDuel) {
    return (
      <div className="lobby">
        <div className="online__gate">
          <h3>Partie {showCode(code)}</h3>
          <p>{cs.error ?? "La connexion à la partie est fermée."}</p>
          <button className="btn btn--primary" onClick={() => { onActive(null); onLeave(); }}><LogOut {...ICON} />Retour au hall</button>
        </div>
      </div>
    );
  }
  if (!party || seat === null) return <div className="center"><span className="spinner" /> Connexion à la partie…</div>;

  if (inDuel && startRef.current) {
    const oppName = startRef.current.names[(1 - seat) as 0 | 1];
    const online: OnlineDuel = {
      oppName,
      oppOnline: !!opp?.online,
      oppLeftAt: opp?.leftAt ?? null,
      canClaim: !!opp && !opp.online && !!opp.leftAt && now - opp.leftAt >= 60_000,
      clock,
      bubbles,
      endReason,
      rematch: [party.rematch[seat], party.rematch[(1 - seat) as 0 | 1]],
      watchers: party.watchers ?? [],
      onEmote: (id) => {
        conn.send({ type: "emote", id });
        setBubbles((b) => ({ ...b, me: { text: EMOTES.find((x) => x.id === id)?.text ?? "", key: Date.now() } }));
      },
      onForfeit: () => conn.send({ type: "forfeit" }),
      onClaim: () => conn.send({ type: "claim", reason: "disconnect" }),
      onRematch: () => conn.send({ type: "rematch" }),
      onLeave: leave,
    };
    return (
      <>
        {cs.status === "connecting" && <div className="netbanner netbanner--me"><span className="spinner" /> Connexion perdue, reconnexion…</div>}
        {renderDuel(online)}
      </>
    );
  }

  return <WaitingRoom code={code} party={party} seat={seat} builtIn={builtIn} conn={conn} connecting={cs.status === "connecting"} onLeave={leave} />;
}

/** Pile ou face déjà montré pour cette partie (un rechargement de la page avant le premier coup ne le rejoue pas). */
function coinSeen(code: string, game: number): boolean {
  const key = `ygo.coin.${code}.${game}`;
  try {
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, "1");
  } catch { /* stockage indisponible */ }
  return false;
}

function WaitingRoom({ code, party, seat, builtIn, conn, connecting, onLeave }: {
  code: string; party: PartyView; seat: 0 | 1; builtIn: DeckInfo[]; conn: PartyConnection; connecting: boolean; onLeave(): void;
}) {
  const account = useAccount();
  // Decks sans aucune carte : impossible de lancer un duel avec, ils ne sont pas proposés.
  const custom = useMemo(() => account.decks.filter((d) => d.main.length > 0), [account.decks]);
  const all = useMemo(() => [...builtIn, ...custom], [builtIn, custom]);
  const me = party.seats[seat]!;
  const other = party.seats[(1 - seat) as 0 | 1];
  const host = seat === 0;
  const format = formatInfo(party.settings.format);

  // Deck choisi : le dernier utilisé en ligne, sinon un deck du format de la partie.
  const [deckId, setDeckId] = useState<string>(() => {
    const last = localStorage.getItem(DECK_KEY);
    if (last && all.some((d) => d.id === last)) return last;
    return (all.find((d) => formatInfo(d.format).id === format.id) ?? custom.at(-1) ?? all[0])?.id ?? "";
  });
  const deck = all.find((d) => d.id === deckId);
  const sentDeck = useRef<string | null>(null);
  useEffect(() => {
    if (!deck) return;
    const wire: WireDeck = { name: deck.name, main: deck.main, extra: deck.extra, ...(deck.format ? { format: deck.format } : {}) };
    const key = JSON.stringify(wire);
    // Envoyé au départ, à chaque changement, et de nouveau si la salle ne l'a pas (retour après coupure).
    if (sentDeck.current === key && me.deck) return;
    sentDeck.current = key;
    conn.send({ type: "deck", deck: wire });
  }, [deck, me.deck, conn, connecting]);
  const choose = (id: string) => { setDeckId(id); try { localStorage.setItem(DECK_KEY, id); } catch { /* rien */ } };

  const options = (
    <>
      {FORMATS.map((f) => {
        const list = builtIn.filter((d) => formatInfo(d.format).id === f.id);
        return list.length === 0 ? null : (
          <optgroup key={f.id} label={`Exemples — ${f.label}`}>
            {list.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
          </optgroup>
        );
      })}
      {custom.length > 0 && (
        <optgroup label="Mes decks">
          {custom.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
        </optgroup>
      )}
    </>
  );
  const otherDeck: DeckInfo[] = other?.deck ? [{ id: "opp", ...other.deck, format: other.deck.format as FormatId | undefined }] : [];
  const deckFormatOff = deck && formatInfo(deck.format).id !== format.id;

  const link = `${location.origin}${routePath({ page: "party", code })}`;
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const copy = (what: "link" | "code") => {
    void navigator.clipboard?.writeText(what === "link" ? link : showCode(code)).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    });
  };
  const [editing, setEditing] = useState(false);

  return (
    <div className="party">
      <div className="party__head">
        <small>{party.settings.public ? <><Globe size={12} aria-hidden /> Partie publique</> : <><Lock size={12} aria-hidden /> Partie sur invitation</>}</small>
        <h2>Partie <span className="party__code">{showCode(code)}</span></h2>
        <div className="party__share">
          <button className="btn btn--small" onClick={() => copy("link")}>{copied === "link" ? <Check {...ICON} /> : <Link2 {...ICON} />}Copier le lien</button>
          <button className="btn btn--small" onClick={() => copy("code")}>{copied === "code" ? <Check {...ICON} /> : <Copy {...ICON} />}Copier le code</button>
        </div>
        <p className="party__settings">
          {settingsLine(party.settings)}
          {host && <button className="linkbtn" onClick={() => setEditing(!editing)}>{editing ? "fermer" : "modifier"}</button>}
        </p>
        {host && editing && (
          <div className="party__edit">
            <PartySettingsForm settings={party.settings} onChange={(patch) => conn.send({ type: "settings", settings: { ...party.settings, ...patch } })} />
          </div>
        )}
      </div>

      <div className="vs party__vs">
        <div className="party__seat">
          <DeckPicker side="me" label={`${me.name} (vous)`} value={deckId} all={all} options={options} onChange={choose} />
          {deckFormatOff && <small className="warn party__warn">Ce deck n'est pas au format {format.label}.</small>}
        </div>
        <div className="vs__mid"><span>VS</span></div>
        <div className="party__seat">
          {other ? (
            <div className="vs__side vs__side--ai">
              <div className="vs__who"><span className={`pdot ${other.online ? "dot--on" : ""}`} /> {other.name}</div>
              <DeckFan deck={otherDeck[0]} />
              <div className="vs__pick"><div className="vs__name"><span>{other.deck?.name ?? "Choisit son deck…"}</span></div></div>
            </div>
          ) : (
            <div className="vs__side vs__side--ai party__empty">
              <div className="vs__who">Adversaire</div>
              <span className="spinner" />
              <p>En attente d'un adversaire…</p>
              <small>{party.settings.public ? "La partie est visible dans la liste publique. " : ""}Partagez le lien ou le code {showCode(code)}.</small>
            </div>
          )}
        </div>
      </div>

      <div className="party__ready">
        <span className={`pchip ${me.ready ? "pchip--on" : ""}`}>{me.ready ? <><Check size={13} aria-hidden /> Vous êtes prêt</> : "Vous n'êtes pas prêt"}</span>
        {other && <span className={`pchip ${other.ready ? "pchip--on" : ""}`}>{other.ready ? <><Check size={13} aria-hidden /> {other.name} est prêt</> : `${other.name} n'est pas prêt`}</span>}
      </div>
      <button className={`duelbtn ${me.ready ? "duelbtn--off" : ""}`} disabled={!deck || connecting} onClick={() => { if (!me.ready) askNotifyOnce(); conn.send({ type: "ready", on: !me.ready }); }}>
        {me.ready ? "Plus prêt" : "Prêt !"}
      </button>
      <p className="setup__note">
        {me.ready && other?.ready ? "Le duel commence…" : me.ready ? `Le duel commencera dès que ${other ? other.name : "votre adversaire"} sera prêt.` : "Choisissez votre deck puis cliquez sur « Prêt ! »."}
      </p>
      {connecting && <p className="online__error"><span className="spinner" /> Reconnexion…</p>}

      <div className="party__bottom">
        {account.status === "user" && !other && <FriendsPanel inviteCode={code} />}
        <button className="btn party__leave" onClick={onLeave}><LogOut {...ICON} />{host ? "Fermer la partie" : "Quitter la partie"}</button>
      </div>
    </div>
  );
}
