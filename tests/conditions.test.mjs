// /api/conditions: parsers for the FAA NAS Status feed and aviationweather.gov METARs, and the handler itself with
// fetch mocked. Pure Node (no page); runs with the browser tests. Fixtures: see tests/fixtures/README.md.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));const FX=f=>fs.readFileSync(path.join(HERE,'fixtures',f),'utf8');
const lib=()=>import(pathToFileURL(path.join(HERE,'..','netlify','lib','conditions.mjs')).href);
// Node 22.18+ strips TypeScript types itself, so the handler can be imported as is
const handler=async()=>{try{return (await import(pathToFileURL(path.join(HERE,'..','netlify','functions','conditions.mts')).href)).default}catch(e){return null}};
const T=(y,mo,d,h,mi)=>Date.UTC(y,mo-1,d,h,mi);

export const tests=[
{name:'durations and times',fn:async({assert})=>{const L=await lib();
  assert.equal(L.durMin('37 minutes'),37);assert.equal(L.durMin('1 hour and 11 minutes'),71);assert.equal(L.durMin('1 hour'),60);assert.equal(L.durMin('2 hours'),120);assert.equal(L.durMin('1 hr 5 min'),65);assert.equal(L.durMin(''),null);assert.equal(L.durMin('soon'),null);
  assert.equal(L.nasTime('Wed Nov 4 17:05:45 2026 GMT'),T(2026,11,4,17,5)+45e3);
  const ref=T(2026,11,4,17,5);assert.equal(L.closureTime('Nov 03 at 07:30 UTC.',ref),T(2026,11,3,7,30));
  assert.equal(L.closureTime('Jan 01 at 08:00 UTC.',ref),T(2027,1,1,8,0),'January after a November update is next year');
  assert.equal(L.closureTime('May 27 at 18:26 UTC.',ref),T(2026,5,27,18,26));
  assert.equal(L.nasId('KJFK'),'JFK');assert.equal(L.nasId('PANC','ANC'),'ANC');assert.equal(L.nasId('PANC'),null);assert.equal(L.nasId('TJSJ','SJU'),'SJU');assert.equal(L.nasId('EGLL','LHR'),null);assert.equal(L.nasId('CYYZ','YYZ'),null)}},
{name:'NAS feed (real structure): ground stop, GDP, departure delay, closures',fn:async({assert})=>{const L=await lib();const d=L.parseNas(FX('nas-status.xml'));
  assert.equal(d.updated,T(2026,11,4,17,5)+45e3);
  assert.deepEqual(d.airports.ATL.map(x=>x.kind),['gs','dep']);
  assert.deepEqual(d.airports.ATL[0],{kind:'gs',reason:'thunderstorms',end:'12:30 pm EST'});
  assert.deepEqual(d.airports.ATL[1],{kind:'dep',reason:'WX:Thunderstorms',min:46,max:60,trend:'Increasing'});
  assert.deepEqual(d.airports.SAN.find(x=>x.kind==='gdp'),{kind:'gdp',reason:'airport volume',avg:37,max:71});
  const sna=d.airports.SNA[0];assert.equal(sna.kind,'closed');assert.equal(sna.daily,'0730-1415');assert.equal(sna.ga,false);assert.equal(sna.start,T(2026,11,3,7,30));assert.equal(sna.reopen,T(2026,11,8,14,15));
  assert.equal(d.airports.LAS[0].ga,true);assert.equal(d.airports.LAX[0].ga,true);
  const now=d.updated;
  const atl=L.nasFor(d,'ATL',now);assert.equal(atl.arrDelay,null,'a departure delay is not an arrival delay');assert.equal(atl.items.length,2);
  const san=L.nasFor(d,'SAN',now);assert.deepEqual(san.arrDelay,{src:'gdp',avg:37,max:71});assert.deepEqual(san.items.map(x=>x.kind),['gdp'],'GA-only closure dropped');
  assert.equal(L.nasFor(d,'SNA',T(2026,11,4,17,5)).items.length,0,'daily closure outside its window');
  assert.deepEqual(L.nasFor(d,'SNA',T(2026,11,5,9,0)).items,[{kind:'closed',reopen:T(2026,11,8,14,15),daily:'0730-1415'}],'inside the nightly window');
  assert.equal(L.nasFor(d,'SNA',T(2026,11,9,9,0)).items.length,0,'after it reopens');
  assert.deepEqual(L.nasFor(d,'JFK',now),{lid:'JFK',updated:now,items:[],arrDelay:null})}},
{name:'NAS feed (constructed): arrival delay, entities, ignores unknown sections',fn:async({assert})=>{const L=await lib();const d=L.parseNas(FX('nas-constructed.xml'));
  const ewr=L.nasFor(d,'EWR',d.updated);assert.equal(ewr.items[0].reason,'VOL:Volume & WX');assert.deepEqual(ewr.arrDelay,{src:'arr',min:16,max:30,trend:'Increasing'});assert.deepEqual(ewr.items.map(x=>x.kind),['arr','dep']);
  const jfk=L.nasFor(d,'JFK',d.updated);assert.deepEqual(jfk.items.map(x=>x.kind),['gs','gdp']);assert.deepEqual(jfk.arrDelay,{src:'gdp',avg:64,max:135},'GDP average wins over a range');
  assert.equal(L.nasFor(d,'ANC',d.updated).arrDelay.avg,22);assert.equal(d.airports.ORD,undefined);
  assert.deepEqual(L.nasFor(d,'BOS',d.updated).items.map(x=>x.kind),['closed']);assert.equal(L.nasFor(d,'PVD',d.updated).items.length,0,'future closure');
  assert.throws(()=>L.parseNas('<html>maintenance</html>'))}},
{name:'METAR (real KMCI record): VFR, 10+ sm, clear',fn:async({assert})=>{const L=await lib();const m=L.parseMetar(JSON.parse(FX('metar-kmci.json')));
  assert.deepEqual(m,{icao:'KMCI',name:'Kansas City Intl, MO, US',raw:'METAR KMCI 110753Z 19009KT 10SM CLR 01/M02 A2996 RMK AO2 SLP149 T00111017 PNO $',obs:1796975580000,wdir:190,wspd:9,wgst:null,vis:10,visPlus:true,ceil:null,cat:'VFR',temp:1.1,wx:''})}},
{name:'METAR (constructed): gusts, ceiling, VRB, vertical visibility, computed category',fn:async({assert})=>{const L=await lib();const [a,b,c]=JSON.parse(FX('metar-constructed.json')).map(x=>L.parseMetar([x]));
  assert.equal(a.wgst,29);assert.equal(a.ceil,700);assert.equal(a.vis,1.5);assert.equal(a.cat,'IFR','computed when fltCat is missing');assert.equal(a.wx,'-RA BR');
  assert.equal(b.wdir,'VRB');assert.equal(b.ceil,null);assert.equal(b.vis,6);assert.equal(b.visPlus,true);assert.equal(b.cat,'VFR');
  assert.equal(c.ceil,0);assert.equal(c.vis,.25);assert.equal(c.cat,'LIFR');
  assert.equal(L.parseMetar([]),null);assert.equal(L.parseMetar({}),null);
  assert.equal(L.flightCat(3000,10),'MVFR');assert.equal(L.flightCat(3100,5.5),'VFR');assert.equal(L.flightCat(null,null),null);
  assert.deepEqual(L.visSm('P6SM'),{sm:6,plus:true});assert.deepEqual(L.visSm('1/2'),{sm:.5,plus:false});assert.equal(L.visSm('x'),null)}},
{name:'handler: fetches both, caches, validates, survives failures',fn:async({assert})=>{const h=await handler();
  if(!h){console.log('  (skipped: this Node cannot import .mts)');return}
  const real=globalThis.fetch;const calls=[];let fail=false;
  globalThis.fetch=async(url,o)=>{url=String(url);calls.push({url,ua:o&&o.headers&&o.headers['user-agent']});if(fail)return new Response('down',{status:503});
    if(url.startsWith('https://nasstatus.faa.gov/'))return new Response(FX('nas-constructed.xml'),{status:200,headers:{'content-type':'application/xml'}});
    if(url.startsWith('https://aviationweather.gov/api/site/metar?ids=KJFK&format=json'))return new Response(JSON.stringify([JSON.parse(FX('metar-constructed.json'))[0]]),{status:200});
    if(url.startsWith('https://aviationweather.gov/api/site/metar?ids=EGLL'))return new Response(null,{status:204});
    return new Response('nope',{status:404})};
  try{
    const bad=await h(new Request('http://x/api/conditions?icao=JFK'));assert.equal(bad.status,400);
    const r=await h(new Request('http://x/api/conditions?icao=kjfk'));assert.equal(r.status,200);const j=await r.json();
    assert.equal(j.icao,'KJFK');assert.equal(j.nas.lid,'JFK');assert.equal(j.nas.arrDelay.avg,64);assert.equal(j.metar.cat,'IFR');assert.deepEqual(j.err,[]);
    assert.match(r.headers.get('netlify-cdn-cache-control'),/s-maxage=300/);
    assert.ok(calls.every(c=>/^flight-timer\//.test(c.ua)),'custom User-Agent on every upstream request');
    const n=calls.length;await h(new Request('http://x/api/conditions?icao=KJFK'));assert.equal(calls.length,n,'second request served from memory');
    const e=await (await h(new Request('http://x/api/conditions?icao=EGLL&faa=LHR'))).json();assert.equal(e.nas,null,'no NAS outside the US');assert.equal(e.metar,null);assert.deepEqual(e.err,[]);
    assert.equal(calls.filter(c=>c.url.startsWith('https://nasstatus')).length,1,'one NAS document serves every airport');
    fail=true;const f=await h(new Request('http://x/api/conditions?icao=KBOS'));assert.equal(f.status,200);const fj=await f.json();
    assert.equal(fj.metar,null);assert.ok(fj.err.some(x=>/metar/.test(x)));assert.equal(fj.nas.lid,'BOS','NAS still fresh from memory');assert.match(f.headers.get('netlify-cdn-cache-control'),/s-maxage=60/);
  }finally{globalThis.fetch=real}}},
];
