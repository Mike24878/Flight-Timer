# airports-base: notes

## What I produced
- `wip/research/airports_sourced.csv`: 2,005 rows, one per airport, keyed by `icao` (100% filled, no duplicates). Columns follow the brief's order. Two extra columns, `us_enplanements` and `us_enplanements_year`, come after `as_of` and are empty (see Gaps).
- Build script: `/home/claude/scratch/airports-base-bin/build_airports_base.py`. Download script: `fetch.sh`, in the same folder. Raw files are in `/home/claude/scratch/airports-base/`. To re-run:
  `python3 -I build_airports_base.py /home/claude/scratch/airports-base <labels_csv> <site/airports.json> <out_csv>`
  It also writes fill rates and checks to `/home/claude/scratch/airports-base/airports_sourced.stats.json`.

## Rows (`row_reason` lists every reason that applies, joined by `;`)
| reason | rows |
|---|---|
| labels (all 450 in airports_in_labels.csv; all matched) | 450 |
| large (OurAirports `large_airport` + `scheduled_service=yes`) | 1,150 |
| na_eu (see the rule below) | 1,308 |

The 2,005 rows break down by reason combination as follows:
- labels;large;na_eu: 271
- labels;na_eu: 170
- labels;large: 4
- labels only: 5
- large only: 688
- large;na_eu: 187
- na_eu only: 680

**na_eu rule.** A row qualifies when all of these hold:
- `scheduled_service=yes`
- the type is `medium_airport` or `large_airport`
- at least one runway that is not closed, is paved and is at least 4,000 ft long

This rule only approximates "scheduled jet service". OurAirports' `scheduled_service` flag does not say what aircraft fly there, so some turboprop-only fields are included and some jet fields may be missed.

The regions are defined as follows:
- **North America:** OurAirports continent `NA`, except CO and VE. That covers US, CA, MX, the Caribbean and Central America, and also GL, BM and PM.
- **Europe:** continent `EU` (except the one GE airport tagged EU), plus all TR and CY airports.
- **Russia:** only airports with longitude below 60 E, which approximates "west of the Urals".

A runway counts as paved when its OurAirports surface text matches one of these codes: ASP/ASPH, CON/CONC, PEM, BIT, MAC, PER ("permanent"), COM ("composite"), or plain asphalt/concrete/paved in any case. Mixed surfaces such as ASPH-TURF, gravel, grass and water are not paved.

I excluded two OurAirports placeholder records that are typed large/scheduled but have no ICAO, IATA or GPS code: CA-1291 "(Duplicate)YEG" and CA-1292 "YEG". The real Edmonton airport, CYEG, is present.

## Fill rates (share of 2,005 rows)
| column | fill rate |
|---|---|
| icao | 100% |
| iata | 99.7% |
| name, city, country, lat/lon | 100% |
| elevation_ft | 99.7% |
| n_runways, runway_list, longest_runway_ft | 100% |
| timezone | 99.9% |
| as_of, row_reason, source_urls | 100% |
| pax_annual / pax_year | 1.9% (38 rows, UK only) |
| movements_annual / movements_year | 2.0% (40 rows, UK only) |
| cargo_tonnes_annual / cargo_year | 1.7% (34 rows, UK only) |

All of these are empty: metro_area, curfew, slot_coordinated, main_airlines, is_hub_for, is_cargo_hub_for, international, customs, typical_runway_config and us_enplanements.

## Sources and licences
1. **OurAirports** `airports.csv` and `runways.csv`, public domain (Unlicense). Downloaded 2026-12-13 from https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/. This is the same repo that is served at davidmegginson.github.io, which this session's proxy blocked. `as_of` = 2026-12-13 is this snapshot date.
   - The data is community-maintained. The brief accepts it as the base source, so it is not listed in `secondary_cols`.
   - The fields used are name, municipality (into `city`), iso_country (into `country`, ISO 3166-1 alpha-2), elevation_ft, lat/lon and runways.
   - Runways marked closed are excluded. `n_runways` counts every other OurAirports runway record, including helipad and grass strips. For example, LFPG has a 1,444 ft grass strip "08H/26H", so its n_runways is 5.
   - `runway_list.ident` is le_ident/he_ident. `surface` is OurAirports' raw text. `ils` is always empty because there is no source for it.
   - Row matching uses `icao_code`, then `ident`, then `gps_code`. KDJT matched only through `icao_code`.
2. **Timezone:** timezone-boundary-builder release 2026f, file `timezones.geojson.zip` (all tzdb zones). Licence: data ODbL, code MIT, per the repo README. Release page: https://github.com/evansiroky/timezone-boundary-builder/releases/tag/2026f.
   - Each airport's lat/lon is tested against the zone polygons, including their holes, in pure numpy.
   - The data is derived from OpenStreetMap, so `timezone` is listed in `secondary_cols` on every row.
   - I first tried the smaller `timezones-now` file and rejected it. It merges zones that have had the same rules since "now", which produced wrong tzids such as Edmonton -> America/Mexico_City and Lusaka -> Africa/Johannesburg.
   - The app uses `tz-lookup` (scripts/add-airport-timezones.cjs). That is a compressed approximation of the same boundaries, and it is an npm package that the rules don't let me install. I could not reuse it directly, so I used the full-resolution polygons.
   - **Conflicts with the app's site/airports.json:** 50 airports differ. Most are renamed zones (America/Godthab -> America/Nuuk; Yellowknife is now a link to Edmonton) or coarse coastal and island lookups in tz-lookup. In some the app's zone is clearly wrong: BAH Asia/Tehran, LMP Africa/Tunis, BON America/Caracas, PUJ America/Puerto_Rico, GAM Asia/Anadyr, CVN America/Chicago, XWA America/Denver, PSG and WRG America/Vancouver. I kept the polygon result. The lead may want to fix the app's file too.
   - Three rows have an empty timezone because they fall inside two overlapping polygons, which the dataset overlaps deliberately: KHG and URC (Asia/Shanghai vs Asia/Urumqi) and SUI (Abkhazia, Europe/Moscow vs Asia/Tbilisi). I left them empty rather than choose.
3. **UK CAA annual airport data 2025**, Open Government Licence. Index page: https://www.caa.co.uk/data-and-analysis/uk-aviation-market/airports/uk-airport-data/uk-airport-data-2025/annual-2025/ (the page says the 2025 data is complete as of 23 March 2026). I used three tables:
   - **Table 01 "Size of UK Airports" → `pax_annual`.** These are terminal passengers for 2025. Source: .../Download/24007/87fb7670-4e10-4aeb-942d-509238aa25a1/17532.
   - **Table 03.1 "Aircraft Movements" → `movements_annual`.** This is `grand_total`, which counts all movements, including GA, military and training. Source: .../17535.
   - **Table 13.2 "Freight" → `cargo_tonnes_annual`.** This is the 2025 column `yr11`. It is freight only, without mail. Source: .../17515. The CSV does not state a unit. CAA freight tables are in tonnes, and the values fit that (Heathrow 1,549,027).

   **How I got the CSVs and how I checked them.** The proxy blocks www.caa.co.uk for curl, so I read the three small CSVs through WebFetch, asked for verbatim copies, and saved them in `scratch/airports-base/caa/`. Checks:
   - **Table 01:** the 50 airport rows sum exactly to the file's own total column, for both 2025 (299,351,416) and the 5-years-earlier column (73,761,978).
   - **Table 03.1:** each row's grand_total must equal the sum of its parts. All rows pass except Newquay (EGHQ), where the parts sum to 20,007 against a grand_total of 20,008. I can't tell whether that is a source quirk or a transcription error, so Newquay's movements are left empty.
   - **Table 13.2:** every row's pc_change agrees with yr10->yr11. This is a weaker check.

   CAA names are mapped to ICAO by hand in the script, and each mapping was checked against the OurAirports name. Rows with a value of 0 were left empty: the 2025 pax for Doncaster, Gloucestershire, Oxford and Scatsta, and zero-freight rows. `pax_year` = 2025.

## Gaps and blockers
- **US FAA enplanements:** not filled. The session proxy blocks www.faa.gov. `us_enplanements` and `us_enplanements_year` are empty.
- **Eurostat avia_paoa (EU/EFTA pax):** not filled. The proxy blocks ec.europa.eu for curl, and a single WebFetch of the SDMX endpoint failed with a client error. A table of about 500 airports is too large to copy reliably by WebFetch transcription, so I stopped there. pax_annual for EU and EFTA airports is left to the traffic helper.
- **customs/international:** not filled. I found no authoritative list I could reach and map reliably: the CBP ports-of-entry list names ports, not airports, and there is no single EU customs-airport list. Left empty rather than guessed.
- **Not attempted (no source in my brief):** metro_area, curfew, slot_coordinated, airlines and hubs, typical_runway_config, and runway ILS.
- **Six rows have no elevation in OurAirports:** SWA, ZHA, DNH, LYG, TXN and OEC.
