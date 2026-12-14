"""Lesson 02 solutions: baselines every real model has to beat.

Run: python lesson02_baselines.py      (about 10-20 seconds)
Scores are on the VAL split. Test stays untouched until the very end of the course.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "common"))
import fdata  # noqa: E402

import numpy as np
import pandas as pd

t0 = time.time()
train = fdata.load_split("train")
val = fdata.load_split("val")
y_val = val.label.to_numpy()
results = []

# ---------- Exercise 1: always guess the most common destination ----------
top3_global = train.label.value_counts().index[:3].to_numpy()
pred = np.tile(top3_global, (len(val), 1))
results.append(fdata.report("most common destination overall", y_val, pred))

# ---------- Exercise 2: most common destination for this airline ----------
# Counted per PLANE, not per row: a plane that we tracked for 90 minutes
# should not count 70 times more than one we tracked for 2 minutes.
planes = train.drop_duplicates("hex")[["hex", "airline", "label"]]
by_airline = (planes.groupby(["airline", "label"]).size().rename("n").reset_index()
              .sort_values(["airline", "n"], ascending=[True, False]))
airline_top = {a: g.label.tolist() for a, g in by_airline.groupby("airline")}


def airline_guess(airline):
    guesses = airline_top.get(airline, [])[:3]
    for g in top3_global:          # fill up with the global favourites
        if len(guesses) == 3:
            break
        if g not in guesses:
            guesses.append(g)
    return guesses


pred = np.array([airline_guess(a) for a in val.airline])
results.append(fdata.report("most common destination for the airline", y_val, pred))
print(f"   (val rows whose airline is not in train: {(~val.airline.isin(airline_top)).mean()*100:.1f}%)")

# Same rule, counting ROWS instead of planes (exercise 3, second part).
by_rows = (train.groupby(["airline", "label"]).size().rename("n").reset_index()
           .sort_values(["airline", "n"], ascending=[True, False]))
airline_top_rows = {a: g.label.tolist()[:3] for a, g in by_rows.groupby("airline")}
pred_rows = np.array([(airline_top_rows.get(a, []) + [g for g in top3_global
                                                      if g not in airline_top_rows.get(a, [])])[:3]
                      for a in val.airline])
fdata.report("most common destination for the airline (rows)", y_val, pred_rows)


# ---------- Exercise 3: nearest airport ahead along the track ----------
def nearest_ahead(df, airports, half_angle=20.0, k=3, chunk=4000):
    """For each row: airports within +-half_angle of the heading, nearest first.
    Rows with fewer than k airports in the cone are filled with the nearest
    airports in any direction."""
    codes = airports.code.to_numpy()
    a_lat, a_lon = airports.lat.to_numpy(), airports.lon.to_numpy()
    hdg = fdata.heading(df)
    out = np.empty((len(df), k), dtype=object)
    lat, lon = df.lat.to_numpy(), df.lon.to_numpy()
    for s in range(0, len(df), chunk):            # chunks keep memory small
        e = min(s + chunk, len(df))
        d = fdata.haversine_km(lat[s:e, None], lon[s:e, None], a_lat[None, :], a_lon[None, :])
        b = fdata.bearing_deg(lat[s:e, None], lon[s:e, None], a_lat[None, :], a_lon[None, :])
        off = np.abs(fdata.angle_diff_deg(b, hdg[s:e, None]))
        score = np.where(off <= half_angle, d, d + 1e6)   # outside the cone: pushed to the back
        out[s:e] = codes[np.argsort(score, axis=1)[:, :k]]
    return out


labels_list = fdata.load_table("airports_in_labels")
all_airports = fdata.load_table("airports")

pred = nearest_ahead(val, labels_list, 20)
results.append(fdata.report("nearest ahead (+-20 deg), 555 label airports", y_val, pred))
# Honest version of the label list: only airports that are a destination in TRAIN.
train_dest = labels_list[labels_list.code.isin(train.label.unique())]
pred_tr = nearest_ahead(val, train_dest, 20)
results.append(fdata.report(f"nearest ahead (+-20 deg), {len(train_dest)} train-label airports", y_val, pred_tr))
pred_all = nearest_ahead(val, all_airports, 20)
results.append(fdata.report("nearest ahead (+-20 deg), all 3245 airports", y_val, pred_all))

print("\ncone width sweep (555 label airports):")
for ha in [5, 10, 20, 30, 45, 90]:
    p = nearest_ahead(val, labels_list, ha)
    fdata.report(f"   half-angle {ha:2d} deg", y_val, p)

# ---------- Exercise 4: big airports first ----------
# "Nearest" ignores that big airports get far more flights. Penalise small
# airports: score = distance / (planes that landed there in TRAIN + 1) ** a.
# Popularity comes from train only, so val stays honest.
pop = train.drop_duplicates("hex").label.value_counts()


def big_ahead(df, airports, half_angle=20.0, a=0.5, k=3, chunk=4000):
    codes = airports.code.to_numpy()
    a_lat, a_lon = airports.lat.to_numpy(), airports.lon.to_numpy()
    w = (airports.code.map(pop).fillna(0).to_numpy() + 1) ** a
    hdg = fdata.heading(df)
    lat, lon = df.lat.to_numpy(), df.lon.to_numpy()
    out = np.empty((len(df), k), dtype=object)
    for s in range(0, len(df), chunk):
        e = min(s + chunk, len(df))
        d = fdata.haversine_km(lat[s:e, None], lon[s:e, None], a_lat[None, :], a_lon[None, :])
        b = fdata.bearing_deg(lat[s:e, None], lon[s:e, None], a_lat[None, :], a_lon[None, :])
        off = np.abs(fdata.angle_diff_deg(b, hdg[s:e, None]))
        score = np.where(off <= half_angle, d / w[None, :], 1e9 + d)
        out[s:e] = codes[np.argsort(score, axis=1)[:, :k]]
    return out


print("\nbig airports first, distance / (train planes + 1)^a:")
for a in [0.25, 0.5, 1.0]:
    p = big_ahead(val, all_airports, 20, a)
    r = fdata.report(f"   a = {a}", y_val, p)
    if a == 0.5:
        r["model"] = "big airport ahead (+-20 deg, a=0.5), all airports"
        results.append(r)
        pred_big = p

# ---------- Exercise 5: accuracy by minutes to landing (analysis only) ----------
bins = [0, 10, 20, 30, 45, 60, 90, 120]
val_bin = pd.cut(val.t_to_land_min, bins)
tab = pd.DataFrame({
    "rows": val.groupby(val_bin, observed=True).size(),
    "nearest_ahead_top1": pd.Series(pred_all[:, 0] == y_val).groupby(val_bin.values, observed=True).mean(),
    "big_ahead_top1": pd.Series(pred_big[:, 0] == y_val).groupby(val_bin.values, observed=True).mean(),
    "airline_top1": pd.Series(np.array([airline_guess(a)[0] for a in val.airline]) == y_val)
    .groupby(val_bin.values, observed=True).mean(),
})
print("\ntop-1 accuracy on val by minutes to landing:")
print((tab.assign(**{c: (tab[c] * 100).round(1) for c in tab.columns if c != "rows"})).to_string())

# ---------- Exercise 7: per-plane accuracy ----------
# Average the rows of each plane first, then average over planes, so every
# flight counts once.
per_plane = (pd.DataFrame({"hex": val.hex.to_numpy(), "ok": pred_big[:, 0] == y_val})
             .groupby("hex").ok.mean())
print(f"\nbig airport ahead: per-row top-1 {np.mean(pred_big[:, 0] == y_val)*100:.1f}%, "
      f"per-plane top-1 {per_plane.mean()*100:.1f}% ({len(per_plane)} planes)")


# ---------- Exercise 8 (harder): mix geometry and airline ----------
# Extra weight for airports where THIS airline's train planes landed.
pair = planes.groupby(["airline", "label"]).size()


def big_airline_ahead(df, airports, half_angle=20.0, a=0.5, b=0.5, k=3, chunk=4000):
    codes = airports.code.to_numpy()
    a_lat, a_lon = airports.lat.to_numpy(), airports.lon.to_numpy()
    w = (airports.code.map(pop).fillna(0).to_numpy() + 1) ** a
    code_index = {c: i for i, c in enumerate(codes)}
    W_air = {}
    for (al, lab), n in pair.items():
        if lab in code_index:
            W_air.setdefault(al, np.ones(len(codes)))[code_index[lab]] = (n + 1) ** b
    hdg = fdata.heading(df)
    lat, lon, al = df.lat.to_numpy(), df.lon.to_numpy(), df.airline.to_numpy()
    out = np.empty((len(df), k), dtype=object)
    ones = np.ones(len(codes))
    for s in range(0, len(df), chunk):
        e = min(s + chunk, len(df))
        d = fdata.haversine_km(lat[s:e, None], lon[s:e, None], a_lat[None, :], a_lon[None, :])
        b_ = fdata.bearing_deg(lat[s:e, None], lon[s:e, None], a_lat[None, :], a_lon[None, :])
        off = np.abs(fdata.angle_diff_deg(b_, hdg[s:e, None]))
        wa = np.stack([W_air.get(x, ones) for x in al[s:e]])
        score = np.where(off <= half_angle, d / (w[None, :] * wa), 1e9 + d)
        out[s:e] = codes[np.argsort(score, axis=1)[:, :k]]
    return out


print("\nbig airport ahead x airline weight (n_airline_planes + 1)^b:")
for b in [0.5, 1.0]:
    p = big_airline_ahead(val, all_airports, 20, 0.5, b)
    r = fdata.report(f"   b = {b}", y_val, p)
    if b == 0.5:
        r["model"] = "big + airline ahead (+-20 deg, a=0.5, b=0.5)"
        results.append(r)

print("\nsame rule (a=0.5, b=0.5) with a wider cone:")
for ha in [20, 45, 60, 90, 180]:
    p = big_airline_ahead(val, all_airports, ha, 0.5, 0.5)
    r = fdata.report(f"   half-angle {ha:3d} deg", y_val, p)
    if ha == 60:
        r["model"] = "big + airline ahead (+-60 deg, a=0.5, b=0.5)"
        results.append(r)

pd.DataFrame(results).to_csv(fdata.out_dir(__file__) / "02_results.csv", index=False)
print(f"\ndone in {time.time()-t0:.0f} s")
