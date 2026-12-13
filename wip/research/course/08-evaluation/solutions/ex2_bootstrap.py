"""Exercise 2: bootstrap interval of val top-1, resampling rows vs resampling planes.
  python3 ex2_bootstrap.py ../../06-first-neural-network/solutions/out/geo.pt"""
import sys
from pathlib import Path
import numpy as np
import torch
sys.path.insert(0, str(Path(__file__).resolve().parent / "../../06-first-neural-network/solutions"))
from common import load, load_model, inputs_for, encode_labels, predict_logits  # noqa: E402

model, meta = load_model(sys.argv[1])
df = load("val")
pred = predict_logits(model, inputs_for(df, meta)).argmax(1)
hit = (pred == encode_labels(df, meta["classes"])).astype(float)
rng = np.random.default_rng(0)
rows = [hit[rng.integers(0, len(hit), len(hit))].mean() for _ in range(1000)]
_, pi = np.unique(df.hex.to_numpy(), return_inverse=True)
hp, rp = np.bincount(pi, weights=hit), np.bincount(pi)
planes = []
for _ in range(1000):
    k = rng.integers(0, len(hp), len(hp))
    planes.append(hp[k].sum() / rp[k].sum())
print(f"top-1 {hit.mean():.3f}")
print(f"95% interval, resampling rows:   {np.percentile(rows, 2.5):.3f} - {np.percentile(rows, 97.5):.3f}")
print(f"95% interval, resampling planes: {np.percentile(planes, 2.5):.3f} - {np.percentile(planes, 97.5):.3f}")
acc = hp / rp
print(f"planes with every row right: {np.mean(acc == 1):.1%}, every row wrong: {np.mean(acc == 0):.1%}, "
      f"in between: {np.mean((acc > 0) & (acc < 1)):.1%}")
