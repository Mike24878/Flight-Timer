// "Use model for landing time (beta)": the landing-time model drives the selected plane's countdown only when every rule holds, else the formula.
// Rules are driven with a synthetic S.mdlRes (the unit tests) and with the real v2 dummy files in tests/fixtures/model2 (end to end).
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const FIX2=path.join(path.dirname(fileURLToPath(import.meta.url)),'fixtures','model2');
const HEX='3c6a4b',CS='DLH4AB';
const row=()=>[HEX,CS,50,5,10000,300,255,-500,'A320','D-AIZZ',0,'A3','AIRBUS A-320','Lufthansa','1000'];
const AP=(c,i,city,name,la,lo)=>({iata_code:c,icao_code:i,municipality:city,name,latitude:la,longitude:lo});
const OPTS=extra=>({...extra,
  api:{'/api/traffic':u=>({ac:[row()],now:Date.now()}),'/api/routeset':{body:'[]',status:200}},
  ext:[{match:'api.adsbdb.com/v0/callsign/',json:{response:{flightroute:{callsign:CS,callsign_icao:CS,callsign_iata:'LH4AB',airline:{name:'Lufthansa'},
      origin:AP('FRA','EDDF','Frankfurt','Frankfurt am Main Airport',50.0333,8.5706),destination:AP('CDG','LFPG','Paris','Charles de Gaulle International Airport',49.0097,2.5479)}}}},
    {match:'api.adsbdb.com/v0/aircraft/',status:404,json:{response:'unknown aircraft'}},
    {match:'opensky-network.org',status:404,body:''},{match:'api.airplanes.live',json:{ac:[]}},
    {match:'api.open-meteo.com',json:{current:{temperature_2m:8,weather_code:3,wind_speed_10m:12}}},{match:'wikipedia.org',status:404,body:''}]});
async function serveModel2(page){await page.route('**/model/*',route=>{const f=new URL(route.request().url()).pathname.split('/').pop();
  if(!/^(dest|eta)\.(json|onnx)$/.test(f))return route.fulfill({status:404,body:''});
  return route.fulfill({status:200,contentType:f.endsWith('.json')?'application/json':'application/octet-stream',body:fs.readFileSync(path.join(FIX2,f))})})}
const pick=async page=>{await page.evaluate(([r])=>{window.__ft.ingest([r],Date.now());window.__ft.select(r[0])},[row()]);await page.waitForSelector('#flight:not([hidden])')};
// a model result as MODEL.fix would hand it over, then mdlUsable() for the open plane at the same moment
const usable=(page,res,o={})=>page.evaluate(([res,o])=>{const F=window.__ft,S=F.S,p=S.planes.get(S.sel),now=Date.now();S.mdl=true;S.mdlEta=o.off?false:true;
  p.alt=o.alt!=null?o.alt:10000;S.mdlRes={hex:S.sel,ft:now-(o.age||0),state:'ok',top:[],eta:{min:30,dest:'CDG',from:'route',beyond:false,max:120,...res}};
  const r=o.noRoute?null:S.route;return F.mdlUsable(p,r,now)},[res,o]);
export const tests=[
{name:'countdown model: the rules (route only, fresh, airborne, in range, narrow) and the off switch',timeout:90000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS());
  try{await pick(a.page);await a.page.waitForFunction(()=>window.__ft.S.route,null,{timeout:30000});
    const u=(res,o)=>usable(a.page,res,o);
    assert.ok(Math.abs(await u({min:30})-30)<.1,'listed route, fresh, airborne, in range: the model minutes');
    assert.ok(Math.abs(await u({min:30,lo:20,hi:59})-30)<.1,'range of 39 min is narrow enough');
    assert.equal(await u({min:30,lo:20,hi:60}),null,'10-90 % range of 40 min or more: formula');
    assert.equal(await u({min:30},{noRoute:true}),null,'no listed route');
    assert.equal(await u({min:30,from:'model'}),null,'the model guessed the destination');
    assert.equal(await u({min:30,dest:'FRA'}),null,'minutes are for another airport than the route');
    assert.equal(await u({min:30},{age:61e3}),null,'stale (fix older than 60 s)');
    assert.ok(await u({min:30},{age:50e3})<30-.8,'fix 50 s old: its minutes count down by the age');
    assert.equal(await u({min:30},{alt:-1}),null,'on the ground');
    assert.equal(await u({min:121}),null,'beyond the default training range of 120');
    assert.equal(await u({min:50,max:45}),null,'beyond eta.json max_minutes');
    assert.equal(await u({min:50,beyond:true}),null,'model says beyond its range');
    assert.ok(Math.abs(await u({min:100,max:180})-100)<.1,'a larger max_minutes widens the range');
    assert.equal(await u({min:30},{off:true}),null,'setting off: formula');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'countdown model: blends over time, never jumps more than 1 min per update, falls back smoothly',timeout:90000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS());
  try{await pick(a.page);await a.page.waitForFunction(()=>window.__ft.S.route,null,{timeout:30000});
    const R=await a.page.evaluate(()=>{const F=window.__ft,S=F.S,p=S.planes.get(S.sel);S.mdl=true;S.mdlEta=true;S.mdlB=null;const T0=Date.now(),out=[];let t=T0;
      const res=(on)=>{S.mdlRes={hex:S.sel,ft:t,state:'ok',top:[],eta:{min:on?14:99,dest:'CDG',from:'route',beyond:false,max:120}}};
      for(let i=0;i<=24;i++,t+=5e3){res(true);out.push(F.mdlMin(p,S.route,t,10));}// formula 10 min, model 14: offset +4
      for(let i=0;i<=24;i++,t+=5e3){S.mdlRes.ft=t-90e3;out.push(F.mdlMin(p,S.route,t,10))}// results go stale: back to the formula
      return out});
    const d=R.slice(1).map((x,i)=>Math.abs(x-R[i]));assert.ok(Math.max(...d)<=1+1e-9,'largest step '+Math.max(...d));
    assert.equal(R[0],10,'first update is still the formula');assert.ok(R[3]>10&&R[3]<14,'mid-blend '+R[3]);assert.ok(Math.abs(R[24]-14)<.01,'fully blended '+R[24]);
    assert.ok(Math.abs(R[49]-10)<.01,'back on the formula '+R[49]);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'countdown model: with the dummy v2 files the "model" tag shows next to the ETA, only while it is used; setting persists, default off',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({storage:{'ft2.model':true,'ft2.modelEta':true}}));
  try{await serveModel2(a.page);await pick(a.page);await a.page.waitForFunction(()=>/Lands in about 20 min \(17–24\)/.test((document.querySelector('#fMdl')?.textContent||'').replace(/\s+/g,' ')),null,{timeout:60000});
    // the first run came before the route was known (so it was the model's own guess); the next fix runs it for the listed route
    await a.page.waitForFunction(()=>window.__ft.S.route,null,{timeout:30000});
    await a.page.evaluate(([r])=>{window.__ft.ingest([r],Date.now()+1000);window.__ft.onFix(window.__ft.S.planes.get(r[0]))},[row()]);
    await a.page.waitForFunction(()=>window.__ft.S.mdlRes&&window.__ft.S.mdlRes.eta&&window.__ft.S.mdlRes.eta.from==='route'&&window.__ft.S.mdlRes.ft>Date.now()-30e3,null,{timeout:30000});
    await a.page.evaluate(()=>{const F=window.__ft;F.onFix(F.S.planes.get(F.S.sel));F.renderFlight()});
    const b=await a.page.textContent('#fBanner');assert.match(b.replace(/\s+/g,' '),/Lands in .* model/,b);
    assert.equal(await a.page.evaluate(()=>window.__ft.S.mdlUse>0),true);
    // the tag is real text (not only colour) and carries a title
    assert.equal(await a.page.getAttribute('#fBanner .mtag','title'),'This landing time comes from your own model');
    // result no longer matches the route -> formula, tag gone
    await a.page.evaluate(()=>{const F=window.__ft;F.S.mdlRes.eta.from='model';F.S.mdlUse=0;F.onFix(F.S.planes.get(F.S.sel));F.renderFlight()});
    assert.equal(await a.page.$('#fBanner .mtag'),null,'no tag on the formula');
    // setting off: tag gone even with a good result
    await a.page.evaluate(()=>{const F=window.__ft;F.S.mdlRes.eta.from='route';F.S.mdlEta=false;F.S.mdlUse=0;F.onFix(F.S.planes.get(F.S.sel));F.renderFlight()});
    assert.equal(await a.page.$('#fBanner .mtag'),null,'no tag when the sub-setting is off');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'countdown model: the switch sits under Model (beta), is disabled while it is off, and persists',timeout:90000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS());
  try{await a.page.click('#nav [data-v=logbook]');await a.page.waitForSelector('#mdlEta',{state:'attached'});
    assert.equal(await a.page.isChecked('#mdlEta'),false,'default off');assert.equal(await a.page.isDisabled('#mdlEta'),true,'needs Model (beta)');
    assert.match(await a.page.textContent('label:has(#mdlEta)'),/Use model for landing time \(beta\)/);
    await a.page.click('label:has(#mdlOn)');assert.equal(await a.page.isDisabled('#mdlEta'),false);
    await a.page.click('label:has(#mdlEta)');assert.equal(await a.page.evaluate(()=>localStorage.getItem('ft2.modelEta')),'true');assert.equal(await a.page.evaluate(()=>window.__ft.S.mdlEta),true);
    await a.page.click('label:has(#mdlEta)');assert.equal(await a.page.evaluate(()=>localStorage.getItem('ft2.modelEta')),'false');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
];
