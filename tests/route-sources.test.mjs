// Route sources in the browser: the observed-routes table (site/routes/obs/) as a third candidate source beside adsbdb
// and adsb.lol, and the "Confirmed by N sources" note. Every network call is mocked, the observed table included.
const NM=3440.065,HR=36e5,rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
const gcd=(a,b)=>{const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2)))*NM};
const bearing=(a,b)=>{const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return (deg(Math.atan2(Math.sin(l2-l1)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(l2-l1)))+360)%360};
function interp(a,b,t){const d=gcd(a,b)/NM,A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d),[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];
  const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);return [deg(Math.atan2(y,x)),deg(Math.atan2(z,Math.hypot(x,y)))]}
function along(p,brg,nm){const d=nm/NM,b=rad(brg),f1=rad(p[1]),l1=rad(p[0]),f2=Math.asin(Math.sin(f1)*Math.cos(d)+Math.cos(f1)*Math.sin(d)*Math.cos(b));
  return [((deg(l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(f1),Math.cos(d)-Math.sin(f1)*Math.sin(f2)))+540)%360)-180,deg(f2)]}
// airports with real positions, as adsbdb and the observed table describe them
const AP={DFW:['Dallas-Fort Worth','Dallas Fort Worth International Airport','KDFW',32.897,-97.038],TUS:['Tucson','Tucson International Airport','KTUS',32.115,-110.938],
  ORD:['Chicago',"Chicago O'Hare International Airport",'KORD',41.979,-87.905],SFO:['San Francisco','San Francisco International Airport','KSFO',37.62,-122.375],
  ATL:['Atlanta','Hartsfield Jackson Atlanta International Airport','KATL',33.637,-84.428],DEN:['Denver','Denver International Airport','KDEN',39.86,-104.674],
  IND:['Indianapolis','Indianapolis International Airport','KIND',39.717,-86.294],CLT:['Charlotte','Charlotte Douglas International Airport','KCLT',35.214,-80.943]};
const ll=c=>[AP[c][4],AP[c][3]];
const adsbdbAp=c=>({iata_code:c,icao_code:AP[c][2],municipality:AP[c][0],name:AP[c][1],latitude:AP[c][3],longitude:AP[c][4]});
const lolAp=c=>({iata:c,icao:AP[c][2],name:AP[c][1],location:AP[c][0],lat:AP[c][3],lon:AP[c][4]});
// each plane flies o→d; db: what adsbdb lists (a stale route for AAL1014), lol: what /api/routeset lists, obs: the observed legs
const FLEET=[
  {hex:'b0a001',cs:'AAL1014',type:'B738',o:'DFW',d:'TUS',f:.4,alt:36000,gs:450,db:['IND','CLT'],lol:null,obs:[['DFW','TUS',12],['TUS','DFW',12]]},
  {hex:'b0a002',cs:'UAL1234',type:'B739',o:'ORD',d:'SFO',f:.35,alt:37000,gs:460,db:['ORD','SFO'],lol:null,obs:[['ORD','SFO',14]]},
  {hex:'b0a003',cs:'DAL2178',type:'A321',o:'ATL',d:'DEN',f:.5,alt:35000,gs:470,db:['ATL','DEN'],lol:['ATL','DEN'],obs:[['ATL','DEN',13],['DEN','ATL',13]]},
].map(p=>{const s=interp(ll(p.o),ll(p.d),p.f);return {...p,start:s,trk:bearing(s,ll(p.d)),t0:Date.now()}});
const packed=(p,t=Date.now())=>{const q=along(p.start,p.trk,p.gs*Math.max(0,t-p.t0)/HR);return [p.hex,p.cs,+q[1].toFixed(5),+q[0].toFixed(5),p.alt,p.gs,+p.trk.toFixed(1),0,p.type,'',0,'A3','','','']};
const shard=al=>{const ap={},r={};for(const p of FLEET.filter(p=>p.cs.startsWith(al))){r[p.cs.slice(3)]=p.obs;for(const [o,d] of p.obs)for(const c of [o,d])ap[c]=[AP[c][0],AP[c][4],AP[c][3]]}return {v:1,src:'observed',from:'2026-11-29',to:'2026-12-12',ap,r}};
function mocks(log){
  const traffic=u=>{const hex=u.searchParams.get('hex'),cs=u.searchParams.get('cs');return {ac:FLEET.filter(p=>hex?p.hex===hex:cs?p.cs===cs:true).map(p=>packed(p)),now:Date.now()/1000}};
  const api={'/api/traffic':traffic,'/api/world':()=>({ac:FLEET.map(p=>packed(p)),now:Date.now()/1000}),
    '/api/routeset':(u,req)=>{const b=JSON.parse(req.postData()||'{}');log.push('routeset:'+(b.planes||[]).map(x=>x.callsign).join(','));
      return (b.planes||[]).map(x=>FLEET.find(p=>p.cs===x.callsign)).filter(p=>p&&p.lol).map(p=>({callsign:p.cs,airline_code:p.cs.slice(0,3),number:p.cs.slice(3),_airports:p.lol.map(lolAp)}))}};
  const ext=[
    {match:/api\.adsbdb\.com\/v0\/callsign\//,fn:u=>{const cs=decodeURIComponent(u.pathname.split('/').pop()),p=FLEET.find(x=>x.cs===cs);
      if(!p||!p.db)return {status:404,json:{response:'unknown callsign'}};return {json:{response:{flightroute:{callsign:cs,callsign_icao:cs,callsign_iata:'',airline:{name:'',icao:cs.slice(0,3)},origin:adsbdbAp(p.db[0]),destination:adsbdbAp(p.db[1])}}}}}},
    {match:/api\.adsbdb\.com\//,status:404,json:{response:'unknown aircraft'}},
    {match:/api\.airplanes\.live\//,status:503,body:''},{match:/opensky-network\.org\//,status:404,body:''},
    {match:/api\.open-meteo\.com\//,json:{}},{match:/(wikipedia|wikimedia)\.org/,status:404,body:''}];
  return {api,ext}}
// the observed table is a same-origin static file: answer it from the fleet instead of the committed data
async function mockObs(page,log,opts={}){await page.route('**/routes/obs/**',route=>{const f=new URL(route.request().url()).pathname.split('/').pop();log.push('obs:'+f);
  if(opts.fail)return route.fulfill({status:503,body:''});
  if(f==='index.json')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({v:1,airlines:opts.airlines||['AAL','DAL','UAL'],from:'2026-11-29',to:'2026-12-12',days:14})});
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(shard(f.replace('.json','')))})})}
const VIEW={view:{c:[-100,37],z:4}};
async function pick(page,hex){await page.locator(`#list [data-hex="${hex}"]`).click({timeout:30000});
  await page.waitForFunction(h=>window.__ft.S.sel===h&&window.__ft.S.route,hex,{timeout:20000});
  return page.evaluate(()=>{const r=window.__ft.S.route;return {o:r.o.code,d:r.d.code,srcs:r.srcs,inferred:r.inferred||null,note:(document.querySelector('#flight .note.rn')||{}).textContent||''}})}
async function openWith(openApp,log,extra={},obsOpts){const m=mocks(log);const a=await openApp({...m,storage:VIEW,...extra});await mockObs(a.page,log,obsOpts);return a}
export const tests=[
{name:'a route known only from the observed table (adsbdb is stale, adsb.lol has none)',timeout:120000,fn:async({openApp,assert,shot})=>{
  const log=[],a=await openWith(openApp,log);const {page}=a;
  try{const r=await pick(page,'b0a001');
    assert.deepEqual([r.o,r.d,r.srcs,r.inferred],['DFW','TUS',['observed'],null],JSON.stringify(r));
    assert.equal(r.note,'','one source: no confirmation note');
    assert.match(await page.locator('#fTitle').innerText(),/^Dallas.* to Tucson$/);
    assert.ok(log.includes('obs:index.json')&&log.includes('obs:AAL.json'),log.join(' '));
    await shot(page,'route-sources-observed-only');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'the list row uses the observed route too',timeout:120000,fn:async({openApp,assert})=>{
  const log=[],a=await openWith(openApp,log);const {page}=a;
  try{await page.waitForFunction(()=>/Dallas[^\n]* to Tucson/.test(document.getElementById('list').innerText),null,{timeout:30000});
    assert.equal(log.filter(x=>x==='obs:index.json').length,1,'index fetched once');
    assert.equal(log.filter(x=>x==='obs:AAL.json').length,1,'one file per airline, once');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'adsbdb and the observed table agree: "Confirmed by 2 sources"',timeout:120000,fn:async({openApp,assert,shot})=>{
  const log=[],a=await openWith(openApp,log);const {page}=a;
  try{const r=await pick(page,'b0a002');
    assert.deepEqual([r.o,r.d],['ORD','SFO']);assert.deepEqual([...r.srcs].sort(),['adsbdb','observed']);
    assert.equal(r.note,'Confirmed by 2 sources');await shot(page,'route-sources-confirmed-2');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'all three sources agree: "Confirmed by 3 sources"',timeout:120000,fn:async({openApp,assert})=>{
  const log=[],a=await openWith(openApp,log);const {page}=a;
  try{await page.locator('#list [data-hex="b0a003"]').click({timeout:30000});
    await page.waitForFunction(()=>window.__ft.S.route&&(window.__ft.S.route.srcs||[]).length===3,null,{timeout:20000});
    const r=await page.evaluate(()=>({o:window.__ft.S.route.o.code,d:window.__ft.S.route.d.code,n:document.querySelector('#flight .note.rn').textContent}));
    assert.deepEqual(r,{o:'ATL',d:'DEN',n:'Confirmed by 3 sources'});
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'observed table missing or failing: routes still come from the other sources',timeout:120000,fn:async({openApp,assert})=>{
  for(const o of [{fail:true},{airlines:['XXX']}]){const log=[],a=await openWith(openApp,log,{},o);const {page}=a;
    try{const r=await pick(page,'b0a002');assert.deepEqual([r.o,r.d,r.srcs],['ORD','SFO',['adsbdb']]);
      if(o.airlines)assert.ok(!log.includes('obs:UAL.json'),'no file asked for an airline the index lacks');
      const r2=await page.evaluate(async()=>window.__ft.obsFor('AAL1014'));assert.deepEqual(r2,[]);
      assert.deepEqual(a.errors,[])}finally{await a.close()}}}},
{name:'screenshots: confirmed note and the routes credit (phone/desktop, light/dark)',timeout:240000,fn:async({shots4,assert})=>{
  const log=[],m=mocks(log);
  await shots4('route-sources-flight',{...m,storage:VIEW},async page=>{await mockObs(page,log);const r=await pick(page,'b0a002');assert.equal(r.note,'Confirmed by 2 sources');
    assert.ok(await page.locator('#flight .note.rn').isVisible(),'note visible');await page.waitForTimeout(800)});
  await shots4('route-sources-credit',{...m,storage:VIEW},async page=>{await mockObs(page,log);const c=page.locator('#home p.note',{hasText:'flights seen by adsb.lol'});await c.scrollIntoViewIfNeeded();await page.waitForTimeout(500);
    // the longer credit line wraps inside the panel on every screen size
    const box=await c.evaluate(e=>{const r=e.getBoundingClientRect(),p=e.closest('.panel')||e.parentElement,q=p.getBoundingClientRect();return {ok:r.width>0&&r.left>=q.left-1&&r.right<=q.right+1&&e.scrollWidth<=e.clientWidth+1,link:!!e.querySelector('a[href="/routes/obs/LICENSE.md"]')}});
    assert.deepEqual(box,{ok:true,link:true})})}},
];
