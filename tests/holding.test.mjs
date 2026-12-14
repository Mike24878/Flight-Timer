// Unit tests for the holding detector (site/holding.js) and the arrivals data file. Pure Node: no browser is opened.
// Synthetic tracks (a racetrack hold, a straight-in, a vectored approach, a descending turn, a far-away circle) and three
// recorded tracks from the owner's ADS-B (tests/holding-fixtures.json: two holds, one vectored approach into LHR).
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';
const HERE=path.dirname(fileURLToPath(import.meta.url)),H=createRequire(import.meta.url)(path.join(HERE,'..','site','holding.js'));
const EHAM=[4.7639,52.3086];
// Fly a path from `start` (lon,lat) given a list of [seconds, turn rate deg/s, climb fpm] segments; sample every dt seconds.
function fly(start,hdg,kt,alt,segs,dt,t0=Date.UTC(2026,11,12,7)){const F=[];let [lon,lat]=start,t=0,h=hdg,a=alt,next=0;
  for(const [secs,rate,fpm] of segs)for(let s=0;s<secs;s++){if(t>=next){F.push({t:t0+t*1e3,lon,lat,alt:Math.round(a),gs:kt,trk:(h+360)%360});next+=dt}
    h+=rate;a+=fpm/60;const d=kt/3600;lat+=d*Math.cos(h*Math.PI/180)/60;lon+=d*Math.sin(h*Math.PI/180)/60/Math.cos(lat*Math.PI/180);t++}
  return F}
// a standard racetrack: 1-minute legs, rate-one turns (3 deg/s), right turns
const lap=(n)=>Array.from({length:n},()=>[[60,0,0],[60,3,0],[60,0,0],[60,3,0]]).flat();
const at=(lon,lat)=>[EHAM[0]+lon,EHAM[1]+lat];
const holdLast=F=>H.state(F,EHAM,null);
export const tests=[
  {name:'racetrack hold near EHAM is found (75 s and 8 s sampling)',fn:async({assert})=>{
    for(const dt of [75,8]){const F=fly(at(.4,.25),90,230,14000,[[300,0,-1000],...lap(3)],dt);const st=holdLast(F);
      assert.ok(st,'no hold at dt='+dt);assert.equal(st.dir,'R');assert.equal(st.fix,null,'no fix may be named without sourced coordinates');
      assert.ok(st.mins>=6&&st.mins<=14,'hold length '+st.mins);assert.ok(Math.abs(st.alt-9000)<300)}}},
  {name:'fix is named only when a sourced fix is within a few nm of the circle',fn:async({assert})=>{
    const F=fly(at(.4,.25),90,230,9000,[[120,0,0],...lap(3)],75),st=holdLast(F);
    assert.equal(H.state(F,EHAM,[{id:'TESTA',lon:st.c[0],lat:st.c[1]}]).fix,'TESTA');
    assert.equal(H.state(F,EHAM,[{id:'FARAWAY',lon:st.c[0]+.6,lat:st.c[1]}]).fix,null,'a fix 20 nm away must not be named');
    assert.equal(H.state(F,EHAM,[{id:'NOCOORD',lon:null,lat:null}]).fix,null)}},
  {name:'straight-in, vectored approach, descending turn and far circle are not holds',fn:async({assert})=>{
    const straight=fly(at(-.9,0),90,250,8000,[[900,0,-500]],75);assert.equal(holdLast(straight),null);
    // downwind, base, final: 180 degrees of turning in all
    for(const dt of [75,8]){const vect=fly(at(-.3,.25),90,210,6000,[[240,0,-800],[30,3,-800],[90,0,-800],[30,3,-800],[200,0,-800]],dt);
      for(let i=0;i<vect.length;i++)assert.equal(H.at(vect,i,EHAM),null,'vectored approach flagged at fix '+i+' dt='+dt)}
    // a full circle while descending 1500 ft/min is not "level"
    const desc=fly(at(.3,.2),90,230,12000,[[120,0,-1500],[150,3,-1500],[120,0,-1500],[150,3,-1500],[120,0,-1500]],75);assert.equal(holdLast(desc),null);
    // a hold 100 nm from the destination is not this airport's hold
    const far=fly(at(2.6,.6),90,230,9000,[[120,0,0],...lap(3)],75);assert.equal(holdLast(far),null);
    // a slow plane circling (survey, training)
    const slow=fly(at(.4,.25),90,110,4000,[[120,0,0],...lap(3)],75);assert.equal(holdLast(slow),null)}},
  {name:'recorded tracks: two holds found, a vectored approach into LHR is not',fn:async({assert})=>{
    const X=JSON.parse(fs.readFileSync(path.join(HERE,'holding-fixtures.json'),'utf8'));
    const conv=a=>a.map(([t,lon,lat,alt,gs,trk])=>({t,lon,lat,alt,gs,trk}));
    for(const k of ['BAW212','RYR445']){const F=conv(X[k].fx);let hit=0;for(let i=0;i<F.length;i++)if(H.at(F,i,X[k].dest))hit++;assert.ok(hit>0,k+' hold not found')}
    const k=Object.keys(X).find(x=>x.startsWith('APPROACH_')),F=conv(X[k].fx);for(let i=0;i<F.length;i++)assert.equal(H.at(F,i,X[k].dest),null,k+' flagged at '+i)}},
  {name:'a hold that ended (straight and level for the last 2 minutes) is not reported, so no extra time',fn:async({assert})=>{
    for(const dt of [75,8]){const F=fly(at(.4,.25),90,230,9000,[[120,0,0],...lap(3),[150,0,0]],dt);assert.equal(holdLast(F),null,'rolled-out hold still reported at dt='+dt)}}},
  {name:'extra time while holding is the rest of the current circle (0 to one lap)',fn:async({assert})=>{
    assert.equal(H.extraMin(null),0);assert.equal(H.extraMin({lap:4,turn:360}),4);
    assert.ok(Math.abs(H.extraMin({lap:4,turn:540})-2)<1e-9);assert.ok(Math.abs(H.extraMin({lap:null,turn:-450})-4.5*.75)<1e-9)}},
  {name:'site/arrivals.json is small and well formed',fn:async({assert})=>{
    const p=path.join(HERE,'..','site','arrivals.json'),d=JSON.parse(fs.readFileSync(p,'utf8'));assert.ok(fs.statSync(p).size<40000);
    assert.equal(d.v,1);assert.ok(/recorded/.test(d.basis));assert.ok(d.a.AMS&&d.a.AMS.i==='EHAM');
    for(const [k,v] of Object.entries(d.a)){assert.match(k,/^[A-Z0-9]{3}$/);assert.ok(v.s.length>=1&&v.s.every(([s,x])=>/^(N|NE|E|SE|S|SW|W|NW)$/.test(s)&&x>0&&x<=1))}
    for(const L of Object.values(d.h))for(const x of L)assert.ok(Number.isFinite(x.lat)&&Number.isFinite(x.lon)&&/^https?:/.test(x.src))}},
];
