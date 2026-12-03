/**
 * Chargement de `createCore` sous Node : on importe directement le fichier
 * d'entrée réel du paquet (dist/index.js), résolu depuis son emplacement.
 */
import type { CreateCore } from "./OcgcoreEngine.ts";

export async function loadCreateCoreNode(): Promise<CreateCore> {
  const entry = new URL("./dist/index.js", import.meta.resolve("@n1xx1/ocgcore-wasm"));
  const mod = (await import(entry.href)) as { default: CreateCore };
  return mod.default;
}
