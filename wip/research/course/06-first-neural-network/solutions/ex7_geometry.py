"""Exercise 7: look inside the airport-aware network for one row.  python3 ex7_geometry.py [out/geo.pt]"""
import sys
from pathlib import Path
import numpy as np
import torch
from common import load, load_model, inputs_for

path = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent / "out" / "geo.pt")
model, meta = load_model(path)
va = load("val")
# a row within ~60 nmi of Frankfurt (50.03 N, 8.57 E), heading roughly west (track 225-315)
near = va[(np.hypot(va.lat - 50.03, (va.lon - 8.57) * np.cos(np.radians(50))) < 1.0) & va.track_now.between(225, 315)]
if near.empty:
    sys.exit("no such row in val; pick another airport")
row = near.iloc[[0]]
print(row[["callsign", "lat", "lon", "alt_ft", "vrate_fpm", "track_now", "label"]].to_string(index=False))
x = torch.from_numpy(inputs_for(row, meta))
with torch.no_grad():
    pf = model.pair_features(x)[0].numpy()          # [C, 6]
    p = torch.softmax(model(x), 1)[0].numpy()
dist = pf[:, 0] * 500
ahead = np.where(pf[:, 2] > 0.9)[0]
print(f"\n{len(ahead)} airports almost straight ahead (cos alpha > 0.9); nearest 8:")
for c in ahead[np.argsort(dist[ahead])][:8]:
    print(f"  {meta['classes'][c]}  {dist[c]:6.0f} nmi  cos {pf[c, 2]:+.2f}  sin {pf[c, 3]:+.2f}  p {p[c]:.3f}")
print("\nmodel top 3:", [(meta["classes"][c], round(float(p[c]), 3)) for c in np.argsort(-p)[:3]])
