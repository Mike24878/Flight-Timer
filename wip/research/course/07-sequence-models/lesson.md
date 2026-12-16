# Lesson 07 – Sequence models: using the last minutes of the track

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Question.** Each row only has a short summary of the past (`track_avg5`, `turn_rate`). Would the network do better if it saw the actual last few fixes: the path the plane drew, how its altitude and speed changed? You will rebuild short sequences from the rows, feed them to a small **GRU** (a recurrent network) or a **1-D convolution**, and compare with lesson 06 using the same script and the same settings.

Code: `solutions/sequences.py` (building sequences, leakage checks) and `solutions/train_seq.py` (training and comparison).

```
cd wip/research/course/07-sequence-models/solutions
python3 train_seq.py --seq none              # snapshot only (the lesson 06 airport-aware net, hidden 128)
python3 train_seq.py --seq gru               # + GRU over the last 8 fixes
python3 train_seq.py --seq gru --steps 16
python3 train_seq.py --seq conv
```

## 1. Rebuilding sequences from the rows

The data has one row per plane per fix, about 75 seconds apart. Rows of the same plane, sorted by `time_utc`, are its track. To get "the last N fixes before this row":

1. Sort by `hex`, then `time_utc` (`common.load` does this).
2. Cut the rows into **flight segments**. A new segment starts when `hex` changes, when `callsign` changes, or when there is a gap of more than 10 minutes. One `hex` is one airframe, and an airframe can fly two legs in the recording (527 train planes have more than one destination). Train has 6,131 planes but 4,250 segments.
3. For the row at position $i$ in its segment, take rows $i - N + 1, \dots, i$ of the **same segment**. If the segment is shorter, pad on the left with zeros and a `valid = 0` flag.

Each step of the sequence gets the 13 normalised snapshot numbers of that fix, plus:

- `dt_10min`: how long ago, in units of 10 minutes ($\ge 0$),
- `dnorth_100km`, `deast_100km`: where that fix was relative to the plane now,

$$
\Delta_{\text{north}} = \frac{111.2\,(\varphi_j - \varphi_i)}{100}, \qquad
\Delta_{\text{east}} = \frac{111.2\,(\lambda_j - \lambda_i)\cos\varphi_i}{100}
$$

(in units of 100 km; 111.2 km per degree of latitude),

- `valid`: 1 for a real fix, 0 for padding.

Relative positions make the shape of the path the same wherever it is on the map.

## 2. Leakage traps (read twice)

Rebuilding sequences is where leakage sneaks in. Each of these would make val look better than real life:

| trap | why it leaks | what `sequences.py` does |
|---|---|---|
| splitting flights with `label` (e.g. group by hex + label) | the label is the answer; a split at the label change tells the model "the destination is different now" | splits by hex, callsign and time gap only |
| `shift(-1)`, `rolling(center=True)`, `bfill()` | these pull in **later** fixes | only looks back: lag $0 \dots N-1$ |
| sorting all rows by time, then a rolling window | the window crosses into other planes | windows stay inside one segment |
| using `t_to_land_min` to order or cut sequences | it is the future | never used |
| mean/std computed on train + val | val statistics leak into training | lesson 06 `mean`/`std` (train only) |

`check_no_leakage()` does not trust the code above it. For every row and every step it asserts: the fix is from the same segment, the same `hex`, and **not later** than the row. Both scripts call it before training, and they stop if it fails.

**A real bug from writing this lesson.** The first version computed minutes as `df.t.astype("int64") / 6e10`, which assumes pandas stores times in nanoseconds. pandas 3 stored these in microseconds, so every `dt` was 1,000 times too small. Nothing crashed and the leakage checks passed (they compare times, not sizes). It showed up only when printing one sequence: the steps should be 75 s apart (0.125 in units of 10 minutes) and were not. `minutes()` now uses `.dt.total_seconds()`, which works for any unit. Print one example of every input you build.

The app sees the plane live, so "the last 8 fixes" is something it could know in real time. Under the current model contract (v1), though, the app only passes snapshot features. See section 5.

## 3. The models

**GRU.** A recurrent network reads the sequence one step at a time and keeps a memory vector $h_t$:

$$
h_t = \mathrm{GRU}(h_{t-1}, s_t)
$$

where $s_t$ is the step's features. Inside, gates decide how much of the old memory to keep and how much to replace. After the newest fix, $h_N$ summarises the last $N$ fixes in 32 numbers. An LSTM is a close cousin with an extra memory cell and one more gate; for sequences this short, either is a reasonable first choice (exercise 5 swaps one for the other).

**1-D convolution.** A filter of width 3 slides along the time axis and looks for local patterns, such as "turning and descending". Two such layers, then the maximum over time (padding steps are pushed to $-10^4$ first so they can never win).

**Joining with the snapshot model.** The 32 numbers go into the plane summary of the lesson 06 airport-aware network (`WithSequence`), next to everything the snapshot model already gets. Everything else is unchanged: same classes, same inputs, no embeddings, class weights $q = 0.5$, same training loop and seed, early stopping on val loss with patience 3. To keep runs short on a shared CPU, every run here got the same small budget: at most 8 epochs, each on a random 25 % of the train rows (`--epochs 8 --frac 0.25`, the script defaults). With more epochs all of them would likely score a bit higher. `--seq none` trains exactly the same network without the sequence, so the comparison is fair.

## 4. What happened on your data

Measured on val with the commands at the top (one seed each; in lesson 06 the same command moved by 1 to 3 points between seeds, so treat smaller differences as noise):

| model | val top-1 | val top-3 | best val loss | top-1, row is 1st fix of its flight (816 rows) | 2nd–4th fix (2,435) | 5th–8th fix (3,180) | 9th fix or later (15,651) |
|---|---|---|---|---|---|---|---|
| snapshot only (`--seq none`) | 0.713 | 0.871 | 1.054 | 0.516 | 0.571 | 0.642 | 0.760 |
| + GRU, last 8 fixes | 0.716 | 0.872 | 1.023 | 0.520 | 0.566 | 0.643 | 0.764 |
| + GRU, last 16 fixes | 0.708 | 0.870 | 1.030 | 0.518 | 0.561 | 0.631 | 0.756 |
| + 1-D conv, last 8 fixes | 0.706 | 0.867 | 1.026 | 0.504 | 0.553 | 0.621 | 0.758 |

What this says:

- **No clear gain.** The best sequence model (GRU, 8 fixes) is 0.2 points above the snapshot model in top-1 and 0.1 in top-3, far inside the 1–3 point seed spread. The 16-fix GRU and the 1-D conv are slightly *below* it, also inside the noise. Validation loss is a little lower with a sequence (1.023 against 1.054), so the GRU makes the probabilities slightly better without changing the top answer.
- **The early rows are the hard part, and history cannot help them.** A row that is the first fix of its flight has no past at all (51.6 % top-1 for the snapshot model, against 76.0 % for rows with 8 or more earlier fixes). Rows with a long history are already good from the snapshot.
- **The summary features already carry the history.** `track_avg5` and `turn_rate` say most of what the last 5 minutes of a track say about the destination. The airport-aware network turns that into "which airports are ahead", which is the part that matters.
- All four runs stopped at the 8-epoch cap with val loss still falling, so these are short runs. A fair longer test (exercise 6, with 2–3 seeds each) could still find a small gain. It would have to be clearly bigger than the seed spread to be worth a contract change.

## 5. Can you ship it?

Not with contract v1. The app's runtime computes the 15 snapshot inputs listed in lesson 09 and nothing else. A sequence model needs the last N fixes of the plane, with `dt`, relative position and the snapshot numbers per step, as a second input of shape `[batch, N, D]`. That would be **contract v2**, and it is a change to the app first (the app tracks the plane live, so it has the fixes). Before you ask for it, the gain on val must be clearly bigger than the seed spread.

## 6. Take-aways

- Rebuild sequences per flight segment, look only backwards, and **assert** it in code.
- Use the same script, settings and seed for the baseline and the new model, or the comparison means nothing.
- Short summary features (`track_avg5`, `turn_rate`) already carry much of what the last few minutes say. Check what is left before adding complexity.
