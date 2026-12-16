# Lesson 05 - Candidate scoring: rate each nearby airport, then softmax

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Time:** 2 evenings. **Goal:** turn "pick 1 of 555 classes" into "rate each of 30 nearby airports", and see why that is a much better fit for this problem.

Numbers come from `solutions/lesson05_candidates.py` (about 3-6 minutes; `--extra` adds exercises 2 and 7, another 4-8 minutes). Helpers: `common/pairs.py`.
Setup: 30 candidates per row; train thinned to every 4th row per plane (about 68,000 rows); scored on all 48,915 val rows.

---

## 1. The problem with a 555-way classifier

Lessons 03-04 trained one output per destination. That has three weaknesses:

1. **The long tail.** An airport with 1 train plane gets one output that is trained on almost nothing. We even had to cut to the top 100 destinations + OTHER. 21.3% of val rows have a label outside the train top 100: that classifier gets **0%** of those by design.
2. **Airports have no meaning to it.** Output 37 is "FRA" only by name. The model does not know FRA is at 50.03 N, 8.56 E; it must learn every airport's location from examples. Features like "distance to FRA" (lesson 04, part A) help, but only for the airports you listed.
3. **New airports are impossible.** An airport that never appears in train can never be predicted.

## 2. The idea: score pairs

Turn the question around. For each row, list a few **candidate** airports. For each (row, candidate) **pair**, compute features that describe *this plane relative to this airport*: distance, angle off the nose, glide geometry, how often this airline flies there (lesson 04, part B). Then one model gives each pair a score $s_{ij}$, and a **softmax over the candidates of the row** turns scores into probabilities:

$$p_{ij} = \frac{e^{s_{ij}}}{\sum_{k \in C_i} e^{s_{ik}}}$$

where $C_i$ is the candidate set of row $i$. The top-1 guess is the candidate with the highest score.

The same model scores FRA, a tiny airport in Norway, and an airport it has never seen as a destination: they are all just "an airport 140 km ahead, 8 degrees off the nose, the plane is 9,000 ft up and descending". That is why this approach generalises to the tail.

This setup has a name: a **conditional logit** (statistics) or **learning to rank / listwise softmax** (machine learning). Recommender systems use the same trick: score each candidate item, then pick the best.

## 3. Building the candidate set

Candidates come from `airports.csv` (3,245 airports from OurAirports and the app's list). It is **not** built from labels, so it leaks nothing.

Generator = the lesson-02 rule: rank airports by

$$\frac{d_j}{(n_j+1)^{0.5}\,(m_{\text{airline},j}+1)^{0.5}}$$

inside a cone of $\pm\alpha$ around the heading (airports outside go to the back), and keep the first $k$.

The key number is **recall**: the share of rows whose true destination is in the candidate set. A row whose label is not a candidate can never be right, whatever the model does. Recall is the ceiling.

| cone $\alpha$ | k=1 | k=3 | k=10 | k=20 | k=30 | k=50 |
|---|---|---|---|---|---|---|
| 60 deg | 53.3% | 74.1% | 85.4% | 88.6% | 89.7% | 90.4% |
| 90 deg | 52.0% | 73.3% | 86.8% | 90.9% | 92.6% | 93.9% |
| 180 deg (any direction) | 45.6% | 68.1% | 85.4% | 91.9% | **94.8%** | 97.6% |

(k=1 and k=3 are simply the rule's own top-1 and top-3.) A narrow cone ranks better at the top but **caps** recall: planes that are turning, or flying an approach pattern, have their airport to the side or behind. For a candidate generator you want high recall, so we take $\alpha = 180$ deg and $k = 30$: **94.8%** recall, 30 pairs per row.

Trade-off: more candidates = higher ceiling but more pairs to score (slower, and more wrong answers to choose from). Exercise 2 sweeps $k$ with the tree scorer of section 6 (`--extra`):

| k | recall | top-1 | top-3 |
|---|---|---|---|
| 10 | 85.4% | 76.8% | 84.3% |
| 20 | 91.9% | 79.2% | 89.1% |
| 30 | 94.8% | 79.4% | 90.5% |
| 50 | 97.6% | 79.6% | 91.5% |

Past 20 candidates, top-1 hardly moves; top-3 still gains a little. 30 is a reasonable middle.

## 4. Out-of-fold counts (a leak that is easy to miss)

Two pair features count landings in train: `log_pop` (planes that landed at the airport) and `log_airline_pop` (planes *of this airline* that landed there). The candidate generator uses the same counts.

For a **train** row, the plane's own landing is inside those counts. Its true airport gets a little boost that a new plane would not get. The model learns to trust these features too much.

Fix: split train planes into 5 folds by `hex`. A train row in fold $f$ sees counts from the other 4 folds only. Val rows see counts from all of train. `common/pairs.py` does this (`Counts`, `fold_of`).

You can see the leak directly in recall on train rows:

| train candidates built with | train rows with label among candidates |
|---|---|
| all-train counts (own landing included, leaky) | 94.8% |
| out-of-fold counts | **91.6%** |

The honest 91.6% is below val's 94.8%, partly because each train row sees counts from only 4/5 of train. That is fine: like a new plane, it gets no help from its own landing.

Does the leak matter for the final score? Training the tree scorer (section 6) on the leaky train candidates gives **78.6%** top-1 on val, against **79.4%** with the out-of-fold version (`--extra`, exercise 7). The leak does not inflate the val score (val is computed honestly either way); it makes the model slightly *worse*, because it learns to trust the counts more than it should.

## 5. Model 1: a linear softmax you write yourself

Score = weighted sum of 15 transformed pair features (standardised; missing values set to 0 with a "missing" flag):

$$s_{ij} = \mathbf{w}^\top \mathbf{x}_{ij}$$

Loss = average negative log-probability of the true candidate:

$$L(\mathbf{w}) = -\frac{1}{N}\sum_{i} \log p_{i,y_i}$$

Its gradient has a neat form: "features weighted by (predicted probability minus truth)":

$$\nabla_{\mathbf{w}} L = \frac{1}{N}\sum_i \sum_{j \in C_i} (p_{ij} - y_{ij})\,\mathbf{x}_{ij}$$

where $y_{ij} = 1$ for the true candidate and 0 otherwise. With all pairs in a numpy array of shape (rows, 30, features), this is one `einsum`. 400 full-batch Adam steps take about 15 s. Train loss goes 3.401 (step 1, all weights 0: $\ln 30 = 3.401$, a uniform guess) to 0.997.

**Result: 70.7% top-1, 87.2% top-3.** A 15-number linear model beats every model of lessons 02-03.

The learned weights (on standardised features, sorted by size):

| feature | weight |
|---|---|
| log touchdown error | -3.23 |
| reach gap (minutes to descend minus minutes to reach) | +3.15 |
| angle off the nose | -2.73 |
| log popularity | +0.83 |
| distance / aircraft range | -0.83 |
| log airline popularity | +0.68 |
| ... | ... |
| `descending`, `range_known` | 0.00 |

Read them like a pilot: "the airport where my descent ends, roughly in front of me, a busy one, one my airline flies to, within my range". Note the two zero weights: `descending` and `range_known` are **the same for all 30 candidates of a row**. A softmax only cares about differences between candidates, so a feature that does not differ inside a row cannot change the ranking. Row facts (altitude, speed) only help when combined with pair facts, which a linear model cannot do and trees can.

## 6. Model 2: trees score the pairs

Train a `HistGradientBoostingClassifier` as a **binary** classifier: "is this candidate the destination?" (`is_dest`, about 1 in 30 pairs is a 1). Use its log-odds output (`decision_function`) as the score $s_{ij}$ and rank the candidates of each row. Softmax of the log-odds gives probabilities that sum to 1 over the 30 candidates.

Features: the 27 columns in `pairs.PAIR_FEATURES`, including row facts (altitude, vertical rate, speed) that trees can combine with pair facts ("high and level: distance matters less"). Training rows whose label is not among their candidates are dropped: they teach nothing about which candidate is right.

**Result: 79.4% top-1, 90.5% top-3**, with recall capping top-anything at 94.8%. Training takes about 30-40 s.

Drop one group of features and retrain (exercise 6):

| model | top-1 | top-3 |
|---|---|---|
| all 27 features | 79.4% | 90.5% |
| without label counts (`log_pop`, `log_airline_pop`) | 79.3% | 90.9% |
| without descent geometry | 79.0% | 90.4% |
| without airline hubs + aircraft range | 78.2% | 90.2% |
| without `rank_in_row` (the generator's order) | 79.9% | 90.9% |

No single group is essential: each change is 1.2 points or less, which is near the noise level of a single run. The groups overlap. `rank_in_row` already contains the counts (the generator used them); the projected touchdown point and the glide ratio both encode "the descent ends here". When features carry the same information, removing one costs little. That does **not** mean the information is useless. To measure what an idea is worth, remove every group that carries it at once.

## 7. Where the gain comes from

**The tail.** Of the 21.3% of val rows whose label is not a train top-100 destination, the tree-scored candidates get **51.6%** right at top-1. The top-100 classifier of lessons 03-04 gets 0% of them.

**Every phase of the flight** (top-1 by minutes to landing, analysis only):

| minutes to landing | top-1 |
|---|---|
| 0-10 | 94.4% |
| 10-20 | 91.0% |
| 20-30 | 80.5% |
| 30-45 | 67.7% |
| 45-60 | 55.5% |
| 60-90 | 52.8% |

Compare with the baselines in lesson 02 (21.3% in the last 10 minutes for "big airport ahead"): descent geometry now handles the approach pattern.

**Five random val rows** (true label, then the top 3 with probabilities):

| callsign | altitude | true | model's top 3 |
|---|---|---|---|
| EZY38JT | 31,000 ft | DUS | FRA 0.93, DTM 0.02, MUC 0.02 |
| LOT152 | 7,000 ft | WAW | WAW 1.00, WMI 0.00, RDO 0.00 |
| JBU572 | 10,000 ft | LGA | JFK 0.54, EWR 0.11, HPN 0.09 |
| CSN377 | 37,500 ft | MAD | MAD 1.00, LIS 0.00, BCN 0.00 |
| FIN3AZ | 38,000 ft | BER | BER 0.74, FRA 0.14, MUC 0.03 |

JBU572 is the "neighbouring airports" problem from DATA.md: New York has three big airports close together, and the model spreads its bet. EZY38JT is a confident miss at cruise altitude: exercise 8 asks you to find out why.

**A first look at confidence.** The mean probability the model gives its first guess is 0.841, but the first guess is right 0.794 of the time. The model is a bit **over-confident**. Lesson 08 measures this properly (calibration) and fixes it.

## 8. Comparison (val)

| model | top-1 | top-3 |
|---|---|---|
| big + airline ahead rule, +-60 deg (lesson 02) | 53.3% | 74.1% |
| candidate generator alone, +-180 deg, rule order | 45.6% | 68.1% |
| best 100-class tree (top 100 + OTHER), all lesson-04 row features | 64.5% | 73.3% |
| softmax over 30 candidates, linear scores | 70.7% | 87.2% |
| softmax over 30 candidates, tree scores | **79.4%** | **90.5%** |

## 9. What to take into lessons 06-09

- Candidate scoring is a **structure**, not a model type. Lesson 06 starts with the 555-way style; an "airport-aware" network that knows where the airports are uses the same idea.
- Always report **recall** of your candidate set next to accuracy.
- Anything counted from labels must be out-of-fold for train rows.
- For the browser (lesson 09), a candidate model needs the airport table and the counts shipped with it, plus code to compute pair features in JavaScript. That is more work than shipping one network that takes a row and outputs 508 numbers. Weigh accuracy against that work.
