/**
 * Phase 0 : duel complet entre deux joueurs aléatoires, sans interface.
 *
 *   npm run duel -- [--seed=123] [--max-turns=50] [--verbose]
 *                   [--deck1=decks/dragons.ydk] [--deck2=decks/elfes.ydk]
 */
import { OcgMessageType } from "@n1xx1/ocgcore-wasm";
import { parseArgs } from "node:util";
import { join } from "node:path";
import type { DuelEngine, DuelMessage } from "./engine/DuelEngine.ts";
import { OcgcoreEngine } from "./engine/OcgcoreEngine.ts";
import { loadCardDatabase, loadDeck, loadScripts } from "./data/loadFromDisk.ts";
import { isSelectRequest, type Player, type SelectRequest } from "./players/Player.ts";
import { RandomPlayer } from "./players/RandomPlayer.ts";
import { createRng } from "./players/rng.ts";
import { BoardTracker, MessageFormatter, P } from "./log/formatMessage.ts";

// Permet `npm run duel | head` sans trace d'erreur quand le lecteur ferme le pipe.
process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(0);
  throw err;
});

const ROOT = join(import.meta.dirname, "..");
const DATA = join(ROOT, "data");
const MAX_RETRIES = 20;

const { values: args } = parseArgs({
  options: {
    seed: { type: "string" },
    "max-turns": { type: "string", default: "50" },
    deck1: { type: "string", default: join(ROOT, "decks/dragons.ydk") },
    deck2: { type: "string", default: join(ROOT, "decks/elfes.ydk") },
    verbose: { type: "boolean", default: false },
  },
});

const seed = args.seed !== undefined ? Number(args.seed) : Math.floor(Math.random() * 2 ** 31);
const maxTurns = Number(args["max-turns"]);
const rng = createRng(seed);
const u64 = () => (BigInt(Math.floor(rng() * 2 ** 32)) << 32n) | BigInt(Math.floor(rng() * 2 ** 32)) | 1n;

// ── Données ──────────────────────────────────────────────────────────────────
let t0 = performance.now();
const [cards, scripts, deck1, deck2] = await Promise.all([
  loadCardDatabase(join(DATA, "cards.cdb")),
  loadScripts(join(DATA, "CardScripts")),
  loadDeck(args.deck1),
  loadDeck(args.deck2),
]);
console.log(`Données : ${cards.size} cartes, ${scripts.size} scripts Lua (${Math.round(performance.now() - t0)} ms)`);
for (const code of [...deck1.main, ...deck2.main]) {
  if (!cards.get(code)) throw new Error(`Carte ${code} absente de cards.cdb`);
}

// ── Moteur et joueurs ────────────────────────────────────────────────────────
t0 = performance.now();
const engine: DuelEngine = await OcgcoreEngine.init();
console.log(`Moteur ocgcore ${(engine as OcgcoreEngine).version.join(".")} chargé (${Math.round(performance.now() - t0)} ms)`);
console.log(`Graine : ${seed}  (rejouer avec --seed=${seed})\n`);

const catalog = () => [...cards.all()].map((c) => c.data);
const players: [Player, Player] = [
  new RandomPlayer({ name: "Aléatoire 1", rng: createRng(seed ^ 0x1111), catalog }),
  new RandomPlayer({ name: "Aléatoire 2", rng: createRng(seed ^ 0x2222), catalog }),
];

const board = new BoardTracker();
const fmt = new MessageFormatter((code) => cards.name(code), board);

engine.create({
  seed: [u64(), u64(), u64(), u64()],
  decks: [deck1, deck2],
  cardReader: cards.cardReader,
  scriptReader: scripts.scriptReader,
  onLog: (type, text) => console.log(`   [ocgcore ${type}] ${text}`),
});

// ── Boucle de duel ───────────────────────────────────────────────────────────
const lp = [8000, 8000];
let turn = 0;
let winner: { player: number; reason: number } | null = null;
let pending: SelectRequest | null = null;
let retries = 0;

function track(msg: DuelMessage): void {
  switch (msg.type) {
    case OcgMessageType.LPUPDATE: lp[msg.player] = msg.lp; break;
    case OcgMessageType.DAMAGE: case OcgMessageType.PAY_LPCOST: lp[msg.player] = Math.max(0, lp[msg.player]! - msg.amount); break;
    case OcgMessageType.RECOVER: lp[msg.player]! += msg.amount; break;
  }
}

duel: while (true) {
  const status = engine.process();

  for (const msg of engine.messages()) {
    if (msg.type === OcgMessageType.NEW_TURN) {
      turn++;
      if (turn > maxTurns) break duel;
      console.log(`\n═══ Tour ${turn} — ${P(msg.player)} ═══  (LP J1 ${lp[0]} / J2 ${lp[1]})`);
    }
    board.observe(msg);
    track(msg);
    for (const p of players) p.observe?.(msg);

    if (msg.type === OcgMessageType.WIN) winner = { player: msg.player, reason: msg.reason };
    if (msg.type === OcgMessageType.RETRY) {
      if (++retries > MAX_RETRIES) throw new Error(`Trop de réponses refusées pour ${JSON.stringify(pending, (_, v) => (typeof v === "bigint" ? `${v}` : v))}`);
    } else if (isSelectRequest(msg)) {
      pending = msg;
      retries = 0;
      continue; // affiché avec la réponse, plus bas
    }
    const line = fmt.format(msg, args.verbose);
    if (line !== null) console.log(line);
  }

  if (status === "end" || winner) break;
  if (status === "waiting") {
    if (!pending) throw new Error("Le moteur attend une réponse mais aucune demande n'a été reçue");
    const response = players[pending.player]!.respond(pending);
    // Les fenêtres de chaîne sans aucune option sont des passes automatiques : on ne les affiche qu'en verbose.
    const trivial = pending.type === OcgMessageType.SELECT_CHAIN && pending.selects.length === 0;
    if (args.verbose || !trivial) {
      console.log(`  ${fmt.describeRequest(pending)}\n    → ${fmt.describeResponse(pending, response)}`);
    }
    engine.respond(response);
  }
}

engine.destroy();

console.log("\n════════════════════════════════════════");
if (winner) {
  console.log(`Victoire de ${P(winner.player)} (${players[winner.player]!.name}) au tour ${turn}.`);
} else if (turn > maxTurns) {
  console.log(`Duel arrêté après ${maxTurns} tours sans vainqueur.`);
} else {
  console.log("Le moteur a terminé le duel sans vainqueur (match nul).");
}
console.log(`LP finaux : J1 ${lp[0]} / J2 ${lp[1]}`);
