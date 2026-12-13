// Accessibility and battery checks (workstream 21).
// measureFlight() restores a boarded session with a mocked live plane, fast-forwards a 2-hour flight with page.clock
// (visible, then hidden for 30 minutes, then visible to landing) and counts the work the page does: timers fired,
// rAF callbacks, map repaints, network requests and CDP Performance metrics. scripts/battery-compare.mjs runs the same
// function against the live app's site/ (baseline) and this branch's site/.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const NM=3440.065,rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI,MIN=60e3;
function gcd(a,b){const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2)))*NM}
function bearing(a,b){const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return (deg(Math.atan2(Math.sin(l2-l1)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(l2-l1)))+360)%360}
function interp(a,b,t){const d=gcd(a,b)/NM;if(d<1e-9)return a;const A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d),[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];
  const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);return [deg(Math.atan2(y,x)),deg(Math.atan2(z,Math.hypot(x,y)))]}
export const HEX='a1b2c3',CS='TST123';
const O={code:'ATL',city:'Atlanta',ll:[-84.4277,33.6407]},D={code:'BOS',city:'Boston',ll:[-71.0052,42.3656]};
// The mocked plane: takes off at t0, climbs 2,000 ft/min to 35,000 ft, cruises, descends over the last 20 minutes and lands at t0 + flightMin.
function planeAt(t,t0,flightMin){const m=(t-t0)/MIN,f=Math.min(1,Math.max(0,m/flightMin)),ll=interp(O.ll,D.ll,f),landed=m>=flightMin;
  const alt=landed?'ground':Math.round(Math.max(1500,Math.min(35000,m*2000,(flightMin-m)*1750)));const gs=landed?12:Math.round(gcd(O.ll,D.ll)/(flightMin/60));
  return {hex:HEX,flight:CS+'  ',lat:ll[1],lon:ll[0],alt_baro:alt,gs,track:landed?60:Math.round(bearing(ll,D.ll)),baro_rate:landed?0:m<17.5?2000:flightMin-m<20?-1750:0,t:'A320',r:'N123TS',seen_pos:0,category:'A3'}}
const packAc=a=>[a.hex,a.flight.trim(),a.lat,a.lon,a.alt_baro==='ground'?-1:a.alt_baro,a.gs,a.track,a.baro_rate,a.t,a.r,0,a.category,'','',''];
// a light crowd of other planes near the route, so crowd redraws cost something
function crowd(t){const out=[];for(let i=0;i<40;i++){const ll=interp(O.ll,D.ll,(i+.5)/40);out.push({hex:'c0'+String(i).padStart(4,'0'),flight:'CRW'+(100+i),lat:ll[1]+(i%5-2)*.6,lon:ll[0]+(i%3-1)*.8,alt_baro:30000+i*100,gs:420,track:(i*37)%360,baro_rate:0,t:'B738',r:'',seen_pos:0,category:'A3'})}return out}
// Counters, installed after Playwright's fake clock so they wrap the fake timers.
const COUNT=()=>{const P=window.__perf={to:0,iv:0,raf:0,ann:[]};const w=window,st=w.setTimeout,si=w.setInterval,ra=w.requestAnimationFrame;
  w.setTimeout=function(f,...a){if(typeof f==='function'){const g=f;f=function(){P.to++;return g.apply(this,arguments)}}return st.call(w,f,...a)};
  w.setInterval=function(f,...a){if(typeof f==='function'){const g=f;f=function(){P.iv++;return g.apply(this,arguments)}}return si.call(w,f,...a)};
  w.requestAnimationFrame=function(f){return ra.call(w,function(){P.raf++;return f.apply(this,arguments)})};
  // test-only stand-in for a hidden tab: headless Chromium is always visible
  w.__hid=false;Object.defineProperty(document,'hidden',{configurable:true,get:()=>w.__hid});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>w.__hid?'hidden':'visible'})};
export async function measureFlight(openApp,{flightMin=120,hideFrom=60,hideMin=30,afterMin=5,step=5e3}={}){
  const t0=Math.floor(Date.now()/MIN)*MIN;let now=t0;const net=[];
  const traffic=()=>({ac:[packAc(planeAt(now,t0,flightMin))]});
  const focus={hex:HEX,cs:CS,fn:'TS 123',route:{o:O,d:D,airline:'Test Air',iata:'TS123'},start:t0,seen:t0,maxAlt:0,preds:[],task:'Chapter 4',eta:t0+flightMin*MIN,landedAt:null,trail:[],alts:[],chimed:false,startFrac:0,sim:null};
  const a=await openApp({storage:{'ft2.focus':focus,'ft2.chime':false,'ft2.view':{c:[-78,38],z:5.5},'ft2.deck':true},
    api:{'/api/traffic':traffic,'/api/world':{ac:[]},'/api/geo':{},'/api/config':{}},
    ext:[{match:'api.airplanes.live/v2/hex/',fn:()=>({ac:[planeAt(now,t0,flightMin)]})},{match:'api.airplanes.live/v2/point/',fn:()=>({ac:[planeAt(now,t0,flightMin),...crowd(now)]})},
      {match:'api.adsbdb.com',status:404,json:{response:'unknown'}},{match:'opensky-network.org',json:{states:[]}},{match:'api.adsb.lol',json:[]},{match:'open-meteo.com',json:{}},
      {match:'open.spotify.com',body:'',type:'text/html'},{match:'wikipedia.org',status:404,json:{}},{match:'airport-data.com',status:404,body:''}]});
  const {page,ctx}=a;
  await page.clock.install({time:t0});await ctx.addInitScript(COUNT);
  page.on('request',r=>{const u=new URL(r.url());net.push(u.host===new URL(page.url()).host?u.pathname:u.host+u.pathname.replace(/\/[^/]*\d[^/]*$/,'/…'))});
  await page.reload();await page.waitForFunction(()=>!!(window.__ft&&window.__ft.map),null,{timeout:20000});
  await page.waitForFunction(()=>window.__ft.map.isStyleLoaded()&&!!window.__ft.map.getSource('planes'),null,{timeout:20000}).catch(()=>{});
  await page.evaluate(()=>{const P=window.__perf;P.ren=0;window.__ft.map.on('render',()=>P.ren++);
    // what the countdown's live region says, and when (to check it stays quiet)
    const sr=document.getElementById('xSr');if(sr)new MutationObserver(()=>{const t=sr.textContent.trim();if(t)P.ann.push([Date.now(),t])}).observe(sr,{childList:true,characterData:true,subtree:true})});
  const cdp=await ctx.newCDPSession(page);await cdp.send('Performance.enable');
  const snap=async()=>{const m=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));const p=await page.evaluate(()=>({...window.__perf,ann:window.__perf.ann.length}));return {...p,m,net:net.length,real:Date.now()}};
  const diff=(x,y,label,mins)=>({phase:label,minutes:mins,timeouts:y.to-x.to,intervals:y.iv-x.iv,timers:y.to-x.to+y.iv-x.iv,raf:y.raf-x.raf,renders:y.ren-x.ren,requests:y.net-x.net,
    scriptMs:Math.round((y.m.ScriptDuration-x.m.ScriptDuration)*1e3),taskMs:Math.round((y.m.TaskDuration-x.m.TaskDuration)*1e3),layouts:y.m.LayoutCount-x.m.LayoutCount,styles:y.m.RecalcStyleCount-x.m.RecalcStyleCount,realS:Math.round((y.real-x.real)/100)/10});
  const run=async mins=>{const end=now+mins*MIN;while(now<end){const d=Math.min(step,end-now);now+=d;await page.clock.runFor(d);await page.waitForTimeout(5)}};
  const setHidden=h=>page.evaluate(h=>{window.__hid=h;document.dispatchEvent(new Event('visibilitychange'))},h);
  const phases=[];const s0=await snap();
  await run(hideFrom);const s1=await snap();phases.push(diff(s0,s1,'visible',hideFrom));
  await setHidden(true);await run(hideMin);const s2=await snap();phases.push(diff(s1,s2,'hidden',hideMin));
  await setHidden(false);const rest=flightMin-hideFrom-hideMin+afterMin;await run(rest);const s3=await snap();phases.push(diff(s2,s3,'visible, to landing',rest));
  const total=diff(s0,s3,'whole flight',flightMin+afterMin);
  const state=await page.evaluate(()=>({landed:!!window.__ft.S.landedAt,view:window.__ft.S.view,ann:window.__perf.ann,title:document.title}));
  const byHost={};for(const u of net.slice(s0.net)){byHost[u]=(byHost[u]||0)+1}
  return {phases,total,state,byHost,a,t0}}
export function table(rows,cols){const head='| '+cols.join(' | ')+' |\n|'+cols.map(()=>'---').join('|')+'|\n';return head+rows.map(r=>'| '+cols.map(c=>r[c]??'').join(' | ')+' |').join('\n')}
const COLS=['phase','minutes','timers','raf','renders','requests','scriptMs','taskMs','layouts','styles','realS'];
export const tests=[
  {name:'2-hour flight: battery counters and sparse countdown announcements',timeout:900e3,fn:async({openApp,assert})=>{
    const r=await measureFlight(openApp,{flightMin:+(process.env.FT_FLIGHT_MIN||120)});const {a}=r;
    try{
      console.log(table([...r.phases,r.total],COLS));console.log('requests:',JSON.stringify(r.byHost));console.log('announcements:',JSON.stringify(r.state.ann.map(x=>[Math.round((x[0]-r.t0)/MIN),x[1]])));
      if(a.unmocked.length)console.log('unmocked:',[...new Set(a.unmocked.map(u=>new URL(u).host))].join(', '));
      fs.mkdirSync(path.join(HERE,'out'),{recursive:true});fs.writeFileSync(path.join(HERE,'out','battery-branch.json'),JSON.stringify({phases:r.phases,total:r.total,byHost:r.byHost,ann:r.state.ann},null,1));
      assert.ok(r.state.landed,'the session should have landed');
      const hid=r.phases[1];assert.equal(hid.renders,0,'no map repaints while hidden');
      // live-region announcements: a handful over two hours, never one per second or minute
      const ann=r.state.ann;assert.ok(ann.length>=3&&ann.length<=10,`announcements: ${ann.length}`);
      assert.ok(ann.some(x=>/landed/i.test(x[1])),'landing is announced');
      assert.deepEqual(a.errors,[]);
    }finally{await a.close()}}},
];
