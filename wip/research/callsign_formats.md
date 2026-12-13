# ATC callsigns vs. flight numbers: what the app can and cannot match

As of 2026-12-13. Companion table: `callsign_formats.csv` (160 rows). Per-airline statistics: `_derived/callsign_stats.csv` (985 prefixes). Script: `/home/claude/scratch/callsigns-bin/stats.py` and `build_formats.py` (copy into the repo if you want to rerun it).

## Answer first

- **Many European airlines do not broadcast their flight number.** In the owner's recordings, Ryanair, easyJet, Vueling, Jet2, Transavia, Brussels, airBaltic, AJet, Eurowings, Swiss, Finnair, Turkish, Qatar and others put letters into 80-98 % of their callsigns (`RYR1AB`, `EZY12HC`, `DLH4YK`). For these, the flight number **cannot be computed** from the callsign. No published rule exists, and the published examples show none: BA238 flies as BAW29G, RYR9647 became RYR9QV, UAE408 became UAE58E.
- **US and Canadian airlines are almost entirely numeric.** Delta, Southwest, Alaska, JetBlue, Frontier, Allegiant, WestJet, FedEx and the regionals showed 0 alphanumeric callsigns out of 3,000+ distinct callsigns. American and United each showed only 2.
- **Even a numeric callsign is not guaranteed to equal the flight number.** Flightradar24's published example is KL605 operating as KLM281. Many airlines zero-pad (`AFR002`, `IBE0124`). The owner's adsbdb file does **not** store the IATA flight number, so identity could not be verified for any airline from owner data.
- **Practical consequence:** to find a saved flight number in the sky, the app needs a callsign-to-flight-number source (a schedule or route database lookup). It must not rely on string arithmetic. String arithmetic is only a fallback for numeric-only airlines (see "Matching rules").

## 1. The rules (published, primary unless marked)

| Rule | Source |
|---|---|
| A flight-plan aircraft identification is "the ICAO designator for the aircraft operating agency, followed by the flight identification", **max 7 alphanumeric characters** (examples KLM511, NGA213, JTR25). | FAA AIM Appendix 4, FAA Form 7233-4 Item 7, which follows ICAO Doc 4444: https://www.faa.gov/air_traffic/publications/aim_html/appendix_4.html |
| Normal format: 3-letter ICAO operator designator followed by **1 to 4 alphanumeric characters**. Recommended shapes: `n, nn, nnn, nnnn, nA, nnA, nnnA, nAA, nnAA`. Avoid O and I. Avoid runway-like `01-36 L/R`. For `nnn`, avoid a final 0 or 5. Cites ICAO Doc 4444 Field 7(a) and Doc 8585. | EUROCONTROL "Call Sign Similarity Rules": https://www.eurocontrol.int/archive_download/all/node/13641 |
| The CSST "Flight ID" is "that part of the call sign which can be changed to avoid call sign similarity". It is initialised from the commercial flight number (CFN) and then changed by the tool. "Moving from commercial flight numbers to alpha-numerics can mean a big change." Acceptable formats are `n, nA, nnA, nnnA, nAA, nnAA`. France allows domestic flights to use an IATA-style ID (the guide gives both `nnnAA` and `AAnnnAA`, inconsistently). | EUROCONTROL CSST User Guide, Ed. 8.0, 2021-04-28: https://www.eurocontrol.int/archive_download/all/node/9248 |
| US: "The combination of call sign designator and flight number must not exceed seven alpha-numeric characters." Part 121/135 operators "may use a letter as the final character ... as long as it is preceded by a numeral". No other letters are allowed. | FAA AC 120-26M (2018-09-10), §7.1.b: https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_120-26M_Assignment_of_Call_Signs_9_10_18_(signed).pdf |
| US controllers say the "call sign followed by the flight number in group form" ("United One Zero One"). The page fetched shows JO 7110.65V text. | FAA JO 7110.65 §2-4-20: https://www.faa.gov/air_traffic/publications/atpubs/ATC/atc0204.html |
| Europe (SERA.14050), type (c) call sign = "telephony designator of the aircraft operator, followed by the flight identification". Type (c) has no abbreviated form (ICAO Annex 10 Vol II 5.2.1.7.2.2, per SKYbrary). | UK CAA regulatory library: https://regulatorylibrary.caa.co.uk/923-2012/Content/Regs/03470_SERA14050_Radiotelephony_call_signs_for_aircraft.htm ; SKYbrary (secondary): https://skybrary.aero/articles/abbreviation-and-misinterpretation-type-c-call-signs |

The standards never require the flight identification to equal the ticketed (IATA) flight number. US practice merely allows a letter at the end. European practice explicitly decouples the two.

## 2. Why airlines do it

- **Similar callsigns cause errors.** Consecutive commercial numbers (7566 and 7567 in one sector) are confusing. SKYbrary: "Airlines allocate commercial flight numbers as call-signs; these are normally consecutive and therefore similar" (https://skybrary.aero/articles/call-sign-confusion, secondary). ICAO MID WP28 (2025) calls callsign confusion "a known risk factor contributing to mid-air collision" and recommends alphanumeric callsigns (https://www2023.icao.int/MID/Documents/2025/ASPIG-7/AI3%20-%20WP28%20-%20Use%20of%20Alphanumeric%20Callsigns%20to%20Reduce%20Callsign%20Confusion.pdf).
- **The EUROCONTROL CSS programme and the CSST tool** check an airline's whole schedule against similarity rules (identical final digits, anagrams, parallel characters and others; see the rules page above). The tool proposes new flight IDs, and each flight ID starts as the commercial number before it is changed. EVAIR bulletins report that tool users have "on average 5-7 times fewer problems" (No 19, https://www.eurocontrol.int/archive_download/all/node/9144) and that the number of operators with similarity problems fell 22 % in 2017 vs 2016, attributed partly to "the use of alphanumeric call signs" (No 20, https://www.eurocontrol.int/archive_download/all/node/11713). The ICAO APAC paper (2022) reports 3,500+ EVAIR similarity/confusion reports in summer 2014 (https://www.icao.int/sites/default/files/APAC/Meetings/2022/2022%20AP-ADO-TF-3/3-Working%20Papers/WP07-AI02-Alpha-Numeric-Call-Sign-Project-FINAL.pdf).
- **History:** Lufthansa announced alphanumeric callsigns (example "5CX") on safety grounds in Oct 2003 (FlightGlobal, secondary: https://www.flightglobal.com/lufthansa-cites-safety-in-callsign-change/51102.article).
- **Duplicates:** when two flights with the same number would be airborne at once, the second gets a letter, e.g. VIR155K. Flightradar24 says P (positioning/ferry) and T (training) suffixes are common practice. Both are secondary sources (FlightAware forum 2023: https://discussions.flightaware.com/t/alphanumeric-flight-numbers/89602 ; FR24: https://www.flightradar24.com/blog/aviation-explainer-series/clearing-up-call-sign-confusion/).

## 3. Evidence from the owner's own data

**Data used:**
- `sweeps*.jsonl.gz` (all three files), 2026-12-10 16:26 UTC to 2026-12-12 08:12 UTC: 18,699 distinct airline-style callsigns (3 letters + digit + up to 3 characters) across 985 prefixes. The window is mostly night in the US and morning in Europe.
- `adsbdb.jsonl.gz`: 3,777 lookups, all from 2026-12-10 16:26-16:43 UTC, i.e. only the first 17-minute sweep, mostly US and Mexico traffic. 3,143 lookups returned a route and 634 were unknown.
- `routeset.jsonl.gz`: adsb.lol route lookups for 8,709 callsigns (no time stamp).

**Important:** the adsbdb records were saved as `{cs, t, al, o, d, oll, dll}`. The `callsign_iata` field that adsbdb's API returns was **not kept**. So no callsign-to-flight-number pairs exist in the owner's data, and no mapping rule (identity, offset, letter-to-number) could be tested on pairs. For future recordings, store `callsign_iata` in `routes.mjs`. I did not re-query adsbdb for this research: its README says the flight-route data "may not be copied, published, or incorporated into other databases without the explicit permission of David J Taylor" (https://github.com/mrjackwills/adsbdb).

**What the data does show** (cite as `owner-data:sweeps`, `owner-data:adsbdb.jsonl.gz`):

1. **Letter use by airline** (n ≥ 50 distinct callsigns): BEL 98 %, EZY 96 %, EXS 96 %, TVF 94 %, EZS 93 %, BTI 92 %, VLG 92 %, EJU 90 %, RYR 90 % (1,089 of 1,216), TKJ 88 %, TRA 83 %, EWG 83 %, SWR 82 %, QTR 81 %, THY 80 %, FIN 79 %, RAM 76 %, AUA 72 %, KLC 70 %, PGT 70 %, EIN 69 %, IBE 67 %, DLH 66 %, CFG 65 %, UAE 60 %, AFR 59 %, LOT 58 %, BAW 51 %, WZZ 51 %, KLM 48 %, TAP 45 %, SAS 33 %. Across the top 150 prefixes, 33 % of distinct callsigns contain a letter.
2. **Zero letters:** DAL (967), SWA (958), ASA (330), JBU (262), EJA (235), FDX (215), FFT (207), ENY (167), WJA (144), RPA (141), JIA (110), AAY (99), EDV (98), VOI (98), QXE (81), MXY (69), AMX (58), VIV (58). Nearly zero: AAL 2 of 971 (AAL198R, AAL768R), UAL 2 of 814 (UAL705K, UAL83D), UPS 1 of 193, ACA 4 of 192.
3. **Shapes.** Alphanumeric IDs have at most 3 digits, and usually 1-2 (`DLL` = RYR1AB style, `DDLL` = EZY12HC style). A 3-4 digit flight number therefore cannot be embedded intact. airBaltic also uses a digit-letter-digit shape (`BTI1M2`, 4 IDs), which is outside EUROCONTROL's recommended list. The recordings keep only flight IDs that start with a digit, so IDs starting with a letter, if any airline uses them, are not covered.
4. **Zero padding.** Several airlines broadcast numeric IDs with leading zeros: IBE pads to 4 digits (35 of 37 numeric IDs, e.g. IBE0124). AFR, AMX, AVA, EVA, KAL, ELY, SVA, CAL and others pad to 3 (AFR002, KAL006). ACA and THY mix padded and unpadded. Matching must compare the numbers as integers.
5. **US regional prefixes use separate 4-digit blocks.** Observed numeric ranges: ENY 3339-4331, RPA 3420-8204, EDV 4645-5556, JIA 5015-9956, PDT 5789-6133, ASH 3984-6367, GJS 4000-4619, SKW mostly 3xxx-6xxx (plus 51 IDs like SKW104T), QXE 2003-2587. These numbers almost never coincide with a mainline number seen at the same time: RPA, EDV, JIA, PDT, ASH and GJS have 0 overlaps with UAL, DAL or AAL; ENY has 4 with UAL; SKW has 16 with AAL, 3 with DAL and 1 with UAL. This is *consistent with* the regional flying under the marketing carrier's flight number (e.g. UA 5737 operated by SkyWest seen as SKW5737, FlightAware forum 2006, anecdotal: https://discussions.flightaware.com/t/skywest-flight-number/2438). It does **not prove** it, and the data cannot tell which mainline code (UA, DL or AA) a given SKW flight is sold under.
6. **Route databases still know alphanumeric callsigns.** adsb.lol (routeset) returned a route for 1,455 of 1,812 alphanumeric callsigns (80 %) vs 5,117 of 6,896 numeric ones (74 %). Looking up a callsign is therefore viable even when the callsign hides the flight number.

## 4. Phenomena and their evidence status

| Phenomenon | Example | Evidence | Recoverable? |
|---|---|---|---|
| Alphanumeric flight ID (CSS de-confliction) | BAW12AB, EZY48WT, RYR1AB, DLH4YK, KLM73V, EWG3PG | Owner data (shares above). Published: BA238→BAW29G, VS1→VIR1F, EI174→EIN17A (FR24); RYR9647→RYR9QV, UAE408→UAE58E, QTR672→QTR71C (ICAO WPs) | **No.** In the 8 published pairs, the digits are sometimes a prefix of the old number (EI174→17A, RYR9647→9QV, VS1→1F) and sometimes not (BA238→29G, BA179→33K, UAE408→58E, QTR672→71C, QTR663→43F). There is no rule. The ICAO pairs are a conventional numeric callsign converted, not necessarily a ticketed flight number. |
| Letter suffix on a numeric ID (duplicate, positioning, training) | AAL198R, UAL705K, VIR155K | Owner data (rare in US); FlightAware forum, FR24 (secondary) | Partial: stripping the letter gives a candidate number, unverified |
| Numeric ID different from the flight number | KL605 as KLM281 | FR24 (secondary) | No, without a lookup |
| Numeric offset (e.g. callsign 1234 for flight 234) | — | **No evidence found** in published sources or owner data (pairs not stored) | Not claimed |
| Zero padding | AFR002, IBE0124, KAL006 | Owner data | Yes: compare as integers |
| Regional prefix flying a mainline number | SKW5737 for UA5737 | Owner data number blocks (consistent with it); one anecdotal forum report | Partial: the number may match, but the marketing code is ambiguous for SKW (UA/DL/AA) |
| Charter / business-jet operators | EJA, LXJ, VJT, NJE | FR24 support: they "often only have a three-letter ICAO code for call signs since they don't sell tickets" (secondary: https://support.fr24.com/support/solutions/articles/3000115500-what-is-the-difference-between-a-callsign-and-a-flight-number-) | Usually no flight number exists |

## 5. Matching rules for the app

The goal is to find the plane for a saved flight number such as "BA 238".

1. **Primary: a lookup, not arithmetic.** Ask a route or schedule source for the callsign of each candidate plane (adsbdb's `callsign_iata`, adsb.lol), or for the flight number's current callsign. Accept a plane when the returned IATA flight number matches. Flightradar24 itself matches callsigns to flight numbers using bought schedules and "proprietary databases and machine learning", and says rematching can take "1 or 2 flights" after a schedule change (FR24 blog). Expect the free databases to be stale sometimes, as the app's own comment at `site/app.js:273` already notes.
2. **Fallback only for numeric airlines** (`uses_alphanumeric = never` in the CSV, mainly North America): candidate callsign = ICAO prefix + the number, compared as integers, so `AF2` also matches `AFR002` and `IB124` matches `IBE0124`. Note that the current `toCallsign` in `site/app.js:128` builds `String(+number)` and would miss zero-padded callsigns. Then confirm with the route (origin/destination) before trusting the match.
3. **US regionals:** if no mainline callsign matches, also try the regional prefixes with the same number (the app already does this, `site/app.js:129`). Confirm by route, because a regional number is not unique across marketing carriers.
4. **Alphanumeric airlines** (`mostly`, `sometimes` in the CSV, mainly Europe/Turkey/Gulf): never derive. Use the lookup (rule 1). If there is no lookup result, pick candidates by route plus departure time plus aircraft type, and show the user "probable match".
5. **Treat a single trailing letter on a numeric ID** (AAL198R) as "probably flight 198, unverified". Do not strip letters from `DLL`/`DDLL` IDs.

## 6. Limits of this research

- The owner-data window is ~40 hours, so "never" means "not seen in that window". Small airlines (n < 20) are flagged as weak in the CSV.
- No callsign-to-flight-number pairs exist in the owner data, so every "recoverable" value is about *possibility*, not verified identity. The CSV uses `partial` for numeric-only airlines for this reason, and Y for none.
- The 150 rows are the prefixes most seen in the owner's Europe/North America recordings, plus 10 supplementary observed carriers. This is not an independent size ranking. Several large airlines (e.g. Spirit, Hawaiian, Norwegian Air Shuttle, Czech) were not seen at all and are not in the table.
- IATA codes and names come from OpenFlights `airlines.dat` (ODbL, roughly 2014-era) via `airlines.csv`. Some entries are visibly stale (OpenFlights names ROU as a Chilean operator and PDT as "Piedmont Airlines (1948-1989)"), and 31 of the 150 prefixes are missing from it (their `iata` is left blank).
