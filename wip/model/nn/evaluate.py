"""Evaluate a destination model (inference only): accuracy, calibration, breakdowns, temperature scaling.

Run: python3 wip/model/nn/evaluate.py [--params params_v2.npz] [--data data.npz] [--meta meta.json] [--name v2]
     python3 wip/model/nn/evaluate.py --onnx site/model/dest.onnx        # ONNX vs JAX top-1 agreement on 4096 val rows

Assumption: the forward function is geo.forward(p, Z, ap, cols, num_idx, alt_mean, alt_std), which adapts to extra params
(origin embedding, trajectory encoder, ...) by inspecting the params dict; the data/meta pair must be the one the params
were trained on. To use another forward pass `--forward module:function` with the same signature.
Val hex ids are taken from wip/model/data/val.csv.gz (rows align with Xva; verified by count + lat/label).
Writes cache/eval_temperature.json and cache/eval_report_<name>.md (only eval_* files are written to cache/).
"""
import argparse, importlib, json, os, zlib
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')
VAL_CSV = os.path.join(HERE, '..', 'data', 'val.csv.gz')
BUCKETS = [(2, 10), (10, 30), (30, 60), (60, 1e9)]

def logits_for(a, meta, X, batch=8192):
    import jax, jax.numpy as jnp
    mod, fn = a.forward.split(':'); forward = getattr(importlib.import_module(mod), fn)
    p = {k: jnp.asarray(v) for k, v in np.load(os.path.join(C_DIR, a.params)).items()}
    cols = {n: i for i, n in enumerate(meta['inputs'])}; num_idx = np.array([i for i, n in enumerate(meta['inputs']) if not n.endswith('_idx')])
    ap = jnp.asarray(np.array(meta['ap'], np.float32)); am, as_ = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]
    f = jax.jit(lambda Z: forward(p, Z, ap, cols, num_idx, am, as_))
    return np.concatenate([np.asarray(f(jnp.asarray(X[i:i + batch]))) for i in range(0, len(X), batch)]).astype(np.float64)

def softmax(z):
    z = z - z.max(1, keepdims=True); e = np.exp(z); return e / e.sum(1, keepdims=True)

def logloss(P, y): return float(-np.log(np.clip(P[np.arange(len(y)), y], 1e-12, 1)).mean())
def brier(P, y):
    Y = np.zeros_like(P); Y[np.arange(len(y)), y] = 1; return float(((P - Y) ** 2).sum(1).mean())

def ece_table(P, y, bins=15):
    conf = P.max(1); ok = P.argmax(1) == y; edges = np.linspace(0, 1, bins + 1); rows = []; e = 0.0
    for i in range(bins):
        m = (conf > edges[i]) & (conf <= edges[i + 1]) if i else (conf <= edges[1])
        if m.sum() == 0: continue
        c, acc = conf[m].mean(), ok[m].mean(); e += m.mean() * abs(c - acc); rows.append((edges[i], edges[i + 1], int(m.sum()), c, acc))
    return float(e), rows

def metrics(P, y):
    r = np.argsort(-P, 1)[:, :5]; hit = r == y[:, None]
    return dict(n=len(y), top1=hit[:, 0].mean(), top3=hit[:, :3].any(1).mean(), top5=hit.any(1).mean(), ll=logloss(P, y), ece=ece_table(P, y)[0], brier=brier(P, y))

def fit_T(Z, y):
    """Golden-section search on log T minimising log loss."""
    f = lambda lt: logloss(softmax(Z / np.exp(lt)), y)
    lo, hi, g = np.log(0.2), np.log(5.0), (np.sqrt(5) - 1) / 2
    c, d = hi - g * (hi - lo), lo + g * (hi - lo); fc, fd = f(c), f(d)
    for _ in range(40):
        if fc < fd: hi, d, fd = d, c, fc; c = hi - g * (hi - lo); fc = f(c)
        else: lo, c, fc = c, d, fd; d = lo + g * (hi - lo); fd = f(d)
    return float(np.exp((lo + hi) / 2))

def onnx_check(path, a, meta, D):
    import onnxruntime as ort
    X = D['Xva'][:4096]; ref = logits_for(a, meta, X); got = ort.InferenceSession(path).run(None, {'x': X})[0]
    print(f'{path}: top-1 agreement with JAX on {len(X)} val rows = {(ref.argmax(1) == got.argmax(1)).mean():.4%}; max |logit diff| {np.abs(ref - got).max():.2e}')

def main():
    ap_ = argparse.ArgumentParser()
    ap_.add_argument('--params', default='params_v2.npz'); ap_.add_argument('--data', default='data.npz'); ap_.add_argument('--meta', default='meta.json')
    ap_.add_argument('--name', default=None); ap_.add_argument('--forward', default='geo:forward'); ap_.add_argument('--onnx', default=None)
    a = ap_.parse_args(); a.name = a.name or os.path.splitext(a.params)[0].replace('params_', '')
    meta = json.load(open(os.path.join(C_DIR, a.meta))); D = np.load(os.path.join(C_DIR, a.data))
    if a.onnx: return onnx_check(a.onnx, a, meta, D)
    X, y, seen, ttl = D['Xva'], D['yva'], D['seen_va'], D['ttl_va']; cls = meta['classes']; ap = np.array(meta['ap'])
    known = y >= 0   # val rows whose destination is not a train class have y = -1: unpredictable, excluded from all metrics
    n_unk = int((~known).sum())
    # val hex (for split by plane) from the raw val csv; verify alignment
    import pandas as pd
    v = pd.read_csv(VAL_CSV, usecols=['hex', 'lat', 'label']); hexes = None
    if len(v) == len(y) and (v['label'].values[known] == np.array(cls)[y[known]]).all() and np.allclose(v['lat'].values, X[:, meta['inputs'].index('lat')], atol=1e-3):
        hexes = v['hex'].astype(str).values
    else: print('WARNING: val.csv.gz does not align with Xva; falling back to a contiguous-block split (not by plane)')
    hexes = hexes[known] if hexes is not None else None
    X, y, seen, ttl = X[known], y[known], seen[known], ttl[known]
    Z = logits_for(a, meta, X); P = softmax(Z)
    out = [f'# Evaluation: {a.name}', '', f'params `{a.params}`, data `{a.data}`, meta `{a.meta}`; {len(y)} val rows ({n_unk} rows with destination outside the train classes excluded), {len(cls)} airports, hex alignment verified: {hexes is not None}', '']
    m = metrics(P, y)
    fmt = lambda m: f"| {m['n']} | {m['top1']:.2%} | {m['top3']:.2%} | {m['top5']:.2%} | {m['ll']:.4f} | {m['ece']:.4f} | {m['brier']:.4f} |"
    H = '| n | top1 | top3 | top5 | logloss | ECE | Brier |\n|---|---|---|---|---|---|---|'
    out += ['## Overall (val)', H, fmt(m), '']
    e, rows = ece_table(P, y)
    out += ['## Reliability (15 bins, top-1 confidence)', '| bin | n | mean conf | accuracy | gap |', '|---|---|---|---|---|']
    out += [f'| {lo:.2f}-{hi:.2f} | {n} | {c:.3f} | {acc:.3f} | {c - acc:+.3f} |' for lo, hi, n, c, acc in rows] + ['']
    def breakdown(title, groups):
        o = [f'## {title}', '| group ' + H.split('\n')[0], '|---' + H.split('\n')[1]]
        for g, mask in groups:
            if mask.sum() >= 20: o.append(f'| {g} ' + fmt(metrics(P[mask], y[mask])))
        return o + ['']
    out += breakdown('By time to land', [(f'{lo}-{hi if hi < 1e8 else "inf"} min', (ttl >= lo) & (ttl < hi)) for lo, hi in BUCKETS])
    la, lo_ = ap[y, 0], ap[y, 1]
    us = (la > 24) & (la < 50) & (lo_ > -125) & (lo_ < -66); eu = (la > 35) & (la < 71) & (lo_ > -11) & (lo_ < 40)
    out += breakdown('By region of true airport', [('US', us), ('Europe', eu & ~us), ('other', ~us & ~eu)])
    out += breakdown('By airport size (true label)', [('big', ap[y, 3] > 0.5), ('small', ap[y, 3] <= 0.5)])
    out += breakdown('Callsign seen in train', [('seen', seen), ('unseen', ~seen)])
    pr = P.argmax(1); w = pr != y; pairs = {}
    for t, q in zip(y[w], pr[w]): pairs[(t, q)] = pairs.get((t, q), 0) + 1
    out += ['## 15 most common confusions (true -> predicted)', '| true | predicted | count | km apart |', '|---|---|---|---|']
    for (t, q), n in sorted(pairs.items(), key=lambda kv: -kv[1])[:15]:
        dk = 6371 * np.arccos(np.clip(np.sin(np.radians(ap[t, 0])) * np.sin(np.radians(ap[q, 0])) + np.cos(np.radians(ap[t, 0])) * np.cos(np.radians(ap[q, 0])) * np.cos(np.radians(ap[t, 1] - ap[q, 1])), -1, 1))
        out.append(f'| {cls[t]} | {cls[q]} | {n} | {dk:.0f} |')
    out.append('')
    # temperature: fit on half A, report on half B (and vice versa); half chosen by crc32(hex) parity
    half = np.array([zlib.crc32(h.encode()) & 1 for h in hexes], bool) if hexes is not None else np.arange(len(y)) >= len(y) // 2
    TA, TB = fit_T(Z[half], y[half]), fit_T(Z[~half], y[~half]); T = fit_T(Z, y)
    out += ['## Temperature scaling (T fit on one half of val planes, reported on the other)', '| fit half | T | eval half | ECE before | ECE after | logloss before | logloss after |', '|---|---|---|---|---|---|---|']
    res = []
    for name, Tf, ev in [('A', TA, ~half), ('B', TB, half)]:
        b, af = metrics(P[ev], y[ev]), metrics(softmax(Z[ev] / Tf), y[ev]); res.append((b, af))
        out.append(f"| {name} | {Tf:.3f} | {'B' if name == 'A' else 'A'} ({ev.sum()}) | {b['ece']:.4f} | {af['ece']:.4f} | {b['ll']:.4f} | {af['ll']:.4f} |")
    out += ['', f'Full-val T = {T:.3f} (used for saved value; held-out numbers above are the honest estimate). Top-1 is unchanged by T.', '']
    json.dump({'temperature': round(T, 4), 'T_halfA': round(TA, 4), 'T_halfB': round(TB, 4), 'params': a.params, 'data': a.data,
               'heldout_ece_before': [r[0]['ece'] for r in res], 'heldout_ece_after': [r[1]['ece'] for r in res]}, open(os.path.join(C_DIR, 'eval_temperature.json'), 'w'), indent=1)
    rp = os.path.join(C_DIR, f'eval_report_{a.name}.md'); open(rp, 'w').write('\n'.join(out)); print('\n'.join(out)); print('wrote', rp)

if __name__ == '__main__':
    main()
