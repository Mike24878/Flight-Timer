// Pure Node tests for cloudflare/push.ts: RFC 8291 encryption (Appendix A test vector), VAPID (RFC 8292), the
// /api/push/* handlers, the cron's flight check (a port of planCheck in site/app.js) and the cron itself.
// No browser needed: `node tests/push-worker.test.mjs` runs them alone; tests/run-all.mjs runs them with the rest.
import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
import * as P from '../cloudflare/push.ts';
const {b64e,b64d}=P;const MIN=60e3,HR=60*MIN,DAY=24*HR;

// ---------- helpers ----------
async function decrypt(body,uaKeys,auth){// RFC 8291 receiver side, to check round trips
  const salt=body.slice(0,16),rs=new DataView(body.buffer,body.byteOffset).getUint32(16),idlen=body[20],asPub=body.slice(21,21+idlen),ct=body.slice(21+idlen);
  const uaPub=new Uint8Array(await crypto.subtle.exportKey('raw',uaKeys.publicKey));
  const as=await crypto.subtle.importKey('raw',asPub,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const ecdh=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:as},uaKeys.privateKey,256));
  const h=async(k,d)=>new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',k,{name:'HMAC',hash:'SHA-256'},false,['sign']),d));const te=new TextEncoder();
  const ikm=await h(await h(auth,ecdh),P.cat(te.encode('WebPush: info\0'),uaPub,asPub,[1])),prk=await h(salt,ikm);
  const cek=(await h(prk,P.cat(te.encode('Content-Encoding: aes128gcm\0'),[1]))).slice(0,16),nonce=(await h(prk,P.cat(te.encode('Content-Encoding: nonce\0'),[1]))).slice(0,12);
  const pt=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce},await crypto.subtle.importKey('raw',cek,{name:'AES-GCM'},false,['decrypt']),ct));
  assert.equal(pt[pt.length-1],2,'last-record delimiter');assert.equal(rs,4096);return pt.slice(0,-1)}
async function uaKeys(){const k=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);const pub=new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey));return {k,p256dh:b64e(pub),auth:b64e(crypto.getRandomValues(new Uint8Array(16)))}}
async function vapidKeys(){const k=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);const pub=new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey)),jwk=await crypto.subtle.exportKey('jwk',k.privateKey);return {pub:b64e(pub),priv:jwk.d,verify:k.publicKey}}
class FakeKV{constructor(){this.m=new Map();this.writes=0}
  async get(k){const v=this.m.get(k);return v?JSON.parse(v.value):null}
  async put(k,value,o={}){this.writes++;this.m.set(k,{value,metadata:o.metadata,exp:o.expiration||(o.expirationTtl?Date.now()/1000+o.expirationTtl:0)})}
  async delete(k){this.m.delete(k)}
  async list({prefix=''}={}){return {keys:[...this.m].filter(([k])=>k.startsWith(prefix)).map(([name,v])=>({name,metadata:v.metadata})),list_complete:true}}}
const EWR={code:'EWR',city:'Newark',ll:[-74.17,40.69]},DEN={code:'DEN',city:'Denver',ll:[-104.67,39.86]};
const ROUTE={o:EWR,d:DEN,icao:'UAL916'};
// packed /api/traffic rows: [hex, cs, lat, lon, alt, gs, track, rate, type, reg, seenPos]
const air=(lon=-90,lat=40.5,o={})=>['a1b2c3',o.cs||'UAL916',lat,lon,o.alt??36000,o.gs??450,o.trk??270,0,'B738','N1',1];
const gnd=(lon=-74.17,lat=40.69)=>['a1b2c3','UAL916',lat,lon,-1,0,90,0,'B738','N1',1];
// io whose answers come from a script: each lookup takes the next item (null = feed failure)
function io(script,{route=ROUTE}={}){const calls=[];return {calls,lookup:async cs=>{calls.push(cs);const x=typeof script==='function'?script(cs):script.shift();return x===undefined||x===null?null:{now:Date.now(),ac:x}},route:async cs=>{calls.push('route:'+cs);return route}}}
const flight=(o={})=>({id:'f1abc',fn:'UA916',cs:'UAL916',alts:[],label:'',a:Date.now()-2*HR,b:Date.now()+20*HR,...o});

// ---------- tests ----------
export const tests=[
{name:'RFC 8291 Appendix A test vector',fn:async()=>{
  const V={plain:'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',asPub:'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',asPriv:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
    uaPub:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',uaPriv:'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',salt:'DGv6ra1nlYgDCS1FRnbzlw',auth:'BTBZMqHH6r4Tts7J_aSIgg',
    out:'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'};
  assert.equal(new TextDecoder().decode(b64d(V.plain)),'When I grow up, I want to be a watermelon');
  const jwk=(d,pub)=>{const p=b64d(pub);return {kty:'EC',crv:'P-256',d,x:b64e(p.slice(1,33)),y:b64e(p.slice(33)),ext:true}};
  const asKeys={privateKey:await crypto.subtle.importKey('jwk',jwk(V.asPriv,V.asPub),{name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),publicKey:await crypto.subtle.importKey('raw',b64d(V.asPub),{name:'ECDH',namedCurve:'P-256'},true,[])};
  const out=await P.encrypt(b64d(V.plain),b64d(V.uaPub),b64d(V.auth),{asKeys,salt:b64d(V.salt)});
  assert.equal(b64e(out),V.out);
  // and the receiver's side reads it back
  const ua={privateKey:await crypto.subtle.importKey('jwk',jwk(V.uaPriv,V.uaPub),{name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),publicKey:await crypto.subtle.importKey('raw',b64d(V.uaPub),{name:'ECDH',namedCurve:'P-256'},true,[])};
  assert.equal(new TextDecoder().decode(await decrypt(out,ua,b64d(V.auth))),'When I grow up, I want to be a watermelon')}},
{name:'encrypt round trip with fresh keys; oversize payload refused',fn:async()=>{
  const u=await uaKeys(),msg=new TextEncoder().encode(JSON.stringify({v:1,id:'abcd',ev:'up',fn:'UA 916'}));
  const a=await P.encrypt(msg,b64d(u.p256dh),b64d(u.auth)),b=await P.encrypt(msg,b64d(u.p256dh),b64d(u.auth));
  assert.notEqual(b64e(a),b64e(b),'fresh salt and key each time');
  assert.deepEqual([...await decrypt(a,u.k,b64d(u.auth))],[...msg]);
  await assert.rejects(()=>P.encrypt(new Uint8Array(4080),b64d(u.p256dh),b64d(u.auth)),/too large/)}},
{name:'VAPID header is a valid ES256 JWT for the push service origin',fn:async()=>{
  const v=await vapidKeys(),now=Date.UTC(2026,11,13,12);
  const h=await P.vapidHeader('https://fcm.googleapis.com/fcm/send/xyz',v.pub,v.priv,'mailto:owner@example.com',now);
  const m=/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h);assert.ok(m,h);assert.equal(m[4],v.pub);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(b64d(m[1]))),{typ:'JWT',alg:'ES256'});
  const c=JSON.parse(new TextDecoder().decode(b64d(m[2])));assert.equal(c.aud,'https://fcm.googleapis.com');assert.equal(c.sub,'mailto:owner@example.com');assert.equal(c.exp,now/1000+12*3600);
  const sig=b64d(m[3]);assert.equal(sig.length,64);
  assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},v.verify,sig,new TextEncoder().encode(m[1]+'.'+m[2])))}},
{name:'sendPush posts an encrypted body with the right headers',fn:async()=>{
  const v=await vapidKeys(),u=await uaKeys();let got;
  const env={PUSH:new FakeKV(),VAPID_PUBLIC_KEY:v.pub,VAPID_PRIVATE_KEY:v.priv,VAPID_SUBJECT:'mailto:a@example.com'};
  const code=await P.sendPush(env,{endpoint:'https://web.push.apple.com/QGuQ',keys:{p256dh:u.p256dh,auth:u.auth}},{hello:1},{fetch:async(url,init)=>{got={url,init};return new Response(null,{status:201})}});
  assert.equal(code,201);assert.equal(got.url,'https://web.push.apple.com/QGuQ');
  const H=got.init.headers;assert.equal(H['content-encoding'],'aes128gcm');assert.match(H.authorization,/^vapid t=/);assert.equal(H.ttl,'3600');assert.equal(H.urgency,'high');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(await decrypt(got.init.body,u.k,b64d(u.auth)))),{hello:1})}},
{name:'subscriptions only for real push services; flights cleaned',fn:async()=>{
  const u=await uaKeys(),k={p256dh:u.p256dh,auth:u.auth};
  for(const ep of ['https://fcm.googleapis.com/fcm/send/a','https://updates.push.services.mozilla.com/wpush/v2/a','https://web.push.apple.com/a','https://wns2-par02p.notify.windows.com/w/?token=a'])assert.ok(P.cleanSub({endpoint:ep,keys:k}),ep);
  for(const ep of ['http://fcm.googleapis.com/a','https://evil.example.com/a','https://fcm.googleapis.com.evil.com/a','https://fcm.googleapis.com:8443/a','https://127.0.0.1/a'])assert.equal(P.cleanSub({endpoint:ep,keys:k}),null,ep);
  assert.equal(P.cleanSub({endpoint:'https://fcm.googleapis.com/a',keys:{p256dh:u.p256dh,auth:'AAAA'}}),null);
  const now=Date.now(),f=P.cleanFlight({id:'abc123',fn:'ua916',cs:'UAL916',alts:['SKW916','bad!'],label:'  Sam  ',a:now,b:now+30*HR,up:1},now);
  assert.deepEqual(f,{id:'abc123',fn:'UA916',cs:'UAL916',alts:['SKW916'],label:'Sam',a:now,b:now+30*HR,up:1});
  assert.equal(P.cleanFlight({id:'abc123',fn:'UA916',a:now,b:now+60*HR},now),null,'window too long');
  assert.equal(P.cleanFlight({id:'x',fn:'UA916',a:now,b:now+30*HR},now),null,'bad id');
  assert.deepEqual(P.windows([{a:1000e3,b:2000e3},{a:1500e3,b:2500e3},{a:5000e3,b:6000e3}],0),[[1000,2500],[5000,6000]])}},
{name:'/api/push/* answers 501 without KV or keys, and stores and forgets subscriptions',fn:async()=>{
  const r0=await P.handlePush(new Request('https://x/api/push/key'),{});assert.equal(r0.status,501);
  const r1=await P.handlePush(new Request('https://x/api/push/key'),{VAPID_PUBLIC_KEY:'a',VAPID_PRIVATE_KEY:'b'});assert.equal(r1.status,501,'no KV binding');
  const v=await vapidKeys(),u=await uaKeys(),kv=new FakeKV(),env={PUSH:kv,VAPID_PUBLIC_KEY:v.pub,VAPID_PRIVATE_KEY:v.priv},now=Date.now();
  const k=await P.handlePush(new Request('https://x/api/push/key'),env);assert.equal(k.status,200);assert.equal((await k.json()).key,v.pub);
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/abc',keys:{p256dh:u.p256dh,auth:u.auth}};
  const post=b=>P.handlePush(new Request('https://x/api/push/sub',{method:'POST',headers:{origin:'https://x'},body:JSON.stringify(b)}),env,now);
  assert.equal((await post({sub:{...sub,endpoint:'https://evil.example/a'},flights:[]})).status,400);
  const r=await post({sub,flights:[flight({a:now-HR,b:now+29*HR}),{id:'nope'}]});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,flights:1});
  const key='s:'+await P.subKey(sub.endpoint),rec=kv.m.get(key);assert.ok(rec);assert.equal(JSON.parse(rec.value).flights[0].fn,'UA916');
  assert.deepEqual(rec.metadata.w,[[Math.floor((now-HR)/1000),Math.ceil((now+29*HR)/1000)]]);assert.ok(rec.exp>=(now+7*DAY)/1000-1);
  const raw=(h,b)=>P.handlePush(new Request('https://x/api/push/sub',{method:'POST',headers:h,body:JSON.stringify(b)}),env,now);
  assert.equal((await raw({},{sub,flights:[flight({a:now-HR,b:now+29*HR})]})).status,403,'no Origin');
  assert.equal((await raw({origin:'https://evil.example'},{sub,flights:[flight({a:now-HR,b:now+29*HR})]})).status,403,'foreign Origin');
  assert.equal((await raw({origin:'https://x','content-length':'99999'},{sub,flights:[]})).status,413,'content-length checked first');
  const sub2={...sub,endpoint:'https://fcm.googleapis.com/fcm/send/zero'};
  assert.equal((await post({sub:sub2,flights:[{id:'nope'}]})).status,400,'zero valid flights, new record');
  assert.equal(kv.m.has('s:'+await P.subKey(sub2.endpoint)),false);
  const d=await P.handlePush(new Request('https://x/api/push/sub',{method:'DELETE',body:JSON.stringify({endpoint:sub.endpoint})}),env);assert.equal(d.status,200);assert.equal(kv.m.size,0);
  assert.equal((await P.handlePush(new Request('https://x/api/push/sub',{method:'GET'}),env)).status,405)}},
{name:'flight check: waiting, takeoff alert once, landing on a ground report once',fn:async()=>{
  const x=flight(),st={},now=Date.now();
  let e=await P.checkFlight(x,st,now,io([[gnd()]]));assert.deepEqual(e,[]);assert.equal(st.s,'wait');
  e=await P.checkFlight(x,st,now+3*MIN,io([[air()]]));assert.equal(e.length,1);assert.equal(e[0].ev,'up','was waiting: "just took off"');assert.equal(st.s,'air');assert.ok(st.eta>now,'ETA from the route');assert.equal(e[0].route.d.code,'DEN');
  e=await P.checkFlight(x,st,now+6*MIN,io([[air(-91)]]));assert.deepEqual(e,[],'no second takeoff alert');
  e=await P.checkFlight(x,st,now+9*MIN,io([[gnd(-104.67,39.86)]]));assert.equal(e.length,1);assert.equal(e[0].ev,'ld');assert.equal(st.s,'landed');assert.equal(st.ld,1);
  e=await P.checkFlight(x,st,now+12*MIN,io([[gnd(-104.67,39.86)]]));assert.deepEqual(e,[],'no second landing alert');
  const m=P.message(x,{ev:'ld',route:ROUTE,eta:null});assert.deepEqual(m,{v:1,id:'f1abc',ev:'ld',fn:'UA 916',label:'',eta:null,o:'Newark',d:'Denver'})}},
{name:'flight check: a feed gap or an empty answer keeps the state; long silence near the ETA lands',fn:async()=>{
  const x=flight(),st={},now=Date.now();
  let e=await P.checkFlight(x,st,now,io([[air(-100,40)]]));assert.equal(e[0].ev,'air','first seen in the air: "is in the air"');const eta=st.eta;assert.ok(eta-now<60*MIN&&eta-now>15*MIN,'about 30 min to DEN: '+(eta-now)/MIN);
  e=await P.checkFlight(x,st,now+3*MIN,io([null]));assert.deepEqual(e,[]);assert.equal(st.s,'air');assert.equal(st.seenAt,now,'feed gap: nothing changes');
  e=await P.checkFlight(x,st,now+10*MIN,io([[]]));assert.deepEqual(e,[]);assert.equal(st.s,'air','one empty answer is not a landing');
  // silent for over 20 min but the ETA is still far: keep waiting
  const far=flight({id:'f2abc'}),s2={};await P.checkFlight(far,s2,now,io([[air(-80,40.6)]]));assert.ok(s2.eta>now+2*HR);
  e=await P.checkFlight(far,s2,now+25*MIN,io([[]]));assert.deepEqual(e,[]);assert.equal(s2.s,'air');
  // near the ETA and unseen for more than 20 min: landed
  e=await P.checkFlight(x,st,now+19*MIN,io([[]]));assert.deepEqual(e,[],'not yet 20 min unseen');
  e=await P.checkFlight(x,st,now+21*MIN,io([[]]));assert.equal(e.length,1);assert.equal(e[0].ev,'ld');assert.equal(st.s,'landed')}},
{name:'flight check: the page\'s own alert is not repeated; callsign found by flight number and regional partner',fn:async()=>{
  const now=Date.now(),st={};
  let e=await P.checkFlight(flight({up:1}),st,now,io([[air()]]));assert.deepEqual(e,[],'the page already announced the takeoff');
  e=await P.checkFlight(flight({up:1}),st,now+3*MIN,io([[gnd()]]));assert.equal(e[0].ev,'ld','landing still announced');
  // no callsign yet: the route lookup by flight number gives it
  const s2={},i2=io([[air()]]);e=await P.checkFlight(flight({cs:''}),s2,now,i2);assert.equal(s2.cs,'UAL916');assert.equal(i2.calls[0],'route:UA916');assert.equal(e[0].ev,'air');
  // no callsign known anywhere: waits without asking the live feed
  const s3={},i3=io([],{route:null});e=await P.checkFlight(flight({cs:''}),s3,now,i3);assert.equal(s3.s,'wait');assert.deepEqual(i3.calls,['route:UA916']);
  // UA 5432 flies as SKW5432: mainline callsign empty, the partner's has the plane
  const s4={},i4=io(cs=>cs==='SKW5432'?[air(-90,40.5,{cs:'SKW5432'})]:[]);
  e=await P.checkFlight(flight({fn:'UA5432',cs:'UAL5432',alts:['SKW5432','RPA5432']}),s4,now,i4);assert.equal(s4.cs,'SKW5432');assert.equal(e.length,1);assert.deepEqual(i4.calls.slice(0,2),['UAL5432','SKW5432'])}},
{name:'cron: checks flights in their window, sends, prunes past flights and gone subscriptions',fn:async()=>{
  const v=await vapidKeys(),u=await uaKeys(),kv=new FakeKV(),env={PUSH:kv,VAPID_PUBLIC_KEY:v.pub,VAPID_PRIVATE_KEY:v.priv},now=Date.now();
  const sub=ep=>({endpoint:ep,keys:{p256dh:u.p256dh,auth:u.auth}});
  const post=(s,fl)=>P.handlePush(new Request('https://x/api/push/sub',{method:'POST',headers:{origin:'https://x'},body:JSON.stringify({sub:s,flights:fl})}),env,now-HR);
  await post(sub('https://fcm.googleapis.com/fcm/send/A'),[flight({id:'today1'}),flight({id:'later1',a:now+3*DAY,b:now+4*DAY+6*HR}),flight({id:'past01',a:now-3.2*DAY,b:now-2.1*DAY})]);
  await post(sub('https://fcm.googleapis.com/fcm/send/B'),[flight({id:'today2'})]);
  await post(sub('https://fcm.googleapis.com/fcm/send/C'),[flight({id:'later2',a:now+DAY,b:now+2*DAY+6*HR})]);
  const sent=[],I=io(()=>[air()]);
  const r=await P.runCron(env,I,now,async(e,s,m)=>{sent.push([s.endpoint,m]);return s.endpoint.endsWith('/B')?410:201});
  assert.deepEqual(r,{checked:2,sent:1,gone:1,pruned:1},JSON.stringify(r));
  assert.deepEqual(sent.map(x=>[x[0].slice(-1),x[1].id,x[1].ev]).sort(),[['A','today1','air'],['B','today2','air']]);
  const kA=await P.subKey('https://fcm.googleapis.com/fcm/send/A'),kB=await P.subKey('https://fcm.googleapis.com/fcm/send/B');
  assert.equal(kv.m.has('s:'+kB),false,'410: subscription deleted');
  assert.deepEqual(JSON.parse(kv.m.get('s:'+kA).value).flights.map(f=>f.id),['today1','later1'],'past flight pruned');
  assert.equal(JSON.parse(kv.m.get('t:'+kA).value).today1.nUp,1);
  // next run: same plane, nothing new to say, and no write when the state did not change
  sent.length=0;await P.runCron(env,I,now+3*MIN,async(e,s,m)=>{sent.push(m);return 201});assert.deepEqual(sent,[]);
  const w=kv.writes;await P.runCron(env,io(()=>null),now+6*MIN,async()=>201);assert.equal(kv.writes,w,'feed gap: no KV write');
  // a KV write failure before sending means nothing is sent (no repeated alerts)
  const kv2=new FakeKV(),env2={...env,PUSH:kv2};kv2.put=async()=>{throw new Error('quota')};
  kv2.m.set('s:zz',{value:JSON.stringify({sub:sub('https://fcm.googleapis.com/fcm/send/Z'),flights:[flight({id:'zzz11'})],at:now}),exp:0,metadata:{w:[[0,9e9]]}});
  const sent2=[];await P.runCron(env2,io(()=>[air()]),now,async(e,s,m)=>{sent2.push(m);return 201});assert.deepEqual(sent2,[],'state not saved -> not sent');
  // the subrequest budget stops the run
  const b=P.budget(40);assert.equal(b.take(4),true);assert.equal(b.left(),36);assert.equal(b.take(40),false);assert.equal(b.left(),0);
  // not configured: nothing happens
  assert.deepEqual(await P.runCron({},I,now),{checked:0,sent:0,gone:0,pruned:0})}},
];

// run alone: node tests/push-worker.test.mjs
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){let pass=0,fail=0;
  for(const t of tests){try{await t.fn({assert});pass++;console.log('PASS '+t.name)}catch(e){fail++;console.log('FAIL '+t.name+'\n  '+String(e&&e.stack||e).split('\n').slice(0,6).join('\n  '))}}
  console.log(`\n${pass} passed, ${fail} failed`);if(fail)process.exit(1)}
