"""Lesson 06 solution: train the first neural network (MLP) and score it on val.

  python3 train_mlp.py                       # embeddings + sqrt class weights (the default)
  python3 train_mlp.py --no-emb              # numbers only (exercise 3)
  python3 train_mlp.py --weights 0           # no class weights (exercise 5)
  python3 train_mlp.py --epochs 3            # quick check

Writes out/mlp.pt (weights + everything needed to rebuild the inputs) and out/mlp_metrics.json.
"""
import argparse, json, time
from pathlib import Path
import numpy as np
import torch
from common import (prepare, DestMLP, GeoDestNet, load_airports, class_weights, train_loop, predict_proba, topk_acc, FEATURES)

ap = argparse.ArgumentParser()
ap.add_argument("--epochs", type=int, default=30)
ap.add_argument("--patience", type=int, default=4)
ap.add_argument("--weights", type=float, default=0.5, help="class-weight power: 0 = none, 0.5 = sqrt, 1 = inverse")
ap.add_argument("--no-emb", action="store_true")
ap.add_argument("--arch", choices=["mlp", "geo"], default="mlp", help="geo = the airport-aware network (part 2)")
ap.add_argument("--emb-air", type=int, default=16, help="airline embedding size")
ap.add_argument("--emb-type", type=int, default=8, help="aircraft-type embedding size")
ap.add_argument("--min-planes", type=int, default=3, help="a category needs this many train planes to get its own index")
ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--frac", type=float, default=1.0, help="share of train rows used per epoch")
ap.add_argument("--hidden", type=int, default=256)
ap.add_argument("--dropout", type=float, default=0.1)
ap.add_argument("--lr", type=float, default=2e-3)
ap.add_argument("--wd", type=float, default=1e-4, help="weight decay")
ap.add_argument("--out", default=str(Path(__file__).resolve().parent / "out"))
ap.add_argument("--name", default=None, help="output file name (default: the arch name)")
args = ap.parse_args()
args.name = args.name or args.arch
torch.set_num_threads(2)  # small model: more threads do not help, and they slow down a shared machine

t0 = time.time()
d = prepare(min_planes=args.min_planes)
C = len(d["classes"])
print(f"features F={len(FEATURES)}  classes C={C}  airlines {len(d['vocab']['airline'])}  types {len(d['vocab']['aircraft_type'])}")
print(f"val rows whose destination never appears in train: {np.mean(d['yva'] < 0):.1%}")

# context: the dumbest baseline (always the most common train destination)
print(f"baseline 'always {d['classes'][0]}': val top-1 {np.mean(d['yva'] == 0):.3f}")

torch.manual_seed(args.seed)
if args.arch == "mlp":
    model = DestMLP(C, len(d["vocab"]["airline"]), len(d["vocab"]["aircraft_type"]),
                    hidden=args.hidden, dropout=args.dropout, use_emb=not args.no_emb,
                    emb_air=args.emb_air, emb_type=args.emb_type)
else:
    ap_ll = load_airports()
    model = GeoDestNet([ap_ll[c] for c in d["classes"]], d["mean"], d["std"],
                       len(d["vocab"]["airline"]), len(d["vocab"]["aircraft_type"]), use_emb=not args.no_emb,
                       hidden=args.hidden, dropout=args.dropout, emb_air=args.emb_air, emb_type=args.emb_type)
print("parameters:", sum(p.numel() for p in model.parameters()))
w = class_weights(d["ytr"], C, power=args.weights) if args.weights > 0 else None
hist = train_loop(model, d["Xtr"], d["ytr"], d["Xva"], d["yva"], weights=w,
                  epochs=args.epochs, patience=args.patience, lr=args.lr, wd=args.wd, seed=args.seed, frac=args.frac)

P = predict_proba(model, d["Xva"])
top1, top3, top5 = (topk_acc(P, d["yva"], k) for k in (1, 3, 5))
pred = P.argmax(1)
n_pred_classes = len(set(pred.tolist()))
# macro recall over val classes that exist in train: each destination counts the same
ok = d["yva"] >= 0
rec = [np.mean(pred[ok][d["yva"][ok] == c] == c) for c in np.unique(d["yva"][ok])]
m = dict(name=args.name, val_top1=top1, val_top3=top3, val_top5=top5, macro_recall=float(np.mean(rec)),
         distinct_predicted=n_pred_classes, epochs_run=len(hist), best_epoch=int(np.argmin([h[2] for h in hist]) + 1),
         best_val_loss=float(min(h[2] for h in hist)), weights_power=args.weights, embeddings=not args.no_emb,
         seconds=round(time.time() - t0, 1))
print(json.dumps(m, indent=1))

out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
torch.save({"state": model.state_dict(),
            "meta": {"arch": args.arch, "features": FEATURES, "classes": d["classes"], "vocab": d["vocab"],
                     "mean": d["mean"].tolist(), "std": d["std"].tolist(), "hidden": args.hidden, "dropout": args.dropout,
                     "use_emb": not args.no_emb,
                     "emb_air": args.emb_air, "emb_type": args.emb_type}}, out / f"{args.name}.pt")
(out / f"{args.name}_metrics.json").write_text(json.dumps(m, indent=1))
(out / f"{args.name}_history.json").write_text(json.dumps(hist))
