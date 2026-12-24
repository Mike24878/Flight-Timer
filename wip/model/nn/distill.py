"""Distill the big teacher (teacher.py) into the browser-sized student.

The student has exactly the architecture auto_dest.py chose (read from a run's config.json: feature groups, width, blocks), built with
geo.init/forward, so the params have the train.py layout and export_onnx2.py exports them unchanged. It never sees the callsign prior.
Loss per training row:
    alpha * CE(true label)  +  (1 - alpha) * T^2 * CE(q_T, softmax(student_logits / T))
where q_T = softmax(teacher_logp / T) over the teacher's stored top-K classes (soft_targets.npz). The teacher saw the callsign prior, the
full history and a much bigger network, so q carries what the student cannot compute itself. The student's own inputs get the usual
history-truncation augmentation (--hist_drop), the teacher targets always come from the full-history teacher.

    python3 distill.py --student runs/<ts>/config.json --teacher teacher_<ts> [--alpha 0.3 --T 2 --epochs 12]
    python3 distill.py --smoke --student distill_smoke_student.json --teacher teacher_smoke
Output cache/distill_<ts>/: params.npz (+ params.npz.cfg.json), config.json, meta.json, results.json/.md. Resume after a cut-off with --resume latest.
Then:  python3 export_onnx2.py --cfg distill_<ts>/config.json --out <dir>
Tip: tune alpha in {0.2, 0.5} and T in {1.5, 2, 3} on val at --frac 0.3 --epochs 3 like auto_dest does; --alpha 1 = plain training (control).
"""
import argparse, glob, json, os, shutil, time
import numpy as np, jax, jax.numpy as jnp, optax
from geo import init, forward
from train import metrics
from teacher import load_data, fit_temperature, save_ckpt, tree_np, tree_jnp, make_optimizer
import histaug, pickle

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache')

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--student', default='', help='config.json of an auto_dest run (relative to cache/ or absolute); gives data, use, width, blocks, ls')
    ap.add_argument('--teacher', default='latest', help="teacher_<ts> dir under cache/ ('latest' = newest finished)")
    ap.add_argument('--alpha', type=float, default=0.3, help='weight of the hard-label cross-entropy (1 = plain training)'); ap.add_argument('--T', type=float, default=2.0)
    ap.add_argument('--epochs', type=int, default=12); ap.add_argument('--batch', type=int, default=1024); ap.add_argument('--lr', type=float, default=2e-3)
    ap.add_argument('--wd', type=float, default=1e-4); ap.add_argument('--patience', type=int, default=3); ap.add_argument('--stop_on', default='top1', choices=['loss', 'top1'])
    ap.add_argument('--seed', type=int, default=0); ap.add_argument('--ens', type=int, default=1); ap.add_argument('--frac', type=float, default=1.0)
    ap.add_argument('--hist_drop', type=float, default=0.5); ap.add_argument('--final', action='store_true'); ap.add_argument('--eval_rows', type=int, default=0)
    ap.add_argument('--max_minutes', type=float, default=0, help='per member'); ap.add_argument('--smoke', action='store_true')
    ap.add_argument('--out', default=''); ap.add_argument('--resume', default='', help="distill_<ts> dir under cache/ or 'latest'")
    a = ap.parse_args(argv)
    assert a.student or a.resume, '--student is required'
    if a.smoke: a.frac, a.epochs, a.ens, a.final, a.eval_rows, a.batch = 0.01, 1, 1, True, 3000, 256
    if a.resume:
        d = sorted(d for d in glob.glob(os.path.join(C_DIR, 'distill_*')) if 'smoke' not in d and os.path.exists(os.path.join(d, 'args.json')) and not os.path.exists(os.path.join(d, 'DONE')))[-1:] if a.resume == 'latest' else [os.path.join(C_DIR, a.resume)]
        assert d, 'nothing to resume'; out = d[0]; saved = json.load(open(os.path.join(out, 'args.json'))); saved['resume'] = a.resume; a = argparse.Namespace(**saved)
    else:
        out = os.path.join(C_DIR, a.out or ('distill_smoke' if a.smoke else 'distill_' + time.strftime('%Y%m%d_%H%M%S'))); os.makedirs(out, exist_ok=True)
        json.dump(vars(a), open(os.path.join(out, 'args.json'), 'w'))
    assert os.path.basename(out).startswith('distill_'), 'output must be a cache/distill_* dir'
    logf = os.path.join(out, 'distill.log')
    def log(*s):
        m = ' '.join(str(x) for x in s); print(m, flush=True); open(logf, 'a').write(time.strftime('%H:%M:%S ') + m + '\n')
    # ---- student architecture ----
    sp = a.student if os.path.isabs(a.student) else (os.path.join(C_DIR, a.student) if os.path.exists(os.path.join(C_DIR, a.student)) else os.path.join(HERE, a.student))
    scfg = json.load(open(sp)); use = scfg['use']; width, blocks, ls, tag = scfg.get('width', 128), scfg.get('blocks', 0), scfg.get('ls', 0.0), scfg.get('data', 'full')
    if scfg.get('prior'): log('NOTE: the chosen student config used the callsign prior; the browser student is built without it')
    # ---- teacher soft targets ----
    if a.teacher == 'latest': td = sorted(d for d in glob.glob(os.path.join(C_DIR, 'teacher_*')) if 'smoke' not in d and os.path.exists(os.path.join(d, 'soft_targets.npz')))[-1]
    else: td = os.path.join(C_DIR, a.teacher)
    st_ = np.load(os.path.join(td, 'soft_targets.npz')); T_rows, T_idx, T_lp = st_['rows'], st_['idx'].astype(np.int32), st_['logp'].astype(np.float32)
    log(f'student use={use} width={width} blocks={blocks} ls={ls}; teacher {os.path.basename(td)} ({len(T_rows)} rows, top-{T_idx.shape[1]}); alpha {a.alpha} T {a.T}')
    D, meta, cols, num_idx, num_names = load_data(tag, use)
    inputs = meta['inputs']; C = len(meta['classes']); use_traj, use_orig = 'traj' in use, 'origin' in use
    hinfo = histaug.dest_info(inputs, use)
    AP = jnp.asarray(np.array(meta['ap'], np.float32)); am, asd = meta['mean'][cols['alt_ft']], meta['std'][cols['alt_ft']]
    S = {s: dict(X=D['X' + s], y=D['y' + s], seen=D['seen_' + s] if s != 'tr' else None, ttl=D['ttl_' + s]) for s in ('tr', 'va', 'te')}
    if a.eval_rows:
        for s in ('va', 'te'): S[s] = {k: v[:a.eval_rows] for k, v in S[s].items()}
    Xtr, ytr = S['tr']['X'], S['tr']['y']
    sub = T_rows
    if a.frac < 1:
        hx = np.unique(D['hex_tr']); keep = set(np.random.default_rng(0).choice(hx, int(len(hx) * a.frac), replace=False)); fs = np.flatnonzero(np.array([h in keep for h in D['hex_tr']])); sub = np.intersect1d(sub, fs)
    pos = np.full(len(ytr), -1, np.int64); pos[T_rows] = np.arange(len(T_rows))    # train row -> row in the soft-target arrays
    fwd = jax.jit(lambda p, Z: forward(p, Z, AP, cols, num_idx, am, asd))
    def logits(p, split, H=None):
        X = S[split]['X']; L = []
        for i in range(0, len(X), 1024):
            Xc = X[i:i + 1024]
            if H is not None: Xc = histaug.trunc_dest(Xc.copy(), H, hinfo)
            L.append(np.asarray(fwd(p, jnp.asarray(Xc))))
        return np.concatenate(L)
    score = lambda lg, split, name, quiet=False: metrics(lg, S[split]['y'], S[split]['seen'], S[split]['ttl'], name, quiet)
    kk = T_idx.shape[1]; alpha, Tm = a.alpha, a.T
    def loss_fn(p, Z, y, ti, tl):
        lg = forward(p, Z, AP, cols, num_idx, am, asd)
        hard = optax.softmax_cross_entropy(lg, optax.smooth_labels(jax.nn.one_hot(y, C), ls) if ls > 0 else jax.nn.one_hot(y, C)).mean()
        q = jax.nn.softmax(tl / Tm, -1)                                              # teacher over its top-K, re-tempered
        lsm = jax.nn.log_softmax(lg / Tm, -1); soft = -(q * jnp.take_along_axis(lsm, ti, 1)).sum(-1).mean() * Tm * Tm
        return alpha * hard + (1 - alpha) * soft, (hard, soft)
    members = []; infos = []
    for k in range(a.ens):
        seed = a.seed + k; ck = os.path.join(out, f'ckpt_s{seed}.pkl'); mp = 'params.npz' if k == 0 else f'params_s{k}.npz'
        batch = a.batch; steps = a.epochs * (len(sub) // batch)
        opt = make_optimizer(a.lr, a.wd, steps);
        @jax.jit
        def step(p, st, Z, y, ti, tl):
            (l, aux), g = jax.value_and_grad(loss_fn, has_aux=True)(p, Z, y, ti, tl); u, st = opt.update(g, st, p); return optax.apply_updates(p, u), st, l, aux[0], aux[1]
        if os.path.exists(ck):
            s = pickle.load(open(ck, 'rb')); p, st = tree_jnp(s['p']), tree_jnp(s['st']); ep0, best, bad, bestp, secs = s['ep'], s['best'], s['bad'], tree_jnp(s['bestp']), s['secs']; log(f'  resume seed {seed} at epoch {ep0 + 1}')
        else:
            p = init(jax.random.PRNGKey(seed), len(num_idx), len(meta['vocab']['airline']), len(meta['vocab']['aircraft_type']), C, n_orig=len(meta['vocab'].get('origin', [])) if use_orig else 0,
                     width=width, blocks=blocks, traj=use_traj, prior=False)
            st = opt.init(p); ep0, best, bad, bestp, secs = 0, 1e9, 0, p, []
        t_m = time.time()
        for ep in range(ep0, a.epochs):
            if bad >= a.patience: break
            t0 = time.time(); rng = np.random.default_rng((seed, ep)); arng = np.random.default_rng((seed, ep, 1)); perm = sub[rng.permutation(len(sub))]; L = []
            for i in range(0, len(perm) - batch + 1, batch):
                b = perm[i:i + batch]; q = pos[b]
                Xb = histaug.augment_dest(Xtr[b], a.hist_drop, arng, hinfo)
                p, st, l, h, s_ = step(p, st, jnp.asarray(Xb), jnp.asarray(ytr[b]), jnp.asarray(T_idx[q]), jnp.asarray(T_lp[q])); L.append((l, h, s_))
            m = np.mean(jax.device_get(L), 0); secs.append(time.time() - t0)
            r = score(logits(p, 'va'), 'va', '', True)
            log(f'  [seed {seed}] epoch {ep + 1}/{a.epochs} loss {m[0]:.4f} (hard {m[1]:.4f} soft {m[2]:.4f}) ({secs[-1]:.0f}s)  val top1 {r["top1"]:.4f} top3 {r["top3"]:.4f} loss {r["loss"]:.4f}')
            sc = r['loss'] if a.stop_on == 'loss' else -r['top1']
            if sc < best - 1e-4: best, bad, bestp = sc, 0, p
            else: bad += 1
            save_ckpt(ck, dict(p=tree_np(p), st=tree_np(st), ep=ep + 1, best=best, bad=bad, bestp=tree_np(bestp), secs=secs))
            if a.max_minutes and (time.time() - t_m) / 60 > a.max_minutes: log('  time limit: stop'); break
        np.savez(os.path.join(out, mp), **{kk_: np.asarray(v) for kk_, v in bestp.items()}); members.append((mp, bestp)); infos.append(dict(sec_per_epoch=float(np.mean(secs)) if secs else 0.0))
    P = [m[1] for m in members]; ensl = lambda split, H=None: np.mean([logits(p, split, H) for p in P], 0)
    lv = ensl('va'); res = {'val': score(lv, 'va', f'STUDENT val (alpha {a.alpha}, T {a.T})')}
    if hinfo: res['val_short'] = {str(h): score(ensl('va', h), 'va', f'val with only {h} min of history') for h in histaug.SHORT_H}
    if a.final: res['test'] = score(ensl('te'), 'te', 'STUDENT test (scored once)')
    Tfit, n1, nT = fit_temperature(lv, S['va']['y']); res.update(temperature=Tfit, val_nll_T1=n1, val_nll_T=nT, info=infos)
    # same files/keys as an auto_dest run dir, so export_onnx2.py --cfg works unchanged
    shutil.copy(os.path.join(C_DIR, f'meta_{tag}.json'), os.path.join(out, 'meta.json'))
    cfg = dict(data=tag, use=use, num_inputs=num_names, width=width, blocks=blocks, prior=False, ls=ls, members=[m[0] for m in members], inputs=inputs, ens=a.ens, meta='meta.json',
               temperature=round(Tfit, 4), val=res['val'], val_short=res.get('val_short'), test=res.get('test'), distilled_from=os.path.basename(td), alpha=a.alpha, T=a.T, student_cfg=sp, big_model_only=False)
    json.dump(cfg, open(os.path.join(out, 'config.json'), 'w'), indent=1)
    json.dump(dict(data=tag, use=use, num_inputs=num_names, width=width, blocks=blocks, prior=False, ls=ls, members=[m[0] for m in members], inputs=inputs, ens=a.ens), open(os.path.join(out, 'params.npz.cfg.json'), 'w'))
    json.dump(res, open(os.path.join(out, 'results.json'), 'w'), indent=1)
    pc = lambda x: f'{100 * x:.1f}'; v = res['val']
    Lm = [f'# Distilled student {os.path.basename(out)}', '', f'student use={use} width={width} blocks={blocks}; teacher {os.path.basename(td)}; alpha {a.alpha} T {a.T} epochs {a.epochs} ens {a.ens}',
          f'val top1 {pc(v["top1"])} top3 {pc(v["top3"])} loss {v["loss"]:.4f}; buckets {pc(v["top1_2-10min"])}/{pc(v["top1_10-30min"])}/{pc(v["top1_30-60min"])}/{pc(v["top1_60-200min"])}; temperature {Tfit:.3f}']
    if 'val_short' in res: Lm.append('Short history: ' + '; '.join(f'H={h}: top1 {pc(x["top1"])} top3 {pc(x["top3"])}' for h, x in res['val_short'].items()))
    if a.final: Lm.append(f'TEST (scored once): top1 {pc(res["test"]["top1"])} top3 {pc(res["test"]["top3"])}')
    Lm.append(f'Export: python3 export_onnx2.py --cfg {os.path.relpath(os.path.join(out, "config.json"), C_DIR)} --out <dir>')
    open(os.path.join(out, 'results.md'), 'w').write('\n'.join(Lm) + '\n'); log('\n'.join(Lm)); open(os.path.join(out, 'DONE'), 'w').write(time.strftime('%F %T'))

if __name__ == '__main__':
    main()
