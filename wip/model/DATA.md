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
(Everything is kept; no subsampling. train.csv.gz is 6 MB, val 1.1 MB, test 1.7 MB.)

| split | rows | planes | distinct destinations |
|---|---|---|---|
| train | 271,095 | 6,131 | 508 |
| val | 48,915 | 1,383 | 305 |
| test | 78,681 | 1,384 | 297 |
| all | 398,691 | 8,898 | 555 |

(12,158 flights with an observed landing; some had no row left after dropping the last 2 minutes.) `t_to_land_min` has median 31, 90th percentile 72, max 114 minutes.

## Class balance
Top 20 destinations (all splits, rows / planes):

| # | code | rows | planes | |
|---|---|---|---|---|
| 1 | CDG | 11168 | 219 | Charles de Gaulle International Airport |
| 2 | FRA | 10428 | 196 | Frankfurt Main Airport |
| 3 | AMS | 10347 | 194 | Amsterdam Airport Schiphol |
| 4 | LHR | 8240 | 191 | London Heathrow Airport |
| 5 | LAS | 7742 | 210 | Harry Reid International Airport |
| 6 | ORD | 7574 | 218 | Chicago O'Hare International Airport |
| 7 | LAX | 7310 | 220 | Los Angeles International Airport |
| 8 | MAD | 7174 | 162 | Adolfo Suárez Madrid–Barajas Airport |
| 9 | ATL | 6637 | 170 | Hartsfield Jackson Atlanta International Airport |
| 10 | SFO | 6610 | 174 | San Francisco International Airport |
| 11 | PHX | 6444 | 172 | Phoenix Sky Harbor International Airport |
| 12 | FCO | 6429 | 142 | Rome–Fiumicino Leonardo da Vinci International Airport |
| 13 | BCN | 5698 | 127 | Josep Tarradellas Barcelona-El Prat Airport |
| 14 | DFW | 5621 | 153 | Dallas Fort Worth International Airport |
| 15 | MUC | 4857 | 112 | Munich Airport |
| 16 | SEA | 4368 | 153 | Seattle–Tacoma International Airport |
| 17 | SDF | 4154 | 109 | Louisville Muhammad Ali International Airport |
| 18 | MEM | 3932 | 119 | Frederick W. Smith International Airport |
| 19 | MSP | 3788 | 95 | Minneapolis–Saint Paul International Airport / Wold–Chamberlain Field |
| 20 | ZRH | 3783 | 101 | Zürich Airport |

The top 20 cover about 33% of rows, the top 50 about 56%. There is a long tail: 555 destinations, 65 of them have 20 rows or fewer (0.2% of rows together), and the 455 beyond the top 100 are 24% of rows. A model will mostly learn the big ones; expect many tail airports to never be predicted. Many cargo hubs (MEM, SDF, CVG) are on top because of FedEx/UPS night flying.

## Why the split is by plane
Each plane gives dozens of nearly identical rows (a minute apart). If rows were shuffled, the same flight would be in train AND test, and the model could just remember it - a great score that means nothing. So all rows of one plane (same `hex`) go into one split only. The split is also in **time blocks**: planes are sorted by landing time, the first 70% are train, the next 15% val, the last 15% test. (Rows of a test plane can start earlier than the end of train, but the plane itself is unseen.) Test is for the very end, once.

## Known noise and limits
- **Nearby airports.** The landing detector picks the airport the plane heads to while low and descending. Close neighbours get mixed up (e.g. CVG vs LUK near Cincinnati, or the London / New York / LA airports). Some labels are simply wrong by a few miles; a perfect score is not possible.
- **Only planes seen landing are included.** Flights that were still flying when recording stopped, or that left radio coverage (oceans), have no label and are excluded. That means rows far from landing are under-represented, and long flights over the sea are rare.
- **US and Europe only (about half and half).** Little of Asia, Africa, South America. Recording: about 17 minutes on 2026-12-10, about 2 hours on 2026-12-11 and on 2026-12-12 (night in the US, morning in Europe), and about 2 hours on 2026-12-13 from 18:05 UTC (daytime in the US, evening in Europe). That is about 6.5 hours, so many hours of the day and weekdays are still missing. The test block is mostly the last part of the 2026-12-13 recording, so test scores are a bit optimistic compared to real life.
- **Only airline-style callsigns** (3 letters + digit); private planes and military are left out.
- Altitude of 0 / on-ground fixes are dropped. Small tracking gaps are normal.
- `origin` is only known when we happened to see the takeoff.

## Extra lookup tables
Rebuild with `node make_features.mjs` (it downloads the sources from GitHub; needs the proxy settings written at the top of the script). Three small tables in `data/`. Empty cell = unknown; we never fill a guess.

**Idea:** these columns describe the *candidate destinations* (and the plane). They fit a model that scores each candidate airport for a row, for example "remaining range vs distance to this candidate" or "longest runway vs aircraft type".

### `aircraft.csv` - one row per aircraft type
Join: `aircraft_type` (dataset) -> `icao_type`. Source: OpenAP (TU Delft), LGPL-3.0, plus its WRAP files, plus 25 hand-entered rows (see `source`).
- `name`, `engines`, `engine_type` (turbofan/turboprop).
- `mtow_kg` max takeoff weight, `mlw_kg` max landing weight, `oew_kg` empty weight, all kg.
- `max_fuel_l` fuel tank size. OpenAP calls it `mfc` without a unit; the values match tank volumes in **litres**, so it is not kg.
- `pax_max` max seats; `pax_typical_low` / `pax_typical_high` OpenAP's usual seat range.
- `range_km` OpenAP "cruise range" (km): a typical trip length, often well below the published maximum (B738: 3,700 here vs about 5,400 km max). Treat it as "this type usually flies up to about this far", not as a hard limit.
- `range_published_km`: the manufacturer's published maximum range (km), a different meaning from `range_km`, so the two columns are never mixed. It is empty for most rows: filled for the hand-entered types where known (BCS3, BCS1, AT76, A306, E295, E290, DH8D, E55P, CL35, C68A), and for 11 big OpenAP types (B738, B77W, B789, B788, B744, B748, A359, A388, A332, A333, A320). Manual rows leave `range_km` empty.
- `cruise_mach`, `cruise_alt_ft` (OpenAP metres converted to feet), `ceiling_ft`, `wingspan_m`.
- `wrap_takeoff_dist_m`, `wrap_landing_brake_dist_m` (braking after touchdown, not the whole landing run), `wrap_touchdown_speed_mps`: typical values from WRAP, only for 17 big types (alias rows copy them), empty otherwise.
- `based_on`: empty for real OpenAP types. If filled, OpenAP has no file for this type and we copied the numbers of a close variant of the same family (B77L from B772, A339 from A333, B78X from B789, A35K from A359, B762/B764 from B763, CRJ7/CRJX from CRJ9). Weights can be off by up to about 15%.

Manual rows: OpenAP has no file for 25 common types, so `data/aircraft_manual.csv` holds figures written from the model's knowledge of manufacturer and type-certificate data (the `source` column says "manufacturer figures (from model knowledge, not downloaded)"; they were not checked against a download). `make_features.mjs` merges that file only for types OpenAP lacks (OpenAP and the aliases win on conflict), so a rerun keeps them. Only values we are confident of are filled; many cells are empty on purpose (mixed sub-variants, or unsure), and the WRAP columns are always empty for manual rows. For A306 and MD11 (mostly freighters here) `pax_max` is empty. Added types: BCS3, BCS1, AT76, AT75, AT72, A306, E295, E290, MD11, CRJ2, DH8D, E135, B753, E55P, PC12, C56X, CL35, CL60, C68A, GLEX, GLF4, SW4, C208, BE20, P28A.

Coverage: 70 types (37 from OpenAP, 8 aliases, 25 manual). **93.3% of all rows** have their type in the table (89.6% without aliases; manual rows count as exact); 1.8% of rows have no type at all. Largest missing types now: B712, CL30, E545, E45X, C25B, C700, C172, C750, C680, E75S.

### `airports.csv` - one row per candidate destination
Join: candidate code -> `code` (IATA). 3245 airports: the 450 from `airports_in_labels.csv` plus every airport in `site/airports.json` (`in_labels`, `in_app_list` show which). Source: OurAirports (public domain) for everything except the city columns.
- `code`, `icao`, `type` (large_airport / medium_airport / small_airport), `scheduled_service` (1 = has airline service).
- `elevation_ft`, `municipality`, `iso_country`, `iso_region`, `lat`, `lon`.
- `n_runways` runways not marked closed; `longest_runway_ft`; `longest_hard_runway_ft` (asphalt/concrete only). Runway data for 3226 airports.
- `city_name`, `city_pop_max`, `city_dist_km`, `city_match`: the nearest Natural Earth populated place within 50 km (public domain); `pop_max` is the largest population figure Natural Earth gives (people). If a place within 50 km has the same name as the municipality, that one is chosen (`city_match = name`), otherwise the nearest (`nearest`). Match rate: 83.6% of all airports, **95.3% of the 555 label airports** (529); the rest have no town within 50 km. A large `city_dist_km` or `nearest` means the population is a weaker guide.
- `oa_match` is 1 when OurAirports had the airport.

### `airlines.csv` - one row per airline (first 3 letters of `callsign`, 457 airlines)
Join: `airline` (dataset) -> `icao`. Names from OpenFlights `airlines.dat` (data under ODbL 1.0): `name`, `iata`, `radio_callsign`, `country`, `active`. 460 of 639 have a name (88.1% of rows).
- `hub1..hub3` and `hub1_share..hub3_share`: the 3 airports in most of the airline's distinct routes, and the share of its routes that touch this airport (a route counts for both its ends, so shares can add to more than 1). `n_routes` is how many routes this is based on; be careful when it is small.
- Source of the routes (`hubs_source`): `recorded_route_dbs` = the route lookups we saved (`adsbdb.jsonl.gz`, `routeset.jsonl.gz`, and the `db` field in `flights.json.gz`); if an airline has fewer than 5 routes there, OpenFlights `routes.dat` is used instead (`openflights_2014`; very old, from 2014, so some routes are gone). Rows whose airline has at least 1 hub: **95.2%** (92.9% from recorded lookups).
- `fleet_seen`: number of different planes (`hex`) of this airline seen in the **train split only**. This is "planes seen in our recordings", a lower bound, not the real fleet size. `fleet_seen_types`: their 3 most common aircraft types, joined with `|`.
- **Leakage note:** hubs never use our observed landings or the labels, only published route lookups, but the lookups cover the same flights, so for an airline with very few routes a hub can simply be one flight's destination; use `n_routes`, and compute `fleet_seen` from train only.

## Suggested first steps
1. **Look first.** Plot lat/lon of the rows coloured by label for 5 big airports; plot `t_to_land_min` vs `alt_ft`. Check which columns are empty.
2. **Dumbest baseline.** Always predict the most common destination. Then: "the biggest airport roughly ahead" - take the airports from `airports_in_labels.csv`, keep those within about 20 degrees of `track_avg5` from the plane, pick the nearest big one. Score it by top-1 and top-5 accuracy on val. Any neural network has to beat these.
3. **Simple model.** Start with just the numbers (lat, lon, altitude, speed, vertical rate, sin/cos of the headings, turn rate), then add airline and aircraft type as categories. Compare against the baseline; see which features help.
4. **Think about the output.** There are hundreds of classes, most with few examples. Try predicting only the top 30 destinations plus "other", or predict a location (lat/lon of the destination) instead and pick the nearest airport. Report top-5 accuracy and the distance error in nautical miles as well, since "the wrong airport next door" is a smaller mistake than "the wrong continent".
5. **Slice the score.** Using `t_to_land_min` (only for analysis), see accuracy for rows 90, 60, 30 and 10 minutes before landing. Also compare rows with and without `origin`. Only touch the test set at the very end.
