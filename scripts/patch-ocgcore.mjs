/**
 * Correctif de @n1xx1/ocgcore-wasm, appliqué après chaque installation (postinstall).
 *
 * MSG_MOVE se termine par la raison du déplacement (REASON_DESTROY, REASON_RELEASE…), que la
 * bibliothèque ne lit pas : on l'ajoute au message (`reason`), pour animer un sacrifice autrement
 * qu'une destruction. Corrige aussi la lecture des compteurs (voir plus bas). Sans effet si la
 * bibliothèque est déjà corrigée ou a changé de forme.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../node_modules/@n1xx1/ocgcore-wasm/dist/index.js", import.meta.url));
const before = "case 50:return{type:t,card:e.u32(),from:S(e),to:S(e)}";
const after = "case 50:return{type:t,card:e.u32(),from:S(e),to:S(e),reason:e.avail>=4?e.u32():0}";

// Compteurs (QUERY_COUNTERS) : le cœur écrit chaque compteur en uint32 « type | nombre << 16 », la
// bibliothèque inverse les deux (counters[nombre] = type) : une carte avec 3 Compteurs Magie donnait {3: 1}.
const countersBefore = "let c=e.u16(),a=e.u16();t.counters[a]=c";
const countersAfter = "let c=e.u16(),a=e.u16();t.counters[c]=a";

let src;
try { src = readFileSync(file, "utf8"); } catch { process.exit(0); }
let out = src;
if (!out.includes(after)) {
  if (out.includes(before)) out = out.replace(before, after);
  else console.warn("patch-ocgcore : MSG_MOVE introuvable, raison des déplacements non lue (animations par défaut).");
}
if (!out.includes(countersAfter)) {
  if (out.includes(countersBefore)) out = out.replace(countersBefore, countersAfter);
  else console.warn("patch-ocgcore : lecture des compteurs introuvable, nombre de compteurs peut-être faux.");
}
if (out === src) process.exit(0);
writeFileSync(file, out);
// Vite sert ce fichier avec un cache navigateur d'un an sous un numéro de version (?v=…) : on vide
// son cache de dépendances pour que le numéro change et que les navigateurs prennent la version corrigée.
rmSync(fileURLToPath(new URL("../node_modules/.vite", import.meta.url)), { recursive: true, force: true });
console.log("patch-ocgcore : raison des déplacements (MSG_MOVE) et compteurs corrigés.");
