"""Builds the dummy model the browser test serves: a 3-class logistic regression on lat, lon, alt_ft.

  python3 tests/fixtures/model/make_dummy.py      # writes dest.onnx + dest.json next to this file, then checks them

Contract v1 (see site/model/README.md): one input "x" float32 [batch, 3], one output float32 [batch, 3], opset 17.
dest.json gives mean/std, so the app feeds (v - mean) / std. The weights are the identity times 2, so after scaling
class k simply scores feature k: high latitude -> CDG, high longitude -> FRA, high altitude -> AMS.
A plane at lat 50, lon 5, 10,000 ft scales to [1, 0, -1], logits [2, 0, -2], probabilities 0.867 / 0.117 / 0.016.
Needs: pip install --user onnx numpy onnxruntime
"""
import json
from pathlib import Path
import numpy as np
import onnx
from onnx import helper, TensorProto, numpy_helper
import onnxruntime as ort

HERE = Path(__file__).resolve().parent
spec = {"version": 1, "inputs": ["lat", "lon", "alt_ft"], "classes": ["CDG", "FRA", "AMS"], "output": "logits",
        "mean": [45.0, 5.0, 20000.0], "std": [5.0, 10.0, 10000.0]}
W = (2 * np.eye(3)).astype(np.float32)          # [F, C]
b = np.zeros(3, dtype=np.float32)
graph = helper.make_graph(
    [helper.make_node("Gemm", ["x", "W", "b"], ["logits"])],
    "dummy_dest",
    [helper.make_tensor_value_info("x", TensorProto.FLOAT, ["batch", 3])],
    [helper.make_tensor_value_info("logits", TensorProto.FLOAT, ["batch", 3])],
    [numpy_helper.from_array(W, "W"), numpy_helper.from_array(b, "b")])
model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], producer_name="flight-timer-tests")
model.ir_version = 8                             # opset 17 belongs to IR version 8; older runtimes refuse newer IR
onnx.checker.check_model(model)
onnx.save(model, str(HERE / "dest.onnx"))
(HERE / "dest.json").write_text(json.dumps(spec) + "\n")

# verify with onnxruntime, building x the way the app does
sess = ort.InferenceSession(str(HERE / "dest.onnx"), providers=["CPUExecutionProvider"])
assert [i.name for i in sess.get_inputs()] == ["x"] and len(sess.get_outputs()) == 1
raw = np.array([[50.0, 5.0, 10000.0], [45.0, 25.0, 20000.0], [40.0, 5.0, 40000.0]])
x = ((raw - np.array(spec["mean"])) / np.array(spec["std"])).astype(np.float32)
y = sess.run(None, {"x": x})[0]
p = np.exp(y - y.max(1, keepdims=True)); p /= p.sum(1, keepdims=True)
assert y.shape == (3, 3) and y.dtype == np.float32
assert [spec["classes"][i] for i in p.argmax(1)] == ["CDG", "FRA", "AMS"], p
assert np.allclose(p[0], [0.8668, 0.1173, 0.0159], atol=1e-3), p[0]
print("ok: dest.onnx + dest.json written and checked with onnxruntime", ort.__version__)
print("row 0 probabilities:", np.round(p[0], 4).tolist())
