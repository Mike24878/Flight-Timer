"""Export an eta2.py model (single or ensemble, optional quantile heads) to <out>/eta.onnx + eta.json (default cache/eta2_export, NOT site/)
and check ONNX Runtime against JAX. Input x [batch, F+2+14+12], all float:
  [0:F]      the destination model's inputs, scaled like eta.json mean/std (same as dest.onnx)
  F          dest_idx   index of the destination in "classes"
  F+1        utc_hour   UTC time of day in hours (0-24), e.g. getUTCHours()+getUTCMinutes()/60
  F+2..F+15  cond       prep_eta.cond_features of the /api/conditions entry for the destination (zeros if none or older than 30 min)
  F+16..F+27 hist       prep_eta.hist_features (own past course, zeros if unknown)
Unused groups (model trained without --cond/--tod/--hist) are ignored. Output minutes [batch, nq] (quantiles listed in eta.json; the 0.5 column is
the point estimate; columns are NOT sorted, sort in the app). Run: python3 export_eta2.py [--params eta_v2.npz] [--out cache/eta2_export]"""
import argparse, json, os
import numpy as np, onnx, onnxruntime as ort
from onnx import helper as H, TensorProto as T, numpy_helper as NH
HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache'); NF, NHH = 14, 12

def build(plist, cfg, meta):
    inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}; DI = len(inputs)
    num_idx = [i for i, n in enumerate(inputs) if not n.endswith('_idx')]
    ap = np.array(meta['ap'], np.float32)
    am, asd = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]; gm, gsd = meta['mean'][cols['gs_kt']], meta['std'][cols['gs_kt']]
    rad = np.pi / 180; nodes, inits, n = [], [], [0]
    def c(arr, dt=np.float32):
        n[0] += 1; nm = f'c{n[0]}'; inits.append(NH.from_array(np.asarray(arr, dt), nm)); return nm
    def op(t, ins, **kw):
        n[0] += 1; out = f'{t.lower()}{n[0]}'; nodes.append(H.make_node(t, ins, [out], **kw)); return out
    col = lambda i: op('Gather', ['x', c(i, np.int64)], axis=1)
    idx = lambda i: op('Cast', [col(i)], to=T.INT64)
    di = idx(DI); hr = col(DI + 1)
    A = lambda k: op('Gather', [c(ap[:, k]), di], axis=0)
    lat, lon = op('Mul', [col(cols['lat']), c(rad)]), op('Mul', [col(cols['lon']), c(rad)])
    alt = op('Add', [op('Mul', [col(cols['alt_ft']), c(asd)]), c(am)])
    sn, cn = col(cols['sin_track_now']), col(cols['cos_track_now'])
    miss = op('Greater', [col(cols['track_avg5_missing']), c(0.5)])
    sa = op('Where', [miss, sn, col(cols['sin_track_avg5'])]); ca = op('Where', [miss, cn, col(cols['cos_track_avg5'])])
    la, lo = op('Mul', [A(0), c(rad)]), op('Mul', [A(1), c(rad)]); el, big = A(2), A(3)
    cl, sl, cla, sla = op('Cos', [lat]), op('Sin', [lat]), op('Cos', [la]), op('Sin', [la])
    dlo = op('Sub', [lo, lon])
    px, py = op('Mul', [cl, op('Cos', [lon])]), op('Mul', [cl, op('Sin', [lon])])
    ax, ay = op('Mul', [cla, op('Cos', [lo])]), op('Mul', [cla, op('Sin', [lo])])
    sq = lambda a, b: (lambda d: op('Mul', [d, d]))(op('Sub', [a, b]))
    d = op('Mul', [op('Sqrt', [op('Add', [op('Add', [sq(px, ax), sq(py, ay)]), sq(sl, sla)])]), c(3437.75)])
    e = op('Mul', [cla, op('Sin', [dlo])])
    nn_ = op('Sub', [op('Mul', [cl, sla]), op('Mul', [op('Mul', [sl, cla]), op('Cos', [dlo])])])
    r = op('Sqrt', [op('Add', [op('Add', [op('Mul', [e, e]), op('Mul', [nn_, nn_])]), c(1e-6)])])
    ang = lambda s, cc: (op('Div', [op('Add', [op('Mul', [e, s]), op('Mul', [nn_, cc])]), r]), op('Div', [op('Sub', [op('Mul', [e, cc]), op('Mul', [nn_, s])]), r]))
    cos_now, sin_now = ang(sn, cn); cos_avg, sin_avg = ang(sa, ca)
    hgt = op('Sub', [alt, el]); log1p = lambda t: op('Log', [op('Add', [t, c(1.0)])])
    glide = log1p(op('Clip', [op('Div', [hgt, op('Mul', [op('Add', [d, c(2.0)]), c(318.0)])]), c(0.0), c(50.0)]))
    d500 = op('Div', [d, c(500.0)])
    pf = [d500, log1p(op('Div', [d, c(10.0)])), cos_now, sin_now, cos_avg, sin_avg, op('Div', [hgt, c(10000.0)]), glide, big,
          log1p(op('Div', [op('Max', [hgt, c(0.0)]), c(1000.0)]))]
    gs = op('Max', [op('Add', [op('Mul', [col(cols['gs_kt']), c(gsd)]), c(gm)]), c(100.0)])
    naive = op('Mul', [op('Div', [op('Mul', [d500, c(500.0)]), gs]), c(60.0)])
    u1 = lambda t: op('Unsqueeze', [t, c([1], np.int64)])
    xn = op('Gather', ['x', c(num_idx, np.int64)], axis=1)
    tail = [u1(f) for f in pf] + [u1(op('Div', [naive, c(60.0)]))]
    if cfg['cond']: tail.append(op('Gather', ['x', c(list(range(DI + 2, DI + 2 + NF)), np.int64)], axis=1))
    if cfg['tod']:
        a1 = op('Mul', [hr, c(2 * np.pi / 24)]); a2 = op('Mul', [op('Add', [hr, op('Div', [A(1), c(15.0)])]), c(2 * np.pi / 24)])
        tail += [u1(op('Sin', [a1])), u1(op('Cos', [a1])), u1(op('Sin', [a2])), u1(op('Cos', [a2]))]
    if cfg['hist']: tail.append(op('Gather', ['x', c(list(range(DI + 2 + NF, DI + 2 + NF + NHH)), np.int64)], axis=1))
    outs = []
    for p in plist:
        parts = [xn, op('Gather', [c(p['ea']), idx(cols['airline_idx'])], axis=0), op('Gather', [c(p['et']), idx(cols['aircraft_type_idx'])], axis=0)]
        if cfg['emb_dim']: parts.append(op('Gather', [c(p['ed']), di], axis=0))
        h = op('Concat', parts + tail, axis=1)
        for i in range(cfg['layers']):
            z = op('Relu', [op('Add', [op('MatMul', [h, c(p[f'w{i + 1}'])]), c(p[f'b{i + 1}'])])])
            h = op('Add', [h, z]) if (cfg['res'] and i > 0) else z
        outs.append(op('Mul', [op('Add', [op('MatMul', [h, c(p['wo'])]), c(p['bo'])]), c(10.0)]))
    corr = outs[0]
    for o in outs[1:]: corr = op('Add', [corr, o])
    if len(outs) > 1: corr = op('Div', [corr, c(float(len(outs)))])
    nodes.append(H.make_node('Add', [u1(naive), corr], ['minutes']))
    g = H.make_graph(nodes, 'eta2', [H.make_tensor_value_info('x', T.FLOAT, ['batch', DI + 2 + NF + NHH])],
                     [H.make_tensor_value_info('minutes', T.FLOAT, ['batch', len(cfg['quantiles'])])], inits)
    m = H.make_model(g, opset_imports=[H.make_opsetid('', 17)], producer_name='flight-timer wip/model/nn'); m.ir_version = 8
    onnx.checker.check_model(m); return m

def main():
    a = argparse.ArgumentParser(); a.add_argument('--params', default='eta_v2.npz'); a.add_argument('--out', default=os.path.join(C_DIR, 'eta2_export')); a = a.parse_args()
    import jax.numpy as jnp
    from eta2 import load, forward, DEFAULT
    from prep_eta import COND_NAMES, HIST_NAMES
    meta = json.load(open(os.path.join(C_DIR, 'meta.json'))); cfg, plist = load(os.path.join(C_DIR, a.params)); cfg = {**DEFAULT, **cfg}
    m = build([{k: np.asarray(v) for k, v in p.items()} for p in plist], cfg, meta); os.makedirs(a.out, exist_ok=True); onnx.save(m, os.path.join(a.out, 'eta.onnx'))
    extra = 2 + NF + NHH
    spec = {'version': 2, 'kind': 'minutes_to_land', 'inputs': meta['inputs'] + ['dest_idx', 'utc_hour'] + ['cond:' + n for n in COND_NAMES] + ['hist:' + n for n in HIST_NAMES], 'classes': meta['classes'],
            'output': 'minutes', 'quantiles': cfg['quantiles'], 'point_estimate_column': cfg['quantiles'].index(0.5), 'mean': [round(v, 6) for v in meta['mean']] + [0] * extra,
            'std': [round(v, 6) for v in meta['std']] + [1] * extra, 'vocab': meta['vocab'], 'max_minutes': 120, 'cfg': cfg}
    json.dump(spec, open(os.path.join(a.out, 'eta.json'), 'w'), separators=(',', ':'))
    D = np.load(os.path.join(C_DIR, 'data.npz')); XE = np.load(os.path.join(C_DIR, 'eta_extra.npz')); ok = np.where(D['yva'] >= 0)[0][::25][:4096]
    X = D['Xva'][ok]; y = D['yva'][ok]; hr = XE['utc_hour_va'][ok]; E = XE['cond'][XE['class_to_cidx'][y], XE['tbin_va'][ok]]; Hh = XE['hist_va'][ok]
    cols = {n: i for i, n in enumerate(meta['inputs'])}; num_idx = jnp.array([i for i, n in enumerate(meta['inputs']) if not n.endswith('_idx')])
    ref = np.mean([np.asarray(forward(p, cfg, jnp.asarray(X), jnp.asarray(y), jnp.asarray(E), jnp.asarray(hr), jnp.asarray(Hh), jnp.asarray(np.array(meta['ap'], np.float32)), cols, num_idx,
                   meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']], meta['mean'][cols['gs_kt']], meta['std'][cols['gs_kt']])) for p in plist], 0)
    xin = np.concatenate([X, y[:, None].astype(np.float32), hr[:, None], E, Hh], 1).astype(np.float32)
    got = ort.InferenceSession(os.path.join(a.out, 'eta.onnx')).run(None, {'x': xin})[0]
    print(f'eta.onnx {os.path.getsize(os.path.join(a.out, "eta.onnx")) / 1024:.0f} KB, {len(plist)} member(s), quantiles {cfg["quantiles"]}; max |minutes diff| {np.abs(ref - got).max():.2e} on {len(X)} val rows '
          f'(cond known {int(E[:, 0].sum())}, hist10 known {int(Hh[:, 0].sum())})')

if __name__ == '__main__':
    main()
