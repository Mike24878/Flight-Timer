# Branch notes

## feat/model-runtime: Model (beta)

**What changed**
- New setting **Model (beta)** (`ft2.model`, default off; in `KEEP` and `SETTING_OK`), a switch in the Logbook under "Show my routes on the map".
- New lazy module `site/model.js`, loaded only while the setting is on and the flight view shows a plane. It looks for
  `site/model/dest.json` + `site/model/dest.onnx` (browser model contract v1); if either is missing it does nothing.
  Only after both are found and `dest.json` passes the checks does it load ONNX Runtime Web 1.31.1 (wasm build, pinned,
  with an SRI hash) from cdn.jsdelivr.net. It runs once per new fix of the selected plane, not while the page is hidden
  or during a study session, and drops the session when the setting is turned off.
- The flight view gets a "Model (beta)" card under the route: top 3 airports (IATA, city, %) and, below, the rule-based
  answer (listed route or `guessDest`). Refused models say why in the console (`[Model (beta)] ...`).
- Features are built exactly like `wip/model/make_dataset.mjs` (pure functions `MODEL.cols` / `MODEL.features`).
- `site/sw.js`: CACHE `ft-v42`, `model.js` precached, `cdn.jsdelivr.net` in `CDN_HOSTS` (cache-first, only `/npm/onnxruntime-web@x.y.z/`), `.onnx` cached network-first.
- Docs: [`site/model/README.md`](site/model/README.md) (contract, compatible extensions, PyTorch export, onnxruntime check, where the files go).
- No model is shipped in `site/model/` (only the README).

**How to test**
- Node only: `tests/model-features.test.mjs` (feature columns equal `make_dataset.mjs`'s own `rowsFor` on 87,413 rows of
  `wip/model/data/sweeps.jsonl.gz`; dest.json checks incl. the course export copied to `tests/fixtures/model-course/dest.json`; softmax/top 3).
- Browser: `tests/model-runtime.test.mjs` serves `tests/fixtures/model/` (3-class logistic regression on lat/lon/alt_ft,
  rebuilt and checked with onnxruntime by `python3 tests/fixtures/model/make_dummy.py`) via `page.route` after `openApp`.
  Covers: card shows CDG 87 % / FRA 12 % / AMS 2 %, rerun on a new fix, setting off hides it; files missing → nothing, no
  runtime download; setting off → model.js, model files and runtime never requested; unknown input name refused; Logbook switch.
- `node tests/run-all.mjs model` (CI runs everything).

**Secrets / settings the owner must set**: none. To use it: copy `dest.onnx` + `dest.json` into `site/model/`, deploy, Logbook → Model (beta).

**Known limits**
- The app polls the selected plane every 8 s, the recordings every ~75 s; after the 20 s thinning the live `track_avg5` averages
  more fixes than training rows did (same definition, different sampling). `has_origin` live = OpenSky track starts at an
  airport or the plane was seen climbing out of one, which approximates the dataset's "takeoff seen in our recordings".
- Only the contract's 17 inputs; sequence models (last N fixes) and time-of-day features need a contract change first.
- First use downloads ~15 MB of WebAssembly from cdn.jsdelivr.net (then cached). iOS Safari memory was not measured.
- Only the selected plane is scored (not every plane on the map).
