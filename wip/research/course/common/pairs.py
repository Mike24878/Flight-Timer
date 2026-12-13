"""Candidate airports and pairwise (row, airport) features - lessons 04 and 05.

Vocabulary
----------
row        one plane at one moment (one line of train/val/test)
candidate  an airport the plane might be flying to
pair       (row, candidate) - one line of the long feature table

The candidate universe is airports.csv (3,245 airports from OurAirports and
the app's airport list). It is NOT built from labels, so using it leaks nothing.

Counts learned from labels (how many train planes landed at an airport, how
many planes of this airline landed there) are computed OUT-OF-FOLD for train
rows: train planes are split into 5 folds by hex, and a train row only sees
counts from the other 4 folds. Otherwise a train row's own landing would be
inside its own feature, and the model would learn to trust a number that is
weaker on new planes.
"""
from __future__ import annotations

import zlib

import numpy as np
import pandas as pd

import fdata

N_FOLDS = 5
GLIDE_FT_PER_NM = 318.4  # 3 degree glide path: tan(3 deg) * 6076 ft


def fold_of(hex_series: pd.Series) -> np.ndarray:
    """Stable fold number 0..4 per plane (same hex -> same fold, every run)."""
    return hex_series.map(lambda h: zlib.crc32(h.encode()) % N_FOLDS).to_numpy()


class Counts:
    """Label counts from train planes, with an out-of-fold view for train rows."""

    def __init__(self, train: pd.DataFrame):
        planes = train.drop_duplicates("hex")[["hex", "airline", "label"]].copy()
        planes["fold"] = fold_of(planes.hex)
        self.planes = planes
        self.pop_all = planes.label.value_counts()
        self.air_all = planes.groupby(["airline", "label"]).size()
        self.pop_fold = {f: planes[planes.fold != f].label.value_counts() for f in range(N_FOLDS)}
        self.air_fold = {f: planes[planes.fold != f].groupby(["airline", "label"]).size()
                         for f in range(N_FOLDS)}

    def lookup(self, row_fold: np.ndarray, airline: np.ndarray, cand: np.ndarray):
        """row_fold = -1 for val/test rows (use all of train), else the train fold."""
        pop = np.zeros(len(cand))
        air = np.zeros(len(cand))
        for f in [-1] + list(range(N_FOLDS)):
            m = row_fold == f
            if not m.any():
                continue
            ps = self.pop_all if f == -1 else self.pop_fold[f]
            asr = self.air_all if f == -1 else self.air_fold[f]
            pop[m] = pd.Series(cand[m]).map(ps).fillna(0).to_numpy()
            key = pd.MultiIndex.from_arrays([airline[m], cand[m]])
            air[m] = asr.reindex(key).fillna(0).to_numpy()
        return pop, air


def candidates(df: pd.DataFrame, airports: pd.DataFrame, counts: Counts, k: int = 30,
               half_angle: float = 90.0, a: float = 0.5, b: float = 0.5, is_train: bool = False,
               chunk: int = 3000):
    """Top-k candidate airports per row, by the lesson-02 rule
        score = distance / ((planes there + 1)^a * (planes of this airline there + 1)^b)
    inside a +-half_angle cone (airports behind the plane go last).
    For train rows (is_train=True) the counts are out-of-fold, so a train
    plane's own landing does not pull its own label up the list.
    Returns an (n_rows, k) array of indices into `airports`."""
    codes = airports.code.to_numpy()
    a_lat, a_lon = airports.lat.to_numpy(), airports.lon.to_numpy()
    code_ix = {c: i for i, c in enumerate(codes)}
    ones = np.ones(len(codes))
    hdg = fdata.heading(df)
    lat, lon, al = df.lat.to_numpy(), df.lon.to_numpy(), df.airline.to_numpy()
    row_fold = fold_of(df.hex) if is_train else np.full(len(df), -1)
    out = np.empty((len(df), k), dtype=np.int32)
    for f in np.unique(row_fold):
        pop_s = counts.pop_all if f == -1 else counts.pop_fold[f]
        air_s = counts.air_all if f == -1 else counts.air_fold[f]
        w_pop = (pd.Series(codes).map(pop_s).fillna(0).to_numpy() + 1) ** a
        w_air = {}
        for (airl, lab), n in air_s.items():
            if lab in code_ix:
                w_air.setdefault(airl, np.ones(len(codes)))[code_ix[lab]] = (n + 1) ** b
        rows = np.flatnonzero(row_fold == f)
        for s in range(0, len(rows), chunk):
            r = rows[s:s + chunk]
            d = fdata.haversine_km(lat[r, None], lon[r, None], a_lat[None, :], a_lon[None, :])
            brg = fdata.bearing_deg(lat[r, None], lon[r, None], a_lat[None, :], a_lon[None, :])
            off = np.abs(fdata.angle_diff_deg(brg, hdg[r, None]))
            wa = np.stack([w_air.get(x, ones) for x in al[r]])
            score = np.where(off <= half_angle, d / (w_pop[None, :] * wa), 1e9 + d)
            part = np.argpartition(score, k, axis=1)[:, :k]
            order = np.take_along_axis(score, part, axis=1).argsort(axis=1)
            out[r] = np.take_along_axis(part, order, axis=1)
    return out


def projected_touchdown(df: pd.DataFrame):
    """Where the plane reaches the ground if it keeps its heading, speed and
    vertical rate. Only for planes descending faster than 300 ft/min.
    Returns lat, lon, distance_km (NaN when not descending)."""
    vr = df.vrate_fpm.clip(-6000, 6000).to_numpy(float)
    alt = df.alt_ft.to_numpy(float)
    gs = df.gs_kt.clip(0, 700).to_numpy(float)
    desc = vr < -300
    minutes = np.where(desc, alt / np.maximum(-vr, 1), np.nan)
    dist_km = gs * fdata.KM_PER_NM * minutes / 60
    plat, plon = fdata.destination_point(df.lat.to_numpy(), df.lon.to_numpy(), fdata.heading(df),
                                         np.nan_to_num(dist_km))
    plat = np.where(desc, plat, np.nan)
    plon = np.where(desc, plon, np.nan)
    return plat, plon, dist_km


def pair_table(df: pd.DataFrame, cand_ix: np.ndarray, airports: pd.DataFrame, counts: Counts,
               aircraft: pd.DataFrame, airlines: pd.DataFrame, is_train: bool) -> pd.DataFrame:
    """Long table: one line per (row, candidate) with pairwise features and the
    target `is_dest` (1 if the candidate is the row's label)."""
    n, k = cand_ix.shape
    row = np.repeat(np.arange(n), k)
    ap = airports.iloc[cand_ix.ravel()]
    cand = ap.code.to_numpy()
    rep = lambda col: np.repeat(df[col].to_numpy(), k)  # noqa: E731

    lat, lon = rep("lat"), rep("lon")
    c_lat, c_lon = ap.lat.to_numpy(), ap.lon.to_numpy()
    dist = fdata.haversine_km(lat, lon, c_lat, c_lon)
    brg = fdata.bearing_deg(lat, lon, c_lat, c_lon)
    hdg = np.repeat(fdata.heading(df), k)
    off = fdata.angle_diff_deg(brg, hdg)
    alt = rep("alt_ft").astype(float)
    gs = np.clip(rep("gs_kt").astype(float), 50, 700)
    vr = np.clip(rep("vrate_fpm").astype(float), -6000, 6000)
    dist_nm = dist / fdata.KM_PER_NM

    t = pd.DataFrame({"row": row, "cand": cand})
    t["dist_km"] = dist
    t["log_dist"] = np.log1p(dist)
    t["off_abs"] = np.abs(off)
    t["off_cos"] = np.cos(np.radians(off))
    t["off_sin"] = np.sin(np.radians(off))
    t["along_km"] = dist * np.cos(np.radians(off))
    t["cross_km"] = np.abs(dist * np.sin(np.radians(off)))
    t["rank_in_row"] = np.tile(np.arange(k), n)
    # descent geometry
    t["glide_ratio"] = alt / (np.maximum(dist_nm, 1) * GLIDE_FT_PER_NM)  # 1 = exactly on a 3 deg path
    t["min_to_reach"] = dist_nm / gs * 60
    t["min_to_descend"] = np.where(vr < -300, alt / np.maximum(-vr, 1), np.nan)
    t["descend_minus_reach"] = t.min_to_descend - t.min_to_reach
    plat, plon, _ = projected_touchdown(df)
    t["touchdown_err_km"] = fdata.haversine_km(np.repeat(plat, k), np.repeat(plon, k), c_lat, c_lon)
    # airport facts
    t["is_large"] = (ap.type.to_numpy() == "large_airport").astype(int)
    t["runway_ft"] = ap.longest_hard_runway_ft.to_numpy(float)
    t["log_city_pop"] = np.log1p(ap.city_pop_max.to_numpy(float))
    # aircraft range
    ac = aircraft.set_index("icao_type")
    rng = ac.range_km.fillna(ac.range_published_km)
    t["range_km"] = pd.Series(rep("aircraft_type")).map(rng).to_numpy(float)
    t["dist_over_range"] = dist / t.range_km
    # airline hubs (published route lookups, see DATA.md)
    al = airlines.set_index("icao")
    airline = rep("airline")
    t["hub_share"] = 0.0
    for i in (1, 2, 3):
        hub = pd.Series(airline).map(al[f"hub{i}"]).to_numpy()
        share = pd.Series(airline).map(al[f"hub{i}_share"]).to_numpy(float)
        t.loc[hub == cand, "hub_share"] = share[hub == cand]
    t["airline_n_routes"] = pd.Series(airline).map(al["n_routes"]).to_numpy(float)
    # origin
    origin = rep("origin")
    t["is_origin"] = (origin == cand).astype(int)
    t["has_origin"] = pd.notna(origin).astype(int)
    # label counts (out-of-fold for train rows)
    row_fold = np.repeat(fold_of(df.hex) if is_train else np.full(n, -1), k)
    pop, air = counts.lookup(row_fold, airline, cand)
    t["log_pop"] = np.log1p(pop)
    t["log_airline_pop"] = np.log1p(air)
    # row-level context (same for every candidate of a row; lets trees build interactions)
    t["alt_ft"] = alt
    t["vrate_fpm"] = vr
    t["gs_kt"] = gs
    t["is_dest"] = (cand == rep("label")).astype(int)
    return t


PAIR_FEATURES = ["dist_km", "log_dist", "off_abs", "off_cos", "off_sin", "along_km", "cross_km",
                 "rank_in_row", "glide_ratio", "min_to_reach", "min_to_descend", "descend_minus_reach",
                 "touchdown_err_km", "is_large", "runway_ft", "log_city_pop", "range_km",
                 "dist_over_range", "hub_share", "airline_n_routes", "is_origin", "has_origin",
                 "log_pop", "log_airline_pop", "alt_ft", "vrate_fpm", "gs_kt"]
