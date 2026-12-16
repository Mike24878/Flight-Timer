"""Lesson 03 solutions: logistic regression and gradient-boosted trees.

Run: python lesson03_models.py            (about 5-8 minutes on a laptop / Colab CPU)
     python lesson03_models.py --full     (also fits the best tree model on ALL train rows; +2-5 min)

Speed choices (said out loud, because they change the numbers):
  * Train is THINNED to every 4th row of each plane (about 170,000 of the 678,653 rows).
    Rows of one plane 75 s apart are near-copies, so we lose little.
  * Target = the 100 most common train destinations + "OTHER".
    "OTHER" is never a useful answer, so when we rank guesses we skip it.
  * Val is used in full (48,915 rows).

If the trees run very slowly while another heavy program runs on the same
machine, set OMP_NUM_THREADS=2 before starting Python.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "common"))
import fdata  # noqa: E402

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score
from sklearn.preprocessing import StandardScaler

FULL = "--full" in sys.argv
t0 = time.time()
train_all = fdata.load_split("train")
val = fdata.load_split("val")
train = train_all[train_all.groupby("hex").cumcount() % 4 == 0].copy()
print(f"train rows used: {len(train):,} of {len(train_all):,} (every 4th row per plane)")

K = 100
top_k = train.label.value_counts().index[:K]
y_train = train.label.where(train.label.isin(top_k), "OTHER").to_numpy()
y_val = val.label.to_numpy()
print(f"val rows whose label is in the top {K}: {val.label.isin(top_k).mean()*100:.1f}% "
      "(the best top-1 any model here can reach)")


def ranked(proba, classes, k=3):
    """Best k real airports per row; the "OTHER" bucket is skipped."""
    p = proba.copy()
    p[:, list(classes).index("OTHER")] = -1
    return fdata.topk_from_proba(p, classes, k)


results = []


def score(name, model, X_val, secs):
    p = model.predict_proba(X_val)
    r = fdata.report(name, y_val, ranked(p, model.classes_))
    r["balanced_acc"] = balanced_accuracy_score(y_val, ranked(p, model.classes_, 1)[:, 0])
    r["fit_seconds"] = round(secs, 1)
    print(f"{'':45s} balanced accuracy {r['balanced_acc']*100:5.1f}%   fit {secs:.0f} s")
    results.append(r)
    return p


# ---------- features ----------
def numeric(df, angles="sincos"):
    """Numbers the model may see. Clipped to sane ranges (radio glitches)."""
    hdg = fdata.heading(df)
    X = pd.DataFrame({
        "lat": df.lat, "lon": df.lon,
        "alt_ft": df.alt_ft,
        "gs_kt": df.gs_kt.clip(0, 700),
        "vrate_fpm": df.vrate_fpm.clip(-6000, 6000),
        "turn_rate": df.turn_rate.fillna(0).clip(-30, 30),
        "has_origin": df.origin.notna().astype(int),
    }, index=df.index)
    if angles == "sincos":
        for name, deg in [("track_now", df.track_now.to_numpy(float)), ("heading", hdg)]:
            X[f"{name}_sin"] = np.sin(np.radians(deg))
            X[f"{name}_cos"] = np.cos(np.radians(deg))
    else:  # raw degrees: 359 and 1 look far apart to the model
        X["track_now"] = df.track_now
        X["heading"] = hdg
    return X


def top_or_other(s, keep):
    return s.where(s.isin(keep), "OTHER").fillna("NONE")


keep_airline = train.airline.value_counts().index[:150]
keep_type = train.aircraft_type.value_counts().index[:80]
keep_origin = train.origin.value_counts().index[:150]


def with_categories(df, angles="sincos"):
    X = numeric(df, angles)
    X["airline"] = top_or_other(df.airline, keep_airline)
    X["aircraft_type"] = top_or_other(df.aircraft_type, keep_type)
    X["origin"] = top_or_other(df.origin, keep_origin)
    return X


# ---------- Exercise 1-2: logistic regression, raw degrees vs sin/cos ----------
def fit_logreg(Xtr, Xva, name, **kw):
    sc = StandardScaler().fit(Xtr)
    t = time.time()
    m = LogisticRegression(max_iter=300, **kw).fit(sc.transform(Xtr), y_train)
    return score(name, m, sc.transform(Xva), time.time() - t)


fit_logreg(numeric(train, "raw"), numeric(val, "raw"), "logreg, numbers, angles in degrees")
fit_logreg(numeric(train), numeric(val), "logreg, numbers, angles as sin/cos")

# ---------- Exercise 3: one-hot categories ----------
Xtr_c = pd.get_dummies(with_categories(train), columns=["airline", "aircraft_type", "origin"], dtype=float)
Xva_c = (pd.get_dummies(with_categories(val), columns=["airline", "aircraft_type", "origin"], dtype=float)
         .reindex(columns=Xtr_c.columns, fill_value=0.0))
print(f"one-hot feature columns: {Xtr_c.shape[1]}")
fit_logreg(Xtr_c, Xva_c, "logreg, + airline/type/origin one-hot")

# ---------- Exercise 4: class weights ----------
fit_logreg(Xtr_c, Xva_c, "logreg, + one-hot, class_weight=balanced", class_weight="balanced")


# ---------- Exercise 5-7: gradient-boosted trees ----------
def as_category(X):
    X = X.copy()
    for c in ["airline", "aircraft_type", "origin"]:
        if c in X:
            X[c] = X[c].astype("category")
    return X


def fit_hgb(Xtr, Xva, name, ytr=None, **kw):
    params = dict(max_iter=200, learning_rate=0.1, l2_regularization=1.0, min_samples_leaf=40,
                  early_stopping=False, random_state=0, categorical_features="from_dtype")
    params.update(kw)
    t = time.time()
    m = HistGradientBoostingClassifier(**params).fit(Xtr, y_train if ytr is None else ytr)
    return score(name, m, Xva, time.time() - t), m


p_best, hgb_best = fit_hgb(numeric(train), numeric(val), "trees, numbers only")
# The categories must use the same list of values in train and val.
cats_tr = as_category(with_categories(train))
cats_va = with_categories(val)
for c in ["airline", "aircraft_type", "origin"]:
    cats_va[c] = pd.Categorical(cats_va[c], categories=cats_tr[c].cat.categories)
fit_hgb(cats_tr, cats_va, "trees, + airline/type/origin categories")
no_origin = [c for c in cats_tr.columns if c != "origin"]
fit_hgb(cats_tr[no_origin], cats_va[no_origin], "trees, + airline/type categories (no origin)")
num_air = list(numeric(train).columns) + ["airline"]
fit_hgb(cats_tr[num_air], cats_va[num_air], "trees, + airline category only")
fit_hgb(numeric(train), numeric(val), "trees, numbers only, class_weight=balanced",
        class_weight="balanced")

# Exercise 6: what happens WITHOUT l2_regularization (training can blow up).
fit_hgb(numeric(train), numeric(val), "trees, numbers only, NO l2 regularisation",
        l2_regularization=0.0, min_samples_leaf=20)

# ---------- Exercise 8: accuracy by minutes to landing (analysis only) ----------
# (for the 'numbers only' tree model)
top1 = ranked(p_best, hgb_best.classes_, 1)[:, 0] == y_val
bins = pd.cut(val.t_to_land_min, [0, 10, 20, 30, 45, 60, 90, 120])
print("\ntrees, numbers only: top-1 by minutes to landing:")
print((pd.Series(top1).groupby(bins.values, observed=True).mean() * 100).round(1).to_string())
has_o = val.origin.notna().to_numpy()
print(f"rows with origin known: {top1[has_o].mean()*100:.1f}% top-1 | without: {top1[~has_o].mean()*100:.1f}%")

# Feature importance by permutation would take minutes; instead compare runs above.

if FULL:
    y_full = train_all.label.where(train_all.label.isin(top_k), "OTHER").to_numpy()
    fit_hgb(numeric(train_all), numeric(val), "trees, numbers only, ALL train rows", ytr=y_full)

pd.DataFrame(results).to_csv(fdata.out_dir(__file__) / "03_results.csv", index=False)
print(f"\ndone in {time.time()-t0:.0f} s")
