"""Exercise 1: why headings need sin/cos."""
import numpy as np
from common import load

tr = load("train").dropna(subset=["track_avg5"])
plain = (tr.track_now - tr.track_avg5).abs()
circ = ((tr.track_now - tr.track_avg5 + 180) % 360 - 180).abs()
print(f"rows: {len(tr)}")
print(f"plain difference > 180 deg: {(plain > 180).sum()} rows ({(plain > 180).mean():.2%})")
print(f"  of those, the circular difference is at most {circ[plain > 180].max():.1f} deg "
      f"(median {circ[plain > 180].median():.1f})")
r = np.pi / 180
chord = np.hypot(np.sin(tr.track_now * r) - np.sin(tr.track_avg5 * r), np.cos(tr.track_now * r) - np.cos(tr.track_avg5 * r))
print(f"distance between the (sin, cos) points for those rows: median {chord[plain > 180].median():.3f} (max possible 2)")
print("example:", tr.loc[plain > 180, ["track_now", "track_avg5"]].head(3).to_dict("records"))
