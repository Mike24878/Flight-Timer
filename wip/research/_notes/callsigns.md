# Notes: callsigns (helper "callsigns"), 2026-12-13

## Produced
- `callsign_formats.csv`: 160 rows (top 150 ICAO prefixes by distinct callsigns in the owner's sweeps + 10 supplementary observed carriers: BRU, ICE, AFL, EFD, SVR, LZB, TAR, NOS, VKG, TFL). `uses_alphanumeric`: never 71, mostly 61, sometimes 24, blank (no evidence, n<10 all numeric) 4. `recoverable`: N 61, partial 95, blank 4, Y 0.
- `callsign_formats.md`: explanation, standards, owner-data findings, matching rules.
- `_derived/callsign_stats.csv`: 985 prefixes, per-prefix counts (distinct callsigns, hexes, alphanumeric share, suffix shapes, numeric range, 4-digit leading digits, zero-padded count, adsbdb/routeset route hits split alpha vs numeric).
- Scripts: `/home/claude/scratch/callsigns-bin/stats.py` and `build_formats.py`. Run as `python3 -I stats.py <model/data> <stats.csv> <allcs.json>`, then `python3 -I build_formats.py <stats.csv> <airlines.csv> <allcs.json> <out.csv> 150 BRU,ICE,...`.

## Coverage
- Owner data: sweeps 2026-12-10T16:26Z to 2026-12-12T08:12Z, 18,699 distinct airline-style callsigns. adsbdb.jsonl.gz: 3,777 lookups, all 2026-12-10 16:26-16:43Z. routeset.jsonl.gz: 8,709 callsigns.
- Selection is "most seen in the owner's Europe/North America recordings". This is a proxy for "biggest". It includes non-EU/NA carriers flying in (THY, UAE, QTR, SIA, KAL...) and some non-airline operators that rank high (NDU, a university flight school per OpenFlights; RCH, unnamed). They are kept for transparency.

## Sources and terms
Primary:
- EUROCONTROL Call Sign Similarity Rules (archive node 13641) and CSST User Guide Ed. 8.0, 2021-04-28 (node 9248). Read via WebFetch, public download.
- EVAIR Safety Bulletins No 19 (node 9144) and No 20 (node 11713).
- FAA AC 120-26M (2018-09-10); FAA JO 7110.65 §2-4-20 (the fetched page shows 7110.65V text); FAA AIM Appendix 4 (Form 7233-4 Item 7, 7-character rule). US government works.
- SERA.14050 via UK CAA regulatory library.
- ICAO MID ASPIG/7 WP28 (2025) and ICAO APAC AP-ADO/TF/3 WP07 (2022). These are ICAO meeting papers presented by ACI/CANSO/IATA (+UAE/ICAO).

Secondary (marked in secondary_cols as `notes`):
- Flightradar24 blog (2018, updated 2022-11-03) and FR24 support article.
- FlightAware forum threads 2438 (2006), 18068 (2016), 89602 (2023).
- FlightGlobal 2003-10-21 (Lufthansa); SKYbrary.

Data:
- OpenFlights airlines.dat (ODbL 1.0), downloaded to /home/claude/scratch/callsigns/openflights/, used via the existing `airlines.csv` for iata/name. It is old and partly stale.

Not used:
- adsbdb live API. Its README restricts copying or publishing the flight-route data without David J Taylor's permission, so I did not re-query it to get callsign_iata pairs.
- Hosts blocked by this session's proxy for curl: eurocontrol.int, icao.int, caa.co.uk, ifalpa.org, en.wikipedia.org. EUROCONTROL and ICAO documents were read through WebFetch instead. The IFALPA position paper and CAA publication 12744 were not read.

## Conflicts and choices
- Allowed formats: the EUROCONTROL rules page lists `n..nnnn, nA, nnA, nnnA, nAA, nnAA`, while the CSST guide's rule 100 lists `n, nA, nnA, nnnA, nAA, nnAA`. Both are reported in the md. The CSST guide also gives the French domestic exception as both `nnnAA` and `AAnnnAA`; reported as inconsistent.
- EVAIR effect size: No 19 says "5-7 times fewer problems" and No 20 says "2-7 times fewer". The md quotes No 19 and gives the No 20 22 % figure.
- OpenFlights names are visibly wrong or stale for some codes (ROU, PDT, VJA, OCN, TAY, BOX, ASI, EAI...). They are kept as-is, labelled "OpenFlights name", with iata marked secondary. They are not corrected because no source for the correction was read.
- Thresholds (my definitions, not from a source): never = 0 letters and n ≥ 10; sometimes = 0 < share < 0.5; mostly = share ≥ 0.5; blank = n < 10 and no letters. recoverable: N for mostly; partial for never/sometimes. Y is never given, because no callsign-flight number pairs exist in owner data.

## Gaps
- No callsign↔IATA flight-number pairs. `routes.mjs` drops adsbdb's `callsign_iata`; keeping it in future recordings would allow testing identity, offset and suffix rules per airline.
- No evidence (either kind) for numeric offsets such as 1234↔234.
- Regional→mainline mapping (SKW/RPA/ENY etc.) is only supported by disjoint number blocks in owner data and a 2006 forum anecdote.
- Large airlines not seen in the window (Spirit, Hawaiian, Norwegian Air Shuttle, Czech...) are absent.
- Finding for the app: `site/app.js` `toCallsign` strips leading zeros, so it cannot build zero-padded callsigns (AFR002, IBE0124).
