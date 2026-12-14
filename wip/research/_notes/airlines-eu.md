# airlines-eu: notes

## What was produced
`airlines_sourced.part-eu.csv`: 143 rows (142 with an ICAO code and 1 without: Discover Airlines). These are airline and operator designators whose FAA-listed country is in Europe (EU, UK, EFTA, Turkey, Balkans, Ukraine, Russia, Caucasus, Belarus, Moldova).

**This file is INCOMPLETE.** The WebFetch budget ran out early in the run: "400 per hour, shared by every agent". The proxy told us not to retry. Direct curl to faa.gov and en.wikipedia.org is blocked by this session's network policy. Because of this, most rows have only the following columns filled:
icao, name, radio_callsign, country.

Coverage:
- icao, name, radio_callsign, country: 142 rows.
  - 79 rows come from the current FAA JO 7340.2P.
  - 63 rows come from the older FAA JO 7340.2E, Change 2 (2015-03). For these rows, `as_of` = 2015-03.
- fleet_size: 7 rows: DLH, EWG, BEL, Discover, DLA, EDW, GEC. All 7 come from the Lufthansa Group fleet pages, which are primary. Of these, fleet_by_type is filled for 5 rows.
- iata, hubs, focus_cities, parent_group, operates_for, business_model and long_haul: only Air Dolomiti (DLA). These values come from Wikipedia and are marked as secondary.
- alliance, bases and flight_number_ranges: empty everywhere. These were not sourced.

The `name` column is the legal company name exactly as the FAA lists it, in upper case. It is not the brand name.

## Cross-check against wip/model/data/airlines.csv (fleet_seen >= 5, European)
43 of 51 codes are covered. The 8 missing codes are:
- WMT, ITY, NOZ, NSZ, LHX: these are not in the parts of the FAA lists that could be read.
- TKJ: FAA 7340.2E lists TKJ as "Tarkim", not AJet. That row is old or the code was reassigned, so it was left out.
- HOP: not read.
- KII: not identified, and it may not be European.

Also note:
- AEZ is listed in airlines.csv as "Aerial Transit Company, US". FAA 7340.2P lists AEZ as AEROITALIA SRL, Italy. airlines.csv is probably wrong here.
- EAI is listed in airlines.csv as "Elite Air, Togo". FAA 7340.2P lists EAI as EMERALD AIRLINES (IRELAND).

## Sources and terms
- **FAA JO 7340.2P, Chapter 3 Section 3** (https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/chap3_section_3.html). This is US Government work, public domain. The page shows no effective date.
  - The fetch tool truncates the page at 120,000 characters, so only designators A through about HGR could be read.
- **FAA JO 7340.2E per-letter pages** (https://www.faa.gov/air_traffic/publications/atpubs/CNT/3-3-<letter>.htm). Effective 2014-07-24, with Change 2 dated 2015-03-05. Public domain. Used for I, K, L, M, N, O, P, R, S, T, U, V and W. These pages are OLD. Some company names are out of date, for example:
  - VKG = "Thomas Cook Airlines Scandinavia"
  - PLM = "Pullmantur Air"
  - TFL telephony = ARKEFLY
  - TVS = "Travel Servis"
  - TAY = "TNT Airways"
  - SBI = "Siberia Airlines"
  - SXS and IBB have a blank telephony field in the source.
  - Codes that were clearly reassigned to a different company were dropped (TKJ, TOM, MAY, MLT, MRH).
- **Lufthansa Group fleet pages** (lufthansagroup.com/en/company/fleet/...). Primary source; reading only.
  - Eurowings, "Lufthansa and Regional Partners incl. City Airlines", Discover and Lufthansa Cargo: as of 2026-10-31.
  - Air Dolomiti and Edelweiss: as of 2026-05-31.
  - Brussels: as of 2026-04-30.
  - On some pages the type names are images, so only totals could be read. On those pages the total is the sum of the listed blocks.
  - The DLH row is the combined table "Lufthansa and Regional Partners Fleet, incl. Lufthansa City Airlines" (287). It is not the Lufthansa AOC alone.
  - The EWG row is the Eurowings brand fleet (98). It may include aircraft from the Eurowings Europe AOCs (EWL, EWE).
- **Wikipedia, Air Dolomiti** (CC BY-SA 4.0). Secondary source.

## Conflicts
- **DLA fleet:** the Lufthansa Group page (2026-05-31) gives 28 aircraft, as 19 + 9 in unnamed blocks. Wikipedia (as of 2026-07) gives 29: E195 = 20, E190 = 9. I kept the primary 28 in fleet_size, and put the Wikipedia type split in fleet_by_type, marked secondary. Because of this, the type split adds up to 29, not 28.
- **HFY:** FAA 7340.2P gives the company as "SPRINGJET S.A." and the telephony as "SKY FLYER". This was read by the fetch tool's model and not checked.
- **Lufthansa Group Annual Report 2025** (fleet as of 2025-12-31) gives DLH 387, LX 116, OS 67, SN 47, EW 98 and LCAG 22. The LH figure includes the regional operators and Discover. These figures were not used for single-AOC rows.

## Gaps / next steps (once fetch budget is available)
- One Wikipedia or airline-page fetch per airline is needed to fill iata, hubs, focus cities, bases, alliance, fleet and parent group. This covers about 140 airlines.
- Primary fleet sources to use:
  - IAG annual report
  - AF-KLM Universal Registration Document
  - Ryanair, easyJet and Wizz Air annual reports
  - Lufthansa Group annual report
- Re-read the FAA 7340.2P Sections 1 and 2 for codes I–Z. These pages are also truncated at 120k characters.
- Missing operators not yet in the file:
  - Lufthansa City Airlines (LHX), ITA, AJet, Norwegian Air Sweden and Norwegian Air Sweden AOC (NSZ/NOZ), Wizz Air Malta and Wizz Air UK, Ryanair UK, Malta Air, Lauda Europe and Buzz, KM Malta.
  - Also Sunclass, Marabu, HOP, Sky Alps, Heston, Air Horizont, Marathon, Electra, Wamos (current name), Nordic Aviation Group, TUI Airways (current code), Pobeda, S7 (current name) and others.
