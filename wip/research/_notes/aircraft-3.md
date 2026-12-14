# aircraft-3: business jets, business turboprops and GA types

## Output
- `aircraft_sourced.part3.csv`: 67 rows, one per ICAO designator, with the 36 requested columns.
- All 54 requested core types have a row. The extras are C25M, HDJT, FA6X, GA5C, GA6C, GALX, ASTR, C172, C182, SR20, DA42, DA62 and BE58.
- No row was added for G150, EA50, PC6T or GL6T, because the shared fetch budget ran out. I could not check whether GL6T is a real Doc 8643 designator.
- The build is reproducible. The ledger (every value with its URL) is in `/home/claude/scratch/aircraft-3/ledger.json`. The scripts are `/home/claude/scratch/aircraft-3-bin/led.py` and `build.py`.
- Unit conversions follow the brief: lb to kg ×0.45359237, US gal to L ×3.785411784, nm to km ×1.852, ft to m ×0.3048, rounded to whole units. Feet-and-inches dimensions are converted exactly. Where a source gave metric directly, it is used as given.

## Coverage (non-empty cells out of 67 rows)
| Column | Filled |
|---|---|
| mtow_kg | 53 |
| range_published_km | 59 |
| max_ceiling_ft | 59 |
| wingspan_m | 54 |
| length_m | 55 |
| engines | 60 |
| wake_category | 56 |
| faa_adg | 53 (derived) |
| takeoff_field_length_m | 41 |
| icao_aerodrome_ref_code | 35 (derived) |
| pax_max_cert | 46 |
| first_flight_year | 43 |
| cruise_ktas | 42 |
| max_fuel_l | 23 |
| mlw_kg | 22 |
| oew_kg | 21 |
| max_payload_kg | 20 |
| mzfw_kg | 16 |
| cruise_mach | 13 |
| landing_field_length_m | 13 |
| typical_seats_1class | 7 |
| freighter_variant | 3 |
| approach_speed_kt | 0 |
| faa_aac | 0 |
| typical_cruise_fl_band | 0 |
| typical_seats_2class | 0 |

Rows that are almost empty:
- ASTR, BE58 and GALX have only engines and engine type, or wake category.
- TBM7 has only engines, MTOW and first flight.
- BE30 has only MTOW, ceiling and first flight.

## Sources and terms
**Primary sources** (manufacturer pages and brochures, read one page at a time with no bulk download):
- Textron Aviation: cessna.txtav.com and beechcraft.txtav.com. Pages used: CJ4 Gen2, CJ3 Gen3, M2 Gen3, Ascend, Latitude, Longitude, Grand Caravan EX, Skyhawk, Skylane, King Air 260 and King Air 360.
  - The king-air-c90gtx URL now redirects to a King Air family page. I cited it only for the 260/360 range footnote and the engine count of two. The C90GTx itself is no longer listed.
- Gulfstream: gulfstream.com pages for the G300, G500 and G600.
  - The G280 URL redirects to the G300 page, so the G280 row uses G300 values.
  - The G650 URL redirects to the G800 page.
- Dassault: dassaultfalcon.com pages for the 8X, 6X and 2000LXS. The 7X and 900LX pages are not available.
- Embraer: embraer.com brochure PDFs for the Phenom 100EX, Phenom 300E (2025), Praetor 500 (June 2020) and Praetor 600 (June 2020).
- Pilatus: pilatus-aircraft.com pages for the PC-24 and PC-12 (PC-12 PRO). The technical-data tables render in JavaScript and were empty when fetched.
- Daher: tbm.aero page for the TBM 980.
- Honda Aircraft: hondajet.com page for the Elite II.
- Piper: piper.com page for the Archer LX.

**Regulator and ANSP sources:**
- EUROCONTROL "RECAT-EU-PWS" Edition 2.0 (14 March 2023), Appendix A Table 3: https://www.eurocontrol.int/archive_download/all/node/13669. It supplies the ICAO WTC and RECAT-EU category for 29 types. It is a public EUROCONTROL document; I found no stated reuse restriction. It does not assign GLF6, FA8X or C750.
- FAA "Aircraft Characteristics" (JO 7340.2 chapter 5): https://www.faa.gov/air_traffic/publications/media/aircraft_characteristics.pdf. It supplies the engine number and type for 24 designators. It is a US Government work in the public domain.
  - WebFetch returned only the first ~26 of 84 pages, through the "D" designators, so later designators have no FAA engine data.
  - FAA "J" (jet) is mapped to turbofan.

**Secondary source:** English Wikipedia, CC BY-SA 4.0, read one article at a time. Each row's `secondary_cols` lists the columns that come only from Wikipedia. `variant_notes` names the reference that the article's spec block cites, such as Jane's, Brassey's, a manufacturer page or an EASA TCDS. Wikipedia was used for:
- Bombardier: CL30, CL35, CL60, GLEX, GL5T, GL7T, LJ35, LJ45, LJ60, LJ75
- Gulfstream: GLF4, GLF5, GLF6
- Dassault: FA7X, FA50, F900
- Cessna/Citation: C510, C525, C25A, C550, C560, C650, C680, C750
- Beechcraft/Hawker: H25B, BE40, BE9L, BE30
- Piper: PA31, PA34, P46T
- Others: SR20, SR22, DA42, DA62, SW4, C406, TBM7
- Single fields in other rows: PC-24 and PC-12 weights and dimensions, and some first-flight years

**Sources that refused or were blocked:**
- bombardier.com showed Incapsula bot protection, so I stopped using it. All Bombardier rows are therefore secondary.
- skybrary.aero and executive.embraer.com returned client errors.
- www.faa.gov and en.wikipedia.org are not reachable by curl from this session (proxy policy). Because of this, the FAA Aircraft Characteristics Database xlsx could not be read: WebFetch returns it as binary. That database was the planned source for ADG, AAC, approach speed and tail height.
- The WebSearch budget (200 per turn, shared) ran out early.
- The shared WebFetch budget (400 per hour) ran out several times, so coverage stopped there.

## Derived columns (labelled "derived" in source_urls)
- **wake_category:** the EUROCONTROL value where listed. Otherwise the ICAO part is derived from MTOW (L if 7,000 kg or less, else M, per the ICAO Doc 4444 definition) and marked "(derived from MTOW)". RECAT-EU is never derived. Format: `ICAO:x RECAT-EU:y`.
- **icao_aerodrome_ref_code:** code number from takeoff_field_length_m (1 below 800 m, 2 from 800 to under 1,200 m, 3 from 1,200 to under 1,800 m, 4 at 1,800 m or more) and code letter from wingspan (A below 15 m, B below 24 m, C below 36 m), per Annex 14.
  - Caveat: for Part 23 types (TBM, Caravan, King Air 260, C172/C182, P46T, PC-12), the published takeoff figure is the distance over a 50 ft obstacle, not a balanced field length, so the code number is approximate.
- **faa_adg:** the higher of the wingspan group (I below 49 ft, II below 79 ft, III below 118 ft) and the height group (I below 20 ft, II below 30 ft, III below 45 ft). Overall height stands in for tail height.
- When the inputs are secondary, the derived column is also listed in secondary_cols.
- **faa_aac:** blank everywhere. No source gave Vref at MLW.

## Definition mismatches (values kept out of the MLW-based columns)
- Dassault 8X, 6X and 2000LXS quote landing distance and Vref at *typical* landing weight. Embraer and Honda quote landing distance at a 4- or 5-occupant landing weight. Daher quotes landing distance at MTOW. These figures are in variant_notes only, not in landing_field_length_m or approach_speed_kt.
- The landing_field_length_m values that remain come from Textron and Wikipedia. Textron does not state the landing weight.
- Takeoff figures are at MTOW, ISA and sea level where the source says so (Gulfstream, Dassault, Embraer, Ascend). Textron jet pages give a "takeoff field length" without conditions. Pilatus PC-24 and PC-12 conditions are not stated (noted in variant_notes).
- **oew_kg** holds only BOW/OEW. Basic *empty* weights were left out: King Air 260/360, Caravan, C172 and C182 BEW, the GIV empty weight, and the PC-24 empty weight.
- **pax_max_cert:** Textron pages give "max occupants", which includes crew. Those values were not put in pax_max_cert (C25C, C25B, C68A, C700, B350, BE20); the Textron occupant counts are not in the CSV. Gulfstream's "up to 19 seats" was used as pax max.
- **cruise_ktas** is the maximum or high-speed cruise where the source gives one. Wikipedia values are sometimes economy cruise, as noted in variant_notes.
- **cruise_mach** is the typical or long-range cruise Mach only. MMO was not used.

## Conflicts and choices
- **CJ4 (C25C) wingspan:** Textron gives 51 ft 9 in and Wikipedia gives 50 ft 10 in. I kept Textron (primary).
- **Falcon 8X takeoff:** Dassault gives 5,880 ft and Wikipedia gives 6,000 ft. I kept Dassault.
- **Citation II (C550):** Wikipedia's MTOW (15,100 vs 13,300 lb), range and cruise contradict each other within the article, so I left them blank.
- **Learjet 35A fuel:** the article gives both 1,110 and 931 US gal, so I left it blank.
- **King Air 300 MTOW:** 14,000 lb in the model list versus 6,400 kg in the text. I used 14,000 lb.
- **Ranges** given only as a band (Metro MTOW 14,500 to 16,000 lb; F406 MTOW 4,246 to 4,700 kg) were left blank.
- **Engine counts:** where the source did not state a count, it is left blank (C25M was later filled from Wikipedia; C68A, C700, GL7T and LJ75 remain blank). I did not fill counts from memory.

## Variant choice per designator
Each row's values describe one stated variant, named in variant_notes. In most cases that is the current model, for example the Ascend for C56X, the King Air 360 for B350, the G300 for G280 and the TBM 980 for TBM9.

Mappings I did not verify against Doc 8643:
- TBM 980 to TBM9
- the M500 variant used for P46T
- HA-420 to HDJT
- Archer LX to P28A
- G500/G600 to GA5C/GA6C
- G300 to G280
- the GL6T question

## Known gaps
- AAC, approach speed, typical cruise FL band and two-class seats are empty for all rows.
- MZFW is filled for only 16 rows.
- RECAT-EU is filled for only the 29 types in the EUROCONTROL table. I did not derive it, because I found no source for the category thresholds.
- Nearly all Bombardier, older Gulfstream and older Citation values are secondary (Wikipedia).
- The FAA Aircraft Characteristics Database xlsx is the best next source. Someone with access to faa.gov downloads should add ADG, AAC, approach speed and tail height from it.
