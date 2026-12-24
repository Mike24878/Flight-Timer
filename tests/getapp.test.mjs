// App and widgets: manifest, install screen, the iPhone (Scriptable) script and the Windows 11 widget in the service worker.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import vm from 'node:vm';
const SITE=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','site'),rd=f=>fs.readFileSync(path.join(SITE,f),'utf8');
const MIN=6e4,HOUR=36e5,SCRIPT=rd('widget/flight-timer.scriptable.js');
const G=(()=>{const w={};new Function('window',rd('getapp.js'))(w);return w.GETAPP})();
const png=f=>{const b=fs.readFileSync(path.join(SITE,f));return b.readUInt32BE(16)+'x'+b.readUInt32BE(20)};
// a small stand-in for Scriptable: records what the widget draws
async function runWidget({q={},family=null,param=null,events=[],traffic=null,keys={},calFail=false}={}){
  const out=[],calls=[],shown=[];let widget=null;
  const el=o=>new Proxy(o,{get:(t,k)=>k in t?t[k]:typeof k==='string'&&/^(apply|center|left|right|layout|set|use)/.test(k)?(...a)=>{t.style=k}:undefined});
  class Box{addText(s){if(typeof s!=='string')throw new Error('addText needs a string');out.push(s);return el({})}addDate(d){if(!(d instanceof Date)||isNaN(d))throw new Error('bad date');out.push('@'+d.getTime());return el({})}addSpacer(){}addStack(){return new Box()}layoutVertically(){}setPadding(){}async presentMedium(){shown.push('medium')}}
  const Font=new Proxy({},{get:(_,k)=>{if(!/^(bold|semibold|medium|regular)(Monospaced|Rounded)?SystemFont$/.test(k))throw new Error('no font '+String(k));return n=>({k,n})}});
  const env={Color:class{constructor(h){this.h=h}},Font,ListWidget:Box,args:{queryParameters:q,widgetParameter:param},config:{runsInWidget:!!family,widgetFamily:family},
    Script:{setWidget(w){widget=w},complete(){calls.push('complete')}},Alert:class{addAction(){}async presentAlert(){shown.push('alert')}},
    Keychain:{contains:k=>k in keys,get:k=>keys[k],set:(k,v)=>{keys[k]=v},remove:k=>{delete keys[k]}},
    CalendarEvent:{between:async(a,b)=>{if(calFail)throw new Error('denied');return events.filter(e=>e.endDate>a&&e.startDate<b)}},
    Request:class{constructor(u){calls.push(u)}async loadJSON(){if(!traffic)throw new Error('offline');return traffic}}};
  const F=Object.getPrototypeOf(async function(){}).constructor;await new F(...Object.keys(env),SCRIPT)(...Object.values(env));
  return {out,calls,shown,widget,keys,get f(){return keys['flight-timer.flight']?JSON.parse(keys['flight-timer.flight']):null}}}
const FL=(o={})=>({fn:'UA 916',o:'IAD',d:'SFO',city:'San Francisco',hex:'a1d18f',la:37.6189,lo:-122.375,eta:Date.now()+90*MIN,base:80,ck:450,...o});
const link=o=>Object.fromEntries(new URL(G.sendUrl(FL(o)).replace('scriptable:///','https://x/')).searchParams);
const ev=(t,s,len=HOUR,o={})=>({title:t,startDate:new Date(Date.now()+s),endDate:new Date(Date.now()+s+len),isAllDay:false,location:'Room 204',...o});
function loadSW(state){const L={},store={},drawn=[];const caches={open:async n=>({match:async k=>store[n+k]&&store[n+k].clone(),put:async(k,r)=>{store[n+(k.url||k)]=r},add:async()=>{}}),keys:async()=>['old','ft-widget','ft-push'],delete:async n=>{drawn.push('del '+n)},match:async()=>undefined};
  const self={location:{origin:'https://t.test'},registration:{periodicSync:{register:async(t,o)=>drawn.push('sync '+t+' '+o.minInterval),unregister:async t=>drawn.push('unsync '+t)}},clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async u=>drawn.push('open '+u)},addEventListener:(n,f)=>(L[n]=L[n]||[]).push(f),widgets:{getByTag:async t=>({definition:{tag:t},instances:[1]}),updateByTag:async(t,p)=>drawn.push(p)}};
  const box={self,caches,Response,Request:class{constructor(u){this.url=u}},URL,Promise,Date,JSON,fetch:async()=>new Response(rd('widget/win-template.json'))};vm.runInNewContext(rd('sw.js'),box);
  const fire=async(n,e={})=>{const w=[];for(const f of L[n]||[])f({...e,waitUntil:p=>w.push(p)});await Promise.all(w)};return {fire,drawn,data:box.widgetData}}
export const tests=[
{name:'manifest: installable, shortcuts, screenshots and the Windows widget point at real files of the stated size',fn:async({assert})=>{
  const m=JSON.parse(rd('manifest.webmanifest'));assert.equal(m.display,'standalone');
  for(const i of [...m.icons,...m.screenshots,...m.widgets[0].screenshots,...m.shortcuts.flatMap(s=>s.icons)]){assert.ok(fs.existsSync(path.join(SITE,i.src)),i.src);if(i.type!=='image/svg+xml')assert.equal(png(i.src),i.sizes,i.src)}
  const w=m.widgets[0];for(const k of ['name','description','tag','ms_ac_template','screenshots'])assert.ok(w[k],k);
  const t=JSON.parse(rd(w.ms_ac_template));assert.equal(t.type,'AdaptiveCard');assert.deepEqual(m.shortcuts.map(s=>s.url),['/?go=find','/?go=board','/?go=log'])}},
{name:'send link: carries the flight, is encoded, and refuses incomplete flights',fn:async({assert})=>{
  const u=G.sendUrl(FL({city:'São Paulo & co'}));assert.ok(u.startsWith('scriptable:///run/Flight%20Timer?fn=UA%20916&'));assert.equal(link({city:'São Paulo & co'}).city,'São Paulo & co');
  assert.equal(G.sendUrl(null),null);assert.equal(G.sendUrl(FL({eta:NaN})),null);assert.equal(link({hex:'sim'}).hex,undefined);
  const P=G._.platform;assert.equal(P('Mozilla/5.0 (iPhone; CPU',5),'ios');assert.equal(P('Macintosh',5),'ios');assert.equal(P('Macintosh',0),'other');assert.equal(P('Windows NT 10.0 Chrome Edg/143',0),'edge');assert.equal(P('Linux; Android 16',5),'android')}},
{name:'iPhone script: a link saves the flight; every widget size draws its countdown',fn:async({assert})=>{
  const a=await runWidget({q:link()});assert.deepEqual(a.shown,['medium']);assert.equal(a.f.d,'SFO');assert.ok(Math.abs(a.f.k-90/80)<.02);
  for(const family of ['small','medium','large','extraLarge','accessoryRectangular','accessoryCircular','accessoryInline']){
    const r=await runWidget({family,keys:{...a.keys},events:[ev('Chemistry',2*HOUR)]});assert.ok(r.widget,family);assert.ok(r.widget.refreshAfterDate>new Date(),family);assert.match(r.out.join('|'),/SFO/,family);
    if(family!=='accessoryInline')assert.ok(r.out.includes('@'+a.f.eta),family+' has the ticking date');if(!/Circular|Inline/.test(family))assert.match(r.out.join('|'),/Chemistry/,family)}
  assert.deepEqual((await runWidget({q:{fn:'X',d:'<b>',la:'9',lo:'9',eta:'1'}})).shown,['alert','medium']);
  assert.equal((await runWidget({q:{clear:'1'},keys:{...a.keys}})).f,null)}},
{name:'iPhone script: rechecks the plane, sees the landing, keeps the old time offline, and drops old flights',fn:async({assert})=>{
  const old=o=>{const f={fn:'UA 916',o:'IAD',d:'SFO',city:'San Francisco',hex:'a1d18f',la:37.6189,lo:-122.375,ck:450,k:1,eta:Date.now()+90*MIN,at:Date.now()-20*MIN,...o};return {'flight-timer.flight':JSON.stringify(f)}};
  const ac=(la,lo,alt,gs=450,seen=1)=>({ac:[['a1d18f','UAL916',la,lo,alt,gs,270,0,'B738','',seen]]});
  let r=await runWidget({family:'small',keys:old(),traffic:ac(37.6,-112.9,36000)});// about 450 nm out at 450 kt: 60 min + 10
  assert.ok(Math.abs((r.f.eta-Date.now())/MIN-70)<2,String((r.f.eta-Date.now())/MIN));assert.match(r.calls[0],/\/api\/traffic\?hex=a1d18f$/);
  r=await runWidget({family:'small',keys:old({eta:Date.now()+3*MIN}),traffic:ac(37.62,-122.38,-1,12)});assert.ok(r.f.landed);assert.match(r.out.join('|'),/Landed/);
  r=await runWidget({family:'small',keys:old(),traffic:ac(39,-77,-1,0)});assert.ok(!r.f.landed,'on the ground elsewhere is not a landing');
  const k=old({at:Date.now()-50*MIN});r=await runWidget({family:'small',keys:{...k}});assert.equal(r.f.eta,JSON.parse(k['flight-timer.flight']).eta);assert.match(r.out.join('|'),/as of/);
  r=await runWidget({family:'small',keys:old({eta:Date.now()-4*HOUR}),events:[]});assert.match(r.out.join('|'),/FLIGHT TIMER.*Send to widget/)}},
{name:'iPhone script: calendar choice, modes, and denied calendar access',fn:async({assert})=>{
  const E=[ev('All day',-HOUR,24*HOUR,{isAllDay:true}),ev('Lecture',-30*MIN),ev('Lab',60*MIN)];
  let r=await runWidget({family:'small',param:'next',events:E,keys:{'flight-timer.flight':'{"bad'}});assert.match(r.out.join('|'),/Now, ends in.*Lecture/);
  r=await runWidget({family:'small',param:'next',events:[E[1],ev('Lab',10*MIN)]});assert.match(r.out.join('|'),/Next, starts in.*Lab/);
  r=await runWidget({family:'accessoryRectangular',calFail:true});assert.deepEqual(r.out,['No flight or event'])}},
{name:'Windows widget: the service worker stores the state, draws the card, and survives an update',fn:async({assert})=>{
  const s=loadSW(),now=Date.now();
  await s.fire('widgetinstall');assert.equal(JSON.parse(s.drawn.find(x=>x.data).data).big,'No flight');assert.ok(s.drawn.includes('sync flight-timer 900000'));
  s.drawn.length=0;await s.fire('message',{data:{type:'widget-state',state:{f:{fn:'UA 916',o:'IAD',d:'SFO',city:'San Francisco',eta:now+HOUR,ld:0,task:'Essay'},n:{t:'Lecture',s:now+HOUR,e:now+2*HOUR,l:'Room 2'}}}});
  const d=JSON.parse(s.drawn[0].data);assert.match(d.big,/^Lands \d/);assert.match(d.kick,/UA 916.*IAD.*SFO/);assert.equal(d.sub,'Essay');assert.equal(d.next,'Next: Lecture');assert.match(d.nextSub,/Room 2/);
  const vars=[...rd('widget/win-template.json').matchAll(/"text": "\$\{(\w+)\}"/g)].map(m=>m[1]);for(const v of vars)assert.ok(v in d,v);
  s.drawn.length=0;await s.fire('activate');assert.deepEqual(s.drawn.filter(x=>typeof x==='string'),['del old'],'the widget and push caches are kept');assert.match(JSON.parse(s.drawn.find(x=>x.data).data).big,/^Lands/);
  s.drawn.length=0;await s.fire('widgetclick',{action:'board'});assert.deepEqual(s.drawn,['open /?go=board']);
  assert.match(s.data({f:{fn:'A',o:'B',d:'C',eta:now-MIN,ld:now-MIN}},now).big,/^Landed/);assert.equal(s.data({f:{fn:'A',eta:now-4*HOUR,ld:0}},now).big,'No flight')}},
{name:'view: phone screen shows the widget steps, copies the script and closes; desktop offers the install prompt',timeout:120000,fn:async({openApp,assert})=>{
  let a=await openApp({viewport:'phone'});
  try{const {page}=a;await a.ctx.grantPermissions(['clipboard-read','clipboard-write']);await page.locator('#appBtn').click();await page.waitForSelector('#getapp[open]');
    const t=await page.locator('#getapp').innerText();assert.match(t,/Add to Home Screen/);assert.match(t,/Scriptable/);assert.doesNotMatch(t,/Windows 11 widget/);assert.equal(await page.locator('#gaSend').count(),0);
    await page.waitForTimeout(500);await page.locator('#gaCopy').click();await page.waitForFunction(()=>/Copied/.test(document.querySelector('#gaStatus').textContent));
    const c=await page.evaluate(()=>navigator.clipboard.readText());assert.ok(c.includes("const BASE = 'http://127.0.0.1"));assert.ok(c.endsWith('Script.complete()\n'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('#gaDone').click();await page.waitForSelector('#getapp:not([open])',{state:'attached'});assert.deepEqual(a.errors,[])}finally{await a.close()}
  a=await openApp({});
  try{const {page}=a;await page.evaluate(()=>{const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=()=>{window.asked=1};e.userChoice=Promise.resolve({outcome:'accepted'});dispatchEvent(e)});
    await page.locator('#appBtn').click();await page.locator('#gaInstall').click();await page.waitForFunction(()=>window.asked===1&&/Installing/.test(document.querySelector('#gaStatus').textContent));assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: during a session the installed iPhone app can still send the flight to the widget',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp({viewport:'phone'});try{const {page}=a;await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));await page.reload();await page.waitForFunction(()=>!!window.__ft);
    await page.evaluate(()=>{const F=window.__ft,S=F.S,now=Date.now();F.ingest([['a1d18f','UAL916',38,-112,36000,450,270,0,'B738','N1',0,'A3','','','']],now);S.sel='a1d18f';S.route={o:{code:'IAD',ll:[-77.45,38.94],city:'Washington'},d:{code:'SFO',ll:[-122.375,37.6189],city:'San Francisco'}};S.eta=now+80*60000;S.landedAt=null});
    assert.ok(await page.locator('#appBtn').isVisible());await page.evaluate(()=>document.querySelector('#appBtn').click());await page.waitForSelector('#getapp[open]');
    const u=await page.locator('#gaSend').getAttribute('href'),q=new URL(u.replace('scriptable:///','https://x/')).searchParams;
    assert.equal(q.get('d'),'SFO');assert.equal(q.get('hex'),'a1d18f');assert.ok(Math.abs(Number(q.get('la'))-37.6189)<.001&&Math.abs(Number(q.get('lo'))+122.375)<.001,'latitude and longitude are not swapped');assert.ok(q.get('base')>50&&q.get('base')<100,q.get('base'));
    assert.match(await page.locator('#getapp').innerText(),/You are using the app now/)}finally{await a.close()}}},
{name:'view: /?go= shortcuts open the right screen and leave a clean address',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp({});try{const {page}=a;for(const [go,sel] of [['board','dialog.rb[open]'],['app','#getapp[open]'],['log','#logbook:not([hidden])'],['find',null]]){
    await page.goto(new URL('/?go='+go,page.url()).href);await page.waitForFunction(()=>!!window.__ft&&!location.search);if(sel)await page.waitForSelector(sel)}assert.deepEqual(a.errors,[])}finally{await a.close()}}},
];
