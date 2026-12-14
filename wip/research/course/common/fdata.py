"""Small shared helpers for the Flight Timer ML course (lessons 01-05).

You write most of this yourself in lesson 01; this file is the reference
version that the solution scripts import.

Where the data lives
--------------------
The data files are in wip/model/data/ of the repo. From this file
(wip/research/course/common/fdata.py) that is ../../../model/data.
From a lesson's solutions folder (wip/research/course/NN-name/solutions/)
it is ../../../../model/data.

find_data_dir() tries, in order:
  1. the environment variable FT_DATA (set this in Colab if you like),
  2. the repo location relative to this file,
  3. ./data and /content/data (the usual Colab upload spots).
"""
from __future__ import annotations

import os
from pathlib import Path

import numpy as np
import pandas as pd

EARTH_RADIUS_KM = 6371.0
KM_PER_NM = 1.852


def find_data_dir() -> Path:
    candidates = []
    if os.environ.get("FT_DATA"):
        candidates.append(Path(os.environ["FT_DATA"]))
    here = Path(__file__).resolve().parent
    candidates.append(here.parents[2] / "model" / "data")  # wip/model/data
    candidates += [Path.cwd() / "data", Path("/content/data"), Path.cwd()]
    for c in candidates:
        if (c / "train.csv.gz").exists():
            return c
    raise FileNotFoundError(
        "Could not find train.csv.gz. Set FT_DATA to the folder that holds it. Tried: "
        + ", ".join(str(c) for c in candidates)
    )


def out_dir(script_file: str) -> Path:
    """Folder for plots and other output: FT_OUT if set, else ./out next to the script."""
    d = Path(os.environ["FT_OUT"]) if os.environ.get("FT_OUT") else Path(script_file).resolve().parent / "out"
    d.mkdir(parents=True, exist_ok=True)
    return d


# Columns that are text; everything else is read as a number.
TEXT_COLS = {"split": str, "hex": str, "callsign": str, "airline": str, "flight_no": str,
             "aircraft_type": str, "origin": str, "label": str}


def load_split(name: str, data_dir: Path | None = None) -> pd.DataFrame:
    """Load train / val / test. pandas reads .gz files directly."""
    data_dir = data_dir or find_data_dir()
    df = pd.read_csv(data_dir / f"{name}.csv.gz", dtype=TEXT_COLS, keep_default_na=False,
                     na_values={c: [""] for c in ["track_avg5", "turn_rate", "aircraft_type", "origin"]})
    df["time_utc"] = pd.to_datetime(df["time_utc"])
    return df


def load_table(name: str, data_dir: Path | None = None) -> pd.DataFrame:
    """Load aircraft / airlines / airports / airports_in_labels.

    keep_default_na=False matters: without it pandas turns the airport code
    'NAN' or the text 'NA' into a missing value.
    """
    data_dir = data_dir or find_data_dir()
    df = pd.read_csv(data_dir / f"{name}.csv", keep_default_na=False, na_values=[""])
    return df


# ---------- geometry (all angles in degrees, distances in km) ----------

def haversine_km(lat1, lon1, lat2, lon2):
    """Great-circle distance. Works on numbers or numpy arrays (broadcasts)."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dphi = p2 - p1
    dlmb = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin(dphi / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_KM * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def bearing_deg(lat1, lon1, lat2, lon2):
    """Initial great-circle bearing from point 1 to point 2, 0..360, 0 = north."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dlmb = np.radians(np.asarray(lon2) - np.asarray(lon1))
    x = np.sin(dlmb) * np.cos(p2)
    y = np.cos(p1) * np.sin(p2) - np.sin(p1) * np.cos(p2) * np.cos(dlmb)
    return (np.degrees(np.arctan2(x, y)) + 360) % 360


def angle_diff_deg(a, b):
    """Signed smallest difference a - b, in -180..180."""
    return (np.asarray(a) - np.asarray(b) + 180) % 360 - 180


def destination_point(lat, lon, bearing, dist_km):
    """Point reached by flying dist_km from (lat, lon) on the given bearing."""
    p1, l1, th = np.radians(lat), np.radians(lon), np.radians(bearing)
    d = np.asarray(dist_km) / EARTH_RADIUS_KM
    p2 = np.arcsin(np.sin(p1) * np.cos(d) + np.cos(p1) * np.sin(d) * np.cos(th))
    l2 = l1 + np.arctan2(np.sin(th) * np.sin(d) * np.cos(p1), np.cos(d) - np.sin(p1) * np.sin(p2))
    return np.degrees(p2), (np.degrees(l2) + 540) % 360 - 180


def heading(df: pd.DataFrame) -> np.ndarray:
    """Best heading we have: 5-minute average, falling back to the current track."""
    return df["track_avg5"].fillna(df["track_now"]).to_numpy(dtype=float)


# ---------- scoring ----------

def topk_accuracy(y_true, ranked_preds, k: int) -> float:
    """y_true: array of labels. ranked_preds: 2-D array (n_rows, >=k) of labels, best first."""
    y = np.asarray(y_true).reshape(-1, 1)
    r = np.asarray(ranked_preds)[:, :k]
    return float((r == y).any(axis=1).mean())


def topk_from_proba(proba: np.ndarray, classes, k: int = 3) -> np.ndarray:
    """Turn a probability matrix (n_rows, n_classes) into the k best labels per row."""
    idx = np.argsort(-proba, axis=1)[:, :k]
    return np.asarray(classes)[idx]


def report(name: str, y_true, ranked_preds) -> dict:
    r = {"model": name,
         "top1": topk_accuracy(y_true, ranked_preds, 1),
         "top3": topk_accuracy(y_true, ranked_preds, 3)}
    print(f"{name:45s} top-1 {r['top1']*100:5.1f}%   top-3 {r['top3']*100:5.1f}%")
    return r
