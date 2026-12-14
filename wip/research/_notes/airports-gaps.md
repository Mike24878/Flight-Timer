# airports-gaps: notes

## Output
`_parts/patch.airports-gaps.csv`: cell patches for table `airports`, key = ICAO, built from fact files in
`/home/claude/scratch/airports-gaps/facts/*.tsv` by `/home/claude/scratch/airports-gaps-bin/build_patch.py`.
Only airports present in `airports_sourced.csv` are patched. pax_annual/pax_year, cargo_tonnes_annual/cargo_year and
us_enplanements/us_enplanements_year are always written as pairs.
Final build 2026-12-13 ~22:15 UTC: 3,773 rows — pax_annual/pax_year 555 each, us_enplanements/_year 444, movements_annual/_year
404, cargo_tonnes_annual/cargo_year 300, is_hub_for 282, is_cargo_hub_for 60, curfew 25. Checked: no duplicate
(icao, column), every key in airports_sourced.csv, every row has source_url, secondary and as_of.

Rule for existing values (from `_parts/airports_traffic.csv` and `airports_sourced.csv`): a primary source here replaces
an existing value only if that value was secondary (the note says so); a secondary source here never replaces anything;
existing primary values (ACI World, CAA, PANYNJ) are kept.

## Sources, what they count, licence

### 1. Eurostat avia_paoa (primary) -> pax_annual, 2025 — 371 airports
- URL (JSON API, read through WebFetch; curl to ec.europa.eu is blocked by the proxy):
  https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/avia_paoa?format=JSON&lang=EN&freq=A&unit=PAS&tra_meas=PAS_BRD&tra_cov=TOTAL&schedule=TOTAL&time=2025
  Dataset updated 2026-12-03. Licence: Eurostat reuse policy, CC BY 4.0.
- Measure: PAS_BRD "passengers on board" (arrivals + departures), all schedules, total transport. This matches
  airport-reported totals (FRA 63,169,071 vs Fraport 63.19 M). PAS_CRD ("passengers carried") is slightly lower
  (FRA 63,100,559); I used PAS_BRD.
- Verification: the JSON was decoded twice through different URLs/prompts; both decodes gave identical 413 rows.
  78 airports also have an independent value in airports_traffic.csv (ACI / Wikipedia Europe list); all agree
  within 0-3 % except LFSB (see below). ENBR -2.7 %, EBCI -2.6 % are the largest gaps (different counting).
- 37 airports with an existing secondary value were replaced (noted per row); 4 with existing primary ACI values kept
  (LEMD, LFPG, EHAM, LTFM).
- LFSB (Basel-Mulhouse) is reported twice (CH_LFSB 8,747,683 + FR_LFSB 926,171); patch value is the sum 9,673,854
  (Wikipedia list had 9,621,959). Noted in the row.
- 36 small airports in Eurostat are not in airports_sourced.csv and were not patched (list printed by
  eurostat_facts.py). Zero values (LGMG) skipped. UK is not in Eurostat 2025.

### 2. Eurostat avia_gooa (primary) -> cargo_tonnes_annual, 2025 — 297 airports
- URL: https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/avia_gooa?format=JSON&lang=EN&freq=A&unit=T&tra_meas=FRM_LD_NLD&tra_cov=TOTAL&schedule=TOTAL&time=2025
- Measure: FRM_LD_NLD, freight AND mail loaded + unloaded, tonnes, rounded to whole tonnes. Note: UK CAA values in the
  base table are freight only (no mail), so the two are not exactly comparable.
- Cross-check against ACI (existing primary, kept): EDDF -0.0 %, LFPG -2.5 %, LTFM +5.8 % (ACI counts differently).
- Values < 1 t skipped. Decoded once only (single read); spot-checked big airports for plausibility vs ACI.

### 3. FAA CY2025 ACAIS final enplanements (primary) -> us_enplanements, 2025 — 444 airports
- URL: https://www.faa.gov/airports/planning_capacity/passenger_allcargo_stats/passenger/arp-cy2025-commercial-service-enplanements.pdf
  (published 2026-09-24; US government work, public domain). Read through WebFetch in rank ranges.
- These are ENPLANEMENTS (boarding passengers), not total passengers; pax_annual was not touched for US airports.
- Verification: ranks 1-100 match the arrivals-us helper's independent transcription exactly (100/100). Ranks 111-564
  were transcribed a second time in a different layout (alphabetical by locid) and all values matched; the only
  differences were two codes the second pass misread (KLW for AKW, SVW for SOW), resolved to the first pass.
- About 45 rank numbers could not be read from the PDF text (garbled rows, e.g. ranks 234, 264, 288 ...); those
  airports are left blank rather than guessed.
- Matching: FAA locid = base `iata` (US, PR, GU, VI, AS, MP rows), else K/P/T + locid as ICAO; 12 matched via ICAO
  (e.g. GPI->KGPI, NYL->KNYL, AKW->PAKW, GRO->PGRO). All names checked against the base row.
  72 FAA airports (mostly Alaska villages, ITO Hilo, etc.) have no row in airports_sourced.csv.

### 3b. Eurostat commercial movements (primary) -> movements_annual, 2025 — 371 airports
- avia_paoa unit=FLIGHT tra_meas=CAF_PAS (commercial passenger flights) + avia_gooa unit=FLIGHT tra_meas=CAF_FRM
  (all-cargo flights), arrivals + departures, all schedules, total transport. URLs in each row.
- This is COMMERCIAL air transport movements only (no GA, military, training). It runs 2-5 % below airport-reported
  total movements (FRA 452,509 vs 460,272; CDG -1.5 %; AMS -5.2 %; IST -2.6 %). Only filled where movements were empty.

### 3c. US airport Wikipedia infoboxes (secondary) -> pax_annual (+ movements_annual) — 44 airports
- For the top-60 US airports by FAA enplanements that had no total-passenger value (BOS, MSP, DTW, FLL, PHL, IAD, SLC,
  SAN, BNA, BWI, TPA, DCA, AUS, HNL, MDW, PDX, DAL, RDU, STL, SMF, HOU, SJU, MSY, MCI, SNA, RSW, SJC, SAT, IND, CLE, PIT,
  OAK, CMH, CVG, JAX, ONT, OGG): the infobox "Passengers (2025)" figure (JAX is fiscal year, pax_year FY2024-25) and
  "Aircraft operations" when it was for 2025 (skipped where the page said the figure was from another year, or was
  landings only, or looked malformed: SMF, SJC, CLE, CMH, JAX, ONT, SAT, DAL, SJU).
- Every value was sanity-checked against 2 x FAA enplanements (all within about 0-10 %).
- Round 3 (22:05 UTC): DJT (ex-PBI), BDL, BUR, CHS, MKE, ANC (FY2025; infobox gives landings, not operations, so no
  movements), BOI. Cargo from the same infoboxes where the cell was empty: MKE 50,540 t ("cargo and mail", lb converted),
  BUR 32,748 t (kg given), BOI 28,364 t (lb converted), all secondary, 2025. ANC cargo already set in airports_traffic.
  Stray "05%"-style artefacts next to infobox pax numbers were ignored.

### 4. Secondary pax lists (Wikipedia, CC BY-SA 4.0), secondary=Y, used only where no value existed
| Country | Page | Period (pax_year) | Rows patched | Cited underlying source |
|---|---|---|---|---|
| CA | List_of_the_busiest_airports_in_Canada | 2025 | 25 | airport authorities |
| MX | List_of_the_busiest_airports_in_Mexico | 2025 | 50 | AFAC airport statistics |
| IN | List_of_the_busiest_airports_in_India | FY2025-26 (Apr 2025-Mar 2026) | 35 | Airports Authority of India |
| RU | List_of_the_busiest_airports_in_Russia | 2024 | 22 | Rosaviatsia (rounded to thousands) |
| AU | List_of_the_busiest_airports_in_Australia | FY2024-25 (Jul 2024-Jun 2025) | 8 | BITRE (rounded to thousands) |
pax_year for IN and AU is a fiscal-year string (FY2025-26, FY2024-25), not an integer: the lead may want to map it.
Rejected: Japan (latest table 2022), Brazil and South Korea (table year not stated), Indonesia (2020, misaligned),
Kazakhstan (2019, unsourced), Argentina (year not stated), Saudi Arabia (page not found).

### 5. Hubs (secondary=Y) -> is_hub_for / is_cargo_hub_for — 282 + 60 airports
- Value = airline ICAO codes joined by "; ".
- Two inputs: (a) Wikipedia airline infoboxes read 2026-12-13 for 63 carriers (mostly ones whose rows in airlines_sourced have
  no hubs): AAR, AEA, AEE, AFL, AFR, AIC, ANA, ANZ, ASL, AUA, BAW, BCS, BEL, BOX, CAL, CCA, CES, CHH, CLX, CPA, CSN, CSZ, CXA, DLH, EIN, ETD, ETH, EVA, FIN, GFA, GIA, HVN, IBE, ICE, ITY, JAL, KAC, KAL, KLM, KQA, KZR, LOT, MAS, MEA, MSR, OMA, PAL, QFA, QTR, RAM, RJA, ROT, SAA, SAS, SIA, SVA, SWR, TAM, TAP, THA, THY, UAE, VIR. "Hubs" and "Secondary hubs" only, focus cities
  and bases excluded; the list is in /home/claude/scratch/airports-gaps/airline_hubs_manual.tsv. (b) the `hubs` column
  of airlines_sourced.part-*.csv (148 airlines, all secondary), inverted; cargo airlines (business_model contains
  "cargo") go to is_cargo_hub_for.
- Incomplete: an airport lists only airlines whose hubs were read; LCC bases (Ryanair, easyJet, Wizz, Pegasus) are not
  hubs and were not added. Unmatched hub codes (YTZ, YIP, MVY, ... not in the base table) skipped.

### 6. Curfews (secondary=Y) -> curfew — 25 airports
- Wikipedia "Night_flying_restrictions" (page copy 2026-09-04): BUD, CGN, FRA, LHR/LGW/STN (no curfew; night quota
  23:30-06:00 stated), ZRH, ADL, OOL, Newcastle NSW (YWLM), SYD, Sunshine Coast (no curfew, approval needed), ZQN, WLG.
  Hours are local time.
- Each airport's own Wikipedia article (read 2026-12-13): EGLC, EDDM, EDDB, KSNA, KSAN, RJAA, RJFF; round 3: KHPN (voluntary only), KBUR (no mandatory curfew, scheduled 07-22),
  EDDN and EDDV (article explicitly says 24-hour operation, recorded as "none: ...").
- Articles that said no curfew (ORY, DUS, HAM, GVA, GMP, TSA, LGB, AMS, BRU, YYZ, ITM, SJC, DCA, STR, LIS, DUB, VIE, BRE, LIN, BRN, NCE, BHX) said nothing usable and were not recorded (silence is not evidence of no curfew).

## Blockers / gaps
- curl blocked: ec.europa.eu, www150.statcan.gc.ca (StatCan 23-10-0253 zip), faa.gov (as known). StatCan's table
  viewer page showed no airport rows via WebFetch, so Canada is secondary only.
- WebSearch budget for the turn was already used up when I started, so slot-coordinator pages (Austria, Belgium, Nordics,
  Portugal, Greece, Turkey, Canada, Mexico) could not be located; IATA's WASG Annex 12.7 list is an xlsx that WebFetch
  cannot read. No slot levels added.
- BITRE (Australia) data are xlsx only; Japan MLIT, Korea KAC, Brazil ANAC not reached.
- Eurostat movements (3b) are commercial flights only, not total movements; they were used only for empty cells.
