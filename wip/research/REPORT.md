# Flight Timer research: report

Built 2026-12-13 and 2026-12-14 on branch `research`. Every table was checked by a separate auditor on a random 15% of its cells (seed 20261214), and every error the audits found is fixed or blanked.

## 1. Audit results

Error rate = wrong cells / cells that could be checked against the cited source, with a 95% Wilson interval. Details in `_audit/audit.<table>.md`, every sampled cell with its verdict and evidence in `_audit/audit.<table>.csv`.

| Table | Cells sampled | Checked | Wrong | Could not check | Error rate (95% CI) |
|---|---|---|---|---|---|
| aircraft_sourced.csv | 556 | 380 | 3 | 102 unverifiable, 74 not reached | 0.79% (0.27–2.30%) |
| airlines_sourced.csv | 533 | 456 | 2 | 7 unverifiable, 77 not reached | 0.45% (0.12–1.61%) |
| airports_sourced.csv | 4,023 | 3,721 | 8 | 302 unverifiable (iata cells with no IATA-bearing source) | 0.21% (0.11–0.42%) |
| cities_sourced.csv | 3,779 | 3,779 | 2 | 0 | 0.05% |
| callsign_formats.csv | 136 | 136 | 0 | 0 | 0% (0–2.75%) |
| arrivals.json | 842 | 822 | 2 | 9 unverifiable, 11 not reached | 0.25% |
| airport_live.json | 31 | 31 | 0 | 0 | 0% (0–11%) |

What the audits found, and what was done (all 62 changes are listed in `_audit/fixes_applied.csv`, applied by `_scripts/apply_audit_fixes.py`):

- **Aircraft, engine counts.** All 3 errors were engine counts cited to a manufacturer sheet that names the engine model but not the number of engines. The same kind of citation was blanked on all 24 such types (E170, E195, E145, E135, CRJ9, the ATRs, DH8D, the business jets, P28A, PC12, TBM9). The FAA designator order JO 7360.1J states the counts; it could not be read here past the letter E.
- **Airlines.** CityJet (CFE) bases now include Edinburgh; ARE's name is now the FAA legal name as cited.
- **Airports, is_hub_for.** The hub column had listed operating bases and defunct carriers. Removed: Spirit (ceased 2026-05-02) at 11 airports, iAero (ceased 2024-04-06) at 2, Wingo and JetSmart everywhere (they publish bases, not hubs), Flair except Edmonton, Southwest at Austin. Southwest's other hub cells were not re-checked and should be read as "large base".
- **Airports, provenance of year cells.** `pax_year`, `movements_year` and `cargo_year` cells pointed at an unrelated or empty URL. All 451 now point at their value column's source. The values themselves were all right.
- **Cities, main airport.** It was picked when only UK airports had traffic data. Re-derived as the busiest serving airport: Tokyo HND, Mexico City MEX, Mumbai BOM, Moscow SVO, Dubai DXB, Panaji GOI, Horta HOR.
- **Arrivals.** Two STAR transition names (ENOCH at LAS, LEONA at IAH) were listed as entry fixes; removed. Four similar ones without coordinates (LAMAR, SIDON, DRAKE, FARGO) remain; they have no coordinates, so nothing draws them.

## 2. Files

| File | What it holds | Size and coverage |
|---|---|---|
| `aircraft_sourced.csv` | Per ICAO type: maker, model, engines, wake category, weights, fuel, seats, range, speeds, ceiling, span, length, field lengths, codes, first flight, production status | 188 types, 33 columns, 62% of cells filled. Best: type, maker, model, engine type, range, span, length, wake (90–98%). Thin: approach speed 5%, FAA AAC 3%, typical cruise band 0% |
| `airlines_sourced.csv` | Per ICAO airline code: IATA code, name, radio callsign, country, alliance, model, parent, fleet, hubs, bases, regional flying for others, long haul | 487 airlines, 16 columns, 52% filled. Code, name, callsign, country ~100%; hubs 59%, fleet 53%; flight-number ranges 2% |
| `airports_sourced.csv` | Per airport: codes, name, city, country, time zone, elevation, passengers, movements, cargo (with years), runways, slot coordination, hubs, US enplanements, world rank | 2,016 airports, 32 columns, 48% filled. Location, time zone, runways ~99%; passengers 35%, movements 26%, cargo 20%; curfew 1%; metro area, main airlines, customs, runway configuration, ILS 0% |
| `cities_sourced.csv` | Per city: country, admin area, metro population, GDP per capita (country level), capital, airports serving it, main airport, time zone, position, Natural Earth / GeoNames / Wikidata ids | 1,911 cities, 82% filled. Tourism arrivals 0% |
| `callsign_formats.csv` / `.md` | Per airline: does it broadcast letters in callsigns, how numbers map, padding, examples, how often, evidence count | 160 airlines (154 used by the app). Letters are common in Europe, Turkey and the Gulf (RYR 90%, EZY 96%, BAW 51%); North American carriers are numeric |
| `arrivals.json` | Per destination: STARs with entry fixes, transitions, holds, arrival corridors, typical altitudes | 200 airports; 22 with STARs, 6 with holds, 9 holds with coordinates (LAS, SEA, 7 at VIE), 19 corridors, 152 with typical altitudes |
| `airport_live.json` | Per airport: live YouTube cameras and official webcam pages, with channel ids, whether embeddable, 24/7 or not, date checked | 45 airports, 68 entries (63 video, 5 link, 0 audio) |
| `sources_survey.md` | Every live-flight, route, schedule, weather and training-data source considered, with quoted terms, limits, cost and whether a personal app may use it | 59 sources |
| `literature_review.md` | Destination and arrival-time prediction papers, plus study-break research | 34 papers |
| `course/` | Winter-break ML course: 9 lessons with exercises and solutions run on the owner's own recordings, ending in an ONNX export the app's Model (beta) can load | Best validation: candidate softmax with trees, top-1 79.4%, top-3 90.5% |
| `ideas.md` | Feature ideas ranked; the top three are built on `feat/ideas` | |
| `ios_integration.md` | How Flight Timer could work with iOS (Shortcuts, Focus, Foqos, Live Activities limits for web apps) | |
| `_notes/*.md` | One working note per research helper: method, every source, conflicts and choices, gaps | 25 notes |
| `_derived/` | `arrival_profiles.csv`, `callsign_stats.csv` (computed from the owner's recordings), `provenance.<table>.csv` (one row per filled cell with its source URL and whether it is secondary), merge log and report | |
| `_parts/` | The parts each helper wrote, and the gap-fill patches, before merging | |
| `_scripts/merge.py`, `_scripts/apply_audit_fixes.py` | Rebuild the merged tables from `_parts/`, then apply the audit fixes | `python3 -I _scripts/merge.py . && python3 -I _scripts/apply_audit_fixes.py .` |
| `_audit/` | Audit samples, verdicts and reports per table, and `fixes_applied.csv` | |

Conventions: an empty cell means no source could be found. `source_urls` names the source of each column (`col1,col2=URL`; a URL with no column list covers the rest). `secondary_cols` lists the columns that come from a secondary source (mostly Wikipedia). `as_of` dates values that change over time.

## 3. Sources and licences

Primary sources were preferred; secondary values are marked in `secondary_cols` and in `_derived/provenance.*.csv`.

- **US government (public domain):** FAA JO 7360.1J aircraft type designators; FAA JO 7340.2 contractions (airline designators and radio callsigns) and its Aircraft Characteristics chapter; FAA AC 150/5300-13B (design groups); FAA CY2025 enplanements; FAA d-TPP STAR charts (cycle 2612).
- **Manufacturer documents** (copyright, facts cited): Boeing, Airbus, Embraer, ATR, Bombardier, De Havilland spec sheets and airport planning manuals.
- **Eurostat** air transport tables (reuse policy, CC BY 4.0); **UK CAA** airport data 2025 (Open Government Licence).
- **OurAirports** airports, runways and navaids (public domain).
- **timezone-boundary-builder 2026f** (ODbL), marked secondary.
- **Natural Earth** populated places (public domain); **GeoNames** (CC BY 4.0); **World Bank WDI** GDP per capita (CC BY 4.0).
- **Austro Control eAIP** (copyright ACG; facts only: fix names and coordinates).
- **Wikipedia** (CC BY-SA 4.0) and **SKYbrary** (no licence stated): secondary only, used where no primary value was readable.
- **Owner's own ADS-B recordings** (`wip/model/data`): callsign statistics, arrival profiles, the course.
- **YouTube** channel and video pages via the public oEmbed endpoint (no scraping of watch pages).
- Live-data services and their terms are in `sources_survey.md`. The ones that matter now: OpenSky's live API needs a written licence for a product; adsbdb's route data may be looked up live but not copied into another database; adsb.lol's routeset API is dead (repo archived 2026-11-19); adsb.fi needs a credit link; airplanes.live and ADS-B Exchange are non-commercial only.

## 4. Known gaps

- **Blocked hosts.** This environment's proxy refused direct downloads from faa.gov, aeronav.faa.gov, Eurostat, Eurocontrol, IATA, Boeing, UK CAA, BTS and most national AIP hosts. Pages were read one at a time through a fetch tool with an hourly budget, so large tables (FAA aircraft database, NASR/CIFP, Eurocontrol performance database) could not be downloaded whole. Allowing those hosts would fill most remaining aircraft and procedure gaps.
- **Empty columns:** airport curfews (1%), metro area, main airlines, customs, typical runway configuration and ILS by runway (0%); city tourism arrivals (0%); aircraft typical cruise band (0%), approach speed (5%), FAA AAC (3%).
- **Engine counts** for 24 types were blanked by the audit; refill from FAA JO 7360.1J.
- **Arrivals** are thin: STARs for 22 airports, sourced holding fixes for 3 (LAS, SEA, VIE). Waypoint coordinates need FAA CIFP or national eAIP data.
- **Live cameras** cover 45 airports; no LiveATC links (liveatc.net was unreachable) and no audio source that allows embedding.
- **Not re-checked:** Southwest hub cells other than Austin; airport `iata` cells cite sources without IATA codes (OurAirports agrees with every one, so they are very likely right).
- **Eurostat movements** count commercial flights only, so they are lower than totals that airports publish.
- **runway_list** includes helipads, water and grass runways where OurAirports lists them (e.g. a helipad at PDK).

## 5. Source conflicts and choices

Each helper note in `_notes/` has a "Conflicts and choices" section. The main rules applied:

- A primary source beats a secondary one; when two primary sources disagree, the more official or more recent one wins and the other is noted (e.g. Istanbul passengers: DHMI 84,457,421 used over Wikipedia's 84,437,710; Barcelona and Rome passengers from Eurostat, not Wikipedia).
- When one source gave two values or a cell was visibly merged or misaligned, the cell was left blank and the conflict noted.
- Airline fleet totals: where an infobox total disagreed with the dated fleet table, the table total was used.
- Radio callsigns: FAA values kept where Wikipedia differs only in spacing or wording.
- Time zones: 50 airports differ from the app's `site/airports.json`, mostly renamed zones (America/Godthab is now America/Nuuk) and coarse lookups; the app file also has real errors at BAH, GAM, CVN, XWA and LMP.
- The app's `wip/model/data/airlines.csv` has AEZ as Aerial Transit (FAA: Aeroitalia), EAI as Elite Air, Togo (FAA: Emerald Airlines, Ireland) and Gulf Air (GFA) in Oman (FAA: Bahrain); the app's `toCallsign` strips zero-padding, so AF 2 never matches AFR002 (fixed on `feat/callsign-formats`).
- Gap-fill patches replaced an existing value only when the patch was primary and the existing one secondary, or the patch said the old value was outdated; every other disagreement is in `_derived/merge_log.csv`.
- airplanes.live: its API guide allows 1 request a second, but its site terms ban automated access; flagged, not used.
