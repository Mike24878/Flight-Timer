# Lesson 01 - Exercises

> The expected numbers in these exercises are (measured on an older, smaller version of the data; rerun to get current numbers).

Work in a Jupyter/Colab notebook. Solutions: `solutions/lesson01_explore.py` (run it with `python lesson01_explore.py`; plots go to `solutions/out/`).

**1. Load the data.** Write a function `load_split(name)` that reads `train`, `val` or `test` and returns a DataFrame. Print rows, planes (`hex.nunique()`) and destinations (`label.nunique()`) for each split. You should get 271,095 / 6,131 / 508 for train.
*Hint:* `pd.read_csv(path, dtype={"flight_no": str, "hex": str}, keep_default_na=False, na_values=[""])`. Without `keep_default_na=False`, read `airports.csv` and count how many `iso_country` values are missing. Which country is it?

**2. Empty cells.** Print the share of empty cells per column. Why are `track_avg5` and `turn_rate` empty in exactly the same rows?
*Hint:* `df.isna().mean()`. Look at the first row of any plane: `df.groupby("hex").head(1)`.

**3. Odd values.** Print `describe()` for `alt_ft`, `gs_kt`, `vrate_fpm`, `turn_rate`. Find the rows with `abs(vrate_fpm) > 10000`. How many are there, and are they from a few planes or many? Decide a clipping range for later lessons and write it down. (Expected: 17 rows, all from one plane.)
*Hint:* `df.loc[df.vrate_fpm.abs() > 10000, "hex"].nunique()`; `np.clip(x, lo, hi)`.

**4. Class balance.** Count rows per destination in train. Print the top 10. Compute what share of rows the top 1, 10, 20, 50, 100 destinations cover. Count destinations with only one plane.
*Hint:* `counts = train.label.value_counts()`; `counts.cumsum() / counts.sum()`; for planes: `train.groupby("label").hex.nunique()`.

**5. Long-tail plot.** Plot rows per destination against rank with a log y axis.
*Hint:* `ax.plot(range(1, len(counts)+1), counts.values); ax.set_yscale("log")`.

**6. Map.** Scatter all train rows in light grey (`s=0.2`), then the rows of the 5 biggest destinations in colour, then the airports themselves as black stars (lat/lon from `airports_in_labels.csv`).
*Hint:* plot `lon` on x and `lat` on y. Use `markerscale=8` in `legend()` so the dots are visible.

**7. One flight.** Pick one plane with many rows. Plot its track on the map and, in a second plot, `alt_ft` against `time_utc`. Mark where `vrate_fpm` first goes below -500.
*Hint:* `one = train[train.hex == train.hex.value_counts().index[0]]`.

**8. The leak.** Compute the great-circle distance from every train row to its true destination (you need `haversine_km`; write it from the formula in the hint). Compute its correlation with `t_to_land_min`. Explain in two sentences why a model must never see `t_to_land_min`.
*Hint:*
$d = 2R \arcsin\sqrt{\sin^2\frac{\Delta\varphi}{2} + \cos\varphi_1 \cos\varphi_2 \sin^2\frac{\Delta\lambda}{2}}$, with $R = 6371$ km and all angles in radians ($\varphi$ = latitude, $\lambda$ = longitude). You should get about 0.96.

**9. Why split by plane.** Train `KNeighborsClassifier(n_neighbors=1)` on standardised `lat, lon, alt_ft, gs_kt, track_now`:
  (a) on a random 80/20 split of the train **rows**, and
  (b) on train, scored on val.
Compare the two accuracies. Then add `t_to_land_min` as a sixth feature in (b). Which number would you believe?
*Hint:* standardise with the train mean and std: `(X - mu) / sd`. Expected: about 80% for (a), 46% for (b), 50% with the leak.

**10. (Harder) Origin.** `origin` is filled in 27% of rows. For rows that have it, how often is `origin == label` (a plane returning home)? What share of planes have an origin at all? Is having an origin more common for rows close to landing or far from it? Use `t_to_land_min` only for this analysis.
*Hint:* `pd.cut(train.t_to_land_min, [0, 15, 30, 60, 120])` then `groupby`. Expected: origin known in 27.3% of rows and 21.8% of planes; origin equals label in 0.8% of those rows.

**25% harder track** (no solution files; compare your ideas against the numbers in lesson.md):
- **10b.** Instead of the 1-NN test in exercise 9, use `GroupKFold(n_splits=5)` from scikit-learn with `groups=train.hex` and compare to a plain `KFold(shuffle=True)`. Do it on a random sample of 30,000 train rows to keep it fast. Expected: about 69% with `KFold`, 37% with `GroupKFold`. Always group by plane when you cross-validate on this data (lesson 05's out-of-fold counts use the same idea).
- **6b.** Draw the map with `cartopy` or `geopandas` coastlines instead of a bare scatter (both free; install them only if you want).
