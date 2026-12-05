/**
 * Prépare les données servies au navigateur dans public/data/ (ignoré par git) :
 *   - cards.cdb       copie de la base BabelCDB
 *   - scripts.json    scripts Lua de base (racine de CardScripts) + scripts des cartes des decks
 *   - decks.json      decks de decks/*.ydk
 *   - cards-fr.json   noms et textes français { code: [nom, texte] } (si téléchargés)
 *
 * Les autres scripts (decks importés) sont servis à la demande sous /data/scripts/
 * par le serveur Vite (voir vite.config.ts).
 *
 *   npm run build-web-data     (après npm run fetch-data)
 */
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { parseYdk } from "../src/data/ydk.ts";

const ROOT = join(import.meta.dirname, "..");
const DATA = join(ROOT, "data");
const SCRIPTS = join(DATA, "CardScripts");
const OUT = join(ROOT, "public/data");
const CARD_DIRS = ["official", "pre-release"];

if (!existsSync(join(DATA, "cards.cdb")) || !existsSync(SCRIPTS)) {
  console.error("Données absentes : lancer d'abord `npm run fetch-data`.");
  process.exit(1);
}
await mkdir(OUT, { recursive: true });

// Decks
const deckFiles = (await readdir(join(ROOT, "decks"))).filter((f) => f.endsWith(".ydk")).sort();
const decks = await Promise.all(deckFiles.map(async (f) => {
  const list = parseYdk(await readFile(join(ROOT, "decks", f), "utf8"));
  const id = basename(f, ".ydk");
  return { id, name: id.charAt(0).toUpperCase() + id.slice(1), ...list };
}));

// Scripts : tous ceux de la racine (constant, utility, proc_*…) + ceux des cartes utilisées.
const scripts: Record<string, string> = {};
for (const f of (await readdir(SCRIPTS)).filter((f) => f.endsWith(".lua"))) {
  scripts[f] = await readFile(join(SCRIPTS, f), "utf8");
}
const codes = new Set(decks.flatMap((d) => [...d.main, ...d.extra, ...d.side]));
const missing: number[] = [];
for (const code of codes) {
  const name = `c${code}.lua`;
  const dir = CARD_DIRS.find((d) => existsSync(join(SCRIPTS, d, name)));
  if (dir) scripts[name] = await readFile(join(SCRIPTS, dir, name), "utf8");
  else missing.push(code);
}

await writeFile(join(OUT, "decks.json"), JSON.stringify(decks));
await writeFile(join(OUT, "scripts.json"), JSON.stringify(scripts));
await copyFile(join(DATA, "cards.cdb"), join(OUT, "cards.cdb"));

// Traductions françaises : on ne garde que nom et texte, indexés par code (illustrations comprises).
let frCount = 0;
const frRaw = join(DATA, "cards-fr.raw.json");
if (existsSync(frRaw)) {
  const raw = JSON.parse(await readFile(frRaw, "utf8")) as { data: { id: number; name: string; desc: string; card_images?: { id: number }[] }[] };
  const fr: Record<number, [string, string]> = {};
  for (const c of raw.data) {
    const entry: [string, string] = [c.name, c.desc];
    fr[c.id] = entry;
    for (const img of c.card_images ?? []) fr[img.id] ??= entry;
    frCount++;
  }
  await writeFile(join(OUT, "cards-fr.json"), JSON.stringify(fr));
} else {
  console.log("  (pas de textes français : relancer `npm run fetch-data`)");
}

const size = (s: string) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} Ko`;
console.log(`public/data : ${decks.length} decks, ${Object.keys(scripts).length} scripts (${size(JSON.stringify(scripts))}), cards.cdb, ${frCount} cartes en français`);
if (missing.length) console.log(`  sans script (monstres normaux) : ${missing.join(", ")}`);
