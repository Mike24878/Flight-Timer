# _notes/literature.md

## What I produced
- `wip/research/literature_review.md`: 34 papers in 4 groups.
  - A, destination prediction (aircraft, ships, cars): 6
  - B, ETA and landing time: 15
  - C, neural trajectory prediction (LSTM, transformer, graph, diffusion, flow matching, VAE, LLM): 11
  - D, route and destination priors: 2
- The file ends with a synthesis on features, baselines and pitfalls, tied to DATA.md (188k rows, 450 classes, split by aircraft), and next steps in a standard and a "25% harder" list.
- Every entry links to a page that I opened and read during this session.
  - 3 entries are marked "(abstract only)": B4 Dhief 2020, B11 Wells 2023, B15 Basturk & Cetek 2021.
  - B10 (Wesely 2021) is a slide deck whose result values were only in charts, so no paired numbers are given.
  - D2 is a vendor white paper (Aireon), labelled as not peer reviewed.

## Sources and terms
- Open-access full texts:
  - arXiv preprints, under arXiv licences per paper.
  - MDPI Engineering Proceedings, CC BY.
  - Journal of Supercomputing 2024, CC BY 4.0 per Crossref.
  - EJTIR and JOAS (TU Delft OPEN, open access).
  - SESAR Innovation Days PDF.
  - Author or institution copies: umd.edu, erichorvitz.com, hyan46.github.io, zhaw.ch, a-star.edu.sg, tu-dresden.de, polyu.edu.hk, AMS conference site.
  - NASA NTRS (public).
  - Aireon white paper (public PDF).
- Metadata checks: api.crossref.org for the Silvestre 2024 volume and pages and the Figuet 2026 volume and DOI; the CityU scholars page for the Zhu & Li journal reference; the A*STAR record for the Yin 2023 venue and DOI; ouci.dntb.gov.ua for the Silvestre 2024 title.
- Only individual pages were read. Nothing was bulk-downloaded, and no paywalled text was used: the Aeronautical Journal entry is abstract only.

## Refusals and limits (not worked around)
- hal.science / hal-enac.archives-ouvertes.fr and uvadoc.uva.es returned an Anubis bot-check page. I stopped using both.
  - This blocked the full text of Dhief et al. 2020 (ICRAT), which is now abstract only from the Adelaide record.
  - It also blocked many ENAC and EUROCONTROL papers that are hosted on HAL.
- My curl calls to export.arxiv.org and api.semanticscholar.org were refused by the session proxy (403), so I used WebSearch and WebFetch instead.
- The WebFetch budget for the session ran out (400 fetches per hour, shared by all agents), and the WebSearch budget ran out too. Collection stopped at 34 papers.

## Conflicts and inconsistencies (reported in the review, not resolved by guessing)
- Silvestre 2021: the conclusion's 126.55 s does not match Table 2's 128.16 s.
- Silvestre 2024: MAE/RMSE are given as 2.65/4.30 (abstract), 2.5/4.25 (conclusion) and 2.65/4.29 (discussion). I used the abstract's values.
- Huang 2025 (FTT): the stated MAE gain of 7.1% does not match the table's 6.8%.
- FlightPatchNet: the LSTM row has altitude MAE greater than RMSE, which is impossible.
- Jourdan 2021: the abstract says "2 h" ahead and the introduction says "3 h".
- Kim et al. 2025: a 6 s landing-time MAE. I flagged possible window leakage; this is my judgement, not the authors' claim.

## Known gaps
- No dedicated aircraft destination-classification paper with a neural network and a by-aircraft split was found. A1 (Random Forest) is the closest.
- The vessel destination paper "AIS data driven general vessel destination prediction" (Zhang et al., TR-C 2020) was not reached before the search budget ran out.
- Not read in full: Shi et al. 2020 constrained LSTM (IEEE T-ITS, DOI 10.1109/TITS.2020.3004807) and Xu et al. 2021 Social-LSTM (Aerospace 8(4):115). The numeric results were not on the pages I could read, so both were left out of the count.
- The Zhu & Li 2021 DOI was not shown on the CityU page, so it is left blank. The Pang 2023 TR-C volume is not verified.
- Numbers were extracted with a summarizing fetch tool. Check headline figures against the papers' tables before quoting them.
