"""Exercise 3: break dest.json in five ways and see which ones the checker catches.
  python3 break_json.py out/ --torch-model ../../06-first-neural-network/solutions/out/geo.pt"""
import argparse, json, shutil, subprocess, sys, tempfile
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("folder")
ap.add_argument("--torch-model", default=None)
args = ap.parse_args()
src = Path(args.folder)
base = json.loads((src / "dest.json").read_text())
checker = Path(__file__).resolve().parent / "check_contract.py"


def swap_latlon(d):
    i, j = d["inputs"].index("lat"), d["inputs"].index("lon")
    d["inputs"][i], d["inputs"][j] = d["inputs"][j], d["inputs"][i]


breaks = {
    "a swap lat/lon in inputs": swap_latlon,
    "b std x 2": lambda d: d.update(std=[2 * v for v in d["std"]]),
    "c unknown input name": lambda d: d["inputs"].__setitem__(0, "hour_sin"),
    "d delete vocab": lambda d: d.pop("vocab", None),
    "e reverse classes": lambda d: d["classes"].reverse(),
}
for name, fn in breaks.items():
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        shutil.copy(src / "dest.onnx", tmp / "dest.onnx")
        d = json.loads(json.dumps(base)); fn(d)
        (tmp / "dest.json").write_text(json.dumps(d))
        cmd = [sys.executable, str(checker), str(tmp)] + (["--torch-model", args.torch_model] if args.torch_model else [])
        r = subprocess.run(cmd, capture_output=True, text=True)
        fails = [l[6:] for l in r.stdout.splitlines() if l.startswith("FAIL")]
        acc = [l for l in r.stdout.splitlines() if l.startswith("onnxruntime on val")]
        print(f"{name:26s} exit {r.returncode}  {acc[0] if acc else '(did not get to run)'}")
        for f in fails:
            print(f"{'':28s}FAIL {f}")
        if r.returncode and not fails:
            print(f"{'':28s}crashed: {r.stderr.strip().splitlines()[-1] if r.stderr.strip() else ''}")
