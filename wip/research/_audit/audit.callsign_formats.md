# Audit: callsign_formats (callsign_formats.csv)

Auditor: audit-small, 2026-12-14. Sample: `_audit/sample.callsign_formats.csv`, random.Random(20261214), 15% (rounded up) per column over the 6 data columns iata, uses_alphanumeric, pattern_examples, numeric_rule, recoverable, evidence_n (889 filled cells). `notes` (free text with published-source quotes), source_urls, secondary_cols and as_of are excluded.

## Result
| | cells |
|---|---|
| sampled | 136 |
| checked | 136 |
| ok | 136 |
| wrong | 0 |
| unverifiable | 0 |
| unchecked | 0 |

Error rate = 0 / 136 = 0.0% (95% Wilson 0.0–2.75%).

## Method
- Owner-data cells (uses_alphanumeric, pattern_examples, numeric_rule, recoverable, evidence_n; 120 cells): recomputed with my own script (`/home/claude/scratch/audit-small-bin/cs.py`, not the builder's) from `sweeps.jsonl.gz`, `sweeps2.jsonl.gz`, `sweeps3.jsonl.gz`. Airline-style callsign = 3 letters + an ID that starts with a digit, at most 7 characters. This gives 985 prefixes and 18,699 distinct callsigns, the same totals as the builder's notes and `_derived/callsign_stats.csv`.
  - evidence_n = distinct callsigns per prefix. Also checked for all 160 rows (not only the sample): 0 mismatches.
  - numeric_rule: parsed every figure (numeric range, "x of y are 4-digit", leading-digit counts, shape counts, "at most N digits before the letters", mixed-row range) and compared each with the recomputation. All match.
  - pattern_examples: every example callsign exists in the sweeps.
  - uses_alphanumeric / recoverable: re-derived from recomputed counts with the builder's own stated thresholds (never / sometimes < 0.5 / mostly >= 0.5; blank if n < 10 with no letters; mostly -> N, never/sometimes -> partial). These thresholds are the builder's definitions, not a published standard; the audit only confirms they were applied as stated.
- iata (16 cells, marked secondary): re-downloaded OpenFlights `airlines.dat` from the cited raw.githubusercontent.com URL. All 16 match an OpenFlights row for that ICAO code.

## By column / primary vs secondary
All columns 0 wrong (iata 16, the other five 24 each). Secondary (iata): 0/16. Owner data: 0/120.

## Caveats and patterns
- iata is faithful to OpenFlights, but OpenFlights is stale for some codes. In the sample: VJA -> J7 is an OpenFlights row named "ValueJet" with active=N; ATN 8C, TAY 3V and FDX FX are also active=N rows. These cells are "ok" against the cited source, but the source itself may not describe the current operator of the ICAO code. Not re-sourced here (no primary source read). The builder's notes already list ROU, PDT, VJA, OCN, TAY, BOX, ASI, EAI as stale names; their iata values deserve a primary-source check too.
- EJA has two OpenFlights rows (iata blank/inactive and 1I/active); the table took the active one.
- No web-cited cells fell into the sample (published-source facts live only in the excluded `notes` column).
