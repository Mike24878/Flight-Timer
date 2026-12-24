// The landing-time formula: the three copies agree, the clock runs evenly, and the map comes back after an offline start.
import {readFileSync} from 'node:fs';
import {FLEET,mocks,ft2} from './flightmock.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
function iphone(){const t=rd('site/widget/flight-timer.scriptable.js'),i=t.indexOf('const ECD ='),j=t.indexOf('\n}\n',t.indexOf('function minutesLeft'));return new Function(t.slice(i,j+3)+'return minutesLeft')()}
const pts=()=>{const o=[];for(const left of [1,4,8,22,45,80,130,200,320,600,900])for(const alt of [1500,9000,18000,26000,37000])for(const rate of [-1800,0,900,2400])o.push({left,alt,rate,gs:alt<9500?230:alt<20000?330:450});return o};
export const tests=[
  {name:'landing time: the app, the iPhone script and /api/pick give the same answer',timeout:60000,fn:async({openApp,assert})=>{
    const P=pts(),ios=iphone(),{minutesLeft}=await import('../netlify/functions/pick.mts'),a=await openApp(mocks(FLEET(),{world:false}));
    try{const app=await a.page.evaluate(P=>P.map(q=>window.__ft.etaBase({alt:q.alt,gs:q.gs,rate:q.rate,type:'B738',hex:'x'},q.left)),P);
      P.forEach((q,i)=>{assert.ok(app[i]>0&&isFinite(app[i]),JSON.stringify(q));assert.ok(Math.abs(app[i]-ios(q.left,q.gs,q.alt,q.rate,450))<1e-6,'iphone '+JSON.stringify(q));assert.ok(Math.abs(app[i]-minutesLeft(q.alt,q.gs,q.rate,q.left))<1e-6,'pick '+JSON.stringify(q))})}finally{await a.close()}}},
  {name:'landing time: never rises as a level plane gets closer',fn:async({assert})=>{const f=iphone();
    for(const [alt,gs] of [[37000,450],[30000,430]]){let last=1e9;for(let d=900;d>=60;d-=1){const m=f(d,gs,alt,0,450);assert.ok(m<last+.02,`${alt} ft, ${d} nm: ${m} after ${last}`);last=m}}}},
  {name:'map: a style that failed to load is loaded again when the connection returns',timeout:60000,fn:async({openApp,assert})=>{
    const a=await openApp({...mocks(FLEET(),{world:false}),storage:ft2({view:{c:[-100,40],z:4}})});const {page}=a;
    try{let block=true,n=0;await page.route('**/tiles.openfreemap.org/styles/**',r=>{n++;return block?r.abort():r.fallback()});
      await page.reload();await page.waitForFunction(()=>!!window.__ft);await page.waitForTimeout(2500);assert.ok(n>=1);assert.equal(await page.evaluate(()=>!!window.__ft.map.getStyle()?.layers?.length),false,'starts with no map');
      block=false;await page.evaluate(()=>dispatchEvent(new Event('online')));await page.waitForFunction(()=>!!window.__ft.map.getSource('planes')||window.__ft.map.getStyle()?.layers?.length>0,null,{timeout:20000})}finally{await a.close()}}},
];
