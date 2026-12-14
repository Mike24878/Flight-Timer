// Records destination conditions (FAA NAS delays + METAR flight category) for the busiest label airports,
// through the app's own /api/conditions endpoint, one request every 10 s. Usage: node wip/model/record_conditions.mjs out.jsonl minutes
// Run it at the same time as a sweep recording; then: node wip/model/make_conditions.mjs out.jsonl
import fs from 'fs'
const OUT=process.argv[2]||'data/cond.jsonl',END=Date.now()+(+process.argv[3]||115)*60e3
const rows=fs.readFileSync(new URL('./data/airports_in_labels.csv',import.meta.url),'utf8').trim().split('\n').slice(1).map(l=>l.split(','))
const head=fs.readFileSync(new URL('./data/airports_in_labels.csv',import.meta.url),'utf8').split('\n')[0].split(',')
const iR=head.indexOf('count_rows'),iI=head.indexOf('icao'),iC=head.indexOf('code')
const aps=rows.filter(r=>/^[A-Z][A-Z0-9]{3}$/.test(r[iI])).sort((a,b)=>+b[iR]-+a[iR]).slice(0,80).map(r=>({code:r[iC],icao:r[iI]}))
console.error('airports',aps.length)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let n=0
while(Date.now()<END){for(const a of aps){if(Date.now()>=END)break
  const u=`https://flight-timer.hanebuthm4.workers.dev/api/conditions?icao=${a.icao}${/^K/.test(a.icao)?'&faa='+a.code:''}`
  try{const r=await fetch(u,{signal:AbortSignal.timeout(15000)});const j=await r.json();j.code=a.code;j.t=Date.now();fs.appendFileSync(OUT,JSON.stringify(j)+'\n');n++}catch(e){console.error(a.icao,String(e).slice(0,80))}
  await sleep(10000)}
  console.error(new Date().toISOString(),'cycle done, records',n)}
