# Data sources survey for Flight Timer (live app + destination/ETA model)

As of 2026-12-13. Author: research helper "sources".
Every fact below has a link. Where a cell says "not stated", the cited page does not say. Where a source is listed under "Not verified", this session could not read it (the shared web-fetch and web-search budgets ran out, and the sandbox proxy blocks most hosts). Nothing there is filled from memory.

Verdict key: **Yes** = a free personal app may use it as described. **Yes with conditions** = allowed if the listed conditions are met. **No** = not allowed or not practical for this app.

---

## 0. Terms alerts for what the app already uses (read first)

1. **OpenSky REST API in a live app needs a written licence.** OpenSky's terms, Section 3(vi): "The REST API is provided for non-profit research and educational use only. Use of the REST API in any operational capacity — including but not limited to integration into a live product, service, or automated system — requires a written license from OpenSky Network, regardless of the entity's non-profit status." The app calls `opensky-network.org/api` for tracks/states. The docs also say: "we may block AWS and other hyperscalers due to generalized abuse from these IPs." Sources: https://opensky-network.org/about/terms-of-use , https://openskynetwork.github.io/opensky-api , https://raw.githubusercontent.com/openskynetwork/opensky-api/master/README.md
2. **adsbdb route data may not be put into other databases.** The adsbdb README credits the routes and says: "The flight route data is the work of David Taylor, Edinburgh and Jim Mason, Glasgow, and may not be copied, published, or incorporated into other databases without the explicit permission of David J Taylor, Edinburgh." The owner's `adsbdb.jsonl.gz` collection, and the hub tables built from it (`wip/model/DATA.md` line 117), are such a database. Live per-flight lookups are a different matter from storing them. Source: https://raw.githubusercontent.com/mrjackwills/adsbdb/main/README.md
3. **adsb.lol's routeset API is gone.** The app's own code says `/api/0/routeset` "now answers 201 with an empty body" and moved to `vrs-standing-data.adsb.lol` (file `netlify/functions/routeset.mts`). Another project reports the same: "adsb.lol's /api/0/routeset now answers 201 with an empty body". The `adsblol/api` repo "was archived by the owner on Nov 19, 2026." Sources: https://github.com/troylairson/air/pull/14 , https://github.com/adsblol/api
4. **adsb.fi requires a visible credit.** "adsb.fi open data is for personal, non-commercial use only... You must cite adsb.fi and include a link to our home page." Source: https://raw.githubusercontent.com/adsbfi/opendata/main/README.md
5. **Open-Meteo and adsb.lol need attribution.** Open-Meteo data is CC BY 4.0; adsb.lol data is ODbL 1.0. Sources below.

---

## 1. Live ADS-B

| Source | What / URL | Licence and key terms (quoted) | Rate limits | Coverage / freshness | Cost | Personal app? | Destination / ETA value |
|---|---|---|---|---|---|---|---|
| **adsb.lol** | Community ADS-B aggregator API. Base `https://api.adsb.lol`, docs `/docs`. | "license: ODbL 1.0"; "the API is available to everyone." Feeders' data is CC0. No other API terms on the page. | "no key: 500 requests/day per IP"; free request-form key 1,000/day; feeder 7,200/day; "over quota returns 429 with Retry-After"; daily window "aligned to the Unix epoch, not a midnight reset". | Volunteer receivers worldwide (density varies, see adsb-geoparquet caveats). | Free tiers; sponsor plans "up to 360,000/day". | **Yes with conditions**: ODbL attribution; 500/day per IP without a key. | Live position/speed/altitude for the followed plane; same network feeds the open archives in Section 8. |
| **adsb.fi** | Open data API. Base `https://opendata.adsb.fi/api/`; `/v2/hex/[hex]`, `/v2/callsign/[cs]`, `/v3/lat/[lat]/lon/[lon]/dist/[dist]` (≤250 NM). "compatible with ADSBexchange v2 API". | "personal, non-commercial use only. You may not license, sell, rent, or lease any part of the data"; "You must cite adsb.fi and include a link to our home page." | "public endpoints are rate limited to 1 request per second"; 4xx responses "count toward the limit". | Not stated. | Free. | **Yes with conditions**: credit + link in the app, 1 req/s. | Same as above (redundant live feed). |
| **airplanes.live** | REST API `http://api.airplanes.live/v2/` with `/hex`, `/callsign`, `/reg`, `/type`, `/squawk`, `/point/[lat]/[lon]/[radius]` (≤250 nm). | API guide: "No SLA No Uptime Guarantee Non-Commercial Use". Site terms: "solely for your personal, non-commercial use or internal business purpose"; the same terms also say "you will not access the Services through automated or non-human means". The guide says "Access does not currently require a feeder. That might change in the future." | "rate limited to 1 request per second." | Not stated. | Free REST API; paid plans $25–$750/month (Explorer/Surveyor "No commercial use"). | **Yes with conditions**: non-commercial, 1 req/s. The website terms' ban on automated access conflicts with the published API guide; the API guide is the specific document. | Redundant live feed. |
| **OpenSky Network (live)** | REST API `/states/all`, `/tracks`, `/flights/*`. OAuth2 client credentials only ("Basic authentication ... is no longer accepted"). | Section 1: licence "solely for the purpose of non-profit research and non-profit education". Section 3(vi): live product needs "a written license" (see Section 0). | Credits per day: anonymous 400, standard user 4,000, active feeder 8,000. Anonymous time resolution 10 s. | Worldwide; `/tracks` "is purely experimental"; flights endpoints "batch-updated nightly". "Routes, ADS-C and MLAT data are currently not available through the REST API." | Free (research). | **No** for the live app without a written licence. | Tracks give the flown path; no routes. |
| **ADS-B Exchange (Community API)** | Via RapidAPI ("ADS-B Exchange Personal Use Aircraft Data API through RapidAPI"). | "built for non-commercial use"; "commercial (for profit or non-profit organization) use requires written authorization"; "No bulk resale or redistribution is permitted". | "10,000 requests" per month. | "500ms updates". | "$10/mo" (RapidAPI plan pages could not be read). | **Yes with conditions**: paid, non-commercial. Adds little over the three free feeds. | Redundant live feed. |
| **ADSBHub** | Raw SBS (port 30003 format) TCP feed at `data.adsbhub.org:5002`. | "Every ADSBHub user has to share data feed at least one ADS-B station." "There are no restrictions on how the users will use the data." | Not stated. | Depends on feeders. | Free, but you must run a receiver. | **No** (practically): needs your own receiver and a TCP client; a Worker/PWA cannot hold a raw TCP stream. | Only if the owner runs a receiver. |
| **FlyItalyADSB** (other) | API with free key by email. | Per its own comparison page: commercial use allowed on every plan, including Free. | Free: 30 req/min, 300,000/month (per the same page). | Not checked. | Free tier; paid from €9/month. | **Yes with conditions** (secondary source: vendor's own comparison page). | Redundant live feed. |

Sources: https://www.adsb.lol/docs/open-data/api/ , https://www.adsb.lol/docs/privacy-license , https://raw.githubusercontent.com/adsbfi/opendata/main/README.md , https://airplanes.live/api-guide , https://airplanes.live/terms-of-use/ , https://airplanes.live/api-plans/ , https://openskynetwork.github.io/opensky-api/rest.html , https://opensky-network.org/about/terms-of-use , https://www.adsbexchange.com/api-lite/ , https://adsbexchange.com/?p=19798 , https://support.adsbexchange.com/hc/en-us/articles/37363886073613 , https://www.adsbhub.org/howtogetdata.php , https://flyitalyadsb.com/en/dati/confronto/

---

## 2. Callsign → route databases

| Source | What / URL | Licence and key terms | Limits | Freshness / quality | Cost | Personal app? | Destination / ETA value |
|---|---|---|---|---|---|---|---|
| **adsbdb** (already used) | `GET https://api.adsbdb.com/v0/callsign/[CALLSIGN]` → `response.flightroute.{callsign, airline{...}, origin{icao_code, iata_code, latitude, longitude, ...}, destination{...}}`; some have `midpoint`. Unknown → 404 `{"response":"unknown callsign"}`. | Route data "may not be copied, published, or incorporated into other databases without the explicit permission of David J Taylor, Edinburgh." | Not stated in README. | Not stated. | Free. | **Yes with conditions**: live lookups only; do not store/republish the routes without permission. | Planned O/D: strongest single prior for the destination model. |
| **VRS standing data** (already used via adsb.lol mirror) | GitHub `vradarserver/standing-data`. Route files: `https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01/<first letter>/<AIRLINE>-all.csv` (checked: `U/UAL-all.csv` 7,013 lines, `B/BAW-all.csv` 4,428, `R/RPA-all.csv` 1,761). Header: `Callsign,Code,Number,AirlineCode,AirportCodes`; e.g. `BAW1,BAW,1,BAW,EGLL-KJFK`, multi-leg `RPA4388,RPA,4388,RPA,KJFK-KCVG-KJFK`. Files start with a UTF-8 BOM. Airports: `airports/schema-01/E/EG.csv` with `Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet`. | **CC0-1.0** (LICENSE file). "CSV files built from the aviation data submitted by Virtual Radar Server users". | GitHub raw: no published limit found; response had `cache-control: max-age=300`, `access-control-allow-origin: *`. | Crowd-edited; issue #14 (2026-11-22) lists 59 outdated and 104 missing Istanbul callsigns after the 2026-10-25 winter schedule change, no maintainer reply visible. | Free. | **Yes.** CC0, CORS open. | Same as adsbdb but can be bulk-loaded and stored legally. Staleness after schedule changes is the main weakness. |
| **adsb.lol routeset** | `POST /api/0/routeset` (old). | ODbL (API). | — | "now answers 201 with an empty body"; repo archived 2026-11-19. | — | **No** (dead). | — |
| **adsb-geoparquet** (Shane98c) – observed routes | Daily GeoParquet of every flight in adsb.lol's archive: `callsign`, `departure_airport`, `arrival_airport`, `departure_seen`/`arrival_seen` (`ground`, `low`, `scheduled`, `none`), times, simplified path. Manifest: `https://github.com/Shane98c/adsb-geoparquet/releases/download/manifest/manifest.json`. CORS mirror: `https://adsb.flyovercountry.app/flights/date=YYYY-MM-DD/flights.parquet` (README: "any page can read, with range requests"). | **ODbL 1.0**: "If you publish a database made from it, share it under the same licence and credit adsb.lol." | GitHub release downloads (no CORS per README); mirror for browsers. | 1,396 daily files, 2023-02-16 to 2026-12-12 (manifest read 2026-12-13). Day 2026-12-12: 155,519 flights, 69.2% with both airports, built 2026-12-13T05:38Z. Airports are inferred ("will sometimes be wrong or missing"); `scheduled` ends come from VRS, so filter on `ground`/`low` for an independent route. | Free. | **Yes with conditions**: ODbL attribution + share-alike for any route table you publish from it. | Fresh *observed* O/D per callsign (catches schedule changes VRS misses); see shortlist. |
| **MrAirspace aircraft-flight-schedules** | Quarterly Parquet of flights extracted from adsb.lol, with origin/destination airports and `Route_Validation_Based_on_Callsign` (VRS lookup). | ODbL ("concerns the datasets available under the releases section"). | — | Quarterly from 2024; "approx. 10-15+ million flights" per quarter; README shows an "Update Q4 2026" note. | Free. | **Yes with conditions** (ODbL). | Training and callsign→route statistics; too coarse (quarterly) for live use. |
| **ihateflying-opendata** (psients) | Daily `flights-YYYY-MM-DD.jsonl.gz` per airline leg: `cs`, `org`, `dst` (IATA), `tk`/`ld` (takeoff/landing seen), `oq`/`dq` quality, `t0`/`t1`. | Data ODbL 1.0, code MIT. | — | From 2023-02-16; "Only airline-format callsigns". | Free. | **Yes with conditions** (ODbL). | Alternative to adsb-geoparquet with explicit assignment-quality fields. |
| **airframesio/data** | Centralised aviation reference data for Airframes/ACARS projects. Route content not confirmed. | Non-commercial use "allowed & encouraged"; commercial "not allowed without financial compensation". | — | Not checked. | Free (non-commercial). | **Yes with conditions** if it has route data (not confirmed). | Unknown. |
| **OpenFlights routes.dat** (already used as fallback) | `https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat` (airline, airline id, source, source id, dest, dest id, codeshare, stops, equipment). | ODbL (`data/LICENSE`). | — | Owner's DATA.md calls it "very old, from 2014". No callsign field (airline–airport pairs only). | Free. | **Yes with conditions** (ODbL). | Weak airline-level prior only. |
| **OpenSky routes** | — | — | — | REST docs: "Routes ... are currently not available through the REST API." | — | **No**. | — |
| **fastCRW "vrs-routes"** (other) | Paid wrapper: `GET /v1/data/vrs-routes/route-by-callsign`, "1 credit", data CC0. | — | — | Same VRS data. | Credits. | Not needed: read VRS directly. | — |

Sources: https://raw.githubusercontent.com/mrjackwills/adsbdb/main/README.md , https://raw.githubusercontent.com/vradarserver/standing-data/main/README.md , https://raw.githubusercontent.com/vradarserver/standing-data/main/LICENSE , route CSVs above (fetched 2026-12-13), https://github.com/vradarserver/standing-data/issues/14 , https://github.com/troylairson/air/pull/14 , https://github.com/adsblol/api , https://raw.githubusercontent.com/Shane98c/adsb-geoparquet/main/README.md , https://github.com/Shane98c/adsb-geoparquet/releases/download/v2026-12-12/meta.json , https://raw.githubusercontent.com/MrAirspace/aircraft-flight-schedules/main/README.md , https://raw.githubusercontent.com/psients/ihateflying-opendata/main/README.md , https://github.com/airframesio/data , https://raw.githubusercontent.com/jpatokal/openflights/master/data/LICENSE , https://fastcrw.com/pergamon/vrs-routes , https://openskynetwork.github.io/opensky-api/rest.html

---

## 3. Schedule / flight-status data (gives planned O/D and scheduled/estimated times)

| Source | Key terms | Price (published) | Limits | Personal app? | Destination / ETA value |
|---|---|---|---|---|---|
| **FlightAware AeroAPI – Personal** | Licence: "solely for Licensee's personal, home, recreational, or academic uses"; may not use "in furtherance of any business"; may not "Store AeroAPI data in raw format ... longer than thirty (30) days"; "Derivative Works may be stored in perpetuity"; research credit "Contains AeroAPI data © FlightAware LLC [year]". No clause on ML training. | "No minimum"; "up to $5 free per month, or $10 free per month for ADS-B feeders". `GET /flights/{ident}` "$0.005/result set" (1 set = 15 records); `/schedules/{date_start}/{date_end}` $0.020; `/flights/{id}/route` $0.010. Personal excludes Historical Flight Data. | "10 result sets/minute". | **Yes with conditions**: personal use, raw data ≤30 days, key kept in the Worker. | Authoritative origin/destination + scheduled/estimated times for the one followed flight; ~1,000 `/flights/{ident}` calls/month inside the $5 credit (5 / 0.005). |
| AeroAPI Standard / Premium | Business / B2C use. | $100/month and $1,000/month minimums. | 5 and 100 result sets/s. | Not needed. | — |
| **AeroDataBox** | FAQ: "you can never make permanent copies of our data"; store up to 7 days; attribution needed only on free/trial plans. RapidAPI/API.Market Basic: "Commercial Use: Not allowed", "Attribution: Required". | RapidAPI Basic "Free forever", 400 units/month; Pro $8 (5,000 units). API.Market Pro $7.50. Direct: Free "subject to data contribution"; Starter $19 (40,000 units). Units per call: Tier 1 = 1, Tier 2 = 2, Tier 3 = 6; flight status by number on a date is Tier 2. | RapidAPI Basic: "1 request / second. Additional limit of 1000 requests / hour." | **Yes with conditions**: free Basic is non-commercial, needs credit, ≤7-day cache; ≈200 status lookups/month. | Paths: `GET /flights/{searchBy}/{searchParam}` (nearest date) and `/flights/{searchBy}/{searchParam}/{dateLocal}`; `searchBy` includes `CallSign`, `Number`, `Reg`, `Icao24`. Scheduled/revised times help ETA. Response schema not read this session. |
| **AviationStack** | Free plan "Non-Commercial Use", "100 Requests"; free plan lacks "Airline Routes", "Flight Schedules", "Historical Flights". | Basic $49.99/month (10,000 requests, commercial). | Free `/timetable`, `/flightsfuture`: "1 request every 60 seconds" (2025-08-19). | **Yes with conditions** but free tier too small (100/month). | Real-time flight status. |
| **Aviation Edge** | First month discounted, then "renew monthly at the regular price ($299, $599, or $1499)". | Developer $7 first month (30,000 calls) then $299. | — | **No** (cost after month one). | Routes + schedules APIs. |
| **FlightLabs (goflightlabs)** | No commercial-use statement on pricing page. | Starter $24.99 (4,000 calls) up to Elite $499.99; trial "7-day trial for FREE or up to 50 requests". | Starter "10 req./10 sec." | **No** (no lasting free tier). | Flight status/schedules. |
| **OAG Flight Info API** | Trial: "Your trial lasts for 14 days and has a limit of 100 hits." | Quote only (no price on the page read). | "maximum number of returned flights within one API call is 100." | **No** (trial only). | Gold-standard schedules. |
| **Cirium (FlightStats) Flex APIs** | Evaluation: "free for a 30-day trial", "Maximum 20,000 total (lifetime)". | Commercial usage-based; prices not on the page read; custom = quote only. | — | **No** (trial only). | Schedules + status. |
| **Airline / airport feeds** | atmdata.github.io lists developer APIs (key required) from Schiphol, Avinor, Dubai, Finavia, Luxembourg, Hamburg, Hong Kong, Münster/Osnabrück, Swedavia, and machine-readable cargo schedules (AA Cargo, IndiGo, ITA, Lufthansa Cargo, SIA Cargo, SpiceJet, United Cargo). Terms not checked. | Not checked. | — | Unverified. | Airport-specific arrival boards (scheduled/estimated). |

Sources: https://flightaware.com/commercial/aeroapi/ , https://www.flightaware.com/commercial/aeroapi/AeroAPI_Personal_License_Jul2026_v2.pdf , https://aerodatabox.com/pricing , https://aerodatabox.com/faq , https://aerodatabox.com/flight-history , https://api.market/blog/aedbx/aerodatabox/aerodatabox-flight-data-api-tutorial , https://apis.io/apis/aerodatabox/aerodatabox-flight-api-api/ , https://aviationstack.com/pricing , https://docs.apilayer.com/changelog/docs/aviationstack , https://aviation-edge.com/premium/ , https://www.goflightlabs.com/ , https://www.oag.com/knowledge/how-long-does-the-free-trial-last-and-how-much-data-can-i-return , https://developer.flightstats.com/getting-started/ , https://atmdata.github.io/sources

---

## 4. Winds aloft

| Source | Terms | Limits | Coverage / freshness | Cost | Personal app? | ETA value |
|---|---|---|---|---|---|---|
| **Open-Meteo** (already used) | "Free for non-commercial use with data under Attribution 4.0 International (CC BY 4.0)"; "No API key required, CORS supported". | "If your application exceeds 10'000 requests per day, please contact us." | Combines regional and global models; servers in Europe and North America. | Free (non-commercial). | **Yes with conditions**: CC BY credit, ≤10,000/day. | Wind component along track → ground-speed forecast for ETA. |
| **ECMWF open data** | "By downloading data from the ECMWF open data dataset, you agree to the terms: Attribution 4.0 International (CC BY 4.0)." | "limited to 500 simultaneous connections"; mirrored on AWS, Azure, Google Cloud. | 0.25° (IFS 0.1°); pressure levels 1000…10 hPa incl. 300, 250, 200 (u, v, t, gh); HRES 00/12 UTC to 240 h; "available between 7 and 9 hours after the forecast starting date". | Free. | **Yes with conditions** (CC BY), but GRIB2 needs a server-side decoder; Open-Meteo already serves this kind of data. | Same as above; useful for offline training features (historical winds at the flight's time). |
| **NOAA GFS (NOMADS)** | Not verified this session. | — | — | — | Unverified. | — |
| **aviationweather.gov winds/temps aloft** | Product table: "Legacy wind/temp tables", United States, text format; data page `https://aviationweather.gov/data/windtemp/`. API usage terms as in Section 7. | 100 requests/minute (site-wide). | US only. | Free. | **Yes with conditions** (see Section 7 rules). | Coarse US station winds; Open-Meteo is easier. |

Sources: https://raw.githubusercontent.com/open-meteo/open-meteo/main/README.md , https://raw.githubusercontent.com/ecmwf/ecmwf-opendata/main/README.md , https://aviationweather.gov/data/api/

---

## 5. Airport and runway data

| Source | Terms | Freshness | Personal app? | Value |
|---|---|---|---|---|
| **OurAirports** (already used) | Public domain (as stated by adsb-geoparquet and the owner's DATA.md; the ourairports.com licence page could not be read this session). | "Open-data downloads for OurAirports, updated daily"; files incl. `runways.csv`, `airport-frequencies.csv` at `https://davidmegginson.github.io/ourairports-data/`. | **Yes**. | Runway ends/headings → final-approach alignment as a strong late-flight destination cue. |
| **VRS standing-data airports** | CC0. | Crowd-edited. | **Yes**. | Same codes as the VRS route files (join key). |
| **FAA NASR / CIFP**, **EUROCONTROL** airport data, **OpenStreetMap** (Overpass) | Not verified this session (hosts blocked, budgets exhausted). atmdata lists the Overpass API for gates/runways/parking, terms not stated there. | — | Unverified. | Runways, procedures (approach fixes). |

Sources: https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/README.md , https://raw.githubusercontent.com/Shane98c/adsb-geoparquet/main/README.md , https://atmdata.github.io/sources

---

## 6. NOTAMs, airport delays, ground stops

| Source | Status of this survey |
|---|---|
| FAA NAS Status (`https://nasstatus.faa.gov/api/airport-status-information`, given in the brief) | Not verified: host blocked by the sandbox and fetch budget exhausted. Check format, terms, rate limits before use. ETA value: ground delay programs / ground stops shift arrival times at US airports. |
| FAA NOTAM API (`api.faa.gov`, key required per brief) | Not verified this session. |
| EUROCONTROL NM B2B (restricted) / public network situation pages | Not verified. atmdata says the EUROCONTROL homepage shows "Current network state, including regulation information"; access terms not stated there. |
| FAA SWIM | atmdata: "Live data feed ... You may apply for access." |

Source: https://atmdata.github.io/sources

---

## 7. METAR / TAF

**aviationweather.gov Data API** (NOAA Aviation Weather Center). Rules quoted from https://aviationweather.gov/data/api/ :
- "This service facilitates machine-to-machine access to aviation weather information."
- "**Please keep requests limited in scope and frequency.**"
- User-Agent: "Set a custom user agent to prevent automated filtering inadvertently blocking valid traffic."
- Rate limit: "All requests are rate limited to 100 requests per minute." "Exceeding request limits will result in access being blocked." Guidelines: "Wait between consecutive requests — maximum 100 requests per minute."
- "Most endpoints return a maximum of 400 entries (please consider using cache files for larger requests)."
- "Undocumented query parameter requests are restricted and will result in an error."
- Example request as printed on the page: `https://aviationweather.gov/api/site/metar?ids=KMCI&format=json`. OpenAPI spec: `https://aviationweather.gov/data/schema/openapi.yaml` (could not be read this session; check the exact path prefix there before coding).
- Cache files (gzipped, current data refreshed once a minute, stations daily): `https://aviationweather.gov/data/cache/metars.cache.csv.gz`, `metars.cache.xml.gz`, `tafs.cache.xml.gz`, `stations.cache.json.gz`, and others.
- Verdict: **Yes with conditions** (custom User-Agent, ≤100 req/min; prefer one cache-file fetch per minute in the Worker over per-airport calls). A licence/terms page beyond these lines was not read.
- ETA value: destination wind, visibility and ceiling → runway in use and approach delays; TAF for arrival-time weather.

| Other | Status |
|---|---|
| AVWX | `avwx-engine` Python library is MIT (parses METAR/TAF). Hosted API pricing not verified. |
| CheckWX | Not verified this session. |
| Iowa Environmental Mesonet (METAR history) | URL `https://mesonet.agron.iastate.edu/request/download.phtml` (atmdata); terms not stated there. Useful for training (weather at arrival time). |
| Ogimet | `http://www.ogimet.com/index.phtml.en` (atmdata); terms not stated. |

Sources: https://aviationweather.gov/data/api/ , https://raw.githubusercontent.com/avwx-rest/avwx-engine/main/README.md , https://atmdata.github.io/sources

---

## 8. Historical flight data for training

| Source | What | Access / licence | Coverage | Personal use? | Training value |
|---|---|---|---|---|---|
| **adsb-geoparquet** | One row per flight: callsign, airline, O/D airports with how found, times, simplified timed path (`geometry`, `line_times`, `line_alt_ft`), pointer to full trace. ~60 MB/day. | ODbL 1.0; public GitHub releases + CORS mirror. | Daily 2023-02-16 → 2026-12-12 (1,396 days). | **Yes with conditions** (ODbL attribution/share-alike). | **Best fit**: labelled trajectories (path → arrival airport) at scale, plus durations for ETA. Use rows with `arrival_seen` in (`ground`,`low`) as labels. |
| **adsb.lol globe_history** | Raw readsb traces, one file per aircraft per day; ~3–4 GB/day tarball; `globe_history_2026` repo states "(2233 GiB)". | ODbL 1.0. | Since 2023-02-16 (per adsb-geoparquet). | **Yes with conditions**. | Full-resolution positions when the simplified path is not enough. |
| **MrAirspace aircraft-flight-schedules** | Quarterly flights with O/D, from adsb.lol. | ODbL. | 2024 onward. | **Yes with conditions**. | Route frequency priors per callsign/airline/aircraft. |
| **ihateflying-opendata** | Daily airline legs + paths, with assignment quality. | ODbL. | From 2023-02-16. | **Yes with conditions**. | Cleaner airline-only labels. |
| **OpenSky historical (Trino)** | `flights_data4` (since 2016), `state_vectors_data4` (since 2013). | Free for "university-affiliated researchers, governmental organisations, and aviation authorities"; others need a licence; application reviewed. Limits: 2 concurrent queries, 30 min max, 100 GB scan limit. | Worldwide. | **No** unless the owner qualifies through his university and applies; licence is research-only. | Large, clean flight tables. |
| **OpenSky Zenodo datasets** (COVID flight list) | Not verified this session. One Zenodo record (6325961) carries OpenSky's "General Terms of Use & Data License Agreement" (non-profit research/education; per a summary of Section 4, users must delete all copies once the research ends). | — | — | Check per record. | — |
| **EUROCONTROL Aviation Data for Research** | Per atmdata: flights for departures/arrivals in EUROCONTROL states, "two-year delay, covering only March, June, September, and December"; access requested on the website. Registration terms not read. | — | Europe. | Unverified. | Flight plans vs actual. |
| **ADS-B Exchange historical** | "Complete data from the 1st of each month are made available free of charge"; "No bulk resale or redistribution". | — | Worldwide. | **Yes with conditions** (personal; check its terms). | One day per month of raw data. |
| **traffic** (xoolive) | Python library for trajectories; parses OpenSky and EUROCONTROL DDR data. | MIT. | — | **Yes** (tool, not data). | Feature engineering (resampling, phase detection, landing-runway detection). |
| **BTS On-Time Performance**, **Kaggle** datasets | Not verified this session. atmdata lists BTS T-100 Segment only. | — | — | Unverified. | US scheduled vs actual times (ETA). |

Sources: https://raw.githubusercontent.com/Shane98c/adsb-geoparquet/main/README.md , https://github.com/Shane98c/adsb-geoparquet/releases/download/manifest/manifest.json , https://www.adsb.lol/docs/open-data/historical , https://raw.githubusercontent.com/adsblol/globe_history_2026/main/README.md , https://raw.githubusercontent.com/MrAirspace/aircraft-flight-schedules/main/README.md , https://raw.githubusercontent.com/psients/ihateflying-opendata/main/README.md , https://openskynetwork.github.io/opensky-api/trino.html , https://zenodo.org/records/6325961/files/LICENSE.txt?download=1 , https://atmdata.github.io/sources , https://adsbexchange.com/?p=19798 , https://raw.githubusercontent.com/xoolive/traffic/master/readme.md , https://raw.githubusercontent.com/xoolive/traffic/master/license.md

---

## 9. Ranked shortlist

### 9.1 Callsign → route candidates to add beyond adsbdb

**1. Observed-route table built from adsb-geoparquet (ODbL, free, fresh).**
- Why: VRS (the app's current second source) is crowd-edited and lags schedule changes (issue #14). adsb-geoparquet records where each callsign *actually* departed and landed each day, built about 5.5 h after the UTC day ends (2026-12-12 built 2026-12-13T05:38Z).
- Input: `https://adsb.flyovercountry.app/flights/date=YYYY-MM-DD/flights.parquet` (CORS, range requests) or GitHub `https://github.com/Shane98c/adsb-geoparquet/releases/download/vYYYY-MM-DD/flights.parquet` (no CORS). Day list: `manifest.json` (above).
- Columns to read: `callsign`, `departure_airport`, `arrival_airport`, `departure_seen`, `arrival_seen`, `departure_time`, `arrival_time`. Use only `seen` in (`ground`,`low`) so the table is independent of VRS.
- Build: offline (script or scheduled job), last 7–14 days → `callsign → [{origin, dest, n_days, last_seen}]`, published as one static JSON in the site. A Worker should not parse Parquet per request. No auth. No published rate limit.
- Conditions: ODbL. Credit "adsb.lol contributors" (the dataset's own attribution string: "Derived from the adsb.lol globe_history archive, (c) adsb.lol contributors. Airlines and scheduled routes: VRS standing data (CC0). Airports: OurAirports (public domain).") and publish the derived table under ODbL.
- Limits: only flights adsb.lol receivers saw; airports "inferred and will sometimes be wrong or missing".

**2. FlightAware AeroAPI Personal, for the one flight being followed (authoritative, includes ETA).**
- Endpoint: `GET /flights/{ident}` at $0.005 per result set; Personal tier has no minimum and "up to $5 free per month" (≈1,000 calls). Rate limit 10 result sets/minute.
- Auth: API key (call from the Cloudflare Worker, never from the PWA). Exact base URL, header name and response schema: read the OpenAPI file `https://www.flightaware.com/commercial/aeroapi/resources/aeroapi-openapi.yml` (blocked in this sandbox; not verified here). CORS: not checked; route through the Worker anyway.
- Conditions: personal use only; raw responses ≤30 days; derivatives may be kept.
- Alternative if the owner will not add a card: **AeroDataBox via RapidAPI Basic** (free, 400 units/month, flight status Tier 2 = 2 units, 1 req/s and 1,000/hour, non-commercial, attribution required, cache ≤7 days). Paths `GET /flights/CallSign/{callsign}` and `/flights/CallSign/{callsign}/{dateLocal}` per the `searchBy` list on aerodatabox.com; host/header names and response schema must be read from `doc.aerodatabox.com` (not readable this session).

Keep VRS (CC0) as the bulk fallback, preferably read straight from `raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01/<L>/<AIRLINE>-all.csv` (CORS `*`, checked) as well as the adsb.lol mirror.

### 9.2 Best free historical data for training
1. **adsb-geoparquet** (ODbL): 1,396 days of per-flight rows with timed paths and observed arrival airports; ~155k flights/day; directly gives (partial trajectory → arrival airport) and (time remaining) labels.
2. **adsb.lol globe_history** (ODbL): raw traces behind it, for full-resolution features.
3. **ihateflying-opendata / MrAirspace** (ODbL): cross-checks and route-frequency priors.
OpenSky Trino is better curated but needs an approved university-research account and is research-only.
