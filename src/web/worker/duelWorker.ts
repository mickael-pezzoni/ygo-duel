/**
 * Web Worker : moteur ocgcore + IA. L'interface lui envoie les réponses de
 * l'humain ; il renvoie l'état du plateau vu par l'humain, le journal (masqué)
 * et la prochaine demande à traiter.
 */
import * as ocg from "@n1xx1/ocgcore-wasm";
import { OcgLocation, OcgMessageType } from "@n1xx1/ocgcore-wasm";
import sqlWasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { CardDatabase } from "../../data/CardDatabase.ts";
import { ScriptStore } from "../../data/ScriptStore.ts";
import type { DuelMessage, DuelResponse } from "../../engine/DuelEngine.ts";
import { OcgcoreEngine, type CreateCore } from "../../engine/OcgcoreEngine.ts";
import { DuelSession } from "../../game/DuelSession.ts";
import type { DuelView, VisibleCard } from "../../game/DuelView.ts";
import { redactFor } from "../../game/redact.ts";
import { WebLog } from "./webLog.ts";
import { archetypeFrench, effectToFrench } from "../effectText.ts";
import { FxTranslator } from "./fxEvents.ts";
import { createPlayer } from "../../players/createPlayer.ts";
import { CardKnowledge } from "../../players/heuristic/CardKnowledge.ts";
import type { Player, SelectRequest } from "../../players/Player.ts";
import { RandomPlayer } from "../../players/RandomPlayer.ts";
import { createRng } from "../../players/rng.ts";
import type { BoardState, CardMeta, FxEvent, CatalogCard, DeckChoice, DeckInfo, FromWorker, LogEntry, SeenCard, SideState, StartOptions, ToWorker } from "../protocol.ts";
import { HUMAN_REQUEST_TYPES } from "../requests.ts";
import type { RulesId } from "../formats.ts";
import { lessonById, lessonCodes, lessonDuel, type Lesson } from "../../tutorial/lessons.ts";
import { legendDuelById } from "../legends.ts";
import { TutorialPlayer } from "../../players/TutorialPlayer.ts";

const BASE = `${import.meta.env.BASE_URL}data/`;

interface Resources {
  cards: CardDatabase;
  scripts: ScriptStore;
  knowledge: CardKnowledge;
  engine: OcgcoreEngine;
  decks: DeckInfo[];
}

interface Game {
  id: number;
  options: StartOptions;
  me: 0 | 1;
  session: DuelSession;
  ai: Player;
  /** Joue à la place de l'humain les demandes que l'interface ne sait pas encore afficher. */
  autopilot: Player;
  log: LogEntry[];
  fx: FxEvent[];
  fxt: FxTranslator;
  sentCards: Set<number>;
  journal: WebLog;
  /**
   * Reprise : réponses de l'humain à rejouer telles quelles. Le moteur et l'IA ne dépendent que de la
   * graine du duel, donc les mêmes réponses redonnent exactement la même partie.
   */
  replay: DuelResponse[];
  /** Vrai jusqu'à la première demande après la reprise : pas de pause de l'IA ni d'animations. */
  resuming: boolean;
  /** Partie en ligne : l'adversaire est un autre joueur (voir StartOptions.online). */
  online: boolean;
  /** Nombre de coups joués (toutes réponses données au moteur, des deux joueurs). */
  moves: number;
  /** Coups de l'adversaire arrivés en avance, par numéro. */
  incoming: Map<number, DuelResponse>;
  /** Toutes les réponses données au moteur, dans l'ordre (des deux joueurs) : de quoi revoir le duel (replay). */
  record: DuelResponse[];
  /** Replay : cartes cachées de l'adversaire montrées (main, cartes posées face verso, Extra Deck). */
  reveal: boolean;
  /** Spectateur : tous les coups viennent de la salle. */
  watch: boolean;
  /** Celui pour qui on masque : le joueur, ou personne (2) pour un spectateur, qui ne voit aucune carte cachée. */
  viewer: number;
}

/** Fin de la reprise : on arrive sur la position sauvegardée sans rejouer les animations déjà vues. */
function endResume(g: Game) {
  if (!g.resuming) return;
  g.resuming = false;
  // Les animations déjà vues sont sautées, mais une chaîne encore ouverte doit rester affichée.
  const links: Extract<FxEvent, { kind: "chainRestore" }>["links"] = [];
  for (const e of g.fx) {
    if (e.kind === "activate") links.push({ chain: e.chain, code: e.code, player: e.player, at: e.at, negated: false });
    else if (e.kind === "solving") { const i = links.findIndex((l) => l.chain === e.chain); if (i >= 0) links.splice(i, 1); }
    else if (e.kind === "negated") { const l = links.find((x) => x.chain === e.chain); if (l) l.negated = true; }
    else if (e.kind === "chainEnd" || e.kind === "turn") links.length = 0;
  }
  g.fx = links.length ? [{ kind: "chainRestore", links }] : [];
}

let resources: Resources | null = null;
let game: Game | null = null;
let gameCounter = 0;

const post = (msg: FromWorker) => postMessage(msg);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function load(): Promise<Resources> {
  const t0 = performance.now();
  const fetchOk = async (name: string) => {
    const res = await fetch(BASE + name);
    if (!res.ok) throw new Error(`${name} introuvable (${res.status}) : lancer \`npm run build-web-data\``);
    return res;
  };
  const createCore = (ocg as unknown as { default: CreateCore }).default;
  const [cdb, scriptMap, decks, engine] = await Promise.all([
    fetchOk("cards.cdb").then((r) => r.arrayBuffer()),
    fetchOk("scripts.json").then((r) => r.json() as Promise<Record<string, string>>),
    fetchOk("decks.json").then((r) => r.json() as Promise<DeckInfo[]>),
    OcgcoreEngine.init(createCore),
  ]);
  const cards = await CardDatabase.fromBuffers([new Uint8Array(cdb)], { locateFile: () => sqlWasmUrl });
  // Textes français officiels : facultatifs (sinon les textes anglais de la base).
  const fr = await fetch(BASE + "cards-fr.json").then((r) => (r.ok ? r.json() as Promise<Record<string, [string, string]>> : null)).catch(() => null);
  if (fr) cards.applyTranslations(fr);
  const scripts = new ScriptStore();
  for (const [name, source] of Object.entries(scriptMap)) scripts.add(name, source);
  const knowledge = new CardKnowledge(cards, scripts.scriptReader, () => [...cards.all()].map((c) => c.data));
  post({ type: "ready", decks, loadMs: Math.round(performance.now() - t0) });
  return { cards, scripts, knowledge, engine, decks };
}

const ready = load().then((r) => (resources = r)).catch((err: Error) => {
  post({ type: "error", message: `Chargement impossible : ${err.message}` });
  throw err;
});

/**
 * Messages traités un par un, dans l'ordre : un coup de l'adversaire qui arrive pendant le lancement du duel
 * (téléchargement des scripts) attend que le duel soit prêt.
 */
let inbox: Promise<void> = Promise.resolve();
self.onmessage = (event: MessageEvent<ToWorker>) => {
  inbox = inbox.then(() => handle(event.data));
};

async function handle(msg: ToWorker) {
  try {
    await ready;
    if (msg.type === "start") await prepareAndStart(msg.options, msg.replay ?? []);
    else if (msg.type === "replayLoad") await loadReplay(msg.options, msg.moves);
    else if (msg.type === "replaySeek") seekReplay(msg.pos, msg.animate);
    else if (msg.type === "replayReveal") revealReplay(msg.on);
    else if (msg.type === "setDelay") { if (game) game.options.aiDelay = msg.aiDelay; }
    else if (msg.type === "timeout") timeoutGame();
    else if (msg.type === "catalog") post({ type: "catalog", cards: catalog() });
    else if (msg.type === "cardInfo") post({ type: "cards", cards: msg.codes.map(cardMeta).filter((c): c is CardMeta => c !== null) });
    else if (msg.type === "respond") {
      if (!game?.session.request) return;
      play(game, msg.response, true);
      void run(game);
    }
    else if (msg.type === "remoteMove") {
      const g = game;
      if (!g?.online || msg.index < g.moves) return;
      g.incoming.set(msg.index, msg.response);
      // Le duel attendait justement ce coup : on repart.
      const req = g.session.request;
      if (req && (g.watch || req.player !== g.me) && msg.index === g.moves) void run(g);
    }
  } catch (err) {
    post({ type: "error", message: (err as Error).message });
  }
}

/** Vérifie les decks et récupère les scripts manquants avant de lancer le duel. */
async function prepareAndStart(options: StartOptions, replay: DuelResponse[]) {
  const res = resources!;
  if (options.tutorial) {
    const lesson = lessonById(options.tutorial);
    if (!lesson?.setup) { post({ type: "startError", message: `Leçon inconnue : ${options.tutorial}` }); return; }
    await ensureScripts(lessonCodes(lesson));
    start(options, replay);
    return;
  }
  if (options.legendDuel) {
    const duel = legendDuelById(options.legendDuel);
    if (!duel) { post({ type: "startError", message: `Duel inconnu : ${options.legendDuel}` }); return; }
    await ensureScripts(lessonCodes({ setup: duel.setup } as Lesson));
    start(options, replay);
    return;
  }
  const problems: string[] = [];
  for (const deck of [options.myDeck, options.oppDeck]) {
    const unknown = [...new Set([...deck.main, ...deck.extra])].filter((code) => !res.cards.get(code));
    if (unknown.length) problems.push(`« ${deck.name} » : cartes inconnues ${unknown.slice(0, 8).join(", ")}${unknown.length > 8 ? "…" : ""}`);
    if (deck.main.length === 0) problems.push(`« ${deck.name} » : Main Deck vide`);
  }
  if (problems.length) {
    post({ type: "startError", message: problems.join(" ; ") });
    return;
  }
  await ensureScripts([...options.myDeck.main, ...options.myDeck.extra, ...options.oppDeck.main, ...options.oppDeck.extra]);
  start(options, replay);
}

/**
 * Télécharge les scripts de cartes absents de scripts.json (decks importés),
 * ainsi que ceux qu'ils chargent eux-mêmes (Duel.LoadCardScript("c….lua")).
 */
async function ensureScripts(codes: number[]) {
  const res = resources!;
  const queue = new Set<number>();
  const want = (code: number) => {
    if (!code || res.scripts.has(`c${code}.lua`) || missingScripts.has(code)) return;
    queue.add(code);
    const alias = res.cards.get(code)?.data.alias;
    if (alias) want(alias);
  };
  codes.forEach(want);
  while (queue.size) {
    const batch = [...queue];
    queue.clear();
    await Promise.all(batch.map(async (code) => {
      const source = await fetchScript(`c${code}.lua`);
      if (source === null) { missingScripts.add(code); return; }
      res.scripts.add(`c${code}.lua`, source);
      for (const m of source.matchAll(/c(\d+)\.lua/g)) want(Number(m[1]));
      for (const m of source.matchAll(/LoadCardScriptAlias\((\d+)\)/g)) want(Number(m[1]));
    }));
  }
}

/** Codes sans script (monstres normaux…) : inutile de les redemander. */
const missingScripts = new Set<number>();

async function fetchScript(name: string): Promise<string | null> {
  for (const dir of ["official", "pre-release"]) {
    try {
      const r = await fetch(`${BASE}scripts/${dir}/${name}`);
      if (!r.ok) continue;
      const text = await r.text();
      // Le serveur de dev renvoie index.html pour un fichier absent.
      if (text.trimStart().startsWith("<")) continue;
      return text;
    } catch {
      // réseau : on essaie le dossier suivant
    }
  }
  return null;
}

/** Règles du moteur selon le format. */
const RULE_FLAGS: Record<RulesId, bigint> = {
  MR5: ocg.OcgDuelMode.MODE_MR5,
  MR1: ocg.OcgDuelMode.MODE_MR1,
  GOAT: ocg.OcgDuelMode.MODE_GOAT,
};

function start(options: StartOptions, replay: DuelResponse[]) {
  game?.session.close();
  const g = createGame(options, replay);
  game = g;
  void run(g);
}

/** Duel prêt à jouer (le moteur n'a encore rien fait). */
function createGame(options: StartOptions, replay: DuelResponse[]): Game {
  const res = resources!;
  const deckOf = (deck: { main: number[]; extra: number[] }) => ({ main: deck.main, extra: deck.extra, side: [] });
  // Le joueur 0 du moteur commence toujours.
  const tutorial = options.tutorial ? lessonById(options.tutorial) : undefined;
  // Duel culte (Légendes) : situation préparée comme une leçon, decks restants mélangés selon la graine.
  const legend = options.legendDuel ? legendDuelById(options.legendDuel) : undefined;
  const lesson: Lesson | undefined = tutorial ?? (legend && { setup: shuffledSetup(legend.setup, options.seed) } as Lesson);
  const me: 0 | 1 = (lesson?.setup ? lesson.setup.goFirst : options.goFirst) ? 0 : 1;
  // Leçon du tutoriel : situation préparée (decks dans l'ordre, cartes déjà en main et sur le terrain).
  const prepared = lesson?.setup ? lessonDuel(lesson, me) : null;
  const decks = prepared
    ? [deckOf(prepared.decks[0]), deckOf(prepared.decks[1])] as const
    : me === 0
      ? [deckOf(options.myDeck), deckOf(options.oppDeck)] as const
      : [deckOf(options.oppDeck), deckOf(options.myDeck)] as const;
  const lessonLp = lesson?.setup?.lp;
  const startingLP: [number, number] | undefined = lessonLp && (me === 0 ? [lessonLp[0], lessonLp[1]] : [lessonLp[1], lessonLp[0]]);

  const rng = createRng(options.seed);
  const u64 = () => (BigInt(Math.floor(rng() * 2 ** 32)) << 32n) | BigInt(Math.floor(rng() * 2 ** 32)) | 1n;
  const watch = !!options.online?.watch;
  const viewer = watch ? 2 : me;
  const g: Game = {
    id: ++gameCounter,
    options,
    me,
    ai: tutorial?.setup
      ? new TutorialPlayer(tutorial.setup.opponent ?? {}, createPlayer("heuristic", options.seed ^ 0x2222, res.knowledge))
      : createPlayer(options.ai, options.seed ^ 0x2222, res.knowledge, res.engine, { evaluator: options.aiEvaluator ?? "learned" }),
    autopilot: new RandomPlayer({ name: "auto", rng: createRng(options.seed ^ 0x3333), catalog: () => res.knowledge.catalog() }),
    log: [],
    fx: [],
    fxt: new FxTranslator(viewer, startingLP),
    sentCards: new Set(),
    replay: [...replay],
    resuming: replay.length > 0,
    online: !!options.online,
    moves: 0,
    incoming: new Map(),
    record: [],
    reveal: false,
    watch,
    viewer,
    journal: new WebLog(me, (code) => res.cards.name(code), options.online?.oppName, watch ? options.online?.meName ?? "?" : undefined),
    session: null as unknown as DuelSession,
  };
  g.session = new DuelSession(res.engine, {
    seed: [u64(), u64(), u64(), u64()],
    flags: RULE_FLAGS[options.rules ?? "MR5"],
    decks: [decks[0], decks[1]],
    ...(prepared ? { placements: prepared.placements, shuffleDecks: false, startingHand: 0, startingLP } : {}),
    cardReader: res.cards.cardReader,
    scriptReader: res.scripts.scriptReader,
    onLog: (type, text) => console.warn(`[ocgcore ${type}] ${text}`),
  }, {
    onMessage: (m, view) => onMessage(g, m, view),
  });
  return g;
}

/** Situation d'un duel culte avec les decks mélangés (toujours de la même façon pour une graine : replays, reprise). */
function shuffledSetup<S extends { me: { deck: number[] }; opp: { deck: number[] } }>(setup: S, seed: number): S {
  const rng = createRng(seed ^ 0x5eed);
  const shuffle = (deck: number[]) => {
    const d = [...deck];
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
    return d;
  };
  return { ...setup, me: { ...setup.me, deck: shuffle(setup.me.deck) }, opp: { ...setup.opp, deck: shuffle(setup.opp.deck) } };
}

/** Réponse donnée au moteur, gardée pour le replay. */
function respond(g: Game, response: DuelResponse) {
  g.record.push(response);
  g.session.respond(response);
}

function onMessage(g: Game, raw: DuelMessage, view: DuelView) {
  g.ai.observe?.(raw, view);
  const msg = redactFor(g.viewer, raw);
  g.fx.push(...g.fxt.translate(msg));
  const entry = g.journal.entry(msg, view.turn);
  if (entry) g.log.push(entry);
}

/**
 * Réponse donnée au moteur. En ligne, chaque coup est compté, et ceux du joueur sont transmis à l'adversaire
 * (sauf pendant la reprise : ils viennent justement du serveur).
 */
function play(g: Game, response: DuelResponse, mine: boolean) {
  respond(g, response);
  const index = g.moves++;
  if (g.online && mine && !g.resuming) post({ type: "move", index, response });
}

/** Contre l'IA : temps écoulé, l'humain perd. Le duel s'arrête là (le replay s'arrête au dernier coup joué). */
function timeoutGame() {
  const g = game;
  if (!g || g.online || !g.session.request) return;
  game = null;
  endResume(g);
  const f = flush(g);
  const lp: [number, number] = [f.board.players[0].lp, f.board.players[1].lp];
  post({ type: "end", ...f, result: { winner: (1 - g.me) as 0 | 1, reason: null, turnLimitReached: false, turns: f.board.turn, lp, decisions: 0, retries: 0 }, moves: g.record });
  g.session.close();
}

/** Fait avancer le duel : l'IA joue (avec une pause par action), puis on rend la main à l'humain. */
async function run(g: Game) {
  while (game === g) {
    const step = g.session.advance();
    if (step.kind === "end") {
      endResume(g);
      post({ type: "end", ...flush(g), result: step.result, moves: g.record });
      g.session.close();
      return;
    }
    const req = step.request;
    if (g.online) {
      // Reprise : tous les coups déjà joués, des deux joueurs, dans l'ordre.
      const replayed = g.replay.shift();
      if (replayed) { play(g, replayed, false); continue; }
      if (g.watch || req.player !== g.me) {
        const move = g.incoming.get(g.moves);
        if (move) { g.incoming.delete(g.moves); play(g, move, false); continue; }
        endResume(g);
        post({ type: "update", ...flush(g), request: null, hint: null, retry: false, waiting: true });
        return;
      }
      // Choix automatiques du joueur (aucune réponse possible, demande pas encore gérée) : transmis aussi.
      if (isAutoPass(req)) { play(g, { type: ocg.OcgResponseType.SELECT_CHAIN, index: null }, true); continue; }
      if (!HUMAN_REQUEST_TYPES.has(req.type)) {
        play(g, g.autopilot.respond(req, g.session.view), true);
        g.log.push({ kind: "info", text: "(choix automatique : demande pas encore gérée par l'interface)" });
        continue;
      }
      endResume(g);
      const choices = req.type === OcgMessageType.ANNOUNCE_CARD ? announceChoices(req.opcodes) : undefined;
      post({ type: "update", ...flush(g), request: req, hint: g.session.view.lastSelectHint(g.me), retry: step.retry, choices });
      return;
    }
    if (req.player !== g.me) {
      g.ai.observe?.(req, g.session.view);
      respond(g, g.ai.respond(req, g.session.view));
      // Pause seulement si l'action de l'IA a produit quelque chose de visible.
      if (!g.resuming && (g.log.length || g.fx.length) && g.options.aiDelay > 0 && !isSilent(req)) {
        post({ type: "update", ...flush(g), request: null, hint: null, retry: false });
        await sleep(g.options.aiDelay);
      }
      continue;
    }
    if (isAutoPass(req)) {
      respond(g, { type: ocg.OcgResponseType.SELECT_CHAIN, index: null });
      continue;
    }
    if (!HUMAN_REQUEST_TYPES.has(req.type)) {
      respond(g, g.autopilot.respond(req, g.session.view));
      g.log.push({ kind: "info", text: "(choix automatique : demande pas encore gérée par l'interface)" });
      continue;
    }
    const replayed = g.replay.shift();
    if (replayed) { respond(g, replayed); continue; }
    endResume(g);
    const choices = req.type === OcgMessageType.ANNOUNCE_CARD ? announceChoices(req.opcodes) : undefined;
    post({ type: "update", ...flush(g), request: req, hint: g.session.view.lastSelectHint(g.me), retry: step.retry, choices });
    return;
  }
}

// --- Replay : le duel est rejoué avec les réponses enregistrées, étape par étape ---

/**
 * Une étape = tout ce qui se passe de visible entre deux décisions (une invocation, une attaque, une chaîne…).
 * Les réponses sans effet visible (passer son tour de chaîne…) sont enchaînées dans la même étape.
 */
interface ReplayGame { g: Game; moves: DuelResponse[]; cursor: number; pos: number }
let replay: { options: StartOptions; moves: DuelResponse[]; reveal: boolean; steps: number; game: ReplayGame | null } | null = null;

type StepEnd = "step" | "end" | "out" | "desync";

function replayStep(r: ReplayGame): StepEnd {
  const g = r.g;
  while (true) {
    const step = g.session.advance();
    if (step.kind === "end") return "end";
    // Une réponse refusée (RETRY) a aussi été refusée pendant la partie : la suivante est la bonne. Si le moteur ou
    // les scripts des cartes ont changé depuis, les refus s'enchaînent et la session abandonne (exception : « desync »).
    if (g.log.length || g.fx.length) return "step";
    const move = r.moves[r.cursor++];
    // Plus de réponses : la partie s'est arrêtée là (abandon, temps écoulé, déconnexion).
    if (!move) return "out";
    g.session.respond(move);
  }
}

function newReplayGame(): ReplayGame {
  const rp = replay!;
  try { rp.game?.g.session.close(); } catch { /* moteur déjà libéré (replay décalé) */ }
  const g = createGame(rp.options, []);
  g.reveal = rp.reveal;
  rp.game = { g, moves: rp.moves, cursor: 0, pos: -1 };
  return rp.game;
}

async function loadReplay(options: StartOptions, moves: DuelResponse[]) {
  await ensureScripts([...options.myDeck.main, ...options.myDeck.extra, ...options.oppDeck.main, ...options.oppDeck.extra]);
  try { replay?.game?.g.session.close(); } catch { /* déjà libéré */ }
  replay = { options, moves, reveal: true, steps: 0, game: null };
  // Premier passage, sans rien afficher : la liste des étapes (tour, journal) pour la frise et le journal complet.
  const r = newReplayGame();
  const steps: { turn: number; log: number }[] = [];
  const log: LogEntry[] = [];
  let error: string | null = null;
  for (let guard = 0; guard < 100_000; guard++) {
    let end: StepEnd;
    try { end = replayStep(r); } catch { end = "desync"; }
    // Plus de réponses alors que le duel continue : partie arrêtée (abandon…) ou réponses décalées après une mise à jour.
    log.push(...r.g.log);
    r.g.log = [];
    r.g.fx = [];
    // Étape décalée : le moteur est déjà libéré, la lecture s'arrête à l'étape d'avant (sans ses lignes de journal).
    if (end === "desync") {
      log.length = steps.at(-1)?.log ?? 0;
      error = "Ce replay ne peut plus être lu jusqu'au bout : le jeu a été mis à jour depuis la partie.";
    } else steps.push({ turn: r.g.session.view.turn, log: log.length });
    if (end !== "step") break;
  }
  replay.steps = steps.length;
  // Ce premier passage est allé au bout : la lecture repart d'un duel neuf.
  try { r.g.session.close(); } catch { /* déjà libéré */ }
  replay.game = null;
  post({ type: "replayInfo", steps, log, error });
  seekReplay(0, false);
}

/** Va à l'étape pos : en avançant d'une étape (avec ses animations) ou en rejouant le duel depuis le début, sans rien montrer. */
function seekReplay(pos: number, animate: boolean) {
  const rp = replay;
  if (!rp || rp.steps === 0) return;
  pos = Math.max(0, Math.min(rp.steps - 1, pos));
  let r = rp.game;
  try {
    if (r && animate && r.pos === pos - 1) {
      replayStep(r);
      r.pos = pos;
    } else {
      if (!r || pos <= r.pos) r = newReplayGame();
      while (r.pos < pos) {
        if (replayStep(r) !== "step" && r.pos + 1 < pos) break;
        r.pos++;
        r.g.log = [];
        r.g.fx = [];
      }
      r.pos = pos;
      endResume(r.g);
    }
  } catch (err) {
    // Moteur libéré : on garde le dernier plateau affiché, le prochain déplacement repart d'un duel neuf.
    console.warn("replay interrompu", err);
    rp.game = null;
    return;
  }
  post({ type: "update", ...flush(r!.g), log: [], request: null, hint: null, retry: false, replayPos: pos });
}

function revealReplay(on: boolean) {
  if (!replay) return;
  replay.reveal = on;
  const r = replay.game;
  if (!r) return;
  r.g.reveal = on;
  r.g.fx = [];
  post({ type: "update", ...flush(r.g), log: [], request: null, hint: null, retry: false, replayPos: r.pos });
}

/** Fenêtre de chaîne sans aucune carte activable : on passe sans demander. */
function isAutoPass(req: SelectRequest): boolean {
  return req.type === OcgMessageType.SELECT_CHAIN && req.selects.length === 0 && !req.forced;
}

function isSilent(req: SelectRequest): boolean {
  return req.type === OcgMessageType.SELECT_CHAIN && req.selects.length === 0;
}

/** Journal accumulé + état du plateau + cartes nouvellement visibles. */
function flush(g: Game): { cards: CardMeta[]; board: BoardState; log: LogEntry[]; fx: FxEvent[] } {
  const board = snapshot(g);
  const log = g.log;
  g.log = [];
  const fx = g.fx;
  g.fx = [];
  const codes = new Set<number>();
  for (const side of board.players) {
    for (const zone of [side.hand, side.mzone, side.szone, side.grave, side.banished, side.extra]) {
      for (const c of zone) {
        if (c?.code) codes.add(c.code);
        for (const m of c?.materials ?? []) codes.add(m);
      }
    }
  }
  const req = g.session.request;
  if (req && req.player === g.me && !g.watch) collectCodes(req, codes);
  // Cartes des animations (révélées, cherchées dans le Deck…) : sans leur fiche, la copie volante resterait de dos.
  for (const e of fx) {
    if ("code" in e && e.code) codes.add(e.code);
    if ("codes" in e) for (const c of e.codes) if (c) codes.add(c);
    if (e.kind === "pileSwap" && e.graveTop) codes.add(e.graveTop);
  }
  const cards: CardMeta[] = [];
  for (const code of codes) {
    if (g.sentCards.has(code)) continue;
    g.sentCards.add(code);
    const meta = cardMeta(code);
    if (meta) cards.push(meta);
  }
  return { cards, board, log, fx };
}

/** Codes de cartes mentionnés dans une demande (et ceux des descriptions d'effets). */
function collectCodes(value: unknown, out: Set<number>) {
  if (Array.isArray(value)) { for (const v of value) collectCodes(v, out); return; }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "code" && typeof v === "number" && v) out.add(v);
      else if (k === "description" && typeof v === "bigint" && v >> 20n) out.add(Number(v >> 20n));
      else if (k === "options" && Array.isArray(v)) {
        for (const o of v) if (typeof o === "bigint" && o >> 20n) out.add(Number(o >> 20n));
      } else collectCodes(v, out);
    }
  }
}

function snapshot(g: Game): BoardState {
  const view = g.session.view;
  const side = (p: 0 | 1): SideState => {
    // Replay : on peut regarder les cartes cachées de l'adversaire (vues comme lui les voit).
    const seen = (loc: number) => view.cards(g.reveal ? p : g.viewer, p, loc);
    const toSeen = (c: VisibleCard): SeenCard => {
      const s: SeenCard = { code: c.known ? c.code : 0, position: c.position, attack: c.attack, defense: c.defense, level: c.level };
      if (c.materials.length) s.materials = c.materials;
      if (c.counters) {
        const list = Object.entries(c.counterTypes ?? {}).map(([t, n]) => ({ type: Number(t), count: n })).filter((x) => x.count > 0);
        s.counters = list.length ? list : [{ type: 0, count: c.counters }];
      }
      const links = [...(c.equipTarget ? [c.equipTarget] : []), ...(c.targets ?? [])]
        .filter((l, i, all) => all.findIndex((o) => o.controller === l.controller && o.location === l.location && o.sequence === l.sequence) === i);
      if (links.length) s.links = links;
      return s;
    };
    const bySeq = (loc: number, size: number) => {
      const out: (SeenCard | null)[] = Array.from({ length: size }, () => null);
      for (const c of seen(loc)) out[c.sequence] = toSeen(c);
      return out;
    };
    return {
      lp: view.lp(p),
      deck: seen(OcgLocation.DECK).length,
      hand: seen(OcgLocation.HAND).map(toSeen),
      mzone: bySeq(OcgLocation.MZONE, 7),
      szone: bySeq(OcgLocation.SZONE, 8),
      grave: seen(OcgLocation.GRAVE).map(toSeen),
      banished: seen(OcgLocation.REMOVED).map(toSeen),
      extra: seen(OcgLocation.EXTRA).map(toSeen),
    };
  };
  return { me: g.me, turn: view.turn, turnPlayer: view.turnPlayer, phase: view.phase, players: [side(0), side(1)] };
}

/** Cartes déclarables pour ANNOUNCE_CARD (une par nom : variantes d'illustration exclues). */
function announceChoices(opcodes: ocg.OcgOpCode[]): { code: number; name: string }[] {
  const out: { code: number; name: string }[] = [];
  for (const info of resources!.cards.all()) {
    if (!info.data.alias && ocg.cardMatchesOpcode(info.data, opcodes)) out.push({ code: info.data.code, name: info.name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Nom français d'une carte (ou d'un archétype) d'après son nom anglais, pour traduire les textes d'effets. */
let frenchNames: Map<string, string | undefined> | null = null;
function frenchName(english: string): string | undefined {
  if (!frenchNames) {
    frenchNames = new Map();
    for (const info of resources!.cards.all()) if (info.name !== info.nameEn) frenchNames.set(info.nameEn, info.name);
  }
  if (!frenchNames.has(english)) {
    const pairs = function* () { for (const info of resources!.cards.all()) yield [info.nameEn, info.name] as [string, string]; };
    frenchNames.set(english, archetypeFrench(english, pairs()));
  }
  return frenchNames.get(english);
}

function cardMeta(code: number): CardMeta | null {
  const info = resources!.cards.get(code);
  if (!info) return null;
  const d = info.data;
  return {
    code, name: info.name, desc: info.desc, strings: info.strings.map((t) => effectToFrench(t, frenchName)), type: d.type ?? 0, level: d.level ?? 0,
    attribute: d.attribute ?? 0, race: Number(d.race ?? 0n), attack: d.attack ?? 0, defense: d.defense ?? 0,
  };
}

/** Types exclus du catalogue : jetons, compétences (Speed Duel), cartes Action. */
const NOT_PLAYABLE = ocg.OcgType.TOKEN | 0x8000000 | 0x10000000;

let catalogCache: CatalogCard[] | null = null;
function catalog(): CatalogCard[] {
  if (!catalogCache) {
    catalogCache = [];
    for (const info of resources!.cards.all()) {
      const d = info.data;
      // Les variantes d'illustration (alias, même nom) sont la même carte : on garde l'originale.
      // Un alias d'un autre nom est une vraie carte « dont le nom est toujours traité comme… » (A Legendary Ocean → Umi).
      if ((d.alias && resources!.cards.get(d.alias)?.nameEn === info.nameEn) || ((d.type ?? 0) & NOT_PLAYABLE)) continue;
      catalogCache.push({
        code: d.code, name: info.name, nameEn: info.nameEn, type: d.type ?? 0, level: d.level ?? 0, attribute: d.attribute ?? 0,
        race: Number(d.race ?? 0n), attack: d.attack ?? 0, defense: d.defense ?? 0,
      });
    }
    // Variante d'illustration d'une telle carte (Odd-Eyes Arcray Dragon ×2) : une seule fois, le plus petit numéro.
    const byName = new Map<string, CatalogCard>();
    for (const c of catalogCache) { const o = byName.get(c.nameEn); if (!o || c.code < o.code) byName.set(c.nameEn, c); }
    catalogCache = [...byName.values()];
    catalogCache.sort((a, b) => a.name.localeCompare(b.name));
  }
  return catalogCache;
}
