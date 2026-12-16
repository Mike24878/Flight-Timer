# Lesson 01 - Python, pandas and plots on your own flight data

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Time:** 2 evenings. **You need:** Python 3, pandas, numpy, matplotlib, scikit-learn (see the course README).
**Goal:** know the data set well enough that no number in later lessons surprises you.

All numbers below come from running `solutions/lesson01_explore.py` on the data in `wip/model/data/` (the version with 271,095 train rows).

---

## 1. What one row is

One row = one plane at one moment in the air. The plane sends its position about every 75 seconds, so one flight gives many rows that look almost the same.

The first rows of `train.csv.gz`:

| column | row 0 | row 1 |
|---|---|---|
| hex | e80046 | e80046 |
| callsign | VIV4325 | VIV4325 |
| aircraft_type | A20N | A20N |
| lat, lon | 25.549, -100.484 | 25.55, -100.329 |
| alt_ft | 15100 | 11900 |
| gs_kt | 409 | 378 |
| vrate_fpm | -3100 | -1400 |
| track_now | 90 | 90 |
| track_avg5 | (empty) | 90.0 |
| t_to_land_min | 8.8 | 7.5 |
| label | MTY | MTY |

Same plane (`hex`), 75 seconds apart, descending into Monterrey (MTY).

**The task of the whole course:** given the columns of one row (minus the forbidden ones), predict `label`.

## 2. Loading the files

pandas reads `.csv.gz` directly. No need to unzip.

```python
import pandas as pd
train = pd.read_csv("../../../../model/data/train.csv.gz")
```

That path is relative to a lesson's `solutions/` folder (`wip/research/course/01-python-pandas/solutions/`): four levels up is `wip/`, then `model/data/`. In Colab the files sit wherever you uploaded them (see the README).

Two traps:

1. **Text that looks like "missing".** pandas turns the text `NA` into a missing value by default. In `airports.csv`, Namibia's country code is `NA`, so 8 airports lose their country. Fix: `pd.read_csv(path, keep_default_na=False, na_values=[""])`, which treats only truly empty cells as missing.
2. **Codes that look like numbers.** `flight_no` is text (it can contain letters). Read text columns with `dtype=str`.

The helper `common/fdata.py` does both for you: `fdata.load_split("train")`, `fdata.load_table("airports")`. Write your own version first (exercise 1), then compare.

## 3. Size and empty cells

| split | rows | planes | destinations |
|---|---|---|---|
| train | 678,653 | 9,250 | 589 |
| val | 103,187 | 1,986 | 387 |
| test | 86,109 | 1,956 | 315 |

Empty cells in train:

| column | empty |
|---|---|
| origin | 72.7% |
| track_avg5, turn_rate | 3.5% (the first fix of each plane has no history) |
| aircraft_type | 1.8% |
| everything else | 0% |

`df.isna().mean()` gives these shares in one line.

Some values look odd: `vrate_fpm` ranges from -47,000 to +80,400 ft/min and `gs_kt` up to 1,009 kt. No airliner does that. These are glitches in the radio data, and rare: the 17 rows with $|\text{vrate}| > 10{,}000$ ft/min all come from **one** plane, and so do the 3 rows above 700 kt. 98% of rows have `vrate_fpm` between -2,900 and +3,100 (1st and 99th percentile). Tree models (lesson 03) shrug glitches off; linear models and neural networks prefer them clipped. The later lessons clip `vrate_fpm` to $\pm 6000$, `gs_kt` to 0-700 and `turn_rate` to $\pm 30$ deg/min.

`origin` (the airport where we saw the plane take off) is known for 27.3% of rows and 21.8% of planes. Only 0.8% of those rows land back where they started, so `origin` mostly tells the model where the plane is *not* going, plus which routes this airport serves.

## 4. Class balance: a long tail

The 10 most common destinations in train (rows, planes):

| label | rows | planes |
|---|---|---|
| CDG | 4851 | 103 |
| FRA | 4638 | 93 |
| AMS | 4129 | 82 |
| LAS | 3242 | 91 |
| SDF | 3208 | 82 |
| MEM | 3156 | 98 |
| LAX | 3097 | 103 |
| SFO | 3045 | 87 |
| FCO | 2971 | 71 |
| LHR | 2889 | 72 |

How much of train the top destinations cover:

| top k destinations | share of train rows |
|---|---|
| 1 | 4.0% |
| 10 | 29.0% |
| 20 | 42.8% |
| 50 | 64.4% |
| 100 | 81.5% |

- 98 of the 508 train destinations have 20 rows or fewer.
- 124 destinations have exactly **one** plane in train (count from the older, smaller data; rerun to get the current number). A model cannot learn much from one example.
- 2.1% of val rows have a destination that never appears in train. No classifier can get those right.

Plot rows per destination on a log scale (`01_long_tail.png`). The steep drop is the "long tail". Lesson 03 handles it; lesson 05 side-steps it.

## 5. The map

Scatter `lon` (x) against `lat` (y) and colour the top 5 destinations (`01_map_top5.png`). You see two worlds: the US on the left, Europe on the right. Around each big airport the tracks form a star: planes come in from every direction. That is the core difficulty: **position alone says "somewhere in Europe", the direction says which star you are on.**

Note how the stars of CDG, AMS and FRA overlap. A plane over Belgium heading east could go to FRA; heading north, to AMS.

## 6. Why `t_to_land_min` must never be a feature

`t_to_land_min` is the time until the plane lands. You only know it *after* the landing. In the app, while the plane is in the air, you will never have this number.

How much does it give away? Its correlation with the distance from the plane to its **true** destination is **0.961**. So it practically tells the model "the answer is about 300 km away". A model trained with it would look great on paper and then fail in the app, where the column does not exist.

Measured: a 1-nearest-neighbour model on `lat, lon, alt_ft, gs_kt, track_now` gets **46.2%** top-1 on val. Add `t_to_land_min` and it gets **49.9%**. The gain is fake.

This is called **leakage**: information from the future (or from the answer) sneaks into the features. Use `t_to_land_min` only to *analyse* results ("how good is the model 60 minutes before landing?").

The same rule applies to `hex` (a plane ID: it lets a model memorise planes) and to `split`.

## 7. Why the splits are by plane

If rows were shuffled at random, rows of the same flight, 75 seconds apart, would land in both train and val. The model could find "almost the same row" in train and copy its label.

Measured with the same 1-nearest-neighbour model:

| split | top-1 on held-out rows |
|---|---|
| rows shuffled at random (same planes on both sides) | **80.4%** |
| the real split (val planes never seen in train) | **46.2%** |

The 80.4% is a lie. The real split asks the honest question: "how well do we do on a plane we have never seen?". That is what the app faces.

Check it yourself: `set(train.hex) & set(val.hex)` is empty. So is train vs test.

The same trap hides in cross-validation. On 30,000 sampled train rows, 5-fold `KFold(shuffle=True)` gives the 1-NN model **69.0%**; 5-fold `GroupKFold` with `groups=hex` gives **37.4%**. Whenever you cross-validate on this data, group by `hex`.

The split is also in time blocks: train planes landed first, then val, then test. **Test is for the last lesson only.** Every choice in lessons 01-07 is made on val.

## 8. Summary

- 271,095 train rows, 508 destinations, a steep long tail.
- Heading matters as much as position.
- Never feed `t_to_land_min`, `hex` or `split` to a model.
- Rows of one plane are near-copies; always split and evaluate by plane.

Next: lesson 02 builds simple rules ("nearest airport ahead") that every model must beat.
