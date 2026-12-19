"""Builds the contract v2 dummy models the browser test serves (run: python3 tests/fixtures/model2/make_dummy2.py).

dest.onnx/dest.json: version 2, 7 inputs (lat, lon, alt_ft as in ../model, plus utc_sin, age_h, h10_missing, origin_idx with zero weight), temperature 2:
  a plane at lat 50, lon 5, 10,000 ft gets logits [2, 0, -2], divided by 2 -> CDG 67 %, FRA 24 %, AMS 9 %.
eta.onnx/eta.json: version 2, output "quantiles" [0.1, 0.5, 0.9], inputs alt_ft, dest_idx, utc_hour, cond:known, hist:known_10 (all weight 0);
  the three columns are the constants 24, 17, 20 minutes (deliberately not in order): the app must show "about 20 min (17-24)".
"""
import json
from pathlib import Path
import numpy as np, onnx
from onnx import helper, TensorProto, numpy_helper
import onnxruntime as ort
HERE = Path(__file__).resolve().parent
def make(name, F, C, W, b, out):
    g = helper.make_graph([helper.make_node("Gemm", ["x", "W", "b"], [out])], name, [helper.make_tensor_value_info("x", TensorProto.FLOAT, ["batch", F])],
                          [helper.make_tensor_value_info(out, TensorProto.FLOAT, ["batch", C])], [numpy_helper.from_array(W.astype(np.float32), "W"), numpy_helper.from_array(b.astype(np.float32), "b")])
    m = helper.make_model(g, opset_imports=[helper.make_opsetid("", 17)], producer_name="flight-timer-tests"); m.ir_version = 8; onnx.checker.check_model(m); return m
W = np.zeros((7, 3)); W[:3, :3] = 2 * np.eye(3)
dest = {"version": 2, "inputs": ["lat", "lon", "alt_ft", "utc_sin", "age_h", "h10_missing", "origin_idx"], "classes": ["CDG", "FRA", "AMS"], "output": "logits", "temperature": 2,
        "mean": [45.0, 5.0, 20000.0, 0, 0, 0, 0], "std": [5.0, 10.0, 10000.0, 1, 1, 1, 1], "vocab": {"origin": ["<unk>", "FRA"]}}
onnx.save(make("dummy_dest2", 7, 3, W, np.zeros(3), "logits"), str(HERE / "dest.onnx")); (HERE / "dest.json").write_text(json.dumps(dest) + "\n")
eta = {"version": 2, "kind": "minutes_to_land", "inputs": ["alt_ft", "dest_idx", "utc_hour", "cond:known", "hist:known_10"], "classes": ["CDG", "FRA", "AMS"], "output": "quantiles",
       "quantiles": [0.1, 0.5, 0.9], "point_estimate_column": 1, "mean": [0] * 5, "std": [1] * 5, "max_minutes": 120}
onnx.save(make("dummy_eta2", 5, 3, np.zeros((5, 3)), np.array([24.0, 17.0, 20.0]), "minutes"), str(HERE / "eta.onnx")); (HERE / "eta.json").write_text(json.dumps(eta) + "\n")
s = ort.InferenceSession(str(HERE / "eta.onnx"), providers=["CPUExecutionProvider"]); y = s.run(None, {"x": np.zeros((1, 5), np.float32)})[0]; assert y.shape == (1, 3) and y.tolist() == [[24.0, 17.0, 20.0]]
s = ort.InferenceSession(str(HERE / "dest.onnx"), providers=["CPUExecutionProvider"]); y = s.run(None, {"x": np.array([[1, 0, -1, 0, 0, 0, 0]], np.float32)})[0]; assert np.allclose(y, [[2, 0, -2]])
print("ok: model2 fixtures written")
