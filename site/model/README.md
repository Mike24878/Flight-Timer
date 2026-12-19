# Model (beta): your destination model in the app

Put two files in this folder and turn on **Model (beta)** in the Logbook (the switch under "Show my routes on the map"):

- `site/model/dest.onnx` – the network
- `site/model/dest.json` – what the app needs to build its input and read its output

The flight view then shows a "Model (beta)" card under the route: the model's three likeliest destination airports
(IATA code, city, %) for the selected plane, and the app's own rule-based answer on the line below (the listed route's
destination, or the airport it is descending toward). Without the two files the setting does nothing at all.

How it runs: `site/model.js` is loaded only while the setting is on and a plane is open. It fetches `dest.json`, checks
it, fetches `dest.onnx`, and only then loads ONNX Runtime Web **1.31.1** (WebAssembly build, `ort.wasm.min.js`, with a
subresource-integrity hash) from `cdn.jsdelivr.net`. The library and its 15 MB `.wasm` are cached by the service worker
after the first use. The model runs once per new position report of the selected plane, never while the page is hidden,
never during a study session (the focus screen), and the session is dropped when you turn the setting off.

## The contract (v1)

ONNX graph:

- exactly one input named `x`, float32, shape `[batch, F]` (batch dimension dynamic);
- exactly one output (any name), float32, shape `[batch, C]`;
- opset 17 or lower, standard ops only (no custom domains).

`dest.json`:

```json
{"version": 1,
 "inputs":  ["lat", "lon", "alt_ft", ...],
 "classes": ["CDG", "AMS", ...],
 "output":  "logits",
 "mean": [...], "std": [...],
 "vocab": {"airline": ["<unk>", "DLH", ...], "aircraft_type": ["<unk>", "A320", ...]}}
```

| key | meaning |
|---|---|
| `version` | must be `1` |
| `inputs` | the F input names, in the column order of `x`, unique |
| `classes` | the C IATA codes, in the order of the output columns, unique, 3 upper-case letters or digits |
| `output` | `"logits"` (the app applies softmax) or `"probs"` (the app only rescales them to sum to 1) |
| `mean`, `std` | optional, both or neither, F finite numbers each, every std above 0; the app feeds `(v - mean) / std` |
| `vocab` | optional; index 0 means unknown |

A **missing value** is fed as the mean, which is 0 after scaling (0 when there is no mean/std). Train with the same rule.

### Input names the app can compute

Exactly as `wip/model/make_dataset.mjs` computes the dataset columns (units as in `wip/model/DATA.md`):

| name | value |
|---|---|
| `lat`, `lon` | degrees, rounded to 4 decimals |
| `alt_ft` | feet |
| `gs_kt` | knots (missing if the feed has none) |
| `vrate_fpm` | feet per minute, missing → 0 (as in the dataset) |
| `track_now` | degrees 0–360 |
| `track_avg5` | circular mean of the tracks of the fixes in the past 5 minutes (incl. now), rounded to 0.1; missing with under 2 fixes |
| `turn_rate` | signed degrees per minute from the oldest fix in that window to now, rounded to 0.1; missing with under 1 minute of history |
| `sin_track_now`, `cos_track_now`, `sin_track_avg5`, `cos_track_avg5` | sin/cos of the degree value in radians (missing if the angle is missing) |
| `track_avg5_missing`, `turn_rate_missing` | 1 when that column is missing, else 0 |
| `has_origin` | 1 when the app saw where this trip started (OpenSky's track starts at an airport, or the plane was seen climbing out of one), else 0 |
| `airline_idx` | index of the callsign's first 3 letters in `vocab.airline`; 0 when unknown or no vocab |
| `aircraft_type_idx` | index of the ICAO type in `vocab.aircraft_type`; 0 when unknown or no vocab |

Any other name and the app **refuses** the model: the card says the files don't match, and the browser console
(Safari: Develop menu; Chrome: DevTools) says why, starting with `[Model (beta)]`. The same happens for any other
problem in `dest.json`, an ONNX file without exactly one input `x` and one output, or an output whose width is not the
number of classes. Nothing is ever guessed.

As in the dataset, the app only makes a row for an airline-style callsign (3 letters and a digit), a plane in the air
(altitude above 0) with a track. Otherwise the card says why it shows no answer yet.

### What this runtime adds to the contract (compatible extensions)

- Unknown top-level keys in `dest.json` are ignored, so you may add notes such as `"trained": "2027-01-05"`.
- `mean`/`std` may be left out entirely (raw values are fed; missing → 0).
- `vocab` may be left out even when an `_idx` input is used (every index is then 0); the course checker is stricter here.
- Position reports: `make_dataset.mjs` keeps a fix only when it is more than 20 s after the previous kept one. The app
  applies the same rule walking back from the newest report, so the current report is always the row's moment. On fixes
  that are already more than 20 s apart (the recorded sweeps) this gives exactly the dataset columns; the Node test
  `tests/model-features.test.mjs` checks this on 87,413 rows of `wip/model/data/sweeps.jsonl.gz`.

## Exporting from PyTorch

```python
import json, torch
model.eval()                                       # dropout off, or the browser gets random answers
F = len(FEATURES)                                  # your input names, all from the table above
dummy = torch.zeros(2, F, dtype=torch.float32)
torch.onnx.export(model, (dummy,), "dest.onnx",
                  input_names=["x"], output_names=["logits"],
                  dynamic_axes={"x": {0: "batch"}, "logits": {0: "batch"}},
                  opset_version=17, dynamo=False)
json.dump({"version": 1, "inputs": FEATURES, "classes": classes, "output": "logits",
           "mean": mean.tolist(), "std": std.tolist()}, open("dest.json", "w"))
```

- `inputs` must be in the exact column order of your training matrix, `classes` in the exact order of the output columns,
  and `mean`/`std` the values you normalised with on the training split. A mismatch still loads and runs, and gives
  confident nonsense, so always check (next section).
- If you trained with an "other" class, drop that output column before export; `classes` must be real airports.
- Embedding inputs (`airline_idx`, `aircraft_type_idx`): store mean 0 and std 1 for them so scaling leaves the index alone,
  and round/clamp the index inside the model before casting to an integer.
- Course lesson 09 (`wip/research/course/09-export-to-browser/` on the `research` branch) has a full exporter (`export_onnx.py`) and checker (`check_contract.py`).

## Checking with onnxruntime

`pip install --user onnx onnxruntime numpy`, then at least:

```python
import json, numpy as np, onnx, onnxruntime as ort
m = onnx.load("dest.onnx"); onnx.checker.check_model(m)
spec = json.load(open("dest.json"))
s = ort.InferenceSession("dest.onnx", providers=["CPUExecutionProvider"])
assert [i.name for i in s.get_inputs()] == ["x"] and len(s.get_outputs()) == 1
x = np.zeros((5, len(spec["inputs"])), np.float32)          # 5 rows of "all at the mean"
y = s.run(None, {"x": x})[0]
assert y.shape == (5, len(spec["classes"])) and np.isfinite(y).all()
```

Better: the course's `check_contract.py` rebuilds the input from `dest.json` and the raw `val.csv.gz` columns the way
the app does, runs onnxruntime on every val row, and compares with PyTorch. The app's own feature code gives the same
input as that checker bit for bit (checked on 20,000 sweep rows with the course export: identical features and logits).

## Putting it in the app

1. Copy **both** files from the same training run into `site/model/` (never mix a `dest.json` from one run with a
   `dest.onnx` from another).
2. Commit and deploy as usual. Files over 25 MB are a problem for some static hosts; the course models are 0.1–0.7 MB.
3. Open the app, Logbook → turn on **Model (beta)**, open a plane. If no card shows, the files were not found; if the card
   says the files don't match, read the console.
4. To try it locally: `python3 -m http.server -d site 8000` and open `http://localhost:8000/`.

The browser test `tests/model-runtime.test.mjs` serves the tiny fixture `tests/fixtures/model/` (built by
`tests/fixtures/model/make_dummy.py`, a 3-class logistic regression) instead of anything in this folder.

## Contract v2 (optional, `"version": 2`)

Version 1 files work exactly as before. A file that sets `"version": 2` may use the extra input names below; a version 1
file that uses one is refused (the console says it needs version 2). Everything not named here is refused as before.
Formulas match `wip/model/nn/prep.py` and `prep_eta.py`. Fixes come from the app's log of the selected plane (one per 10 s or more,
last 65 min, with altitude and speed), thinned like v1 (more than 20 s apart, walking back from now). A **leg** is the run of fixes back from now
in which no gap exceeds 15 min (`age.gap_min`); `hist`, `traj` and `age_h` only look at the current leg. Missing numbers are fed as the mean (0 after scaling).
History exists only from when the app first saw the plane (it starts when the plane is selected with the setting on), so lags and trajectory points older than that are "missing".

| name | value |
|---|---|
| `utc_sin`, `utc_cos` | sin/cos of 2π·h/24, h = UTC hour of the fix (hour + minutes/60 + seconds/3600) |
| `sol_sin`, `sol_cos` | same for h = (UTC hour + lon/15) mod 24 (lon rounded to 4 decimals, result in 0–24) |
| `h<L>_dist` | great-circle distance in nm / 100 (radius 3437.75 nm) from the plane's fix at now − L min to now; missing if none |
| `h<L>_sin`, `h<L>_cos` | sin/cos of the initial bearing of that leg (old fix → now); 0 if none |
| `h<L>_missing` | 1 when no such fix exists. Default mode `"before"`: the latest fix at or before now − L, at most 3 min older (as `prep.py`) |
| `age_h` | min(minutes since the first fix of the leg, 120) / 60 |
| `origin_idx` | index of the origin airport code in `vocab.origin` (0 = unknown). The code is the airport the app saw the plane climbing out of; the first one seen stays |
| `tr<k>_de`, `tr<k>_dn` | the plane's fix at the latest time ≤ now − k·2 min (at most 2 min older), east / north offset from now in nm / 100, clipped to ±5 (east = Δlon·cos(lat now)·60/100, Δlon wrapped across the dateline) |
| `tr<k>_alt`, `tr<k>_gs` | that fix's altitude / 40000 and ground speed / 500 (0 if the feed had none) |
| `tr<k>_sin`, `tr<k>_cos` | sin/cos of that fix's track |
| `tr<k>_mask` | 1 when that fix exists; when it does not, all seven are 0 |

Optional blocks in `dest.json` (defaults shown) let the trainer choose the shapes: `"traj": {"n": 16, "step_min": 2, "tol_min": <step_min>, "fields": ["de","dn","alt","gs","sin","cos","mask"]}`
(names `tr0_de` … `tr<n-1>_<field>`; the order of columns is the order in `inputs`, point-major if you list it that way),
`"hist": {"lags": [10,30,60], "tol_min": 3, "mode": "before"}` (`"near"` = closest fix within ±tol_min), `"age": {"gap_min": 15, "max_min": 120}`.
`vocab.origin` is a list like the other vocabularies. The raw inputs (sin/cos, flags, `tr*`) are meant to be fed with mean 0, std 1.

**Temperature.** `"temperature": T` (a number above 0, only with `"output": "logits"`; allowed in version 1 too) divides the logits before the softmax.
The shipped `dest.json` has `"temperature": 1.48`: the model was overconfident, and this cuts the held-out calibration error from 0.074 to 0.030 without changing the ranking.

### Landing-time model v2 (`eta.json` with `"version": 2`)

- `inputs`: destination-model names (any of the above) plus `dest_idx` anywhere (once, raw: mean 0, std 1), plus
  `utc_hour` (raw UTC hours, 0–24), the 14 `cond:<name>` numbers and the 12 `hist:<name>_<L>` numbers (L = 10, 30, 60), exactly as `export_eta2.py` writes them.
- `cond:*` (`known`, `faa_known`, `arr_delay_avg_min/30`, `gdp`, `gdp_avg_min/60`, `ground_stop`, `closed`, `cat/3`, `cat_ifr_or_worse`, `wind_kt/20`, `gust_kt/20`, `log1p(ceil_ft)/10`, `vis_sm/10`, `metar_age_min/60`)
  = `prep_eta.cond_features` of the destination's `/api/conditions` reply (the app uses the reply the conditions card already fetched; none, or older than 30 min, or the card never loaded it: all 14 = 0, so `known` = 0).
- `hist:known_L`, `hist:north_nm_L` = (lat − lat₀)·60/(8L), `hist:east_nm_L` = Δlon·60·cos(mean lat)/(8L) (Δlon wrapped across the dateline), `hist:dalt_ft_L` = (alt − alt₀)/10000, where the fix is the latest at or before now − L, at most 3 min older, **in any leg** (like `prep_eta.hist_features`); all four 0 when there is none.
- Output `"minutes"` as before, or `"output": "quantiles"` / a `"quantiles": [0.1, 0.5, 0.9]` list (ascending, 1–9 fractions; output shape `[batch, len(quantiles)]`). The app sorts the columns, shows the 0.5 column
  (`point_estimate_column` if there is no 0.5) and, with two or more quantiles, the range: "Lands in about 20 min (17–24)". `output: "quantiles"` needs a 0.5 entry.

## Shipped model (v1, trained with `wip/model/nn/`)

`dest.onnx` (177 KB) + `dest.json` come from `wip/model/nn/train.py` → `export_onnx.py`: a network that scores all 589
airports from plane-to-airport geometry (distance, bearing vs track, height above the field, glide ratio) plus airline and
aircraft-type embeddings, kept at the epoch with the best val top-1 (epoch 9 of 12). Validation (flights not trained
on): top-1 69.0 %, top-3 84.8 %; by minutes before landing, top-1 94.1 % (2–10), 82.7 % (10–30), 59.9 % (30–60), 43 % (60+). The test split has not been scored yet.

## Landing-time model (optional: `eta.json` + `eta.onnx`)

Made by `wip/model/nn/eta.py` → `export_eta.py`. Input `x` = the destination model's inputs (same scaling) plus `dest_idx`
last (index into `eta.json` `classes`, fed raw: mean 0, std 1). Output `minutes` `[batch, 1]`. The app runs it right after
the destination model, for the listed route's airport, or the model's top guess when no route is listed, and shows the
minutes in the Model (beta) card beside its own estimate. Trained on flights up to 2 h before landing (`max_minutes` 120).
Validation mean abs error: 3.3 min with the true destination (1.5 / 2.4 / 3.5 / 5.8 min at 2–10 / 10–30 / 30–60 / 60–120
min out); the app's own formula, on the same rows, about 5.1 min. With the model's top guess as destination: 7.9 min.

## Using the landing-time model for the countdown (optional)

Logbook → **Use model for landing time (beta)** (under Model (beta); off by default, disabled while Model (beta) is off; stored as `ft2.modelEta`).
When on, the selected plane's countdown and ETA use the model's minutes instead of the app's formula, and a small "model" tag appears next to the ETA, but only while ALL of these hold:

1. the model produced minutes for the **listed route's** destination (not its own top guess);
2. the result comes from a position report at most 60 s old (its minutes are counted down by the report's age);
3. the plane is airborne;
4. the minutes are within the model's training range (`eta.json` `max_minutes`, else 120) and not flagged "beyond";
5. if the model gives quantiles, its range (lowest to highest quantile, e.g. 10-90 %) is under 40 min.

Otherwise the formula is used, silently. Changing source blends in over about 30 s and the countdown moves at most 1 min per update (so a big
difference takes several updates to arrive). Landing detection stays rule-based and never looks at the model. The list rows and the planner keep using the formula.
