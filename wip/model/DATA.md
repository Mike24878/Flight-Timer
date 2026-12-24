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
| aircraft_type | ICAO type, e.g. A320, B738 | feature (category; empty in ~1.7% of rows) |
| lat, lon | position, degrees | feature |
| alt_ft | altitude, feet | feature |
| gs_kt | ground speed, knots | feature |
| vrate_fpm | vertical rate, feet per minute (negative = descending) | feature |
| track_now | heading over the ground right now, degrees 0-360 (0 = north) | feature |
| track_avg5 | average heading over the past 5 minutes (circular average), degrees | feature (empty at the first fix of a plane) |
| turn_rate | how fast the heading is changing, degrees per minute, + = turning right, from the oldest fix in the past 5 min to now | feature (empty when under 1 min of history) |
| origin | airport code where we SAW this plane take off, only if that already happened at the moment of the row | feature (empty for ~74% of rows) |
| **t_to_land_min** | minutes from this moment until the landing | **ANALYSIS ONLY - never feed to the model** (it uses the future) |
| **label** | destination airport, IATA code (e.g. FRA); ICAO is in `airports_in_labels.csv` | **the answer to predict** |

Angles are degrees; headings wrap around (359 is next to 0), so think about how to feed them (e.g. sin/cos). Features only use fixes from the row's moment and the 5 minutes before it, never later ones. Rows closer than 2 minutes to landing are dropped (they would make the answer too obvious). Fixes arrive every ~75 s, so one plane gives many similar rows.

## How a landing is decided (label rules)
`destAt` in `make_dataset.mjs` marks a fix as "on approach to airport X" when the plane is descending, under 7,000 ft **above X** and inside a glide-path cone pointed at X. The flight's label is the airport of the last such fix in a 20-minute chain. Four checks (the first three 2026-12-16, from a label audit against planes later seen on the ground; the fourth added 2026-12-19):
- **Height is measured above the airport** (`elevation_ft` from `data/airports.csv`). Before, altitude above sea level was used, so high airports were almost never matched: Denver had no correct labels at all, and Salt Lake City, Reno and Colorado Springs went to nearby small fields (OGD, TKF, PUB). Denver is now the 3rd most common destination. Takeoffs (`origAt`, the `origin` column) use the same fix.
- **The label must be confirmed**: some approach fix matched to the airport must be within 10 nm of it (`CONFIRM_NM`, env var). Flights whose last fix was further out (mostly at the end of a recording) are dropped: 2,027 flights. Labels made 15-35 nm out were wrong about 1 time in 4 or 5.
- **Landed elsewhere**: if the plane is later seen on the ground (alt -1) more than 3 nm from the labeled airport, it landed at a field that is not in the app's list; the flight is dropped (143 flights).
- **Local flights are dropped** (2026-12-19): if we saw the plane take off (`origin`) and the airport it took off from is the same as the label, the flight is a training or local flight, not a trip, so it is dropped (121 flights). Because of this no row has `origin` equal to `label` any more. Local flights whose takeoff we did not see are still in the data.
Check against planes seen on the ground within 3 nm of a listed airport after their last row: before these rules 105 of 14,360 were labeled with another airport (0.73%); re-run on the 2026-12-19 rebuild: 0 of 19,075. (The landed-elsewhere rule removes part of the old errors by construction; the elevation fix accounts for most of the rest. The 16,980 quoted on 12-16 became 17,142 when I re-ran the check on the same older data, so counts shift a little with the exact way of counting, not the 0.)
Still in the data (true labels, but easy): some low-flying GA/turboprop flights with airline-style callsigns, and local flights whose takeoff was never seen.

## Size
(Everything is kept; no subsampling. train.csv.gz is 16.8 MB, val 2.8 MB, test 1.6 MB.)

| split | rows | planes | distinct destinations |
|---|---|---|---|
| train | 748,358 | 9,744 | 600 |
| val | 124,146 | 2,070 | 387 |
| test | 71,588 | 2,048 | 368 |
| all | 944,092 | 13,862 | 627 |

(29,322 flights with a confirmed landing on 14,212 distinct planes; 27,475 flights on 13,862 planes have at least one row, the others had no row left after dropping the last 2 minutes. Dropped flights: 2,027 unconfirmed, 143 landed elsewhere, 121 local.) `t_to_land_min` has median 31, 90th percentile 70, max 114 minutes.

## Class balance
Top 20 destinations (all splits, rows / planes):

| # | code | rows | planes | |
|---|---|---|---|---|
| 1 | ORD | 24012 | 564 | Chicago O'Hare International Airport |
| 2 | LAX | 21946 | 532 | Los Angeles International Airport |
| 3 | DEN | 21724 | 512 | Denver International Airport |
| 4 | ATL | 19481 | 442 | Hartsfield Jackson Atlanta International Airport |
| 5 | DFW | 19109 | 441 | Dallas Fort Worth International Airport |
| 6 | LAS | 17083 | 430 | Harry Reid International Airport |
| 7 | CDG | 16276 | 331 | Charles de Gaulle International Airport |
| 8 | PHX | 15501 | 377 | Phoenix Sky Harbor International Airport |
| 9 | SFO | 15301 | 395 | San Francisco International Airport |
| 10 | FRA | 14681 | 262 | Frankfurt Main Airport |
| 11 | AMS | 13513 | 253 | Amsterdam Airport Schiphol |
| 12 | LHR | 13301 | 284 | London Heathrow Airport |
| 13 | SEA | 13074 | 354 | Seattle–Tacoma International Airport |
| 14 | IAH | 12491 | 323 | George Bush Intercontinental Airport |
| 15 | MAD | 11513 | 257 | Adolfo Suárez Madrid–Barajas Airport |
| 16 | MEM | 11363 | 244 | Frederick W. Smith International Airport |
| 17 | SDF | 11173 | 230 | Louisville Muhammad Ali International Airport |
| 18 | SLC | 11088 | 250 | Salt Lake City International Airport |
| 19 | MIA | 10990 | 297 | Miami International Airport |
| 20 | CLT | 10178 | 265 | Charlotte Douglas International Airport |

The top 20 cover about 32% of rows, the top 50 about 56%. There is a long tail: 627 destinations, 36 of them have 20 rows or fewer (350 rows, 0.04% together), and the 527 beyond the top 100 are 24% of rows. A model will mostly learn the big ones; expect many tail airports to never be predicted. Many cargo hubs (MEM, SDF, CVG) are on top because of FedEx/UPS night flying.

## Why the split is by plane
Each plane gives dozens of nearly identical rows (a minute apart). If rows were shuffled, the same flight would be in train AND test, and the model could just remember it - a great score that means nothing. So all rows of one plane (same `hex`) go into one split only. The split is also in **time blocks**: planes are sorted by landing time, the first 70% are train, the next 15% val, the last 15% test. (Rows of a test plane can start earlier than the end of train, but the plane itself is unseen.) Test is for the very end, once. Because the cut is on a plane's first landing, a test or val plane can also fly later legs: the 2026-12-19 recording has 11,470 + 9,984 test rows (30% of test) and 8,235 val rows, from planes whose first landing was on 12-15 or 12-16 (see "Reading your scores").

## Known noise and limits
- **Nearby airports.** The landing detector picks the airport the plane heads to while low and descending. Close neighbours get mixed up (e.g. CVG vs LUK near Cincinnati, or the London / New York / LA airports). Some labels are simply wrong by a few miles; a perfect score is not possible.
- **Only planes seen on a confirmed approach are included** (see label rules above). Flights that were still flying when recording stopped, or that left radio coverage (oceans), have no label and are excluded. That means rows far from landing are under-represented, and long flights over the sea are rare.
- **US and Europe only.** Destinations by rows: US 61.6%, Europe 33.7% (Turkey included), Canada/Mexico 4.6%, everything else 0.05%. Recordings (UTC): 2026-12-10 16:26-16:42; 12-11 05:09-07:02; 12-12 06:18-08:12; 12-13 18:05-19:59; 12-14 15:34-17:28; 12-15 01:00-02:53; 12-15 04:39-06:33; 12-16 02:05-03:59; 12-19 15:37-16:48. That is about 14.7 hours on 8 calendar days (10 to 16 Dec, and 19 Dec), so many hours of the day are still missing. In local time (US by longitude, Europe CET): the 12-10 recording is a Thursday US morning / Europe evening. 12-11 is Thursday 20-24h to Friday 0-2h in the US and Friday morning in Europe. 12-12 (a Saturday in UTC) is Friday 22-24h and Saturday 0-3h in the US (so a Friday night, not a Saturday one) and Saturday morning in Europe. 12-13 (Sunday) is Sunday 9-15h in the US (midday and afternoon) and Sunday evening in Europe. 12-14 is Monday morning in the US and afternoon in Europe. 12-15 01:00 and 04:39 and 12-16 02:05 are Monday and Tuesday evenings and nights in the US (16-24h, a little after midnight). 12-19 is the only Saturday daytime: Saturday 7-12h in the US and 14-18h in Europe. So the weekend is only partly covered: Friday night, Saturday small hours, Saturday morning (US) / afternoon (Europe), and Sunday daytime (US) / evening (Europe). Saturday evening and night, Sunday morning and Sunday night are missing. Rows by UTC date in train: 12-10 4,029; 12-11 88,025; 12-12 86,304; 12-13 203,269; 12-14 121,698; 12-15 133,762; 12-16 61,957; 12-19 49,314. Val hours (UTC): 12-14 15-17, 12-15 00-06, 12-16 02-03, 12-19 15-16. Test hours: 12-15 04-06, 12-16 02-03, 12-19 15-16. The test block is the latest first-landers (the 12-15 US evening and night recording, 12-16 US evening, and their later legs on the 12-19 Saturday morning recording), so its mix of routes differs from train, which is mostly US and Europe daytime plus the 12-11 to 12-13 night and weekend recordings.
- **Only airline-style callsigns** (3 letters + digit); private planes and military are left out.
- Altitude of 0 / on-ground fixes are dropped. Small tracking gaps are normal. A gap of more than 45 minutes in one plane's track starts a new flight, so a plane seen at the end of one recording is never labeled with a landing from the next one (it may have flown another leg in between).
- `origin` is only known when we happened to see the takeoff.

## Extra lookup tables
Rebuild with `node make_features.mjs` (it downloads the sources from GitHub; needs the proxy settings written at the top of the script). It ends by merging the research columns in (`merge_research.mjs`, reads `../research/*_sourced.csv`), so the tables are always the merged ones and a rerun gives the same files. Three small tables in `data/`. Empty cell = unknown; we never fill a guess. The first columns of each table come from open data (OpenAP, OurAirports, OpenFlights, route lookups, see `make_features.mjs`). A second block of columns comes from a research pass where every value has a source web address. What the merge changed is in `RESEARCH_MERGE.md`; the full generated report is `data/merge_report.md`.

**Status (2026-12-23):** the three tables were rebuilt after the 12-19 recording, so they match the 944,092 rows of the current dataset. `airports.csv: in_labels` marks 627 airports. `airlines.csv` gained 41 airlines first seen on 12-19 (14 of them have no name in any source, so the name is empty) and lost 8 that only appeared in rows the dataset no longer keeps. `fleet_seen` is recounted from the new train split.

**Idea:** these columns describe the *candidate destinations* (and the plane). They fit a model that scores each candidate airport for a row, for example "remaining range vs distance to this candidate" or "longest runway vs aircraft type".

**Rules for the research columns (all three tables):**
- `sources` holds the web addresses for the row, written as `column,column=address | column=address`. A value that has no address is not used to replace an older value.
- Where the research value replaced an older one and the two differ by more than 5%, the older value is kept in `<column>_openap` (aircraft) or `<column>_prev` (airports, airlines). Empty means "no change".
- Research columns are never mixed into an older column with a different meaning. They get their own name.
- Research columns are about 2026-12 data. `research_as_of` says when each was checked.
- Cities, arrivals and live feeds from the research are not in these tables.

### `aircraft.csv` - one row per aircraft type
Join: `aircraft_type` (dataset) -> `icao_type`. 188 types (70 before). **97.6% of all rows** have their type in the table (93.3% before). The old columns are as before: `name`, `engines`, `engine_type`, `mtow_kg`, `mlw_kg`, `oew_kg`, `max_fuel_l` (litres), `pax_max`, `pax_typical_low/high`, `range_km`, `range_published_km`, `cruise_mach`, `cruise_alt_ft`, `ceiling_ft`, `wingspan_m`, `wrap_*`, `based_on`, `source`.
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
- Coverage of label rows: `timezone` 99.9%, `pax_annual` 84.9%, `movements_annual` 71.6% (all 0% before). Small airports are mostly empty on traffic columns. Empty means unknown, not zero.

### `airlines.csv` - one row per airline (first 3 letters of `callsign`)
Join: `airline` (dataset) -> `icao`. 1,044 airlines (854 seen in our recordings; 190 added from research, most are not in our recordings). 100% of dataset rows have their airline in the table.
- Old columns as before: `name`, `iata`, `radio_callsign`, `country`, `active`, `n_routes`, `hubs_source`, `hub1..hub3` with `_share`, `fleet_seen`, `fleet_seen_types`. **Our route-based hubs are kept unchanged.** `hub1` is filled for 95.7% of rows.
- `name` is filled from the research where it was empty: rows with a name went from 88.1% to 97.5%. A name that was already there is kept. `name_legal` is the research name (often the legal/FAA style, e.g. "DEUTSCHE LUFTHANSA, AG, KOELN").
- `iata`, `radio_callsign`, `country` take the sourced research value when it differs; the old one is in `iata_prev` etc. (72 differences in total, listed in the merge report).
- `official_hubs` = the airline's published hubs from the research, joined with `;`. It is filled for 79.9% of rows (the research list is only partly filled). It is a different thing from `hub1..hub3`: official hubs say where the airline says it is based; `hub1..hub3` say where its recorded routes touch. Use both with care.
- New columns: `alliance`, `business_model` (low-cost, full-service, ...), `parent_group`, `fleet_size` (real fleet, not `fleet_seen`), `fleet_by_type` (JSON text), `focus_cities`, `bases`, `operates_for`, `flight_number_ranges`, `long_haul`, `research_as_of`, `sources`. `fleet_size` covers 90.8% of rows, `alliance` or `business_model` 92.6%.
- **Leakage note (unchanged):** the old hubs use only published route lookups, never our landings or labels, but for an airline with few routes a hub can be one flight's destination; use `n_routes`, and compute `fleet_seen` from train only. The research columns do not use our recordings.

### `conditions.csv.gz` - airport weather and FAA delays over time (experimental)
Built by `wip/model/make_conditions.mjs` from polls of the app's `/api/conditions`. One row per poll of one airport: the 80 most common destinations, each polled about every 15 minutes during the sweeps5 recording (115 minutes, 2026-12-14 from 15:34 UTC, US morning) the sweeps6 recording (115 minutes, 2026-12-15 from 00:59 UTC, US evening) the sweeps7 recording (115 minutes, 2026-12-15 from 04:39 UTC, US night) the sweeps8 recording (115 minutes, 2026-12-16 from 02:05 UTC, US evening) and the sweeps9 recording (71 minutes, 2026-12-19 from 15:36 UTC, Saturday US morning / Europe afternoon). 2,975 rows (polls) over 93 airports; 2,864 have a METAR (1,774 VFR, 631 MVFR, 304 IFR, 155 LIFR); 35 ground-stop, 46 ground-delay-program and 166 departure-delay polls.

Columns: `t` (ms, poll time), `code` (IATA), `icao`, `metar_age_min`, `cat` (VFR / MVFR / IFR / LIFR), `ceil_ft`, `vis_sm`, `wind_dir`, `wind_kt`, `gust_kt`, `temp_c`, `wx`; FAA programs for US airports (empty elsewhere): `gs` (ground stop), `gdp` (ground delay program) with `gdp_avg_min` / `gdp_max_min`, `dep_delay` with `dep_min` / `dep_max`, `arr_delay_avg_min`, `closed`, `n_programs`; `err` (what failed in that poll).

Join: by airport code and time. For a row at time T, use the latest poll with `t <= T`, and ignore polls more than about 1 hour older. Only sweeps5 to sweeps9 rows fall inside the recorded windows, so treat every conditions column as "missing" for the other recordings.

**Leakage warning.** Never look up the conditions of the row's `label`: that column would only be filled for the true answer, and the model would learn to read it. Give conditions to every candidate airport the same way (for example, in the candidate-scoring setup of course lesson 05, as features of each candidate), so the true destination is not special.

Small for now: it is a start for the "does bad weather or a ground stop change where planes go?" question, not enough to train on alone. To record more, run `node wip/model/record_conditions.mjs <out.jsonl> <minutes>` alongside a sweep recording, then rebuild with `make_conditions.mjs`.

## Reading your scores (leakage audit)
A full check for leakage is in `LEAKAGE_AUDIT.md`. No feature gives away the answer. Things to know before trusting a number:
- **Report scores split by "flight number seen in train" vs "not seen".** Many flights repeat daily. On test, 34.2% of rows have a callsign that is also in train, and "predict that callsign's usual train destination" is right 88.6% of the time for them (30.3 points of top-1 for free). On val it is 25.1% of rows, right 76.2% of the time (19.1 points). So test is roughly 11 points easier than val for this reason alone, and a model that is good at new flights can look worse than one that only memorises.
- **The split is by plane, not strictly by time.** A plane goes to the split of its first landing, and many planes fly several legs, so 23.2% of train rows are timestamped after the test block starts (4,168 of 9,744 train planes have such a row). The 12-19 recording makes this more visible: train, val and test all have rows from it (49,314 / 8,235 / 21,454), because planes that first landed on 12-10 to 12-16 flew again that Saturday. No plane is in two splits, so no flight leaks; but "train on the past, test on the future" is only roughly true.
- **Do not use `airports_in_labels.csv` or `airports.csv: in_labels` as a candidate filter or feature.** They are counted over all splits. 27 of the 627 airports never appear as a train label (16 of them are test labels, 0.68% of test rows; 14 are val labels, 0.41% of val rows). The effect used to be about zero; for a "top 20 by popularity" prior it is now larger (test rows covered: 35.2% for the all-split top 20 vs 31.2% for the train-only top 20), so use a train-only list.
- **Research columns are mostly filled for busy airports** (e.g. `pax_annual` is filled for 79% of test labels but 22% of all airports), so "has data" says "big airport". Fine as a feature, but know that it is one.
- **Route lookups** (adsbdb/routeset/flights.json) cover 20% of train rows, 27% of val and 12% of test (any callsign that was looked up; counted over rows). If you use them, add a `route_known` flag and compare scores with and without it.
- **Conditions** (above) cover 48% of train rows, 99.2% of val and 99.9% of test (a row counts as covered when some airport was polled in the 60 minutes before it), only for 93 airports. The label airport itself has a poll in that hour for 29% of train rows, 60% of val and 64% of test. Do not train on them as if they were always there.

## Suggested first steps
1. **Look first.** Plot lat/lon of the rows coloured by label for 5 big airports; plot `t_to_land_min` vs `alt_ft`. Check which columns are empty.
2. **Dumbest baseline.** Always predict the most common destination. Then: "the biggest airport roughly ahead" - take the airports from `airports_in_labels.csv`, keep those within about 20 degrees of `track_avg5` from the plane, pick the nearest big one. Score it by top-1 and top-5 accuracy on val. Any neural network has to beat these.
3. **Simple model.** Start with just the numbers (lat, lon, altitude, speed, vertical rate, sin/cos of the headings, turn rate), then add airline and aircraft type as categories. Compare against the baseline; see which features help.
4. **Think about the output.** There are hundreds of classes, most with few examples. Try predicting only the top 30 destinations plus "other", or predict a location (lat/lon of the destination) instead and pick the nearest airport. Report top-5 accuracy and the distance error in nautical miles as well, since "the wrong airport next door" is a smaller mistake than "the wrong continent".
5. **Slice the score.** Using `t_to_land_min` (only for analysis), see accuracy for rows 90, 60, 30 and 10 minutes before landing. Also compare rows with and without `origin`. Only touch the test set at the very end.

## Taxi times (gate-to-gate groundwork, experimental)
Our sweeps only see aircraft far from the ground, so they have almost no taxi data. Two scripts record and measure it.

- `record_ground.mjs <out.jsonl> <minutes> [ATL,ORD,...]` asks adsb.lol and adsb.fi (one request at a time, alternating, 1.5 s apart) for a small circle (7 to 9 nm) around 8 airports (ATL ORD DFW DEN LAX JFK LHR AMS; FRA CDG MIA SEA CLT also known), each airport about every 15 s. One line per answer: `{t, ap, src, ac:[[hex, callsign, lat, lon, alt, gs, track, type, seen_pos, rate]]}`. `alt` is `-1` on the ground. The fix time is `t - seen_pos`; a fix already written is not written again. Run it with `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` behind the agent proxy.
- `make_taxi.mjs <rec.jsonl...> [--out data/taxi.csv.gz]` builds `data/taxi.csv.gz` and `data/taxi_summary.txt`.

**How ground aircraft look.** adsb.lol and adsb.fi both send `alt_baro: "ground"` (the app's `/api/traffic` turns that into `alt = -1`) plus `gs` in knots and `true_heading`; `track` is often missing on the ground. Many ground aircraft have no `flight` (callsign), and some are old: `seen_pos` can be 10 to 60 s or more, so we use `t - seen_pos`. airplanes.live (needs a key) and adsb.one (Cloudflare block) and re-api.adsb.lol (key) do not work from here. adsb.lol answers 429 if asked too fast; the recorder waits 20 s and tries the other feed. Also on the ground: service vehicles (callsign like `OPS1`, type `SERV`) and tugs; they are in the recording but never fly, so they make no rows.

**Rows.** One row per taxi-out (`event=out`) or taxi-in (`event=in`) seen. Columns: `airport, event, callsign, hex, type, start_utc, end_utc, taxi_out_min, taxi_in_min, rwy, start_kind, end_kind, n_fixes, max_gap_s, err_s, use, flags`. **Train only on `use=1`.** Other rows are kept for inspection; some of them carry a time that is only a lower bound.

`err_s` is how far the time can move given when fixes were heard: half the interval in which the start happened plus half the interval in which the end happened. It does not cover picking the wrong event (a hold taken for the gate).

**Detection rules.**
- A "ground run" is consecutive fixes with `alt = -1`, split by a gap over 600 s or a change of airport, and joined to an airborne fix only if 150 s or less away. An "airborne" fix under 50 kt is dropped.
- Pushback: the aircraft moves slowly (8 kt or less) opposite to its heading, 25 m or more in total.
- Taxi-out: start = middle of the interval between the last still fix (`gs < 1`) before the last pushback and the next fix (`start_kind=pushback`, the only usable kind). Without a heard pushback the row is `stand_dwell` or `dwell` (`start_unconfirmed`) or `first_seen` (`left_censored`). End = middle of last ground fix and first air fix.
- Taxi-in: start = middle of last air fix and first ground fix. End = the first still spell that the plane does not move on from, and that is confirmed: still 10 min (`parked`), followed by a pushback (`before_pushback`), transponder silent while still and the recording going on 10 min or more (`vanished_at_stop`), or still 2 min on a learned stand (`stand_dwell`). Otherwise `censored`.
- Stands are learned from the recordings: places where an aircraft stood 10 min, or 2 min if it never flew. "On a stand" = within 60 m of another aircraft's.
- Flags that exclude a row: `left_censored`, `start_unconfirmed`, `censored`, `implausible` (under 1 min, out over 90, in over 60), `slow_liftoff` (first air fix under 80 kt), `wide_bound` (`err_s` over 90). Information only: `gappy` (a gap over 60 s inside the taxi), `liftoff_gap`, `few_fixes`, `late_first_fix`, `vanished_at_stop`, `lost_while_moving`, `open_at_end`, `no_stop_after_landing`.
- `rwy`: runway end guessed from the heading, matched to the runway names in `airports.csv` (25 degrees). Parallel runways give `26L|26R`.

**Why the earlier table was wrong.** It started taxi-out at the last 2-minute stop. Where a pushback was heard, 77 of its 79 "clean" taxi-outs started more than 1 min after it (median about 6.5 min): the engine-start stop or a queue hold cut off the front.

**Checks.** `taxi_summary.txt` has the baseline, its leave-one-out error and a self-check that thins dense tracks and extracts them again. The self-check shows robustness to missing fixes, not agreement with airline off-block and on-block times, which we do not have. No outside taxi figures were used. One independent check of `vanished_at_stop`: of 12 such planes heard again 10 min or more later, 9 reappeared within 14 m, 2 at 58 and 89 m, 1 at 616 m.

**Limits.**
- `use=1` favours short taxis: in a 1-hour recording a long one is more often cut off.
- Airport medians do not yet beat the pooled median on unseen recordings. Do not treat the per-airport numbers as settled.
- MIA, ORD and DFW: about 70 to 75 percent of moving-on-the-ground time falls in gaps over 60 s (DEN 5, SEA 1), and almost no pushback is heard. MIA was sparse on both feeds. ORD and DFW were recorded once, almost only from adsb.fi, so adsb.lol may do better there (not tested).
- Heading on the ground is what the transponder sends; a plane that sends track instead of heading shows no pushback and gets no usable taxi-out.

**Hours needed** (linear scaling from 1 to 2 hours, so rough): for 100 usable rows in each direction, about 12 h of recording covers DEN, ATL, LAX, SEA and LHR, and about 30 h covers JFK and AMS. CLT departures, DFW, ORD and MIA do not get there at the present coverage. Spread the hours over several days and times of day.

First 5-minute test (not usable as data): 58 rows, of which only 1 was clean (ATL taxi-out 1.1 min), as expected from a window that short. Long recordings: `/tmp/.../scratchpad/model/data/ground1.jsonl` (110 min).

**Status (2026-12-24):** 1,772 rows, 507 usable (211 out, 296 in), from `data/ground1.jsonl.gz` (Saturday 12-19 midday, 110 min) and `data/ground2.jsonl.gz` (Wednesday 12-23 US evening, 100 min). Both files are complete, so `node wip/model/make_taxi.mjs wip/model/data/ground1.jsonl.gz wip/model/data/ground2.jsonl.gz` rebuilds the table exactly. JFK taxi-out was 39.8 min at the median (19 planes, one evening) against 14.6 pooled, so the airport and the hour both matter.
