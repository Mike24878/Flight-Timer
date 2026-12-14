"""Lesson 04 solutions: feature engineering with flight physics and lookup tables.

Run: python lesson04_features.py     (about 10-15 minutes on a laptop / Colab CPU)

Part A adds engineered ROW features to the lesson-03 tree model (same setup:
train thinned to every 4th row per plane, target = top 100 train destinations
+ OTHER, scored on all val rows).
Part B builds PAIR features (row x candidate airport) and checks how well each
single feature finds the right airport on its own. Lesson 05 trains on them.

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
train = train_all[train_all.groupby("hex").cumcount() % 4 == 0].copy()
airports = fdata.load_table("airports")
aircraft = fdata.load_table("aircraft")
airlines = fdata.load_table("airlines")
y_val = val.label.to_numpy()

K = 100
top_k = train.label.value_counts().index[:K]
y_train = train.label.where(train.label.isin(top_k), "OTHER").to_numpy()
counts = pairs.Counts(train_all)   # label counts from train planes only
results = []


def ranked(proba, classes, k=3):
    p = proba.copy()
    p[:, list(classes).index("OTHER")] = -1
    return fdata.topk_from_proba(p, classes, k)


# ============ Part A: row features ============
def top_or_other(s, keep):
    return s.where(s.isin(keep), "OTHER").fillna("NONE")


keep_airport = pd.Index(top_k)
ap_xy = airports.set_index("code")[["lat", "lon"]]
al_tab = airlines.set_index("icao")
ac_tab = aircraft.set_index("icao_type")


def base(df, is_train=False):
    """The best lesson-03 feature set: numbers only (categories made the trees worse there)."""
    hdg = fdata.heading(df)
    X = pd.DataFrame({
        "lat": df.lat, "lon": df.lon, "alt_ft": df.alt_ft,
        "gs_kt": df.gs_kt.clip(0, 700), "vrate_fpm": df.vrate_fpm.clip(-6000, 6000),
        "turn_rate": df.turn_rate.fillna(0).clip(-30, 30),
        "has_origin": df.origin.notna().astype(int),
        "track_now_sin": np.sin(np.radians(df.track_now)), "track_now_cos": np.cos(np.radians(df.track_now)),
        "heading_sin": np.sin(np.radians(hdg)), "heading_cos": np.cos(np.radians(hdg)),
    }, index=df.index)
    return X


def descent(df, is_train=False):
    """Descent geometry: where would the plane touch down, and how far is a 3 deg glide?"""
    plat, plon, pdist = pairs.projected_touchdown(df)
    return pd.DataFrame({
        "touchdown_lat": plat, "touchdown_lon": plon, "touchdown_dist_km": pdist,
        "glide_dist_km": df.alt_ft / pairs.GLIDE_FT_PER_NM * fdata.KM_PER_NM,
        "min_to_ground": np.where(df.vrate_fpm < -300, df.alt_ft / (-df.vrate_fpm.clip(-6000, -1)), np.nan),
    }, index=df.index)


def hub_range(df, is_train=False):
    """Airline hubs from airlines.csv and the aircraft's range from aircraft.csv."""
    hub1 = df.airline.map(al_tab["hub1"])
    h_lat, h_lon = hub1.map(ap_xy["lat"]), hub1.map(ap_xy["lon"])
    d = fdata.haversine_km(df.lat, df.lon, h_lat, h_lon)
    off = np.abs(fdata.angle_diff_deg(fdata.bearing_deg(df.lat, df.lon, h_lat, h_lon), fdata.heading(df)))
    rng = df.aircraft_type.map(ac_tab["range_km"].fillna(ac_tab["range_published_km"]))
    return pd.DataFrame({
        "hub1": top_or_other(hub1, keep_airport),
        "hub1_share": df.airline.map(al_tab["hub1_share"]),
        "hub1_dist_km": d, "hub1_off_deg": off,
        "airline_n_routes": df.airline.map(al_tab["n_routes"]),
        "range_km": rng,
    }, index=df.index)


def rule_guess(df, is_train=False):
    """The lesson-02 rule (big + airline ahead) as a feature: its first guess,
    plus distance and angle to it. For train rows the rule uses out-of-fold
    counts, so a plane's own landing cannot vote for itself."""
    ix = pairs.candidates(df, airports, counts, k=1, half_angle=60, is_train=is_train)[:, 0]
    g = airports.iloc[ix]
    d = fdata.haversine_km(df.lat.to_numpy(), df.lon.to_numpy(), g.lat.to_numpy(), g.lon.to_numpy())
    off = np.abs(fdata.angle_diff_deg(
        fdata.bearing_deg(df.lat.to_numpy(), df.lon.to_numpy(), g.lat.to_numpy(), g.lon.to_numpy()),
        fdata.heading(df)))
    return pd.DataFrame({"rule_guess": top_or_other(pd.Series(g.code.to_numpy(), index=df.index), keep_airport),
                         "rule_dist_km": d, "rule_off_deg": off}, index=df.index)


TOP_N = 30
near_codes = top_k[:TOP_N]


def to_top_airports(df, is_train=False):
    """Distance and |angle off heading| to each of the 30 biggest train destinations."""
    cols = {}
    hdg = fdata.heading(df)
    for c in near_codes:
        la, lo = ap_xy.loc[c, "lat"], ap_xy.loc[c, "lon"]
        cols[f"d_{c}"] = fdata.haversine_km(df.lat.to_numpy(), df.lon.to_numpy(), la, lo)
        cols[f"off_{c}"] = np.abs(fdata.angle_diff_deg(
            fdata.bearing_deg(df.lat.to_numpy(), df.lon.to_numpy(), la, lo), hdg))
    return pd.DataFrame(cols, index=df.index)


CATS = ["hub1", "rule_guess"]


def build(df, parts, is_train):
    return pd.concat([p(df, is_train=is_train) for p in parts], axis=1)


def fit_hgb(name, parts):
    Xtr, Xva = build(train, parts, True), build(val, parts, False)
    for c in CATS:
        if c in Xtr:
            Xtr[c] = Xtr[c].astype("category")
            Xva[c] = pd.Categorical(Xva[c], categories=Xtr[c].cat.categories)
    t = time.time()
    m = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.1, l2_regularization=1.0,
                                       min_samples_leaf=40, early_stopping=False, random_state=0,
                                       categorical_features="from_dtype").fit(Xtr, y_train)
    p = m.predict_proba(Xva)
    r = fdata.report(f"{name} ({Xtr.shape[1]} cols)", y_val, ranked(p, m.classes_))
    r["fit_seconds"] = round(time.time() - t, 1)
    results.append(r)
    return p, m


print("Part A - tree model (top 100 + OTHER), val:")
fit_hgb("lesson 03 features (numbers only)", [base])
fit_hgb("+ descent geometry", [base, descent])
fit_hgb("+ hubs and range", [base, hub_range])
fit_hgb("+ rule guess", [base, rule_guess])
fit_hgb("+ dist/angle to top-30 airports", [base, to_top_airports])
p_all, m_all = fit_hgb("all of the above", [base, descent, hub_range, rule_guess, to_top_airports])

bins = pd.cut(val.t_to_land_min, [0, 10, 20, 30, 45, 60, 90, 120])
ok = ranked(p_all, m_all.classes_, 1)[:, 0] == y_val
print("\n'all features' model, top-1 by minutes to landing:")
print((pd.Series(ok).groupby(bins.values, observed=True).mean() * 100).round(1).to_string())

# ============ Part B: pair features ============
print("\nPart B - pair features on val candidates (30 per row, any direction):")
cand_ix = pairs.candidates(val, airports, counts, k=30, half_angle=180)
P = pairs.pair_table(val, cand_ix, airports, counts, aircraft, airlines, is_train=False)
has_pos = P.groupby("row").is_dest.max()
print(f"pairs: {len(P):,}; rows whose label is among the 30 candidates: {has_pos.mean()*100:.1f}%")

rows_ok = has_pos[has_pos == 1].index
# Shuffle so that ties (e.g. a feature that is empty for every candidate of a
# row) are broken at random, not by the candidate order.
Q = P[P.row.isin(rows_ok)].sample(frac=1, random_state=0)
lines = []
for f in pairs.PAIR_FEATURES:
    if f in ("alt_ft", "vrate_fpm", "gs_kt", "has_origin", "airline_n_routes", "range_km"):
        continue  # same value for every candidate of a row: cannot rank on its own
    best = {}
    for direction, s in [("low", Q[f].fillna(np.inf)), ("high", -Q[f].fillna(-np.inf))]:
        pick = Q.loc[s.groupby(Q.row, sort=False).idxmin()]
        best[direction] = pick.is_dest.mean()
    d = max(best, key=best.get)
    lines.append({"feature": f, "best_direction": d,
                  "top1_alone_%": round(best[d] * 100, 1),
                  "mean_true": round(Q.loc[Q.is_dest == 1, f].mean(), 3),
                  "mean_other": round(Q.loc[Q.is_dest == 0, f].mean(), 3)})
tab = pd.DataFrame(lines).sort_values("top1_alone_%", ascending=False)
print("rank the 30 candidates by ONE feature (rows where the label is a candidate):")
print(tab.to_string(index=False))

out = fdata.out_dir(__file__)
pd.DataFrame(results).to_csv(out / "04_results.csv", index=False)
tab.to_csv(out / "04_single_feature.csv", index=False)
print(f"\ndone in {time.time()-t0:.0f} s")
