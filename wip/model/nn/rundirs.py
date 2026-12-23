"""Which run folders are tests? Smoke runs (SMOKE=1) train on tiny data, so a real run must never resume or load one.
CLI:  python rundirs.py [--smoke]   prints the newest finished destination run folder of that kind (nothing if there is none)."""
import glob, json, os, sys
RUNS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', 'runs')

def is_smoke(d):
    """True for smoke_* folders, and for older smoke runs that only say so in state.json."""
    d = d.rstrip('/')
    if os.path.basename(d).startswith('smoke'): return True
    try: return bool(json.load(open(os.path.join(d, 'state.json'))).get('smoke'))
    except (OSError, ValueError): return False

def newest_finished(smoke=False, root=RUNS):
    done = [d for d in glob.glob(os.path.join(root, '*')) if all(os.path.exists(os.path.join(d, f)) for f in ('config.json', 'params.npz')) and is_smoke(d) == smoke]
    return max(done, key=os.path.getmtime) if done else None

if __name__ == '__main__': print(newest_finished('--smoke' in sys.argv) or '')
