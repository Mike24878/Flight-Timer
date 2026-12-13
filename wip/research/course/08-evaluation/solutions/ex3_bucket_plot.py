"""Exercise 3: top-1 by minutes to landing for two (or more) eval reports.
  python3 ex3_bucket_plot.py out/eval_mlp_val.json out/eval_geo_val.json"""
import json, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

fig, ax = plt.subplots(figsize=(6, 4))
for path in sys.argv[1:]:
    r = json.load(open(path))
    b = r["by_minutes_to_landing"]
    ax.plot([x["bucket"] for x in b], [x["top1"] for x in b], "o-", label=r["model"])
    print(r["model"], [(x["bucket"], round(x["top1"], 3)) for x in b])
ax.set_xlabel("minutes to landing"); ax.set_ylabel("val top-1"); ax.set_ylim(0, 1); ax.legend()
import os
os.makedirs("out", exist_ok=True)
fig.tight_layout(); fig.savefig("out/top1_by_minutes.png", dpi=120); print("saved out/top1_by_minutes.png")
