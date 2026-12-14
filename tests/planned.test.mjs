// Planned ("saved") flights: a flight number + date, matched to a live callsign by planTick. /api/traffic is mocked
// per callsign and every query is logged, so the tests see exactly which callsigns the app tried.
import {plane,packed,mocks,todayIn} from './flightmock.mjs';
// on: callsign -> plane currently answering for it (anything else answers with no aircraft)
function setup(on){const live={...on},log=[];
  const m=mocks(Object.values(live),{log,world:false,traffic:u=>{const now=Date.now(),cs=u.searchParams.get('cs'),hex=u.searchParams.get('hex'),p=cs?live[cs]:Object.values(live).find(x=>x.hex===hex);return {ac:p?[packed(p,now)]:[],now:now/1000}}});
  return {m,live,log}}
const cruise=(hex,cs,extra={})=>plane({hex,cs,type:extra.type||'B738',o:'ORD',d:'SFO',f:.35,alt:37000,gs:460,iata:extra.iata,airline:'United Airlines',...extra});
// add a planned flight for today and wait until its first check has finished
async function add(page,fn){await page.waitForFunction(()=>performance.now()>5000,null,{timeout:20000});// after the app's own first planTick (2.5 s after start)
  const date=await todayIn(page);
  const err=await page.evaluate(([fn,date])=>window.__ft.planAdd(fn,date,''),[fn,date]);if(err)throw new Error('planAdd: '+err);
  await page.waitForFunction(()=>{const x=window.__ft.S.planned[0],st=x&&window.__ft.pst.get(x.id);return !!(st&&st.s)},null,{timeout:20000});
  return state(page)}
const state=page=>page.evaluate(()=>{const x=window.__ft.S.planned[0],st=window.__ft.pst.get(x.id)||{};return {fn:x.fn,cs:x.cs,ld:!!x.ld,up:!!x.up,s:st.s,hex:st.hex||null,air:!!st.air,eta:st.eta||null,route:st.route?st.route.o.code+'>'+st.route.d.code:null,stored:JSON.parse(localStorage.getItem('ft2.planned'))[0].cs}});
// run one full planTick (retry while an earlier tick is still busy)
async function tick(page,log){for(let i=0;i<40;i++){const n=log.length;await page.evaluate(()=>window.__ft.planTick(true));if(log.length>n)return;await page.waitForTimeout(250)}throw new Error('planTick never ran')}
const csOf=log=>log.filter(q=>q.startsWith('cs=')).map(q=>decodeURIComponent(q.slice(3)));
export const tests=[
{name:'planned flight: a mainline flight matches its own callsign',fn:async({openApp,assert})=>{
  const {m,log}=setup({UAL916:cruise('a0916a','UAL916',{iata:'UA916'})});const a=await openApp(m);const {page}=a;
  try{
    const norm=await page.evaluate(()=>['UA 916','ua916','UAL916','ual 916','UA-916','BA117','XX'].map(q=>window.__ft.planNorm(q)));
    assert.deepEqual(norm,[{fn:'UA916',cs:'UAL916'},{fn:'UA916',cs:'UAL916'},{fn:'UA916',cs:'UAL916',via:'cs'},{fn:'UA916',cs:'UAL916',via:'cs'},{fn:'UA916',cs:'UAL916'},{fn:'BA117',cs:'BAW117'},null]);
    const st=await add(page,'UA 916');
    assert.equal(st.s,'air');assert.equal(st.hex,'a0916a');assert.equal(st.cs,'UAL916');assert.equal(st.route,'ORD>SFO');assert.ok(st.eta>Date.now(),'an arrival estimate');
    assert.ok(csOf(log).length>=1&&csOf(log).every(c=>c==='UAL916'),`asked for ${csOf(log).join(', ')}`);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'planned flight: UA 5432 is found as its regional partner SKW5432',fn:async({openApp,assert})=>{
  const {m,log}=setup({SKW5432:cruise('a5432a','SKW5432',{type:'E75L',iata:'UA5432'})});const a=await openApp(m);const {page}=a;
  try{
    const st=await add(page,'UA 5432');
    assert.equal(st.s,'air');assert.equal(st.hex,'a5432a');assert.equal(st.cs,'SKW5432','the planned flight now follows SKW5432');assert.equal(st.stored,'SKW5432','and remembers it');
    const asked=csOf(log);assert.deepEqual(asked.slice(0,2),['UAL5432','SKW5432'],'mainline callsign first, then the first regional partner');
    assert.ok(asked.slice(2).every(c=>c==='SKW5432'),`then only the found callsign: ${asked.join(', ')}`);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'planned flight: UA 916 never matches SKW916 (regional numbers are 2000+)',fn:async({openApp,assert})=>{
  const {m,log}=setup({SKW916:cruise('a0916b','SKW916',{type:'CRJ7'})});const a=await openApp(m);const {page}=a;
  try{
    const st=await add(page,'UA 916');
    assert.equal(st.s,'wait');assert.equal(st.hex,null);assert.equal(st.cs,'UAL916');assert.equal(st.up,false);
    await tick(page,log);assert.equal((await state(page)).s,'wait');
    assert.ok(csOf(log).length>=2&&csOf(log).every(c=>c==='UAL916'),`asked for ${csOf(log).join(', ')}`);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'planned flight: a feed gap is not a landing; a ground report is',fn:async({openApp,assert})=>{
  const {m,live,log}=setup({UAL916:cruise('a0916a','UAL916',{iata:'UA916'})});const a=await openApp(m);const {page}=a;
  try{
    let st=await add(page,'UA 916');assert.equal(st.s,'air');const eta=st.eta;assert.ok(eta-Date.now()>60*6e4,'well over an hour to go');
    delete live.UAL916;// the feed stops answering for it
    for(let i=0;i<3;i++){await tick(page,log);st=await state(page);assert.equal(st.s,'air',`gap tick ${i+1}`);assert.equal(st.ld,false)}
    // 30 minutes without a fix, but the estimate is still far off: keep waiting
    await page.evaluate(()=>{const x=window.__ft.S.planned[0];window.__ft.pst.get(x.id).seenAt=Date.now()-30*6e4});
    await tick(page,log);st=await state(page);assert.equal(st.s,'air','a long gap far from the estimate');assert.equal(st.ld,false);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('ft2.planned'))[0].ld||0),0,'not stored as landed');
    // back in coverage, then on the ground: that is a landing
    live.UAL916={...cruise('a0916a','UAL916',{iata:'UA916'}),ground:true,start:[-122.375,37.619]};
    await tick(page,log);st=await state(page);assert.equal(st.s,'landed');assert.equal(st.ld,true);
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
];
