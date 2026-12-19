"""History-truncation augmentation / short-history scoring (numpy, host side).
In the browser the model only sees the history since the user selected the plane, so history inputs are often missing for the first 10-60 min.
These helpers blank history inputs older than H minutes exactly as 'missing' looks in the data:
  destination model (X rows already scaled): lag L in (10,30,60) with L > H: h<L>_dist = sin = cos = 0, h<L>_missing = 1;
                                             trajectory point k (k*2 min back) with 2k > H: all 7 values (de dn alt gs sin cos mask) = 0 (k=0 always kept)
  landing-time model (Hh [n,12], per lag: known, north, east, dalt): lag L > H -> 4 zeros.
Column positions come from meta['inputs'] (names), never hard-coded."""
import numpy as np

LAGS = (10, 30, 60)
TRAJ_STEP = 2.0
H_CHOICES = np.array(list(range(0, 61, 2)) + [90, 120], np.float32)   # minutes of available history sampled in training
SHORT_H = (0, 10, 30)                                                  # deterministic app-like validation

def dest_info(inputs, use):
    """column indices to blank; only for groups that are in use ('hist', 'traj'). Returns dict or None when nothing to blank."""
    c = {n: i for i, n in enumerate(inputs)}; info = {'lags': [], 'traj': []}
    if 'hist' in use:
        for L in LAGS: info['lags'].append((L, [c[f'h{L}_{k}'] for k in ('dist', 'sin', 'cos')], c[f'h{L}_missing']))
    if 'traj' in use:
        k = 0
        while f'tr{k}_mask' in c:
            info['traj'].append((k * TRAJ_STEP, [c[f'tr{k}_{f}'] for f in ('de', 'dn', 'alt', 'gs', 'sin', 'cos', 'mask')])); k += 1
    return info if (info['lags'] or info['traj']) else None

def trunc_dest(X, H, info):
    """X [n,F] (modified in place), H scalar or [n] available-history minutes. Returns X."""
    H = np.broadcast_to(np.asarray(H, np.float32), (len(X),))
    for L, cs, cm in info['lags']:
        r = np.flatnonzero(H < L)
        if len(r): X[np.ix_(r, cs)] = 0.0; X[r, cm] = 1.0
    for age, cs in info['traj']:
        r = np.flatnonzero(H < age)
        if len(r): X[np.ix_(r, cs)] = 0.0
    return X

def augment_dest(Xb, frac, rng, info):
    """Xb: batch copy [n,F]; blank history for a random `frac` of rows with H ~ uniform over H_CHOICES. Returns Xb."""
    if info is None or frac <= 0: return Xb
    m = np.flatnonzero(rng.random(len(Xb)) < frac)
    if len(m): Xb[m] = trunc_dest(Xb[m], rng.choice(H_CHOICES, len(m)), info)
    return Xb

def trunc_eta(Hh, H):
    """Hh [n,12] (copy modified in place): lag L > H -> known, north, east, dalt = 0."""
    H = np.broadcast_to(np.asarray(H, np.float32), (len(Hh),))
    for j, L in enumerate(LAGS):
        r = np.flatnonzero(H < L)
        if len(r): Hh[r, 4 * j:4 * j + 4] = 0.0
    return Hh

def augment_eta(Hb, frac, rng):
    if frac <= 0: return Hb
    m = np.flatnonzero(rng.random(len(Hb)) < frac)
    if len(m): Hb[m] = trunc_eta(Hb[m], rng.choice(H_CHOICES, len(m)))
    return Hb
