"""Exercise 4: plot train and val loss per epoch.  python3 ex4_plot_history.py out/a_history.json out/b_history.json"""
import json, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

fig, ax = plt.subplots(figsize=(6, 4))
for path in sys.argv[1:]:
    h = json.load(open(path))
    ep = [r[0] for r in h]
    name = path.split("/")[-1].replace("_history.json", "")
    ax.plot(ep, [r[1] for r in h], "--", label=f"{name} train")
    ax.plot(ep, [r[2] for r in h], "-o", label=f"{name} val")
ax.set_xlabel("epoch"); ax.set_ylabel("cross-entropy loss"); ax.legend(); fig.tight_layout()
import os
os.makedirs("out", exist_ok=True)
fig.savefig("out/loss_curves.png", dpi=120)
print("saved out/loss_curves.png")
