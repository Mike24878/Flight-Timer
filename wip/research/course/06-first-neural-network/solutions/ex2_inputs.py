"""Exercise 2: build and check the normalised input matrix."""
import numpy as np
from common import load, build_vocab, raw_matrix, fit_norm, normalise, FEATURES, IDX_FEATURES

tr = load("train")
vocab = {c: build_vocab(tr, c) for c in ["airline", "aircraft_type"]}
X = raw_matrix(tr, vocab)
print("share of NaN per column before:")
for f, v in zip(FEATURES, np.isnan(X).mean(0)):
    if v > 0:
        print(f"  {f:16s} {v:.3%}")
mean, std = fit_norm(X)
Z = normalise(X, mean, std)
print("NaN left after normalise:", int(np.isnan(Z).sum()))
for j, f in enumerate(FEATURES):
    tag = "(index, not scaled)" if f in IDX_FEATURES else ""
    print(f"  {f:18s} mean {Z[:, j].mean():+.3f}  std {Z[:, j].std():.3f} {tag}")
print("vocab sizes:", {k: len(v) for k, v in vocab.items()}, " airline rows mapped to <unk>:",
      f"{(X[:, FEATURES.index('airline_idx')] == 0).mean():.2%}")
