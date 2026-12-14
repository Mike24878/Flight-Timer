# In-flight study tools (branch feat/ideas)

This branch builds the top three ideas from `research/ideas.md` section 4. All three live in one lazy-loaded module,
`site/cabin.js` (`window.CABIN`), which app.js loads at idle, when the flight view opens, or when a session is restored.
The module starts no timer and makes no network request of its own. It runs from hooks the app already has:
- each fix of the boarded plane (`onFix` / `simTick`);
- the focus view's one-second render (`renderFocus`);
- the landed card and the Logbook.

Every feature sits behind an `ft2.*` setting. The settings are listed in `KEEP` (so backups carry them) and checked by
`SETTING_OK`. The "In-flight study" settings card is in the Logbook, under the Foqos card. Nothing ever opens over the
timer by itself. Offers are quiet cards in the focus view (`#xCab`). The review panel and the break screen open only when
the user taps.

No secrets or server settings are needed. Everything is stored locally. `sw.js`: CACHE is now `ft-v42`, and
`/cabin.js` is precached.

Tests: `tests/ideas-descent.test.mjs`, `tests/ideas-breaks.test.mjs` and `tests/ideas-debrief.test.mjs`, with helpers in
`tests/ideas-common.mjs`. They fly mocked real traffic and the app's simulated flights on Playwright's fake clock
(`page.clock`). Screenshots, phone/desktop × light/dark, are named `ideas-*`. The boarding pass with its plan line is
`ideas-debrief-pass.png`.

The thresholds in `CABIN.T` that are marked "guess" are design guesses, not sourced values. Tune them on real flights.

## 1. Top-of-descent recall round

**What changed**
- `study.js` gains `STUDY.pick(n, {deck, mix})` and `STUDY.grade(deckId, cardId, 1..4)`.
  - `pick` returns due cards, most overdue first. It covers only cards already in review; new cards are not offered.
  - `grade` runs the same SM-2 step and review log (`ft2.studylog`) as the Review mode.
- **Trigger.** In `cabin.js`, it fires once per session when all of these hold:
  - the plane has spent at least 5 min above 10,000 ft;
  - then it descends at least 2,000 ft over at least 2 min, measured from the top of that descent with no climb in between, and is still descending;
  - it is within 250 nm of the destination, or the ETA is 35 min or less.
- **Fallback:** ETA ≤ 25 min.
- **Never fires:** in the first 15 minutes of a session.
- **Simulated flights:** use the `sched.js` phase ('Descent').
- **What the user sees:**
  - A card: "Top of descent · N cards due · Later / Review now". "Later" turns it into a chip.
  - The review panel is a bottom sheet: Show answer, then Again/Hard/Good/Easy. Keys: Space, 1–4, Esc.
  - It ends with "4/5 · back to it" and closes by itself after 2.5 s. The timer keeps running throughout.
- **Where the result appears:** the landed card and the logbook row show "Descent review: 4/5" (`dq: [correct, graded]` on the log entry).
- **When nothing shows:** no cards are due, or there are no decks. Without decks, study.js is not loaded.
- The chime sounds only when the app's Alerts are on.

**Settings**

| Setting | Values | Default |
|---|---|---|
| `descentQuiz` | on / off | on |
| `descentQuizN` | 3 / 5 / 10 | 5 |
| `descentQuizDeck` | `'cur'` / `'all'` / list of deck ids ("Chosen") | `'cur'` |
| `descentQuizMix` | interleave decks; shown only when more than one deck can be used | off |

**How to test:** `node tests/run-all.mjs ideas-descent`. The tests cover:
- a mocked real plane: cruise, then descent;
- the card appears once and fires on the descent, not the fallback;
- Later, review, grades, studylog, logbook score;
- no due cards: nothing shows;
- setting off: nothing shows, and the settings card turns it back on;
- edge tracks via `CABIN._dqStep`: step climb, far step-down, hold at FL150, no altitude, a young session, the ETA fallback;
- deck choice and mixing.

**Known limits**
- Thresholds are guesses.
- The "offer up to N new cards" option was not built (marked optional in the spec).
- After a reload mid-round, the remaining cards are picked again from what is due then.
- A step-down of 2,000 ft or more inside 250 nm while still in cruise counts as the descent. That is usually right near the destination.

## 2. Seatbelt-sign breaks

**What changed**
- **Off by default.** When on, a quiet card offers the break: "Seatbelt sign off · Stretch for N min? · Skip / Start break".
- **Start break** opens a full-screen countdown with "Stand up, look out a real window, drink some water" and the landing time. The flight keeps flying; it ends with "Break over" and one chime (if Alerts are on).
  - "Back to study" or Esc ends it early.
- An offer left alone for 5 min lapses and counts as skipped.
- Taken and skipped breaks go on the log entry (`brk: [taken, skipped]`). The logbook row shows "N breaks".
- **Phase mode:**
  - the first break comes 10 min after top of climb (level at FL180 or above after climbing), if at least 40 min are left;
  - then one every 50 min of cruise, counted from the end of the last break;
  - none after the descent starts, within 20 min of the ETA, or on sessions under 60 min.
  - Boarding mid-cruise: the first comes 50 min after boarding.
- **Timer mode:** every 25 / 50 / 90 min, counted from the end of the last break (or from when a skipped break was due).
- **Auto length:** about 1 min per 10 min studied since the last break, rounded, kept between 2 and 10 min. This is a design choice, not a sourced formula.

**Settings**

| Setting | Values | Default |
|---|---|---|
| `breaks` | `'off'` / `'phase'` / `'fixed'` | `'off'` |
| `breakEvery` | 25 / 50 / 90 | 50 |
| `breakLen` | `'auto'` / 3 / 5 / 10 | `'auto'` |

**How to test:** `node tests/run-all.mjs ideas-breaks`. The tests fly simulated flights on a fake clock and cover:
- off: no offer on a 150-min flight;
- phase: first offer at about 46 min, the countdown, 50 min after the break, none in the descent, logged [1,1];
- timer: 25, lapse at 30, 50, then 25 after the break ends;
- lengths: 2, 4, 10, and fixed.

**Known limits**
- Top of climb for real planes needs the climb to be seen. A session boarded in cruise uses "50 min after boarding".
- Phase timing on real flights depends on ADS-B altitude coverage.

## 3. Boarding plan and landing debrief

**What changed**
- **Flight view, under "What are you working on?":** "If I want to check my phone, then I will…".
  - It has three one-tap presets or free text (80 characters), and is prefilled from the last plan (`intentLast`).
  - A collapsible pre-flight checklist sits below it: Focus/Foqos (links to the Foqos flow), notifications, water, materials. Its state is remembered in `preflight`.
- **Where the plan appears:**
  - stored on the session (`intent`);
  - shown on the focus ticket as "Flight plan · if I reach for my phone — I will …";
  - copied to the log entry;
  - drawn on the shared boarding pass (`pass.js`, `d.plan`) in the third row.
- **Landed card:**
  - "What did you learn?": one line, up to 280 characters, saved as you type;
  - Focus 1–5 buttons;
  - when `cabinCount` is on, "Times the app was hidden: N".
  - Saved through `logPatch`, which re-cleans the entry with `cleanLog`.
  - The logbook row shows "Focus n/5" and the line.
- **Hidden counter:** counts `visibilitychange` → hidden while a session runs and the plane hasn't landed. It skips the first 15 s, because Foqos opens another app at boarding.
- **Backups:** `cleanLog` (backup import) keeps:
  - `intent` (≤80);
  - `learned` (≤280; longer text is dropped);
  - `focus` (integer 1–5);
  - `hidden`;
  - `dq` and `brk` (counted pairs).

**Settings**

| Setting | Values | Default |
|---|---|---|
| `intent` | on / off (also hides the checklist) | on |
| `debrief` | on / off | on |
| `cabinCount` | on / off | **off** |
| `preflight`, `intentLast` | remembered state | — |

**How to test:** `node tests/run-all.mjs ideas-debrief`. The tests cover:
- presets, checklist, plan on the session, ticket, `PASS.share` input and the drawn pass;
- 3 hidden/visible pairs give a count of 3 when on, and no count when off;
- debrief fields in the log, storage and logbook;
- backup round trip and sanitizer limits;
- no debrief for a session ended early;
- debrief off.

**Known limits**
- Locking the screen also counts as hidden, so the label says "times the app was hidden", not "phone checks". This is not yet verified on an iPhone.
- The debrief is offered only on the landed card. A session ended early gets no prompt.
- There is no separate logbook detail view; the fields show in the logbook row.
