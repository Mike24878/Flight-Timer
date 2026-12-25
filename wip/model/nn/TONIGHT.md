# Tonight's training run

## On Google Colab (best result, nothing to install)

[Open the notebook](https://colab.research.google.com/github/mike24878/flight-timer/blob/claude/nifty-keller-hq26xd/wip/model/nn/colab_night.ipynb), pick Python 3 and T4 GPU (or L4)
under Runtime > Change runtime type, then Runtime > Run all. `colab_night.py` does the search, the landing-time model, the big teacher and the distillation,
saves everything to Google Drive (`flight-timer-night`) and continues after a cut-off. Send back `models_to_send.zip` and `report.md`.

## On the laptop

On the Windows laptop, in Ubuntu (WSL2): first-time setup is in [SETUP_WINDOWS.md](SETUP_WINDOWS.md).

```bash
cd ~/flight-timer && git pull
SMOKE=1 bash wip/model/nn/run_tonight.sh     # 10-minute test that everything works (do this first)
bash wip/model/nn/run_tonight.sh             # the real run: about 7 h destination + 2 h landing time
```

- Re-running the same command continues where it stopped (training resumes after the last finished epoch; `FRESH=1` starts over).
- It ends with `All done.`, or says what FAILED. A failed step is retried once by itself; running the command again redoes only what is missing.
- Progress: `wip/model/nn/cache/tonight.log`. In the morning, send back `wip/model/nn/cache/tonight_report.md`.
- Hours can be changed: `DEST_HOURS=6 ETA_HOURS=1.5 bash wip/model/nn/run_tonight.sh`.
- The browser models are exported to `cache/runs/<time>/export/` and `cache/runs_eta/<time>/export/`. Nothing is copied into the app automatically.
- At the end `ship_models.py --pack` scores the new models against the ones in the app (table at the top of the report) and writes `cache/models_to_send.zip` (under 1 MB): send that file back too. `python3 ship_models.py --zip <file> --install` puts a model into the app only if it wins.
- The callsign prior is off (`--no_prior`): it needs a lookup table the browser doesn't have. The `age` feature was dropped (it leaks the length of the 2 h recordings).

- **Short-history robustness (new):** in the app the history inputs (destination `h*`/`tr*`, landing-time `hist`) are empty for the first 10-60 min after selecting a plane. Both trainers therefore blank the history of a random 50 % of every training batch (available history H drawn from 0,2,..,60,90,120 min; blanked exactly like missing data; `histaug.py`). Flag `--hist_drop 0.5` (0 = off; auto_dest.py/auto_eta.py/train.py/eta2.py; no effect when the history inputs are not used). Reports now also show val with only H = 0, 10, 30 min of history ("Short history" line in `results.md`, section in `report.md`, `val_short` in the JSON). Model selection still uses full-history val.

## Destination model (which airport)

Run from `wip/model/nn/`. `run_tonight.sh` calls the first command; the cache is gitignored, so `auto_dest.py` builds `cache/data_full.npz` from the committed CSVs itself (step 0, ~30 s).
Time estimates: CPU (this sandbox, 4 cores) measured/extrapolated: baseline about 5 min per full-data epoch, traj+wide about 1.7x that; RTX 4050 is a guess (roughly 5-10x faster; unmeasured). The script calibrates itself and fits the plan to `--budget_hours`.

| # | Command | What | Time |
|---|---|---|---|
| 0 | `python3 prep.py --feats time,hist,age,origin,traj,prior --tag full` (age is built but no longer tried) | all feature groups into `cache/data_full.npz` + `meta_full.json` (auto_dest does it if missing/stale) | 30 s |
| 1 | `python3 auto_dest.py --budget_hours 7 --final` | calibration, greedy ablation (baseline, +time, +hist, +origin, +traj, +wide, +ls, +prior; keep if val top-1 > +0.2 pts), final run on full data (epochs/ensemble sized to what is left), temperature fit, test scored once. Output in `cache/runs/<timestamp>/` (`results.md`, `config.json`, `params*.npz`, `meta.json`). Re-running resumes the unfinished run (`--fresh` starts over, `--no_prior` drops the big-model-only prior) | ~7 h hard budget (about 40% ablation, 55% final) |
| 2 | `python3 auto_dest.py --smoke --final --fresh` | plumbing test on 2% of data, 1 epoch | ~4 min CPU |
| 3 | `python3 export_onnx2.py --cfg runs/<timestamp>/config.json --out <dir>` | ONNX opset 17 export + ONNX Runtime vs JAX check (max logit diff ~1e-5 on the smoke model). Prior models need `--drop_prior` (logits then differ) | 1 min |

By hand (same settings for every ablation run; `--frac 0.3 --epochs 3 --stop_on top1 --seed 0`, about 4 min per epoch at frac 0.3 on CPU):
`python3 train.py --data full --use none ...` (baseline), `--use time`, `--use hist`, `--use age`, `--use origin`, `--use traj`, `--use time,hist,origin,traj --width 256 --blocks 2 --ls 0.05`, add `--prior` (big model only), `--ens 3` (average logits of 3 seeds), `--out X.npz --json X.json`. Add `--final` only for the very last run (it scores test).
GPU memory: peak is the [batch, 600 airports, 64] scorer tensor, about 1.5 GB at batch 1024; on an out-of-memory error train.py halves the batch and redoes the epoch (`--batch`, `--eval_batch` to set by hand). `XLA_PYTHON_CLIENT_PREALLOCATE=false` is set by run_tonight.sh.
Other programs: `dest_predict.py` (`load(run_dir).logits('tr'|'va'|'te')` for auto_eta; also `load('cache/params_v2.npz')`).

## Landing-time model (minutes until landing)

Run from `wip/model/nn/`. `bash run_tonight.sh` already calls the first command below after the destination model; the rest is for running pieces by hand.
Times are estimates: GPU = RTX 4050 laptop (guess ~3-6 s per epoch at batch 2048), CPU = this sandbox (~1-2 s per epoch for the plain model, ~3x for width 512).

| # | Command | What | Time |
|---|---|---|---|
| 0 | `python3 prep_eta.py` | builds `cache/eta_extra.npz` (conditions table, UTC hour, own-past-course features). auto_eta.py does it itself if missing, and runs `prep.py` first if `cache/data.npz` is missing | < 1 min |
| 1 | `python3 auto_eta.py --budget_hours 2 --final` | everything: ablation list, greedy keep (> 0.05 min), final ensemble of 3 seeds, val + test scores, ONNX export + check | 2 h (hard budget; it shrinks the final ensemble or skips ablations to fit) |
| 2 | `python3 eta2.py --smoke --cond --tod --hist` | smoke test, 20k rows, 1 epoch | ~20 s |
| 3 | `python3 auto_eta.py --smoke --final` | whole pipeline smoke test (own run dir `cache/runs_eta/smoke_*`) | ~1.5 min on CPU |

Single experiments (same seed and settings; `--epochs 30 --patience 4` is the eta.py comparison setting; add `--no_guess_eval` to skip the top-3 scoring):

| Experiment | Command (+ `--epochs 30 --patience 4 --out X.npz`) |
|---|---|
| baseline (= eta.py) | `python3 eta2.py` |
| 1 conditions | `--cond` |
| 2 time of day | `--tod` |
| own past course | `--hist` |
| 4 bigger / residual | `--hidden 256 --layers 3 --res` , `--hidden 512 --layers 4 --res` |
| 4 regularisation | `--dropout 0.1` , `--wd 1e-3` , `--emb_dim 0` , `--emb_dim 16` |
| robust to wrong destination | `--mix_pred 0.3` (needs a destination model, see below) |
| range (10/50/90 %) | `--quantiles 0.1,0.5,0.9` |
| ensemble | `--seeds 3` |
| everything | `--cond --tod --hist --hidden 256 --layers 3 --res --dropout 0.1 --quantiles 0.1,0.5,0.9 --mix_pred 0.3 --seeds 3 --epochs 40 --patience 6 --final --out eta_v2.npz` |

Each prints val MAE (overall and by 2-10/10-30/30-60/60-120 min), with the true destination, the destination model's top-1, and the probability-weighted mean/median over its top-3 (idea 3).
Item 3 of the original list (top-3 expected minutes) is evaluation only: nothing to train.

**Destination model used for the predicted-destination scoring and `mix_pred`:** the newest `cache/runs/*/*.npz` that is a destination model (keys `wp, wg3, bias, A`), else `cache/params_v2.npz`; if neither exists those parts are skipped and the log says so. Its top-3 for every row is cached in `cache/eta_destguess_*.npz` (first run: a few minutes on CPU for the 680k train rows, only when `mix_pred` is tried). Note: the destination model has seen the train rows, so its train guesses are more accurate than on val; `mix_pred` therefore under-mixes wrong destinations.

**Outputs** (`cache/runs_eta/<timestamp>/`): `report.md` (ablation table + final scores), `results.json`, `best_config.json`, `trials.jsonl`, `eta_final.npz`, `export/eta.onnx` + `eta.json` (+ `cache/eta_v2.npz`). Re-running `auto_eta.py` resumes the newest run without `DONE`; `--new` starts fresh. GPU memory is capped at 75 % (~4.5 GB of 6 GB), data stays in host RAM; lower `--batch` if it still runs out.

**ONNX export by hand:** `python3 export_eta2.py --params eta_v2.npz --out cache/eta2_export` (never writes to `site/`). It verifies ONNX Runtime against JAX (smoke models: max diff ~2e-4 min).

### Inputs of the landing-time model (exact definitions; ONNX input `x` is float [batch, F+28])
- `x[0:F]` the destination model's inputs, scaled as in `eta.json` mean/std (same as `dest.onnx`).
- `dest_idx` destination index in `classes` (the app's chosen/guessed destination).
- `utc_hour` = getUTCHours() + getUTCMinutes()/60 (`--tod` also derives local solar hour = utc_hour + dest_lon/15 inside the network).
- `cond` (14, `--cond`): from the /api/conditions entry of the destination, only when the poll is at most 30 min old (else all zeros): known=1, faa_known (any of arr_delay_avg_min/gs/gdp/closed present), min(arr_delay_avg_min,90)/30, gdp, gdp_avg_min/60, gs (ground stop), closed, cat/3 (VFR 0, MVFR 1, IFR 2, LIFR 3), cat>=IFR, min(wind_kt,60)/20, min(gust_kt,80)/20, log1p(ceil_ft)/10 (1 if missing), min(vis_sm,10)/10 (1 if missing), min(metar_age_min,120)/60. Reference code: `prep_eta.cond_features`. Training only knows these for the 93 polled airports in 5 recording windows (train about 29 %, val 60 %, test 64 % of rows have it known, recounted 2026-12-19 for the destination with a poll at most 30 min old).
- `hist` (12, `--hist`): for lag L in 10, 30, 60 min, the plane's latest earlier fix with time <= now-L and at most 3 min older than now-L (same flight): known, north_nm/(8L), east_nm/(8L), dalt_ft/10000, with north_nm=(lat-lat0)*60, east_nm=(lon-lon0)*60*cos(mean lat), dalt=alt-alt0; zeros if no such fix. Reference code: `prep_eta.hist_features`. Known for 77 % / 43 % / 13 % of rows at 10/30/60 min.
- Output `minutes` [batch, nq]; with `--quantiles 0.1,0.5,0.9` the columns are those quantiles (sort them in the app; column `point_estimate_column` in eta.json is the point estimate).

### Doubts to check on the results
- Smoke tests prove only that the code runs and the export matches JAX; no accuracy claim exists for any new part. Expect conditions to help little (few airports/windows, `known` is mostly 0) and the history/capacity/mix_pred/quantile changes to be the ones to watch; read `report.md`.
- Conditions: joined by the destination candidate and time (latest poll with t <= row time, <= 30 min old), never by the label column. Still, `known` flags "busy airport in a recording window", so it can proxy for time/airport; train coverage (about 29 %) differs from val/test (60-64 %).
- `hist` only uses earlier rows of the same hex+callsign inside the same split, but in the app the plane must have been tracked for 10-60 min; planes just appearing get zeros (13 % known at 60 min in this data).
- Selection uses val, so val MAE of the winner is slightly optimistic; the test number (`--final`, scored once) is the honest one.
- Early stopping also uses val.

## Big teacher model (later)

A much bigger destination model (not for the browser) that uses everything, including the callsign prior, and a distillation step that passes what it knows to the small browser model. Do this AFTER tonight's run (it needs `cache/data_full.npz` and the finished `cache/runs/<ts>/config.json`). Nothing here changes the files tonight's job uses.

- `teacher.py`: width 768, 6 pre-LayerNorm residual blocks, 2-layer transformer over the 16 trajectory points, wider airport scorer (128/64), direct per-airport head, callsign prior with a learned gate, EMA weights, label smoothing, dropout, history truncation; ensemble of seeds. About 7.8 M parameters per member (the browser model is a few hundred KB). Writes `cache/teacher_<ts>/` with `results.md`, `member_s*.npz`, `config.json` and `soft_targets.npz` (top-20 classes + log-probs per train row, about 25 MB).
- `distill.py`: trains the browser student (architecture read from the auto_dest run's `config.json`) on `alpha * CE(label) + (1-alpha) * T^2 * CE(teacher soft targets, student at temperature T)`. Output `cache/distill_<ts>/` has the same layout as an auto_dest run dir, so `export_onnx2.py --cfg` works unchanged.
- GPU memory (float32, estimate): batch 512 about 2.2 GB, batch 1024 about 3.8 GB; with `--remat` 1.3 / 2.1 GB (about 20 % slower). RTX 4050 (6 GB): batch 512, add `--remat` if it still runs out of memory (on OOM the script stops and prints the batch to retry with, then `--resume latest`). Colab T4 (16 GB): batch 1024. Unmeasured speed guess: 5-10 min per epoch on a T4/4050, so 3 members x 14 epochs is 4-7 h; use `--ens 2 --epochs 10` for a shorter run.

```bash
cd ~/flight-timer/wip/model/nn && git pull
export XLA_PYTHON_CLIENT_PREALLOCATE=false
python3 teacher.py --smoke                                   # 30-second plumbing test (CPU is fine)
python3 teacher.py --batch 512 --epochs 12 --ens 3 --final   # the real teacher; Ctrl-C and `--resume latest` continues after the last finished epoch
python3 distill.py --student runs/<ts>/config.json --teacher latest --alpha 0.3 --T 2 --epochs 12 --final
python3 export_onnx2.py --cfg distill_<ts>/config.json --out ../export_distilled    # ONNX + ONNX Runtime check
```

Quick tuning of the distillation (about the same cost as an auto_dest ablation step): `distill.py ... --frac 0.3 --epochs 3 --out distill_try_a0.3_T2`, then vary `--alpha` (0.2, 0.5) and `--T` (1.5, 3); `--alpha 1` is the plain-training control (same as no teacher). Compare val top-1 and the short-history line in `results.md`.
All of this runs by itself on Google Colab: see the next section.
Caveats: the teacher's soft targets on TRAIN rows are overconfident (it has seen those labels), hence T >= 2 by default; the soft targets use full history while the student is trained with truncated history (intended). No accuracy claim exists yet: read `teacher_<ts>/results.md` and `distill_<ts>/results.md` (val; test only with `--final`).
