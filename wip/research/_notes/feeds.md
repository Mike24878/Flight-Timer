# feeds: airport_live.json (helper "feeds", 2026-12-13)

## Output
`airport_live.json`, keyed by IATA code: 17 airports, 27 entries (26 video, 0 audio, 1 link).
Airports: AMS, ATL, FNC, JFK, LAS, LAX, LHR, MAN, MIA, MSY, ORD, RDU, RNO, SEA, SFO, SXM, ZRH.
14 of these are label airports (AMS ATL JFK LAS LAX LHR MAN MIA MSY ORD RDU SEA SFO ZRH).
Carolina Aviation is listed under both ATL and RDU.

## How each video entry was verified
- Channel ID: read from the YouTube channel page (externalId, or the RSS feed's channel_id), fetched with WebFetch. One exception: L.A FLIGHTS (UC7WAqB7dyv1t8jKunD-8krA) comes from a search-result URL youtube.com/channel/UC7WAqB7dyv1t8jKunD-8krA titled "L.A FLIGHTS - YouTube". Its name matches the oEmbed author_name.
- Live stream of that airport: a live or recent live video whose title names the airport. I checked it with YouTube oEmbed (https://www.youtube.com/oembed?url=<watch url>&format=json). The returned author_name and author_url match the channel.
- embeddable=true: oEmbed returned an iframe. LIVE LAX (UCwzHn7MOuoc8b3auamOoXqA) has only its channel description ("live plane spotting at LAX"). I found no video for it, so example_url and embeddable are null.
- Several oEmbed and channel answers were WebFetch "stored copies" (retrieved Sept to Nov 2026). They are not live reads of 2026-12-13, so I did not confirm that the streams are running today. verified_date is the date I checked, not proof the stream is live now.
- schedule: "24/7" only where the stream title says LIVE 24/7, or (MAN, Manchester Airliners Live) where the channel states its schedule. Dated or per-session streams are "usual hours". It is blank where nothing says.

## Caveats for the app
- Multi-stream channels: Flightradar24 (UCcGI_kXwKl_QhyW9jK_8gIA) runs 24/7 cams at SXM, LAS, RNO and MSY at the same time, and Big Jet TV runs a 24/7 cam plus shows. Cruise Ships Live mostly streams Haulover Inlet boats. AIRLINE VIDEOS moves between LAX, SFO, JFK and ORD. For these, `embed/live_stream?channel=` may show the wrong stream, so prefer the video ID (embed/<videoId>). The 24/7 video IDs can change when a stream restarts.
- Streams titled "with ATC" (AirlineVideosLive+ LAX, Cruise Ships Live MIA, Madeira, The Curious Spotter) carry ATC audio inside YouTube. I did not check who licenses that audio.
- terms: no channel states embed terms. Each entry says "YouTube Terms of Service; embedding via YouTube player only".

## Audio
None. I found no provider that explicitly allows third-party embedding of live ATC audio within the time I had.

## LiveATC.net
The fetcher refused it. liveatc.net/legal/ and liveatc.net/search/?icao=fll and ?icao=KLAX all failed with client_error, and curl is blocked by this session's proxy. A stored copy of the FAQ has no text about embedding or rebroadcast. Following the rules, I stopped using the site, so no LiveATC "link" entries are included. They can be added later once someone confirms the pages.

## Link
Zurich Airport official webcams: https://www.flughafen-zuerich.ch/en/passengers/experience/experiences/webcams
Six cams: Dock E Midfield 1/2, Dock B, Hangar (RWY16 take-offs), Operation Center (RWY28 touchdowns), Snapshot Dock E RWY16. The page shows "© 2026 Zurich Airport Ltd." and states no embedding permission, so it is listed as a link only.

## Excluded
- Toronto Pearson YYZ LIVE (UCOO7YAPDkQQ5msq8skd_2QQ): Flightradar24 map plus ATC audio, not a camera. Its channel says it switches to KEWR/KSFO when CYYZ ATC is down.
- Radar/"plane tracking & ATC" streams (LHR M6eCnjRiRLw, SFO/ATL tracking): not cameras.
- Mr. Gaucho (LAX, Feb 2026): one stream seen, channel page not checked.
- ACE Lanzarote "Airport LIVE 24/7" (NtbquzembC8) and LAS new feed (3a4dRftiJ9Y): oEmbed returned no author, so the channel is unconfirmed.
- MKE (F5hPeFy1Ks4): oEmbed failed.

## Not covered (budget ran out)
The shared WebSearch budget (200 calls per turn) and WebFetch budget (400 per hour) ran out mid-task. These were never checked:
- FRA, CDG, MAD, LCY, ZQN, GIB, SBH, TGU, MDW, BUR, SAN, SKG, BOS, DCA, CLT, DFW, YYZ, YVR, NRT/HND, HKG, SYD
- most of the top-100 US/EU list and the rest of the 450 label airports
- official webcam pages other than Zurich

Candidate URLs already found but not verified:
- ATL: 0IA3JF6xT9w, z4FbYd6W4q0
- SFO: 6V3-E_E-Jss, YNt_A708NJ4
- ORD: x-8ZJCAG27s, y58iyEyLCe8
- JFK: GC7J40yoYkE (TWA Hotel)
- AMS: Joe Adam channel UCK55q-7SjiqlONJuCF-qHgg, h-Sn_tWUsp8
- SXM: SHOWME Caribbean UCRjMuOBDCfSsCNIe2p0_tdg
- LAS: channel @LASVEGASAIRPORTLIVE
- Luftra Aviation @LuftraAI/streams (24/7 multi-airport)
