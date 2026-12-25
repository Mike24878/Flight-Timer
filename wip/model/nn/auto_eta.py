"""Unattended landing-time-model search + final training.   python3 auto_eta.py --budget_hours 2 --final
 1. builds missing arrays (prep.py default build, prep_eta.py), finds the destination model (cache/params_v2.npz or newest cache/runs/*/ one)
 2. greedy ablation: start from the plain model, try each change on top of the current best, keep it if score improves by > 0.05 min
    score = mean(val MAE with true destination, val MAE with prob-weighted top-3 destinations); only the true one if no destination model exists.
    (the quantile head is kept if the score is not worse by more than 0.05: it gives the app a range.)
 3. trains the winner as an ensemble of --seeds models, scores val (and test once with --final), saves everything
Output: cache/runs_eta/<timestamp>/{trials.jsonl, report.md, results.json, best_config.json, eta_final.npz, export/} and cache/eta_v2.npz.
Re-running resumes the newest unfinished run dir (finished trials and finished seeds are skipped); --new starts a fresh one. CPU or GPU (JAX picks the GPU
automatically). GPU memory is capped (~4.5 GB of a 6 GB card; XLA_PYTHON_CLIENT_MEM_FRACTION) and data stays on the host."""
import os, sys
os.environ.setdefault('XLA_PYTHON_CLIENT_PREALLOCATE', 'false'); os.environ.setdefault('XLA_PYTHON_CLIENT_MEM_FRACTION', '0.75')
import argparse, glob, json, shutil, subprocess, time, datetime
import numpy as np, jax
import eta2
from eta2 import C_DIR, Data, fit, evaluate, evaluate_short, save, load, fmt, DEFAULT, ensure_arrays
from rundirs import read_json, write_atomic, write_json
import prep

BASE = dict(cond=False, tod=False, hist=False, hidden=128, layers=2, res=False, dropout=0.0, wd=1e-4, emb_dim=8, quantiles=[0.5], mix_pred=0.0)
# no 'tod' (clock): it gives away when a 2 h recording ends; at other hours of the day it makes the model worse (3.34 -> 3.60 min)
# (name, change applied on top of the current best config)
CANDIDATES = [('cond', dict(cond=True)), ('hist', dict(hist=True)),
              ('wide256_3res', dict(hidden=256, layers=3, res=True)), ('wide512_4res', dict(hidden=512, layers=4, res=True)),
              ('dropout0.1', dict(dropout=0.1)), ('wd1e-3', dict(wd=1e-3)), ('emb0', dict(emb_dim=0)), ('emb16', dict(emb_dim=16)),
              ('mix_pred0.3', dict(mix_pred=0.3)), ('quantiles', dict(quantiles=[0.1, 0.5, 0.9]))]

def main():
    a_ = argparse.ArgumentParser()
    a_.add_argument('--budget_hours', type=float, default=2.0); a_.add_argument('--final', action='store_true', help='also score the test split (once, at the end)')
    a_.add_argument('--new', action='store_true'); a_.add_argument('--seeds', type=int, default=3); a_.add_argument('--abl_epochs', type=int, default=10); a_.add_argument('--final_epochs', type=int, default=40)
    a_.add_argument('--batch', type=int, default=0, help='0 = auto (2048 on GPU, 1024 on CPU)'); a_.add_argument('--threshold', type=float, default=0.05)
    a_.add_argument('--hist_drop', type=float, default=0.5, help='history-truncation augmentation fraction (0 = off; only acts when the hist input is on)')
    a_.add_argument('--smoke', action='store_true', help='tiny test: 20k rows, 1 epoch, 3 candidates'); a_.add_argument('--limit', type=int, default=0)
    a = a_.parse_args()
    gpu = jax.devices()[0].platform != 'cpu'; batch = a.batch or (2048 if gpu else 1024); t_start = time.monotonic(); budget = a.budget_hours * 3600
    cands = CANDIDATES
    if a.smoke: os.environ['SMOKE'] = '1'   # eta2.find_dest_params may then use a smoke destination model
    if a.smoke: a.limit, a.abl_epochs, a.final_epochs, a.seeds, a.budget_hours = 20000, 1, 1, 2, 0.2; cands = [c for c in CANDIDATES if c[0] in ('cond', 'hist', 'quantiles', 'mix_pred0.3')]
    root = os.path.join(C_DIR, 'runs_eta'); os.makedirs(root, exist_ok=True)
    runs = sorted(glob.glob(os.path.join(root, ('smoke_' if a.smoke else '2') + '*')))
    did = prep.data_id()
    if runs and not a.new and not os.path.exists(os.path.join(runs[-1], 'DONE')) and (read_json(os.path.join(runs[-1], 'data_id.json')) == did): rd = runs[-1]; resumed = True
    else: rd = os.path.join(root, ('smoke_' if a.smoke else '') + datetime.datetime.now().strftime('%Y%m%d_%H%M%S')); os.makedirs(rd); resumed = False
    write_json(os.path.join(rd, 'data_id.json'), did)
    spent_f = os.path.join(rd, 'spent_s.json'); t_start -= read_json(spent_f) or 0   # time already used before an interruption
    def tick(): write_json(spent_f, time.monotonic() - t_start)
    logf = open(os.path.join(rd, 'log.txt'), 'a')
    def log(*s):
        m = ' '.join(str(x) for x in s); print(m, flush=True); logf.write(m + '\n'); logf.flush()
    log(f'== auto_eta {"resumed " if resumed else ""}{rd}  device {jax.devices()}  batch {batch}  budget {a.budget_hours} h')
    ensure_arrays(log); D = Data(a.limit, 'auto')
    have_dest = D.dest_path is not None; log('destination model for top-3 scoring:', D.dest_path if have_dest else 'NONE (predicted-destination scoring and mix_pred skipped)')
    log('train rows', len(D.s['tr']['y']), 'val rows', len(D.s['va']['y']))
    tf = os.path.join(rd, 'trials.jsonl'); done = {}
    if os.path.exists(tf):
        for l in open(tf):
            try: r = json.loads(l); done[r['key']] = r
            except (ValueError, KeyError): pass   # line cut off by a power loss
        if done: write_atomic(tf, lambda f_: f_.write(''.join(json.dumps(r) + '\n' for r in done.values())), 'w')
    def score(res): return 0.5 * (res['true']['mae'] + res['topk_mean']['mae']) if 'topk_mean' in res else res['true']['mae']
    ep_time = [0.0]
    def trial(name, cfg):
        key = json.dumps({**DEFAULT, **cfg}, sort_keys=True)
        if key in done: log(f'[{name}] cached score {done[key]["score"]:.3f}'); ep_time[0] = max(ep_time[0], done[key].get('epoch_s', 0)); return done[key]
        t0 = time.monotonic(); log(f'[{name}] {cfg}'); p, hist, dt = fit(D, cfg, a.abl_epochs, 3, 0, batch, log, hist_drop=a.hist_drop)
        res = evaluate(D, cfg, [p], 'va'); r = dict(key=key, name=name, cfg=cfg, score=score(res), res=res, epochs=len(hist), epoch_s=dt, seconds=time.monotonic() - t0)
        log(f'[{name}] score {r["score"]:.3f} true {res["true"]["mae"]:.2f}' + (f' top1 {res["top1"]["mae"]:.2f} top3mean {res["topk_mean"]["mae"]:.2f}' if 'topk_mean' in res else '') + f' ({r["seconds"]:.0f}s)')
        open(tf, 'a').write(json.dumps(r) + '\n'); done[key] = r; ep_time[0] = max(ep_time[0], dt); tick(); return r
    def final_reserve(): return a.seeds * a.final_epochs * max(ep_time[0], 1.0) * 1.15 + 120   # worst-case seconds the final ensemble needs
    best = trial('baseline', BASE); bcfg = dict(BASE); log_rows = [('baseline', best)]
    for name, ch in cands:
        if name == 'mix_pred0.3' and not have_dest: log('[mix_pred0.3] skipped: no destination model'); continue
        cfg = {**bcfg, **ch}; key = json.dumps({**DEFAULT, **cfg}, sort_keys=True); est = max((r['seconds'] for r in done.values()), default=60) * 1.5
        if key not in done and time.monotonic() - t_start + est + final_reserve() > budget: log(f'[{name}] skipped: not enough budget left'); continue
        r = trial(name, cfg); log_rows.append((name, r))
        better = r['score'] <= best['score'] + a.threshold if name == 'quantiles' else r['score'] < best['score'] - a.threshold
        if better:
            log(f'  -> keep {name} ({best["score"]:.3f} -> {r["score"]:.3f})'); bcfg, best = cfg, r
        else: log(f'  -> drop {name}')
    write_json(os.path.join(rd, 'best_config.json'), bcfg, indent=1)
    # final ensemble: shrink epochs/seeds if the budget is short
    left = budget - (time.monotonic() - t_start); per = max(ep_time[0], 1.0) * 1.15; seeds, ep = a.seeds, a.final_epochs
    while seeds * ep * per > left - 120 and (ep > 12 or seeds > 1): (seeds := seeds - 1) if (seeds > 1 and ep <= 20) else (ep := max(12, int(ep * 0.8)))
    log(f'final: config {bcfg} seeds {seeds} epochs<={ep} (est {seeds * ep * per / 60:.0f} min of {left / 60:.0f} left)')
    plist = []
    for s in range(seeds):
        fn = os.path.join(rd, f'seed{s}.npz')
        if os.path.exists(fn):
            try: plist.append(load(fn)[1][0]); log(f'seed {s} cached'); continue
            except Exception as e: log(f'seed {s}: damaged file, retraining ({e!r})')
        share = (budget - (time.monotonic() - t_start) - 120) / (seeds - s)   # never cut a model below 12 epochs
        log(f'seed {s}'); p = fit(D, bcfg, ep, 6, 100 + s, batch, log, deadline=time.monotonic() + max(share, 12 * per), hist_drop=a.hist_drop)[0]; save(fn, bcfg, [p]); plist.append(p); tick()
    save(os.path.join(rd, 'eta_final.npz'), bcfg, plist)
    if not a.smoke: save(os.path.join(C_DIR, 'eta_v2.npz'), bcfg, plist)
    results = {'config': bcfg, 'seeds': len(plist), 'val': evaluate(D, bcfg, plist, 'va'), 'dest_model': D.dest_path, 'device': str(jax.devices()[0]), 'hours': (time.monotonic() - t_start) / 3600}
    results['val_short'] = evaluate_short(D, bcfg, plist, 'va'); results['hist_drop'] = a.hist_drop
    if a.final: results['test'] = evaluate(D, bcfg, plist, 'te')
    json.dump(results, open(os.path.join(rd, 'results.json'), 'w'), indent=1)
    row = lambda n, r: f'| {n} | {r["score"]:.3f} | {r["res"]["true"]["mae"]:.2f} | ' + (f'{r["res"]["top1"]["mae"]:.2f} | {r["res"]["topk_mean"]["mae"]:.2f} | ' if 'top1' in r['res'] else 'n/a | n/a | ') + \
        ' / '.join(f'{r["res"]["true"][f"mae_{lo}-{hi}"]:.2f}' for lo, hi in eta2.BUCKETS) + ' |'
    md = ['# Landing-time model run', '', f'device {results["device"]}, {results["hours"]:.2f} h, destination model: {D.dest_path}', '',
          '## Ablation (single seed, val; score = mean(true, top-3 mean) when a destination model exists)', '', '| trial | score | MAE true dest | MAE top-1 dest | MAE top-3 mean | true dest by bucket 2-10/10-30/30-60/60-120 |', '|---|---|---|---|---|---|']
    md += [row(n, r) for n, r in log_rows] + ['', f'Final config: `{json.dumps(bcfg)}`', '']
    if results.get('val_short'):
        md += ['## Short history (val; app-like: history inputs older than H min blanked; selection above uses full history)', '', f'hist_drop (training augmentation) = {a.hist_drop}', '']
        for H, v in results['val_short'].items():
            for kk, m in v.items(): md.append(f'- H={H} min, {kk}: {fmt(m)}')
        md.append('')
    for sp in ['val', 'test']:
        if sp not in results: continue
        R = results[sp]; md += [f'## Final ensemble of {len(plist)}, {sp}', '']
        for k in ['true', 'top1', 'topk_mean', 'topk_median']:
            if k in R: md.append(f'- {k}: {fmt(R[k])}')
        for k in ['top1_acc', 'topk_contains_truth', 'quantile_coverage', 'interval_width_mean', 'note']:
            if k in R: md.append(f'- {k}: {R[k]}')
        md.append('')
    open(os.path.join(rd, 'report.md'), 'w').write('\n'.join(md)); log('\n'.join(md))
    try:   # ONNX export + check
        out = subprocess.run([sys.executable, os.path.join(eta2.HERE, 'export_eta2.py'), '--params', os.path.join(rd, 'eta_final.npz'), '--out', os.path.join(rd, 'export')], capture_output=True, text=True, cwd=eta2.HERE)
        log('export:', (out.stdout.strip().splitlines() or [''])[-1] if out.returncode == 0 else out.stderr[-1500:])
        ok = out.returncode == 0
    except Exception as e: log('export failed:', e); ok = False
    if not ok: raise SystemExit('ONNX export failed; run again to retry (the trained seeds are kept)')
    open(os.path.join(rd, 'DONE'), 'w').write('ok'); log('DONE', rd)

if __name__ == '__main__':
    main()
