# Audit: cities (cities_sourced.csv)

Auditor: audit-small, 2026-12-14. Sample: `_audit/sample.cities.csv`, drawn with random.Random(20261214), 15% (rounded up) per column, stratified over 14 data columns (city, admin1, country, metro_population, gdp_per_capita_usd, is_capital, airports_serving, main_airport, timezone, lat, lon, ne_id, geonames_id, wikidata_id). Excluded: source_urls, secondary_cols, as_of, free-text basis columns (population_basis, gdp_basis) and helper columns (priority, match_method, airport_municipalities). Key = the row's `main_airport` (unique per row).

## Result
| | cells |
|---|---|
| filled cells in scope | 25,151 |
| sampled | 3,779 |
| checked | 3,779 |
| ok | 3,777 |
| wrong | 2 |
| unverifiable | 0 |
| unchecked | 0 |

Error rate = 2 / 3,779 = 0.05% (95% Wilson 0.01–0.19%).

## How each column was checked
- Natural Earth columns (city, lat, lon, metro_population = POP_MAX, is_capital = ADM0CAP, admin1 = ADM1NAME, ne_id, geonames_id, wikidata_id): re-downloaded `ne_10m_populated_places.geojson` from the cited raw.githubusercontent.com URL and compared programmatically by NE_ID. All 2,072 sampled NE cells match. Rows with no NE match cite airports_sourced.csv (OurAirports municipality and airport coordinates); those match too. Note: this confirms faithful transcription only. NE POP_MAX is undated and mixed-source (as the builder's notes already say); the audit does not make it a dated metro population.
- country: NE ISO_A2, or airports_sourced.csv country of the main airport; all match. (No column-specific URL is cited in source_urls.)
- gdp_per_capita_usd (primary, World Bank WDI): api.worldbank.org is blocked to curl, so the 11 cited batch URLs were re-read with WebFetch (11 calls). All 283 sampled cells match the API value rounded to 2 decimals, with the same year as gdp_basis.
- timezone (secondary): compared with the cited intermediate (airports_sourced.csv timezone of the main airport). All match, except URC whose source_urls cite NE instead; NE TIMEZONE = Asia/Urumqi, so ok. Not re-derived from timezone-boundary-builder polygons.
- airports_serving: rule-derived (no URL). Checked that every code exists in airports_sourced.csv, appears in exactly one row, and lies within 150 km of the city point. All 287 sampled ok.
- main_airport: rule-derived (no URL). Re-derived with the documented rule (largest pax_annual, then in airports_in_labels.csv, then longest runway; the large_airport step was skipped).

## Wrong cells
| key | column | value | correct | why |
|---|---|---|---|---|
| DWC (Dubai) | main_airport | DWC | DXB | airports_sourced.csv now gives DXB 95,192,160 pax (2025), DWC blank. The table was built when pax_annual was filled only for UK airports, so the longest-runway tiebreak picked DWC. |
| NLU (Mexico City) | main_airport | NLU | MEX | MEX 44,605,800 vs NLU 7,079,040 pax (2025) in airports_sourced.csv; same cause. |

## By column / primary vs secondary
- main_airport: 2 wrong of 287 (0.7%, 95% Wilson 0.19–2.50%). Every other column: 0 wrong.
- Secondary-marked columns (metro_population, is_capital, timezone; 785 sampled): 0 wrong. Primary/unmarked: 2,994 sampled, 2 wrong (both main_airport, which has no source; it is a heuristic).

## Pattern and candidates (unsampled)
main_airport is stale wherever a group's busier airport now has pax data that the build did not have. Re-deriving with current airports_sourced.csv pax_annual (or 2 x us_enplanements for US airports) flags 7 rows in all, including the 2 sampled ones: Tokyo NRT -> HND, Mexico City NLU -> MEX, Mumbai NMI -> BOM, Moscow ZIA -> SVO, Dubai DWC -> DXB, Panaji GOX -> GOI, Horta PIX -> HOR. Recommend recomputing main_airport for all 74 multi-airport rows. Note: since the CSV rows are keyed by main_airport, fixing it changes the row key.
