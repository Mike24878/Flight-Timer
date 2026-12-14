# Audit: airlines_sourced.csv (auditor: audit-airlines, 2026-12-14)

## Method
- Population: 3,550 filled cells listed in `_derived/provenance.airlines.csv`.
- Sample: 533 cells (15%, rounded up), drawn with `random.Random(20261214)`. The draw was stratified by column: each column got floor(15% of its cells), at least 1, and the leftover cells went to the columns with the largest remainders. All 15 columns are represented. The sample was saved to `sample.airlines.csv` before any checking.
- How cells were checked: each cell against its own cited URL.
  - Web pages were read with WebFetch, one fetch per URL, which covered every sampled cell citing that URL. 119 WebFetch calls in total.
  - www.faa.gov, en.wikipedia.org and media.united.com were refused to curl (proxy 403), so no programmatic re-download was possible.
  - The 3 owner-data cells (OpenFlights-derived `wip/model/data/airlines.csv`) were checked locally.
  - Long FAA pages were read in two windows (offset 0 and offset 100000).
- Caveat on dates: WebFetch serves stored copies, retrieved 2026-09-14 to 2026-12-07. "Now" therefore means those copies.
  - Fleet cells were judged against the fleet table date. Several pages now carry a newer infobox figure: SDM 136 (2026-07), PGT 131 (2026-06), DKH 105 (2026-10), GJS 54 frames (2026-03).
  - The table values match the older dated fleet tables, and the row's `as_of` states that date. These count as ok and are noted in the evidence.
- Time box: the 60-WebFetch-per-hour cap was reached twice. A ~60-minute wait in between left about 25 minutes of the 100-minute box after the second window, and 77 sampled cells were left `unchecked`. Most are single-cell Wikipedia pages (iata, long_haul, hubs, parent_group) and 10 FAA letter pages. The checked set is therefore under-weighted on single-cell secondary pages.

## Results
| verdict | cells |
|---|---|
| ok | 447 |
| wrong | 2 |
| unverifiable | 7 |
| unchecked | 77 |
| **checked (ok+wrong+unverifiable)** | **456** |

**Error rate:** wrong / (ok + wrong) = 2 / 449 = **0.45%**. The 95% Wilson interval is **0.12% to 1.61%**.

If every unverifiable cell were counted as wrong, the rate would be 9 / 456 = 2.0%.

### By column (error rate = wrong/(ok+wrong), 95% Wilson)
| column | n | ok | wrong | unverif. | unchecked | error rate |
|---|---|---|---|---|---|---|
| alliance | 14 | 12 | 0 | 0 | 2 | 0% [0, 24.3] |
| bases | 10 | 6 | 1 | 0 | 3 | 14.3% [2.6, 51.3] |
| business_model | 46 | 36 | 0 | 5 | 5 | 0% [0, 9.6] |
| country | 73 | 68 | 0 | 0 | 5 | 0% [0, 5.3] |
| fleet_by_type | 29 | 29 | 0 | 0 | 0 | 0% [0, 11.7] |
| fleet_size | 39 | 36 | 0 | 0 | 3 | 0% [0, 9.6] |
| flight_number_ranges | 2 | 2 | 0 | 0 | 0 | 0% [0, 65.8] |
| focus_cities | 7 | 3 | 0 | 0 | 4 | 0% [0, 56.2] |
| hubs | 43 | 34 | 0 | 0 | 9 | 0% [0, 10.2] |
| iata | 48 | 35 | 0 | 0 | 13 | 0% [0, 9.9] |
| long_haul | 34 | 18 | 0 | 2 | 14 | 0% [0, 17.6] |
| name | 73 | 68 | 1 | 0 | 4 | 1.4% [0.3, 7.8] |
| operates_for | 8 | 6 | 0 | 0 | 2 | 0% [0, 39.0] |
| parent_group | 35 | 26 | 0 | 0 | 9 | 0% [0, 12.9] |
| radio_callsign | 72 | 68 | 0 | 0 | 4 | 0% [0, 5.3] |

### Primary vs secondary
| source class | n | ok | wrong | unverif. | unchecked | error rate |
|---|---|---|---|---|---|---|
| primary (FAA, Lufthansa Group, United guide) | 162 | 151 | 1 | 0 | 10 | 0.7% [0.1, 3.6] |
| secondary (Wikipedia, OpenFlights) | 371 | 296 | 1 | 7 | 67 | 0.3% [0.1, 1.9] |

## Wrong cells
1. **ARE `name`.**
   - Table value: "AIRES S.A. d/b/a LATAM Airlines Colombia".
   - What FAA JO 7340.2P section 3 actually lists: "AIRES S.A. (AEROVIAS DE INTEGRACION REGIONAL S.A.) D/B/A LAN COLOMBIA AIRLINES".
   - The d/b/a brand was modernized and is not in the cited source.
2. **CFE `bases`.**
   - Table value: "LCY; STN".
   - What the cited Wikipedia BA CityFlyer infobox lists as operating bases: London City, London Stansted and Edinburgh. The value should be "LCY; STN; EDI".

## Unverifiable cells (source reachable, but it does not state the value)
- **AAL `business_model` = full-service and JBU `business_model` = low-cost.** Cited to the US airline list, which only places both in the mainline table.
- **CAV `business_model` = regional.** The Canada list note says "Passenger service, charters, cargo".
- **HAL `business_model` = full-service.** The page calls Hawaiian "a U.S. commercial airline brand".
- **WGN `business_model` = ACMI.** The page says "cargo airline… aircraft leasing, commercial charters", with no "ACMI".
- **AJT `long_haul` = N.** The page does not say either way.
- **LTG `long_haul` = Y.** The LATAM group page lists 767F freighters but does not assign them to LATAM Cargo Brasil.

## Patterns and unsampled candidates
1. **FAA legal names edited by the builder.** ARE is wrong, and LTG and KFA (both ok) carry added parenthetical brands that are not in FAA. Unsampled FAA-cited names with similar lowercase additions:
   - AIP: "(Alpine Air Express)"
   - ANT: "(Air North)"
   - GMT: "(Magnicharters)"
   - SLI: "(Aeromexico Connect)"
   
   The core names are probably right, but the brands are not supported by the cited FAA page. Re-check any `name` containing "d/b/a" or mixed case where the source is FAA only.
2. **Business model inferred from list-page section.** "Mainline" was turned into full-service or low-cost. Unsampled cells with the same basis (cited only to a List_of_airlines page):
   - US list: UAL, DAL, ASA (full-service); SWA, SCX, MXY, VXP (low-cost); FFT, AAY (ultra-low-cost)
   - Canada list: WJA, ROU (low-cost); FLE (ultra-low-cost); POE, ACA (full-service)
   - Mexico list: VOI, VIV (ultra-low-cost); AMX (full-service)
   
   The values are plausible, but the cited page does not state them. Cite each airline's own article instead.
3. **Incomplete base or hub lists.** Seen in CFE. Other bases and focus-city lists matched in full, so this looks isolated. 3 bases cells remain unchecked.
4. **Fleet columns were clean.** 36/36 fleet_size and 29/29 fleet_by_type checked cells were ok. This includes correct handling of repeated seating-configuration rows (Saudia, Asiana, Allegiant, Garuda, Bulgaria Air, AirAsia) and freighter merges (THY A332 = 12 + 10F, CDG B738 incl. 800BCF, TAP A21N = A321LR + A321neo).
   - Where the infobox and table totals differ, the table total with its date was used and agrees with `as_of`. Examples: POE 82/83, SVA 153/157, CJT 45/41, KQA 39/37, AMX 136/135, UAL 1,145/1,144.
5. **FAA 2015 (JO 7340.2E) rows.** Values such as TAY, TFL ARKEFLY, VKG, PLM and SBI match that old edition exactly. Their `as_of` 2015-03 explains why they are out of date, so they count as ok.
