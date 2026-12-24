"""Minutes-to-landing network v2 (JAX). eta.py's idea (naive straight-line minutes + learned correction) with switchable parts, all in cfg:
  cond      destination-airport conditions (prep_eta.cond_features, 14 numbers, 'known' flag; joined by destination and time, <=30 min old)
  tod       time of day: sin/cos of UTC hour and of destination local solar hour (utc + dest_lon/15)
  hist      own past course over 10/30/60 min (prep_eta.hist_features, 12 numbers; earlier rows of the same flight only)
  hidden, layers, res   MLP width / depth; res=True makes layers 2.. residual blocks (h + relu(h W))
  dropout, wd, emb_dim (per-airport embedding, 0 = none), lr
  quantiles list e.g. [0.1,0.5,0.9] -> pinball loss, the 0.5 head is the point estimate (output [B,nq] = naive + correction per head)
  mix_pred  fraction of training rows whose destination input is replaced by the destination model's top-1 (target stays the true time)
Ensembling: --seeds K trains K models and averages them. Needs cache/data.npz+meta.json (prep.py) and cache/eta_extra.npz (prep_eta.py); both are
built automatically by auto_eta.py. The destination model for top-3 scoring is cache/params_v2.npz or the newest cache/runs/*/ *.npz that is a destination
model (see find_dest_params); without one the predicted-destination scoring is skipped.
CLI:  python3 eta2.py --cond --tod --hist --epochs 30 --out eta_v2.npz       python3 eta2.py --smoke
Scores val with the true destination, the destination model's top-1, and the prob-weighted mean / median over its top-3 candidates."""
import argparse, glob, json, os, time
import numpy as np, jax, jax.numpy as jnp, optax
from geo import forward as dest_forward
from eta import pair_row, BUCKETS
import histaug
from rundirs import newest_finished, read_json, write_atomic

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')
NF, NH = 14, 12
DEFAULT = dict(cond=False, tod=False, hist=False, hidden=128, layers=2, res=False, dropout=0.0, wd=1e-4, emb_dim=8, lr=2e-3, quantiles=[0.5], mix_pred=0.0)

def ensure_arrays(log=print):
    """build cache/data.npz + meta.json (prep.py default build) and cache/eta_extra.npz (prep_eta.py) when missing, stale or damaged."""
    import prep
    prep.ensure()
    if not prep.fresh(os.path.join(C_DIR, 'eta_extra.npz')):
        log('building cache/eta_extra.npz (prep_eta.py)'); import prep_eta; prep_eta.main()

def find_dest_params():
    """destination model for top-3 scoring: newest finished cache/runs/<ts>/ written by auto_dest.py (config.json + params.npz),
    else cache/params_v2.npz, else None. Loaded through dest_predict.load, which handles new inputs and architectures."""
    # smoke runs are only used by a smoke test (SMOKE=1), never by a real run
    run = (newest_finished(True) if os.environ.get('SMOKE') == '1' else None) or newest_finished(False)
    classes = (read_json(os.path.join(C_DIR, 'meta.json')) or {}).get('classes')   # a run on older data may have other airports
    if run and (read_json(os.path.join(run, 'meta.json')) or {}).get('classes') == classes: return run
    f = os.path.join(C_DIR, 'params_v2.npz'); return f if os.path.exists(f) else None

def init(key, cfg, F_num, n_air, n_type, C):
    H, L, ED, nq = cfg['hidden'], cfg['layers'], cfg['emb_dim'], len(cfg['quantiles']); ks = jax.random.split(key, 16); gl = lambda k, i, o: jax.random.normal(k, (i, o)) * np.sqrt(2.0 / i)
    fin = F_num + 16 + ED + 11 + (NF if cfg['cond'] else 0) + (4 if cfg['tod'] else 0) + (NH if cfg['hist'] else 0)
    p = {'ea': jax.random.normal(ks[0], (n_air, 8)) * 0.1, 'et': jax.random.normal(ks[1], (n_type, 8)) * 0.1}
    if ED: p['ed'] = jax.random.normal(ks[2], (C, ED)) * 0.1
    d = fin
    for i in range(L): p[f'w{i + 1}'] = gl(ks[3 + i], d, H) * (0.3 if (cfg['res'] and i > 0) else 1.0); p[f'b{i + 1}'] = jnp.zeros(H); d = H
    p['wo'] = gl(ks[12], H, nq) * 0.01; p['bo'] = jnp.zeros(nq)
    return p

def tod_feats(hr, lon_dest):
    a = 2 * jnp.pi * hr / 24.0; b = 2 * jnp.pi * (hr + lon_dest / 15.0) / 24.0
    return jnp.stack([jnp.sin(a), jnp.cos(a), jnp.sin(b), jnp.cos(b)], 1)

def forward(p, cfg, Z, dest, E, hr, Hh, ap, cols, num_idx, am, asd, gs_mean, gs_std, key=None):
    """Z [B,F] scaled inputs, dest [B] class idx, E [B,NF] dest conditions (0 = unknown), hr [B] UTC hour, Hh [B,NH] history. Returns [B,nq] minutes."""
    ia = Z[:, cols['airline_idx']].astype(jnp.int32); it = Z[:, cols['aircraft_type_idx']].astype(jnp.int32)
    apr = ap[dest]; pf = pair_row(Z, apr, cols, am, asd)
    gs = jnp.maximum(Z[:, cols['gs_kt']] * gs_std + gs_mean, 100.0)
    naive = pf[:, 0] * 500.0 / gs * 60.0
    parts = [Z[:, num_idx], p['ea'][ia], p['et'][it]] + ([p['ed'][dest]] if cfg['emb_dim'] else []) + [pf, (naive / 60.0)[:, None]]
    if cfg['cond']: parts.append(E)
    if cfg['tod']: parts.append(tod_feats(hr, apr[:, 1]))
    if cfg['hist']: parts.append(Hh)
    h = jnp.concatenate(parts, 1)
    for i in range(cfg['layers']):
        z = jax.nn.relu(h @ p[f'w{i + 1}'] + p[f'b{i + 1}'])
        if key is not None and cfg['dropout'] > 0:
            key, k = jax.random.split(key); z = z * jax.random.bernoulli(k, 1 - cfg['dropout'], z.shape) / (1 - cfg['dropout'])
        h = h + z if (cfg['res'] and i > 0) else z
    return naive[:, None] + (h @ p['wo'] + p['bo']) * 10.0

def wmedian(vals, w):
    o = np.argsort(vals, 1); v = np.take_along_axis(vals, o, 1); ww = np.take_along_axis(w, o, 1); c = np.cumsum(ww, 1)
    return np.take_along_axis(v, (c >= 0.5 * c[:, -1:]).argmax(1)[:, None], 1)[:, 0]

class Data:
    """Host-side numpy arrays only; batches are moved to the device one at a time (GPU memory stays small)."""
    def __init__(self, limit=0, dest_params='auto'):
        self.meta = json.load(open(os.path.join(C_DIR, 'meta.json'))); D = np.load(os.path.join(C_DIR, 'data.npz')); X_ = np.load(os.path.join(C_DIR, 'eta_extra.npz'))
        m = self.meta; self.cols = {n: i for i, n in enumerate(m['inputs'])}; self.num_idx = jnp.array([i for i, n in enumerate(m['inputs']) if not n.endswith('_idx')])
        self.ap = jnp.asarray(np.array(m['ap'], np.float32)); self.C = len(m['classes']); c = self.cols
        self.am, self.asd, self.gm, self.gsd = m['mean'][c['alt_ft']], m['std'][c['alt_ft']], m['mean'][c['gs_kt']], m['std'][c['gs_kt']]
        self.cond, self.c2c = X_['cond'], X_['class_to_cidx']; self.limit = limit; self.guess = {}
        self.dest_path = find_dest_params() if dest_params == 'auto' else (os.path.join(C_DIR, dest_params) if dest_params else None)
        if self.dest_path and not os.path.exists(self.dest_path): self.dest_path = None
        self.s = {}
        for k in ['tr', 'va', 'te']:
            y = D['y' + k]; ok = np.where(y >= 0)[0]
            if limit: ok = ok[::max(1, len(ok) // limit)][:limit]
            self.s[k] = dict(X=D['X' + k][ok], y=y[ok], t=D['ttl_' + k][ok], hr=X_['utc_hour_' + k][ok], tb=X_['tbin_' + k][ok], Hh=X_['hist_' + k][ok], idx=ok)
    def E_of(self, dest, tb): return self.cond[self.c2c[dest], tb]
    def top_guess(self, k, topk=3, chunk=512):
        """destination model's top-k classes and probabilities for split k, cached on disk (full splits only). None if no destination model."""
        if self.dest_path is None: return None
        if (k, topk) in self.guess: return self.guess[(k, topk)]
        import prep
        fn = os.path.join(C_DIR, f'eta_destguess_{os.path.basename(self.dest_path.rstrip(os.sep))}_{int(os.path.getmtime(self.dest_path))}_{prep.data_id()}_{k}.npz')
        s = self.s[k]
        if prep.fresh(fn): z = np.load(fn)
        else:
            import dest_predict
            pr_ = dest_predict.load(self.dest_path); assert list(pr_.classes) == list(self.meta['classes']), 'destination model classes differ'
            T = float((getattr(pr_, 'cfg', None) or {}).get('temperature', 1.0) or 1.0)
            # in blocks: all train rows x all airports at once needed over 10 GB of RAM (more than WSL gives a laptop)
            full = pr_.D['X' + k]; n = len(full); step = n if pr_.prior else 65536; tops, prs = [], []
            for i in range(0, n, step):
                pr_.D['X' + k] = full[i:i + step]
                lg = pr_.logits(k) / T; lg = lg - lg.max(1, keepdims=True); P = np.exp(lg); P /= P.sum(1, keepdims=True)
                top = np.argsort(-P, 1)[:, :3].astype(np.int64); tops.append(top); prs.append(np.take_along_axis(P, top, 1).astype(np.float32))
            pr_.D['X' + k] = full; top, pr = np.concatenate(tops), np.concatenate(prs)
            prep.save_npz(fn, top=top, pr=pr); z = dict(top=top, pr=pr)
        r = (z['pr'][s['idx']][:, :topk], z['top'][s['idx']][:, :topk])
        self.guess[(k, topk)] = (r[1], r[0]); return self.guess[(k, topk)]

def _fwd(D, cfg):
    return lambda p, X, d, E, hr, Hh, key=None: forward(p, cfg, X, d, E, hr, Hh, D.ap, D.cols, D.num_idx, D.am, D.asd, D.gm, D.gsd, key)

def predict(D, cfg, plist, k, dest, bs=4096, H=None):
    """ensemble-mean quantile matrix [N,nq] (sorted per row) for split k with the given destination array (conditions looked up for that destination)."""
    s = D.s[k]; E = D.E_of(dest, s['tb']); f = _fwd(D, cfg)
    Hh_all = s['Hh'] if H is None else histaug.trunc_eta(s['Hh'].copy(), H)   # H: simulate only H minutes of history (scoring only)
    jf = jax.jit(lambda p, X, d, E, hr, Hh: f(p, X, d, E, hr, Hh))
    out = 0
    for p in plist:
        out = out + np.concatenate([np.asarray(jf(p, jnp.asarray(s['X'][i:i + bs]), jnp.asarray(dest[i:i + bs]), jnp.asarray(E[i:i + bs]), jnp.asarray(s['hr'][i:i + bs]), jnp.asarray(Hh_all[i:i + bs]))) for i in range(0, len(dest), bs)])
    return np.sort(out / len(plist), 1)

def mets(e, t):
    r = {'mae': float(np.abs(e).mean()), 'bias': float(e.mean())}
    for lo, hi in BUCKETS: m = (t >= lo) & (t < hi); r[f'mae_{lo}-{hi}'] = float(np.abs(e[m]).mean())
    return r

def evaluate(D, cfg, plist, k='va', topk=3, with_guess=True):
    cfg = {**DEFAULT, **cfg}; s = D.s[k]; t = s['t']; mi = cfg['quantiles'].index(0.5); res = {}
    q = predict(D, cfg, plist, k, s['y']); res['true'] = mets(q[:, mi] - t, t)
    if len(cfg['quantiles']) > 1: res['quantile_coverage'] = {str(qq): float((t < q[:, j]).mean()) for j, qq in enumerate(cfg['quantiles'])}; res['interval_width_mean'] = float((q[:, -1] - q[:, 0]).mean())
    g = D.top_guess(k, topk) if with_guess else None
    if g is None: res['note'] = 'predicted-destination scoring skipped (no destination model or disabled)'
    else:
        top, pr = g; ests = np.stack([predict(D, cfg, plist, k, top[:, j])[:, mi] for j in range(topk)], 1)
        res['top1_acc'] = float((top[:, 0] == s['y']).mean()); res['topk_contains_truth'] = float((top == s['y'][:, None]).any(1).mean()); res['dest_model'] = D.dest_path
        res['top1'] = mets(ests[:, 0] - t, t); res['topk_mean'] = mets((ests * pr).sum(1) / pr.sum(1) - t, t); res['topk_median'] = mets(wmedian(ests, pr) - t, t)
    return res

def evaluate_short(D, cfg, plist, k='va', Hs=histaug.SHORT_H, with_guess=True):
    """app-like scores: history inputs older than H minutes blanked (only meaningful when cfg['hist']). {str(H): {'true': mets, 'topk_mean': mets}}"""
    cfg = {**DEFAULT, **cfg}
    if not cfg['hist']: return None
    s = D.s[k]; t = s['t']; mi = cfg['quantiles'].index(0.5); g = D.top_guess(k, 3) if with_guess else None; out = {}
    for H in Hs:
        r = {'true': mets(predict(D, cfg, plist, k, s['y'], H=H)[:, mi] - t, t)}
        if g is not None:
            top, pr = g; ests = np.stack([predict(D, cfg, plist, k, top[:, j], H=H)[:, mi] for j in range(3)], 1); r['topk_mean'] = mets((ests * pr).sum(1) / pr.sum(1) - t, t)
        out[str(H)] = r
    return out

def fmt(r): return ' '.join(f'{a}={b:.2f}' for a, b in r.items())

def fit(D, cfg, epochs=8, patience=2, seed=0, batch=1024, log=print, deadline=None, hist_drop=0.5):
    """trains one model; returns (best params, val-MAE history (true destination), seconds of the last epoch)."""
    cfg = {**DEFAULT, **cfg}; tr, va = D.s['tr'], D.s['va']; mi = cfg['quantiles'].index(0.5); qs = jnp.asarray(cfg['quantiles'], jnp.float32)
    p = init(jax.random.PRNGKey(seed), cfg, len(D.num_idx), len(D.meta['vocab']['airline']), len(D.meta['vocab']['aircraft_type']), D.C)
    nb = len(tr['y']) // batch; steps = max(1, epochs * nb)
    opt = optax.adamw(optax.warmup_cosine_decay_schedule(0, cfg['lr'], max(1, min(500, steps // 10)), steps, cfg['lr'] * 0.02), weight_decay=cfg['wd']); st = opt.init(p); f = _fwd(D, cfg)
    drop = cfg['dropout'] > 0; scale = 2.0 / len(cfg['quantiles'])
    def loss_fn(p, X, d, E, hr, Hh, t, key):
        e = t[:, None] - f(p, X, d, E, hr, Hh, key if drop else None); return (jnp.maximum(qs * e, (qs - 1) * e).mean(0)).sum() * scale
    @jax.jit
    def step(p, st, X, d, E, hr, Hh, t, key):
        l, g = jax.value_and_grad(loss_fn)(p, X, d, E, hr, Hh, t, key); u, st = opt.update(g, st, p); return optax.apply_updates(p, u), st, l
    rng = np.random.default_rng(seed); arng = np.random.default_rng(seed + 12345); hd = hist_drop if cfg['hist'] else 0.0; key = jax.random.PRNGKey(seed + 1); best, bad, bp, hist, dt = 1e9, 0, p, [], 0
    g1 = D.top_guess('tr', 1) if cfg['mix_pred'] > 0 else None
    if cfg['mix_pred'] > 0 and g1 is None: log('  (mix_pred ignored: no destination model)')
    guess1 = None if g1 is None else g1[0][:, 0]
    for ep in range(epochs):
        t0 = time.monotonic(); perm = rng.permutation(len(tr['y'])); ls = []
        dest = tr['y'].copy()
        if guess1 is not None: m = rng.random(len(dest)) < cfg['mix_pred']; dest[m] = guess1[m]
        for i in range(0, nb * batch, batch):
            b = perm[i:i + batch]; key, k = jax.random.split(key); d = dest[b]
            p, st, l = step(p, st, jnp.asarray(tr['X'][b]), jnp.asarray(d), jnp.asarray(D.E_of(d, tr['tb'][b])), jnp.asarray(tr['hr'][b]), jnp.asarray(histaug.augment_eta(tr['Hh'][b], hd, arng)), jnp.asarray(tr['t'][b]), k); ls.append(l)
        dt = time.monotonic() - t0; q = predict(D, cfg, [p], 'va', va['y']); r = mets(q[:, mi] - va['t'], va['t']); hist.append(r['mae'])
        log(f'  epoch {ep + 1} loss={float(np.mean(jax.device_get(ls))):.3f} ({dt:.0f}s) val(true dest) {fmt(r)}')
        if r['mae'] < best - 0.01: best, bad, bp = r['mae'], 0, p
        else:
            bad += 1
            if bad >= patience: log('  early stop'); break
        if deadline and time.monotonic() > deadline: log('  deadline reached'); break
    return bp, hist, dt

def save(path, cfg, plist):
    d = {'cfg': json.dumps({**DEFAULT, **cfg, 'n_members': len(plist)})}
    for i, p in enumerate(plist):
        for k, v in p.items(): d[f'm{i}/{k}'] = np.asarray(v)
    write_atomic(path, lambda f: np.savez(f, **d))

def load(path):
    z = np.load(path); cfg = json.loads(str(z['cfg'])); n = cfg.get('n_members', 1)
    return cfg, [{k.split('/', 1)[1]: jnp.asarray(z[k]) for k in z.files if k.startswith(f'm{i}/')} for i in range(n)]

def main():
    a_ = argparse.ArgumentParser()
    for k, t, d in [('epochs', int, 8), ('batch', int, 1024), ('lr', float, 2e-3), ('patience', int, 2), ('seed', int, 0), ('seeds', int, 1), ('hidden', int, 128), ('layers', int, 2),
                    ('emb_dim', int, 8), ('dropout', float, 0.0), ('wd', float, 1e-4), ('limit', int, 0), ('mix_pred', float, 0.0), ('hist_drop', float, 0.5)]:
        a_.add_argument('--' + k, type=t, default=d)
    for k in ['cond', 'tod', 'hist', 'res', 'smoke', 'final', 'no_guess_eval']: a_.add_argument('--' + k, action='store_true')
    a_.add_argument('--quantiles', default='0.5', help='comma list, must contain 0.5'); a_.add_argument('--dest_params', default='auto', help="file in cache/, or 'auto'"); a_.add_argument('--out', default='eta_v2.npz')
    a = a_.parse_args(); ensure_arrays()
    if a.smoke: a.epochs, a.limit, a.out = 1, 20000, (a.out if a.out != 'eta_v2.npz' else 'eta2_smoke.npz')
    cfg = dict(cond=a.cond, tod=a.tod, hist=a.hist, res=a.res, hidden=a.hidden, layers=a.layers, dropout=a.dropout, wd=a.wd, emb_dim=a.emb_dim, lr=a.lr, quantiles=[float(x) for x in a.quantiles.split(',')], mix_pred=a.mix_pred)
    D = Data(a.limit, a.dest_params); print('cfg', cfg, 'train rows', len(D.s['tr']['y']), 'dest model', D.dest_path, 'devices', jax.devices(), flush=True)
    plist = []
    for s in range(a.seeds):
        print(f'seed {a.seed + s}', flush=True); plist.append(fit(D, cfg, a.epochs, a.patience, a.seed + s, a.batch, hist_drop=a.hist_drop)[0])
    save(os.path.join(C_DIR, a.out), cfg, plist)
    for k, name in [('va', 'VAL')] + ([('te', 'TEST')] if a.final else []):
        r = evaluate(D, cfg, plist, k, with_guess=not a.no_guess_eval)
        for kk, v in r.items(): print(name, kk, fmt(v) if isinstance(v, dict) and 'mae' in v else v)
        sh = evaluate_short(D, cfg, plist, k, with_guess=not a.no_guess_eval)
        for H, v in (sh or {}).items():
            for kk, m in v.items(): print(name, f'short-history H={H}min', kk, fmt(m))

if __name__ == '__main__':
    main()
