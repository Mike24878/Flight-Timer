// Logbook → Back up downloads a JSON file; Restore merges it into another browser's data (logbook and saved flights
// unioned, settings only fill gaps). Round trip: export from one profile, import into a fresh one, compare storage.
import fs from 'node:fs';import path from 'node:path';import {OUT} from './lib.mjs';import {mocks,ft2} from './flightmock.mjs';
const DAY=864e5,T=Date.UTC(2026,10,20,15,0);
const pad=n=>String(n).padStart(2,'0'),ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const ORD={code:'ORD',city:'Chicago',ll:[-87.9048,41.9786]},SFO={code:'SFO',city:'San Francisco',ll:[-122.375,37.619]},BOS={code:'BOS',city:'Boston',ll:[-71.0052,42.3643]};
const LOG=[
  {id:T,from:'ORD',fromCity:'Chicago',to:'SFO',toCity:'San Francisco',flight:'UA 1234',airline:'United Airlines',start:T,end:T+252*6e4,minutes:252,distanceNm:1608,status:'Landed',pred:{m60:-2.4,m30:1.1,m10:.3},fromLL:ORD.ll,toLL:SFO.ll,task:'Thermo problem set',cards:40},
  {id:T-3*DAY,from:'BOS',fromCity:'Boston',to:'ORD',toCity:'Chicago',flight:'AA 1515',airline:'American Airlines',start:T-3*DAY,end:T-3*DAY+95*6e4,minutes:95,distanceNm:742,status:'Ended early'},
  {id:T-5*DAY,from:'SFO',fromCity:'San Francisco',to:'BOS',toCity:'Boston',flight:'B6 434',airline:'JetBlue',start:T-5*DAY,end:T-5*DAY+301*6e4,minutes:301,distanceNm:2346,status:'Diverted',divCity:'Albany'},
];
const SAVED=[{hex:'a1b2c3',cs:'UAL1234',fn:'UA 1234',route:{o:ORD,d:SFO,airline:'United Airlines',iata:'UA1234'},ts:T},{hex:'a8c0de',cs:'ENY3401',fn:'AA 3401',route:null,ts:T-DAY}];
const later=ymd(new Date(Date.now()+30*DAY));
const PLANNED=[{id:'k3f9a1b2',fn:'UA916',cs:'UAL916',date:later,label:'Sam',at:T}];
const SETTINGS={goal:90,units:2,theme:'dark',chime:true,showLog:true,noiseVol:55,fFam:['b737','a320'],foqos:'https://foqos.app/profile/3f2504e0-4f89-41d3-9a0c-0305e82c3301',foqosOn:false};
const read=page=>page.evaluate(()=>{const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith('ft2.'))try{o[k.slice(4)]=JSON.parse(localStorage.getItem(k))}catch(e){}}return o});
const toastIs=(page,re)=>page.waitForFunction(s=>new RegExp(s).test(document.getElementById('toast').textContent),re.source,{timeout:15000});
export const tests=[{name:'backup: export from one profile and restore into another',timeout:120000,fn:async({openApp,assert})=>{
  fs.mkdirSync(OUT,{recursive:true});const file=path.join(OUT,'backup-roundtrip.json');
  // 1. a profile with a logbook, saved and planned flights and settings: Back up
  const a=await openApp({...mocks([]),storage:ft2({log:LOG,saved:SAVED,planned:PLANNED,...SETTINGS})});
  let bk;
  try{
    await a.page.locator('#nav [data-v="logbook"]').click();
    await a.page.waitForFunction(()=>window.__ft.S.view==='logbook',null,{timeout:10000});await a.page.waitForTimeout(500);
    const diag=await a.page.evaluate(()=>{const el=document.getElementById('logbook'),b=el.querySelector('[data-act="backup"]');return {hidden:el.hidden,len:el.innerHTML.length,btn:!!b,box:b&&JSON.stringify(b.getBoundingClientRect()),text:el.innerText.slice(0,300)}});
    assert.ok(diag.btn,`no Back up button: errors ${JSON.stringify(a.errors)} ${JSON.stringify(diag)}`);
    const btn=a.page.locator('#logbook [data-act="backup"]');await btn.scrollIntoViewIfNeeded();
    const [dl]=await Promise.all([a.page.waitForEvent('download',{timeout:15000}),btn.click()]);
    assert.match(dl.suggestedFilename(),/^flight-timer-backup-\d{4}-\d\d-\d\d\.json$/);
    await dl.saveAs(file);bk=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(bk.app,'flight-timer');assert.equal(bk.v,1);assert.ok(Math.abs(bk.at-Date.now())<120e3);
    assert.deepEqual(bk.data.log,LOG);assert.deepEqual(bk.data.saved,SAVED);assert.deepEqual(bk.data.planned,PLANNED);
    for(const[k,v]of Object.entries(SETTINGS))assert.deepEqual(bk.data[k],v,`setting ${k}`);
    for(const k of ['tab','view','routes2','gridn','tz','focus'])assert.ok(!(k in bk.data),`${k} must stay behind`);
    assert.deepEqual(a.errors,[])}finally{await a.close()}
  // 2. a fresh profile that already has one flight and its own daily goal: Restore
  const own={id:T+DAY,from:'DEN',fromCity:'Denver',to:'PHX',toCity:'Phoenix',flight:'WN 2201',airline:'Southwest',start:T+DAY,end:T+DAY+100*6e4,minutes:100,distanceNm:520,status:'Landed'};
  const b=await openApp({...mocks([]),storage:ft2({log:[own],goal:45})});
  try{
    await b.page.locator('#nav [data-v="logbook"]').click();
    await b.page.setInputFiles('#restore',file);
    await toastIs(b.page,/^Restored 3 flights$/);
    const st=await read(b.page);
    assert.deepEqual(st.log,[own,...LOG],'logbook unioned, newest first');
    assert.deepEqual(st.saved,SAVED);assert.deepEqual(st.planned,PLANNED);
    assert.equal(st.goal,45,'a setting already present is kept');
    for(const[k,v]of Object.entries(SETTINGS))if(k!=='goal'&&k!=='fFam')assert.deepEqual(st[k],v,`setting ${k} restored`);// fFam: known bug, see tests/known-bugs/backup-ffam.test.mjs
    const S=await b.page.evaluate(()=>{const S=window.__ft.S;return {log:S.log.length,saved:S.saved.length,planned:S.planned.length,goal:S.goal,units:S.units,theme:document.documentElement.dataset.theme,fq:S.fq,fqOn:S.fqOn}});
    assert.deepEqual(S,{log:4,saved:2,planned:1,goal:45,units:2,theme:'dark',fq:SETTINGS.foqos,fqOn:false});
    assert.equal(await b.page.locator('#units').innerText(),'KM');
    // the same file again adds nothing
    await b.page.evaluate(()=>{document.getElementById('toast').textContent=''});
    await b.page.setInputFiles('#restore',file);await toastIs(b.page,/^Nothing new in that backup$/);
    assert.equal((await read(b.page)).log.length,4);
    // not a backup, and not JSON
    const junk=path.join(OUT,'not-a-backup.json');fs.writeFileSync(junk,JSON.stringify({app:'other',data:{}}));
    await b.page.setInputFiles('#restore',junk);await toastIs(b.page,/^This file is not a Flight Timer backup\.$/);
    await b.page.evaluate(()=>{document.getElementById('toast').textContent=''});
    fs.writeFileSync(junk,'{"app":"flight-timer",');await b.page.setInputFiles('#restore',junk);await toastIs(b.page,/^This file is not a Flight Timer backup\.$/);
    // a crafted backup: malformed entries are dropped, good ones kept
    const evil={app:'flight-timer',v:1,at:Date.now(),data:{log:[{id:'x',start:1,end:2,minutes:3},{...LOG[0],id:T+9*DAY,start:T+9*DAY,minutes:-5},{...LOG[1],id:T+8*DAY,start:T+8*DAY,status:'<b>hi</b>',from:'x'.repeat(50)}],
      saved:[{hex:'zzzzzz'},{hex:'ABCDEF',cs:'DAL1',route:{o:{code:'ATL',ll:[999,0]},d:SFO}}],goal:5000,theme:'neon',foqos:'https://evil.example/x'}};
    const c=await openApp({...mocks([])});
    try{fs.writeFileSync(junk,JSON.stringify(evil));await c.page.locator('#nav [data-v="logbook"]').click();await c.page.setInputFiles('#restore',junk);await toastIs(c.page,/^Restored 1 flight$/);
      const s=await read(c.page);assert.equal(s.log.length,1);assert.equal(s.log[0].status,'Landed');assert.equal(s.log[0].from,'');
      assert.deepEqual(s.saved.map(x=>[x.hex,x.route]),[['abcdef',null]]);assert.ok(!('goal' in s)&&!('theme' in s)&&!('foqos' in s),'bad settings are not written');
      assert.deepEqual(c.errors,[])}finally{await c.close()}
    assert.deepEqual(b.errors,[])}finally{await b.close()}
}}];
