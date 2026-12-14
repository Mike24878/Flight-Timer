"""Shared helpers for lessons 06-09: load the data, build the feature matrix, the model.

Every later lesson imports this file, so read it once carefully.
Data folder (relative to this file): ../../../../model/data
"""
from pathlib import Path
import math
import numpy as np
import pandas as pd

DATA = (Path(__file__).resolve().parent / "../../../../model/data").resolve()

# The ONLY feature names the browser runtime can compute (see MODEL_CONTRACT v1).
# Order matters: this is the column order of the input "x".
NUM_FEATURES = [
    "lat", "lon", "alt_ft", "gs_kt", "vrate_fpm",
    "sin_track_now", "cos_track_now", "sin_track_avg5", "cos_track_avg5",
    "turn_rate", "track_avg5_missing", "turn_rate_missing", "has_origin",
]
IDX_FEATURES = ["airline_idx", "aircraft_type_idx"]
FEATURES = NUM_FEATURES + IDX_FEATURES


def load(split):
    """Read train / val / test as a DataFrame, sorted by plane and time."""
    df = pd.read_csv(DATA / f"{split}.csv.gz", dtype={"hex": str, "flight_no": str})
    df["t"] = pd.to_datetime(df["time_utc"])
    return df.sort_values(["hex", "t"]).reset_index(drop=True)


def load_airports():
    """code -> (lat, lon) for every airport that appears as a label."""
    a = pd.read_csv(DATA / "airports_in_labels.csv")
    return {r.code: (r.lat, r.lon) for r in a.itertuples()}


def build_vocab(train, col, min_planes=3):
    """Categories seen on at least `min_planes` different planes in TRAIN.
    Index 0 is '<unk>' (rare, missing or never seen); it gets trained on the rare ones."""
    planes = train.dropna(subset=[col]).groupby(col)["hex"].nunique()
    keep = sorted(planes[planes >= min_planes].index)
    return ["<unk>"] + keep


def raw_matrix(df, vocab):
    """Feature matrix in FEATURES order, float32, NaN where a value is missing.
    Computed exactly the way the contract says the runtime computes it."""
    rad = math.pi / 180
    out = pd.DataFrame(index=df.index)
    for c in ["lat", "lon", "alt_ft", "gs_kt", "vrate_fpm", "turn_rate"]:
        out[c] = df[c].astype("float64")
    out["sin_track_now"] = np.sin(df["track_now"] * rad)
    out["cos_track_now"] = np.cos(df["track_now"] * rad)
    out["sin_track_avg5"] = np.sin(df["track_avg5"] * rad)   # NaN stays NaN
    out["cos_track_avg5"] = np.cos(df["track_avg5"] * rad)
    out["track_avg5_missing"] = df["track_avg5"].isna().astype(float)
    out["turn_rate_missing"] = df["turn_rate"].isna().astype(float)
    out["has_origin"] = df["origin"].notna().astype(float)
    for name, col in [("airline_idx", "airline"), ("aircraft_type_idx", "aircraft_type")]:
        lut = {v: i for i, v in enumerate(vocab[col])}
        out[name] = df[col].map(lut).fillna(0).astype(float)
    return out[FEATURES].to_numpy(np.float32)


def fit_norm(X_train):
    """mean/std per column from TRAIN only. Index columns pass through (mean 0, std 1)."""
    mean = np.nanmean(X_train, axis=0)
    std = np.nanstd(X_train, axis=0)
    std[std < 1e-6] = 1.0
    for j, f in enumerate(FEATURES):
        if f in IDX_FEATURES:
            mean[j], std[j] = 0.0, 1.0
    return mean.astype(np.float32), std.astype(np.float32)


def normalise(X, mean, std):
    """(v - mean) / std, and a missing value becomes the mean, i.e. 0 after scaling.
    This is exactly what the browser runtime does."""
    Z = (X - mean) / std
    return np.nan_to_num(Z, nan=0.0).astype(np.float32)


def make_classes(train):
    """All destinations seen in train, most common first."""
    return train["label"].value_counts().index.tolist()


def encode_labels(df, classes):
    """Class index per row; -1 when the destination never appears in train."""
    lut = {c: i for i, c in enumerate(classes)}
    return df["label"].map(lut).fillna(-1).astype(int).to_numpy()


def prepare(min_planes=3):
    """Everything lessons 06-09 need, in one call."""
    tr, va, te = load("train"), load("val"), load("test")
    vocab = {c: build_vocab(tr, c, min_planes) for c in ["airline", "aircraft_type"]}
    classes = make_classes(tr)
    Xtr, Xva, Xte = (raw_matrix(d, vocab) for d in (tr, va, te))
    mean, std = fit_norm(Xtr)
    return dict(
        train=tr, val=va, test=te, vocab=vocab, classes=classes, mean=mean, std=std,
        Xtr=normalise(Xtr, mean, std), Xva=normalise(Xva, mean, std), Xte=normalise(Xte, mean, std),
        ytr=encode_labels(tr, classes), yva=encode_labels(va, classes), yte=encode_labels(te, classes),
    )


# ---------------------------------------------------------------- torch part
import torch
import torch.nn as nn
import torch.nn.functional as F


class DestMLP(nn.Module):
    """Input x: [batch, F] already normalised (FEATURES order). Output: logits [batch, C].
    The last two columns of x are airline_idx and aircraft_type_idx (floats holding integers)."""

    def __init__(self, n_classes, n_airline, n_type, hidden=256, emb_air=16, emb_type=8,
                 dropout=0.1, use_emb=True, n_num=None):
        super().__init__()
        self.n_num = n_num or len(NUM_FEATURES)
        self.use_emb = use_emb
        self.n_air, self.n_type = n_airline, n_type
        d_in = self.n_num
        if use_emb:
            self.emb_air = nn.Embedding(n_airline, emb_air)
            self.emb_type = nn.Embedding(n_type, emb_type)
            d_in += emb_air + emb_type
        self.net = nn.Sequential(
            nn.Linear(d_in, hidden), nn.ReLU(), nn.Dropout(dropout),
            nn.Linear(hidden, hidden), nn.ReLU(), nn.Dropout(dropout),
            nn.Linear(hidden, n_classes),
        )

    def features(self, x):
        num = x[:, : self.n_num]
        if not self.use_emb:
            return num
        # clamp + round so a bad index can never crash the lookup; then cast to int64
        a = torch.clamp(torch.round(x[:, self.n_num]), 0, self.n_air - 1).long()
        t = torch.clamp(torch.round(x[:, self.n_num + 1]), 0, self.n_type - 1).long()
        return torch.cat([num, self.emb_air(a), self.emb_type(t)], dim=1)

    def forward(self, x):
        return self.net(self.features(x))


class GeoDestNet(nn.Module):
    """A network that knows where the airports are (lesson 06, part 2).

    Same input x as DestMLP (contract features only). Inside the graph it turns lat/lon back
    into degrees and computes, for EVERY candidate airport c:
      - the distance from the plane to c, and
      - the cosine and sine of the angle between the plane's track and the direction to c.
    A small shared network scores each (plane, airport) pair from these numbers plus a summary
    of the plane (altitude, speed, ... and the embeddings). Each airport also gets a learned bias
    (how popular it is). The airport coordinates are constants stored in the model, so the
    browser still only has to feed the contract features.
    """

    def __init__(self, class_latlon, mean, std, n_air, n_type, use_emb=True, hidden=128, pair_hidden=64,
                 dropout=0.1, emb_air=16, emb_type=8):
        super().__init__()
        self.base = DestMLP(1, n_air, n_type, hidden=hidden, dropout=dropout, use_emb=use_emb,
                            emb_air=emb_air, emb_type=emb_type)
        self.base.net = nn.Sequential(nn.Linear(self.base.net[0].in_features, hidden), nn.ReLU(), nn.Dropout(dropout))
        ll = torch.tensor(class_latlon, dtype=torch.float32) * (math.pi / 180)
        self.register_buffer("ap_xyz", torch.stack([torch.cos(ll[:, 0]) * torch.cos(ll[:, 1]),
                                                    torch.cos(ll[:, 0]) * torch.sin(ll[:, 1]),
                                                    torch.sin(ll[:, 0])], 1))            # [C, 3]
        self.register_buffer("ap_sin_lat", torch.sin(ll[:, 0]))
        self.register_buffer("ap_cos_lat", torch.cos(ll[:, 0]))
        self.register_buffer("ap_lon", ll[:, 1])
        k = len(NUM_FEATURES)
        self.register_buffer("mean", torch.tensor(mean[:k], dtype=torch.float32))
        self.register_buffer("std", torch.tensor(std[:k], dtype=torch.float32))
        n_pair = 6
        self.pair_in = nn.Linear(n_pair, pair_hidden)
        self.ctx_in = nn.Linear(hidden, pair_hidden, bias=False)
        self.pair_out = nn.Sequential(nn.ReLU(), nn.Linear(pair_hidden, pair_hidden), nn.ReLU(),
                                      nn.Linear(pair_hidden, 1))
        self.bias = nn.Parameter(torch.zeros(len(class_latlon)))
        self.ix = {f: i for i, f in enumerate(NUM_FEATURES)}

    def pair_features(self, x):
        raw = x[:, : len(NUM_FEATURES)] * self.std + self.mean       # undo the normalisation
        g = lambda n: raw[:, self.ix[n]].unsqueeze(1)                   # [B, 1]
        lat, lon = g("lat") * (math.pi / 180), g("lon") * (math.pi / 180)
        p = torch.cat([torch.cos(lat) * torch.cos(lon), torch.cos(lat) * torch.sin(lon), torch.sin(lat)], 1)
        chord = torch.sqrt(torch.clamp(((p.unsqueeze(1) - self.ap_xyz.unsqueeze(0)) ** 2).sum(2), min=1e-12))
        dist_nmi = chord * 3437.75                       # chord on a unit sphere -> nmi (good below ~2000 nmi)
        dl = self.ap_lon.unsqueeze(0) - lon
        east = self.ap_cos_lat * torch.sin(dl)
        north = torch.cos(lat) * self.ap_sin_lat - torch.sin(lat) * self.ap_cos_lat * torch.cos(dl)
        # + 1e-6 fades the angle features out within ~3 nmi of an airport, where 'direction' means nothing
        norm = torch.sqrt(east ** 2 + north ** 2 + 1e-6)
        feats = [dist_nmi / 500.0, torch.log1p(dist_nmi / 10.0)]
        for s_, c_ in [("sin_track_now", "cos_track_now"), ("sin_track_avg5", "cos_track_avg5")]:
            s, c = g(s_), g(c_)
            feats += [(east * s + north * c) / norm, (east * c - north * s) / norm]   # cos, sin of angle off track
        return torch.stack(feats, 2)                      # [B, C, 6]

    def forward(self, x):
        ctx = self.base.net(self.base.features(x))       # [B, hidden]
        h = self.pair_in(self.pair_features(x)) + self.ctx_in(ctx).unsqueeze(1)
        return self.pair_out(h).squeeze(2) + self.bias


def class_weights(y, n_classes, power=0.5, cap=10.0):
    """w_c = (n_max / n_c)^power, capped. power=0 -> all ones, power=1 -> full inverse frequency."""
    n = np.bincount(y[y >= 0], minlength=n_classes).astype(float)
    n[n == 0] = 1
    w = (n.max() / n) ** power
    w = np.minimum(w, cap)
    return torch.tensor(w / w.mean(), dtype=torch.float32)


@torch.no_grad()
def predict_logits(model, X, batch=2048):
    """Logits in chunks: the airport-aware net builds a [batch, 508, 64] tensor, so all 22k rows
    at once would need several GB of memory."""
    model.eval()
    return torch.cat([model(torch.from_numpy(X[i:i + batch])) for i in range(0, len(X), batch)]).numpy()


@torch.no_grad()
def predict_proba(model, X, batch=2048):
    model.eval()
    out = [F.softmax(model(torch.from_numpy(X[i:i + batch])), dim=1) for i in range(0, len(X), batch)]
    return torch.cat(out).numpy()


def topk_acc(P, y, k):
    """Share of rows whose true class is in the k highest scores. y = -1 (unseen class) is always wrong."""
    top = np.argsort(-P, axis=1)[:, :k]
    return float(np.mean([(yy >= 0) and (yy in row) for yy, row in zip(y, top)]))


def train_loop(model, Xtr, ytr, Xva, yva, weights=None, epochs=30, patience=4, lr=2e-3, wd=1e-4,
               batch=512, seed=0, log=print, make_batch=None, frac=1.0):
    """Mini-batch training with early stopping on validation loss.
    make_batch(idx) may return a custom input (used by the sequence model in lesson 07)."""
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=wd)
    tr_ok = np.where(ytr >= 0)[0]
    va_ok = np.where(yva >= 0)[0]
    get = make_batch or (lambda X, idx: torch.from_numpy(X[idx]))
    best, best_state, bad, hist = float("inf"), None, 0, []
    for ep in range(1, epochs + 1):
        model.train()
        perm = rng.permutation(tr_ok)[: max(1, int(frac * len(tr_ok)))]
        tot = 0.0
        for i in range(0, len(perm), batch):
            idx = perm[i:i + batch]
            logits = model(get(Xtr, idx))
            loss = F.cross_entropy(logits, torch.from_numpy(ytr[idx]), weight=weights)
            opt.zero_grad(); loss.backward(); opt.step()
            tot += loss.item() * len(idx)
        model.eval()
        with torch.no_grad():
            vl = 0.0
            for i in range(0, len(va_ok), 4096):
                idx = va_ok[i:i + 4096]
                vl += F.cross_entropy(model(get(Xva, idx)), torch.from_numpy(yva[idx]), reduction="sum").item()
            vl /= len(va_ok)
        hist.append((ep, tot / len(perm), vl))
        log(f"epoch {ep:2d}  train loss {tot/len(perm):.3f}  val loss {vl:.3f}")
        if vl < best - 1e-4:
            best, bad = vl, 0
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= patience:
                log(f"early stop: val loss did not improve for {patience} epochs")
                break
    model.load_state_dict(best_state)
    return hist


def load_model(path):
    """Rebuild a model saved by lesson 06 train_mlp.py. Returns (model, meta)."""
    ck = torch.load(path, map_location="cpu")
    m = ck["meta"]
    if m.get("arch") == "geo":
        ap = load_airports()
        model = GeoDestNet([ap[c] for c in m["classes"]], np.array(m["mean"]), np.array(m["std"]),
                           len(m["vocab"]["airline"]), len(m["vocab"]["aircraft_type"]), use_emb=m["use_emb"],
                           hidden=m["hidden"], dropout=m.get("dropout", 0.1),
                           emb_air=m.get("emb_air", 16), emb_type=m.get("emb_type", 8))
        model.load_state_dict(ck["state"])
        model.eval()
        return model, m
    model = DestMLP(len(m["classes"]), len(m["vocab"]["airline"]), len(m["vocab"]["aircraft_type"]),
                    hidden=m["hidden"], dropout=m.get("dropout", 0.1), use_emb=m["use_emb"],
                    emb_air=m.get("emb_air", 16), emb_type=m.get("emb_type", 8))
    model.load_state_dict(ck["state"])
    model.eval()
    return model, m


def inputs_for(df, meta):
    """Normalised input matrix for a saved model (same vocab / mean / std as at training time)."""
    X = raw_matrix(df, meta["vocab"])
    return normalise(X, np.array(meta["mean"], np.float32), np.array(meta["std"], np.float32))
