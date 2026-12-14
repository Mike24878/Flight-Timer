# Notes

## feat/tests: committed test suite (workstream 17)

### How to run
- CI: every push runs `node tests/run-all.mjs` in GitHub Actions (`.github/workflows/tests.yml`, unchanged). Screenshots are uploaded as the `screenshots` artifact.
- Locally (needs a machine that can run Chromium): `npm i && npx playwright install chromium && npm test`. One file or test: `node tests/run-all.mjs wind`.
- Known bugs: `node tests/known-bugs/run.mjs` (not loaded by the main runner; each check prints STILL BROKEN until its bug is fixed, then FIXED, and can then move into `tests/`).
- `package.json` (root) only holds `npm test` and the devDependency `playwright@1.63.0`. No lockfile.

### What's covered
All network is mocked (`tests/flightmock.mjs`): a small US fleet that moves with the clock, served by `/api/traffic`, `/api/world` and `/api/routeset`, adsbdb routes, Open-Meteo, and failing airplanes.live / OpenSky. Every test ends with no page errors.
- `select.test.mjs`: the Nearby list shows the fleet; clicking UAL1234 selects it, matches ORD→SFO, shows "Lands in …" and a Board button; boarding starts the focus countdown (window title `h:mm:ss · ORD→SFO`), which ticks down.
- `wind.test.mjs`: `__ft.windEta` with mocked winds aloft at true airspeed 460 kt: calm 145.6 min; uniform 100 kt tailwind 121.4 min (same as the plain estimate, since the ground speed already holds the wind); the same jet stream only over the first ~18–36% of the remaining route 135.5 min (smaller effect, and later than straight extrapolation of the 560 kt ground speed).
- `logic.test.mjs`: every `routeNote` case (no route, landing guess with and without a mismatched listed route, return leg with flight number / callsign / nothing, leg through a stop, inferred from takeoff or from heading, 2 sources, plain); `fqNorm` with 8 good and 20 bad inputs.
- `planned.test.mjs`: `planNorm` forms; UA 916 matches UAL916; UA 5432 is found as SKW5432 after UAL5432 (and the flight then follows SKW5432); UA 916 never asks for SKW916; empty feed answers and a 30-minute silence far from the estimate keep the flight airborne, a ground report lands it.
- `backup.test.mjs`: Logbook → Back up downloads the file (log, saved, planned, settings; caches stay behind); Restore into a fresh profile unions the logbook (newest first), keeps settings already set, restores the rest; restoring again adds nothing; non-backups and broken JSON are refused; malformed entries in a crafted backup are dropped.
- `views.test.mjs`: Explore, Saved, Logbook and Study open on desktop and phone.

### Bugs found (not fixed; checks in tests/known-bugs/)
1. Restore never brings back the aircraft-type filter. The startup code calls `filtersChanged()`, which writes `ft2.fFam = []` on every start, and `mergeBackup` only fills settings that are missing. Repro: open the app with no data, Logbook → Restore a backup whose data has `"fFam":["b737","a320"]`: the toast says "Nothing new in that backup" and the filter stays empty. (`known-bugs/backup-ffam.test.mjs`)
2. A planned flight already seen airborne reads "Not in the air yet" after a reload while the feed has no fix for it. `planCheck` keeps the airborne state only in memory (`pst`); with no fix it returns `wait` although the stored entry has `up:1`. Repro: store a planned flight for today with `up:1`, mock `/api/traffic` to return no aircraft, open Saved: the row says "Not in the air yet". (`known-bugs/planned-reload.test.mjs`)

### Other observations (not bugs)
- `routeNote(null, p, guess)` (the "Probably …" text) is never called by the app: both callers pass only `(r, p)`; the flight card builds its own text for that case. With no flight number and no plane it would print a double space ("the listed  route").
- A planned flight whose route is unknown (no arrival estimate) is only marked landed by a ground report, never by a long silence.

### Settings / secrets
None. If Netlify or another host starts running `npm install` because of the new root `package.json`, it installs only the Playwright npm package (browsers are installed separately by `npx playwright install`); set `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` there if a build ever tries to download browsers.

### Known limits
- Browser tests run only in GitHub Actions (MapLibre and fonts load from unpkg in CI).
- The harness's `storage` option takes full keys (`ft2.view`), not bare names; `flightmock.mjs` exports `ft2()` for that.
