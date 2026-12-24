"""Turn wip/model/data/{train,val,test}.csv.gz into arrays for the airport-aware destination network.

Inputs are built exactly the way site/model.js builds them in the browser (model contract v1):
missing values become the training mean (0 after scaling), and *_missing flags mark them.
Run: python3 wip/model/nn/prep.py   ->  wip/model/nn/cache/data.npz (not committed)
"""
import json, os, gzip, argparse, hashlib, zipfile
import numpy as np, pandas as pd
from rundirs import write_atomic, write_json, read_json

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'data')
SITE = os.path.join(HERE, '..', '..', '..', 'site')
OUT = os.path.join(HERE, 'cache'); os.makedirs(OUT, exist_ok=True)

# contract v1 names (site/model.js KNOWN), in the column order of x
NUM = ['lat', 'lon', 'alt_ft', 'gs_kt', 'vrate_fpm', 'turn_rate',
       'sin_track_now', 'cos_track_now', 'sin_track_avg5', 'cos_track_avg5',
       'has_origin', 'track_avg5_missing', 'turn_rate_missing']
IDX = ['airline_idx', 'aircraft_type_idx']
INPUTS = NUM + IDX
LAGS = (10, 30, 60)      # minutes, hist group
HIST_TOL = 3.0           # a lag position is used only if a fix lies in [t-lag-3min, t-lag]
GAP_MIN = 15.0           # a gap > 15 min between fixes of one hex+callsign starts a new track segment (age group)
FEAT_NUM = {'time': ['utc_sin', 'utc_cos', 'sol_sin', 'sol_cos'],
            'hist': [f'h{L}_{k}' for L in LAGS for k in ('dist', 'sin', 'cos', 'missing')],
            'age': ['age_h']}
TRAJ_N, TRAJ_STEP, TRAJ_TOL = 16, 2.0, 2.0   # traj group: 16 steps, 2 min apart; fix used if within 2 min at or before the step time
TRAJ_FIELDS = ['de', 'dn', 'alt', 'gs', 'sin', 'cos', 'mask']
FEAT_NUM['traj'] = [f'tr{k}_{f}' for k in range(TRAJ_N) for f in TRAJ_FIELDS]
FEAT_IDX = {'origin': ['origin_idx']}
FEAT_RAW = {'utc_sin', 'utc_cos', 'sol_sin', 'sol_cos'} | {f'h{L}_{k}' for L in LAGS for k in ('sin', 'cos', 'missing')} | set(FEAT_NUM['traj'])
MIN_VOCAB = 30  # rows an airline / type needs in train to get its own index (else 0 = unknown)

def data_id():
    """fingerprint of everything the cached arrays are built from: the committed data and the code that reads it"""
    h = hashlib.sha1()
    for f in [os.path.join(DATA, n + '.csv.gz') for n in ('train', 'val', 'test', 'conditions')] + [os.path.join(SITE, 'airports.json'), os.path.join(HERE, 'prep.py'), os.path.join(HERE, 'prep_eta.py')]:
        with open(f, 'rb') as fh: h.update(fh.read().replace(b'\r\n', b'\n'))
    return h.hexdigest()[:16]

def fresh(path):
    """True if the cached .npz was built from the current data and is not damaged"""
    try:
        if open(path + '.id').read() != data_id(): return False
        with zipfile.ZipFile(path) as z: return z.testzip() is None
    except Exception: return False

def save_npz(path, **arrays):
    if os.path.exists(path + '.id'): os.remove(path + '.id')
    write_atomic(path, lambda f: np.savez_compressed(f, **arrays))
    write_atomic(path + '.id', lambda f: f.write(data_id()), 'w')

def ensure(feats='', tag=''):
    """(re)build cache/data[_tag].npz + meta unless they match the current data"""
    sfx = '_' + tag if tag else ''
    if fresh(os.path.join(OUT, f'data{sfx}.npz')) and read_json(os.path.join(OUT, f'meta{sfx}.json')): return
    print(f'building cache/data{sfx}.npz from the CSVs ...', flush=True)
    main(['--feats', feats, '--tag', tag])

def extra_cols(df, feats, origin_vocab):
    """New feature columns, from the row itself and EARLIER fixes of the same hex+callsign only."""
    out = {}
    rad = np.pi / 180
    t = pd.to_datetime(df['time_utc'], utc=True)
    tmin = ((t - pd.Timestamp('1970-01-01', tz='UTC')).dt.total_seconds()).to_numpy(float) / 60.0           # minutes since epoch
    if 'time' in feats:
        hr = (tmin % 1440) / 60.0
        sol = (hr + df['lon'].to_numpy(float) / 15.0) % 24
        out['utc_sin'], out['utc_cos'] = np.sin(hr * 2 * np.pi / 24), np.cos(hr * 2 * np.pi / 24)
        out['sol_sin'], out['sol_cos'] = np.sin(sol * 2 * np.pi / 24), np.cos(sol * 2 * np.pi / 24)
    if 'traj' in feats:
        n = len(df)
        order = np.lexsort((tmin, df['callsign'].fillna('').to_numpy(str), df['hex'].to_numpy(str)))
        hx, cs = df['hex'].to_numpy(str)[order], df['callsign'].fillna('').to_numpy(str)[order]
        tm = tmin[order]; la = df['lat'].to_numpy(float)[order]; lo = df['lon'].to_numpy(float)[order]
        al = df['alt_ft'].to_numpy(float)[order]; gs = df['gs_kt'].to_numpy(float)[order]; tk = df['track_now'].to_numpy(float)[order] * rad
        newg = np.r_[True, (hx[1:] != hx[:-1]) | (cs[1:] != cs[:-1]) | (np.diff(tm) > GAP_MIN)]
        gid = np.cumsum(newg) - 1
        key = gid * 1e5 + tm                                    # one global sorted key: segment id, then time
        res = {}
        for k in range(TRAJ_N):
            j = np.searchsorted(key, key - k * TRAJ_STEP, side='right') - 1   # latest fix at or before t-2k min
            jj = np.maximum(j, 0)
            ok = (j >= 0) & (gid[jj] == gid) & ((tm - k * TRAJ_STEP) - tm[jj] <= TRAJ_TOL)
            de = np.clip((lo[jj] - lo) * np.cos(la * rad) * 60.0 / 100.0, -5, 5)   # east offset of that fix from now, nm/100
            dn = np.clip((la[jj] - la) * 60.0 / 100.0, -5, 5)                       # north offset, nm/100
            for f, v in zip(TRAJ_FIELDS, [de, dn, al[jj] / 40000.0, gs[jj] / 500.0, np.sin(tk[jj]), np.cos(tk[jj]), np.ones(n)]):
                res[f'tr{k}_{f}'] = np.where(ok, v, 0.0)
            res[f'tr{k}_mask'] = ok.astype(float)
        inv = np.empty(n, int); inv[order] = np.arange(n)
        for kk, v in res.items(): out[kk] = np.nan_to_num(v[inv])
    if 'hist' in feats or 'age' in feats:
        n = len(df)
        order = np.lexsort((tmin, df['callsign'].to_numpy(str), df['hex'].to_numpy(str)))
        hx, cs = df['hex'].to_numpy(str)[order], df['callsign'].fillna('').to_numpy(str)[order]
        tm = tmin[order]; la = df['lat'].to_numpy(float)[order]; lo = df['lon'].to_numpy(float)[order]
        newg = np.r_[True, (hx[1:] != hx[:-1]) | (cs[1:] != cs[:-1]) | (np.diff(tm) > GAP_MIN)]
        gid = np.cumsum(newg) - 1
        start = np.flatnonzero(newg)
        res = {}
        if 'age' in feats:
            res['age_h'] = np.minimum(tm - tm[start][gid], 120.0) / 60.0
        if 'hist' in feats:
            for L in LAGS:
                dist = np.zeros(n); sn = np.zeros(n); cn = np.zeros(n); miss = np.ones(n)
                for g in range(len(start)):
                    a = start[g]; b = start[g + 1] if g + 1 < len(start) else n
                    T = tm[a:b]
                    j = np.searchsorted(T, T - L, side='right') - 1     # latest fix at or before t-L
                    ok = (j >= 0) & ((T - L) - T[np.maximum(j, 0)] <= HIST_TOL)
                    jj = a + np.maximum(j, 0); i = np.arange(a, b)
                    p1, l1, p2, l2 = la[jj] * rad, lo[jj] * rad, la[i] * rad, lo[i] * rad
                    dl = l2 - l1
                    hav = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
                    d = 2 * np.arcsin(np.sqrt(np.clip(hav, 0, 1))) * 3437.75
                    brg = np.arctan2(np.sin(dl) * np.cos(p2), np.cos(p1) * np.sin(p2) - np.sin(p1) * np.cos(p2) * np.cos(dl))
                    dist[a:b] = np.where(ok, d / 100.0, np.nan); sn[a:b] = np.where(ok, np.sin(brg), 0); cn[a:b] = np.where(ok, np.cos(brg), 0)
                    miss[a:b] = (~ok).astype(float)
                res[f'h{L}_dist'], res[f'h{L}_sin'], res[f'h{L}_cos'], res[f'h{L}_missing'] = dist, sn, cn, miss
        inv = np.empty(n, int); inv[order] = np.arange(n)
        for k, v in res.items(): out[k] = v[inv]
    if 'origin' in feats:
        m = {k: i for i, k in enumerate(origin_vocab)}
        out['origin_idx'] = df['origin'].fillna('').map(lambda k: m.get(k, 0)).to_numpy(float)
    return out

def prior_arrays(tr, va, te, feats):
    """Callsign index per row (vocab = every callsign seen in train, 0 = unknown) for the 'big model' callsign prior.
    The tables themselves are built in train.py from train labels only, leaving the row's own plane out."""
    if 'prior' not in feats: return {}
    vocab = {c: i + 1 for i, c in enumerate(sorted(tr['callsign'].fillna('').unique())) if c}
    f = lambda d: d['callsign'].fillna('').map(lambda c: vocab.get(c, 0)).to_numpy(np.int32)
    return dict(cs_tr=f(tr), cs_va=f(va), cs_te=f(te), n_cs=np.array(len(vocab) + 1))

def load(split):
    df = pd.read_csv(os.path.join(DATA, f'{split}.csv.gz'), dtype={'origin': str, 'label': str, 'airline': str, 'aircraft_type': str, 'callsign': str, 'hex': str})
    return df

def main(argv=None):
    ap0 = argparse.ArgumentParser(); ap0.add_argument('--feats', default=''); ap0.add_argument('--tag', default='')
    args = ap0.parse_args(argv)
    feats = [f for f in args.feats.split(',') if f]
    for f in feats: assert f in ('time', 'hist', 'age', 'origin', 'traj', 'prior'), f
    num_extra = [n for f in ('time', 'hist', 'age', 'traj') if f in feats for n in FEAT_NUM[f]]
    idx_extra = ['origin_idx'] if 'origin' in feats else []
    INPUTS = NUM + IDX + num_extra + idx_extra   # new columns appended after the existing ones
    sfx = '_' + args.tag if args.tag else ''
    tr, va, te = load('train'), load('val'), load('test')
    aps = json.load(open(os.path.join(SITE, 'airports.json')))
    ap = {r[0]: r for r in aps}
    classes = sorted(tr['label'].unique())            # train destinations only
    classes = [c for c in classes if c in ap]
    cix = {c: i for i, c in enumerate(classes)}
    vocab = {}
    for col, key in [('airline', 'airline'), ('aircraft_type', 'aircraft_type')]:
        vc = tr[col].fillna('').value_counts()
        vocab[key] = ['<unk>'] + sorted(k for k, n in vc.items() if k and n >= MIN_VOCAB)
    if 'origin' in feats:
        vc = tr['origin'].fillna('').value_counts()
        vocab['origin'] = ['<unk>'] + sorted(k for k, n in vc.items() if k and n >= MIN_VOCAB)
    def build(df):
        ex = extra_cols(df, feats, vocab.get('origin'))
        rad = np.pi / 180
        avg_missing = df['track_avg5'].isna().to_numpy()
        turn_missing = df['turn_rate'].isna().to_numpy()
        tn = df['track_now'].to_numpy(float); ta = df['track_avg5'].to_numpy(float)
        cols = {
            'lat': df['lat'].to_numpy(float), 'lon': df['lon'].to_numpy(float),
            'alt_ft': df['alt_ft'].to_numpy(float), 'gs_kt': df['gs_kt'].to_numpy(float),
            'vrate_fpm': df['vrate_fpm'].fillna(0).to_numpy(float), 'turn_rate': df['turn_rate'].to_numpy(float),
            'sin_track_now': np.sin(tn * rad), 'cos_track_now': np.cos(tn * rad),
            'sin_track_avg5': np.sin(ta * rad), 'cos_track_avg5': np.cos(ta * rad),
            'has_origin': df['origin'].notna().to_numpy(float) * (df['origin'].fillna('') != '').to_numpy(float),
            'track_avg5_missing': avg_missing.astype(float), 'turn_rate_missing': turn_missing.astype(float),
        }
        for col, key in [('airline', 'airline'), ('aircraft_type', 'aircraft_type')]:
            m = {k: i for i, k in enumerate(vocab[key])}
            cols[key + '_idx'] = df[col].fillna('').map(lambda k: m.get(k, 0)).to_numpy(float)
        cols.update(ex)
        X = np.stack([cols[n] for n in INPUTS], 1).astype(np.float64)
        y = df['label'].map(lambda c: cix.get(c, -1)).to_numpy(np.int64)
        return X, y
    Xtr, ytr = build(tr); Xva, yva = build(va); Xte, yte = build(te)
    # mean/std over train, ignoring missing (NaN); index columns and lat/lon are passed raw (mean 0, std 1)
    mean = np.nanmean(Xtr, 0); std = np.nanstd(Xtr, 0)
    raw = [INPUTS.index(n) for n in ['lat', 'lon', 'sin_track_now', 'cos_track_now', 'sin_track_avg5', 'cos_track_avg5'] + IDX + idx_extra + [n for n in num_extra if n in FEAT_RAW]]
    flags = [INPUTS.index(n) for n in ['has_origin', 'track_avg5_missing', 'turn_rate_missing']]
    for j in raw + flags: mean[j], std[j] = 0.0, 1.0
    std[std < 1e-6] = 1.0
    def scale(X):
        Z = (X - mean) / std
        return np.where(np.isnan(Z), 0.0, Z).astype(np.float32)  # missing -> mean -> 0, as the app does
    # sin/cos of a missing track_avg5: raw columns, so NaN -> 0 here; the network falls back to track_now (see model)
    seen = set(tr['callsign'])
    groups = {f: FEAT_NUM[f] for f in ('time', 'hist', 'age', 'traj') if f in feats}
    if 'origin' in feats: groups['origin'] = ['origin_idx']
    meta = dict(feats=feats, groups=groups, inputs=INPUTS, classes=classes, vocab=vocab, mean=mean.tolist(), std=std.tolist(),
                ap=[[ap[c][2], ap[c][3], (ap[c][8] if len(ap[c]) > 8 and ap[c][8] is not None else 0), 1 if ap[c][6] == 'l' else 0] for c in classes])
    write_json(os.path.join(OUT, f'meta{sfx}.json'), meta)
    save_npz(os.path.join(OUT, f'data{sfx}.npz'),
        Xtr=scale(Xtr), ytr=ytr, Xva=scale(Xva), yva=yva, Xte=scale(Xte), yte=yte,
        seen_va=va['callsign'].isin(seen).to_numpy(), seen_te=te['callsign'].isin(seen).to_numpy(),
        ttl_tr=tr['t_to_land_min'].to_numpy(np.float32), ttl_va=va['t_to_land_min'].to_numpy(np.float32), ttl_te=te['t_to_land_min'].to_numpy(np.float32),
        hex_tr=tr['hex'].to_numpy(str), **prior_arrays(tr, va, te, feats))
    print(f'train {len(ytr)} val {len(yva)} test {len(yte)}; classes {len(classes)}; '
          f'val labels outside classes {np.mean(yva < 0):.2%}, test {np.mean(yte < 0):.2%}; '
          f'vocab airline {len(vocab["airline"])} type {len(vocab["aircraft_type"])}')

if __name__ == '__main__':
    import sys
    if sys.argv[1:] == ['--id']: print(data_id())
    else: main()
