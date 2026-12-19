"""Stable API to get destination-model logits for every row of the cached splits.

    from dest_predict import load
    pr = load('cache/runs/20260101_120000')      # a run dir written by auto_dest.py (config.json + params*.npz)
    pr = load('cache/params_v2.npz')             # or an old/shipped params file (default data + default inputs)
    lg = pr.logits('va')                         # float32 [rows, C]; split in 'tr', 'va', 'te'
    pr.classes                                   # list of C airport codes (same order as cache/meta.json 'classes')

Rows are aligned with cache/data.npz Xtr/Xva/Xte (= CSV row order; prep.py never drops rows, tagged data files keep that order).
Ensembles are averaged in logit space. For a callsign-prior model, train rows use the leave-this-plane-out prior (as in training).
Run once from wip/model/nn (or anywhere: paths are resolved from this file).
"""
import json, os
import numpy as np, jax, jax.numpy as jnp
from geo import forward

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')

class Predictor:
    def __init__(self, members, cfg, meta, data, prior=None):
        self.cfg, self.meta, self.D, self.prior = cfg, meta, data, prior
        self.classes = meta['classes']
        inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}
        num_idx = np.array(sorted(cols[n] for n in cfg['num_inputs']))
        AP = jnp.asarray(np.array(meta['ap'], np.float32)); am, asd = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]
        self.members = [{k: jnp.asarray(v) for k, v in m.items()} for m in members]
        def f(p, Z, pr):
            lg = forward(p, Z, AP, cols, num_idx, am, asd)
            return lg + p['wprior'] * pr if pr is not None else lg
        self._f = jax.jit(f)
    def logits(self, split, batch=1024):
        assert split in ('tr', 'va', 'te')
        X = self.D['X' + split]; out = []
        for i in range(0, len(X), batch):
            j = min(i + batch, len(X))
            pr = jnp.asarray(self.prior(split, np.arange(i, j), own=(split == 'tr'))) if self.prior else None
            Z = jnp.asarray(X[i:j])
            out.append(np.mean([np.asarray(self._f(p, Z, pr)) for p in self.members], 0))
        return np.concatenate(out).astype(np.float32)

def load(path):
    path = path if os.path.isabs(path) or os.path.exists(path) else os.path.join(HERE, path)
    ref = json.load(open(os.path.join(C_DIR, 'meta.json')))
    if path.endswith('.npz'):                                     # old-style: default data, default inputs
        cfg = dict(data='', num_inputs=[n for n in ref['inputs'] if not n.endswith('_idx')], prior=False)
        members = [dict(np.load(path))]
    else:
        cfg = json.load(open(os.path.join(path, 'config.json')))
        members = [dict(np.load(os.path.join(path, m))) for m in cfg['members']]
    sfx = '_' + cfg['data'] if cfg['data'] else ''
    meta = json.load(open(os.path.join(C_DIR, f'meta{sfx}.json'))); D = np.load(os.path.join(C_DIR, f'data{sfx}.npz'))
    assert meta['classes'] == ref['classes'], 'class order differs from cache/meta.json'
    D = {k: D[k] for k in D.files if k not in ('Xtr', 'Xva', 'Xte', 'ytr')} | {k: D[k] for k in ('Xtr', 'Xva', 'Xte', 'ytr')}
    prior = None
    if cfg.get('prior'):
        from train import Prior
        cols = {n: i for i, n in enumerate(meta['inputs'])}
        prior = Prior(D, cols, D['ytr'], len(meta['classes']))
    return Predictor(members, cfg, meta, D, prior)
