# airports-traffic — notes

## What was produced
`_parts/airports_traffic.csv` — enrichment keyed by ICAO. Columns: icao, iata, pax_annual, pax_year, movements_annual, movements_year, cargo_tonnes_annual, cargo_year, world_pax_rank, source_urls, secondary_cols, as_of.

- 544 rows: every airport for which a 2025 traffic figure was collected (215 rows), plus all 450 airports in `wip/model/data/airports_in_labels.csv` (the 327 label airports without data have blank value cells).
- All values are calendar-year 2025. No 2024 figures were mixed in. `as_of` is `2025` on every row that has values.
- 215 rows have pax (58 from primary sources, 157 secondary only). 114 have movements and 92 have cargo.
- 123 of the 450 label airports have pax.
- `world_pax_rank`: 1–20 from ACI World (primary), 21–50 from Wikipedia's ACI-based list (secondary). No rank is given beyond 50, because no free ranking source was read.
- Rows are sorted by rank, then by pax descending, then label airports without data.
- **This is NOT a complete top-400 list.** Coverage stopped early (see Blockers).

## Sources and licences
| Source | Used for | Primary? | Terms |
|---|---|---|---|
| ACI World press release, 15 Jul 2026, "final 2025 data": https://aci.aero/2026/07/15/worlds-busiest-airports-atlanta-holds-asia-climbs-strong-demand-while-asia-pacific-growth-reshape-the-rankings/ | pax + rank for the top 20; cargo top 20; movements top 20 | primary | Free press release. ACI's full dataset is paid and was not used. |
| UK CAA Annual airport data 2025 (complete as of 23 Mar 2026): Table 01 (…/17532, terminal pax), Table 09 (…/17551, Jersey, Guernsey and Isle of Man terminal pax), Table 03_1 (…/17535, all aircraft movements = CAA grand_total), Table 13_2 (…/17515, freight only, excl. mail) | GB, JE, GG and IM airports | primary | CAA requires attribution. No resale of the data. No warranty. |
| PANYNJ 2025 Annual Airport Traffic Report: https://www.panynj.gov/content/dam/airports/statistics/statistics-general-info/annual-atr/ATR_2025.pdf | JFK, EWR, LGA, SWF pax + movements | primary | Public document |
| Wikipedia, List of busiest airports by passenger traffic (2025 table, ACI-based) | pax + rank for ranks 21–50 | secondary | CC BY-SA 4.0 |
| Wikipedia, List of the busiest airports in China (2025 table, cites CAAC) | pax, cargo and movements for the top 60 Chinese airports | secondary | CC BY-SA 4.0 |
| Wikipedia, List of the busiest airports in Europe (2025 table) | pax for 98 European airports | secondary | CC BY-SA 4.0 |

IATA-to-ICAO mapping came from OurAirports (public domain), copied from the airports-base helper's download.

## Conflicts and choices
Value precedence: ACI World first, then other primary sources (CAA, PANYNJ), then the Wikipedia world list, then the China list, then the Europe list.
- **LHR**: ACI gives 84,482,126 pax (terminal + transit), 480,005 movements and 1,591,964 t cargo (freight + mail). CAA gives 84,462,273 terminal pax, 479,996 movements (grand_total) and 1,549,027 t (freight only). ACI was used for all three.
- **Other UK airports**: CAA Table 01 terminal pax was used. Wikipedia's Europe list uses terminal + transit, which is slightly higher (for example LGW 42,775,241 vs 42,769,164). UK cargo is CAA freight excluding mail and is rounded to whole tonnes.
- **FCO**: the Wikipedia world list gives 50,872,356 and the Europe list gives 51,306,744. Both are secondary. The world-list (ACI-based) value was used so that it matches the rank.
- **SZX cargo**: ACI gives 2,061,455 t and the CAAC-based list gives 2,050,835.8 t. ACI was used. PVG and CAN agree after rounding.
- **DVT** (Phoenix Deer Valley, a general-aviation airport) appears only through ACI's movements top 20. It is included exactly as ACI printed it.
- The CAAC per-airport ranking xlsx (https://www.caac.gov.cn/XXGK/XXGK/TJSJ/202602/P020260226360830390937.xlsx) exists but could not be read: WebFetch can't parse xlsx, and the proxy blocks curl. The China values are therefore secondary, and the xlsx is not listed in source_urls.

## Gaps
- Label airports without pax: US 183, CA 19, IT 16, DE 14, FR 14, ES 13, DK 7, PL 6, MX 5, plus about 50 more across other European countries, TR, DZ and MA. The EU/EFTA gaps should be filled by the base helper's Eurostat data, and the US gaps by FAA enplanements (which are not total passengers).
- The top 400 is far from complete. Missing: almost all US airports outside the top 50; Japan (except HND), India (except DEL and BOM), Korea (except ICN), Southeast Asia beyond the top 50, the Middle East beyond DXB, DOH and JED, Latin America (except GRU), Canada (except YYZ), Australia, Africa, and Turkey beyond IST and SAW.
- Primary sources not reached: Japan MLIT, AAI India, BITRE, ANAC, AFAC/ASUR/GAP/OMA, DHMI, Statistics Canada, and US airport statistics pages other than PANYNJ.

## Blockers
- Bash curl is blocked by the egress proxy for every data host tried (Wikipedia, OurAirports GitHub, mot.gov.cn, caac.gov.cn), so no bulk files could be downloaded.
- The shared WebSearch budget (200 per turn) ran out after about 10 searches by this helper.
- The shared WebFetch budget (400 per hour) then ran out too. Work stopped there, and the file was finalised with the data in hand.
- Raw fact files (one line per value, with URL and a secondary flag) are in /home/claude/scratch/airports-traffic/facts/. The builder script is /home/claude/scratch/airports-traffic-bin/build.py. To extend the table, add fact files and rerun the builder.
