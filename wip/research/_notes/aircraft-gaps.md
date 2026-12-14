# aircraft-gaps: cell patches for the aircraft table (wave 2)

## Output
- `_parts/patch.aircraft-gaps.csv`: cell patches (table=aircraft, key=icao_type), one row per cell, columns as in WAVE2.md. Per-column counts are at the end of this file (regenerate with `python3 -I /home/claude/scratch/aircraft-gaps-bin/summary.py <patch>`).
- Helper scripts are in /home/claude/scratch/aircraft-gaps-bin/. A saved copy of the Boeing ACAPS index is at /home/claude/scratch/aircraft-gaps/boeing_acaps_index.txt.

## Sources and terms
- **Boeing "Airplane Characteristics for Airport Planning" (ACAPS)**: primary, public manufacturer documents, read only. The index is https://www.boeing.com/commercial/airports/plan-manuals, and the current files are under `https://www.boeing.com/content/dam/boeing/v2/airports/acaps/` (earlier helpers used the older `boeingdotcom/.../acaps/` paths, which now fail).
  - Used: 787 Rev Q (2025-10), 777-200LR/300ER/F Rev G (2024-12), 777-200/200ER/300 Rev E (2024-12), 777X Rev G (2025-09), 767 Rev K (2024-12), 757 Rev H (2024-12), 747-400 Rev F (2024-12), 747-8 Rev E (2026-01), 737CL Rev E (2023-11), 737 MAX Rev K (2025-07), plus the 2013 737 ACAPS (D6-58325-6) for 737NG tail clearance.
  - Only section 2.1 (weights, seats, fuel) is machine-readable. Section 2.2 dimensions and the section 3 field-length charts are drawings, so spans, lengths and heights could not be read from them.
  - The 717, MD-80, MD-11 (and likely MD-90, DC-10, 707, 747-100/200/SP) ACAPS are scanned or font-garbled, so no values could be read.
- **Boeing product pages** (boeing.com/commercial/787, /777, /777x, /737max, /767): primary. They supply span, length, height, range and MTOW.
- **Airbus**: primary sources, read only.
  - Product pages: A350-900, A350-1000 and A380.
  - A320 Family Facts & Figures (Nov 2025) and A330 Facts & Figures (Jun 2023), which supply heights for the ADG derivation.
  - The mediaassets.airbus.com AC PDFs (incl. the A350 AC) fail in WebFetch.
- **Embraer APMs** (E175 Rev 22, E190 APM 1901, E-Jets E2 APM): primary, for spans and heights.
- **Bombardier CRJ900 APM** CSP C-020 Rev 11: primary.
- **ATR 72-500 sheet** and the reference landing speeds already in the table: primary.
- **EASA TE.GEN.00400-006** (RECAT-EU assignment list): primary regulator document, for ICAO WTC.
- **FAA AC 150/5300-13B Change 1 (with errata as of 2025-04-03)**: US Government work, public domain.
  - Table 1-1 (AAC by approach speed) and Table 1-2 (ADG by tail height and wingspan), plus para 1.5 item 8: "When the aircraft wingspan and tail height fall in different groups, the larger group applies."
  - All faa_adg and faa_aac patches are **derived**. The note on each states the inputs and their sources. Height inputs are maximum overall height or vertical-tail ground clearance at OEW (Boeing 737).
- **Wikipedia** (CC BY-SA 4.0, secondary, secondary=Y): first flight, production status, and spec-table values for types with no readable primary document. Pages used: Boeing 707, 717, 737 Classic, 737 Next Generation, 737 MAX, 747, 747-400, 747-8, 747SP, 747 LCF, 757, 767, 777, 787; McDonnell Douglas MD-80, MD-90, MD-11, DC-10; Boeing C-17, KC-135; Airbus A300, A310, A318, A319, A321, A320 family, A320neo family, A330, A330neo, A340, A350, A380, A400M, Beluga, BelugaXL; Embraer E-Jet family; Bombardier CRJ700 series; De Havilland Canada Dash 8; ATR 72, ATR 42; BAe 146; Fokker 100.
  - Many Wikipedia pages are longer than the 120k-character fetch cap or use merged table cells. I took only values stated explicitly. Where a cell is shared across variants, or a figure is a family value from the body text (e.g. cruise Mach, ceiling), the note says so.
- **Embraer ERJ 145/135 APMs and the DHC Dash 8-400 spec sheet**: primary.

## Choices
- **Weight variant.** Highest-MTOW variant, following the earlier helpers. Where the ACAPS gives several engine tables, the OEW and payload come from the first (GE) table, and the others are in the note.
- **B772.** MTOW 297550 kg is the 777-200ER figure from the Boeing 777 page (656000 lb). The ACAPS 777-200 table tops out at 632500 lb. MLW, MZFW and OEW come from that ACAPS column, so the weights mix two variants; this is noted on each cell.
- **B772 fuel.** The ACAPS GE and RR tables print 117347 L beside 45220 US gal. I used 171176 L, which is the P&W table value and equals 45220 gal.
- **B38M MTOW** 82644 kg (Rev K, 2025) replaces 82190 (Rev B, 2018).
- **B77W.** Primary Boeing values for MTOW, span, length and range replace the secondary SKYbrary values.
- **freighter_variant** uses the table's convention: "both" means passenger and freighter versions exist.
- **wingspan_m for 777X** is the extended (flight) span of 71.75 m. The folded on-ground span of 64.85 m is in the note. ADG is not derived for 777X, because it depends on which span applies.
- **wingspan_m for 737NG** is the span with winglets (35.79 m); 34.32 m without is in the note.
- **Field lengths from Wikipedia** ("takeoff" rows) mostly state no conditions, and the note says so. A320ceo-family values are at MTOW, SL, ISA.

## Gaps and blockers
- **icao_aerodrome_ref_code.** Nothing new. I found no openly readable copy of ICAO Annex 14 Table 1-1: the EASA CS-ADR-DSN page did not expose its PDF, and ICAO is paywalled. The derivation would also need a reference field length, which is rarely sourced.
- **faa_aac.** Derived only for the ATR rows, where the manufacturer gives the reference landing speed. No other approach speeds (Vref) were found. The FAA ACD is xlsx (binary in WebFetch), and the Boeing and Airbus approach data is in charts.
- **ICAO WTC.** E75L, E75S, E45X, IL76, SB20, L410 and SU95 are now filled from EASA. KC35 is not in the EASA list.
- **No dimension or height source** for A35K height (so no ADG), B742 span/length, B744 and B74S. A343/A346 span cells are blank in the Wikipedia table (probably merged with -200/-500, but not stated), so they were left empty.
- **777X ADG** not derived (folding wingtip; see Choices).
- **CRJ7 ADG** not derived: span 23.24 m is group II but no height source was found.
- **Conflicts noted on the cells:** B74S length (two values in the source, left blank); B739 length (Wikipedia vs ACAPS-derived); B772 fuel (ACAPS litre typo); B772 weights mix 200 and 200ER; E195 span (Wikipedia 28.73 m merged cell vs 28.72 m in the E190 APM).
- **Left blank on purpose:** exit limits printed as ranges or pairs (A340, 767-400ER "seating capacity"), ceilings printed as ranges (A318/A319), fuel given only in kg (ATR, CRJ), 3-class seat counts in 2-class columns (A350, A380, A340-500/600), and in_production for 777 classic variants and E190/E195 (no explicit statement found).
- **Removed own patches:** two Wikipedia 1-class seat values (A306, A310) that would have replaced primary Airbus AC values.
- **WebSearch** budget was exhausted in this session, so pages were reached through linking pages. WebFetch stayed under 80 per hour (sleeps between windows).

## Coverage (final)
```
total 851 rows; keys 101
secondary Counter({'Y': 574, 'N': 277})
faa_adg: 90
in_production: 63
first_flight_year: 62
range_published_km: 55
wingspan_m: 55
oew_kg: 53
length_m: 52
max_ceiling_ft: 43
mtow_kg: 42
takeoff_field_length_m: 42
cruise_mach: 41
max_payload_kg: 37
max_fuel_l: 36
typical_seats_2class: 33
pax_max_cert: 31
mlw_kg: 24
mzfw_kg: 23
typical_seats_1class: 16
cruise_ktas: 15
freighter_variant: 9
engines: 9
engine_type: 9
wake_category: 7
faa_aac: 4
```
Replacements of existing non-empty cells: 9 (B77W MTOW/span/length/range, B38M MTOW, BCS1/BCS3 fuel and range); each note says why.
