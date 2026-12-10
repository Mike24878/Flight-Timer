// Looks up every airline callsign seen in the sweeps on adsbdb (<=4 req/s), caching to data/adsbdb.jsonl.
// Keeps going while the sweeps file grows; stops after STOP minutes.
import fs from 'fs'
const STOP = Date.now() + (+process.argv[2] || 125) * 60e3
const CACHE = 'data/adsbdb.jsonl'
const done = new Set()
if (fs.existsSync(CACHE)) for (const l of fs.readFileSync(CACHE, 'utf8').split('\n')) if (l) done.add(JSON.parse(l).cs)
const sleep = ms => new Promise(r => setTimeout(r, ms))
function seen() {
  const m = new Map()
  if (!fs.existsSync('data/sweeps.jsonl')) return []
  for (const l of fs.readFileSync('data/sweeps.jsonl', 'utf8').split('\n')) { if (!l) continue
    try { for (const a of JSON.parse(l).ac) m.set(a[2], (m.get(a[2]) || 0) + 1) } catch {} }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0])
}
async function one(cs) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch('https://api.adsbdb.com/v0/callsign/' + cs, { headers: { 'user-agent': 'flight-timer-research' }, signal: AbortSignal.timeout(8000) })
      if (r.status === 429) { await sleep(5000); continue }
      const j = await r.json().catch(() => null)
      const f = j && j.response && j.response.flightroute
      let rec = { cs, t: Math.round(Date.now() / 1000) }
      if (f) rec = { ...rec, al: f.airline && f.airline.icao, o: f.origin && f.origin.iata_code, oll: f.origin && [f.origin.longitude, f.origin.latitude],
        d: f.destination && f.destination.iata_code, dll: f.destination && [f.destination.longitude, f.destination.latitude],
        m: f.midpoint && f.midpoint.iata_code, mll: f.midpoint && [f.midpoint.longitude, f.midpoint.latitude] }
      else rec.none = r.status
      fs.appendFileSync(CACHE, JSON.stringify(rec) + '\n'); return
    } catch (e) { await sleep(2000) }
  }
}
while (Date.now() < STOP) {
  const todo = seen().filter(c => !done.has(c))
  if (!todo.length) { await sleep(60e3); continue }
  for (const cs of todo) { if (Date.now() > STOP) break
    done.add(cs); const t = Date.now(); await one(cs); const w = 260 - (Date.now() - t); if (w > 0) await sleep(w) }
  console.error(new Date().toISOString(), 'cached', done.size)
}
