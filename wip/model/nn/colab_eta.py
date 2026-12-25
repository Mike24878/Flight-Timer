"""One unattended night on Colab for the landing-time model (colab_eta.ipynb runs this). Every output goes to Google Drive; run it again with the
same --hours after a cut-off and it continues (another --hours starts the unfinished part again).

  python colab_eta.py --hours 9 --drive /content/drive/MyDrive/flight-timer-landing      quick test, then the real run
  python colab_eta.py --smoke_only --drive /tmp/x                                         only the quick test (also works on a CPU)

Order:
  1 size         eta_big.py teacher, one fold each: which size of the big model has the lowest error?
  2 teacher      the big model in that size, 5 folds
  3 student_try  short runs of the small model for the app: which shape, and how much should it copy from the big one?
  4 student      the small model with the best settings, exported for the browser
  5 pack         compared with the model in the app -> models_to_send.zip and report.md"""
import argparse, math, os, shutil, subprocess, sys
import prep
from auto_dest import ensure_data
from colab_night import C, HERE, PY, Night
from rundirs import read_json, write_json

SHARE = dict(size=0.12, teacher=0.58, student_try=0.12, student=0.13)   # of --hours; the rest is comparing and slack
SIZES = ['big', 'huge', 'giant']                                        # small to large
SHAPES = {(256, 3): 3, (512, 4): 1}                                     # small model (hidden, layers) -> how many are averaged: keeps the download under about 5 MB
MARGIN = 0.02                                                           # minutes a larger model must win by

def smallest_good(s):
    """s: {name: error}, small to large. A larger one is taken only if it beats the best smaller one by MARGIN."""
    pick = None
    for n, v in s.items():
        if math.isfinite(v) and (pick is None or s[pick] - v >= MARGIN): pick = n
    if pick is None: raise RuntimeError('no short run gave a usable score')
    return pick

def both(r): return (r['val']['clean'] + r['val_no_history']['clean']) / 2   # half without history, as in the app just after picking a plane
def stu(h, l, al): return f'eta_stu_{h}_{l}_{al}'

class EtaNight(Night):
    def h(self, stage, parts=1): return f'{self.hours * SHARE[stage] / parts:.3f}'
    def f(self, name): return os.path.join(self.root, name)
    def train(self, what, name, *args):
        """eta_big.py into cache/<name> on Drive. It continues or skips by itself when the command is the same."""
        self.link(name); self.need('eta_big.py', what, '--out', name, *args, *(['--smoke'] if self.smoke else [])); return self.result(name)
    def result(self, name):
        """scores of a finished run on the current data, or None"""
        ok = os.path.exists(self.f(f'{name}/DONE')) and (read_json(self.f(f'{name}/job.json')) or [0])[0] == self.id
        return read_json(self.f(f'{name}/results.json')) if ok else None
    def attempt(self, *a):
        """a short comparison run; if it fails (for example out of GPU memory) the others still count"""
        try: return self.train(*a)
        except Exception as e: self.say(f'{a[1]} FAILED, carrying on without it: {e}'); return None

    # ---- stages
    def size(self):
        s = {}
        for n in SIZES[:1] if self.smoke else SIZES:
            r = self.attempt('teacher', f'eta_try_{n}', '--only', '--size', n, '--folds', '5', '--hours', self.h('size', 3), '--max_epochs', '6')
            if r: s[n] = r['val']['clean']
        n = smallest_good(s); self.say('sizes, val error in minutes:', s, '->', n); write_json(self.f('size.json'), n)
    def teacher(self):
        self.train('teacher', 'eta_teacher', '--size', read_json(self.f('size.json')) or 'big', '--folds', '5', '--hours', self.h('teacher'))
    def student_try(self):
        self.link('eta_teacher'); s = {}
        def go(shape, al):
            r = self.attempt('student', stu(*shape, al), '--teacher', 'eta_teacher', '--hidden', str(shape[0]), '--layers', str(shape[1]), '--alpha', str(al), '--max_epochs', '15', '--hours', self.h('student_try', 4))
            if r and math.isfinite(both(r)): s[shape, al] = both(r)
        for x in SHAPES: go(x, 0.5)
        shape = smallest_good({x: s[x, 0.5] for x in SHAPES if (x, 0.5) in s})
        for al in (0.2, 1.0): go(shape, al)
        al = min((a for x, a in s if x == shape), key=lambda a: s[shape, a])
        self.say('small model, val error in minutes:', {stu(*x, a): round(v, 3) for (x, a), v in s.items()}, '->', stu(*shape, al)); write_json(self.f('student.json'), [*shape, al])
    def student(self):
        h, l, al = read_json(self.f('student.json')) or (256, 3, 0.5); self.link('eta_teacher')
        self.train('student', 'eta_student', '--teacher', 'eta_teacher', '--hidden', str(h), '--layers', str(l), '--alpha', str(al), '--models', str(SHAPES[h, l]), '--final', '--hours', self.h('student'))
        d = os.path.join(C, 'eta_student'); self.need('export_eta2.py', '--params', os.path.join(d, 'eta_final.npz'), '--out', os.path.join(d, 'export'))
    def pack(self, have):
        """write models_to_send.zip and report.md; have: this run has a finished small model"""
        z = os.path.join(C, 'models_to_send.zip'); out = ''; bad = False
        for f in (z, self.f('models_to_send.zip'), self.f('report.md')): os.path.exists(f) and os.remove(f)   # never send an older one
        if have:   # --dest_dir names a folder that does not exist, so that no destination model from another run is packed
            cmd = ['ship_models.py', '--pack', '--dest_dir', self.f('no_destination_model'), '--eta_dir', os.path.join(self.link('eta_student'), 'export'), *(['--step', '50'] if self.smoke else [])]
            r = subprocess.run([PY, *cmd], cwd=HERE, capture_output=True, text=True); out = r.stdout; bad = r.returncode != 0 or 'cannot be used' in out; self.say(out + r.stderr[-1500:])
            if os.path.exists(z): shutil.copy(z, self.f('models_to_send.zip'))
        with open(self.f('report.md'), 'w') as f: f.write(self.report(out, bad))
        if bad: raise RuntimeError('comparison with the app failed')
    def report(self, out, bad):
        n2 = lambda r, k: f'{r[k]["clean"]:.2f}' if r and k in r else '-'
        b, s = self.result('eta_teacher'), self.result('eta_student'); fails = self.failed + (['pack'] if bad else [])
        L = ['# Landing-time report' + (' (quick test: the numbers mean nothing)' if self.smoke else ''), '', out.strip() or 'No new small model, so nothing was compared with the app.', '',
             '## Average error in minutes', '', 'Lower is better. Choices were made on the val rows; the test rows were not used for any choice.', '', '| model | val | test |', '|---|---|---|',
             f'| big model | {n2(b, "val")} | {n2(b, "test")} |', f'| small model | {n2(s, "val")} | {n2(s, "test")} |', f'| small model, no history (plane just picked) | {n2(s, "val_no_history")} | - |', '',
             '## Big model sizes tried', '', '| size | val error | million numbers | epochs |', '|---|---|---|---|']
        for n in SIZES[:1] if self.smoke else SIZES:
            r = self.result(f'eta_try_{n}'); L.append(f'| {n} | {r["val"]["clean"]:.3f} | {r["params"] / 1e6:.1f} | {r["epochs"]} |' if r else f'| {n} | failed | | |')
        L += ['', f'Used: {b["size"]}.' if b else 'The big model did not finish.', '', '## Small models tried', '', 'Error: mean of with and without history. True-time weight 1.0 means no help from the big model.', '', '| hidden x layers | true-time weight | val error |', '|---|---|---|']
        t = {(x, al): both(r) for x in SHAPES for al in (0.2, 0.5, 1.0) for r in [self.result(stu(*x, al))] if r}
        L += [f'| {x[0]}x{x[1]} | {al} | {v:.3f} |' for (x, al), v in t.items()] + ['']
        if s: L += [f'Used: {s["cfg"]["hidden"]}x{s["cfg"]["layers"]}, true-time weight {s["alpha"]}.', '']
        L.append(self.helped(t)); L += ['', f'Failed steps: {", ".join(fails) or "none"}', '']; return '\n'.join(L)
    def helped(self, t):
        """did learning from the big model beat learning from the true times alone?"""
        for x in SHAPES:
            w = [v for (y, al), v in t.items() if y == x and al < 1]
            if (x, 1.0) in t and w:
                g = t[x, 1.0] - min(w); return f'Did the big model help the small one? {"Yes" if g >= MARGIN else "No, it did worse with help" if g <= -MARGIN else "No clear difference"}: {min(w):.3f} min with help, {t[x, 1.0]:.3f} without (short runs).'
        return 'Did the big model help the small one? Not known: the short runs did not finish.'
    def run(self):
        ensure_data()
        if not prep.fresh(os.path.join(C, 'eta_extra.npz')): self.need('prep_eta.py')   # weather and history columns
        self.stage('size', self.size); ok = False   # if it fails, the smallest size is used
        if self.stage('teacher', self.teacher): self.stage('student_try', self.student_try); ok = self.stage('student', self.student)
        for t in (1, 2):   # always redone, so that a stage finished on a second run is included
            try: self.pack(ok); break
            except Exception as e: self.say(f'pack FAILED: {e}')
        else: self.failed.append('pack')
        return not self.failed

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--hours', type=float, default=9); ap.add_argument('--drive', required=True); ap.add_argument('--smoke_only', action='store_true'); a = ap.parse_args()
    a.drive = os.path.abspath(a.drive); t = EtaNight(a.drive, True, 0.5); ok = t.run()
    if not ok: print(f'\nQuick test FAILED at: {", ".join(t.failed)}. The real run was not started. Send back {t.root}/night.log'); return 1
    print('\nQuick test passed.', flush=True)
    if a.smoke_only: return 0
    n = EtaNight(a.drive, False, a.hours); ok = n.run(); send = []
    for f in ('models_to_send.zip', 'report.md'):
        if os.path.exists(n.f(f)): shutil.copy(n.f(f), os.path.join(a.drive, f)); send.append(f)
    n.say('All done.' if ok else f'Finished, but these steps failed: {", ".join(n.failed)}. Run all again to retry them.', f'Send back {" and ".join(send)} from {a.drive}'); return 0 if ok else 1

if __name__ == '__main__': sys.exit(main())
