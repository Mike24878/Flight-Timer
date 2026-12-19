"""Writes parity.json: hand-made tracks and /api/conditions replies with the values the Python reference code gives, which
tests/model-features.test.mjs compares with site/model.js. Imports wip/model/nn/prep.py and prep_eta.py read-only (needs numpy, pandas).

  python3 tests/fixtures/model2/make_parity.py
"""
import json, math, os, sys
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', '..', 'wip', 'model', 'nn'))
sys.dont_write_bytecode = True
import prep, prep_eta

T0 = pd.Timestamp('2026-01-05T22:00:00Z')
def track(name, minutes, lat0=48.0, lon0=-20.0, origin='FRA', drop=()):
    """a plane flying a gentle curve west to east, a fix every 2 min (plus a 40 s one), minus the minutes in drop"""
    fx = []
    for m in minutes:
        if any(a <= m < b for a, b in drop): continue
        k = m / 60.0
        fx.append(dict(t=int((T0 + pd.Timedelta(minutes=m, seconds=7)).value // 10**6), lat=round(lat0 + 3 * k + 0.4 * math.sin(k * 3), 4), lon=round(lon0 + 9 * k, 4),
                       alt=round(20000 + 18000 * math.sin(k) + 11 * m), gs=round(420 + 3 * m % 60), trk=round((80 + 25 * math.cos(k * 3) + 7 * k) % 360, 1), rate=0))
    return dict(name=name, origin=origin, fixes=fx)
tracks = [track('steady', range(0, 71, 2)), track('gaps', range(0, 71, 2), drop=[(26, 36), (50, 52)], origin='ZZZ'),
          track('big gap', list(range(0, 41, 2)) + list(range(58, 71, 2)), origin='JFK'), track('short', range(0, 9, 2), origin='FRA'),
          track('dateline-free west', range(0, 71, 2), lat0=-33.0, lon0=150.0)]
VOC = ['<unk>', 'FRA', 'JFK']
for tr in tracks:
    F = tr['fixes']; tm = lambda f: pd.to_datetime(f['t'], unit='ms', utc=True).isoformat()
    df = pd.DataFrame(dict(time_utc=[tm(f) for f in F], hex='abc123', callsign='DLH1AB', lat=[f['lat'] for f in F], lon=[f['lon'] for f in F], alt_ft=[f['alt'] for f in F],
                           gs_kt=[f['gs'] for f in F], track_now=[f['trk'] for f in F], origin=tr['origin']))
    ex = prep.extra_cols(df, ['time', 'hist', 'age', 'origin', 'traj'], VOC)
    tr['dest'] = {k: (None if not np.isfinite(v[-1]) else float(v[-1])) for k, v in ex.items()}
    ms = np.array([f['t'] for f in F], np.int64)
    h = prep_eta.hist_features(np.zeros(len(F), np.int64), ms, df['lat'].to_numpy(float), df['lon'].to_numpy(float), df['alt_ft'].to_numpy(float))[-1]
    tr['eta_hist'] = {n: float(v) for n, v in zip(prep_eta.HIST_NAMES, h)}
    tr['now'] = F[-1]['t']
NOW = int(T0.value // 10**6) + 80 * 60000
def flat(j):   # as wip/model/make_conditions.mjs flattens a reply into the row prep_eta.cond_features reads
    m = j.get('metar') or {}; nas = j.get('nas') or {}; items = nas.get('items') or []; k = lambda x: next((i for i in items if i['kind'] == x), None); gdp = k('gdp')
    return dict(metar_age_min=round((j['at'] - m['obs']) / 6e4) if m.get('obs') else None, cat=m.get('cat'), ceil_ft=m.get('ceil'), vis_sm=m.get('vis'), wind_kt=m.get('wspd'), gust_kt=m.get('wgst'),
                gs=int(bool(k('gs'))) if j.get('nas') else None, gdp=int(bool(gdp)) if j.get('nas') else None, gdp_avg_min=gdp and gdp.get('avg'),
                arr_delay_avg_min=(nas.get('arrDelay') or {}).get('avg'), closed=int(bool(k('closed'))) if j.get('nas') else None)
at = NOW - 5 * 60000
replies = [dict(icao='KJFK', at=at, nas=dict(items=[dict(kind='gdp', avg=47, max=90), dict(kind='gs')], arrDelay=dict(src='gdp', avg=47, max=90)), metar=dict(cat='IFR', ceil=700, vis=2.5, wspd=18, wgst=31, obs=at - 17 * 60000)),
           dict(icao='EGLL', at=at, nas=None, metar=dict(cat='VFR', ceil=None, vis=10, wspd=6, wgst=None, obs=at - 41 * 60000)),
           dict(icao='KBOS', at=at, nas=dict(items=[], arrDelay=None), metar=None),
           dict(icao='KORD', at=at, nas=dict(items=[dict(kind='closed')], arrDelay=dict(src='arr', avg=12, min=5, max=20)), metar=dict(cat='LIFR', ceil=200, vis=0.5, wspd=0, wgst=None, obs=at - 3 * 60000)),
           dict(icao='KSEA', at=NOW - 31 * 60000, nas=None, metar=dict(cat='MVFR', ceil=2500, vis=6, wspd=9, wgst=15, obs=NOW - 40 * 60000)), None]
cond = [dict(reply=j, now=NOW, expect=[0.0] * 14 if (j is None or NOW - j['at'] > 30 * 60000) else [float(v) for v in prep_eta.cond_features(flat(j))]) for j in replies]
json.dump(dict(voc=VOC, tracks=tracks, cond=cond, names=prep_eta.COND_NAMES), open(os.path.join(HERE, 'parity.json'), 'w'), separators=(',', ':'))
print('parity.json:', len(tracks), 'tracks,', len(cond), 'condition replies;', 'dest keys', len(tracks[0]['dest']))
