// Airport elevation (site/airports.json column 9): approach heights are measured above the destination,
// so a plane on final into Denver (5,431 ft) is "Final approach", not "Descending".
import {FLEET,mocks,ft2} from './flightmock.mjs';
export const tests=[
{name:'airports carry elevation; final approach is judged above the destination',timeout:120000,fn:async({openApp,assert})=>{
  const fleet=FLEET(),m=mocks(fleet);
  const a=await openApp({...m,storage:ft2({view:{c:[-95,40],z:4}})});const {page}=a;
  try{
    const r=await page.evaluate(async()=>{const F=window.__ft;await F.loadAirports();const K=F.KNOWN,S=F.S;
      const den=K.get('DEN'),lax=K.get('LAX'),ams=K.get('AMS');
      const sel=S.sel,route=S.route;
      // descending at 6,500 ft (about 1,070 ft above DEN) 4 nm short of each airport
      const at=(ap,alt)=>({hex:'e1e1e1',alt,rate:-800,gs:150,lon:ap.ll[0],lat:ap.ll[1]-4/60});
      S.sel='e1e1e1';
      S.route={o:K.get('ORD'),d:den};const dPhase=F.phaseOf(at(den,6500)),dHigh=F.phaseOf(at(den,10500));
      S.route={o:K.get('ORD'),d:lax};const lPhase=F.phaseOf(at(lax,6500)),lLow=F.phaseOf(at(lax,3000));
      S.sel=sel;S.route=route;
      return {den:den.el,lax:lax.el,ams:ams.el,dPhase,dHigh,lPhase,lLow}});
    assert.equal(r.den,5431);assert.equal(r.lax,125);assert.equal(r.ams,-11);
    assert.equal(r.dPhase,'Final approach','6,500 ft is ~1,070 ft above Denver');
    assert.equal(r.dHigh,'Descending','10,500 ft is ~5,000 ft above Denver');
    assert.equal(r.lPhase,'Descending','6,500 ft above Los Angeles is not final approach');
    assert.equal(r.lLow,'Final approach');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
];
