// Browser tests for the "Push alerts" switch under Planned flights (site/push.js). Notification, PushManager and the
// service worker registration are stubbed in an init script; /api/push/* is mocked.
import {webcrypto} from 'node:crypto';
const KEY=await (async()=>{const k=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']);return Buffer.from(await webcrypto.subtle.exportKey('raw',k.publicKey)).toString('base64url')})();
const pad=n=>String(n).padStart(2,'0'),today=(d=new Date())=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const PLANNED=[{id:'abcd1234',fn:'UA916',cs:'UAL916',date:today(),label:'Sam',at:Date.now()}];
const EP='https://fcm.googleapis.com/fcm/send/test-endpoint';

// m: {perm:'default'|'granted'|'denied', answer: what the prompt returns, noPush, standalone, sub: already subscribed}
function stub(m){
  window.__push={perm:0,subs:0,unsubs:0,key:0};
  if(m.standalone)Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
  if(m.noPush){try{delete window.PushManager}catch(e){}}else if(!window.PushManager)window.PushManager=function(){};
  let perm=m.perm||'default';
  const N=function(){};Object.defineProperty(N,'permission',{get:()=>perm});
  N.requestPermission=cb=>{window.__push.perm++;perm=m.answer||'granted';if(cb)cb(perm);return Promise.resolve(perm)};
  window.Notification=N;
  const mk=()=>({endpoint:'https://fcm.googleapis.com/fcm/send/test-endpoint',options:{applicationServerKey:null},toJSON(){return {endpoint:this.endpoint,expirationTime:null,keys:{p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg'}}},unsubscribe(){window.__push.unsubs++;sub=null;return Promise.resolve(true)}});
  let sub=m.sub?mk():null;
  const pm={getSubscription:()=>Promise.resolve(sub),subscribe:o=>{window.__push.subs++;window.__push.key=new Uint8Array(o.applicationServerKey).length;sub=mk();return Promise.resolve(sub)}};
  const reg={pushManager:pm,showNotification:()=>Promise.resolve()};
  const sw={ready:Promise.resolve(reg),controller:null,getRegistration:()=>Promise.resolve(reg),register:()=>Promise.resolve(reg),addEventListener(){}};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,get:()=>sw});
}
function mocks(calls,{key=true}={}){return {
  '/api/push/key':()=>key?{key:KEY}:{status:501,json:{error:'Push alerts are not set up on this server.'}},
  '/api/push/sub':(u,req)=>{calls.push({method:req.method(),body:JSON.parse(req.postData()||'{}')});return {ok:true}},
  '/api/traffic':()=>({now:Date.now(),ac:[]}),'/api/config':{},'/api/geo':{},
}}
const EXT=[{match:'api.adsbdb.com',status:404,json:{response:'unknown callsign'}}];
// stub, reload so the stub runs before the app, open Saved and wait for the switch to settle
async function prep(page,m,state){
  await page.context().addInitScript(stub,m);await page.reload();await page.waitForFunction(()=>!!window.__ft,null,{timeout:20000});
  await page.click('#nav [data-v="saved"]');await page.waitForSelector('#pushTog',{state:'attached'});
  if(state)await page.waitForFunction(s=>document.getElementById('pushBox')?.dataset.state===s,state,{timeout:10000});
  await page.evaluate(()=>document.getElementById('pushBox').scrollIntoView({block:'center'}));await page.waitForTimeout(300)}
const ui=page=>page.evaluate(()=>{const t=document.getElementById('pushTog');return {state:document.getElementById('pushBox').dataset.state,checked:t.checked,disabled:t.disabled,note:document.getElementById('pushNote').textContent,perm:window.__push.perm,subs:window.__push.subs,unsubs:window.__push.unsubs,key:window.__push.key,on:localStorage.getItem('ft2.push')}});
const until=async(fn,ms=8000)=>{const t0=Date.now();while(Date.now()-t0<ms){if(await fn())return;await new Promise(r=>setTimeout(r,100))}throw new Error('timed out waiting')};

export const tests=[
{name:'turn on: asks permission only on the tap, subscribes, sends flights, follows changes, turns off',fn:async({openApp,assert})=>{
  const calls=[],a=await openApp({api:mocks(calls),ext:EXT,storage:{'ft2.planned':PLANNED}});
  try{const {page}=a;await prep(page,{},'off');
    let u=await ui(page);assert.equal(u.perm,0,'no prompt before a tap');assert.equal(u.checked,false);assert.equal(u.disabled,false);assert.match(u.note,/even when Flight Timer is closed/);
    await page.click('#pushTog');await page.waitForFunction(()=>document.getElementById('pushBox').dataset.state==='on');
    u=await ui(page);assert.equal(u.perm,1);assert.equal(u.subs,1);assert.equal(u.key,65,'subscribed with the server key');assert.equal(u.checked,true);assert.equal(u.on,'true');
    await until(()=>calls.length>=1);const p=calls[0];assert.equal(p.method,'POST');assert.equal(p.body.sub.endpoint,EP);assert.ok(p.body.sub.keys.p256dh&&p.body.sub.keys.auth);
    const f=p.body.flights[0];assert.equal(p.body.flights.length,1);assert.deepEqual([f.id,f.fn,f.cs,f.label,f.up,f.ld],['abcd1234','UA916','UAL916','Sam',0,0]);assert.deepEqual(f.alts,[]);
    const d=new Date();assert.equal(f.a,new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime());assert.equal(f.b,new Date(d.getFullYear(),d.getMonth(),d.getDate()+1,6).getTime());
    // a new planned flight is sent too (after a short pause)
    const err=await page.evaluate(t=>window.__ft.planAdd('DL 2100',t,''),today());assert.equal(err,'');
    await until(()=>calls.some(c=>c.method==='POST'&&c.body.flights.length===2),10000);
    const g=calls.find(c=>c.body.flights&&c.body.flights.length===2).body.flights.find(x=>x.fn==='DL2100');assert.deepEqual(g.alts,['SKW2100','EDV2100','RPA2100']);
    // turning off unsubscribes and tells the server
    await page.click('#pushTog');await page.waitForFunction(()=>document.getElementById('pushBox').dataset.state==='off');
    await until(()=>calls.some(c=>c.method==='DELETE'));assert.equal(calls.find(c=>c.method==='DELETE').body.endpoint,EP);
    u=await ui(page);assert.equal(u.unsubs,1);assert.equal(u.on,'false');assert.equal(u.perm,1,'no second prompt');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'server without push (501): switch is off and says alerts only work while the page is open',fn:async({openApp,assert})=>{
  const calls=[],a=await openApp({api:mocks(calls,{key:false}),ext:EXT,storage:{'ft2.planned':PLANNED}});
  try{await prep(a.page,{},'noserver');const u=await ui(a.page);
    assert.equal(u.disabled,true);assert.equal(u.checked,false);assert.match(u.note,/aren’t set up.*only work while this page is open/);assert.equal(u.perm,0);assert.deepEqual(calls,[]);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'unsupported browser, blocked notifications, declined prompt',fn:async({openApp,assert})=>{
  for(const [m,state,re] of [[{noPush:true},'none',/can’t get push alerts/],[{perm:'denied'},'denied',/blocked for this site/]]){
    const calls=[],a=await openApp({api:mocks(calls),ext:EXT});
    try{await prep(a.page,m,state);const u=await ui(a.page);assert.equal(u.disabled,true,state);assert.match(u.note,re);assert.equal(u.perm,0);assert.deepEqual(a.errors,[])}finally{await a.close()}}
  const calls=[],a=await openApp({api:mocks(calls),ext:EXT});
  try{await prep(a.page,{answer:'denied'},'off');await a.page.click('#pushTog');await a.page.waitForFunction(()=>document.getElementById('pushBox').dataset.state==='denied');
    const u=await ui(a.page);assert.equal(u.perm,1);assert.equal(u.subs,0);assert.equal(u.checked,false);assert.equal(u.on,null);assert.deepEqual(calls,[]);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'iPhone: explains the Home Screen in Safari, works as a Home Screen app',fn:async({openApp,assert})=>{
  let a=await openApp({viewport:'phone',api:mocks([]),ext:EXT});
  try{await prep(a.page,{},'ios');const u=await ui(a.page);assert.equal(u.disabled,true);assert.match(u.note,/Home Screen/);assert.equal(u.perm,0);assert.deepEqual(a.errors,[])}finally{await a.close()}
  a=await openApp({viewport:'phone',api:mocks([]),ext:EXT});
  try{await prep(a.page,{standalone:true},'off');const u=await ui(a.page);assert.equal(u.disabled,false);assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'alerts a push already showed are not announced again; a lost subscription turns the switch off',fn:async({openApp,assert})=>{
  const calls=[],a=await openApp({api:mocks(calls),ext:EXT,storage:{'ft2.planned':PLANNED,'ft2.push':true}});
  try{const {page}=a;await prep(page,{sub:true},'on');
    await until(()=>calls.some(c=>c.method==='POST'),10000);// synced on start (no previous sync)
    await page.evaluate(async()=>{const c=await caches.open('ft-push');await c.put('/push-seen',new Response(JSON.stringify({abcd1234:{up:1,ld:1,t:Date.now()}})))});
    await page.evaluate(()=>window.__ft.planTick(true));
    const x=await page.evaluate(()=>window.__ft.S.planned[0]);assert.equal(x.up,1);assert.equal(x.ld,1);
    await page.evaluate(()=>caches.delete('ft-push'));
    assert.deepEqual(a.errors,[])}finally{await a.close()}
  const b=await openApp({api:mocks([]),ext:EXT,storage:{'ft2.push':true}});
  try{await prep(b.page,{sub:false},'off');assert.equal((await ui(b.page)).on,'false');assert.deepEqual(b.errors,[])}finally{await b.close()}}},
{name:'screenshots: push alerts switch',timeout:180000,fn:async({shots4,openApp,shot,assert})=>{
  const st={'ft2.planned':PLANNED};let n=0;const dump=async(page,name)=>{const b=await page.screenshot({type:'jpeg',quality:45,scale:'css'});console.log('SHOT '+name+' '+b.toString('base64'))};// TEMP: artifact host unreachable from the dev box
  await shots4('push-off',{api:mocks([]),ext:EXT,storage:st},async page=>{await prep(page,{standalone:true},'off');await dump(page,'push-off-'+(n++))});
  await shots4('push-on',{api:mocks([]),ext:EXT,storage:{...st,'ft2.push':true}},async page=>{await prep(page,{standalone:true,sub:true},'on');await dump(page,'push-on-'+(n++))});
  for(const [name,o,m,state] of [['push-ios-phone-light',{viewport:'phone'},{},'ios'],['push-noserver-desktop-dark',{scheme:'dark',storage:{'ft2.theme':'dark'},key:false},{},'noserver'],['push-denied-phone-dark',{viewport:'phone',scheme:'dark',storage:{'ft2.theme':'dark'}},{standalone:true,perm:'denied'},'denied'],['push-none-desktop-light',{},{noPush:true},'none']]){
    const a=await openApp({...o,api:mocks([],{key:o.key!==false}),ext:EXT,storage:{...st,...(o.storage||{})}});
    try{await prep(a.page,m,state);await shot(a.page,name);await dump(a.page,name);assert.deepEqual(a.errors,[])}finally{await a.close()}}}},
];
