"""Exercise 5: bake a temperature T into the airport-aware model, so the exported logits are z / T.
  python3 fold_temperature.py ../../06-first-neural-network/solutions/out/geo.pt 0.772 out/geo_T.pt
Then export geo_T.pt as usual and run lesson 08's evaluate.py on it."""
import sys
from pathlib import Path
import torch

src, T, dst = sys.argv[1], float(sys.argv[2]), sys.argv[3]
ck = torch.load(src, map_location="cpu")
st = ck["state"]
if ck["meta"].get("arch") == "geo":
    last = max(int(k.split(".")[1]) for k in st if k.startswith("pair_out.") and k.endswith(".weight"))
    keys = [f"pair_out.{last}.weight", f"pair_out.{last}.bias", "bias"]
else:
    last = max(int(k.split(".")[1]) for k in st if k.startswith("net.") and k.endswith(".weight"))
    keys = [f"net.{last}.weight", f"net.{last}.bias"]
for k in keys:
    st[k] = st[k] / T
ck["meta"]["temperature_folded"] = T
Path(dst).parent.mkdir(parents=True, exist_ok=True)
torch.save(ck, dst)
print(f"divided {keys} by T = {T}; saved {dst}")
