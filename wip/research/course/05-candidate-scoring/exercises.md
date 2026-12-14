# Lesson 05 - Exercises

> The expected numbers in these exercises are (measured on an older, smaller version of the data; rerun to get current numbers).

Solutions: `solutions/lesson05_candidates.py` (3-6 minutes; `--extra` adds exercises 2 and 7) and `common/pairs.py`. Score on val.

**1. Candidate recall.** Write `candidates(df, airports, k, half_angle)` that returns, per row, the indices of the k best airports by the lesson-02 rule (distance divided by the popularity weights, airports outside the cone pushed to the back). Measure the share of val rows whose label is among the first k, for k = 1, 3, 10, 20, 30, 50 and cones of 60, 90 and 180 deg. Expected at k = 30, 180 deg: 94.8%.
*Hint:* `np.argpartition(score, k, axis=1)[:, :k]` finds the k smallest without sorting everything; then sort just those k. Work in chunks of ~3,000 rows.

**2. How many candidates?** Rerun the tree model (exercise 4) with k = 10, 20 and 50. Plot val top-1 and recall against k. Where does more recall stop paying off?
*Hint:* everything downstream reshapes scores to (rows, k), so keep k in one variable.

**3. The softmax by hand.** Build an array `A` of shape (rows, k, features) and a 0/1 array `Y` of shape (rows, k) with the true candidate. Implement
$s = A\mathbf{w}$, $p = \text{softmax}(s)$ per row, loss $= -\text{mean}\,\log p_{\text{true}}$, gradient $= \frac{1}{N}\sum_{i,j} (p_{ij} - y_{ij})\,\mathbf{x}_{ij}$.
Train with plain gradient descent first (learning rate 0.1, 400 steps), then with Adam (the solution uses Adam only). Check: at $\mathbf{w} = 0$ the loss must be $\ln 30 \approx 3.401$. Why?
Expected with Adam: train loss about 1.0, val 70.7% top-1.
*Hint:* subtract the row maximum before `np.exp` (numerical safety). `np.einsum("ijf,ij->f", A, P - Y) / N` is the gradient.

**4. Trees as the scorer.** Train `HistGradientBoostingClassifier` on the pair table with target `is_dest` (drop train rows whose label is not a candidate first). Use `decision_function` as the score, reshape to (rows, 30), rank. Expected: about 79% top-1, 90% top-3.
Use `l2_regularization=1.0` and `min_samples_leaf=100`; remember lesson 03.

**5. Who wins where.** (a) Take the val rows whose label is not in the train top 100. What share does the candidate model get right? (b) Top-1 by minutes to landing (analysis only). (c) Mean top probability vs share of first guesses that are right: is the model over- or under-confident?

**6. Ablation.** Retrain the tree scorer four times, each time dropping one group of features: label counts (`log_pop`, `log_airline_pop`), descent geometry, airline hubs + aircraft range, and `rank_in_row`. Which group matters most? Can you explain a group that seems to matter little?
*Hint:* a group can look useless because another group carries the same information. `rank_in_row` already contains the counts (the generator used them).

**7. The candidate leak.** Build train candidates with all-train counts (`is_train=False`) instead of out-of-fold counts. Compare the train recall. Then retrain the tree scorer on those candidates and compare val top-1. Explain in two sentences why the leaky version cannot help on new planes.

**8. Top-3 from probabilities.** Turn the tree scores into probabilities with a softmax per row. Print 5 val rows: callsign, true label, and the top 3 candidates with their probabilities. Pick one row where the model is wrong and explain why from the features.

**25% harder track** (no solution files; compare your ideas against the numbers in lesson.md):
- **3b.** Add a few row-times-pair interactions to the linear model (for example `log_dist * alt_ft`, `off_abs * (vrate < -300)`) and see how close it gets to the trees.
- **4b.** Train the tree scorer with a ranking objective instead of binary classification. scikit-learn has none built in; LightGBM (`LGBMRanker`, free, `pip install lightgbm`) does. Group by row. Does listwise training beat binary?
- **9.** Two-stage: use the 30-candidate tree model only for rows where it is confident (top probability > 0.8) and check accuracy on those rows vs the rest. This is how the app could decide when to show one airport vs a list.
