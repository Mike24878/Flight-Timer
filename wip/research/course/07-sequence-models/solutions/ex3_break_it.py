"""Exercise 3: build val sequences, check them, then build a leaking version and watch the check fail."""
import sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent / "../../06-first-neural-network/solutions"))
from common import prepare  # noqa: E402
import sequences  # noqa: E402

d = prepare()
df, Z = d["val"], d["Xva"]
S, seg, pos = sequences.build_sequences(df, Z, 8)
print("shape", S.shape, "check:", sequences.check_no_leakage(df, S, seg, pos, 8))
print("first row of a segment, valid flags:", S[np.where(pos == 0)[0][0], :, -1])
print("a row with full history, dt (x10 min):", np.round(S[np.where(pos >= 7)[0][0], :, -4], 3))

# the broken version: look FORWARD instead of back
t = sequences.minutes(df)
n = len(df)
lag = 1
src = np.arange(n) + lag                     # <- the bug
ok = src < n
rows, j = np.where(ok)[0], src[ok]
same_seg = seg[j] == seg[rows]
print(f"broken version: {np.sum(same_seg & (t[j] > t[rows]))} rows would use a fix from the future")
try:
    assert np.all(t[j][same_seg] <= t[rows][same_seg]), "a sequence used a future fix"
except AssertionError as e:
    print("check fails as it should:", e)
