/**
 * Banc d'essai : N duels sans affichage entre deux types de joueurs, chacun
 * jouant à tour de rôle en premier (J1, deck 1) et en second (J2, deck 2).
 *
 *   npm run bench -- [--games=100] [--a=heuristic] [--b=random] [--seed=1] [--max-turns=50]
 *                    [--deck1=decks/…ydk] [--deck2=…] [--log-errors]
 */
import { parseArgs } from "node:util";
import { runDuel, type DuelResult } from "./game/runDuel.ts";
import { createPlayer, isPlayerKind, PLAYER_KINDS, type PlayerKind } from "./players/createPlayer.ts";
import { DEFAULT_DECKS, duelConfig, loadResources } from "./cli/setup.ts";

const { values: args } = parseArgs({
  options: {
    games: { type: "string", default: "100" },
    a: { type: "string", default: "heuristic" },
    b: { type: "string", default: "random" },
    seed: { type: "string", default: "1" },
    "max-turns": { type: "string", default: "50" },
    deck1: { type: "string", default: DEFAULT_DECKS[0] },
    deck2: { type: "string", default: DEFAULT_DECKS[1] },
    /** Affiche les erreurs Lua / moteur (graine incluse). */
    "log-errors": { type: "boolean", default: false },
  },
});
for (const kind of [args.a, args.b]) {
  if (!isPlayerKind(kind)) throw new Error(`Joueur inconnu « ${kind} » (attendu : ${PLAYER_KINDS.join(", ")})`);
}
const a = args.a as PlayerKind;
const b = args.b as PlayerKind;
const games = Number(args.games);
const firstSeed = Number(args.seed);
const maxTurns = Number(args["max-turns"]);

const res = await loadResources([args.deck1, args.deck2]);
let engineErrors = 0;
console.log(`${games} duels : ${a} (A) contre ${b} (B), limite ${maxTurns} tours, graines ${firstSeed}…${firstSeed + games - 1}\n`);

type Seat = "J1" | "J2";
const stats = {
  winsA: { J1: 0, J2: 0 }, winsB: { J1: 0, J2: 0 }, games: { J1: 0, J2: 0 },
  draws: 0, turns: [] as number[], errors: 0, retries: 0, drawSeeds: [] as number[],
};
const t0 = performance.now();

for (let g = 0; g < games; g++) {
  const seed = firstSeed + g;
  // Parties paires : A joue J1 ; impaires : A joue J2.
  const aSeat: Seat = g % 2 === 0 ? "J1" : "J2";
  const kinds = aSeat === "J1" ? [a, b] : [b, a];
  const players = [createPlayer(kinds[0]!, seed ^ 0x1111, res.knowledge), createPlayer(kinds[1]!, seed ^ 0x2222, res.knowledge)] as const;
  let result: DuelResult;
  try {
    result = runDuel(res.engine, duelConfig(res, seed, (type, text) => {
      if (type !== "error") return;
      engineErrors++;
      if (args["log-errors"]) console.log(`graine ${seed} : [ocgcore ${type}] ${text}`);
    }), players, { maxTurns });
  } catch (err) {
    stats.errors++;
    console.log(`graine ${seed} : erreur — ${(err as Error).message}`);
    continue;
  }
  stats.games[aSeat]++;
  stats.turns.push(result.turns);
  stats.retries += result.retries;
  if (result.winner === null) {
    stats.draws++;
    stats.drawSeeds.push(seed);
  }
  else {
    const winnerSeat: Seat = result.winner === 0 ? "J1" : "J2";
    if (winnerSeat === aSeat) stats.winsA[aSeat]++;
    else stats.winsB[aSeat === "J1" ? "J2" : "J1"]++;
  }
  if ((g + 1) % 10 === 0) process.stdout.write(`  ${g + 1}/${games}\r`);
}
process.stdout.write(" ".repeat(20) + "\r");

const played = stats.games.J1 + stats.games.J2;
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)} %` : "—");
const winsA = stats.winsA.J1 + stats.winsA.J2;
const winsB = stats.winsB.J1 + stats.winsB.J2;
const avgTurns = stats.turns.reduce((s, t) => s + t, 0) / Math.max(1, stats.turns.length);

console.log(`Résultats sur ${played} duels (${((performance.now() - t0) / 1000).toFixed(1)} s) :`);
console.log(`  A ${a.padEnd(10)} : ${winsA} victoires (${pct(winsA, played)})  — en J1 ${stats.winsA.J1}/${stats.games.J1}, en J2 ${stats.winsA.J2}/${stats.games.J2}`);
console.log(`  B ${b.padEnd(10)} : ${winsB} victoires (${pct(winsB, played)})`);
console.log(`  sans vainqueur : ${stats.draws} (${pct(stats.draws, played)})${stats.draws ? ` — graines ${stats.drawSeeds.slice(0, 10).join(", ")}` : ""}`);
console.log(`  durée moyenne : ${avgTurns.toFixed(1)} tours`);
console.log(`  réponses refusées (RETRY) : ${stats.retries}`);
if (stats.errors) console.log(`  erreurs : ${stats.errors}`);
console.log(`  erreurs moteur/Lua : ${engineErrors}`);
