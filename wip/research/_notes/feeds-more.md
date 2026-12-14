# feeds-more: airport_live.more.json (helper "feeds-more", 2026-12-13)

## Output
`_parts/airport_live.more.json`, same format as `airport_live.json`, keyed by IATA. 41 airports, 60 entries:
- 19 re-confirmations (`"reconfirmation": true`, same channel_id, verified_date 2026-12-13) of existing entries.
- 41 new entries (37 video, 4 link) at 28 airports not in airport_live.json, plus new channels at AMS, ATL, JFK, LAS, SFO, SXM, MAN, DUB.
- New airports: BOS CGN CLT DEN DFW DUB DUS FLL FRA HAM HEL HND HNL LCY LGW LIS LTN MEL MSP MUC NRT PHX SBH STN STR SYD YVR ZQN (21 of them are label airports).

Extra fields in new entries (the lead can drop them on merge):
- `verification`: how strong the evidence is.
  - `video_oembed` (3): a fresh oEmbed read of a video whose title names the airport; author matches; iframe returned. Same standard as airport_live.json.
  - `channel_description_only` (20): channel ID and the channel's own About text name the airport and live streams. No video ID was readable, so `example_url` and `embeddable` are null.
  - `channel_description_plus_aggregator` (11) and `channel_name_plus_aggregator` (3): the channel's own text does not tie it to the airport (or to live streaming) clearly enough. The tie also rests on airportwebcams.net (secondary). These have `verified: false`.
  - `official_page` (4): official airport webcam pages (ZQN, HAM, DUS, CGN), type `link`, `embeddable: false`.
- `note`: what exactly was read, stored-copy dates, caveats.

## Method and limits
- oEmbed: `https://www.youtube.com/oembed?url=<watch url>&format=json` via WebFetch. curl to youtube.com is blocked by this session's proxy (403). watch pages redirect to a Google bot check (google.com/sorry), so I stopped using watch pages. The channel RSS feed is robots-disallowed. `oembed?url=.../channel/<id>/live` fails (client_error). So, for most channels, I could not read a video list, and I could not find new video IDs.
- Channel IDs come from the channel page (WebFetch of youtube.com/@handle), which reports the UC… id.
- WebSearch was unusable for the whole task: the shared per-turn budget was already used up (checked at 20:03, 20:16 and 22:03). Discovery therefore relied on airportwebcams.net. It is a secondary directory that says it does not own the cameras. I used it only to find channel handles and official pages, then read each channel or official page myself.
- WebFetch use: about 60 calls in 20:02–21:00, 59 in 21:03–21:10, and about 50 in 22:03–22:12 (budget 60/hour).
- oEmbed confirms that a video is public and embeddable. It does not show whether a channel is live right now.

## Re-confirmations (fresh oEmbed on 2026-12-13)
AMS (AMS LIVE, Euro Aviation TV), ATL (Center of Aviation, Carolina Aviation), RDU (Carolina Aviation, same ATL video), JFK (Planes & Friends, AIRLINE VIDEOS), LAS (FR24 V7_orOtu-oo), LAX (AIRLINE VIDEOS, title dated 2026-12-11; L.A FLIGHTS, dated 2026-06-24), MAN (Airliners Live, Simon Lowe), MIA (Cruise Ships Live), ORD (The Curious Spotter), SEA (Beaker & Honeydew), SFO (AIRLINE VIDEOS, dated 2026-10-24; SF FLIGHTS via a different video YNt_A708NJ4), SXM (FR24 2IQmpCXbOmM). ZRH official page re-read fresh.

NOT re-confirmed: WebFetch returned only stored copies (Sept–Nov 2026), so these are still unconfirmed for December:
- FNC Madeira WgKgF9JnvbE (2026-10-11)
- LHR Big Jet TV uDBYuEV4zjI (2026-11-09) and Little & Great Adventures SgpSqiMGPiQ (2026-09-23)
- MSY FR24 iZRbml7fnXI (2026-10-13)
- RNO FR24 fFl0qD108sk (2026-10-28)
- LAX AirlineVideosLive+ n4I0d44oBEs (2026-10-12)
- ORD AIRLINE VIDEOS keb0s_LrCGc (2026-10-01)
- SFO SF FLIGHTS old video DGhiAwfEejw (2026-10-01). Superseded by the YNt_A708NJ4 re-confirmation.
- LAX "LIVE LAX" UCwzHn7MOuoc8b3auamOoXqA: still no video.

## Corrections to feeds.md
- AMS candidate h-Sn_tWUsp8 belongs to **Airflybest** (UCnmbG6HblWF_hkIu-ki6xAQ), not the "Joe Adam" channel.
- JFK TWA Hotel video GC7J40yoYkE belongs to **Reverse Ops** (UCKcDyXwWIlVRa_7XNWXyYFQ). That channel is based at Honolulu (PHNL) and streams three times a week, so I also added an HNL entry.
- Luftra Aviation (UClONWXOnZqm8lPKTNqvi2og): the channel describes a 24/7 SFO camera with ATC audio, not a multi-airport stream.
- Other candidates confirmed: ATL 0IA3JF6xT9w is L.A FLIGHTS (fresh). ATL z4FbYd6W4q0 is Carolina Aviation (stored only). SFO 6V3-E_E-Jss is AIRLINE VIDEOS. SFO YNt_A708NJ4 is SF FLIGHTS. ORD x-8ZJCAG27s is The Curious Spotter (fresh). ORD y58iyEyLCe8 is The Curious Spotter (stored). LAS @LASVEGASAIRPORTLIVE is UCYDCnc3YBEqxfuhvQ4rxqSA. SXM SHOWME Caribbean is multi-island.

## Best new candidates for one-airport/24/7 embedding (need a video ID next)
- SFO Luftra Aviation: 24/7 by its own description.
- LAS LAS Vegas Airport LIVE: single airport.
- MSP MNCam: interactive cam, "24/7" in keywords only.
- Single-airport channels that stream at usual hours: FRA (Planespotter-Rhein-Main, One and More Aviation), MUC (Frank Aviation), DFW (Runway DFW), CLT (Sierra Bravo TV), DUB (DubJet), STR (Flughafen Live), YVR (JetFlix, Thursdays 09:00 Pacific).
- Rotating channels (embed by video ID only): SDTV Live (London airports), RankUpAviation (LCY/STN), sola channel (HND/NRT), ThePlaneSpotter, Reverse Ops, L.A FLIGHTS, Macc Aviation.

## Official webcam pages (link only, no embedding permission stated)
- ZQN queenstownairport.co.nz: 5 cams, near-live stills. Stored copy, date unknown.
- HAM hamburg-airport.de: 4 cams, 15-min delay, HLS.
- DUS dus.com: 5 cams.
- CGN koeln-bonn-airport.de: aprons, HLS from 1000eyes.de.
- Unreadable: Istanbul istairport.com live stream page (ROBOTS_UNREACHABLE twice, so I stopped). Munich, Stuttgart and NAV CANADA MetCam pages failed or came back as an empty app shell. Vienna Panomax: operator not confirmed, so skipped.

## Audio / LiveATC
LiveATC was tried once (search/?icao=KDFW) and returned client_error, so it was skipped as the brief says. No audio entries.

## Targets with nothing usable found
CDG, MAD, BCN, IST (official page unreadable), GIB (only third-party off-airport cams: meteogib, earthtv, alcaidesa), TGU, MDW (EarthCam/StreamTimeLive search pages only), BUR, SAN (only off-airport and rotating channels), DCA (TV skycam), IAH, MCO, YYZ (streamers not checked; earlier exclusion still stands), HKG, SIN, DXB, DOH (aggregator gives only YouTube search links). With WebSearch unavailable, these need a later pass.

Skipped after checking (not airport-specific or wrong): @SkyOpslive (roaming weather), @Fluggesellschaft (news), @temporarywindow, @morrowaviation (archive), @JerseyJoe50 (game shows; the aggregator was wrong), @spottingvideos (keywords only), @knightairmedia, @caliplanes (no named airport), @piphastings6734 (live not stated), @AirportsLiveTV (worldwide), @SanDiegoWebCam (bay cams), Charlie FURUSHO NRT Base is included only as unverified.

## Sources and terms
- YouTube channel pages and oEmbed (YouTube Terms of Service; embedding via the YouTube player only).
- airportwebcams.net: secondary directory, read page by page.
- Official airport pages: queenstownairport.co.nz, hamburg-airport.de, dus.com, koeln-bonn-airport.de, flughafen-zuerich.ch.
- Fetch log: /home/claude/scratch/feeds-more/log.tsv. Build scripts are in /home/claude/scratch/feeds-more-bin/.
