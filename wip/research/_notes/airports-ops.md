# airports-ops: notes

## What I produced
`_parts/airports_ops.csv`: 128 rows keyed by ICAO, with columns icao, iata, curfew, slot_coordinated, main_airlines, is_hub_for, is_cargo_hub_for, typical_runway_config, ils_by_runway, source_urls, secondary_cols, as_of.
- **Filled:** only `slot_coordinated`, for 128 airports. 100 of these are among the 450 airports in `airports_in_labels.csv`; the other 28 are coordinated airports outside the label list, for example DXB, SYD, AKL, JED and RUH.
- **Empty:** every other column. The run stopped early (see Blockers).
- All values come from primary sources: national regulators, coordinators and the FAA. `secondary_cols` is therefore empty everywhere.
- `as_of` is the page's own "last updated" date where the page gives one; otherwise it is the month the page was read.

The rows were built from `/home/claude/scratch/airports-ops/facts.tsv` (one sourced fact per line) using `/home/claude/scratch/airports-ops-bin/build.py`. The ICAO codes come from the repo's `airports.csv` and `airports_in_labels.csv`.

## Sources used (all read as single pages with WebFetch)
| Country | Source | Notes |
|---|---|---|
| UK, Ireland, Channel Islands, PL, RO, LU, LV, UAE, Oman, Saudi Arabia, AU, NZ, Toronto City | ACL FAQ, https://www.acl-uk.org/faqs/ | table "Which airports are currently served by ACL?"; stored copy read 2026-10 |
| France | Ministry page, https://www.ecologie.gouv.fr/en/public-policies/slot-coordination-and-schedules-facilitation | updated 2024-05-17 |
| Germany | FHKV §1, https://www.gesetze-im-internet.de/fpkv/__1.html | see "Germany" below |
| Spain | AESA, https://www.seguridadaerea.gob.es/en/ambitos/aeropuertos/franjas-horarias/clasificacion-de-los-aeropuertos-espanoles | modified 2023-07-01 |
| Italy | ENAC, https://www.enac.gov.it/trasporto-aereo/compagnie-aeree/bande-orarie-slot/ | updated 2024-11-14 |
| Netherlands | ACNL FAQ, https://slotcoordination.nl/frequently-asked-questions/ | |
| Switzerland | Slot Coordination Switzerland, https://www.slotcoordination.ch/airport-information.html/35 | |
| US | FAA Level 3 page (updated 2023-01-09) and Level 2 page (updated 2024-11-27), under faa.gov .../slot_administration_schedule_facilitation/ | |

These are public government and coordinator web pages. Each was read once; nothing was bulk-downloaded.

## Choices made where sources were unclear
- **Germany:** FHKV §1 lists 17 airports as "flugplanvermittelt oder koordiniert" (schedules facilitated or coordinated) without saying which is which. I entered "Level 2 or 3 (FHKV s.1; level not split in source)" rather than guess. The coordinator FHKD was not reachable.
- **Al Maktoum (DWC):** ACL's text reads "Facilitated (Level 3)", which contradicts itself. Left out.
- **Seasonal levels:** where a source gives a season, it is kept in the value, e.g. NTE, IBZ, MAH, POZ, LMP, OLB, PNL, SUF, RMI, AHO.
- **Season codes:** sources gave no IATA season codes (W25 and so on), so the `as_of` date stands in for them.
- **Newark (EWR):** the FAA Level 2 page dates from 2024-11-27, before the FAA's 2025 Newark capacity actions. I could not check whether EWR's level changed since then.
- **Two airports not written to the CSV:** Cannes-Mandelieu (CEQ) and Murcia-San Javier (MJV) are not in the repo's `airports.csv`, so they had no ICAO mapping and were left out.

## Blockers: why the other columns are empty
1. curl through the proxy was refused (HTTP 403) for iata.org, euaca.org, boeing.com and faa.gov. So I could not download:
   - IATA's WASG Annex 12.7 list of airport levels (xlsx);
   - the EUACA coordinator list;
   - the Boeing noise database PDF;
   - FAA NASR data, which holds ILS categories.
   WebFetch cannot read the xlsx, and the EUACA page is built by JavaScript, so WebFetch got no data from it either.
2. Partway through, the shared budget ran out for both tools: WebSearch (200 per turn) and WebFetch (400 per hour). After that I could make no further reads.
3. **Boeing table, not used:** I asked WebFetch's summariser for the rows of Boeing's airport noise table marked as having a curfew. It returned a list of about 230 airport codes, but I did not use it, because:
   - the list includes doubtful entries, such as MAD and BOS;
   - it gives no hours;
   - Boeing's own disclaimer says the table "should not be used as a basis for making any business/operating decisions".

## Known gaps, in order of value
- **Slot levels still missing for:** Austria, Belgium, the Nordic countries, Portugal, Greece, Czechia, Hungary, Turkey, Canada (other than YTZ), Mexico, Croatia, Bulgaria and the Baltic states (other than RIX).
- **Curfews:** none filled. Next step: airport authority noise pages. For Italy, ENAC may publish a table of limitations, which could cover several airports at once.
- **Hubs and cargo hubs:** none filled. Next step: airline network and investor pages.
- **Main airlines:** none filled. Next step: market-share tables in airport annual reports.
- **Runway use:** none filled. Next step: runway-use statistics from the noise offices at LHR, AMS, FRA and ZRH.
- **ILS by runway:** none filled. Next step: FAA NASR ILS data (public domain, but the host was blocked here) and AD 2.19 in national eAIPs.
- **World top 100 outside North America and Europe:** only the airports covered by ACL (Gulf, Oceania) are in the file.
