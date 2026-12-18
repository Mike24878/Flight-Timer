"""Export the minutes-to-landing network to site/model/eta.onnx + eta.json and check it against JAX.
Input x [batch, F+1]: the destination model's inputs (scaled the same way) plus dest_idx, the destination's index in
eta.json "classes" (fed raw). Output minutes [batch, 1]. Run: python3 wip/model/nn/export_eta.py [--params eta_v1.npz]"""
import argparse, json, os
import numpy as np, onnx, onnxruntime as ort
from onnx import helper as H, TensorProto as T, numpy_helper as NH
HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache'); SITE = os.path.join(HERE, '..', '..', '..', 'site', 'model')

def build(p, meta):
    inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}; DI = len(inputs)
    num_idx = [i for i, n in enumerate(inputs) if not n.endswith('_idx')]
    ap = np.array(meta['ap'], np.float32)
    am, asd = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]; gm, gsd = meta['mean'][cols['gs_kt']], meta['std'][cols['gs_kt']]
    rad = np.pi / 180; nodes, inits, n = [], [], [0]
    def c(arr, dt=np.float32):
        n[0] += 1; nm = f'c{n[0]}'; inits.append(NH.from_array(np.asarray(arr, dt), nm)); return nm
    def op(t, ins, **kw):
        n[0] += 1; out = f'{t.lower()}{n[0]}'; nodes.append(H.make_node(t, ins, [out], **kw)); return out
    col = lambda i: op('Gather', ['x', c(i, np.int64)], axis=1)                 # [B]
    idx = lambda i: op('Cast', [col(i)], to=T.INT64)
    di = idx(DI)
    A = lambda k: op('Gather', [c(ap[:, k]), di], axis=0)                        # per-row airport constant [B]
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
    ea = op('Gather', [c(p['ea']), idx(cols['airline_idx'])], axis=0); et = op('Gather', [c(p['et']), idx(cols['aircraft_type_idx'])], axis=0)
    ed = op('Gather', [c(p['ed']), di], axis=0)
    xin = op('Concat', [xn, ea, et, ed] + [u1(f) for f in pf] + [u1(op('Div', [naive, c(60.0)]))], axis=1)
    h = op('Relu', [op('Add', [op('MatMul', [xin, c(p['w1'])]), c(p['b1'])])])
    h = op('Relu', [op('Add', [op('MatMul', [h, c(p['w2'])]), c(p['b2'])])])
    corr = op('Mul', [op('Add', [op('MatMul', [h, c(p['w3'])]), c(p['b3'])]), c(10.0)])
    nodes.append(H.make_node('Add', [u1(naive), corr], ['minutes']))
    g = H.make_graph(nodes, 'eta', [H.make_tensor_value_info('x', T.FLOAT, ['batch', DI + 1])],
                     [H.make_tensor_value_info('minutes', T.FLOAT, ['batch', 1])], inits)
    m = H.make_model(g, opset_imports=[H.make_opsetid('', 17)], producer_name='flight-timer wip/model/nn'); m.ir_version = 8
    onnx.checker.check_model(m); return m

def main():
    a = argparse.ArgumentParser(); a.add_argument('--params', default='eta_v1.npz'); a.add_argument('--out', default=SITE); a = a.parse_args()
    meta = json.load(open(os.path.join(C_DIR, 'meta.json'))); p = dict(np.load(os.path.join(C_DIR, a.params)))
    m = build(p, meta); os.makedirs(a.out, exist_ok=True); onnx.save(m, os.path.join(a.out, 'eta.onnx'))
    spec = {'version': 1, 'kind': 'minutes_to_land', 'inputs': meta['inputs'] + ['dest_idx'], 'classes': meta['classes'], 'output': 'minutes',
            'mean': [round(v, 6) for v in meta['mean']] + [0], 'std': [round(v, 6) for v in meta['std']] + [1], 'vocab': meta['vocab'], 'max_minutes': 120}
    json.dump(spec, open(os.path.join(a.out, 'eta.json'), 'w'), separators=(',', ':'))
    import jax.numpy as jnp
    from eta import forward
    D = np.load(os.path.join(C_DIR, 'data.npz')); ok = D['yva'] >= 0; X = D['Xva'][ok][:4096]; y = D['yva'][ok][:4096]
    cols = {n: i for i, n in enumerate(meta['inputs'])}; num_idx = jnp.array([i for i, n in enumerate(meta['inputs']) if not n.endswith('_idx')])
    ref = np.asarray(forward({k: jnp.asarray(v) for k, v in p.items()}, jnp.asarray(X), jnp.asarray(y), jnp.asarray(np.array(meta['ap'], np.float32)), cols, num_idx,
                             meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']], meta['mean'][cols['gs_kt']], meta['std'][cols['gs_kt']]))
    got = ort.InferenceSession(os.path.join(a.out, 'eta.onnx')).run(None, {'x': np.concatenate([X, y[:, None].astype(np.float32)], 1)})[0][:, 0]
    print(f'eta.onnx {os.path.getsize(os.path.join(a.out, "eta.onnx")) / 1024:.0f} KB; max |minutes diff| {np.abs(ref - got).max():.2e} on 4,096 val rows')

if __name__ == '__main__':
    main()
