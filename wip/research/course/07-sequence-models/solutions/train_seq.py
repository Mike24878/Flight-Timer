"""Lesson 07 solution: add a GRU (or 1-D conv) over the last N fixes and compare with the snapshot model.

  python3 train_seq.py --seq none              # snapshot only = the lesson 06 model (fair baseline, same script)
  python3 train_seq.py --seq gru               # GRU over the last 8 fixes (about 9 minutes)
  python3 train_seq.py --seq gru --steps 16    # about 19 minutes of history
  python3 train_seq.py --seq conv              # 1-D convolution instead of the GRU
  python3 train_seq.py --base mlp ...          # on top of the plain MLP instead of the airport-aware net
"""
import argparse, json, sys, time
from pathlib import Path
import numpy as np
import torch
import torch.nn as nn

sys.path.insert(0, str(Path(__file__).resolve().parent / "../../06-first-neural-network/solutions"))
from common import (prepare, DestMLP, GeoDestNet, load_airports, class_weights, train_loop,  # noqa: E402
                    topk_acc)
from sequences import build_sequences, check_no_leakage, STEP_FEATURES  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--seq", choices=["none", "gru", "conv"], default="gru")
ap.add_argument("--base", choices=["geo", "mlp"], default="geo")
ap.add_argument("--steps", type=int, default=8)
ap.add_argument("--epochs", type=int, default=8)
ap.add_argument("--patience", type=int, default=3)
ap.add_argument("--frac", type=float, default=0.25)
ap.add_argument("--weights", type=float, default=0.5)
ap.add_argument("--emb", action="store_true", help="add airline/type embeddings (off: they did not help in lesson 06)")
ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--out", default=str(Path(__file__).resolve().parent / "out"))
args = ap.parse_args()
torch.set_num_threads(2)
t0 = time.time()


class SeqEncoder(nn.Module):
    """[B, N, D] -> [B, H]: what the last N fixes say, squeezed into H numbers."""

    def __init__(self, kind, d_step, h=32):
        super().__init__()
        self.kind = kind
        if kind == "gru":
            self.rnn = nn.GRU(d_step, h, batch_first=True)
        else:
            self.conv = nn.Sequential(nn.Conv1d(d_step, h, 3, padding=1), nn.ReLU(),
                                      nn.Conv1d(h, h, 3, padding=1), nn.ReLU())

    def forward(self, s):
        if self.kind == "gru":
            _, h = self.rnn(s)                       # state after the newest fix (last step)
            return h[0]
        h = self.conv(s.transpose(1, 2))             # [B, H, N]
        valid = s[:, :, -1].unsqueeze(1)             # padding must not win the max
        return (h - 1e4 * (1 - valid)).max(dim=2).values


class WithSequence(nn.Module):
    """Snapshot model + sequence encoder. The encoder output joins the plane summary."""

    def __init__(self, snap, kind, d_step, h=32):
        super().__init__()
        self.snap, self.enc = snap, SeqEncoder(kind, d_step, h)
        if isinstance(snap, GeoDestNet):
            hid = snap.ctx_in.in_features
            self.mix = nn.Linear(hid + h, hid)
        else:
            hid = snap.net[0].in_features
            snap.net[0] = nn.Linear(hid + h, snap.net[0].out_features)

    def forward(self, inp):
        z, s = inp
        hs = self.enc(s)
        if isinstance(self.snap, GeoDestNet):
            g = self.snap
            ctx = torch.relu(self.mix(torch.cat([g.base.net(g.base.features(z)), hs], 1)))
            h = g.pair_in(g.pair_features(z)) + g.ctx_in(ctx).unsqueeze(1)
            return g.pair_out(h).squeeze(2) + g.bias
        return self.snap.net(torch.cat([self.snap.features(z), hs], 1))


d = prepare()
C = len(d["classes"]); na, nt = len(d["vocab"]["airline"]), len(d["vocab"]["aircraft_type"])
w = class_weights(d["ytr"], C, power=args.weights) if args.weights > 0 else None
torch.manual_seed(args.seed)
if args.base == "geo":
    ll = load_airports()
    snap = GeoDestNet([ll[c] for c in d["classes"]], d["mean"], d["std"], na, nt, use_emb=args.emb)
else:
    snap = DestMLP(C, na, nt, use_emb=args.emb)

seqs = {}
for name, df, Z in [("tr", d["train"], d["Xtr"]), ("va", d["val"], d["Xva"])]:
    S, seg, pos = build_sequences(df, Z, max(args.steps, 1))
    check_no_leakage(df, S, seg, pos, max(args.steps, 1))
    seqs[name] = (Z, S, pos)
    print(f"{name}: {len(S)} rows, {len(np.unique(seg))} flight segments, "
          f"rows with a full {args.steps}-fix history: {np.mean(pos >= args.steps - 1):.1%}  (leakage checks passed)")

if args.seq == "none":
    model = snap
    make_batch = lambda X, idx: torch.from_numpy(X[0][idx])
else:
    model = WithSequence(snap, args.seq, len(STEP_FEATURES))
    make_batch = lambda X, idx: (torch.from_numpy(X[0][idx]), torch.from_numpy(X[1][idx]))
Xtr, Xva = seqs["tr"][:2], seqs["va"][:2]
print("parameters:", sum(p.numel() for p in model.parameters()))
hist = train_loop(model, Xtr, d["ytr"], Xva, d["yva"], weights=w, epochs=args.epochs, patience=args.patience,
                  make_batch=make_batch, frac=args.frac, seed=args.seed)

model.eval()
with torch.no_grad():
    n = len(d["yva"])
    P = torch.cat([torch.softmax(model(make_batch(Xva, np.arange(i, min(i + 4096, n)))), 1)
                   for i in range(0, n, 4096)]).numpy()
y = d["yva"]; pos = seqs["va"][2]
m = dict(base=args.base, seq=args.seq, steps=args.steps if args.seq != "none" else 0, emb=args.emb,
         val_top1=topk_acc(P, y, 1), val_top3=topk_acc(P, y, 3), best_epoch=int(np.argmin([h[2] for h in hist]) + 1),
         best_val_loss=float(min(h[2] for h in hist)), seconds=round(time.time() - t0, 1))
# split the score by how much history the row has (pos = index of the row inside its flight segment)
for lo, hi in [(0, 1), (1, 4), (4, 8), (8, 10_000)]:
    sel = (pos >= lo) & (pos < hi)
    m[f"top1_fixes_before_{lo}_{hi - 1 if hi < 10_000 else 'plus'}"] = round(topk_acc(P[sel], y[sel], 1), 3)
    m[f"rows_{lo}_{hi - 1 if hi < 10_000 else 'plus'}"] = int(sel.sum())
print(json.dumps(m, indent=1))
out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
(out / f"seq_{args.base}_{args.seq}_{m['steps']}.json").write_text(json.dumps(m, indent=1))
