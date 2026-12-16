# Lesson 03 - Logistic regression and gradient-boosted trees

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Time:** 2 evenings. **Goal:** let scikit-learn learn the rules. Meet the two workhorse models, learn how to feed them angles and categories, and see what class imbalance does.

Numbers come from `solutions/lesson03_models.py` (5-15 minutes; `--full` adds one run on all train rows).

**Setup used everywhere in this lesson** (copy it, or your numbers will not compare):

- Train is **thinned** to every 4th row of each plane: about 170,000 of the 678,653 rows. Rows of one plane 75 s apart are near-copies; thinning makes the fits about 4x faster. Exercise 7 checks what it costs.
- Target = the **100 most common train destinations + "OTHER"**. Logistic regression on all 508 classes and full train took about 5 minutes per fit, and trees grow one tree per class per round, so fewer classes = much faster. 78.7% of val rows have a label in the top 100: that is the best top-1 any model in this lesson can reach.
- "OTHER" is not an airport, so when ranking guesses we **skip it** and take the best 3 real airports.
- Scored on all 48,915 val rows.

---

## 1. Logistic regression in one paragraph

For each class $c$ the model keeps a weight vector $\mathbf{w}_c$ and a bias $b_c$. For a row with features $\mathbf{x}$ it computes one score per class, $z_c = \mathbf{w}_c^\top\mathbf{x} + b_c$, and turns the scores into probabilities with the **softmax**:

$$p(c \mid \mathbf{x}) = \frac{e^{z_c}}{\sum_{k} e^{z_k}}$$

Training finds the weights that maximise the probability of the true labels (minimise the **cross-entropy** $-\frac{1}{N}\sum_i \log p(y_i \mid \mathbf{x}_i)$). It is fast and easy to read, but each class score is a **straight-line** function of the features. "Heading west AND over Belgium means CDG" is a combination; a linear model cannot build it.

Always standardise inputs for it: $x' = (x - \mu)/\sigma$, with $\mu, \sigma$ from **train**.

## 2. Angles: use sin and cos

A heading of 359 deg and one of 1 deg are 2 deg apart, but as numbers they are 358 apart. A model sees "far apart". Fix: feed two numbers per angle,

$$(\sin\theta,\ \cos\theta)$$

which put every heading on a circle: 359 and 1 deg land next to each other. North = (0, 1), east = (1, 0).

| logistic regression, numbers only | top-1 | top-3 |
|---|---|---|
| headings in degrees | 26.0% | 44.9% |
| headings as sin/cos | 27.2% | 47.4% |

A small but free gain. (Trees in section 5 always get sin/cos.)

Both models are **below the lesson-02 rules** (53.7% top-1 for "big + airline airport ahead"). That is the linear limit: the rules compute "distance to *each* airport" and "angle to *each* airport", which are far from linear in lat/lon. Lesson 04 hands those numbers to the model directly.

## 3. Categories: airline, aircraft type, origin

Text columns must become numbers. For a linear model: **one-hot encoding**, one 0/1 column per value. With the 150 most common airlines, 80 types and 150 origins (rest = `OTHER`, empty = `NONE`) that is 394 columns.

Make sure val gets **exactly** train's columns (an airline seen only in val must not create a new column): `X_val.reindex(columns=X_train.columns, fill_value=0)`.

| logistic regression | top-1 | top-3 | balanced accuracy | fit |
|---|---|---|---|---|
| numbers, sin/cos | 27.2% | 47.4% | 9.5% | ~15 s |
| + airline/type/origin one-hot | **36.4%** | **50.9%** | 15.9% | ~1 min |

The airline is a strong hint for a linear model (it carries the "airline favourite" rule of lesson 02).

## 4. Class imbalance

CDG has 4,851 train rows; 124 destinations have one plane (measured on an older, smaller version of the data; rerun to get current numbers). A model that wants high accuracy learns to say the big ones. Two ways to see and change that:

- **Balanced accuracy** = mean of the per-class recall, so every destination counts equally, big or small. It shows how the model treats the tail.
- **`class_weight="balanced"`** weights each training row by $\frac{N}{C \cdot N_c}$ ($N$ rows, $C$ classes, $N_c$ rows of its class), so every class has the same total weight.

| logistic regression + one-hot | top-1 | top-3 | balanced accuracy |
|---|---|---|---|
| no weights | 36.4% | 50.9% | 15.9% |
| `class_weight="balanced"` | 36.0% | 50.8% | 17.9% |

Weighting trades a little top-1 for a little more fairness to small airports. For the app, plain accuracy is what the user feels, so we keep no weights. Lesson 05 attacks the tail in a better way (it stops treating airports as unrelated classes).

## 5. Gradient-boosted trees

A **decision tree** asks yes/no questions ("`lon` < 2.1?", "`heading_cos` < -0.3?") and ends in a leaf with a score. One tree is weak. **Boosting** builds trees one after another; each new tree fits the errors the previous ones still make. For $C$ classes, each round adds $C$ trees (one per class score), then the softmax of section 1 turns scores into probabilities.

`HistGradientBoostingClassifier` first sorts each feature into at most 255 bins, which makes it fast, handles empty cells (NaN) by itself, and does not care about feature scale (no standardising needed).

Settings used: `max_iter=200, learning_rate=0.1, l2_regularization=1.0, min_samples_leaf=40, early_stopping=False`.

| trees | top-1 | top-3 | balanced accuracy | fit |
|---|---|---|---|---|
| numbers only (lat, lon, alt, speed, vrate, turn, has_origin, sin/cos headings: 11 columns) | **59.4%** | **70.5%** | 31.7% | ~1 min |
| numbers only, `class_weight="balanced"` | 59.5% | 70.7% | 32.2% | ~1 min |

Trees **combine** features: "west of 5 E and north of 50 N and heading 250-290 deg" is three splits deep. That is why they beat logistic regression by more than 20 points here, and beat the best lesson-02 rule.

### Categories in trees: a surprise

Native categories (pandas `category` columns + `categorical_features="from_dtype"`) let a tree split on "airline in {DLH, CLH, EWG}" directly. Each category column may have at most 255 values, one histogram bin each; that is why we keep the top 150 airlines and put the rest in `OTHER`.

| trees, numbers + ... | top-1 | top-3 |
|---|---|---|
| nothing (numbers only) | **59.4%** | **70.5%** |
| airline | 57.7% | 68.8% |
| airline, aircraft type | 55.2% | 66.8% |
| airline, aircraft type, origin | 54.0% | 66.7% |

Every category made the trees **worse**, the opposite of logistic regression. Why? A tree split on a high-cardinality category can pick any subset of 150 airlines. With about 68,000 rows from only 6,131 planes, a split like "airline in {these 7} and lon > 12" can single out a handful of training flights and memorise their destinations. That is **overfitting**: better on train, worse on new planes. Origin is the worst offender: origin + airline almost names the route.

Lessons to keep: (1) always check that a feature helps *on val*; (2) for trees, describe an airline by numbers that generalise (its hubs, how often it flies to each candidate) instead of its name. Lesson 04 does that.

### When boosting blows up

An early version of this lesson's script used `l2_regularization=0.0` (the default) and scored about 0%. Same model, numbers only, `l2_regularization=0.0, min_samples_leaf=20`:

| trees, numbers only | top-1 | top-3 |
|---|---|---|
| `l2_regularization=1.0, min_samples_leaf=40` | 59.4% | 70.5% |
| `l2_regularization=0.0, min_samples_leaf=20` | **0.8%** | **6.4%** |

Each boosting round sets a leaf's value to about $-\eta \frac{\sum g}{\sum h + \lambda}$: the sum of gradients over the sum of second derivatives ("hessians") of the loss, times the learning rate $\eta$. With 101 classes, a leaf often holds only a few rows of a given class, where the predicted probability is already near 0 or 1, so $\sum h$ is almost 0. Without $\lambda$ the leaf value explodes, the scores run off to huge numbers, and later trees stop learning (in the verbose log, trees shrink to a single leaf). $\lambda = 1$ keeps the denominator away from zero.

**Rule:** if a model scores near 0%, suspect a blow-up (or a bug in label/class order) before you suspect the data.

## 6. More data, and where it still fails

Exercise 7: the numbers-only tree model on **all** 271,095 train rows instead of every 4th row:

| trees, numbers only | train rows | top-1 | top-3 | fit |
|---|---|---|---|---|
| thinned | 31,727 | 59.4% | 70.5% | ~1 min |
| all rows | 271,095 | 59.7% | 70.3% | ~3 min |

Four times the rows, +0.3 points. The extra rows are near-copies of the rows we kept; what would help is more **planes**, not more rows of the same planes. Keep thinning while you experiment.

Top-1 by minutes to landing, for the numbers-only tree model (analysis only):

| minutes to landing | top-1 |
|---|---|
| 0-10 | 74.7% |
| 10-20 | 72.0% |
| 20-30 | 61.6% |
| 30-45 | 46.1% |
| 45-60 | 34.2% |
| 60-90 | 30.4% |

Rows where `origin` is known: 43.2% top-1; rows without: 62.3%. Knowing more does not make it worse; these are different flights. A plane whose takeoff we saw *and* whose landing we saw flew a short trip inside our recording window, often to a smaller airport: only 60.0% of val rows with an origin have a top-100 label, against 82.0% of rows without one.

Far from landing the model is still weak. It only knows where the plane is, not where the airports are.

## 7. Scoreboard after lesson 03 (val)

| model | top-1 | top-3 |
|---|---|---|
| big + airline airport ahead, +-60 deg (lesson 02) | 53.3% | 74.1% |
| logistic regression + one-hot | 36.4% | 50.9% |
| trees, numbers only | **59.4%** | **70.5%** |
| trees, + airline/type/origin categories | 54.0% | 66.7% |

Next: lesson 04 gives the trees physics: distances and angles to airports, descent geometry, range, hubs.
