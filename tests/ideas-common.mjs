// Helpers shared by the tests/ideas-*.test.mjs files (descent review, breaks, boarding plan and debrief).
// Not a test file itself: run-all.mjs only loads *.test.mjs.
import fs from 'node:fs';import path from 'node:path';import {OUT} from './lib.mjs';
export const MIN=6e4;
export const ORD=[-87.9048,41.9786],JFK=[-73.7789,40.6398];
export const ROUTE={o:{code:'ORD',city:'Chicago',ll:ORD},d:{code:'JFK',city:'New York',ll:JFK},airline:'American Airlines',iata:'AA100',icao:'',fixed:1};
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// a flashcard deck in the study.js storage format; every card is in review and due at `due` (ms), most overdue first
export function deck(id,n,due){return {id,name:'Deck '+id.toUpperCase(),cards:Array.from({length:n},(_,i)=>({id:id+'c'+i,t:`Term ${id}${i}`,d:`Meaning ${id}${i}`})),
  srs:Array.from({length:n},(_,i)=>({due:due-i*1000,ivl:3,ease:2.5,reps:2,lapses:0,st:0})),opt:{ans:'d',star:false,np:20},nd:{k:0,n:0},at:due-86400e3}}
// poll a page function from Node (page.waitForFunction polls with timers that a paused page.clock never fires)
export async function until(page,fn,arg,ms=8000,what='condition'){const t0=Date.now();for(;;){const v=await page.evaluate(fn,arg);if(v)return v;if(Date.now()-t0>ms)throw new Error('timed out waiting for '+what);await sleep(60)}}
// click through the DOM (no actionability waits, which rely on animation frames)
export const tap=(page,sel)=>page.evaluate(s=>{const e=document.querySelector(s);if(!e)throw new Error('no element '+s);e.click();return true},sel);
export const text=(page,sel)=>page.evaluate(s=>{const e=document.querySelector(s);return e&&!e.hidden?e.textContent.replace(/\s+/g,' ').trim():''},sel);
// fake the page's clock from time T, reload so every app timer runs on it, then pause it a little later
export async function freeze(page,T){await page.clock.install({time:T});await page.reload();await until(page,()=>!!(window.__ft&&window.__ft.S),null,20000,'app');await page.clock.pauseAt(T+30e3);return T+30e3}
// start a simulated ORD-JFK flight of `mins` minutes (at the gate now) and board it from the flight view
export async function boardSim(page,mins,{before}={}){
  await page.evaluate(([R,m])=>{const f=window.__ft;f.startSim(f.simModel(R.o.ll,R.d.ll,Date.now(),m*6e4,'NB'),{...R,fixed:undefined},'sim','')},[ROUTE,mins]);
  await until(page,()=>!!window.CABIN&&!!document.getElementById('fStart')&&!document.getElementById('fStart').disabled,null,15000,'flight view');
  if(before)await before(page);
  await tap(page,'#fStart');await until(page,()=>!!window.__ft.S.focus,null,5000,'session');
  return page.evaluate(()=>window.__ft.S.focus.start);
}
// minutes since the session started, by the page's clock
export const mins=page=>page.evaluate(()=>(Date.now()-window.__ft.S.focus.start)/6e4);
// save a canvas from the page as tests/out/<name>.png
export async function saveCanvas(page,expr,name){const url=await page.evaluate(expr);fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,name+'.png'),Buffer.from(url.split(',')[1],'base64'))}
// Real (non-simulated) plane, mocked: flies ORD->JFK at 450 kt; level at FL350 for `level` minutes after T, then descends
// 2000 ft/min. `cur` is read on every request, so the test moves the plane by moving cur.t.
export function realTraffic(cur,{level=6,startNm=300}={}){
  const D=gcd(ORD,JFK),fix=()=>{const m=(cur.t-cur.T)/MIN,nm=Math.max(5,startNm-7.5*m),fr=nm/D,lon=JFK[0]+(ORD[0]-JFK[0])*fr,lat=JFK[1]+(ORD[1]-JFK[1])*fr;
    const alt=m<level?35000:Math.max(3000,Math.round(35000-2000*(m-level))),rate=m<level?0:-2000;
    return {hex:'a1b2c3',flight:'AAL100  ',lat,lon,alt_baro:alt,gs:450,track:96,baro_rate:rate,t:'B738',r:'N100AA',seen_pos:0,category:'A3'}};
  const pack=a=>[a.hex,a.flight.trim(),a.lat,a.lon,a.alt_baro,a.gs,a.track,a.baro_rate,a.t,a.r,0,a.category,'','',''];
  return {
    api:{'/api/traffic':u=>{if(u.searchParams.get('hex')){cur.hits++;return {ac:[pack(fix())]}}return {ac:[]}}},
    ext:[{match:/api\.airplanes\.live\/v2\/hex\//,fn:()=>{cur.hits++;return {json:{ac:[fix()]}}}},{match:/api\.airplanes\.live\/v2\//,json:{ac:[]}}],
    focus:()=>({hex:'a1b2c3',cs:'AAL100',fn:'AA 100',route:ROUTE,start:cur.T-20*MIN,seen:cur.T,maxAlt:35000,preds:[],task:'',eta:cur.T+45*MIN,landedAt:null,trail:[],alts:[],chimed:false,startFrac:.4,sim:null})
  };
}
// advance the page clock by ms and wait until the next poll of the plane has been answered and handled
export async function poll(page,cur,ms=8000){const h=cur.hits;cur.t+=ms;await page.clock.fastForward(ms);const t0=Date.now();while(cur.hits===h&&Date.now()-t0<3000)await sleep(20);await sleep(40)}
function gcd(a,b){const r=Math.PI/180,dl=(b[1]-a[1])*r,dn=(b[0]-a[0])*r,h=Math.sin(dl/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dn/2)**2;return 2*3440.065*Math.asin(Math.sqrt(h))}
