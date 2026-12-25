"""One unattended night on Colab (colab_night.ipynb runs this). Every output goes to Google Drive; run it again after a cut-off and it continues.

  python colab_night.py --hours 9 --drive /content/drive/MyDrive/flight-timer-night      quick test, then the real run
  python colab_night.py --smoke_only --drive /tmp/x                                       only the quick test (also works on a CPU)

Order, so that a usable result exists early:
  1 search   auto_dest.py: which inputs and size for the destination model; trains 3 and averages them
  2 eta      auto_eta.py: the landing-time model                          -> models_to_send.zip, first version
  3 size     teacher.py on 20% of the planes, two sizes: is the bigger teacher really better?
  4 teacher  the big teacher with the callsign prior, sized to its time budget
  5 distill  three quick settings, then the browser model learns from the teacher
  6 pack     the better of 1 and 5 on the val rows, compared with the app -> models_to_send.zip, final"""
import argparse, glob, json, os, shutil, subprocess, sys, time
import prep
from auto_dest import app_top1, ensure_data
from rundirs import newest_finished, read_json, write_json

HERE = os.path.dirname(os.path.abspath(__file__)); C = os.path.join(HERE, 'cache'); PY = sys.executable
SHARE = dict(search=0.27, eta=0.17, size=0.06, teacher=0.34, distill=0.12)   # of --hours; the rest is export, scoring and slack
SIZES = {'big': ['--width', '768', '--blocks', '6'], 'huge': ['--width', '1536', '--blocks', '8', '--dt', '128', '--tlayers', '3', '--Ht', '256', '--G', '192', '--drop', '0.15']}
TRIES = [(0.3, 2.0), (0.6, 2.0), (0.3, 3.0)]   # distillation: weight of the true label, temperature

class Night:
    def __init__(self, drive, smoke, hours):
        self.smoke, self.hours = smoke, hours; self.root = os.path.join(drive, 'quick_test' if smoke else 'run'); self.id = prep.data_id()
        os.makedirs(self.root, exist_ok=True); self.marks = os.path.join(self.root, 'done.json'); self.failed = []
        for n in ('runs', 'runs_eta'): self.link(n)
    def link(self, name):
        """cache/<name> -> Drive"""
        t = os.path.join(self.root, name); l = os.path.join(C, name); os.makedirs(t, exist_ok=True); os.makedirs(C, exist_ok=True)
        if os.path.islink(l): os.remove(l)
        elif os.path.isdir(l): raise SystemExit(f'{l} already holds local runs: use a fresh clone')
        os.symlink(t, l); return l
    def say(self, *s):
        m = time.strftime('[%H:%M:%S] ') + ' '.join(str(x) for x in s); print(m, flush=True); open(os.path.join(self.root, 'night.log'), 'a').write(m + '\n')
    def sh(self, *cmd):
        """run a script; its output goes to the screen and to night.log; returns the exit code"""
        self.say('$', ' '.join(cmd)); env = {**os.environ, 'PYTHONUNBUFFERED': '1', 'XLA_PYTHON_CLIENT_PREALLOCATE': 'false'}
        with open(os.path.join(self.root, 'night.log'), 'a') as f:
            p = subprocess.Popen([PY, *cmd], cwd=HERE, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
            for line in p.stdout:
                if 'UserWarning' in line or line.startswith('WARNING'): continue
                print(line, end='', flush=True); f.write(line)
            return p.wait()
    def need(self, *cmd):
        rc = self.sh(*cmd)
        if rc: raise RuntimeError(f'{cmd[0]} stopped with exit code {rc}')
    def h(self, stage): return self.hours * SHARE[stage]
    def stage(self, name, fn):
        """run fn once per data version; tried twice; a failure does not stop the later stages"""
        done = read_json(self.marks) or {}
        if done.get(name) == self.id: self.say(f'{name}: already done'); return True
        for t in (1, 2):
            t0 = time.monotonic(); self.say(f'===== {name}' + (' (second try)' if t == 2 else ''))
            try: fn()
            except Exception as e: self.say(f'{name} FAILED: {e}'); time.sleep(0 if self.smoke else 30); continue
            done = read_json(self.marks) or {}; done[name] = self.id; write_json(self.marks, done)
            self.say(f'{name}: finished in {(time.monotonic() - t0) / 60:.0f} min'); return True
        self.failed.append(name); return False

    # ---- stages
    def search(self):
        x = ['--smoke'] if self.smoke else []
        self.need('auto_dest.py', '--budget_hours', f'{self.h("search"):.2f}', '--final', '--no_prior', *x)
        self.need('export_onnx2.py', '--cfg', os.path.join(self.best_run(), 'config.json'), '--out', os.path.join(self.best_run(), 'export'))
    def best_run(self): return newest_finished(self.smoke)
    def eta(self): self.need('auto_eta.py', '--budget_hours', f'{self.h("eta"):.2f}', '--final', *(['--smoke'] if self.smoke else []))
    def eta_run(self):
        d = [x for x in glob.glob(os.path.join(C, 'runs_eta', '*')) if os.path.exists(os.path.join(x, 'DONE'))]
        return max(d, key=os.path.getmtime) if d else None
    def job(self, script, name, args):
        """teacher.py / distill.py into cache/<name> on Drive; resumes an unfinished one made with the same data and arguments"""
        d = self.link(name); f = os.path.join(d, 'job.json'); want = [self.id, args]
        if read_json(f) != want:
            for x in glob.glob(os.path.join(d, '*')): shutil.rmtree(x) if os.path.isdir(x) else os.remove(x)
            write_json(f, want)
        if os.path.exists(os.path.join(d, 'DONE')): return d
        resume = glob.glob(os.path.join(d, 'ckpt_*.pkl')) or glob.glob(os.path.join(d, 'member_*.npz'))
        self.need(script, *(['--resume', name] if resume else ['--out', name, *args])); return d
    def batch(self):
        r = subprocess.run(['nvidia-smi', '--query-gpu=memory.total', '--format=csv,noheader,nounits'], capture_output=True, text=True).stdout.split() if shutil.which('nvidia-smi') else []
        return '1024' if r and int(r[0]) > 14000 else '512'
    def size(self):
        s = {}
        for n, x in SIZES.items():
            if self.smoke and n == 'huge': continue
            d = self.job('teacher.py', f'teacher_try_{n}', [*x, '--batch', '512' if n == 'huge' else self.batch(), '--frac', '0.2', '--epochs', '4', '--ens', '1', '--max_minutes', f'{60 * self.h("size") / 2:.0f}', *(['--smoke'] if self.smoke else [])])
            s[n] = app_top1(read_json(os.path.join(d, 'results.json')))
        self.say('teacher sizes, val top-1:', s); write_json(os.path.join(self.root, 'size.json'), max(s, key=s.get))
    def teacher(self):
        n = read_json(os.path.join(self.root, 'size.json')) or 'big'
        self.job('teacher.py', 'teacher_final', [*SIZES[n], '--batch', '512' if n == 'huge' else self.batch(), '--ens', '5', '--patience', '5', '--hours', f'{self.h("teacher"):.2f}', '--final', *(['--smoke'] if self.smoke else [])])
    def distill(self):
        cfg = os.path.join(self.best_run(), 'config.json'); base = ['--student', cfg, '--teacher', 'teacher_final']; s = {}; self.link('teacher_final')
        for al, T in TRIES[:1] if self.smoke else TRIES:
            n = f'distill_try_{al}_{T}'; d = self.job('distill.py', n, [*base, '--alpha', str(al), '--T', str(T), '--frac', '0.3', '--epochs', '4', '--max_minutes', f'{60 * self.h("distill") / 9:.0f}', *(['--smoke'] if self.smoke else [])])
            r = read_json(os.path.join(d, 'results.json')); s[al, T] = (app_top1(r), r['info'][0]['sec_per_epoch'] / (0.01 if self.smoke else 0.3))
        (al, T), (_, sec) = max(s.items(), key=lambda kv: kv[1][0]); self.say('distillation settings, val top-1:', {k: round(v[0], 4) for k, v in s.items()}, '-> label weight', al, 'temperature', T)
        fit = lambda ens: int(3600 * self.h('distill') * 0.66 / (ens * max(sec, 1) * 1.15)); ens = next((e for e in (3, 2) if fit(e) >= 8), 1)
        d = self.job('distill.py', 'distill_final', [*base, '--alpha', str(al), '--T', str(T), '--ens', str(ens), '--epochs', str(max(4, min(16, fit(ens)))), '--final', *(['--smoke'] if self.smoke else [])])
        self.need('export_onnx2.py', '--cfg', os.path.join(d, 'config.json'), '--out', os.path.join(d, 'export'))
    def pack(self, final):
        """write models_to_send.zip and report.md"""
        a, b = self.best_run(), os.path.join(C, 'distill_final'); e = self.eta_run(); dest = a and os.path.join(a, 'export')
        ca, cb = (read_json(os.path.join(a, 'config.json')) if a else None), (read_json(os.path.join(b, 'config.json')) if final and os.path.exists(os.path.join(b, 'export', 'dest.onnx')) else None)
        note = 'Destination model: trained directly.'
        if cb and (not ca or app_top1(cb) > app_top1(ca)): dest = os.path.join(b, 'export'); note = 'Destination model: taught by the big teacher.'
        if ca and cb: note += f' Val top-1 (mean of no and full history): direct {app_top1(ca):.1%}, taught {app_top1(cb):.1%}.'
        cmd = ['ship_models.py', '--pack'] + (['--dest_dir', dest] if dest else []) + (['--eta_dir', os.path.join(e, 'export')] if e else []) + (['--step', '50'] if self.smoke else [])
        r = subprocess.run([PY, *cmd], cwd=HERE, capture_output=True, text=True); self.say(note + '\n' + r.stdout + r.stderr[-1500:])
        z = os.path.join(C, 'models_to_send.zip')
        if os.path.exists(z): shutil.copy(z, os.path.join(self.root, 'models_to_send.zip'))
        L = ['# Night report' + ('' if final else ' (first half only)'), '', note, '', r.stdout, '', f'Failed steps: {", ".join(self.failed) or "none"}', '']
        for d in (a, e, os.path.join(C, 'teacher_final'), b):
            for f in sorted(glob.glob(os.path.join(d, '*.md'))) if d else []: L += [open(f).read(), '']
        open(os.path.join(self.root, 'report.md'), 'w').write('\n'.join(L))
        if r.returncode: raise RuntimeError('comparison with the app failed')
    def repack(self, final):   # always redone, so that a stage finished on a second run is included
        try: self.pack(final)
        except Exception as e: self.say(f'pack FAILED: {e}'); self.failed += ['pack'] if final else []
    def run(self):
        ensure_data()
        s, e = self.stage('search', self.search), self.stage('eta', self.eta)
        if s or e: self.repack(False)
        self.stage('size', self.size)
        if self.stage('teacher', self.teacher) and s: self.stage('distill', self.distill)
        if s or e: self.repack(True)
        return not self.failed

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--hours', type=float, default=9); ap.add_argument('--drive', required=True); ap.add_argument('--smoke_only', action='store_true'); ap.add_argument('--skip_test', action='store_true', help='start the real run at once'); a = ap.parse_args()
    t = None if a.skip_test else Night(a.drive, True, 0.5); ok = a.skip_test or t.run()
    if not ok: print(f'\nQuick test FAILED at: {", ".join(t.failed)}. The real run was not started. Send back {t.root}/night.log'); return 1
    print('\nReal training starts now.' if a.skip_test else '\nQuick test passed.', flush=True)
    if a.smoke_only: return 0
    f = os.path.join(C, 'models_to_send.zip'); os.path.exists(f) and os.remove(f)
    n = Night(a.drive, False, a.hours); ok = n.run()
    for f in ('models_to_send.zip', 'report.md'):
        if os.path.exists(os.path.join(n.root, f)): shutil.copy(os.path.join(n.root, f), os.path.join(a.drive, f))
    n.say('All done.' if ok else f'Finished, but these steps failed: {", ".join(n.failed)}. Run all again to retry them.', f'Send back models_to_send.zip and report.md from {a.drive}'); return 0 if ok else 1

if __name__ == '__main__': sys.exit(main())
