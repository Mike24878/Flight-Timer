"""Exercise 1: planes, callsigns, labels and flight segments in train."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent / "../../06-first-neural-network/solutions"))
from common import load  # noqa: E402
from sequences import segment_ids  # noqa: E402

for split in ["train", "val", "test"]:
    df = load(split)
    g = df.groupby("hex")
    seg = segment_ids(df)
    mixed = df.groupby(seg).label.nunique()
    print(f"{split}: {df.hex.nunique()} planes, {(g.label.nunique() > 1).sum()} with >1 label, "
          f"{(g.callsign.nunique() > 1).sum()} with >1 callsign, {len(mixed)} segments, "
          f"{(mixed > 1).sum()} segments with >1 label")
