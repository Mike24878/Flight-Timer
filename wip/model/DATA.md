# Training data guide: guess a flight's destination

Rebuild everything with `node make_dataset.mjs` (reads `data/sweeps*.jsonl.gz`, writes the files below). Files are in `data/`:

- `train.csv.gz`, `val.csv.gz`, `test.csv.gz` - one row = one plane at one moment.
- `airports_in_labels.csv` - every destination that appears (code, icao, name, lat, lon, row count, plane count).

## The idea
Every row is a snapshot of a plane in the air. The **label** is the airport where that plane was *later seen landing* in our own recordings. We never use an airline schedule for the label, so it is what really happened. Only planes that we saw landing are in the data.

## Columns
| Column | Meaning / unit | Use it as |
|---|---|---|
| split | train / val / test | bookkeeping |
| hex | plane's 24-bit radio ID (hex text) | NOT a feature - only for grouping |
| time_utc | time of the snapshot | bookkeeping (could make hour-of-day, careful) |
| callsign | e.g. DLH1HF | raw; split into the next two |
| airline | first 3 letters of callsign = airline ICAO code (DLH = Lufthansa) | feature (category) |
| flight_no | rest of callsign (text; may contain letters) | feature (weak; numbers hint at routes) |
| aircraft_type | ICAO type, e.g. A320, B738 | feature (category; empty in ~2% of rows) |
| lat, lon | position, degrees | feature |
| alt_ft | altitude, feet | feature |
| gs_kt | ground speed, knots | feature |
| vrate_fpm | vertical rate, feet per minute (negative = descending) | feature |
| track_now | heading over the ground right now, degrees 0-360 (0 = north) | feature |
| track_avg5 | average heading over the past 5 minutes (circular average), degrees | feature (empty at the first fix of a plane) |
| turn_rate | how fast the heading is changing, degrees per minute, + = turning right, from the oldest fix in the past 5 min to now | feature (empty when under 1 min of history) |
| origin | airport code where we SAW this plane take off, only if that already happened at the moment of the row | feature (empty for ~72% of rows) |
| **t_to_land_min** | minutes from this moment until the landing | **ANALYSIS ONLY - never feed to the model** (it uses the future) |
| **label** | destination airport, IATA code (e.g. FRA); ICAO is in `airports_in_labels.csv` | **the answer to predict** |

Angles are degrees; headings wrap around (359 is next to 0), so think about how to feed them (e.g. sin/cos). Features only use fixes from the row's moment and the 5 minutes before it, never later ones. Rows closer than 2 minutes to landing are dropped (they would make the answer too obvious). Fixes arrive every ~75 s, so one plane gives many similar rows.

## Size
(Everything is kept; no subsampling. train.csv.gz is 2.7 MB, the others under 1 MB.)

| split | rows | planes | distinct destinations |
|---|---|---|---|
| train | 121,656 | 3,449 | 416 |
| val | 22,082 | 801 | 196 |
| test | 44,050 | 802 | 189 |
| all | 187,788 | 5,052 | 450 |

(6,258 flights with an observed landing; some had no row left after dropping the last 2 minutes.) `t_to_land_min` has median 31, 90th percentile 71, max 114 minutes.

## Class balance
Top 20 destinations (all splits, rows / planes):

| # | code | rows | planes | |
|---|---|---|---|---|
| 1 | CDG | 7810 | 168 | Charles de Gaulle International Airport |
| 2 | AMS | 7375 | 149 | Amsterdam Airport Schiphol |
| 3 | FRA | 7226 | 154 | Frankfurt Main Airport |
| 4 | LHR | 5591 | 131 | London Heathrow Airport |
| 5 | LAX | 4369 | 141 | Los Angeles International Airport |
| 6 | LAS | 4276 | 119 | Harry Reid International Airport |
| 7 | SFO | 4236 | 115 | San Francisco International Airport |
| 8 | MAD | 4177 | 94 | Adolfo Suárez Madrid–Barajas Airport |
| 9 | FCO | 4024 | 96 | Rome–Fiumicino Leonardo da Vinci International Airport |
| 10 | BCN | 3606 | 77 | Josep Tarradellas Barcelona-El Prat Airport |
| 11 | SDF | 3541 | 93 | Louisville Muhammad Ali International Airport |
| 12 | MEM | 3424 | 108 | Frederick W. Smith International Airport |
| 13 | MUC | 2750 | 75 | Munich Airport |
| 14 | PHX | 2600 | 77 | Phoenix Sky Harbor International Airport |
| 15 | SEA | 2554 | 96 | Seattle–Tacoma International Airport |
| 16 | ZRH | 2401 | 65 | Zürich Airport |
| 17 | VIE | 2306 | 57 | Vienna International Airport |
| 18 | BRU | 2200 | 56 | Brussels Airport |
| 19 | MXP | 2038 | 51 | Milan Malpensa International Airport |
| 20 | CVG | 2020 | 47 | Cincinnati Northern Kentucky International Airport |

The top 20 cover about 42% of rows, the top 50 about 64%. There is a long tail: 450 destinations, 79 of them have 20 rows or fewer (under 1% of rows together), and the 350 beyond the top 100 are 19% of rows. A model will mostly learn the big ones; expect many tail airports to never be predicted. Many cargo hubs (MEM, SDF, CVG) are on top because of FedEx/UPS night flying.

## Why the split is by plane
Each plane gives dozens of nearly identical rows (a minute apart). If rows were shuffled, the same flight would be in train AND test, and the model could just remember it - a great score that means nothing. So all rows of one plane (same `hex`) go into one split only. The split is also in **time blocks**: planes are sorted by landing time, the first 70% are train, the next 15% val, the last 15% test. (Rows of a test plane can start earlier than the end of train, but the plane itself is unseen.) Test is for the very end, once.

## Known noise and limits
- **Nearby airports.** The landing detector picks the airport the plane heads to while low and descending. Close neighbours get mixed up (e.g. CVG vs LUK near Cincinnati, or the London / New York / LA airports). Some labels are simply wrong by a few miles; a perfect score is not possible.
- **Only planes seen landing are included.** Flights that were still flying when recording stopped, or that left radio coverage (oceans), have no label and are excluded. That means rows far from landing are under-represented, and long flights over the sea are rare.
- **US and Europe only (about half and half).** Little of Asia, Africa, South America. Recording is short: about 17 minutes on 2026-12-10 plus two blocks of about 2 hours on 2026-12-11 and 2026-12-12 (both night in the US, morning in Europe). Most hours of the day are not covered. The test block is mostly the last part of the 2026-12-12 recording, so it is a bit optimistic compared to real life.
- **Only airline-style callsigns** (3 letters + digit); private planes and military are left out.
- Altitude of 0 / on-ground fixes are dropped. Small tracking gaps are normal.
- `origin` is only known when we happened to see the takeoff.

## Suggested first steps
1. **Look first.** Plot lat/lon of the rows coloured by label for 5 big airports; plot `t_to_land_min` vs `alt_ft`. Check which columns are empty.
2. **Dumbest baseline.** Always predict the most common destination. Then: "the biggest airport roughly ahead" - take the airports from `airports_in_labels.csv`, keep those within about 20 degrees of `track_avg5` from the plane, pick the nearest big one. Score it by top-1 and top-5 accuracy on val. Any neural network has to beat these.
3. **Simple model.** Start with just the numbers (lat, lon, altitude, speed, vertical rate, sin/cos of the headings, turn rate), then add airline and aircraft type as categories. Compare against the baseline; see which features help.
4. **Think about the output.** There are hundreds of classes, most with few examples. Try predicting only the top 30 destinations plus "other", or predict a location (lat/lon of the destination) instead and pick the nearest airport. Report top-5 accuracy and the distance error in nautical miles as well, since "the wrong airport next door" is a smaller mistake than "the wrong continent".
5. **Slice the score.** Using `t_to_land_min` (only for analysis), see accuracy for rows 90, 60, 30 and 10 minutes before landing. Also compare rows with and without `origin`. Only touch the test set at the very end.
