// Builds site/grid.json: centres of 250 nm feed circles covering every area with traffic, plus a rough traffic weight.
// Usage: node scripts/make-grid.cjs [spacing-nm=400]  (380 used)
const A=require(__dirname+'/../site/airports.json');const NM=3440.065,rad=d=>d*Math.PI/180;
const gcd=(a,b)=>{const[l1,p1]=[rad(a[1]),rad(a[0])],[l2,p2]=[rad(b[1]),rad(b[0])];return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2)))*NM};
const SP=+process.argv[2]||400; // nm between neighbouring centres; 250 nm circles cover fully up to 433
const big=A.filter(a=>a[6]==='l').map(a=>[a[2],a[3]]),med=A.filter(a=>a[6]==='m').map(a=>[a[2],a[3]]);
// ocean crossings people actually fly: points along great circles between hub pairs
const OCEAN=[[[40.6,-73.8],[51.5,-0.5]],[[42.4,-71],[53.4,-6.3]],[[49.2,-123.2],[35.6,139.8]],[[37.6,-122],[35.6,139.8]],[[33.9,-118.4],[-33.9,151.2]],[[21.3,-157.9],[37.6,-122]],[[25.8,-80.3],[-23.4,-46.5]],[[40.6,-73.8],[-22.8,-43.2]],[[51.5,-0.5],[-23.4,-46.5]],[[25.3,55.4],[-33.9,151.2]],[[1.4,104],[-31.9,116]],[[40.6,-73.8],[25.3,55.4]],[[19.4,-99.1],[40.4,-3.6]]];
const pts=[];const dLat=SP*Math.sqrt(3)/2/60;let row=0;
for(let la=-55;la<=72;la+=dLat,row++){const dLon=SP/60/Math.max(.25,Math.cos(rad(la)));const off=row%2?dLon/2:0;
  for(let lo=-180+off;lo<180;lo+=dLon){const p=[+la.toFixed(1),+lo.toFixed(1)];
    const near=big.some(b=>gcd(p,b)<330)||med.some(m=>gcd(p,m)<230);pts.push({p,near})}}
// densify ocean routes: mark grid points within 250 nm of a route sample
const route=[];for(const[a,b]of OCEAN){for(let f=0;f<=1;f+=.02){const x=[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];route.push(x)}}
// (linear lat/lon interpolation is close enough to pick which cells to keep)
for(const q of pts)if(!q.near&&route.some(r=>gcd(q.p,r)<240))q.near=2;
const keep=pts.filter(q=>q.near);
console.log('spacing',SP,'grid',pts.length,'kept',keep.length,'(ocean',keep.filter(q=>q.near===2).length+')');
// coverage check: every large/medium airport within 250 nm of a kept centre?
const C=keep.map(q=>q.p);
// rough traffic estimate per cell from the airports it covers, so a first visit loads busy areas first
const W=C.map(c=>Math.min(300,Math.round(big.filter(b=>gcd(c,b)<250).length*25+med.filter(m=>gcd(c,m)<250).length*4)));let miss=0;for(const a of A)if(a[6]!=='s'&&!C.some(c=>gcd(c,[a[2],a[3]])<250))miss++;console.log('airports not covered',miss,'of',A.filter(a=>a[6]!=='s').length);
require('fs').writeFileSync(__dirname+'/../site/grid.json',JSON.stringify(C.map((c,i)=>[c[0],c[1],W[i]])));const top=C.map((c,i)=>[W[i],c]).sort((a,b)=>b[0]-a[0]).slice(0,5);console.log('top',JSON.stringify(top));
