# Flight Timer: feature ideas and study-science research

Written 2026-12-13 by the `ideas` research helper. Every claim about another app or a study has a link. Store-page facts come from Apple App Store listings read on or near the date in brackets; listings change, so recheck prices before quoting them. "Exists" means I found it in the live app code (`/home/claude/flight-timer/site`, branch `claude/nifty-keller-hq26xd`); "partial" means part of it exists.

**Bottom line**
- Many App Store study timers use a flight theme, but each listing I read describes a *simulated* flight: you pick two airports and a timer runs. No listing I read says it follows a real aircraft. Following a real plane over ADS-B is still this app's main difference (section 1).
- The strongest study evidence is for **retrieval practice** and **spaced practice** (Dunlosky et al. 2013 rate both "high utility"). The app already has an SM-2 flashcard engine, so the best new features tie review to real flight events.
- The evidence for **fixed Pomodoro breaks** is weak and mixed. One field study found mood and efficiency benefits. A 2025 randomized study found no technique clearly better. The app should offer breaks, not force them.
- The "phone on the desk drains your brain" finding (Ward et al. 2017) **did not hold up**. One direct replication failed, and a 2024 four-level meta-analysis found no effect (d = −0.02). Notifications themselves do cost attention, though (Stothart et al. 2015). So the app should aim at fewer interruptions, not at hiding the phone.
- **Top 3 to build** (no paid data, fit a study app; full specs in section 4):
  1. **Top-of-descent recall round**: a short flashcard quiz when the real plane starts down.
  2. **Seatbelt-sign breaks**: optional micro-breaks timed to the real flight's phases. Off by default.
  3. **Boarding intention and landing debrief**: an if-then plan at boarding, a one-line recall and focus rating at landing, and a count of times you left the app. All saved in the logbook.

---

## 1. Comparable apps

### 1a. Flight-themed focus timers (all simulated flights)

| App (developer) | Relevant features from the listing | Real aircraft? | Price (listing) | Source |
|---|---|---|---|---|
| Focus Study Timer – FlightMode (Lohan Serre) | Pick a destination airport; longer focus covers more distance; engine/cabin sounds; live route map; app blocking; distance, flights, destinations and personal-best stats; landing animation with a session summary | No (timer on a chosen route) | Free + IAP, $4.99–$9.99/mo, lifetime $24.99–$49.99 | [App Store](https://apps.apple.com/app/focus-study-timer-flightmode/id6754469745) [2026-11-02] |
| FocusFlight – Deepfocus Timer (Cement Planet LTD) | Boarding pass with task and duration; Screen Time app blocking; 3D map "window view"; random-route mode that reveals where you landed; FlightLog; membership cards and flight miles; white noise; "seat" types for study/work/reading | No | $3.99/mo, $18.99/yr | [App Store](https://apps.apple.com/us/app/focusflight-deepfocus-timer/id6648771147) [2026-11-30] |
| Fly Focus (lucas walsh) | Real airports as endpoints; cockpit view with clouds; category app blocking; boarding pass with seat and distance; charts by day/week/month/year; window view whose sky colour shifts sunrise to sunset; daily reminders | No | €2.99/mo, €19.99/yr | [App Store](https://apps.apple.com/mt/app/fly-focus/id6752654498) [2026-11-02] |
| Flight Focus (Ryan Creary) | 25 min = one flight, 5-min breaks; 3D globe; Live Activity on the lock screen; streak and insights widgets; break notification when each flight lands; Passport of cities; daily goal; no account, no analytics; cabin-window videos during breaks (Pro) | No | $0.99/mo, $9.99/yr | [App Store](https://apps.apple.com/lb/app/flight-focus/id6766221228) [2026-10-12] |
| Study Airlines: Flight Timer (Yaser Abu Shaqra) | Study subject on a boarding pass; camera follows the plane with altitude, ground speed and ETA; 17 recorded cabin announcements by phase (boarding, take-off, seatbelt, service, turbulence, descent, landing); engine sound louder in climb and quieter in cruise; Live Activity; landing notification; anonymous departures board of other users; "book a return leg" doubles study time; works offline | No (listing describes a great-circle route between airports you pick) | Free | [App Store](https://apps.apple.com/app/id6796688525) [2026-11-20] |
| AeroFocus: Study Flight Timer (Yoon Jin Shin) | Co-Flight: friends board the same flight number and study apart; Pomodoro-style breaks with an "in-flight meal"; open-ended count-up "lounge"; Screen Time blocking; passport stamps, mileage tiers, achievements; weekly friends leaderboard; seat-back screen showing route and time left (Premium) | No | $2.99/mo, $14.99/yr | [App Store](https://apps.apple.com/app/id6780727866) [2026-10-30] |
| Plane focus: Flight Timer (HAPPYPIXEL) | "Focus sessions based on real flights"; app blocking; boarding-pass ritual; window with clouds | Unclear: says "real-world route" but does not mention live tracking | Free (no IAP listed) | [App Store](https://apps.apple.com/ae/app/plane-focus-flight-timer/id6757431152) [2026-12-12] |

**What fits this app:** phase-based cabin cues and announcements (Study Airlines), break prompts tied to landing (Flight Focus), a return leg or connection to extend study (Study Airlines; this app already has "Take a connecting flight"), studying with a friend on the same flight (AeroFocus), a seat or session type (FocusFlight), and a passport map (Flight Focus, Flighty). The app already has a boarding pass, a logbook with miles, app blocking through Foqos links, and cabin noise.

### 1b. Flight trackers

| App | Features that fit a study timer following a real flight | Source |
|---|---|---|
| Flighty | Delay predictions and an arrival forecast (Pro); "25-hour where's my plane" inbound tracking (Pro); Live Activities (Pro); gate predictions; Flighty Passport (personal flight map) and all-time stats; tail-number details; private sharing with friends. Pro is $59.99/yr | [App Store](https://apps.apple.com/app/id1358823008) [2026-12-05] |
| Flightradar24 | AR sky view (point the phone at a plane); 3D view including the pilot's view; playback of past flights; airport weather (Silver) and cloud/precipitation map layers (Gold); photos of the actual aircraft | [App Store](https://apps.apple.com/app/382233851) |
| FlightAware | Free weather radar; free alerts for departure, arrival, gate changes, delays and diversions; checking delays on the inbound aircraft. Its commercial **Foresight** product predicts landing and gate ETAs, taxi-out time and the **arrival runway** with neural networks. The runway prediction is a probability set, re-evaluated with each position (about every 30 s). FlightAware publishes **no accuracy numbers** for either | [App Store](https://apps.apple.com/app/id316793974); [Foresight](https://flightaware.com/commercial/foresight); [runway predictions blog](https://blog.flightaware.com/arrival-runway-predictions) |
| Plane Finder | AR view; 3D view (Premium); playback back to 2011; alerts when a chosen flight approaches your location | [App Store](https://apps.apple.com/app/id361273585) [2026-11-20] |
| AirNav Radar (RadarBox) | Altitude and speed graphs over time (Ads-Free tier); weather layers along routes (Pilot tier); replays; Live Activities and Dynamic Island (in its version notes) | [App Store](https://apps.apple.com/us/app/id1382868950) [2026-11-24] |

**What fits this app:** an honest arrival forecast with an uncertainty band (Flighty and FlightAware sell this), an arrival-runway guess (FlightAware Foresight; it suits the owner's prediction work), a passport map, and alt/speed graphs (the app already draws a profile in `fProf`). AR and 3D views look impressive but pull attention away from studying.

### 1c. Focus and Pomodoro timers

| App | Features that fit | Source |
|---|---|---|
| Forest | Grows a tree only while you stay off the phone; allow lists; scheduled phone-free windows; "Mindful Space" breathing and soundscapes between sessions; tags with stats; planting with friends; syncs focus time to Apple Health | [App Store](https://apps.apple.com/app/id866450515) [2026-12-11] |
| Be Focused | Configurable work, short-break and long-break lengths; long break after N intervals; auto-start; estimates of intervals per task, with accuracy tracking; daily interval goal; Live Activities; CSV export (Pro) | [App Store](https://apps.apple.com/app/id973130201) [2026-11-14] |
| Session | 25- or 45-min blocks with rest; asks **what you learned** after each session; one-way sync to Apple Calendar; Shortcuts automation (e.g. turn on Do Not Disturb at start); website/app blocking on Mac | [App Store](https://apps.apple.com/us/app/session/id1521432881) [2026-12-08] |

**What fits this app:** an after-session "what did you learn" prompt (Session), estimate-vs-actual tracking (Be Focused, which also suits the owner's interest in accuracy), calendar export (Session), and rest content between sessions (Forest).

### 1d. Platform limits that matter (the app is a home-screen PWA on iPhone)
- **Live Activities and Dynamic Island are native only.** Apple's docs say Live Activities live in an app's widget extension and are driven by ActivityKit and SwiftUI ([Apple](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities.md)). A PWA cannot show one. That would take a native wrapper (effort L).
- **Web Push and the Badging API** work for home-screen web apps from iOS/iPadOS 16.4. A badge shows only if notification permission is granted. A badge alone does not satisfy Web Push's rule that every push shows a visible notification ([WebKit: Badging](https://webkit.org/blog/14112/badging-for-home-screen-web-apps/)).
- **aviationweather.gov** (METAR/TAF/PIREP/SIGMET as JSON) is free, but it allows 100 requests/min, asks for a custom User-Agent and does **not** allow CORS. It has to go through the app's Cloudflare worker ([AWC Data API](https://aviationweather.gov/data/api/)).
- **Open-Meteo** (already used for winds and weather) is free for **non-commercial** use only: 600 calls/min, 5,000/hour, 10,000/day, under CC-BY 4.0 ([terms](https://open-meteo.com/en/terms)).
- **OurAirports** data, including `runways.csv`, is public domain and updated nightly ([OurAirports](https://ourairports.com/data/)).
- **Planespotters.net** photos need the author's permission to publish, and thumbnails need "© name" attribution ([terms](https://www.planespotters.net/about/termsofuse)). The app currently uses airport-data.com photos (via adsbdb). Its terms were not checked here.
- **Sun position and sunrise/sunset** can be computed on the device. NOAA's calculator uses Meeus' equations and is "theoretically accurate to within a minute" between ±72° latitude ([NOAA GML](https://gml.noaa.gov/grad/solcalc/calcdetails.html)).

---

## 2. Feature ideas (52)

Key. **Value** 1–5 for a student studying with this app. **Effort**: S = under a day, M = 1–3 days, L = more than 3 days or needs a native app or new server work. **Data**: "free" means no paid API. **Distraction**: whether the feature could pull attention from studying (low/med/high). **Status**: new / partial / exists (from the code).

| # | Idea | One-line description | Value | Effort | Data needs | Accuracy notes | Distraction | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | **Top-of-descent recall round** | When the real plane starts down, offer 3–5 due flashcards, then return to the timer | 5 | M | Free: existing ADS-B alt/vertical rate + `study.js` SRS | Descent detection needs a sustained-descent rule; fallback on ETA ≤ N min | Low (it *is* study) | New |
| 2 | **Seatbelt-sign breaks** | Optional micro-break prompts at real phase milestones (top of climb, every ~50 min of cruise), with a countdown | 4 | M | Free: ADS-B phase already computed | Phase from altitude/vertical rate is reliable at cruise; noisy in step climbs | Med if on; off by default | Partial (layover breaks only after landing) |
| 3 | **Boarding intention + landing debrief** | If-then plan at boarding; one-line "what I learned" and a 1–5 focus rating at landing; stored in the logbook | 5 | S–M | Free: local storage | Self-report | Low | New (task per session exists) |
| 4 | **"Left the cabin" counter** | Counts how often the app was hidden during a session; shown in the debrief and logbook | 4 | S | Free: `visibilitychange` | Counts screen locks too; label it honestly | Low | New |
| 5 | **ETA confidence band** | Shows "lands 14:32 (±6 min)" from the app's own past prediction errors at 60/30/10 min | 4 | S–M | Free: logbook `pred`/`predB` errors | Needs ~20+ scored flights per bucket; show nothing until then | Low | Partial (scorecard exists) |
| 6 | **Predict-the-landing game** | At boarding, the user guesses landing time; scored against the actual landing in the logbook | 3 | S | Free | Scored only on observed landings (not `landGuess`) | Low (one tap) | New |
| 7 | **Interleaved review** | Review mode that mixes due cards across chosen decks | 3 | S–M | Free | Evidence says it helps similar categories and hurts word lists (section 3) | Low | New (review appears per deck) |
| 8 | **Adaptive break length** | Suggests the layover length from time just studied (longer after long sessions) | 3 | S | Free | Rule of thumb from Albulescu et al. 2022 | Low | Partial (5/10-min layover buttons exist) |
| 9 | **Break style setting** | Fixed Pomodoro-like, phase-timed or self-regulated breaks, chosen by the user | 3 | S | Free | Evidence mixed; let users choose | Low | New |
| 10 | **Study-only view** | Hides the map; shows only progress bar, ETA and task | 4 | S | Free | — | Lowers distraction | Partial (full screen and PiP exist) |
| 11 | **Pre-landing wrap-up** | 5 min before ETA: "summarise your notes now"; scratch items flow to Planner | 3 | S | Free | ETA error affects timing | Low | Partial (scratch→tasks at end exists) |
| 12 | **Weekly insights** | Hours by course, weekday and time of day; focus rating trend; best session length | 4 | M | Free: logbook | — | Low | Partial (daily goal ring, logbook) |
| 13 | **Course tagging of sessions** | Session tagged with a Planner course; totals per course | 3 | S | Free | — | Low | Partial (task per session) |
| 14 | **Estimate vs actual** | Task estimate in flights or minutes vs actual time, with your personal estimate bias | 3 | M | Free | — | Low | New |
| 15 | **Pre-flight checklist** | Boarding checklist: phone on Focus/Foqos, notifications off, water, materials | 3 | S | Free | — | Low | Partial (Foqos link exists) |
| 16 | **Arrival runway guess** | Most likely landing runway from track, heading and runway geometry | 2 | M | Free: OurAirports `runways.csv` (public domain) | Reliable only on final approach; noisy earlier | Med | New |
| 17 | **Destination METAR/TAF** | Real airport wind, visibility and ceiling at the destination; flags low-visibility arrivals | 2 | M | Free: aviationweather.gov via worker (no CORS, 100 req/min) | Official obs; update hourly or on special obs | Med | Partial (Open-Meteo current weather exists) |
| 18 | **Holding/extension notice** | "Plane is holding: about +X min" with an option to extend or end the session | 3 | M | Free: ADS-B track | Hold detection from turning; false positives in vectoring | Low | Partial (holding handled in route logic) |
| 19 | **Go-around notice** | Detects climb-out after a low approach; extends the ETA | 2 | M | Free | Needs low-altitude coverage near the airport | Low | New |
| 20 | **Diversion story** | Clear card when diverted: new airport, new ETA, "keep studying?" | 2 | S | Free | — | Low | Partial (diversion detection exists) |
| 21 | **Phase-following engine sound** | Cabin noise gets louder in climb and softer in cruise and descent | 2 | S | Free (Web Audio) | — | Low | Partial (constant cabin noise exists) |
| 22 | **Spoken cabin announcements** | Optional short spoken cues at climb, cruise, descent and landing | 2 | S | Free (Web Speech API in the browser) | iOS voices vary | Med; off by default | Partial (chime and "flight deck" messages exist) |
| 23 | **Sun and terminator overlay** | Day/night shading on the map; "sunset over the plane in 20 min" | 2 | S–M | Free: NOAA/Meeus equations on device | ~1 min between ±72° (NOAA) | Med | New |
| 24 | **Window-view break screen** | During breaks only: sky colour from sun elevation at the plane's position | 2 | M | Free | — | Med (breaks only) | New |
| 25 | **Passport map** | Map of every route and airport you have "flown" while studying | 3 | M | Free: logbook | — | Low | Partial (logbook lists airports and miles) |
| 26 | **Milestones** | Quiet badges: first long-haul, 100 hours, all continents | 2 | S | Free | — | Low–Med | New |
| 27 | **Study streak across app** | One streak for study minutes or reviews, with a "short hop counts" rule | 2 | S | Free | — | Low | Partial (`STUDY.streak()` for reviews; daily goal) |
| 28 | **Return leg** | At landing: "fly the same aircraft's next leg" when the route is known | 3 | M | Free: adsbdb / live feed | Next leg is often unknown without schedules | Low | Partial (connecting flight exists) |
| 29 | **Calendar export** | Planned study flight as an `.ics` event; finished sessions as calendar entries | 2 | S | Free | ETA may move | Low | New |
| 30 | **Logbook CSV export** | Export sessions (times, route, minutes, prediction errors) | 3 | S | Free | — | Low | Partial (JSON backup exists) |
| 31 | **Due-cards badge** | App icon badge with the number of due cards | 2 | S | Free: Badging API (iOS 16.4+, needs notification permission) | Badge updates only while the app runs unless push is added | Low | New |
| 32 | **Due-review web push** | Push reminder when cards are due | 2 | L | Free but needs a push server (worker + VAPID) | — | Med | New |
| 33 | **Live Activity / Dynamic Island** | ETA on the lock screen | 3 | L | Native app only (ActivityKit) | — | Low | Not possible as a PWA |
| 34 | **Neural-net destination display** | For flights with no known route, show the owner's model's top-3 airports with probabilities | 3 | L | Free: owner's model | Must report calibration; it is the owner's own research | Med | Partial (heuristic `guessDest` exists) |
| 35 | **Scorecard by phase and method** | Error of wind ETA vs naive vs model at 60/30/10 min, split by phase and airport | 3 | M | Free | — | Low | Partial (scorecard exists) |
| 36 | **Delay/ground-stop flag for planned flights** | Warns that a saved flight may leave late (US) | 2 | M | Free FAA NAS status (not verified here) | US only | Low | New |
| 37 | **Study buddy flight** | Share a link so a friend studies on the same real flight; see if they are still "on board" | 3 | L | Needs a small presence server | — | Med | Partial (share exists) |
| 38 | **Group leaderboard** | Weekly hours vs friends | 1 | L | Server + accounts | — | High | New (not recommended) |
| 39 | **"What's below"** | Names the city or region under the plane | 1 | M | Free with GeoNames-like data (license to check) | — | High | New (not recommended) |
| 40 | **AR sky view** | Point the camera at a plane | 1 | L | Camera + orientation | — | High | New (not recommended) |
| 41 | **3D cockpit view** | Pilot's-eye 3D | 1 | L | 3D tiles (often paid) | — | High | New (not recommended) |
| 42 | **Session replay** | Replay a finished flight's track in the logbook | 1 | M | Free (stored trail) | — | Med | New |
| 43 | **Aircraft photo credit fix** | Keep showing the actual aircraft's photo, but follow each photo host's terms | 2 | S | Free with attribution | — | Med | Exists (check airport-data.com terms) |
| 44 | **Bedtime guard** | Warns when a picked flight lands after a set bedtime | 2 | S | Free | ETA error | Low | New |
| 45 | **Long-flight splitter** | For flights > 3 h, plan focus blocks and breaks across the real route and show them on the timeline | 3 | M | Free | Depends on ETA quality | Low | New |
| 46 | **Rest content between flights** | Breathing or a still-sky screen during layovers instead of the map | 2 | S | Free | Evidence modest (section 3) | Low | Partial (layover screen exists) |
| 47 | **"Find a flight that lands by…"** | Pick a plane landing near a chosen clock time, not only a duration | 3 | S–M | Free | ETA error | Low | Partial (duration-based Surprise flight exists) |
| 48 | **Session type ("seat")** | Study / reading / writing / problem sets; stats by type | 2 | S | Free | — | Low | New |
| 49 | **Card-from-scratch** | Turn a scratch-pad line into a flashcard in one tap | 3 | S | Free | — | Low | New |
| 50 | **Exam countdown + review load** | Planner exam date drives how many cards per flight are needed | 3 | M | Free | Needs SRS forecast | Low | Partial (Planner has exams; SRS has due dates) |
| 51 | **Quiet notification mode** | During a session the app sends no notifications except landing | 3 | S | Free | — | Lowers distraction | Partial (chime/notification toggle exists) |
| 52 | **Wind-accuracy explainer** | Tap the ETA to see why it changed (headwind, hold, descent) | 2 | S | Free | — | Med | Partial (`xWhy` exists) |

### Ranking (value ÷ effort; S = 1, S–M = 1.5, M = 2, L = 3)
Ties are broken by lower distraction, then by no paid data. "Not recommended" items are left out.

| Rank | # | Idea | Value | Effort | Score | Paid data? | Distraction |
|---|---|---|---|---|---|---|---|
| 1 | 4 | "Left the cabin" counter | 4 | S | 4.0 | No | Low |
| 2 | 10 | Study-only view | 4 | S | 4.0 | No | Lowers |
| 3 | 3 | Boarding intention + landing debrief | 5 | S–M | 3.3 | No | Low |
| 4 | 15 | Pre-flight checklist | 3 | S | 3.0 | No | Low |
| 5 | 8 | Adaptive break length | 3 | S | 3.0 | No | Low |
| 6 | 9 | Break style setting | 3 | S | 3.0 | No | Low |
| 7 | 11 | Pre-landing wrap-up | 3 | S | 3.0 | No | Low |
| 8 | 13 | Course tagging | 3 | S | 3.0 | No | Low |
| 9 | 49 | Card-from-scratch | 3 | S | 3.0 | No | Low |
| 10 | 51 | Quiet notification mode | 3 | S | 3.0 | No | Lowers |
| 11 | 30 | Logbook CSV export | 3 | S | 3.0 | No | Low |
| 12 | 6 | Predict-the-landing game | 3 | S | 3.0 | No | Low |
| 13 | 5 | ETA confidence band | 4 | S–M | 2.7 | No | Low |
| 14 | 1 | Top-of-descent recall round | 5 | M | 2.5 | No | Low |
| 15 | 2 | Seatbelt-sign breaks | 4 | M | 2.0 | No | Med (off by default) |
| 16 | 12 | Weekly insights | 4 | M | 2.0 | No | Low |
| 17 | 7 | Interleaved review | 3 | S–M | 2.0 | No | Low |
| 18 | 47 | Find a flight that lands by… | 3 | S–M | 2.0 | No | Low |
| 19 | 20 | Diversion story | 2 | S | 2.0 | No | Low |
| 20 | 21 | Phase-following engine sound | 2 | S | 2.0 | No | Low |
| 21 | 22 | Spoken cabin announcements | 2 | S | 2.0 | No | Med |
| 22 | 26 | Milestones | 2 | S | 2.0 | No | Low–Med |
| 23 | 27 | Study streak | 2 | S | 2.0 | No | Low |
| 24 | 29 | Calendar export | 2 | S | 2.0 | No | Low |
| 25 | 31 | Due-cards badge | 2 | S | 2.0 | No | Low |
| 26 | 44 | Bedtime guard | 2 | S | 2.0 | No | Low |
| 27 | 46 | Rest content between flights | 2 | S | 2.0 | No | Low |
| 28 | 48 | Session type | 2 | S | 2.0 | No | Low |
| 29 | 52 | Wind-accuracy explainer | 2 | S | 2.0 | No | Med |
| 30 | 43 | Aircraft photo credit fix | 2 | S | 2.0 | No | Med |
| 31 | 14 | Estimate vs actual | 3 | M | 1.5 | No | Low |
| 32 | 18 | Holding/extension notice | 3 | M | 1.5 | No | Low |
| 33 | 25 | Passport map | 3 | M | 1.5 | No | Low |
| 34 | 28 | Return leg | 3 | M | 1.5 | No | Low |
| 35 | 35 | Scorecard by phase and method | 3 | M | 1.5 | No | Low |
| 36 | 45 | Long-flight splitter | 3 | M | 1.5 | No | Low |
| 37 | 50 | Exam countdown + review load | 3 | M | 1.5 | No | Low |
| 38 | 23 | Sun/terminator overlay | 2 | S–M | 1.3 | No | Med |
| 39 | 16 | Arrival runway guess | 2 | M | 1.0 | No | Med |
| 40 | 17 | Destination METAR/TAF | 2 | M | 1.0 | No (worker proxy) | Med |
| 41 | 19 | Go-around notice | 2 | M | 1.0 | No | Low |
| 42 | 24 | Window-view break screen | 2 | M | 1.0 | No | Med |
| 43 | 36 | Delay/ground-stop flag | 2 | M | 1.0 | No | Low |
| 44 | 33 | Live Activity | 3 | L | 1.0 | No (native app) | Low |
| 45 | 34 | Neural-net destination display | 3 | L | 1.0 | No | Med |
| 46 | 37 | Study buddy flight | 3 | L | 1.0 | No (server) | Med |
| 47 | 32 | Due-review web push | 2 | L | 0.7 | No (server) | Med |
| 48 | 42 | Session replay | 1 | M | 0.5 | No | Med |

The quickest wins (ranks 1–12) are small UI additions. The three picked for building (section 4) are #1, #2 and #3. They score a little lower than some one-liners, but they are the features that only this app can offer: they tie studying to *real* flight events, and they rest on the strongest evidence. Ideas #4 and #15 are folded into #3, and #8 and #9 into #2.

---

## 3. Study and focus research the app can build in

| Technique | What the evidence shows (honest strength) | Source (DOI / open copy) | How the app could use it |
|---|---|---|---|
| **Overall ranking of techniques** | Dunlosky et al. reviewed 10 techniques. **High utility:** practice testing and distributed practice. **Moderate:** elaborative interrogation, self-explanation, interleaved practice. **Low:** summarization, highlighting, keyword mnemonic, imagery for text, rereading | Dunlosky, Rawson, Marsh, Nathan & Willingham (2013), *Psychological Science in the Public Interest* 14(1). [doi:10.1177/1529100612453266](https://doi.org/10.1177/1529100612453266) · [APS page](https://www.psychologicalscience.org/journals/pspi/1529100612453266/) | Put flashcard retrieval and spaced review at the centre (#1, #7, #50); don't build highlight or reread tools |
| **Retrieval practice (testing effect)** | On a test 5 minutes later, restudying beat testing. On delayed tests (2 days and 1 week), prior testing gave "substantially greater retention" | Roediger & Karpicke (2006), *Psychological Science* 17(3), 249–255. [doi:10.1111/j.1467-9280.2006.01693.x](https://doi.org/10.1111/j.1467-9280.2006.01693.x) · [open PDF](https://psychology.ecu.edu/wp-content/pv-uploads/sites/216/2019/03/Roediger-Karpicke-2006.pdf) | Top-of-descent recall round (#1); one-line free recall at landing (#3) |
| **Retrieval practice, meta-analysis** | 118 experiments, 272 effect sizes, 15,427 participants. Overall g = 0.61 (fixed effects; 0.70 random effects); vs restudy g = 0.51; vs filler/no activity g = 0.93 | Adesope, Trevisan & Sundararajan (2017), *Review of Educational Research* 87(3), 659–701. [doi:10.3102/0034654316689306](https://doi.org/10.3102/0034654316689306) · [open PDF](https://education.wsu.edu/documents/2018/01/rethinking-use-tests.pdf/) | Same; prefer "answer first, then reveal" modes (Write, Test) over flip-only |
| **Spaced (distributed) practice** | 839 assessments from 317 experiments. Spacing beats massing. The best gap grows with the time until the final test: ISI and retention interval "operate jointly" | Cepeda, Pashler, Vul, Wixted & Rohrer (2006), *Psychological Bulletin* 132(3), 354–380. [doi:10.1037/0033-2909.132.3.354](https://doi.org/10.1037/0033-2909.132.3.354) · [open PDF](https://escholarship.org/uc/item/3rr6q10c) | The SM-2 scheduler already spaces reviews. Add exam-date-aware load (#50): longer gaps for far exams |
| **Interleaving** | Rohrer & Taylor: mixed practice of math problem types was "vastly superior" to blocked practice on a test one week later. Meta-analysis (59 studies): overall g = 0.42 for inductive learning; paintings g = 0.67, math g = 0.34. Expository texts showed no significant benefit, and **word lists favoured blocking** (g = −0.39) | Rohrer & Taylor (2007), *Instructional Science* 35, 481–498. [doi:10.1007/s11251-007-9015-8](https://doi.org/10.1007/s11251-007-9015-8). Brunmair & Richter (2019), *Psychological Bulletin* 145(11), 1029–1052. [doi:10.1037/bul0000209](https://doi.org/10.1037/bul0000209) · [open PDF](https://www.psychologie.uni-wuerzburg.de/fileadmin/06020400/2019/Brunmair_Richter_in_press__2019_META-ANALYSIS_OF_INTERLEAVED_LEARNING.pdf) | Optional mixed review across *similar* decks, e.g. several physics or math decks (#7). Keep it off for vocabulary decks |
| **Pomodoro / fixed breaks** | **Weak, mixed evidence.** Biwer et al. (87 students, one day of real self-study): fixed breaks (24/6 or 12/3) gave less fatigue and distraction and more concentration and motivation than self-regulated breaks, with the same task completion in less time. Self-regulated breakers studied longer. Smits et al. (2025, 94 students, randomized, 2 h): Pomodoro raised fatigue faster, but there were no overall differences in fatigue, motivation, productivity, task completion or flow; "none of the three techniques clearly outperforms" | Biwer, Wiradhany, Egbrink & de Bruin (2023), *British Journal of Educational Psychology* 93(2), 353–367. [doi:10.1111/bjep.12593](https://doi.org/10.1111/bjep.12593) · [Maastricht record](https://cris.maastrichtuniversity.nl/en/publications/understanding-effort-regulation-comparing-pomodoro-breaks-and-sel). Smits, Wenzel & de Bruin (2025), *Behavioral Sciences* 15(7), 861. [doi:10.3390/bs15070861](https://doi.org/10.3390/bs15070861) · [open (PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12292963/) | Make breaks optional, with a style setting (#9). Don't claim Pomodoro is proven |
| **Micro-breaks** | 22 samples, N = 2,335. Breaks of ≤10 min raised vigor (d = .36) and lowered fatigue (d = .35). The effect on overall performance was small and **not significant** (d = .16), significant only for less demanding tasks. Longer breaks gave bigger performance gains; highly draining tasks may need breaks over 10 min | Albulescu et al. (2022), *PLOS ONE* 17(8), e0272460. [doi:10.1371/journal.pone.0272460](https://doi.org/10.1371/journal.pone.0272460) · [open (PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC9432722/) | Sell breaks for energy, not grades. Scale suggested break length with time studied (#8, #2) |
| **Brief goal switches and vigilance** | In a vigilance task, briefly and rarely switching to another goal prevented the usual drop in performance over time. The authors argue this is goal habituation, not resource depletion. It was a single lab task, so generalization is uncertain | Ariga & Lleras (2011), *Cognition* 118(3), 439–443. [record](https://experts.illinois.edu/en/publications/brief-and-rare-mental-breaks-keep-you-focused-deactivation-and-re/) | Supports *rare*, short phase-timed breaks on long flights (#2), not frequent ones |
| **Attention restoration (nature)** | 42 articles. Nature exposure gave low-to-moderate improvements in working memory and cognitive flexibility; attentional control improved less reliably | Stevenson, Schilhab & Bentsen (2018), *J. Toxicology and Environmental Health, Part B* 21(4). [record](https://research.regionh.dk/en/publications/attention-restoration-theory-ii-a-systematic-review-to-clarify-at/) | Break screen tells the user to look out of a real window or step outside; an on-screen sky is a weak substitute (#24, #46) |
| **Phone presence ("Brain Drain")** | Ward et al. (2017) reported lower working-memory capacity with the phone on the desk. **Replications:** a pre-registered direct replication found no effect on OSpan or Go/No-Go (Ruiz Pardo & Minda 2022). Hartmann et al. (2020, N = 302) found no overall effect. Böttger et al. (2023, 22 studies) found a small overall effect, g = −0.14, significant only for memory (g = −0.23). Hartanto et al. (2024, 33 studies, 166 effects, N = 4,368) found **no effect**, d = −0.02, p = .246 | Ward, Duke, Gneezy & Bos (2017), *Journal of the Association for Consumer Research*. [doi:10.1086/691462](https://doi.org/10.1086/691462) · [open PDF](https://repositories.lib.utexas.edu/bitstream/2152/64130/2/braindrain.pdf). Ruiz Pardo & Minda (2022), *Acta Psychologica* 230, 103717. [doi:10.1016/j.actpsy.2022.103717](https://doi.org/10.1016/j.actpsy.2022.103717). Hartmann, Martarelli, Reber & Rothen (2020), *Consciousness and Cognition* 86. [doi:10.1016/j.concog.2020.103033](https://doi.org/10.1016/j.concog.2020.103033). Böttger, Poschik & Zierer (2023), *Behavioral Sciences* 13(9), 751. [doi:10.3390/bs13090751](https://doi.org/10.3390/bs13090751). Hartanto et al. (2024), *Technology, Mind, and Behavior* 5(1). [doi:10.1037/tmb0000123](https://doi.org/10.1037/tmb0000123) | Don't tell users "your phone's presence makes you dumber". The app *is* on the phone anyway. Focus on cutting interruptions (#4, #15, #51) |
| **Notifications** | 166 students on a sustained-attention task (SART). A call or text they did not answer still raised errors. APS's summary reports about three times the probability of a mistake (secondary summary) | Stothart, Mitchum & Yehnert (2015), *J. Exp. Psychology: Human Perception and Performance* 41(4), 893–897. [doi:10.1037/xhp0000100](https://doi.org/10.1037/xhp0000100) · [APS summary](https://www.psychologicalscience.org/news/motr/youre-distracted-even-when-you-ignore-that-text.html) | Pre-flight checklist (turn on iOS Focus / Foqos) (#15); the app itself stays silent mid-session (#51) |
| **Implementation intentions** | 94 tests: if-then plans had a medium-to-large effect on goal attainment, d = .65 | Gollwitzer & Sheeran (2006), *Advances in Experimental Social Psychology* 38, 69–119. [doi:10.1016/S0065-2601(06)38002-1](https://doi.org/10.1016/S0065-2601(06)38002-1) · [record](https://kops.uni-konstanz.de/entities/publication/2e749bfb-8533-437c-8203-7e788c910c5f) | "If I want to check my phone, then I will ___" at boarding (#3) |
| **Monitoring progress** | 138 studies, N = 19,951: prompting progress monitoring raised goal attainment, d = 0.40. Effects were larger when progress was **physically recorded** or **reported/made public** | Harkin et al. (2016), *Psychological Bulletin* 142(2), 198–229. [doi:10.1037/bul0000025](https://doi.org/10.1037/bul0000025) · [open](https://eprints.whiterose.ac.uk/91437/) | Logbook debrief and weekly insights (#3, #12); the boarding pass is the user's "public" record |

---

## 4. Top 3 to build (no paid data; fit a study app)

### ★ 1. Top-of-descent recall round (#1)
**Why:** retrieval practice and spacing are the two "high utility" techniques (Dunlosky 2013; Adesope 2017 g = 0.61). Only this app knows when a *real* plane starts down, so the round is tied to a real event.

**What the user sees**
- During a session, when the tracked plane starts its descent, a small card slides up: "Top of descent · 5 cards due · Review now / Later". There is no sound unless the chime is on.
- "Review now" opens a compact review panel over the focus screen. It uses the existing `STUDY` engine and grades (Again/Hard/Good/Easy), and the timer keeps running. When the cards are done, the panel closes with a line like "4/5 · back to it".
- If no cards are due, nothing appears. Optional: offer up to N new cards from the session's deck.
- The landing card and logbook entry show "Descent review: 4/5".

**Settings** (Study section; stored as `ft2.*`, added to `KEEP`/`SETTING_OK`)
- `descentQuiz`: off / on. **Default on**, because it is study, not a diversion. Nothing appears without due cards.
- `descentQuizN`: 3 / 5 / 10 (default 5).
- `descentQuizDeck`: the session's deck / all decks / chosen decks.
- `descentQuizMix`: mix decks (interleave) on/off, **default off**. Interleaving hurts word lists (Brunmair & Richter 2019).

**Trigger logic** (thresholds are starting guesses to tune, not sourced values)
- Fire once per session when all of these hold:
  - the plane has spent ≥ 5 min above 10,000 ft;
  - it then shows sustained descent: altitude falling ≥ 2,000 ft over ≥ 2 min, from `S.alts` or the vertical rate;
  - it is within about 250 nm of the destination, or ETA ≤ 35 min.
- **Fallback:** ETA ≤ 25 min (for short hops, or if altitude data is sparse).
- **Simulated flights:** use the phase model in `sched.js`.
- Skip it if the session started less than 15 min ago.

**Data:** free. Uses the existing ADS-B altitude and vertical rate and the existing `ft2.decks` / `ft2.studylog`.

**How to test (Playwright, Chromium, mocked `/api/*`)**
1. Seed `ft2.decks` with a deck of 6 cards due now.
2. Mock `/api/traffic` with a track: cruise at FL350 for 10 min, then step down 2,500 ft per minute while 150 nm out. Assert the card appears exactly once.
3. With 0 due cards, assert it never appears.
4. Grade 5 cards. Assert the `ft2.studylog` entries and the logbook "4/5" text.
5. Run a level-cruise track with an ETA of 20 min. Assert the ETA fallback fires.
6. Use `__ft` hooks to check the trigger function with edge tracks: a step climb, and a hold at FL150.
7. Screenshots on phone and desktop, light and dark. Assert no page errors.

### ★ 2. Seatbelt-sign breaks (#2, with #8 and #9 folded in)
**Why:** short breaks raise vigor and lower fatigue (Albulescu 2022: d = .36 and .35), but performance gains are unproven. Fixed breaks helped mood and efficiency in one field study (Biwer 2023), while a 2025 randomized study found no clear winner (Smits 2025). Rare, brief switches can prevent a vigilance drop (Ariga & Lleras 2011). So: optional breaks, user-chosen style, timed to real flight phases.

**What the user sees**
- At a break point, a quiet banner: "Seatbelt sign off · stretch for 3 min? · Start break / Skip".
- "Start break" shows a full-screen countdown with "Stand up, look out a real window, drink water". This echoes the existing layover copy. The countdown has a big "Back to study" button.
- The ETA timer keeps running behind it; the plane doesn't wait.
- The logbook records breaks taken and skipped.

**Settings**
- `breaks`: **off (default)** / phase-timed / every N min (fixed, Pomodoro-like).
- `breakEvery`: 25 / 50 / 90 min (fixed mode only).
- `breakLen`: auto / 3 / 5 / 10 min. "Auto" scales with time studied since the last break: about 1 min per 10 min studied, clamped 2–10. This is a design choice loosely based on Albulescu's finding that longer breaks gain more. It is not a sourced formula.
- Self-regulated users simply leave breaks off and use "End session early" or a layover.

**Phase-timed break points** (tunable)
- The first is about 10 min after top of climb, but only if ≥ 40 min of the session remain.
- Then every 50 min of cruise.
- Never within 20 min of ETA. The descent recall round owns that window.
- None on flights shorter than 60 min.

**Data:** free (existing altitude, phase and ETA).

**How to test**
1. Breaks off: run a 3-h mocked flight. Assert no banner ever appears.
2. Phase mode: assert the first banner shows about 10 min after top of climb (fake clock), the next 50 min later, and none in the last 20 min.
3. Fixed mode at 25 min: assert banners at 25/50/75 min.
4. Auto length after 40 min studied: assert a 4-min countdown. Assert the minimum is 2 and the maximum 10.
5. Assert skip and take are logged in the session record. Screenshots as usual.

### ★ 3. Boarding intention and landing debrief, with the "left the cabin" counter (#3, #4 and #15 folded in)
**Why:**
- If-then plans have a medium-to-large effect on goal attainment (Gollwitzer & Sheeran 2006, d = .65).
- Recorded progress monitoring helps, more so when written down (Harkin 2016, d = 0.40).
- Free recall at the end is retrieval practice (Roediger & Karpicke 2006).
- Notifications cost attention even when ignored (Stothart 2015).
- Session (a focus app) already asks "what did you learn" after each session.

**What the user sees**
- **At boarding** (the existing task field gets one optional line):
  - "If I want to check my phone, then I will ___". There are 3 one-tap presets ("write the thought on the scratch pad", "do one more card", "keep going until the next phase") or free text.
  - A collapsible pre-flight checklist: Focus/Foqos on (links to the existing Foqos flow), notifications silenced, water, materials. Checking is optional, and the state is remembered for the next session.
  - The intention prints on the boarding pass (`pass.js`) as a "Flight plan" line.
- **During the session:** nothing new on screen. The app counts how many times it was hidden (`visibilitychange` → hidden) while a session was running and the plane hadn't landed.
- **At landing** (landed card):
  - "What did you learn? (one line)" text field.
  - "Focus 1–5" buttons.
  - A neutral line, "You left the app 3 times". This is shown only if the setting is on; it is a fact, not a score.
  - Everything saves to the logbook entry.
  - The logbook detail view shows these fields. Weekly insights (#12) can read them later.

**Settings**
- `intent`: on/off (default on; it is one optional line).
- `debrief`: on/off (default on).
- `cabinCount`: on/off, **default off** (some users may find it naggy).
- All of them are added to `KEEP`/`SETTING_OK` and the JSON backup (`backupData`/import sanitizers).

**Accuracy caveat:** a screen lock also hides the page. With "Screen on" (wake lock) active it should rarely trigger, but label the count "times the app was hidden", not "phone checks". Verify on an iPhone that locking the screen and switching apps both fire `visibilitychange`.

**Data:** free (local storage only).

**How to test**
1. Board a mocked flight and type an intention. Assert it is stored on the session and drawn on the boarding-pass canvas (check `PASS.render` input).
2. Fire 3 `visibilitychange` hidden/visible pairs during the session (Playwright `page.evaluate` overriding `document.hidden`). Then land. Assert the count is 3 when `cabinCount` is on and hidden when off.
3. Fill the debrief. Assert the logbook entry has `learned`, `focus` and `hidden` fields. Assert the backup round-trips them, and the import sanitizer rejects text over 280 characters and focus outside 1–5.
4. Assert no prompts appear for sessions ended early within 1 min.
5. Screenshots on phone and desktop, light and dark.

### Runner-up: ETA confidence band (#5)
- Free. It builds on the scorecard's stored `pred`/`predB` errors at 60/30/10 min, and suits the owner's accuracy focus.
- Show the band only after enough scored flights per bucket, for example ≥ 20. Use the empirical 10th–90th percentile of the signed error, never a normal-curve guess.
