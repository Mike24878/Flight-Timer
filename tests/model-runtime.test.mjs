// Model (beta) in the browser: the setting loads model.js, which loads site/model/dest.json + dest.onnx and runs them with
// ONNX Runtime Web (real library from cdn.jsdelivr.net, which the harness lets through). The model files come from
// tests/fixtures/model/ through a page.route registered after openApp: page routes win over the harness's context route.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const FIX=path.join(path.dirname(fileURLToPath(import.meta.url)),'fixtures','model'),FIX2=path.join(path.dirname(fileURLToPath(import.meta.url)),'fixtures','model2');
const HEX='3c6a4b',CS='DLH4AB';
// lat 50, lon 5, 10,000 ft: the dummy model says CDG 87 %, FRA 12 %, AMS 2 % (see fixtures/model/make_dummy.py)
const LIVE={lon:5};// what the mocked feed reports
const row=()=>[HEX,CS,50,LIVE.lon,10000,300,255,-500,'A320','D-AIZZ',0,'A3','AIRBUS A-320','Lufthansa','1000'];
const AP=(c,i,city,name,la,lo)=>({iata_code:c,icao_code:i,municipality:city,name,latitude:la,longitude:lo});
const OPTS=extra=>({...extra,
  api:{'/api/traffic':u=>({ac:[row()],now:Date.now()}),'/api/routeset':{body:'[]',status:200}},
  ext:[{match:'api.adsbdb.com/v0/callsign/',json:{response:{flightroute:{callsign:CS,callsign_icao:CS,callsign_iata:'LH4AB',airline:{name:'Lufthansa'},
      origin:AP('FRA','EDDF','Frankfurt','Frankfurt am Main Airport',50.0333,8.5706),destination:AP('CDG','LFPG','Paris','Charles de Gaulle International Airport',49.0097,2.5479)}}}},
    {match:'api.adsbdb.com/v0/aircraft/',status:404,json:{response:'unknown aircraft'}},
    {match:'opensky-network.org',status:404,body:''},{match:'api.airplanes.live',json:{ac:[]}},
    {match:'api.open-meteo.com',json:{current:{temperature_2m:8,weather_code:3,wind_speed_10m:12}}},{match:'wikipedia.org',status:404,body:''}]});
// serve the fixture model (or a changed dest.json) for /model/dest.json and /model/dest.onnx
async function serveModel(page,json){await page.route('**/model/dest.*',route=>{const u=new URL(route.request().url());
  if(u.pathname.endsWith('/model/dest.json'))return route.fulfill({status:200,contentType:'application/json',body:json?JSON.stringify(json):fs.readFileSync(path.join(FIX,'dest.json'))});
  if(u.pathname.endsWith('/model/dest.onnx'))return route.fulfill({status:200,contentType:'application/octet-stream',body:fs.readFileSync(path.join(FIX,'dest.onnx'))});
  return route.fulfill({status:404,body:''})})}
const reqLog=page=>{const L=[];page.on('request',r=>L.push(r.url()));return L};
const pick=async page=>{await page.evaluate(([r])=>{window.__ft.ingest([r],Date.now());window.__ft.select(r[0])},[row()]);await page.waitForSelector('#flight:not([hidden])')};
const cardRows=page=>page.$$eval('#fMdl .mr',rs=>rs.map(r=>[r.querySelector('.mc').textContent,r.querySelector('.mp').textContent]));
async function showCard(page){await serveModel(page);await pick(page);await page.waitForSelector('#fMdl .mr',{timeout:60000});
  await page.evaluate(()=>{const e=document.getElementById('fMdl');e.scrollIntoView({block:'center'})});await page.waitForTimeout(400)}
export const tests=[
{name:'setting on + model served: the card shows the model top 3 beside the rule-based guess',timeout:120000,fn:async({openApp,assert})=>{
  LIVE.lon=5;const a=await openApp(OPTS({storage:{'ft2.model':true}}));const L=reqLog(a.page),warn=[];a.page.on('console',m=>{if(m.type()==='warning')warn.push(m.text())});
  try{await showCard(a.page);
    assert.deepEqual(await cardRows(a.page),[['CDG','87%'],['FRA','12%'],['AMS','2%']]);
    const txt=await a.page.textContent('#fMdl');assert.match(txt,/Model \(beta\)/);assert.match(txt,/Rule-based guess: CDG \(the listed route\)/);
    assert.match(await a.page.textContent('#fMdl .mr'),/Paris/,'city from the airport table');
    assert.ok(L.some(u=>/cdn\.jsdelivr\.net\/npm\/onnxruntime-web@1\.31\.1\/dist\/ort\.wasm\.min\.js$/.test(u)),'pinned ONNX Runtime Web requested');
    assert.ok(L.some(u=>u.endsWith('/model/dest.onnx')),'model fetched');
    // a new fix runs it again (once): move the plane east, so FRA gains; the stored result follows
    LIVE.lon=25;await a.page.evaluate(([r])=>{window.__ft.ingest([r],Date.now()+2000);window.__ft.onFix(window.__ft.S.planes.get(r[0]))},[row()]);
    await a.page.waitForFunction(()=>document.querySelector('#fMdl .mr .mc')?.textContent==='FRA',null,{timeout:20000});
    // turning the setting off hides the card and drops the session
    await a.page.evaluate(()=>window.__ft.mdlSet(false));assert.equal(await a.page.isHidden('#fMdl'),true);
    assert.equal(await a.page.evaluate(()=>localStorage.getItem('ft2.model')),'false');assert.equal(await a.page.evaluate(()=>window.MODEL.state()),null);
    assert.deepEqual(warn.filter(w=>/Model \(beta\)/.test(w)),[]);assert.deepEqual(a.errors,[])}finally{LIVE.lon=5;await a.close()}}},
{name:'setting on, no model files: nothing shows and ONNX Runtime is never loaded',timeout:60000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({storage:{'ft2.model':true}}));const L=reqLog(a.page);
  try{await a.page.route('**/model/dest.*',r=>r.fulfill({status:404,body:''}));await pick(a.page);await a.page.waitForFunction(()=>window.MODEL&&window.MODEL.state()==='absent',null,{timeout:20000});await a.page.waitForTimeout(800);
    assert.equal(await a.page.isHidden('#fMdl'),true);assert.ok(L.some(u=>u.endsWith('/model/dest.json')));
    assert.ok(!L.some(u=>u.includes('cdn.jsdelivr.net')),'no runtime download without a model');assert.ok(!L.some(u=>u.endsWith('/model/dest.onnx')),'no onnx fetch when dest.json is missing');
    assert.match(await a.page.textContent('#fBanner'),/./);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'the shipped model (site/model) loads and puts CDG in the top 3 for a plane descending toward it',timeout:120000,fn:async({openApp,assert})=>{
  const R=[HEX,CS,49.25,3.05,6000,250,240,-1200,'A320','D-AIZZ',0,'A3','AIRBUS A-320','Lufthansa','1000'];
  const o=OPTS({storage:{'ft2.model':true}});o.api['/api/traffic']=u=>({ac:[R],now:Date.now()});
  const a=await openApp(o);const warn=[];a.page.on('console',m=>{if(m.type()==='warning')warn.push(m.text())});
  try{await a.page.evaluate(([r])=>{window.__ft.ingest([r],Date.now());window.__ft.select(r[0])},[R]);await a.page.waitForSelector('#flight:not([hidden])');
    await a.page.waitForSelector('#fMdl .mr',{timeout:60000});const rows=await cardRows(a.page);
    assert.equal(rows.length,3,JSON.stringify(rows));assert.ok(rows.some(r=>r[0]==='CDG'),'CDG in top 3: '+JSON.stringify(rows));
    // the landing-time model adds minutes for the listed route (FRA->CDG from the mocked lookup); about 25 nm out at 6,000 ft
    await a.page.waitForFunction(()=>/Lands in about/.test(document.querySelector('#fMdl')?.textContent||''),null,{timeout:30000});
    const tx=await a.page.textContent('#fMdl'),mm=tx.match(/Lands in about (\d+) min at CDG/);assert.ok(mm,tx);assert.ok(+mm[1]>=4&&+mm[1]<=25,'minutes '+mm[1]);
    assert.deepEqual(warn.filter(w=>/Model \(beta\)/.test(w)),[]);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'setting off (default): model.js, the model files and the runtime are never requested',timeout:60000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({}));const L=reqLog(a.page);
  try{await serveModel(a.page);await pick(a.page);await a.page.waitForTimeout(2500);
    assert.deepEqual(L.filter(u=>/model\.js|\/model\/|cdn\.jsdelivr\.net/.test(u)),[]);assert.equal(await a.page.isHidden('#fMdl'),true);
    assert.equal(await a.page.evaluate(()=>typeof window.MODEL),'undefined');assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'a dest.json with an unknown input name is refused, says why in the console, loads no runtime',timeout:60000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({storage:{'ft2.model':true}}));const L=reqLog(a.page),warn=[];a.page.on('console',m=>{if(m.type()==='warning')warn.push(m.text())});
  try{const spec=JSON.parse(fs.readFileSync(path.join(FIX,'dest.json'),'utf8'));spec.inputs[2]='hour_sin';await serveModel(a.page,spec);await pick(a.page);
    await a.page.waitForSelector('#fMdl:not([hidden])',{timeout:20000});assert.match(await a.page.textContent('#fMdl'),/don’t match what the app expects/);
    assert.ok(warn.some(w=>/Model \(beta\)/.test(w)&&/hour_sin/.test(w)),'console names the unknown input: '+JSON.stringify(warn));
    assert.ok(!L.some(u=>u.includes('cdn.jsdelivr.net')));assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'the logbook switch turns the setting on and off',timeout:60000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({}));
  try{await a.page.click('#nav [data-v=logbook]');await a.page.waitForSelector('#mdlOn',{state:'attached'});assert.equal(await a.page.isChecked('#mdlOn'),false);
    await a.page.click('label:has(#mdlOn)');assert.equal(await a.page.evaluate(()=>localStorage.getItem('ft2.model')),'true');assert.equal(await a.page.evaluate(()=>window.__ft.S.mdl),true);
    await a.page.click('label:has(#mdlOn)');assert.equal(await a.page.evaluate(()=>localStorage.getItem('ft2.model')),'false');assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'screenshots: model card and logbook switch, phone and desktop, light and dark',timeout:240000,fn:async({shots4,assert})=>{
  // layout checks on each of the 4 renders (the PNGs are for people; these catch overflow and unreadable text in CI)
  const lum=c=>{const k=/^color\(/.test(c)?255:1,m=c.replace(/^color\(srgb/,'').match(/[\d.]+/g).map(v=>Number(v)*k),f=v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4;return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2])};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
  const check=async(page,sel,tag)=>{const m=await page.evaluate(sel=>{const card=document.querySelector(sel),cb=card.getBoundingClientRect(),bg=el=>{for(;el;el=el.parentElement){const c=getComputedStyle(el).backgroundColor;if(!/rgba\(.*, 0\)|transparent/.test(c))return c}return 'rgb(255,255,255)'};
      const items=[...card.querySelectorAll('b,span,small,p,h3,input')].filter(e=>e.getClientRects().length),out=items.filter(e=>{const r=e.getBoundingClientRect();return r.left<cb.left-1||r.right>cb.right+1});
      const txt=[...card.querySelectorAll('b,small,p,h3,.mn')].filter(e=>e.textContent.trim()).map(e=>[e.textContent.trim().slice(0,20),getComputedStyle(e).color,bg(e)]);
      return {w:cb.width,out:out.map(e=>e.className||e.tagName),txt}},sel);
    assert.deepEqual(m.out,[],`${tag}: elements outside ${sel}`);const low=m.txt.filter(([t,c,b])=>ratio(c,b)<3).map(([t,c,b])=>`${t} ${c} on ${b} = ${ratio(c,b).toFixed(2)}`);
    assert.deepEqual(low,[],`${tag}: low contrast`);console.log(`    ${tag}: ${sel} ${Math.round(m.w)} px wide, ${m.txt.length} text items, min contrast ${Math.min(...m.txt.map(([t,c,b])=>ratio(c,b))).toFixed(2)}`)};
  let n=0;const tag=()=>['phone light','phone dark','desktop light','desktop dark'][n++%4];
  await shots4('model-card',OPTS({storage:{'ft2.model':true}}),async page=>{await showCard(page);assert.equal((await cardRows(page)).length,3);await check(page,'#fMdl .card','card '+tag())});
  const log=[{id:1765000000000,from:'FRA',fromCity:'Frankfurt',to:'CDG',toCity:'Paris',flight:'LH1028',airline:'Lufthansa',start:1765000000000,end:1765003600000,minutes:60,distanceNm:240,status:'Landed'}];
  await shots4('model-switch',OPTS({storage:{'ft2.model':true,'ft2.log':log}}),async page=>{await page.click('#nav [data-v=logbook]');await page.waitForSelector('#mdlOn',{state:'attached'});
    await page.evaluate(()=>document.getElementById('mdlOn').scrollIntoView({block:'center'}));await page.waitForTimeout(400);await check(page,'label:has(#mdlOn)','switch '+tag())})}},
];

// contract v2 dummies (fixtures/model2): dest with temperature 2 and v2 inputs, eta with quantile output [10 %, 50 %, 90 %] = 17 / 20 / 24 min (columns stored unsorted)
async function serveModel2(page,over={}){await page.route('**/model/*',route=>{const u=new URL(route.request().url()),f=u.pathname.split('/').pop();
  if(!/^(dest|eta)\.(json|onnx)$/.test(f))return route.fulfill({status:404,body:''});if(over[f])return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(over[f])});
  return route.fulfill({status:200,contentType:f.endsWith('.json')?'application/json':'application/octet-stream',body:fs.readFileSync(path.join(FIX2,f))})})}
tests.push(
{name:'v2 model files: temperature softens the top 3, the quantile landing time reads "about 20 min (17–24)", no console warnings',timeout:120000,fn:async({openApp,assert})=>{
  LIVE.lon=5;const a=await openApp(OPTS({storage:{'ft2.model':true}}));const warn=[];a.page.on('console',m=>{if(m.type()==='warning')warn.push(m.text())});
  try{await serveModel2(a.page);await pick(a.page);await a.page.waitForSelector('#fMdl .mr',{timeout:60000});
    assert.deepEqual(await cardRows(a.page),[['CDG','67%'],['FRA','24%'],['AMS','9%']]);
    await a.page.waitForFunction(()=>/Lands in about/.test(document.querySelector('#fMdl')?.textContent||''),null,{timeout:30000});
    const tx=(await a.page.textContent('#fMdl')).replace(/\s+/g,' ');assert.match(tx,/Lands in about 20 min \(17–24\) at CDG \((listed route|model’s top guess)\)/,tx);
    assert.deepEqual(warn.filter(w=>/Model \(beta\)/.test(w)),[]);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'a bad v2 eta.json is refused with a console note and the destination card still shows',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({storage:{'ft2.model':true}}));const warn=[];a.page.on('console',m=>{if(m.type()==='warning')warn.push(m.text())});
  try{const eta=JSON.parse(fs.readFileSync(path.join(FIX2,'eta.json'),'utf8'));eta.quantiles=[.5,.9,.1];await serveModel2(a.page,{'eta.json':eta});await pick(a.page);await a.page.waitForSelector('#fMdl .mr',{timeout:60000});await a.page.waitForTimeout(1500);
    const tx=(await a.page.textContent('#fMdl')).replace(/\s+/g,' ');assert.ok(!/Lands in about/.test(tx),'refused eta gives no minutes: '+tx);assert.ok(warn.some(w=>/Model \(beta\)/.test(w)&&/ascending/.test(w)),JSON.stringify(warn));assert.match(tx,/CDG/);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'a v1 dest.json that uses a v2 input is refused and says it needs version 2',timeout:60000,fn:async({openApp,assert})=>{
  const a=await openApp(OPTS({storage:{'ft2.model':true}}));const warn=[];a.page.on('console',m=>{if(m.type()==='warning')warn.push(m.text())});
  try{const d=JSON.parse(fs.readFileSync(path.join(FIX2,'dest.json'),'utf8'));d.version=1;await serveModel2(a.page,{'dest.json':d});await pick(a.page);await a.page.waitForSelector('#fMdl:not([hidden])',{timeout:20000});
    assert.ok(warn.some(w=>/Model \(beta\)/.test(w)&&/utc_sin|age_h/.test(w)&&/"version": 2/.test(w)),JSON.stringify(warn));assert.deepEqual(a.errors,[])}finally{await a.close()}}},
);
