# Lesson 04 - Exercises

> The expected numbers in these exercises are (measured on an older, smaller version of the data; rerun to get current numbers).

Solutions: `solutions/lesson04_features.py` (10-20 minutes) and `common/pairs.py`. Score on val with the lesson-03 setup (thinned train, top 100 + OTHER).

**1. Along and cross track.** For every val row and its **true** destination, compute distance, angle off the heading, along-track and cross-track distance. Plot cross-track distance against minutes to landing (analysis only). At what point do planes stop pointing at their airport?
*Hint:* along $= d\cos\delta$, cross $= |d\sin\delta|$, with $\delta$ in radians.

**2. The 3 degree rule.** Check $\tan 3^\circ \times 6076 \approx 318$ ft/nm. For val rows with `vrate_fpm < -500`, compute the glide ratio $g = h / (318\,d)$ to the true destination ($d$ in nm). Plot a histogram of $g$. Where is the peak? (The pair table gives a mean of 0.91 for the true airport.)

**3. Projected touchdown point.** Write `projected_touchdown(df)`: time to the ground $t = h / (-\dot h)$ minutes, distance $s = v\,t/60$ nm, then the point at distance $s$ along the heading (`fdata.destination_point`). Only for $\dot h < -300$ ft/min. Plot, for one descending val flight, the touchdown points over time together with the true airport. Does the guess converge?
*Hint:* `destination_point` uses the "direct" spherical formula: $\varphi_2 = \arcsin(\sin\varphi_1\cos\frac{s}{R} + \cos\varphi_1\sin\frac{s}{R}\cos\psi)$, and $\lambda_2 = \lambda_1 + \operatorname{atan2}(\sin\psi\sin\frac{s}{R}\cos\varphi_1,\ \cos\frac{s}{R} - \sin\varphi_1\sin\varphi_2)$.

**4. Range.** Join `aircraft.csv` on `aircraft_type`. Use `range_km`, falling back to `range_published_km`. What share of val rows has a range? For the true destination, what is the largest $d/\text{range}$ you find? Is any above 1, and why could that be? (Think about what `range_km` means in DATA.md.)

**5. Hubs.** Join `airlines.csv` on `airline`. For each val row, is the true destination one of `hub1..hub3`? What share of rows? Split it by `n_routes < 5` vs `>= 5`.

**6. Part A ablation.** Add each feature group to the lesson-03 numbers-only tree model, one at a time and then all together: descent geometry; hubs and range; the lesson-02 rule's first guess (as a category) with distance and angle to it; distance and angle to each of the 30 biggest train destinations. Expected: all together about 64.5% top-1.
*Hint:* compute the rule guess for **train** rows with out-of-fold counts (`pairs.candidates(..., is_train=True)`), otherwise each training plane's own landing votes for its own label.

**7. Part B, one feature at a time.** Build the pair table for val (`pairs.candidates` with k = 30 and a 180 deg cone, then `pairs.pair_table`). For each pair feature, rank the candidates of each row by it (try low-first and high-first) and measure top-1. Shuffle the rows first so ties are broken at random.
*Hint:* `Q.loc[Q[f].groupby(Q.row).idxmin()]` gives the pair with the lowest value per row. Fill empty cells with $+\infty$ for low-first, $-\infty$ for high-first.

**8. Explain a failure.** `along_km` is very different for the true airport (+199 km) and the others (-14 km), but ranking by it gives 2.1%. Find a "hump" transform (for example $-|\text{along} - 200|$) that ranks better. What does this tell you about which model types can use it?

**25% harder track** (no solution files; compare your ideas against the numbers in lesson.md):
- **3b.** The touchdown point assumes a straight descent at a constant rate. Fit, on train rows, how far planes actually fly per 1,000 ft of altitude lost in the last 40 minutes, as a function of altitude. Use that instead of $\dot h$ to project, and compare the touchdown error to the true airport.
- **9.** Wind: `gs_kt` is ground speed. In a 100 kt headwind a plane covers less ground per minute. Without wind data, can you estimate the wind from `gs_kt` vs the typical cruise speed of the type (`cruise_mach` in `aircraft.csv`)? Is it worth a feature?
- **10.** Runway fit: compare the candidate's `longest_hard_runway_ft` (in `airports.csv`) with what the type needs (`wrap_landing_brake_dist_m` exists only for 17 types). Design a feature that works when the value is missing.
