# Audit: aircraft table (aircraft_sourced.csv)

Auditor: audit-aircraft (independent; did not build the table). Run 2026-12-14 00:32-01:40 UTC.

## Method
- Frame: the 3,702 filled cells in `_derived/provenance.aircraft.csv`.
- Sample: 15% rounded up = **556 cells**, stratified by column (proportional allocation, at least 1 per column, largest remainder), drawn with `random.Random(20261214)`. Saved first to `_audit/sample.aircraft.csv`. Script: /home/claude/scratch/audit-aircraft-bin/sample.py.
- Per the lead's instruction, sampled manufacturer/model/variant_notes cells and cells with no source_url were marked `unverifiable` without fetching.
- Every source host (boeing.com, faa.gov, airbus, embraer, wikipedia, etc.) is refused by the proxy for curl, so all checks used WebFetch, grouped by URL (one fetch checks every sampled cell citing it). 120 WebFetch calls in total, 60 per hour. Seven of those were follow-up re-asks: for a value the first summary did not show, I asked again before calling a cell wrong. One re-ask turned a would-be "wrong" (A321 MTOW 93,500 kg, WV011) into ok.
- Derived cells (wake from MTOW, ICAO aerodrome code, FAA ADG/AAC) were re-derived from the row's inputs using the rules in _notes/aircraft-3.md. For business-jet ADG the height input is not in the table, so only the wingspan group was re-checked. Height can only raise the group, so these cells are consistent but not fully re-derived.
- Tolerance: ±0.5% or the source's last digit. lb-to-kg and ft-to-m conversions were re-done (e.g. GLF5 MLW 75,300 lb = 34,156 kg).
- I stopped when the time box and the 60-per-hour fetch cap left no further fetch window. The remaining 74 sampled cells are `unchecked`, mostly single-cell Wikipedia pages.

## Results
| verdict | cells |
|---|---|
| ok | 377 |
| wrong | 3 |
| unverifiable | 102 (78 identity/free-text cells skipped; 24 with no source_url: range_payload_basis 8, engines 6, engine_type 5, freighter_variant 5) |
| unchecked | 74 |
| **total** | **556** |

**Error rate = wrong / (ok + wrong) = 3 / 380 = 0.79%, 95% Wilson interval 0.27%–2.30%.**

No numeric value was found to disagree with its cited source. All 3 wrong cells are citation errors: the value is very likely true, but the cited document does not state it.

### By column (n sampled | ok | wrong | unverifiable | unchecked | error rate [95% Wilson])

| column | n | ok | wrong | unverifiable | unchecked | error rate |
|---|---|---|---|---|---|---|
| approach_speed_kt | 2 | 2 | 0 | 0 | 0 | 0.0% [0.0%-65.8%] |
| cruise_ktas | 15 | 13 | 0 | 0 | 2 | 0.0% [0.0%-22.8%] |
| cruise_mach | 13 | 10 | 0 | 0 | 3 | 0.0% [0.0%-27.8%] |
| engine_type | 28 | 17 | 0 | 5 | 6 | 0.0% [0.0%-18.4%] |
| engines | 27 | 15 | 3 | 6 | 3 | 16.7% [5.8%-39.2%] |
| faa_aac | 2 | 1 | 0 | 0 | 1 | 0.0% [0.0%-79.3%] |
| faa_adg | 21 | 20 | 0 | 0 | 1 | 0.0% [0.0%-16.1%] |
| first_flight_year | 23 | 18 | 0 | 0 | 5 | 0.0% [0.0%-17.6%] |
| freighter_variant | 10 | 5 | 0 | 5 | 0 | 0.0% [0.0%-43.4%] |
| icao_aerodrome_ref_code | 6 | 6 | 0 | 0 | 0 | 0.0% [0.0%-39.0%] |
| in_production | 25 | 20 | 0 | 0 | 5 | 0.0% [0.0%-16.1%] |
| landing_field_length_m | 7 | 6 | 0 | 0 | 1 | 0.0% [0.0%-39.0%] |
| length_m | 26 | 24 | 0 | 0 | 2 | 0.0% [0.0%-13.8%] |
| manufacturer | 28 | 0 | 0 | 28 | 0 | - |
| max_ceiling_ft | 23 | 17 | 0 | 0 | 6 | 0.0% [0.0%-18.4%] |
| max_fuel_l | 17 | 14 | 0 | 0 | 3 | 0.0% [0.0%-21.5%] |
| max_payload_kg | 16 | 14 | 0 | 0 | 2 | 0.0% [0.0%-21.5%] |
| mlw_kg | 14 | 13 | 0 | 0 | 1 | 0.0% [0.0%-22.8%] |
| model | 28 | 0 | 0 | 28 | 0 | - |
| mtow_kg | 26 | 21 | 0 | 0 | 5 | 0.0% [0.0%-15.5%] |
| mzfw_kg | 12 | 9 | 0 | 0 | 3 | 0.0% [0.0%-29.9%] |
| oew_kg | 19 | 16 | 0 | 0 | 3 | 0.0% [0.0%-19.4%] |
| pax_max_cert | 19 | 12 | 0 | 0 | 7 | 0.0% [0.0%-24.3%] |
| range_payload_basis | 14 | 4 | 0 | 8 | 2 | 0.0% [0.0%-49.0%] |
| range_published_km | 26 | 23 | 0 | 0 | 3 | 0.0% [0.0%-14.3%] |
| takeoff_field_length_m | 18 | 15 | 0 | 0 | 3 | 0.0% [0.0%-20.4%] |
| typical_seats_1class | 8 | 7 | 0 | 0 | 1 | 0.0% [0.0%-35.4%] |
| typical_seats_2class | 9 | 7 | 0 | 0 | 2 | 0.0% [0.0%-35.4%] |
| variant_notes | 22 | 0 | 0 | 22 | 0 | - |
| wake_category | 26 | 26 | 0 | 0 | 0 | 0.0% [0.0%-12.9%] |
| wingspan_m | 26 | 22 | 0 | 0 | 4 | 0.0% [0.0%-14.9%] |

### Primary vs secondary (provenance `secondary` flag)
| secondary | n | ok | wrong | unverifiable | unchecked | error rate |
|---|---|---|---|---|---|---|
| N | 299 | 191 | 3 | 83 | 22 | 1.5% [0.5%-4.4%] |
| Y | 257 | 186 | 0 | 19 | 52 | 0.0% [0.0%-2.0%] |

By source kind (checked cells): manufacturer/regulator 3 wrong / 182 (1.6%, 0.6–4.7%); Wikipedia 0 / 168 (0–2.2%); SKYbrary 0 / 10; derived 0 / 20.

## Wrong cells
| key | column | value | correct | why |
|---|---|---|---|---|
| E170 | engines | 2 | blank (or re-cite FAA JO 7360) | The Embraer E170 spec sheet says only "E5 engines"; it gives no count. |
| E55P | engines | 2 | blank (or re-cite) | The Phenom 300E brochure names the PW535E1 but gives no count. |
| AT45 | engines | 2 | blank (or re-cite) | The ATR 42-500 sheet names the PW127E/M and gives "One engine" take-off power, but no count. |

## Patterns
1. **Engine count cited to a manufacturer sheet that names the engine model but not the number of engines.** All 3 errors are of this kind. Unsampled candidates with the same kind of citation (re-cite to FAA JO 7360.1J, which gives e.g. "2J"): E195, E145, E135, CRJ9, AT76, AT75, AT72, AT43, AT46, DH8D, E45X, E50P, E550, F2TH, FA6X, G280, GA5C, GA6C, P28A, PC12, TBM9. FA8X was checked, and its page does state "3".
2. **engine_type inferred from the engine model name.** Examples: AT75 PW127F/M, AT46 PW127XT, HDJT HF120, FA8X PW307D, MD11 PW4460/CF6. The source names the model but does not use the word turbofan or turboprop. I accepted these as ok; the lead may prefer to cite FAA JO 7360 instead.
3. **in_production = Y based only on a live manufacturer product page** (GA5C, HDJT, FA8X, C68A, C25C). None of these pages states production status. The CJ4 Gen2 page now talks about the Gen3, which is still seeking certification. These are accepted as ok but weak.
4. **Family or shared values applied to one variant.** Examples: B39M ceiling, B735 cruise, B738 cruise_mach (the source states Mach 0.785 for the -700), B753 ceiling, E75L/E75S cruise, AT76 ceiling (from the 72-200 column), B773 span. Each matches a shared table cell or the cell's note, so I marked them ok.
5. **Variant-choice inconsistency.**
   - F100 MTOW uses the Tay 620 column (43,090 kg), not the highest-MTOW Tay 650 column (45,810 kg) that the table's convention calls for. This is documented in variant_notes.
   - B744 uses the -400ER range alongside -400 dimensions.
   - CRJX range is the low end of a printed range.
   - These are not errors against the source, but they matter for a model that treats each row as one aircraft.
6. **SKYbrary B77W MTOW** is 351,530 kg; the cell holds 351,534 kg (775,000 lb from the co-cited ACAPS). This is within tolerance.
7. **Tool risk.** WebFetch summaries cut off at about 100k characters and can miss table rows (the A321 WV011 case). Any wrong verdict should be re-asked before it is applied; the three above were.

## Files
- Sample: _audit/sample.aircraft.csv
- Per-cell verdicts: _audit/audit.aircraft.csv
- Scripts: /home/claude/scratch/audit-aircraft-bin/ (sample.py, groups.py, build.py). Working verdicts: /home/claude/scratch/audit-aircraft/results.tsv
