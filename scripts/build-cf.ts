/**
 * Prépare le dossier dist-cf/ publié sur Cloudflare (fichiers statiques du Worker, voir wrangler.jsonc) :
 *   - le jeu compilé (dist/, après `vite build`) ;
 *   - les scripts Lua des cartes (data/CardScripts/official et pre-release) sous data/scripts/,
 *     là où le serveur Node les sert ;
 *   - un instantané des banlists et cartes autorisées des formats sous data/formats/ : le Worker les
 *     sert sans avoir à télécharger (et décoder) les listes de YGOPRODeck à la première demande.
 *
 *   npm run build:cf
 */
import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { downloadFormat, FORMAT_SOURCES } from "../server/routes.ts";

const root = join(import.meta.dirname, "..");
const out = join(root, "dist-cf");

await rm(out, { recursive: true, force: true });
await cp(join(root, "dist"), out, { recursive: true });
// Fichiers locaux de travail (maquettes…) : jamais publiés.
await rm(join(out, "data", "maquette"), { recursive: true, force: true });

let scripts = 0;
for (const folder of ["official", "pre-release"]) {
  const from = join(root, "data", "CardScripts", folder);
  const to = join(out, "data", "scripts", folder);
  await mkdir(to, { recursive: true });
  for (const file of await readdir(from)) {
    if (!/^c\d+\.lua$/.test(file)) continue;
    await cp(join(from, file), join(to, file));
    scripts++;
  }
}

await mkdir(join(out, "data", "formats"), { recursive: true });
for (const id of Object.keys(FORMAT_SOURCES)) {
  await writeFile(join(out, "data", "formats", `${id}.json`), await downloadFormat(id));
}

const count = async (dir: string): Promise<number> => {
  let n = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await count(join(dir, e.name)) : 1;
  return n;
};
const total = await count(out);
console.log(`dist-cf : ${total} fichiers (dont ${scripts} scripts de cartes)${total > 20_000 ? " — ATTENTION : plus de 20 000 fichiers (limite du plan gratuit)" : ""}`);
