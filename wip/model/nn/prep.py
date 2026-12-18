"""Turn wip/model/data/{train,val,test}.csv.gz into arrays for the airport-aware destination network.

Inputs are built exactly the way site/model.js builds them in the browser (model contract v1):
missing values become the training mean (0 after scaling), and *_missing flags mark them.
Run: python3 wip/model/nn/prep.py   ->  wip/model/nn/cache/data.npz (not committed)
"""
import json, os, gzip
import numpy as np, pandas as pd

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
MIN_VOCAB = 30  # rows an airline / type needs in train to get its own index (else 0 = unknown)

def load(split):
    df = pd.read_csv(os.path.join(DATA, f'{split}.csv.gz'), dtype={'origin': str, 'label': str, 'airline': str, 'aircraft_type': str, 'callsign': str, 'hex': str})
    return df

def main():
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
    def build(df):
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
        X = np.stack([cols[n] for n in INPUTS], 1).astype(np.float64)
        y = df['label'].map(lambda c: cix.get(c, -1)).to_numpy(np.int64)
        return X, y
    Xtr, ytr = build(tr); Xva, yva = build(va); Xte, yte = build(te)
    # mean/std over train, ignoring missing (NaN); index columns and lat/lon are passed raw (mean 0, std 1)
    mean = np.nanmean(Xtr, 0); std = np.nanstd(Xtr, 0)
    raw = [INPUTS.index(n) for n in ['lat', 'lon', 'sin_track_now', 'cos_track_now', 'sin_track_avg5', 'cos_track_avg5'] + IDX]
    flags = [INPUTS.index(n) for n in ['has_origin', 'track_avg5_missing', 'turn_rate_missing']]
    for j in raw + flags: mean[j], std[j] = 0.0, 1.0
    std[std < 1e-6] = 1.0
    def scale(X):
        Z = (X - mean) / std
        return np.where(np.isnan(Z), 0.0, Z).astype(np.float32)  # missing -> mean -> 0, as the app does
    # sin/cos of a missing track_avg5: raw columns, so NaN -> 0 here; the network falls back to track_now (see model)
    seen = set(tr['callsign'])
    meta = dict(inputs=INPUTS, classes=classes, vocab=vocab, mean=mean.tolist(), std=std.tolist(),
                ap=[[ap[c][2], ap[c][3], (ap[c][8] if len(ap[c]) > 8 and ap[c][8] is not None else 0), 1 if ap[c][6] == 'l' else 0] for c in classes])
    np.savez_compressed(os.path.join(OUT, 'data.npz'),
        Xtr=scale(Xtr), ytr=ytr, Xva=scale(Xva), yva=yva, Xte=scale(Xte), yte=yte,
        seen_va=va['callsign'].isin(seen).to_numpy(), seen_te=te['callsign'].isin(seen).to_numpy(),
        ttl_tr=tr['t_to_land_min'].to_numpy(np.float32), ttl_va=va['t_to_land_min'].to_numpy(np.float32), ttl_te=te['t_to_land_min'].to_numpy(np.float32),
        hex_tr=tr['hex'].to_numpy(str))
    json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'))
    print(f'train {len(ytr)} val {len(yva)} test {len(yte)}; classes {len(classes)}; '
          f'val labels outside classes {np.mean(yva < 0):.2%}, test {np.mean(yte < 0):.2%}; '
          f'vocab airline {len(vocab["airline"])} type {len(vocab["aircraft_type"])}')

if __name__ == '__main__':
    main()
