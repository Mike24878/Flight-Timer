# cities: notes

## What I produced
- `wip/research/cities_sourced.csv`: 1,911 rows, one per city or metro served by the 2,005 airports in `airports_sourced.csv`. Every airport is in exactly one row (`airports_serving`, a JSON list of IATA codes, ICAO where no IATA).
- Build script: `/home/claude/scratch/cities-bin/build_cities.py` (+ `addwb.py`, which appended the World Bank values). Downloads: `/home/claude/scratch/cities/`. Re-run:
  `python3 -I build_cities.py <airports_sourced.csv> <airports_in_labels.csv> <ne_10m_populated_places.geojson> <wb_gdp.csv> - <out.csv> /home/claude/scratch/airports-base/airports.csv`
  Fill rates and checks go to `<out>.stats.json` (copy in `/home/claude/scratch/cities/cities_sourced.csv.stats.json`).
- Column order is the brief's, plus `admin1` after `city` (needed to tell apart same-name US cities such as Portland OR/ME). After `as_of` come helper columns: `priority` (1 = has an airport in airports_in_labels.csv, 2 = has a large_airport row, 3 = rest; rows are sorted by priority, then population), `match_method` (how each airport was assigned), `airport_municipalities` (OurAirports municipality values of the grouped airports), `ne_id`, `geonames_id`, `wikidata_id` (ids carried by the Natural Earth record).

## Coverage
| column | all 1,911 | priority 1 (406) | priority 2 (845) | priority 3 (660) |
|---|---|---|---|---|
| metro_population | 86.7% | 92.9% | 91.4% | 77.0% |
| population_year | 0% | 0% | 0% | 0% |
| gdp_per_capita_usd (country level) | 98.4% | 99.8% | 97.4% | 98.9% |
| is_capital | 86.7% (181 capitals) | | | |
| tourism_arrivals_annual | 0% | | | |
| city, country, airports_serving, main_airport, timezone, lat, lon, source_urls, as_of | 100% | | | |

- 74 rows group 2+ airports (e.g. New York = EWR, HPN, JFK, LGA, TEB; London = LCY, LGW, LHR, LTN, SEN, STN; Tokyo = HND, NRT; Washington = BWI, DCA, IAD).
- 255 airports matched no Natural Earth place (method `unmatched`); their rows use the OurAirports municipality and the airport's own coordinates, and have no population or capital flag. Examples in priority 1: Mykonos, Santorini, Ibiza, Bodrum, Beauvais, Frankfurt-Hahn (Lautzenhausen), Memmingen, Islip.

## Method (airport -> city -> metro)
1. **Name match.** For each airport, Natural Earth (NE) places within 65 km are candidates. A candidate matches when one of its names (NAME, NAMEASCII, NAMEPAR, each NAMEALT, and the part before a comma, e.g. "Washington, D.C." -> "Washington") appears as whole words in the airport name, the OurAirports municipality or the OurAirports `keywords` field (accents and punctuation ignored). Among matches, the largest NE `POP_MAX` wins. So "London Luton" -> London, "Rotterdam The Hague" -> The Hague (larger NE pop_max), "Tirana ... (Rinas)" -> Tirana. Cross-border matches are allowed (BSL/MLH -> Basel).
2. **Nearest.** If no name matched: the nearest NE place in the same country within 30 km.
3. **Unmatched** otherwise (see above).
4. **Metro merge** of matched NE places, same country only: (a) into a place whose NE `MEGANAME` (UN agglomeration name) contains the smaller place's name, within 60 km (Newark -> New York, Long Beach -> Los Angeles, Kobe -> Osaka, Fort Worth -> Dallas); (b) into a place with pop_max >= 1,000,000 and >= 3x the smaller one, within 25 km (Pasadena -> Los Angeles, Taoyuan -> Taipei). 12 places merged.
5. **Metro codes.** Airports whose OurAirports `keywords` share a 3-letter token that is not itself any airport's IATA code (IATA metropolitan codes such as NYC, LON, TYO, WAS, MIL, ROM, OSA, CHI, MFW, QDF) are grouped if within 150 km of each other. The group's city is the member NE place with the largest pop_max. Consequence: BWI is grouped under Washington (OurAirports tags it WAS) and FLL under Miami (MFW), following IATA convention.
6. **main_airport**: within a group, the airport with the largest `pax_annual` (only filled for UK airports), then one in airports_in_labels.csv, then a large_airport row, then the longest runway. This is a heuristic, not a sourced ranking.

These are rules, not sourced facts; `match_method` records which rule assigned each airport so the lead can audit or override. Known judgement calls: MHT ("Manchester-Boston") stays its own row, Manchester NH, because Boston is beyond 65 km; RTM goes to The Hague, not Rotterdam; SNA goes to Irvine (nearest NE place, and NE gives Irvine a pop_max of 3,010,232, which looks like an Orange County figure); EBB stays "Entebbe" (Kampala is beyond the 25 km merge radius).

## Sources and licences
1. **Natural Earth 10m populated places** (`ne_10m_populated_places.geojson`, repo VERSION file "5.2.0-pre", CHANGELOG head 5.2.0 / 2022-06-02), public domain ("No permission is needed to use Natural Earth"). Downloaded 2026-12-13 from https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places.geojson (the official NE repo). Used for: city name, admin1, lat/lon, `metro_population` (= `POP_MAX`), `is_capital` (= `ADM0CAP`), and the GeoNames/Wikidata ids. NE's changelog defines "pop max is for the metropolitan area, pop_min is for the incorporated city"; NE gives no reference year and its populations come from mixed sources (LandScan-era estimates, GeoNames, community edits). So `population_year` is blank and `metro_population`, `is_capital` are in `secondary_cols`. Treat it as an ordinal size signal, not a dated census figure.
2. **World Bank WDI, GDP per capita (current US$), NY.GDP.PCAP.CD**, via api.worldbank.org (WDI is CC BY 4.0). Read with WebFetch on 2026-12-13 in batches of ~20 countries with `mrnev=1` (most recent non-empty year); API `lastupdated` 2026-11-11. 204 economies. The exact batch URL is in each row's `source_urls`. `gdp_basis` = "country, <year>, nominal current USD (World Bank NY.GDP.PCAP.CD)"; years: 2025 (1,803 rows), 2024 (45), 2020 (15, Cuba), 2022 (7), 2023 (6), 2018 (4, Yemen), 2015 (1, South Sudan). Check: a second, independent fetch of 14 economies with `date=2025` returned identical values to all digits. Treated as primary (international statistics body compiling national accounts).
   - No World Bank value (blank GDP): AI, AX, BQ, CC, CK, EH, GF, GG, GI, GP, JE, KP, MQ, MS, PM, RE, SJ, TW, VG, WF, YT (not WB economies, or no data).
3. **OurAirports** `airports.csv` (public domain), read from the airports-base helper's download (`/home/claude/scratch/airports-base/airports.csv`, 2026-12-13) for municipality and `keywords` (metro codes, alternative city names). Used only for matching/grouping, not as values.
4. **timezone**: the main airport's timezone from `airports_sourced.csv` (timezone-boundary-builder 2026f, ODbL; already marked secondary there), so `timezone` is in `secondary_cols`. I did not use NE's TIMEZONE: it is missing for 1,183 NE places and wrong in places (NE gives Prague "America/Chicago", Cardiff "Australia/Sydney", Bridgetown "Australia/Perth"). 116 rows differ between the two; most are legacy zone aliases (America/Montreal vs America/Toronto). Basel's row carries Europe/Paris because its main airport (BSL) is in France; same UTC offset as Europe/Zurich.

## Blocked or not reached
- **UN World Urbanization Prospects** (2025 revision is live): population.un.org is blocked to curl by the session proxy, and the download centre only offers .xlsx files (country/aggregate level on the Countries tab; no city files were visible in the fetched page), which WebFetch cannot return as bulk data (it limits verbatim quotes). No UN agglomeration figures used. NE's own POP1950..POP2050 columns (UN figures for ~500 megacities) were not used because NE does not say which WUP revision they come from.
- **GeoNames** (download.geonames.org), **OECD** (sdmx.oecd.org), **Eurostat** (ec.europa.eu), **GHSL/JRC**: proxy 403 for curl; not retried. So there is no metro/FUA GDP and no dated population.
- **Tourism arrivals**: WebSearch budget for the turn was already used up when I started; Euromonitor's press-release listing showed no city-destinations release, and a guessed release URL failed. `tourism_arrivals_annual`/`tourism_year` are empty.

## Known gaps / next steps
- population_year is empty everywhere; a dated population (UN WUP 2025 city file, OECD FUA, Census CBSA, Eurostat) needs a host the proxy allows or a manual download by the owner.
- GDP is country-level only.
- 255 airports unmatched to any NE place (mostly small islands/regional fields).
