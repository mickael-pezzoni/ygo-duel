/**
 * Génère des données d'entraînement pour une note apprise : l'IA heuristique joue contre
 * elle-même (avec un peu de hasard pour varier), sur nos decks et sur des decks tirés au hasard
 * parmi les cartes officielles. Chaque position notée est écrite avec le vainqueur final.
 *
 *   npm run selfplay -- [--games=2000] [--seed=1] [--out=data/selfplay.csv] [--random-decks=0.5] [--epsilon=0.1]
 *
 * Sortie CSV : colonnes de featureNames(), `handEval` (note actuelle faite à la main, pour comparer), puis `label` (1 = le joueur qui voit la position a
 * gagné), `game`, `kind` (« ours » = nos decks, « random » = decks tirés au hasard), `decks`.
 */
import { createWriteStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { OcgMessageType, OcgType } from "@n1xx1/ocgcore-wasm";
import type { DeckList } from "../engine/DuelEngine.ts";
import { DuelSession } from "../game/DuelSession.ts";
import { loadDeck } from "../data/loadFromDisk.ts";
import { DATA, ROOT, duelConfig, loadResources } from "../cli/setup.ts";
import { HeuristicPlayer } from "../players/heuristic/HeuristicPlayer.ts";
import { RandomPlayer } from "../players/RandomPlayer.ts";
import { createRng, type Rng, shuffle } from "../players/rng.ts";
import { CardProfiles, featureNames, positionFeatures } from "./features.ts";
import { evaluate } from "../players/simulation/evaluate.ts";
import { loadScripts } from "../data/loadFromDisk.ts";

const { values: args } = parseArgs({
  options: {
    games: { type: "string", default: "2000" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: join(DATA, "selfplay.csv") },
    "random-decks": { type: "string", default: "0.5" },
    epsilon: { type: "string", default: "0.1" },
    /** Probabilité de garder une position (on n'écrit pas toutes les décisions d'une partie). */
    sample: { type: "string", default: "0.25" },
    "max-turns": { type: "string", default: "40" },
  },
});

const deckFiles = (await readdir(join(ROOT, "decks"))).filter((f) => f.endsWith(".ydk")).sort();
const ourDecks = await Promise.all(deckFiles.map((f) => loadDeck(join(ROOT, "decks", f))));
const res = await loadResources([join(ROOT, "decks", deckFiles[0]!), join(ROOT, "decks", deckFiles[1]!)]);
const officialScripts = await loadScripts(join(DATA, "CardScripts"), ["official"]);
const profiles = new CardProfiles(res.knowledge, res.scripts.scriptReader);
const names = featureNames(profiles);

// Cartes officielles du Main Deck, utilisables dans un deck tiré au hasard.
const EXTRA_TYPES = OcgType.FUSION | OcgType.SYNCHRO | OcgType.XYZ | OcgType.LINK | OcgType.TOKEN;
const pool = { monsters: [] as number[], spellTraps: [] as number[] };
for (const info of res.cards.all()) {
  const d = info.data;
  if (d.alias !== 0 || d.code >= 100_000_000 || (d.type & EXTRA_TYPES)) continue;
  const scripted = officialScripts.has(`c${d.code}.lua`);
  if (d.type & OcgType.MONSTER) {
    if (!scripted && !(d.type & OcgType.NORMAL)) continue;
    if (d.level <= 6 && !(d.type & OcgType.RITUAL)) pool.monsters.push(d.code);
  } else if (scripted) pool.spellTraps.push(d.code);
}

function randomDeck(rng: Rng): DeckList {
  // Comme un vrai deck : surtout des monstres de niveau 4 ou moins, quelques sacrifices, 3 exemplaires max.
  const pick = (list: number[], count: number) => {
    const out: number[] = [];
    for (const code of shuffle(rng, list).slice(0, Math.ceil(count / 2))) {
      out.push(...new Array<number>(1 + Math.floor(rng() * 2)).fill(code));
      if (out.length >= count) break;
    }
    return out.slice(0, count);
  };
  const low = pool.monsters.filter((c) => (res.cards.get(c)?.data.level ?? 0) <= 4);
  const high = pool.monsters.filter((c) => (res.cards.get(c)?.data.level ?? 0) > 4);
  return { main: [...pick(low, 17), ...pick(high, 3), ...pick(pool.spellTraps, 20)], extra: [], side: [] };
}

const games = Number(args.games);
const epsilon = Number(args.epsilon);
const sample = Number(args.sample);
const randomShare = Number(args["random-decks"]);
const out = createWriteStream(args.out);
out.write([...names, "handEval", "label", "game", "kind", "decks"].join(",") + "\n");

let written = 0, decided = 0, errors = 0;
const t0 = performance.now();
for (let g = 0; g < games; g++) {
  const seed = Number(args.seed) + g;
  const rng = createRng(seed * 7919);
  const random = rng() < randomShare;
  const pickOurs = () => Math.floor(rng() * ourDecks.length);
  const [i0, i1] = [pickOurs(), pickOurs()];
  const decks: [DeckList, DeckList] = random ? [randomDeck(rng), randomDeck(rng)] : [ourDecks[i0]!, ourDecks[i1]!];
  const deckLabel = random ? "random" : `${deckFiles[i0]!.replace(".ydk", "")}|${deckFiles[i1]!.replace(".ydk", "")}`;

  const players = [0, 1].map((p) => ({
    main: new HeuristicPlayer({ name: `h${p}`, knowledge: res.knowledge, rng: createRng(seed * 31 + p) }),
    noise: new RandomPlayer({ name: `r${p}`, rng: createRng(seed * 37 + p), catalog: () => res.knowledge.catalog() }),
  }));
  const rows: { player: 0 | 1; features: number[]; handEval: number }[] = [];
  const session = new DuelSession(res.engine, { ...duelConfig(res, seed), decks }, {
    maxTurns: Number(args["max-turns"]),
    onMessage(msg, view) { for (const p of players) p.main.observe(msg, view); },
  });
  try {
    for (;;) {
      const step = session.advance();
      if (step.kind === "end") {
        const winner = step.result.winner;
        if (winner !== null) {
          for (const r of rows) out.write(`${r.features.map((x) => +x.toFixed(4)).join(",")},${Math.round(r.handEval)},${r.player === winner ? 1 : 0},${g},${random ? "random" : "ours"},${deckLabel}\n`);
          written += rows.length;
          decided++;
        }
        break;
      }
      const req = step.request;
      const me = req.player as 0 | 1;
      // Positions notées aux décisions « de fond » (Main Phase, Battle Phase), vues par celui qui joue.
      if ((req.type === OcgMessageType.SELECT_IDLECMD || req.type === OcgMessageType.SELECT_BATTLECMD) && rng() < sample) {
        rows.push({ player: me, features: positionFeatures(session.view, me, profiles, res.knowledge), handEval: evaluate(res.engine, session.view, me, null) });
      }
      const p = players[me]!;
      session.respond(!step.retry && rng() < epsilon ? p.noise.respond(req) : p.main.respond(req, session.view));
    }
  } catch {
    errors++;
  } finally {
    session.close();
  }
  if ((g + 1) % 100 === 0) process.stdout.write(`  ${g + 1}/${games} parties, ${written} positions\r`);
}
out.end();
console.log(`\n${games} parties (${decided} avec vainqueur, ${errors} erreurs), ${written} positions, `
  + `${((performance.now() - t0) / 1000).toFixed(0)} s → ${args.out}`);
