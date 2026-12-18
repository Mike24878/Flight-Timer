"""Minutes-to-landing network (JAX). Given the plane's inputs and a destination airport, predict minutes until it lands.
Trained with the true destination; scored on val with the true one and with the destination model's top-1 guess.
Run: python3 eta.py [--epochs 8] [--dest_params params_v1.npz] [--out eta_v1.npz] [--final]
Loss = mean absolute error in minutes (the number we report)."""
import argparse, json, os, time
import numpy as np, jax, jax.numpy as jnp, optax
from geo import pair_features, forward as dest_forward

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')
BUCKETS = [(2, 10), (10, 30), (30, 60), (60, 120)]

def pair_row(Z, apr, cols, am, asd):
    """pair features of each row against its own airport: Z [B,F], apr [B,4] -> [B,10]"""
    f = lambda z, a: pair_features(jnp, z[None], a[None], cols, am, asd)[0, 0]
    return jax.vmap(f)(Z, apr)

def init(key, F_num, n_air, n_type, C, H=128, EA=8, ET=8, ED=8):
    ks = jax.random.split(key, 8); gl = lambda k, i, o: jax.random.normal(k, (i, o)) * np.sqrt(2.0 / i)
    fin = F_num + EA + ET + ED + 10 + 1
    return {'ea': jax.random.normal(ks[0], (n_air, EA)) * 0.1, 'et': jax.random.normal(ks[1], (n_type, ET)) * 0.1,
            'ed': jax.random.normal(ks[2], (C, ED)) * 0.1,
            'w1': gl(ks[3], fin, H), 'b1': jnp.zeros(H), 'w2': gl(ks[4], H, H), 'b2': jnp.zeros(H),
            'w3': gl(ks[5], H, 1) * 0.01, 'b3': jnp.zeros(1)}

def forward(p, Z, dest, ap, cols, num_idx, am, asd, gs_mean, gs_std):
    ia = Z[:, cols['airline_idx']].astype(jnp.int32); it = Z[:, cols['aircraft_type_idx']].astype(jnp.int32)
    apr = ap[dest]; pf = pair_row(Z, apr, cols, am, asd)
    gs = jnp.maximum(Z[:, cols['gs_kt']] * gs_std + gs_mean, 100.0)
    naive = pf[:, 0] * 500.0 / gs * 60.0                         # straight-line minutes at current speed
    x = jnp.concatenate([Z[:, num_idx], p['ea'][ia], p['et'][it], p['ed'][dest], pf, (naive / 60.0)[:, None]], 1)
    h = jax.nn.relu(x @ p['w1'] + p['b1']); h = jax.nn.relu(h @ p['w2'] + p['b2'])
    return naive + (h @ p['w3'] + p['b3'])[:, 0] * 10.0         # learned correction on top of the naive estimate

def main():
    a_ = argparse.ArgumentParser(); a_.add_argument('--epochs', type=int, default=8); a_.add_argument('--batch', type=int, default=1024)
    a_.add_argument('--lr', type=float, default=2e-3); a_.add_argument('--patience', type=int, default=2); a_.add_argument('--seed', type=int, default=0)
    a_.add_argument('--dest_params', default='params_v1.npz'); a_.add_argument('--out', default='eta_v1.npz'); a_.add_argument('--final', action='store_true')
    a = a_.parse_args()
    meta = json.load(open(os.path.join(C_DIR, 'meta.json'))); D = np.load(os.path.join(C_DIR, 'data.npz'))
    cols = {n: i for i, n in enumerate(meta['inputs'])}; num_idx = jnp.array([i for i, n in enumerate(meta['inputs']) if not n.endswith('_idx')])
    ap = jnp.asarray(np.array(meta['ap'], np.float32)); C = len(meta['classes'])
    am, asd = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]; gm, gsd = meta['mean'][cols['gs_kt']], meta['std'][cols['gs_kt']]
    def split(k):
        X, y, t = D['X' + k], D['y' + k], D['ttl_' + k]; ok = y >= 0; return X[ok], y[ok], t[ok]
    Xtr, ytr, ttr = split('tr'); Xva, yva, tva = split('va')
    p = init(jax.random.PRNGKey(a.seed), len(num_idx), len(meta['vocab']['airline']), len(meta['vocab']['aircraft_type']), C)
    steps = a.epochs * (len(ytr) // a.batch)
    opt = optax.adamw(optax.warmup_cosine_decay_schedule(0, a.lr, min(500, steps // 10), steps, a.lr * 0.02), weight_decay=1e-4); st = opt.init(p)
    fwd = lambda p, X, d: forward(p, X, d, ap, cols, num_idx, am, asd, gm, gsd)
    @jax.jit
    def step(p, st, X, d, t):
        l, g = jax.value_and_grad(lambda p: jnp.abs(fwd(p, X, d) - t).mean())(p); u, st = opt.update(g, st, p); return optax.apply_updates(p, u), st, l
    pred = jax.jit(fwd)
    def run(p, X, d):
        return np.concatenate([np.asarray(pred(p, jnp.asarray(X[i:i + 8192]), jnp.asarray(d[i:i + 8192]))) for i in range(0, len(X), 8192)])
    def report(name, e, t):
        r = {'mae': np.abs(e).mean(), 'bias': e.mean()}
        for lo, hi in BUCKETS:
            m = (t >= lo) & (t < hi); r[f'mae_{lo}-{hi}'] = np.abs(e[m]).mean()
        print(name, ' '.join(f'{k}={v:.2f}' for k, v in r.items()), flush=True); return r
    # naive baselines on val (true destination)
    best, bad, bp = 1e9, 0, p; rng = np.random.default_rng(a.seed)
    for ep in range(a.epochs):
        t0 = time.time(); perm = rng.permutation(len(ytr)); ls = []
        for i in range(0, len(perm) - a.batch + 1, a.batch):
            b = perm[i:i + a.batch]; p, st, l = step(p, st, jnp.asarray(Xtr[b]), jnp.asarray(ytr[b]), jnp.asarray(ttr[b])); ls.append(l)
        r = report(f'epoch {ep + 1} train_mae={float(np.mean(jax.device_get(ls))):.2f} ({time.time() - t0:.0f}s) val(true dest)', run(p, Xva, yva) - tva, tva)
        if r['mae'] < best - 0.01: best, bad, bp = r['mae'], 0, p
        else:
            bad += 1
            if bad >= a.patience: print('early stop'); break
    np.savez(os.path.join(C_DIR, a.out), **{k: np.asarray(v) for k, v in bp.items()})
    report('BEST val, true destination', run(bp, Xva, yva) - tva, tva)
    dp = {k: jnp.asarray(v) for k, v in np.load(os.path.join(C_DIR, a.dest_params)).items()}
    dfw = jax.jit(lambda X: dest_forward(dp, X, ap, cols, num_idx, am, asd).argmax(1))
    guess = np.concatenate([np.asarray(dfw(jnp.asarray(Xva[i:i + 4096]))) for i in range(0, len(Xva), 4096)])
    print(f'destination model top-1 on these rows: {np.mean(guess == yva):.4f}')
    report('BEST val, predicted destination', run(bp, Xva, guess) - tva, tva)
    if a.final:
        Xte, yte, tte = split('te'); report('FINAL test, true destination', run(bp, Xte, yte) - tte, tte)

if __name__ == '__main__':
    main()
