# Notes: sources (data-source survey)

## Produced
- `sources_survey.md`: survey of ~35 sources in 8 categories, with quoted terms, limits, cost, a verdict and a destination/ETA note each, plus a ranked shortlist (Section 9). Retrieved 2026-12-13.

## Coverage
- Fully read (primary page or repo README): adsb.lol API + licence, adsb.fi, airplanes.live (guide, terms, plans), OpenSky REST + terms + Trino, ADS-B Exchange (API page, commercial page, help article), ADSBHub, adsbdb README, VRS standing data (README, LICENSE, three route CSVs, one airport CSV, CORS headers), adsb-geoparquet (README, manifest, latest meta.json), MrAirspace, ihateflying-opendata, adsb.lol globe_history README, FlightAware AeroAPI (pricing page, Personal licence PDF), AeroDataBox (pricing, FAQ, flight-history post), AviationStack (pricing, changelog), Aviation Edge, FlightLabs, OAG trial FAQ, Cirium getting-started, Open-Meteo README, ECMWF open-data README, OurAirports-data README, aviationweather.gov Data API page, traffic (README, MIT licence), OpenFlights licence, AVWX engine README.
- Secondary only: FlyItalyADSB comparison page (vendor's own claims); atmdata.github.io source list; api.market tutorial; apis.io AeroDataBox excerpt.

## Not verified (blocked)
The shared WebFetch budget (400/hour, all agents) and WebSearch budget (200/turn) ran out mid-task, and the sandbox proxy blocks most non-GitHub hosts. Not verified, so left without facts: FAA NAS Status API format/terms, FAA NOTAM API, EUROCONTROL NM B2B and network pages, NOAA GFS/NOMADS, FAA NASR/CIFP, EUROCONTROL airport data, OpenStreetMap terms, CheckWX, AVWX hosted API pricing, OpenSky Zenodo COVID datasets, EUROCONTROL R&D archive registration terms, BTS On-Time Performance, Kaggle datasets, RapidAPI ADS-B Exchange plan table, aviationweather.gov OpenAPI file, AeroAPI and AeroDataBox response schemas.

## Conflicts / judgement calls
- aviationweather.gov example URL is printed as `/api/site/metar?...` on the page read; the OpenAPI file could not be read to confirm the path prefix. Flagged in the survey.
- airplanes.live: API guide allows API use at 1 req/s; site terms ban "automated or non-human means". Treated the API guide as the specific rule and flagged the conflict.
- OpenSky docs say `/flights/departure` interval "must cover more than two days" (likely a typo); not relied on.
- VRS route file naming: `<L>/<AIRLINE>-all.csv` confirmed for UAL, BAW, RPA; a digit-split variant `<AIRLINE>-<digit>.csv` is reported by a third-party PR but `U/UAL-1.csv` returned 404.

## Terms risks found for the current app (see survey Section 0)
- OpenSky REST in a live product needs a written licence (ToS 3(vi)).
- adsbdb route data may not be incorporated into other databases without David J Taylor's permission (affects `adsbdb.jsonl.gz` and hub tables built from it).
- adsb.lol routeset is dead (201 empty); adsblol/api archived 2026-11-19.
- adsb.fi requires a credit and link to its home page in the app.

## Source licences
adsb.lol ODbL 1.0; adsb.fi personal non-commercial; airplanes.live non-commercial; OpenSky non-profit research/education licence; ADS-B Exchange non-commercial; ADSBHub no restrictions (feeders only); adsbdb routes all rights reserved by D. J. Taylor; VRS standing data CC0-1.0; adsb-geoparquet / MrAirspace / ihateflying ODbL 1.0; OpenFlights ODbL; Open-Meteo CC BY 4.0; ECMWF open data CC BY 4.0; OurAirports public domain (secondary statement); traffic MIT; avwx-engine MIT; AeroAPI Personal licence; AeroDataBox per-plan terms.

## Scratch
Raw downloads in /home/claude/scratch/sources/ (READMEs, route CSV samples, manifest, meta.json).
