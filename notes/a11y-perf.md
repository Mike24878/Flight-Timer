# Branch notes

## feat/a11y-perf: accessibility, load time and battery

### What changed

Accessibility (site/index.html, site/app.js)
- Contrast, both themes: small blue, green and orange text on grey fills and tints now uses `--blueT`, `--greenT` and
  `--orangeT` (the same hues, a little darker in light mode and a little lighter in dark mode), so it reaches 4.5:1.
  Buttons, dialog buttons, links, chips, banners and tags use them. The ticket's time-zone label uses `--ink2`
  instead of `--ink3`, which measured 1.8:1. The "due" badge is a darker orange (`#B35600`) behind white text. The badge on "More"
  and the filled "Unfollow" button use `--btn` (white on `#0A84FF` was 3.6:1 in dark mode).
- Countdown for screen readers: the big timer is no longer read every second. Its name changes once a minute
  ("1 hour 12 minutes until landing"). A separate polite live region (`#xSr`) speaks only at 30, 10, 5 and 1 minutes
  to go ("10 minutes to landing in Boston."). Thresholds that had already passed when a session starts or is restored stay
  quiet, and a later landing estimate does not repeat one. The landing itself is spoken by the existing landing toast.
- The feed pill ("1,234 live") was a `role=status` live region that announced on every update. It no longer does.
- Keyboard: the sheet handle steps through its sizes with Enter/Space on phones. Focus rings inside grouped controls
  and chips are drawn inside the control, so they are no longer clipped. The CSV import label behaves as a button.
- Desktop: the map buttons (theme, zoom, and so on) sit 8 px higher, so they no longer cover the bottom of the map credits (i) button
  (a 24 px target-size failure in Lighthouse).

Load time
- `quotes.js` loads when the session screen first needs it, not at start-up.
- The Spotify player iframe is built when its card scrolls near the view, not at start-up.
- MapLibre's CSS and the Google Fonts CSS no longer block the first paint. Both still load straight away.
- `preconnect` to unpkg.com and tiles.openfreemap.org.
- Service worker (`CACHE` ft-v42): it now precaches the MapLibre JS and CSS and `airports.json`. Before this, the first visit
  ran before the worker took control, so MapLibre was only cached on the second visit, and an offline start after
  one visit had no map. A test checks that every script and JSON file the app loads is precached, and that the
  MapLibre version in sw.js matches index.html.

Battery (site/app.js; behaviour is unchanged unless noted)
- Pollers that only serve a visible page (lanes, OpenSky, Spotify state, planner, "due" checks, search refresh) pause
  while the tab is hidden and catch up when it shows, instead of waking every 0.5–5 s to do nothing. During a session the
  lanes, OpenSky and search refreshes run less often (5 s, 30 s and 10 s), because a session already refreshes on-screen cells only every 10 minutes.
- While hidden, a session skips drawing: no flight page, timer digits, camera moves or night-shade updates. Landing
  detection, alerts, the badge, the title and the pop-out timer still run.
- Behaviour change: while hidden, a session polls its flight every 30 s instead of every 8 s, so a landing alert
  can arrive up to about 20 s later on a locked phone. Visible polling is unchanged.
- Repeated per-second writes now change the DOM only when the text or markup actually differs.

Measurement tooling
- `.github/workflows/lighthouse.yml` runs on pushes to this branch and on demand. It does not touch tests.yml and deploys nothing.
  - lighthouse: Lighthouse 13.8.0 with Playwright 1.63.0's Chromium (`CHROME_PATH`), mobile and desktop presets, accessibility,
    performance and best practices, 3 interleaved runs per copy. The live app's `site/` (from
    claude/nifty-keller-hq26xd) and this branch's `site/` are served from 127.0.0.1 with a stub `/api/*`. Median table and failing elements are printed in the log and the job summary.
    JSON and HTML reports go in the `lighthouse-reports` artifact.
  - axe: axe-core (bundled with Lighthouse) over 8 screens × phone/desktop × light/dark, plus home at Lighthouse's desktop size.
  - battery: a simulated 2-hour flight (`tests/a11y-perf.test.mjs` `measureFlight`) against both copies, one after the other on the same runner.
    The tab is visible for 60 minutes, hidden for 30, then visible until 5 minutes after landing. It counts timers fired, animation frames, map
    repaints (and why each was drawn), camera moves, network requests and Chrome's script, task, layout and style-recalculation metrics.
- `tests/a11y-perf.test.mjs` (runs in tests.yml): service worker precache check; session-screen and focus-ring
  screenshots (`a11y-session`, `a11y-focus-map`, `a11y-focus-chip`, phone/desktop × light/dark); a 40-minute
  simulated flight that checks there are no camera moves while hidden, that announcements come only at 30/10/5/1 minutes plus the landing,
  and that there are no page errors.

### Before / after

Lighthouse 13.8.0 medians of 3 (run 49181976916, GitHub runner, software GPU). External hosts are live (map tiles,
unpkg, fonts, flight feeds, Spotify), so performance numbers move by several points between runs. Compare
baseline and branch within one run.

| preset | metric | baseline | branch |
|---|---|---|---|
| mobile | performance | 34 | 36 |
| mobile | accessibility | 100 | 100 |
| mobile | best practices | 73 | 96 |
| mobile | FCP / LCP ms | 5071 | 5028 |
| mobile | total blocking time ms | 12554 | 6907 |
| mobile | speed index ms | 8160 | 6566 |
| mobile | CLS | 0.019 | 0.018 |
| mobile | transfer KB | 8157 | 7349 |
| mobile | requests | 177 | 142 |
| desktop | performance | 56 | 55 |
| desktop | accessibility | 92 | 100 |
| desktop | best practices | 73 | 73 |
| desktop | FCP / LCP ms | 1218 | 1297 |
| desktop | total blocking time ms | 5370 | 3616 |
| desktop | speed index ms | 3621 | 3250 |
| desktop | CLS | 0.03 | 0.028 |
| desktop | transfer KB | 8073 | 8046 |
| desktop | requests | 99 | 96 |

Request counts swing with the live flight feeds: in the run before this one, mobile was 173 → 63 and CLS 0.012 → 0.036.
Across five full runs: mobile performance +2 to +6, desktop -1 to +4, mobile speed index lower in every run (total blocking time lower in four of five), desktop accessibility 92 → 96, then 100
after the map-button fix, and mobile best practices 73 → 96 (no Spotify cookies at start-up).

axe-core 4.14.1, failing elements summed over 34 views (8 screens × phone/desktop × light/dark, plus home at 1350×940):

| rule | baseline | branch |
|---|---|---|
| color-contrast | 6 | 0 |
| target-size | 2 | 0 |

Battery, simulated 2-hour flight (run BATTERY_RUN, same runner type for both copies):

BATTERY_TABLE

### How to test
- `node tests/run-all.mjs a11y-perf` (needs Playwright 1.63.0 and Chromium; see tests/README.md).
- Actions → lighthouse → Run workflow on `feat/a11y-perf` (inputs: Lighthouse runs, flight minutes). The tables are
  in each job's log and summary.
- By hand: VoiceOver/TalkBack on a session. The timer reads as a timer, and you hear 30/10/5/1 minutes and the landing,
  and nothing else from the countdown.

### Secrets / settings
None.

### Known limits
- Lighthouse performance and request counts depend on live third-party hosts and a software-rendered GPU, so they are
  noisy. Accessibility and best-practices scores are stable.
- Battery numbers come from Playwright's fake clock. A hidden tab is simulated (headless Chromium is always visible), and
  animation frames keep running in it, which a real browser would stop. WebGL fences are reported signalled between fake frames
  (they only signal between tasks), or MapLibre's globe would redraw without end in the test. Real browsers also throttle hidden
  timers on their own, so real-world savings while hidden are smaller than the hidden-phase numbers. In particular the
  baseline's hidden-phase frames would not be drawn by a real browser. Its camera moves, timers, requests and DOM work
  while hidden are real.
- Counts (timers, frames, camera moves, requests, layouts) are deterministic enough to compare. Milliseconds depend on the
  runner, so the two copies run one after the other on the same machine.
- Most visible-time cost is MapLibre itself: the globe projection's error-correction loop redraws several frames after each
  change, and the selected plane's glow pulse (a 900 ms transition) runs every 4 s in a session. Neither was changed. A CSS-animated
  marker for the glow would cut repaints further, but that is a design change.
- Remaining Lighthouse best-practices failures come from outside the app: the browser-direct OpenSky request is
  refused by CORS (see Bugs), a live host answers 403 from the runner, and the Spotify embed sets third-party cookies on
  desktop.

### Bugs found outside this work (not fixed)
- OpenSky's API answers with `Access-Control-Allow-Origin: https://opensky-network.org`, so the browser-direct OpenSky
  fill (`pumpOpenSky`) is always refused. It logs a console error each time it runs and adds no planes.
- tests/run-all.mjs reports every timeout as "timeout 90s", whatever the test's own `timeout` is.
