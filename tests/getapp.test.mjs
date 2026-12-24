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
function loadSW(state){const L={},store={},drawn=[];const caches={open:async n=>({match:async k=>store[n+k]&&store[n+k].clone(),put:async(k,r)=>{store[n+(k.url||k)]=r},add:async()=>{}}),keys:async()=>['old','ft-widget','ft-push'],delete:async n=>{drawn.push('del '+n)},match:async r=>{const k=Object.keys(store).find(k=>k.endsWith(r.url||r));return k&&store[k].clone()}};
  const self={location:{origin:'https://t.test'},registration:{periodicSync:{register:async(t,o)=>drawn.push('sync '+t+' '+o.minInterval),unregister:async t=>drawn.push('unsync '+t)}},clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async u=>drawn.push('open '+u)},addEventListener:(n,f)=>(L[n]=L[n]||[]).push(f),widgets:{getByTag:async t=>({definition:{tag:t},instances:[1]}),updateByTag:async(t,p)=>drawn.push(p)}};
  const box={self,caches,Response,Request:class{constructor(u){this.url=u}},URL,Promise,Date,JSON,fetch:async()=>new Response(rd('widget/win-template.json'))};vm.runInNewContext(rd('sw.js'),box);
  const fire=async(n,e={})=>{const w=[];for(const f of L[n]||[])f({...e,waitUntil:p=>w.push(p)});await Promise.all(w)};return {fire,drawn,data:box.widgetData,self,box}}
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
{name:'iPhone script: past the landing time every lock screen size still names the flight, and events are labelled rightly',fn:async({assert})=>{
  const keys=()=>({'flight-timer.flight':JSON.stringify({fn:'UA 916',o:'IAD',d:'SFO',hex:'',la:37.6189,lo:-122.375,eta:Date.now()-10*MIN,at:Date.now()})}),run=async o=>(await runWidget(o)).out.join('|');
  assert.match(await run({family:'accessoryInline',keys:keys()}),/^SFO due \d/);
  assert.equal(await run({family:'accessoryCircular',keys:keys(),events:[ev('Lab',HOUR)]}),'SFO|Due');
  assert.match(await run({family:'accessoryCircular',events:[ev('Lab',-10*MIN)]}),/^NOW\|@/);
  const day=new Date(Date.now()+30*HOUR).toLocaleDateString([],{weekday:'short'});
  assert.ok((await run({family:'accessoryInline',events:[ev('Lab',30*HOUR)]})).startsWith(day+' '),'tomorrow says which day');
  const t=(await runWidget({family:'small',events:[ev('a'.repeat(79)+'\u{1F600}\u{1F600}',HOUR)]})).out.find(s=>s.startsWith('aaa'));assert.equal(t,'a'.repeat(79)+'\u{1F600}','no half emoji');
  assert.match(await run({family:'small',param:'next'}),/No upcoming events/);
  assert.match(await run({family:'small',param:'next',calFail:true}),/Calendar access is off/)}},
{name:'iPhone script: a plane that turned back, was diverted or flew its next leg never gets a new countdown',fn:async({assert})=>{
  const keys=o=>({'flight-timer.flight':JSON.stringify({fn:'UA 916',o:'IAD',d:'SFO',hex:'a1d18f',la:37.6189,lo:-122.375,ck:450,k:1,eta:Date.now()+90*MIN,at:Date.now()-20*MIN,...o})});
  const go=async(o,lo,alt,trk)=>runWidget({family:'small',keys:keys(o),traffic:{ac:[['a1d18f','UAL916',37.6,lo,alt,450,trk,0,'B738','',1]]}});
  let r=await go({},-112.9,36000,270);assert.ok(r.f.min>400&&!r.f.away);
  const eta=Date.now()+90*MIN;r=await go({eta,min:200},-112.9,36000,90);assert.ok(r.f.away);assert.equal(r.f.eta,eta);assert.match(r.out.join('|'),/Off course/);
  r=await go({eta,min:200},-112.9,-1,90);assert.ok(r.f.away,'down somewhere else');
  r=await go({eta:Date.now()-40*MIN},-118,30000,120);assert.ok(r.f.away&&!r.f.landed,'next leg, never seen near the airport');
  r=await go({eta:Date.now()-40*MIN,min:5},-118,30000,120);assert.ok(r.f.landed,'next leg after it was nearly there');
  r=await go({eta:Date.now()-40*MIN},-118,30000,290);assert.ok(!r.f.away&&r.f.eta>Date.now(),'late but still coming')}},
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
    await page.locator('#appBtn').click();await page.locator('#gaInstall').click();await page.waitForFunction(()=>window.asked===1&&/Installing/.test(document.querySelector('#gaStatus').textContent));
    assert.match(await page.locator('#getapp').innerText(),/Installed\. Open Flight Timer/);assert.doesNotMatch(await page.locator('#getapp').innerText(),/address bar/,'no install steps right after installing');
    assert.ok(await page.evaluate(()=>document.querySelector('#getapp').contains(document.activeElement)),'focus stays in the dialog');assert.deepEqual(a.errors,[])}finally{await a.close()}}},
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
{name:'Windows widget: other browsers, refused background sync and a stalled network never break the worker',fn:async({assert})=>{
  let s=loadSW();delete s.self.widgets;delete s.self.registration.periodicSync;
  await s.fire('activate');await s.fire('message',{data:{type:'widget-state',state:null}});await s.fire('message',{data:null});await s.fire('periodicsync',{tag:'flight-timer'});await s.fire('widgetresume');await s.fire('widgetinstall');await s.fire('widgetuninstall',{widget:{instances:[1]}});assert.deepEqual(s.drawn,['del old']);
  s=loadSW();s.self.registration.periodicSync.register=async()=>{throw new Error('NotAllowedError')};await s.fire('widgetinstall');assert.ok(s.drawn.some(x=>x.data),'drawn without the permission');
  // once the template is cached, activate (which page loads wait for) needs no network
  s.box.fetch=()=>new Promise(()=>{});s.drawn.length=0;await s.fire('activate');assert.ok(s.drawn.some(x=>x.data));
  s=loadSW();s.box.fetch=async()=>new Response('Not found',{status:404});await s.fire('widgetresume');assert.deepEqual(s.drawn,[],'an error page is not sent as the card');
  assert.match(rd('sw.js'),/PRECACHE = \[[^\]]*widget\/win-template\.json/)}},
{name:'Windows widget: names the day of a far event, says a flight diverted, and trims the small size',fn:async({assert})=>{
  const s=loadSW(),now=new Date(2026,5,10,12).getTime(),at=t=>s.data({n:{t:'Exam',s:t,e:t+HOUR,l:''}},now).nextSub,day=t=>new Date(t).toLocaleDateString([],{weekday:'short'});
  assert.ok(!at(now+HOUR).includes(day(now+HOUR)));assert.ok(at(now+3*24*HOUR).includes(day(now+3*24*HOUR)),at(now+3*24*HOUR));assert.match(at(now+30*24*HOUR),/Jul|10/);
  assert.equal(s.data({f:{fn:'A',o:'B',d:'C',city:'Reno',eta:now,ld:now,dv:'Fresno',task:'Essay'}},now).sub,'Diverted to Fresno');
  const t=JSON.parse(rd('widget/win-template.json')),small=x=>String(x.$when||'').includes("$host.widgetSize != 'small'");
  assert.deepEqual(t.actions.map(small),[false,true]);assert.deepEqual(t.body.map(small),[false,false,false,true,true])}},
{name:'view: the Edge app sends the flight as the window closes, clears it after, and loads the board only for a calendar',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp({});try{const {page}=a;await page.addInitScript(()=>{window.sent=[];Object.defineProperty(navigator,'standalone',{value:true});Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (Windows NT 10.0) Chrome/143 Safari/537.36 Edg/143'});Object.defineProperty(ServiceWorkerContainer.prototype,'controller',{get:()=>({postMessage:m=>window.sent.push(m)})})});
    await page.reload();await page.waitForFunction(()=>!!window.__ft);
    const r=await page.evaluate(()=>{const S=window.__ft.S,now=Date.now();window.sent.length=0;S.focus={hex:'a1d18f',fn:'UA 916',start:now,logged:true,task:'Essay',route:{o:{code:'IAD'},d:{code:'SFO',city:'San Francisco'}},eta:now+36e5};dispatchEvent(new Event('pagehide'));S.focus=null;dispatchEvent(new Event('pagehide'));return window.sent.map(m=>m.state.f&&m.state.f.fn)});
    assert.deepEqual(r,['UA 916',null],'sent without waiting');assert.equal(await page.evaluate(()=>!!window.BOARD),false,'no calendar, so no board.js');
    await page.evaluate(()=>{const d=Date.now()+2*864e5;localStorage.setItem('ft2.plan',JSON.stringify({v:1,tasks:[{id:'t',title:'Essay',due:d}],courses:[]}));dispatchEvent(new Event('pagehide'))});
    await page.waitForFunction(()=>window.sent.some(m=>m.state.n&&m.state.n.t==='Due: Essay'));assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'view: the Find a flight shortcut waits for live traffic on a cold start',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp({});try{const {page}=a;await page.addInitScript(()=>addEventListener('DOMContentLoaded',()=>{const b=document.querySelector('#surprise');if(b)new MutationObserver(()=>{if(b.disabled)window.searched=1}).observe(b,{attributes:true})}));
    await page.goto(new URL('/?go=find',page.url()).href);await page.waitForFunction(()=>!!window.__ft&&!location.search);await page.waitForTimeout(1500);
    assert.ok(!await page.evaluate(()=>window.searched),'not before there are planes');
    await page.evaluate(()=>window.__ft.ingest([['a1d18f','UAL916',38,-112,36000,450,270,0,'B738','N1',0,'A3','','','']],Date.now()));await page.waitForFunction(()=>window.searched===1,null,{timeout:5000});assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'Windows widget: titles, tasks and places cannot become links, and ordinary brackets are left alone',fn:async({assert})=>{
  const s=loadSW(),now=Date.now(),bad='[free](https://bad.example) <https://bad.example> <a@bad.example>',st={f:{fn:'A1',o:'B',d:'C',eta:now+HOUR,ld:0,task:bad},n:{t:bad,s:now+HOUR,e:now+2*HOUR,l:bad}};
  await s.fire('widgetinstall');s.drawn.length=0;await s.fire('message',{data:{type:'widget-state',state:st}});const d=JSON.parse(s.drawn[0].data);
  for(const k of ['sub','next','nextSub']){assert.doesNotMatch(d[k],/\]\(|<https:|<a@/,k);assert.ok(d[k].replace(/\u200b/g,'').includes(bad),k+' reads the same')}
  assert.equal((await (await s.box.widgetState()).f.task),bad,'the stored state is untouched');
  assert.equal(s.data({n:{t:'Lab [Room 4] (B) x<3',s:now+HOUR,e:now+2*HOUR,l:''}},now).next,'Next: Lab [Room 4] (B) x<3')}},
];
