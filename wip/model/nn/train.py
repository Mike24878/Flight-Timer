"""Train the airport-aware destination network (JAX; CPU, or GPU if JAX sees one).
Run: python3 train.py [--data TAG] [--use time,hist,age,origin,traj] [--width 128 --blocks 0] [--prior] [--ls 0.0] [--ens 1]
                      [--epochs 12] [--frac 1.0] [--batch 1024] [--final] [--out params.npz] [--json result.json]
Default arguments reproduce the original training (data.npz / meta.json, no extra groups).
Writes cache/<out> (+ <out>.cfg.json describing the architecture) and prints val scores (test only with --final).
"""
import argparse, json, os, pickle, time
import numpy as np, jax, jax.numpy as jnp, optax
from geo import init, forward
import histaug
from rundirs import write_atomic, write_json

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')
PROTECTED = {'params_v1.npz', 'params_v2.npz', 'params.npz.keep'}
K_AIR, K_CS = 5.0, 2.0   # prior smoothing: P(dest|airline) backs off to global; P(dest|callsign) backs off to P(dest|airline)

def metrics(lg, y, seen, ttl, name, quiet=False):
    top = np.argsort(-lg, 1)[:, :5]
    mx = lg.max(1, keepdims=True); lse = np.log(np.exp(lg - mx).sum(1)) + mx[:, 0]
    ok = y >= 0; nll = np.where(ok, lse - lg[np.arange(len(y)), np.maximum(y, 0)], np.nan)
    hit = lambda k: (top[:, :k] == y[:, None]).any(1)
    r = {'loss': float(np.nanmean(nll)), 'top1': float(hit(1).mean()), 'top3': float(hit(3).mean()), 'top5': float(hit(5).mean()),
         'top1_seen_cs': float(hit(1)[seen].mean()), 'top1_new_cs': float(hit(1)[~seen].mean()), 'share_seen_cs': float(seen.mean())}
    for lo, hi in [(2, 10), (10, 30), (30, 60), (60, 200)]:
        m = (ttl >= lo) & (ttl < hi); r[f'top1_{lo}-{hi}min'] = float(hit(1)[m].mean()); r[f'top3_{lo}-{hi}min'] = float(hit(3)[m].mean())
    if not quiet: print(name, ' '.join(f'{k}={v:.4f}' for k, v in r.items()), flush=True)
    return r

class Prior:
    """log P(dest | callsign) backed off to P(dest | airline), from TRAIN labels only. For a train row the counts exclude every
    row of the same plane (hex) with the same callsign/airline, so the model sees the prior as it looks for an unseen plane."""
    def __init__(self, D, cols, ytr, C):
        n_cs = int(D['n_cs']); n_al = int(D['Xtr'][:, cols['airline_idx']].max()) + 1
        self.cs = {s: D[f'cs_{s}'] for s in ('tr', 'va', 'te')}
        self.al = {s: D['X' + s][:, cols['airline_idx']].astype(np.int64) for s in ('tr', 'va', 'te')}
        hexid = np.unique(D['hex_tr'], return_inverse=True)[1]; ok = ytr >= 0
        self.pg = (np.bincount(ytr[ok], minlength=C) + 1.0).astype(np.float32); self.pg /= self.pg.sum()
        def table(key, n):
            cnt = np.zeros((n, C), np.float32); np.add.at(cnt, (key[ok], ytr[ok]), 1.0)
            _, g = np.unique(key.astype(np.int64) * (hexid.max() + 1) + hexid, return_inverse=True)
            grp = np.zeros((g.max() + 1, C), np.float32); np.add.at(grp, (g[ok], ytr[ok]), 1.0)
            cnt[0] = 0
            return cnt, grp, g
        self.cnt_cs, self.grp_cs, self.g_cs = table(self.cs['tr'], n_cs)
        self.cnt_al, self.grp_al, self.g_al = table(self.al['tr'], n_al)
    def __call__(self, split, idx, own=False):
        cs, al = self.cs[split][idx], self.al[split][idx]
        ca = self.cnt_al[al] - (self.grp_al[self.g_al[idx]] if own else 0); ca[al == 0] = 0
        pa = (ca + K_AIR * self.pg) / (ca.sum(1, keepdims=True) + K_AIR)
        cc = self.cnt_cs[cs] - (self.grp_cs[self.g_cs[idx]] if own else 0); cc[cs == 0] = 0
        pc = (cc + K_CS * pa) / (cc.sum(1, keepdims=True) + K_CS)
        return np.log(pc + 1e-9).astype(np.float32)

def main(argv=None):
    ap_ = argparse.ArgumentParser()
    ap_.add_argument('--epochs', type=int, default=12); ap_.add_argument('--frac', type=float, default=1.0)
    ap_.add_argument('--batch', type=int, default=1024); ap_.add_argument('--lr', type=float, default=2e-3)
    ap_.add_argument('--wd', type=float, default=1e-4); ap_.add_argument('--patience', type=int, default=3); ap_.add_argument('--stop_on', default='loss', choices=['loss', 'top1'])
    ap_.add_argument('--seed', type=int, default=0); ap_.add_argument('--final', action='store_true')
    ap_.add_argument('--out', default='params.npz')
    ap_.add_argument('--data', default='', help='tag of cache/data_<tag>.npz + meta_<tag>.json (default data.npz/meta.json)')
    ap_.add_argument('--use', default='all', help="feature groups from the data file to use: comma list of time,hist,age,origin,traj; 'all' (default) or 'none'")
    ap_.add_argument('--width', type=int, default=128); ap_.add_argument('--blocks', type=int, default=0, help='residual blocks of the plane MLP (0 = shipped)')
    ap_.add_argument('--prior', action='store_true', help='big model only: add wprior * log P(dest|callsign) (needs data prepped with --feats ...,prior)')
    ap_.add_argument('--ls', type=float, default=0.0, help='label smoothing'); ap_.add_argument('--ens', type=int, default=1, help='train K seeds, average logits')
    ap_.add_argument('--eval_batch', type=int, default=1024); ap_.add_argument('--max_minutes', type=float, default=0, help='stop starting new epochs after this long (0 = no limit)')
    ap_.add_argument('--hist_drop', type=float, default=0.5, help='fraction of each training batch whose history inputs (hist/traj groups, if used) are truncated to a random available length (0 = off)')
    ap_.add_argument('--json', default='', help='write final scores as JSON here')
    a = ap_.parse_args(argv)
    t_start = time.monotonic()
    if os.path.basename(a.out) in PROTECTED: raise SystemExit('refusing to overwrite ' + a.out)
    sfx = '_' + a.data if a.data else ''
    D = np.load(os.path.join(C_DIR, f'data{sfx}.npz')); meta = json.load(open(os.path.join(C_DIR, f'meta{sfx}.json')))
    inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}
    groups = meta.get('groups', {})
    use = list(groups) if a.use == 'all' else ([] if a.use in ('none', '') else a.use.split(','))
    for g in use: assert g in groups, f'group {g} not in data file (has {list(groups)})'
    grouped = {n for g in groups.values() for n in g}
    num_names = [n for n in inputs if not n.endswith('_idx') and n not in grouped] + [n for g in use if g not in ('traj', 'origin') for n in groups[g]]
    num_idx = np.array([cols[n] for n in num_names] if not use and not groups else sorted(cols[n] for n in num_names))
    use_traj, use_orig = 'traj' in use, 'origin' in use
    hinfo = histaug.dest_info(inputs, use)   # None when neither hist nor traj is used -> no augmentation, no short-history scores
    AP = jnp.asarray(np.array(meta['ap'], np.float32)); C = len(meta['classes'])
    alt_mean, alt_std = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]
    S = {s: dict(X=D['X' + s], y=D['y' + s], seen=D['seen_' + s] if s != 'tr' else None, ttl=D['ttl_' + s]) for s in ('tr', 'va', 'te')}
    Xtr, ytr = S['tr']['X'], S['tr']['y']
    prior = Prior(D, cols, ytr, C) if a.prior else None
    rng0 = np.random.default_rng(a.seed)
    sub = np.arange(len(ytr))
    if a.frac < 1:  # whole planes, so the subset is not just thinner tracks
        hx = np.unique(D['hex_tr']); keep = set(rng0.choice(hx, int(len(hx) * a.frac), replace=False)); sub = np.flatnonzero(np.array([h in keep for h in D['hex_tr']]))
    fwd0 = lambda p, Z: forward(p, Z, AP, cols, num_idx, alt_mean, alt_std)
    def fwd(p, Z, pr):
        lg = fwd0(p, Z)
        return lg + p['wprior'] * pr if pr is not None else lg
    pred = jax.jit(fwd)
    def logits(p, split, H=None):  # H: simulate an app with only H minutes of history (scoring only; never used for training)
        X = S[split]['X']; L = []
        for i in range(0, len(X), a.eval_batch):
            pr = jnp.asarray(prior(split, np.arange(i, min(i + a.eval_batch, len(X))))) if prior else None
            Xc = X[i:i + a.eval_batch]
            if H is not None: Xc = histaug.trunc_dest(Xc.copy(), H, hinfo)
            L.append(np.asarray(pred(p, jnp.asarray(Xc), pr)))
        return np.concatenate(L)
    def score(lg, split, name): return metrics(lg, S[split]['y'], S[split]['seen'], S[split]['ttl'], name)

    # checkpoint after every epoch, so a run cut off by sleep or power loss continues instead of starting again
    sig = json.dumps({k: v for k, v in vars(a).items() if k not in ('max_minutes', 'json', 'eval_batch')}, sort_keys=True)
    did = os.path.join(C_DIR, f'data{sfx}.npz.id'); sig += open(did).read() if os.path.exists(did) else ''
    ckpts = []
    def read_ckpt(path):
        try:
            with open(path, 'rb') as fh: c = pickle.load(fh)     # our own file, written below
            return c if c['sig'] == sig else None
        except Exception: return None

    def train_one(seed, ck):
        nonlocal t_start
        rng = np.random.default_rng(seed); arng = np.random.default_rng(seed + 12345)   # separate stream: augmentation never changes the shuffling
        batch = a.batch
        p = init(jax.random.PRNGKey(seed), len(num_idx), len(meta['vocab']['airline']), len(meta['vocab']['aircraft_type']), C,
                 n_orig=len(meta['vocab'].get('origin', [])) if use_orig else 0, width=a.width, blocks=a.blocks, traj=use_traj, prior=a.prior)
        def make_opt(batch):
            steps = a.epochs * (len(sub) // batch)
            return optax.adamw(optax.warmup_cosine_decay_schedule(0.0, a.lr, min(500, steps // 10), steps, a.lr * 0.02), weight_decay=a.wd)
        opt = make_opt(batch)
        st = opt.init(p)
        def loss_fn(p, Z, y, pr):
            lg = fwd(p, Z, pr)
            if a.ls > 0: return optax.softmax_cross_entropy(lg, optax.smooth_labels(jax.nn.one_hot(y, C), a.ls)).mean()
            return optax.softmax_cross_entropy_with_integer_labels(lg, y).mean()
        def make_step(opt):
            @jax.jit
            def step(p, st, Z, y, pr):
                l, g = jax.value_and_grad(loss_fn)(p, Z, y, pr); u, st = opt.update(g, st, p); return optax.apply_updates(p, u), st, l
            return step
        best, bad, bestp, best_ep, ep_secs, start, done = 1e9, 0, p, 0, [], 0, False
        c = read_ckpt(ck)
        if c:
            p, st, bestp = jax.tree_util.tree_map(jnp.asarray, (c['p'], c['st'], c['bestp']))
            best, bad, best_ep, ep_secs, start, done, batch = (c[k] for k in ('best', 'bad', 'best_ep', 'ep_secs', 'epoch', 'done', 'batch'))
            rng.bit_generator.state, arng.bit_generator.state = c['rng'], c['arng']
            opt = make_opt(batch); t_start -= c['elapsed'] * 60 if seed == a.seed + resumed_k else 0
            print(f'resuming seed {seed} after epoch {start}', flush=True)
        step = make_step(opt)
        def checkpoint(ep, done):
            d = dict(sig=sig, p=jax.device_get(p), st=jax.device_get(st), bestp=jax.device_get(bestp), best=best, bad=bad, best_ep=best_ep, ep_secs=ep_secs, epoch=ep, done=done,
                     batch=batch, rng=rng.bit_generator.state, arng=arng.bit_generator.state, elapsed=(time.monotonic() - t_start) / 60)
            write_atomic(ck, lambda fh: pickle.dump(d, fh))
        for ep in range(start, start if done else a.epochs):
            t0 = time.monotonic(); perm = sub[rng.permutation(len(sub))]
            while True:  # on a GPU out-of-memory error, halve the batch and redo the epoch
                try:
                    ls = []; p_try, st_try = p, st
                    for i in range(0, len(perm) - batch + 1, batch):
                        b = perm[i:i + batch]
                        pr = jnp.asarray(prior('tr', b, own=True)) if prior else None
                        Xb = histaug.augment_dest(Xtr[b], a.hist_drop, arng, hinfo)   # Xtr[b] is a copy
                        p_try, st_try, l = step(p_try, st_try, jnp.asarray(Xb), jnp.asarray(ytr[b]), pr); ls.append(l)
                    p, st = p_try, st_try; break
                except Exception as e:
                    if ('RESOURCE_EXHAUSTED' in str(e) or 'out of memory' in str(e).lower()) and batch > 128:
                        batch //= 2; a.eval_batch = max(128, a.eval_batch // 2); step = make_step(make_opt(batch)); print(f'OOM -> batch {batch}', flush=True)
                    else: raise
            tl = float(np.mean(jax.device_get(ls))); ep_secs.append(time.monotonic() - t0)
            r = score(logits(p, 'va'), 'va', f'[seed {seed}] epoch {ep + 1} train_loss={tl:.4f} ({ep_secs[-1]:.0f}s) val')
            sc = r['loss'] if a.stop_on == 'loss' else -r['top1']
            if sc < best - 1e-4: best, bad, bestp, best_ep = sc, 0, p, ep + 1
            else:
                bad += 1
                if bad >= a.patience: print('early stop'); break
            if a.max_minutes and (time.monotonic() - t_start) / 60 > a.max_minutes: print('time limit: stop'); break
            checkpoint(ep + 1, False)
        checkpoint(len(ep_secs), True)
        print('best epoch', best_ep, '(%s %.4f)' % (a.stop_on, abs(best)))
        return bestp, dict(best_epoch=best_ep, sec_per_epoch=float(np.mean(ep_secs)), epochs_run=len(ep_secs), batch=batch)

    members, info, vl, tl_ = [], [], [], []
    vs = {h: [] for h in histaug.SHORT_H} if hinfo else {}
    def ck_path(k): return os.path.join(C_DIR, (a.out if k == 0 else a.out.replace('.npz', f'_s{k}.npz')) + '.ckpt')
    resumed_k = max([k for k in range(a.ens) if read_ckpt(ck_path(k))], default=0)   # its stored time covers the earlier members too
    for k in range(a.ens):
        ckpts.append(ck_path(k)); bp, inf = train_one(a.seed + k, ckpts[-1])
        out = a.out if k == 0 else a.out.replace('.npz', f'_s{k}.npz'); members.append(out); info.append(inf)
        write_atomic(os.path.join(C_DIR, out), lambda fh: np.savez(fh, **{kk: np.asarray(v) for kk, v in bp.items()}))
        vl.append(logits(bp, 'va'))
        for h in vs: vs[h].append(logits(bp, 'va', h))
        if a.final: tl_.append(logits(bp, 'te'))
        if a.ens > 1: score(vl[-1], 'va', f'member {k} val')
    lgv = np.mean(vl, 0); res = {'val': score(lgv, 'va', 'BEST val' if a.ens == 1 else f'ENSEMBLE({a.ens}) val')}
    if vs: res['val_short'] = {str(h): score(np.mean(v, 0), 'va', f'val with only {h} min of history') for h, v in vs.items()}
    if a.final: res['test'] = score(np.mean(tl_, 0), 'te', 'FINAL test')
    cfg = dict(data=a.data, use=use, num_inputs=[inputs[i] for i in num_idx], width=a.width, blocks=a.blocks, prior=a.prior, ls=a.ls,
               members=members, inputs=inputs, ens=a.ens)
    json.dump(cfg, open(os.path.join(C_DIR, a.out + '.cfg.json'), 'w'))
    res.update(info=info, cfg=cfg, args=vars(a), minutes=(time.monotonic() - t_start) / 60)
    if a.json: write_json(a.json, res, indent=1)
    for c in ckpts:
        if os.path.exists(c): os.remove(c)
    return res

if __name__ == '__main__':
    main()
