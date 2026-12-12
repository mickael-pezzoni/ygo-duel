/**
 * Salle d'une partie en ligne (duel entre deux joueurs), commune à Node et Cloudflare.
 *
 * Le serveur n'arbitre pas le duel : les deux navigateurs font tourner le même moteur avec la même graine,
 * et la salle relaie les réponses de chaque joueur, dans l'ordre (« coups » numérotés). Elle s'occupe du reste :
 * places (hôte, invité), decks, « Prêt », lancement, fin (duel, abandon, temps écoulé, déconnexion), revanche.
 *
 * Messages du navigateur (JSON) :
 *   deck { deck }            deck choisi (salle d'attente)
 *   ready { on }             prêt / plus prêt ; les deux prêts : le duel commence
 *   settings { settings }    réglages (hôte, salle d'attente)
 *   move { i, r }            coup numéro i (réponse au moteur, sérialisée)
 *   result { winner }        fin du duel vue par le moteur (place gagnante ou null)
 *   forfeit                  abandon
 *   timeout                  mon temps est écoulé
 *   claim { reason }         victoire réclamée : adversaire hors délai (« timeout ») ou parti (« disconnect »)
 *   stats { turn, lp }       tour en cours et LP des deux places (pour l'historique des parties)
 *   emote { id }             petite réaction
 *   rematch                  revanche (après la fin)
 *   leave                    quitter la salle
 * Spectateurs (connexion avec watch=1, ou arrivée dans une partie déjà complète) : ils reçoivent welcome (seat null,
 * watching), party, start, move, end, emote, mais n'envoient rien (seul leave est lu). Le réglage spectators de la partie
 * dit qui peut regarder : tout le monde, les amis de l'un des deux joueurs (comptes), ou personne.
 * Messages de la salle :
 *   welcome { seat, party, moves? , start? }  à l'arrivée (et au retour après une coupure)
 *   party { party }          état de la salle (joueurs, decks, prêts, présence…)
 *   start { … }              le duel commence (graine, decks, premier joueur)
 *   move { i, r }            coup de l'adversaire
 *   end { winner, reason }   fin du duel
 *   emote { seat, id }       réaction de l'adversaire
 *   closed                   la salle est fermée par l'hôte
 *   error { message }
 */
import { insertMatch, type MatchReason } from "./matches.ts";
import type { Db } from "./platform.ts";
import { same, sha256 } from "./util.ts";

export type FirstRule = "random" | "host" | "guest";
/** Qui peut regarder le duel : tout le monde, les amis de l'un des joueurs, personne. */
export type SpectatorRule = "all" | "friends" | "none";
export interface PartySettings {
  /** Format (libre, edison, goat…) : règles du moteur et banlist conseillée. */
  format: string;
  /** Temps de réflexion par tour et par joueur, en secondes (0 : sans chrono). */
  timer: number;
  first: FirstRule;
  /** Visible dans la liste des parties publiques. */
  public: boolean;
  spectators: SpectatorRule;
}
export const TIMERS = [0, 60, 120, 180, 300];
/** Spectateurs au plus par partie. */
export const MAX_WATCHERS = 30;
export const EMOTES = ["hello", "gg", "think", "wow", "oops", "hurry"];

export interface WireDeck { name: string; main: number[]; extra: number[]; format?: string }

interface Seat {
  /** Empreinte du jeton du joueur (le jeton lui-même reste dans son navigateur). */
  token: string;
  name: string;
  userId: number | null;
  deck: WireDeck | null;
  ready: boolean;
  /** Parti depuis (connexion perdue), null si présent. */
  leftAt: number | null;
}

export type EndReason = "duel" | "forfeit" | "timeout" | "disconnect";
export type PartyStatus = "waiting" | "playing" | "ended" | "closed";

export interface RoomState {
  code: string;
  settings: PartySettings;
  status: PartyStatus;
  seats: [Seat, Seat | null];
  /** coin : premier joueur tiré à pile ou face. */
  game: { seed: number; first: 0 | 1; number: number; coin?: boolean } | null;
  result: { winner: 0 | 1 | null; reason: EndReason } | null;
  rematch: [boolean, boolean];
  createdAt: number;
  /** Tour et LP (par place) du duel en cours, tels que les navigateurs les voient : pour l'historique. */
  stats?: { turn: number; lp: [number, number] } | null;
  /** Début du duel en cours (horodatage) : pour sa durée dans l'historique. */
  startedAt?: number;
}

export interface Identity { token: string; name: string; userId: number | null; /** Venir en spectateur. */ watch?: boolean }

/** Connexion d'un joueur (WebSocket), quelle que soit la plateforme. */
export interface PartyConn {
  seat: 0 | 1 | null;
  /** Spectateur : pseudo affiché aux joueurs (null : pas spectateur). */
  watcher: string | null;
  send(text: string): void;
  close(code: number, reason: string): void;
}

/** Stockage de la salle : son état et la liste des coups du duel en cours. */
export interface PartyStore {
  load(): Promise<RoomState | null>;
  save(s: RoomState): Promise<void>;
  moves(): Promise<string[]>;
  append(i: number, move: string): Promise<void>;
  clearMoves(): Promise<void>;
}

export interface RoomEnv {
  store: PartyStore;
  /** Base (table des parties : liste publique, invitations). */
  db(): Promise<Db>;
  /** Connexions ouvertes sur cette salle. */
  conns(): PartyConn[];
}

/** Ligne de la table des parties. */
export interface PartyRow {
  code: string;
  host_token: string;
  host_name: string;
  host_user: number | null;
  settings: string;
  status: string;
  guest_name: string | null;
  guest_user?: number | null;
  host_online: number;
  /** Duel en cours, pour la liste « En cours » : { turn, lp, watchers } (JSON). */
  live?: string | null;
  created_at: number;
  updated_at: number;
}

/** Délai après lequel un joueur parti peut être déclaré perdant par son adversaire. */
export const DISCONNECT_GRACE = 60_000;
const MAX_MOVES = 20_000;
const MAX_MOVE_LENGTH = 4000;

export class PartyRoom {
  private state: RoomState | null = null;
  private moveCount: number | null = null;
  private lock: Promise<unknown> = Promise.resolve();
  private lastEmote: [number, number] = [0, 0];

  constructor(readonly code: string, private readonly env: RoomEnv) {}

  /** Les événements d'une salle sont traités un par un (pas d'entrelacement autour des attentes). */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const next = this.lock.then(job, job);
    this.lock = next.catch(() => {});
    return next;
  }

  open(conn: PartyConn, id: Identity): Promise<void> {
    return this.serial(() => this.onOpen(conn, id));
  }
  message(conn: PartyConn, text: string): Promise<void> {
    return this.serial(() => this.onMessage(conn, text).catch((err) => {
      console.error(`[partie ${this.code}]`, err);
      send(conn, { type: "error", message: "Erreur du serveur" });
    }));
  }
  close(conn: PartyConn): Promise<void> {
    return this.serial(() => this.onClose(conn));
  }

  private async st(): Promise<RoomState | null> {
    if (!this.state) this.state = (await this.env.store.load()) ?? (await this.fromDb());
    return this.state;
  }

  /** Première connexion : la salle est créée d'après la ligne de la table des parties. */
  private async fromDb(): Promise<RoomState | null> {
    const row = await (await this.env.db()).get<PartyRow>("SELECT * FROM parties WHERE code = ?", this.code);
    if (!row || row.status === "closed") return null;
    const s: RoomState = {
      code: this.code,
      settings: JSON.parse(row.settings) as PartySettings,
      status: "waiting",
      seats: [{ token: row.host_token, name: row.host_name, userId: row.host_user, deck: null, ready: false, leftAt: Date.now() }, null],
      game: null,
      result: null,
      rematch: [false, false],
      createdAt: row.created_at,
    };
    await this.env.store.save(s);
    return s;
  }

  private online(seat: 0 | 1, except?: PartyConn) {
    return this.env.conns().some((c) => c !== except && c.seat === seat);
  }

  private watchers(except?: PartyConn): string[] {
    return this.env.conns().filter((c) => c !== except && c.watcher !== null).map((c) => c.watcher!);
  }

  private view(s: RoomState, except?: PartyConn) {
    return {
      watchers: this.watchers(except),
      code: s.code,
      settings: s.settings,
      status: s.status,
      seats: s.seats.map((x, i) => x && {
        name: x.name, userId: x.userId, ready: x.ready, deck: x.deck,
        online: this.online(i as 0 | 1, except), leftAt: x.leftAt,
      }),
      game: s.game && { first: s.game.first, number: s.game.number },
      result: s.result,
      rematch: s.rematch,
    };
  }

  private startMessage(s: RoomState) {
    return {
      type: "start", seed: s.game!.seed, first: s.game!.first, number: s.game!.number, coin: !!s.game!.coin,
      decks: [s.seats[0].deck, s.seats[1]!.deck], names: [s.seats[0].name, s.seats[1]!.name], settings: s.settings,
    };
  }

  private broadcast(msg: unknown, except?: PartyConn) {
    const text = JSON.stringify(msg);
    for (const c of this.env.conns()) if (c !== except && (c.seat !== null || c.watcher !== null)) trySend(c, text);
  }
  private broadcastParty(s: RoomState, except?: PartyConn) {
    const text = JSON.stringify({ type: "party", party: this.view(s, except) });
    for (const c of this.env.conns()) {
      if (c === except || (c.seat === null && c.watcher === null)) continue;
      trySend(c, text);
    }
  }

  private async save(s: RoomState) {
    await this.env.store.save(s);
    await this.syncDb(s);
  }

  /** Ligne de la table des parties à jour (liste publique, invitations). */
  private async syncDb(s: RoomState, except?: PartyConn) {
    const live = s.status === "playing" ? JSON.stringify({ turn: s.stats?.turn ?? 0, lp: s.stats?.lp ?? null, watchers: this.watchers(except).length }) : null;
    const db = await this.env.db();
    const args = [s.status, s.seats[1]?.name ?? null, this.online(0, except) ? 1 : 0, JSON.stringify(s.settings), Date.now(), this.code] as const;
    try {
      await db.run("UPDATE parties SET status = ?, guest_name = ?, host_online = ?, settings = ?, updated_at = ?, guest_user = ?, live = ? WHERE code = ?",
        ...args.slice(0, 5), s.seats[1]?.userId ?? null, live, this.code);
    } catch {
      // Base pas encore mise à jour (colonnes guest_user et live ajoutées par server/parties.ts) : l'essentiel d'abord.
      await db.run("UPDATE parties SET status = ?, guest_name = ?, host_online = ?, settings = ?, updated_at = ? WHERE code = ?", ...args);
    }
  }

  /** Ce visiteur peut-il regarder le duel ? Sinon, la raison. */
  private async mayWatch(s: RoomState, id: Identity): Promise<string | null> {
    const rule = s.settings.spectators ?? "all";
    if (rule === "none") return "Les joueurs n'acceptent pas de spectateurs pour cette partie.";
    if (this.env.conns().filter((c) => c.watcher !== null).length >= MAX_WATCHERS) return "Trop de spectateurs pour cette partie.";
    if (rule === "friends") {
      const players = s.seats.map((x) => x?.userId).filter((u): u is number => typeof u === "number");
      if (id.userId === null || players.length === 0) return "Seuls les amis des joueurs peuvent regarder cette partie.";
      const marks = players.map(() => "?").join(", ");
      const friend = await (await this.env.db()).get(
        `SELECT 1 AS x FROM friends WHERE status = 'accepted' AND ((user_id = ? AND friend_id IN (${marks})) OR (friend_id = ? AND user_id IN (${marks})))`,
        id.userId, ...players, id.userId, ...players);
      if (!friend) return "Seuls les amis des joueurs peuvent regarder cette partie.";
    }
    return null;
  }

  /** Arrivée d'un spectateur : tout le duel en cours lui est envoyé, et les joueurs le voient arriver. */
  private async openWatcher(conn: PartyConn, s: RoomState, id: Identity) {
    const refused = await this.mayWatch(s, id);
    if (refused) {
      send(conn, { type: "error", message: refused });
      conn.close(4403, "refusé");
      return;
    }
    conn.seat = null;
    conn.watcher = id.name;
    const welcome: Record<string, unknown> = { type: "welcome", seat: null, watching: true, party: this.view(s) };
    if (s.game && (s.status === "playing" || s.status === "ended")) {
      welcome.start = this.startMessage(s);
      welcome.moves = await this.env.store.moves();
    }
    send(conn, welcome);
    // À tous (le nouveau spectateur compris : il figure dans la liste).
    this.broadcastParty(s);
    if (s.status === "playing") await this.syncDb(s);
  }

  private async moves(): Promise<number> {
    if (this.moveCount === null) this.moveCount = (await this.env.store.moves()).length;
    return this.moveCount;
  }

  private async onOpen(conn: PartyConn, id: Identity) {
    const s = await this.st();
    if (!s || s.status === "closed") {
      send(conn, { type: "error", message: "Cette partie n'existe pas ou est terminée." });
      conn.close(4404, "introuvable");
      return;
    }
    const hash = await sha256(id.token);
    let seat: 0 | 1 | null = same(s.seats[0].token, hash) ? 0 : s.seats[1] && same(s.seats[1].token, hash) ? 1 : null;
    // Spectateur : demandé, ou partie déjà complète (un joueur garde sa place, même en demandant à regarder).
    if (seat === null && (id.watch || (s.status !== "waiting" && s.seats[1]))) return this.openWatcher(conn, s, id);
    if (seat === null) {
      if (s.seats[1] || s.status !== "waiting") {
        send(conn, { type: "error", message: "Cette partie est complète." });
        conn.close(4409, "complète");
        return;
      }
      s.seats[1] = { token: hash, name: id.name, userId: id.userId, deck: null, ready: false, leftAt: null };
      seat = 1;
    }
    const me = s.seats[seat]!;
    me.name = id.name;
    me.userId = id.userId;
    me.leftAt = null;
    conn.seat = seat;
    await this.save(s);
    const welcome: Record<string, unknown> = { type: "welcome", seat, party: this.view(s) };
    if (s.game && (s.status === "playing" || s.status === "ended")) {
      welcome.start = this.startMessage(s);
      welcome.moves = await this.env.store.moves();
      this.moveCount = (welcome.moves as string[]).length;
    }
    send(conn, welcome);
    this.broadcastParty(s, conn);
  }

  private async onClose(conn: PartyConn) {
    const seat = conn.seat;
    if (conn.watcher !== null) {
      conn.watcher = null;
      const st = await this.st();
      if (st) { this.broadcastParty(st, conn); if (st.status === "playing") await this.syncDb(st, conn); }
      return;
    }
    const s = await this.st();
    if (!s || seat === null) return;
    conn.seat = null;
    if (this.online(seat)) return;
    const x = s.seats[seat];
    if (!x) return;
    x.leftAt = Date.now();
    // Salle d'attente : l'invité qui s'en va libère sa place.
    if (s.status === "waiting") {
      x.ready = false;
    }
    await this.save(s);
    this.broadcastParty(s);
  }

  private async onMessage(conn: PartyConn, text: string) {
    if (text === "ping") return void trySend(conn, "pong");
    if (conn.watcher !== null) {
      if (text.includes('"leave"')) { conn.close(1000, "parti"); }
      return;
    }
    const seat = conn.seat;
    const s = await this.st();
    if (!s || seat === null) return;
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(text) as Record<string, unknown>; } catch { return; }
    const other = (1 - seat) as 0 | 1;
    switch (msg.type) {
      case "deck": {
        if (s.status !== "waiting") return;
        const deck = cleanWireDeck(msg.deck);
        if (!deck) return send(conn, { type: "error", message: "Deck invalide" });
        s.seats[seat]!.deck = deck;
        s.seats[seat]!.ready = false;
        await this.save(s);
        this.broadcastParty(s);
        return;
      }
      case "ready": {
        if (s.status !== "waiting") return;
        const me = s.seats[seat]!;
        if (msg.on && !me.deck) return send(conn, { type: "error", message: "Choisissez d'abord un deck" });
        me.ready = !!msg.on;
        if (s.seats[0].ready && s.seats[1]?.ready && this.online(0) && this.online(1)) return this.startGame(s, null);
        await this.save(s);
        this.broadcastParty(s);
        return;
      }
      case "settings": {
        if (s.status !== "waiting" || seat !== 0) return;
        const settings = cleanSettings(msg.settings);
        if (!settings) return;
        s.settings = settings;
        for (const x of s.seats) if (x) x.ready = false;
        await this.save(s);
        this.broadcastParty(s);
        return;
      }
      case "move": {
        if (s.status !== "playing") return;
        const i = msg.i, r = msg.r;
        if (typeof i !== "number" || typeof r !== "string" || r.length > MAX_MOVE_LENGTH) return;
        const n = await this.moves();
        if (i !== n || n >= MAX_MOVES) return;
        await this.env.store.append(i, r);
        this.moveCount = n + 1;
        this.broadcast({ type: "move", i, r }, conn);
        return;
      }
      case "result": {
        if (s.status !== "playing") return;
        const w = msg.winner;
        this.setStats(s, msg.turn, msg.lp);
        return this.end(s, w === 0 || w === 1 ? w : null, "duel");
      }
      case "forfeit":
        if (s.status === "playing") await this.end(s, other, "forfeit");
        return;
      case "timeout":
        if (s.status === "playing") await this.end(s, other, "timeout");
        return;
      case "claim": {
        if (s.status !== "playing") return;
        if (msg.reason === "timeout") return this.end(s, seat, "timeout");
        const x = s.seats[other];
        if (msg.reason === "disconnect" && x?.leftAt && !this.online(other) && Date.now() - x.leftAt >= DISCONNECT_GRACE) {
          return this.end(s, seat, "disconnect");
        }
        return;
      }
      case "stats": {
        if (s.status !== "playing" || !this.setStats(s, msg.turn, msg.lp)) return;
        // Gardé avec l'état de la salle (au plus une écriture par tour), pour survivre à un redémarrage de la salle.
        if (s.stats!.turn !== this.savedStatsTurn) { this.savedStatsTurn = s.stats!.turn; await this.save(s); }
        return;
      }
      case "emote": {
        if (typeof msg.id !== "string" || !EMOTES.includes(msg.id)) return;
        const now = Date.now();
        if (now - this.lastEmote[seat] < 1500) return;
        this.lastEmote[seat] = now;
        this.broadcast({ type: "emote", seat, id: msg.id }, conn);
        return;
      }
      case "rematch": {
        if (s.status !== "ended" || !s.seats[1]) return;
        s.rematch[seat] = true;
        if (s.rematch[0] && s.rematch[1]) {
          // Le perdant commence la revanche (pile ou face après un match nul).
          const w = s.result?.winner;
          return this.startGame(s, w === 0 || w === 1 ? ((1 - w) as 0 | 1) : null);
        }
        await this.save(s);
        this.broadcastParty(s);
        return;
      }
      case "leave": {
        if (s.status === "playing") await this.end(s, other, "forfeit");
        if (seat === 0 && s.status === "waiting") {
          s.status = "closed";
          await this.save(s);
          this.broadcast({ type: "closed" });
          for (const c of this.env.conns()) { c.seat = null; c.close(1000, "fermée"); }
          return;
        }
        if (seat === 1 && s.status === "waiting") {
          s.seats[1] = null;
          s.seats[0].ready = false;
        }
        conn.seat = null;
        await this.save(s);
        this.broadcastParty(s);
        conn.close(1000, "partie quittée");
        return;
      }
    }
  }

  private async startGame(s: RoomState, first: 0 | 1 | null) {
    const rule = s.settings.first;
    const rnd = crypto.getRandomValues(new Uint32Array(2));
    const chosen = first ?? (s.game === null && rule === "host" ? 0 : s.game === null && rule === "guest" ? 1 : null);
    s.game = {
      seed: rnd[0]! & 0x7fffffff,
      first: chosen ?? ((rnd[1]! & 1) as 0 | 1),
      number: (s.game?.number ?? 0) + 1,
      coin: chosen === null,
    };
    s.status = "playing";
    s.result = null;
    s.stats = null;
    s.startedAt = Date.now();
    s.rematch = [false, false];
    for (const x of s.seats) if (x) x.ready = false;
    await this.env.store.clearMoves();
    this.moveCount = 0;
    await this.save(s);
    this.broadcast(this.startMessage(s));
    this.broadcastParty(s);
  }

  private savedStatsTurn = -1;

  /** Tour et LP (par place) vus par un navigateur ; faux si le message est invalide. */
  private setStats(s: RoomState, turn: unknown, lp: unknown): boolean {
    const n = (v: unknown, max: number) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;
    if (!n(turn, 10_000) || !Array.isArray(lp) || lp.length !== 2 || !lp.every((v) => n(v, 10_000_000))) return false;
    s.stats = { turn: turn as number, lp: [lp[0] as number, lp[1] as number] };
    return true;
  }

  private async end(s: RoomState, winner: 0 | 1 | null, reason: EndReason) {
    s.status = "ended";
    s.result = { winner, reason };
    s.rematch = [false, false];
    await this.save(s);
    this.broadcast({ type: "end", winner, reason });
    this.broadcastParty(s);
    await this.record(s, winner, reason).catch((err) => console.error(`[partie ${this.code}] historique :`, err));
  }

  /** Historique : la partie est ajoutée à celui de chaque joueur qui a un compte, avec de quoi la revoir. */
  private async record(s: RoomState, winner: 0 | 1 | null, reason: EndReason) {
    const g = s.game, guest = s.seats[1];
    if (!g || !guest || !s.seats[0].deck || !guest.deck || (s.seats[0].userId === null && guest.userId === null)) return;
    const moves = await this.env.store.moves();
    const db = await this.env.db();
    for (const seat of [0, 1] as const) {
      const me = s.seats[seat]!, opp = s.seats[1 - seat]!;
      if (me.userId === null) continue;
      const deck = (d: WireDeck) => ({ name: d.name, main: d.main, extra: d.extra });
      await insertMatch(db, {
        userId: me.userId, kind: "online", opponent: opp.name, opponentUser: opp.userId,
        result: winner === null ? "draw" : winner === seat ? "win" : "loss", reason: reason as MatchReason,
        myDeck: me.deck!.name, oppDeck: opp.deck!.name, format: s.settings.format, wentFirst: g.first === seat,
        turns: s.stats?.turn ?? null, myLp: s.stats?.lp[seat] ?? null, oppLp: s.stats?.lp[1 - seat] ?? null,
        duration: s.startedAt ? Math.round((Date.now() - s.startedAt) / 1000) : null, timer: s.settings.timer,
        replay: {
          v: 1, seed: g.seed, goFirst: g.first === seat, format: s.settings.format,
          myDeck: deck(me.deck!), oppDeck: deck(opp.deck!), oppName: opp.name, moves,
        },
      });
    }
  }
}

function trySend(c: PartyConn, text: string) {
  try { c.send(text); } catch { /* connexion déjà fermée */ }
}
function send(c: PartyConn, msg: unknown) {
  trySend(c, JSON.stringify(msg));
}

const codes = (x: unknown, max: number): x is number[] =>
  Array.isArray(x) && x.length <= max && x.every((c) => Number.isInteger(c) && c > 0 && c < 2 ** 32);

export function cleanWireDeck(v: unknown): WireDeck | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  if (typeof d.name !== "string" || !codes(d.main, 60) || !codes(d.extra, 15) || d.main.length === 0) return null;
  const deck: WireDeck = { name: d.name.slice(0, 80), main: d.main, extra: d.extra };
  if (typeof d.format === "string" && /^[a-z]{1,20}$/.test(d.format)) deck.format = d.format;
  return deck;
}

export function cleanSettings(v: unknown): PartySettings | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  const format = typeof d.format === "string" && /^[a-z]{1,20}$/.test(d.format) ? d.format : "libre";
  const timer = typeof d.timer === "number" && TIMERS.includes(d.timer) ? d.timer : 0;
  const first: FirstRule = d.first === "host" || d.first === "guest" ? d.first : "random";
  const spectators: SpectatorRule = d.spectators === "friends" || d.spectators === "none" ? d.spectators : "all";
  return { format, timer, first, public: d.public === true, spectators };
}
