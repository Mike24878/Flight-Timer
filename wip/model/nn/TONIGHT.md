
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
- `cond` (14, `--cond`): from the /api/conditions entry of the destination, only when the poll is at most 30 min old (else all zeros): known=1, faa_known (any of arr_delay_avg_min/gs/gdp/closed present), min(arr_delay_avg_min,90)/30, gdp, gdp_avg_min/60, gs (ground stop), closed, cat/3 (VFR 0, MVFR 1, IFR 2, LIFR 3), cat>=IFR, min(wind_kt,60)/20, min(gust_kt,80)/20, log1p(ceil_ft)/10 (1 if missing), min(vis_sm,10)/10 (1 if missing), min(metar_age_min,120)/60. Reference code: `prep_eta.cond_features`. Training only knows these for the 90 polled airports in 4 recording windows (train 26 %, val 58 %, test 65 % of rows have it known).
- `hist` (12, `--hist`): for lag L in 10, 30, 60 min, the plane's latest earlier fix with time <= now-L and at most 3 min older than now-L (same flight): known, north_nm/(8L), east_nm/(8L), dalt_ft/10000, with north_nm=(lat-lat0)*60, east_nm=(lon-lon0)*60*cos(mean lat), dalt=alt-alt0; zeros if no such fix. Reference code: `prep_eta.hist_features`. Known for 77 % / 43 % / 13 % of rows at 10/30/60 min.
- Output `minutes` [batch, nq]; with `--quantiles 0.1,0.5,0.9` the columns are those quantiles (sort them in the app; column `point_estimate_column` in eta.json is the point estimate).

### Doubts to check on the results
- Smoke tests prove only that the code runs and the export matches JAX; no accuracy claim exists for any new part. Expect conditions to help little (few airports/windows, `known` is mostly 0) and the history/capacity/mix_pred/quantile changes to be the ones to watch; read `report.md`.
- Conditions: joined by the destination candidate and time (latest poll with t <= row time, <= 30 min old), never by the label column. Still, `known` flags "busy airport in a recording window", so it can proxy for time/airport; train coverage (26 %) differs from val/test (58-65 %).
- `hist` only uses earlier rows of the same hex+callsign inside the same split, but in the app the plane must have been tracked for 10-60 min; planes just appearing get zeros (13 % known at 60 min in this data).
- Selection uses val, so val MAE of the winner is slightly optimistic; the test number (`--final`, scored once) is the honest one.
- Early stopping also uses val.
