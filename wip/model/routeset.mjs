// adsb.lol route airports for every seen callsign via the app's worker (40 per call, one call every 3 s). Cache: data/routeset.jsonl
import fs from 'fs'
const STOP = Date.now() + (+process.argv[2] || 125) * 60e3
const CACHE = 'data/routeset.jsonl', done = new Set()
if (fs.existsSync(CACHE)) for (const l of fs.readFileSync(CACHE, 'utf8').split('\n')) if (l) done.add(JSON.parse(l).cs)
const sleep = ms => new Promise(r => setTimeout(r, ms))
function seen() { const m = new Map()
  for (const l of fs.readFileSync('data/sweeps.jsonl', 'utf8').split('\n')) { if (!l) continue
    try { for (const a of JSON.parse(l).ac) if (!m.has(a[2])) m.set(a[2], [a[3], a[4]]) } catch {} }
  return m }
while (Date.now() < STOP) {
  const m = seen(), todo = [...m.keys()].filter(c => !done.has(c))
  if (!todo.length) { await sleep(60e3); continue }
  for (let k = 0; k < todo.length && Date.now() < STOP; k += 40) {
    const b = todo.slice(k, k + 40)
    try {
      const r = await fetch('https://flight-timer.hanebuthm4.workers.dev/api/routeset', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ planes: b.map(c => ({ callsign: c, lat: m.get(c)[0], lng: m.get(c)[1] })) }), signal: AbortSignal.timeout(20000) })
      if (r.ok) { const j = await r.json(); const got = new Map((Array.isArray(j) ? j : []).map(x => [x.callsign, x]))
        for (const c of b) { const x = got.get(c); done.add(c)
          fs.appendFileSync(CACHE, JSON.stringify({ cs: c, aps: x && x._airports ? x._airports.map(a => [a.iata || a.icao, a.lon, a.lat]) : null }) + '\n') } }
      else { console.error('status', r.status); await sleep(20000) }
    } catch (e) { console.error('err', e.message); await sleep(10000) }
    await sleep(3000)
  }
  console.error(new Date().toISOString(), 'cached', done.size)
}
