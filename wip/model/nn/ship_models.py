"""Compare freshly trained browser models with the ones in the app, and install them only if they are better.

  python ship_models.py                 compare the newest finished runs, install nothing
  python ship_models.py --pack          the same, and write cache/models_to_send.zip (send this file back)
  python ship_models.py --zip F         compare the models inside F instead of cache/runs*
  python ship_models.py --install       copy models that pass into site/model/ (does not commit or push)

Both models are scored as the real ONNX files, on the same val rows, in the same units. In the app a plane's history is only known since
it was selected, so each model is scored with full history and with none; a new model must win with none, and not lose with full history.
The app's model was trained on an older split and may have seen some of these planes, so the comparison leans in its favour."""
import argparse, glob, json, os, re, shutil, sys, tempfile, zipfile
import numpy as np, onnxruntime as ort
import histaug
from rundirs import newest_finished, is_smoke
HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache'); SITE = os.path.normpath(os.path.join(HERE, '../../../site/model'))
MIN_TOP1, MIN_MAE, SLACK = 0.003, 0.05, 1.0   # needed gain: 0.3 points of top-1, 0.05 min; SLACK x that much loss is allowed with full history
VOC = {'airline_idx': 'airline', 'aircraft_type_idx': 'aircraft_type', 'origin_idx': 'origin'}

def find_vocab(spec, name):
    """vocabulary list for an index input, whatever key style the export used"""
    v = spec.get('vocab') or {}
    for k in (name, name[:-4], VOC.get(name)):
        if k in v: return v[k]
    return None

class Rows:
    """val rows in raw units, by input name, from the full training table"""
    def __init__(self, step):
        self.meta = json.load(open(os.path.join(C_DIR, 'meta_full.json'))); D = np.load(os.path.join(C_DIR, 'data_full.npz')); base = np.load(os.path.join(C_DIR, 'data.npz'))
        assert (D['yva'] == base['yva']).all(), 'data_full.npz and data.npz have different rows: delete cache/data*.npz and run again'
        self.sel = np.arange(0, len(D['yva']), step); self.X = D['Xva'][self.sel]; self.y = base['yva'][self.sel]; self.t = base['ttl_va'][self.sel]
        self.classes = self.meta['classes']; self.col = {n: i for i, n in enumerate(self.meta['inputs'])}
        E = np.load(os.path.join(C_DIR, 'eta_extra.npz')); self.E = {k: E[k] for k in ('cond', 'class_to_cidx')}; self.tb = E['tbin_va'][self.sel]; self.hr = E['utc_hour_va'][self.sel]; self.hist = E['hist_va'][self.sel]
        use = [g for g, probe in (('hist', 'h10_missing'), ('traj', 'tr0_mask')) if probe in self.col]; self.info = histaug.dest_info(self.meta['inputs'], use)
    def table(self, H): return self.X if H is None or self.info is None else histaug.trunc_dest(self.X.copy(), H, self.info)
    def inputs(self, spec, H, dest=None):
        """the model's input matrix, scaled and indexed the way its own json says. dest: index into this table's classes"""
        X = self.table(H); out = np.zeros((len(X), len(spec['inputs'])), np.float32); hist = self.hist if H is None else histaug.trunc_eta(self.hist.copy(), H)
        for j, n in enumerate(spec['inputs']):
            if n == 'dest_idx':
                m = np.array([spec['classes'].index(c) if c in spec['classes'] else 0 for c in self.classes]); out[:, j] = m[dest]; continue
            if n == 'utc_hour': out[:, j] = self.hr; continue
            if n.startswith('cond:') or n.startswith('hist:'):
                k = [i for i in spec['inputs'] if i.startswith(n[:5])].index(n)
                out[:, j] = self.E['cond'][self.E['class_to_cidx'][dest], self.tb][:, k] if n[0] == 'c' else hist[:, k]; continue
            if n not in self.col: raise SystemExit(f'the training table has no input "{n}"')
            v = X[:, self.col[n]]
            if n.endswith('_idx'):
                a, b = find_vocab(self.meta, n), find_vocab(spec, n)
                if a is not None and b is not None and a != b: v = remap(a, b)[v.astype(int)]
                out[:, j] = v
            else: out[:, j] = (v * self.meta['std'][self.col[n]] + self.meta['mean'][self.col[n]] - spec['mean'][j]) / (spec['std'][j] or 1)
        return out

def remap(a, b):
    """index in vocabulary a -> index in vocabulary b, unknown -> 0. Works for lists and {value: index} maps."""
    ia = a if isinstance(a, dict) else {v: i for i, v in enumerate(a)}; ib = b if isinstance(b, dict) else {v: i for i, v in enumerate(b)}
    m = np.zeros(max(ia.values()) + 1, np.float32)
    for v, i in ia.items(): m[i] = ib.get(v, 0)
    return m

class Model:
    def __init__(self, d, kind):
        self.dir, self.kind = d, kind; self.spec = json.load(open(os.path.join(d, kind + '.json'))); self.s = ort.InferenceSession(os.path.join(d, kind + '.onnx'), providers=['CPUExecutionProvider'])
    def run(self, x): return np.concatenate([self.s.run(None, {'x': x[i:i + 2048]})[0] for i in range(0, len(x), 2048)])

def score_dest(m, R, H):
    lg = m.run(R.inputs(m.spec, H)); mc = np.array([R.classes.index(c) if c in R.classes else -2 for c in m.spec['classes']]); top = mc[np.argsort(-lg, 1)[:, :3]]
    return {'top1': float((top[:, 0] == R.y).mean()), 'top3': float((top == R.y[:, None]).any(1).mean())}, np.where(top[:, 0] < 0, 0, top[:, 0])

def score_eta(m, R, H, dest):
    ok = R.y >= 0; y = m.run(R.inputs(m.spec, H, np.where(ok, dest, 0))); q = m.spec.get('quantiles'); v = np.sort(y, 1)[:, m.spec.get('point_estimate_column', 0)] if q else y[:, 0]
    return float(np.abs(v[ok] - R.t[ok]).mean())

def newest_eta():
    d = [x for x in glob.glob(os.path.join(C_DIR, 'runs_eta', '*')) if os.path.exists(os.path.join(x, 'DONE')) and not is_smoke(x)]
    return max(d, key=os.path.getmtime) if d else None

def main():
    p = argparse.ArgumentParser(); p.add_argument('--pack', action='store_true'); p.add_argument('--install', action='store_true'); p.add_argument('--zip', default=''); p.add_argument('--step', type=int, default=3, help='use every Nth val row')
    p.add_argument('--dest_dir', default=''); p.add_argument('--eta_dir', default=''); a = p.parse_args(); tmp = None
    if a.zip:
        tmp = tempfile.mkdtemp(); z = zipfile.ZipFile(a.zip)
        for n in ('dest.onnx', 'dest.json', 'eta.onnx', 'eta.json'):   # only these names are read; paths inside the zip are ignored
            if n in z.namelist(): open(os.path.join(tmp, n), 'wb').write(z.read(n))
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
    R = Rows(a.step); out = {}; guess = {}
    print(f'\n{len(R.y)} val rows. "no history" is what the app sees just after a plane is selected.\n\n| model | score | in the app | new | verdict |\n|---|---|---|---|---|')
    old = Model(SITE, 'dest'); new = Model(have['dest'], 'dest') if 'dest' in have else None; so = {}; sn = {}
    for H in (0, None):
        so[H], guess['old', H] = score_dest(old, R, H)
        if new: sn[H], guess['new', H] = score_dest(new, R, H)
    if new:
        out['dest'] = sn[0]['top1'] - so[0]['top1'] >= MIN_TOP1 and sn[None]['top1'] - so[None]['top1'] >= -SLACK * MIN_TOP1
        for H, n in ((0, 'no history'), (None, 'full history')):
            for k in ('top1', 'top3'): print(f'| destination, {n} | {k} | {so[H][k]:.1%} | {sn[H][k]:.1%} | {("BETTER" if out["dest"] else "keep the old one") if k == "top1" else ""} |')
    if 'eta' in have:
        eo, en = Model(SITE, 'eta'), Model(have['eta'], 'eta'); g = 'new' if out.get('dest') else 'old'; r = {}
        for H, n in ((0, 'no history'), (None, 'full history')):
            for src, d in (('airport known', R.y), ('airport guessed', guess[g, H])): r[H, src] = (score_eta(eo, R, H, d), score_eta(en, R, H, d), n)
        gain = lambda H: np.mean([o - n for (h, _), (o, n, _) in r.items() if h == H])
        out['eta'] = bool(gain(0) >= MIN_MAE and gain(None) >= -SLACK * MIN_MAE)
        for (H, src), (o, n, lab) in r.items(): print(f'| landing time, {lab} | average error, {src} | {o:.2f} min | {n:.2f} min | {"BETTER" if out["eta"] else "keep the old one"} |')
    print()
    if a.install:
        for k, good in out.items():
            if not good: print(f'{k}: not installed'); continue
            for x in ('onnx', 'json'): shutil.copyfile(os.path.join(have[k], f'{k}.{x}'), os.path.join(SITE, f'{k}.{x}'))
            print(f'{k}: installed in site/model/')
        if any(out.values()):
            f = os.path.join(SITE, '..', 'sw.js'); s = open(f).read(); s2 = re.sub(r"(var CACHE = 'ft-v)(\d+)'", lambda m: f"{m[1]}{int(m[2]) + 1}'", s, count=1); open(f, 'w').write(s2); print('sw.js: cache version raised, so phones load the new models. Run the tests, then commit.')
    if tmp: shutil.rmtree(tmp)
    return 0

if __name__ == '__main__': sys.exit(main())
