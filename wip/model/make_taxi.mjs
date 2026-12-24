// Turns record_ground.mjs recordings into a taxi-time table, a baseline and a self-check.
// Usage: node wip/model/make_taxi.mjs <ground1.jsonl[.gz]> [more ...] [--out wip/model/data/taxi.csv.gz]
import fs from 'fs'
import zlib from 'zlib'
import path from 'path'
const args = process.argv.slice(2)
let OUT = path.join(path.dirname(new URL(import.meta.url).pathname), 'data/taxi.csv.gz')
const inputs = []
for (let i = 0; i < args.length; i++) { if (args[i] === '--out') OUT = args[++i]; else inputs.push(args[i]) }
if (!inputs.length) { console.error('usage: make_taxi.mjs in.jsonl... [--out file.csv.gz]'); process.exit(1) }

const STILL = 1, DWELL_S = 120, PARK_S = 600, LINK_S = 150, SPLIT_S = 600, GAPPY_S = 60
const MAX_ERR_S = 90, STAND_M = 60, MIN_N = 10

// ---- read fixes, group by hex --------------------------------------------------------------
const byHex = new Map(), cover = new Map() // cover: "file|airport" -> [first, last] poll time
let tMin = Infinity, tMax = 0, nFix = 0
inputs.forEach((file, rec) => {
  const buf = fs.readFileSync(file)
  for (const line of (file.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8').split('\n')) {
    if (!line) continue
    let o; try { o = JSON.parse(line) } catch { continue } // a half-written last line of a live recording
    const ck = rec + '|' + o.ap, c = cover.get(ck)
    if (!c) cover.set(ck, [o.t, o.t]); else { c[0] = Math.min(c[0], o.t); c[1] = Math.max(c[1], o.t) }
    for (const a of o.ac) {
      const [hex, cs, lat, lon, alt, gs, trk, type, sp] = a
      if (alt === null) continue
      if (alt !== -1 && gs != null && gs < 50) continue // "airborne" at taxi speed: a flickering air/ground bit, or a helicopter
      const ft = o.t - (sp || 0)
      let l = byHex.get(hex); if (!l) byHex.set(hex, l = [])
      l.push({ ft, rec, ap: o.ap, cs, lat, lon, g: alt === -1, gs, trk, type }); nFix++
      if (o.t < tMin) tMin = o.t; if (o.t > tMax) tMax = o.t
    }
  }
})
for (const l of byHex.values()) {
  l.sort((a, b) => a.ft - b.ft)
  let n = 0; for (let i = 0; i < l.length; i++) if (!n || l[i].ft > l[n - 1].ft + 0.5 || l[i].g !== l[n - 1].g) l[n++] = l[i]
  l.length = n
}
console.error('files', inputs.length, 'aircraft', byHex.size, 'fixes', nFix)

// ---- geometry ------------------------------------------------------------------------------------
const R = Math.PI / 180
const dxy = (a, b) => [(b.lon - a.lon) * 111320 * Math.cos(a.lat * R), (b.lat - a.lat) * 111320]
const dist = (a, b) => Math.hypot(...dxy(a, b))
const angd = (a, b) => Math.abs(((a - b + 540) % 360) - 180)
const isStill = f => f.gs != null && f.gs < STILL
// stationary spells [first index, last index, seconds]
function spells(F) {
  const o = []
  for (let a = 0; a < F.length;) {
    if (!isStill(F[a])) { a++; continue }
    let b = a; while (b + 1 < F.length && isStill(F[b + 1])) b++
    o.push([a, b, F[b].ft - F[a].ft]); a = b + 1
  }
  return o
}

// ---- stands, learned from the recordings ---------------------------------------------------------
// A place where an aircraft stayed still 10 minutes (or 2 minutes, if it never flew) is a parking spot.
const stands = {}
for (const [hex, l] of byHex) {
  if (l.some(f => ['SERV', 'TWR', 'GND'].includes(f.type))) continue
  const flew = l.some(f => !f.g)
  const G = l.filter(f => f.g)
  for (const [a, b, d] of spells(G)) if (G[a].ap === G[b].ap && (d >= PARK_S || (!flew && d >= DWELL_S))) (stands[G[a].ap] ||= []).push({ hex, lat: G[a].lat, lon: G[a].lon })
}
const atStand = (hex, f) => (stands[f.ap] || []).some(s => s.hex !== hex && Math.abs(s.lat - f.lat) < 0.002 && dist(s, f) <= STAND_M)

// ---- pushback: the aircraft moves slowly opposite to the way its nose points -----------------------
// Returns [first index, last index] of each pushback in the ground run.
function pushbacks(F) {
  const ev = []
  for (let i = 1; i < F.length; i++) {
    const a = F[i - 1], b = F[i]
    if (b.trk == null || b.ft - a.ft > 60 || !(b.gs <= 8)) continue
    const [x, y] = dxy(a, b), d = Math.hypot(x, y)
    if (d < 8 || d > 150 || angd(Math.atan2(x, y) / R, b.trk) < 140) continue
    const last = ev[ev.length - 1]
    if (last && !F.slice(last.i1, i).some(f => f.gs > 15)) { last.i1 = i; last.m += d }
    else ev.push({ i0: i, i1: i, m: d })
  }
  return ev.filter(e => e.m >= 25)
}

// ---- runway guess ----------------------------------------------------------------------------------
const rwy = {}
try {
  for (const l of fs.readFileSync(new URL('./data/airports.csv', import.meta.url), 'utf8').split('\n').slice(1)) {
    const m = l.match(/\[\{"*ident.*?\}\]/); if (!m) continue
    for (const s of [m[0].replace(/""/g, '"'), m[0]]) { try { rwy[l.slice(0, 3)] = JSON.parse(s).map(r => r.ident); break } catch {} }
  }
} catch {}
function guessRwy(code, hdg) {
  if (hdg == null) return ''
  const E = []; for (const id of rwy[code] || []) for (const e of id.split('/')) { const n = parseInt(e); if (n >= 1 && n <= 36) E.push([e, n]) }
  let best = 26, bn = null
  for (const [, n] of E) { const d = angd(n * 10, hdg); if (d < best) { best = d; bn = n } }
  return [...new Set(E.filter(e => e[1] === bn).map(e => e[0]))].join('|')
}

// ---- extraction: all taxi rows of one aircraft ------------------------------------------------------
const mode = a => { const m = new Map(); for (const x of a) if (x) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((p, q) => q[1] - p[1])[0]?.[0] || '' }
const iso = t => new Date(Math.round(t) * 1000).toISOString().slice(0, 19) + 'Z'
const BLOCK = ['left_censored', 'start_unconfirmed', 'implausible', 'slow_liftoff', 'censored', 'wide_bound']
function extract(hex, fx) {
  const rows = [], runs = []
  for (const f of fx) {
    const r = runs[runs.length - 1]
    if (r && r.g === f.g && r.ap === f.ap && f.ft - r.f[r.f.length - 1].ft <= SPLIT_S) r.f.push(f)
    else runs.push({ g: f.g, ap: f.ap, f: [f] })
  }
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i]; if (!r.g) continue
    const F = r.f, n = F.length, prev = runs[i - 1], next = runs[i + 1]
    const pa = prev && !prev.g && prev.ap === r.ap && F[0].ft - prev.f[prev.f.length - 1].ft <= LINK_S ? prev.f[prev.f.length - 1] : null
    const na = next && !next.g && next.ap === r.ap && next.f[0].ft - F[n - 1].ft <= LINK_S ? next.f[0] : null
    const cs = mode(F.map(f => f.cs)) || mode((prev?.f || []).map(f => f.cs)) || mode((next?.f || []).map(f => f.cs))
    const base = { airport: r.ap, callsign: cs, hex, type: mode(F.map(f => f.type)), rec: F[0].rec }
    const gap = (lo, hi) => { let m = 0; for (let k = lo + 1; k <= hi; k++) m = Math.max(m, F[k].ft - F[k - 1].ft); return m }
    const S = spells(F), P = pushbacks(F)
    const movedFar = (from, to) => F.slice(from, to).some((f, k) => dist(F[from], f) > 150)
    const push = (event, o, flags, t0, t1, unc, kinds, lo, hi) => {
      const mins = (t1 - t0) / 60
      if (mins < 1 || mins > (event === 'out' ? 90 : 60)) flags.push('implausible')
      if (gap(lo, hi) > GAPPY_S) flags.push('gappy')
      if (hi - lo + 1 < 4) flags.push('few_fixes')
      if (unc != null && unc > MAX_ERR_S) flags.push('wide_bound')
      rows.push({ ...base, event, start_utc: iso(t0), end_utc: iso(t1), ['taxi_' + event + '_min']: mins.toFixed(1), start_kind: kinds[0], end_kind: kinds[1], n_fixes: hi - lo + 1, max_gap_s: Math.round(gap(lo, hi)), err_s: unc == null ? '' : Math.ceil(unc), use: flags.some(x => BLOCK.includes(x)) ? 0 : 1, flags: flags.join(' '), ...o })
    }
    // ---- taxi-out: off the stand -> lift-off
    if (na) {
      const flags = [], last = F[n - 1]
      let s = 0, kind = 'first_seen', unc = null, t0 = F[0].ft
      const startAt = k => { s = k + 1; t0 = (F[k].ft + F[k + 1].ft) / 2; unc = (F[k + 1].ft - F[k].ft) / 2 }
      const pb = P[P.length - 1]
      if (pb) {
        let k = pb.i0 - 1; while (k >= 0 && !isStill(F[k])) k--
        if (k >= 0 && dist(F[k], F[pb.i0]) <= 150) { startAt(k); kind = 'pushback' }
      }
      if (kind === 'first_seen') { // no pushback heard: a long stop may be the stand or a hold on a taxiway
        const d = S.filter(d => d[2] >= DWELL_S && d[1] + 1 < n).pop()
        if (d) {
          startAt(d[1])
          const earlierTaxi = !pa && movedFar(0, d[0] + 1)
          // Pulling forward from a nose-in gate is impossible, so without a heard pushback this may be a
          // stop after an unheard one. Kept for inspection, never used.
          kind = atStand(hex, F[d[0]]) && !earlierTaxi ? 'stand_dwell' : 'dwell'
          flags.push('start_unconfirmed')
        } else flags.push(pa ? 'no_stop_after_landing' : 'left_censored', 'left_censored')
      }
      const liftUnc = (na.ft - last.ft) / 2
      if (na.ft - last.ft > 45) flags.push('liftoff_gap')
      if (!(na.gs >= 80)) flags.push('slow_liftoff')
      const lf = [...F].reverse().find(f => f.gs > 40) || na
      push('out', { rwy: guessRwy(r.ap, lf.trk ?? na.trk) }, [...new Set(flags)], t0, last.ft + liftUnc, unc == null ? null : unc + liftUnc, [kind, 'liftoff'], s, n - 1)
    }
    // ---- taxi-in: touch-down -> on the stand
    if (pa) {
      const flags = [], t0 = (pa.ft + F[0].ft) / 2, landUnc = (F[0].ft - pa.ft) / 2
      if (F[0].gs < 30) flags.push('late_first_fix')
      const dep = P[0] ? P[0].i0 : n // movement after a pushback belongs to the next departure
      const winEnd = cover.get(F[n - 1].rec + '|' + r.ap)[1]
      let end = null, kind = ''
      for (const [a, b, d] of S) {
        if (a >= dep) break
        if (a === 0) continue
        if (d < PARK_S && F.slice(b + 1, dep).some(f => dist(F[a], f) > STAND_M)) continue // it moved on: a hold
        const tail = b === n - 1 && !na
        if (d >= PARK_S) kind = 'parked'
        else if (P[0] && d >= DWELL_S) kind = 'before_pushback'
        else if (tail && winEnd - F[n - 1].ft >= PARK_S) kind = 'vanished_at_stop' // transponder off while standing
        else if (d >= DWELL_S && atStand(hex, F[a])) kind = 'stand_dwell'
        if (kind) { end = a; break }
      }
      const o = { rwy: guessRwy(r.ap, F[0].trk ?? F[1]?.trk) }
      if (end == null) {
        flags.push('censored', winEnd - F[n - 1].ft < DWELL_S ? 'open_at_end' : 'lost_while_moving')
        rows.push({ ...base, ...o, event: 'in', start_utc: iso(t0), start_kind: 'landing', n_fixes: n, max_gap_s: Math.round(gap(0, n - 1)), err_s: '', use: 0, flags: flags.join(' ') })
      } else {
        const stopUnc = (F[end].ft - F[end - 1].ft) / 2
        if (kind === 'vanished_at_stop') flags.push('vanished_at_stop')
        push('in', o, flags, t0, F[end].ft - stopUnc, landUnc + stopUnc, ['landing', kind], 0, end)
      }
    }
  }
  return rows
}

const rows = []
for (const [hex, fx] of byHex) rows.push(...extract(hex, fx))
rows.sort((a, b) => a.start_utc < b.start_utc ? -1 : 1)
const cols = ['airport', 'event', 'callsign', 'hex', 'type', 'start_utc', 'end_utc', 'taxi_out_min', 'taxi_in_min', 'rwy', 'start_kind', 'end_kind', 'n_fixes', 'max_gap_s', 'err_s', 'use', 'flags']
const csv = [cols.join(','), ...rows.map(r => cols.map(c => r[c] ?? '').join(','))].join('\n') + '\n'
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, zlib.gzipSync(csv))

// ---- summary ------------------------------------------------------------------------------------
const q = (a, p) => { if (!a.length) return NaN; a = [...a].sort((x, y) => x - y); const h = p * (a.length - 1), l = Math.floor(h); return a[l] + (h - l) * ((a[l + 1] ?? a[l]) - a[l]) }
const med = a => q(a, .5), mean = a => a.reduce((s, x) => s + x, 0) / a.length
const f = x => isNaN(x) ? '-' : x.toFixed(1)
const val = r => +r['taxi_' + r.event + '_min']
const good = rows.filter(r => r.use)
const APS = [...new Set(rows.map(r => r.airport))].sort()
const hours = ap => [...cover].filter(([k]) => k.split('|')[1] === ap).reduce((s, [, c]) => s + (c[1] - c[0]) / 3600, 0)
const lines = [`taxi rows ${rows.length} (out ${rows.filter(r => r.event === 'out').length}, in ${rows.filter(r => r.event === 'in').length}), usable ${good.length} (out ${good.filter(r => r.event === 'out').length}, in ${good.filter(r => r.event === 'in').length}); inputs ${inputs.map(x => path.basename(x)).join(' ')}`,
  '', `Baseline, minutes (use=1 rows). Airports with fewer than ${MIN_N} rows take the pooled value.`, 'airport hours | out: n median p10-p90 | in: n median p10-p90 | ground fixes per recorded hour']
const gfix = {}; for (const l of byHex.values()) for (const x of l) if (x.g) gfix[x.ap] = (gfix[x.ap] || 0) + 1
for (const ap of [...APS, 'POOLED']) {
  const cell = ev => { let v = good.filter(r => r.event === ev && (ap === 'POOLED' || r.airport === ap)).map(val); const n = v.length; const own = n >= MIN_N; if (!own) v = good.filter(r => r.event === ev).map(val); return `${String(n).padStart(3)} ${f(med(v)).padStart(5)} ${(f(q(v, .1)) + '-' + f(q(v, .9))).padStart(9)}${own ? ' ' : '*'}` }
  lines.push(`${ap.padEnd(7)} ${ap === 'POOLED' ? '    ' : hours(ap).toFixed(1).padStart(4)} | ${cell('out')} | ${cell('in')}${ap === 'POOLED' ? '' : ' | ' + Math.round(gfix[ap] / hours(ap))}`)
}
lines.push('(* = pooled value shown)', '', 'Leave-one-out mean absolute error, minutes: airport median (pooled if too few) vs always pooled median')
for (const ev of ['out', 'in']) {
  const G = good.filter(r => r.event === ev)
  for (const [name, same] of [['leave one row out', (a, b) => a !== b], ['leave one recording out', (a, b) => a.rec !== b.rec]]) {
    const A = [], B = [], OA = [], OB = []
    for (const r of G) {
      const tr = G.filter(x => same(x, r)); if (!tr.length) continue
      const own = tr.filter(x => x.airport === r.airport), pooled = med(tr.map(val))
      const a = Math.abs(val(r) - (own.length >= MIN_N ? med(own.map(val)) : pooled)), b = Math.abs(val(r) - pooled)
      A.push(a); B.push(b); if (own.length >= MIN_N) { OA.push(a); OB.push(b) }
    }
    lines.push(`${ev.padEnd(3)} ${name.padEnd(23)} all n=${A.length}: ${mean(A).toFixed(2)} vs ${mean(B).toFixed(2)} | rows with an airport median n=${OA.length}: ${mean(OA).toFixed(2)} vs ${mean(OB).toFixed(2)}`)
  }
}

// ---- self-check: thin good tracks, extract again, compare with the full-track time --------------------
let seed = 12345; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const sec = s => Date.parse(s) / 1000
const truth = []
for (const r of good) {
  const l = byHex.get(r.hex), t0 = sec(r.start_utc), t1 = sec(r.end_utc)
  const span = l.filter(x => x.ft >= t0 - 100 && x.ft <= t1 + 100)
  if (span.every((x, k) => !k || x.ft - span[k - 1].ft <= 35)) truth.push(r) // dense tracks only
}
lines.push('', `Self-check on ${truth.length} dense usable tracks (no gap over 35 s), 10 trials each. Error = |thinned - full| in minutes.`,
  'degradation            | kept usable | median  p90  max | over 2 min | within err_s of both')
const cut = (l, t0, t1, k, len) => { const c = []; for (let i = 0; i < k; i++) { const a = t0 - len / 2 + rnd() * (t1 - t0 + len / 2); c.push([a, a + len]) } return l.filter(x => !c.some(([a, b]) => x.ft >= a && x.ft < b)) }
for (const [name, fn] of [
  ['drop 30% of fixes', l => l.filter(() => rnd() > .3)], ['drop 60% of fixes', l => l.filter(() => rnd() > .6)], ['drop 85% of fixes', l => l.filter(() => rnd() > .85)],
  ['one 90 s hole', (l, a, b) => cut(l, a, b, 1, 90)], ['one 4 min hole', (l, a, b) => cut(l, a, b, 1, 240)], ['three 3 min holes', (l, a, b) => cut(l, a, b, 3, 180)]]) {
  const E = []; let tries = 0, within = 0
  for (const r of truth) for (let k = 0; k < 10; k++) {
    tries++
    const t0 = sec(r.start_utc), t1 = sec(r.end_utc)
    const hit = extract(r.hex, fn(byHex.get(r.hex), t0, t1)).find(x => x.use && x.event === r.event && x.airport === r.airport && sec(x.start_utc) < t1 && sec(x.end_utc) > t0)
    if (!hit) continue
    const e = Math.abs(val(hit) - val(r)); E.push(e); if (e * 60 <= +hit.err_s + +r.err_s + 6) within++
  }
  lines.push(`${name.padEnd(22)} | ${(100 * E.length / tries).toFixed(0).padStart(10)}% | ${f(med(E)).padStart(6)} ${f(q(E, .9)).padStart(4)} ${f(Math.max(...E)).padStart(4)} | ${(100 * E.filter(x => x > 2).length / E.length).toFixed(1).padStart(9)}% | ${(100 * within / E.length).toFixed(1).padStart(5)}%`)
}
const tally = (k, a) => { const m = {}; for (const r of a) for (const x of String(r[k] || 'none').split(' ')) m[x] = (m[x] || 0) + 1; return Object.entries(m).map(([k, v]) => k + '=' + v).join(' ') }
lines.push('', 'flag counts (all rows): ' + tally('flags', rows), 'start_kind, out rows: ' + tally('start_kind', rows.filter(r => r.event === 'out')), 'end_kind, usable in rows: ' + tally('end_kind', good.filter(r => r.event === 'in')),
  'taxi-out median by start_kind (only pushback is used): ' + ['pushback', 'stand_dwell', 'dwell'].map(k => { const v = rows.filter(r => r.start_kind === k && r.flags.split(' ').every(x => x !== 'implausible' && x !== 'slow_liftoff' && x !== 'wide_bound')).map(val); return `${k} ${f(med(v))} (n=${v.length})` }).join(', '))
console.log(lines.join('\n'))
fs.writeFileSync(OUT.replace(/\.csv\.gz$/, '') + '_summary.txt', lines.join('\n') + '\n')
