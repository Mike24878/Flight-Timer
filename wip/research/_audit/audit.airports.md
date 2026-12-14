# Audit: airports table (airports_sourced.csv)

Auditor: audit-airports. Run 2026-12-14, 00:32–01:55 UTC (about 83 min, about 95 WebFetch calls, at most 60 in any rolling hour).
Method: AUDIT.md. A 15% sample of filled cells, rounded up per column, drawn with random.Random(20261214) and stratified by column, saved to `sample.airports.csv` before any checking. Verdicts are in `audit.airports.csv`.

## Sample and verdicts

- Filled cells in provenance: 26,756. Sample: **4,023** (per-column ceil(15%)).
- Checked: 4,023. Results: **ok 3,713 · wrong 8 · unverifiable 302 · unchecked 0**.
- Error rate = wrong / (ok + wrong), with a 95% Wilson interval.

| group | n | ok | wrong | unverif. | unchecked | error rate (95% CI) |
|---|---|---|---|---|---|---|
| overall | 4023 | 3713 | 8 | 302 | 0 | 0.21% (0.11–0.42%) |
| dataset | 3311 | 3009 | 0 | 302 | 0 | 0.00% (0.00–0.13%) |
| web | 712 | 704 | 8 | 0 | 0 | 1.12% (0.57–2.20%) |
| primary | 3565 | 3263 | 0 | 302 | 0 | 0.00% (0.00–0.12%) |
| secondary | 458 | 450 | 8 | 0 | 0 | 1.75% (0.89–3.41%) |

Dataset-derived = iata, name, city, country, elevation_ft, lat, lon, n_runways, runway_list, longest_runway_ft and timezone. Web-sourced = every other column. Primary and secondary follow the provenance `secondary` flag. All 302 unverifiable cells (iata) are primary and all 8 wrong cells (hubs) are secondary. Of the 712 web cells, 458 are secondary and 254 primary.

### By column

| column | n | ok | wrong | unverif. | unchecked | error rate (95% CI) |
|---|---|---|---|---|---|---|
| cargo_tonnes_annual | 62 | 62 | 0 | 0 | 0 | 0.00% (0.00–5.83%) |
| cargo_year | 62 | 62 | 0 | 0 | 0 | 0.00% (0.00–5.83%) |
| city | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| country | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| curfew | 4 | 4 | 0 | 0 | 0 | 0.00% (0.00–48.99%) |
| elevation_ft | 300 | 300 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| iata | 302 | 0 | 0 | 302 | 0 | n/a |
| is_cargo_hub_for | 9 | 9 | 0 | 0 | 0 | 0.00% (0.00–29.92%) |
| is_hub_for | 43 | 35 | 8 | 0 | 0 | 18.60% (9.74–32.62%) |
| lat | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| lon | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| longest_runway_ft | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| movements_annual | 79 | 79 | 0 | 0 | 0 | 0.00% (0.00–4.64%) |
| movements_year | 79 | 79 | 0 | 0 | 0 | 0.00% (0.00–4.64%) |
| n_runways | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| name | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| pax_annual | 106 | 106 | 0 | 0 | 0 | 0.00% (0.00–3.50%) |
| pax_year | 106 | 106 | 0 | 0 | 0 | 0.00% (0.00–3.50%) |
| runway_list | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| slot_coordinated | 20 | 20 | 0 | 0 | 0 | 0.00% (0.00–16.11%) |
| timezone | 301 | 301 | 0 | 0 | 0 | 0.00% (0.00–1.26%) |
| us_enplanements | 67 | 67 | 0 | 0 | 0 | 0.00% (0.00–5.42%) |
| us_enplanements_year | 67 | 67 | 0 | 0 | 0 | 0.00% (0.00–5.42%) |
| world_pax_rank | 8 | 8 | 0 | 0 | 0 | 0.00% (0.00–32.44%) |

## How cells were checked

- **OurAirports columns** (name, city, country, elevation, lat/lon, runways): re-derived independently from a fresh download of airports.csv and runways.csv on 2026-12-14. Only open runways were counted (closed != 1). The comparison script is my own, not the build script. All 2,708 cells match.
- **timezone**: checked against timezone-boundary-builder 2026f combined.json with my own even-odd point-in-polygon test. All 301 points fell inside the cited zone.
- **iata**: 302 cells, all **unverifiable**. The provenance gives either no URL (1,543 iata cells table-wide) or a source that does not carry IATA codes (Eurostat in 367 cells, airline Wikipedia pages in 100). The fresh OurAirports file agrees with all 2,010 table iata values, with 0 disagreements table-wide. The values are therefore very likely right, but the provenance does not support them.
- **Eurostat** (pax, movements, cargo; 298 cells): read with WebFetch from the cited unfiltered JSON-stat URLs. Curl gets a proxy 403, and the filtered URLs are too long for WebFetch.
  - Greek airports use the prefix EL_. French overseas airports use FR_.
  - Movements = CAF_PAS + CAF_FRM (commercial flights only).
  - Basel-Mulhouse (LFSB) = CH_LFSB + FR_LFSB.
- **FAA CY2025 enplanements** (134 cells): read from the cited FAA PDF. FCA appears in the PDF under locid GPI.
- **Other web cells** (hubs, slots, curfews, national traffic lists, ACI, CAA, PANYNJ, US airport infoboxes): read with WebFetch on the cited page.
- **Year cells** (pax_year, movements_year, cargo_year): checked against the source of the paired value column (see pattern 2).
- A cell citing both Wikipedia and Eurostat counts as ok if either source supports it.
  - LEBL and LIRF pax match Eurostat. The Wikipedia busiest-by-pax list gives different figures: 57,483,036 and 50,872,356.
- YBCS pax 4,707,000 vs the source's 4,707,476 is rounding, so ok.

## Wrong cells (all `is_hub_for`, all secondary)

| key | table value | correct value | why |
|---|---|---|---|
| KDFW | AAL; BTQ; ENY; FDY; JIA; NKS; SCX; SKW | AAL; BTQ; ENY; FDY; JIA; SCX; SKW | Spirit (NKS) lists DFW only as an operating base, and Spirit ceased operations 2026-05-02 |
| KMIA | AAL; ENY; FFT; GXA; NKS; RPA; SWQ; WAL; WGN | AAL; ENY; FFT; GXA; RPA; WAL; WGN | NKS is a base only and defunct; iAero (SWQ) ceased 2024-04-06 |
| KIWA | AAY; SWQ | AAY | iAero (SWQ) is defunct |
| KAUS | SWA | (blank) | Southwest lists Austin only as an "Operating base", and Austin is not in the US-list SWA hub cell |
| MPPA | RPB | (blank) | Wingo infobox has no hubs, only operating bases |
| SCIE | JAT | (blank) | JetSmart infobox has no hubs, only operating bases (Santiago, Concepción) |
| SCEL | JAT; LAN; SKU | LAN; SKU | JAT is a base only. SKU hub is Santiago. LATAM Group body text gives Santiago as main hub |
| CYVR | ACA; FLE; JZA; PCO; ROU; WJA | ACA; JZA; PCO; ROU; WJA | Flair (FLE) infobox lists Vancouver only as an operating base; the Canada list gives FLE hub = Edmonton |

## Patterns

1. **Hub cells break the table's own method.** _notes/airports-gaps.md §5 says "Hubs" and "Secondary hubs" only, with focus cities and bases excluded. Despite that, `is_hub_for` includes:
   - operating bases of airlines whose infobox has no hub field: Wingo, JetSmart, Flair and Southwest (AUS);
   - carriers that no longer operate: Spirit and iAero.

   Error rate for `is_hub_for` is 8/42 = 19%. Unsampled rows that likely share the defect:
   - **NKS** (Spirit) in is_hub_for: KATL, KDTW, KEWR, KFLL, KIAH, KLAS, KLAX, KMCO, KORD.
   - **RPB** (Wingo): SKBO, SKBQ, SKCG, SKCL, SKSP. Wingo has no hubs at all.
   - **JAT** (JetSmart): SABE.
   - **FLE** (Flair): CYKF, CYWG, CYYC, CYYZ. CYEG is probably right, since Edmonton is the list's hub.
   - **SWA** (Southwest): KATL, KBNA, KBWI, KDAL, KDEN, KHOU, KLAS, KLAX, KMCO, KMDW, KPHX. Each needs checking against the US-list SWA hub cell. KOAK was ok and KAUS was wrong.
2. **Provenance mis-attribution.** These are not value errors, but the provenance does not support the cell:
   - (a) iata cells have no URL or cite a non-IATA source (see above).
   - (b) Table-wide, year cells cite an unrelated URL, such as an airline Wikipedia page or avia_gooa for a pax year: pax_year 106, movements_year 23, cargo_year 21. Others have an empty provenance URL: pax_year 115, movements_year 97, cargo_year 89.
   - Likely cause: the " | " split of multi-URL source lists in the provenance builder pairs URLs with the wrong columns.
   - All sampled year values were correct when checked against the paired value column's source.
3. **Runway definitions.** These are faithful to OurAirports but may not be what the app expects:
   - n_runways and runway_list include a helipad at KPDK.
   - Water runways are included at KSGJ, PAEN, PAFA, PAIL, PAJN, PAKN and PHNL.
   - longest_runway_ft takes a water or unpaved runway: KSGJ (17W/35W, 12,000 ft, water) and UNOO (06/24, 9,435 ft, grass).
4. **Eurostat movements count commercial flights only** (CAF_PAS + CAF_FRM). They will be lower than total aircraft movements that airports report themselves.

## Caveats

- Batch WebFetch reads of large Eurostat JSON produced off-by-one misreads, for example ENBO and EPWR cargo. Every mismatch was re-read with a focused query quoting the key and its neighbours, and each one turned out to match the table. Matches were accepted as read.
- All web reads came through WebFetch, which reports "stored copy" (its own cache, retrieved 2026-09 to 2026-12). No archives or mirrors were used.
- Curl got a proxy 403 on ec.europa.eu, en.wikipedia.org, aci.aero, panynj.gov, faa.gov and caa.co.uk. Per WAVE2 rule 2, there were no curl retries on those hosts.
- The LAN code for the LATAM Chile operator is not stated on the LATAM Airlines Group page. It is accepted as standard.
- No tables were edited.
