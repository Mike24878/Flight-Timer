"""Export the trained airport-aware network to site/model/dest.onnx + dest.json (app model contract v1, opset 17)
and check that ONNX Runtime gives the same logits as JAX on validation rows.
Run: python3 wip/model/nn/export_onnx.py [--params params_v1.npz]
"""
import argparse, json, os
import numpy as np, onnx, onnxruntime as ort
from onnx import helper as H, TensorProto as T, numpy_helper as NH

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')
SITE = os.path.join(HERE, '..', '..', '..', 'site', 'model')

def build(p, meta):
    inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}
    num_idx = [i for i, n in enumerate(inputs) if not n.endswith('_idx')]
    ap = np.array(meta['ap'], np.float32); C = len(ap)
    alt_mean, alt_std = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]
    rad = np.pi / 180
    nodes, inits = [], []
    n = [0]
    def c(arr, dt=np.float32):
        n[0] += 1; name = f'c{n[0]}'; inits.append(NH.from_array(np.asarray(arr, dt), name)); return name
    def op(t, ins, **kw):
        n[0] += 1; out = f'{t.lower()}{n[0]}'; nodes.append(H.make_node(t, ins, [out], **kw)); return out
    col = lambda name: op('Gather', ['x', c(cols[name], np.int64)], axis=1)            # [B]
    u1 = lambda t: op('Unsqueeze', [t, c([1], np.int64)])                               # [B]->[B,1]
    # ---- plane summary h ----
    ia = op('Cast', [col('airline_idx')], to=T.INT64); it = op('Cast', [col('aircraft_type_idx')], to=T.INT64)
    xa = op('Gather', [c(p['ea']), ia], axis=0); xt = op('Gather', [c(p['et']), it], axis=0)
    xn = op('Gather', ['x', c(num_idx, np.int64)], axis=1)
    hin = op('Concat', [xn, xa, xt], axis=1)
    h = op('Relu', [op('Add', [op('MatMul', [hin, c(p['w1'])]), c(p['b1'])])])
    h = op('Relu', [op('Add', [op('MatMul', [h, c(p['w2'])]), c(p['b2'])])])
    # ---- pair features [B,C,K] (same formulas as geo.pair_features) ----
    lat = u1(op('Mul', [col('lat'), c(rad)])); lon = u1(op('Mul', [col('lon'), c(rad)]))
    alt = u1(op('Add', [op('Mul', [col('alt_ft'), c(alt_std)]), c(alt_mean)]))
    sn, cn = u1(col('sin_track_now')), u1(col('cos_track_now'))
    miss = u1(op('Greater', [col('track_avg5_missing'), c(0.5)]))
    sa = op('Where', [miss, sn, u1(col('sin_track_avg5'))]); ca = op('Where', [miss, cn, u1(col('cos_track_avg5'))])
    la, lo = ap[:, 0] * rad, ap[:, 1] * rad
    cl, sl = op('Cos', [lat]), op('Sin', [lat])
    cla, sla = c(np.cos(la)[None]), c(np.sin(la)[None])
    dlo = op('Sub', [c(lo[None]), lon])
    px, py = op('Mul', [cl, op('Cos', [lon])]), op('Mul', [cl, op('Sin', [lon])])
    ax, ay, az = c((np.cos(la) * np.cos(lo))[None]), c((np.cos(la) * np.sin(lo))[None]), c(np.sin(la)[None])
    sq = lambda a, b: (lambda d: op('Mul', [d, d]))(op('Sub', [a, b]))
    d = op('Mul', [op('Sqrt', [op('Add', [op('Add', [sq(px, ax), sq(py, ay)]), sq(sl, az)])]), c(3437.75)])
    e = op('Mul', [cla, op('Sin', [dlo])])
    nn_ = op('Sub', [op('Mul', [cl, sla]), op('Mul', [op('Mul', [sl, cla]), op('Cos', [dlo])])])
    r = op('Sqrt', [op('Add', [op('Add', [op('Mul', [e, e]), op('Mul', [nn_, nn_])]), c(1e-6)])])
    ang = lambda s, cc: (op('Div', [op('Add', [op('Mul', [e, s]), op('Mul', [nn_, cc])]), r]), op('Div', [op('Sub', [op('Mul', [e, cc]), op('Mul', [nn_, s])]), r]))
    cos_now, sin_now = ang(sn, cn); cos_avg, sin_avg = ang(sa, ca)
    hgt = op('Sub', [alt, c(ap[:, 2][None])])
    log1p = lambda t: op('Log', [op('Add', [t, c(1.0)])])
    glide = log1p(op('Clip', [op('Div', [hgt, op('Mul', [op('Add', [d, c(2.0)]), c(318.0)])]), c(0.0), c(50.0)]))
    big = op('Add', [op('Mul', [d, c(0.0)]), c(ap[:, 3][None])])  # broadcast to [B,C]
    feats = [op('Div', [d, c(500.0)]), log1p(op('Div', [d, c(10.0)])), cos_now, sin_now, cos_avg, sin_avg,
             op('Div', [hgt, c(10000.0)]), glide, big, log1p(op('Div', [op('Max', [hgt, c(0.0)]), c(1000.0)]))]
    pf = op('Concat', [op('Unsqueeze', [f, c([2], np.int64)]) for f in feats], axis=2)
    # ---- shared scorer g + bias + airline-airport affinity ----
    hw = op('Unsqueeze', [op('MatMul', [h, c(p['wh'])]), c([1], np.int64)])
    a = op('Relu', [op('Add', [op('Add', [op('MatMul', [pf, c(p['wp'])]), hw]), c(p['bg'])])])
    a = op('Relu', [op('Add', [op('MatMul', [a, c(p['wg2'])]), c(p['bg2'])])])
    s = op('Squeeze', [op('MatMul', [a, c(p['wg3'])]), c([2], np.int64)])
    aff = op('MatMul', [op('MatMul', [xa, c(p['U'])]), c(p['A'].T)])
    nodes.append(H.make_node('Add', [op('Add', [s, c(p['bias'][None])]), aff], ['logits']))
    g = H.make_graph(nodes, 'dest_geo', [H.make_tensor_value_info('x', T.FLOAT, ['batch', len(inputs)])],
                     [H.make_tensor_value_info('logits', T.FLOAT, ['batch', C])], inits)
    m = H.make_model(g, opset_imports=[H.make_opsetid('', 17)], producer_name='flight-timer wip/model/nn')
    m.ir_version = 8
    onnx.checker.check_model(m)
    return m

def main():
    a = argparse.ArgumentParser(); a.add_argument('--params', default='params_v1.npz'); a.add_argument('--out', default=SITE); a = a.parse_args()
    meta = json.load(open(os.path.join(C_DIR, 'meta.json'))); p = dict(np.load(os.path.join(C_DIR, a.params)))
    m = build(p, meta)
    os.makedirs(a.out, exist_ok=True)
    onnx.save(m, os.path.join(a.out, 'dest.onnx'))
    spec = {'version': 1, 'inputs': meta['inputs'], 'classes': meta['classes'], 'output': 'logits',
            'mean': [round(v, 6) for v in meta['mean']], 'std': [round(v, 6) for v in meta['std']], 'vocab': meta['vocab']}
    json.dump(spec, open(os.path.join(a.out, 'dest.json'), 'w'), separators=(',', ':'))
    # check: ONNX Runtime vs JAX on 4,096 validation rows
    import jax.numpy as jnp
    from geo import forward
    D = np.load(os.path.join(C_DIR, 'data.npz')); X = D['Xva'][:4096]
    cols = {n: i for i, n in enumerate(meta['inputs'])}; num_idx = np.array([i for i, n in enumerate(meta['inputs']) if not n.endswith('_idx')])
    ref = np.asarray(forward({k: jnp.asarray(v) for k, v in p.items()}, jnp.asarray(X), jnp.asarray(np.array(meta['ap'], np.float32)), cols, num_idx, meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]))
    got = ort.InferenceSession(os.path.join(a.out, 'dest.onnx')).run(None, {'x': X})[0]
    same = (ref.argmax(1) == got.argmax(1)).mean()
    print(f'dest.onnx {os.path.getsize(os.path.join(a.out, "dest.onnx")) / 1024:.0f} KB, dest.json {os.path.getsize(os.path.join(a.out, "dest.json")) / 1024:.0f} KB; '
          f'max |logit diff| {np.abs(ref - got).max():.2e}; same top-1 on {same:.4%} of 4,096 val rows')

if __name__ == '__main__':
    main()
