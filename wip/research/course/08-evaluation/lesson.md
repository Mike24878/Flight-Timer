# Lesson 08 – Evaluation: is the model really good, and where does it fail?

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

One number ("val top-1 = 0.71") hides most of what you need to know. This lesson builds a full report for a saved model and three experiments that show how leakage would fool you.

Code: `solutions/evaluate.py` (the report) and `solutions/leakage.py` (the experiments).

```
cd wip/research/course/08-evaluation/solutions
python3 evaluate.py --model ../../06-first-neural-network/solutions/out/geo.pt
python3 evaluate.py --model ../../06-first-neural-network/solutions/out/mlp.pt
python3 leakage.py
```

## 1. Top-1 and top-3, with an error bar

- **Top-1 accuracy**: share of rows where the most likely airport is the right one. This is what the timer would show.
- **Top-k accuracy**: share of rows where the right airport is among the $k$ most likely ones. Top-3 tells you whether the model is "nearly right".

Rows whose airport never appears in train count as wrong (2.1 % of val rows: no model trained on this train set can get them).

**How sure are you of the number?** Val has 48,915 rows but only 1,383 planes, and the rows of one plane are near-copies. If the model gets a plane wrong, it often gets all 30 of its rows wrong. So the honest error bar comes from resampling **planes**, not rows. The **bootstrap**: draw 1,383 planes at random *with replacement*, compute top-1 on their rows, repeat 1,000 times. The middle 95 % of those numbers is the interval. `evaluate.py` prints it as `top1_95pct_interval_by_plane`.

## 2. Accuracy by minutes to landing

`t_to_land_min` is the future, so the model never sees it. But you may use it **after** predicting, to sort the rows into buckets and see where the model is good. For the timer this matters: a wrong airport 60 minutes out is forgivable, 10 minutes out it is not.

Measured on val for the two lesson 06 models: the best plain MLP (`--arch mlp --no-emb --weights 0`, seed 0) and the airport-aware network (`--arch geo --no-emb --frac 0.35`, q = 0.5, seed 0). No val row is more than 69 minutes from landing, so the 90+ bucket is empty.

| minutes to landing | rows | planes | plain MLP top-1 | plain MLP top-3 | airport-aware top-1 | airport-aware top-3 |
|---|---|---|---|---|---|---|
| 2-10 | 2,973 | 751 | 0.629 | 0.792 | 0.923 | 0.975 |
| 10-20 | 6,069 | 796 | 0.595 | 0.775 | 0.866 | 0.968 |
| 20-40 | 8,607 | 696 | 0.473 | 0.688 | 0.689 | 0.872 |
| 40-60 | 4,005 | 383 | 0.378 | 0.621 | 0.499 | 0.732 |
| 60-90 | 428 | 106 | 0.341 | 0.589 | 0.371 | 0.596 |
| **all** | 48,915 | 801 | 0.508 | 0.712 | 0.728 | 0.882 |

Plane-bootstrap 95 % interval of top-1: plain MLP 0.477–0.539, airport-aware 0.705–0.752. The intervals do not overlap, so this gap is real. Resampling rows instead of planes gives a much narrower and wrong interval for the airport-aware net: 0.723–0.734 against 0.706–0.750 (exercise 2). For the airport-aware net, 35.5 % of val planes have every row right, 4.0 % have every row wrong, and the rest are mixed (for the plain MLP: 23.8 %, 26.0 %, rest mixed).

Both models get better as the plane gets closer, but the airport-aware one gains far more: at 2–10 minutes it is right on 92 % of rows. Beyond 40 minutes both are weak: the plane is usually still far out, and many airports lie ahead of it.

Also split by whether `origin` is known:

| | rows | plain MLP top-1 | airport-aware top-1 |
|---|---|---|---|
| origin known | 3,307 | 0.393 | 0.619 |
| origin unknown | 18,775 | 0.528 | 0.748 |

Rows with a known origin are *not* closer to or farther from landing (median 23.8 vs 23.6 minutes). They are short hops, flying lower (median 17,800 ft vs 27,600 ft), and they go to smaller airports: 30 % of them land at one of the 20 most common train airports, against 43 % of the others (exercise 4).

## 3. Calibration: does "70 % sure" mean right 70 % of the time?

The model outputs a probability. If you show "LHR 70 %" in the app, it should be right about 70 % of the times it says 70 %. To check: put the rows into 15 bins by the confidence of the top answer, $\hat p_i = \max_c p_{ic}$. In each bin $b$ compare the average confidence $\mathrm{conf}_b$ with the share that was right, $\mathrm{acc}_b$. The **reliability diagram** plots $\mathrm{acc}_b$ against $\mathrm{conf}_b$; perfect calibration is the diagonal. The **expected calibration error** sums the gaps, weighted by bin size:

$$
\mathrm{ECE} = \sum_{b=1}^{15} \frac{n_b}{N}\,\big|\mathrm{acc}_b - \mathrm{conf}_b\big|
$$

**Temperature scaling** is the standard one-number fix. Divide all logits by $T$ before the softmax:

$$
p_c = \frac{e^{z_c / T}}{\sum_k e^{z_k / T}}
$$

$T > 1$ makes the model less sure, $T < 1$ more sure. It never changes which airport is on top, so top-1 stays exactly the same. Choose $T$ to minimise the val loss, but **fit it on one half of the val planes and measure ECE on the other half**; otherwise you grade your own homework.

| model | ECE (all val) | $T$ fitted on half the planes | ECE on the other half, before → after |
|---|---|---|---|
| plain MLP | 0.062 | 1.65 | 0.052 → 0.140 |
| airport-aware | 0.081 | 0.77 | 0.086 → 0.031 |

The airport-aware network is **under-confident** ($T < 1$ sharpens it), and temperature scaling cuts its ECE on the held-out half from 0.086 to 0.031. For the plain MLP the val-loss-optimal $T$ = 1.65 made calibration *worse* on the held-out half. Minimising the loss and minimising ECE are not the same goal. So: always measure on data you did not fit on, and keep the fix only if it helps there. If you keep $T$, the app needs it too. The simplest way is to divide the last layer's weights and bias by $T$ before export, so the logits come out already scaled (exercise for lesson 09).

The reliability diagram is saved as `out/reliability_<model>_val.png`.

## 4. Confusion between nearby airports

DATA.md warns that close neighbours get mixed up, and some labels are a few miles off. So look at **how far** the wrong answers are from the true airport (great-circle distance, 1° = 60 nmi):

| | plain MLP | airport-aware |
|---|---|---|
| wrong rows | 10,872 | 5,998 |
| wrong answer within 30 nmi of the truth | 10.8% | 24.1% |
| within 50 nmi | 19.0% | 37.0% |
| within 100 nmi | 35.6% | 62.1% |
| median distance of a wrong answer | 137 nmi | 74 nmi |
| top-1 if "within 50 nmi" counts as right | 0.601 | 0.829 |

The most common nearby mix-ups of the airport-aware network (rows):

| true | predicted | distance (nmi) | rows |
|---|---|---|---|
| OAK | SFO | 9 | 110 |
| ORY | CDG | 18 | 101 |
| OGD | SLC | 24 | 95 |
| LGW | LHR | 22 | 74 |
| MXP | BGY | 41 | 65 |
| SAN | TIJ | 16 | 63 |
| LAX | ONT | 41 | 62 |
| STN | LHR | 36 | 60 |

These are the multi-airport cities DATA.md warns about: San Francisco Bay, Paris, London, Los Angeles, Milan, San Diego/Tijuana, Salt Lake City/Ogden. Some of these labels may themselves be off by one airport.

A "within 50 nmi counts as right" score is useful for the timer (the landing time is similar), but always report the strict top-1 next to it.

## 5. Leakage: how a score can lie

Leakage = the model sees, during training or scoring, information that it will not have in real life. `leakage.py` runs three experiments with the plain MLP (numbers only, at most 8 epochs each):

**A. Split rows at random instead of by plane.** Hold out 20 % of the train rows at random, versus 20 % of the train *planes*:

| how the 20 % was held out | top-1 on the held-out part | top-3 |
|---|---|---|
| random rows (wrong) | 0.546 | 0.807 |
| random planes (right) | 0.410 | 0.647 |
| the plane-split model, scored on val | 0.413 | 0.648 |

The random-row split looks 14 points better, and that gain is fake: the plane-split score (0.410) is what you then really get on val (0.413). (These are short runs of at most 8 epochs, with early stopping on the held-out part itself, so all numbers are a bit lower than lesson 06's.)

With random rows, almost every held-out row has a twin one minute away in training. The model only has to remember the flight. This is why DATA.md splits by `hex`.

**B. Feed `t_to_land_min` as an input.**

| | val top-1 | val top-3 |
|---|---|---|
| normal inputs | 0.453 | 0.673 |
| + `t_to_land_min` | 0.535 | 0.739 |

It "helps" by 8 points on val: knowing how close the landing is probably tells the model when to trust "the airport just ahead".

Even if the number goes up, it means nothing: the app does not know when the plane will land. That is the thing you want to predict later.

**C. Time-based check.** The official split is by plane, in time blocks, so test planes are unseen but fly at the same hours as many train planes. A stricter check: train only on planes recorded on 2026-12-10 and 2026-12-11, test on val (2026-12-12). Because that leaves fewer planes, compare it with a model trained on the **same number** of randomly chosen train planes:

| trained on | planes | rows | val top-1 | val top-3 |
|---|---|---|---|---|
| planes from 2026-12-10/11 only | 2,672 | 74,510 | 0.287 | 0.516 |
| same number of random train planes | 2,672 | 93,381 | 0.411 | 0.644 |

A model that has never seen 2026-12-12 is 12 points worse on val than one trained on the same number of planes drawn from all three days. Part of the gap is fewer rows (74,510 against 93,381; the 2026-12-10 recording was only about 17 minutes long), but it is a warning. One likely reason: planes flying at the same time on the same day share traffic patterns (the same banks of arrivals at the same hubs), and the official val/test scores profit from that. DATA.md already says test is "a bit optimistic"; this experiment puts a rough size on it. More recording days are the real fix.

The rules, in one list:

1. Split by aircraft (`hex`), never by row.
2. Never use `t_to_land_min` as an input; only for slicing results.
3. Only past fixes (lesson 07's checks).
4. Mean, std, vocab, class list and class weights from **train only**.
5. Tune on val. Run test **once**, at the end (`evaluate.py --split test --final`), and report it whatever it says.
6. Remember that val and test come from a few hours of recording on 3 days. Real use at other hours will likely score lower.

## 6. Take-aways

- Report top-1 *and* top-3, with a bootstrap interval over planes.
- Slice by minutes to landing; that is what the user experiences.
- Check calibration before you show percentages in the app.
- Count near misses separately: many errors are the airport next door.
- Treat any big jump in score as a leakage suspect until proven otherwise.
