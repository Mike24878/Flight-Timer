"""Exercise 9 (stretch): add hour of day as sin/cos to the plain MLP (numbers only, no class weights).
Not shippable under contract v1: the runtime cannot compute 'hour' inputs yet."""
import numpy as np
import torch
from common import prepare, DestMLP, train_loop, predict_proba, topk_acc, NUM_FEATURES

torch.set_num_threads(2)
d = prepare()
K = len(NUM_FEATURES)


def hour_cols(df):
    h = (df.t.dt.hour + df.t.dt.minute / 60).to_numpy()
    return np.stack([np.sin(2 * np.pi * h / 24), np.cos(2 * np.pi * h / 24)], 1).astype(np.float32)


for name, extra in [("without hour", False), ("with hour", True)]:
    Xa = np.hstack([d["Xtr"][:, :K], hour_cols(d["train"])]) if extra else d["Xtr"][:, :K]
    Xb = np.hstack([d["Xva"][:, :K], hour_cols(d["val"])]) if extra else d["Xva"][:, :K]
    torch.manual_seed(0)
    m = DestMLP(len(d["classes"]), 1, 1, use_emb=False, n_num=Xa.shape[1])
    train_loop(m, Xa, d["ytr"], Xb, d["yva"], epochs=30, patience=4, log=lambda *_: None)
    P = predict_proba(m, Xb)
    print(f"{name:13s} val top-1 {topk_acc(P, d['yva'], 1):.3f}  top-3 {topk_acc(P, d['yva'], 3):.3f}")
print("train hours (UTC) covered:", sorted(d["train"].t.dt.hour.unique().tolist()),
      " val hours:", sorted(d["val"].t.dt.hour.unique().tolist()))
