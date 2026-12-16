// Idea 1: top-of-descent recall round. A mocked real plane cruises at FL350, then descends; the app offers the due
// flashcards as a quiet card in the focus view (never over the timer), reviews them with the SM-2 engine, and logs the score.
import {MIN,deck,until,tap,text,freeze,realTraffic,poll,sleep} from './ideas-common.mjs';
import {fakeClockErrors} from './lib.mjs';

// open the app on a restored session with the mocked plane, freeze the clock and fly until `stop` (minutes after T)
async function fly(openApp,{storage={},level=6,stop=12}={}){
  const T=Math.floor(Date.now()/1000)*1000,cur={T,t:T,hits:0},tr=realTraffic(cur,{level});
  const a=await openApp({api:tr.api,ext:tr.ext,storage:{'ft2.focus':tr.focus(),...storage},waitFor:'#map'});
  await until(a.page,()=>window.__ft.S.view==='focus'&&!!window.CABIN,null,15000,'restored session');
  cur.t=await freeze(a.page,T);
  await until(a.page,()=>window.__ft.S.view==='focus'&&!!window.CABIN,null,15000,'restored session after reload');
  let shown=null;
  while((cur.t-T)/MIN<stop){await poll(a.page,cur);
    if(!shown&&(await text(a.page,'#xCab')).includes('Top of descent'))shown=(cur.t-T)/MIN}
  return {...a,cur,T,shown};
}
const DUE=T=>({'ft2.decks':[deck('a',6,T-3600e3),deck('b',2,T-7200e3)],'ft2.study':{cur:'a'}});

export const tests=[
{name:'descent review: offered once at the top of descent, reviewed, scored and logged',timeout:150000,fn:async({openApp,assert})=>{
  const T0=Date.now();const a=await fly(openApp,{storage:DUE(T0),stop:11});const {page}=a;
  try{
    // fires on the sustained descent (FL350 for 6 min, then 2000 ft/min), not on the ETA fallback
    assert.ok(a.shown>=7.5&&a.shown<=9.5,'offered at '+a.shown);
    const q=await page.evaluate(()=>window.__ft.S.focus.cab.dq);assert.equal(q.why,'desc');assert.equal(q.n,5);
    // a quiet card in the focus view; the review panel stays closed until asked
    const card=await text(page,'#xCab');assert.match(card,/Top of descent\s*5 cards due/);
    assert.equal(await page.evaluate(()=>{const e=document.getElementById('cabDq');return !!e&&!e.hidden}),false,'panel must not open by itself');
    // Later collapses it to a chip; it does not fire again on later fixes
    await tap(page,'#xCab [data-cab="dqLater"]');await until(page,()=>/Descent review · 5 cards/.test(document.getElementById('xCab').textContent),null,3000,'chip');
    for(let i=0;i<4;i++)await poll(page,a.cur);
    assert.equal(await page.evaluate(()=>window.__ft.S.focus.cab.dq.at),q.at,'fires once');
    // review: first card Again, the rest Good (one by keyboard)
    await tap(page,'#xCab [data-cab="dqGo"]');await until(page,()=>{const e=document.getElementById('cabDq');return e&&!e.hidden&&/Card 1 of 5/.test(e.textContent)},null,5000,'panel');
    assert.match(await text(page,'#cabDq'),/(Term|Meaning) a\d/);
    await tap(page,'#cabDq [data-cab="dqShow"]');await tap(page,'#cabDq [data-g="1"]');
    await until(page,()=>/Card 2 of 5/.test(document.getElementById('cabDq').textContent),null,3000,'card 2');
    await page.keyboard.press('Space');await until(page,()=>!!document.querySelector('#cabDq [data-g="3"]'),null,3000,'answer by key');await page.keyboard.press('3');
    for(let i=3;i<=5;i++){await until(page,n=>new RegExp(`Card ${n} of 5`).test(document.getElementById('cabDq').textContent),i,3000,'card '+i);
      await tap(page,'#cabDq [data-cab="dqShow"]');await tap(page,'#cabDq [data-g="3"]')}
    await until(page,()=>/4\/5/.test(document.getElementById('cabDq').textContent),null,3000,'score');
    const st=await page.evaluate(()=>({log:JSON.parse(localStorage.getItem('ft2.studylog')||'[]'),decks:JSON.parse(localStorage.getItem('ft2.decks')),now:Date.now()}));
    assert.equal(st.log.length,5);assert.deepEqual(st.log.map(e=>e[2]),[0,1,1,1,1]);assert.ok(st.log.every(e=>e[1]==='a'),'current deck only by default');
    assert.equal(st.decks[0].srs.filter(s=>s&&s.due<=st.now).length,1,'graded Good cards are no longer due; the Again card is');
    await page.clock.fastForward(3000);await until(page,()=>document.getElementById('cabDq').hidden,null,3000,'panel closes');
    await poll(page,a.cur);assert.equal(await text(page,'#xCab'),'','nothing left to offer');
    // the score goes into the logbook
    await page.evaluate(()=>window.__ft.endFocus());
    const e=await page.evaluate(()=>window.__ft.S.log[0]);assert.deepEqual(e.dq,[4,5]);
    await page.evaluate(()=>window.__ft.show('logbook'));await until(page,()=>/Descent review: 4\/5/.test(document.getElementById('logbook').textContent),null,3000,'logbook row');
    assert.deepEqual(fakeClockErrors(a.errors),[]);
  }finally{await a.close()}}},

{name:'descent review: nothing shows when no cards are due',timeout:120000,fn:async({openApp,assert})=>{
  const T0=Date.now();const a=await fly(openApp,{storage:{'ft2.decks':[deck('a',6,T0+86400e3*3)],'ft2.study':{cur:'a'}},stop:10.5});const {page}=a;
  try{
    assert.equal(a.shown,null);
    const q=await page.evaluate(()=>window.__ft.S.focus.cab&&window.__ft.S.focus.cab.dq);assert.ok(q&&q.why==='desc','round fired');assert.equal(q.n,0);
    assert.equal(await page.evaluate(()=>document.getElementById('xCab').hidden),true);
    assert.equal(await page.evaluate(()=>!document.getElementById('cabDq')||document.getElementById('cabDq').hidden),true);
    await page.evaluate(()=>window.__ft.endFocus());assert.equal(await page.evaluate(()=>'dq' in window.__ft.S.log[0]),false,'no score without a review');
    assert.deepEqual(fakeClockErrors(a.errors),[]);
  }finally{await a.close()}}},

{name:'descent review: off in settings never offers; the settings card turns it back on',timeout:120000,fn:async({openApp,assert})=>{
  const T0=Date.now();const a=await fly(openApp,{storage:{...DUE(T0),'ft2.descentQuiz':false},stop:10.5});const {page}=a;
  try{
    assert.equal(a.shown,null);assert.equal(await page.evaluate(()=>!!(window.__ft.S.focus.cab&&window.__ft.S.focus.cab.dq)),false);
    await page.evaluate(()=>{window.__ft.endFocus();window.__ft.show('logbook')});
    await until(page,()=>!!document.querySelector('#cabSet [data-cset="descentQuiz"]'),null,5000,'settings card');
    assert.equal(await page.evaluate(()=>document.querySelector('#cabSet [data-cset="descentQuiz"]').checked),false);
    assert.equal(await page.evaluate(()=>!!document.querySelector('#cabSet [data-cset="descentQuizN"]')),false,'sub-options hidden while off');
    await tap(page,'#cabSet [data-cset="descentQuiz"]');
    await until(page,()=>localStorage.getItem('ft2.descentQuiz')==='true'&&!!document.querySelector('#cabSet [data-cset="descentQuizN"][data-v="10"]'),null,3000,'turned on');
    await tap(page,'#cabSet [data-cset="descentQuizN"][data-v="10"]');await tap(page,'#cabSet [data-cset="descentQuizDeck"][data-v="all"]');
    await until(page,()=>localStorage.getItem('ft2.descentQuizN')==='10'&&localStorage.getItem('ft2.descentQuizDeck')==='"all"',null,3000,'saved');
    assert.ok(await page.evaluate(()=>window.__ft.KEEP.includes('descentQuiz')&&window.__ft.SETTING_OK.descentQuizN(10)&&!window.__ft.SETTING_OK.descentQuizN(7)));
    assert.deepEqual(fakeClockErrors(a.errors),[]);
  }finally{await a.close()}}},

{name:'descent review: trigger logic on edge-case tracks, ETA fallback, deck choice and mixing',fn:async({openApp,assert})=>{
  const a=await openApp({storage:{'ft2.decks':[deck('a',6,Date.now()-3600e3),deck('b',3,Date.now()-60e3)],'ft2.study':{cur:'a'}}});const {page}=a;
  try{
    await page.evaluate(()=>window.__ft.loadCabin());await until(page,()=>!!(window.STUDY&&window.STUDY.pick),null,20000,'study.js (loads at idle when there are decks)');
    const r=await page.evaluate(()=>{const C=window.CABIN,M=6e4,T0=1e12;
      // fly a scripted track: alt(m), rate(m), dist(m); eta(m) in minutes left; one fix every 8 s for 90 min
      const run=(alt,rate,dist,left,age=20)=>{const st={},start=T0-age*M;for(let s=0;s<90*60;s+=8){const m=s/60,t=T0+s*1e3;const w=C._dqStep(st,{t,alt:alt(m),rate:rate(m),sim:false},{start,eta:t+left(m)*M,dist:dist(m)});if(w)return [Math.round(m*10)/10,w]}return null};
      const o={};
      o.descent=run(m=>m<6?35000:35000-2000*(m-6),m=>m<6?0:-2000,m=>300-7.5*m,m=>60-m);
      o.stepClimb=run(m=>m<20?33000:Math.min(37000,33000+1000*(m-20)),m=>m<20?0:m<24?1000:0,m=>900-7.5*m,()=>120);
      o.stepDownFar=run(m=>m<16?35000:m<17?33000:33000,m=>m>=16&&m<17?-2000:0,m=>600-7.5*m,()=>200);
      o.holdLow=run(()=>15000,()=>0,()=>180,m=>80-m);
      o.levelNear=run(()=>35000,()=>0,m=>200-7.5*m,m=>40-m);
      o.youngSession=run(m=>m<6?35000:35000-2000*(m-6),m=>m<6?0:-2000,m=>300-7.5*m,m=>60-m,0);
      o.noAlt=run(()=>null,()=>0,m=>400-7.5*m,m=>45-m);
      o.T=C.T;
      o.cur=window.STUDY.pick(5,{deck:'cur'}).map(x=>x.deck).join('');o.all=window.STUDY.pick(5,{deck:'all'}).map(x=>x.deck).join('');
      o.mix=window.STUDY.pick(5,{deck:'all',mix:true}).map(x=>x.deck).join('');o.chosen=window.STUDY.pick(5,{deck:['b']}).map(x=>x.deck).join('');
      return o});
    assert.ok(r.descent&&r.descent[1]==='desc'&&r.descent[0]>=7.5&&r.descent[0]<=8.5,'descent '+JSON.stringify(r.descent));
    assert.equal(r.stepClimb,null,'a step climb is not a descent');
    assert.equal(r.stepDownFar,null,'a step-down far from the destination is not the descent');
    assert.deepEqual(r.holdLow&&r.holdLow[1],'eta','level flight below 10,000 ft falls back to the ETA');
    assert.ok(r.levelNear&&r.levelNear[1]==='eta'&&Math.abs(r.levelNear[0]-(40-r.T.DQ_FALLBACK_ETA))<.2,'ETA fallback '+JSON.stringify(r.levelNear));
    assert.ok(r.youngSession&&r.youngSession[0]>=r.T.DQ_MIN_AGE,'never in the first 15 minutes '+JSON.stringify(r.youngSession));
    assert.ok(r.noAlt&&r.noAlt[1]==='eta','no altitude data falls back to the ETA');
    assert.equal(r.cur,'aaaaa');assert.equal(r.all,'aaaaa','one deck at a time without mixing, the fuller deck first');assert.equal(r.mix,'ababa');assert.equal(r.chosen,'bbb');
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'descent review: screenshots of the offer and the review panel',timeout:120000,fn:async({shots4,assert})=>{
  const T=Date.now();
  const setup=async page=>{await until(page,()=>window.__ft.S.view==='focus'&&!!window.CABIN,null,15000,'restored session');
    await page.evaluate(()=>{const f=window.__ft.S.focus;f.cab={d:{fired:1},b:{},dq:{at:Date.now(),why:'desc',n:5,g:1,ok:1}};window.__ft.renderFocus()});
    await until(page,()=>/Top of descent/.test(document.getElementById('xCab').textContent),null,5000,'offer')};
  const tr=realTraffic({T,t:T,hits:0});
  await shots4('ideas-descent-offer',{api:tr.api,ext:tr.ext,storage:{'ft2.focus':tr.focus(),...DUE(T)}},setup);
  await shots4('ideas-descent-review',{api:tr.api,ext:tr.ext,storage:{'ft2.focus':tr.focus(),...DUE(T)}},async page=>{await setup(page);
    await tap(page,'#xCab [data-cab="dqGo"]');await until(page,()=>!!document.querySelector('#cabDq [data-cab="dqShow"]'),null,5000,'panel');
    await tap(page,'#cabDq [data-cab="dqShow"]');await sleep(500)});
  assert.ok(true);
}}
];
