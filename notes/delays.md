# Branch notes

## feat/delays: destination airport conditions (FAA delays + METAR)

### What changed
- New endpoint `GET /api/conditions?icao=KJFK[&faa=ANC]` (`netlify/functions/conditions.mts`, routed by `cloudflare/worker.ts` through its edge cache). It returns compact JSON:
  `{icao, at, nas: {lid, updated, items:[...], arrDelay} | null, metar: {wdir, wspd, wgst, vis, visPlus, ceil, cat, temp, wx, raw, obs, name} | null, err: []}`.
  - `nas` items: ground stop (`gs`, with end time), ground delay program (`gdp`, average and maximum minutes), general arrival/departure delay (`arr`/`dep`, min/max/trend), and closures in force now (`closed`). Closures that only apply to transient general aviation, future or expired closures, and daily (nightly) closures outside their window are dropped.
  - `arrDelay`: the GDP average if there is a GDP, otherwise the arrival delay range.
  - `metar`: wind, visibility (statute miles), ceiling (lowest BKN/OVC/OVX layer or vertical visibility, ft), flight category (the feed's `fltCat`, or computed with the FAA thresholds when missing).
  - `nas` is null outside the US. US = ICAO `Kxxx`, or Alaska/Hawaii/Pacific/Puerto Rico/Virgin Islands prefixes with the FAA id passed as `faa` (the app sends the airport's IATA code).
- Parsers are plain JS in `netlify/lib/conditions.mjs` (shared by Netlify, the Worker and Node tests). No new dependencies.
- Caching: NAS document in memory 5 min (one document covers every US airport), METAR per airport 10 min (a "no recent report" answer is remembered too), stale data up to 30 min if an upstream fails, 60 s back-off after a failure, at most 30 METAR fetches a minute per instance. Replies carry `s-maxage=300` (60 when a part failed), which the Worker's existing `cached()` uses for its edge/memory cache.
- Front end: `site/cond.js` (new, lazy). `app.js` loads it only when a tracked flight is within 30 min or 150 nm of its destination, the destination has a known ICAO code, the setting is on and the page is visible. It then shows:
  - in the flight view, a card "Arriving at JFK" with the FAA alerts (closure, ground stop, "Arrivals delayed ~N min"), "No FAA delays reported" when the FAA lists nothing, the METAR line (wind, visibility, ceiling, weather) with a VFR/MVFR/IFR/LIFR badge, the sources and the METAR's age;
  - in a study session, one compact line under the boarding pass: the badge, the two most serious FAA alerts in short form ("Ground stop until 9:45 am EST · Arrivals ~1 h 4 min late") and the wind; with no alerts, wind, visibility and ceiling. It stays within two lines on a phone (71 px measured).
  It fetches at most once per airport every 5 minutes, never while the page is hidden, and adds no timers: the existing once-a-second render asks for the HTML, and the DOM is only touched when the HTML changes.
- Setting `ft2.cond` (boolean, default on), allow-listed in `KEEP` and `SETTING_OK`. "Turn off" on the card / "Hide" on the session line turns it off; the flight view then shows a one-line "Turn on" near the destination.
- `sw.js`: CACHE `ft-v42`, `cond.js` precached.

### Why on by default
It costs nothing until the last ~30 minutes of a flight that is on screen, then about 6 small requests per flight (one per 5 min) that the server answers from cache; it never interrupts (no toast, sound or notification) and sits below the timer. Ground stops and arrival delays explain why a plane is holding or why the landing slips, which the owner cares about. One tap turns it off, and the choice is kept.

### The landing time is not changed
This is display only. There are no historical pairs of (FAA delay / METAR at the time) and (actual landing time) to back-test an adjustment, so changing the ETA would be a guess. Also, GDPs and ground stops mostly delay flights still on the ground at their origin; an airborne flight has usually taken its delay already, though the programs do signal holding and congestion. The card says "Shown for information; the landing time doesn't use it."

### Sources and terms (read 2026-12-13)
- FAA NAS Status, `https://nasstatus.faa.gov/api/airport-status-information` (XML). The site (`https://nasstatus.faa.gov/`) is a JavaScript app; no API documentation, terms of use, rate limit or usage policy could be found on it, and the FAA "Web Policies & Notices" page (`https://www.faa.gov/web_policies`) states no reuse or automated-access restriction (it links a Disclaimer and a Linking Policy, which I could not read). FAA data is a US government work. Use here is light: at most one fetch per 5 minutes per server instance, whatever the number of users. Direct fetches from this container were blocked by the proxy; the structure was read through the fetch tool.
- aviationweather.gov Data API, `https://aviationweather.gov/data/api/` (page version v4.40). Its rules: "All requests are rate limited to 100 requests per minute", "Set a custom user agent to prevent automated filtering inadvertently blocking valid traffic", "Please keep requests limited in scope and frequency", "Consider product update frequency... most METARs update once per hour", "Exceeding request limits will result in access being blocked", undocumented query parameters are refused, and CORS is not permitted (so it has to go through our server). No other terms of use are given on the page (it carries the standard US Government system notice). The endpoint the page documents is `https://aviationweather.gov/api/site/metar?ids=KMCI&format=json`; only the documented `ids` and `format` parameters are used. Our use complies: custom User-Agent `flight-timer/2.0 (destination conditions; low volume, cached)`, 10-minute cache per airport, and a cap of 30 requests a minute per instance.

### How to test
- `node tests/run-all.mjs conditions`: parser and handler tests in Node (fetch mocked) with fixtures in `tests/fixtures/` (see its README: the NAS and KMCI samples are rebuilt from the live responses as read through the fetch tool; the "constructed" files are made up in the same format).
- `node tests/run-all.mjs delays`: browser tests with `/api/conditions` mocked: a session near the destination (line, Hide), a session far away (no load, no fetch), hidden page (no fetch), 5-minute throttle, flight-view card, Turn on, non-US METAR only; screenshots `delays-session-*` and `delays-flight-*`.
- Live check after deploy: open `/api/conditions?icao=KJFK` and `/api/conditions?icao=EGLL`.

### Secrets / settings the owner must set
None. No keys are needed. Nothing was deployed.

### Known limits
- The aviationweather.gov path changed in the past (`/api/data/...` before, `/api/site/...` now per the docs page); if it moves again the METAR part shows nothing and `err` says why (`metar AWC 404`).
- NAS covers US airports only; elsewhere only the METAR is shown. Airports without an ICAO code in the route or the airport table get nothing.
- NAS closure dates carry no year; the year is inferred from the feed's update time. Ground-stop end times are shown as the FAA writes them (local time zone abbreviation).
- Memory caches are per server instance; on `*.workers.dev` the Worker's edge cache does nothing (as for the other endpoints), so each isolate fetches on its own, still within the caps above.
- Screenshots: CI produced `delays-session-*` and `delays-flight-*` (phone/desktop, light/dark), but this container could not download the artifact (the artifact storage host is blocked by its proxy), so I did not see them. Instead a test measures the rendered line and card in all four modes and prints the numbers to the CI log: nothing overflows or leaves the viewport, and every text in them has a WCAG contrast of at least 4.5 (lowest 4.5, the grey Hide/Turn off link in dark mode, which uses the app's existing secondary ink). Please look at the screenshots before merging.
- The browser test mocks `/api/conditions`; the real upstream formats are covered only by the Node tests against the fixtures.
