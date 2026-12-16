# Lesson 06 – Your first neural network (PyTorch)

> Scores, recalls and row counts measured by this lesson's solutions are marked as: (measured on an older, smaller version of the data; rerun to get current numbers). Dataset sizes quoted in the text (rows, planes, destinations) are current: train 678,653 rows / 9,250 planes / 589 destinations; val 103,187 / 1,986 / 387; test 86,109 / 1,956 / 315.
> The score tables and the numbers in the text below are all (measured on an older, smaller version of the data; rerun to get current numbers).

**Goal.** Train a neural network that reads one snapshot of a plane (one row) and gives a probability for every destination airport. You will build it in two steps:

1. A plain **MLP** (multi-layer perceptron) on the snapshot numbers. It works, but it is weak, and you will see exactly why.
2. An **airport-aware network** that knows where the 508 airports are. It is a small change to the code, and it uses the same inputs, but on your validation set it goes from about 50 % to about 70 % top-1.

Both models only use inputs that the browser app can compute. That matters in lesson 09, when you ship the model.

Code: `solutions/common.py` (data, features, models, training loop) and `solutions/train_mlp.py` (the script you run). Lessons 07–09 import `common.py`, so read it once from top to bottom.

```
cd wip/research/course/06-first-neural-network/solutions
pip install --user torch pandas numpy      # once
python3 train_mlp.py --no-emb --weights 0                  # plain MLP -> out/mlp.pt (35-65 s here)
python3 train_mlp.py --arch geo --no-emb --frac 0.35       # airport-aware network -> out/geo.pt (7-8 min here)
```

The data is read from `../../../../model/data/` (the `wip/model/data` folder), relative to the `solutions` folder.

---

## 1. Which inputs, and why only these

The app will run your model on a live plane in the browser. The browser has to compute every input itself, so the model may only use names from the **model contract** (`MODEL_CONTRACT.md`, also listed in lesson 09):

| input | what it is |
|---|---|
| `lat`, `lon`, `alt_ft`, `gs_kt`, `vrate_fpm` | position, altitude, ground speed, vertical rate |
| `sin_track_now`, `cos_track_now` | the current heading, as two numbers (see below) |
| `sin_track_avg5`, `cos_track_avg5` | the 5-minute average heading, as two numbers |
| `turn_rate` | degrees per minute, + = turning right |
| `track_avg5_missing`, `turn_rate_missing` | 1 when that value is empty (first fix of a plane) |
| `has_origin` | 1 when we saw the take-off |
| `airline_idx`, `aircraft_type_idx` | the airline and aircraft type as a number (an index into a list) |

That is $F = 15$ inputs. `flight_no`, `origin` as a code, the time of day and anything you invent are **not** in the contract. If you want them later, the app has to learn to compute them first (a contract change). `t_to_land_min` is never an input: it comes from the future.

### Angles: why sin and cos

A heading of 359° and a heading of 1° point almost the same way, but as numbers they are 358 apart. A network would think they are very different. The fix is to put the angle on a circle:

$$
s = \sin\left(\theta \cdot \tfrac{\pi}{180}\right), \qquad c = \cos\left(\theta \cdot \tfrac{\pi}{180}\right)
$$

Now 359° gives $(s, c) \approx (-0.017, 0.9998)$ and 1° gives $(0.017, 0.9998)$: close, as they should be. North is $(0, 1)$, east is $(1, 0)$.

### Missing values

`track_avg5` and `turn_rate` are empty for about 3.5 % of train rows (the first fix of a plane). The browser runtime replaces a missing value by the training **mean**, which becomes exactly 0 after normalisation. We do the same in training (`normalise()` in `common.py`), and we also give the network a flag (`track_avg5_missing = 1`) so it can learn that "0" here means "unknown", not "average".

Rule: **train the model on inputs built exactly the way the app will build them.** Any difference between training and the app ("training/serving skew") quietly costs accuracy.

### Normalisation

Altitude is in the tens of thousands, a sine is between −1 and 1. Gradient descent works much better when every input has a similar size. For each input column $j$:

$$
z_j = \frac{v_j - \mu_j}{\sigma_j}
$$

where $\mu_j$ and $\sigma_j$ are the mean and standard deviation **on the train split only**. Computing them on val or test too would let information from those sets leak into training. The two index columns are not scaled (we store $\mu = 0$, $\sigma = 1$ for them) because they are labels for a lookup, not amounts.

## 2. Categories: embeddings

`airline` (DLH, UPS, ...) and `aircraft_type` (A320, B763, ...) are categories, not amounts. "Airline number 37" is not "more" than airline number 36. Two ways to feed them:

- **One-hot**: a column per airline, 1 for the right one. 155 airlines → 155 columns.
- **Embedding**: a small table of learned vectors, one row per category. Airline $k$ becomes the vector $e_k \in \mathbb{R}^{16}$. The network learns these vectors during training, so airlines that behave alike end up with similar vectors.

`build_vocab()` keeps a category only if it was seen on at least 3 different planes in train. Everything else maps to index 0, `<unk>` (unknown). Because rare airlines all share index 0, the `<unk>` vector gets trained too, so the model knows what to do with an airline it has never seen. The same list (the **vocab**) goes into `dest.json` in lesson 09, so the browser uses the same numbers.

## 3. The network

An MLP is a stack of layers. One layer takes a vector $h$ and computes

$$
h' = \mathrm{ReLU}(W h + b), \qquad \mathrm{ReLU}(u) = \max(0, u)
$$

where the weights $W$ and bias $b$ are learned. Our MLP:

```
x (15) -> [13 numbers | airline embedding (16) | type embedding (8)]  = 37 numbers
       -> Linear 37->256, ReLU, Dropout
       -> Linear 256->256, ReLU, Dropout
       -> Linear 256->508   = one score ("logit") z_c per destination c
```

**Softmax** turns the 508 scores into probabilities that add up to 1:

$$
p_c = \frac{e^{z_c}}{\sum_{k=1}^{C} e^{z_k}}
$$

**Loss.** For a row whose true destination is $y$, the cross-entropy loss is

$$
L = -\log p_y
$$

If the model gives the right airport probability 0.9, the loss is 0.105. If it gives 0.01, the loss is 4.6. Training changes the weights to make the average loss small.

**Dropout** sets a random share of the hidden numbers to 0 during training only. It stops the network from leaning on one exact pattern. `model.eval()` turns it off. Forgetting this before export is a classic bug.

## 4. The training loop

`train_loop()` in `common.py` does this, epoch after epoch:

1. Shuffle the train rows and cut them into mini-batches of 512.
2. For each batch: compute the logits, the loss, the gradients (`loss.backward()`), and take one step of the AdamW optimiser (`opt.step()`).
3. After the epoch, compute the loss on **val**.
4. **Early stopping:** keep a copy of the weights with the best val loss. If val loss has not improved for `patience` epochs, stop and go back to the best copy.

Rows whose destination never appears in train (2.1 % of val rows) cannot be predicted. They are left out of the loss and counted as wrong in the accuracy.

`--frac 0.35` uses a fresh random 35 % of the train rows each epoch. One plane gives about 35 rows, 75 seconds apart, which are almost copies of each other, so a third of them per epoch loses little and is three times faster.

## 5. Class weights for the long tail

CDG has 7,810 rows and 79 airports have 20 rows or fewer (measured on an older, smaller version of the data; rerun to get current numbers). With plain cross-entropy the model learns that "probably a big airport" is a safe bet. Class weights make mistakes on rare airports cost more:

$$
L = -w_y \log p_y, \qquad w_c = \min\left(\left(\frac{n_{\max}}{n_c}\right)^{q},\ 10\right)
$$

where $n_c$ is the number of train rows of airport $c$. $q = 0$ means no weights, $q = 0.5$ the square root, $q = 1$ full inverse frequency. The cap of 10 stops a 3-row airport from dominating. `--weights q` sets $q$.

Try it, but **measure** it. On this data it did not help (section 6).

## 6. What happened on your data

All numbers below were measured on the **val** split (48,915 rows, 1,383 planes) with the commands shown. Each was run on a shared, busy 4-core CPU (2 threads per run), so your times will differ. "Mean of 3 seeds" means the same command with `--seed 0`, `1`, `2`.

**Plain MLP** (`--arch mlp`, default learning rate 0.002, dropout 0.1):

| setting | val top-1 (3 seeds) | val top-3 (3 seeds) | best epoch |
|---|---|---|---|
| with embeddings, $q = 0.5$ | 0.377, 0.362, 0.396 | 0.554, 0.553, 0.546 | 1 |
| smaller embeddings (4/4), vocab min 20 planes, $q = 0.5$ | 0.332, 0.328, 0.344 | 0.525, 0.530, 0.511 | 1 |
| no embeddings, $q = 0.5$ | 0.423, 0.402, 0.433 | 0.678, 0.677, 0.679 | 5–6 |
| **no embeddings, $q = 0$** | **0.508, 0.495, 0.498** | **0.712, 0.713, 0.710** | 5–6 |

The "always CDG" baseline gets 0.044 on val. Compare with your lesson 02–03 baselines and logistic regression.

Three surprises worth understanding:

1. **Embeddings made it worse.** With embeddings, the best val loss came after the *first* epoch and then train loss kept falling while val loss rose: classic **overfitting**. Airline + aircraft type + position is almost a fingerprint of one flight, and with only 6,131 planes in train the network memorised flights instead of learning geography. Smaller embeddings did not fix it.
2. **Class weights cost top-1 and bought nothing.** Without weights top-1 rose from about 0.42 to about 0.50, and the average recall per airport stayed the same (about 0.31 in both). So weighting just moved mistakes around.
3. **Seeds matter.** The same command moves by up to 3 points between seeds. Val has 1,383 planes, not 48,915 independent rows. Lesson 08 turns this into an error bar.

### Why the plain MLP is weak

Lesson 08 slices accuracy by minutes to landing. For the best plain MLP: 0.63 top-1 at 2–10 minutes before landing, 0.34 at 60–90 minutes. A plane 5 minutes out, low and descending, should be easy. Why only 63 %?

The MLP only sees `lat` and `lon` as two numbers. To answer "LHR", it has to learn from data that a small patch of the map plus a heading means LHR, separately for each of 508 airports, from about 6,000 planes. Its most common mistakes are neighbours: MXP vs BGY, ORY vs CDG, OAK vs SFO, LGW vs LHR. It knows the region but not the airport.

## 7. Part 2 – a network that knows where the airports are

You already know where the airports are (`airports_in_labels.csv`). So do not make the network learn the map: **give it the map.** For every candidate airport $c$, compute inside the network:

- the distance $d_c$ from the plane to $c$, and
- the angle $\alpha_c$ between the plane's track and the direction to $c$ (0 = straight ahead).

Then one small shared network scores every (plane, airport) pair from these numbers plus a summary of the plane (altitude, vertical rate, speed, embeddings). Each airport also gets one learned number $b_c$ (its popularity):

$$
z_c = g\big(d_c,\ \cos\alpha_c,\ \sin\alpha_c,\ \text{plane summary}\big) + b_c
$$

This is the candidate-scoring idea from lesson 05, built into the network. Because $g$ is shared by all airports, what it learns at CDG ("low, descending, 15 nmi ahead → very likely") also works at a small airport with 20 rows.

**The geometry** (all in `GeoDestNet.pair_features`). With latitude $\varphi$ and longitude $\lambda$ in radians, a point on the unit sphere is

$$
\mathbf{p} = (\cos\varphi\cos\lambda,\ \cos\varphi\sin\lambda,\ \sin\varphi)
$$

The straight-line (chord) distance $\lVert \mathbf{p} - \mathbf{a}_c \rVert$ times 3,437.75 (nautical miles per radian, because 1 nmi is one minute of arc) is the distance in nmi. The chord is $2\sin(\delta/2)$ for a great-circle angle $\delta$, so it is 0.4 % short at 1,000 nmi and 1.4 % short at 2,000 nmi, which is fine here. It avoids the precision trouble of `acos` for short distances in float32. The direction to the airport, as east and north parts:

$$
e_c = \cos\varphi_c \sin(\lambda_c - \lambda), \qquad
n_c = \cos\varphi \sin\varphi_c - \sin\varphi \cos\varphi_c \cos(\lambda_c - \lambda)
$$

With the track as $(s, c) = (\sin\theta, \cos\theta)$ and $r = \sqrt{e_c^2 + n_c^2 + 10^{-6}}$:

$$
\cos\alpha_c = \frac{e_c s + n_c c}{r}, \qquad \sin\alpha_c = \frac{e_c c - n_c s}{r}
$$

The $10^{-6}$ fades the angle to 0 within about 3 nmi of an airport, where "direction" means nothing. Without it, a plane right above an airport made the output jump on tiny rounding differences. The network gets these for both `track_now` and `track_avg5`, plus $d_c/500$ and $\log(1 + d_c/10)$.

The inputs are still the 15 contract features. The airport coordinates are constants stored inside the model, so the browser does not need to know about them. The network has only 25,057 weights without embeddings (34,369 with them), against 176,288 for the plain MLP without embeddings.

**Results** (val, `--arch geo --frac 0.35 --epochs 15 --patience 3`, seed 0, one run each):

| setting | val top-1 | val top-3 | val top-5 | recall per airport | best epoch (of max 15) | weights |
|---|---|---|---|---|---|---|
| with embeddings, $q = 0.5$ | 0.710 | 0.867 | 0.913 | 0.667 | 14 | 34,369 |
| with embeddings, $q = 0$ | 0.717 | 0.876 | 0.918 | 0.651 | 11 | 34,369 |
| **no embeddings, $q = 0.5$** (exported in lesson 09) | 0.728 | 0.882 | 0.921 | 0.680 | 13 | 25,057 |
| no embeddings, $q = 0$ | 0.732 | 0.881 | 0.924 | 0.651 | 13 | 25,057 |

Compare with the best plain MLP: top-1 about 0.50, top-3 0.71, recall per airport about 0.31. All four airport-aware versions land within about 2 points of each other, which is inside the seed noise, so the choice between them is not settled by these runs. Without embeddings it was at least as good, with fewer weights and no vocab to ship, so that is the one used in lessons 08 and 09. Class weights no longer change top-1 much. A likely reason: $g$ is shared by all airports, so rare airports already benefit from what the network learns at common ones. Recall per airport more than doubles (0.65–0.68 against about 0.31). The best epoch was 11–14 of at most 15, so a longer run would probably gain a little more.

Lesson 08 shows where the gain comes from: at 2–10 minutes before landing the airport-aware network is right on 92 % of val rows, against 63 % for the plain MLP.

## 8. What to take away

- Build training inputs exactly the way the app will build them: same names, same missing-value rule, same mean and std.
- Watch train loss *and* val loss. When train goes down and val goes up, you are memorising.
- Every "improvement" (embeddings, class weights) has to earn its place on val. Two of them did not here.
- The biggest gain came from **structure**, not from size: telling the network where the airports are beat a network with seven times as many weights.

Next: lesson 07 asks whether the last few minutes of the track help more than the 5-minute summary features.
