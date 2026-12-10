// Polls US + Europe grid cells via the app's bundled /api/world function; appends one JSON line per sweep.
import world from '../qa/world.mjs'
import fs from 'fs'
const G = JSON.parse(fs.readFileSync('/home/user/Flight-Timer/site/grid.json'))
const cells = G.map((c,i)=>[...c,i]).filter(([la,lo])=>(la>24&&la<52&&lo>-125&&lo<-66)||(la>35&&la<62&&lo>-12&&lo<32))
console.error('cells', cells.length)
const OUT = process.argv[2] || 'data/sweeps.jsonl'
const DUR = (+process.argv[3] || 115) * 60e3
fs.mkdirSync('data', {recursive:true})
const end = Date.now() + DUR
const AIR = /^[A-Z]{3}\d/
let sweep = 0
while (Date.now() < end) {
  const t0 = Date.now(), rows = new Map()
  for (let k = 0; k < cells.length; k += 3) {
    const ids = cells.slice(k, k+3).map(c=>c[3]).join(',')
    try {
      const r = await world(new Request('http://x/api/world?c='+ids))
      if (r.ok) { const j = await r.json()
        for (const a of j.ac) { if (!AIR.test(a[1])) continue
          const ts = Math.round((j.now - (a[10]||0)*1000)/1000)
          const o = rows.get(a[0]); if (o && o[0] >= ts) continue
          rows.set(a[0], [ts, a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8]]) } }
    } catch (e) { console.error('err', ids, e.message) }
  }
  fs.appendFileSync(OUT, JSON.stringify({t: Math.round(t0/1000), ac: [...rows.values()]}) + '\n')
  console.error(new Date().toISOString(), 'sweep', ++sweep, rows.size, Date.now()-t0, 'ms')
  const wait = 75e3 - (Date.now()-t0); if (wait > 0) await new Promise(r=>setTimeout(r, wait))
}
