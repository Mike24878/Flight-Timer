"""Big "teacher" destination model (GPU: RTX 4050 6 GB or Colab T4 16 GB) + soft targets for distillation (see distill.py).

NOT for the browser: it uses every feature group, including the callsign prior (needs a lookup table), and is far too big.
Architecture (all built from geo.py's pair features, so the airport-aware geometry is the same as the browser model):
  plane trunk   concat(numeric inputs [time, hist], airline emb, type emb, origin emb, trajectory encoder, 3 prior-confidence features)
                -> Linear(width) -> N pre-LayerNorm residual blocks (GELU, dropout) -> LayerNorm -> Linear(H)
  trajectory    16 points x 7 fields -> Linear(d) + learned position embedding -> L pre-LN transformer layers (multi-head
                self-attention over the 16 points, masked where the history is missing) -> flatten -> Linear(Ht)
  airport scorer  shared MLP over [pair geometry (K=10), h] for every candidate airport (G -> G2 -> 1), like geo.py but wider
  logit_c = scorer_c + bias_c + <U e_airline, A_c> + <Uo e_origin, Ao_c> + h . Wcls_c      (direct per-airport head)
            + gate(h) * wprior * log P(dest_c | callsign)                                    (callsign prior, leave-plane-out in train)
Training: AdamW + warmup-cosine, EMA of the weights (used for scoring), label smoothing, dropout, history-truncation
augmentation (histaug), grad clip, ensemble of seeds (logits averaged). Per-epoch checkpoints: re-run with --resume DIR
(or --resume latest) after a cut-off and it continues at the next epoch / next ensemble member.

Run (from wip/model/nn, after `python3 prep.py --feats time,hist,age,origin,traj,prior --tag full`):
    python3 teacher.py --epochs 14 --ens 3                 # laptop / Colab defaults: width 768, 6 blocks, batch 512
    python3 teacher.py --smoke                             # CPU plumbing test (frac 0.01, 1 epoch, tiny net)
Output: cache/teacher_<ts>/  config.json, member_*.npz, results.json/.md, soft_targets.npz (top-K classes + log-probs per train row).
"""
import argparse, glob, json, os, pickle, time
import numpy as np, jax, jax.numpy as jnp, optax
from geo import pair_features, K as KPAIR, TRAJ_F, TRAJ_N
from train import metrics, Prior
import histaug

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')
ARCH_KEYS = ['width', 'blocks', 'H', 'G', 'G2', 'EA', 'ET', 'EO', 'dt', 'tlayers', 'heads', 'Ht', 'drop', 'prior']

# ----------------------------------------------------------------------------------------------- data
def load_data(tag, use):
    sfx = '_' + tag if tag else ''
    D = np.load(os.path.join(C_DIR, f'data{sfx}.npz')); meta = json.load(open(os.path.join(C_DIR, f'meta{sfx}.json')))
    inputs = meta['inputs']; cols = {n: i for i, n in enumerate(inputs)}; groups = meta.get('groups', {})
    for g in use: assert g in groups, f'group {g} not in data file (has {list(groups)})'
    grouped = {n for g in groups.values() for n in g}
    num_names = [n for n in inputs if not n.endswith('_idx') and n not in grouped] + [n for g in use if g not in ('traj', 'origin') for n in groups[g]]
    num_idx = np.array(sorted(cols[n] for n in num_names))
    return D, meta, cols, num_idx, num_names

# ----------------------------------------------------------------------------------------------- model
def ln(x, g, b):
    m = x.mean(-1, keepdims=True); v = ((x - m) ** 2).mean(-1, keepdims=True)
    return (x - m) * jax.lax.rsqrt(v + 1e-5) * g + b

def dropout(x, key, i, rate):
    if key is None or rate <= 0: return x
    keep = jax.random.bernoulli(jax.random.fold_in(key, i), 1.0 - rate, x.shape)
    return jnp.where(keep, x / (1.0 - rate), 0.0)

def init(key, cfg, F_num, n_air, n_type, n_orig, C):
    W, H, G, G2, d, Ht = cfg['width'], cfg['H'], cfg['G'], cfg['G2'], cfg['dt'], cfg['Ht']
    n = [0]
    def gl(i, o, s=1.0):
        n[0] += 1; return jax.random.normal(jax.random.fold_in(key, n[0]), (i, o)) * np.sqrt(2.0 / i) * s
    def nr(shape, s):
        n[0] += 1; return jax.random.normal(jax.random.fold_in(key, n[0]), shape) * s
    z = lambda k: jnp.zeros(k); o = lambda k: jnp.ones(k)
    p = {'ea': nr((n_air, cfg['EA']), 0.1), 'et': nr((n_type, cfg['ET']), 0.1)}
    extra = (cfg['EO'] if n_orig else 0) + Ht + (3 if cfg['prior'] else 0)
    if n_orig: p['eo'] = nr((n_orig, cfg['EO']), 0.1); p['Uo'] = nr((cfg['EO'], cfg['EO']), 0.1); p['Ao'] = nr((C, cfg['EO']), 0.01)
    # trajectory transformer
    p['tin'] = gl(TRAJ_F, d); p['tinb'] = z(d); p['tpos'] = nr((TRAJ_N, d), 0.02)
    for l in range(cfg['tlayers']):
        for nm in ('q', 'k', 'v'): p[f'tl{l}{nm}'] = gl(d, d)
        p[f'tl{l}o'] = gl(d, d, 0.3); p[f'tl{l}ln1g'], p[f'tl{l}ln1b'], p[f'tl{l}ln2g'], p[f'tl{l}ln2b'] = o(d), z(d), o(d), z(d)
        p[f'tl{l}m1'], p[f'tl{l}m1b'], p[f'tl{l}m2'], p[f'tl{l}m2b'] = gl(d, 2 * d), z(2 * d), gl(2 * d, d, 0.3), z(d)
    p['tlfg'], p['tlfb'] = o(d), z(d); p['tw'] = gl(TRAJ_N * d, Ht); p['tbw'] = z(Ht)
    # trunk
    p['w1'] = gl(F_num + cfg['EA'] + cfg['ET'] + extra, W); p['b1'] = z(W)
    for b in range(cfg['blocks']):
        p[f'rb{b}lg'], p[f'rb{b}lb'] = o(W), z(W); p[f'rb{b}a'] = gl(W, W); p[f'rb{b}ab'] = z(W); p[f'rb{b}b'] = gl(W, W, 0.1); p[f'rb{b}bb'] = z(W)
    p['lfg'], p['lfb'] = o(W), z(W); p['w2'] = gl(W, H); p['b2'] = z(H)
    # scorer + heads
    p['wp'] = gl(KPAIR, G); p['wh'] = gl(H, G); p['bg'] = z(G); p['wg2'] = gl(G, G2); p['bg2'] = z(G2); p['wg3'] = gl(G2, 1, 0.1)
    p['bias'] = z(C); p['U'] = nr((cfg['EA'], cfg['EA']), 0.1); p['A'] = nr((C, cfg['EA']), 0.01); p['wcls'] = nr((H, C), 0.01)
    if cfg['prior']: p['wprior'] = jnp.ones(()); p['wgate'] = nr((H, 1), 0.01); p['bgate'] = z(1)
    return p

def traj_encode(p, cfg, Z, start):
    B, d, heads = Z.shape[0], cfg['dt'], cfg['heads']; N = TRAJ_N; dh = d // heads
    x = Z[:, start:start + N * TRAJ_F].reshape(B, N, TRAJ_F)
    valid = (x[:, :, 6] > 0.5) | (jnp.arange(N)[None] == 0)                   # field 6 = mask; point 0 (now) is always attendable
    bias = jnp.where(valid, 0.0, -1e9)[:, None, None, :]
    x = x @ p['tin'] + p['tinb'] + p['tpos']
    for l in range(cfg['tlayers']):
        h = ln(x, p[f'tl{l}ln1g'], p[f'tl{l}ln1b'])
        sp = lambda t: t.reshape(B, N, heads, dh).transpose(0, 2, 1, 3)
        q, k, v = sp(h @ p[f'tl{l}q']), sp(h @ p[f'tl{l}k']), sp(h @ p[f'tl{l}v'])
        att = jax.nn.softmax(q @ k.transpose(0, 1, 3, 2) / np.sqrt(dh) + bias, -1)
        x = x + (att @ v).transpose(0, 2, 1, 3).reshape(B, N, d) @ p[f'tl{l}o']
        h = ln(x, p[f'tl{l}ln2g'], p[f'tl{l}ln2b'])
        x = x + jax.nn.gelu(h @ p[f'tl{l}m1'] + p[f'tl{l}m1b']) @ p[f'tl{l}m2'] + p[f'tl{l}m2b']
    x = ln(x, p['tlfg'], p['tlfb']) * valid[..., None]
    return jax.nn.gelu(x.reshape(B, N * d) @ p['tw'] + p['tbw'])

def forward(p, cfg, Z, pr, ap, cols, num_idx, alt_mean, alt_std, key=None, remat=False):
    ia = Z[:, cols['airline_idx']].astype(jnp.int32); it = Z[:, cols['aircraft_type_idx']].astype(jnp.int32)
    xa, xt = p['ea'][ia], p['et'][it]
    parts = [Z[:, num_idx], xa, xt]
    xo = None
    if 'eo' in p: xo = p['eo'][Z[:, cols['origin_idx']].astype(jnp.int32)]; parts.append(xo)
    parts.append(traj_encode(p, cfg, Z, cols['tr0_de']))
    if pr is not None:   # how decisive the callsign prior is: max prob, entropy, and a "no information" flag (flat = backed off to global)
        pp = jnp.exp(pr); parts.append(jnp.stack([pp.max(1) * 3.0, -(pp * pr).sum(1) / 3.0, (pp.max(1) < 0.02).astype(jnp.float32)], 1))
    h = jax.nn.gelu(jnp.concatenate(parts, 1) @ p['w1'] + p['b1']); h = dropout(h, key, 0, cfg['drop'])
    for b in range(cfg['blocks']):
        u = ln(h, p[f'rb{b}lg'], p[f'rb{b}lb'])
        u = dropout(jax.nn.gelu(u @ p[f'rb{b}a'] + p[f'rb{b}ab']), key, 1 + b, cfg['drop'])
        h = h + u @ p[f'rb{b}b'] + p[f'rb{b}bb']
    h = jax.nn.gelu(ln(h, p['lfg'], p['lfb']) @ p['w2'] + p['b2'])
    pf = pair_features(jnp, Z, ap, cols, alt_mean, alt_std)            # [B,C,K]
    hw = (h @ p['wh'])[:, None, :] + p['bg']
    def scorer(pf, hw, wp, wg2, bg2, wg3):
        a = jax.nn.gelu(pf @ wp + hw); a = jax.nn.gelu(a @ wg2 + bg2); return (a @ wg3)[..., 0]
    sc = jax.checkpoint(scorer) if remat else scorer
    out = sc(pf, hw, p['wp'], p['wg2'], p['bg2'], p['wg3']) + p['bias'][None] + (xa @ p['U']) @ p['A'].T + h @ p['wcls']
    if xo is not None: out = out + (xo @ p['Uo']) @ p['Ao'].T
    if pr is not None: out = out + 2.0 * jax.nn.sigmoid(h @ p['wgate'] + p['bgate']) * p['wprior'] * pr
    return out

def mem_estimate_gb(cfg, batch, C, remat):
    """rough peak GPU memory for one training step (float32). Scorer tensors dominate: [B,C,*] pair features, G, G2, out."""
    pairs = batch * C
    saved = pairs * (KPAIR + (0 if remat else 2 * cfg['G'] + 2 * cfg['G2'])) * 4          # kept for backward
    temp = pairs * (2 * cfg['G'] + cfg['G2']) * 4 * (3 if not remat else 2)                # forward/backward temporaries
    n_par = param_count(cfg, C)
    return (saved + temp + n_par * 4 * 5) / 1e9 + 0.4                                      # params + grads + 2 Adam + EMA, CUDA context/workspace

def param_count(cfg, C, F_num=60, n_air=470, n_type=170, n_orig=410):
    p = jax.eval_shape(lambda: init(jax.random.PRNGKey(0), cfg, F_num, n_air, n_type, n_orig, C))
    return int(sum(np.prod(v.shape) for v in p.values()))

# ----------------------------------------------------------------------------------------------- shared context
class Ctx:
    """data + jitted scoring functions for a given architecture; also used by finalize and by distill.py (teacher_logits)."""
    def __init__(self, a, cfg, use, remat=False):
        self.a, self.cfg, self.use = a, cfg, use
        self.D, self.meta, self.cols, self.num_idx, self.num_names = load_data(a.data, use)
        D, meta = self.D, self.meta
        self.C = len(meta['classes']); self.AP = jnp.asarray(np.array(meta['ap'], np.float32))
        self.am, self.asd = meta['mean'][self.cols['alt_ft']], meta['std'][self.cols['alt_ft']]
        n_ev = getattr(a, 'eval_rows', 0)   # debug/smoke: score only the first n_ev val/test rows
        self.S = {s: dict(X=D['X' + s], y=D['y' + s], seen=D['seen_' + s] if s != 'tr' else None, ttl=D['ttl_' + s]) for s in ('tr', 'va', 'te')}
        if n_ev:
            for s in ('va', 'te'): self.S[s] = {k: v[:n_ev] for k, v in self.S[s].items()}
        self.prior = Prior(D, self.cols, self.S['tr']['y'], self.C) if cfg['prior'] else None
        self.hinfo = histaug.dest_info(meta['inputs'], ['hist', 'traj'])
        self.remat = remat
        self.pred = jax.jit(lambda p, Z, pr: forward(p, cfg, Z, pr, self.AP, self.cols, self.num_idx, self.am, self.asd))
    def new_params(self, seed):
        m = self.meta['vocab']
        return init(jax.random.PRNGKey(seed), self.cfg, len(self.num_idx), len(m['airline']), len(m['aircraft_type']), len(m.get('origin', [])) if 'origin' in self.use else 0, self.C)
    def logits(self, p, split, H=None, rows=None, batch=1024):
        X = self.S[split]['X']; rows = np.arange(len(X)) if rows is None else rows; L = []
        for i in range(0, len(rows), batch):
            r = rows[i:i + batch]
            pr = jnp.asarray(self.prior(split, r, own=(split == 'tr'))) if self.prior else None
            Xc = X[r]
            if H is not None: Xc = histaug.trunc_dest(Xc, H, self.hinfo)
            L.append(np.asarray(self.pred(p, jnp.asarray(Xc), pr)))
        return np.concatenate(L)
    def score(self, lg, split, name, quiet=False):
        s = self.S[split]; return metrics(lg, s['y'], s['seen'], s['ttl'], name, quiet)

def tree_np(t): return jax.tree_util.tree_map(lambda x: np.asarray(x), t)
def tree_jnp(t): return jax.tree_util.tree_map(lambda x: jnp.asarray(x), t)

def save_ckpt(path, obj):
    tmp = path + '.tmp'; pickle.dump(obj, open(tmp, 'wb')); os.replace(tmp, path)

def make_optimizer(lr, wd, steps):
    return optax.chain(optax.clip_by_global_norm(1.0), optax.adamw(optax.warmup_cosine_decay_schedule(0.0, lr, max(1, min(200, steps // 4) if steps < 4000 else steps // 20), max(steps, 2), lr * 0.02), weight_decay=wd))

# ----------------------------------------------------------------------------------------------- training of one member
def train_member(cx, a, seed, out, log):
    """one seed; resumable per epoch through out/ckpt_s<seed>.pkl; returns path of the best (EMA) params."""
    C, S = cx.C, cx.S
    Xtr, ytr = S['tr']['X'], S['tr']['y']
    sub = np.arange(len(ytr))
    if a.frac < 1:
        hx = np.unique(cx.D['hex_tr']); keep = set(np.random.default_rng(0).choice(hx, int(len(hx) * a.frac), replace=False)); sub = np.flatnonzero(np.array([h in keep for h in cx.D['hex_tr']]))
    batch = a.batch; steps = a.epochs * (len(sub) // batch)
    opt = make_optimizer(a.lr, a.wd, steps)
    ck = os.path.join(out, f'ckpt_s{seed}.pkl'); mp = os.path.join(out, f'member_s{seed}.npz')
    cfg = cx.cfg
    def loss_fn(p, Z, y, pr, key):
        lg = forward(p, cfg, Z, pr, cx.AP, cx.cols, cx.num_idx, cx.am, cx.asd, key=key, remat=a.remat)
        t = optax.smooth_labels(jax.nn.one_hot(y, C), a.ls) if a.ls > 0 else jax.nn.one_hot(y, C)
        return optax.softmax_cross_entropy(lg, t).mean()
    @jax.jit
    def step(p, st, ema, key, t, Z, y, pr):
        l, g = jax.value_and_grad(loss_fn)(p, Z, y, pr, key); u, st = opt.update(g, st, p, ); p = optax.apply_updates(p, u)
        d = jnp.minimum(a.ema, (1.0 + t) / (10.0 + t)); ema = jax.tree_util.tree_map(lambda e, w: d * e + (1 - d) * w, ema, p)
        return p, st, ema, l
    if os.path.exists(ck):
        s = pickle.load(open(ck, 'rb')); p, st, ema = tree_jnp(s['p']), tree_jnp(s['st']), tree_jnp(s['ema']); ep0, best, bad, tstep, secs = s['ep'], s['best'], s['bad'], s['tstep'], s['secs']
        log(f'  resume seed {seed} at epoch {ep0 + 1}')
    else:
        p = cx.new_params(seed); st = opt.init(p); ema = p; ep0, best, bad, tstep, secs = 0, 1e9, 0, 0, []
    t_member = saved = time.time()
    for ep in range(ep0, a.epochs):
        if bad >= a.patience or os.path.exists(mp) and ep0 >= a.epochs: break
        t0 = time.time(); rng = np.random.default_rng((seed, ep)); arng = np.random.default_rng((seed, ep, 1))
        perm = sub[rng.permutation(len(sub))]; ls = []
        while True:   # GPU out-of-memory: halve the batch and redo the epoch from its start
            try:
                p_t, st_t, ema_t, ts, ls = p, st, ema, tstep, []
                for i in range(0, len(perm) - batch + 1, batch):
                    b = perm[i:i + batch]
                    pr = jnp.asarray(cx.prior('tr', b, own=True)) if cx.prior else None
                    Xb = histaug.augment_dest(Xtr[b], a.hist_drop, arng, cx.hinfo)
                    p_t, st_t, ema_t, l = step(p_t, st_t, ema_t, jax.random.fold_in(jax.random.PRNGKey(seed), ts), jnp.float32(ts), jnp.asarray(Xb), jnp.asarray(ytr[b]), pr); ls.append(l); ts += 1
                    if a.max_steps and len(ls) >= a.max_steps: break
                p, st, ema, tstep = p_t, st_t, ema_t, ts; break
            except Exception as e:
                if ('RESOURCE_EXHAUSTED' in str(e) or 'out of memory' in str(e).lower()) and batch > 64:
                    raise SystemExit(f'GPU out of memory: re-run with --batch {batch // 2} (and --remat) and --resume latest') from e
                raise
        tl = float(np.mean(jax.device_get(ls))); secs.append(time.time() - t0)
        r = cx.score(cx.logits(ema, 'va'), 'va', f'[seed {seed}] epoch {ep + 1}/{a.epochs} train_loss={tl:.4f} ({secs[-1]:.0f}s) val(EMA)', quiet=True)
        log(f'  [seed {seed}] epoch {ep + 1}/{a.epochs} train_loss {tl:.4f} ({secs[-1]:.0f}s)  val top1 {r["top1"]:.4f} top3 {r["top3"]:.4f} loss {r["loss"]:.4f}')
        sc = r['loss'] if a.stop_on == 'loss' else -r['top1']
        if sc < best - 1e-4:
            best, bad = sc, 0; np.savez(mp, **{k: np.asarray(v) for k, v in ema.items()})
        else: bad += 1
        if ep + 1 == a.epochs or bad >= a.patience or time.time() - saved > 600:   # large files on Google Drive: not after every short epoch
            saved = time.time(); save_ckpt(ck, dict(p=tree_np(p), st=tree_np(st), ema=tree_np(ema), ep=ep + 1, best=best, bad=bad, tstep=tstep, secs=secs))
        if a.max_minutes and (time.time() - t_member) / 60 > a.max_minutes: log('  time limit: stop member'); break
    if not os.path.exists(mp): np.savez(mp, **{k: np.asarray(v) for k, v in ema.items()})
    json.dump({'sec_per_epoch': float(np.mean(secs)) if secs else 0.0, 'epochs_run': len(secs), 'best': best}, open(os.path.join(out, f'member_s{seed}.json'), 'w'))
    return mp

# ----------------------------------------------------------------------------------------------- finalize: ensemble scores, temperature, soft targets
def fit_temperature(lg, y):
    ok = y >= 0; lg, y = lg[ok].astype(np.float64), y[ok]
    def nll(T):
        z = lg / T; z = z - z.max(1, keepdims=True); return float((np.log(np.exp(z).sum(1)) - z[np.arange(len(y)), y]).mean())
    lo, hi = 0.25, 6.0
    for _ in range(40):
        m1, m2 = lo + (hi - lo) / 3, hi - (hi - lo) / 3
        if nll(m1) < nll(m2): hi = m2
        else: lo = m1
    T = (lo + hi) / 2; return T, nll(1.0), nll(T)

def topk_logprobs(lg, k):
    z = lg - lg.max(1, keepdims=True); lp = z - np.log(np.exp(z).sum(1, keepdims=True))
    idx = np.argpartition(-lp, k, 1)[:, :k]; v = np.take_along_axis(lp, idx, 1); o = np.argsort(-v, 1)
    return np.take_along_axis(idx, o, 1).astype(np.int16), np.take_along_axis(v, o, 1).astype(np.float16)

def fit_budget(cx, a, out, log):
    """Time a few real steps (data preparation included) and set a.epochs and a.ens so that training + scoring fits a.hours."""
    import shutil
    d = os.path.join(out, 'bench'); r = []
    for n in (10, 90):
        shutil.rmtree(d, ignore_errors=True); os.makedirs(d); b = argparse.Namespace(**{**vars(a), 'epochs': 1, 'max_steps': n, 'frac': 1.0}); t0 = time.time()
        train_member(cx, b, 999, d, lambda *s: None); tr = json.load(open(os.path.join(d, 'member_s999.json')))['sec_per_epoch']; r.append((tr, time.time() - t0 - tr))
    shutil.rmtree(d, ignore_errors=True)
    step = max((r[1][0] - r[0][0]) / 80, 1e-4); ep = step * (len(cx.S['tr']['y']) // a.batch) + r[1][1]; score = 12 * r[1][1]   # score: val, short history, test and soft targets, per member
    for ens in range(a.ens, 0, -1):
        e = int((a.hours * 3600 * 0.92 / ens - score) / ep)
        if e >= 8 or ens == 1: break
    a.ens, a.epochs = ens, max(3, min(10, e))   # val stops improving after a few epochs: spare time is better spent on more members
    log(f'budget {a.hours:.1f} h: {step * 1000:.0f} ms/step, {ep / 60:.1f} min/epoch -> {a.ens} member(s) x {a.epochs} epochs, about {a.ens * (a.epochs * ep + score) / 3600:.1f} h')
    json.dump(vars(a), open(os.path.join(out, 'args.json'), 'w'))

def finalize(cx, a, out, members, log):
    P = [{k: jnp.asarray(v) for k, v in dict(np.load(m)).items()} for m in members]
    ens = lambda split, H=None, rows=None: np.mean([cx.logits(p, split, H, rows) for p in P], 0)
    res = {'members': [os.path.basename(m) for m in members]}
    lv = ens('va'); res['val'] = cx.score(lv, 'va', f'TEACHER ensemble({len(P)}) val')
    res['val_short'] = {str(h): cx.score(ens('va', h), 'va', f'val with only {h} min of history') for h in histaug.SHORT_H}
    if len(P) > 1: res['val_members'] = [cx.score(cx.logits(p, 'va'), 'va', f'member {i} val', quiet=True) for i, p in enumerate(P)]
    res['temperature'], res['val_nll_T1'], res['val_nll_T'] = fit_temperature(lv, cx.S['va']['y'])
    if a.final: res['test'] = cx.score(ens('te'), 'te', 'TEACHER test (scored once)')
    # soft targets: top-K classes + log-probs (T=1, full history, leave-plane-out prior) for every train row used in training
    n = len(cx.S['tr']['y']); rows = np.arange(n)
    if a.frac < 1:
        hx = np.unique(cx.D['hex_tr']); keep = set(np.random.default_rng(0).choice(hx, int(len(hx) * a.frac), replace=False)); rows = np.flatnonzero(np.array([h in keep for h in cx.D['hex_tr']]))
    log(f'soft targets for {len(rows)} train rows ...'); I, V = [], []
    for i in range(0, len(rows), 8192):
        i1, v1 = topk_logprobs(ens('tr', None, rows[i:i + 8192]), a.soft_k); I.append(i1); V.append(v1)
    I, V = np.concatenate(I), np.concatenate(V)
    top1_tr = float((I[:, 0] == cx.S['tr']['y'][rows]).mean()); cover = float(np.exp(V.astype(np.float32)).sum(1).mean())
    res['soft'] = dict(k=a.soft_k, rows=len(rows), train_top1=top1_tr, mean_top_k_mass=cover)
    np.savez_compressed(os.path.join(out, 'soft_targets.npz'), rows=rows.astype(np.int32), idx=I, logp=V, k=a.soft_k, teacher_T=res['temperature'])
    log(f'soft targets: teacher top-1 on its own train rows {top1_tr:.4f} (val {res["val"]["top1"]:.4f}); mean mass in top-{a.soft_k} {cover:.4f}; {os.path.getsize(os.path.join(out, "soft_targets.npz")) / 1e6:.1f} MB')
    cfg_out = dict(kind='teacher', data=a.data, use=cx.use, num_inputs=cx.num_names, arch={k: cx.cfg[k] for k in ARCH_KEYS}, members=[os.path.basename(m) for m in members],
                   inputs=cx.meta['inputs'], meta=f'../meta_{a.data}.json', temperature=res['temperature'], args=vars(a))
    json.dump(cfg_out, open(os.path.join(out, 'config.json'), 'w'), indent=1); json.dump(res, open(os.path.join(out, 'results.json'), 'w'), indent=1)
    pc = lambda x: f'{100 * x:.1f}'; v = res['val']
    L = [f'# Teacher {os.path.basename(out)}', '', f'arch {cfg_out["arch"]}, ensemble {len(P)}, params/member {param_count(cx.cfg, cx.C, len(cx.num_idx))/1e6:.1f} M',
         f'val top1 {pc(v["top1"])}  top3 {pc(v["top3"])}  loss {v["loss"]:.4f}  (temperature {res["temperature"]:.3f}: nll {res["val_nll_T1"]:.4f} -> {res["val_nll_T"]:.4f})',
         f'buckets top1: 2-10 {pc(v["top1_2-10min"])}  10-30 {pc(v["top1_10-30min"])}  30-60 {pc(v["top1_30-60min"])}  60+ {pc(v["top1_60-200min"])}; seen cs {pc(v["top1_seen_cs"])}  new cs {pc(v["top1_new_cs"])}',
         'Short history: ' + '; '.join(f'H={h}: top1 {pc(x["top1"])} top3 {pc(x["top3"])}' for h, x in res['val_short'].items())]
    if a.final: t = res['test']; L.append(f'TEST (scored once): top1 {pc(t["top1"])}  top3 {pc(t["top3"])}')
    L.append(f'Soft targets: soft_targets.npz, top-{a.soft_k} per train row; teacher train top-1 {pc(top1_tr)} (overconfident on train rows: distill with T>=2).')
    open(os.path.join(out, 'results.md'), 'w').write('\n'.join(L) + '\n'); log('\n'.join(L)); open(os.path.join(out, 'DONE'), 'w').write(time.strftime('%F %T'))
    return res

def get_args(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--data', default='full'); ap.add_argument('--use', default='hist,origin,traj', help='feature groups (age and time are not used: they leak the length of the recordings)')
    ap.add_argument('--no_prior', action='store_true', help='drop the callsign prior'); ap.add_argument('--smoke', action='store_true')
    for k, d in [('width', 768), ('blocks', 6), ('H', 128), ('G', 128), ('G2', 64), ('EA', 32), ('ET', 16), ('EO', 32), ('dt', 64), ('tlayers', 2), ('heads', 4), ('Ht', 128)]:
        ap.add_argument('--' + k, type=int, default=d)
    ap.add_argument('--drop', type=float, default=0.1)
    ap.add_argument('--epochs', type=int, default=14); ap.add_argument('--batch', type=int, default=512); ap.add_argument('--lr', type=float, default=1e-3)
    ap.add_argument('--wd', type=float, default=0.02); ap.add_argument('--ls', type=float, default=0.05); ap.add_argument('--ema', type=float, default=0.999)
    ap.add_argument('--hist_drop', type=float, default=0.2); ap.add_argument('--patience', type=int, default=4); ap.add_argument('--stop_on', default='top1', choices=['loss', 'top1'])
    ap.add_argument('--ens', type=int, default=3); ap.add_argument('--seed', type=int, default=0); ap.add_argument('--frac', type=float, default=1.0)
    ap.add_argument('--remat', action='store_true', help='recompute the airport scorer in the backward pass: ~2.5x less GPU memory, ~20%% slower')
    ap.add_argument('--hours', type=float, default=0, help='time budget: measures this GPU first, then sets --epochs and --ens to fit');
    ap.add_argument('--max_minutes', type=float, default=0, help='per member'); ap.add_argument('--max_steps', type=int, default=0, help='debug: steps per epoch')
    ap.add_argument('--final', action='store_true', help='also score the test split (once)'); ap.add_argument('--soft_k', type=int, default=20); ap.add_argument('--eval_rows', type=int, default=0, help='debug: score only the first N val/test rows')
    ap.add_argument('--out', default='', help='output dir name under cache/ (default teacher_<ts>)'); ap.add_argument('--resume', default='', help="dir under cache/ or 'latest'")
    a = ap.parse_args(argv)
    if a.smoke: a.frac, a.epochs, a.ens, a.width, a.blocks, a.H, a.G, a.G2, a.dt, a.tlayers, a.Ht, a.batch, a.final, a.eval_rows = 0.01, 1, 1, 64, 1, 32, 32, 16, 32, 1, 32, 256, True, 3000
    return a

def main(argv=None):
    a = get_args(argv)
    if a.resume:
        d = sorted(d for d in glob.glob(os.path.join(C_DIR, 'teacher_*')) if 'smoke' not in d and os.path.exists(os.path.join(d, 'args.json')) and not os.path.exists(os.path.join(d, 'DONE')))[-1:] if a.resume == 'latest' else [os.path.join(C_DIR, a.resume)]
        assert d, 'nothing to resume'; out = d[0]; saved = json.load(open(os.path.join(out, 'args.json'))); saved['resume'] = a.resume; a = argparse.Namespace(**saved)
    else:
        out = os.path.join(C_DIR, a.out or ('teacher_smoke' if a.smoke else 'teacher_' + time.strftime('%Y%m%d_%H%M%S'))); os.makedirs(out, exist_ok=True)
        json.dump(vars(a), open(os.path.join(out, 'args.json'), 'w'))
    assert os.path.basename(out).startswith('teacher_'), 'output must be a cache/teacher_* dir'
    logf = os.path.join(out, 'teacher.log')
    def log(*s):
        m = ' '.join(str(x) for x in s); print(m, flush=True); open(logf, 'a').write(time.strftime('%H:%M:%S ') + m + '\n')
    use = [g for g in a.use.split(',') if g]; cfg = {k: getattr(a, k) for k in ARCH_KEYS if k != 'prior'}; cfg['prior'] = not a.no_prior
    assert cfg['dt'] % cfg['heads'] == 0
    log('device', jax.devices()[0], 'out', out)
    cx = Ctx(a, cfg, use, a.remat)
    log(f'params/member {param_count(cfg, cx.C, len(cx.num_idx)) / 1e6:.1f} M; est. peak GPU memory at batch {a.batch}: {mem_estimate_gb(cfg, a.batch, cx.C, a.remat):.1f} GB '
        f'(remat {mem_estimate_gb(cfg, a.batch, cx.C, True):.1f} GB); use {use}; prior {cfg["prior"]}')
    if a.hours and not a.resume and not a.smoke: fit_budget(cx, a, out, log)
    members = []
    for k in range(a.ens):
        log(f'member {k + 1}/{a.ens} (seed {a.seed + k})'); members.append(train_member(cx, a, a.seed + k, out, log))
    finalize(cx, a, out, members, log)

if __name__ == '__main__':
    main()
