// Turns record_ground.mjs recordings into a taxi-time table.
// Usage: node wip/model/make_taxi.mjs <ground1.jsonl> [more.jsonl ...] [--out wip/model/data/taxi.csv.gz]
import fs from 'fs'
import zlib from 'zlib'
import path from 'path'
const args = process.argv.slice(2)
let OUT = path.join(path.dirname(new URL(import.meta.url).pathname), 'data/taxi.csv.gz')
const inputs = []
for (let i = 0; i < args.length; i++) { if (args[i] === '--out') OUT = args[++i]; else inputs.push(args[i]) }
if (!inputs.length) { console.error('usage: make_taxi.mjs in.jsonl... [--out file.csv.gz]'); process.exit(1) }

const MOVE = 3, STILL = 1, DWELL_S = 120, LINK_S = 150, SPLIT_S = 600, GAPPY_S = 60

// ---- read fixes, group by hex --------------------------------------------------------------
const byHex = new Map(); let tMin = Infinity, tMax = 0, nFix = 0
for (const f of inputs) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
  if (!line) continue
  let o; try { o = JSON.parse(line) } catch { continue }
  for (const a of o.ac) {
    const [hex, cs, lat, lon, alt, gs, trk, type, sp] = a
    if (alt === null) continue
    const ft = o.t - (sp || 0)
    let l = byHex.get(hex); if (!l) byHex.set(hex, l = [])
    l.push({ ft, ap: o.ap, cs, lat, lon, g: alt === -1, alt, gs, trk, type }); nFix++
    if (o.t < tMin) tMin = o.t; if (o.t > tMax) tMax = o.t
  }
}
console.error('files', inputs.length, 'aircraft', byHex.size, 'fixes', nFix, 'span_min', ((tMax - tMin) / 60).toFixed(1))

// ---- airport runway idents (for the runway guess) -----------------------------------------------
const rwy = {}
try {
  const rows = fs.readFileSync(new URL('./data/airports.csv', import.meta.url), 'utf8').split('\n'); const h = rows[0].split(',')
  // runway_list holds JSON with commas: parse by regex on the raw line
  for (const l of rows.slice(1)) { const code = l.slice(0, 3); const m = l.match(/\[\{"ident".*?\}\]/); if (m) { try { rwy[code] = JSON.parse(m[0].replace(/""/g, '"')).map(r => r.ident) } catch { try { rwy[code] = JSON.parse(m[0]).map(r => r.ident) } catch {} } } }
} catch {}
const ends = code => { const o = []; for (const id of rwy[code] || []) for (const e of id.split('/')) { const n = parseInt(e); if (n >= 1 && n <= 36) o.push([e, n * 10, n]) } return o }
const angd = (a, b) => Math.abs(((a - b + 540) % 360) - 180)
function guessRwy(code, hdg) {
  if (hdg == null) return ''
  const E = ends(code); if (!E.length) return ''
  let best = 99, bn = null
  for (const [, h, n] of E) { const d = angd(h, hdg); if (d < best) { best = d; bn = n } }
  if (best > 25) return ''
  const c = E.filter(e => e[2] === bn).map(e => e[0]); return [...new Set(c)].join('|')
}

// ---- segmentation -------------------------------------------------------------------------------
const mode = a => { const m = new Map(); for (const x of a) if (x) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((p, q) => q[1] - p[1])[0]?.[0] || '' }
const iso = t => new Date(t * 1000).toISOString().slice(0, 19) + 'Z'
const rows = []
for (const [hex, raw] of byHex) {
  raw.sort((a, b) => a.ft - b.ft)
  const fx = raw.filter((f, i) => i === 0 || f.ft > raw[i - 1].ft + 0.5 || f.g !== raw[i - 1].g)
  // runs of same state and airport, split at long gaps
  const runs = []
  for (const f of fx) {
    const r = runs[runs.length - 1]
    if (r && r.g === f.g && r.ap === f.ap && f.ft - r.f[r.f.length - 1].ft <= SPLIT_S) r.f.push(f)
    else runs.push({ g: f.g, ap: f.ap, f: [f] })
  }
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i]; if (!r.g) continue
    const F = r.f, prev = runs[i - 1], next = runs[i + 1]
    const fromAir = prev && !prev.g && prev.ap === r.ap && F[0].ft - prev.f[prev.f.length - 1].ft <= LINK_S
    const toAir = next && !next.g && next.ap === r.ap && next.f[0].ft - F[F.length - 1].ft <= LINK_S
    const cs = mode(F.map(f => f.cs)) || mode((prev?.f || []).map(f => f.cs)) || mode((next?.f || []).map(f => f.cs))
    const type = mode(F.map(f => f.type)), ap = r.ap
    // stationary dwells (>= DWELL_S of consecutive fixes below STILL kt)
    const dw = []
    for (let a = 0; a < F.length;) {
      if (!(F[a].gs != null && F[a].gs < STILL)) { a++; continue }
      let b = a; while (b + 1 < F.length && F[b + 1].gs != null && F[b + 1].gs < STILL) b++
      dw.push([a, b, F[b].ft - F[a].ft]); a = b + 1
    }
    const solid = dw.filter(d => d[2] >= DWELL_S)
    const gaps = (lo, hi) => { let m = 0; for (let k = lo + 1; k <= hi; k++) m = Math.max(m, F[k].ft - F[k - 1].ft); return m }
    // ---- taxi-out
    if (toAir) {
      const liftT = next.f[0].ft, flags = []
      let s = 0, kind = 'first_seen'
      const last = solid.filter(d => !fromAir || true).pop()
      if (last) { // first moving fix after the last long stop
        let k = last[1] + 1; while (k < F.length && !(F[k].gs > MOVE)) k++
        if (k < F.length) { s = k; kind = 'dwell' }
      }
      if (kind === 'first_seen') flags.push(fromAir ? 'no_stop_after_landing' : 'left_censored')
      if (kind === 'first_seen' && fromAir) { /* landing then take-off with no 2-min stop: touch and go or very short turn */ }
      const t0 = F[s].ft, mins = (liftT - t0) / 60, mg = Math.max(gaps(s, F.length - 1), liftT - F[F.length - 1].ft)
      if (liftT - F[F.length - 1].ft > 45) flags.push('liftoff_gap')
      if (mg > GAPPY_S) flags.push('gappy')
      const nf = F.length - s
      if (nf < 4) flags.push('few_fixes')
      if (mins < 1 || mins > 90) flags.push('implausible')
      const lf = [...F].reverse().find(f => f.gs > 40) || next.f[0]
      if (!(next.f[0].gs >= 80)) flags.push('slow_liftoff')
      rows.push({ airport: ap, event: 'out', callsign: cs, hex, type, start_utc: iso(t0), end_utc: iso(liftT), taxi_out_min: mins.toFixed(1), taxi_in_min: '', rwy: guessRwy(ap, lf.trk ?? next.f[0].trk), start_kind: kind, end_kind: 'liftoff', n_fixes: nf, max_gap_s: Math.round(mg), flags: flags.join(' ') })
    }
    // ---- taxi-in
    if (fromAir) {
      const flags = [], t0 = F[0].ft
      let e = -1, kind = ''
      const d = solid.find(d => d[0] > 0 || F[0].gs >= STILL)
      if (d) { e = d[0]; kind = 'dwell' }
      else {
        const tail = F.length - 1; let a = tail; while (a > 0 && F[a - 1].gs != null && F[a - 1].gs < STILL) a--
        const gone = !toAir && (F[tail].ft < tMax - DWELL_S) && F[tail].gs != null && F[tail].gs < STILL
        if (gone) { e = a; kind = 'vanished_at_stop' } else flags.push(F[tail].ft >= tMax - DWELL_S ? 'open_at_end' : 'lost_while_moving')
      }
      if (flags.length) { rows.push({ airport: ap, event: 'in', callsign: cs, hex, type, start_utc: iso(t0), end_utc: '', taxi_out_min: '', taxi_in_min: '', rwy: '', start_kind: '', end_kind: '', n_fixes: F.length, max_gap_s: Math.round(gaps(0, F.length - 1)), flags: 'censored ' + flags.join(' ') }); }
      else {
        const t1 = F[e].ft, mins = (t1 - t0) / 60, mg = gaps(0, e)
        if (F[0].gs < 30) flags.push('late_first_fix')
        if (mg > GAPPY_S) flags.push('gappy')
        if (e + 1 < 4) flags.push('few_fixes')
        if (kind === 'vanished_at_stop') flags.push('vanished_at_stop')
        if (mins < 1 || mins > 60) flags.push('implausible')
        rows.push({ airport: ap, event: 'in', callsign: cs, hex, type, start_utc: iso(t0), end_utc: iso(t1), taxi_out_min: '', taxi_in_min: mins.toFixed(1), rwy: guessRwy(ap, F[0].trk ?? F[1]?.trk), start_kind: 'landing', end_kind: kind, n_fixes: e + 1, max_gap_s: Math.round(mg), flags: flags.join(' ') })
      }
    }
  }
}
rows.sort((a, b) => a.start_utc < b.start_utc ? -1 : 1)
const cols = ['airport', 'event', 'callsign', 'hex', 'type', 'start_utc', 'end_utc', 'taxi_out_min', 'taxi_in_min', 'rwy', 'start_kind', 'end_kind', 'n_fixes', 'max_gap_s', 'flags']
const csv = [cols.join(','), ...rows.map(r => cols.map(c => r[c] ?? '').join(','))].join('\n') + '\n'
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, zlib.gzipSync(csv))

// ---- summary ------------------------------------------------------------------------------------
const q = (a, p) => { if (!a.length) return NaN; a = [...a].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))] }
const lines = [`taxi rows ${rows.length} (out ${rows.filter(r => r.event === 'out').length}, in ${rows.filter(r => r.event === 'in').length}); recording span ${((tMax - tMin) / 60).toFixed(0)} min; written ${OUT}`,
  'airport  | out: n_all n_clean median p90 (min) | in: n_all n_clean median p90 (min)', '(clean = no flags and start_kind dwell for out / any end_kind for in)']
for (const ap of [...new Set(rows.map(r => r.airport))].sort()) {
  const R = rows.filter(r => r.airport === ap)
  const o = R.filter(r => r.event === 'out'), i = R.filter(r => r.event === 'in')
  const oc = o.filter(r => !r.flags && r.start_kind === 'dwell').map(r => +r.taxi_out_min), ic = i.filter(r => !r.flags).map(r => +r.taxi_in_min)
  const f = x => isNaN(x) ? '-' : x.toFixed(1)
  lines.push(`${ap.padEnd(8)} | out ${String(o.length).padStart(3)} ${String(oc.length).padStart(3)} ${f(q(oc, .5)).padStart(5)} ${f(q(oc, .9)).padStart(5)} | in ${String(i.length).padStart(3)} ${String(ic.length).padStart(3)} ${f(q(ic, .5)).padStart(5)} ${f(q(ic, .9)).padStart(5)}`)
}
const fl = {}; for (const r of rows) for (const x of (r.flags || 'ok').split(' ')) fl[x] = (fl[x] || 0) + 1
lines.push('flag counts: ' + Object.entries(fl).map(([k, v]) => k + '=' + v).join(' '))
console.log(lines.join('\n'))
fs.writeFileSync(OUT.replace(/\.csv\.gz$/, '') + '_summary.txt', lines.join('\n') + '\n')
