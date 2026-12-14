#!/usr/bin/env python3
"""Apply the fixes found by the 15% audits (wip/research/_audit/) to the merged tables.

Run after merge.py:  python3 -I apply_audit_fixes.py <wip/research dir>
Every change is listed in _audit/fixes_applied.csv.
"""
import csv, json, os, sys

R = sys.argv[1]
P = lambda *a: os.path.join(R, *a)
csv.field_size_limit(10**8)
LOG = []


def load(fn):
    with open(P(fn), newline='', encoding='utf-8') as f:
        rd = csv.DictReader(f)
        return rd.fieldnames, list(rd)


def save(fn, cols, rows):
    with open(P(fn), 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def setv(table, row, key, col, new, why):
    old = row.get(col, '')
    if old != new:
        row[col] = new
        LOG.append([table, key, col, old, new, why])


# aircraft: engine counts cited to sheets that don't state the count -> blank (audit pattern 1)
cols, rows = load('aircraft_sourced.csv')
blank_eng = {'E170', 'AT45', 'E55P', 'E195', 'E145', 'E135', 'CRJ9', 'AT76', 'AT75', 'AT72', 'AT43', 'AT46', 'DH8D',
             'E45X', 'E50P', 'E550', 'F2TH', 'FA6X', 'G280', 'GA5C', 'GA6C', 'P28A', 'PC12', 'TBM9'}
def cite_for(src, col):
    default = ''
    for seg in src.split(' | '):
        if '=' in seg.split(' ')[0] or ('=' in seg and not seg.startswith('http')):
            cols_, url = seg.split('=', 1)
            if col in [c.strip() for c in cols_.split(',')]:
                return url
        elif not default:
            default = seg
    return default


for r in rows:
    k = r['icao_type']
    if k in blank_eng and r.get('engines') and 'faa.gov' not in cite_for(r.get('source_urls', ''), 'engines'):
        setv('aircraft', r, k, 'engines', '', 'audit: cited sheet names the engine model but not the count; re-cite to FAA JO 7360.1J to refill')
save('aircraft_sourced.csv', cols, rows)

# airlines
cols, rows = load('airlines_sourced.csv')
for r in rows:
    if r['icao'] == 'CFE':
        setv('airlines', r, 'CFE', 'bases', 'LCY; STN; EDI', 'audit: cited page lists Edinburgh too')
    if r['icao'] == 'ARE':
        setv('airlines', r, 'ARE', 'name', 'AIRES S.A. (AEROVIAS DE INTEGRACION REGIONAL S.A.) D/B/A LAN COLOMBIA AIRLINES', 'audit: FAA legal name as cited')
save('airlines_sourced.csv', cols, rows)

# airports: is_hub_for must not list defunct carriers or operating bases (audit pattern 1)
cols, rows = load('airports_sourced.csv')
drop_everywhere = {'NKS': 'Spirit (NKS) ceased operations 2026-05-02',
                   'SWQ': 'iAero ceased operations 2024-04-06',
                   'RPB': 'Wingo lists operating bases, no hubs',
                   'JAT': 'JetSmart lists operating bases, no hubs'}
drop_at = {('CYVR', 'FLE'), ('CYKF', 'FLE'), ('CYWG', 'FLE'), ('CYYC', 'FLE'), ('CYYZ', 'FLE'), ('KAUS', 'SWA')}
for r in rows:
    k = r['icao']
    hubs = [h.strip() for h in (r.get('is_hub_for') or '').split(';') if h.strip()]
    keep = [h for h in hubs if h not in drop_everywhere and (k, h) not in drop_at]
    if keep != hubs:
        why = '; '.join(sorted({drop_everywhere.get(h, 'operating base only, not a hub') for h in hubs if h not in keep}))
        setv('airports', r, k, 'is_hub_for', '; '.join(keep), 'audit: ' + why)
save('airports_sourced.csv', cols, rows)
def paxof(r):
    try:
        return float(r.get('pax_annual') or '')
    except ValueError:
        pass
    try:
        return 2 * float(r.get('us_enplanements') or '')
    except ValueError:
        return None


pax = {r['iata']: paxof(r) for r in rows if r.get('iata') and paxof(r) is not None}

# cities: re-derive main_airport for multi-airport rows with the documented rule (largest pax_annual,
# or 2 x US enplanements); rows with no pax for any serving airport keep their value
cols, rows = load('cities_sourced.csv')
for r in rows:
    try:
        serv = json.loads(r.get('airports_serving') or '[]')
    except ValueError:
        continue
    known = [a for a in serv if a in pax]
    if len(serv) > 1 and known:
        best = max(known, key=lambda a: pax[a])
        if best != r['main_airport']:
            setv('cities', r, r['city'] + ', ' + r['country'], 'main_airport', best,
                 'audit: main airport re-derived as busiest serving airport by pax in airports_sourced.csv')
save('cities_sourced.csv', cols, rows)

# arrivals: transition names entered as entry fixes
arr = json.load(open(P('arrivals.json')))
for apt, name in (('KLAS', 'ENOCH'), ('KIAH', 'LEONA')):
    for s in arr.get(apt, {}).get('stars', []):
        before = len(s.get('entry_fixes', []))
        s['entry_fixes'] = [f for f in s.get('entry_fixes', []) if f.get('fix') != name]
        if len(s['entry_fixes']) != before:
            LOG.append(['arrivals', apt, f"stars/{s.get('name')}/entry_fixes", name, '', 'audit: transition name, its first fix is already listed'])
json.dump(arr, open(P('arrivals.json'), 'w'), indent=1, ensure_ascii=False)

# provenance: carry fixed values, and give year cells their paired value column's source (audit pattern 2)
PAIR = {'pax_year': 'pax_annual', 'movements_year': 'movements_annual', 'cargo_year': 'cargo_tonnes_annual',
        'us_enplanements_year': 'us_enplanements', 'population_year': 'metro_population', 'tourism_year': 'tourism_arrivals_annual'}
fixed = {(l[0], l[1], l[2]): l[4] for l in LOG}
for t in ('aircraft', 'airlines', 'airports'):
    fn = os.path.join('_derived', 'provenance.%s.csv' % t)
    if not os.path.exists(P(fn)):
        continue
    pc, pr = load(fn)
    by = {(r['key'], r['column']): r for r in pr}
    n = 0
    for r in pr:
        if (t, r['key'], r['column']) in fixed:
            r['value'] = fixed[(t, r['key'], r['column'])]
            if not r['value']:
                r['source_url'] = ''
        if r['column'] in PAIR and r['value']:
            src = by.get((r['key'], PAIR[r['column']]))
            if src and src['source_url'] != r['source_url']:
                r['source_url'], r['secondary'] = src['source_url'], src['secondary']
                n += 1
    save(fn, pc, pr)
    print('provenance', t, 'year cells re-pointed', n)

os.makedirs(P('_audit'), exist_ok=True)
if LOG:
  with open(P('_audit', 'fixes_applied.csv'), 'w', newline='') as f:
      w = csv.writer(f)
      w.writerow(['table', 'key', 'column', 'old', 'new', 'why'])
      w.writerows(LOG)
print(len(LOG), 'fixes')
from collections import Counter
print(Counter((l[0], l[2]) for l in LOG))
