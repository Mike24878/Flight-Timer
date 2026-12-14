# Audit: airport_live (airport_live.json)

Auditor: audit-small, 2026-12-14. Cells = channel_id, example_url, embeddable, title of each entry (197 filled cells; key = IATA#index). Sample `_audit/sample.airport_live.csv`: random.Random(20261214), 15% rounded up per column = 31 cells (channel_id 10, example_url 5, embeddable 5, title 11).

## Result
| | cells |
|---|---|
| sampled | 31 |
| checked | 31 |
| ok | 31 |
| wrong | 0 |
| unverifiable | 0 |
| unchecked | 0 |

Error rate = 0 / 31 = 0.0% (95% Wilson 0.0–11.0%). The interval is wide because the table is small.

## Method (32 WebFetch calls; no bulk YouTube access, no RSS, no watch pages)
- example_url / embeddable (YouTube): one oEmbed read per sampled video (`youtube.com/oembed?url=...&format=json`). All return an iframe and an author matching the entry's channel. 3 of 15 oEmbed reads came back as WebFetch stored copies, not fresh: MSY iZRbml7fnXI (2026-10-13), RNO fFl0qD108sk (2026-10-28), LHR SgpSqiMGPiQ (2026-09-23). These match the builder's own "not re-confirmed" list. They were valid at those dates; current status is not proven.
- example_url / embeddable (official pages): DUS and CGN pages re-read. Both are official airport pages with no embedding or terms statement for the webcams, so link-only (`embeddable: false`) is consistent.
- channel_id: the cited @handle channel page was read for each sampled entry. All 10 IDs match the UC… id the page reports. Where a video exists, the oEmbed author_url handle matches the same channel.
- title: titles are the builder's descriptive labels ("Channel - description"), not verbatim YouTube titles. Each was checked against the oEmbed title and/or the channel's own description. Core facts (channel, airport, runway, schedule) match.

## Caveats (not counted as errors)
- oEmbed proves that a video is public and embeddable. It does not prove that it is live now; several example videos have dated titles (ATL 0IA3JF6xT9w "March 25"; MAN or4OrWU0S00 "13th April"; SFO 1BXVRuzhXZ0 "October 24th, 2026").
- Title parentheticals that rest on airportwebcams.net (BOS#1 "live streams per airportwebcams.net", HEL#0 the same) were not re-read at the aggregator. The channel pages confirm the airport but do not state live streaming. LAS#1 "with the Strip in the background" is not in the description read (it says runways 26R & 26L, "the City that never sleeps").
