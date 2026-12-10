// Turns sweeps into flight tracks and labelled snapshots.
//   node build.mjs  -> data/flights.json  [{id, cs, al, type, hex, land:{code,t}|null, takeoff:{code,t}|null, db:{o,d}|null, fixes:[[t,lon,lat,alt,gs,trk,rate]...]}]
import fs from 'fs'
import { gcd, bearing, angDiff } from './geo.mjs'
const AP = JSON.parse(fs.readFileSync('/home/user/Flight-Timer/site/airports.json'))
  .map(([c, i, la, lo, city, name, t]) => ({ code: c, ll: [lo, la], big: t === 'l' }))
// spatial bins for nearest-airport lookups
const bin = new Map(), key = (lo, la) => Math.floor(lo) + ',' + Math.floor(la)
for (const a of AP) { const k = key(...a.ll); if (!bin.has(k)) bin.set(k, []); bin.get(k).push(a) }
function near(ll, maxNm) {
  let best = null, bd = maxNm
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const a of bin.get(key(ll[0] + dx, ll[1] + dy)) || []) {
    const d = gcd(ll, a.ll); if (d < bd || (best && !best.big && a.big && d < bd + 1.5)) { bd = d; best = a } }
  return best && { ...best, d: gcd(ll, best.ll) }
}
const db = new Map()
if (fs.existsSync('data/adsbdb.jsonl')) for (const l of fs.readFileSync('data/adsbdb.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); db.set(r.cs, r) }

let tEnd = 0
const byHex = new Map()
for (const l of fs.readFileSync('data/sweeps.jsonl', 'utf8').split('\n')) { if (!l) continue
  let s; try { s = JSON.parse(l) } catch { continue }
  tEnd = Math.max(tEnd, s.t)
  for (const [t, hex, cs, lat, lon, alt, gs, trk, rate, type] of s.ac) {
    if (lat == null || lon == null) continue
    if (!byHex.has(hex)) byHex.set(hex, [])
    byHex.get(hex).push({ t, cs, ll: [lon, lat], alt, gs, trk, rate, type })
  } }

const isLanded = f => f.alt === -1 || (f.alt != null && f.alt <= 1500 && (f.gs == null || f.gs < 170))
const flights = []
let id = 0
for (const [hex, fx0] of byHex) {
  fx0.sort((a, b) => a.t - b.t)
  // dedupe identical timestamps; split on callsign change or >25 min gap
  const segs = []; let cur = []
  for (const f of fx0) {
    const p = cur[cur.length - 1]
    if (p && p.t === f.t) continue
    if (p && (p.cs !== f.cs || f.t - p.t > 1500)) { segs.push(cur); cur = [] }
    cur.push(f)
  }
  if (cur.length) segs.push(cur)
  for (const fx of segs) {
    // takeoff: first fix low/ground near an airport, later climbing above 8000
    let takeoff = null, land = null
    const hi = fx.findIndex(f => f.alt > 8000)
    if (hi > 0) { for (let i = 0; i < hi; i++) { const f = fx[i]
      if (f.alt === -1 || (f.alt != null && f.alt <= 2500 && (f.rate == null || f.rate >= 0))) { const a = near(f.ll, f.alt === -1 ? 3 : 6); if (a) { takeoff = { code: a.code, t: f.t }; break } } } }
    // landing: after being above 8000, a fix landed/very low near an airport; all later fixes stay low near it
    if (hi >= 0) for (let i = hi + 1; i < fx.length; i++) { const f = fx[i]
      if (!isLanded(f)) continue
      const a = near(f.ll, f.alt === -1 ? 3 : 5); if (!a) continue
      if (f.alt !== -1 && f.trk != null && a.d > 1.5 && angDiff(f.trk, bearing(f.ll, a.ll)) > 35) continue
      if (fx.slice(i + 1).some(g => g.alt > 3000)) break // went around / overflight: don't trust
      land = { code: a.code, t: f.t, i, src: 'touch' }; break }
    // lost low on final: last fix low and descending with an airport straight ahead, and the track ends well before the data does
    if (!land && hi >= 0) { const i = fx.length - 1, f = fx[i]
      if (i > hi && f.alt != null && f.alt > 0 && f.alt <= 4000 && (f.rate == null || f.rate <= 0) && f.gs < 250 && f.trk != null && f.t < tEnd - 600) {
        let best = null, bs = 1e9
        for (const a of AP) { const d = gcd(f.ll, a.ll); if (d > 15 || d > f.alt / 1000 * 4 + 4) continue
          const off = angDiff(f.trk, bearing(f.ll, a.ll)); if (off > 25 && d > 2) continue
          const s = d * (1 + off / 15) * (a.big ? 1 : 1.6); if (s < bs) { bs = s; best = a } }
        if (best) land = { code: best.code, t: f.t + Math.round(gcd(f.ll, best.ll) / Math.max(f.gs, 120) * 3600), i, src: 'approach' } } }
    const last = fx[fx.length - 1]
    const r = db.get(fx[0].cs)
    flights.push({ id: id++, hex, cs: fx[0].cs, al: fx[0].cs.slice(0, 3), type: fx.find(f => f.type)?.type || '',
      land, takeoff, db: r && r.o && r.d ? { o: r.o, d: r.d, oll: r.oll, dll: r.dll } : null,
      fixes: fx.slice(0, land ? land.i + 1 : fx.length).map(f => [f.t, f.ll[0], f.ll[1], f.alt, f.gs, f.trk, f.rate]) })
  }
}
fs.writeFileSync('data/flights.json', JSON.stringify(flights))
const L = flights.filter(f => f.land)
console.log('touch', L.filter(f=>f.land.src==='touch').length, 'approach', L.filter(f=>f.land.src==='approach').length)
console.log('tracks', flights.length, 'landed', L.length, 'takeoffs', flights.filter(f => f.takeoff).length, 'with db', flights.filter(f => f.db).length)
const agree = L.filter(f => f.db).map(f => f.db.d === f.land.code ? 'd' : f.db.o === f.land.code ? 'o' : 'x')
console.log('landing vs adsbdb dest: same', agree.filter(x => x === 'd').length, 'is-origin', agree.filter(x => x === 'o').length, 'other', agree.filter(x => x === 'x').length)
