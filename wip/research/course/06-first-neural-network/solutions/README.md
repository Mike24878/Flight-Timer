# Lesson 06 solutions

Run from this folder. Needs `torch`, `pandas`, `numpy` (and `matplotlib` for exercise 4).

| exercise | file / command | run here? |
|---|---|---|
| 1 | `python3 ex1_angles.py` | yes |
| 2 | `python3 ex2_inputs.py` | yes |
| 3 | `python3 train_mlp.py --no-emb --weights 0 --seed 0` (then 1, 2) | yes, 3 seeds |
| 4 | `python3 train_mlp.py --weights 0 --name emb`, then `python3 ex4_plot_history.py out/mlp_history.json out/emb_history.json` | yes |
| 5 | `train_mlp.py --no-emb --weights 0 / 0.5 / 1` | 0 and 0.5 with 3 seeds; 1 only with embeddings |
| 6 | `train_mlp.py --dropout 0.5 --wd 1e-2`, `--hidden 128`, `--emb-air 4 --emb-type 4 --min-planes 20` | partly (single or 3 seeds, see lesson) |
| 7 | `python3 train_mlp.py --arch geo --no-emb --frac 0.35`, then `python3 ex7_geometry.py` | yes |
| 8 | `train_mlp.py --arch geo --frac 1.0` vs `--frac 0.35` | no (open) |
| 9 | `python3 ex9_hour.py` | yes |

`common.py` is shared by lessons 06–09. All runs were CPU-only, 2 threads, on a shared machine; numbers are in `../lesson.md`.
