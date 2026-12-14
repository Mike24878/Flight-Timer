// Builds site/arrivals.json, the small static file behind the "likely arrival paths" map layer and the holding-fix names.
// Run: node scripts/make-arrivals.mjs [researchDir] [out]
//   researchDir (default ../research/wip/research next to this worktree, or $ARRIVALS_RESEARCH) must hold
//   _derived/arrival_profiles.csv (from the owner's recorded ADS-B) and _parts/arrivals.*.json (us, eu, and the *.more.json additions).
// Output, keyed by IATA code (what the app's routes use):
//   {v, basis, a:{IATA:{i:ICAO, n:landings, s:[[sector,share],...]}}, h:{IATA:[{id,lat,lon,src}]}}
// s = the main arrival bearing sectors (8 compass sectors of 45 degrees, bearing airport -> plane at 100 nm) with their share.
// h = published holding fixes, ONLY those with numeric coordinates and a source URL in the research files (never guessed).
import fs from 'fs';import path from 'path';import {fileURLToPath} from 'url'
const HERE=path.dirname(fileURLToPath(import.meta.url)),ROOT=path.resolve(HERE,'..')
const RD=process.argv[2]||process.env.ARRIVALS_RESEARCH||path.resolve(ROOT,'..','research','wip','research'),OUT=process.argv[3]||ROOT+'/site/arrivals.json'
const SECT=['N','NE','E','SE','S','SW','W','NW']
function csv(t){const rows=[];let r=[],v='',q=false;for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){v+='"';i++}else q=false}else v+=c}else if(c==='"')q=true;else if(c===','){r.push(v);v=''}else if(c==='\n'){r.push(v);rows.push(r);r=[];v=''}else if(c!=='\r')v+=c}if(v||r.length){r.push(v);rows.push(r)}return rows}
const rows=csv(fs.readFileSync(RD+'/_derived/arrival_profiles.csv','utf8')),H=rows[0],ix=k=>H.indexOf(k)
const a={};let basis=''
for(const r of rows.slice(1)){if(r.length<H.length)continue;const iata=r[ix('iata')],icao=r[ix('icao')];if(!/^[A-Z0-9]{3}$/.test(iata))continue
  const s=r[ix('main_arrival_bearings')].split(';').map(x=>x.split(':')).filter(x=>SECT.includes(x[0])&&+x[1]>0).map(x=>[x[0],+(+x[1]).toFixed(2)])
  if(!s.length)continue;a[iata]={i:icao,n:+r[ix('n_flights')],s};basis=basis||r[ix('basis')]}
const h={},isN=v=>typeof v==='number'&&isFinite(v),byIcao=new Map(Object.entries(a).map(([k,v])=>[v.i,k]))
for(const f of fs.readdirSync(RD+'/_parts').filter(f=>/^arrivals\.[a-z.]+\.json$/.test(f)).sort()){const p=RD+'/_parts/'+f;const d=JSON.parse(fs.readFileSync(p,'utf8'))
  for(const [icao,ap] of Object.entries(d)){const iata=byIcao.get(icao)||ap.iata||ap.faa_locid;if(!iata)continue
    for(const x of ap.holding_fixes||[]){if(!x||!isN(x.lat)||!isN(x.lon)||Math.abs(x.lat)>90||Math.abs(x.lon)>180||!/^[A-Z0-9]{2,5}$/.test(x.fix||'')||!/^https?:\/\//.test(String(x.source||'').trim()))continue
      if(iata==='LAS'&&x.fix==='BLD')continue;/* BLD is a lost-communications hold, not a normal arrival hold */const id=iata==='SEA'&&x.fix==='SEA'?'SEA VORTAC':x.fix;if((h[iata]||[]).some(y=>y.id===id))continue;(h[iata]=h[iata]||[]).push({id,lat:+x.lat.toFixed(5),lon:+x.lon.toFixed(5),src:String(x.source).split('|')[0].trim()})}}}
const out={v:1,basis:basis||"owner's recorded ADS-B",a,h}
fs.writeFileSync(OUT,JSON.stringify(out)+'\n')
console.log(`${Object.keys(a).length} airports with arrival sectors, ${Object.values(h).reduce((n,x)=>n+x.length,0)} holding fixes with sourced coordinates -> ${path.relative(ROOT,OUT)} (${fs.statSync(OUT).size} bytes)`)
