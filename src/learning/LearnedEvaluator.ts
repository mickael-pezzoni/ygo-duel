/**
 * Note apprise : arbres de décision boostés (src/learning/model.json, produit par
 * scripts/export-eval-model.py), évalués en TypeScript pur, sans bibliothèque ni WebAssembly.
 * Entrées : positionFeatures() + la note faite à la main ; sortie : logit de la probabilité
 * de gagner pour `me` (positif = position favorable).
 */
import type { DuelEngine } from "../engine/DuelEngine.ts";
import type { DuelView } from "../game/DuelView.ts";
import type { CardKnowledge } from "../players/heuristic/CardKnowledge.ts";
import { evaluate } from "../players/simulation/evaluate.ts";
import { CardProfiles, featureNames, positionFeatures } from "./features.ts";
import model from "./model.json" with { type: "json" };

interface Tree { f: number[]; t: number[]; l: number[]; r: number[]; v: number[] }
interface Model { features: string[]; baseline: number; trees: Tree[] }

const HAND_EVAL_SCALE = 5000;

export class LearnedEvaluator {
  private readonly profiles: CardProfiles;
  private readonly model = model as Model;

  constructor(private readonly knowledge: CardKnowledge) {
    this.profiles = new CardProfiles(knowledge, knowledge.scriptReader);
    const names = [...featureNames(this.profiles), "handEval"];
    if (names.length !== this.model.features.length || names.some((n, i) => n !== this.model.features[i])) {
      throw new Error("model.json ne correspond plus à positionFeatures() : relancer scripts/export-eval-model.py");
    }
  }

  /** Logit de la probabilité de gagner pour `me`. */
  logit(engine: DuelEngine, view: DuelView, me: 0 | 1): number {
    const x = positionFeatures(view, me, this.profiles, this.knowledge);
    x.push(evaluate(engine, view, me, null) / HAND_EVAL_SCALE);
    let total = this.model.baseline;
    for (const tree of this.model.trees) {
      let i = 0;
      while (tree.f[i] !== -1) i = x[tree.f[i]!]! <= tree.t[i]! ? tree.l[i]! : tree.r[i]!;
      total += tree.v[i]!;
    }
    return total;
  }
}
