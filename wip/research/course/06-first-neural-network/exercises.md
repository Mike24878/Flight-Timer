# Lesson 06 – Exercises

Work in `06-first-neural-network/`. Solutions are in `solutions/`. Try each exercise before you open them. Always score on **val**, never on test.

1. **Angles.** Load `train` with `common.load("train")`. Compute the plain difference `abs(track_now - track_avg5)` and the circular difference. How many rows have a plain difference above 180°? What would a network wrongly "think" about those rows?
   *Hint:* circular difference $= \big((a - b + 180) \bmod 360\big) - 180$. Then compare with the distance between the $(\sin, \cos)$ points.

2. **Build the input matrix.** Call `raw_matrix()` and `fit_norm()` on train. Check that after `normalise()` every non-index column of train has mean about 0 and std about 1, and that there are no NaN values left. Which columns were NaN before? Why must `mean` and `std` come from train only?
   *Hint:* `np.isnan(X).mean(0)` before; `Z.mean(0)`, `Z.std(0)` after.

3. **Numbers only.** Run `python3 train_mlp.py --no-emb --weights 0`. Write down val top-1, top-3, best epoch. Run it again with `--seed 1` and `--seed 2`. How far apart are the three top-1 values? That spread is the smallest difference you can trust from one run.

4. **Add embeddings.** Run `python3 train_mlp.py --weights 0` (embeddings on). Plot `out/mlp_history.json` (train loss and val loss per epoch) for this run and for exercise 3. Where does val loss bottom out in each? Explain in two sentences what the embeddings let the network do.
   *Hint:* look at how fast train loss drops in epoch 2.

5. **Class weights.** Compare `--weights 0`, `--weights 0.5` and `--weights 1` (numbers only). Look at `val_top1`, `macro_recall` (average recall per destination) and `distinct_predicted` in the metrics file. Which one would you ship for a timer that shows one airport?

6. **Fight overfitting (open).** With embeddings on, try `--dropout 0.5 --wd 1e-2`, `--hidden 64`, `--min-planes 20`. Can any of them make embeddings help? Keep a table, with at least 2 seeds per line.

7. **The airport-aware network.** Run `python3 train_mlp.py --arch geo --no-emb --frac 0.35`. Compare with exercise 3. Then read `GeoDestNet.pair_features` and check the geometry by hand: for a row near Frankfurt heading west, which airports get $\cos\alpha_c > 0.9$ (almost straight ahead)? Use `model.pair_features(x)` on that one row (`ex7_geometry.py` does it).
   *Hint:* columns 2 and 3 of the pair features are $\cos\alpha_c$ and $\sin\alpha_c$ for `track_now`.

8. **Is `frac` safe?** Train the geo network with `--frac 1.0` and with `--frac 0.35` (same seed). Compare time per epoch and the final val top-1.

9. **Stretch: a feature the contract does not have.** Add the hour of day (sin/cos of `time_utc`) to the plain MLP. Does val improve? Then explain why you could not ship it yet (lesson 09) and why it is risky with recordings that cover only a few hours of the day (DATA.md, "Known noise and limits").
