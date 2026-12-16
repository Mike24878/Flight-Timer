// Adds each airport's elevation in feet (9th column) to site/airports.json, from wip/model/data/airports.csv
// (OurAirports elevation_ft; built by wip/model/make_features.mjs). Unknown elevations become 0 (sea level).
// The app uses it to judge height above the destination (final approach, landing, go-around) at high airports such as DEN.
// Run: node scripts/add-airport-elevations.mjs
import fs from 'node:fs'
const ROOT = new URL('..', import.meta.url).pathname
const file = ROOT + 'site/airports.json', src = ROOT + 'wip/model/data/airports.csv'
const csvRow = l => { const o = []; let v = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { v += '"'; i++ } else q = false } else v += ch } else if (ch === '"') q = true; else if (ch === ',') { o.push(v); v = '' } else v += ch } o.push(v); return o }
const L = fs.readFileSync(src, 'utf8').split('\n'), H = csvRow(L[0]), ic = H.indexOf('code'), ie = H.indexOf('elevation_ft')
const EL = new Map(); for (const l of L.slice(1)) { if (!l) continue; const r = csvRow(l), e = Number(r[ie]); if (r[ic] && r[ie] !== '' && Number.isFinite(e)) EL.set(r[ic], Math.round(e)) }
const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
let n = 0
for (const r of rows) { while (r.length < 8) r.push(''); const e = EL.get(r[0]); r[8] = e ?? 0; if (e != null) n++ }
fs.writeFileSync(file, JSON.stringify(rows))
console.log(`${n}/${rows.length} airports have an elevation; highest: ${rows.slice().sort((a, b) => b[8] - a[8]).slice(0, 5).map(r => r[0] + ' ' + r[8]).join(', ')}`)
