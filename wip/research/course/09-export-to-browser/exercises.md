# Lesson 09 – Exercises

Solutions are in `solutions/`. You need a trained model from lesson 06 (`06-first-neural-network/solutions/out/geo.pt`).

1. **Read the contract.** For your model, list the input names it will ask for, in order. Which contract names does it *not* use, and why is it fine to leave them out?

2. **Export and check.** Run `export_onnx.py` and `check_contract.py ... --torch-model ...`. Write down the ONNX file size, the list of ops, the max probability difference and the exit code.

3. **Break `dest.json` on purpose.** Make copies of the out folder and in each copy change one thing: (a) swap `"lat"` and `"lon"` in `inputs`; (b) multiply every `std` by 2; (c) rename an input to `"hour_sin"`; (d) for a model with embeddings, delete `vocab`; (e) reverse the `classes` list. Run the checker on each. Which mistakes does a check catch directly, which only show up as a drop in accuracy, and which need `--torch-model` to be caught? What does this tell you about testing the app side?
   *Hint:* `solutions/break_json.py` does all five.

4. **Batch size.** Use `onnxruntime` to time one call with a batch of 1 row and with 50 rows (the app may score one plane, or all planes on the map). Repeat 200 times and take the median.
   *Hint:* `time.perf_counter()`; see `solutions/latency.py`.

5. **Ship a calibrated model.** Lesson 08 found a temperature $T$ for the airport-aware net. Since $\mathrm{softmax}(z/T)$ only needs the logits divided by $T$, you can bake $T$ into the model: divide the weights and bias of the last layer (and the per-airport bias $b_c$) by $T$. Do it, export, check, and confirm with `evaluate.py` that top-1 is unchanged and ECE matches lesson 08's "after" number.
   *Hint:* `solutions/fold_temperature.py`.

6. **Into the app (by hand).** Copy `dest.onnx` and `dest.json` into `site/model/`, serve the site locally, turn on **Model (beta)**, and follow a plane close to landing. If the app refuses the model, read the console message and fix `dest.json`. Note what you see; do not change the app's code for this course.

7. **Stretch: a smaller class list.** Train the airport-aware net only on rows whose destination has at least 50 train rows, and export it. How much smaller is `dest.json`? What happens in the app to a plane flying to an airport that is not in `classes`?
