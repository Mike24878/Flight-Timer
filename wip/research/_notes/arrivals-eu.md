# arrivals-eu (helper notes, 2026-12-13)

## Produced
`_parts/arrivals.eu.json` — 100 airports keyed by ICAO, schema as briefed plus `pax_2025`, `pax_rank_2025`, `pax_source`, `secondary_fields`, `status` (and `pax_note` / `notes` where needed).
- Ranking: COMPLETE (100 rows). Arrival data: almost empty.
  - EHAM (partial): 10 STAR names with entry-fix names, 4 holding fixes (ARTIP, RIVER, SUGOL, NARSO) with chart holding notes, 3 holding_stack systems. No coordinates, no corridors.
  - All other 99 airports: `stars`, `holding_fixes`, `corridors`, `systems` are empty and `as_of` is blank. `status` says why.
- Builder scripts: /home/claude/scratch/arrivals-eu-bin/rank.py (ranking), build.py (JSON).

## Ranking method (scope: EU, UK, EFTA, Turkey; 2025 passengers)
- Base list: Wikipedia "List of the busiest airports in Europe", 2025 table (secondary; it compiles airport operator / national authority figures). Removed airports outside scope: Russia (SVO, LED, VKO, DME, KZN, KGD, UFA), Albania (TIA), Serbia (BEG), Moldova (KIV).
- That list leaves out airports that are politically in scope but geographically outside Europe. Added from primary sources:
  - Turkey: DHMI 2025 year-end passenger table (https://dhmi.gov.tr/Lists/Istatislikler/Attachments/416/YOLCU.pdf, marked provisional). SAW 48,420,757; AYT 39,160,491; ESB 13,987,298; ADB 12,660,080; DLM 5,638,025; Cukurova (LTDB) 5,401,952; IST 84,457,421 (printed as "Istanbul Ataturk"; matches IST). Bodrum 4,412,884 and Trabzon 3,873,979 fell below the cut.
  - Canary Islands: Aena 2025 press release (GCLP 15,826,553; GCTS 13,969,678; GCRR 8,920,901; GCXO 7,174,977; GCFV 6,886,935).
  - Cyprus: Hermes Airports release on routesonline (LCLK 9.91 M; LCPH 3.84 M, below the cut). Secondary host.
  - Madeira (LPMA): only a lower bound (5,000,000 reached by late Nov 2025, portugal.gov.pt release). Full-year figure not collected.
- Conflicts: IST — DHMI 84,457,421 vs Wikipedia 84,437,710; DHMI used (primary). Hannover — Wikipedia shows no 2025 figure; its 2024 figure (5,223,745) is used, at the rank Wikipedia gives. Cut-off is about 5.0 M passengers, so ranks 95-100 are sensitive to these two.
- ICAO codes were assigned by me from airport names, not read from a source. Check them against airports_in_labels.csv before joining.

## Arrival-procedure sources tried, and what happened
- Network: curl to every AIP host I needed was refused by the session proxy (403): aurora.nats.co.uk, eaip.lvnl.nl, dhmi.gov.tr, davidmegginson.github.io (OurAirports navaids), en.wikipedia.org. Only WebFetch (a text summary) worked, so no chart PDFs or ENR 4.4 tables could be parsed locally.
- UK NATS eAIP (current AIRAC 12/2026, effective 2026-11-26; next 2026-12-24): link found on nats-uk.ead-it.com. WebFetch refused it twice (robots.txt unreachable). Terms: "© NATS Limited 2026", T&C at https://nats-uk.ead-it.com/cms-nats/opencms/en/agb/ (not read). No UK data collected (12 UK airports in the top 100).
- France SIA eAIP (AIRAC-2026-11-26 folder; AD 2.LFPG page header "valide à partir du 01 OCT 2026"): reachable, but the page is over the fetch tool's 120,000-character limit and AD 2.22 / 2.24 come after it. Site legal pages: https://www.sia.aviation-civile.gouv.fr/informationslegales (not read).
- Netherlands LVNL eAIP: current-edition paths (AIRAC AMDT 11/12-2026) returned errors. Read: the EHAM STAR chart from the AMDT 04-2026 (2026-04-16) package, chart dated 19 MAR 2026, "© LVNL AIRAC AMDT 03/2026"; and AD 2.18 from the 2025-04-03 edition ("Arrivals via holding SUGOL / ARTIP / RIVER"). The chart text came through without the fix-to-coordinate link, so no coordinates were recorded. Later AIRACs may supersede it. Terms: © LVNL (no reuse terms read). Only facts (names, levels, speeds) are stored.
- UK Military AIP (aidu.mod.uk): Open Government Licence v3.0. Not used for data (it covers military aerodromes).
- Germany DFS, Spain ENAIRE, Ireland, Switzerland, Austria, Nordic, Poland, Portugal, Turkey eAIPs and the ANSP point-merge pages: not reached. The shared session budgets ran out first (WebSearch: 200 per turn; WebFetch: 400 per hour, shared by all agents). The tool said to stop rather than retry.

## How the EHAM values were derived
- STAR entry fix = the STAR's basic indicator (ICAO naming: a STAR is named after the significant point where it starts). That gives the name only. Coordinates are null.
- Holding notes are copied as facts from the chart's general notes. They apply to the holdings on the chart; inbound course and turn direction were not legible.

## Gaps / next steps
1. All STAR, holding and corridor data for 99 airports, and EHAM coordinates. Fastest path: allow curl to the eAIP hosts (aurora.nats.co.uk, sia.aviation-civile.gouv.fr, eaip.lvnl.nl, aip.enaire.es, etc.) so AD 2.22/2.24 and ENR 4.4 can be parsed locally with pdfplumber/HTML. Then rerun with a fresh fetch budget.
2. Corridors need fix coordinates (bearing airport -> entry fix). None can be computed yet.
3. Full-year 2025 figure for LPMA; a 2025 figure for EDDV.
