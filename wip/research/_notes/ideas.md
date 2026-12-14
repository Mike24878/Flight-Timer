# _notes: ideas (research helper "ideas", 2026-12-13)

**Produced:** `wip/research/ideas.md`
- 52 feature ideas with value, effort, data, accuracy, distraction and status.
- A ranked table of 48 (4 "not recommended" items are left out).
- 13 study/focus research rows with DOIs and open copies.
- Specs for the top 3, plus one runner-up.

**Top 3 (no paid data):**
1. Top-of-descent recall round.
2. Seatbelt-sign breaks (off by default).
3. Boarding intention + landing debrief + "left the cabin" counter (counter off by default).

**Sources and terms**
- App facts come from Apple App Store listings (read only; a fetch tool gave stored copies with retrieval dates, as cited inline), official FlightAware pages, Apple developer docs, the WebKit blog, aviationweather.gov API docs, Open-Meteo terms (free tier non-commercial, CC-BY 4.0), OurAirports (public domain), Planespotters terms (photos need the author's permission and attribution) and NOAA GML.
- Papers: PubMed/PMC, publisher pages and author repositories. No paywalled text was used; numbers come from abstracts or open copies.

**Status checks**
- "Exists/partial" was judged by grepping `site/app.js`, `study.js`, `planner.js`, `pass.js` and `index.html` on the live branch.
- Not verified on a device: whether `visibilitychange` fires on screen lock vs app switch on an iOS home-screen PWA (spec says to test).

**Gaps and caveats**
- Ward et al. 2017 volume and issue are not given. The DOI was confirmed through the FORRT replication atlas.
- Ariga & Lleras 2011: the DOI was not shown on the pages read, so it is linked by its Illinois record.
- Stevenson 2018: the DOI was not shown, so it is linked by its record.
- Stothart 2015: the "3×" figure is from APS's news summary (secondary). The DOI is taken from the APA PDF URL path (`10.1037/xhp0000100`).
- Kornell 2009 (flashcard spacing) was dropped. The pages that held it were empty or behind a bot check (bohrium.com), so I stopped using that site.
- FAA NAS status (idea #36) was not checked; the proxy refuses faa.gov from here.
- airport-data.com photo terms (used by the app today) were not checked.
- Trigger thresholds in the specs (descent rule, break timing, auto break length) are design starting points, not sourced values. They are labelled as such.
- Conflicts: Pomodoro evidence is mixed (Biwer 2023 favourable on mood and efficiency; Smits 2025 no clear winner). I reported both and recommended optional breaks. Brain-drain evidence also conflicts: Böttger 2023 found a small memory effect, Hartanto 2024 found none. I reported both and leaned on the larger and newer meta-analysis.
