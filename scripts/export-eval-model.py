"""
Entraîne la note apprise sur toutes les parties de `npm run selfplay` et l'exporte en JSON
pour src/learning/model.json (lu par src/learning/LearnedEvaluator.ts, sans bibliothèque).

    python3 scripts/export-eval-model.py data/selfplay_*.csv

Modèle : arbres de décision boostés (HistGradientBoosting). Entrées : les colonnes de
featureNames() + `handEval` (la note faite à la main, divisée par 5000) ; sortie : logit de
la probabilité de gagner pour le joueur qui voit la position.
Format : { features, baseline, trees: [{ f, t, l, r, v }] } ; nœud i : feuille si f[i] = -1
(valeur v[i]), sinon gauche si x[f[i]] <= t[i].
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

frames = [pd.read_csv(p) for p in sys.argv[1:]]
df = pd.concat(frames, ignore_index=True)
meta = ["handEval", "label", "game", "kind", "decks"]
features = [c for c in df.columns if c not in meta]
df["handEval"] = df["handEval"] / 5000
cols = features + ["handEval"]
X, y = df[cols].values.astype(np.float64), df["label"].values

model = HistGradientBoostingClassifier(max_iter=200, max_leaf_nodes=31, l2_regularization=1.0, random_state=0).fit(X, y)

trees = []
for (predictor,) in model._predictors:
    n = predictor.nodes
    trees.append({
        "f": [-1 if leaf else int(fi) for fi, leaf in zip(n["feature_idx"], n["is_leaf"])],
        "t": [round(float(t), 5) for t in n["num_threshold"]],
        "l": [int(v) for v in n["left"]],
        "r": [int(v) for v in n["right"]],
        "v": [round(float(v), 6) if leaf else 0 for v, leaf in zip(n["value"], n["is_leaf"])],
    })
out = {"features": cols, "baseline": float(np.ravel(model._baseline_prediction)[0]), "trees": trees}


def predict(row):
    total = out["baseline"]
    for tr in out["trees"]:
        i = 0
        while tr["f"][i] != -1:
            i = tr["l"][i] if row[tr["f"][i]] <= tr["t"][i] else tr["r"][i]
        total += tr["v"][i]
    return total


# Vérification : notre lecture des arbres donne la même chose que sklearn.
sample = X[np.random.default_rng(0).choice(len(X), 200, replace=False)]
diff = np.abs(np.array([predict(r) for r in sample]) - model.decision_function(sample)).max()
assert diff < 1e-3, f"export incohérent (écart {diff})"

dest = Path(__file__).resolve().parent.parent / "src" / "learning" / "model.json"
dest.write_text(json.dumps(out, separators=(",", ":")))
print(f"{len(trees)} arbres, {sum(len(t['f']) for t in trees)} nœuds, écart max {diff:.2e} → {dest} ({dest.stat().st_size // 1024} Ko)")
