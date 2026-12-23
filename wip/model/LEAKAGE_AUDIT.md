> **Update 2026-12-19 (dataset rebuilt with sweeps9 and the local-flight rule).** The dataset is now 944,092 rows (train 748,358 / val 124,146 / test 71,588; 13,862 planes; 627 destinations). The audit text below still describes the 791,598-row data and is not rewritten; its scripts are not in the repo, so the numbers below were recomputed with fresh, simple scripts using the same definitions (they reproduce the older 12-16 figures exactly for the callsign and after-test-start numbers). Conclusions are unchanged, but several effects got bigger:
> - Callsign memory (conclusion 1): test 34.2% of rows seen in train, 88.6% right, 30.3 points; val 25.1% seen, 76.2% right, 19.1 points. Test is now about 11 points easier than val by this alone (flights: 29.4% of test flights and 24.0% of val flights have the callsign in train).
> - Split (conclusion 2): 23.2% of train rows are timestamped after the first test row (4,168 of 9,744 train planes); 5,319 of 21,941 train flights land after the first test landing (24.2%). Test landings now start 2026-12-15 04:42 UTC; landing ranges: train 12-10 16:28 to 12-19 16:48, val 12-14 16:28 to 12-19 16:48, test 12-15 04:42 to 12-19 16:48. Test has 21,454 rows (30%) and val 8,235 from the 12-19 recording, from planes whose first landing was earlier. Still no plane in two splits (0 hex in common, rechecked).
> - Label list (conclusion 3): `airports_in_labels.csv` has 627 airports, 27 are not a train label. Test labels not seen in train: 16 airports, 486 of 71,588 rows (0.68%); val: 14 airports, 515 of 124,146 rows (0.41%). Popularity prior: top-20 by all-split counts cover 35.2% of test rows, top-20 by train counts only 31.2% (it was 34.5% vs 33.6%); the top-5 are the same set (8.8%). So the all-split list now gives a prior about 4 points better on test than the train-only list; use a train-only list.
> - Hub table (section 1), hub1 == label on rows: train 19.2%, val 15.9%, test 21.7% (top-3: 32.4% / 29.9% / 33.6%). Before it was 19.8 / 15.2 / 18.9 and test was not above train; now test is 2.5 points above train. The hub table uses no labels (checked again on the `airlines.csv` rebuilt 2026-12-23: train 19.2% / top-3 32.4%; val 15.9% / top-3 29.9%; test 21.7% / top-3 33.7%), so this is a different mix of airlines and routes in test, not a leak, but the old sentence "test is not higher than train" no longer holds.
> - `origin` known (section 3): train 27.5%, val 24.7%, test 14.6% of rows. After the local-flight rule no row has `origin == label` (before: 1.5% of rows with an origin).
> - Route lookups (section 2): any lookup covers 20% of train rows, 27% of val and 12% of test (the lookups are still all from 2026-12-10).
> - conditions.csv.gz (section 6): now 93 airports and 2,975 polls; some airport polled within the previous hour for 48% of train rows, 99.2% of val and 99.9% of test (the 12-16 audit said 36% / 97% / 99.9%, counted a little differently; the same count on the 12-16 data gives 43% / 98% / 99.96%). Joined on the label airport only: 29% / 60% / 64%.
> - Not recomputed: section 5 (course scripts; they read the new CSVs but the file:line facts do not depend on the data) and the nearest-airport-ahead baseline numbers in section 1.

> Written by a helper agent on 2026-12-16 against the 791,598-row dataset; scripts are not in the repo. Spot-checked afterwards: no plane in two splits (confirmed), 36.5% of train rows after the test block starts (confirmed), test callsign memory 26.5% seen / 89.4% right / 23.7 points (confirmed). For val the recheck gives 16.8% seen / **71.6%** right / **12.1** points, not 81.1% / 13.7 as written below (the counting differs; treat the val figure as about 12-14 points). Conclusions are unchanged.

# Leakage audit: Flight Timer destination dataset

Numbers come from the helper agent's scripts (not kept in the repo).
Data checked: wip/model/data/{train,val,test}.csv.gz (791,598 rows) and the lookup tables.

## Conclusions first

No severe leak was found. The row features, the split by plane, the hub table and the course solutions are clean.
Five things can still make a test score look better than it is, or make train and test different. In order of size:

1. MEDIUM, evaluation inflation (not a leak): flight-number memory is much stronger on test than on val.
   26.5% of test rows (20.9% of test flights) have a callsign that is also in train, and the train modal destination
   for that callsign is right 89.4% of the time. That is about 23.7 top-1 points that any model with `airline` +
   `flight_no` can get by memory alone. On val it is only 16.8% of rows x 81.1% = 13.7 points. So test is about
   10 points "easier" than val for this reason alone. This is a real regularity (daily flights) and fine to use, but
   report the score separately for callsign-seen and callsign-unseen rows, or the test number is not comparable to val.
2. MEDIUM, split design: "time blocks" are not clean. The split is by plane, by the plane's EARLIEST landing
   (make_dataset.mjs:63-66). 59% of train planes fly more than one flight, so train contains later flights.
   3,331 train flights (19.1%) land after the first test landing; 36.5% of train rows are timestamped after the test
   block starts (4,694 of 9,054 train planes). No plane is in two splits, so this is not a row leak, but "train on the
   past, test on the future" is not true. Same-hour airport state (runway in use, weather, ground stops) is in both.
3. LOW, label-derived selections: three artefacts are chosen using labels from ALL splits:
   `airports_in_labels.csv` (617 airports, count_rows over all splits), `airports.csv: in_labels` (same 617), and the
   80 airports polled for `conditions.csv.gz` (chosen by all-split `count_rows`, record_conditions.mjs:8). Real size of
   the effect is tiny (details in section 1) but it should not be used as a candidate filter or feature.
4. LOW, `conditions.csv.gz` is not safe to join yet (section 6): only 88 airports (2.7% of the 3,245 candidates),
   and covers 36% of train rows but 97% of val and 99.9% of test. No code joins it today, so nothing leaks now.
5. LOW, route lookups (section 2) are legitimate for the app but cover only 5% of test rows in this data.

What is clean (checked with numbers): `origin` and `track_avg5`/`turn_rate` use only past fixes (section 3); no plane is
in two splits (section 4); hub tables do not use labels and are not stronger on test (section 1); no course solution
fits anything on val/test or feeds t_to_land_min to a model except the two deliberate demos (section 5).

## 1. Lookup tables built from our own recordings

| Table / column | How computed (file:line) | Uses labels? | Uses val/test? |
|---|---|---|---|
| airlines.csv `hub1..3`, `hub*_share`, `n_routes` | make_features.mjs:165-188. Route sets from adsbdb.jsonl.gz, routeset.jsonl.gz, flights.json.gz `f.db` (line 168-170); OpenFlights routes.dat fallback (171). Line 170 comment: `f.land / f.takeoff` (the observed labels) are NOT used. | No | Only indirectly: route lookups exist for callsigns seen on 2026-12-10 16:26-16:43. |
| airlines.csv `fleet_seen`, `fleet_seen_types` | make_features.mjs:175-179, train rows only | No | No. Verified: equals the train hex count for 100% of airlines. |
| airlines.csv research columns (official_hubs, fleet_size, alliance...) | merge_research.mjs, from ../research/*_sourced.csv (web sources) | No | No |
| airports_in_labels.csv `count_rows`, `count_planes` | make_dataset.mjs:104-110, counts over ALL splits | YES | YES (all splits) |
| airports.csv `in_labels` | make_features.mjs:115-118, from airports_in_labels.csv | YES | YES |
| airports.csv `row_reason` contains "labels" | merge_research.mjs:111 (`addRowIf ... || true`); research rows were picked from airports_in_labels.csv (research/_notes/airports-traffic.md:6) | YES | 450-airport snapshot, all 450 are train labels |
| airports.csv `pax_annual` etc. | research for label airports first | missingness reveals label list | see below |
| conditions.csv.gz airport list | record_conditions.mjs:8: top 80 by `count_rows` | YES (all splits) | YES |

Numbers.
- Hub table strength (rows, airline's `hub1` == label): train 19.8%, val 15.2%, test 18.9%. Top-3 hubs: train 32.8%,
  val 29.5%, test 31.1%. Test is not higher than train, so there is no sign of leaked answers. For comparison, the
  legitimate "airline's most common train destination" gives val 20.6%, test 22.6% (covers 94% / 96% of rows).
- Stress test (a9.py): rebuilt hubs with the callsigns of test (and val+test) flights removed from the route sets.
  Test hub1 accuracy 19.06% -> 18.99% (test callsigns removed) -> 18.97% (val+test removed). Change under 0.1 point.
  Only 86 of 2,056 test callsigns even have a route lookup; 1,434 of 11,710 route legs (12%) come from callsigns
  that also fly in val/test.
- Weak point: for airlines with few routes the hub is one flight's end point. Rows of airlines with n_routes <= 5 get
  hub1 right 16.6% (val+test), n_routes 21-100 get 35.3%, over 100 get 10.3%. Use `airline_n_routes` next to `hub_share`
  (course pairs.py:176 already does). 78 of 337 airlines with routes have n_routes <= 2.
- Label-list tables: airports_in_labels has 617 airports, train labels cover 590. 27 listed airports are not a label in
  train; 14 of them are test destinations (ABI ALG AMA BRQ DOV FLG IAG KGD LBB MCW MKG OSD YEI YFC) and 17 are val
  destinations (3 overlap). Rows with a label never seen in train: val 477 of 89,331 (0.53%), test 518 of 75,090 (0.69%).
  So a candidate list taken from `in_labels` hands the model the test label set; the maximum gain is those 0.69% of rows.
- Measured effect of the label list: course nearest-airport-ahead baseline (a7.py, every 3rd row, +-20 deg):
  val 21.9% with the 617 list vs 22.3% with the 590 train-label list vs 18.4% with all 3,245 airports;
  test 21.0% vs 21.0% vs 17.8%. The leak is zero in practice; the gain over "all airports" comes from limiting to real
  destinations, which a train-only list gives as well.
- Popularity prior: top-20 airports by all-split count_rows cover 34.5% of test rows; top-20 by train only cover 33.6%.
  Top-5: 12.8% vs 12.3%. About 1 point at most.
- Missingness as signal: `pax_annual` is filled for 78.9% of test labels but for only 21.6% of all 3,245 candidate
  airports (research was done label airports first). With candidate scoring, "has pax_annual / has row_reason" says
  "this airport is a recorded destination" and shrinks 3,245 candidates to about 600.

Severity: LOW overall (about 0.7 point upper bound on test from unseen-label rows, about 1 point from the prior).
Fix (not applied):
- Do not use `in_labels`, `row_reason`, `airports_in_labels.csv` or its counts as candidate filter or feature. Build the
  candidate/class list and all counts from the train split only (course pairs.py `Counts` already does for counts).
- In make_dataset.mjs:104-110 write count columns per split (`rows_train`, `planes_train`) or drop them; keep code/lat/lon.
- In record_conditions.mjs:8 pick airports by train-only counts, or by an external ranking (airport `pax_annual`).
- Treat research-column missingness as unknown for airports not in the train label list; or impute so that label and
  non-label airports have equal coverage before candidate scoring.

## 2. Route lookups (routeset / flights.json / adsbdb by callsign)

How the app gets routes (site/app.js): adsbdb live by callsign (app.js:824 `api.adsbdb.com/v0/callsign/`), adsb.lol
route set through the worker `/api/routeset` (app.js:835-849), and an "observed routes" file per airline
`/routes/obs/<airline>.json` (app.js:866-876). The observed file is built by scripts/build-observed-routes.mjs from the
external ihateflying-opendata archive, days 2026-11-29 to 2026-12-12 (site/routes/obs/index.json: "from", "to"). It
does NOT use our recordings or labels. The app then picks the listed route that physically fits the plane
(matchRoute). So a listed route is real information the app has at prediction time, when the lookup succeeds.

What is in the training data (a2.py, a8.py):
- adsbdb.jsonl.gz: 3,777 callsigns, all looked up 2026-12-10 16:26-16:43. 3,143 have a route.
  routeset.jsonl.gz: 8,709 callsigns, 6,572 with a route. flights.json.gz: 7,673 flights, 733 with `db`, all
  from 2026-12-10 16:25-16:30 and `land` is null for all of them (no label inside).
- Coverage of dataset rows by any route lookup: train 19.1%, val 32.7%, test 5.4% (flights: 20.3%, 26.0%, 4.2%).
- When present, the route is not always the answer: adsbdb `d` == label for 18.6% (train rows), 22.1% (val), 14.2% (test);
  `d` or `o` == label 24.8% / 30.9% / 22.9%. adsb.lol route set, last airport == label for 74.2% / 73.5% / 67.9% of
  flights (n = 3,395 / 635 / 78); label somewhere in the set for 88.9% / 90.5% / 75.6%. One flight number covers
  several legs a day, so the database leg is often a different leg.
- It is not a future leak: the lookups are dated 2026-12-10, before every val/test row (val starts 2026-12-13).
  It does not use our observed landings.

Mismatch with the app and risk:
- The coverage differs by split (19% train, 33% val, 5% test) because lookups were collected only for callsigns seen
  in the first recording. A model that learns "route known, trust it" sees it often in train and rarely in test. If you
  use it, the test score for that feature will not reflect deployment, where the app queries every airliner live.
- The app's `observed` source is a 14-day table ending 2026-12-12. For train rows from 12-10..12-12 the table can contain
  that very flight (it is a record of what happened), for val/test rows it cannot. That makes it stronger in train than in
  val/test (optimism in training, pessimism in test). It is a point-in-time problem, not a test leak.
Severity: LOW (not a leak; a coverage / training-serving mismatch).
Fix (not applied): if route features are wanted, make them point-in-time for every row: a route may only come from a
lookup made before the row's `time_utc`, and from observed days strictly before the row's date; give a `route_known`
flag and report test scores with and without it. Never use `f.land` / `f.takeoff` (line 170 already avoids this).

## 3. Per-row features and future fixes (make_dataset.mjs)

Code: make_dataset.mjs:71-87. The past window is `for (k=i; k>=0 && F[k].t >= f.t - 5min; k--)` (line 78): only
fixes up to the row itself. `origin` (line 82) is set only if `p.i0 <= i` and `i0` is the first fix that looks like a
takeoff before the landing detection (line 58, `k < j0`), so it uses fixes at or before the row.
Checks on the shipped CSV (a10.py):
- `track_avg5` recomputed from the past 5 minutes of `track_now` of the same flight: median absolute error 0.000 deg,
  99.8% of 1,500 random rows match within 0.2 deg. A centred window (past+future) matches only 29%, so no future fix is used.
- `origin`: the first row with an origin has median alt 2,200 ft and median vertical rate +2,200 fpm (a climb), 5,207
  flights have one, 23 flights change origin (45-minute gap re-use of hex+callsign, not a leak). `origin == label` for
  only 1.5% of rows that have an origin (no copy of the answer).
Not a leak but a shift to know about:
- Rows are only taken before the first approach detection (`i < p.j0`, line 73) and at least 2 minutes before landing
  (line 75). That choice uses the future (the label is known), so the final approach is absent: min `t_to_land_min` = 2.0,
  only 2.2% of rows are under 5 min and 10.4% under 10 min. The live app will see approach rows, which are EASIER, so this
  is conservative for the score but the model never trains on the exact situation where the answer is obvious.
- `origin` is known for 27.6% of train, 23.9% of val, 19.7% of test rows (DATA.md says about 28%): the test block has
  less origin information. Compare models with and without it.
Severity: none for leakage. Fix: none needed. Optional: also keep approach rows in a separate "near landing" eval set.

## 4. The split

Code: make_dataset.mjs:63-66: planes sorted by their earliest landing (`Math.min` over their flights), first 70% train,
next 15% val, last 15% test, by `hex`.
- Plane overlap (a1.py): train/val 0, train/test 0, val/test 0 hex in common. (hex, callsign) pairs in more than one split: 0.
- Time overlap: see conclusion 2. Landing ranges: train 12-10 16:28 to 12-15 06:33, val 12-13 19:59 to 12-15 06:32, test
  12-14 17:28 to 12-15 06:33. 3,331 of 17,480 train flights land after the first test landing.
- Same callsign (flight number) in train and test on different days: 437 of 2,092 test flights (20.9%) and 381 of 2,551
  val flights (14.9%) have the callsign in train. Accuracy of "train's most common destination for this callsign":
  train flight 2 to 10 days away: 91.9% (test, n=394), 95.4% (val, n=237); train flight less than 1 day away: low
  (0 to 43%, n = 13 test, 129 val) because the other flight is usually the return leg.
  So it is legitimate memory of a daily schedule, not a leak: the owner's app will see recurring flight numbers
  as well. It is a problem only for interpretation: test has more of it than val (conclusion 1).
  Also: 14 test labels and 17 val labels are never seen in train.
Severity: MEDIUM for comparing val and test; none for plane leakage.
Fix (not applied): (a) report accuracy split by `callsign seen in train` yes/no and by `flight_no` known/unknown; also
an eval where the model gets no `flight_no`. (b) For a strictly forward-in-time test, split by FLIGHT start time instead
of the plane's first landing: assign each (hex, flight) by its own landing time, but keep a plane in one split by
dropping later flights of a plane whose first flight is in an earlier split (drops about 19% of train flights), or
drop the train flights that land after the test cut. (c) State the split rule in DATA.md as "by plane, by earliest landing; later flights
of an early plane are in train".

## 5. Course solutions (wip/research/course)

No solution fits an encoder, scaler, vocabulary, count table or class list on val or test. Everything is fitted on train:
06-first-neural-network/solutions/common.py:36-41 `build_vocab(train)`, :71-76 `fit_norm(Xtr)`, :80 `make_classes(train)`,
common/pairs.py:37-60 `Counts(train)` (out-of-fold by hex for train rows, line 81-82, 182). Test is only loaded in
`prepare()` (common.py:96) and in evaluate.py with a `--final` guard (evaluate.py:23-28). Sequences are causal and checked
(07-sequence-models/solutions/sequences.py:62-76). `t_to_land_min` use:
- Analysis or slicing only, never a feature: lesson01_explore.py:40,118,123,132; lesson02_baselines.py:132-138;
  lesson03_models.py:165-167; lesson04_features.py:161-164; lesson05_candidates.py:167-169; evaluate.py:10,65.
- Deliberate demos of the leak: lesson01_explore.py:154-155 (kNN plus t_to_land_min) and
  08-evaluation/solutions/leakage.py:58-62 (experiment B adds it as a feature, with train statistics).
Things to fix or know:
- Val is used for early stopping and model choice (common.py:239-277 `train_loop`, patience on val loss; lesson05 groups).
  That is normal, but then the val score is slightly optimistic; test must stay untouched until the end (it is).
- lesson02_baselines.py:80-84,92-94 uses `airports_in_labels` (all-split list, 617 rows) as candidate list. The script itself
  also prints the train-only version (line 86-87). Measured effect is zero (section 1) but the printed text says "555";
  the real number is 617. Same in 06 common.py:31-34 `load_airports` (only lat/lon, no counts, no leak).
- pairs.py:41 `planes = train.drop_duplicates("hex")` keeps only the FIRST flight of each plane, but 59% of train planes fly
  more than one flight. Counts therefore miss later flights; not a leak, a small bias (also in lesson02:31,101).
  Fix: `train.drop_duplicates(["hex","callsign","label"])`.
- Train rows use out-of-fold counts (80% of train) while val/test rows use 100% of train (pairs.py:81-82, 182-186);
  the count scale differs by about 25% (about 0.22 in log). Small train/serve mismatch; fix: always use out-of-fold style
  or rescale counts by fold size.
- pairs.py:176 `airline_n_routes` and :171-175 `hub_share` use the hub table (clean, see section 1).
- The pair table keeps val/test rows even if the label is not among the 30 candidates (correct); training drops those rows
  (lesson05_candidates.py:63). Fine.

## 6. conditions.csv.gz

- No code reads it: grep over *.py, *.mjs, *.js finds only make_conditions.mjs (writer) and DATA.md. Nothing joins it on
  `label`. The warning in DATA.md and make_conditions.mjs:3-5 is correct; the course does not use conditions at all.
  Severity if someone joins it only on the label: HIGH (a4/a5 numbers below).
- Why a label-only join would leak (a5.py): the table has 88 airports. A join on the label gives a value for 74.8% of test
  rows (label in the 88-airport set and in the poll window) and NaN for the rest; as candidates only 2.7% of 3,245
  airports have it. A model reads "conditions present" as "popular airport"; and with a true-destination-only join it
  would read the answer directly.
- Even a correct all-candidates join is skewed: windows cover 36.0% of train rows, 97.1% of val, 99.9% of test; train is
  mostly "missing", val/test are mostly "present". Train-test coverage mismatch.
- The 88 airports come from `count_rows` of all splits (record_conditions.mjs:8; 78 are in the train top 80 too).
- Polls older than 1 hour are to be ignored and `t <= T` is documented (DATA.md); there is no join code, so this is untested.
Fix (not applied): write a single join function that, for each row and EACH candidate airport (not the label), takes the
latest poll with `t <= row time` and age < 60 min, and gives all other candidates the same missing flag; poll airports chosen
by an external ranking (not by label counts); add `cond_missing` and evaluate with and without conditions; train and eval only
on rows inside the polled windows (sweeps5-7) to avoid the 36% / 99.9% coverage skew.

## Priority list of fixes

1. Report test and val separately for callsign seen/unseen in train (conclusion 1).
2. Re-cut or re-describe the split (conclusion 2).
3. Stop using `airports_in_labels.csv` counts and `in_labels` as filters/features; train-only class and candidate lists.
4. Before joining conditions: candidate-wise join function, external airport list, coverage handling.
5. If route lookups are used: point-in-time lookup only, with a `route_known` flag.
6. Move `t_to_land_min` to a separate analysis file so it cannot be fed by accident.
