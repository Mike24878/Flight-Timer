# Flight Timer

A study timer that follows a real scheduled flight. Pick a flight that is in the air now; the countdown runs until it reaches the gate.

- `site/index.html` is the whole page: schedule, time zones, globe and timer.
- `netlify/functions/live.mts` relays live ADS-B positions from [adsb.lol](https://adsb.lol) to the page at `/api/live`. The browser cannot call adsb.lol directly because it sends no CORS headers.
- Live site: https://flight-timer-live.netlify.app (Netlify team login required).

When a flight has no live signal (over the ocean, not yet departed, or no longer flown under that number), the page falls back to an estimate from the schedule and the great-circle route.
