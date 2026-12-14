# arrivals-us (helper notes, 2026-12-13)

## Produced
1. `_derived/arrival_profiles.csv` — COMPLETE. 209 airports with >= 5 recorded landings (89 US ICAO "K..."; the rest Europe and elsewhere).
   - Script: `/home/claude/scratch/arrivals-us-bin/arrival_profiles.py` (rerun: `python3 -I arrival_profiles.py <wip/model> <site/airports.json> <out.csv>`, ~15 s).
   - Landings: line-by-line Python port of `make_dataset.mjs` (tracks = hex+callsign, airline callsigns, fixes >= 20 s apart, 3 h gap = new track; `destAt` landing test). It finds 6,258 landed tracks, the same count DATA.md gives, so the port matches.
   - Per flight and per distance D (100/50/20 nm, great circle to the airport point in site/airports.json): the fix up to the landing fix whose distance is closest to D (ties go to the later fix); skipped if more than 5 nm off. `n_flights` = landed tracks; extra columns `n_at_100nm`, `n_at_50nm`, `n_at_20nm` = flights that had such a fix (many tracks start inside 100 nm because recording sessions were ~2 h, so n_at_100nm is often 50-70% of n_flights).
   - Percentiles: linear interpolation. `main_arrival_bearings`: top 3 of 8 compass sectors (45 deg, N = 337.5-22.5) of the bearing airport -> plane at the 100 nm fix, with shares.
   - Basis: owner's recorded ADS-B, 2026-12-10 to 2026-12-12 (one 17 min block + two ~2 h blocks; US night / Europe morning only). Expect bias: few hours of day, one runway configuration per airport, cargo-heavy US mix (MEM, SDF).
   - Limits: labels inherit DATA.md noise (nearby-airport mix-ups). `flights.json.gz` has no landings (`land` is null for all 7,673 records), so it adds nothing.
2. `_parts/arrivals.us.json` — SKELETON ONLY. 100 airports keyed by ICAO with name, FAA locid, CY2025 enplanements and rank, and the source. `stars`, `holding_fixes`, `corridors`, `systems` are empty; `as_of` is empty.
   - Builder: `/home/claude/scratch/arrivals-us-bin/build_arrivals_us.py` fills all four from the CIFP file and the d-TPP metafile once they can be downloaded:
     `CYCLE_DATE=2026-11-26 CIFP_URL=https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_261126.zip CHECK=1 python3 -I build_arrivals_us.py faa_cy2025_top100.txt <site/airports.json> <out.json> <FAACIFP18> <d-TPP_Metafile.xml>`
   - The ARINC 424 column positions were written without a real file to test against. I ran it only on a synthetic file, so the code runs but the column positions are not checked. `CHECK=1` compares parsed airport reference points with airports.json and stops if more than 2 nm off. Holding courses come out as published (magnetic), not true.

## Blocker
`aeronav.faa.gov` (CIFP zip, d-TPP metafile and chart PDFs) and `www.faa.gov` are refused by this sandbox's egress proxy for curl (HTTP 403 at CONNECT; the proxy said the host isn't allowed for this session). WebFetch could read faa.gov HTML/PDF pages, but it can't download a zip or a ~tens-of-MB XML. I did not use mirrors or third-party copies.
- From the FAA CIFP download page (WebFetch), the current cycle is CIFP_261126, effective 2026-11-26 to 2026-12-24, at https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_261126.zip. The next one is CIFP_261224. d-TPP cycle 2612 runs 0901Z 2026-11-26 to 0901Z 2026-12-23, per the FAA d-TPP search page.
- To unblock: allow aeronav.faa.gov in the sandbox and run the builder above.
- I also checked KATL's d-TPP search page (https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/search/results/?cycle=2612&ident=KATL). It listed STAR charts CHPPR ONE, GLAVN TWO, GNDLF THREE, HOBTT THREE, JJEDI FOUR, ONDRE ONE, OZZZI TWO and SITTH THREE (all RNAV) on page 1 of 3. That list may be incomplete, so I left it out of the JSON.
- `systems` (ATL corner posts, NY/Chicago gates, metering fixes): I found no FAA/ARTCC document in one search. FAA NTAP "Atlanta TRACON Preferred Arrival Routes" pages exist (https://www.faa.gov/air_traffic/publications/atpubs/ntap_jan_18/SE10000.html), but they date from 2018, so I didn't use them. Left empty.

## Sources and terms
- FAA, "CY2025 ACAIS Final Enplanements at All Commercial Service Airports (by rank)", 2026-09-24: https://www.faa.gov/airports/planning_capacity/passenger_allcargo_stats/passenger/arp-cy2025-commercial-service-enplanements.pdf — US government work, public domain. Read through WebFetch. Its summary said the PDF's state and locid columns were garbled in extraction and rebuilt from the codes/cities. Ranks, names and enplanement counts are as printed. Spot-check against the PDF when aeronav/faa.gov access exists.
- ICAO codes: looked up from the app's `site/airports.json` by FAA locid (all 100 found). Note: rank 51 is "DJT, President Donald J Trump International, West Palm Beach" in the FAA list. airports.json gives ICAO `KDJT`. I did not verify this ICAO code against an FAA source; the CIFP run will confirm it, since CHECK flags missing airports.
- FAA CIFP download page: https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/download/ — the page carries no license text. FAA aeronautical data is a US government work (public domain).
- Owner's recorded ADS-B: `wip/model/data/sweeps*.jsonl.gz`.

## Gaps
- arrivals.us.json has no procedure data (blocked, see above).
- arrival_profiles: tail airports have 5-10 flights, so treat their percentiles as rough. For two airports no flight had a fix within 5 nm of 100 nm, so those cells are empty.
