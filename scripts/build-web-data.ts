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
import initSqlJs from "sql.js";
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
// En-têtes facultatifs du fichier : « #name Nom affiché », « #format edison » (format du deck)
// et « #ignorebanlist » (format gardé mais sans banlist : Starter Decks d'origine, cartes interdites depuis).
const decks = await Promise.all(deckFiles.map(async (f) => {
  const text = await readFile(join(ROOT, "decks", f), "utf8");
  const header = (key: string) => new RegExp(`^#${key} (.+)$`, "m").exec(text)?.[1]?.trim();
  const id = basename(f, ".ydk");
  const format = header("format");
  const ignoreBanlist = /^#ignorebanlist\s*$/m.test(text);
  return {
    id, name: header("name") ?? id.charAt(0).toUpperCase() + id.slice(1),
    ...(format ? { format } : {}), ...(ignoreBanlist ? { ignoreBanlist } : {}), ...parseYdk(text),
  };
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

// Illustrations alternatives → carte d'origine (les decks publiés en ligne utilisent ces numéros) :
// variantes de la base (alias du même nom), complétées plus bas par celles connues de YGOPRODeck.
const alts: Record<number, number> = {};
{
  const SQL = await initSqlJs();
  const db = new SQL.Database(await readFile(join(DATA, "cards.cdb")));
  const rows = db.exec("SELECT d.id, d.alias FROM datas d JOIN texts t ON t.id = d.id JOIN texts o ON o.id = d.alias WHERE d.alias != 0 AND t.name = o.name");
  for (const [id, alias] of (rows[0]?.values ?? []) as [number, number][]) alts[id] = alias;
  db.close();
}

// Traductions françaises : on ne garde que nom et texte, indexés par code (illustrations comprises).
let frCount = 0;
const frRaw = join(DATA, "cards-fr.raw.json");
if (existsSync(frRaw)) {
  const raw = JSON.parse(await readFile(frRaw, "utf8")) as { data: { id: number; name: string; desc: string; card_images?: { id: number }[] }[] };
  const fr: Record<number, [string, string]> = {};
  // YGOPRODeck n'a presque jamais l'effet Pendule en français : notre traduction (src/data/pendulum-fr.json)
  // remplace la partie restée en anglais, et les titres des deux parties sont traduits.
  const pendulumFr = JSON.parse(await readFile(join(ROOT, "src/data/pendulum-fr.json"), "utf8")) as Record<string, string>;
  const frenchDesc = (id: number, desc: string) => {
    const [pend, monster] = desc.split("[ Monster Effect ]");
    if (monster === undefined && !desc.includes("[ Pendulum Effect ]")) return desc;
    const pendFr = pendulumFr[id] ?? pend!.replace("[ Pendulum Effect ]", "").trim();
    return `[ Effet Pendule ]\n${pendFr}${monster !== undefined ? `\n\n[ Effet de Monstre ]\n${monster.trim()}` : ""}`;
  };
  for (const c of raw.data) {
    const entry: [string, string] = [c.name, frenchDesc(c.id, c.desc)];
    fr[c.id] = entry;
    for (const img of c.card_images ?? []) {
      fr[img.id] ??= entry;
      if (img.id !== c.id) alts[img.id] = c.id;
    }
    frCount++;
  }
  await writeFile(join(OUT, "cards-fr.json"), JSON.stringify(fr));
} else {
  console.log("  (pas de textes français : relancer `npm run fetch-data`)");
}

await writeFile(join(OUT, "alts.json"), JSON.stringify(alts));

const size = (s: string) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} Ko`;
console.log(`public/data : ${decks.length} decks, ${Object.keys(scripts).length} scripts (${size(JSON.stringify(scripts))}), cards.cdb, ${frCount} cartes en français`);
if (missing.length) console.log(`  sans script (monstres normaux) : ${missing.join(", ")}`);
