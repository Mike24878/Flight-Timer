"""Big landing-time model (GPU) and the small one that learns from it for the app. colab_eta.py runs this; by hand from wip/model/nn:

  python eta_big.py teacher --out eta_teacher --size huge --folds 5 --hours 5     the big model, one per fold of planes
  python eta_big.py student --out eta_student --teacher eta_teacher --hidden 512 --layers 4 --hours 1
  add --smoke for a quick plumbing test on a CPU. Running the same command again continues where it stopped.

Big model: minutes = straight-line minutes + correction. The correction comes from a residual network that sees the plane's numbers, its last
30 minutes (transformer over 16 points, also turned towards the destination), airline, type, origin, destination, the geometry between plane and
airport, and the weather and delays there. It gives 5 quantiles; the middle one is the estimate.
Folds: the planes are split into K groups and member k never sees group k. So the targets the small model learns from ("out of fold") are real
predictions, not answers the big model has memorised. On val and test rows the members are averaged.
No clock and no recording age: the recordings are about 2 h long, so both give away when one ends (see spare_minutes).
Scores: "clean" rows are those where the recording ran on long enough for the plane to land even if it was slow. Near the end of a recording only
quick flights have a known landing time, so errors there look smaller than they are. Choices are made on clean val rows."""
import argparse, json, os, sys, time
os.environ.setdefault('XLA_PYTHON_CLIENT_PREALLOCATE', 'false')
import numpy as np, jax, jax.numpy as jnp, optax
import eta2, histaug, prep
from eta import pair_row
from geo import TRAJ_F, TRAJ_N
from rundirs import read_json, write_atomic, write_json
from teacher import ln, dropout, make_optimizer, save_ckpt, tree_jnp, tree_np
import pickle

C_DIR = eta2.C_DIR; SPARE = 20.0; GROUPS = 'time,hist,age,origin,traj,prior'
SIZES = {'big': dict(width=768, blocks=6, d=64, tl=2, drop=0.1), 'huge': dict(width=1536, blocks=8, d=128, tl=3, drop=0.15), 'giant': dict(width=2560, blocks=10, d=192, tl=4, drop=0.2)}
TQ = [0.1, 0.25, 0.5, 0.75, 0.9]; SQ = [0.1, 0.5, 0.9]
F2 = TRAJ_F + 4   # each trajectory point also gets its position and heading relative to the destination

# ------------------------------------------------------------------------------------------------- data
class Data:
    def __init__(self, smoke=False):
        prep.ensure(); prep.ensure(GROUPS, 'full'); eta2.ensure_arrays()
        self.D = eta2.Data(0, None); D = self.D; full = np.load(os.path.join(C_DIR, 'data_full.npz')); self.meta = json.load(open(os.path.join(C_DIR, 'meta_full.json'))); m = self.meta
        assert m['classes'] == D.meta['classes']; self.cols = {n: i for i, n in enumerate(m['inputs'])}; g = m['groups']; skip = set(g['time']) | set(g['age']) | set(g['traj'])
        self.num = jnp.array([i for i, n in enumerate(m['inputs']) if not n.endswith('_idx') and n not in skip]); self.hinfo = histaug.dest_info(m['inputs'], ['hist', 'traj'])
        c = self.cols; self.am, self.asd, self.gm, self.gsd = (m[k][c[n]] for n in ('alt_ft', 'gs_kt') for k in ('mean', 'std')); self.t0 = c['tr0_de']
        self.ap = np.array(m['ap'], np.float32); self.s = D.s; bins = np.unique(np.concatenate([D.s[k]['tb'] for k in D.s])); br = np.flatnonzero(np.diff(bins) > 20); self.ends = np.r_[bins[br], bins[-1]]
        for k, s in self.s.items(): s['Xf'] = full['X' + k][s['idx']]; s['spare'], s['nm'] = self.spare_minutes(s); s['clean'] = s['spare'] >= SPARE
        u, inv = np.unique(full['hex_tr'][self.s['tr']['idx']], return_inverse=True); self.fold = np.random.default_rng(7).permutation(len(u))[inv]
        if smoke:
            for k in self.s: self.s[k] = {n: v[::40] for n, v in self.s[k].items()}
            self.fold = self.fold[::40]
    def spare_minutes(self, s):
        """minutes from the row to the end of its recording, minus a rough flying time. Uses only what is known at the row, never the answer."""
        c = self.cols; X = s['Xf']; la, lo = np.radians(X[:, c['lat']]), np.radians(X[:, c['lon']]); A = np.radians(self.ap[s['y'], :2]); gs = X[:, c['gs_kt']] * self.gsd + self.gm
        nm = 2 * 3440 * np.arcsin(np.sqrt(np.clip(np.sin((A[:, 0] - la) / 2) ** 2 + np.cos(la) * np.cos(A[:, 0]) * np.sin((A[:, 1] - lo) / 2) ** 2, 0, 1)))
        return self.ends[np.searchsorted(self.ends, s['tb'])] - s['tb'] - (nm / np.maximum(gs, 160) * 60 + 8), nm
    def cond(self, s, r): return self.D.E_of(s['y'][r], s['tb'][r])

def score(D, k, q, mid):
    """q: [rows, quantiles]"""
    s = D.s[k]; e = q[:, mid] - s['t']; c = s['clean']; a = np.abs(e); f = lambda w: float(a[w].mean()) if w.any() else float('nan')
    r = dict(clean=f(c), all=f(c | True), bias=float(e[c].mean()), within5=float((a[c] <= 5).mean()), within10=float((a[c] <= 10).mean()))
    for lo, hi in eta2.BUCKETS: r[f'{lo}-{hi} min out'] = f(c & (s['t'] >= lo) & (s['t'] < hi))
    r['range holds'] = float(((s['t'] >= q[c == c, 0]) & (s['t'] <= q[:, -1]))[c].mean()); return r

# ------------------------------------------------------------------------------------------------- big model
def init(key, cfg, D):
    W, d = cfg['width'], cfg['d']; v = D.meta['vocab']; n = [0]
    def nr(shape, s): n[0] += 1; return jax.random.normal(jax.random.fold_in(key, n[0]), shape) * s
    gl = lambda i, o, s=1.0: nr((i, o), np.sqrt(2.0 / i) * s); z, o = jnp.zeros, jnp.ones
    p = {'ea': nr((len(v['airline']), 32), .1), 'et': nr((len(v['aircraft_type']), 16), .1), 'eo': nr((len(v['origin']), 32), .1), 'ed': nr((D.D.C, 32), .1), 'tin': gl(F2, d), 'tib': z(d), 'pos': nr((TRAJ_N, d), .02)}
    for l in range(cfg['tl']):
        p[f't{l}qkv'] = nr((d, 3 * d), 1 / np.sqrt(d)); p[f't{l}o'] = gl(d, d, .3); p[f't{l}m1'], p[f't{l}m2'], p[f't{l}mb'] = gl(d, 2 * d), gl(2 * d, d, .3), z(2 * d)
        for j in '12': p[f't{l}g{j}'], p[f't{l}b{j}'] = o(d), z(d)
    p['tfg'], p['tfb'], p['tw'], p['tb'] = o(d), z(d), gl(TRAJ_N * d, 256), z(256)
    p['w1'], p['b1'] = gl(len(D.num) + 32 * 3 + 16 + 11 + eta2.NF + 256, W), z(W)
    for b in range(cfg['blocks']): p[f'r{b}g'], p[f'r{b}l'], p[f'r{b}a'], p[f'r{b}ab'], p[f'r{b}b'], p[f'r{b}bb'] = o(W), z(W), gl(W, W), z(W), gl(W, W, .1), z(W)
    p['fg'], p['fb'], p['wo'], p['bo'] = o(W), z(W), gl(W, len(TQ), .01), z(len(TQ)); return p

def forward(p, cfg, D, Z, dest, E, key=None):
    c = D.cols; ix = lambda n: Z[:, c[n]].astype(jnp.int32); ap = jnp.asarray(D.ap)[dest]; pf = pair_row(Z, ap, c, D.am, D.asd); B, N, d = len(Z), TRAJ_N, cfg['d']
    naive = jnp.minimum(pf[:, 0] * 500.0 / jnp.maximum(Z[:, c['gs_kt']] * D.gsd + D.gm, 100.0) * 60.0, 240.0)
    # trajectory: offsets and headings, also turned so that the destination is straight ahead
    x = Z[:, D.t0:D.t0 + N * TRAJ_F].reshape(B, N, TRAJ_F); ok = (x[:, :, 6] > .5) | (jnp.arange(N)[None] == 0)
    rad = jnp.pi / 180; la, lo, la2, lo2 = Z[:, c['lat']] * rad, Z[:, c['lon']] * rad, ap[:, 0] * rad, ap[:, 1] * rad
    e, n = jnp.cos(la2) * jnp.sin(lo2 - lo), jnp.cos(la) * jnp.sin(la2) - jnp.sin(la) * jnp.cos(la2) * jnp.cos(lo2 - lo); r = jnp.sqrt(e * e + n * n + 1e-8); sb, cb = (e / r)[:, None], (n / r)[:, None]
    turn = lambda a, b: [a * sb + b * cb, a * cb - b * sb]
    x = jnp.concatenate([x, jnp.stack(turn(x[:, :, 0], x[:, :, 1]) + turn(x[:, :, 4], x[:, :, 5]), -1)], -1)
    x = x @ p['tin'] + p['tib'] + p['pos']; bias = jnp.where(ok, 0., -1e9)[:, None, None, :]; h_ = 4; sp = lambda t: t.reshape(B, N, h_, d // h_).transpose(0, 2, 1, 3)
    for l in range(cfg['tl']):
        q, k, v = map(sp, jnp.split(ln(x, p[f't{l}g1'], p[f't{l}b1']) @ p[f't{l}qkv'], 3, -1)); a = jax.nn.softmax(q @ k.transpose(0, 1, 3, 2) / np.sqrt(d // h_) + bias, -1)
        x = x + (a @ v).transpose(0, 2, 1, 3).reshape(B, N, d) @ p[f't{l}o']; x = x + jax.nn.gelu(ln(x, p[f't{l}g2'], p[f't{l}b2']) @ p[f't{l}m1'] + p[f't{l}mb']) @ p[f't{l}m2']
    tr = jax.nn.gelu((ln(x, p['tfg'], p['tfb']) * ok[..., None]).reshape(B, N * d) @ p['tw'] + p['tb'])
    h = jnp.concatenate([Z[:, D.num], p['ea'][ix('airline_idx')], p['et'][ix('aircraft_type_idx')], p['eo'][ix('origin_idx')], p['ed'][dest], pf, (naive / 60)[:, None], E, tr], 1)
    h = dropout(jax.nn.gelu(h @ p['w1'] + p['b1']), key, 0, cfg['drop'])
    for b in range(cfg['blocks']): h = h + dropout(jax.nn.gelu(ln(h, p[f'r{b}g'], p[f'r{b}l']) @ p[f'r{b}a'] + p[f'r{b}ab']), key, 1 + b, cfg['drop']) @ p[f'r{b}b'] + p[f'r{b}bb']
    return naive[:, None] + (ln(h, p['fg'], p['fb']) @ p['wo'] + p['bo']) * 10.0

def pinball(q, t, qs): e = t[:, None] - q; return (jnp.maximum(qs * e, (qs - 1) * e)).mean(0).sum() * 2 / len(qs)

# ------------------------------------------------------------------------------------------------- one training loop for both
def train(name, d, p0, rows, epochs, a, loss, batch_of, val, log, max_steps=0):
    """AdamW, averaged weights (EMA), a checkpoint about every 15 minutes (they are large and go to Google Drive), stops when clean val error stops improving. Returns (weights, best, seconds per epoch)."""
    ck, out = os.path.join(d, f'ckpt_{name}.pkl'), os.path.join(d, f'{name}.npz'); info = os.path.join(d, f'{name}.json'); r = read_json(info)
    if r and os.path.exists(out): return {k: jnp.asarray(v) for k, v in np.load(out).items()}, r['best'], r['sec']
    spe = max(1, len(rows) // a.batch); spe = min(spe, max_steps) if max_steps else spe; opt = make_optimizer(a.lr, a.wd, epochs * spe)
    @jax.jit
    def step(p, st, ema, i, key, *b):
        l, g = jax.value_and_grad(loss)(p, key, *b); u, st = opt.update(g, st, p); p = optax.apply_updates(p, u); w = jnp.minimum(.999, (1. + i) / (10. + i)); return p, st, jax.tree_util.tree_map(lambda e, x: w * e + (1 - w) * x, ema, p), l
    s = None
    if os.path.exists(ck):
        try: s = pickle.load(open(ck, 'rb'))   # our own file
        except Exception: log(f'  {name}: damaged checkpoint, starting this one again')
    if s and s['epochs'] == epochs: p, st, ema, best, bp, ep0, bad, secs = tree_jnp(s['p']), tree_jnp(s['st']), tree_jnp(s['ema']), s['best'], s['bp'], s['ep'], s['bad'], s['secs']; log(f'  {name}: continues at epoch {ep0 + 1}')
    else: p, best, bp, ep0, bad, secs = p0, 1e9, None, 0, 0, []; st, ema = opt.init(p), p
    seed = sum(map(ord, name)); saved = time.monotonic()
    for ep in range(ep0, epochs):
        if bad >= a.patience: break
        t = time.monotonic(); rng = np.random.default_rng((seed, ep)); perm = rows[rng.permutation(len(rows))]; ls = []
        for i in range(spe):
            if max_steps and i == 5: jax.block_until_ready(l); t = time.monotonic()   # timing run: leave out compiling and warm-up
            p, st, ema, l = step(p, st, ema, jnp.float32(ep * spe + i), jax.random.fold_in(jax.random.PRNGKey(seed), ep * spe + i), *batch_of(perm[i * a.batch:(i + 1) * a.batch], rng)); ls.append(l)
        tl = float(np.mean(jax.device_get(ls))); secs.append(time.monotonic() - t); v = val(ema) if val else tl
        log(f'  {name} epoch {ep + 1}/{epochs}  train {tl:.3f}  val error, clean rows {v:.3f} min  ({secs[-1]:.0f}s)')
        if not np.isfinite(tl): raise SystemExit('training diverged (loss is not a number)')
        if v < best - .002: best, bad, bp = v, 0, tree_np(ema)
        else: bad += 1
        if not max_steps and time.monotonic() - saved > a.save_min * 60: saved = time.monotonic(); save_ckpt(ck, dict(p=tree_np(p), st=tree_np(st), ema=tree_np(ema), best=best, bp=bp, ep=ep + 1, bad=bad, secs=secs, epochs=epochs))
    sec = float(np.mean(secs)) if secs else 0.; write_atomic(out, lambda f: np.savez(f, **bp)); write_json(info, dict(best=float(best), sec=sec))
    if os.path.exists(ck): open(ck, 'wb').close(); os.remove(ck)   # emptied first: Drive keeps deleted files in its trash, which uses storage
    return tree_jnp(bp), best, sec

def outdir(a, args):
    """cache/<out>; emptied if it holds a run with other data or settings"""
    d = os.path.join(C_DIR, a.out); os.makedirs(d, exist_ok=True); f = os.path.join(d, 'job.json'); want = json.loads(json.dumps([prep.data_id(), args]))
    if read_json(f) != want:
        for x in os.listdir(d):
            if os.path.isfile(os.path.join(d, x)): os.remove(os.path.join(d, x))
        write_json(f, want)
    lf = os.path.join(d, 'log.txt')
    def log(*s): m = ' '.join(map(str, s)); print(m, flush=True); open(lf, 'a').write(m + '\n')
    return d, log

def time_epoch(d, a, p0, n_rows, epoch_rows, loss, batch_of, val, steps=60):
    """seconds for one epoch over epoch_rows rows plus one validation, measured on this machine"""
    for x in ('bench.npz', 'bench.json'): os.path.exists(os.path.join(d, x)) and os.remove(os.path.join(d, x))
    sec = train('bench', d, p0, np.arange(n_rows), 1, a, loss, batch_of, None, lambda *s: None, steps)[2] / (steps - 5) * (epoch_rows // a.batch)
    f = os.path.join(d, 'bench.npz'); open(f, 'wb').close(); os.remove(f); val(p0); t = time.monotonic(); val(p0); return sec + time.monotonic() - t

def plan(d, a, secs_epoch, n, emax, log):
    """epochs and number of models that fit a.hours; decided once, kept when a run continues"""
    f = os.path.join(d, 'plan.json'); r = read_json(f)
    if not r:
        e = a.hours * 3600 * .88 / max(secs_epoch * n, 1e-6); r = dict(epochs=int(max(3, min(emax, e)))); write_json(f, r)
        log(f'budget {a.hours:.2f} h, {secs_epoch:.0f} s per epoch, {n} model(s) -> {r["epochs"]} epochs each, about {r["epochs"] * n * secs_epoch / 3600:.1f} h')
    return r['epochs']

def predict_big(D, cfg, f, p, k, rows=None, H=None, bs=4096):
    s = D.s[k]; rows = np.arange(len(s['y'])) if rows is None else rows; o = []
    for i in range(0, len(rows), bs):
        r = rows[i:i + bs]; X = s['Xf'][r]; X = X if H is None else histaug.trunc_dest(X.copy(), H, D.hinfo); o.append(np.asarray(f(p, jnp.asarray(X), jnp.asarray(s['y'][r]), jnp.asarray(D.cond(s, r)))))
    return np.sort(np.concatenate(o), 1)

def teacher(a):
    cfg = dict(width=48, blocks=1, d=16, tl=1, drop=.1) if a.smoke else SIZES[a.size]; K = 2 if a.smoke else a.folds; d, log = outdir(a, ['teacher', cfg, a.folds, a.only, a.batch, a.lr, a.wd, a.hours])
    if os.path.exists(os.path.join(d, 'DONE')): log('already done'); return
    D = Data(a.smoke); tr = D.s['tr']; fold = D.fold % K; qs = jnp.asarray(TQ); f = jax.jit(lambda p, X, y, E: forward(p, cfg, D, X, y, E)); n_par = sum(x.size for x in jax.tree_util.tree_leaves(init(jax.random.PRNGKey(0), cfg, D)))
    log(f'big landing-time model: {n_par / 1e6:.1f} million parameters, {K} folds, {len(tr["y"])} rows, {int(D.s["va"]["clean"].sum())} clean val rows, device {jax.devices()[0]}')
    def loss(p, key, X, y, E, t): return pinball(forward(p, cfg, D, X, y, E, key), t, qs)
    def batch_of(r, rng):
        X = histaug.augment_dest(tr['Xf'][r], .5, rng, D.hinfo); E = D.cond(tr, r) * (rng.random(len(r)) > .3)[:, None]   # airport weather is often unknown in the app
        return jnp.asarray(X), jnp.asarray(tr['y'][r]), jnp.asarray(E, jnp.float32), jnp.asarray(tr['t'][r])
    vr = np.flatnonzero(D.s['va']['clean']); vr = vr[::3]
    val = lambda p: float(np.abs(predict_big(D, cfg, f, p, 'va', vr)[:, 2] - D.s['va']['t'][vr]).mean())
    members = [0] if a.only else list(range(K)); new = lambda k: init(jax.random.PRNGKey(100 + k), cfg, D); epochs = a.epochs
    if a.smoke: epochs = 1
    elif not epochs:
        sec = 0 if os.path.exists(os.path.join(d, 'plan.json')) else time_epoch(d, a, new(99), len(tr['y']), len(tr['y']) * (K - 1) // K, loss, batch_of, val)
        epochs = plan(d, a, sec, len(members), a.max_epochs, log)
    P = [train(f'fold{k}', d, new(k), np.flatnonzero(fold != k), epochs, a, loss, batch_of, val, log)[0] for k in members]
    ens = lambda k, H=None: np.sort(np.mean([predict_big(D, cfg, f, p, k, H=H) for p in P], 0), 1)
    res = dict(params=n_par, size=a.size, epochs=epochs, val=score(D, 'va', ens('va'), 2), val_no_history=score(D, 'va', ens('va', 0), 2))
    if not a.only:
        res['test'] = score(D, 'te', ens('te'), 2); q = np.zeros((len(tr['y']), len(TQ)), np.float32)
        for k in members: r = np.flatnonzero(fold == k); q[r] = predict_big(D, cfg, f, P[k], 'tr', r)
        res['out_of_fold'] = float(np.abs(q[:, 2] - tr['t']).mean()); write_atomic(os.path.join(d, 'targets.npz'), lambda f_: np.savez_compressed(f_, q=q[:, [0, 2, 4]], n=len(q)))
    write_json(os.path.join(d, 'results.json'), res, indent=1); log(json.dumps(res)); write_json(os.path.join(d, 'DONE'), 1)

# ------------------------------------------------------------------------------------------------- the model for the app
def student(a):
    cfg = {**eta2.DEFAULT, **dict(cond=True, tod=False, hist=True, hidden=a.hidden, layers=a.layers, res=True, quantiles=SQ, emb_dim=8)}; n = 1 if a.smoke else a.models
    d, log = outdir(a, ['student', cfg, read_json(os.path.join(C_DIR, a.teacher, 'job.json')), a.teacher, a.final, a.alpha, n, a.batch, a.lr, a.wd, a.hours, a.epochs])
    if os.path.exists(os.path.join(d, 'DONE')): log('already done'); return
    D = Data(a.smoke); E2 = D.D; tr, va = D.s['tr'], D.s['va']; qs = jnp.asarray(SQ); T = np.load(os.path.join(C_DIR, a.teacher, 'targets.npz'))['q']; assert len(T) == len(tr['y']), 'the big model was trained on other data'
    fw = eta2._fwd(E2, cfg); v = D.meta['vocab']; new = lambda k: eta2.init(jax.random.PRNGKey(200 + k), cfg, len(E2.num_idx), len(v['airline']), len(v['aircraft_type']), E2.C)
    def loss(p, key, X, y, E, hr, Hh, t, q): o = fw(p, X, y, E, hr, Hh); return a.alpha * pinball(o, t, qs) + (1 - a.alpha) * jnp.abs(o - q).mean()
    def batch_of(r, rng): return tuple(map(jnp.asarray, (tr['X'][r], tr['y'][r], D.cond(tr, r) * (rng.random(len(r)) > .3)[:, None].astype(np.float32), tr['hr'][r], histaug.augment_eta(tr['Hh'][r], .5, rng), tr['t'][r], T[r])))
    pred = lambda P, k, H=None: eta2.predict(E2, cfg, P, k, D.s[k]['y'], H=H); c = va['clean']
    val = lambda p: float(np.mean([np.abs(pred([p], 'va', H)[c, 1] - va['t'][c]).mean() for H in (0, None)]))   # half without history, as in the app just after picking a plane
    rows = np.arange(len(tr['y'])); epochs = 1 if a.smoke else a.epochs
    if not epochs:
        sec = 0 if os.path.exists(os.path.join(d, 'plan.json')) else time_epoch(d, a, new(99), len(rows), len(rows), loss, batch_of, val)
        epochs = plan(d, a, sec, n, a.max_epochs, log)
    P = [train(f'model{k}', d, new(k), rows, epochs, a, loss, batch_of, val, log)[0] for k in range(n)]
    size = sum(x.size for p in P for x in p.values()); res = dict(params=size, cfg=cfg, alpha=a.alpha, epochs=epochs, val=score(D, 'va', pred(P, 'va'), 1), val_no_history=score(D, 'va', pred(P, 'va', 0), 1))
    if a.final: res['test'] = score(D, 'te', pred(P, 'te'), 1)
    eta2.save(os.path.join(d, 'eta_final.npz'), cfg, P); write_json(os.path.join(d, 'results.json'), res, indent=1); log(json.dumps(res)); write_json(os.path.join(d, 'DONE'), 1)

def main():
    p = argparse.ArgumentParser(); p.add_argument('what', choices=['teacher', 'student']); p.add_argument('--out', required=True); p.add_argument('--smoke', action='store_true'); p.add_argument('--hours', type=float, default=1.)
    p.add_argument('--epochs', type=int, default=0, help='0 = as many as fit --hours'); p.add_argument('--max_epochs', type=int, default=0); p.add_argument('--batch', type=int, default=1024); p.add_argument('--lr', type=float, default=0); p.add_argument('--wd', type=float, default=-1); p.add_argument('--patience', type=int, default=0)
    p.add_argument('--size', choices=SIZES, default='huge'); p.add_argument('--folds', type=int, default=5); p.add_argument('--only', action='store_true', help='one fold only: a quick comparison of sizes')
    p.add_argument('--teacher', default='eta_teacher'); p.add_argument('--alpha', type=float, default=.5, help='weight of the true time; the rest is the big model\'s answer'); p.add_argument('--hidden', type=int, default=256); p.add_argument('--layers', type=int, default=3); p.add_argument('--models', type=int, default=1); p.add_argument('--final', action='store_true'); p.add_argument('--save_min', type=float, default=15, help='minutes between checkpoints')
    a = p.parse_args(); big = a.what == 'teacher'; a.lr = a.lr or (6e-4 if big else 2e-3); a.wd = a.wd if a.wd >= 0 else (.02 if big else 1e-3); a.patience = a.patience or (4 if big else 8); a.max_epochs = a.max_epochs or (16 if big else 60)
    if a.smoke: a.batch = 256
    (teacher if big else student)(a)

if __name__ == '__main__': main()
