// Back-test of the holding detector (site/holding.js) on the owner's recorded ADS-B (wip/model/data/sweeps*.jsonl.gz).
// Run: node scripts/holding-backtest.mjs [--json out.json]
// 1. Builds landed tracks as make_dataset.mjs does (scripts/landed-tracks.mjs) and runs the detector causally at every fix
//    (only fixes up to that moment are used), up to the first landing fix.
// 2. For every fix where it says "holding", compares the app's straight-in estimate (etaBase, as in site/app.js for a plane below
//    cruise height) with the recorded landing time, with and without the holding extra (several candidate rules).
// Errors are minutes, predicted minus actual (negative = the estimate was too early). Each flight counts once (its fixes averaged).
import fs from 'fs';import path from 'path';import {fileURLToPath} from 'url';import {createRequire} from 'module';import {loadLanded} from './landed-tracks.mjs'
const HERE=path.dirname(fileURLToPath(import.meta.url)),ROOT=path.resolve(HERE,'..'),H=createRequire(import.meta.url)(ROOT+'/site/holding.js')
const L=await loadLanded(ROOT+'/wip/model',ROOT+'/site/airports.json')
// etaBase from site/app.js for a plane that is not in level cruise above 25,000 ft (always true in a hold); type unknown -> 450 kt cruise
const etaBase=(f,left)=>{const far=Math.max(f.gs||0,450*Math.min(1,.75+left/2000)),near=Math.max(f.gs||0,160),w=Math.min(1,Math.max(0,(left-150)/100)),v=near+(far-near)*w;return left/v*60+Math.min(10,left/20)}
const RULES={none:()=>0,remaining_lap:st=>H.extraMin(st),full_lap:st=>st.lap||4.5,elapsed:st=>st.mins,elapsed_cap10:st=>Math.min(10,st.mins),fixed4:()=>4}
const per=[],byAp={};let nFix=0
for(const p of L){const F=p.fx.slice(0,p.j0+1),errs=Object.fromEntries(Object.keys(RULES).map(k=>[k,[]]));let first=null,last=null
  for(let i=0;i<F.length;i++){const st=H.state(F.slice(Math.max(0,i-40),i+1),p.A.ll);if(!st)continue;nFix++;const f=F[i],left=H.gcd([f.lon,f.lat],p.A.ll),base=f.t+etaBase(f,left)*6e4
    if(!first)first={t:f.t,st};last={t:f.t,st};for(const k in RULES)errs[k].push((base+RULES[k](st)*6e4-p.landT)/6e4)}
  if(!first)continue;byAp[p.A.c]=(byAp[p.A.c]||0)+1
  per.push({cs:p.cs,hex:p.hex,ap:p.A.c,firstAt:new Date(first.t).toISOString(),minsToLand:+((p.landT-first.t)/6e4).toFixed(1),holdSeenMin:+(last.st.mins).toFixed(1),alt:first.st.alt,fixes:errs.none.length,err:Object.fromEntries(Object.entries(errs).map(([k,v])=>[k,+(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2)]))})}
const q=(a,x)=>{const s=[...a].sort((m,n)=>m-n);return s[Math.min(s.length-1,Math.floor(x*s.length))]}
const summ=k=>{const e=per.map(r=>r.err[k]),ae=e.map(Math.abs);return {mae:+(ae.reduce((a,b)=>a+b,0)/ae.length).toFixed(2),median_abs:+q(ae,.5).toFixed(2),mean_signed:+(e.reduce((a,b)=>a+b,0)/e.length).toFixed(2),better_than_none:per.filter(r=>Math.abs(r.err[k])<Math.abs(r.err.none)).length}}
// bootstrap over flights: how often remaining_lap beats none on MAE
let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;let wins=0;const B=2000
for(let b=0;b<B;b++){let a=0,c=0;for(let i=0;i<per.length;i++){const r=per[Math.floor(rnd()*per.length)];a+=Math.abs(r.err.none);c+=Math.abs(r.err.remaining_lap)}if(c<a)wins++}
const out={tracks:L.length,tracks_with_hold:per.length,holding_fixes:nFix,by_airport:Object.fromEntries(Object.entries(byAp).sort((a,b)=>b[1]-a[1])),rules:Object.fromEntries(Object.keys(RULES).map(k=>[k,summ(k)])),bootstrap_remaining_lap_beats_none:+(wins/B).toFixed(3),flights:per}
console.log(JSON.stringify({...out,flights:undefined},null,1))
const j=process.argv.indexOf('--json');if(j>0)fs.writeFileSync(process.argv[j+1],JSON.stringify(out,null,1))
