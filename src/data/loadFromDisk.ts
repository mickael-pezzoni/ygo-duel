/**
 * Chargement des données depuis le disque (Node uniquement).
 * Dans le navigateur, ces fonctions seront remplacées par un chargement réseau/IndexedDB.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { CardDatabase } from "./CardDatabase.ts";
import { ScriptStore } from "./ScriptStore.ts";
import { parseYdk } from "./ydk.ts";
import type { DeckList } from "../engine/DuelEngine.ts";

/**
 * Précharge les scripts Lua de CardScripts. Ordre de priorité des dossiers :
 * racine (constant.lua, utility.lua, proc_*.lua…), puis official/, puis pre-release/.
 */
export async function loadScripts(cardScriptsDir: string, subdirs = ["", "official", "pre-release"]): Promise<ScriptStore> {
  const store = new ScriptStore();
  for (const sub of subdirs) {
    const dir = join(cardScriptsDir, sub);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".lua"));
    const sources = await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")));
    files.forEach((f, i) => store.add(f, sources[i]!));
  }
  return store;
}

export async function loadCardDatabase(...cdbPaths: string[]): Promise<CardDatabase> {
  const buffers = await Promise.all(cdbPaths.map((p) => readFile(p)));
  return CardDatabase.fromBuffers(buffers.map((b) => new Uint8Array(b)));
}

export async function loadDeck(path: string): Promise<DeckList> {
  return parseYdk(await readFile(path, "utf8"));
}
