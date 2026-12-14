# Audit: arrivals (arrivals.json)

Auditor: audit-small, 2026-12-14. Each leaf value is a cell (key = airport ICAO, column = JSON path). Excluded: free text and provenance leaves (basis, source(s), status, note(s), chart_note, chart_read, pax_note, secondary_fields, pax_source, enplanement_source). That leaves 5,440 filled cells. Sample `_audit/sample.arrivals.csv`: random.Random(20261214), 15% rounded up within each path group = 842 cells (66 path groups after collapsing array indices).

## Result
| | cells |
|---|---|
| sampled | 842 |
| checked | 822 |
| ok | 811 |
| wrong | 2 |
| unverifiable | 9 |
| unchecked | 20 |

Error rate = 2 / 813 = 0.25% (95% Wilson 0.07–0.89%).

## Method
- typical_altitudes (253 cells: p25/p50/p75 at 100/50/20 nm, n_flights, main_arrival_bearings): recomputed independently. I ported the landing detection in `wip/model/make_dataset.mjs` (destAt, track split, 20-min landing window) and the method in `_notes/arrivals-us.md` (closest fix to D up to landing, max 5 nm off, linear-interpolated percentiles, top-3 of 8 sectors at the 100 nm fix) into my own script (`/home/claude/scratch/audit-small-bin/prof.py`), run over sweeps*.jsonl.gz and site/airports.json. All 253 sampled cells match exactly. Across all 209 airports of `_derived/arrival_profiles.csv` (2,299 values), my recompute differs in only 6 values, all unsampled: EGCC 50 nm p25 15150 vs 14950 and p50 17600 vs 17500; EDDL 100 nm p25 31200 vs 31000, p50 33000 vs 32500, p75 34050 vs 34025, and bearings "E:0.53;SE:0.13;W:0.13" vs "E:0.50;SE:0.12;NW:0.12". This looks like tie-breaking in fix selection, not a transcription error, so these are listed as candidates only.
- Derived geometry (bearing/dist of corridor fixes, entry fixes and holding fixes; corridor bearing ranges; airport_ref): re-derived from OurAirports airports.csv / navaids.csv (re-downloaded from the cited raw.githubusercontent.com URLs) or from chart coordinates. Tolerance ±0.2 deg / ±0.2 nm or 0.5%. All match.
- FAA enplanements (faa_locid, enplanements_cy2025, enplanement_rank_cy2025, US names): the cited CY2025 PDF was read with WebFetch. All 45 sampled cells (faa_locid, enplanements_cy2025, enplanement_rank_cy2025, 15 each) match.
- European pax_2025 / names: Wikipedia list (WebFetch stored copy 2026-10-19), Aena release, DHMI YOLCU.pdf. All match. pax_rank_2025 is not Wikipedia's rank: it is a re-rank over the builder's merged 100-airport list (Wikipedia plus DHMI/Aena/Hermes additions, documented in `_notes/arrivals-eu.md`). Re-deriving that rank from the table's own pax values reproduces every rank. Wikipedia's own rank is lower by 1–4 places where Turkish and Canary airports are inserted.
- US STARs (name, chart, rnav, cycle, corridor star): the FAA d-TPP cycle 2612 search-results page was read for each of 20 airports (the second URL each STAR cites). Every sampled STAR name matches the listed PDF filename. rnav equals "(RNAV)" in the official title. Cycle 2612 is confirmed: the procedures run 0901Z 26 Nov to 0901Z 23 Dec 2026, while the edition link says Nov 26 to Dec 24.
- Transitions, entry fixes and corridor navaids: read on 25 cited STAR chart PDFs with WebFetch (OCR-quality text).
- LOWW (Austro Control AD 2 LOWW 11-1) and EHAM (LVNL STAR chart, AD 2.18 html): designators, DMS coordinates (converted), holding table (true/mag inbound, turn, 1 MIN, MHA), AMDT dates. All match. EUROCONTROL Point Merge catalogue (Ed. 1.0, July 2026): types, years, KOLIV/MOPAR. All match. System `name` values are builder labels; the catalogue uses e.g. "iGA Istanbul International" (same airport).

## Wrong cells
| key | column | value | correct | evidence |
|---|---|---|---|---|
| KLAS | stars/0/entry_fixes/3/fix | ENOCH | blank (drop) | BLAID TWO prints "ENOCH TRANSITION (EHK.BLAID2)". ENOCH is the transition's name; it starts at EHK, which is already entry_fixes/1. The basis wrongly calls ENOCH an RNAV waypoint. |
| KIAH | stars/13/entry_fixes/5/fix | LEONA | blank (drop) | RIICE ONE prints "LEONA TRANSITION (LOA.RIICE1)". The transition starts at LOA (Leona VORTAC), which the same STAR already lists as an entry fix. |

## Unverifiable (9)
- 5 `as_of` cells have no source cited. Their values equal the d-TPP 2612 start date or the catalogue month.
- KDFW CEDAR CREEK THREE entry fixes FZT, MLU, SQS and the transition "MONROE": the navaids are printed on the chart, but the extracted chart text labels only the HERRI transition, so the transition structure could not be confirmed.

## Unchecked (20)
These cells need one more FAA chart PDF each and were not read within the time box / WebFetch budget: 11 corridor fix names (e.g. KDEN GLD/OCS/DBL, KORD MCW, KSEA YKM, KMCO OCF, KLAS PGS, KIAH LFK/SAT, KSFO MVA, KFLL SRQ) and 9 transition/entry-fix names (e.g. KATL LEMKE/COOUP, KIAH SBI, KMCO OMN, KLAX AVENAL/JULIAN, KPHX BLYTHE, KLAS DAGGETT, KDEN TODDE).

## By column / primary vs secondary
- entry_fixes/#/fix: 2 wrong of 26 checked (7.7%, 95% Wilson 2.1–24.1%). Every other path group: 0 wrong.
- Secondary (Wikipedia-sourced pax_2025 / name / rank): 0 wrong of 46. Primary or derived from primary: 2 wrong of 514 checked. Owner-data derived: 0 wrong of 253.

## Pattern and candidates
The builder sometimes added a STAR transition's *name* (a spelled-out navaid name) as an extra RNAV-waypoint entry fix next to the navaid ident that the transition really starts at. A scan of all STARs for entry fixes with the "transition name ... RNAV waypoint" basis whose name equals another entry's navaid_name, or that are not 5 letters, finds these unsampled candidates: KDEN QUAIL ONE "LAMAR", KDFW CEDAR CREEK THREE "SIDON", KLAS ISHEE TWO "DRAKE", KMSP GOPHER ONE "FARGO" (plus the two sampled cells above). ENOCH-type cases, where the navaid was not in navaids.csv, are not caught by that scan. Recommend checking each such entry against its chart's "(IDENT.STARn)" code.
