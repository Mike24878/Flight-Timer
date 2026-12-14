"""Lesson 08 solution: three leakage experiments. Each trains small MLPs for a few epochs.

  python3 leakage.py              # all three
  python3 leakage.py --only rows  # just experiment A

A. Split rows at random instead of by plane: how much too good does the score look?
B. Feed t_to_land_min (the future) as a feature: how much does it "help"?
C. Time-based check: train only on planes recorded before 2026-12-12, test on val (2026-12-12),
   compared with a same-size random set of train planes.
"""
import argparse, json, sys
from pathlib import Path
import numpy as np
import torch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "../../06-first-neural-network/solutions"))
from common import (prepare, DestMLP, train_loop, predict_proba, topk_acc, NUM_FEATURES)  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--only", choices=["rows", "future", "time"], default=None)
ap.add_argument("--epochs", type=int, default=8)
ap.add_argument("--out", default=str(HERE / "out"))
args = ap.parse_args()
torch.set_num_threads(2)
d = prepare()
C = len(d["classes"])
K = len(NUM_FEATURES)   # numbers only (no embeddings) keeps these experiments simple and quick
R = {"epochs_max": args.epochs}


def fit_score(Xa, ya, Xb, yb, seed=0):
    torch.manual_seed(seed)
    m = DestMLP(C, 1, 1, dropout=0.3, use_emb=False, n_num=Xa.shape[1])
    train_loop(m, Xa, ya, Xb, yb, epochs=args.epochs, patience=3, lr=1e-3, seed=seed, log=lambda *_: None)
    P = predict_proba(m, Xb)
    return round(topk_acc(P, yb, 1), 3), round(topk_acc(P, yb, 3), 3)


tr = d["train"]; X = d["Xtr"][:, :K]; y = d["ytr"]
rng = np.random.default_rng(0)

if args.only in (None, "rows"):
    # A. same train data, two ways to hold out 20 %
    # (early stopping uses the held-out part here, which is a small extra leak; it is the same for both)
    rows = rng.permutation(len(tr)); cut = int(0.8 * len(tr))
    a, b = rows[:cut], rows[cut:]
    R["A_random_rows_holdout"] = fit_score(X[a], y[a], X[b], y[b])
    planes = rng.permutation(np.asarray(tr.hex.unique(), dtype=object))   # plain numpy array: safe to shuffle
    held = set(planes[: len(planes) // 5])
    hb = tr.hex.isin(held).to_numpy()
    R["A_by_plane_holdout"] = fit_score(X[~hb], y[~hb], X[hb], y[hb])
    R["A_val_after_plane_split_train"] = fit_score(X[~hb], y[~hb], d["Xva"][:, :K], d["yva"])
    print("A", R["A_random_rows_holdout"], R["A_by_plane_holdout"])

if args.only in (None, "future"):
    # B. add the forbidden column, normalised with train statistics
    m_, s_ = tr.t_to_land_min.mean(), tr.t_to_land_min.std()
    add = lambda df: ((df.t_to_land_min.to_numpy() - m_) / s_).astype(np.float32)[:, None]
    Xb_tr = np.hstack([X, add(tr)]); Xb_va = np.hstack([d["Xva"][:, :K], add(d["val"])])
    R["B_without_t_to_land"] = fit_score(X, y, d["Xva"][:, :K], d["yva"])
    R["B_with_t_to_land"] = fit_score(Xb_tr, y, Xb_va, d["yva"])
    print("B", R["B_without_t_to_land"], R["B_with_t_to_land"])

if args.only in (None, "time"):
    # C. planes whose LAST row is before 2026-12-12 00:00 UTC (the 12-10 and 12-11 recordings)
    last = tr.groupby("hex").t.max()
    early = set(last[last < "2026-12-12"].index)
    e = tr.hex.isin(early).to_numpy()
    n_planes = len(early)
    others = rng.permutation(np.asarray(tr.hex.unique(), dtype=object))
    same_size = set(others[:n_planes])
    r = tr.hex.isin(same_size).to_numpy()
    R["C_planes_each"] = n_planes
    R["C_rows_early"], R["C_rows_random"] = int(e.sum()), int(r.sum())
    R["C_train_early_days_val"] = fit_score(X[e], y[e], d["Xva"][:, :K], d["yva"])
    R["C_train_random_planes_val"] = fit_score(X[r], y[r], d["Xva"][:, :K], d["yva"])
    print("C", R["C_train_early_days_val"], R["C_train_random_planes_val"])

out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
(out / f"leakage{'_' + args.only if args.only else ''}.json").write_text(json.dumps(R, indent=1))
print(json.dumps(R, indent=1))
