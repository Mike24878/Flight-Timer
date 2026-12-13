"""Exercise 4: are rows with a known origin harder? Compare when they are, and where they go."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent / "../../06-first-neural-network/solutions"))
from common import load  # noqa: E402

tr, df = load("train"), load("val")
known = df.origin.notna().rename("origin_known")
print("minutes to landing:\n", df.groupby(known).t_to_land_min.describe().round(1).to_string())
top20 = set(tr.label.value_counts().index[:20])
rows_per_dest = tr.label.value_counts()
df["dest_train_rows"] = df.label.map(rows_per_dest).fillna(0)
print("\nshare of rows going to a top-20 train airport:\n", df.label.isin(top20).groupby(known).mean().round(3).to_string())
print("\nmedian train rows of the true destination:\n", df.groupby(known).dest_train_rows.median().to_string())
print("\nmedian altitude (ft):\n", df.groupby(known).alt_ft.median().to_string())
