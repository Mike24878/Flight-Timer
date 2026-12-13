# Lesson 07 – Exercises

Solutions are in `solutions/`. Score on **val** only.

1. **Segments.** Load train with `common.load("train")`. How many planes (`hex`) have more than one `label`? More than one `callsign`? Build segments with `segment_ids()` and count them. Then count segments that still contain more than one label. (It should be zero or close to it. If not, look at a few of them.)
   *Hint:* `df.groupby(seg).label.nunique()`.

2. **Spot the leak.** Each snippet below builds a "previous altitude" feature. Which ones leak, and how?
   - (a) `df.sort_values("t").groupby("hex").alt_ft.shift(1)`
   - (b) `df.sort_values(["hex","t"]).alt_ft.shift(1)`
   - (c) `df.groupby(["hex","label"]).alt_ft.shift(1)`
   - (d) `df.groupby("hex").alt_ft.transform(lambda s: s.rolling(3, center=True).mean())`
   - (e) `df.groupby("hex").alt_ft.bfill()`
   *Hint:* think about plane boundaries, the label, and the direction of time.

3. **Build and check.** Run `build_sequences()` for val with `n_steps=8`, then `check_no_leakage()`. Now break it on purpose: build the sequence with `src = np.arange(n) + lag` (the future) and confirm the check fails.

4. **Baseline first.** Run `python3 train_seq.py --seq none` and `python3 train_seq.py --seq gru`. Is the difference bigger than the seed spread you measured in lesson 06 exercise 3? Look at the score split by how many fixes came before the row (`top1_fixes_before_*`): where would a sequence model help most, and does it?

5. **LSTM.** Replace `nn.GRU` with `nn.LSTM` in `SeqEncoder` (the LSTM returns `(output, (h, c))`). Does anything change?

6. **Longer memory.** Try `--steps 4`, `--steps 16`. Plot val top-1 against N.

7. **Plain base (stretch).** Run `--base mlp --seq none` and `--base mlp --seq gru`. Does the GRU help more on top of the weak plain MLP than on top of the airport-aware net? Why could that be?

8. **Design the contract change (writing).** In half a page, write what contract v2 would need so the app can feed a sequence model: input names, shape, what happens when a plane was first seen 2 minutes ago, and what the app must store per plane. Keep it as a proposal; the app owner decides.
