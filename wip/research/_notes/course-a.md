# course-a: ML course lessons 01-05 + README

## Produced
- `course/README.md` - overview, 9-lesson schedule (~16-18 evenings over 3 weeks), setup (local venv or Colab), getting the data into Colab (zip + upload, or Google Drive), course rules, val scoreboard for lessons 02-05.
- `course/common/fdata.py` (loading with `keep_default_na=False`, haversine, bearing, destination point, top-k scoring) and `course/common/pairs.py` (out-of-fold label counts, candidate generator, projected touchdown point, 27 pair features).
- `course/01..05-*/` each with `lesson.md`, `exercises.md`, `solutions/*.py`. Every number in the lesson texts was printed by those scripts on the current data (raw logs in `/home/claude/scratch/course-a/run0*.txt`).

## Path note
The brief said `../../../model/data/` from `NN-*/solutions`; that path does not exist. The correct one is `../../../../model/data/` (verified). `fdata.find_data_dir()` resolves it from the file location, or uses `$FT_DATA` (Colab).

## Key numbers (val, 22,082 rows)
| model | top-1 | top-3 |
|---|---|---|
| most common destination | 4.4% | 13.7% |
| airline favourite (planes / rows counted) | 25.8% / 27.8% | 37.6% / 39.2% |
| nearest airport ahead +-20 deg (416 train dests / 450 label list / all 3,245) | 34.3 / 33.4 / 24.9% | 55.2 / 55.5 / 45.0% |
| big airport ahead +-20 deg, d/(n+1)^0.5 | 42.0% | 59.2% |
| big + airline airport ahead +-60 deg | 53.3% | 74.1% |
| logistic regression + one-hot (top100+OTHER) | 36.4% | 50.9% |
| HGB numbers only (top100+OTHER) | 59.4% | 70.5% |
| HGB + lesson-04 row features | 64.5% | 73.3% |
| softmax over 30 candidates, linear (numpy) | 70.7% | 87.2% |
| softmax over 30 candidates, HGB pair scorer | 79.4% | 90.5% |
Candidate recall (k=30, any direction): 94.8%.

## Findings worth knowing
- Leakage: `airports_in_labels.csv` includes val/test-only destinations (small leak if used as a candidate list). Candidate generator / count features must be out-of-fold for train rows: leaky train recall 94.8% vs honest 91.6%; leaky training gave 78.6% vs 79.4% on val.
- HGB multiclass with `l2_regularization=0` blows up on this data (0.8% top-1); use `l2_regularization=1.0`.
- HGB native categories (airline/type/origin) made trees worse (59.4% -> 54.0%): overfitting.
- Thinning train to every 4th row per plane costs ~0.3 points (59.4 vs 59.7 on all rows).
- Candidate model is over-confident (mean top prob 0.841 vs accuracy 0.794) - for lesson 08.
- `pd.read_csv` default turns Namibia's country code "NA" into NaN (8 airports).

## Limits
- Lessons 03-05 subsample train (stated in each lesson). Cone widths and weights were tuned on val. Test never touched.
- Runtimes were measured while another helper trained PyTorch models on the same 4 CPUs; with `OMP_NUM_THREADS=2` HGB hung once under contention, so runs used `OMP_NUM_THREADS=1` (README mentions this).
- The 25%-harder exercises have no solution files.
- Scripts were run as `python3 -P` (not `-I`, which hides the `pip --user` packages); they read only the repo's CSV data.
