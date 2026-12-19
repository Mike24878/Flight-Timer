// Builds train/val/test CSVs for "guess the destination airport" from recorded live sweeps.
// Run: node make_dataset.mjs     (reads data/sweeps*.jsonl.gz, ../../site/airports.json)
// Label logic reused from the ground-truth builder (gt.mjs / gt2.mjs): the label is the airport where the plane
// was FIRST seen landing in its own track (low, descending, heading at an airport within ~35 nm, see destAt).
// Features use only fixes at or before the row's moment (past 5 min for heading average / turn rate).
import fs from 'fs'
import zlib from 'zlib'
import readline from 'readline'
import path from 'path'
import { fileURLToPath } from 'url'
const HERE = path.dirname(fileURLToPath(import.meta.url)), D = HERE + '/data/'
const AIRPORTS = HERE + '/../../site/airports.json'
const STEP_MIN = Number(process.env.STEP_MIN || 0) // 0 = keep every fix; else at most one row per STEP_MIN per plane
const MAX_MB = 45, MIN_TO_LAND = 2 // largest split file in MB before rows are thinned (GitHub warns at 50 MB per file)

// ---- geo helpers (same as gt.mjs) ----
const R = x => x * Math.PI / 180
const gcd = (a, b) => 2 * Math.asin(Math.sqrt(Math.sin(R(b[1] - a[1]) / 2) ** 2 + Math.cos(R(a[1])) * Math.cos(R(b[1])) * Math.sin(R(b[0] - a[0]) / 2) ** 2)) * 3440.065
const brg = (a, b) => { const y = Math.sin(R(b[0] - a[0])) * Math.cos(R(b[1])), x = Math.cos(R(a[1])) * Math.sin(R(b[1])) - Math.sin(R(a[1])) * Math.cos(R(b[1])) * Math.cos(R(b[0] - a[0])); return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 }
const ang = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }
const sdiff = (a, b) => ((b - a + 540) % 360) - 180 // signed shortest turn a->b
const APR = JSON.parse(fs.readFileSync(AIRPORTS, 'utf8'))
// airport elevation (ft) from data/airports.csv (OurAirports), so landing and takeoff gates use height above the airport, not above sea level
const csvRow = l => { const o = []; let v = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { v += '"'; i++ } else q = false } else v += ch } else if (ch === '"') q = true; else if (ch === ',') { o.push(v); v = '' } else v += ch } o.push(v); return o }
const ELEV = new Map(); if (!fs.existsSync(D + 'airports.csv')) console.error('WARNING: data/airports.csv missing: airport elevations unknown (run make_features.mjs, then this again)'); else { const L = fs.readFileSync(D + 'airports.csv', 'utf8').split('\n'), H = csvRow(L[0]), ic = H.indexOf('code'), ie = H.indexOf('elevation_ft'); for (const l of L.slice(1)) { if (!l) continue; const r = csvRow(l), e = Number(r[ie]); if (r[ic] && r[ie] !== '' && Number.isFinite(e)) ELEV.set(r[ic], e) } }
const APS = APR.map(([c, icao, la, lo, city, name, t]) => ({ c, icao, city, name, ll: [lo, la], big: t === 'l', el: ELEV.get(c) || 0 }))
const EL_MAX = Math.max(0, ...APS.map(a => a.el)) // highest airport: the cheap pre-check before the per-airport gate
const near = (q, nm) => APS.filter(a => Math.abs(a.ll[1] - q[1]) < nm / 55 && gcd(q, a.ll) < nm)
function destAt(f) { if (!(f.rate < -300 && f.alt > 0 && f.alt < 7000 + EL_MAX && f.gs > 100 && f.trk != null)) return null; const q = [f.lon, f.lat]; let best = null, bs = 1e9
  for (const a of near(q, Math.min(35, f.alt / 250 + 10))) { const h = f.alt - a.el, d = gcd(q, a.ll), off = ang(f.trk, brg(q, a.ll)); if (!(h < 7000) || off > (d < 8 ? 60 : 25) || h > d * (a.big ? 500 : 300) + (a.big ? 2500 : 1000)) continue; const s = d * (1 + off / 15) * (a.big ? 1 : 3); if (s < bs) { bs = s; best = a } } return best }
function origAt(f) { if (!(f.rate > 500 && f.alt > 0 && f.alt < 10000 + EL_MAX && f.trk != null)) return null; const q = [f.lon, f.lat]; let best = null, bs = 1e9
  for (const a of near(q, 25)) { const h = f.alt - a.el, d = gcd(q, a.ll), off = d < 3 ? 0 : ang(f.trk, brg(a.ll, q)); if (!(h < 10000) || off > 60 || h > d * (a.big ? 700 : 400) + (a.big ? 3000 : 1500)) continue; const s = d * (1 + off / 30) * (a.big ? 1 : 3); if (s < bs) { bs = s; best = a } } return best }

// ---- read sweeps into tracks (as conv.mjs: key hex+callsign, airline-style callsigns only, fixes >=20 s apart) ----
const AL = /^[A-Z]{3}\d/
const tr = new Map()
// every recording in data/: sweeps.jsonl.gz, sweeps2.jsonl.gz, ... (in number order, so tracks are read oldest first)
const SWEEPS = fs.readdirSync(D).filter(f => /^sweeps\d*\.jsonl\.gz$/.test(f)).sort((a, b) => (+a.match(/\d+/)?.[0] || 1) - (+b.match(/\d+/)?.[0] || 1))
console.error('recordings:', SWEEPS.join(' '))
for (const f of SWEEPS) {
  for await (const l of readline.createInterface({ input: fs.createReadStream(D + f).pipe(zlib.createGunzip()) })) {
    if (!l) continue
    for (const a of JSON.parse(l).ac) {
      const [t, hex, cs0, lat, lon, alt, gs, trk, rate, type] = a, cs = (cs0 || '').trim()
      if (!hex || lat == null || !AL.test(cs)) continue
      const T = t * 1000
      let s = tr.get(hex + cs); if (s && T - s.fx[s.fx.length - 1].t > 45 * 60e3) { tr.set(hex + cs + '#' + T, s); s = null } // a gap >45 min = a different flight: within a recording a plane is seen every ~75 s, and between recordings (as little as 1 h 46 min apart) it may have landed and flown another leg unseen
      if (!s) tr.set(hex + cs, s = { hex, cs, type, fx: [] })
      if (!s.fx.length || s.fx[s.fx.length - 1].t < T - 20e3) s.fx.push({ t: T, lon, lat, alt, gs, trk, rate: rate || 0 })
    }
  }
}
for (const s of tr.values()) s.fx.sort((a, b) => a.t - b.t)

// ---- label planes ----
const CONFIRM_NM = Number(process.env.CONFIRM_NM || 10), drop = { unconfirmed: 0, elsewhere: 0, local: 0 }
const planes = []
for (const s of tr.values()) {
  const F = s.fx; if (F.length < 3) continue
  let j = -1, A = null, j0 = -1
  for (let k = 0; k < F.length; k++) if (destAt(F[k])) { j0 = j = k; for (let m = j + 1; m < F.length && F[m].t - F[j].t < 20 * 60e3; m++) if (destAt(F[m])) j = m; A = destAt(F[j]); break }
  if (!A) continue // never seen landing -> excluded
  // confirmed: some approach fix matched to this airport came within CONFIRM_NM of it (labels made further out, e.g. when a recording ends, are wrong ~1 in 5)
  let dmin = 1e9; for (let k = j0; k <= j; k++) { const a = destAt(F[k]); if (a && a.c === A.c) dmin = Math.min(dmin, gcd([F[k].lon, F[k].lat], A.ll)) }
  if (dmin > CONFIRM_NM) { drop.unconfirmed++; continue }
  // seen on the ground (alt -1) after the approach but away from the labeled airport: it landed at a field that is not in the list
  let away = false; for (let k = j + 1; k < F.length; k++) if (F[k].alt === -1) { away = gcd([F[k].lon, F[k].lat], A.ll) > 3; break }
  if (away) { drop.elsewhere++; continue }
  let i0 = -1, O = null; for (let k = 0; k < j0; k++) { O = origAt(F[k]); if (O) { i0 = k; break } }
  if (O && O.c === A.c) { drop.local++; continue } // took off from and landed at the same airport (training/local flights): not a trip
  planes.push({ ...s, A, j0, landT: F[j].t, i0, O })
}

// ---- split by plane (hex), blocked by time: earliest landers -> train, then val, latest -> test ----
const hexT = new Map(); for (const p of planes) hexT.set(p.hex, Math.min(hexT.get(p.hex) ?? 1e18, p.landT))
const hexes = [...hexT.entries()].sort((a, b) => a[1] - b[1]).map(x => x[0])
const nTr = Math.round(hexes.length * .7), nVa = Math.round(hexes.length * .15)
const splitOf = new Map(hexes.map((h, i) => [h, i < nTr ? 'train' : i < nTr + nVa ? 'val' : 'test']))

// ---- rows ----
const HEAD = ['split', 'hex', 'time_utc', 'callsign', 'airline', 'flight_no', 'aircraft_type', 'lat', 'lon', 'alt_ft', 'gs_kt', 'vrate_fpm', 'track_now', 'track_avg5', 'turn_rate', 'origin', 't_to_land_min', 'label']
const r1 = (x, d = 1) => x == null ? '' : +x.toFixed(d)
function rowsFor(p, step) {
  const F = p.fx, out = []; let last = -1e18
  for (let i = 0; i < p.j0; i++) {
    const f = F[i]; if (!(f.alt > 0) || f.trk == null) continue
    const tl = (p.landT - f.t) / 6e4; if (tl < MIN_TO_LAND) continue
    if (step && f.t - last < step * 6e4) continue
    // past window: fixes in [t-5min, t]
    const W = []; for (let k = i; k >= 0 && F[k].t >= f.t - 5 * 60e3; k--) if (F[k].trk != null) W.unshift(F[k])
    let sx = 0, sy = 0; for (const w of W) { sx += Math.sin(R(w.trk)); sy += Math.cos(R(w.trk)) }
    const avg = W.length >= 2 ? (Math.atan2(sx, sy) * 180 / Math.PI + 360) % 360 : null
    const dtm = (f.t - W[0].t) / 6e4, turn = dtm >= 1 ? sdiff(W[0].trk, f.trk) / dtm : null
    const origin = p.i0 >= 0 && p.i0 <= i ? p.O.c : ''
    out.push([p.hex, new Date(f.t).toISOString().slice(0, 19) + 'Z', p.cs, p.cs.slice(0, 3), p.cs.slice(3), p.type || '', r1(f.lat, 4), r1(f.lon, 4), f.alt, f.gs, f.rate, f.trk, r1(avg), r1(turn), origin, r1(tl), p.A.c])
    last = f.t
  }
  return out
}
const csvEsc = v => { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
let step = STEP_MIN
for (;;) {
  const bySplit = { train: [], val: [], test: [] }
  for (const p of planes) for (const r of rowsFor(p, step)) bySplit[splitOf.get(p.hex)].push([splitOf.get(p.hex), ...r])
  const bufs = {}
  for (const k in bySplit) bufs[k] = zlib.gzipSync(HEAD.join(',') + '\n' + bySplit[k].map(r => r.map(csvEsc).join(',')).join('\n') + '\n', { level: 9 })
  const big = Math.max(...Object.values(bufs).map(b => b.length)) / 1e6
  if (big > MAX_MB && step < 30) { step = step ? step * 2 : 2; console.log('too big (' + big.toFixed(1) + ' MB), subsampling every', step, 'min'); continue }
  const cnt = {}
  for (const k in bySplit) {
    fs.writeFileSync(D + k + '.csv.gz', bufs[k])
    const rows = bySplit[k]; cnt[k] = { rows: rows.length, planes: new Set(rows.map(r => r[1])).size, labels: new Set(rows.map(r => r[r.length - 1])).size, MB: +(bufs[k].length / 1e6).toFixed(2) }
  }
  console.log('row step (min, 0=every fix):', step); console.table(cnt)
  // airports_in_labels.csv (count = rows, all splits); also planes count
  const rc = new Map(), pc = new Map()
  for (const k in bySplit) for (const r of bySplit[k]) rc.set(r[r.length - 1], (rc.get(r[r.length - 1]) || 0) + 1)
  for (const p of planes) pc.set(p.A.c, (pc.get(p.A.c) || 0) + 1)
  const byC = new Map(APS.map(a => [a.c, a]))
  const lines = ['code,icao,name,lat,lon,count_rows,count_planes']
  for (const [c, n] of [...rc.entries()].sort((a, b) => b[1] - a[1])) { const a = byC.get(c); lines.push([c, a.icao, a.name, a.ll[1], a.ll[0], n, pc.get(c) || 0].map(csvEsc).join(',')) }
  fs.writeFileSync(D + 'airports_in_labels.csv', lines.join('\n') + '\n')
  console.log('dropped flights: unconfirmed (label never within ' + CONFIRM_NM + ' nm)', drop.unconfirmed, 'landed elsewhere', drop.elsewhere, 'local (origin = destination)', drop.local);console.log('planes labeled', planes.length, 'distinct hex', hexes.length, 'distinct destinations', rc.size)
  break
}
