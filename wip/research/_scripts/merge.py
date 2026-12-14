#!/usr/bin/env python3
"""Merge research part files and cell patches into the final research tables.

Run from anywhere: python3 -I merge.py /home/claude/wt/research/wip/research
Writes final tables in place, plus _derived/provenance.<table>.csv (one row per
filled cell with its cited source) and _derived/merge_log.csv (conflicts and
replacements).
"""
import csv, json, os, re, sys
from collections import OrderedDict

R = sys.argv[1]
P = lambda *a: os.path.join(R, *a)
csv.field_size_limit(10**8)


def read(path):
    with open(path, newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def write(path, rows, cols):
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction='ignore')
        w.writeheader()
        for r in rows:
            w.writerow({c: r.get(c, '') for c in cols})


def src_map(r):
    """column -> url from 'a,b=url | c=url | url' (unprefixed urls apply to all)."""
    m, general = {}, []
    for part in (r.get('source_urls') or '').split(' | '):
        part = part.strip()
        if not part:
            continue
        mm = re.match(r'^([A-Za-z0-9_,;. ]+)=(\S.*)$', part)
        if mm and not mm.group(1).strip().startswith('http'):
            for c in re.split(r'[,;]', mm.group(1)):
                c = c.strip()
                if c:
                    m.setdefault(c, []).append(mm.group(2).strip())
        else:
            general.append(part)
    return m, general


def sec_set(r):
    return {c.strip() for c in re.split(r'[;,]', r.get('secondary_cols') or '') if c.strip()}


LOG = []


def fill(row, col, val, url, secondary, origin, note='', force=False):
    """Apply one sourced cell. Returns action."""
    val = (val or '').strip()
    if val == '':
        return 'skip'
    cur = (row.get(col) or '').strip()
    secs = sec_set(row)
    if cur == val:
        act = 'same'
    elif cur == '':
        act = 'fill'
    elif force or (not secondary and col in secs) or (note and re.search(r'replac|supersed|correct|wrong|outdated|current edition', note, re.I)):
        act = 'replace'
        LOG.append([origin, row.get('_key'), col, cur, val, url, note])
    else:
        LOG.append([origin + ':kept-existing', row.get('_key'), col, cur, val, url, note])
        return 'conflict'
    if act in ('fill', 'replace'):
        row[col] = val
        if secondary:
            secs.add(col)
        else:
            secs.discard(col)
        row['secondary_cols'] = ';'.join(sorted(secs))
        if url:
            s = (row.get('source_urls') or '').strip()
            add = f'{col}={url}'
            if add not in s:
                row['source_urls'] = (s + ' | ' if s else '') + add
    return act


def patches(table):
    out = []
    for fn in sorted(os.listdir(P('_parts'))):
        if fn.startswith('patch.') and fn.endswith('.csv'):
            for p in read(P('_parts', fn)):
                if p.get('table') == table:
                    p['_origin'] = fn
                    out.append(p)
    return out


def apply_patches(rows_by_key, table, cols, keycol):
    stats = {}
    for p in patches(table):
        k = (p.get('key') or '').strip().upper()
        col = (p.get('column') or '').strip()
        if not k or not col:
            continue
        if col not in cols:
            cols.append(col)
        row = rows_by_key.get(k)
        if row is None:
            row = {keycol: k, '_key': k}
            rows_by_key[k] = row
        a = fill(row, col, p.get('value'), p.get('source_url', '').strip(), p.get('secondary', '').strip().upper() == 'Y', p['_origin'], p.get('note', ''))
        stats[a] = stats.get(a, 0) + 1
        if a in ('fill', 'replace') and p.get('as_of') and col in ('fleet_size', 'fleet_by_type', 'hubs', 'bases', 'pax_annual', 'curfew', 'slot_coordinated', 'is_hub_for'):
            ao = row.get('as_of', '')
            tag = f"{col}={p['as_of']}"
            if tag not in ao:
                row['as_of'] = (ao + '; ' if ao else '') + tag
    return stats


def provenance(rows, cols, keycol, table):
    out = []
    for r in rows:
        m, general = src_map(r)
        secs = sec_set(r)
        for c in cols:
            if c in (keycol, 'source_urls', 'secondary_cols', 'as_of', 'row_reason') or not (r.get(c) or '').strip():
                continue
            urls = m.get(c) or general
            out.append({'table': table, 'key': r[keycol], 'column': c, 'value': r[c], 'source_url': ' | '.join(urls), 'secondary': 'Y' if c in secs else 'N'})
    write(P('_derived', f'provenance.{table}.csv'), out, ['table', 'key', 'column', 'value', 'source_url', 'secondary'])
    return out


def finish(rows_by_key, cols, path, keycol, table, order=None):
    rows = list(rows_by_key.values())
    for c in ('source_urls', 'secondary_cols', 'as_of'):
        if c in cols:
            cols.remove(c)
    cols += ['source_urls', 'secondary_cols', 'as_of']
    write(path, rows, cols)
    prov = provenance(rows, cols, keycol, table)
    nonempty = {c: sum(1 for r in rows if (r.get(c) or '').strip()) for c in cols}
    return {'rows': len(rows), 'cells': len(prov), 'fill': nonempty}


report = {}

# ---- aircraft
cols, byk = None, OrderedDict()
for n in (1, 2, 3):
    for r in read(P(f'aircraft_sourced.part{n}.csv')):
        cols = cols or list(r.keys())
        k = r['icao_type'].strip().upper()
        r['_key'] = k
        if k in byk:
            for c, v in r.items():
                if c not in ('source_urls', 'secondary_cols', '_key'):
                    fill(byk[k], c, v, '', c in sec_set(r), f'part{n}-dup')
        else:
            byk[k] = r
cols = list(cols)
report['aircraft_patch'] = apply_patches(byk, 'aircraft', cols, 'icao_type')
report['aircraft'] = finish(byk, cols, P('aircraft_sourced.csv'), 'icao_type', 'aircraft')

# ---- airlines
cols, byk = None, OrderedDict()
for part in ('eu', 'am', 'row'):
    for r in read(P(f'airlines_sourced.part-{part}.csv')):
        cols = cols or list(r.keys())
        k = r['icao'].strip().upper()
        r['_key'] = k
        if not k:
            continue
        if k in byk:
            m, g = src_map(r)
            for c, v in r.items():
                if c not in ('source_urls', 'secondary_cols', 'as_of', '_key', 'icao'):
                    fill(byk[k], c, v, ' | '.join(m.get(c) or g), c in sec_set(r), f'part-{part}-dup')
        else:
            byk[k] = r
cols = list(cols)
report['airlines_patch'] = apply_patches(byk, 'airlines', cols, 'icao')
report['airlines'] = finish(byk, cols, P('airlines_sourced.csv'), 'icao', 'airlines')

# ---- airports
import shutil
if not os.path.exists(P('_parts', 'airports_base.csv')):
    shutil.copy(P('airports_sourced.csv'), P('_parts', 'airports_base.csv'))
base = read(P('_parts', 'airports_base.csv'))
cols = list(base[0].keys())
byk = OrderedDict()
for r in base:
    r['_key'] = r['icao'].strip().upper()
    byk[r['_key']] = r
for extra, name in ((P('_parts', 'airports_traffic.csv'), 'traffic'), (P('_parts', 'airports_ops.csv'), 'ops')):
    for r in read(extra):
        k = r['icao'].strip().upper()
        if not k:
            continue
        row = byk.get(k)
        if row is None:
            row = {'icao': k, 'iata': r.get('iata', ''), '_key': k, 'row_reason': name}
            byk[k] = row
        m, g = src_map(r)
        for c, v in r.items():
            if c in ('icao', 'iata', 'source_urls', 'secondary_cols', 'as_of'):
                continue
            if c not in cols:
                cols.append(c)
            fill(row, c, v, ' | '.join(m.get(c) or g), c in sec_set(r), name)
        if r.get('as_of') and (r.get('pax_annual') or r.get('slot_coordinated')):
            tag = f"{name}={r['as_of']}"
            if tag not in row.get('as_of', ''):
                row['as_of'] = (row.get('as_of', '') + '; ' if row.get('as_of') else '') + tag
report['airports_patch'] = apply_patches(byk, 'airports', cols, 'icao')
report['airports'] = finish(byk, cols, P('airports_sourced.csv'), 'icao', 'airports')

# ---- arrivals.json
def merge_entry(a, b):
    for k, v in b.items():
        if isinstance(v, list):
            have = a.setdefault(k, [])
            seen = {json.dumps(x, sort_keys=True) for x in have}
            names = {(x.get('name') or x.get('fix')) for x in have if isinstance(x, dict)}
            for x in v:
                key = (x.get('name') or x.get('fix')) if isinstance(x, dict) else None
                if json.dumps(x, sort_keys=True) in seen:
                    continue
                if key and key in names and isinstance(x, dict):
                    # same named item: fill missing fields only
                    for y in have:
                        if isinstance(y, dict) and (y.get('name') or y.get('fix')) == key:
                            for kk, vv in x.items():
                                if y.get(kk) in (None, '', []) and vv not in (None, '', []):
                                    y[kk] = vv
                    continue
                have.append(x)
        elif a.get(k) in (None, '', [], {}):
            a[k] = v
    return a


arr = {}
for fn in ('arrivals.us.json', 'arrivals.eu.json', 'arrivals.us.more.json', 'arrivals.eu.more.json'):
    fp = P('_parts', fn)
    if os.path.exists(fp):
        for k, v in json.load(open(fp)).items():
            if k.startswith('_'):
                continue
            arr[k] = merge_entry(arr.setdefault(k, {}), v)
prof = {r['icao']: r for r in read(P('_derived', 'arrival_profiles.csv'))}
for k, e in arr.items():
    p = prof.get(k)
    if p:
        e['typical_altitudes'] = {
            'basis': p.get('basis', "owner's recorded ADS-B"),
            'n_flights': p.get('n_flights'),
            **{f'{d}nm': {q: p.get(f'alt_ft_{q}_at_{d}nm') for q in ('p25', 'p50', 'p75')} for d in (100, 50, 20)},
            'main_arrival_bearings': p.get('main_arrival_bearings'),
            'source': 'wip/research/_derived/arrival_profiles.csv',
        }
json.dump(dict(sorted(arr.items())), open(P('arrivals.json'), 'w'), indent=1, ensure_ascii=False)
report['arrivals'] = {
    'airports': len(arr),
    'with_stars': sum(1 for e in arr.values() if e.get('stars')),
    'with_holds': sum(1 for e in arr.values() if e.get('holding_fixes')),
    'holds_with_coords': sum(1 for e in arr.values() for h in e.get('holding_fixes', []) if isinstance(h, dict) and h.get('lat') not in (None, '', 0)),
    'with_corridors': sum(1 for e in arr.values() if e.get('corridors')),
    'with_systems': sum(1 for e in arr.values() if e.get('systems')),
    'with_altitudes': sum(1 for e in arr.values() if e.get('typical_altitudes')),
}

# ---- airport_live.json
if not os.path.exists(P('_parts', 'airport_live.base.json')):
    shutil.copy(P('airport_live.json'), P('_parts', 'airport_live.base.json'))
live = json.load(open(P('_parts', 'airport_live.base.json')))
more = P('_parts', 'airport_live.more.json')
if os.path.exists(more):
    for k, v in json.load(open(more)).items():
        if k.startswith('_'):
            continue
        have = live.setdefault(k, [])
        for x in v:
            same = [y for y in have if y.get('type') == x.get('type') and (y.get('channel_id') or y.get('url') or y.get('example_url')) == (x.get('channel_id') or x.get('url') or x.get('example_url'))]
            if same:
                for kk, vv in x.items():
                    if kk in ('verified_date', 'example_url', 'embeddable', 'schedule', 'view', 'verified') and vv not in (None, ''):
                        same[0][kk] = vv
            else:
                have.append(x)
json.dump(dict(sorted(live.items())), open(P('airport_live.json'), 'w'), indent=1, ensure_ascii=False)
from collections import Counter
report['airport_live'] = {'airports': len(live), 'entries': sum(len(v) for v in live.values()), 'by_type': dict(Counter(x.get('type') for v in live.values() for x in v))}

write(P('_derived', 'merge_log.csv'), [dict(zip(['origin', 'key', 'column', 'existing', 'patch', 'url', 'note'], l)) for l in LOG], ['origin', 'key', 'column', 'existing', 'patch', 'url', 'note'])
for t in ('aircraft', 'airlines', 'airports'):
    report[t]['fill'] = {c: n for c, n in report[t]['fill'].items()}
json.dump(report, open(P('_derived', 'merge_report.json'), 'w'), indent=1)
print(json.dumps({k: (v if k not in ('aircraft', 'airlines', 'airports') else {'rows': v['rows'], 'cells': v['cells']}) for k, v in report.items()}, indent=1))
