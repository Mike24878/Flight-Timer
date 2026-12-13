"""Lesson 01 solutions: load, explore and plot the flight data.

Run from anywhere:  python lesson01_explore.py
Plots go to ./out/ next to this file (or to $FT_OUT).
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "common"))
import fdata  # noqa: E402

import matplotlib
matplotlib.use("Agg")  # draw to files, no window needed
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.neighbors import KNeighborsClassifier

t0 = time.time()
DATA = fdata.find_data_dir()
OUT = fdata.out_dir(__file__)
print("data folder:", DATA)

# ---------- Exercise 1: load ----------
train = fdata.load_split("train")
val = fdata.load_split("val")
test = fdata.load_split("test")
for name, df in [("train", train), ("val", val), ("test", test)]:
    print(f"{name:5s} rows {len(df):7,d}  planes {df.hex.nunique():5,d}  destinations {df.label.nunique():4d}")

print("\ncolumn types:\n", train.dtypes.to_string())
print("\nfirst rows:\n", train.head(3).T.to_string())

# ---------- Exercise 2: missing values ----------
print("\nshare of empty cells per column (train):")
print((train.isna().mean() * 100).round(1).to_string())

print("\nnumeric summary (train):")
print(train[["alt_ft", "gs_kt", "vrate_fpm", "track_now", "turn_rate", "t_to_land_min"]]
      .describe().round(1).to_string())

# The "NA" trap: Namibia's country code is NA, and pandas reads the text NA
# as "missing" unless you tell it not to.
raw = pd.read_csv(DATA / "airports.csv")
safe = fdata.load_table("airports")
print("\nairports with iso_country missing: default read_csv", int(raw.iso_country.isna().sum()),
      "| keep_default_na=False", int(safe.iso_country.isna().sum()),
      "| Namibia rows:", int((safe.iso_country == "NA").sum()))

# ---------- Exercise 3: odd values ----------
odd = train[train.vrate_fpm.abs() > 10000]
print(f"\nrows with |vrate_fpm| > 10000: {len(odd)} from {odd.hex.nunique()} planes")
print(f"rows with gs_kt > 700: {(train.gs_kt > 700).sum()} from {train.loc[train.gs_kt > 700, 'hex'].nunique()} planes")
print("1st / 99th percentile of vrate_fpm:", train.vrate_fpm.quantile([0.01, 0.99]).tolist())
print("1st / 99th percentile of turn_rate:", train.turn_rate.quantile([0.01, 0.99]).round(1).tolist())

# ---------- Exercise 4 + 5: class balance and the long-tail plot ----------
counts = train.label.value_counts()
planes_per_label = train.groupby("label").hex.nunique().sort_values(ascending=False)
print("\ntop 10 destinations in train (rows, planes):")
print(pd.DataFrame({"rows": counts, "planes": planes_per_label}).sort_values("rows", ascending=False)
      .head(10).to_string())
cum = counts.cumsum() / counts.sum()
for k in [1, 10, 20, 50, 100]:
    print(f"top {k:3d} destinations cover {cum.iloc[k-1]*100:5.1f}% of train rows")
print("destinations with <= 20 train rows:", int((counts <= 20).sum()), "of", len(counts))
print("destinations with only 1 plane in train:", int((planes_per_label == 1).sum()))
print("val rows whose label never appears in train:", f"{(~val.label.isin(counts.index)).mean()*100:.1f}%")

fig, ax = plt.subplots(figsize=(8, 4))
ax.plot(np.arange(1, len(counts) + 1), counts.values)
ax.set_yscale("log")
ax.set_xlabel("destination rank")
ax.set_ylabel("train rows (log scale)")
ax.set_title("The long tail: rows per destination")
fig.tight_layout()
fig.savefig(OUT / "01_long_tail.png", dpi=120)

# ---------- Exercise 6: map ----------
top5 = counts.index[:5]
fig, ax = plt.subplots(figsize=(11, 5))
ax.scatter(train.lon, train.lat, s=0.2, c="lightgray", label="all rows")
for code in top5:
    d = train[train.label == code]
    ax.scatter(d.lon, d.lat, s=1, label=code)
ap = fdata.load_table("airports_in_labels").set_index("code")
for code in top5:
    ax.plot(ap.loc[code, "lon"], ap.loc[code, "lat"], "k*", ms=12)
ax.set_xlabel("lon")
ax.set_ylabel("lat")
ax.legend(markerscale=8, loc="lower left")
ax.set_title("Train rows, coloured by destination (top 5); stars = the airports")
fig.tight_layout()
fig.savefig(OUT / "01_map_top5.png", dpi=120)

# ---------- Exercise 7: one flight ----------
one = train[train.hex == train.hex.value_counts().index[0]].sort_values("time_utc")
print(f"\nlongest-tracked train plane: {one.hex.iloc[0]} {one.callsign.iloc[0]} -> {one.label.iloc[0]}, "
      f"{len(one)} rows")
fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4))
a1.plot(one.lon, one.lat, ".-")
a1.plot(ap.loc[one.label.iloc[0], "lon"], ap.loc[one.label.iloc[0], "lat"], "k*", ms=12)
a1.set_xlabel("lon")
a1.set_ylabel("lat")
a2.plot(one.time_utc, one.alt_ft, ".-")
start = one[one.vrate_fpm < -500].time_utc.min()
a2.axvline(start, color="r", ls="--", label="first vrate < -500")
a2.legend()
a2.set_ylabel("alt_ft")
fig.autofmt_xdate()
fig.tight_layout()
fig.savefig(OUT / "01_one_flight.png", dpi=120)

# ---------- Extra: altitude vs minutes to landing ----------
s = train.sample(20000, random_state=0)
fig, ax = plt.subplots(figsize=(7, 4))
ax.scatter(s.t_to_land_min, s.alt_ft, s=1, alpha=0.3)
ax.set_xlabel("t_to_land_min (analysis only!)")
ax.set_ylabel("alt_ft")
fig.tight_layout()
fig.savefig(OUT / "01_alt_vs_time.png", dpi=120)
print("\ncorrelation alt_ft vs t_to_land_min:", round(train.alt_ft.corr(train.t_to_land_min), 3))

# ---------- Exercise 8: why t_to_land_min is a leak ----------
# t_to_land_min is almost the same number as the distance from the plane to
# its TRUE destination. So it secretly tells the model how far away the
# answer is - a fact only the future knows. In the app you will never have it.
lab = train.label.map(ap["lat"]), train.label.map(ap["lon"])
dist_km = fdata.haversine_km(train.lat, train.lon, lab[0], lab[1])
print("correlation of t_to_land_min with distance to the true destination:",
      round(float(np.corrcoef(dist_km, train.t_to_land_min)[0, 1]), 3))

# ---------- Exercise 9: why we split by plane ----------
# A k-nearest-neighbour model on a few raw numbers. Compare a WRONG split
# (rows shuffled, so the same plane is in both halves) with the real split.
feats = ["lat", "lon", "alt_ft", "gs_kt", "track_now"]


def knn_score(tr, te, cols=feats):
    X_tr, X_te = tr[cols].to_numpy(float), te[cols].to_numpy(float)
    mu, sd = X_tr.mean(0), X_tr.std(0)
    m = KNeighborsClassifier(n_neighbors=1).fit((X_tr - mu) / sd, tr.label)
    return (m.predict((X_te - mu) / sd) == te.label.to_numpy()).mean()


rng = np.random.default_rng(0)
shuffled = train.sample(frac=1, random_state=0)
cut = int(0.8 * len(shuffled))
wrong = knn_score(shuffled.iloc[:cut], shuffled.iloc[cut:])
right = knn_score(train, val)
print(f"\n1-nearest-neighbour, rows shuffled (same planes in both halves): {wrong*100:.1f}% top-1")
print(f"1-nearest-neighbour, real split (val planes never seen):        {right*100:.1f}% top-1")
leaky = knn_score(train, val, feats + ["t_to_land_min"])
print(f"1-nearest-neighbour, real split, PLUS t_to_land_min (cheating): {leaky*100:.1f}% top-1")
print("hex overlap train/val:", len(set(train.hex) & set(val.hex)),
      " train/test:", len(set(train.hex) & set(test.hex)))

# ---------- Exercise 10: origin ----------
has_o = train[train.origin.notna()]
print(f"\nrows with an origin: {len(has_o)/len(train)*100:.1f}%; "
      f"planes with an origin: {train.groupby('hex').origin.apply(lambda s: s.notna().any()).mean()*100:.1f}%")
print(f"rows where origin == label (back where it started): {(has_o.origin == has_o.label).mean()*100:.1f}%")
print("share of rows with an origin, by minutes to landing:")
print((train.origin.notna().groupby(pd.cut(train.t_to_land_min, [0, 15, 30, 60, 120]), observed=True)
       .mean() * 100).round(1).to_string())

# ---------- Exercise 10b: GroupKFold vs KFold ----------
from sklearn.model_selection import GroupKFold, KFold  # noqa: E402

sub = train.sample(30000, random_state=1).reset_index(drop=True)


def cv(splitter, **kw):
    accs = []
    for tr_i, te_i in splitter.split(sub, **kw):
        accs.append(knn_score(sub.iloc[tr_i], sub.iloc[te_i]))
    return np.mean(accs)


print(f"\n1-NN, 5-fold KFold(shuffle) on 30,000 sampled train rows: {cv(KFold(5, shuffle=True, random_state=0))*100:.1f}%")
print(f"1-NN, 5-fold GroupKFold by hex on the same rows:          {cv(GroupKFold(5), groups=sub.hex)*100:.1f}%")

print(f"\nplots written to {OUT}")
print(f"done in {time.time()-t0:.0f} s")
