/**
 * Un duel commenté en console.
 *
 *   npm run duel -- [--seed=123] [--p1=heuristic|random] [--p2=heuristic|random]
 *                   [--max-turns=50] [--verbose] [--deck1=…] [--deck2=…]
 */
import { OcgMessageType } from "@n1xx1/ocgcore-wasm";
import { parseArgs } from "node:util";
import { runDuel } from "./game/runDuel.ts";
import { createPlayer, isPlayerKind, PLAYER_KINDS, type PlayerKind } from "./players/createPlayer.ts";
import { BoardTracker, MessageFormatter, P } from "./log/formatMessage.ts";
import { DEFAULT_DECKS, duelConfig, loadResources } from "./cli/setup.ts";

// Permet `npm run duel | head` sans trace d'erreur quand le lecteur ferme le pipe.
process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(0);
  throw err;
});

const { values: args } = parseArgs({
  options: {
    seed: { type: "string" },
    p1: { type: "string", default: "heuristic" },
    p2: { type: "string", default: "random" },
    "max-turns": { type: "string", default: "50" },
    deck1: { type: "string", default: DEFAULT_DECKS[0] },
    deck2: { type: "string", default: DEFAULT_DECKS[1] },
    verbose: { type: "boolean", default: false },
  },
});
const kinds = [args.p1, args.p2].map((kind) => {
  if (!isPlayerKind(kind)) throw new Error(`Joueur inconnu « ${kind} » (attendu : ${PLAYER_KINDS.join(", ")})`);
  return kind;
}) as [PlayerKind, PlayerKind];

const seed = args.seed !== undefined ? Number(args.seed) : Math.floor(Math.random() * 2 ** 31);
const res = await loadResources([args.deck1, args.deck2]);
console.log(`Données : ${res.cards.size} cartes, ${res.scripts.size} scripts Lua ; moteur ocgcore ${res.engine.version.join(".")} (${res.loadMs} ms)`);
console.log(`Graine : ${seed}  (rejouer avec --seed=${seed})`);

const players = [
  createPlayer(kinds[0], seed ^ 0x1111, res.knowledge, res.engine),
  createPlayer(kinds[1], seed ^ 0x2222, res.knowledge, res.engine),
] as const;
console.log(`J1 : ${players[0].name}   J2 : ${players[1].name}`);

const board = new BoardTracker();
const fmt = new MessageFormatter((code) => res.cards.name(code), board);
const onLog = (type: string, text: string) => console.log(`   [ocgcore ${type}] ${text}`);

const result = runDuel(res.engine, duelConfig(res, seed, onLog), players, {
  maxTurns: Number(args["max-turns"]),
  hooks: {
    onMessage(msg, view) {
      board.observe(msg);
      if (msg.type === OcgMessageType.NEW_TURN) {
        console.log(`\n═══ Tour ${view.turn} — ${P(msg.player)} ═══  (LP J1 ${view.lp(0)} / J2 ${view.lp(1)})`);
      }
      const line = fmt.format(msg, args.verbose);
      if (line !== null) console.log(line);
    },
    onDecision(request, response) {
      // Les fenêtres de chaîne sans aucune option sont des passes automatiques : affichées seulement en verbose.
      const trivial = request.type === OcgMessageType.SELECT_CHAIN && request.selects.length === 0;
      if (args.verbose || !trivial) {
        console.log(`  ${fmt.describeRequest(request)}\n    → ${fmt.describeResponse(request, response)}`);
      }
    },
  },
});

console.log("\n════════════════════════════════════════");
if (result.winner !== null) {
  console.log(`Victoire de ${P(result.winner)} (${players[result.winner].name}) au tour ${result.turns}.`);
} else if (result.turnLimitReached) {
  console.log(`Duel arrêté après ${result.turns} tours sans vainqueur.`);
} else {
  console.log("Le moteur a terminé le duel sans vainqueur (match nul).");
}
console.log(`LP finaux : J1 ${result.lp[0]} / J2 ${result.lp[1]}`);
