# Research merge (short)

`merge_research.mjs` merges the sourced research tables (`../research/aircraft_sourced.csv`, `airports_sourced.csv`, `airlines_sourced.csv`) into `data/aircraft.csv`, `data/airports.csv`, `data/airlines.csv`. `make_features.mjs` calls it as its last step, so every rebuild gives merged tables and a second run gives byte-identical files. Run alone it refuses on already merged tables. Cities, arrivals and live feeds are not merged. The full generated report is `data/merge_report.md` (text differences: `data/merge_text_differences.csv`).

Rules: a research value replaces an old one only if it has a source web address. When the two differ (numbers by more than 5%, coordinates by more than 0.01 degree, text at all) the **old value is kept in a `*_prev` column** (`*_openap` for aircraft). `range_km` (OpenAP typical trip) is never touched; `range_published_km` (maker's maximum range) is a separate column.

## Coverage of dataset rows (before -> after)
- type present in table: 93.3% -> 97.4%
- has mtow_kg: 90.4% -> 95.4%
- has range_published_km: 35.5% -> 94.5%
- has wake_category: 0.0% -> 96.0%
- exact numbers (not copied from a base type): 89.6% -> 97.4%
- label airport present in table: 100.0% -> 100.0%
- has longest_runway_ft: 100.0% -> 100.0%
- has timezone: 0.0% -> 99.9%
- has pax_annual: 0.0% -> 87.9%
- has movements_annual: 0.0% -> 76.9%
- airline present in table: 100.0% -> 100.0%
- has name: 88.1% -> 97.0%
- has hub1 (route-derived): 95.2% -> 95.2%
- has official_hubs: 0.0% -> 71.3%
- has fleet_size: 0.0% -> 89.5%
- has alliance or business_model: 0.0% -> 90.9%

Rows: aircraft 70 -> 188 types, airports 3,245 (no change), airlines 813 -> 1,011 (813 seen in our recordings after sweeps8). The 2026-12-23 rebuild (after sweeps9) has 1,044 airlines, 854 seen; the percentages here are from the sweeps8 build, see DATA.md for current ones.

## Audit fixes applied
- A306 range_published_km: used research 7500 over old 4850.
- A339 (alias of A333): based_on cleared, copied_from=A333. Replaced by research: mtow_kg, mlw_kg, max_fuel_l, range_published_km; not covered by research (still the copied value): oew_kg. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- A35K (alias of A359): based_on cleared, copied_from=A359. Replaced by research: mtow_kg, mlw_kg, oew_kg, max_fuel_l, range_published_km; not covered by research (still the copied value): none. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- B762 (alias of B763): based_on cleared, copied_from=B763. Replaced by research: mtow_kg, mlw_kg, oew_kg, max_fuel_l, range_published_km; not covered by research (still the copied value): none. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- B764 (alias of B763): based_on cleared, copied_from=B763. Replaced by research: mtow_kg, mlw_kg, oew_kg, max_fuel_l, range_published_km; not covered by research (still the copied value): none. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- B77L (alias of B772): based_on cleared, copied_from=B772. Replaced by research: mtow_kg, mlw_kg, max_fuel_l, range_published_km; not covered by research (still the copied value): oew_kg. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- B78X range_published_km: research value 13890 was copied from the 777; set to 11730 km (6,330 nm, Boeing 787-10). Old table value blank.
- B78X (alias of B789): based_on cleared, copied_from=B789. Replaced by research: mtow_kg, mlw_kg, oew_kg, max_fuel_l, range_published_km; not covered by research (still the copied value): none. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- CL60 range_published_km: kept research 7408 (old blank).
- CRJ7 (alias of CRJ9): based_on cleared, copied_from=CRJ9. Replaced by research: mtow_kg, oew_kg, range_published_km; not covered by research (still the copied value): mlw_kg, max_fuel_l. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- CRJX (alias of CRJ9): based_on cleared, copied_from=CRJ9. Replaced by research: mtow_kg, oew_kg, range_published_km; not covered by research (still the copied value): mlw_kg, max_fuel_l. range_km (OpenAP typical trip) untouched; other copied columns (pax, cruise, WRAP) are still the base type's.
- F2TH range_published_km: research 7408 (7408, same as CL60 = copy across three types) blanked. Old table value blank.
- F900 range_published_km: research 7408 (7408, same as CL60 = copy across three types) blanked. Old table value blank.
- Airports: research `is_hub_for` kept only as `is_hub_for_raw` (mixes bases and regionals; do not use as a hub feature).
- Airlines: our route-derived `hub1..hub3` kept; research hubs added as `official_hubs` (only 287/1,011 rows filled; research hub list is ~59% filled).

## Top disagreements (old vs research, aircraft; no airport or airline number differs by more than 10%)
| table | key | field | old | new | diff | source |
|---|---|---|---|---|---|---|
| aircraft | A306 | range_published_km | 4850 | 7500 | 55% | https://en.wikipedia.org/wiki/Airbus_A300 |
| aircraft | C550 | max_fuel_l | 2204 | 3263 | 48% | https://en.wikipedia.org/wiki/Cessna_Citation_II |
| aircraft | B762 (alias of B763) | max_fuel_l | 63200 | 91379 | 45% | https://www.boeing.com/content/dam/boeing/v2/airports/acaps/767_REV_K.pdf |
| aircraft | B763 | max_fuel_l | 63200 | 91379 | 45% | https://www.boeing.com/content/dam/boeing/v2/airports/acaps/767_REV_K.pdf |
| aircraft | B764 (alias of B763) | max_fuel_l | 63200 | 91379 | 45% | https://www.boeing.com/content/dam/boeing/v2/airports/acaps/767_REV_K.pdf |
| aircraft | A333 | max_fuel_l | 139000 | 97530 | 30% | https://aircraft.airbus.com/sites/g/files/jlcbta126/files/2023-08/ac_a330_jul2023_0.pdf |
| aircraft | B764 (alias of B763) | mtow_kg | 158700 | 204116 | 29% | https://www.boeing.com/content/dam/boeing/v2/airports/acaps/767_REV_K.pdf |
| aircraft | A21N | max_fuel_l | 33000 | 39748 | 20% | https://aircraft.airbus.com/sites/g/files/jlcbta126/files/2024-06/AC_A321_0624.pdf |

Most are fuel capacity (OpenAP generic numbers vs maker documents) and the weights of the former copy rows. All 31 are listed in `data/merge_report.md`.
