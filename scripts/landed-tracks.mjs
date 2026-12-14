// Landed tracks from the owner's recorded sweeps (wip/model/data/sweeps*.jsonl.gz), built exactly as wip/model/make_dataset.mjs does:
// track = hex+callsign, airline-style callsigns only, fixes >= 20 s apart, a gap > 3 h starts a new track; the landing airport and
// time come from make_dataset's destAt test (low, descending, pointing at an airport). Used by holding-backtest.mjs.
// Exports loadLanded(modelDir, airportsJson) -> [{hex,cs,type,fx:[{t,lon,lat,alt,gs,trk,rate}],A:{c,icao,ll,big},landT,j0}]
import fs from 'fs';import zlib from 'zlib';import readline from 'readline'
const R=x=>x*Math.PI/180
export const gcd=(a,b)=>2*Math.asin(Math.min(1,Math.sqrt(Math.sin(R(b[1]-a[1])/2)**2+Math.cos(R(a[1]))*Math.cos(R(b[1]))*Math.sin(R(b[0]-a[0])/2)**2)))*3440.065
const brg=(a,b)=>{const y=Math.sin(R(b[0]-a[0]))*Math.cos(R(b[1])),x=Math.cos(R(a[1]))*Math.sin(R(b[1]))-Math.sin(R(a[1]))*Math.cos(R(b[1]))*Math.cos(R(b[0]-a[0]));return (Math.atan2(y,x)*180/Math.PI+360)%360}
const ang=(a,b)=>{const d=Math.abs(a-b)%360;return d>180?360-d:d}
export async function loadLanded(modelDir,airportsJson){
  const APS=JSON.parse(fs.readFileSync(airportsJson,'utf8')).map(([c,icao,la,lo,city,name,t])=>({c,icao,ll:[lo,la],big:t==='l'}))
  const near=(q,nm)=>APS.filter(a=>Math.abs(a.ll[1]-q[1])<nm/55&&gcd(q,a.ll)<nm)
  const destAt=f=>{if(!(f.rate< -300&&f.alt>0&&f.alt<7000&&f.gs>100&&f.trk!=null))return null;const q=[f.lon,f.lat];let best=null,bs=1e9
    for(const a of near(q,Math.min(35,f.alt/250+10))){const d=gcd(q,a.ll),off=ang(f.trk,brg(q,a.ll));if(off>(d<8?60:25)||f.alt>d*(a.big?500:300)+(a.big?2500:1000))continue;const s=d*(1+off/15)*(a.big?1:3);if(s<bs){bs=s;best=a}}return best}
  const AL=/^[A-Z]{3}\d/,tr=new Map()
  for(const f of ['sweeps.jsonl.gz','sweeps2.jsonl.gz','sweeps3.jsonl.gz'])for await(const l of readline.createInterface({input:fs.createReadStream(modelDir+'/data/'+f).pipe(zlib.createGunzip())})){if(!l)continue
    for(const a of JSON.parse(l).ac){const [t,hex,cs0,lat,lon,alt,gs,trk,rate,type]=a,cs=(cs0||'').trim();if(!hex||lat==null||!AL.test(cs))continue;const T=t*1000
      let s=tr.get(hex+cs);if(s&&T-s.fx[s.fx.length-1].t>3*3600e3){tr.set(hex+cs+'#'+T,s);s=null}
      if(!s)tr.set(hex+cs,s={hex,cs,type,fx:[]});if(!s.fx.length||s.fx[s.fx.length-1].t<T-20e3)s.fx.push({t:T,lon,lat,alt,gs,trk,rate:rate||0})}}
  const out=[]
  for(const s of tr.values()){s.fx.sort((a,b)=>a.t-b.t);const F=s.fx;if(F.length<3)continue;let j=-1,A=null,j0=-1
    for(let k=0;k<F.length;k++)if(destAt(F[k])){j0=j=k;for(let m=j+1;m<F.length&&F[m].t-F[j].t<20*60e3;m++)if(destAt(F[m]))j=m;A=destAt(F[j]);break}
    if(!A)continue;out.push({...s,A,landT:F[j].t,j0})}
  return out}
