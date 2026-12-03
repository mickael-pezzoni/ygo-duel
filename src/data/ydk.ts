import type { DeckList } from "../engine/DuelEngine.ts";

/** Parse un fichier .ydk (sections #main, #extra, !side ; une carte par ligne). */
export function parseYdk(text: string): DeckList {
  const deck: DeckList = { main: [], extra: [], side: [] };
  let section: keyof DeckList = "main";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line === "#main") section = "main";
    else if (line === "#extra") section = "extra";
    else if (line === "!side") section = "side";
    else if (/^\d+$/.test(line)) deck[section].push(Number(line));
    // les autres lignes (#created by…) sont des commentaires
  }
  return deck;
}
