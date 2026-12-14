# airlines-gaps (wave 2) — notes

Output: `_parts/patch.airlines-gaps.csv` (table=airlines, key=icao; columns table,key,column,value,source_url,secondary,as_of,note).
Status: finished 2026-12-13 22:10 UTC.

## Sources and terms
- Wikipedia (en.wikipedia.org) airline articles (infobox + fleet table) and alliance articles (Star Alliance, SkyTeam, Oneworld). CC BY-SA 4.0; text read via WebFetch (stored copies dated in fetch note). All marked secondary=Y. as_of = the "as of" date of the fleet table or alliance table.
- oneworld.com/members (alliance membership; primary, secondary=N, as_of 2026-12). Site terms: public info page, no login.
- FAA JO 7340.2P (current) HTML pages: unreadable beyond the first 120,000 characters with WebFetch (offset not honoured), so new-row names/callsigns beyond ~"H" in each section could not be checked against FAA; those come from the Wikipedia infobox (secondary=Y). curl to faa.gov, wikipedia, wikidata, alliance sites, iata.org: agent proxy 403 (policy) — not retried.
- staralliance.com member page listed no names in fetched text; skyteam.com fetch failed (client error) → Wikipedia alliance pages used (secondary).
- WebSearch: turn limit reached early; not used further.

## Choices
- business_model vocabulary: full-service, low-cost, ultra-low-cost, regional, cargo, charter, ACMI plus two added values: `leisure` (tour-operator / leisure scheduled+charter airlines: TUI, TFL, CFG, NOS, EDW…) and `hybrid` (EIN). Lead may want to map them.
- alliance values: member name; "X (affiliate)" for affiliates/member subsidiaries; "oneworld (suspended)" for S7; "SkyTeam (suspended)" for Aeroflot; "none" where the airline page/alliance page shows no membership; PAL "none (oneworld future member)".
- hubs/bases/focus_cities: "; "-separated IATA codes; city/airport names from the source were mapped to IATA codes by me (helper mapping, noted). Ambiguous cases dropped (e.g. Pegasus "Adana" omitted).
- easyJet (EZY) bases: group list minus EJU and EZS bases (UK-only), noted.
- fleet_by_type: ICAO Doc 8643 designators; written only when the type counts add up to fleet_size. Where a Wikipedia table repeats a count across seating-configuration sub-rows (ITY, RAM, GIA, AXM, AAR, NOZ, JJA, LZB, SEJ, AKJ, SNJ), the row was counted once and the assumption is written in the note; only used when the result equals the stated total. Mappings: ATR 42-600→AT46, ATR 72-600→AT76, Dash 8-100→DH8A, Q400→DH8D, A321LR/XLR→A21N, 737-8-200→B38M, 777F→B77L, C909/ARJ21→AJ27, 737 freighter conversions kept under passenger type designator.
- Group vs AOC: Ryanair and easyJet fleet_size are group figures (noted); CCA excludes 3 business jets (noted).
- radio_callsign: FAA values kept where Wikipedia differs only in spacing/wording (WZZ WIZZAIR vs WIZZ AIR, LOT POLLOT vs LOT, ANE, KAL KOREANAIR vs KOREAN AIR, CAL CHINA DYNASTY vs DYNASTY) — conflicts listed here, no patch.

## 2015-edition rows changed (note on each patch)
- TAY TNT Airways → ASL Airlines Belgium; TVS Travel Servis → Smartwings, a.s.; VKG Thomas Cook Airlines Scandinavia → Sunclass Airlines A/S; TFL ArkeFly name/callsign → TUI Airlines Netherlands / ORANGE; SBI Siberia Airlines → "JSC Siberia Airlines (S7 Airlines)"; SNJ Skynet Asia Airways → Solaseed Air Inc.; SXS callsign blank → SUNEXPRESS; TKJ (2015 FAA: Tarkim) → AJet (new holder of designator).
- Not changed: PLM Pullmantur Air — Wikipedia page now redirects to Wamos Air, but ICAO not confirmed on page; left for lead.

## Gaps
- Codes in owner data not identified with a source (no row added): KII, CXK, NJE, VJT, VJA, ASI, NYX, RUK, HYS, PUL, PXG, WUP.
- Defunct rows flagged in notes (no status column): CLH Lufthansa CityLine ceased 2026-04-18; CSA Czech Airlines ceased own operations 2024-10-26. NAX (Norwegian Air Shuttle AS, 2015 FAA row) not patched: current Norwegian flying is under NOZ (new row) and NSZ.
- Fleet left blank because the Wikipedia table is internally inconsistent: KZR, AHY, CDC, APK; fleet_size only (no by_type): TWB, CTV, IRM (BAe 146 variant unknown).
- Not reached (budget): UTA (page had no infobox/fleet data), LNK (page not found), and smaller rows in part-eu/part-row (e.g. ABD, FWI, ENT, BRU, AUI, OAW, PGA, PUE, KNA, QDA, CGH, TBA, BAV, TVJ, ANG, AMU, SEY, THT, REU, MSC, MAC, AYN, VSV) plus missing new rows such as Nok Air, RwandAir, Zipair, Wings Air.
- Air Astana (KZR): Wikipedia fleet table inconsistent (rows 44, total 36, infobox 64) → no fleet.
- Most fleet values secondary (Wikipedia); primary airline fleet pages/annual reports not reachable by curl and only a few reachable by WebFetch within budget.

## Coverage
1,320 patch rows for 187 airlines (25 new rows). By column: iata 180, fleet_size 172, parent_group 161, business_model 152, long_haul 143, hubs 139, fleet_by_type 126, alliance 76, bases 46, name 31, focus_cities 29, radio_callsign 27, country 25, operates_for 13. Sources: en.wikipedia.org 1,306 rows (secondary=Y), oneworld.com/members 14 rows (primary). Validator: no duplicate key/column pairs, no fleet_by_type/fleet_size mismatches, every new key has name and country.
