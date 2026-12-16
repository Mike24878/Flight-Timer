// Accessibility and battery checks (workstream 21).
// measureFlight() restores a boarded session with a mocked live plane, fast-forwards a 2-hour flight with page.clock
// (visible, then hidden for 30 minutes, then visible to landing) and counts the work the page does: timers fired,
// rAF callbacks, map repaints, network requests and CDP Performance metrics. scripts/battery-compare.mjs runs the same
// function against the live app's site/ (baseline) and this branch's site/.
import {fakeClockErrors} from './lib.mjs';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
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
  // The fake clock runs a whole step of frames inside one task, and WebGL 2 fences only signal between tasks, so MapLibre's
  // globe error measurement (a fence it polls every frame) would wait forever and keep the map drawing nonstop. On a real
  // device the fence signals within a frame or two: finish the GPU work and report it signalled, as it would be by then.
  if(w.WebGL2RenderingContext){const G=w.WebGL2RenderingContext.prototype,cw=G.clientWaitSync;
    G.clientWaitSync=function(sync,flags,timeout){const r=cw.call(this,sync,flags,timeout);if(r!==this.TIMEOUT_EXPIRED)return r;this.finish();return this.ALREADY_SIGNALED}}
  // test-only stand-in for a hidden tab: headless Chromium is always visible
  w.__hid=false;Object.defineProperty(document,'hidden',{configurable:true,get:()=>w.__hid});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>w.__hid?'hidden':'visible'})};
export async function measureFlight(openApp,{flightMin=120,hideFrom=flightMin/2,hideMin=flightMin/4,afterMin=5,step=5e3,logEvery=10,size={width:900,height:560},log=()=>{}}={}){
  const t0=Math.floor(Date.now()/MIN)*MIN;let now=t0;const net=[];
  const traffic=()=>({ac:[packAc(planeAt(now,t0,flightMin))]});
  const focus={hex:HEX,cs:CS,fn:'TS 123',route:{o:O,d:D,airline:'Test Air',iata:'TS123'},start:t0,seen:t0,maxAlt:0,preds:[],task:'Chapter 4',eta:t0+flightMin*MIN,landedAt:null,trail:[],alts:[],chimed:false,startFrac:0,sim:null};
  const a=await openApp({storage:{'ft2.focus':focus,'ft2.chime':false,'ft2.view':{c:[-78,38],z:5.5},'ft2.deck':true},
    api:{'/api/traffic':traffic,'/api/world':{ac:[]},'/api/geo':{},'/api/config':{}},
    ext:[{match:'api.airplanes.live/v2/hex/',fn:()=>({ac:[planeAt(now,t0,flightMin)]})},{match:'api.airplanes.live/v2/point/',fn:()=>({ac:[planeAt(now,t0,flightMin),...crowd(now)]})},
      {match:'api.adsbdb.com',status:404,json:{response:'unknown'}},{match:'opensky-network.org',json:{states:[]}},{match:'api.adsb.lol',json:[]},{match:'open-meteo.com',json:{}},
      {match:'open.spotify.com',body:'',type:'text/html'},{match:'wikipedia.org',status:404,json:{}},{match:'airport-data.com',status:404,body:''}]});
  const {page,ctx}=a;
  // a smaller desktop window than usual: every map repaint is drawn by a software GPU here, so pixels cost real time
  if(size)await page.setViewportSize(size);await page.clock.install({time:t0});await ctx.addInitScript(COUNT);
  page.on('request',r=>{const u=new URL(r.url());net.push(u.host===new URL(page.url()).host?u.pathname:u.host+u.pathname.replace(/\/[^/]*\d[^/]*$/,'/…'))});
  await page.reload();await page.waitForFunction(()=>!!(window.__ft&&window.__ft.map),null,{timeout:20000});
  await page.waitForFunction(()=>window.__ft.map.isStyleLoaded()&&!!window.__ft.map.getSource('planes'),null,{timeout:20000}).catch(()=>{});
  await page.evaluate(()=>{const P=window.__perf,map=window.__ft.map;P.ren=0;P.ease=0;P.setData=0;P.paint=0;P.why={};
    // why each frame was drawn (diagnostics): camera moving, a paint transition, label fades, the globe's own animation, tiles
    map.on('render',()=>{P.ren++;const st=map.style,f=(o,k,...a)=>{try{return !!(o&&o[k]&&o[k](...a))}catch(e){return false}};
      const tr=[];if(f(st,'hasTransitions')){for(const n of ['light','sky','projection'])if(f(st[n],'hasTransition'))tr.push(n);
        for(const [id,l] of Object.entries(st._layers||{}))if(f(l,'hasTransition'))tr.push(id);for(const [id,c] of Object.entries(st.sourceCaches||st.tileManagers||{}))if(f(c,'hasTransition'))tr.push('src:'+id);if(!tr.length)tr.push('?')}
      const k=[map.isMoving()&&'move',tr.length&&'trans('+tr.join(',')+')',st&&f(st.placement,'hasTransitions',performance.now())&&'fade',st&&f(st.projection,'isRenderingDirty')&&'proj',!f(map,'areTilesLoaded')&&'tiles'].filter(Boolean).join('+')||'other';P.why[k]=(P.why[k]||0)+1});
    // camera moves, and for each ease what set it off: a padding change or how far the view centre moved (px)
    P.easeWhy={};for(const m of ['easeTo','flyTo','jumpTo']){const o=map[m];map[m]=function(opt){P.ease++;try{const mp=map.getPadding(),pd=opt&&opt.padding,c=opt&&opt.center;
      const k=m+':'+(pd&&['left','right','top','bottom'].some(x=>(pd[x]||0)!==(mp[x]||0))?'padding '+JSON.stringify(mp)+'->'+JSON.stringify(pd):c?(d=>d<3?'<3px':d<10?'<10px':d<50?'<50px':'>=50px')(Math.hypot(map.project(c).x-map.project(map.getCenter()).x,map.project(c).y-map.project(map.getCenter()).y)):'other');
      P.easeWhy[k]=(P.easeWhy[k]||0)+1}catch(e){}return o.apply(this,arguments)}}
    {const o=map.setPaintProperty;map.setPaintProperty=function(){P.paint++;return o.apply(this,arguments)}}
    {const src=map.getSource('sel'),pr=src&&Object.getPrototypeOf(src),o=pr&&pr.setData;if(o)pr.setData=function(){P.setData++;return o.apply(this,arguments)}}
    // what the countdown's live region says, and when (to check it stays quiet)
    for(const id of ['xSr','toast']){const el=document.getElementById(id);if(el)new MutationObserver(()=>{const t=el.textContent.trim();if(t)P.ann.push([Date.now(),t,id])}).observe(el,{childList:true,characterData:true,subtree:true})}});
  const cdp=await ctx.newCDPSession(page);await cdp.send('Performance.enable');
  const snap=async()=>{const m=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));const p=await page.evaluate(()=>({...window.__perf,why:{...window.__perf.why},easeWhy:{...window.__perf.easeWhy},ann:window.__perf.ann.length}));return {...p,m,net:net.length,real:Date.now()}};
  const diff=(x,y,label,mins)=>({phase:label,minutes:mins,timeouts:y.to-x.to,intervals:y.iv-x.iv,timers:y.to-x.to+y.iv-x.iv,raf:y.raf-x.raf,renders:y.ren-x.ren,eases:y.ease-x.ease,setData:y.setData-x.setData,paints:y.paint-x.paint,easeWhy:Object.fromEntries(Object.entries(y.easeWhy).map(([k,v])=>[k,v-(x.easeWhy[k]||0)]).filter(e=>e[1])),why:Object.fromEntries(Object.entries(y.why).map(([k,v])=>[k,v-(x.why[k]||0)]).filter(e=>e[1])),requests:y.net-x.net,
    scriptMs:Math.round((y.m.ScriptDuration-x.m.ScriptDuration)*1e3),taskMs:Math.round((y.m.TaskDuration-x.m.TaskDuration)*1e3),layouts:y.m.LayoutCount-x.m.LayoutCount,styles:y.m.RecalcStyleCount-x.m.RecalcStyleCount,realS:Math.round((y.real-x.real)/100)/10});
  const run=async mins=>{const end=now+mins*MIN;while(now<end){const d=Math.min(step,end-now);now+=d;await page.clock.runFor(d);await page.waitForTimeout(5);
    if((now-t0)%(logEvery*MIN)===0)log(`  ${(now-t0)/MIN} min: ${JSON.stringify(await page.evaluate(()=>{const P=window.__perf;return {timers:P.to+P.iv,raf:P.raf,renders:P.ren,eases:P.ease,setData:P.setData,paints:P.paint,why:P.why,zoom:+window.__ft.map.getZoom().toFixed(2)}}))} after ${Math.round((Date.now()-real0)/1000)} s`)}};const real0=Date.now();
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
// The service worker precaches every file the app loads (offline use) and the MapLibre build index.html uses.
const SITE=path.resolve(HERE,'..','site');
function swCheck(assert){const sw=fs.readFileSync(path.join(SITE,'sw.js'),'utf8'),html=fs.readFileSync(path.join(SITE,'index.html'),'utf8'),app=fs.readFileSync(path.join(SITE,'app.js'),'utf8');
  const ml=/var MAPLIBRE = '([^']+)'/.exec(sw)[1];for(const ext of ['.js','.css'])assert.ok(html.includes(ml+ext),'index.html loads '+ml+ext);
  const pre=[...sw.slice(sw.indexOf('PRECACHE = ['),sw.indexOf('];',sw.indexOf('PRECACHE = ['))).matchAll(/'(\/[^']*)'/g)].map(m=>m[1]);
  for(const f of pre)if(f!=='/')assert.ok(fs.existsSync(path.join(SITE,f)),'precached file exists: '+f);
  const all=(t,re)=>[...t.matchAll(re)].map(m=>m[1]);
  // only files loaded at start (script tags) must be precached; lazy and opt-in modules are cached when first fetched
  const used=new Set(all(html,/<script src="([a-z]+\.js)"/g));
  assert.ok(used.size>=1,'found the files the app loads at start: '+[...used]);for(const f of used)assert.ok(pre.includes('/'+f),'precached: '+f)}
const COLS=['phase','minutes','timers','raf','renders','eases','setData','paints','requests','scriptMs','taskMs','layouts','styles','realS'];
// mocks for a restored session with the plane in cruise (screenshots and the dialog checks)
export function sessionOpts(minLeft=40){const t0=Date.now()-20*MIN,fl=20+minLeft,now=()=>Date.now();
  const focus={hex:HEX,cs:CS,fn:'TS 123',route:{o:O,d:D,airline:'Test Air',iata:'TS123'},start:t0,seen:Date.now(),maxAlt:35000,preds:[],task:'Chapter 4',eta:t0+fl*MIN,landedAt:null,trail:[],alts:[],chimed:false,startFrac:0,sim:null};
  return {storage:{'ft2.focus':focus,'ft2.chime':false,'ft2.view':{c:[-78,38],z:5.5}},api:{'/api/traffic':()=>({ac:[packAc(planeAt(now(),t0,fl))]}),'/api/world':{ac:[]},'/api/geo':{},'/api/config':{}},
    ext:[{match:'api.airplanes.live/v2/hex/',fn:()=>({ac:[planeAt(now(),t0,fl)]})},{match:'api.airplanes.live/v2/point/',fn:()=>({ac:[planeAt(now(),t0,fl),...crowd(now())]})},
      {match:'api.adsbdb.com',status:404,json:{response:'unknown'}},{match:'opensky-network.org',json:{states:[]}},{match:'api.adsb.lol',json:[]},{match:'open-meteo.com',json:{}},
      {match:'open.spotify.com',body:'',type:'text/html'},{match:'wikipedia.org',status:404,json:{}},{match:'airport-data.com',status:404,body:''}]}}
// keyboard focus lands on el with :focus-visible (Tab from the control before it)
const tabTo=(page,sel)=>page.evaluate(s=>{const all=[...document.querySelectorAll('button,a[href],input,[tabindex="0"]')].filter(e=>e.offsetParent||e.getClientRects().length);const i=all.indexOf(document.querySelector(s));all[i-1].focus()},sel).then(()=>page.keyboard.press('Tab'));
export const tests=[
  {name:'session screen and keyboard focus rings (screenshots)',timeout:240e3,fn:async({shots4,openApp,assert})=>{
    await shots4('a11y-session',sessionOpts(),async page=>{await page.waitForSelector('#xT .fp',{timeout:15000});await page.waitForTimeout(800)});
    await shots4('a11y-focus-map',{},async page=>{await page.waitForTimeout(600);const sel=await page.evaluate(()=>getComputedStyle(document.querySelector('.mgrp.zoom')).display==='none'?'#filt':'#zOut');await tabTo(page,sel);
      assert.equal(await page.evaluate(s=>document.activeElement===document.querySelector(s)&&document.activeElement.matches(':focus-visible'),sel),true)});
    await shots4('a11y-focus-chip',{},async page=>{await page.waitForSelector('#fams [data-fam=""]');await tabTo(page,'#fams [data-fam=""]')});
    const a=await openApp(sessionOpts());try{await a.page.waitForSelector('#xT .fp',{timeout:15000});
      // the countdown is a timer that is not live; one polite region speaks milestones; the feed pill is not a live region
      const x=await a.page.evaluate(()=>({t:document.getElementById('xT').getAttribute('aria-live'),lab:document.getElementById('xT').getAttribute('aria-label'),sr:document.getElementById('xSr').getAttribute('aria-live'),feed:document.getElementById('feed').getAttribute('role')}));
      assert.equal(x.t,'off');assert.match(x.lab,/^(\d+ hours? )?(\d+ minutes? )?until landing$/);assert.equal(x.sr,'polite');assert.equal(x.feed,null);
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},
  {name:'service worker precaches what the app loads',fn:async({assert})=>swCheck(assert)},
  // The 2-hour flight runs in .github/workflows/lighthouse.yml for baseline and branch; every map repaint is drawn
  // in software there, so this run, which must fit the shared test job, flies 40 minutes, 33 of them hidden, in a smaller window.
  {name:'simulated flight: battery counters and sparse countdown announcements',timeout:900e3,fn:async({openApp,assert})=>{
    // most of it hidden (a locked phone): a hidden tab draws nothing, so the run stays short; the countdown still speaks
    const r=await measureFlight(openApp,{flightMin:40,hideFrom:2,hideMin:33,afterMin:2,size:{width:800,height:480},logEvery:1,log:console.log});const {a}=r;
    try{
      console.log(table([...r.phases,r.total],COLS));for(const p of [...r.phases,r.total])console.log(p.phase,'frames by reason:',JSON.stringify(p.why));console.log('requests:',JSON.stringify(r.byHost));console.log('announcements:',JSON.stringify(r.state.ann.map(x=>[Math.round((x[0]-r.t0)/MIN),x[1]])));
      if(a.unmocked.length)console.log('unmocked:',[...new Set(a.unmocked.map(u=>new URL(u).host))].join(', '));
      fs.mkdirSync(path.join(HERE,'out'),{recursive:true});fs.writeFileSync(path.join(HERE,'out','battery-branch.json'),JSON.stringify({phases:r.phases,total:r.total,byHost:r.byHost,ann:r.state.ann},null,1));
      assert.ok(r.state.landed,'the session should have landed');
      // hidden, the map draws nothing new: at most the last frames of a transition already running when the tab hid (a
      // real browser stops frames outright; the stand-in for a hidden tab here does not), and no camera moves
      const hid=r.phases[1];assert.ok(hid.renders<=60,'map repaints while hidden: '+hid.renders);assert.equal(hid.eases,0,'camera moves while hidden');
      // live-region announcements: the countdown speaks at 30, 10, 5 and 1 minutes to go, the landing toast speaks once
      const sr=r.state.ann.filter(x=>x[2]==='xSr').map(x=>x[1]);
      assert.deepEqual(sr.map(t=>+t.split(' ')[0]),[30,10,5,1],'countdown announcements: '+JSON.stringify(sr));
      assert.ok(sr.every(t=>/ to landing in Boston\.$/.test(t)));
      assert.ok(r.state.ann.some(x=>x[2]==='toast'&&/has landed/.test(x[1])),'landing is announced');
      assert.deepEqual(fakeClockErrors(a.errors),[]);
    }finally{await a.close()}}},
];
