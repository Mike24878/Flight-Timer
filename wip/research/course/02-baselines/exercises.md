# Lesson 02 - Exercises

> The expected numbers in these exercises are (measured on an older, smaller version of the data; rerun to get current numbers).

Solutions: `solutions/lesson02_baselines.py` (about 1-1.5 minutes). Score everything on **val**. Do not open test.

**1. Scoring function.** Write `topk_accuracy(y_true, ranked, k)` where `ranked` is a 2-D array of guesses (rows x k), best first. Test it on a toy example by hand: `y = ["A","B"]`, `ranked = [["A","C","D"],["C","D","B"]]` gives top-1 = 0.5, top-3 = 1.0.
*Hint:* `(ranked[:, :k] == y[:, None]).any(axis=1).mean()`.

**2. Most common destination.** Predict the 3 most common train labels for every val row. Expected: 4.4% top-1, 13.7% top-3.

**3. Airline favourite.** For each airline, rank destinations by the number of train **planes** (not rows) that landed there. Fill missing guesses with the global top 3. Expected: 25.8% / 37.6%. Then do it again counting rows instead of planes (expected: 27.8% / 39.2%). Why does counting rows score higher here, when planes sound like the fairer count?
*Hint:* `train.drop_duplicates("hex")` keeps one row per plane (each plane has one label).

**4. Geometry helpers.** Write `haversine_km` and `bearing_deg` that work on numpy arrays. Check with the coordinates in `airports.csv`: from FRA (50.0267, 8.5584) to CDG (49.0090, 2.5541) the distance is 447.8 km and the bearing is 257.7 degrees (west-south-west). Compare with `fdata.py` afterwards.
*Hint:* convert to radians first; `np.arctan2(x, y)` with x = east part, y = north part gives the bearing from north.

**5. Nearest airport ahead.** For each val row, compute distance and bearing to all candidate airports at once (broadcasting: rows as a column vector `[:, None]`, airports as a row vector `[None, :]`). Keep airports within +-20 deg of the heading; rank by distance. Rows with fewer than 3 airports in the cone: fill with the nearest airports in any direction.
Run it with three candidate lists: the 555 in `airports_in_labels.csv`, the 508 that are train destinations, and all 3,245 in `airports.csv`. Explain why the 555-list is slightly unfair.
*Hint:* add a huge number (1e6) to the distance of airports outside the cone instead of removing them; then one `argsort` does everything. Work in chunks of ~4,000 rows.

**6. Tune the cone and the size weight.** Sweep the half-angle (5, 10, 20, 30, 45, 90 deg). Then rank by $d / (n+1)^a$ with $n$ = train planes per airport, for $a \in \{0.25, 0.5, 1\}$. Expected best: about 42% top-1 with $a = 0.5$.
Why is it fine to compute $n$ from train but not from train + val?

**7. Per-plane accuracy.** Compute top-1 per plane (mean of its rows) and then the mean over planes. Compare with the per-row number.
*Hint:* `pd.DataFrame({"hex": val.hex, "ok": correct}).groupby("hex").ok.mean().mean()`.

**8. (Harder) Geometry + airline.** Multiply the weight in exercise 6 by $(m+1)^b$, where $m$ = number of train planes of *this row's airline* that landed at the airport. Try $b = 0.5$ and $1$. Expected: 46.6% and 47.8% top-1. Then, with $b = 0.5$, widen the cone to 45, 60, 90 and 180 deg. Expected: about 53-54% top-1 and 74% top-3 at 45-60 deg. Why does a wider cone help now, when it hurt in exercise 6?

**9. Slice by time.** Using `t_to_land_min` (analysis only), print top-1 for bins 0-10, 10-20, 20-30, 30-45, 45-60, 60-90 minutes for your rules. Why does the nearest-ahead rule fail in the last 10 minutes? Plot the last 15 minutes of three val flights on a map with their destination to see it.

**25% harder track** (no solution files; compare your ideas against the numbers in lesson.md):
- **5b.** Replace the hard cone by a soft penalty: $\text{score}_j = d_j \cdot e^{|\delta_j|/\tau}$ and tune $\tau$. Does the soft version beat the hard cone?
- **9b.** Use the vertical rate: when `vrate_fpm < -1000`, the plane needs to land within roughly $h / 318$ nautical miles ($h$ in feet; a 3 degree glide path loses $\tan 3^\circ \times 6076 \approx 318$ ft per nautical mile). Prefer airports near that distance. Lesson 04 builds this properly; try a first version here.
- **10.** Build a "stacked" rule: use the airline favourite when the plane is above 30,000 ft and level, and the big-airport-ahead rule otherwise. Does it beat both?
