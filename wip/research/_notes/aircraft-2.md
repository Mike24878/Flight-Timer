# aircraft-2 notes: regional, turboprop, older European and heavy military/cargo types

Output: `wip/research/aircraft_sourced.part2.csv`. It has 55 rows, one per ICAO designator, with the 36 columns in the order the brief asked for. Built 2026-12-13.

## Rows
- All requested types are present except AN124. The FAA JO 7360.1J order lists the An-124 under designator **A124**, so the row is A124. See the conflicts section.
- Rows: BCS1 BCS3 AT43 AT45 AT72 AT75 AT76 CRJ1 CRJ2 CRJ7 CRJ9 CRJX DH8A DH8B DH8C DH8D E135 E145 E170 E75L E75S E190 E195 E290 E295 SF34 SB20 D328 J328 B461 B462 B463 RJ85 RJ1H F100 F70 C130 IL76 AN12 A124.
- Extras: E45X E120 F50 B190 DHC6 D228 L410 AT46 SU95 C919 AJ27 A225 (historic, in_production N) C27J A748 E35L.
- The brief listed **E175**. Neither of my designator sources had it. The FAA list has an E275 entry for the E175-E2. The E175 is therefore given as two rows: E75L (enhanced long wingtip, 28.65 m span) and E75S (standard winglet, 26.00 m span). Both rows use the same E175 LR weights and performance, and the split comes from the Embraer E175 APM.

## Coverage (non-empty cells out of 55)
mtow 55, wingspan 52, length 54, range 54, ceiling 49, oew 50, wake 48, freighter 53, in_production 52, first_flight 45, payload 45, cruise_ktas 40, pax_max 39, TOFL 36, LFL 31, max_fuel_l 30, cruise_mach 25, mlw 19, mzfw 18, seats_1class 18, seats_2class 10, approach_speed 6, icao_ref_code 3, faa_aac 2, **faa_adg 0, typical_cruise_fl_band 0**.

Primary vs secondary:
- **Fully primary rows** (manufacturer, plus wake from EUROCONTROL or FAA): E75L/E75S (except first-flight and production), E170 (spec part), E190, E195, E290, E295, E135, E145, E45X, CRJ9 (APM part), AT43, AT45, AT46, AT72, AT75, AT76, DH8D (spec part).
- **Mostly secondary rows** (Wikipedia, plus one SKYbrary page for CRJ2): BCS1/3, CRJ1/2/7/X, DH8A/B/C, BAe 146/RJ, Fokker, Saab, Dornier, military and cargo types, and the extras. Each row's `secondary_cols` names every secondary column.

## Sources and terms
- **Embraer** spec sheets and APMs (embraer.com / embraercommercialaviation.com PDFs): primary. Read page by page for facts only, no redistribution. The APMs used are E175 Rev 22 (2024-11-29), E190 Rev 24 (2024-11-29), E-Jets E2 Rev 25 (2024-11-29), ERJ145 Rev N (2007) and ERJ135 Rev L (2008). The spec PDFs carry no date.
- **ATR** product pages and previous-generation spec PDFs (atr-aircraft.com): primary, facts only.
- **De Havilland Canada** Dash 8-400 spec sheet v11 and Cargo Solutions brochure (dehavilland.com, 2026-07): primary. The sheet itself says it is not for operational use.
- **Bombardier** CRJ900/705 APM, CSP C-020 Rev 11 (2015-12-17), on customer.aero.bombardier.com: primary.
- **EUROCONTROL** RECAT-EU-PWS Ed 2.0 (2023-03-14), App. A Table 3: gives ICAO WTC and RECAT-EU category. Primary. Terms not checked; only facts were used. I quoted the rows verbatim for 25 types.
- **FAA** Order JO 7360.1J (2024-04-29), Appendix A, WTC column: US government work, public domain. Only the A to E designators were readable, because the fetch tool cuts the text at 120,000 characters.
- **EASA** TCDS IM.A.071 ERJ-190: primary. Used only for the E190/E195 certified maximum passengers.
- **Wikipedia** (CC BY-SA 4.0), individual article pages: secondary. Values were copied as printed, and the extraction tool flagged several merged or misaligned table cells (noted per row in `variant_notes`).
- **SKYbrary** (skybrary.aero): secondary. Treated as an aggregator; the page states no licence. One page was used (CRJ2) and the E170 page added secondary values. The site then refused two more requests, so I stopped using it, as the rules require.

## Blockers (could not use)
- **FAA Aircraft Characteristics Database**: www.faa.gov is refused by the curl proxy, and WebFetch returns the xlsx as unreadable binary. As a result there are **no FAA ADG/AAC values** and almost no approach speeds or ICAO reference codes. This is the biggest gap. A lead with a different network setup could download the xlsx and join on designator.
- EASA TCDS PDFs (curl refused), the EUROCONTROL Aircraft Performance Database (robots.txt disallows it) and airbus.com (fetch failed).
- The WebSearch budget ran out partway through, and the shared WebFetch budget ran out once and was then rationed.
- ICAO Doc 8643 was not reachable. ICAO WTC is therefore blank where neither RECAT-EU Table 3 nor the readable part of FAA 7360.1J lists the type: E75L, E75S, IL76, SB20, L410, SU95 and E45X.

## Conflicts and choices
- **E190 fuel**: the spec sheet gives 16153 l (at 0.803 kg/l) and the APM gives 16029 l (13000 kg at 0.811 kg/l). I used the APM value. E195 uses the spec's 16153 l because no E195 APM was found.
- **E195-E2 MTOW**: the spec sheet says 62500 kg and the E2 APM table says 61500 kg. I used the spec value. MZFW 51850 kg comes from the APM, which is internally inconsistent.
- **E190-E2 length**: the APM text says 36.24 m and an APM figure says 36.33 m. I used the text value.
- **DH8D production**: the manufacturer still markets the type, but Wikipedia says production has been suspended since 2022. I set in_production to N and noted it in the row.
- **CRJ900**: the APM gives two builds. The row uses the later build (A/C 15036 onwards: 38329 kg MTOW, 24.85 m span).
- **C130**: the row uses the legacy C-130H spec. I could not confirm whether the C-130J uses this designator or its own, so the C-130J figures are only in variant_notes.
- **AN124**: the row is A124, following FAA 7360.1J.
- **Fokker 100 and 328JET ceilings**: the "11,000 m (35,000 ft)" figures are inconsistent as printed. I used the ft value.
- **C919 wingspan**: left blank. The table says 35.8 m in a merged cell, while the body text says 33.6 m.
- **SU95**: the Wikipedia table shows the same MTOW and OEW for the 95B and 95LR columns, which suggests merged cells.
- **Field lengths**: where a source gave only a take-off or landing *run* (E120, D228, L410, AJ27, A124, DHC6), the field-length columns are left blank and the run goes in the notes.
- **Approach speed**: ATR values are the "reference landing speed" from the ATR sheets. E170 and CRJ2 values are SKYbrary Vapp (IAS), not Vref at MLW.
- **max_fuel_l** is blank wherever the source gives fuel only in kg. ATR, DHC, Saab and others give kg only, and I did not convert with an assumed density.
- **Cross-check** against the repo's `wip/model/data/aircraft.csv` (cross-check only): the large differences are on the repo side. The repo's CRJ7 and CRJX rows copy CRJ900 values, its E75L uses a 26 m span, and its E170 MTOW is 34200 kg. Sourced values were kept.

## Known gaps
- faa_adg, faa_aac, icao_aerodrome_ref_code, approach_speed_kt and typical_cruise_fl_band are blank: no FAA ACD and no APD.
- MLW and MZFW are blank for most Wikipedia-sourced rows.
- ERJ135/145 have no primary range or field-length figures.
- Most heavy and military values are secondary only.
