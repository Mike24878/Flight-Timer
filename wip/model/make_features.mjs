// Builds lookup tables for the destination-prediction dataset: data/aircraft.csv, data/airports.csv, data/airlines.csv
// Run:  NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node make_features.mjs
//   env FEAT_CACHE=<dir>  where raw downloads are cached (default: <os tmp>/ft-feat-cache; NOT inside the repo)
//   env REFRESH=1         ignore the cache and download everything again
// Needs: data/{train,val,test}.csv.gz, data/airports_in_labels.csv, ../../site/airports.json,
//        data/routeset.jsonl.gz, data/adsbdb.jsonl.gz, data/flights.json.gz (these last three only for airline hubs).
// Downloads (all via raw.githubusercontent.com, only used as source files):
//   OpenAP aircraft + WRAP        TUDelft-CNS-ATM/openap          LGPL-3.0
//   OurAirports airports/runways  davidmegginson/ourairports-data public domain
//   Natural Earth populated places nvkelso/natural-earth-vector    public domain
//   OpenFlights airlines/routes   jpatokal/openflights            data: ODbL 1.0
import fs from 'fs'
import os from 'os'
import zlib from 'zlib'
import path from 'path'
import { fileURLToPath } from 'url'
import { mergeResearch } from './merge_research.mjs'
const HERE = path.dirname(fileURLToPath(import.meta.url)), D = HERE + '/data/'
const CACHE = process.env.FEAT_CACHE || path.join(os.tmpdir(), 'ft-feat-cache')
fs.mkdirSync(CACHE, { recursive: true })
const RAW = 'https://raw.githubusercontent.com/'
const OPENAP = RAW + 'TUDelft-CNS-ATM/openap/master/openap/data/'

// ---------- helpers ----------
async function get(url, { optional = false } = {}) {
  const f = path.join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_'))
  if (!process.env.REFRESH && fs.existsSync(f)) return fs.readFileSync(f, 'utf8')
  if (!process.env.REFRESH && fs.existsSync(f + '.404')) return null
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) })
  if (r.status === 404 && optional) { fs.writeFileSync(f + '.404', ''); return null }
  if (!r.ok) throw new Error(url + ' -> HTTP ' + r.status)
  const t = await r.text(); fs.writeFileSync(f, t); return t
}
function parseCSV(text, sep = ',') { // handles "quoted, fields" and "" escapes; returns array of arrays
  const rows = []; let row = [], f = '', q = false
  for (let i = 0; i < text.length; i++) { const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c }
    else if (c === '"') q = true
    else if (c === sep) { row.push(f); f = '' }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = '' }
    else if (c !== '\r') f += c }
  if (f || row.length) { row.push(f); rows.push(row) }
  return rows }
const table = text => { const [h, ...r] = parseCSV(text); return r.filter(x => x.length === h.length).map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))) }
const csvCell = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
const writeCSV = (file, cols, rows) => fs.writeFileSync(file, cols.join(',') + '\n' + rows.map(r => cols.map(c => csvCell(r[c])).join(',')).join('\n') + '\n')
const num = v => { if (v == null || v === '' || v === 'null') return null; const n = Number(v); return Number.isFinite(n) ? n : null }
const rd = (v, k = 0) => v == null ? '' : Number(v.toFixed(k))
const readGz = f => zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')
const R = x => x * Math.PI / 180
const km = (la1, lo1, la2, lo2) => 12742 * Math.asin(Math.sqrt(Math.sin(R(la2 - la1) / 2) ** 2 + Math.cos(R(la1)) * Math.cos(R(la2)) * Math.sin(R(lo2 - lo1) / 2) ** 2))

// ---------- dataset rows (only the columns we need) ----------
const rows = []
for (const s of ['train', 'val', 'test']) {
  const [h, ...r] = parseCSV(readGz(D + s + '.csv.gz')); const ix = Object.fromEntries(h.map((k, i) => [k, i]))
  for (const x of r) if (x.length === h.length) rows.push({ split: s, hex: x[ix.hex], callsign: x[ix.callsign], type: x[ix.aircraft_type] })
}
console.log('dataset rows', rows.length)

// ======================================================================
// 1. aircraft.csv  (OpenAP, LGPL-3.0)
// ======================================================================
// tiny YAML reader: top-level keys and one nested level, "# comments" stripped, null -> null
function yaml(text) { const o = {}; let sec = null
  for (let l of text.split('\n')) { l = l.replace(/\s+#.*$/, '').replace(/\s+$/, ''); if (!l.trim()) continue
    const m = l.match(/^(\s*)([^:]+):\s*(.*)$/); if (!m) continue
    const [, ind, k, v] = m
    if (!ind) { if (v === '') { sec = k; o[k] = {} } else { sec = null; o[k] = v } }
    else if (sec) o[sec][k.trim()] = v }
  return o }
// Close variants (same family, same weight class) for types OpenAP has no file for. Every alias row is marked in `based_on`
// and keeps its OWN name; all numbers are the base type's numbers (approximate). Anything else stays uncovered.
const ALIASES = { // type: [OpenAP base type, real name]
  B77L: ['B772', 'Boeing 777-200LR'], A339: ['A333', 'Airbus A330-900'], B78X: ['B789', 'Boeing 787-10'], A35K: ['A359', 'Airbus A350-1000'],
  B762: ['B763', 'Boeing 767-200'], B764: ['B763', 'Boeing 767-400ER'], CRJ7: ['CRJ9', 'Bombardier CRJ700'], CRJX: ['CRJ9', 'Bombardier CRJ1000'] }
const typeCount = new Map(); for (const r of rows) if (r.type) typeCount.set(r.type, (typeCount.get(r.type) || 0) + 1)
const wanted = new Set([...typeCount.keys(), 'A19N A20N A21N A318 A319 A320 A321 A332 A333 A343 A359 A388 B37M B38M B39M B3XM B734 B737 B738 B739 B744 B748 B752 B763 B772 B773 B77W B788 B789 C550 CRJ9 E145 E170 E190 E195 E75L GLF6'].flatMap(s => s.split(' ')))
const aircraft = new Map()
for (const t of [...wanted].sort()) {
  const y = await get(OPENAP + 'aircraft/' + t.toLowerCase() + '.yml', { optional: true }); if (!y) continue
  const a = yaml(y), pax = a.pax || {}, cr = a.cruise || {}, eng = a.engine || {}, w = a.wing || {}
  const wrapTxt = await get(OPENAP + 'wrap/' + t.toLowerCase() + '.txt', { optional: true }); const wrap = {}
  if (wrapTxt) for (const l of wrapTxt.split('\n').slice(1)) { const p = l.trim().split(/\s+/); if (p.length > 8) wrap[p[0]] = num(p[p.length - 5]) } // 'opt' column (typical value)
  aircraft.set(t, { icao_type: t, name: a.aircraft, engines: num(eng.number) ?? '', engine_type: eng.type || '',
    mtow_kg: num(a.mtow) ?? '', mlw_kg: num(a.mlw) ?? '', oew_kg: num(a.oew) ?? '',
    max_fuel_l: num(a.mfc) ?? '',                       // OpenAP "mfc": values match tank volumes in litres (A320 24210, B738 26020, B77W 181300)
    pax_max: num(pax.max) ?? '', pax_typical_low: num(pax.low) ?? '', pax_typical_high: num(pax.high) ?? '',
    range_km: num(cr.range) ?? '',                      // OpenAP cruise.range (km)
    cruise_mach: num(cr.mach) ?? '', cruise_alt_ft: cr.height != null && num(cr.height) != null ? Math.round(num(cr.height) * 3.28084 / 100) * 100 : '',
    ceiling_ft: num(a.ceiling) != null ? Math.round(num(a.ceiling) * 3.28084 / 100) * 100 : '',
    wingspan_m: num(w.span) ?? '',
    wrap_takeoff_dist_m: wrap.to_d_tof != null ? Math.round(wrap.to_d_tof * 1000) : '',      // WRAP typical takeoff distance, km -> m
    wrap_landing_brake_dist_m: wrap.ld_d_brk != null ? Math.round(wrap.ld_d_brk * 1000) : '', // WRAP typical braking distance after touchdown, km -> m (not the full landing distance)
    wrap_touchdown_speed_mps: wrap.ld_v_app ?? '',                                            // WRAP typical touchdown speed, m/s
    based_on: '' })
}
for (const [t, [base, nm]] of Object.entries(ALIASES)) if (!aircraft.has(t) && aircraft.has(base)) aircraft.set(t, { ...aircraft.get(base), icao_type: t, name: nm, based_on: base })
// Hand-entered rows (data/aircraft_manual.csv) for types OpenAP has no file for. OpenAP (and the aliases above) win on conflict.
// range_published_km = manufacturer's published max range; range_km stays OpenAP's typical range (empty for manual rows).
// Published max range for a few OpenAP types (manufacturer figures, from model knowledge); range_km is not touched.
const PUBRANGE = { B738: 5436, B77W: 13649, B789: 14010, B788: 13530, B744: 13450, A359: 15000, A388: 15200, A332: 13450, A333: 11750, A320: 6150 }
for (const [t, v] of Object.entries(PUBRANGE)) if (aircraft.has(t) && !aircraft.get(t).based_on) aircraft.get(t).range_published_km = v
const manualFile = D + 'aircraft_manual.csv'
if (fs.existsSync(manualFile)) for (const m of table(fs.readFileSync(manualFile, 'utf8'))) if (m.icao_type && !aircraft.has(m.icao_type)) aircraft.set(m.icao_type, m)
const ACOLS = ['icao_type', 'name', 'engines', 'engine_type', 'mtow_kg', 'mlw_kg', 'oew_kg', 'max_fuel_l', 'pax_max', 'pax_typical_low', 'pax_typical_high', 'range_km', 'range_published_km', 'cruise_mach', 'cruise_alt_ft', 'ceiling_ft', 'wingspan_m', 'wrap_takeoff_dist_m', 'wrap_landing_brake_dist_m', 'wrap_touchdown_speed_mps', 'based_on', 'source']
writeCSV(D + 'aircraft.csv', ACOLS, [...aircraft.values()].sort((a, b) => a.icao_type < b.icao_type ? -1 : 1))
{ const cov = rows.filter(r => aircraft.has(r.type)), exact = cov.filter(r => !aircraft.get(r.type).based_on)
  console.log(`aircraft.csv: ${aircraft.size} types (${[...aircraft.values()].filter(a => a.based_on).length} aliases); coverage ${(100 * cov.length / rows.length).toFixed(1)}% of rows (${(100 * exact.length / rows.length).toFixed(1)}% exact, no alias); rows with blank type: ${rows.filter(r => !r.type).length}`)
  console.log('top 25 uncovered types:', [...typeCount].filter(([t]) => !aircraft.has(t)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([t, n]) => t + ':' + n).join(' ')) }

// ======================================================================
// 2+3. airports.csv  (OurAirports, public domain) + city population (Natural Earth, public domain)
// ======================================================================
const labels = table(fs.readFileSync(D + 'airports_in_labels.csv', 'utf8'))
const app = JSON.parse(fs.readFileSync(HERE + '/../../site/airports.json', 'utf8')) // [iata, icao, lat, lon, city, name, size, tz]
const want = new Map() // iata -> {code, icao, lat, lon, in_labels, in_app_list}
for (const a of labels) want.set(a.code, { code: a.code, icao: a.icao, lat: num(a.lat), lon: num(a.lon), in_labels: 1, in_app_list: 0 })
for (const a of app) { const w = want.get(a[0]); if (w) w.in_app_list = 1; else want.set(a[0], { code: a[0], icao: a[1], lat: a[2], lon: a[3], in_labels: 0, in_app_list: 1 }) }
const oa = table(await get(RAW + 'davidmegginson/ourairports-data/main/airports.csv'))
const byIata = new Map(), byIcao = new Map()
for (const a of oa) { if (a.iata_code && (!byIata.has(a.iata_code) || a.scheduled_service === 'yes')) byIata.set(a.iata_code, a); for (const k of [a.icao_code, a.gps_code, a.ident]) if (k && !byIcao.has(k)) byIcao.set(k, a) }
const rwy = new Map() // ident -> runways
for (const r of table(await get(RAW + 'davidmegginson/ourairports-data/main/runways.csv'))) { if (!rwy.has(r.airport_ident)) rwy.set(r.airport_ident, []); rwy.get(r.airport_ident).push(r) }
const HARD = /ASP|CON|PEM|BIT|TARM|PAVED|MAC/i
const ne = JSON.parse(await get(RAW + 'nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson')).features.map(f => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const apRows = []
for (const w of want.values()) {
  const o = byIata.get(w.code) || byIcao.get(w.icao); const out = { code: w.code, icao: w.icao, in_labels: w.in_labels, in_app_list: w.in_app_list, oa_match: o ? 1 : 0 }
  let lat = w.lat, lon = w.lon
  if (o) {
    const rs = (rwy.get(o.ident) || []).filter(r => r.closed !== '1'), len = r => num(r.length_ft) || 0
    lat = num(o.latitude_deg); lon = num(o.longitude_deg)
    Object.assign(out, { icao: o.icao_code || o.gps_code || o.ident || w.icao, type: o.type, scheduled_service: o.scheduled_service === 'yes' ? 1 : 0, elevation_ft: num(o.elevation_ft) ?? '',
      municipality: o.municipality, iso_country: o.iso_country, iso_region: o.iso_region,
      n_runways: (rwy.get(o.ident) ? rs.length : ''), longest_runway_ft: rs.length ? Math.max(...rs.map(len)) || '' : '',
      longest_hard_runway_ft: rs.length ? Math.max(0, ...rs.filter(r => HARD.test(r.surface)).map(len)) || '' : '' })
  }
  out.lat = lat ?? ''; out.lon = lon ?? ''
  if (lat != null && lon != null) { // nearest populated place within 50 km, preferring a name match with the municipality
    const mn = norm(o && o.municipality), c = []
    for (const p of ne) { if (Math.abs(p.lat - lat) > 0.5) continue; const d = km(lat, lon, p.lat, p.lon); if (d <= 50) c.push({ p, d, nm: !!mn && (norm(p.name) === mn || norm(p.nameascii) === mn || norm(p.name).includes(mn) || mn.includes(norm(p.name))) && norm(p.name).length > 2 }) }
    c.sort((a, b) => a.d - b.d); const best = c.find(x => x.nm) || c[0]
    if (best) Object.assign(out, { city_name: best.p.name, city_pop_max: best.p.pop_max, city_dist_km: rd(best.d, 1), city_match: best.nm ? 'name' : 'nearest' })
  }
  apRows.push(out) }
const PCOLS = ['code', 'icao', 'type', 'scheduled_service', 'elevation_ft', 'municipality', 'iso_country', 'iso_region', 'n_runways', 'longest_runway_ft', 'longest_hard_runway_ft', 'lat', 'lon', 'city_name', 'city_pop_max', 'city_dist_km', 'city_match', 'in_labels', 'in_app_list', 'oa_match']
writeCSV(D + 'airports.csv', PCOLS, apRows)
{ const n = apRows.length, f = (p, s = apRows) => s.filter(p).length
  const lab = apRows.filter(r => r.in_labels)
  console.log(`airports.csv: ${n} airports (${lab.length} in labels, ${f(r => r.in_app_list)} in app list); OurAirports match ${f(r => r.oa_match)}; with runway data ${f(r => r.longest_runway_ft !== '' && r.longest_runway_ft != null)}`)
  console.log(`city match (<=50 km): all ${f(r => r.city_name)}/${n} = ${(100 * f(r => r.city_name) / n).toFixed(1)}%  (by name ${f(r => r.city_match === 'name')}, nearest only ${f(r => r.city_match === 'nearest')}); labels-only ${f(r => r.city_name, lab)}/${lab.length}`)
  const cnt = new Map(); for (const r of rows) cnt.set(r.label, 1) }

// ======================================================================
// 4. airlines.csv  (OpenFlights names, ODbL; hubs from route databases only; fleet from train split)
// ======================================================================
const al3 = cs => { const a = (cs || '').slice(0, 3); return /^[A-Z]{3}$/.test(a) ? a : null }
const airlines = new Set(rows.map(r => al3(r.callsign)).filter(Boolean))
const ofAl = parseCSV(await get(RAW + 'jpatokal/openflights/master/data/airlines.dat')).filter(r => r.length >= 8).map(r => r.map(v => v === '\\N' ? '' : v))
const ofBy = new Map(), ofById = new Map() // icao -> best record (active first)
for (const r of ofAl) { const o = { id: r[0], name: r[1], iata: r[3], icao: r[4], callsign: r[5], country: r[6], active: r[7] }; ofById.set(o.id, o)
  if (/^[A-Z]{3}$/.test(o.icao)) { const c = ofBy.get(o.icao); if (!c || (c.active !== 'Y' && o.active === 'Y')) ofBy.set(o.icao, o) } }
// routes per airline: set of undirected "A-B" strings (3-letter IATA codes only). Recorded sources first (adsbdb / adsb.lol route sets / flights.json db field).
const live = new Map(), old = new Map(), addR = (m, al, a, b) => { if (!al || !/^[A-Z]{3}$/.test(a || '') || !/^[A-Z]{3}$/.test(b || '') || a === b) return; if (!m.has(al)) m.set(al, new Set()); m.get(al).add(a < b ? a + '-' + b : b + '-' + a) }
const jl = f => readGz(D + f).split('\n').filter(Boolean).map(l => JSON.parse(l))
const seenRoute = {}; for (const r of jl('adsbdb.jsonl.gz')) if (r.o) addR(live, al3(r.cs), r.o, r.d)
for (const r of jl('routeset.jsonl.gz')) if (r.aps) for (let i = 0; i + 1 < r.aps.length; i++) addR(live, al3(r.cs), r.aps[i][0], r.aps[i + 1][0])
for (const f of JSON.parse(readGz(D + 'flights.json.gz'))) if (f.db) addR(live, al3(f.cs), f.db.o, f.db.d) // NOT f.land / f.takeoff: those are what we observed (the labels)
for (const r of parseCSV(await get(RAW + 'jpatokal/openflights/master/data/routes.dat'))) { const o = ofById.get(r[1]); if (o && o.icao) addR(old, o.icao, r[2], r[4]) }
const MIN_LIVE = 5 // fewer distinct recorded routes than this -> fall back to OpenFlights routes.dat (2014) when it has more
function hubs(set) { const c = new Map(); for (const k of set) for (const a of k.split('-')) c.set(a, (c.get(a) || 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([a, n]) => [a, rd(n / set.size, 3)]) }
// fleet seen: distinct hex per airline in the train split only
const fleet = new Map(), ftypes = new Map()
for (const r of rows) { if (r.split !== 'train') continue; const a = al3(r.callsign); if (!a) continue
  if (!fleet.has(a)) { fleet.set(a, new Set()); ftypes.set(a, new Map()) } fleet.get(a).add(r.hex)
  if (r.type) { const m = ftypes.get(a); if (!m.has(r.type)) m.set(r.type, new Set()); m.get(r.type).add(r.hex) } }
const alRows = [...airlines].sort().map(a => { const o = ofBy.get(a) || {}, L = live.get(a), O = old.get(a)
  const useOld = (!L || L.size < MIN_LIVE) && O && O.size > (L ? L.size : 0), set = useOld ? O : L, h = set ? hubs(set) : []
  const r = { icao: a, name: o.name || '', iata: o.iata || '', radio_callsign: o.callsign || '', country: o.country || '', active: o.active || '',
    n_routes: set ? set.size : '', hubs_source: set ? (useOld ? 'openflights_2014' : 'recorded_route_dbs') : '' }
  for (let i = 0; i < 3; i++) { r['hub' + (i + 1)] = h[i] ? h[i][0] : ''; r['hub' + (i + 1) + '_share'] = h[i] ? h[i][1] : '' }
  r.fleet_seen = fleet.has(a) ? fleet.get(a).size : 0
  r.fleet_seen_types = fleet.has(a) ? [...ftypes.get(a)].sort((x, y) => y[1].size - x[1].size || (x[0] < y[0] ? -1 : 1)).slice(0, 3).map(x => x[0]).join('|') : ''
  return r })
writeCSV(D + 'airlines.csv', ['icao', 'name', 'iata', 'radio_callsign', 'country', 'active', 'n_routes', 'hubs_source', 'hub1', 'hub1_share', 'hub2', 'hub2_share', 'hub3', 'hub3_share', 'fleet_seen', 'fleet_seen_types'], alRows)
{ const by = new Map(alRows.map(r => [r.icao, r])), named = new Set(alRows.filter(r => r.name).map(r => r.icao)), hubd = new Set(alRows.filter(r => r.hub1).map(r => r.icao))
  const share = s => (100 * rows.filter(r => s.has(al3(r.callsign))).length / rows.length).toFixed(1)
  console.log(`airlines.csv: ${alRows.length} airlines; named ${named.size}; with hub ${hubd.size} (${alRows.filter(r => r.hubs_source === 'openflights_2014').length} from OpenFlights 2014 routes)`)
  console.log(`rows: airline in table ${(100 * rows.filter(r => al3(r.callsign)).length / rows.length).toFixed(1)}%, named ${share(named)}%, has >=1 hub ${share(hubd)}%, hub from recorded dbs only ${share(new Set(alRows.filter(r => r.hubs_source === 'recorded_route_dbs').map(r => r.icao)))}%`) }

// Last step: merge the sourced research tables (../research/*_sourced.csv) into the three tables just written.
mergeResearch()
