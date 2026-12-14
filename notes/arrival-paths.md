# Notes

## feat/arrival-paths (workstream 19: arrival paths and holding)

### What changed
- **Arrival corridor on the map.** When a flight with a known route is shown, faint dashed wedges (12 to 100 nm out) mark the
  compass sectors its destination's arrivals came from, labelled "Usual arrivals · from your recorded flights". Opacity follows each
  sector's share. Data: `site/arrivals.json` (13 KB, 207 airports), loaded lazily on first use. Published holding fixes are drawn
  as small rings only when a fix has numeric coordinates and a source URL in the research files. As of this build nine do:
  BLD for LAS (a lost-communications hold on the BLAID TWO STAR etc.; coordinates from OurAirports navaids matched to the FAA chart)
  and the SEA VORTAC for SEA, from the research file `arrivals.us.more.json`, and seven Vienna holds (BALAD, BARUG, MABOD, MASUR, NERDU, NIGSI, PESAT) from Austro Control's eAIP chart LO_AD_2_LOWW_11-1. EHAM's ARTIP/RIVER/SUGOL/NARSO have
  names only, so Amsterdam shows "Holding", never "Holding at ARTIP".
- **Holding detector** (`site/holding.js`, 4 KB, lazy-loaded when the selected plane is within 150 nm of its destination). A plane is
  holding when, within the last 12 min, it has turned a net >= 360 degrees one way; the ground track itself also turned >= 270
  degrees; it stayed within 4,000 ft and changed height at <= 600 ft/min; it was 5 to 80 nm from the destination, above 3,000 ft,
  at >= 140 kt; the loop fits in 12 nm; and after the full turn it came back near where it started (displacement <= 40% of the
  path). Each step's turn is split at the chord course between two fixes, so 75-second samples don't hide 180-degree turns.
  The label is "Holding", or "Holding at <FIX>" only when the loop is within ~5 nm (plus half its radius) of a sourced fix.
- **App** (`site/app.js`): the banner reads "Lands in … / Holding · 9,000 ft · 20 nm to go"; the focus view's kicker says
  "Holding"; a stats line says "Holding for N min · about M min added for the rest of the circle". The trail now also keeps
  altitude and ground speed (`[lon,lat,trk,t,alt,gs]`; older 4-field entries still work).
- **ETA change (shipped, the back-test supports it):** while holding, the estimate adds the rest of the circle the plane is flying now
  (`HOLD.extraMin`: lap time x (1 - fraction of the current 360 done); lap time measured from the track, 4.5 min if under 300
  degrees seen; between 0 and one lap). Applied to both the live estimate and the no-wind baseline used by the scorecard.
- **Setting:** "Arrival paths and holding" in the Logbook (also shown when the logbook is empty), `ft2.arrPaths`, default on,
  in KEEP and SETTING_OK. Off = no corridor, no detection, no ETA change.
- `site/sw.js`: CACHE `ft-v42`; `holding.js` and `arrivals.json` precached.
- Scripts: `scripts/make-arrivals.mjs` (regenerates `site/arrivals.json` from the research branch's
  `_derived/arrival_profiles.csv` and `_parts/arrivals.{us,eu}.json`; rerun when the other helper adds fix coordinates),
  `scripts/landed-tracks.mjs` (landed tracks exactly as `wip/model/make_dataset.mjs`; reproduces its 6,258 landings),
  `scripts/holding-backtest.mjs` (the numbers below).

### Back-test (owner's recorded ADS-B, 2026-12-10 to 12-12, `node scripts/holding-backtest.mjs`)
Method: the detector runs causally at every fix of all 6,258 landed tracks (fixes ~75 s apart), up to the first landing fix. At every
fix it calls "holding", the app's straight-in estimate (`etaBase` for a plane below cruise height) is compared with the recorded
landing time; each flight counts once (its fixes averaged).
- **Holds found: 86 flights** (372 fixes) of 6,258. By airport: LHR 62, SEN 3, LIN 3, BGY 2, LGW 2, DUB 2, and one each at FSD,
  DFW, PEG, VRN, YHU, BCN, VCE, VNO, MSN, KUN, SAN, EUG. Heathrow's morning stacks dominate (the recording covers European morning).
  First detection is a median 12.5 min before landing (IQR 8.8 to 17.5).
- **False-positive check:** I plotted all 86 detections (track 25 min before to 8 min after, detection window highlighted) and looked at
  each. 82 are clear racetrack holds or repeated loops. 4 are doubtful: two sparse, jumpy tracks (IRO795 FSD, ETH700 LHR) and two
  single small hooks a few minutes before landing (PXG103 MSN, FPO3KN KUN; possibly spacing orbits). Approach turns
  (downwind-base-final) were not flagged: a synthetic vectored approach and a recorded vectored EIN172 approach into LHR are unit tests.
  Earlier versions flagged slow training aircraft, wide approach curves and noisy headings; the speed, ground-track and loop-closure
  checks removed those (52 -> 41 flights). Reviewing misses then showed holds that step down in the stack, so "level" became a
  rate (<= 600 ft/min, span <= 4,000 ft) instead of a 1,500 ft band, and the distance limit went from 60 to 80 nm (41 -> 86 flights);
  every added detection was checked on the plots and was a clear hold, e.g. RYR445 at BGY 77 nm out.
- **Misses:** a looser scan (net ground-track turn >= 300 degrees in any 15 min, within 80 nm) finds 51 more flights; roughly half look
  like real holds the detector skips, mostly a last partial lap at LHR while descending out of the stack, or tracks with gaps; the rest are
  noise, slow aircraft or approach curves. The detector is tuned to say "Holding" only when sure.
- **ETA error while holding** (minutes, predicted minus actual; MAE / median abs / mean signed):

  | rule | MAE | median | mean | flights improved |
  |---|---|---|---|---|
  | none (current app) | 5.91 | 6.03 | -5.48 | - |
  | **rest of current circle (shipped)** | **3.43** | **2.68** | **-0.78** | 70 of 86 |
  | one full lap | 3.28 | 2.80 | +1.25 | 63 |
  | time already holding | 4.88 | 3.81 | +4.39 | 50 |
  | min(time holding, 10) | 3.85 | 3.15 | +3.18 | 54 |
  | fixed 4 min | 3.30 | 3.15 | -1.48 | 72 |

  The shipped rule was chosen before looking at these numbers (it was the rule written into `holding.js`); it cuts the error by 42%
  and beats "none" in 100% of 2,000 bootstrap resamples of flights. Caveat: the gain is all at LHR (62 flights, MAE 6.91 -> 3.31);
  at the other 24 airports it is slightly worse (3.32 -> 3.75), where short single orbits end sooner. Split by day, it helps both
  (12-10/11: 5.03 -> 3.45; 12-12: 6.61 -> 3.42). Detector thresholds were tuned on the same data, so expect somewhat fewer holds and a
  smaller gain on new data. The app also smooths the estimate (35% per 8 s fix), which the back-test leaves out.

### How to test
- Unit (no browser): `tests/holding.test.mjs` (synthetic hold at 75 s and 8 s sampling, fix naming only near a sourced fix,
  straight-in / vectored / descending / far / slow cases, three recorded tracks in `tests/holding-fixtures.json`, `extraMin`, and
  the data file's shape). Runs in CI with the rest.
- Browser: `tests/arrival-paths.test.mjs` mocks a KLM plane circling 20 nm east of EHAM at 9,000 ft, gives it 12 min of past track,
  and checks the corridor, "Holding" (and that no fix is named), the longer estimate, the setting, plus shots4 screenshots.
- Regenerate data: `node scripts/make-arrivals.mjs /path/to/research/wip/research`. Re-run the back-test:
  `node scripts/holding-backtest.mjs`.

### Secrets / settings the owner must set
None.

### Known limits
- Few holding fixes have sourced coordinates yet (9, at LAS, SEA and VIE), so "Holding at <FIX>" and the stack rings will rarely show until the
  research files gain more (then rerun `make-arrivals.mjs`; it reads every `_parts/arrivals.*.json`). The detector never names a
  fix without coordinates. Because the research helper was still writing `arrivals.*.more.json` when this was built, rerun it.
- Corridor sectors come from 2.5 days of recordings (US night, Europe morning, one runway direction per airport); 207 airports.
  Airports outside that list show no corridor.
- Detection needs ~4 to 12 min of track near the destination: a plane selected mid-hold is called "Holding" only after it has
  circled for a while in view. The hold label lapses if no fix arrives for 3 min.
- The setting sits in the Logbook view (next to "Show my routes on the map"), as there is no settings page.
- Screenshots (`arrival-paths-{phone,desktop}-{light,dark}.png`) are produced in CI, but this sandbox's proxy refused the artifact
  download host, so I could not look at them. Instead the screenshot setup asserts, in all four viewport/scheme combinations, that
  the corridor wedges are rendered on screen and that the hold line and banner are visible and not clipped. Please glance at them.
