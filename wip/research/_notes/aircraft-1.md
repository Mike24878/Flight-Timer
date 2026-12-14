# aircraft-1: aircraft_sourced.part1.csv

## What I produced
- `wip/research/aircraft_sourced.part1.csv`: 66 rows, one per ICAO type designator. It covers the 60 requested Airbus, Boeing and MD types plus A3ST, A337 (BelugaXL), B742, B74S, BLCF, MD87 and DC10. The columns follow the brief, then `source_urls`, `secondary_cols` and `as_of`.
- Scripts are in /home/claude/scratch/aircraft-1-bin/. The raw extraction log is /home/claude/scratch/aircraft-1/facts.md.

## Coverage (non-empty cells out of 66 rows)
| Group | Columns filled |
|---|---|
| Wake category (ICAO; RECAT-EU) | 65. KC35 is not in the EASA list. |
| Engines | 57 (number), 56 (type) |
| Weights | MTOW 27, MLW 26, MZFW 26, OEW 4, max payload 5 |
| Fuel | 26 |
| Seating | max pax 11, 2-class 17, 1-class 15 |
| Range | 11 |
| Dimensions | span 11, length 14 |
| SKYbrary performance (A320, A332, A333, B77W only, secondary) | 4 |
| Ceiling | 4 |
| Empty everywhere | cruise FL band, FAA ADG, FAA AAC, in_production |
| Other | freighter_variant 2, first_flight_year 2 |

Rows with primary weights: the A318/A319/A320/A321 ceo and neo, A330-200/300/800/900, A340-200/300/500/600, A380, A300-600, A310, B736/B737/B738/B739, B37M/B38M/B39M, and A337. B77W has secondary weights only.

These rows have no weights and no dimensions. They have wake and engines only:
- A359, A35K, A30B, A400, A3ST
- B3XM, B712, B733/B734/B735
- All 747, 757, 767 and 787 variants
- B772/B773/B77L/B778/B779 (B77W has secondary data only)
- MD11, MD8x, MD90, DC10, B703, K35R, C17, KC35

## Sources and terms
1. **EASA TE.GEN.00400-006**, "Assignment of aircraft types to RECAT-EU WTC", Issue 2021-12, issued 2022-09-07. https://www.easa.europa.eu/en/downloads/117238/en. This is a public regulator document. I took both the ICAO legacy WTC and the RECAT-EU category from it.
2. **FAA JO 7340.2 "Aircraft Characteristics"** (2014) https://www.faa.gov/air_traffic/publications/media/aircraft_characteristics.pdf and **FAA Order JO 7360.1G** (2022-04-08) https://www.faa.gov/documentLibrary/media/Order/JO_7360.1G_Aircraft_Type_Designators_FINAL.pdf. These are US-government public-domain documents and give the engine number and type.
   - I mapped FAA "J" to turbofan for every type except B703. B703 is left blank because the 707-300 had both turbojet and turbofan versions.
   - A400 is "T", which I recorded as turboprop.
3. **Airbus "Aircraft Characteristics – Airport and Maintenance Planning" (AC) documents**, section 2-1-1, plus the Airbus Facts & Figures PDFs for the A320 family (Nov 2025) and the A330 (Jun 2023). These are public manufacturer documents that I read only, never redistributed. The exact URLs are in each row.
4. **Boeing 737 ACAPS** D6-58325-6 (Sep 2013) and **737 MAX ACAPS** D6-38A004 Rev B (Jun 2018, marked PRELIMINARY). These are public manufacturer documents.
5. **EASA TCDS A.004** (A330), Issue 56. Public regulator document. I took the max flight level (41450 ft) and the max passenger seating for the A332 (406) and A333 (440) from it.
6. **SKYbrary** aircraft pages (secondary). SKYbrary is a EUROCONTROL-supported wiki, and its pages show no licence notice.
   - I took values for A320, A332, A333 and B77W only: cruise TAS and Mach, ceiling, "take-off distance", approach Vapp and distance, aerodrome reference code, and for B77W also span, length, MTOW and range.
   - Further SKYbrary pages refused with client errors, so I stopped using the site, as the rules require.
   - Its definitions do not match the brief: the approach speed is Vapp, not Vref at MLW, and the basis of the take-off and landing distances is not stated. All of these cells are listed in `secondary_cols`.
7. **Not used**:
   - The EUROCONTROL Aircraft Performance Database: robots.txt disallows it.
   - The OpenAP-based repo `aircraft.csv`: I used it to cross-check only.

## Choices and conflicts
- **Weight variant.** I used the highest-MTOW variant. Where variants tied, I took the one with the highest MLW and MZFW. Each choice is written in `variant_notes`, and so are alternative weights such as the A321XLR versus the plain A321neo and A330-200F values.
- **A21N row.** This row uses the A321XLR (101 t, 39748 L, 8700 km). The plain neo values are in `variant_notes`.
- **Fuel.** Where the AC gives a CFM and an IAE figure, I used the CFM one; the other is in the notes. The A345 fuel figure (214066 L production, 222036 L option) was ambiguous across columns in the extraction, which is flagged in its row. The A337 fuel was published as 73000 kg at 0.785 kg/l, which I converted to 92994 L.
- **Seating.**
  - `pax_max_cert` holds Airbus "max seating" (Facts & Figures) or the TCDS exit limit for the A330s. For the B739 it holds the FAA exit limit of 215 stated in the ACAPS.
  - For the B38M, the 2-class figure of 178 is left blank because its footnote was unclear in the extraction.
  - The AC "standard seating" figures for the A340 and A380 are in `variant_notes` only, because the class layout was not clear.
- **Cross-check against OpenAP.**
  - All 20 overlapping MTOWs agree within 5%.
  - Larger gaps, where OpenAP differs from the AC documents and I kept the AC value:
    - B37M MLW: OpenAP 60000, AC 66043.
    - Fuel for the A319/A320 family: OpenAP about 29700–30190 L against AC 23740–24209 L.
    - A333 fuel: OpenAP 139000 L, AC 97530 L.
    - A339 span: OpenAP 60.3 m, AC 64.0 m.
  - SKYbrary MTOWs for A320/A332/A333 (73.5 t and 230 t) are out of date. I did not use them because primary values exist.
- **Spans.** The A318 and A320 AC drawings had unlabelled dimensions, so I took spans and lengths only from the labelled Facts & Figures tables. The A318 span and length are blank.

## Gaps and blockers
- **Network.** curl to faa.gov, aircraft.airbus.com and mediaassets.airbus.com was refused by the proxy (403), so no PDFs or spreadsheets could be saved locally. WebFetch reads only the first ~120k characters of a PDF, which cut off AC section 3: the take-off and landing field lengths, final approach speed and aerodrome reference code.
- **FAA Aircraft Characteristics Database.** It is an xlsx file, which WebFetch cannot read. That leaves FAA ADG, AAC and approach speed empty.
- **Boeing ACAPS for other types.** The boeing.com index page failed. Guessed filenames (787, 777, 747-8) returned errors. The A350 AC link from Airbus's index also failed.
- **Budget.** The web-search budget (200 per turn) and the shared WebFetch budget (400 per hour) ran out mid-task.
- **Next steps.**
  - Allow faa.gov and boeing.com for curl, then download the FAA ACDB xlsx (public domain) and the Boeing ACAPS PDFs. That would fill ADG, AAC, approach speed, span and length for all types, and the weights for every Boeing and MD type.
  - Get the A350 AC.
  - first_flight_year and in_production are mostly blank.
