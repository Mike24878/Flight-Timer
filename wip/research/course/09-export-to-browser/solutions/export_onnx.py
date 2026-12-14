"""Lesson 09 solution: export a lesson 06 model to dest.onnx + dest.json (browser contract v1).

  python3 export_onnx.py                                  # model from lesson 06 out/geo.pt
  python3 export_onnx.py --model some.pt --out out/

Then run check_contract.py on the out folder before you copy the two files to site/model/.
"""
import argparse, json, sys
from pathlib import Path
import torch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "../../06-first-neural-network/solutions"))
from common import load_model, NUM_FEATURES, FEATURES  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--model", default=str(HERE / "../../06-first-neural-network/solutions/out/geo.pt"))
ap.add_argument("--out", default=str(HERE / "out"))
ap.add_argument("--opset", type=int, default=17)
args = ap.parse_args()

model, meta = load_model(args.model)
model.eval()                       # turns dropout off: very important before export
assert meta["features"] == FEATURES, "this exporter expects the lesson 06 feature order"

# A model without embeddings does not need the two index columns, so we do not ask for them.
inputs = FEATURES if meta["use_emb"] else NUM_FEATURES
F = len(inputs)
C = len(meta["classes"])
mean, std = meta["mean"][:F], meta["std"][:F]

out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
dummy = torch.zeros(2, F, dtype=torch.float32)
torch.onnx.export(
    model, (dummy,), str(out / "dest.onnx"),
    input_names=["x"], output_names=["logits"],
    dynamic_axes={"x": {0: "batch"}, "logits": {0: "batch"}},   # any batch size
    opset_version=args.opset,
    dynamo=False,          # the classic exporter: plain ops, no extra packages needed
)

spec = {
    "version": 1,
    "inputs": inputs,
    "classes": meta["classes"],
    "output": "logits",          # the runtime applies softmax
    "mean": [float(v) for v in mean],
    "std": [float(v) for v in std],
}
if meta["use_emb"]:
    spec["vocab"] = {"airline": meta["vocab"]["airline"], "aircraft_type": meta["vocab"]["aircraft_type"]}
(out / "dest.json").write_text(json.dumps(spec))
print(f"wrote {out/'dest.onnx'} ({(out/'dest.onnx').stat().st_size/1024:.0f} KB) and dest.json: F={F} inputs, C={C} classes")
