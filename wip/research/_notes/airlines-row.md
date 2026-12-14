# airlines-row: Asia-Pacific, Middle East and Africa airlines (PARTIAL)

## What was produced
`airlines_sourced.part-row.csv`: 156 rows. All 19 columns are in the order the brief asked for.
- Filled from a primary source: `icao`, `name`, `radio_callsign` and `country`, for all 156 rows. `as_of` and `source_urls` are filled too, and `secondary_cols` is empty because every value comes from the FAA.
- Blank in every row: `iata`, `alliance`, `business_model`, `parent_group`, `fleet_size`, `fleet_by_type`, `hubs`, `focus_cities`, `bases`, `operates_for`, `flight_number_ranges` and `long_haul`.
- Why they are blank: curl to faa.gov and en.wikipedia.org was refused by the proxy (403, host not allowed). The shared WebFetch budget (400 an hour for all agents) then ran out partway through, and the proxy said not to retry. So no fleet, hub or alliance page was ever read. Under the never-invent rule those cells stay empty.
- Row order: the owner's `fleet_seen` from wip/model/data/airlines.csv, largest first, then alphabetical. Rows are NOT sorted by real airline size, because no fleet sizes were sourced.
- Names and countries are the FAA's own text, in upper case. The FAA follows ICAO state naming:
  - Taiwan carriers (CAL, EVA, MDA) and Hong Kong and Macau carriers (CPA, AHK, CRK, AMU) are listed under "CHINA".
  - Air Tahiti Nui, Air Tahiti, Aircalin, Air Calédonie and Air Austral are listed under "FRANCE".

## Sources (US government work, public domain)
- **FAA Order JO 7340.2P Contractions, Chapter 3 (current edition), as served on 2026-12-13.** No effective date is shown on the page, so `as_of` = 2026-12.
  - https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/chap3_section_3.html (sorted by designator)
  - https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/chap3_section_1.html (sorted by company)
  - https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/chap3_section_2.html (sorted by telephony)
  - Limit: the fetch tool keeps only the first 120,000 characters of each page. That reached designators AAA to about FSH, company names A to D, and telephonies ABACO to "EXPRESS AIR THAI".
- **FAA JO 7340.2N (2024-05-16), change page CAM-1-6:** https://www.faa.gov/documentLibrary/media/Order/7340.2N_Basic_dtd_5_16_24.pdf. Used only for GFA.
- **FAA JO 7340.2E (effective 2014-07-24, with Change 2 dated 2015-03-05), letter pages:** https://www.faa.gov/air_traffic/publications/atpubs/CNT/3-1-{J,K,M,Q,S,T,V}.htm. Used for 44 rows, all with `as_of` = 2015-03-05.
  - These rows are 11 years old. Names or telephonies may have changed since, and so may the holder of a code. Example: in 2015 Scoot was SCO and Tiger Airways was TGW, and they have merged since then.
  - Recheck these rows against the current edition when the budget allows.
- **Extraction method:** values were read through WebFetch, which summarises pages with a small model. One check shows this can misread a value: AXB's telephony came back as "INDIA EXPRESS" from section 3 but "EXPRESS INDIA" from section 1. I left AXB's callsign blank. Spot-check values before relying on them.

## Conflicts and decisions
- **AXB radio_callsign:** the two FAA pages gave different values (above), so the cell is blank.
- **AHK name:** section 3 gave "AHK AIR HONG KONG LIMITED" and section 1 gave "AIR HONG KONG LIMITED". I used the shorter form.
- **TTW (Tigerair Taiwan):** the 2014 page was read as country "CANADA", which is implausible. The country is blank.
- **SFR (Safair):** the 2014 page was read as telephony "CARGO". It is kept as read, but please verify it.
- **JSA (Jetstar Asia) and TGW / SCO:** these rows come from the 2014 data. Their current status was not checked.

## Cross-check with the owner's airlines.csv
These are the non-European, non-Americas codes with `fleet_seen` >= 3.
- **Covered:** DAH, CCA, CES, ETH, CPA, ELY, GFA, QTR, SIA, THA, UAE, ETD.
- **Not covered:** MAS (Malaysia Airlines), RAM (Royal Air Maroc), HVN (Vietnam Airlines), PAV (VIP Avia, Kazakhstan) and VOS (Rovos Air, South Africa). Their FAA letter pages were not reached before the budget ran out.
- **Owner's table errors found:**
  - EAI is EMERALD AIRLINES (IRELAND) LIMITED, Ireland, telephony GEMSTONE (FAA 7340.2P section 3). The owner's table has "Elite Air, Togo". This code belongs in the Europe file.
  - GFA (Gulf Air) is in BAHRAIN per the FAA. The owner's table has Oman.
- **Not checked, country unknown in the owner's table:** TAI, CXK, HYS, PXG, CSB, KII, NSZ, ASI and others.
- **Turkey (THY, PGT, MNB):** assumed to be covered by the Europe file.

## Known gaps (next run, once fetch budget is available)
1. Designators not yet found in the FAA lists. Their codes are not filled from memory:
   - Garuda, HK Express, IndiGo, Iran Air, Iraqi, Lion, Lucky, Hebei, YTO Cargo, LAM, Lao, Nippon Cargo, Nok, flynas, Nile Air, Nepal, Nouvelair
   - Okay, Oman Air, SalamAir, PAL, PIA, Pacific Airlines, Royal Jordanian, Ruili, RwandAir, Rex, Riyadh Air, Uni Air, Uzbekistan
   - Wings Air, Zipair, Fiji, Firefly, Fuzhou, Starlux, J-Air, Ibex, GX Airlines, Saudia Cargo, MASkargo
   - plus MAS, RAM and HVN above.
2. All fleet, hub, alliance, IATA, business-model and long-haul columns: these need the airline fleet pages and annual reports (primary), or Wikipedia (secondary, to be marked as such).
3. ICAO aircraft type designators for `fleet_by_type`: check them against FAA JO 7360.1.
