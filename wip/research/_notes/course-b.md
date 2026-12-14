# course-b notes: ML course lessons 06–09

## What was written
`wip/research/course/`:
- `06-first-neural-network/`: plain MLP and an airport-aware network (`GeoDestNet`). `solutions/common.py` is shared by 06–09.
- `07-sequence-models/`: rebuilds per-flight fix sequences without leakage (asserted in code), then GRU and 1-D conv on top of the 06 network.
- `08-evaluation/`: full report (`evaluate.py`) and three leakage experiments (`leakage.py`).
- `09-export-to-browser/`: ONNX export plus an independent contract checker; breakage tests, latency, temperature folding.
- `course/.gitignore`: ignores `0[6-9]-*/solutions/out/` (models, exports, plots).

Each lesson folder has `lesson.md`, `exercises.md`, `solutions/*.py` and `solutions/README.md` (which file answers which exercise, and what was run). The data path `solutions/../../../../model/data` was checked.

## Environment
- CPU only, 2 torch threads, on a 4-core machine shared with course-a. Times in the lessons are for that machine.
- torch 2.15.0 came from PyPI: the CPU index `download.pytorch.org` was refused by the proxy. Also installed: onnx 1.23.2, onnxruntime 1.29.0, scikit-learn 1.10.0, matplotlib 3.11.2. pandas 3.0.5, numpy 2.5.3 were already there.
- `python3 -I` hides `--user` packages, so scripts were run with plain `python3` (or `-P`).

## Measured on val (every number in the lessons comes from these runs; the test split was never used)
- Plain MLP (lr 2e-3, at most 30 epochs, patience 4), top-1 over 3 seeds:
  - no embeddings, q=0: 0.508 / 0.495 / 0.498 (top-3 about 0.71)
  - no embeddings, q=0.5: 0.423 / 0.402 / 0.433
  - with embeddings: 0.377 / 0.362 / 0.396, overfitting after epoch 1
- Airport-aware net (15 epochs max, 35 % of rows per epoch), top-1 / top-3:
  - no embeddings, q=0.5: **0.728 / 0.882** (plane-bootstrap 95 % interval 0.705–0.752). This is the exported model.
  - other three variants: 0.710–0.732 top-1
  - top-1 by minutes to landing: 0.92 at 2–10 min, 0.37 at 60–90 min (plain MLP: 0.63 and 0.34)
- Sequences (8 epochs × 25 % rows), top-1: snapshot 0.713, GRU-8 0.716, GRU-16 0.708, conv-8 0.706. No real gain.
- Calibration (ECE, held-out half): geo 0.086 → 0.031 with T=0.77. For the plain MLP, T made it worse (0.052 → 0.140).
- Leakage, top-1:
  - random-row vs plane holdout: 0.546 vs 0.410
  - adding `t_to_land_min`: 0.453 → 0.535
  - training only on 12-10/11 planes: 0.287, vs 0.411 for the same number of random planes
- Export: three models passed `check_contract.py` (exit 0). For the exported model, onnxruntime top-1 0.728, max probability difference vs PyTorch 6.2e-05, top-1 agreement 100 %. Files: `/home/claude/scratch/course-b/final09/dest.onnx` (118 KB, 13 inputs, 416 classes) and `dest.json`.

## Bugs found and fixed while writing (each is taught in the lessons)
- pandas 3 stores the timestamps in microseconds, so `astype(int64)/6e10` made `dt` 1000× too small. Fixed with `.dt.total_seconds()`.
- `rng.shuffle` on a pandas StringArray can duplicate items. Fixed by shuffling a numpy object array.
- Running the airport-aware net on all 22k rows at once was OOM-killed. All full-split predictions now run in 2,048-row chunks.
- The first checker passed a reversed class list. It now also requires beating the majority baseline and matching the training metadata.
- Near-zero distances made the bearing features unstable (logit difference 0.02 between the PyTorch and ONNX inputs). Fixed with +1e-6 under the sqrt.

## Gaps
- One seed per airport-aware and sequence run, all with short budgets. LSTM, `--steps 4`, `--base mlp` sequence runs and exercise 8 of lesson 06 were not run.
- The test split was not touched.
- The model was not tested in the app: the runtime on `feat/model-runtime` had no model code yet.
- Plain-MLP numbers depend on the seed by 1–3 points; val has only 801 planes.
