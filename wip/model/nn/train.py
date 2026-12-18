"""Train the airport-aware destination network on CPU with JAX.
Run: python3 wip/model/nn/train.py [--epochs 12] [--frac 1.0] [--final]
Writes wip/model/nn/cache/params.npz and prints val scores (test only with --final).
"""
import argparse, json, os, time
import numpy as np, jax, jax.numpy as jnp, optax
from geo import init, forward

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')

def main():
    ap_ = argparse.ArgumentParser()
    ap_.add_argument('--epochs', type=int, default=12); ap_.add_argument('--frac', type=float, default=1.0)
    ap_.add_argument('--batch', type=int, default=1024); ap_.add_argument('--lr', type=float, default=2e-3)
    ap_.add_argument('--wd', type=float, default=1e-4); ap_.add_argument('--patience', type=int, default=3); ap_.add_argument('--stop_on', default='loss', choices=['loss', 'top1'])
    ap_.add_argument('--seed', type=int, default=0); ap_.add_argument('--final', action='store_true')
    ap_.add_argument('--out', default='params.npz')
    a = ap_.parse_args()
    D = np.load(os.path.join(C_DIR, 'data.npz')); meta = json.load(open(os.path.join(C_DIR, 'meta.json')))
    inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}
    num_idx = np.array([i for i, n in enumerate(inputs) if not n.endswith('_idx')])
    AP = jnp.asarray(np.array(meta['ap'], np.float32)); C = len(meta['classes'])
    alt_mean, alt_std = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]
    Xtr, ytr = D['Xtr'], D['ytr']
    rng = np.random.default_rng(a.seed)
    if a.frac < 1:  # whole planes, so the subset is not just thinner tracks
        hx = np.unique(D['hex_tr']); keep = set(rng.choice(hx, int(len(hx) * a.frac), replace=False)); m = np.array([h in keep for h in D['hex_tr']])
        Xtr, ytr = Xtr[m], ytr[m]
    p = init(jax.random.PRNGKey(a.seed), len(num_idx), len(meta['vocab']['airline']), len(meta['vocab']['aircraft_type']), C)
    steps = a.epochs * (len(ytr) // a.batch)
    opt = optax.adamw(optax.warmup_cosine_decay_schedule(0.0, a.lr, min(500, steps // 10), steps, a.lr * 0.02), weight_decay=a.wd)
    st = opt.init(p)
    fwd = lambda p, Z: forward(p, Z, AP, cols, num_idx, alt_mean, alt_std)
    def loss_fn(p, Z, y):
        lg = fwd(p, Z); return optax.softmax_cross_entropy_with_integer_labels(lg, y).mean()
    @jax.jit
    def step(p, st, Z, y):
        l, g = jax.value_and_grad(loss_fn)(p, Z, y); u, st = opt.update(g, st, p); return optax.apply_updates(p, u), st, l
    pred = jax.jit(fwd)
    def evaluate(p, X, y, seen, ttl, name):
        L = []; 
        for i in range(0, len(y), 4096): L.append(np.asarray(pred(p, jnp.asarray(X[i:i + 4096]))))
        lg = np.concatenate(L); top = np.argsort(-lg, 1)[:, :5]
        lse = np.log(np.exp(lg - lg.max(1, keepdims=True)).sum(1)) + lg.max(1)
        ok = y >= 0; nll = np.where(ok, lse - lg[np.arange(len(y)), np.maximum(y, 0)], np.nan)
        hit = lambda k: (top[:, :k] == y[:, None]).any(1)
        r = {'loss': float(np.nanmean(nll)), 'top1': hit(1).mean(), 'top3': hit(3).mean(), 'top5': hit(5).mean(),
             'top1_seen_cs': hit(1)[seen].mean(), 'top1_new_cs': hit(1)[~seen].mean(), 'share_seen_cs': seen.mean()}
        for lo, hi in [(2, 10), (10, 30), (30, 60), (60, 200)]:
            m = (ttl >= lo) & (ttl < hi); r[f'top1_{lo}-{hi}min'] = hit(1)[m].mean(); r[f'top3_{lo}-{hi}min'] = hit(3)[m].mean()
        print(name, ' '.join(f'{k}={v:.4f}' for k, v in r.items()), flush=True); return r, lg
    best, bad, bestp = 1e9, 0, p
    for ep in range(a.epochs):
        t0 = time.time(); perm = rng.permutation(len(ytr)); ls = []
        for i in range(0, len(perm) - a.batch + 1, a.batch):
            b = perm[i:i + a.batch]; p, st, l = step(p, st, jnp.asarray(Xtr[b]), jnp.asarray(ytr[b])); ls.append(l)
        tl = float(np.mean(jax.device_get(ls)))
        r, _ = evaluate(p, D['Xva'], D['yva'], D['seen_va'], D['ttl_va'], f'epoch {ep + 1} train_loss={tl:.4f} ({time.time() - t0:.0f}s) val')
        score = r['loss'] if a.stop_on == 'loss' else -r['top1']
        if score < best - 1e-4: best, bad, bestp = score, 0, p
        else:
            bad += 1
            if bad >= a.patience: print('early stop'); break
    np.savez(os.path.join(C_DIR, a.out), **{k: np.asarray(v) for k, v in bestp.items()})
    print('saved best (%s %.4f)' % (a.stop_on, abs(best)))
    evaluate(bestp, D['Xva'], D['yva'], D['seen_va'], D['ttl_va'], 'BEST val')
    if a.final: evaluate(bestp, D['Xte'], D['yte'], D['seen_te'], D['ttl_te'], 'FINAL test')

if __name__ == '__main__':
    main()
