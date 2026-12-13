"""
Premier entraînement d'une note apprise (prototype), sur les CSV de `npm run selfplay`.

    python3 scripts/train-eval.py data/selfplay_*.csv

Compare, sur des parties jamais vues à l'entraînement, la capacité à prédire le vainqueur :
- la note actuelle faite à la main (colonne handEval),
- un modèle linéaire (régression logistique),
- un petit réseau de neurones (2 couches cachées),
- des arbres de décision boostés (HistGradientBoosting), meilleurs ici.
Deux tests : parties tirées au hasard (même genre de decks), et généralisation à des decks
jamais vus (on retire du jeu d'entraînement toutes les parties qui utilisent ces decks).
Mesure : AUC (0,5 = hasard, 1 = parfait) et taux de bonnes prédictions.
"""
import sys
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

frames = [pd.read_csv(p) for p in sys.argv[1:]]
for i, f in enumerate(frames):
    f["game"] = f["game"].astype(str) + f"_{i}"
df = pd.concat(frames, ignore_index=True)
meta = ["handEval", "label", "game", "kind", "decks"]
features = [c for c in df.columns if c not in meta]
print(f"{len(df)} positions, {df['game'].nunique()} parties, {len(features)} nombres par position")


def report(name, y, score, prob=True):
    auc = roc_auc_score(y, score)
    acc = accuracy_score(y, (score > (0.5 if prob else 0)).astype(int))
    print(f"  {name:<28} AUC {auc:.3f}   bonnes prédictions {acc:.1%}")


def run(train, test, title):
    print(f"\n== {title} ({len(train)} positions d'entraînement, {len(test)} de test)")
    X, Xt = train[features].values, test[features].values
    y, yt = train["label"].values, test["label"].values
    report("note actuelle (à la main)", yt, test["handEval"].values, prob=False)
    scaler = StandardScaler().fit(X)
    lin = LogisticRegression(max_iter=2000, C=0.5).fit(scaler.transform(X), y)
    report("modèle linéaire", yt, lin.predict_proba(scaler.transform(Xt))[:, 1])
    mlp = MLPClassifier(hidden_layer_sizes=(128, 64), alpha=1e-3, early_stopping=True,
                        max_iter=200, random_state=0).fit(scaler.transform(X), y)
    report("réseau de neurones", yt, mlp.predict_proba(scaler.transform(Xt))[:, 1])
    hgb = HistGradientBoostingClassifier(max_iter=300, max_leaf_nodes=31, l2_regularization=1.0, random_state=0).fit(X, y)
    report("arbres boostés", yt, hgb.predict_proba(Xt)[:, 1])
    return hgb


rng = np.random.default_rng(0)
games = df["game"].unique()
test_games = set(rng.choice(games, size=len(games) // 5, replace=False))
is_test = df["game"].isin(test_games)
run(df[~is_test], df[is_test], "Parties jamais vues")

# Généralisation : decks absents de l'entraînement.
held = ["goat-guerriers", "edison-blackwing"]
uses_held = df["decks"].apply(lambda d: any(h in str(d) for h in held))
run(df[~uses_held & ~is_test], df[uses_held], f"Decks jamais vus ({', '.join(held)})")

# Et des decks « maison » vers des decks tirés au hasard (et inversement) : changement de style complet.
run(df[df["kind"] == "random"], df[df["kind"] == "ours"], "Entraîné sur decks au hasard, testé sur nos decks")
