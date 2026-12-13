// Browser tests for callsign-format matching (site/callsigns.js wired into search, "Find anywhere" and planned flights).
// Traffic (/api/traffic) and the route database (api.adsbdb.com) are mocked per callsign.
const pad=n=>String(n).padStart(2,'0'),today=(d=new Date())=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
// [hex, callsign, lat, lon, alt, gs, track, rate, type, reg, seenPos, category]
const row=(hex,cs,lat=40,lon=-100)=>[hex,cs,lat,lon,35000,450,90,0,'A320','N'+hex.slice(0,4).toUpperCase(),0,'A3'];
const AP={LHR:{iata_code:'LHR',icao_code:'EGLL',name:'Heathrow',municipality:'London',latitude:51.47,longitude:-0.45},
  JFK:{iata_code:'JFK',icao_code:'KJFK',name:'Kennedy',municipality:'New York',latitude:40.64,longitude:-73.78}};
const fr=(icao,iata)=>({response:{flightroute:{callsign:icao,callsign_icao:icao,callsign_iata:iata,airline:{name:'Test Air'},origin:AP.LHR,destination:AP.JFK}}});
// cs: {CALLSIGN: [rows]} for /api/traffic?cs= ; near: rows returned for any lat/lon query ; db: {CALLSIGN_OR_FN: [icao, iata]}
function mocks({cs={},near=[],db={}},log=[]){return {
  api:{'/api/traffic':u=>{const c=u.searchParams.get('cs');if(c){log.push(c);return {now:Date.now()/1000,ac:cs[c]||[]}}
      if(u.searchParams.get('hex'))return {now:Date.now()/1000,ac:[]};
      const la=+u.searchParams.get('lat'),lo=+u.searchParams.get('lon');return {now:Date.now()/1000,ac:near.map(r=>[r[0],r[1],la+r[2],lo+r[3],...r.slice(4)])}},
    '/api/config':{},'/api/geo':{},'/api/routeset':[]},
  ext:[{match:'api.adsbdb.com',fn:u=>{const m=/\/v0\/callsign\/([^/?]+)/.exec(u.pathname);const k=m&&decodeURIComponent(m[1]);
      if(k&&db[k])return {json:fr(...db[k])};return {status:404,json:{response:'unknown callsign'}}}}]}}
const searchFor=async(page,q)=>{await page.evaluate(q=>{const el=document.getElementById('q');el.value=q;el.dispatchEvent(new Event('input',{bubbles:true}))},q)};
const rows=page=>page.evaluate(()=>[...document.querySelectorAll('#res .fl[data-hex]')].map(b=>({hex:b.dataset.hex,why:(b.querySelector('.why')||{}).textContent||''})));
// The "why" line in each mode: visible, inside its row, one line, and readable against what is behind it (contrast >= 3)
const whyOk=async(page,assert,sel)=>{const r=await page.evaluate(sel=>{const rgb=c=>(c.match(/[\d.]+/g)||[]).map(Number),lum=c=>{const v=rgb(c).slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
  return [...document.querySelectorAll(sel)].map(e=>{const b=e.getBoundingClientRect(),row=e.closest('.fl').getBoundingClientRect();let n=e,bg='';
    while(n&&n.nodeType===1){const c=getComputedStyle(n).backgroundColor,a=rgb(c);if(a.length&&(a.length<4||a[3]>.9)&&c!=='transparent'){bg=c;break}n=n.parentElement}
    const L1=lum(getComputedStyle(e).color),L2=lum(bg||'rgb(255,255,255)'),cr=(Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
    return {w:b.width,h:b.height,inRow:b.left>=row.left-1&&b.right<=row.right+1&&b.top>=row.top-1&&b.bottom<=row.bottom+1,cr,vw:innerWidth,right:b.right}})},sel);
  assert.ok(r.length,'why line shown');for(const x of r){assert.ok(x.w>20&&x.h>=12&&x.h<24,'one visible line '+JSON.stringify(x));assert.ok(x.inRow,'inside its row '+JSON.stringify(x));assert.ok(x.right<=x.vw,'on screen');assert.ok(x.cr>=3,'contrast '+x.cr.toFixed(2))}};
const toastIs=(page,re)=>page.waitForFunction(s=>new RegExp(s).test(document.getElementById('toast').textContent),re.source,{timeout:10000});

export const tests=[
  {name:'search: exact callsign beats a zero-padded one, which shows why it matched',fn:async({openApp,assert})=>{
    const a=await openApp(mocks({}));try{const {page}=a;
      await page.evaluate(r=>window.__ft.ingest(r,Date.now()),[row('aa0001','KAL006',36,128),row('aa0002','KAL6',36.5,128),row('aa0003','KAL0060',37,128)]);
      await searchFor(page,'KE 6');const r=await rows(page);
      assert.deepEqual(r.map(x=>x.hex).slice(0,2),['aa0002','aa0001'],'KAL6 (exact) first, then KAL006 (padded)');
      assert.equal(r[0].why,'');assert.equal(r[1].why,'Matched as KAL006 (zero-padded callsign)');
      assert.ok(!r.some(x=>x.hex==='aa0003'&&x.why),'KAL0060 is another flight number');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'search: alphanumeric airline matches only through the route database',fn:async({openApp,assert})=>{
    // near the map centre so the list looks up their routes: BAW29G is BA 238 per the database; BAW238 is a different flight
    const m=mocks({db:{BAW29G:['BAW29G','BA238'],BAW238:['BAW238','BA9']}});
    const a=await openApp(m);try{const {page}=a;
      await page.evaluate(()=>{const c=window.__ft.map.getCenter();window.__ft.ingest([['bb0001','BAW29G',c.lat+.1,c.lng+.1,35000,450,90,0,'B772','G-VIIA',0,'A5'],['bb0002','BAW238',c.lat+.2,c.lng+.1,35000,450,90,0,'A320','G-EUPA',0,'A3']],Date.now())});
      // the list looks the routes up in the background: search again until the database's answer is in
      await page.waitForFunction(()=>{const el=document.getElementById('q');el.value='BA 238';el.dispatchEvent(new Event('input',{bubbles:true}));return !!document.querySelector('#res .fl[data-hex="bb0001"] .why')},null,{timeout:30000,polling:500});
      const r=await rows(page);
      assert.equal(r[0]&&r[0].hex,'bb0001');assert.equal(r[0].why,'Matched as BAW29G via route database');
      assert.ok(!r.some(x=>x.hex==='bb0002'),'BAW238 is not BA 238 (no callsign is guessed for BA)');
      assert.ok(await page.$('#res [data-find="BA238"]'),'no exact match, so "Find anywhere" is offered');
      // typing the callsign itself is exact
      await searchFor(page,'BAW238');assert.equal((await rows(page))[0].hex,'bb0002');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'find anywhere: route database gives the callsign (BA 238 -> BAW29G)',fn:async({openApp,assert})=>{
    const log=[];const a=await openApp(mocks({cs:{BAW29G:[row('cc0001','BAW29G',50,-30)],BAW238:[row('cc0002','BAW238',50,-20)]},db:{BA238:['BAW29G','BA238']}},log));try{const {page}=a;
      await searchFor(page,'BA238');await page.click('#res [data-find="BA238"]');
      await toastIs(page,/BA 238: Matched as BAW29G via route database/);
      assert.equal(await page.evaluate(()=>window.__ft.S.sel),'cc0001');assert.equal(log[0],'BAW29G','database callsign tried first');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'find anywhere: a guessed callsign for an alphanumeric airline needs confirmation',fn:async({openApp,assert})=>{
    const log=[];
    // BA 117: no database entry for the flight number, BAW117 is flying but the database says it is BA 9117 -> no match
    // U2 1234: EZY1234 is flying and the database says it is U2 1234 -> match
    const a=await openApp(mocks({cs:{BAW117:[row('dd0001','BAW117')],EZY1234:[row('dd0002','EZY1234')]},db:{BAW117:['BAW117','BA9117'],EZY1234:['EZY1234','U21234']}},log));try{const {page}=a;
      await searchFor(page,'BA117');await page.click('#res [data-find="BA117"]');
      await toastIs(page,/BA 117 isn't in the air/);assert.notEqual(await page.evaluate(()=>window.__ft.S.sel),'dd0001');
      await searchFor(page,'U21234');await page.click('#res [data-find="U21234"]');
      await toastIs(page,/U2 1234: Matched as EZY1234 via route database/);assert.equal(await page.evaluate(()=>window.__ft.S.sel),'dd0002');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'find anywhere: exact first (KE 17)',fn:async({openApp,assert})=>{
    const log=[];const a=await openApp(mocks({cs:{KAL17:[row('ee0001','KAL17')],KAL017:[row('ee0002','KAL017')]}},log));try{const {page}=a;
      await searchFor(page,'KE17');await page.click('#res [data-find="KE17"]');
      await page.waitForFunction(()=>window.__ft.S.sel==='ee0001',null,{timeout:10000});assert.deepEqual(log,['KAL17'],'exact found: no padded request');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'find anywhere: zero-padded when the exact callsign is not flying (KE 6)',fn:async({openApp,assert})=>{
    const log=[];const a=await openApp(mocks({cs:{KAL006:[row('ee0003','KAL006')]}},log));try{const {page}=a;
      await searchFor(page,'KE6');await page.click('#res [data-find="KE6"]');
      await toastIs(page,/KE 6: Matched as KAL006 \(zero-padded callsign\)/);assert.deepEqual(log,['KAL6','KAL006']);
      assert.equal(await page.evaluate(()=>window.__ft.S.sel),'ee0003');
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'planned flights: regional, padded and route-database matches; UA 916 never SKW916',fn:async({openApp,assert})=>{
    const d=today(),P=[{id:'p5432aaa',fn:'UA5432',cs:'UAL5432',date:d,label:'',at:1},{id:'p916aaaa',fn:'UA916',cs:'UAL916',date:d,label:'',at:2},
      {id:'pba238aa',fn:'BA238',cs:'BAW238',date:d,label:'',at:3},{id:'pke6aaaa',fn:'KE6',cs:'KAL6',date:d,label:'',at:4}];
    const log=[];const a=await openApp({...mocks({cs:{SKW5432:[row('ff0001','SKW5432')],SKW916:[row('ff0002','SKW916')],BAW29G:[row('ff0003','BAW29G')],BAW238:[row('ff0004','BAW238')],KAL006:[row('ff0005','KAL006')]},
      db:{BA238:['BAW29G','BA238']}},log),storage:{'ft2.planned':P}});try{const {page}=a;
      await page.evaluate(()=>window.__ft.planTick(true));
      const st=await page.evaluate(()=>Object.fromEntries(window.__ft.S.planned.map(x=>{const s=window.__ft.pst.get(x.id)||{};return [x.fn,{s:s.s,hex:s.hex,cs:x.cs,via:x.via||''}]})));
      assert.deepEqual(st.UA5432,{s:'air',hex:'ff0001',cs:'SKW5432',via:'reg'});
      assert.equal(st.UA916.s,'wait');assert.notEqual(st.UA916.hex,'ff0002');assert.ok(!log.includes('SKW916'),'SKW916 never asked for UA 916');
      assert.deepEqual(st.BA238,{s:'air',hex:'ff0003',cs:'BAW29G',via:'db'});assert.ok(!log.includes('BAW238'),'the guess is not needed once the database answered');
      assert.deepEqual(st.KE6,{s:'air',hex:'ff0005',cs:'KAL006',via:'pad'});
      // the reasons show on the Saved page, and survive a reload (stored with the plan)
      await page.click('#nav [data-v="saved"]');await page.waitForSelector('#plannedL .why');
      const why=await page.$$eval('#plannedL .why',e=>e.map(x=>x.textContent));
      assert.deepEqual(why.sort(),['Matched as BAW29G via route database','Matched as KAL006 (zero-padded callsign)','Matched as SKW5432 (regional partner)']);
      const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('ft2.planned')).map(x=>x.via||''));assert.deepEqual(saved,['reg','','db','pad']);
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'planned flights: unconfirmed guess for an alphanumeric airline stays waiting',fn:async({openApp,assert})=>{
    const P=[{id:'pba117aa',fn:'BA117',cs:'BAW117',date:today(),label:'',at:1}];
    const a=await openApp({...mocks({cs:{BAW117:[row('gg0001','BAW117')]},db:{BAW117:['BAW117','BA9117']}}),storage:{'ft2.planned':P}});try{const {page}=a;
      await page.evaluate(()=>window.__ft.planTick(true));
      const s=await page.evaluate(()=>{const x=window.__ft.S.planned[0],s=window.__ft.pst.get(x.id)||{};return {s:s.s,hex:s.hex||null,via:x.via||''}});
      assert.deepEqual(s,{s:'wait',hex:null,via:''});
      assert.deepEqual(a.errors,[])}finally{await a.close()}}},

  {name:'screenshots: search reasons and planned-flight reasons',timeout:240000,fn:async({shots4,assert})=>{
    const d=today(),P=[{id:'p5432aaa',fn:'UA5432',cs:'UAL5432',date:d,label:'Sam',at:1},{id:'pba238aa',fn:'BA238',cs:'BAW238',date:d,label:'',at:3},{id:'pke6aaaa',fn:'KE6',cs:'KAL6',date:d,label:'',at:4}];
    const m=mocks({cs:{SKW5432:[row('ff0001','SKW5432')],BAW29G:[row('ff0003','BAW29G')],KAL006:[row('ff0005','KAL006')]},db:{BA238:['BAW29G','BA238']}});
    await shots4('callsign-planned',{...m,storage:{'ft2.planned':P}},async page=>{await page.evaluate(()=>window.__ft.planTick(true));await page.click('#nav [data-v="saved"]');await page.waitForSelector('#plannedL .why');await page.evaluate(()=>document.querySelector('#plannedL .why').scrollIntoView({block:'center'}));await page.waitForTimeout(400);await whyOk(page,assert,'#plannedL .why')});
    await shots4('callsign-search',m,async page=>{await page.evaluate(r=>window.__ft.ingest(r,Date.now()),[row('aa0001','KAL006',36,128),row('aa0002','KAL6',36.5,128)]);
      await page.evaluate(()=>{const el=document.getElementById('q');el.focus()});await searchFor(page,'KE 6');await page.waitForSelector('#res .why');await page.waitForTimeout(400);await whyOk(page,assert,'#res .why')});
    assert.ok(true)}},
];
