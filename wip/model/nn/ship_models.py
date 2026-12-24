"""Compare freshly trained browser models with the ones in the app, and install them only if they are better.

  python ship_models.py                 compare the newest finished runs, install nothing
  python ship_models.py --pack          the same, and write cache/models_to_send.zip (send this file back)
  python ship_models.py --zip F         compare the models inside F instead of cache/runs*
  python ship_models.py --install       copy models that pass into site/model/ (does not commit or push)

Both models are scored as the real ONNX files, on the same val rows, with inputs built as site/model.js builds them. In the app a plane's
history is only known since it was selected, so each model is scored with full history and with none. To be installed, a new model must with no
history gain at least MIN_TOP1 / MIN_MAE AND have a 95% interval above zero (bootstrap over planes, as rows of one plane are not independent),
and must not lose more than that margin with full history.
Caveat: the new model's epoch and settings were picked on these val rows, so the comparison leans slightly in its favour."""
import argparse, glob, json, os, re, shutil, subprocess, sys, tempfile, zipfile, zlib
import numpy as np, pandas as pd, onnxruntime as ort
import histaug
from rundirs import newest_finished, is_smoke
HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache'); SITE = os.path.normpath(os.path.join(HERE, '../../../site/model'))
VAL_CSV = os.path.join(HERE, '..', 'data', 'val.csv.gz')
MIN_TOP1, MIN_MAE, SLACK = 0.003, 0.05, 1.0   # needed gain: 0.3 points of top-1, 0.05 min; SLACK x that much loss is allowed with full history
IDX = {'airline_idx': 'airline', 'aircraft_type_idx': 'aircraft_type', 'origin_idx': 'origin'}   # input -> vocabulary key
FLAG = {'turn_rate': 'turn_rate_missing', **{f'h{L}_dist': f'h{L}_missing' for L in histaug.LAGS}}   # where a value can be missing

class Rows:
    """val rows: numbers from the full training table, strings (airline, type, origin, label, plane) from val.csv.gz"""
    def __init__(self, step):
        self.meta = json.load(open(os.path.join(C_DIR, 'meta_full.json'))); D = np.load(os.path.join(C_DIR, 'data_full.npz')); base = np.load(os.path.join(C_DIR, 'data.npz'))
        assert (D['yva'] == base['yva']).all(), 'data_full.npz and data.npz have different rows: delete cache/data*.npz and run again'
        v = pd.read_csv(VAL_CSV, usecols=['hex', 'callsign', 'aircraft_type', 'origin', 'label', 't_to_land_min'], dtype=str).fillna('')
        assert len(v) == len(base['ttl_va']) and np.allclose(v['t_to_land_min'].astype(float), base['ttl_va'], atol=1e-2), 'val.csv.gz changed since data.npz was made: delete cache/data*.npz and run again'
        self.sel = np.arange(0, len(v), step); v = v.iloc[self.sel]; self.X = D['Xva'][self.sel]; self.t = base['ttl_va'][self.sel]
        s = lambda c: v[c].to_numpy(dtype=object)
        self.hex, self.label = s('hex').astype(str), s('label').astype(str)
        self.str = {'airline': [c.strip()[:3] for c in s('callsign')], 'aircraft_type': [c.strip() for c in s('aircraft_type')], 'origin': [c.strip() for c in s('origin')]}
        self.classes = self.meta['classes']; self.col = {n: i for i, n in enumerate(self.meta['inputs'])}
        E = np.load(os.path.join(C_DIR, 'eta_extra.npz')); self.E = {k: E[k] for k in ('cond', 'class_to_cidx')}; self.tb = E['tbin_va'][self.sel]; self.hr = E['utc_hour_va'][self.sel]; self.hist = E['hist_va'][self.sel]
        self.extra = {**{'cond:' + str(n): k for k, n in enumerate(E['cond_names'])}, **{'hist:' + str(n): k for k, n in enumerate(E['hist_names'])}}
        use = [g for g, probe in (('hist', 'h10_missing'), ('traj', 'tr0_mask')) if probe in self.col]; self.info = histaug.dest_info(self.meta['inputs'], use)
    def table(self, H): return self.X if H is None or self.info is None else histaug.trunc_dest(self.X.copy(), H, self.info)
    def inputs(self, spec, H, dest=None):
        """the model's input matrix, as site/model.js would build it from the model's own json. dest: airport code per row (landing-time model)"""
        X = self.table(H); out = np.zeros((len(X), len(spec['inputs'])), np.float32); hist = self.hist if H is None else histaug.trunc_eta(self.hist.copy(), H)
        if dest is not None:
            sx = {c: i for i, c in enumerate(spec['classes'])}; tx = {c: i for i, c in enumerate(self.classes)}
            di = np.array([sx.get(c, 0) for c in dest]); ti = np.array([tx.get(c, -1) for c in dest])
        for j, n in enumerate(spec['inputs']):
            miss = None
            if n == 'dest_idx': v = di
            elif n == 'utc_hour': v = self.hr
            elif n in self.extra and n[0] == 'c': v = np.where(ti >= 0, self.E['cond'][self.E['class_to_cidx'][np.maximum(ti, 0)], self.tb, self.extra[n]], 0)
            elif n in self.extra: v = hist[:, self.extra[n]]
            elif n in IDX:   # looked up from the string, as in the app; 0 = unknown
                m = {k: i for i, k in enumerate((spec.get('vocab') or {}).get(IDX[n], [])) if i and k}
                v = np.array([m.get(k, 0) for k in self.str[IDX[n]]])
            elif n in self.col:
                v = X[:, self.col[n]] * self.meta['std'][self.col[n]] + self.meta['mean'][self.col[n]]
                if n in FLAG: miss = X[:, self.col[FLAG[n]]] > 0.5
            else: raise ValueError(f'the training table has no input "{n}"')
            if 'mean' in spec: v = (v - spec['mean'][j]) / spec['std'][j]
            out[:, j] = v if miss is None else np.where(miss, 0, v)   # the app feeds a missing value as 0 after scaling
        return out

def app_check(d, kind):
    """the app's own checks on the json (site/model.js), when node is installed; a model the app refuses must not be installed"""
    node = shutil.which('node')
    if not node: print(f'(node not found: {kind}.json not checked with site/model.js)'); return
    js = "require(process.argv[1]);const s=JSON.parse(require('fs').readFileSync(process.argv[2]));console.log((process.argv[3]==='eta'?MODEL.validateEta:MODEL.validate)(s).join('; '))"
    r = subprocess.run([node, '-e', js, os.path.join(SITE, '..', 'model.js'), os.path.join(d, kind + '.json'), kind], capture_output=True, text=True)
    if r.returncode or r.stdout.strip(): raise ValueError(f'the app would refuse {kind}.json: {r.stdout.strip() or r.stderr.strip()[-300:]}')

class Model:
    def __init__(self, d, kind):
        app_check(d, kind); self.dir, self.kind = d, kind; self.spec = json.load(open(os.path.join(d, kind + '.json')))
        self.s = ort.InferenceSession(os.path.join(d, kind + '.onnx'), providers=['CPUExecutionProvider'])
        if [i.name for i in self.s.get_inputs()] != ['x'] or len(self.s.get_outputs()) != 1: raise ValueError(f'{kind}.onnx needs exactly one input "x" and one output')
    def run(self, x):
        y = np.concatenate([self.s.run(None, {'x': x[i:i + 2048]})[0] for i in range(0, len(x), 2048)])
        width = len(self.spec['classes']) if self.kind == 'dest' else len(self.spec.get('quantiles') or [0])
        if y.ndim != 2 or y.shape[1] != width: raise ValueError(f'{self.kind}.onnx gives {y.shape[1:]} numbers per row, {self.kind}.json says {width}')
        if not np.isfinite(y).all(): raise ValueError(f'{self.kind}.onnx gives NaN or infinite outputs')
        return y

def score_dest(m, R, H):
    """per-row top-1 and top-3 hits, and the top-1 airport code"""
    lg = m.run(R.inputs(m.spec, H)); top = np.array(m.spec['classes'])[np.argsort(-lg, 1, kind='stable')[:, :3]]
    return {'top1': (top[:, 0] == R.label).astype(float), 'top3': (top == R.label[:, None]).any(1).astype(float)}, top[:, 0]

def score_eta(m, R, H, dest):
    """per-row absolute error in minutes of the value the app shows (etaOut in site/model.js); NaN where the model does not know the airport"""
    y = np.sort(m.run(R.inputs(m.spec, H, dest)), 1); q = m.spec.get('quantiles') or []; n = y.shape[1]
    p = m.spec.get('point_estimate_column'); i = 0 if n == 1 else q.index(0.5) if 0.5 in q else p if isinstance(p, int) else n >> 1
    return np.where(np.isin(dest, m.spec['classes']), np.abs(np.maximum(y[:, min(i, n - 1)], 0) - R.t), np.nan)

def interval(diffs, hexes, B=2000):
    """95% interval of the mean of per-row differences (averaged over the arrays in diffs, NaN = row not counted), resampling whole planes"""
    u, inv = np.unique(hexes, return_inverse=True); rng = np.random.default_rng(0); pick = rng.integers(len(u), size=(B, len(u))); m = 0
    for d in diffs:
        ok = ~np.isnan(d); s = np.bincount(inv[ok], d[ok], len(u)); c = np.bincount(inv[ok], minlength=len(u)).astype(float)
        m = m + s[pick].sum(1) / c[pick].sum(1)
    return np.percentile(m / len(diffs), [2.5, 97.5])

def newest_eta():
    d = [x for x in glob.glob(os.path.join(C_DIR, 'runs_eta', '*')) if os.path.exists(os.path.join(x, 'DONE')) and not is_smoke(x)]
    return max(d, key=os.path.getmtime) if d else None

def main():
    p = argparse.ArgumentParser(); p.add_argument('--pack', action='store_true'); p.add_argument('--install', action='store_true'); p.add_argument('--zip', default=''); p.add_argument('--step', type=int, default=3, help='use every Nth val row')
    p.add_argument('--dest_dir', default=''); p.add_argument('--eta_dir', default=''); a = p.parse_args()
    if a.step < 1: p.error('--step must be 1 or more')
    with tempfile.TemporaryDirectory() as tmp: return compare(a, tmp)

def compare(a, tmp):
    if a.zip:
        try:
            with zipfile.ZipFile(a.zip) as z:
                for n in ('dest.onnx', 'dest.json', 'eta.onnx', 'eta.json'):   # only these names are read; paths inside the zip are ignored
                    if n in z.namelist():
                        with open(os.path.join(tmp, n), 'wb') as f: f.write(z.read(n))
        except (OSError, zipfile.BadZipFile, zlib.error, EOFError) as e: print(f'Cannot read {a.zip} ({e}). Nothing installed.'); return 1
        dd = ed = tmp
    else:
        rd, re_ = newest_finished(False), newest_eta(); dd = a.dest_dir or (rd and os.path.join(rd, 'export')); ed = a.eta_dir or (re_ and os.path.join(re_, 'export'))
    have = {k: d for k, d in (('dest', dd), ('eta', ed)) if d and all(os.path.exists(os.path.join(d, f'{k}.{x}')) for x in ('onnx', 'json'))}
    if not have: print('No finished models found. Run run_tonight.sh first (a SMOKE=1 test does not count).'); return 1
    if a.pack:   # before scoring, so the file exists even if scoring fails
        f = os.path.join(C_DIR, 'models_to_send.zip')
        with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as z:
            for k, d in have.items():
                for x in ('onnx', 'json'): z.write(os.path.join(d, f'{k}.{x}'), f'{k}.{x}')
            for d, n in ((have.get('dest'), 'results.md'), (have.get('eta'), 'report.md')):
                if d and os.path.exists(os.path.join(d, '..', n)): z.write(os.path.join(d, '..', n), n)
        print(f'Packed {f} ({os.path.getsize(f) / 1024:.0f} KB)')
    R = Rows(a.step); out = {}; guess = {}; lines = []
    print(f'\n{len(R.label)} val rows of {len(set(R.hex))} planes. "no history" is what the app sees just after a plane is selected.\n')
    def load_new(k, score):   # a broken new model is reported and left out; it never replaces anything
        try: m = Model(have[k], k); return m, score(m)
        except Exception as e: print(f'{k}: the new model cannot be used, keeping the old one ({e})'); out[k] = False; return None, None
    old = Model(SITE, 'dest'); so = {}
    for H in (0, None): so[H], guess['old', H] = score_dest(old, R, H)
    new, sn = load_new('dest', lambda m: {H: score_dest(m, R, H) for H in (0, None)}) if 'dest' in have else (None, None)
    if new:
        for H in (0, None): guess['new', H] = sn[H][1]; sn[H] = sn[H][0]
        d = {H: sn[H]['top1'] - so[H]['top1'] for H in (0, None)}; lo, hi = interval([d[0]], R.hex)
        out['dest'] = bool(d[0].mean() >= MIN_TOP1 and lo > 0 and d[None].mean() >= -SLACK * MIN_TOP1)
        for H, n in ((0, 'no history'), (None, 'full history')):
            for k in ('top1', 'top3'): lines.append(f'| destination, {n} | {k} | {so[H][k].mean():.1%} | {sn[H][k].mean():.1%} | {("BETTER" if out["dest"] else "keep the old one") if k == "top1" else ""} |')
        lines.append(f'| destination, no history | top1 gain, 95% interval | | {100 * d[0].mean():+.2f} points ({100 * lo:+.2f} to {100 * hi:+.2f}) | |')
    if 'eta' in have:
        eo = Model(SITE, 'eta'); g = 'new' if out.get('dest') else 'old'
        cases = [(H, src, R.label if src == 'airport known' else guess[g, H]) for H in (0, None) for src in ('airport known', 'airport guessed')]
        base = [score_eta(eo, R, H, dest) for H, _, dest in cases]
        en, sc = load_new('eta', lambda m: [score_eta(m, R, H, dest) for H, _, dest in cases])
        if en:
            diff = [o - n for o, n in zip(base, sc)]   # NaN unless both models know the airport
            gain = lambda H: np.mean([np.nanmean(x) for (h, _, _), x in zip(cases, diff) if h == H]); lo, hi = interval(diff[:2], R.hex)
            covered = all((~np.isnan(n)).mean() >= (~np.isnan(o)).mean() - 0.005 for o, n in zip(base, sc))   # must not answer for fewer rows
            out['eta'] = bool(covered and gain(0) >= MIN_MAE and lo > 0 and gain(None) >= -SLACK * MIN_MAE)
            for (H, src, _), o, n in zip(cases, base, sc):
                both = ~np.isnan(o - n); lab = 'no history' if H == 0 else 'full history'
                lines.append(f'| landing time, {lab} | average error, {src} | {o[both].mean():.2f} min | {n[both].mean():.2f} min | {"BETTER" if out["eta"] else "keep the old one"} |')
            lines.append(f'| landing time, no history | gain, 95% interval | | {gain(0):+.2f} min ({lo:+.2f} to {hi:+.2f}) | |')
            if not covered: print('eta: the new model knows fewer of the airports than the old one')
    if lines: print('\n'.join(['| model | score | in the app | new | verdict |', '|---|---|---|---|---|'] + lines))
    print()
    if a.install:
        for k, good in out.items():
            if not good: print(f'{k}: not installed'); continue
            for x in ('onnx', 'json'): shutil.copyfile(os.path.join(have[k], f'{k}.{x}'), os.path.join(SITE, f'{k}.{x}'))
            print(f'{k}: installed in site/model/')
        if any(out.values()):
            f = os.path.join(SITE, '..', 'sw.js'); s = open(f).read(); s2 = re.sub(r"(var CACHE = 'ft-v)(\d+)'", lambda m: f"{m[1]}{int(m[2]) + 1}'", s, count=1); open(f, 'w').write(s2); print('sw.js: cache version raised, so phones load the new models. Run the tests, then commit.')
    return 0

if __name__ == '__main__': sys.exit(main())
