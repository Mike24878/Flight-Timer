"""Lesson 08 solution: a full evaluation report for a saved lesson 06 model.

  python3 evaluate.py                                   # val set, model from lesson 06 out/geo.pt
  python3 evaluate.py --model path/to/model.pt
  python3 evaluate.py --split test --final              # ONLY once, at the very end

Prints and saves: top-1/top-3, accuracy by minutes-to-landing, with/without origin,
calibration (ECE + reliability diagram, before and after temperature scaling),
and how far the wrong answers are from the right airport.
t_to_land_min is used ONLY to bucket rows here; the model never sees it.
"""
import argparse, json, sys
from pathlib import Path
import numpy as np
import torch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "../../06-first-neural-network/solutions"))
from common import load, load_model, inputs_for, encode_labels, topk_acc, load_airports, predict_logits  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--model", default=str(HERE / "../../06-first-neural-network/solutions/out/geo.pt"))
ap.add_argument("--split", default="val", choices=["val", "test"])
ap.add_argument("--final", action="store_true", help="required for --split test")
ap.add_argument("--out", default=str(HERE / "out"))
args = ap.parse_args()
if args.split == "test" and not args.final:
    sys.exit("The test set is for the very end. Add --final if you really mean it.")
torch.set_num_threads(2)

model, meta = load_model(args.model)
df = load(args.split)
X = inputs_for(df, meta)
y = encode_labels(df, meta["classes"])
logits = predict_logits(model, X)


def softmax(z, T=1.0):
    z = z / T
    z = z - z.max(1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(1, keepdims=True)


P = softmax(logits)
R = {"model": Path(args.model).name, "split": args.split, "rows": len(df), "planes": int(df.hex.nunique())}
R["top1"], R["top3"] = topk_acc(P, y, 1), topk_acc(P, y, 3)
R["rows_label_unseen_in_train"] = float(np.mean(y < 0))

# ---- 0. how sure are we of top-1? bootstrap over PLANES (rows of one plane are not independent)
hit = (P.argmax(1) == y).astype(float)
codes, plane_idx = np.unique(df.hex.to_numpy(), return_inverse=True)
hits_per_plane = np.bincount(plane_idx, weights=hit); rows_per_plane = np.bincount(plane_idx)
rng0 = np.random.default_rng(0)
boot = []
for _ in range(1000):
    pick = rng0.integers(0, len(codes), len(codes))
    boot.append(hits_per_plane[pick].sum() / rows_per_plane[pick].sum())
R["top1_95pct_interval_by_plane"] = [float(np.percentile(boot, 2.5)), float(np.percentile(boot, 97.5))]

# ---- 1. accuracy by minutes to landing (analysis only)
buckets = [(2, 10), (10, 20), (20, 40), (40, 60), (60, 90), (90, 200)]
R["by_minutes_to_landing"] = []
for lo, hi in buckets:
    s = (df.t_to_land_min >= lo) & (df.t_to_land_min < hi)
    s = s.to_numpy()
    if s.sum() == 0:
        continue
    R["by_minutes_to_landing"].append(dict(bucket=f"{lo}-{hi}", rows=int(s.sum()), planes=int(df.hex[s].nunique()),
                                           top1=topk_acc(P[s], y[s], 1), top3=topk_acc(P[s], y[s], 3)))

# ---- 2. with / without a known origin
for name, s in [("origin_known", df.origin.notna().to_numpy()), ("origin_unknown", df.origin.isna().to_numpy())]:
    R[name] = dict(rows=int(s.sum()), top1=topk_acc(P[s], y[s], 1))


# ---- 3. calibration
def ece(P, y, bins=15):
    conf = P.max(1)
    correct = (P.argmax(1) == y).astype(float)
    edges = np.linspace(0, 1, bins + 1)
    e, table = 0.0, []
    for lo, hi in zip(edges[:-1], edges[1:]):
        s = (conf > lo) & (conf <= hi)
        if s.sum() == 0:
            continue
        gap = abs(correct[s].mean() - conf[s].mean())
        e += s.mean() * gap
        table.append((float((lo + hi) / 2), float(conf[s].mean()), float(correct[s].mean()), int(s.sum())))
    return e, table


R["ece"], table = ece(P, y)

# temperature scaling: fit T on half of the planes, measure on the other half (no peeking)
planes = np.array(sorted(df.hex.unique()))
rng = np.random.default_rng(0)
fit_planes = set(rng.choice(planes, len(planes) // 2, replace=False))
fit = df.hex.isin(fit_planes).to_numpy() & (y >= 0)
held = ~df.hex.isin(fit_planes).to_numpy()


def nll(T, s):
    p = softmax(logits[s], T)
    return -np.mean(np.log(p[np.arange(s.sum()), y[s]] + 1e-12))


Ts = np.exp(np.linspace(np.log(0.3), np.log(5), 120))
T_best = float(Ts[np.argmin([nll(T, fit) for T in Ts])])
R["temperature"] = T_best
R["ece_held_half_before"], _ = ece(P[held], y[held])
P_T = softmax(logits, T_best)
R["ece_held_half_after"], table_T = ece(P_T[held], y[held])
R["top1_held_half_after"] = topk_acc(P_T[held], y[held], 1)   # must not change: T never changes the order

# ---- 4. how wrong are the wrong answers? distance between predicted and true airport
ap_ll = load_airports()
cls = meta["classes"]
pred = P.argmax(1)


def nmi(a, b):
    (la1, lo1), (la2, lo2) = ap_ll[a], ap_ll[b]
    p1, p2, dl = np.radians(la1), np.radians(la2), np.radians(lo2 - lo1)
    c = np.sin(p1) * np.sin(p2) + np.cos(p1) * np.cos(p2) * np.cos(dl)
    return float(np.degrees(np.arccos(np.clip(c, -1, 1))) * 60)   # 1 degree of great circle = 60 nmi


wrong = np.where(pred != y)[0]
dist = np.array([nmi(cls[pred[i]], df.label.iat[i]) for i in wrong])
R["wrong_rows"] = int(len(wrong))
for lim in (30, 50, 100, 300):
    R[f"wrong_within_{lim}nmi"] = float(np.mean(dist <= lim))
R["median_error_nmi_of_wrong"] = float(np.median(dist))
R["top1_if_within_50nmi_counts"] = float(np.mean(np.r_[np.ones(len(df) - len(wrong)), (dist <= 50).astype(float)]))
pairs = {}
for i, dd in zip(wrong, dist):
    if dd <= 100:
        k = (df.label.iat[i], cls[pred[i]])
        pairs[k] = pairs.get(k, 0) + 1
R["nearby_confusions_top10"] = [dict(true=a, predicted=b, rows=n, nmi=round(nmi(a, b)))
                                for (a, b), n in sorted(pairs.items(), key=lambda kv: -kv[1])[:10]]

out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
tag = f"{Path(args.model).stem}_{args.split}"
(out / f"eval_{tag}.json").write_text(json.dumps(R, indent=1))
print(json.dumps(R, indent=1))

try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(5, 5))
    ax.plot([0, 1], [0, 1], "k--", lw=1, label="perfect")
    for tb, lab in [(table, f"raw (ECE {R['ece']:.3f})"), (table_T, f"T={T_best:.2f}, held-out half (ECE {R['ece_held_half_after']:.3f})")]:
        ax.plot([t[1] for t in tb], [t[2] for t in tb], "o-", label=lab)
    ax.set_xlabel("confidence of the top answer"); ax.set_ylabel("share that was right")
    ax.set_title(f"Reliability diagram ({args.split})"); ax.legend(loc="upper left", fontsize=8)
    fig.tight_layout(); fig.savefig(out / f"reliability_{tag}.png", dpi=120)
    print("saved", out / f"reliability_{tag}.png")
except ImportError:
    print("matplotlib not installed: skipped the plot")
