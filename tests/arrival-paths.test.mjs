// Arrival paths and holding: a mocked KLM plane circles 20 nm east of Amsterdam (EHAM) at 9,000 ft. The test gives the app
// 12 minutes of that circling as past track, then checks the faint arrival corridor (from site/arrivals.json, "from your recorded
// flights"), the "Holding" label (never "Holding at <fix>": no fix in the data has sourced coordinates), the extra minutes in the
// estimate, and that the setting turns both off. All network is mocked.
import assert from 'node:assert/strict';
const NM=3440.065,rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
function along(p,brg,nm){const d=nm/NM,b=rad(brg),f1=rad(p[1]),l1=rad(p[0]);const f2=Math.asin(Math.sin(f1)*Math.cos(d)+Math.cos(f1)*Math.sin(d)*Math.cos(b));
  const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(f1),Math.cos(d)-Math.sin(f1)*Math.sin(f2));return [deg(l2),deg(f2)]}
const AMS=[4.7639,52.3086],LHR=[-0.4619,51.4706],C=along(AMS,90,20),R=2.4,W=1.5;// circle centre, radius nm, deg/s clockwise
const AP={AMS:{iata_code:'AMS',icao_code:'EHAM',municipality:'Amsterdam',name:'Amsterdam Airport Schiphol',latitude:AMS[1],longitude:AMS[0]},
  LHR:{iata_code:'LHR',icao_code:'EGLL',municipality:'London',name:'London Heathrow Airport',latitude:LHR[1],longitude:LHR[0]}};
const T0=Date.now();
const circ=t=>{const th=(W*(t-T0)/1e3)%360,q=along(C,th,R);return {lon:q[0],lat:q[1],trk:(th+90)%360}};
// packed feed row: [hex,cs,lat,lon,alt,gs,trk,rate,type,reg,seen,cat,desc,op,sq]
const row=t=>{const c=circ(t);return ['484f6a','KLM1004',+c.lat.toFixed(5),+c.lon.toFixed(5),9000,225,+c.trk.toFixed(1),0,'B738','PH-BXA',0,'A3','','','']};
function mocks(){const ac=()=>({ac:[row(Date.now())],now:Date.now()/1000});
  return {api:{'/api/traffic':ac,'/api/world':ac,'/api/routeset':[]},ext:[
    {match:/api\.adsbdb\.com\/v0\/callsign\//,fn:u=>u.pathname.endsWith('KLM1004')?{json:{response:{flightroute:{callsign:'KLM1004',callsign_icao:'KLM1004',callsign_iata:'KL1004',airline:{name:'KLM',icao:'KLM'},origin:AP.LHR,destination:AP.AMS}}}}:{status:404,json:{response:'unknown callsign'}}},
    {match:/api\.adsbdb\.com\//,status:404,json:{response:'unknown aircraft'}},{match:/api\.airplanes\.live\//,status:503,body:''},{match:/opensky-network\.org\//,status:404,body:''},
    {match:/api\.open-meteo\.com\//,json:{}},{match:/(wikipedia|wikimedia)\.org/,status:404,body:''}]}}
// select the plane, give it 12 minutes of past circling (one fix per 8 s, as the app polls), and run the per-fix update
async function holding(page){
  const r=page.locator('#list [data-hex="484f6a"]');await r.waitFor({state:'visible',timeout:30000});await r.click();
  await page.waitForFunction(()=>window.__ft.S.sel==='484f6a'&&window.__ft.S.route&&window.__ft.S.eta,null,{timeout:20000});
  const pt=await page.evaluate(()=>window.__ft.S.planes.get('484f6a').t),past=[];for(let t=pt-12*6e4;t<pt-7e3;t+=8e3){const c=circ(t);past.push([c.lon,c.lat,c.trk,t,9000,225])}
  await page.evaluate(past=>{const S=window.__ft.S;S.trail=past;window.__ft.onFix(S.planes.get(S.sel))},past);// first call starts loading holding.js
  await page.waitForFunction(()=>!!window.HOLD,null,{timeout:10000});
  await page.evaluate(()=>{const S=window.__ft.S;window.__ft.onFix(S.planes.get(S.sel));window.__ft.renderFlight()});
  await page.waitForFunction(()=>window.__ft.map.getSource('arr')&&window.__ft.map.getSource('arr').serialize().data.features.length>0,null,{timeout:10000});
  await page.evaluate(()=>window.__ft.map.jumpTo({center:[4.95,52.3],zoom:6.2}));await page.waitForTimeout(800);
  // what the screenshots should show, checked in every viewport and colour scheme: the wedges are drawn on screen, and the hold
  // line and banner are visible and not clipped
  const v=await page.evaluate(()=>{const m=window.__ft.map,box=el=>{const r=el&&el.getBoundingClientRect();return r&&{w:r.width,h:r.height,sw:el.scrollWidth,cw:el.clientWidth}};
    return {wedges:m.queryRenderedFeatures({layers:['arr-f']}).length,hold:box(document.querySelector('#fStats .wnd.hold')),banner:box(document.getElementById('fBanner')),
      color:getComputedStyle(document.querySelector('#fStats .wnd.hold')||document.body).color}});
  assert.ok(v.wedges>0,'corridor not rendered');assert.ok(v.hold&&v.hold.h>0,'hold line not visible');assert.ok(v.hold.sw<=v.hold.cw+1,'hold line clipped');assert.ok(v.banner.sw<=v.banner.cw+1,'banner clipped')}
export const tests=[
{name:'circling near EHAM shows the corridor, "Holding" and a longer estimate',timeout:120000,fn:async({openApp,assert,shot})=>{
  const a=await openApp({...mocks(),storage:{view:{c:[4.9,52.3],z:7}}});const {page}=a;
  try{
    await holding(page);
    const s=await page.evaluate(()=>{const S=window.__ft.S,d=window.__ft.map.getSource('arr').serialize().data.features;
      return {hold:S.hold&&{fix:S.hold.fix,mins:S.hold.mins,extra:S.hold.extra,dir:S.hold.dir},d:S.route.d.code,w:d.filter(f=>f.properties.k==='w').length,t:d.filter(f=>f.properties.k==='t').map(f=>f.properties.t),h:d.filter(f=>f.properties.k==='h').length}});
    assert.equal(s.d,'AMS');assert.ok(s.hold,'no hold detected');assert.equal(s.hold.fix,null,'a fix was named without sourced coordinates');assert.equal(s.hold.dir,'R');
    assert.ok(s.hold.mins>=8,'hold length '+s.hold.mins);assert.ok(s.hold.extra>0&&s.hold.extra<=5,'extra '+s.hold.extra);
    assert.ok(s.w>=1&&s.w<=3,'corridor wedges '+s.w);assert.deepEqual(s.t,['Usual arrivals · from your recorded flights']);assert.equal(s.h,0);
    const banner=await page.locator('#fBanner').innerText();assert.match(banner,/Lands in/);assert.match(banner,/Holding · /);assert.doesNotMatch(banner,/Holding at/);
    const stats=await page.locator('#fStats').innerText();assert.match(stats,/Holding for \d+ min( · about \d min added for the rest of the circle)?/);
    await shot(page,'arrival-holding');
    // the setting turns the corridor and the hold off
    await page.evaluate(()=>{const S=window.__ft.S;S.arrPaths=false;S.hold=null;window.__ft.setArr();window.__ft.onFix(S.planes.get(S.sel));window.__ft.renderFlight()});
    const off=await page.evaluate(()=>({n:window.__ft.map.getSource('arr').serialize().data.features.length,hold:window.__ft.S.hold}));
    assert.deepEqual(off,{n:0,hold:null});assert.doesNotMatch(await page.locator('#fBanner').innerText(),/Holding/);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'the arrival paths setting is in the logbook and is remembered',timeout:90000,fn:async({openApp,assert})=>{
  const a=await openApp({...mocks(),storage:{view:{c:[4.9,52.3],z:7}}});const {page}=a;
  try{
    await page.locator('#nav [data-v="logbook"]').click();const box=page.locator('#arrPaths');await box.waitFor({state:'attached',timeout:10000});
    assert.equal(await box.isChecked(),true);await box.evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change',{bubbles:true}))});
    assert.equal(await page.evaluate(()=>localStorage.getItem('ft2.arrPaths')),'false');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'screenshots: holding near EHAM, phone and desktop, light and dark',timeout:180000,fn:async({shots4,assert})=>{
  await shots4('arrival-paths',{...mocks(),storage:{view:{c:[4.9,52.3],z:7}}},async page=>{await holding(page)});assert.ok(true)}},
];
