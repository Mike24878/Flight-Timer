"""Unattended destination-model search + final training (CPU, or GPU if JAX sees one).

    python auto_dest.py --budget_hours 7 --final        # what run_tonight.sh calls
    python auto_dest.py --smoke --final                 # ~3 min plumbing test (tiny data, 1 epoch)

1. builds cache/data_full.npz (+meta_full.json) from the committed CSVs with prep.py (all feature groups) if missing/stale;
2. calibrates speed (one tiny run), then plans the budget: ~40% ablation at reduced size, ~55% final run, rest slack;
3. greedy ablation: baseline, then add one candidate at a time (time, hist, age, origin, traj, wide, ls, prior); a candidate is kept
   only if val top-1 beats the current best by > --min_gain points (default 0.2);
4. trains the winner on full data (best epochs/ensemble size that fit the remaining budget), scores val, and with --final scores test ONCE;
5. writes cache/runs/<timestamp>/{params.npz, params_s*.npz, config.json, meta.json, results.json, results.md, exp_*.json, *.log}.
Re-running resumes the newest unfinished run dir (finished experiments are skipped); --fresh starts a new one.
"""
import argparse, glob, json, os, subprocess, sys, time
from rundirs import is_smoke, read_json, write_json
import prep

HERE = os.path.dirname(os.path.abspath(__file__)); C_DIR = os.path.join(HERE, 'cache'); RUNS = os.path.join(C_DIR, 'runs')
TAG = 'full'
GROUPS = 'time,hist,age,origin,traj,prior'
# candidate steps in order: (name, train.py args to add). 'prior' is big-model only (needs a callsign table in the app).
# no 'time': the recordings cover only a few 2 h windows, so the clock gives away when one ends (val top-1 -1 point, worse at other hours)
CANDS = [('hist', ['hist']), ('origin', ['origin']), ('traj', ['traj']),
         ('wide', ['--width', '256', '--blocks', '2']), ('wider', ['--width', '384', '--blocks', '3']), ('ls', ['--ls', '0.05']), ('prior', ['--prior'])]
SHIPPED = {'top1': 0.690, 'top3': 0.848}

def sh(cmd, log=None):
    with open(log, 'a') if log else open(os.devnull, 'w') as f:
        return subprocess.run(cmd, stdout=f, stderr=subprocess.STDOUT, cwd=HERE).returncode

def ensure_data():
    """full table for training, plus the default one (meta.json) that the temperature fit and later steps read"""
    for feats, tag in ((GROUPS, TAG), ('', '')):
        sfx = '_' + tag if tag else ''
        if prep.fresh(os.path.join(C_DIR, f'data{sfx}.npz')) and read_json(os.path.join(C_DIR, f'meta{sfx}.json')): continue
        print(f'building cache/data{sfx}.npz from the CSVs ...', flush=True)
        os.makedirs(C_DIR, exist_ok=True)
        assert sh([sys.executable, 'prep.py', '--feats', feats, '--tag', tag], os.path.join(C_DIR, 'prep.log')) == 0, 'prep.py failed, see cache/prep.log'

def cfg_args(cfg):
    """cfg = dict(groups=[...], width, blocks, ls, prior) -> train.py args"""
    a = ['--use', ','.join(cfg['groups']) if cfg['groups'] else 'none']
    if cfg.get('width', 128) != 128 or cfg.get('blocks', 0): a += ['--width', str(cfg['width']), '--blocks', str(cfg['blocks'])]
    if cfg.get('ls'): a += ['--ls', str(cfg['ls'])]
    if cfg.get('prior'): a += ['--prior']
    return a

def app_top1(r):
    """val top-1 the way the app meets it: half with no history (a plane that was just selected), half with full history"""
    v = r['val']['top1']; s = (r.get('val_short') or {}).get('0'); return v if s is None else 0.5 * (v + s['top1'])

def cname(cfg):
    n = list(cfg['groups']) + (['wider' if cfg.get('width', 128) > 256 else 'wide'] if cfg.get('blocks') else []) + (['ls'] if cfg.get('ls') else []) + (['prior'] if cfg.get('prior') else [])
    return '+'.join(n) or 'baseline'

def add(cfg, cand):
    c = json.loads(json.dumps(cfg)); name, a = cand
    if name == 'wide': c['width'], c['blocks'] = 256, 2
    elif name == 'wider': c['width'], c['blocks'] = 384, 3
    elif name == 'ls': c['ls'] = 0.05
    elif name == 'prior': c['prior'] = True
    else: c['groups'] = c['groups'] + [name]
    return c

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--budget_hours', type=float, default=7.0); ap.add_argument('--final', action='store_true', help='score the test split once at the very end')
    ap.add_argument('--min_gain', type=float, default=0.2, help='points of val top-1 a candidate must add'); ap.add_argument('--smoke', action='store_true')
    ap.add_argument('--fresh', action='store_true'); ap.add_argument('--no_prior', action='store_true'); ap.add_argument('--batch', type=int, default=1024)
    ap.add_argument('--hist_drop', type=float, default=0.5, help='history-truncation augmentation: fraction of each training batch with the history cut to a random length (0 = off; only acts when hist/traj are used)')
    a = ap.parse_args()
    B = a.budget_hours * 60.0   # minutes
    os.makedirs(RUNS, exist_ok=True); ensure_data()
    # run dir: resume the newest unfinished one of the same kind (a real run must never pick up a smoke run's throwaway results)
    run = None; did = prep.data_id()
    if not a.fresh:
        for d in sorted(glob.glob(os.path.join(RUNS, 'smoke_2*' if a.smoke else '2*')), reverse=True):
            if os.path.exists(os.path.join(d, 'state.json')) and is_smoke(d) == a.smoke and (read_json(os.path.join(d, 'state.json')) or {}).get('data') == did and not os.path.exists(os.path.join(d, 'results.json')): run = d; break
    if run is None:
        run = os.path.join(RUNS, ('smoke_' if a.smoke else '') + time.strftime('%Y%m%d_%H%M%S')); os.makedirs(run)
        write_json(os.path.join(run, 'state.json'), {'started': time.time(), 'smoke': a.smoke, 'data': did})
    rel = os.path.relpath(run, C_DIR)
    print('run dir', run, flush=True)
    log = os.path.join(run, 'auto_dest.log')
    def say(*s):
        m = ' '.join(str(x) for x in s); print(m, flush=True); open(log, 'a').write(time.strftime('%H:%M:%S ') + m + '\n')
    def spent(): return sum((read_json(f) or {}).get('minutes', 0) for f in glob.glob(os.path.join(run, '*.json')) if os.path.basename(f) not in ('state.json', 'results.json', 'config.json', 'meta.json') and not f.endswith('.cfg.json'))
    def train(name, cfg, frac, epochs, extra=(), tries=2):
        """run train.py in a subprocess; cached by name. Returns result dict or None."""
        jf = os.path.join(run, f'exp_{name}.json')
        r = read_json(jf)
        if r and not r.get('failed'): return r      # a failed or damaged result is tried again
        if os.path.exists(jf): os.remove(jf)
        batch = a.batch
        for t in range(tries):
            cmd = [sys.executable, 'train.py', '--data', TAG, '--frac', str(frac), '--epochs', str(epochs), '--stop_on', 'top1', '--patience', '3',
                   '--seed', '0', '--batch', str(batch), '--hist_drop', str(a.hist_drop), '--out', f'{rel}/exp_{name}.npz', '--json', jf] + cfg_args(cfg) + list(extra)
            say('RUN', ' '.join(cmd[2:])); t0 = time.time()
            rc = sh(cmd, os.path.join(run, f'exp_{name}.log'))
            if rc == 0 and os.path.exists(jf): r = json.load(open(jf)); say(f'  done {name}: top1 {r["val"]["top1"]:.4f} ({r["minutes"]:.1f} min)'); return r
            say(f'  FAILED rc={rc}, see exp_{name}.log'); batch //= 2
        write_json(jf, {'failed': True, 'minutes': (time.time() - t0) / 60}); return None

    base = {'groups': []}
    # ---- calibration: one tiny run to get seconds per full-data epoch of the baseline on this machine ----
    ablation_frac, ablation_ep = (0.02, 1) if a.smoke else (None, 3)
    cal = train('calibration', base, 0.03, 1, tries=2) if not a.smoke else None
    T1 = (cal['info'][0]['sec_per_epoch'] / 0.03) / 60.0 if cal else 1.0   # minutes per full-data epoch (baseline; includes val scoring, so a bit pessimistic)
    HEAVY = 1.7                                                            # cost multiplier assumed for the heavier configs
    cands = CANDS[:2] + [CANDS[3]] if a.smoke else [c for c in CANDS if not (c[0] == 'prior' and a.no_prior)]
    if ablation_frac is None:
        ablation_frac = max(0.03, min(0.5, 0.40 * B / (((len(cands) + 1) * HEAVY + 1) * ablation_ep * T1)))   # + 1: a run started before "time" was removed must keep its share
        ablation_frac = round(ablation_frac, 3)
    say(f'budget {B / 60:.1f} h; baseline epoch on full data ~{T1:.1f} min; ablation frac {ablation_frac} x {ablation_ep} epochs, {len(cands)} candidates')
    # ---- greedy ablation ----
    results = []; cur = base
    r = train(cname(cur), cur, ablation_frac, ablation_ep)
    if r is None: raise SystemExit('baseline failed, see logs')
    best = app_top1(r); results.append((cname(cur), cur, r, True)); cur_r = r
    for cand in cands:
        if spent() > 0.45 * B and not a.smoke: say('ablation budget used up, skipping', cand[0]); continue
        cfg = add(cur, cand); r = train(cname(cfg), cfg, ablation_frac, ablation_ep)
        gain = (app_top1(r) - best) * 100 if r else -99
        keep = gain > a.min_gain
        say(f'{cname(cfg)}: top1 (mean of no and full history) {app_top1(r) if r else float("nan"):.4f} gain {gain:+.2f} pts -> {"KEEP" if keep else "drop"}')
        results.append((cname(cfg), cfg, r, keep))
        if keep: cur, best, cur_r = cfg, app_top1(r), r
    say('chosen config:', cname(cur))
    # ---- final run ----
    R = B - spent()                                                       # minutes left
    T_cur = cur_r['info'][0]['sec_per_epoch'] / 60.0 / ablation_frac     # minutes per full epoch of the chosen config
    if a.smoke: frac, E, K = 0.02, 1, 1
    else:
        frac = 1.0; usable = 0.93 * R
        K = 3 if usable >= 3 * 10 * T_cur else (2 if usable >= 2 * 8 * T_cur else 1)
        E = int(max(2, min(14, usable / (K * T_cur))))
    say(f'final: frac {frac}, epochs<= {E}, ensemble {K}, ~{T_cur:.1f} min/epoch, {R / 60:.1f} h left')
    extra = ['--ens', str(K), '--max_minutes', str(max(5, 0.97 * R))] + (['--final'] if a.final else [])
    fin = train('final', cur, frac, E, extra)
    if fin is None and not a.smoke:  # fall back: one member, fewer epochs
        os.remove(os.path.join(run, 'exp_final.json')) if os.path.exists(os.path.join(run, 'exp_final.json')) else None
        fin = train('final_fallback', cur, frac, max(2, E // 2), ['--ens', '1'] + (['--final'] if a.final else []))
    # ---- save outputs ----
    import shutil
    if fin:
        for k, m in enumerate(fin['cfg']['members']):
            shutil.copy(os.path.join(C_DIR, m), os.path.join(run, 'params.npz' if k == 0 else f'params_s{k}.npz'))
        cfg_out = dict(fin['cfg']); cfg_out['members'] = ['params.npz'] + [f'params_s{k}.npz' for k in range(1, len(fin['cfg']['members']))]
        cfg_out['run'] = os.path.basename(run); cfg_out['val'] = fin['val']; cfg_out['val_short'] = fin.get('val_short'); cfg_out['test'] = fin.get('test'); cfg_out['meta'] = 'meta.json'
        cfg_out['big_model_only'] = bool(cur.get('prior'))
        write_json(os.path.join(run, 'config.json'), cfg_out, indent=1)
        shutil.copy(os.path.join(C_DIR, f'meta_{TAG}.json'), os.path.join(run, 'meta.json'))
        # softmax temperature fitted on val (1-D search minimising val log loss; rows whose airport is not a class are excluded)
        try:
            import numpy as np
            from dest_predict import load
            pr = load(run); lg = pr.logits('va').astype(np.float64); y = pr.D['yva']; ok = y >= 0; lg, y = lg[ok], y[ok]
            def nll(T):
                z = lg / T; z = z - z.max(1, keepdims=True); return float((np.log(np.exp(z).sum(1)) - z[np.arange(len(y)), y]).mean())
            lo, hi = 0.25, 6.0
            for _ in range(40):
                m1, m2 = lo + (hi - lo) / 3, hi - (hi - lo) / 3
                if nll(m1) < nll(m2): hi = m2
                else: lo = m1
            T = round((lo + hi) / 2, 4); cfg_out['temperature'] = T; cfg_out['val_nll_T1'], cfg_out['val_nll_T'] = nll(1.0), nll(T)
            write_json(os.path.join(run, 'config.json'), cfg_out, indent=1); say(f'temperature {T} (val nll {nll(1.0):.4f} -> {nll(T):.4f})')
        except Exception as e: say('temperature fit failed:', repr(e))
    # ---- report ----
    pc = lambda x: f'{100 * x:.1f}'
    L = ['# Destination model run ' + os.path.basename(run), '', f'Budget {a.budget_hours} h, ablation at frac {ablation_frac} x {ablation_ep} epochs, selection by val top-1 (keep if > {a.min_gain} pts better).', '',
         '| config | top1 | top3 | 2-10 | 10-30 | 30-60 | 60+ | seen cs | new cs | min | kept |', '|---|---|---|---|---|---|---|---|---|---|---|']
    for n, c, r, keep in results:
        if r is None: L.append(f'| {n} | failed |||||||||'); continue
        v = r['val']; L.append(f'| {n} | {pc(v["top1"])} | {pc(v["top3"])} | {pc(v["top1_2-10min"])} | {pc(v["top1_10-30min"])} | {pc(v["top1_30-60min"])} | {pc(v["top1_60-200min"])} | {pc(v["top1_seen_cs"])} | {pc(v["top1_new_cs"])} | {r["minutes"]:.0f} | {"yes" if keep else ""} |')
    L += ['', f'Chosen: **{cname(cur)}**' + (' (uses the callsign prior: big model only, not exportable to the browser)' if cur.get('prior') else '')]
    if fin:
        v = fin['val']; L += ['', f'Final (frac {frac}, ensemble {K}, {fin["minutes"]:.0f} min): val top1 {pc(v["top1"])}  top3 {pc(v["top3"])}  (shipped {pc(SHIPPED["top1"])} / {pc(SHIPPED["top3"])})',
              f'buckets top1: 2-10 {pc(v["top1_2-10min"])}  10-30 {pc(v["top1_10-30min"])}  30-60 {pc(v["top1_30-60min"])}  60+ {pc(v["top1_60-200min"])}; seen cs {pc(v["top1_seen_cs"])}  new cs {pc(v["top1_new_cs"])}']
        if fin.get('val_short'):
            vsh = fin['val_short']; L.append('Short history (app-like; same val rows, history inputs blanked beyond H min; selection metric above is full history): ' + '; '.join(
                f'H={h} min: top1 {pc(v["top1"])} top3 {pc(v["top3"])}' for h, v in vsh.items()) + f'  [hist_drop {a.hist_drop}]')
        if fin.get('test'): t = fin['test']; L.append(f'TEST (scored once): top1 {pc(t["top1"])}  top3 {pc(t["top3"])}  buckets {pc(t["top1_2-10min"])}/{pc(t["top1_10-30min"])}/{pc(t["top1_30-60min"])}/{pc(t["top1_60-200min"])}')
        L += ['', 'Files: params.npz (+ params_s*.npz ensemble members; average the logits), config.json, meta.json.']
    if fin and 'temperature' in cfg_out: L += ['', f'Temperature (fitted on val): {cfg_out["temperature"]}  (val log loss {cfg_out["val_nll_T1"]:.4f} -> {cfg_out["val_nll_T"]:.4f}); put it in dest.json as "temperature".']
    if fin: L += ['Scoring convention: val/test rows whose true airport is not one of the train classes (y = -1, ~0.4%) count as top-k misses (denominator = all rows, same as the shipped 69.0/84.8); they are excluded from log loss / temperature fit.']
    if not fin: L += ['', '**Final training failed**, see exp_final*.log']
    open(os.path.join(run, 'results.md'), 'w').write('\n'.join(L) + '\n')
    if not fin: say('final training failed'); print('\n'.join(L)); raise SystemExit(1)   # no results.json: running again retries it
    write_json(os.path.join(run, 'results.json'), {'results': [(n, c, r and r['val']) for n, c, r, k in results], 'chosen': cur, 'final': {'val': fin['val'], 'val_short': fin.get('val_short'), 'test': fin.get('test')}, 'spent_min': spent()}, indent=1)
    say('done. total', f'{spent() / 60:.2f} h'); print('\n'.join(L))

if __name__ == '__main__':
    main()
