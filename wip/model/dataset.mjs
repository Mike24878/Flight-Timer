// Labels, split, priors and per-candidate features.  node dataset.mjs [--final]
//   writes data/examples.json (feature rows) and data/priors.json (train-only priors, or all-data priors with --final)
import fs from 'fs'
import { createRequire } from 'module'
import { gcd, bearing, angDiff, xtat } from './geo.mjs'
import { RANGE } from './types.mjs'
const require = createRequire(import.meta.url)
const makeCore = require('./src/core.js')
const FINAL = process.argv.includes('--final')
const RULES = JSON.parse(fs.readFileSync('rules.json'))
const APT = new Map(JSON.parse(fs.readFileSync('/home/user/Flight-Timer/site/airports.json')).map(([c, i, la, lo, city, name, t]) => [c, { ll: [lo, la], big: t === 'l', icao: i }]))
const ICAO2 = new Map([...APT].map(([c, a]) => [a.icao, c]))
const flights = JSON.parse(fs.readFileSync('data/flights.json'))
const readJL = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
const ADB = new Map(readJL('data/adsbdb.jsonl').map(r => [r.cs, r]))
const RS = new Map(readJL('data/routeset.jsonl').map(r => [r.cs, r]))

// ---------- labels ----------
function weakFit(f) { // adsbdb route that the whole observed track fits (destination ahead, on the great circle, progressing)
  const r = f.db; if (!r || !r.oll || !r.dll || !APT.has(r.d)) return false
  const D = gcd(r.oll, r.dll); if (D < 80) return false
  if (f.takeoff && f.takeoff.code !== r.o) return false
  let lastA = -1e9
  for (const x of f.fixes) { const q = [x[1], x[2]]
    const { x: xt, a } = xtat(r.oll, r.dll, q); if (xt > Math.min(60, 0.05 * D + 20) || a < -20 || a > D + 20) return false
    if (a < lastA - 15) return false; lastA = a
    if (x[5] != null && gcd(q, r.dll) > 150 && x[3] > 15000 && angDiff(x[5], bearing(q, r.dll)) > 30) return false }
  const span = gcd([f.fixes[0][1], f.fixes[0][2]], [f.fixes.at(-1)[1], f.fixes.at(-1)[2]])
  return f.fixes.length >= 6 && span >= 60
}
const lab = []
for (const f of flights) {
  if (f.land && APT.has(f.land.code)) lab.push({ f, code: f.land.code, src: f.land.src, t: f.land.t })
  else if (!f.land && weakFit(f)) lab.push({ f, code: f.db.d, src: 'routedb', t: f.fixes.at(-1)[0] })
}
const obsT = lab.filter(l => l.src !== 'routedb').map(l => l.t).sort((a, b) => a - b)
const T1 = obsT[Math.floor(obsT.length * 0.6)], T2 = obsT[Math.floor(obsT.length * 0.8)]
for (const l of lab) l.split = FINAL ? 'train' : l.t < T1 ? 'train' : l.t < T2 ? 'val' : 'test'
const heldCS = new Set(lab.filter(l => l.split !== 'train').map(l => l.f.cs))
// a callsign in val/test never contributes to training (drop its train-split labels too)
for (const l of lab) if (l.split === 'train' && heldCS.has(l.f.cs)) l.split = 'drop'

// ---------- priors (never from held-out callsigns) ----------
const NET = {}, ALL = {}, stage = {}
const addAp = (al, c) => { if (!APT.has(c)) { c = ICAO2.get(c); if (!c) return } ; (NET[al] ||= {})[c] = (NET[al][c] || 0) + 1; ALL[c] = (ALL[c] || 0) + 1 }
const csAll = new Set([...ADB.keys(), ...RS.keys()])
const typeOfCs = new Map(flights.map(f => [f.cs, f.type]))
for (const cs of csAll) { if (heldCS.has(cs)) continue
  const al = cs.slice(0, 3), s = new Set()
  const a = ADB.get(cs); if (a && a.o && a.d) { s.add(a.o); s.add(a.d)
    const t = typeOfCs.get(cs); if (t && a.oll && a.dll) (stage[t] ||= []).push(gcd(a.oll, a.dll)) }
  const r = RS.get(cs); if (r && r.aps) for (const x of r.aps) if (x[0]) s.add(x[0])
  for (const c of s) addAp(al, c) }
for (const l of lab) if (l.split === 'train' && l.src !== 'routedb') { const al = l.f.al
  if (!(ADB.get(l.f.cs)?.d === l.code)) addAp(al, l.code)
  if (l.f.takeoff && !(ADB.get(l.f.cs)?.o === l.f.takeoff.code)) addAp(al, l.f.takeoff.code) }
const APS = {}
for (const c in ALL) { const a = APT.get(c); APS[c] = [Math.round(a.ll[0] * 100) / 100, Math.round(a.ll[1] * 100) / 100, ALL[c], a.big ? 1 : 0] }
const TY = {}
for (const t of new Set([...Object.keys(RANGE), ...Object.keys(stage)])) { const s = (stage[t] || []).sort((a, b) => a - b)
  if (!RANGE[t] && s.length < 5) continue
  TY[t] = [RANGE[t] || 0, Math.round(s.length >= 5 ? s[s.length >> 1] : (RANGE[t] || 2000) * 0.25)] }
for (const al in NET) { const n = Object.values(NET[al]).reduce((a, b) => a + b, 0); if (n < 3) delete NET[al] }
const priors = { NET, APS, TY, RULES }
fs.writeFileSync(FINAL ? 'data/priors_final.json' : 'data/priors.json', JSON.stringify(priors))

// ---------- examples ----------
const core = makeCore({ ...priors, W: null, T: 1 })
const rnd = (() => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 })()
const ex = []
const stats = { noTruthCand: 0, total: 0, rej: {} }
for (const l of lab) { if (l.split === 'drop') continue
  const f = l.f, dl = APT.get(l.code).ll
  let idx = []
  for (let i = 0; i < f.fixes.length; i++) { const x = f.fixes[i]
    if (x[3] == null || x[3] <= RULES.minAlt || !(x[4] > 120) || x[5] == null) continue
    if (gcd([x[1], x[2]], dl) < 30) continue
    idx.push(i) }
  const MAX = 12; if (idx.length > MAX) idx = Array.from({ length: MAX }, (_, k) => idx[Math.floor(k * idx.length / MAX)])
  for (const i of idx) { const x = f.fixes[i]
    const p = { lon: x[1], lat: x[2], alt: x[3], gs: x[4], trk: x[5], rate: x[6] == null ? 0 : x[6], type: f.type, cs: f.cs }
    const trail = f.fixes.filter(y => y[0] <= x[0] && y[0] >= x[0] - 900).map(y => [y[1], y[2], y[5], y[0]])
    const origin = f.takeoff && f.takeoff.t < x[0] && APT.has(f.takeoff.code) ? { code: f.takeoff.code, ll: APT.get(f.takeoff.code).ll } : null
    const dTrue = gcd([p.lon, p.lat], dl)
    const variants = l.split === 'train' ? [rnd() < 0.3 ? null : trail] : [trail, null]
    for (const tr of variants) {
      const C = core.candidates(p, { origin, trail: tr }, true)
      const g = core.gfeats(p, C.ctx)
      const X = C.cands.map(a => core.feats(p, a, a.d, C.ctx).concat(g))
      const y = C.cands.findIndex(a => a.code === l.code)
      stats.total++; let why = ''
      if (y < 0) { stats.noTruthCand++; why = C.rej[l.code] || (APS[l.code] ? 'beyond 9000 nm' : 'airport not in priors'); stats.rej[why] = (stats.rej[why] || 0) + 1 }
      ex.push({ fid: f.id, cs: f.cs, al: f.al, type: f.type, split: l.split, src: l.src, t: x[0], phase: core.phaseOf(p), alt: p.alt, dTrue: Math.round(dTrue), circ: C.ctx.mo.circ ? 1 : 0,
        trail: tr ? 1 : 0, origin: origin ? 1 : 0, label: l.code, y, why, codes: C.cands.map(a => a.code), d: C.cands.map(a => Math.round(a.d)), hub: C.cands.map(a => a.cnt / C.ctx.maxCnt), big: C.cands.map(a => a.big ? 1 : 0),
        X: X.map(r => r.map(v => Math.round(v * 1e4) / 1e4)) }) } } }
fs.writeFileSync(FINAL ? 'data/examples_final.json' : 'data/examples.json', JSON.stringify({ T1, T2, ex }))
const cnt = (arr, k) => arr.reduce((m, e) => (m[k(e)] = (m[k(e)] || 0) + 1, m), {})
console.log('labelled flights by src/split', JSON.stringify(cnt(lab, l => l.src + '/' + l.split)))
console.log('T1', new Date(T1 * 1000).toISOString(), 'T2', new Date(T2 * 1000).toISOString())
console.log('examples', ex.length, 'truth eliminated', stats.noTruthCand, JSON.stringify(stats.rej))
console.log('airlines', Object.keys(NET).length, 'airports', Object.keys(APS).length, 'types', Object.keys(TY).length)
{ const L = flights.filter(f => f.land && f.db); const fit = L.filter(f => { const s = f.land; delete f.land; const ok = weakFit(f); f.land = s; return ok })
  console.log('weak-label check on observed landings: adsbdb route fits track', fit.length, 'of', L.length, '; its dest == observed landing', fit.filter(f => f.db.d === f.land.code).length) }
