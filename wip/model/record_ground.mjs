// Records ground + low-altitude ADS-B fixes around big airports, for taxi-time measurement.
// Usage: node wip/model/record_ground.mjs <out.jsonl> <minutes> [ATL,ORD,...]
// Run with: NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt (when behind the agent proxy).
// One request at a time, ~1.3 s apart, alternating adsb.lol and adsb.fi (each airport is asked every ~15 s).
// Output: one JSON line per answered query:
//   {"t":<seconds, feed clock>,"ap":"ATL","src":"lol","ac":[[hex,callsign,lat,lon,alt,gs,track,type,seen_pos,rate],...]}
// alt is feet, or -1 for "ground". Fix time = t - seen_pos. A fix already written for that hex is not written again.
import fs from 'fs'
const OUT = process.argv[2] || 'data/ground.jsonl'
const END = Date.now() + (+process.argv[3] || 5) * 60e3
const AP = { // code: [lat, lon, radius_nm]  (radius covers the whole airfield plus the first miles of climb/final)
  ATL: [33.6367, -84.4281, 8], ORD: [41.9786, -87.9048, 8], DFW: [32.8998, -97.0403, 8], DEN: [39.8561, -104.6737, 9],
  LAX: [33.9425, -118.4081, 7], JFK: [40.6398, -73.7789, 7], LHR: [51.4707, -0.4599, 7], AMS: [52.3086, 4.7639, 7],
  // extras to pick from with the 3rd argument
  FRA: [50.0333, 8.5706, 8], CDG: [49.0097, 2.5479, 8], MIA: [25.7932, -80.2906, 7], SEA: [47.4502, -122.3088, 7], CLT: [35.2140, -80.9431, 7],
}
const names = (process.argv[4] || 'ATL,ORD,DFW,DEN,LAX,JFK,LHR,AMS').split(',').filter(c => AP[c])
const SRC = [
  { n: 'lol', url: (a, o, r) => `https://api.adsb.lol/v2/point/${a}/${o}/${r}`, list: d => d.ac },
  { n: 'fi', url: (a, o, r) => `https://opendata.adsb.fi/api/v2/lat/${a}/lon/${o}/dist/${r}`, list: d => d.aircraft },
]
const sleep = ms => new Promise(r => setTimeout(r, ms))
const last = new Map() // hex -> last fix time written
const bad = [0, 0] // consecutive failures per source
let k = 0, polls = 0, rows = 0, fails = 0
console.error('airports', names.join(','))
while (Date.now() < END) {
  const c0 = Date.now()
  for (const code of names) {
    if (Date.now() >= END) break
    const [la, lo, r] = AP[code]
    let s = k++ % 2; if (bad[s] > 2 && bad[1 - s] <= 2) s = 1 - s // avoid a source that keeps failing
    let ok = false
    for (let tr = 0; tr < 2 && !ok; tr++, s = 1 - s) {
      try {
        const res = await fetch(SRC[s].url(la, lo, r), { headers: { accept: 'application/json', 'user-agent': 'flight-timer-research/1.0' }, signal: AbortSignal.timeout(12000) })
        if (res.status === 429) { await sleep(20000); throw new Error('429') }
        if (!res.ok) throw new Error('http ' + res.status)
        const d = await res.json(), list = SRC[s].list(d) || []
        let t = d.now; t = t > 1e11 ? t / 1000 : t; t = Math.round(t)
        const ac = []
        for (const a of list) {
          if (typeof a.lat !== 'number' || typeof a.lon !== 'number') continue
          const sp = typeof a.seen_pos === 'number' ? a.seen_pos : 0
          const ft = t - sp, key = a.hex
          if (last.get(key) >= ft - 0.5 && last.get(key) <= ft + 0.5) continue
          if (last.get(key) > ft + 0.5) continue // older than something already written (other feed lagging)
          last.set(key, ft)
          const alt = a.alt_baro === 'ground' ? -1 : typeof a.alt_baro === 'number' ? a.alt_baro : null
          ac.push([a.hex, (a.flight || '').trim(), +a.lat.toFixed(5), +a.lon.toFixed(5), alt, a.gs ?? null, a.track ?? a.true_heading ?? null, a.t || '', sp, a.baro_rate ?? a.geom_rate ?? null])
        }
        fs.appendFileSync(OUT, JSON.stringify({ t, ap: code, src: SRC[s].n, ac }) + '\n')
        polls++; rows += ac.length; bad[s] = 0; ok = true
      } catch (e) { bad[s]++; fails++; console.error(new Date().toISOString(), code, SRC[s].n, String(e.message || e).slice(0, 80)); await sleep(2000) }
    }
    await sleep(1500)
  }
  if (polls % 40 < names.length) console.error(new Date().toISOString(), 'polls', polls, 'fixes', rows, 'fails', fails)
  const w = 15e3 - (Date.now() - c0); if (w > 0) await sleep(w)
}
console.error('done polls', polls, 'fixes', rows, 'fails', fails)
