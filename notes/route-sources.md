# NOTES

## feat/route-sources — more callsign → route sources

### What changed
- **New source: observed routes** (`site/routes/obs/`, 203 files, 2.09 MB raw / 0.57 MB gzipped; biggest file SWA.json 169 KB).
  For each airline callsign, the legs that adsb.lol's receivers actually saw it take off and land over 14 days
  (2026-11-29 to 2026-12-12), with how many days each leg was seen. 63,190 callsigns, 75,265 legs, 201 airlines.
  Built by `scripts/build-observed-routes.mjs` from [ihateflying-opendata](https://github.com/psients/ihateflying-opendata)
  daily `flights-YYYY-MM-DD.jsonl.gz` files (each file checked against the SHA-256 in its `MANIFEST.json`).
  - A leg counts when both ends were seen (takeoff/landing itself, or seen below 4,000 ft within 15 km of the airport)
    and the track has no suspect jumps. A leg seen on fewer than a quarter of the days of the callsign's main leg
    (a diversion, a swapped aircraft) is dropped. Legs to airports not in `site/airports.json` are dropped (346).
  - App (`site/app.js`, "third route source: observed flights"): one static file per airline, fetched only when a
    plane of that airline needs a route (list row, flight view, "pick a flight"), kept for the session; `index.json`
    is fetched once so no request goes out for airlines without a file. A failed load counts as no legs and is retried
    after 5 minutes. Legs join the same candidate list as adsbdb and adsb.lol with `src:'observed'`, so `routeCands`
    merges them into `srcs` and the matcher/score are unchanged. No flight numbers are taken from it.
  - Why ihateflying and not adsb-geoparquet: both are ODbL derivatives of the same adsb.lol archive; ihateflying is
    small JSONL (~3 MB/day) with explicit takeoff/landing-seen flags, adsb-geoparquet is ~60 MB/day Parquet and no
    Parquet reader is available here (no new dependencies). Limit: ihateflying keeps scheduled passenger airlines
    only (no cargo, business jets, charters).
- **VRS standing data straight from GitHub** (`netlify/functions/routeset.mts`, also used by the Cloudflare worker):
  when the adsb.lol mirror (`vrs-standing-data.adsb.lol`) fails or is down, `/api/routeset` reads the same CC0 data from
  `raw.githubusercontent.com/vradarserver/standing-data` (route CSV per airline, airport CSV per 2-letter prefix,
  each file cached 6 h per instance; callsigns normalised the VRS way, e.g. AMX090 → AMX90). A 404 at the mirror is
  final (same data). This adds no coverage today (the mirror and GitHub matched on all 3,777 sample callsigns) but keeps
  the second source alive if adsb.lol's mirror goes away (its API repo was archived 2026-11-19). It keeps the
  `adsb.lol` source label, so the same data is never counted as two sources.
- "Confirmed by 2 sources" is now "Confirmed by N sources" (N = 2 or 3).
- Credits line (Explore panel, bottom): routes from adsbdb, VRS standing data and flights seen by adsb.lol, with the ODbL link.
- `scripts/route-coverage.mjs`: the coverage measurement below. `sw.js` CACHE bumped to ft-v42.

### Coverage, before vs after (measured 2026-12-13, offline, nothing sent to adsbdb or adsb.lol)
Sample: the 3,777 airline callsigns in the owner's sweeps (2026-12-10 16:26 to 2026-12-12 08:12 UTC) that have both a
recorded adsbdb lookup (`wip/model/data/adsbdb.jsonl.gz`) and a recorded adsb.lol lookup (`routeset.jsonl.gz`).
adsbdb and the adsb.lol mirror are blocked from this container, so "before" uses those recorded answers from the same
days. VRS was read from a clone of vradarserver/standing-data (commit d49b3e6, 2026-12-13). The observed table for the
test was built with `--end 2026-12-09` (2026-11-26 to 2026-12-09), so no day overlaps the sample. Truth for "right leg":
ihateflying legs of 2026-12-10/11 whose takeoff and landing were both seen.
Command: `node scripts/route-coverage.mjs --data wip/model/data --obs <table built with --end 2026-12-09> --vrs <clone> --truth flights-2026-12-10.jsonl.gz,flights-2026-12-11.jsonl.gz`

| measure (3,777 callsigns) | before (adsbdb + adsb.lol) | after (+ observed) |
|---|---|---|
| has at least one route | 3,151 = 83.4% | 3,153 = 83.5% |
| lists the leg actually flown (2,393 with a seen leg) | 2,030 = 84.8% | 2,350 = 98.2% |
| flown leg listed by 2+ sources | 399 = 16.7% | 2,019 = 84.4% |
| a listed leg passes near the plane's own cruise position (2,462 seen above FL200) | 1,768 = 71.8% | 1,935 = 78.6% |

Per source: adsbdb has a route for 83.0% but lists the flown leg for only 17.8% (mostly stale US routes; its legs pass
near the plane 32.4% of the time); adsb.lol/VRS 75.2% coverage, right leg 84.6% of those it has; observed 65.6%
coverage, right leg 99.1% of those it has (its legs pass near the plane 91.6% of the time). On all 18,704 recorded
airline callsigns: VRS 79.1%, VRS or observed 82.0%.
Reading: the new source barely raises "has a route" (the 624 still without one are mostly business jets, air ambulance
and flight schools: CXK, LXJ, VJA, EJM, OXF...), but it raises "has the right route" from 85% to 98%. Caveat: the
"right leg" truth comes from the same receiver network and airport inference as the observed table; the position-fit
row is an independent check on the owner's own data.

### How to test
- Unit (no browser): `node tests/route-sources-unit.test.mjs` (builder rules, committed table shape, VRS CSV parsing,
  mirror-then-GitHub fallback with mocked fetch).
- Browser: `node tests/run-all.mjs route-sources` (CI): a plane routed only by the observed table (adsbdb stale,
  adsb.lol empty), the list row using it, "Confirmed by 2 sources", "Confirmed by 3 sources", a failing or missing
  table, and screenshots `route-sources-flight-*` and `route-sources-credit-*`.
- Refresh the table (monthly, and after the late-March/late-October schedule changes):
  `NODE_USE_ENV_PROXY=1 node scripts/build-observed-routes.mjs` (downloads 14 × ~3 MB), then commit `site/routes/obs/`
  and bump `CACHE` in `site/sw.js`.

### Licences and duties
- ihateflying-opendata data: ODbL 1.0, derived from adsb.lol globe_history (© adsb.lol contributors, ODbL 1.0).
  Our table is a derivative database, so: (1) attribution: the credits line in the app and `site/routes/obs/LICENSE.md`
  name adsb.lol contributors and the ODbL, and `index.json` carries `licence`/`attribution`; (2) share-alike: the whole
  table is published under ODbL 1.0 at `/routes/obs/` on the live site and in the repo (LICENSE.md says so); (3) the
  method is public in `scripts/build-observed-routes.mjs`. The app's code is not affected (ODbL covers the database).
- VRS standing data: CC0 1.0 (no duties; credited anyway).
- adsbdb: unchanged use (live lookups only). Its recorded answers were only counted for the measurement, not stored anew.

### Secrets / settings for the owner
None. No keys, no paid plans, no new npm dependencies.

### Known limits
- The table goes stale: it is a 14-day snapshot. Rebuild it as above; nothing refreshes it automatically.
- Observed covers scheduled passenger airlines only, and only flights adsb.lol's receivers saw (thin over oceans,
  Africa, parts of Asia). Airports are inferred from low positions and are sometimes wrong.
- Matcher weights are unchanged: agreement of 2+ sources still gives one `TUNE.mu` bonus; a third source adds nothing
  more. Given adsbdb's staleness, the owner may want to tune this with the model work.
- The GitHub VRS fallback fetches whole per-airline CSVs (up to ~200 KB) on a cold instance, only while the mirror fails.
