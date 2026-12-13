// Winds-aloft arrival estimate (window.__ft.windEta) with Open-Meteo mocked. The plane's true airspeed is 460 kt in every
// case, so its ground speed is 460 kt in calm air and 560 kt inside a 100 kt tailwind.
import {FLEET,mocks,windAnswer,ll,packed,ft2} from './flightmock.mjs';
const DEST=ll('SFO');
async function etaWith(openApp,assert,{gs,speed}){
  const fleet=FLEET(),pl=fleet[0];pl.gs=gs;const m=mocks(fleet,{world:false,wind:u=>windAnswer(u,DEST,speed)});
  const a=await openApp({...m,storage:ft2({view:{c:[-100,40],z:4}})});const {page}=a;
  try{
    await page.evaluate(async row=>{window.__ft.ingest([row],Date.now());await window.__ft.select('a1b2c3',false)},packed(pl));
    await page.waitForFunction(()=>{const S=window.__ft.S;return S.route&&S.wind&&S.wind.pts&&S.wind.pts.length===6},null,{timeout:20000});
    const out=await page.evaluate(()=>{const F=window.__ft,S=F.S,p=S.planes.get(S.sel),R=Math.PI/180,a=[p.lon,p.lat],b=S.route.d.ll;
      const left=2*Math.asin(Math.sqrt(Math.sin((b[1]-a[1])*R/2)**2+Math.cos(a[1]*R)*Math.cos(b[1]*R)*Math.sin((b[0]-a[0])*R/2)**2))*3440.065;
      const w=F.windEta(p,left),tail=S.wmode&&S.wmode.tail;return {left,w,base:F.etaBase(p,left),tail,route:S.route.o.code+'>'+S.route.d.code}});
    assert.equal(out.route,'ORD>SFO');assert.ok(out.w!=null,'wind mode did not apply');
    assert.deepEqual(a.errors,[]);return out}finally{await a.close()}}
export const tests=[{name:'windEta: tailwind shortens the estimate; a jet stream early on the route counts for less',timeout:180000,fn:async({openApp,assert})=>{
  const calm=await etaWith(openApp,assert,{gs:460,speed:()=>0});
  const all=await etaWith(openApp,assert,{gs:560,speed:()=>100});
  const early=await etaWith(openApp,assert,{gs:560,speed:i=>i<=1?100:0});// only the first two of the six sample points (the first ~18% of what is left)
  const f=x=>x.toFixed(1);console.log(`  windEta min: calm ${f(calm.w)}, uniform tailwind ${f(all.w)}, early jet ${f(early.w)} (no-wind extrapolation ${f(early.base)}), left ${f(calm.left)} nm`);
  assert.ok(Math.abs(calm.tail)<1,'calm air reads as calm');assert.ok(Math.abs(all.tail-100)<1,`uniform tailwind reads ${all.tail}`);
  assert.ok(Math.abs(calm.w-calm.base)<1,'calm: wind mode agrees with the plain estimate');
  assert.ok(all.w<calm.w*.9,`uniform tailwind ${f(all.w)} should be well under calm ${f(calm.w)}`);
  assert.ok(Math.abs(all.w-all.base)<1,'uniform tailwind: the observed ground speed already holds the wind');
  assert.ok(early.w>all.w+5&&early.w<calm.w-2,`early jet ${f(early.w)} should sit between ${f(all.w)} and ${f(calm.w)}`);
  assert.ok(calm.w-early.w<.6*(calm.w-all.w),'a jet stream only early on the route has the smaller effect');
  assert.ok(early.w>early.base+5,'after the jet stream ends the plane slows, so the wind estimate is later than straight extrapolation');
}}];
