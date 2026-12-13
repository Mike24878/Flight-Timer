// Destination conditions (FAA NAS delays + METAR) near the end of a flight: cond.js, /api/conditions mocked.
const ORD={code:'ORD',icao:'KORD',city:'Chicago',ll:[-87.9048,41.9786]},JFK={code:'JFK',icao:'KJFK',city:'New York',ll:[-73.7781,40.6413]};
const ROUTE={o:ORD,d:JFK,airline:'United Airlines',iata:'UA916',icao:'UAL916'};
const HEX='a1b2c3';
// [hex, callsign, lat, lon, alt, gs, track, rate, type, reg, seenPos, category, desc, operator, squawk]
const NEAR=[HEX,'UAL916',40.93,-75.2,11000,300,102,-1500,'B738','N12345',0.4,'A3','BOEING 737-800','United Airlines','1234'];
const FAR=[HEX,'UAL916',41.55,-84.6,36000,450,95,0,'B738','N12345',0.4,'A3','BOEING 737-800','United Airlines','1234'];
const COND={icao:'KJFK',at:0,err:[],
  nas:{lid:'JFK',updated:0,items:[{kind:'gs',reason:'equipment / outage',end:'9:45 am EST'},{kind:'gdp',reason:'low ceilings',avg:64,max:135}],arrDelay:{src:'gdp',avg:64,max:135}},
  metar:{icao:'KJFK',name:'New York/JF Kennedy Intl, NY, US',raw:'METAR KJFK 131351Z 04018G29KT 1 1/2SM -RA BR BKN007 OVC012 03/03 A2957',obs:0,wdir:40,wspd:18,wgst:29,vis:1.5,visPlus:false,ceil:700,cat:'IFR',temp:3.3,wx:'-RA BR'}};
function condApi(log,body=COND){return (url)=>{log.push(url.search);const now=Date.now();return {...body,at:now,metar:body.metar&&{...body.metar,obs:now-12*60e3},nas:body.nas&&{...body.nas,updated:now}}}}
const traffic=ac=>()=>({now:Date.now(),src:'test',ac:[ac]});
function session(etaMin){const now=Date.now();return {'ft2.focus':{hex:HEX,cs:'UAL916',fn:'UA 916',route:ROUTE,start:now-90*60e3,eta:now+etaMin*60e3,seen:now,trail:[],alts:[]},'ft2.chime':false}}
// select a plane in the flight view with a known route (no session)
async function openFlight(page,ac){await page.evaluate(([ac,route])=>{const F=window.__ft;F.ingest([ac],Date.now());return F.select(ac[0],false,{route})},[ac,ROUTE])}

export const tests=[
{name:'session near the destination: compact line with ground stop, delay and METAR; Hide turns it off',fn:async({openApp,assert})=>{
  const log=[];const a=await openApp({storage:session(15),api:{'/api/traffic':traffic(NEAR),'/api/conditions':condApi(log)}});
  try{const {page}=a;await page.waitForSelector('#xCond:not([hidden]) .condl',{timeout:15000});
    const t=await page.textContent('#xCond');
    assert.match(t,/JFK/);assert.match(t,/Ground stop until 9:45 am EST/);assert.match(t,/Arrivals ~1 h 4 min late/);assert.match(t,/IFR/);assert.match(t,/Wind 040° 18 kt, gusts 29/);assert.doesNotMatch(t,/Ceiling/,'session line stays short when there are alerts');
    assert.equal(log.length,1);assert.match(log[0],/icao=KJFK/);assert.match(log[0],/faa=JFK/);
    await page.waitForTimeout(3500);assert.equal(log.length,1,'no refetch within 5 minutes');
    // the session's landing time is not touched by the conditions
    const eta0=await page.evaluate(()=>window.__ft.S.eta);assert.ok(eta0>Date.now());
    await page.click('#xCond [data-cond="off"]');
    assert.equal(await page.evaluate(()=>localStorage.getItem('ft2.cond')),'false');
    await page.waitForSelector('#xCond',{state:'hidden'});
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'far from the destination: cond.js not loaded and nothing fetched; hidden page never fetches; 5 min throttle',fn:async({openApp,assert})=>{
  const log=[];const a=await openApp({storage:session(110),api:{'/api/traffic':traffic(FAR),'/api/conditions':condApi(log)}});
  try{const {page}=a;await page.waitForSelector('#focus:not([hidden])',{timeout:15000});await page.waitForTimeout(3000);
    assert.equal(log.length,0);assert.equal(await page.evaluate(()=>!!window.COND),false,'cond.js loads only near the destination');
    assert.equal(await page.isHidden('#xCond'),true);
    // pretend the page is hidden: asking for conditions near the destination loads and fetches nothing
    const near=async()=>page.evaluate(r=>window.__ft.condHTML(r,Date.now()+10*60e3,'flight'),ROUTE);
    await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));
    assert.equal(await near(),'');await page.waitForTimeout(500);assert.equal(await page.evaluate(()=>!!window.COND),false);assert.equal(log.length,0);
    await page.evaluate(()=>{delete document.hidden});
    await near();await page.waitForFunction(()=>!!window.COND);
    await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));
    await near();await page.waitForTimeout(400);assert.equal(log.length,0,'cond.js itself does not fetch while hidden');
    await page.evaluate(()=>{delete document.hidden});
    await near();await page.waitForFunction(()=>window.COND._cache.get('KJFK')&&window.COND._cache.get('KJFK').j);assert.equal(log.length,1);
    assert.match(await near(),/Arriving at JFK/);
    for(let i=0;i<5;i++)await near();assert.equal(log.length,1,'at most one request per 5 minutes');
    await page.evaluate(()=>{window.COND._cache.get('KJFK').t-=5*60e3+1});await near();await page.waitForTimeout(400);assert.equal(log.length,2,'refetches after 5 minutes');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'flight view near the destination: card; turned off shows a Turn on line; outside the US only METAR',fn:async({openApp,assert})=>{
  const log=[];const a=await openApp({api:{'/api/traffic':traffic(NEAR),'/api/conditions':condApi(log)}});
  try{const {page}=a;await openFlight(page,NEAR);await page.waitForSelector('#fCond:not([hidden]) .cond',{timeout:15000});
    const t=await page.textContent('#fCond');assert.match(t,/Arriving at JFK/);assert.match(t,/Vis 1½ sm/);assert.match(t,/Ceiling 700 ft/);assert.match(t,/Ground stop/);assert.match(t,/Arrivals delayed ~1 h 4 min/);assert.match(t,/12 min old/);assert.match(t,/landing time doesn’t use it/);
    await page.click('#fCond [data-cond="off"]');await page.waitForSelector('#fCond .condoff');
    await page.click('#fCond [data-cond="on"]');await page.waitForSelector('#fCond .cond');assert.equal(await page.evaluate(()=>localStorage.getItem('ft2.cond')),'true');
    // non-US airport: NAS null -> no FAA line, METAR still shown
    const html=await page.evaluate(()=>{const C=window.COND;C._cache.set('EGLL',{t:Date.now(),busy:false,j:{icao:'EGLL',nas:null,metar:{wdir:'VRB',wspd:3,wgst:null,vis:6,visPlus:true,ceil:null,cat:'VFR',obs:Date.now()},err:[]}});
      return C.html({icao:'EGLL',faa:'LHR',code:'LHR',where:'flight',units:2,esc:s=>String(s)})});
    assert.match(html,/Arriving at LHR/);assert.doesNotMatch(html,/FAA/);assert.match(html,/Variable 3 kt/);assert.match(html,/10\+ km/);assert.match(html,/No low ceiling/);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'layout and contrast: fits phone and desktop, readable in light and dark',timeout:150000,fn:async({openApp,assert})=>{
  // Measures what the screenshots show: nothing overflows, and text keeps WCAG AA contrast against what is under it.
  const measure=()=>{
    const parse=c=>{let m=/rgba?\(([^)]+)\)/.exec(c);if(m){const v=m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);return [v[0],v[1],v[2],v[3]??1]}
      m=/color\(srgb ([^)]+)\)/.exec(c);if(m){const v=m[1].split(/[ \/]+/).filter(Boolean).map(Number);return [v[0]*255,v[1]*255,v[2]*255,v[3]??1]}return null};
    const bgOf=el=>{const stack=[];for(let e=el;e;e=e.parentElement){const c=parse(getComputedStyle(e).backgroundColor);if(c&&c[3]>0){stack.push(c);if(c[3]>=1)break}}
      let out=[255,255,255];for(const c of stack.reverse())out=out.map((x,i)=>x*(1-c[3])+c[i]*c[3]);return out};
    const lum=c=>{const f=x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
    const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
    const out=[];for(const sel of ['#xCond .ccat','#xCond .cc','#xCond b.bad','#xCond b.warn','#xCond .lnk','#xCond .condl>span:not(.ccat)','#fCond .ccat','#fCond h3','#fCond .cal.bad','#fCond .cal.warn','#fCond .cmet','#fCond .cft span','#fCond .cft .lnk']){
      const el=document.querySelector(sel);if(!el||!el.offsetParent)continue;const fg=parse(getComputedStyle(el).color),bg=bgOf(el);out.push({sel,ratio:Math.round(ratio(fg.slice(0,3),bg)*100)/100})}
    const box=[];for(const sel of ['#xCond','#fCond']){const el=document.querySelector(sel);if(!el||el.hidden)continue;const r=el.getBoundingClientRect(),over=[...el.querySelectorAll('*')].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflowX!=='visible').length;
      box.push({sel,w:Math.round(r.width),h:Math.round(r.height),left:Math.round(r.left),right:Math.round(r.right),vw:innerWidth,overflow:over,text:el.innerText.replace(/\s+/g,' ').slice(0,200)})}
    return {out,box}};
  for(const viewport of ['phone','desktop'])for(const scheme of ['light','dark']){
    const log=[];const st={...session(15),...(scheme==='dark'?{'ft2.theme':'dark'}:{'ft2.theme':'light'})};
    const a=await openApp({viewport,scheme,storage:st,api:{'/api/traffic':traffic(NEAR),'/api/conditions':condApi(log)}});
    try{const {page}=a;await page.waitForSelector('#xCond:not([hidden]) .condl',{timeout:15000});
      const m1=await page.evaluate(measure);
      // the flight view card: same plane, after the session ends, is covered by the flight-view test; render the card markup here into fCond to measure it
      await page.evaluate(()=>{const el=document.getElementById('fCond'),x=document.getElementById('xCond');const h=window.COND.html({icao:'KJFK',faa:'JFK',code:'JFK',where:'flight',units:0,esc:s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))});
        el.innerHTML=h;el.hidden=false;x.parentElement.insertBefore(el,x.nextSibling)});
      const m2=await page.evaluate(measure);
      console.log(`  [${viewport}/${scheme}] `+JSON.stringify({box:[...m1.box,...m2.box.filter(b=>b.sel==='#fCond')],contrast:[...m1.out,...m2.out.filter(o=>o.sel.startsWith('#fCond'))]}));
      for(const b of [...m1.box,...m2.box]){assert.ok(b.left>=0&&b.right<=b.vw+1,`${b.sel} inside the viewport (${viewport})`);assert.equal(b.overflow,0,`${b.sel} has no clipped text`)}
      const xl=m1.box.find(b=>b.sel==='#xCond');assert.ok(xl.h<=80,`session line stays small (${xl.h}px)`);
      for(const o of [...m1.out,...m2.out])assert.ok(o.ratio>=4.5,`${o.sel} contrast ${o.ratio} in ${scheme}`);
      assert.deepEqual(a.errors,[])}finally{await a.close()}}}},
{name:'screenshots: session line and flight card (phone/desktop, light/dark)',timeout:180000,fn:async({shots4,assert})=>{
  const log=[];
  await shots4('delays-session',{storage:session(15),api:{'/api/traffic':traffic(NEAR),'/api/conditions':condApi(log)}},async page=>{
    await page.waitForSelector('#xCond:not([hidden]) .condl',{timeout:15000});await page.evaluate(()=>document.getElementById('xCond').scrollIntoView({block:'center'}));await page.waitForTimeout(400)});
  await shots4('delays-flight',{api:{'/api/traffic':traffic(NEAR),'/api/conditions':condApi(log)}},async page=>{
    await openFlight(page,NEAR);await page.waitForSelector('#fCond:not([hidden]) .cond',{timeout:15000});
    await page.evaluate(()=>document.getElementById('fCond').scrollIntoView({block:'center'}));await page.waitForTimeout(400)});
  assert.ok(log.length>=8)}},
];
