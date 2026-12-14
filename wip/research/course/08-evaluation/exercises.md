# Lesson 08 – Exercises

> The expected numbers in these exercises are (measured on an older, smaller version of the data; rerun to get current numbers).

Solutions are in `solutions/`. Use **val** for everything except the very last exercise.

1. **Top-k by hand.** Given a probability matrix `P` (rows × classes) and true indices `y` (−1 = airport not in train), write `topk_acc(P, y, k)` without looking at `common.py`. Test it on a 3 × 4 example you can check on paper.

2. **Bootstrap over planes.** Compute the 95 % interval of val top-1 for your best model twice: (a) resampling rows, (b) resampling planes. Why is (b) wider? Which one would you put in a report?
   *Hint:* for (b), sum hits and rows per plane first, then resample planes.

3. **Minutes to landing.** Reproduce the bucket table for the plain MLP and the airport-aware network. Plot top-1 against bucket for both on one chart. In which bucket is the gap biggest, and why does that fit what you know about the two models?

4. **Origin known.** Rows with a known `origin` score lower than rows without. Is `origin` hurting, or are those rows simply harder? First compare the minutes-to-landing distribution of both groups. If that is the same, compare where they go (how many train rows their destination has) and how high they fly.
   *Hint:* `df.groupby(df.origin.notna()).t_to_land_min.describe()`; `origin` is known only when the take-off happened inside a short recording.

5. **Calibration.** Run `evaluate.py` on both models and open the reliability diagrams. Is the model over-confident (points below the diagonal) or under-confident? Does temperature scaling help on the held-out half? Report ECE before and after.

6. **Near misses.** From the report, take the 3 most common nearby confusions. For each pair, look up both airports in `airports_in_labels.csv` and write one sentence on why they are hard to tell apart (distance, shared approach path, noisy labels from DATA.md).

7. **Leakage A and B.** Run `python3 leakage.py --only rows` and `--only future`. Explain each result in two sentences.

8. **Leakage C.** Run `python3 leakage.py --only time`. What does the comparison say about how well the model will do on a day it has never seen? Why do we compare with the same number of random planes instead of the full train set?

9. **The final test (do this once).** When you have picked your model, run `python3 evaluate.py --model <your model> --split test --final`. Write the numbers into your notes next to val. If test is much better or much worse than val, write down a reason; do not tune again.
