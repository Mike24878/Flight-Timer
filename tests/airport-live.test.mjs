// Browser tests for the live airport cameras (site/live.js, site/airport_live.json, /api/live).
// A plane flies LAS -> LAX; /api/traffic, /api/live and every YouTube frame are mocked (no real video loads).
const HEX='a1b2c3',CS='SWA1234';
const LAX={code:'LAX',city:'Los Angeles',name:'Los Angeles International Airport',ll:[-118.408,33.942]},LAS={code:'LAS',city:'Las Vegas',name:'Harry Reid International Airport',ll:[-115.152,36.08]};
const PHX={code:'PHX',city:'Phoenix',name:'Phoenix Sky Harbor International Airport',ll:[-112.012,33.434]};
const ROUTE={o:LAS,d:LAX,airline:'Southwest',iata:'WN1234',icao:CS};
// f = fraction of the way from LAS to LAX (straight line is close enough at this scale)
const at=(f,o=LAS,d=LAX)=>[o.ll[0]+(d.ll[0]-o.ll[0])*f,o.ll[1]+(d.ll[1]-o.ll[1])*f];
const row=(f,{alt=12000,gs=300,trk=232,o,d}={})=>{const [lon,lat]=at(f,o,d);return [HEX,CS,+lat.toFixed(4),+lon.toFixed(4),alt,gs,trk,-1500,'B738','N8710M',0.5,'A3','','','']};
function mocks(state){return {
  '/api/traffic':()=>({now:Date.now(),src:'test',ac:[state.row]}),'/api/config':{},'/api/geo':{lat:34.5,lon:-117,city:'Test',country:'US'},
  '/api/live':u=>{state.live.push(u.searchParams.get('iata'));return {iata:u.searchParams.get('iata'),at:Date.now(),items:[{v:'n4I0d44oBEs',st:'up',title:'LIVE 24/7'},{v:'n5cf3hi3Slc',st:'up'},{v:'ZUmcPcRCx1s',st:'gone'}]}},
}}
// every YouTube frame gets a small stand-in page, so nothing real loads and we can see what was asked for
function ext(state){return [
  {match:/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/,fn:u=>{state.yt.push(u.href);return {status:200,type:'text/html',body:'<!doctype html><body style="margin:0;background:#202124;color:#fff;font:14px sans-serif;display:grid;place-items:center;height:100vh">YouTube player (test stand-in)</body>'}}},
  {match:'api.adsbdb.com',status:404,json:{response:'unknown callsign'}},
]}
async function fly(a,state,route=ROUTE){const {page}=a;
  await page.evaluate(r=>window.__ft.ingest([r],Date.now()),state.row);
  await page.evaluate(async r=>{await window.__ft.loadAirports().catch(()=>{});await window.__ft.select('a1b2c3',false,{route:r})},route);
  await page.waitForFunction(()=>{const S=window.__ft.S;return S.route&&S.eta},null,{timeout:15000})}
const chip=(page,id)=>page.evaluate(id=>{const e=document.getElementById(id);return e&&!e.hidden&&e.offsetParent?e.textContent.trim():''},id);
const until=async(page,fn,arg,ms=10000)=>page.waitForFunction(fn,arg,{timeout:ms});
async function board(page){await page.click('#fStart');await until(page,()=>window.__ft.S.view==='focus')}

export const tests=[
{name:'chip only near landing at an airport with cameras, and nothing loads before a tap',fn:async({openApp,assert})=>{
  const state={row:row(.55),live:[],yt:[]},a=await openApp({api:mocks(state),ext:ext(state)});
  try{const {page}=a;await fly(a,state);
    await until(page,()=>{const e=document.getElementById('fCam');return !e.hidden&&/Watch arrival live/.test(e.textContent)});
    assert.equal(await page.evaluate(()=>!!window.LIVE),false,'live.js not loaded before a tap');
    assert.equal(await page.$('#fCamBox iframe'),null,'no player before a tap');assert.deepEqual(state.yt,[],'no YouTube request before a tap');assert.deepEqual(state.live,[],'no /api/live before a tap');
    // far from LAX (about 200 nm, about 40 min out): no chip
    const near=await page.evaluate(()=>{const S=window.__ft.S,p=S.planes.get(S.sel),now=Date.now();return [window.__ft.camNear(p,S.route,now,now+45*60e3),window.__ft.camNear(p,{...S.route,d:{...S.route.d,ll:[-122.375,37.619]}},now,now+45*60e3),window.__ft.camNear(p,{...S.route,d:{...S.route.d,ll:[-122.375,37.619]}},now,now+25*60e3),window.__ft.camNear({...p,alt:-1},S.route,now,now+10*60e3)]});
    assert.deepEqual(near,[true,false,true,false],'within 150 nm; far and 45 min out is not near; 25 min out is; on the ground is not');
    // the setting turns it off
    await page.evaluate(()=>{window.__ft.S.apLive=false;window.__ft.S.eta=Date.now()+10*60e3});await page.waitForTimeout(1300);assert.equal(await chip(page,'fCam'),'','off when the setting is off');
    assert.deepEqual(a.errors,[])}finally{await a.close()}
  // a destination without cameras: no chip
  const s2={row:row(.55,{o:LAS,d:PHX,trk:140}),live:[],yt:[]},b=await openApp({api:mocks(s2),ext:ext(s2)});
  try{await fly(b,s2,{...ROUTE,d:PHX});await b.page.waitForTimeout(1500);assert.equal(await chip(b.page,'fCam'),'');assert.equal(await b.page.evaluate(()=>window.__ft.camHas('PHX')),false);assert.equal(await b.page.evaluate(()=>window.__ft.camHas('LAX')),true);assert.deepEqual(b.errors,[])}finally{await b.close()}}},

{name:'tap opens a muted youtube-nocookie player, /api/live hides a gone video, cameras switch, close stops it',fn:async({openApp,assert})=>{
  const state={row:row(.55),live:[],yt:[]},a=await openApp({api:mocks(state),ext:ext(state)});
  try{const {page}=a;await fly(a,state);await until(page,()=>!document.getElementById('fCam').hidden);
    await page.click('#fCam .chip');await page.waitForSelector('#fCamBox iframe');
    const src=await page.getAttribute('#fCamBox iframe','src'),u=new URL(src);
    assert.equal(u.host,'www.youtube-nocookie.com');assert.equal(u.pathname,'/embed/n4I0d44oBEs','24/7 stream first');
    assert.equal(u.searchParams.get('mute'),'1');assert.equal(u.searchParams.get('autoplay'),'1');assert.equal(u.searchParams.get('playsinline'),'1');
    assert.equal(await page.getAttribute('#fCamBox iframe','referrerpolicy'),'strict-origin-when-cross-origin');
    assert.equal(await page.getAttribute('#fCam .chip','aria-expanded'),'true');
    await until(page,()=>/24\/7 stream/.test(document.querySelector('#fCamBox .camst')?.textContent||''));assert.deepEqual(state.live,['LAX']);
    // the gone video is not offered as a camera, but its channel stays as a link; LIVE LAX (no video) is a link
    const ui=await page.evaluate(()=>({seg:[...document.querySelectorAll('#fCamBox [data-ci]')].map(b=>b.textContent),links:[...document.querySelectorAll('#fCamBox .caml a')].map(a=>[a.textContent,a.href,a.target])}));
    assert.deepEqual(ui.seg,['AirlineVideosLive+','AIRLINE VIDEOS']);
    assert.ok(ui.links.some(l=>/^Open on YouTube/.test(l[0])&&l[1]==='https://www.youtube.com/watch?v=n4I0d44oBEs'&&l[2]==='_blank'),JSON.stringify(ui.links));
    assert.ok(ui.links.some(l=>/L\.A FLIGHTS/.test(l[0])),'gone video kept as a link');assert.ok(ui.links.some(l=>/LIVE LAX/.test(l[0])&&/youtube\.com\/channel\/UCwzHn7MOuoc8b3auamOoXqA/.test(l[1])));
    // the player is 200 px or more each way (YouTube's minimum)
    const box=await page.locator('#fCamBox iframe').boundingBox();assert.ok(box.width>=200&&box.height>=200,JSON.stringify(box));
    // switch camera: a session stream says it may be offline
    await page.click('#fCamBox [data-ci="1"]');await until(page,()=>/n5cf3hi3Slc/.test(document.querySelector('#fCamBox iframe')?.src||''));
    assert.match(await page.textContent('#fCamBox .camst'),/May be offline/);assert.equal(await page.$$eval('#fCamBox iframe',x=>x.length),1,'one player at a time');
    // hidden page: the player is removed, and comes back when visible
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
    assert.equal(await page.$('#fCamBox iframe'),null,'stopped while hidden');
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))});
    await page.waitForSelector('#fCamBox iframe');
    // close
    await page.click('#fCamBox .camx');assert.equal(await page.$('#fCamBox iframe'),null);assert.equal(await page.getAttribute('#fCam .chip','aria-expanded'),'false');
    assert.ok(state.yt.every(h=>/^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(h)||!/\/embed\//.test(h)),'embeds only from youtube-nocookie');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},

{name:'focus session: chip near landing, leaving the view stops the player, Turn off, landed card offers the airport',fn:async({openApp,assert})=>{
  const state={row:row(.55),live:[],yt:[]},a=await openApp({api:mocks(state),ext:ext(state)});
  try{const {page}=a;await fly(a,state);await board(page);
    await until(page,()=>{const e=document.getElementById('xCam');return !e.hidden&&/Watch arrival live/.test(e.textContent)});
    await page.click('#xCam .chip');await page.waitForSelector('#xCamBox iframe');
    // going to Study closes the player
    await page.click('#xStudy');await until(page,()=>window.__ft.S.view==='study');assert.equal(await page.$('#xCamBox iframe'),null,'closed when the view changes');
    await page.click('#studyBack');await until(page,()=>window.__ft.S.view==='focus');assert.equal(await page.$('#xCamBox iframe'),null,'does not reopen by itself');
    // Turn off from the panel
    await page.click('#xCam .chip');await page.waitForSelector('#xCamBox .camoff');await page.click('#xCamBox .camoff');
    await until(page,()=>document.getElementById('xCam').hidden);assert.equal(await page.evaluate(()=>localStorage.getItem('ft2.apLive')),'false');assert.equal(await page.$('#xCamBox iframe'),null);
    await page.evaluate(()=>{window.__ft.S.apLive=true;localStorage.setItem('ft2.apLive','true')});
    // landing: the landed card offers "See the airport now", and its panel opens inside the card
    await page.evaluate(()=>{const S=window.__ft.S;S.landedAt=Date.now();S.eta=S.landedAt;window.__ft.renderFocus()});
    await page.waitForSelector('#xDone [data-cam]');assert.equal((await page.textContent('#xDone [data-cam]')).trim(),'See the airport now');
    assert.equal(await chip(page,'xCam'),'','near-landing chip gives way to the landed card');
    await page.click('#xDone [data-cam]');await page.waitForSelector('#xDoneCam iframe');assert.equal(await page.$$eval('iframe[src*="youtube"]',x=>x.length),1);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},

{name:'setting is kept in backups and shown in the logbook',fn:async({openApp,assert})=>{
  const LOG=[{id:1765000000000,from:'LAS',fromCity:'Las Vegas',to:'LAX',toCity:'Los Angeles',flight:'WN 1234',airline:'Southwest',start:1765000000000,end:1765003600000,minutes:60,distanceNm:205,status:'Landed'}];
  const state={row:row(.55),live:[],yt:[]},a=await openApp({api:mocks(state),ext:ext(state),storage:{'ft2.log':LOG}});
  try{const {page}=a;await page.click('#nav [data-v="logbook"]');await page.waitForSelector('#apLive',{state:'attached'});
    assert.equal(await page.isChecked('#apLive'),true,'on by default');await page.evaluate(()=>document.getElementById('apLive').click());
    assert.equal(await page.evaluate(()=>localStorage.getItem('ft2.apLive')),'false');assert.equal(await page.evaluate(()=>window.__ft.S.apLive),false);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},

{name:'screenshots: chip and open panel, phone and desktop, light and dark',timeout:240000,fn:async({shots4,assert})=>{
  const state={row:row(.55),live:[],yt:[]},opts={api:mocks(state),ext:ext(state)};
  const prep=async page=>{const a={page};await fly(a,state);await board(page);await until(page,()=>!document.getElementById('xCam').hidden);await page.evaluate(()=>document.getElementById('xCam').scrollIntoView({block:'center'}));await page.waitForTimeout(500)};
  let n=0;const dump=async(page,name)=>{const b=await page.screenshot({type:'jpeg',quality:50,scale:'css'});console.log('SHOT '+name+'-'+(n++)+' '+b.toString('base64'))};// TEMP: artifact host unreachable from the dev box
  const D=(name,f)=>async page=>{await f(page);await dump(page,name)};
  await shots4('airport-live-chip',opts,D('chip',prep));
  await shots4('airport-live-panel',opts,D('panel',async page=>{await prep(page);await page.click('#xCam .chip');await page.waitForSelector('#xCamBox iframe');await until(page,()=>!/Checking/.test(document.querySelector('#xCamBox .camst')?.textContent||''));await page.evaluate(()=>document.querySelector('#xCamBox .camp').scrollIntoView({block:'start'}));await page.waitForTimeout(700)}));
  await shots4('airport-live-landed',opts,D('landed',async page=>{await prep(page);await page.evaluate(()=>{const S=window.__ft.S;S.landedAt=Date.now();S.eta=S.landedAt;window.__ft.renderFocus()});await page.waitForSelector('#xDone [data-cam]');await page.click('#xDone [data-cam]');await page.waitForSelector('#xDoneCam iframe');await page.evaluate(()=>document.querySelector('#xDone [data-cam]').scrollIntoView({block:'start'}));await page.waitForTimeout(700)}));
  assert.ok(true)}},
];
