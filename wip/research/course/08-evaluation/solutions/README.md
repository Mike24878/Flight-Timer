# Lesson 08 solutions

Run from this folder. Imports `../../06-first-neural-network/solutions/common.py`. Default model: `../../06-first-neural-network/solutions/out/geo.pt`.

| exercise | file / command | run here? |
|---|---|---|
| 1 | `python3 ex1_topk.py` | yes |
| 2 | `python3 ex2_bootstrap.py <model.pt>` | yes, both models |
| 3 | `python3 evaluate.py --model <each>`, then `python3 ex3_bucket_plot.py out/eval_mlp_val.json out/eval_geo_val.json` | yes |
| 4 | `python3 ex4_origin.py` | yes |
| 5 | `evaluate.py` (reliability diagram in `out/`) | yes |
| 6 | read `nearby_confusions_top10` in the report | – |
| 7, 8 | `python3 leakage.py` (or `--only rows / future / time`) | yes, all three together |
| 9 | `python3 evaluate.py --split test --final` | **no**: the test set was not touched while writing the course |
