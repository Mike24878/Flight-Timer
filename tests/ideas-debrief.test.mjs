// Idea 3: boarding plan (an if-then line, printed on the boarding pass) and the landing debrief (one line on what was
// learned and a 1-5 focus rating, saved to the logbook). The "times the app was hidden" count is off by default.
import {MIN,until,tap,text,freeze,boardSim,sleep,saveCanvas} from './ideas-common.mjs';

const hide=page=>page.evaluate(()=>{const set=v=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>v});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>v?'hidden':'visible'})};
  set(true);document.dispatchEvent(new Event('visibilitychange'));set(false);document.dispatchEvent(new Event('visibilitychange'))});
const typeIn=(page,sel,v)=>page.evaluate(([s,v])=>{const e=document.querySelector(s);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},[sel,v]);
const debShown=page=>page.evaluate(()=>{const e=document.getElementById('xDeb');return !!e&&!e.hidden&&e.offsetParent!==null});
async function land(page,deb=true){for(let i=0;i<40&&!(await page.evaluate(()=>!!window.__ft.S.landedAt));i++){await page.clock.fastForward(5*MIN);await sleep(20)}
  await page.clock.fastForward(2000);const n=await page.evaluate(()=>window.__ft.S.focus.start);
  await until(page,([n,deb])=>window.__ft.S.log.length>0&&window.__ft.S.log[0].id===n&&(!deb||!!document.querySelector('#xDeb:not([hidden])')),[n,deb],8000,'landed card'+(deb?' with debrief':''));await sleep(300)}

export const tests=[
{name:'boarding plan: picked at boarding, kept on the session, printed on the boarding pass',timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp();const {page}=a;
  try{
    await boardSim(page,90,{before:async p=>{
      await until(p,()=>{const e=document.getElementById('fCab');return e&&!e.hidden&&!!document.getElementById('fIntent')},null,5000,'plan line');
      assert.equal(await p.evaluate(()=>document.getElementById('fIntent').value),'');
      await tap(p,'#fCab [data-int="0"]');
      assert.equal(await p.evaluate(()=>document.getElementById('fIntent').value),'write the thought on the scratch pad');
      assert.equal(await p.evaluate(()=>document.querySelector('#fCab [data-int="0"]').getAttribute('aria-pressed')),'true');
      await p.evaluate(()=>{const c=document.querySelector('#fCab [data-pf="wat"]');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}))});
      assert.equal(await p.evaluate(()=>localStorage.getItem('ft2.preflight')),'["wat"]');
      assert.match(await text(p,'#fCab summary'),/1 of 4/)}});
    assert.equal(await page.evaluate(()=>window.__ft.S.focus.intent),'write the thought on the scratch pad');
    assert.equal(await page.evaluate(()=>localStorage.getItem('ft2.intentLast')),'"write the thought on the scratch pad"');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('ft2.focus')).intent),'write the thought on the scratch pad');
    await until(page,()=>/I will write the thought on the scratch pad/.test(document.getElementById('focus').textContent),null,5000,'plan on the ticket');
    // the pass: ending the session logs the plan; Share passes it to pass.js, which draws it
    await page.evaluate(()=>{window.__ft.S.focus.start-=3*6e4;window.__ft.endFocus()});
    const e=await page.evaluate(()=>window.__ft.S.log[0]);assert.equal(e.intent,'write the thought on the scratch pad');
    await page.evaluate(()=>window.__ft.show('logbook'));await until(page,()=>!!window.PASS&&!!document.querySelector('#logbook [data-share="0"]'),null,8000,'logbook');
    await page.evaluate(()=>{window.__passIn=null;window.PASS.share=async d=>{window.__passIn=d;return 'cancelled'}});
    await tap(page,'#logbook [data-share="0"]');await until(page,()=>!!window.__passIn,null,3000,'share called');
    assert.equal(await page.evaluate(()=>window.__passIn.plan),'write the thought on the scratch pad');
    await saveCanvas(page,async()=>{const d={...window.__passIn};const c=await window.PASS.render(d);return c.toDataURL('image/png')},'ideas-debrief-pass');
    // next boarding starts from the last plan; with the setting off there is no plan line and nothing on the session
    await page.evaluate(()=>{localStorage.setItem('ft2.intent','false');window.CABIN.reload()});
    await boardSim(page,90,{before:async p=>assert.equal(await p.evaluate(()=>document.getElementById('fCab').hidden),true)});
    assert.equal(await page.evaluate(()=>'intent' in window.__ft.S.focus),false);
    assert.equal(await page.evaluate(()=>/if I reach for my phone/.test(document.getElementById('focus').textContent)),false);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'landing debrief: one line and a focus rating saved to the logbook; hidden count when on',timeout:150000,fn:async({openApp,assert})=>{
  const T=Math.floor(Date.now()/1000)*1000;const a=await openApp({storage:{'ft2.cabinCount':true}});const {page}=a;
  try{
    await freeze(page,T);await boardSim(page,75);
    assert.equal(await page.evaluate(()=>window.__ft.S.focus.hid),0);
    await hide(page);assert.equal(await page.evaluate(()=>window.__ft.S.focus.hid),0,'not counted in the first 15 s (Foqos opens another app)');
    await page.clock.fastForward(20000);for(let i=0;i<3;i++)await hide(page);
    assert.equal(await page.evaluate(()=>window.__ft.S.focus.hid),3);
    await land(page);
    assert.match(await text(page,'#xDeb'),/What did you learn\?/);assert.match(await text(page,'#xDeb'),/Times the app was hidden: 3/);
    assert.equal(await page.evaluate(()=>window.__ft.S.log[0].hidden),3);
    await hide(page);assert.equal(await page.evaluate(()=>window.__ft.S.log[0].hidden),3,'not counted after landing');
    await typeIn(page,'#debL','  Eigenvalues   of a 2x2 matrix  ');
    await tap(page,'#xDeb [data-deb="4"]');
    const e=await page.evaluate(()=>window.__ft.S.log[0]);assert.equal(e.learned,'Eigenvalues of a 2x2 matrix');assert.equal(e.focus,4);
    assert.match(await text(page,'#xDeb'),/Saved to your logbook/);
    assert.equal(await page.evaluate(()=>document.querySelector('#xDeb [data-deb="4"]').getAttribute('aria-pressed')),'true');
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('ft2.log'))[0]);assert.equal(stored.focus,4);assert.equal(stored.learned,'Eigenvalues of a 2x2 matrix');
    // backup round trip keeps the new fields; bad values are dropped
    const r=await page.evaluate(()=>{const f=window.__ft,b=f.backupData(),e=b.data.log?b.data.log[0]:null,base=f.S.log[0];
      return {inBackup:!!e&&e.learned===base.learned&&e.focus===4&&e.hidden===3,
        long:'learned' in (f.cleanLog({...base,learned:'x'.repeat(281)})||{}),f0:'focus' in (f.cleanLog({...base,focus:0})||{}),f6:'focus' in (f.cleanLog({...base,focus:6})||{}),
        f25:'focus' in (f.cleanLog({...base,focus:2.5})||{}),ok:(f.cleanLog({...base,focus:5,learned:'ok',dq:[3,5],brk:[1,2]})||{}),bad:(f.cleanLog({...base,dq:[6,5],brk:[0,0],hidden:-1})||{})}});
    assert.ok(r.inBackup,'backup holds the debrief');assert.equal(r.long,false);assert.equal(r.f0,false);assert.equal(r.f6,false);assert.equal(r.f25,false);
    assert.equal(r.ok.focus,5);assert.deepEqual(r.ok.dq,[3,5]);assert.deepEqual(r.ok.brk,[1,2]);assert.ok(!('dq' in r.bad)&&!('brk' in r.bad)&&!('hidden' in r.bad));
    // the logbook shows it
    await page.evaluate(()=>{window.__ft.endFocus();window.__ft.show('logbook')});
    await until(page,()=>/Focus 4\/5/.test(document.getElementById('logbook').textContent)&&/Eigenvalues of a 2x2 matrix/.test(document.getElementById('logbook').textContent),null,3000,'logbook row');
    // restore a backup into a fresh logbook: the fields survive the merge
    const m=await page.evaluate(()=>{const f=window.__ft,b=f.backupData();localStorage.setItem('ft2.log','[]');f.S.log=[];f.mergeBackup(b);const x=JSON.parse(localStorage.getItem('ft2.log'))[0];return x&&[x.focus,x.learned,x.hidden]});
    assert.deepEqual(m,[4,'Eigenvalues of a 2x2 matrix',3]);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'landing debrief: hidden count off by default; no debrief for a session ended early; debrief can be turned off',timeout:150000,fn:async({openApp,assert})=>{
  const T=Math.floor(Date.now()/1000)*1000;const a=await openApp();const {page}=a;
  try{
    await freeze(page,T);await boardSim(page,75);
    assert.equal(await page.evaluate(()=>'hid' in window.__ft.S.focus),false);
    await page.clock.fastForward(20000);await hide(page);await hide(page);
    await land(page);
    assert.match(await text(page,'#xDeb'),/What did you learn\?/);assert.doesNotMatch(await text(page,'#xDeb'),/hidden/);
    assert.equal(await page.evaluate(()=>'hidden' in window.__ft.S.log[0]),false);
    await page.evaluate(()=>window.__ft.endFocus());
    // ended early: no debrief prompt
    await boardSim(page,75);await page.clock.fastForward(10*MIN);await sleep(30);
    await page.evaluate(()=>window.__ft.endFocus());
    assert.equal(await page.evaluate(()=>window.__ft.S.log[0].status),'Ended early');
    assert.equal(await debShown(page),false);
    // debrief off: the landed card has no debrief
    await page.evaluate(()=>{localStorage.setItem('ft2.debrief','false');window.CABIN.reload()});
    await boardSim(page,75);await land(page,false);
    assert.equal(await page.evaluate(()=>!document.getElementById('xDone').hidden),true,'landed card shows');assert.equal(await debShown(page),false);
    assert.ok(await page.evaluate(()=>window.__ft.S.log.length>=3&&!!window.__ft.S.landedAt));
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'boarding plan and debrief: screenshots',timeout:150000,fn:async({shots4,assert})=>{
  await shots4('ideas-debrief-board',{storage:{'ft2.intentLast':'do one more flashcard'}},async page=>{
    await page.evaluate(([o,d])=>{const f=window.__ft;f.startSim(f.simModel(o,d,Date.now(),120*6e4,'NB'),{o:{code:'ORD',city:'Chicago',ll:o},d:{code:'JFK',city:'New York',ll:d},airline:'American Airlines',iata:'AA100',icao:''},'sim','')},[[-87.9048,41.9786],[-73.7789,40.6398]]);
    await until(page,()=>{const e=document.getElementById('fCab');return e&&!e.hidden&&!!document.getElementById('fIntent')},null,10000,'plan line');
    await page.evaluate(()=>{const d=document.querySelector('#fCab details');if(d)d.open=true;const s=document.getElementById('fCab');s.scrollIntoView({block:'center'})});await sleep(500)});
  await shots4('ideas-debrief-landed',{storage:{'ft2.cabinCount':true}},async page=>{
    await freeze(page,Math.floor(Date.now()/1000)*1000);await boardSim(page,40);await page.clock.fastForward(20000);await hide(page);await hide(page);
    await land(page);await typeIn(page,'#debL','Eigenvalues of a 2x2 matrix');await tap(page,'#xDeb [data-deb="4"]');
    await page.evaluate(()=>document.getElementById('xDeb').scrollIntoView({block:'center'}));await sleep(300)});
  assert.ok(true);
}}
];
