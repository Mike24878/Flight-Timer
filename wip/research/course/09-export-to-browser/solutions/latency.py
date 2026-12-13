"""Exercise 4: how long does one onnxruntime call take?  python3 latency.py out/"""
import json, sys, time
from pathlib import Path
import numpy as np
import onnxruntime as ort

folder = Path(sys.argv[1])
F = len(json.loads((folder / "dest.json").read_text())["inputs"])
so = ort.SessionOptions()
so.intra_op_num_threads = 1      # one thread, closer to a phone browser
sess = ort.InferenceSession(str(folder / "dest.onnx"), so, providers=["CPUExecutionProvider"])
rng = np.random.default_rng(0)
for n in (1, 50):
    x = rng.standard_normal((n, F)).astype(np.float32)
    sess.run(None, {"x": x})                          # warm-up
    ts = []
    for _ in range(200):
        t0 = time.perf_counter(); sess.run(None, {"x": x}); ts.append(time.perf_counter() - t0)
    print(f"batch {n:3d}: median {np.median(ts) * 1000:.2f} ms per call")
print("(Python onnxruntime, 1 thread, on this machine; ONNX Runtime Web in a phone browser is a different engine: measure there too.)")
