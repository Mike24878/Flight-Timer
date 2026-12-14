# Flight Timer ML course: predict where a plane will land

A self-paced winter-break course, about 3 weeks of evenings. You build and train, yourself, the model that guesses **which airport** a flying plane will land at, using **your own data**: the ADS-B sweeps recorded for Flight Timer and turned into `wip/model/data/train.csv.gz`, `val.csv.gz`, `test.csv.gz` (see `wip/model/DATA.md`).

**You need:** some Python (loops, functions, lists, dicts). No machine-learning background. High-school maths plus a little trigonometry; the few formulas are explained where they appear.

**You end with:** a trained model, an honest score for it, and a small version that runs in the browser.

## The 9 lessons

| # | folder | what you do | evenings |
|---|---|---|---|
| 01 | `01-python-pandas/` | Load the gz CSVs with pandas, explore columns, class balance, a map of positions, the long tail of 555 destinations. Why `t_to_land_min` must never be a feature; why splits are by plane. | 2 |
| 02 | `02-baselines/` | Hand-made rules: "nearest airport ahead along the track" and "the airline's favourite destination". Top-1 and top-3 accuracy on val. | 2 |
| 03 | `03-linear-and-trees/` | Logistic regression and gradient-boosted trees (`HistGradientBoostingClassifier`). Angles as sin/cos, categories, class imbalance. | 2 |
| 04 | `04-feature-engineering/` | Flight physics as features: bearing and distance to airports, descent geometry, aircraft range, airline hubs. | 2 |
| 05 | `05-candidate-scoring/` | Score each nearby airport and take a softmax over the candidates, instead of one 555-way classifier. Candidate-set recall. | 2 |
| 06 | `06-first-neural-network/` | Your first neural network in PyTorch. | 2 |
| 07 | `07-sequence-models/` | Sequence models on the track history. | 2 |
| 08 | `08-evaluation/` | Evaluation: top-1/top-3, accuracy by minutes-to-landing, calibration, leakage. The one and only look at test. | 1-2 |
| 09 | `09-export-to-browser/` | Export a small model to run in the browser. | 1-2 |

That is 16-18 evenings of about 2 hours. Suggested pace:

- **Week 1:** lessons 01, 02, 03 (data, baselines, first models).
- **Week 2:** lessons 04, 05, 06 (features, candidate scoring, first neural network).
- **Week 3:** lessons 07, 08, 09 (sequences, honest evaluation, ship it).

Each lesson folder has:

- `lesson.md` - the explanation, with the real numbers measured on your data.
- `exercises.md` - numbered exercises with hints. Most lessons also have a "25% harder" track.
- `solutions/` - runnable Python files. Try the exercises first, then compare.

Lessons 01-05 share two helper files in `common/`: `fdata.py` (loading, geometry, scoring) and `pairs.py` (candidate airports and pair features, lessons 04-05). Lessons 06-09 have their own helper, `06-first-neural-network/solutions/common.py`.

## Setup (free tools only)

You need Python 3 and these packages: **pandas, numpy, matplotlib, scikit-learn** (lessons 01-05) and **PyTorch** (lessons 06-09). Pick one of the two ways.

### Option A: your own computer

```bash
python3 -m venv ~/ft-ml            # a separate environment for the course
source ~/ft-ml/bin/activate         # on Windows: ~/ft-ml/Scripts/activate
pip install pandas numpy matplotlib scikit-learn jupyter
pip install torch                   # for lessons 06-09; the CPU version is enough
```

If `pip install torch` does not work on your machine, use the install selector on pytorch.org.

Run a solution from its folder:

```bash
cd wip/research/course/02-baselines/solutions
python lesson02_baselines.py
```

The scripts find the data by themselves: from a `solutions/` folder, the data is at `../../../../model/data/` (four levels up is `wip/`, then `model/data/`). Plots and result tables go to an `out/` folder next to the script.

Or open a notebook (`jupyter notebook`) and work the exercises cell by cell.

### Option B: Google Colab (nothing to install)

Colab (colab.research.google.com) gives you a free Python notebook in the browser with pandas, numpy, matplotlib and scikit-learn ready to import. Check PyTorch with `import torch`; if any import fails, run `!pip install <name>` in a cell.

**Getting the data into Colab.** The files are small (train 6.0 MB, val 1.1 MB, test 1.7 MB, the lookup tables 0.2 to 2.4 MB each).

1. On your computer, make one zip with the data and the course helpers:
   ```bash
   cd wip
   zip -r ft-course.zip model/data/*.csv model/data/*.csv.gz research/course
   ```
2. In Colab, open the **Files** panel (folder icon on the left), click **Upload**, pick `ft-course.zip`.
3. In a cell:
   ```python
   !unzip -q ft-course.zip -d /content/wip
   import os, sys
   os.environ["FT_DATA"] = "/content/wip/model/data"   # where fdata.py looks first
   sys.path.append("/content/wip/research/course/common")
   import fdata
   train = fdata.load_split("train")
   print(len(train))   # 121656
   ```
4. To run a whole solution file: `!cd /content/wip/research/course/02-baselines/solutions && python lesson02_baselines.py`

Uploaded files disappear when the Colab session ends. To keep them, put the zip in your Google Drive and mount it:

```python
from google.colab import drive
drive.mount("/content/drive")
!unzip -q /content/drive/MyDrive/ft-course.zip -d /content/wip
```

### Speed

Lessons 01-02 run in seconds to about two minutes. Lessons 03-05 train tree models and take 5-20 minutes each on a laptop or a free Colab CPU; to keep them short they use every 4th row of each training plane (rows of one plane, 75 seconds apart, are near-copies). Every lesson says when it subsamples.

If tree training is suddenly 10x slower, another heavy program (for example a PyTorch run) is probably fighting for the CPU. Start Python with `OMP_NUM_THREADS=2` (`OMP_NUM_THREADS=2 python lesson03_models.py`) or run one thing at a time.

## Rules for the whole course

1. **Never use `t_to_land_min` as a feature.** It comes from the future (lesson 01 shows how much it leaks). Use it only to slice results.
2. **Never use `hex` or `split` as a feature.** `hex` lets a model memorise planes.
3. **Evaluate on val. Touch test once, at the very end (lesson 08).** Every choice you make while looking at val (a cone width, a feature, a model size) bends the val score a little in your favour. Test is your one clean measurement.
4. **Compute counts from train only** (airport popularity, the airline's favourite airports). Lesson 05 goes one step further and computes them out-of-fold for train rows.
5. **Write down every number with how you got it** (which split, which rows, which subsample). The tables in the lessons do exactly that.

## Scoreboard so far (val, 48,915 rows, 1,383 planes)

All scores below were (measured on an older, smaller version of the data: train 121,656 rows, val 22,082 rows, 801 planes; rerun to get current numbers). Use the table to see the order of the models, not as exact targets for your own runs.

| lesson | model | top-1 | top-3 |
|---|---|---|---|
| 02 | always the most common destination | 4.4% | 13.7% |
| 02 | the airline's favourite destination | 25.8% | 37.6% |
| 02 | nearest airport ahead (+-20 deg, 508 train destinations) | 34.3% | 55.2% |
| 02 | big airport ahead (+-20 deg, all 3,245 airports) | 42.0% | 59.2% |
| 02 | big + airline airport ahead (+-60 deg) | 53.3% | 74.1% |
| 03 | logistic regression + airline/type/origin one-hot | 36.4% | 50.9% |
| 03 | gradient-boosted trees, numbers only | 59.4% | 70.5% |
| 04 | trees + physics, hub, rule and airport-distance features | 64.5% | 73.3% |
| 05 | softmax over 30 candidate airports, linear scores | 70.7% | 87.2% |
| 05 | softmax over 30 candidate airports, tree scores | **79.4%** | **90.5%** |

Lessons 03-05 train on every 4th row of each train plane. Lessons 03-04 predict the top 100 destinations + OTHER (78.7% of val rows have a top-100 label); lesson 05's candidate set contains the true airport for 94.8% of val rows. Some knobs (cone widths, weights) were picked on val, so these numbers are a little optimistic; lesson 08 gives the honest test score.

Lessons 06-09 continue this table with neural networks.

## Known limits of the data (read DATA.md)

- Short recordings (see DATA.md for the current list of recordings): about 17 minutes on 2026-12-10 and about 2 hours each on 2026-12-11 and 2026-12-12, mostly US night and European morning. Val and test are later time blocks of the same few days, so scores on them are optimistic compared with "any plane, any day". The test block is mostly the last recording, so test scores are a bit optimistic.
- Labels are the airport we saw the plane land at; close neighbours (CVG/LUK, London, New York, LA airports) get mixed up sometimes. 100% is not possible.
- Only planes we saw landing are in the data; long over-sea flights are rare.
