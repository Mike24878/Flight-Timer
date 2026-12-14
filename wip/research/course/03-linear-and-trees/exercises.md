# Lesson 03 - Exercises

> The expected numbers in these exercises are (measured on an older, smaller version of the data; rerun to get current numbers).

Solutions: `solutions/lesson03_models.py` (5-15 minutes; `--full` adds the all-rows run). Score on val.
Use the same setup as the solution so your numbers compare: train thinned to every 4th row per plane, target = top 100 train destinations + `OTHER`, and `OTHER` skipped when ranking guesses.

**1. Setup.** Thin train: `train[train.groupby("hex").cumcount() % 4 == 0]`. Build the target with `label.where(label.isin(top100), "OTHER")`. What share of val rows has a label in the train top 100? That is the best top-1 any of these models can get. (Expected: 78.7%.)

**2. Angles.** Build two feature tables from `lat, lon, alt_ft, gs_kt, vrate_fpm, turn_rate, has_origin` plus the two headings (`track_now` and `track_avg5` falling back to `track_now`): one with the headings in degrees, one with $\sin$ and $\cos$ of each. Train `LogisticRegression(max_iter=300)` on standardised features. Compare top-1 and top-3.
*Hint:* `np.sin(np.radians(deg))`. Clip `gs_kt` to 0-700, `vrate_fpm` to $\pm 6000$, `turn_rate` to $\pm 30$. Use `StandardScaler` fitted on train only.

**3. Categories for a linear model.** One-hot encode `airline`, `aircraft_type`, `origin` (keep the 150 / 80 / 150 most common values, put the rest in `OTHER`, empty cells in `NONE`). Make sure val gets exactly the same columns as train.
*Hint:* `pd.get_dummies(X, columns=[...])`, then `X_val.reindex(columns=X_train.columns, fill_value=0)`.

**4. Class weights.** Retrain exercise 3 with `class_weight="balanced"`. Compare top-1 and **balanced accuracy** (the mean of per-class recall: `sklearn.metrics.balanced_accuracy_score`). What does the app care about more?

**5. Trees.** Train `HistGradientBoostingClassifier(max_iter=200, learning_rate=0.1, l2_regularization=1.0, min_samples_leaf=40, early_stopping=False)` on the numbers only (sin/cos angles). Then add `airline`, `aircraft_type`, `origin` as pandas `category` columns with `categorical_features="from_dtype"`. Then try airline + type only, and airline only.
*Hint:* a category column may have at most 255 different values (one histogram bin each). Make val's categories identical to train's: `pd.Categorical(val_col, categories=train_col.cat.categories)`.

**6. When boosting blows up.** Train the numbers-only tree model with `l2_regularization=0.0, min_samples_leaf=20`. Compare with exercise 5. If a model of yours ever scores near 0%, suspect this before anything else.
*Hint:* each boosting step adds a leaf value of roughly $-\frac{\sum g}{\sum h + \lambda}$ (gradient sum over hessian sum plus the L2 term). With 100 classes, many leaves hold few rows of a class, $\sum h$ is tiny, and without $\lambda$ the step can be huge.

**7. More data.** Fit the best tree model on **all** 271,095 train rows (not thinned). Does 4x more data (mostly near-copies) help?

**8. Slice it.** For the best tree model: top-1 by minutes to landing (bins 0-10, 10-20, 20-30, 30-45, 45-60, 60-90), and for rows with vs without `origin`.

**25% harder track** (no solution files; compare your ideas against the numbers in lesson.md):
- **5b.** Replace native categories by **target encoding**: for each airline, the share of its train planes that landed at each of the 30 biggest destinations (30 numbers per airline). Compute it out-of-fold with `GroupKFold` by `hex` for train rows. Does it beat native categories? (Lesson 05 uses the same out-of-fold idea.)
- **6b.** Use `early_stopping=True` with a `validation_fraction`. Why is that split *not* by plane, and why does that make early stopping stop too late? Write your own early stopping on a by-plane hold-out instead.
- **9.** Permutation importance (`sklearn.inspection.permutation_importance`) on a 3,000-row val sample: which features does the tree model rely on?
