# Lesson 02 - Baselines: simple rules every model must beat

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Time:** 2 evenings. **Goal:** build three hand-made predictors, score them with top-1 and top-3 accuracy on val, and learn where each one fails.

All numbers come from `solutions/lesson02_baselines.py` (runs in about a minute). Scores are on the full val split (48,915 rows, 1,383 planes).

---

## 1. Why baselines first

A neural network that gets 40% sounds fine until you learn that a 10-line rule gets 42%. A baseline tells you what "good" means for *this* data. Every later model is compared against the table at the end of this lesson.

## 2. Two scores: top-1 and top-3

A model gives a ranked list of guesses per row.

- **Top-1 accuracy** = share of rows where the first guess is the true destination.
- **Top-3 accuracy** = share of rows where the true destination is anywhere in the first 3 guesses.

$$\text{top-}k = \frac{1}{N}\sum_{i=1}^{N} \mathbb{1}\left[y_i \in \{\hat y_{i,1}, \dots, \hat y_{i,k}\}\right]$$

Top-3 matters for the app: it can show "probably FRA, maybe MUC or STR".

Both are counted per **row**. A plane we tracked for 80 minutes has more rows than one tracked for 10, so it counts more. Exercise 7 computes a per-plane version: average each plane's rows first, then average over planes. For baseline D below it is 42.8% per plane vs 42.0% per row, so here the two agree closely.

## 3. Baseline A: the most common destination

Always guess the 3 most common train destinations (CDG, FRA, AMS).

**Result: 4.4% top-1, 13.7% top-3.** This is the floor.

## 4. Baseline B: the airline's favourite destination

Count, per airline, how many train **planes** landed at each airport. Guess that airline's top 3. If the airline has fewer than 3, fill up with the global top 3.

**Result: 25.8% top-1, 37.6% top-3.** 3.9% of val rows have an airline never seen in train; they fall back to baseline A.

Counting **rows** instead of planes gives **27.8% / 39.2%**, a bit higher. Why? Our score is per row, and a destination whose flights we track for a long time gets many rows in val too. Counting rows matches the way we score. Counting planes is the cleaner answer to "where does this airline usually fly?". Neither is wrong; just know which question your number answers. The rest of the course counts planes for popularity features.

This works because many airlines are hub-based: most Lufthansa flights go to or from FRA or MUC, most FedEx flights to MEM. It knows nothing about where the plane *is*.

## 5. Baseline C: the nearest airport ahead

Idea: the plane is going somewhere in front of it. Take the airports whose direction from the plane is within $\pm\alpha$ of the plane's heading, and pick the nearest.

You need two formulas. Distance (haversine), with latitude $\varphi$, longitude $\lambda$ in radians and $R = 6371$ km:

$$d = 2R\arcsin\sqrt{\sin^2\frac{\varphi_2-\varphi_1}{2} + \cos\varphi_1\cos\varphi_2\sin^2\frac{\lambda_2-\lambda_1}{2}}$$

Initial bearing from the plane (1) to the airport (2), measured clockwise from north:

$$\theta = \operatorname{atan2}\left(\sin\Delta\lambda\cos\varphi_2,\ \cos\varphi_1\sin\varphi_2 - \sin\varphi_1\cos\varphi_2\cos\Delta\lambda\right)$$

Then the angle between heading $h$ and bearing $\theta$, wrapped to $-180..180$:

$$\delta = \left((\theta - h + 180) \bmod 360\right) - 180$$

Keep airports with $|\delta| \le \alpha$. For the heading use `track_avg5` (smoother) and fall back to `track_now` when it is empty. `fdata.heading(df)` does that.

Do it with numpy broadcasting: a (rows x airports) matrix of distances, in chunks of 4,000 rows so memory stays small. No Python loops over rows.

### Which airports are candidates?

This choice matters more than you would think:

| candidate list | top-1 | top-3 |
|---|---|---|
| the 555 airports in `airports_in_labels.csv` | 33.4% | 55.5% |
| only the 508 that are a destination in **train** | 34.3% | 55.2% |
| all 3,245 airports in `airports.csv` | 24.9% | 45.0% |

The 555-list is built from all splits, so it quietly includes airports that only appear as val/test destinations. That is a small leak: it tells the model "these are the airports that planes really landed at". The honest choices are the 508 train destinations or the full airport table. Use the train list when you want a fair number; it happens to score about the same here.

With all 3,245 airports the rule gets worse, because small airports right in front of the plane win.

### How wide is the cone?

With the 555 label airports:

| half-angle $\alpha$ | top-1 | top-3 |
|---|---|---|
| 5 deg | 22.0% | 36.2% |
| 10 deg | 28.4% | 45.8% |
| 20 deg | 33.4% | 55.5% |
| 30 deg | 34.3% | 58.3% |
| 45 deg | 33.0% | 57.1% |
| 90 deg | 29.3% | 51.5% |

Too narrow: the plane is turning or the airport is a bit off the nose. Too wide: airports to the side win. 20-30 degrees is the sweet spot. (We picked this on val; a choice tuned on val makes the val score a little optimistic. That is fine for a baseline, but remember it.)

## 6. Baseline D: big airports first

"Nearest" ignores that big airports get far more traffic. Divide the distance by a popularity weight:

$$\text{score}_j = \frac{d_j}{(n_j + 1)^{a}}$$

where $n_j$ = number of **train** planes that landed at airport $j$ (from train only, so val stays honest). Lowest score wins. Airports outside the $\pm 20$ deg cone go to the back of the list. Candidates: all 3,245 airports.

| $a$ | top-1 | top-3 |
|---|---|---|
| 0.25 | 36.4% | 58.5% |
| 0.5 | **42.0%** | **59.2%** |
| 1.0 | 41.6% | 56.5% |

**42.0% top-1, 59.2% top-3** with $a = 0.5$: the best hand-made rule. Note it uses all 3,245 airports and still beats the "nearest" rule on the label list, because airports with no train planes get weight 1 and drop back.

### Mixing in the airline (exercise 8, harder)

Multiply the weight by how often *this airline's* train planes landed at airport $j$, $m_{	ext{airline},j}$:

$$	ext{score}_j = rac{d_j}{(n_j + 1)^{a}\,(m_{	ext{airline},j} + 1)^{b}}$$

| $b$ (with $a = 0.5$) | top-1 | top-3 |
|---|---|---|
| 0.5 | 46.6% | 61.0% |
| 1.0 | 47.8% | 60.8% |

Combining "where" and "who" helps: +4.6 to +5.8 points top-1.

Now that the airline term pulls the right airport forward, a narrow cone hurts: it throws away airports slightly off the nose. With $a = b = 0.5$:

| half-angle | top-1 | top-3 |
|---|---|---|
| 20 deg | 46.6% | 61.0% |
| 45 deg | **53.7%** | 73.6% |
| 60 deg | 53.3% | **74.1%** |
| 90 deg | 52.0% | 73.3% |
| 180 deg (any direction) | 45.6% | 68.1% |

**53.7% top-1 and 74.1% top-3** is the bar for the learned models. (All of these knobs were tuned on val, so the true score on new planes is likely a bit lower.) Lessons 04 and 05 do this combination properly, with a model choosing the weights. Lesson 05 also reuses this exact rule, with a 180 deg cone, to pick candidate airports.

## 7. Where the rules fail: minutes to landing

Top-1 by minutes before landing (`t_to_land_min`, analysis only):

| minutes to landing | val rows | nearest ahead | big ahead | airline favourite |
|---|---|---|---|---|
| 0-10 | 3,510 | 20.1% | 21.3% | 27.8% |
| 10-20 | 5,982 | 47.5% | 51.0% | 27.2% |
| 20-30 | 4,785 | 32.7% | 58.0% | 26.6% |
| 30-45 | 4,969 | 7.2% | 40.2% | 23.9% |
| 45-60 | 2,467 | 0.9% | 25.7% | 21.9% |
| 60-90 | 369 | 0.0% | 20.3% | 21.7% |

("nearest ahead" here is the all-airports version.) Three lessons:

1. **Far out, geometry alone fails.** At 45+ minutes there are many airports ahead and the nearest is almost never right.
2. **Close in, geometry fails too.** In the last 10 minutes the plane flies the approach pattern: downwind, base turn, final. Its heading often points *past* or *away from* the airport. Lesson 04 fixes this with descent geometry.
3. **The airline rule does not care about time.** It is equally (un)sure at 60 minutes and at 5. A learned model can combine "where and how" with "who".

## 8. Results table (val, keep this)

| model | top-1 | top-3 |
|---|---|---|
| most common destination | 4.4% | 13.7% |
| airline favourite (planes counted) | 25.8% | 37.6% |
| airline favourite (rows counted) | 27.8% | 39.2% |
| nearest ahead +-20 deg, 508 train airports | 34.3% | 55.2% |
| nearest ahead +-20 deg, all 3,245 airports | 24.9% | 45.0% |
| big airport ahead +-20 deg, $a=0.5$, all airports | 42.0% | 59.2% |
| big + airline ahead +-20 deg, $a=b=0.5$ (exercise 8) | 46.6% | 61.0% |
| big + airline ahead +-60 deg, $a=b=0.5$ (exercise 8) | **53.3%** | **74.1%** |

Next: lesson 03 lets scikit-learn learn the rules itself.
