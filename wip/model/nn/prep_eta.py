"""Builds cache/eta_extra.npz for eta2.py: per-row UTC hour / minute bin, and a table of destination-airport conditions by minute.
Row i of every split matches row i of cache/data.npz (checked by row count). Join rule (DATA.md leakage rule): for an airport and a row
time T use the latest poll with t <= T, valid for MAX_AGE_MIN minutes; otherwise all features are 0 (known=0). The lookup is keyed on the
destination *candidate* (true class when training, a guess when predicting), never on the label column as a special case.
table[airport_k, minute_bin, NF]; airport_k = class_to_cidx[class] (0 = airport has no polls). NF features = COND_NAMES.
Also builds hist_{tr,va,te} [N,12]: the plane's own past course (see HIST_NAMES / hist_features). Earlier rows of the same hex+callsign only.
Run: python3 prep_eta.py   (writes only cache/eta_extra.npz; ~1 min)"""
import json, os
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(HERE, '..', 'data'); C_DIR = os.path.join(HERE, 'cache')
MAX_AGE_MIN = 30
CAT = {'VFR': 0, 'MVFR': 1, 'IFR': 2, 'LIFR': 3}
COND_NAMES = ['known', 'faa_known', 'arr_delay_avg_min/30', 'gdp', 'gdp_avg_min/60', 'ground_stop', 'closed', 'cat/3', 'cat_ifr_or_worse',
              'wind_kt/20', 'gust_kt/20', 'log1p(ceil_ft)/10', 'vis_sm/10', 'metar_age_min/60']
NF = len(COND_NAMES)
LAGS = (10, 30, 60); TOL_MIN = 3
HIST_NAMES = [f'{n}_{L}' for L in LAGS for n in ('known', 'north_nm', 'east_nm', 'dalt_ft')]
NH = len(HIST_NAMES)

def hist_features(gid, ms, lat, lon, alt):
    """Own past course. For lag L in (10,30,60) min: the plane's latest earlier fix with time <= T-L (same hex+callsign) if it is at most TOL_MIN
    older than T-L, else all 0 (known=0). Features per lag: known, north_nm/(8L), east_nm/(8L), dalt_ft/10000, where north_nm = (lat-lat_prev)*60,
    east_nm = (lon-lon_prev)*60*cos(mean lat), dalt = alt-alt_prev (ft). 8L = nm flown in L min at 480 kt. Browser: keep each plane's fixes (time,lat,lon,alt)."""
    o = np.lexsort((ms, gid)); g, t = gid[o], ms[o] - ms.min(); comb = g * 10**13 + t
    out = np.zeros((len(ms), NH), np.float32)
    for j, L in enumerate(LAGS):
        pos = np.searchsorted(comb, comb - L * 60000, side='right') - 1; pc = np.maximum(pos, 0)
        ok = (pos >= 0) & (g[pc] == g) & ((t - L * 60000 - t[pc]) <= TOL_MIN * 60000)
        la, lo, al = lat[o], lon[o], alt[o]; la0, lo0, al0 = la[pc], lo[pc], al[pc]
        f = np.stack([ok.astype(np.float32), (la - la0) * 60 / (8 * L), (lo - lo0) * 60 * np.cos(np.radians((la + la0) / 2)) / (8 * L), (al - al0) / 10000], 1)
        f[~ok] = 0; out[o, 4 * j:4 * j + 4] = f
    return out

def cond_features(r):
    """r: dict of one /api/conditions airport entry (None/NaN = missing). Returns NF floats. The browser must compute exactly this."""
    def g(k):
        v = r.get(k); return np.nan if v is None or (isinstance(v, float) and np.isnan(v)) else v
    f = lambda v: 0.0 if np.isnan(v) else float(v)
    faa = any(not np.isnan(g(k)) for k in ['arr_delay_avg_min', 'gs', 'gdp', 'closed'])
    cat = CAT.get(g('cat'))
    ceil, vis = g('ceil_ft'), g('vis_sm')
    return [1.0, float(faa), min(f(g('arr_delay_avg_min')), 90) / 30, f(g('gdp')), f(g('gdp_avg_min')) / 60, f(g('gs')), f(g('closed')),
            0.0 if cat is None else cat / 3, float(cat is not None and cat >= 2), min(f(g('wind_kt')), 60) / 20, min(f(g('gust_kt')), 80) / 20,
            1.0 if np.isnan(ceil) else np.log1p(float(ceil)) / 10, 1.0 if np.isnan(vis) else min(float(vis), 10) / 10, min(f(g('metar_age_min')), 120) / 60]

def main():
    meta = json.load(open(os.path.join(C_DIR, 'meta.json'))); D = np.load(os.path.join(C_DIR, 'data.npz'))
    cix = {c: i for i, c in enumerate(meta['classes'])}
    cd = pd.read_csv(os.path.join(DATA, 'conditions.csv.gz')); cd = cd[cd['code'].isin(cix)].sort_values('t')
    codes = sorted(cd['code'].unique()); aidx = {c: i + 1 for i, c in enumerate(codes)}
    class_to_cidx = np.zeros(len(meta['classes']), np.int64)
    for c, k in aidx.items(): class_to_cidx[cix[c]] = k
    times, hist = {}, {}
    for s, k in [('train', 'tr'), ('val', 'va'), ('test', 'te')]:
        d = pd.read_csv(os.path.join(DATA, s + '.csv.gz'), usecols=['time_utc', 'hex', 'callsign', 'lat', 'lon', 'alt_ft'], dtype={'hex': str, 'callsign': str})
        assert len(d) == len(D['ttl_' + k]), ('row count mismatch', s, len(d))
        t = pd.to_datetime(d['time_utc'], utc=True)
        times[k] = ((t - pd.Timestamp('1970-01-01', tz='UTC')) // pd.Timedelta(milliseconds=1)).to_numpy(np.int64)
        gid = pd.factorize(d['hex'].fillna('') + '|' + d['callsign'].fillna(''))[0].astype(np.int64)
        hist[k] = hist_features(gid, times[k], d['lat'].to_numpy(float), d['lon'].to_numpy(float), d['alt_ft'].fillna(0).to_numpy(float))
    t0 = min(min(v.min() for v in times.values()), cd['t'].min()) // 60000 * 60000
    t1 = max(max(v.max() for v in times.values()), cd['t'].max())
    nb = int((t1 - t0) // 60000) + 2
    table = np.zeros((len(codes) + 1, nb, NF), np.float32)
    for code, g in cd.groupby('code'):
        a = aidx[code]; pt = ((g['t'].to_numpy() - t0) // 60000).astype(int); rows = g.to_dict('records')
        for j, r in enumerate(rows):          # poll j valid from its minute until the next poll or MAX_AGE_MIN, whichever first
            end = pt[j] + MAX_AGE_MIN + 1
            if j + 1 < len(rows): end = min(end, pt[j + 1])
            table[a, pt[j]:end] = cond_features(r)
    out = dict(cond=table, t0=np.int64(t0), class_to_cidx=class_to_cidx, codes=np.array(codes), cond_names=np.array(COND_NAMES), hist_names=np.array(HIST_NAMES))
    for k in ['tr', 'va', 'te']:
        out['utc_hour_' + k] = ((times[k] % 86400000) / 3.6e6).astype(np.float32); out['tbin_' + k] = ((times[k] - t0) // 60000).astype(np.int32); out['hist_' + k] = hist[k]
    from prep import save_npz
    save_npz(os.path.join(C_DIR, 'eta_extra.npz'), **out)
    for k in ['tr', 'va', 'te']:
        y = D['y' + k]; ok = y >= 0; a = class_to_cidx[y[ok]]
        print(k, 'rows', len(y), 'conditions known for true dest:', f'{table[a, out["tbin_" + k][ok], 0].mean():.3f}', ' dest in polled set:', f'{(a > 0).mean():.3f}', ' hist known 10/30/60 min:', *[f'{out["hist_" + k][:, 4 * j].mean():.2f}' for j in range(3)])
if __name__ == '__main__':
    main()
