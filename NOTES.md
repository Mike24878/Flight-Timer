# NOTES

## feat/airport-live — live airport cameras ("Watch arrival live")

### What changed
- `site/airport_live.json`: the cameras per destination (IATA), built from the research file
  `wip/research/airport_live.json` on the `research` branch (notes: `wip/research/_notes/feeds.md`); its `_meta` key names the
  source. Regenerate with `node scripts/make-airport-live.cjs [path/to/research/airport_live.json]`
  (default path: a `research` worktree next to this one). 35 airports, 53 entries today (rebuilt from the final research file).
  - Embeds use the example **video ID** (`k:'yt'`). `embed/live_stream?channel=` (`k:'ch'`) is used only for a channel listed
    under one airport whose entry says 24/7 and doesn't say it rotates; none qualifies today. Everything else is a link.
  - A video listed under two airports stays an embed only where its notes say it was filmed ("Example video is ATL…"):
    Carolina Aviation's `oDCCZFcu6_M` is ATL footage, so under RDU it is a channel link.
  - LIVE LAX has no video, so it is a link to `youtube.com/channel/<id>` (its handle in the research file ends in a period).
- Chip: "Watch arrival live" in the flight view (under the banner) and the focus view (under the announcement), only when
  the tracked plane is airborne and within 150 nm of the destination or its estimate is 30 min or less away, and the
  destination has cameras. The landed card shows "See the airport now" (also in the flight view after landing).
- Panel (`site/live.js`, lazy, loaded on the first tap): one muted YouTube player (youtube-nocookie.com, `autoplay=1&mute=1
  &playsinline=1&rel=0`) at least 200×200 px, camera switcher when there are several, status ("24/7 stream", "May be
  offline", "Checking…"), "Open on YouTube" and other links (official webcam pages such as Zurich's; LiveATC links would
  show here if the research adds them; audio players only for sources marked embeddable, none today), "Turn off airport
  cameras". It closes when the view changes, and the player is removed while the page is hidden and restored when it's back.
- `GET /api/live?iata=LAX` (`netlify/functions/live.mts`, routed in `cloudflare/worker.ts`): for each listed video asks
  YouTube's public oEmbed endpoint (no API key) and answers `{iata, at, items:[{v, st:'up'|'gone'|'unknown', title}]}`.
  Only videos in the app's own list are checked (not an open relay). Cached 10 min (in memory per video, and through the
  worker's edge cache via `netlify-cdn-cache-control`); a failed check is cached for 1 min.
- Setting `ft2.apLive` (default on), in KEEP and SETTING_OK; switch "Live airport cameras near landing" in the Logbook
  (under "Show my routes on the map") and "Turn off airport cameras" in the panel.
- `sw.js`: CACHE `ft-v42`; `live.js` and `airport_live.json` precached.

### YouTube terms (read 2026-12-13) and why the check is oEmbed only
- Developer Policies (developers.google.com/youtube/terms/developer-policies): III.E.6 forbids scraping YouTube; III.D.7
  forbids undocumented APIs; III.I.6 forbids modifying or blocking any part of the player; III.I.9 forbids playing from a
  player that isn't visible ("background player"); III.F.2.c don't obscure attribution.
- Required Minimum Functionality (…/required-minimum-functionality): embedded players at least 200×200 px; no overlays in
  front of the player; autoplay only when more than half the player is visible, and at most one autoplaying player per page;
  embedded players must identify the site through the HTTP Referer (so the frame uses `strict-origin-when-cross-origin`,
  never `no-referrer`).
- YouTube's own Terms of Service page could not be fetched (robots-disallowed for the fetcher); its well-known clause bans
  automated access other than by public search engines. robots.txt (stored copy, Nov 2026) does not disallow `/oembed`.
- Whether a stream is live right now is only in the watch/embed page data, so reading it would be scraping (III.E.6) of an
  undocumented source (III.D.7). Not done. oEmbed is the public endpoint YouTube publishes for embedding consumers; it says
  whether a video exists, is public and may be embedded, but not whether it is live. So: 24/7 streams that oEmbed confirms
  say "24/7 stream"; every other stream says "May be offline"; videos oEmbed reports gone (401/403/404) are not played and
  stay as links. oEmbed is not in the YouTube API Services docs; if the owner wants zero ambiguity, drop the check
  (return `unknown` for all) and every stream will say "May be offline".
- The panel only opens on a tap, the player is visible when it autoplays muted, there is one player at a time, and nothing
  covers it.

### Why the setting is on by default
The chip is passive: it appears only in the last ~30 minutes or 150 nm, makes no sound, doesn't animate, and opens
nothing by itself. Until the person taps it no frame, script or request to YouTube or /api/live is made; the only cost is
`airport_live.json` (8 KB, precached) fetched once per session. The player is muted, stops when the view changes or the
app is hidden, and can be turned off from the panel or the Logbook.

### CSP
There is no Content-Security-Policy today (no meta tag in index.html, no `_headers`, none set by the worker or
netlify.toml), so nothing needed changing. If one is added later it needs `frame-src https://www.youtube-nocookie.com
https://www.youtube.com` and `connect-src 'self'` for /api/live.

### How to test
- `node tests/run-all.mjs airport-live` (CI runs it): mocks /api/traffic with a LAS→LAX plane ~90 nm out, /api/live, and
  serves a stand-in page for every YouTube frame. Screenshots: `tests/out/airport-live-{chip,panel,landed}-{phone,desktop}-{light,dark}.png`.
- By hand: follow a plane within 150 nm of LAX, LHR, SEA, LAS…; the chip shows under the banner.

### Secrets / settings for the owner
None. No API key. The worker makes up to 6 oEmbed requests per airport per 10 minutes, only when someone opens the panel.

### Known limits
- Data covers 35 airports; streams that aren't 24/7 often show a replay or "stream ended" (labelled "May be offline").
  24/7 video IDs change when a stream restarts: rerun the research and the script.
- No LiveATC links (the research could not reach liveatc.net) and no audio (no source allows embedding).
- The Logbook switch shows only once the logbook has a flight (like "Show my routes on the map"); the panel's own
  "Turn off" works always. There's no in-app way to turn it back on with an empty logbook.
- `embed/live_stream?channel=` uses www.youtube.com (not verified to work on youtube-nocookie.com); unused by today's data.
