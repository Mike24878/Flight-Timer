# Big research brief for a second Claude session (with internet access)

Copy everything below the line into the other session.

---

You are the research lead for "Flight Timer". It is a personal study timer that follows a real live flight on a map; the study session ends when the plane lands. The owner is a student who cares a lot about prediction accuracy. They are building and training a neural network over winter break that predicts **which airport a flying plane will land at**, and later **when**. Your job is to produce large, accurate, **sourced** reference data and research that feed that model and the app.

## How to work
- **Plan first, then run in parallel.** Split the work into the workstreams below and run many subagents at once: one per workstream, plus per-chunk subagents for the big tables (for example 10 airlines each).
- **Verify everything.** After each table is built, a separate auditor subagent re-checks a random 15% of cells against the cited source and fixes or blanks any wrong ones. Report the audit error rate.
- **Never invent.** Every number needs a source URL. If you can't source a value, leave it empty. A blank is fine; a guess is not. Mark values that come from secondary sources.
- **Respect terms of use.** No scraping against a site's terms and no paywalled data. Record each source's license or terms. Prefer official documents (manufacturers, FAA/EASA, AIPs, airport authorities, airline investor reports).
- **Record dates.** Add an `as_of` date wherever a value changes over time, such as fleets, hubs and passenger counts.
- **Output files.** Produce each deliverable as a file with the exact name given. If you can't create files, print each one in its own code block, headed by the file name. CSV uses UTF-8 with a header row. JSON is valid JSON.
- **Keep going.** These are large tasks. Breadth and correctness both matter. When one workstream finishes, deepen the coverage of another.
- At the very end, write `REPORT.md`: what each file contains, coverage, audit results, sources and licenses, known gaps, and conflicts between sources with the choice you made.

---

## Workstream 1: Aircraft reference → `aircraft_sourced.csv`
One row per ICAO type designator. Cover at least these types, and add any other type flown by airlines or common business jets in the US and Europe (aim for 150+):
A19N A20N A21N A318 A319 A320 A321 A332 A333 A338 A339 A342 A343 A345 A346 A359 A35K A388 A306 A30B A310 BCS1 BCS3 AT43 AT45 AT72 AT75 AT76 B712 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B3XM B744 B748 B752 B753 B762 B763 B764 B772 B773 B77L B77W B778 B779 B788 B789 B78X MD11 MD82 MD83 MD88 MD90 CRJ1 CRJ2 CRJ7 CRJ9 CRJX DH8A DH8B DH8C DH8D E135 E145 E170 E175 E75L E75S E190 E195 E290 E295 E545 E550 E55P E50P PC12 PC24 C25A C25B C25C C510 C525 C550 C560 C56X C650 C680 C68A C700 C750 CL30 CL35 CL60 GLEX GL5T GL7T GLF4 GLF5 GLF6 G280 FA50 FA7X FA8X F900 F2TH LJ35 LJ45 LJ60 LJ75 H25B BE20 BE30 B350 BE9L BE40 SW4 C208 C406 PA31 PA34 P28A SR22 TBM9 TBM7 SF34 SB20 D328 J328 B461 B462 B463 RJ85 RJ1H F100 F70 A400 C130 C17 IL76 AN12 AN124 B703 KC35 K35R.

Columns: `icao_type, manufacturer, model, variant_notes, engines, engine_type (turbofan/turboprop/piston), wake_category (ICAO/RECAT), mtow_kg, mlw_kg, mzfw_kg, oew_kg, max_fuel_l, max_payload_kg, pax_max_cert, typical_seats_2class, typical_seats_1class, range_published_km, range_payload_basis, cruise_mach, cruise_ktas, max_ceiling_ft, typical_cruise_fl_band, wingspan_m, length_m, takeoff_field_length_m (MTOW, ISA, SL), landing_field_length_m (MLW), approach_speed_kt (Vref at MLW), icao_aerodrome_ref_code (e.g. 4C), faa_adg, faa_aac, freighter_variant (Y/N/both), first_flight_year, in_production (Y/N), source_urls`.

Best sources: Airbus "Aircraft Characteristics – Airport and Maintenance Planning" (AC) documents, Boeing "Airplane Characteristics for Airport Planning", Embraer, Bombardier and ATR airport planning manuals, EASA/FAA type-certificate data sheets, and the EUROCONTROL Aircraft Performance Database.

## Workstream 2: Airlines → `airlines_sourced.csv`
Cover the 300 biggest passenger and cargo airlines worldwide, plus every US and European regional operator and major charter or ACMI operator.
Columns: `icao, iata, name, radio_callsign, country, alliance, business_model (full-service/low-cost/ultra-low-cost/regional/cargo/charter/ACMI), parent_group, fleet_size, fleet_by_type (JSON, e.g. {"A320":63,"A321":40}), hubs, focus_cities, bases (low-cost crew bases), operates_for (for regionals: which brands), flight_number_ranges (for regionals and brands, e.g. "UA 5000–6299 SkyWest"), long_haul (Y/N), as_of, source_urls`.

## Workstream 3: Callsign formats → `callsign_formats.csv` + `callsign_formats.md`
This is critical for matching a live plane to its flight number. Many airlines broadcast callsigns that differ from the flight number:
- **Alphanumeric callsigns:** for example BAW12AB, EZY48WT, RYR1AB, DLH4YK, KLM73V and EWG3PG.
- **Offsets:** callsign 1234 while the flight number is 234.
- **Regional prefixes.**
- **Charter codes.**

For each of the 150 biggest airlines in Europe and North America, document: whether they use alphanumeric callsigns, how often, any known mapping rule, and how to recover the flight number (often impossible; say so). Cite sources such as ICAO and EUROCONTROL callsign-similarity documents, airline ops material and spotter references.
Columns: `icao, iata, uses_alphanumeric (never/sometimes/mostly), pattern_examples, numeric_rule, recoverable (Y/N/partial), notes, source_urls`.

## Workstream 4: Airports deep data → `airports_sourced.csv`
Cover the 400 busiest airports worldwide, plus every airport in North America and Europe with scheduled jet service.
Columns: `iata, icao, name, city, metro_area, country, timezone (IANA), elevation_ft, pax_annual (latest year, plus the year), movements_annual, cargo_tonnes_annual, n_runways, runway_list (JSON: ident, length_ft, width_ft, surface, ILS categories), longest_runway_ft, curfew (hours and rules), slot_coordinated (IATA level 1/2/3), main_airlines (top 5 by seats), is_hub_for, is_cargo_hub_for, international (Y/N), customs, typical_runway_config (most common arrival runways), source_urls`.
Sources: ACI World traffic reports, airport authority annual reports, national AIPs, FAA and EUROCONTROL data, OurAirports (public domain) for the base data.

## Workstream 5: Arrival procedures → `arrivals.json`
For the 100 busiest airports in the US and Europe, record what an arriving plane looks like in the last 150 nm, because it helps predict where it lands:
- STAR names and entry fixes with lat/lon;
- holding fixes with lat/lon;
- typical altitude at 100, 50 and 20 nm out;
- arrival directions (corridors as bearing ranges);
- any well-known downwind or point-merge systems (for example the London stacks BNN, LAM, OCK and BIG; the Paris and Dublin point-merge systems; Chicago and New York arrival gates).
Use official AIPs (FAA d-TPP charts, eAIP of each country) and cite chart names and dates. Output JSON keyed by ICAO.

## Workstream 6: Cities → `cities_sourced.csv`
For every city served by the airports in workstream 4, record:
`city, country, metro_population, population_year, gdp_per_capita_usd, is_capital, tourism_arrivals_annual, airports_serving (list), main_airport, timezone, lat, lon, source_urls`.
Sources: UN World Urbanization Prospects, OECD metro data, national statistics offices, the World Bank.

## Workstream 7: Live airport feeds → `airport_live.json`
When the tracked plane nears its destination, the app will offer a live view and sound of that airport.
- **video:** YouTube live airport webcams and plane-spotting channels. Give the **channel ID** (UC…) so the app can embed `https://www.youtube.com/embed/live_stream?channel=<ID>`, plus one current video URL as evidence, the schedule (24/7 or the usual hours) and the view (which runways).
- **audio:** live ATC audio only where the provider explicitly allows embedding or third-party playback; quote the terms. LiveATC.net restricts embedding, so list it as type `link`.
- **link:** official airport webcam pages and LiveATC airport pages.

Cover as many airports as have real feeds; check all the busy ones above and famous spotting spots (SXM, LCY, ZQN, GIB, SBH, TGU, MDW, BUR, SAN and others you find).
Format: `{"LAX":[{"type":"video","title":"…","channel_id":"UC…","example_url":"…","source":"…","schedule":"24/7","view":"…","verified":true,"verified_date":"YYYY-MM-DD","terms":"…"}]}`.
Only include feeds you actually confirmed.

## Workstream 8: Data sources survey → `sources_survey.md`
Survey every free or low-cost source of data the app and model could use, with license, rate limits, coverage, freshness and whether a personal app may use it:
- **Live ADS-B:** adsb.lol, adsb.fi, airplanes.live, OpenSky, ADS-B Exchange and others.
- **Callsign→route databases:** adsbdb, VRS standing data, OpenSky routes, adsb.lol routes and others.
- **Schedule data:** airline timetables, OAG/Cirium (paid: note the price), FlightAware AeroAPI pricing, AviationStack, AeroDataBox and others.
- **Winds aloft:** Open-Meteo, NOAA GFS, ECMWF open data, aviationweather.gov.
- **Airport and runway data.**
- **NOTAMs, airport delays and ground stops:** FAA NAS status.
- **METAR/TAF.**
- **Historical flight data sets** for training, such as the OpenSky historical database, EUROCONTROL R&D data and Kaggle data sets.

For each source: what it is, the URL, the terms, a "can a personal app use it" verdict and a "how it could improve destination or ETA prediction" note.

## Workstream 9: Research literature → `literature_review.md`
Find and summarize the research on:
1. predicting the destination of an aircraft from a partial trajectory;
2. estimating the time of arrival (ETA) for flights, especially machine-learning methods;
3. trajectory prediction with neural networks (LSTM, transformer and graph models).

For each of 25–40 papers: citation, link, data used, features, model, accuracy and the key takeaway for a student building a first model. End with a synthesis: which features matter most, which simple baselines are hard to beat, and the common pitfalls (data leakage, splitting by flight, class imbalance).

## Workstream 10: Winter-break ML course → `course/` (several markdown files)
The owner wants to **learn** to build and train the model themselves. Write a self-paced course for about 3 weeks of evenings, built on their actual data set:
- **Inputs:** each row is a snapshot of a plane in the air, with lat, lon, altitude, ground speed, track, vertical rate, a 5-minute track history, aircraft type, airline callsign and an origin if known. The label is the destination airport (IATA code; about 450 classes, long-tailed). The data is split by aircraft into train, val and test.
- **Lookup tables:** aircraft specs, airports (runways, city population) and airlines (hubs, recorded fleet). `t_to_land_min` is for analysis only, because it would leak the answer.

Lessons:
1. Python, pandas and plotting basics on this data.
2. Baselines: nearest airport ahead along the track, and "most common destination for this airline".
3. Logistic regression and gradient-boosted trees.
4. Feature engineering: bearing and distance to each candidate airport, descent geometry, range feasibility, hub features.
5. The **candidate-scoring formulation**: score each nearby airport and take a softmax over the candidates, compared with a 450-way classifier.
6. A first neural network in PyTorch.
7. Sequence models on the track history.
8. Evaluation: top-1 and top-3 accuracy, accuracy by minutes-to-landing, calibration, and avoiding leakage.
9. Exporting a small model to run in the browser (ONNX Runtime Web or TensorFlow.js) for a static web app.

Each lesson has explanations in simple English, exercises, hints and separate solution files. Use only free tools (Python, Jupyter or Colab, scikit-learn, PyTorch).

## Workstream 11: Feature and UX ideas → `ideas.md`
Research comparable apps: Flightradar24, FlightAware, Flighty, Forest, Focus Flight-style study apps and plane-spotting apps. List 40+ concrete feature ideas for a study timer that follows a real flight. Rank them by value and effort, with notes on accuracy and data needs. Include research on focus and study techniques (Pomodoro evidence, spacing, interleaving) that the app could build in, with citations.

## Workstream 12: iOS integration research → `ios_integration.md`
The app is a PWA added to the iPhone home screen. Research and document:
- Web Push on iOS (16.4+): limits and reliability.
- Live Activities and lock-screen options (impossible for PWAs? Confirm, and suggest alternatives).
- Opening Shortcuts and app URLs from a PWA.
- The Foqos app (an iOS app-blocking app): its profile links `https://foqos.app/profile/<UUID>`, NFC and QR triggers, and whether Shortcuts actions exist.
- Screen Time APIs.
- Background audio for ATC streams in a PWA.
- Wake Lock support.

Cite Apple documentation and WebKit release notes.

---
Final deliverables: all files named above plus `REPORT.md`. Do not stop early: when a workstream is done, extend coverage (more aircraft, more airlines, more airports, more feeds) and run another audit pass.
