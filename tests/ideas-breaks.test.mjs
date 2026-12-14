// Idea 2: seatbelt-sign breaks. Simulated flights (the app's own flight-phase model) are flown on a fake clock; breaks
// are offered as a quiet card in the focus view, timed to the phases or a timer, and are off by default.
import {MIN,until,tap,text,freeze,boardSim,mins,sleep} from './ideas-common.mjs';

const offer=page=>text(page,'#xCab').then(t=>/Seatbelt sign off/.test(t)?t:'');
const overlay=page=>page.evaluate(()=>{const e=document.getElementById('cabBrk');return e&&!e.hidden?e.textContent.replace(/\s+/g,' ').trim():''});
const b=page=>page.evaluate(()=>{const f=window.__ft.S.focus;return f?JSON.parse(JSON.stringify((f.cab&&f.cab.b)||{})):null});
// step the page clock a minute at a time until test(page) is truthy or `limit` minutes of session have passed
async function stepUntil(page,test,limit,step=MIN){for(;;){const v=await test(page);if(v)return v;if(await mins(page)>=limit)return null;await page.clock.fastForward(step);await sleep(15)}}
async function start(openApp,storage,flight){const T=Math.floor(Date.now()/1000)*1000;const a=await openApp({storage});await freeze(a.page,T);await boardSim(a.page,flight);return a}

export const tests=[
{name:'breaks: off by default, nothing offered on a long flight',timeout:120000,fn:async({openApp,assert})=>{
  const a=await start(openApp,{},150);const {page}=a;
  try{
    const seen=await stepUntil(page,offer,140,2*MIN);
    assert.equal(seen,null,'no break offer when off');
    assert.equal(await overlay(page),'');assert.ok(!(await b(page)).n);
    // the settings card shows Off, and switching it on is saved
    await page.evaluate(()=>{window.__ft.endFocus();window.__ft.show('logbook')});
    await until(page,()=>!!document.querySelector('#cabSet [data-cset="breaks"][data-v="off"]'),null,5000,'settings card');
    assert.equal(await page.evaluate(()=>document.querySelector('#cabSet [data-cset="breaks"][data-v="off"]').getAttribute('aria-pressed')),'true');
    await tap(page,'#cabSet [data-cset="breaks"][data-v="phase"]');
    await until(page,()=>localStorage.getItem('ft2.breaks')==='"phase"'&&!!document.querySelector('#cabSet [data-cset="breakLen"][data-v="5"]'),null,3000,'phase saved');
    await tap(page,'#cabSet [data-cset="breakLen"][data-v="5"]');await until(page,()=>localStorage.getItem('ft2.breakLen')==='5',null,3000,'length saved');
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'breaks: flight phases, about 10 min after top of climb, then every 50 min of cruise, none near landing',timeout:150000,fn:async({openApp,assert})=>{
  // 3 h simulated narrowbody: taxi 14.4 min, climb 22 min, so top of climb at 36.4 min; descent starts at 142 min
  const a=await start(openApp,{'ft2.breaks':'phase'},180);const {page}=a;
  try{
    const o1=await stepUntil(page,offer,60);const m1=await mins(page);
    assert.ok(o1,'first offer');assert.ok(m1>=46&&m1<=48.5,'first offer at '+m1);
    assert.match(o1,/Stretch for 5 min\?/,'auto length: about 1 min per 10 min studied');
    assert.equal(await overlay(page),'','an offer never covers the timer');
    await tap(page,'#xCab [data-cab="bkGo"]');
    await until(page,()=>{const e=document.getElementById('cabBrk');return e&&!e.hidden},null,3000,'break screen');
    assert.match(await overlay(page),/5:00/);assert.match(await overlay(page),/Back to study/);assert.match(await overlay(page),/lands in/);
    await page.clock.fastForward(MIN);await sleep(30);assert.match(await overlay(page),/4:00/);
    await page.clock.fastForward(4*MIN);await sleep(30);assert.match(await overlay(page),/Break over/);
    await tap(page,'#cabBrk [data-cab="bkEnd"]');await until(page,()=>document.getElementById('cabBrk').hidden,null,3000,'break closed');
    const b1=await b(page);assert.equal(b1.t,1);
    const o2=await stepUntil(page,offer,130);const m2=await mins(page),end1=(b1.end-(await page.evaluate(()=>window.__ft.S.focus.start)))/MIN;
    assert.ok(o2,'second offer');assert.ok(m2>=end1+49.9&&m2<=end1+51.5,`second offer at ${m2}, break ended at ${end1}`);
    await tap(page,'#xCab [data-cab="bkSkip"]');await until(page,()=>document.getElementById('xCab').hidden,null,3000,'skipped');
    assert.equal((await b(page)).s,1);
    const o3=await stepUntil(page,offer,171);assert.equal(o3,null,'no offer in the descent or the last 20 minutes');
    const bb=await b(page);assert.equal(bb.n,2);assert.ok(bb.dsc,'descent seen');
    await stepUntil(page,p=>p.evaluate(()=>!!window.__ft.S.landedAt),178);
    await until(page,()=>window.__ft.S.log.length>0,null,5000,'logged at landing');
    assert.deepEqual(await page.evaluate(()=>window.__ft.S.log[0].brk),[1,1]);
    await page.evaluate(()=>{window.__ft.endFocus();window.__ft.show('logbook')});
    await until(page,()=>/1 break(?!s)/.test(document.getElementById('logbook').textContent),null,3000,'logbook row');
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'breaks: timer every 25 min, unanswered offers lapse as skipped, lengths stay within 2 to 10 min',timeout:120000,fn:async({openApp,assert})=>{
  const a=await start(openApp,{'ft2.breaks':'fixed','ft2.breakEvery':25},120);const {page}=a;
  try{
    const o1=await stepUntil(page,offer,40);const m1=await mins(page);
    assert.ok(o1&&m1>=25&&m1<=26.5,'first at '+m1);assert.match(o1,/Stretch for 3 min\?/);
    // left alone: it goes away after 5 minutes and counts as skipped; the next one is 25 min after the first was due
    const gone=await stepUntil(page,async p=>!(await offer(p)),40);assert.ok(gone);const mg=await mins(page);assert.ok(mg>=30&&mg<=32,'lapsed at '+mg);
    assert.equal((await b(page)).s,1);
    const o2=await stepUntil(page,offer,60);const m2=await mins(page);assert.ok(o2&&m2>=50&&m2<=51.5,'second at '+m2);assert.match(o2,/Stretch for 5 min\?/);
    await tap(page,'#xCab [data-cab="bkGo"]');await until(page,()=>{const e=document.getElementById('cabBrk');return e&&!e.hidden},null,3000,'break screen');
    await page.clock.fastForward(MIN);await sleep(30);await page.keyboard.press('Escape');
    await until(page,()=>document.getElementById('cabBrk').hidden,null,3000,'Esc ends the break');
    const bb=await b(page),st=await page.evaluate(()=>window.__ft.S.focus.start),e1=(bb.end-st)/MIN;
    const o3=await stepUntil(page,offer,90);const m3=await mins(page);assert.ok(o3&&m3>=e1+25&&m3<=e1+26.5,`third at ${m3}, break ended ${e1}`);
    const L=await page.evaluate(()=>{const C=window.CABIN,M=6e4,a={breakLen:'auto'};return [C._brkLen(a,{},0,5*M),C._brkLen(a,{},0,40*M),C._brkLen(a,{},0,300*M),C._brkLen(a,{end:200*M},0,230*M),C._brkLen({breakLen:5},{},0,300*M),
      C._brkNext({toc:0,seen:1},{breaks:'phase'},0,50*M),C._brkNext({toc:40*M,seen:1},{breaks:'phase'},0,75*M),C._brkNext({toc:10*M,seen:1},{breaks:'phase'},0,120*M),C._brkNext({},{breaks:'off'},0,9e9)]});
    assert.deepEqual(L.slice(0,5),[2,4,10,3,5]);
    assert.equal(L[5],null,'no phase breaks on flights under an hour');assert.equal(L[6],null,'no first break with under 40 min left');assert.equal(L[7],20*6e4,'first phase break 10 min after top of climb');assert.equal(L[8],null);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close()}}},

{name:'breaks: screenshots of the offer and the break screen',timeout:150000,fn:async({shots4,assert})=>{
  const setup=async(page,go)=>{await boardSim(page,180);
    await page.evaluate(()=>{const f=window.__ft.S.focus;f.start-=47*6e4;f.cab={d:{},b:{seen:1,cl:1,toc:f.start+36*6e4}};window.__ft.renderFocus()});
    await until(page,()=>/Seatbelt sign off/.test(document.getElementById('xCab').textContent),null,5000,'offer');
    if(go){await tap(page,'#xCab [data-cab="bkGo"]');await until(page,()=>{const e=document.getElementById('cabBrk');return e&&!e.hidden},null,3000,'break')}await sleep(400)};
  await shots4('ideas-breaks-offer',{storage:{'ft2.breaks':'phase'}},p=>setup(p,false));
  await shots4('ideas-breaks-screen',{storage:{'ft2.breaks':'phase'}},p=>setup(p,true));
  assert.ok(true);
}}
];
