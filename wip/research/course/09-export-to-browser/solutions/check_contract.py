"""Lesson 09 solution: check dest.onnx + dest.json against the browser contract v1,
then run the model with onnxruntime the way the browser will.

  python3 check_contract.py out/                 # folder that holds dest.onnx and dest.json
  python3 check_contract.py out/ --torch-model ../../06-first-neural-network/solutions/out/mlp.pt

It builds the inputs ONLY from dest.json and the raw CSV columns (like the app does from a live
plane), never from the training code, so a mistake in dest.json shows up here.
Exit code 0 = all checks passed.
"""
import argparse, json, math, sys
from pathlib import Path
import numpy as np
import pandas as pd
import onnx
import onnxruntime as ort

HERE = Path(__file__).resolve().parent
DATA = (HERE / "../../../../model/data").resolve()

KNOWN = {"lat", "lon", "alt_ft", "gs_kt", "vrate_fpm", "track_now", "track_avg5", "turn_rate",
         "sin_track_now", "cos_track_now", "sin_track_avg5", "cos_track_avg5",
         "airline_idx", "aircraft_type_idx", "has_origin", "track_avg5_missing", "turn_rate_missing"}

ap = argparse.ArgumentParser()
ap.add_argument("folder")
ap.add_argument("--torch-model", default=None, help="optional: compare outputs with the PyTorch model")
args = ap.parse_args()
folder = Path(args.folder)
problems = []


def check(ok, msg):
    print(("ok    " if ok else "FAIL  ") + msg)
    if not ok:
        problems.append(msg)


spec = json.loads((folder / "dest.json").read_text())
m = onnx.load(str(folder / "dest.onnx"))
onnx.checker.check_model(m)
print("onnx.checker: model is well-formed")

# ---- dest.json
check(spec.get("version") == 1, "version is 1")
inputs, classes = spec.get("inputs", []), spec.get("classes", [])
F, C = len(inputs), len(classes)
check(F > 0 and len(set(inputs)) == F, f"inputs: {F} unique names")
unknown = [n for n in inputs if n not in KNOWN]
check(not unknown, f"every input name is one the runtime knows {unknown if unknown else ''}")
check(C > 0 and len(set(classes)) == C, f"classes: {C} unique codes")
check(all(isinstance(c, str) and len(c) == 3 and c.isalnum() and c.upper() == c for c in classes),
      "every class looks like an IATA code (3 upper-case letters/digits)")
check(spec.get("output") in ("logits", "probs"), f"output is logits or probs ({spec.get('output')})")
for k in ("mean", "std"):
    if k in spec:
        v = spec[k]
        check(len(v) == F and all(isinstance(a, (int, float)) and math.isfinite(a) for a in v), f"{k}: {F} finite numbers")
if "std" in spec:
    check(all(s > 0 for s in spec["std"]), "std > 0 everywhere")
vocab = spec.get("vocab", {})
for name in ("airline", "aircraft_type"):
    if f"{name}_idx" in inputs:
        check(name in vocab and vocab[name][0] == "<unk>", f"vocab.{name} exists and index 0 is '<unk>'")
        if "mean" in spec:
            j = inputs.index(f"{name}_idx")
            check(spec["mean"][j] == 0 and spec["std"][j] == 1, f"{name}_idx passes through scaling (mean 0, std 1)")

# ---- ONNX graph
opsets = {o.domain: o.version for o in m.opset_import}
check(opsets.get("", opsets.get("ai.onnx", 99)) <= 17, f"opset {opsets} <= 17")
check(set(opsets) <= {"", "ai.onnx"}, "no custom op domains")
real_inputs = [i for i in m.graph.input if i.name not in {t.name for t in m.graph.initializer}]
check(len(real_inputs) == 1 and real_inputs[0].name == "x", f"exactly one input named x ({[i.name for i in real_inputs]})")
check(len(m.graph.output) == 1, "exactly one output")
FLOAT = onnx.TensorProto.FLOAT


def shape(v):
    return [d.dim_param or d.dim_value for d in v.type.tensor_type.shape.dim]


xi, yo = real_inputs[0], m.graph.output[0]
check(xi.type.tensor_type.elem_type == FLOAT and len(shape(xi)) == 2 and shape(xi)[1] == F,
      f"input x is float32 [batch, {F}] (got {shape(xi)})")
check(yo.type.tensor_type.elem_type == FLOAT and len(shape(yo)) == 2 and shape(yo)[1] == C,
      f"output is float32 [batch, {C}] (got {shape(yo)})")
print("ops used:", sorted({n.op_type for n in m.graph.node}))
if problems:
    sys.exit(f"\n{len(problems)} PROBLEM(S) before running the model: " + "; ".join(problems))


# ---- build inputs from raw rows exactly as the contract describes, using only dest.json
def feature_rows(df):
    rad = math.pi / 180
    cols = {}
    for n in inputs:
        if n in ("lat", "lon", "alt_ft", "gs_kt", "vrate_fpm", "track_now", "track_avg5", "turn_rate"):
            v = df[n].to_numpy(float)
        elif n.startswith(("sin_", "cos_")):
            base = df[n[4:]].to_numpy(float) * rad
            v = np.sin(base) if n.startswith("sin_") else np.cos(base)
        elif n.endswith("_missing"):
            v = df[n[: -len("_missing")]].isna().to_numpy(float)
        elif n == "has_origin":
            v = df["origin"].notna().to_numpy(float)
        elif n.endswith("_idx"):
            col = n[: -len("_idx")]
            lut = {c: i for i, c in enumerate(vocab.get(col, ["<unk>"]))}
            v = df[col].map(lut).fillna(0).to_numpy(float)
        cols[n] = v
    X = np.stack([cols[n] for n in inputs], 1)
    if "mean" in spec:
        X = (X - np.array(spec["mean"])) / np.array(spec["std"])
    return np.nan_to_num(X, nan=0.0).astype(np.float32)   # missing -> mean -> 0 after scaling


df = pd.read_csv(DATA / "val.csv.gz")
X = feature_rows(df)
sess = ort.InferenceSession(str(folder / "dest.onnx"), providers=["CPUExecutionProvider"])
# run in chunks of 2048 rows (all at once can need several GB for the airport-aware net)
out = np.concatenate([sess.run(None, {"x": X[i:i + 2048]})[0] for i in range(0, len(X), 2048)])
check(out.shape == (len(df), C) and out.dtype == np.float32, f"onnxruntime output shape {out.shape} float32")
check(np.isfinite(out).all(), "all outputs finite")
one = sess.run(None, {"x": X[:1]})[0]
check(np.allclose(one, out[:1], atol=1e-5), "batch of 1 gives the same answer as inside a big batch")
P = out if spec["output"] == "probs" else np.exp(out - out.max(1, keepdims=True))
P = P / P.sum(1, keepdims=True)
lut = {c: i for i, c in enumerate(classes)}
y = df.label.map(lut).fillna(-1).astype(int).to_numpy()
top = np.argsort(-P, 1)
t1 = float(np.mean(top[:, 0] == y)); t3 = float(np.mean([(yy in r) for yy, r in zip(y, top[:, :3])]))
print(f"onnxruntime on val ({len(df)} rows): top-1 {t1:.3f}  top-3 {t3:.3f}")
base = float(df.label.value_counts(normalize=True).iloc[0])
check(t1 > base, f"top-1 beats always guessing the most common val airport ({base:.3f}); "
                 "if not, suspect the input order, mean/std or class order")

if args.torch_model:
    import torch
    sys.path.insert(0, str(HERE / "../../06-first-neural-network/solutions"))
    from common import load_model, inputs_for, predict_logits
    model, meta = load_model(args.torch_model)
    check(classes == meta["classes"], "classes are in the same order as in training")
    check(inputs == meta["features"][:F], "inputs are in the same order as in training")
    if "mean" in spec:
        check(np.allclose(spec["mean"], meta["mean"][:F]) and np.allclose(spec["std"], meta["std"][:F]),
              "mean and std are the training values")
    dv = pd.read_csv(DATA / "val.csv.gz", dtype={"hex": str, "flight_no": str})  # same row order as above
    Xt = inputs_for(dv, meta)[:, :F]
    ref = predict_logits(model, Xt)
    sm = lambda z: (lambda e: e / e.sum(1, keepdims=True))(np.exp(z - z.max(1, keepdims=True)))
    print(f"info  max abs logit difference {float(np.abs(ref - out).max()):.2e}")
    pdiff = float(np.abs(sm(ref) - sm(out)).max())
    check(pdiff < 1e-3, f"onnxruntime probabilities match PyTorch (max abs diff {pdiff:.2e})")
    agree = float(np.mean(ref.argmax(1) == out.argmax(1)))
    check(agree >= 0.999, f"same top-1 class on {agree:.4%} of val rows (need >= 99.9%)")

print("\nALL CHECKS PASSED" if not problems else f"\n{len(problems)} PROBLEM(S): " + "; ".join(problems))
sys.exit(1 if problems else 0)
