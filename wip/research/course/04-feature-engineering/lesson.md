# Lesson 04 - Feature engineering: give the model some flight physics

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Time:** 2 evenings. **Goal:** turn what a pilot knows (where the airports are, how a descent works, how far a type can fly, where an airline is based) into numbers a model can use.

Numbers come from `solutions/lesson04_features.py` (10-20 minutes; it fits 6 tree models). Helpers: `common/fdata.py` (geometry) and `common/pairs.py` (descent and pair features).

Two parts:
- **Part A** adds new **row** features to the lesson-03 tree model. Same setup as lesson 03: train thinned to every 4th row per plane (about 68,000 rows), target = top 100 train destinations + OTHER, scored on all val rows.
- **Part B** builds **pair** features, one line per (row, candidate airport), and checks how well each one finds the right airport alone. Lesson 05 trains on them.

---

## 1. Distance and bearing to an airport

You wrote these in lesson 02. Haversine distance, with $R = 6371$ km:

$$d = 2R\arcsin\sqrt{\sin^2\frac{\Delta\varphi}{2} + \cos\varphi_1\cos\varphi_2\sin^2\frac{\Delta\lambda}{2}}$$

and the angle between the plane's heading $h$ and the bearing $\theta$ to the airport, $\delta = ((\theta - h + 180) \bmod 360) - 180$. From these two you get:

- **along-track distance** $d\cos\delta$: how far ahead the airport is (negative = behind),
- **cross-track distance** $|d\sin\delta|$: how far to the side.

(Flat-earth approximations, good enough over a few hundred km.)

## 2. Descent geometry

Airliners descend on a fairly fixed profile. Two rules of thumb a pilot uses:

**The 3 degree glide path.** On final approach the plane descends about 3 deg. Per nautical mile (6,076 ft) that is

$$\tan 3^\circ \times 6076 \approx 318 \text{ ft per nm}$$

so from altitude $h$ (ft) the plane needs about $h/318$ nm of ground to reach the runway. The **glide ratio** of a candidate airport at distance $d$ (nm) is

$$g = \frac{h}{318\, d}$$

$g \approx 1$: the plane is on a normal descent towards it. $g \gg 1$: too high to land there soon. $g \ll 1$: far below the path, so it is not descending towards it (or it is still in cruise).

**Where does the descent end?** If the plane keeps its heading $\psi$, ground speed $v$ (kt) and vertical rate $\dot h < 0$ (ft/min), it reaches the ground after

$$t = \frac{h}{-\dot h} \text{ minutes}, \qquad \text{at a distance } s = v \cdot \frac{t}{60} \text{ nm}$$

along the heading. That point is the **projected touchdown point**. We only compute it when $\dot h < -300$ ft/min (clearly descending). It is a rough guess: real descents are not straight lines at a constant rate. But it is a guess that moves towards the right airport as the plane gets closer. (`pairs.projected_touchdown`.)

## 3. Aircraft range

`aircraft.csv` gives `range_km` (OpenAP's typical cruise range) and, for some types, `range_published_km` (manufacturer's maximum). They mean different things (see DATA.md), so we use `range_km` and fall back to `range_published_km` only when the first is empty. For a candidate at distance $d$, the feature is $d / \text{range}$. A regional jet with a 2,000 km range is unlikely to be heading to an airport 3,000 km away. The range is unknown for some types; trees handle the empty cells.

## 4. Airline hubs

`airlines.csv` lists each airline's three most frequent airports from published route lookups (`hub1..hub3`) and the share of its routes that touch each (`hub*_share`). They never use our observed landings. Row features: distance and angle to `hub1`, `hub1_share`, `n_routes`. Pair feature: `hub_share` of the candidate (0 if it is not a hub).

Watch out (DATA.md): with a small `n_routes`, a "hub" may just be one flight's destination.

## 5. Part A: row features for the 100-class tree model

| features added to the lesson-03 numbers | columns | top-1 | top-3 |
|---|---|---|---|
| none (lesson 03 numbers only) | 11 | 59.4% | 70.5% |
| + descent geometry (touchdown point, glide distance, minutes to ground) | 16 | 59.8% | 70.5% |
| + hubs and range | 17 | 58.9% | 70.5% |
| + the lesson-02 rule's first guess (as a category) and distance/angle to it | 14 | 62.3% | 71.5% |
| + distance and angle to each of the 30 biggest train destinations | 71 | 62.5% | 72.3% |
| **all of the above** | 85 | **64.5%** | **73.3%** |

What happened:

- **Descent and hub features alone barely move a 100-class model.** "The touchdown point is at 49.1 N, 2.6 E" only helps if the model has learned *which output* sits there. It must learn the location of every airport from examples.
- **Telling the model about airports directly helps most**: the rule's guess (+2.9 points) and the distances/angles to the 30 biggest airports (+3.1). These features say "this airport, in this direction, this far".
- **Together**, +5.1 points top-1. Better, but still far from what the physics should allow, because all of this is squeezed through 101 fixed outputs.

By minutes to landing (analysis only), the "all" model vs the lesson-03 numbers-only model:

| minutes to landing | lesson 03 | lesson 04, all |
|---|---|---|
| 0-10 | 74.7% | 72.2% |
| 10-20 | 72.0% | 71.6% |
| 20-30 | 61.6% | 65.9% |
| 30-45 | 46.1% | 57.1% |
| 45-60 | 34.2% | 50.8% |
| 60-90 | 30.4% | 46.9% |

The new features help a lot far from landing (+11 to +17 points beyond 30 minutes) and not at all close in (the last 10 minutes even drop 2.5 points).

Note on leakage: the rule guess uses label counts from train. For train rows it uses **out-of-fold** counts (planes in the other 4 of 5 folds), so a plane's own landing cannot vote for itself. Lesson 05 explains why.

## 6. Part B: pair features

Now turn it around: for each row take 30 **candidate** airports (lesson 05 explains how they are picked; for val, the true destination is among them in 94.8% of rows) and describe each (row, candidate) pair with 27 numbers (`pairs.PAIR_FEATURES`): distance, angle off the nose, along/cross-track, glide ratio, minutes to reach vs minutes to descend, touchdown error, airport size and runway, distance/range, hub share, label counts, plus row facts (altitude, vertical rate, speed).

How useful is each feature **alone**? Rank the 30 candidates of each val row by one feature (lowest or highest first, whichever works better) and count how often the top pick is right. Only rows where the label is a candidate; ties broken at random. Random picking would give about 3.3% (1 in 30).

| feature | best order | top-1 alone | mean, true airport | mean, other candidates |
|---|---|---|---|---|
| `rank_in_row` (the generator's own order) | low | 48.1% | 2.9 | 14.9 |
| `touchdown_err_km` | low | 31.0% | 84 km | 593 km |
| `log_airline_pop` | high | 29.2% | 1.40 | 0.40 |
| `hub_share` | high | 28.0% | 0.21 | 0.01 |
| `off_abs` (deg off the nose) | low | 25.1% | 23 | 89 |
| `dist_km` | low | 20.5% | 213 km | 566 km |
| `glide_ratio` | high | 20.5% | 0.91 | 0.56 |
| `dist_over_range` | low | 18.6% | 0.039 | 0.103 |
| `descend_minus_reach` | high | 18.4% | +4.8 min | -40.3 min |
| `cross_km` | low | 18.3% | 46 km | 337 km |
| `log_pop` | high | 8.2% | 3.17 | 2.43 |
| `runway_ft` | high | 5.9% | 11,490 | 10,401 |
| `min_to_descend` | low | 3.4% | 14.4 | 14.4 |
| `along_km` | high | 2.1% | 199 km | -14 km |

(Full table: `out/04_single_feature.csv`.) Things to notice:

- **The touchdown point is the best single physics feature** (31.0%), even though it exists only for descending rows; for level rows it is empty and the pick is random.
- **The true airport has a glide ratio near 1** (mean 0.91): planes really do fly close to the 3 deg profile.
- **A feature can be very different on average and still rank badly.** `along_km` is +199 km for the true airport and about -14 km for others, yet "pick the largest" is right only 2.1% of the time: it picks the farthest airport ahead. The right answer is "ahead, but not too far". A tree can learn such a hump; a ranking by one number cannot.
- **`min_to_descend` is the same for every candidate of a row**, so on its own it ranks nothing (3.4%, chance level). Row facts only help in combination with pair facts.
- **Label counts beat physics alone** (`log_airline_pop` 29.2%), and the generator's order, which mixes distance, angle and counts, beats every single feature (48.1%). Combining them well is the job of lesson 05.

## 7. Summary

- Physics features (touchdown point, glide ratio, range) are strong **per airport**, weak **per row**.
- A fixed 100-class output wastes them: best Part A model 64.5% top-1.
- Pair features plus a model that scores pairs (lesson 05) is the natural home for them.
