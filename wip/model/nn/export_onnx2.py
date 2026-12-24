"""Export a destination model trained with the extended architecture (origin embedding, residual blocks, trajectory encoder)
to ONNX opset 17 (standard ops only: Gather, MatMul, Pad, Slice, Concat, Reshape, ...), and check ONNX Runtime against JAX.
The shipped export_onnx.py is untouched. Not exportable: the callsign prior (needs a lookup table) -> use --drop_prior to
export the network without it (logits then differ from the trained big model).
All ensemble members are averaged inside the one file (--member N exports a single one).
Run: python3 export_onnx2.py --cfg runs/<ts>/config.json [--out DIR] [--member 0]
     python3 export_onnx2.py --params smoke.npz --data full --use time,hist,origin,traj --out /tmp/x   (for a train.py output)
"""
import argparse, json, os
import numpy as np, onnx, onnxruntime as ort
from onnx import helper as H, TensorProto as T, numpy_helper as NH
from geo import TRAJ_F

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')

def build(plist, meta, num_names, use_traj):
    """plist: parameter dicts of the ensemble members (same architecture); the logits are averaged, as in training"""
    allin = meta['inputs']; orig = 'eo' in plist[0]
    idx_names = ['airline_idx', 'aircraft_type_idx'] + (['origin_idx'] if orig else [])
    used = [n for n in allin if n in num_names or n in idx_names or (use_traj and n.startswith('tr') and n[2:3].isdigit())]
    cols = {n: i for i, n in enumerate(used)}; num_idx = [cols[n] for n in num_names]
    ap = np.array(meta['ap'], np.float32); C = len(ap)
    mean = [meta['mean'][allin.index(n)] for n in used]; std = [meta['std'][allin.index(n)] for n in used]
    alt_mean, alt_std = mean[cols['alt_ft']], std[cols['alt_ft']]
    rad = np.pi / 180
    nodes, inits = [], []; n = [0]
    def c(arr, dt=np.float32):
        n[0] += 1; name = f'c{n[0]}'; inits.append(NH.from_array(np.asarray(arr, dt), name)); return name
    def op(t, ins, **kw):
        n[0] += 1; out = f'{t.lower()}{n[0]}'; nodes.append(H.make_node(t, ins, [out], **kw)); return out
    col = lambda name: op('Gather', ['x', c(cols[name], np.int64)], axis=1)
    u1 = lambda t: op('Unsqueeze', [t, c([1], np.int64)])
    relu = lambda t: op('Relu', [t])
    lin = lambda t, w, b: op('Add', [op('MatMul', [t, c(w)]), c(b)])
    emb = lambda tab, name: op('Gather', [c(tab), op('Cast', [col(name)], to=T.INT64)], axis=0)
    # ---- pair features [B,C,K] (same formulas as geo.pair_features) ----
    lat = u1(op('Mul', [col('lat'), c(rad)])); lon = u1(op('Mul', [col('lon'), c(rad)]))
    alt = u1(op('Add', [op('Mul', [col('alt_ft'), c(alt_std)]), c(alt_mean)]))
    sn, cn = u1(col('sin_track_now')), u1(col('cos_track_now'))
    miss = u1(op('Greater', [col('track_avg5_missing'), c(0.5)]))
    sa = op('Where', [miss, sn, u1(col('sin_track_avg5'))]); ca = op('Where', [miss, cn, u1(col('cos_track_avg5'))])
    la, lo = ap[:, 0] * rad, ap[:, 1] * rad
    cl, sl_ = op('Cos', [lat]), op('Sin', [lat])
    cla, sla = c(np.cos(la)[None]), c(np.sin(la)[None])
    dlo = op('Sub', [c(lo[None]), lon])
    px, py = op('Mul', [cl, op('Cos', [lon])]), op('Mul', [cl, op('Sin', [lon])])
    ax, ay, az = c((np.cos(la) * np.cos(lo))[None]), c((np.cos(la) * np.sin(lo))[None]), c(np.sin(la)[None])
    sq = lambda a_, b_: (lambda d: op('Mul', [d, d]))(op('Sub', [a_, b_]))
    d = op('Mul', [op('Sqrt', [op('Add', [op('Add', [sq(px, ax), sq(py, ay)]), sq(sl_, az)])]), c(3437.75)])
    e = op('Mul', [cla, op('Sin', [dlo])])
    nn_ = op('Sub', [op('Mul', [cl, sla]), op('Mul', [op('Mul', [sl_, cla]), op('Cos', [dlo])])])
    r = op('Sqrt', [op('Add', [op('Add', [op('Mul', [e, e]), op('Mul', [nn_, nn_])]), c(1e-6)])])
    ang = lambda s, cc: (op('Div', [op('Add', [op('Mul', [e, s]), op('Mul', [nn_, cc])]), r]), op('Div', [op('Sub', [op('Mul', [e, cc]), op('Mul', [nn_, s])]), r]))
    cos_now, sin_now = ang(sn, cn); cos_avg, sin_avg = ang(sa, ca)
    hgt = op('Sub', [alt, c(ap[:, 2][None])])
    log1p = lambda t: op('Log', [op('Add', [t, c(1.0)])])
    glide = log1p(op('Clip', [op('Div', [hgt, op('Mul', [op('Add', [d, c(2.0)]), c(318.0)])]), c(0.0), c(50.0)]))
    big = op('Add', [op('Mul', [d, c(0.0)]), c(ap[:, 3][None])])
    feats = [op('Div', [d, c(500.0)]), log1p(op('Div', [d, c(10.0)])), cos_now, sin_now, cos_avg, sin_avg,
             op('Div', [hgt, c(10000.0)]), glide, big, log1p(op('Div', [op('Max', [hgt, c(0.0)]), c(1000.0)]))]
    pf = op('Concat', [op('Unsqueeze', [f, c([2], np.int64)]) for f in feats], axis=2)
    outs = []
    for p in plist:   # every ensemble member; the pair geometry above is shared
        # ---- plane summary h ----
        xa = emb(p['ea'], 'airline_idx'); xt = emb(p['et'], 'aircraft_type_idx')
        parts = [op('Gather', ['x', c(num_idx, np.int64)], axis=1), xa, xt]
        xo = None
        if orig: xo = emb(p['eo'], 'origin_idx'); parts.append(xo)
        if use_traj:
            Ct = p['tc1'].shape[1]; N = p['tw'].shape[0] // Ct; s0 = cols['tr0_de']
            sl = op('Slice', ['x', c([s0], np.int64), c([s0 + N * TRAJ_F], np.int64), c([1], np.int64)])
            t = op('Reshape', [sl, c([-1, N, TRAJ_F], np.int64)])
            def conv3(t, W, b):
                tp = op('Pad', [t, c([0, 1, 0, 0, 1, 0], np.int64)])
                sh = [op('Slice', [tp, c([i], np.int64), c([i + N], np.int64), c([1], np.int64)]) for i in range(3)]
                return lin(op('Concat', sh, axis=2), W, b)
            t = relu(conv3(t, p['tc1'], p['tb1'])); t = relu(conv3(t, p['tc2'], p['tb2']))
            parts.append(relu(lin(op('Reshape', [t, c([-1, N * Ct], np.int64)]), p['tw'], p['tbw'])))
        h = relu(lin(op('Concat', parts, axis=1), p['w1'], p['b1']))
        b = 0
        while f'rb{b}a' in p:
            r = lin(relu(lin(h, p[f'rb{b}a'], p[f'rb{b}ab'])), p[f'rb{b}b'], p[f'rb{b}bb']); h = op('Add', [h, r]); b += 1
        h = relu(lin(h, p['w2'], p['b2']))
        hw = op('Unsqueeze', [op('MatMul', [h, c(p['wh'])]), c([1], np.int64)])
        a = relu(op('Add', [op('Add', [op('MatMul', [pf, c(p['wp'])]), hw]), c(p['bg'])]))
        a = relu(lin(a, p['wg2'], p['bg2']))
        s = op('Squeeze', [op('MatMul', [a, c(p['wg3'])]), c([2], np.int64)])
        out = op('Add', [op('Add', [s, c(p['bias'][None])]), op('MatMul', [op('MatMul', [xa, c(p['U'])]), c(p['A'].T)])])
        if orig: out = op('Add', [out, op('MatMul', [op('MatMul', [xo, c(p['Uo'])]), c(p['Ao'].T)])])
        outs.append(out)
    out = outs[0] if len(outs) == 1 else op('Mul', [op('Sum', outs), c(1.0 / len(outs))])
    nodes.append(H.make_node('Identity', [out], ['logits']))
    g = H.make_graph(nodes, 'dest_geo2', [H.make_tensor_value_info('x', T.FLOAT, ['batch', len(used)])],
                     [H.make_tensor_value_info('logits', T.FLOAT, ['batch', C])], inits)
    m = H.make_model(g, opset_imports=[H.make_opsetid('', 17)], producer_name='flight-timer wip/model/nn'); m.ir_version = 8
    onnx.checker.check_model(m)
    return m, used, mean, std

def main():
    ap_ = argparse.ArgumentParser()
    ap_.add_argument('--cfg', default=''); ap_.add_argument('--member', type=int, default=-1, help='-1 = average all members')
    ap_.add_argument('--params', default=''); ap_.add_argument('--data', default='full'); ap_.add_argument('--use', default='all')
    ap_.add_argument('--out', default=os.path.join(C_DIR, 'export2')); ap_.add_argument('--drop_prior', action='store_true')
    a = ap_.parse_args()
    if a.cfg:
        cfgp = a.cfg if os.path.isabs(a.cfg) else os.path.join(C_DIR, a.cfg); d = os.path.dirname(cfgp); cfg = json.load(open(cfgp))
        meta = json.load(open(os.path.join(d, cfg['meta']))); pfs = [os.path.join(d, x) for x in (cfg['members'] if a.member < 0 else [cfg['members'][a.member]])]; num_names = cfg['num_inputs']
        dtag = cfg['data']
    else:
        meta = json.load(open(os.path.join(C_DIR, f'meta_{a.data}.json'))); pf = os.path.join(C_DIR, a.params); pfs = [pf]; dtag = a.data
        cf = json.load(open(pf + '.cfg.json')) if os.path.exists(pf + '.cfg.json') else None
        num_names = cf['num_inputs'] if cf else [n for n in meta['inputs'] if not n.endswith('_idx')]
    plist = [dict(np.load(f)) for f in pfs]; p = plist[0]
    if 'wprior' in p:
        if not a.drop_prior: raise SystemExit('model uses the callsign prior (big model only): not exportable; pass --drop_prior to export without it')
        for q in plist: q.pop('wprior')
    m, used, mean, std = build(plist, meta, num_names, 'tc1' in p)
    os.makedirs(a.out, exist_ok=True); onnx.save(m, os.path.join(a.out, 'dest.onnx'))
    spec = {'version': 2, 'inputs': used, 'classes': meta['classes'], 'output': 'logits', 'mean': [round(v, 6) for v in mean], 'std': [round(v, 6) for v in std], 'vocab': meta['vocab']}
    if a.cfg and cfg.get('temperature'): spec['temperature'] = cfg['temperature']
    json.dump(spec, open(os.path.join(a.out, 'dest.json'), 'w'), separators=(',', ':'))
    # check ONNX Runtime vs JAX on 4096 val rows
    import jax.numpy as jnp
    from geo import forward
    D = np.load(os.path.join(C_DIR, f'data_{dtag}.npz' if dtag else 'data.npz')); X = D['Xva'][:4096]
    allin = meta['inputs']; cols = {n: i for i, n in enumerate(allin)}; ni = np.array(sorted(cols[n] for n in num_names))
    ref = np.mean([np.asarray(forward({k: jnp.asarray(v) for k, v in q.items()}, jnp.asarray(X), jnp.asarray(np.array(meta['ap'], np.float32)), cols, ni, meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']])) for q in plist], 0)
    got = ort.InferenceSession(os.path.join(a.out, 'dest.onnx')).run(None, {'x': np.ascontiguousarray(X[:, [cols[n] for n in used]])})[0]
    print(f'dest.onnx {os.path.getsize(os.path.join(a.out, "dest.onnx")) / 1024:.0f} KB, {len(plist)} member(s), {len(used)} inputs; max |logit diff| {np.abs(ref - got).max():.2e}; same top-1 on {(ref.argmax(1) == got.argmax(1)).mean():.4%} of 4096 val rows')

if __name__ == '__main__':
    main()
