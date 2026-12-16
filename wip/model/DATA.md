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
(Everything is kept; no subsampling. train.csv.gz is 14.0 MB, val 2.0 MB, test 1.7 MB.)

| split | rows | planes | distinct destinations |
|---|---|---|---|
| train | 627,177 | 9,054 | 590 |
| val | 89,331 | 1,935 | 369 |
| test | 75,090 | 1,892 | 308 |
| all | 791,598 | 12,881 | 617 |

(23,482 flights with an observed landing; some had no row left after dropping the last 2 minutes.) `t_to_land_min` has median 32, 90th percentile 72, max 114 minutes.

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
- **US and Europe only.** Destinations by rows: US 58%, Europe 37%, Canada/Mexico 4%, everything else 0.2%. Recordings (UTC): 2026-12-10 16:26-16:42; 12-11 05:09-07:02; 12-12 06:18-08:12; 12-13 18:05-19:59; 12-14 15:34-17:28; 12-15 01:00-02:53; 12-15 04:39-06:33. That is about 11.5 hours over 6 days, so many hours of the day and all weekends are still missing. The test block is the latest landers: about half from each 12-15 recording (US evening and US night), so its mix of routes differs from train, which is mostly US and Europe daytime.
- **Only airline-style callsigns** (3 letters + digit); private planes and military are left out.
- Altitude of 0 / on-ground fixes are dropped. Small tracking gaps are normal. A gap of more than 45 minutes in one plane's track starts a new flight, so a plane seen at the end of one recording is never labeled with a landing from the next one (it may have flown another leg in between).
- `origin` is only known when we happened to see the takeoff.

## Extra lookup tables
Rebuild with `node make_features.mjs` (it downloads the sources from GitHub; needs the proxy settings written at the top of the script). It ends by merging the research columns in (`merge_research.mjs`, reads `../research/*_sourced.csv`), so the tables are always the merged ones and a rerun gives the same files. Three small tables in `data/`. Empty cell = unknown; we never fill a guess. The first columns of each table come from open data (OpenAP, OurAirports, OpenFlights, route lookups, see `make_features.mjs`). A second block of columns comes from a research pass where every value has a source web address. What the merge changed is in `RESEARCH_MERGE.md`; the full generated report is `data/merge_report.md`.

**Idea:** these columns describe the *candidate destinations* (and the plane). They fit a model that scores each candidate airport for a row, for example "remaining range vs distance to this candidate" or "longest runway vs aircraft type".

**Rules for the research columns (all three tables):**
- `sources` holds the web addresses for the row, written as `column,column=address | column=address`. A value that has no address is not used to replace an older value.
- Where the research value replaced an older one and the two differ by more than 5%, the older value is kept in `<column>_openap` (aircraft) or `<column>_prev` (airports, airlines). Empty means "no change".
- Research columns are never mixed into an older column with a different meaning. They get their own name.
- Research columns are about 2026-12 data. `research_as_of` says when each was checked.
- Cities, arrivals and live feeds from the research are not in these tables.

### `aircraft.csv` - one row per aircraft type
Join: `aircraft_type` (dataset) -> `icao_type`. 188 types (70 before). **97.4% of all rows** have their type in the table (93.3% before). The old columns are as before: `name`, `engines`, `engine_type`, `mtow_kg`, `mlw_kg`, `oew_kg`, `max_fuel_l` (litres), `pax_max`, `pax_typical_low/high`, `range_km`, `range_published_km`, `cruise_mach`, `cruise_alt_ft`, `ceiling_ft`, `wingspan_m`, `wrap_*`, `based_on`, `source`.
- **What changed in the old columns:** where the research has a sourced value it now wins (weights, `max_fuel_l`, `range_published_km`, `cruise_mach`, `ceiling_ft`, `wingspan_m`, `engines`, `engine_type`). Fuel size changed most: for example A320neo family 29,700 L (OpenAP) vs about 24,000 L (Airbus), so the old number is in `max_fuel_l_openap`. `range_published_km` is now filled for 94.5% of rows (35.5% before).
- **`range_km` is never changed.** It is still OpenAP's typical trip length, not a maximum. `range_published_km` is the maker's published maximum range. They mean different things.
- **Copied types:** B77L, A339, B78X, A35K, B762, B763, B764, CRJ7, CRJX used to be copies of a close type. The research has their own numbers, so these now hold their own weights and range, and `based_on` is empty. `copied_from` says which type the old copy came from. A few cells the research did not cover (for example `oew_kg` of A339 and B77L, `mlw_kg` and `max_fuel_l` of CRJ7 and CRJX) are still the copied number. The `wrap_*`, `pax_*` and cruise columns of these rows are still the base type's.
- **Checked by hand:** B78X range is 11,730 km (6,330 nm); the research file had the 777's number. F2TH and F900 have no published range (the research value 7,408 was a copy of CL60's). A306 range is 7,500 km (was 4,850).
- New columns: `manufacturer`, `model`, `variant_notes`, `wake_category` (ICAO letter, sometimes with RECAT-EU), `mzfw_kg`, `max_payload_kg`, `pax_max_cert` (the certified exit limit; it can differ from `pax_max`), `typical_seats_2class`, `typical_seats_1class`, `range_payload_basis`, `cruise_ktas`, `typical_cruise_fl_band` (empty for now), `length_m`, `takeoff_field_length_m`, `landing_field_length_m`, `approach_speed_kt`, `icao_aerodrome_ref_code`, `faa_adg`, `faa_aac`, `freighter_variant`, `first_flight_year`, `in_production`, `research_as_of`, `copied_from`, `sources`.

### `airports.csv` - one row per candidate destination
Join: candidate code -> `code` (IATA). Still 3,245 airports (no row added). Old columns as before (`code`, `icao`, `type`, `scheduled_service`, `elevation_ft`, `municipality`, `iso_country`, `iso_region`, runway columns, `lat`, `lon`, `city_*`, `in_labels`, `in_app_list`, `oa_match`). The research file has 2,010 airports; **2,010 rows gained data**.
- Old values stay unless the research has a sourced one that differs (coordinates count as different above 0.01 degree). No airport differs by more than 10% in elevation or runway length, so in practice the old columns did not move. `icao` is never replaced (the research gives no address for it).
- New columns (research): `name`, `city`, `metro_area` (empty for now), `timezone`, `pax_annual`/`pax_year`, `movements_annual`/`movements_year`, `cargo_tonnes_annual`/`cargo_year`, `runway_list` (one JSON list per airport), `curfew`, `slot_coordinated`, `main_airlines`, `is_cargo_hub_for`, `international`, `customs`, `typical_runway_config`, `us_enplanements` (+ year), `world_pax_rank` (top 50 only), `ils_by_runway`, `row_reason` (why the airport is in the research file), `research_as_of`, `sources`.
- `is_hub_for_raw` is the research `is_hub_for` as it came. **Do not use it as a hub feature**: it mixes in bases and regional carriers. Use `airlines.csv` hubs instead.
- Coverage of label rows: `timezone` 99.9%, `pax_annual` 87.9%, `movements_annual` 76.9% (all 0% before). Small airports are mostly empty on traffic columns. Empty means unknown, not zero.

### `airlines.csv` - one row per airline (first 3 letters of `callsign`)
Join: `airline` (dataset) -> `icao`. 1,035 airlines (839 seen in our recordings; 196 added from research, most are not in our recordings). Every dataset row's airline is in the table (100%).
- Old columns as before: `name`, `iata`, `radio_callsign`, `country`, `active`, `n_routes`, `hubs_source`, `hub1..hub3` with `_share`, `fleet_seen`, `fleet_seen_types`. **Our route-based hubs are kept unchanged.** `hub1` is filled for 95.2% of rows.
- `name` is filled from the research where it was empty: rows with a name went from 88.1% to 97.0%. A name that was already there is kept. `name_legal` is the research name (often the legal/FAA style, e.g. "DEUTSCHE LUFTHANSA, AG, KOELN").
- `iata`, `radio_callsign`, `country` take the sourced research value when it differs; the old one is in `iata_prev` etc. (72 differences in total, listed in the merge report).
- `official_hubs` = the airline's published hubs from the research, joined with `;`. It is filled for 71.3% of rows (the research list is only partly filled). It is a different thing from `hub1..hub3`: official hubs say where the airline says it is based; `hub1..hub3` say where its recorded routes touch. Use both with care.
- New columns: `alliance`, `business_model` (low-cost, full-service, ...), `parent_group`, `fleet_size` (real fleet, not `fleet_seen`), `fleet_by_type` (JSON text), `focus_cities`, `bases`, `operates_for`, `flight_number_ranges`, `long_haul`, `research_as_of`, `sources`. `fleet_size` covers 89.5% of rows, `alliance` or `business_model` 90.9%.
- **Leakage note (unchanged):** the old hubs use only published route lookups, never our landings or labels, but for an airline with few routes a hub can be one flight's destination; use `n_routes`, and compute `fleet_seen` from train only. The research columns do not use our recordings.

### `conditions.csv.gz` - airport weather and FAA delays over time (experimental)
Built by `wip/model/make_conditions.mjs` from polls of the app's `/api/conditions`. One row per poll of one airport: the 80 most common destinations, each polled about every 15 minutes during the sweeps5 recording (115 minutes, 2026-12-14 from 15:34 UTC, US morning) the sweeps6 recording (115 minutes, 2026-12-15 from 00:59 UTC, US evening) and the sweeps7 recording (115 minutes, 2026-12-15 from 04:39 UTC, US night). 1,916 rows; 1,827 have a METAR (1,016 VFR, 470 MVFR, 251 IFR, 90 LIFR); 23 ground-stop, 46 ground-delay-program and 124 departure-delay polls.

Columns: `t` (ms, poll time), `code` (IATA), `icao`, `metar_age_min`, `cat` (VFR / MVFR / IFR / LIFR), `ceil_ft`, `vis_sm`, `wind_dir`, `wind_kt`, `gust_kt`, `temp_c`, `wx`; FAA programs for US airports (empty elsewhere): `gs` (ground stop), `gdp` (ground delay program) with `gdp_avg_min` / `gdp_max_min`, `dep_delay` with `dep_min` / `dep_max`, `arr_delay_avg_min`, `closed`, `n_programs`; `err` (what failed in that poll).

Join: by airport code and time. For a row at time T, use the latest poll with `t <= T`, and ignore polls more than about 1 hour older. Only sweeps5, sweeps6 and sweeps7 rows fall inside the recorded windows, so treat every conditions column as "missing" for the other recordings.

**Leakage warning.** Never look up the conditions of the row's `label`: that column would only be filled for the true answer, and the model would learn to read it. Give conditions to every candidate airport the same way (for example, in the candidate-scoring setup of course lesson 05, as features of each candidate), so the true destination is not special.

Small for now: it is a start for the "does bad weather or a ground stop change where planes go?" question, not enough to train on alone. To record more, run `node wip/model/record_conditions.mjs <out.jsonl> <minutes>` alongside a sweep recording, then rebuild with `make_conditions.mjs`.

## Reading your scores (leakage audit)
A full check for leakage is in `LEAKAGE_AUDIT.md`. No feature gives away the answer. Things to know before trusting a number:
- **Report scores split by "flight number seen in train" vs "not seen".** Many flights repeat daily. On test, 26.5% of rows have a callsign that is also in train, and "predict that callsign's usual train destination" is right 89.4% of the time for them (23.7 points of top-1 for free). On val it is 16.8% of rows and about 12 points. So test is roughly 10 points easier than val for this reason alone, and a model that is good at new flights can look worse than one that only memorises.
- **The split is by plane, not strictly by time.** A plane goes to the split of its first landing, and many planes fly several legs, so 36.5% of train rows are timestamped after the test block starts. No plane is in two splits, so no flight leaks; but "train on the past, test on the future" is only roughly true.
- **Do not use `airports_in_labels.csv` or `airports.csv: in_labels` as a candidate filter or feature.** They are counted over all splits. 27 of the 617 airports never appear as a train label. The measured effect is about zero, but a train-only list is the clean choice.
- **Research columns are mostly filled for busy airports** (e.g. `pax_annual` is filled for 79% of test labels but 22% of all airports), so "has data" says "big airport". Fine as a feature, but know that it is one.
- **Route lookups** (adsbdb/routeset/flights.json) cover 19% of train rows, 33% of val and 5% of test. If you use them, add a `route_known` flag and compare scores with and without it.
- **Conditions** (above) cover 36% of train rows, 97% of val and nearly all of test, only for 88 airports. Do not train on them as if they were always there.

## Suggested first steps
1. **Look first.** Plot lat/lon of the rows coloured by label for 5 big airports; plot `t_to_land_min` vs `alt_ft`. Check which columns are empty.
2. **Dumbest baseline.** Always predict the most common destination. Then: "the biggest airport roughly ahead" - take the airports from `airports_in_labels.csv`, keep those within about 20 degrees of `track_avg5` from the plane, pick the nearest big one. Score it by top-1 and top-5 accuracy on val. Any neural network has to beat these.
3. **Simple model.** Start with just the numbers (lat, lon, altitude, speed, vertical rate, sin/cos of the headings, turn rate), then add airline and aircraft type as categories. Compare against the baseline; see which features help.
4. **Think about the output.** There are hundreds of classes, most with few examples. Try predicting only the top 30 destinations plus "other", or predict a location (lat/lon of the destination) instead and pick the nearest airport. Report top-5 accuracy and the distance error in nautical miles as well, since "the wrong airport next door" is a smaller mistake than "the wrong continent".
5. **Slice the score.** Using `t_to_land_min` (only for analysis), see accuracy for rows 90, 60, 30 and 10 minutes before landing. Also compare rows with and without `origin`. Only touch the test set at the very end.
