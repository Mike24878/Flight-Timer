# arrivals-gaps (helper notes, 2026-12-13)

## Produced
- `_parts/arrivals.us.more.json`: 20 US airports (FAA CY2025 top 20). Same schema as arrivals.us.json, plus `airport_ref`, per-STAR `rnav`, `transitions`, `notes`, `chart_read`, `cycle`; corridor rows carry `star`, `bearing_from_deg`, `bearing_to_deg`, `fixes`, `basis`.
  - 229 STARs (names + chart PDF URLs) from the FAA d-TPP search pages, cycle 2612 (2026-11-26 to 2026-12-24). The lists are complete: each airport's page 1 runs from MIN rows through to IAP/DP rows, so no STAR rows spill onto page 2 (checked on KATL page 2).
  - 74 STAR charts were read through WebFetch. That covers all 63 conventional (non-RNAV) STAR entries at the 20 airports (62 charts; DVALL FOUR is listed under both KMIA and KFLL), all 8 KATL RNAV STARs, and 4 KLAX RNAV STARs. Each yielded transitions, printed navaids, and landing-direction / runway notes.
  - 175 entry fixes; 82 have coordinates. Those 82 are VOR/VORTAC navaids where a transition begins, with coordinates from OurAirports navaids.csv. The other 93 are RNAV waypoint names, plus EHK, without coordinates.
  - 63 corridors, built from bearings (true, great circle) from the airport reference point to the transition-start navaids. 21 of them are marked `WEAKER`: the transition starts could not be read, so they use the chart's printed navaids that lie at least 40 nm from the airport.
  - 5 holding fixes: KLAS BLD (lost-comms hold, 8000 ft or last assigned, from 4 STARs), KLAS HOLDM, KSEA SEA (lost comms), KIAH CHVRN (MHA 16000), KDEN GOULL. Courses and turns were not readable from the chart text, so they are null.
  - 3 systems: flow-dependent STAR pairs from the chart notes. KATL GNDLF (east) / HOBTT (west); KATL SITTH (east) / JJEDI (west); KDFW CEDAR CREEK (north) / YEAGR (south), props.
  - KCLT and KDTW: STAR names only (all RNAV, no charts read). KATL: transitions, but no coordinates (RNAV only).
- `_parts/arrivals.eu.more.json`: 12 European airports.
  - LOWW (complete from one chart): 14 STARs, each with its start fix and the coordinates printed on the chart, 14 single-bearing corridors, and 7 holdings. Each holding has the inbound course (true and magnetic), turn, MHA and 1-minute leg, all from the Austro Control eAIP STAR chart AD 2 LOWW 11-1. The edition is valid 2026-11-27; the route pages are AMDT 263 (2022-10-06) and the holding page is AMDT 254 (2022-01-27).
  - Point Merge systems for 10 airports from the EUROCONTROL Point Merge catalogue (July 2026, published 2026-10-19): ENGM 2011, ENBR 2014, EIDW 2012, LFPG 2013 (MOPAR entry / KOLIV merge point), GCRR 2014, GCFV 2014, LTFM 2018, LTFJ 2018, LIME 2019, LPPT 2024. Each has the design note. The catalogue counts 14 ECAC implementations. EGLC, EGKB, ENVA and ENZV are not in the top-100 list, so they were not added.
  - EHAM: 1 corridor. The STAR RKN 2A starts at the Rekken VOR-DME (RKN), which lies on bearing 97 deg at 74 nm; position from OurAirports.

## Sources and terms
- FAA d-TPP search results pages (www.faa.gov ... dtpp/search/results/?cycle=2612&ident=K...) and chart PDFs (aeronav.faa.gov/d-tpp/2612/*.pdf), read by WebFetch. These are US government works in the public domain. curl to both hosts is blocked by the proxy.
  - The chart text came out of WebFetch's PDF extraction at OCR quality. I stored only items the extractor read clearly and left out anything it marked unclear. Navaid identity was checked against the ident and frequency printed on the chart.
- OurAirports navaids.csv and airports.csv, from raw.githubusercontent.com/davidmegginson/ourairports-data (the official repo). They are public domain: ourairports.com/data says "All data is released to the Public Domain". The github.io host is blocked by the proxy.
- Austro Control eAIP (eaip.austrocontrol.at). Copyright ACG; commercial reproduction needs consent. I stored facts only: names, coordinates, courses and levels. No chart images or text were copied.
- EUROCONTROL Point Merge catalogue PDF and the concept page (www.eurocontrol.int), read by WebFetch. curl to that host is blocked.
- LVNL EHAM STAR chart (already cited by arrivals-eu), used only for the RKN STAR name.

## Conflicts and caveats
- OurAirports frequencies differ from the current FAA charts for 9 navaids, while the ident and name match: LHS, PMD, SXC, JLI, PGA, RBG, RSW, SRQ, AXN. The OurAirports frequencies look out of date. I kept the OurAirports positions and flagged each one in `basis`; they were not cross-checked against FAA NASR.
- EHK (Enoch, KLAS BLAID TWO) is not in OurAirports, so its coordinates are null.
- "WEAKER" corridors assume that the distant navaids printed on a chart lie on its routes. They can be wider than the real arrival stream. For example, KSEA GLASR includes Cranbrook YXC at 278 nm.
- US holding courses are null. Hold symbols do not survive text extraction.
- LOWW: the airport reference point is from OurAirports, and the bearings are true.

## Blocked or not reached
- WebSearch: the shared per-turn budget (200) was used up before I started, so every source had to come from URLs I already knew or found by navigating.
- UK (EGLL BNN/BIG/LAM/OCK, EGKK, EGSS): no UK AIP or NATS page could be reached. I added no London stacks, because nothing I could reach gave the holding facts. The four VOR positions are in OurAirports if a source is found later.
- DFS (Germany) BasicIFR: refused by robots.txt. France SIA AD 2 pages (LFPG, LFPO): the text exceeds WebFetch's 120,000-character cap before AD 2.22/2.24. LVNL ENR 4.4: client error; the EHAM STAR chart text doesn't attach coordinates to fix names.
- ENAIRE: has an "Accept" modal, so I did not use it. Czech (aim.rlp.cz), Portugal (ais.nav.pt) and Finland (ais.fi) eAIPs are frameset-only, and guessed page paths failed. Naviair, PANSA, LFV and HungaroControl had no reachable AIP links. Avinor: the AD 2 ENGM page is over the size cap.
- FAA NASR/CIFP (RNAV waypoint coordinates): blocked as before, so RNAV entry fixes have no coordinates.
- Fetch log: /home/claude/scratch/arrivals-gaps-bin/fetchlog.txt (132 WebFetch calls over about 2 hours, at most 60 per rolling hour).

## Rebuild
`python3 -I /home/claude/scratch/arrivals-gaps-bin/build_us.py <navaids.csv> <airports.csv> us_stars_raw.txt us_charts.jsonl _parts/arrivals.us.json _parts/arrivals.us.more.json`, and the same pattern for build_eu.py (data in eu_data.py). Raw OurAirports files are in /home/claude/scratch/arrivals-gaps/.
