"""Lesson 07: rebuild short fix sequences per plane from the rows, WITHOUT leakage.

Rules
1. Only rows of the same plane AND the same flight: same hex, same callsign, and no gap
   longer than 10 minutes (one hex can fly several legs; the label must NEVER be used to split).
2. Only the past: for the row at time t we use fixes with time <= t. Never later ones.
3. Normalisation statistics come from train only (we reuse the lesson 06 mean/std).
"""
import sys
from pathlib import Path
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent / "../../06-first-neural-network/solutions"))
from common import NUM_FEATURES  # noqa: E402

GAP_MIN = 10.0


def segment_ids(df):
    """One id per flight segment. df must be sorted by hex, t (common.load does that)."""
    new = (
        (df["hex"] != df["hex"].shift())
        | (df["callsign"] != df["callsign"].shift())
        | (df["t"].diff().dt.total_seconds() / 60 > GAP_MIN)
    )
    return new.cumsum().to_numpy()


def minutes(df):
    """Time of each row in minutes since the first row. Uses total_seconds(), which works whatever
    unit pandas stores the timestamps in (pandas 3 may use seconds or microseconds, not nanoseconds,
    so astype('int64') / 6e10 would silently be wrong)."""
    return ((df["t"] - df["t"].min()).dt.total_seconds() / 60).to_numpy()


STEP_FEATURES = NUM_FEATURES + ["dt_10min", "dnorth_100km", "deast_100km", "valid"]


def build_sequences(df, Z, n_steps=8):
    """Return S with shape [rows, n_steps, len(STEP_FEATURES)] (float32).

    Z is the normalised snapshot matrix of the same df (lesson 06). For row i, step n_steps-1
    is row i itself, step n_steps-2 the fix before it, and so on. Steps before the start of
    the segment are left as zeros with valid = 0 (left padding)."""
    seg = segment_ids(df)
    t = minutes(df)
    lat = df["lat"].to_numpy(); lon = df["lon"].to_numpy()
    n, k = len(df), len(NUM_FEATURES)
    S = np.zeros((n, n_steps, k + 4), dtype=np.float32)
    # position of each row inside its segment: 0, 1, 2, ...
    pos = df.groupby(seg).cumcount().to_numpy()
    for lag in range(n_steps):                              # lag 0 = the row itself
        src = np.arange(n) - lag
        ok = pos >= lag                                     # that past fix exists in the same segment
        j = src[ok]
        rows = np.where(ok)[0]
        step = n_steps - 1 - lag
        S[rows, step, :k] = Z[j, :k]
        S[rows, step, k] = (t[rows] - t[j]) / 10.0          # how long ago, in units of 10 min
        S[rows, step, k + 1] = (lat[j] - lat[rows]) * 111.2 / 100           # km north of now / 100
        S[rows, step, k + 2] = ((lon[j] - lon[rows] + 180) % 360 - 180) * 111.2 * np.cos(np.radians(lat[rows])) / 100
        S[rows, step, k + 3] = 1.0
    return S, seg, pos


def check_no_leakage(df, S, seg, pos, n_steps):
    """Hard checks: every used fix is from the same segment and not later than the row."""
    t = minutes(df)
    n = len(df)
    for lag in range(n_steps):
        ok = pos >= lag
        rows = np.where(ok)[0]
        j = rows - lag
        assert np.all(seg[j] == seg[rows]), "a sequence crossed into another flight"
        assert np.all(t[j] <= t[rows] + 1e-9), "a sequence used a future fix"
        assert np.all(df["hex"].to_numpy()[j] == df["hex"].to_numpy()[rows])
    assert np.all(S[:, :, -4] >= -1e-6), "dt must be >= 0 (past only)"
    return True
