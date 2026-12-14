"""Lesson 05 solutions: score candidate airports and take a softmax over them.

Run: python lesson05_candidates.py          (about 5-10 minutes on a laptop / Colab CPU)
     python lesson05_candidates.py --extra  (adds exercises 2 and 7: other k, leaky candidates; +5-8 min)

Setup (said out loud, because it changes the numbers):
  * Candidates: 30 per row from airports.csv (3,245 airports), picked by the
    lesson-02 rule "big + airline airport, nearest first", any direction.
  * Train rows thinned to every 4th row per plane (about 68,000 rows -> about 2 million pairs).
  * Label counts (popularity, airline-at-airport) are out-of-fold for train
    rows (see common/pairs.py). Scored on all val rows.

If the trees run very slowly while another heavy program runs on the same
machine, set OMP_NUM_THREADS=2 before starting Python.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "common"))
import fdata  # noqa: E402
import pairs  # noqa: E402

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

t0 = time.time()
train_all = fdata.load_split("train")
val = fdata.load_split("val")
train = train_all[train_all.groupby("hex").cumcount() % 4 == 0].reset_index(drop=True)
airports = fdata.load_table("airports")
aircraft = fdata.load_table("aircraft")
airlines = fdata.load_table("airlines")
codes = airports.code.to_numpy()
counts = pairs.Counts(train_all)
y_val = val.label.to_numpy()
results = []

# ---------- Exercise 1: candidate-set recall ----------
print("share of val rows whose label is among the first k candidates:")
recall_rows = []
for ha in [60, 90, 180]:
    ix = pairs.candidates(val, airports, counts, k=50, half_angle=ha)
    hit = codes[ix] == y_val[:, None]
    r = {"half_angle": ha, **{f"k={k}": round(hit[:, :k].any(1).mean() * 100, 1) for k in [1, 3, 10, 20, 30, 50]}}
    recall_rows.append(r)
print(pd.DataFrame(recall_rows).to_string(index=False))
print("(k=1 and k=3 are simply the rule's own top-1 and top-3 accuracy)")

K = 30
HA = 180
ix_val = pairs.candidates(val, airports, counts, k=K, half_angle=HA)
ix_tr = pairs.candidates(train, airports, counts, k=K, half_angle=HA, is_train=True)
results.append(fdata.report(f"rule order (candidate generator, +-{HA} deg)", y_val, codes[ix_val[:, :3]]))

P_val = pairs.pair_table(val, ix_val, airports, counts, aircraft, airlines, is_train=False)
P_tr = pairs.pair_table(train, ix_tr, airports, counts, aircraft, airlines, is_train=True)
pos_tr = P_tr.groupby("row").is_dest.max()
print(f"\ntrain pairs {len(P_tr):,}; train rows with the label among candidates: {pos_tr.mean()*100:.1f}%")
print(f"val pairs   {len(P_val):,}; val rows with the label among candidates:   "
      f"{P_val.groupby('row').is_dest.max().mean()*100:.1f}%")
# Rows whose label is not a candidate teach nothing about WHICH candidate is right: drop them in training.
P_tr = P_tr[P_tr.row.isin(pos_tr[pos_tr == 1].index)].reset_index(drop=True)


def top3_from_scores(P, score, n_rows):
    """Arrange per-pair scores back into (rows, K) and rank the candidates."""
    S = score.reshape(n_rows, K)
    C = P.cand.to_numpy().reshape(n_rows, K)
    order = np.argsort(-S, axis=1)[:, :3]
    return np.take_along_axis(C, order, axis=1), S


# ---------- Exercise 3: a softmax over candidates, written by hand ----------
def linear_inputs(P):
    """A small set of transformed features for the linear model. NaN -> 0 plus a 'missing' flag."""
    X = pd.DataFrame({
        "log_dist": P.log_dist,
        "off_cos": P.off_cos,
        "off_abs": P.off_abs / 90,
        "log_glide": np.log(P.glide_ratio.clip(0.01, 20)),
        "log_touchdown_err": np.log1p(P.touchdown_err_km).fillna(0),
        "descending": P.touchdown_err_km.notna().astype(float),
        "reach_gap": (P.descend_minus_reach.clip(-120, 120) / 60).fillna(0),
        "log_pop": P.log_pop,
        "log_airline_pop": P.log_airline_pop,
        "hub_share": P.hub_share,
        "is_origin": P.is_origin,
        "is_large": P.is_large,
        "log_city_pop": P.log_city_pop.fillna(P.log_city_pop.mean()),
        "over_range": (P.dist_over_range.clip(0, 3)).fillna(0),
        "range_known": P.dist_over_range.notna().astype(float),
    })
    return X


Xl_tr = linear_inputs(P_tr)
mu, sd = Xl_tr.mean(), Xl_tr.std().replace(0, 1)
A_tr = ((Xl_tr - mu) / sd).to_numpy().reshape(-1, K, Xl_tr.shape[1])
Y_tr = P_tr.is_dest.to_numpy().reshape(-1, K)
A_val = ((linear_inputs(P_val) - mu) / sd).to_numpy().reshape(-1, K, Xl_tr.shape[1])


def softmax(S):
    S = S - S.max(axis=1, keepdims=True)
    E = np.exp(S)
    return E / E.sum(axis=1, keepdims=True)


# Conditional logit: s_ij = w . x_ij ; p_ij = softmax_j(s_ij) ; loss = -mean_i log p_i,true
w = np.zeros(A_tr.shape[2])
m_, v_ = np.zeros_like(w), np.zeros_like(w)
lr, b1, b2 = 0.05, 0.9, 0.999
t = time.time()
for step in range(1, 401):  # full-batch Adam
    Pm = softmax(A_tr @ w)
    loss = -np.mean(np.log((Pm * Y_tr).sum(1) + 1e-12))
    grad = np.einsum("ijf,ij->f", A_tr, Pm - Y_tr) / len(A_tr)
    m_ = b1 * m_ + (1 - b1) * grad
    v_ = b2 * v_ + (1 - b2) * grad ** 2
    w -= lr * (m_ / (1 - b1 ** step)) / (np.sqrt(v_ / (1 - b2 ** step)) + 1e-8)
    if step in (1, 100, 400):
        print(f"   softmax step {step:3d}  train loss {loss:.3f}")
print(f"   trained in {time.time()-t:.0f} s")
print("   weights (on standardised features):")
print("   " + ", ".join(f"{n} {v:+.2f}" for n, v in sorted(zip(Xl_tr.columns, w), key=lambda x: -abs(x[1]))))
top3_lin, S_lin = top3_from_scores(P_val, (A_val @ w).ravel(), len(val))
results.append(fdata.report("softmax over candidates, linear scores", y_val, top3_lin))

# ---------- Exercise 4: trees score each pair, then softmax ----------
X_tr = P_tr[pairs.PAIR_FEATURES]
X_val = P_val[pairs.PAIR_FEATURES]
t = time.time()
gb = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.1, l2_regularization=1.0,
                                    min_samples_leaf=100, early_stopping=False, random_state=0)
gb.fit(X_tr, P_tr.is_dest)
print(f"   pair trees trained in {time.time()-t:.0f} s")
logit = gb.decision_function(X_val)  # log-odds per pair
top3_gb, S_gb = top3_from_scores(P_val, logit, len(val))
r = fdata.report("softmax over candidates, tree scores", y_val, top3_gb)
results.append(r)
prob_gb = softmax(S_gb)  # probabilities that sum to 1 over the 30 candidates

# ---------- Exercise 6: which feature groups matter? (drop one group, retrain) ----------
groups = {
    "label counts (log_pop, log_airline_pop)": ["log_pop", "log_airline_pop"],
    "descent geometry": ["glide_ratio", "min_to_descend", "descend_minus_reach", "touchdown_err_km"],
    "airline hubs + aircraft range": ["hub_share", "airline_n_routes", "range_km", "dist_over_range"],
    "rule rank (rank_in_row)": ["rank_in_row"],
}
for gname, cols in groups.items():
    keep = [c for c in pairs.PAIR_FEATURES if c not in cols]
    g = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.1, l2_regularization=1.0,
                                       min_samples_leaf=100, early_stopping=False, random_state=0)
    g.fit(P_tr[keep], P_tr.is_dest)
    t3, _ = top3_from_scores(P_val, g.decision_function(P_val[keep]), len(val))
    results.append(fdata.report(f"tree scores WITHOUT {gname}", y_val, t3))

# ---------- Exercise 5: where does each model win? ----------
top100 = train.label.value_counts().index[:100]
tail = ~val.label.isin(top100).to_numpy()
ok_gb = top3_gb[:, 0] == y_val
print(f"\nval rows whose label is NOT a top-100 train destination: {tail.mean()*100:.1f}%")
print(f"   tree-scored candidates get {ok_gb[tail].mean()*100:.1f}% of them right (top-1);"
      " a top-100 + OTHER classifier gets 0% of them by design")
bins = pd.cut(val.t_to_land_min, [0, 10, 20, 30, 45, 60, 90, 120])
print("\ntree-scored candidates, top-1 by minutes to landing:")
print((pd.Series(ok_gb).groupby(bins.values, observed=True).mean() * 100).round(1).to_string())
print(f"\nmean probability given to the first guess: {prob_gb.max(1).mean():.3f}; "
      f"share of first guesses that are right: {ok_gb.mean():.3f}")

# ---------- Exercise 8: look at a few predictions ----------
rng = np.random.default_rng(0)
C_val = P_val.cand.to_numpy().reshape(len(val), K)
print("\nfive random val rows: true label | top 3 candidates with probability")
for i in rng.choice(len(val), 5, replace=False):
    order = np.argsort(-prob_gb[i])[:3]
    guesses = ", ".join(f"{C_val[i, j]} {prob_gb[i, j]:.2f}" for j in order)
    print(f"   {val.callsign.iloc[i]:8s} alt {val.alt_ft.iloc[i]:5d} ft | {y_val[i]} | {guesses}")

# ---------- Exercise 2 (with --extra): how many candidates? ----------
if "--extra" in sys.argv:
    for kk in [10, 20, 50]:
        it = pairs.candidates(train, airports, counts, k=kk, half_angle=HA, is_train=True)
        iv = pairs.candidates(val, airports, counts, k=kk, half_angle=HA)
        Pt = pairs.pair_table(train, it, airports, counts, aircraft, airlines, is_train=True)
        Pv = pairs.pair_table(val, iv, airports, counts, aircraft, airlines, is_train=False)
        pt = Pt.groupby("row").is_dest.max()
        Pt = Pt[Pt.row.isin(pt[pt == 1].index)]
        g = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.1, l2_regularization=1.0,
                                           min_samples_leaf=100, early_stopping=False, random_state=0)
        g.fit(Pt[pairs.PAIR_FEATURES], Pt.is_dest)
        S = g.decision_function(Pv[pairs.PAIR_FEATURES]).reshape(len(val), kk)
        Cv = Pv.cand.to_numpy().reshape(len(val), kk)
        t3 = np.take_along_axis(Cv, np.argsort(-S, axis=1)[:, :3], axis=1)
        rec = Pv.groupby("row").is_dest.max().mean()
        r = fdata.report(f"tree scores, k={kk} candidates (recall {rec*100:.1f}%)", y_val, t3)
        results.append(r)

# ---------- Exercise 7: the candidate leak ----------
# Pick train candidates with ALL-train counts (each plane's own landing included).
ix_leaky = pairs.candidates(train, airports, counts, k=K, half_angle=HA, is_train=False)
print(f"\ntrain rows with label among candidates: out-of-fold counts {pos_tr.mean()*100:.1f}% | "
      f"all-train counts (leaky) {(codes[ix_leaky] == train.label.to_numpy()[:, None]).any(1).mean()*100:.1f}%")
if "--extra" in sys.argv:  # retrain on the leaky candidates (+1-2 min)
    PL = pairs.pair_table(train, ix_leaky, airports, counts, aircraft, airlines, is_train=True)
    pl = PL.groupby("row").is_dest.max()
    PL = PL[PL.row.isin(pl[pl == 1].index)]
    g = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.1, l2_regularization=1.0,
                                       min_samples_leaf=100, early_stopping=False, random_state=0)
    g.fit(PL[pairs.PAIR_FEATURES], PL.is_dest)
    t3, _ = top3_from_scores(P_val, g.decision_function(X_val), len(val))
    results.append(fdata.report("tree scores, trained on LEAKY candidates", y_val, t3))

pd.DataFrame(results).to_csv(fdata.out_dir(__file__) / "05_results.csv", index=False)
print(f"\ndone in {time.time()-t0:.0f} s")
