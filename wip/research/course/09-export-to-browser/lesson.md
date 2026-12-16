# Lesson 09 – Ship it: export to ONNX and run it in the browser

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Goal.** Turn your trained PyTorch model into two files the app can load:

- `dest.onnx`: the network itself, in the ONNX format.
- `dest.json`: what the browser needs to build the input and read the output (input names, class list, mean/std, vocab).

You then copy both into `site/model/`, and the app's **"Model (beta)"** setting loads them with ONNX Runtime Web and runs the model on the live plane.

Code: `solutions/export_onnx.py` (writes the two files) and `solutions/check_contract.py` (checks them, then runs them with `onnxruntime` the way the browser will).

```
cd wip/research/course/09-export-to-browser/solutions
pip install --user onnx onnxruntime
python3 export_onnx.py --model ../../06-first-neural-network/solutions/out/geo.pt --out out/
python3 check_contract.py out/ --torch-model ../../06-first-neural-network/solutions/out/geo.pt
echo $?      # 0 = every check passed
```

## 1. What ONNX is

ONNX ("Open Neural Network Exchange") is a file format for a computation graph: a list of standard operations (`Gemm` = matrix multiply plus bias, `Relu`, `Sin`, `Gather`, ...) with the learned weights stored inside. PyTorch can write it, and many runtimes can run it: `onnxruntime` in Python, and **ONNX Runtime Web** in the browser. The browser does not need PyTorch or Python, only the `.onnx` file.

The **opset** is the version of the operation list. The contract asks for opset 17 or lower, so export with `opset_version=17`.

## 2. The contract (the deal between your model and the app)

From `MODEL_CONTRACT.md` (v1). The ONNX graph must have:

- exactly **one input named `x`**, float32, shape `[batch, F]`;
- exactly **one output**, float32, shape `[batch, C]`;
- opset ≤ 17, no custom operations.

`dest.json`:

```json
{"version": 1,
 "inputs":  ["lat", "lon", "alt_ft", ...],           // F names, in the column order of x
 "classes": ["CDG", "AMS", ...],                     // C IATA codes, in the order of the output
 "output":  "logits",                                // or "probs"; the app applies softmax to logits
 "mean": [...], "std": [...],                        // optional, F numbers each
 "vocab": {"airline": ["<unk>", "DLH", ...],         // optional; index 0 = unknown
           "aircraft_type": ["<unk>", "A320", ...]}}
```

The app computes each named input from the live plane, exactly like `make_dataset.mjs` computes the dataset columns, then feeds $(v - \text{mean})/\text{std}$. A **missing value becomes the mean**, which is 0 after scaling. That is why lesson 06 trains with exactly that rule.

**The names the app knows** (anything else and the app refuses the model, and says so in the browser console):

`lat`, `lon`, `alt_ft`, `gs_kt`, `vrate_fpm`, `track_now`, `track_avg5`, `turn_rate`, `sin_track_now`, `cos_track_now`, `sin_track_avg5`, `cos_track_avg5`, `airline_idx`, `aircraft_type_idx`, `has_origin`, `track_avg5_missing`, `turn_rate_missing`.

So **your model can only use these names.** The sequence models of lesson 07 need the last N fixes, which the contract does not offer, so they cannot be shipped this way yet. The hour-of-day feature from lesson 06 exercise 9 cannot either. Extending the list is a change to the app first.

How the pieces line up:

| your training code (lesson 06) | `dest.json` | what the app does |
|---|---|---|
| `FEATURES` order | `inputs` | builds `x` columns in this order |
| `classes` (most common first) | `classes` | output column $k$ is the airport `classes[k]` |
| `fit_norm()` on train | `mean`, `std` | $(v - \text{mean})/\text{std}$; missing → 0 |
| `build_vocab()` | `vocab` | airline code → its index, unknown → 0 |
| the model returns logits | `"output": "logits"` | applies softmax |

For the two index columns we store mean 0 and std 1, so scaling leaves them unchanged.

## 3. Exporting

The core of `export_onnx.py`:

```python
model.eval()                                    # dropout off
dummy = torch.zeros(2, F, dtype=torch.float32)  # an example input with the right shape
torch.onnx.export(
    model, (dummy,), "dest.onnx",
    input_names=["x"], output_names=["logits"],
    dynamic_axes={"x": {0: "batch"}, "logits": {0: "batch"}},   # any batch size
    opset_version=17,
    dynamo=False,
)
```

- `model.eval()` first. In training mode dropout would be in the graph and the browser would get random answers.
- `dynamic_axes` marks the first dimension as "any size", so the app can send 1 plane or 50.
- `dynamo=False` uses the classic exporter. With PyTorch 2.15 (the version used to test this lesson) it prints a `DeprecationWarning` saying that the newer `torch.export`-based exporter is the default since 2.9. The classic one needs no extra package and gave plain standard ops here. If a future PyTorch removes it, try `dynamo=True` (it may ask you to `pip install onnxscript`) and run the checker again.

Inside the model, the embedding lookups need whole numbers. The model rounds and clamps the index columns before turning them into integers (`DestMLP.features`), so a bad index can never crash the browser. The airport coordinates of the airport-aware network are stored in the graph as constants: the app sends only the 15 contract features.

**Plain MLP without embeddings:** it does not use `airline_idx` and `aircraft_type_idx`, so the exporter leaves them out of `inputs` (F = 13) and writes no vocab. Ask only for what the model uses.

## 4. Checking (never skip this)

`check_contract.py` rebuilds the input **only from `dest.json` and the raw CSV columns**, the same way the app does from a live plane, not with your training code. So if `dest.json` has the wrong order, a wrong mean or a missing vocab entry, the checker's accuracy drops and you notice. It checks:

1. `onnx.checker` says the file is well-formed.
2. `dest.json`: version 1, unique input names, **every input name is one the app knows**, unique 3-letter class codes, mean/std have F finite numbers, std > 0, vocab starts with `<unk>`, index columns pass through scaling.
3. The graph: opset ≤ 17, no custom op domains, one input `x` float32 `[batch, F]`, one output float32 `[batch, C]`.
   If any of these fail, it stops here.
4. It runs `onnxruntime` on all 48,915 val rows (in chunks of 2,048, to keep memory low): output shape, all values finite, a batch of 1 gives the same answer as the same row inside a big batch, and top-1 beats always guessing the most common val airport.
5. With `--torch-model`: `classes`, `inputs`, `mean` and `std` equal the values saved at training time, the ONNX probabilities match PyTorch (max difference below 0.001), and the top-1 airport agrees on at least 99.9 % of rows.

It exits with code 0 only if everything passes.

**Does it catch real mistakes?** `break_json.py` (exercise 3) damages `dest.json` in five ways and runs the checker on each. On the airport-aware model:

| damage | without `--torch-model` | with `--torch-model` |
|---|---|---|
| swap `lat` and `lon` in `inputs` | caught: top-1 falls to 0.005 | caught 4 ways |
| every `std` × 2 | caught: top-1 0.010 | caught 4 ways |
| unknown input name `hour_sin` | caught before running | caught before running |
| reverse `classes` | caught: top-1 0.000 | caught 2 ways |
| delete `vocab` | passes, correctly: this model has no index inputs | passes |

With the plain MLP that does use embeddings, deleting `vocab` is caught (top-1 falls to 0.089, and the vocab checks fail). Note that the ONNX file was never touched: every one of these models would load and run in the app without an error, and give confident nonsense. That is why the app side needs the same kind of test.

An earlier version of the checker had no baseline check and no comparison with the training metadata, and it passed the reversed class list with exit code 0. Write the checker, then try to fool it.

**What happened when we ran it.** Two models were exported and checked in this container, with PyTorch 2.15, onnx 1.23.2 and onnxruntime 1.29.0:

| model (lesson 06) | F | ONNX size | ops in the graph | onnxruntime val top-1 / top-3 | max logit diff vs PyTorch | max prob diff | same top-1 | checker |
|---|---|---|---|---|---|---|---|---|
| airport-aware net, no embeddings (`--arch geo --no-emb`) | 13 | 118 KB | Add, Clip, Concat, Constant, Cos, Div, Gather, Gemm, Log, MatMul, Mul, Pow, ReduceSum, Relu, Sin, Slice, Sqrt, Squeeze, Sub, Unsqueeze | 0.728 / 0.882 | 5.7e-04 | 6.2e-05 | 100 % of rows | passed |
| airport-aware net with embeddings (`--arch geo`) | 15 | 155 KB | as above + Cast, Round | 0.710 / 0.867 | 7.7e-04 | 1.7e-04 | 99.9955 % (1 row of 48,915) | passed |
| plain MLP with embeddings (`--arch mlp`) | 15 | 728 KB | Cast, Clip, Concat, Constant, Gather, Gemm, Relu, Round, Slice | 0.377 / 0.554 | 2.3e-05 | 9.2e-07 | 100 % of rows | passed |

The onnxruntime top-1/top-3 equal the PyTorch numbers from lessons 06 and 08, which shows that `dest.json` (order, mean, std, vocab) is right. One row out of 48,915 changed its top answer for the second model: two airports with almost equal scores, where the last digit decides. That is why the check allows 0.1 %.

Why "probabilities match" rather than "logits are identical": the browser builds `x` in 64-bit JavaScript numbers and then stores it as float32, while the training code computes it in float32 from the start. The last digits differ. For a plane flying right over an airport, the direction to that airport is very sensitive to the last digit. The first version of the airport-aware network had logit differences up to 0.02 there (top-1 still agreed on every row). Lesson 06 adds $10^{-6}$ under the square root, which fades the angle features within about 3 nmi of an airport and makes this harmless. The general lesson: **test the exported model with inputs built the way production builds them**, not only with your training arrays.

## 5. Into the app

1. Copy `out/dest.onnx` and `out/dest.json` into `site/model/` in the repo (the folder may not exist yet; create it).
2. Open the app and turn on the **Model (beta)** setting. The app loads the two files with ONNX Runtime Web and runs the model on the plane you follow.
3. If it refuses the model, open the browser's developer console: the app says why (for example, an unknown input name).
4. Sanity check: follow a plane that is about 10 minutes from landing at a big airport. The top answer should usually be that airport (lesson 08: 92 % top-1 on val rows 2–10 minutes before landing for the airport-aware network).

The model runtime in the app is being built on the branch `feat/model-runtime` (from the same contract), so check that branch's notes for the current state before you test.

Speed: one `onnxruntime` call in Python with one thread took a median of 0.11 ms for 1 plane and 5.4 ms for 50 planes (airport-aware net, `latency.py`, on the shared container CPU). ONNX Runtime Web in a phone browser is a different engine, so measure there before you score every plane on the map.

File size: the airport-aware network is 118 KB as ONNX (155 KB with embeddings), the plain MLP with embeddings 728 KB. All are small for a web page.

## 6. Choosing what to ship

- Ship the model that is best on **val** (lesson 08). Then run lesson 08's `evaluate.py --split test --final` **once** and write the number down. Do not go back and tune after that.
- If you calibrated with a temperature in lesson 08, bake it in before export (exercise 5). Done on the airport-aware net with $T = 0.772$: top-1 stayed 0.728, ECE on val went to 0.031, and fitting $T$ again on the folded model gave 1.00.
- `classes` must be real IATA codes. If you train with an extra "other" class, drop that output column at export (with logits that simply renormalises the softmax over the remaining airports).
- When you retrain, export, check, and copy **both** files together. A `dest.json` from one training run with a `dest.onnx` from another gives confident nonsense (wrong mean/std, or wrong class order), and only the checker would notice.
