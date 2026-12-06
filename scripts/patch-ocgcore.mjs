/**
 * Correctif de @n1xx1/ocgcore-wasm, appliqué après chaque installation (postinstall).
 *
 * MSG_MOVE se termine par la raison du déplacement (REASON_DESTROY, REASON_RELEASE…), que la
 * bibliothèque ne lit pas : on l'ajoute au message (`reason`), pour animer un sacrifice autrement
 * qu'une destruction. Sans effet si la bibliothèque la lit déjà ou a changé de forme.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../node_modules/@n1xx1/ocgcore-wasm/dist/index.js", import.meta.url));
const before = "case 50:return{type:t,card:e.u32(),from:S(e),to:S(e)}";
const after = "case 50:return{type:t,card:e.u32(),from:S(e),to:S(e),reason:e.avail>=4?e.u32():0}";

let src;
try { src = readFileSync(file, "utf8"); } catch { process.exit(0); }
if (src.includes(after)) process.exit(0);
if (!src.includes(before)) {
  console.warn("patch-ocgcore : MSG_MOVE introuvable, raison des déplacements non lue (animations par défaut).");
  process.exit(0);
}
writeFileSync(file, src.replace(before, after));
// Vite sert ce fichier avec un cache navigateur d'un an sous un numéro de version (?v=…) : on vide
// son cache de dépendances pour que le numéro change et que les navigateurs prennent la version corrigée.
rmSync(fileURLToPath(new URL("../node_modules/.vite", import.meta.url)), { recursive: true, force: true });
console.log("patch-ocgcore : raison des déplacements (MSG_MOVE) lue.");
