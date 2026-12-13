// axe-core (the engine inside Lighthouse's accessibility audits) over the app's main screens, both themes, phone and
// desktop, for two copies of site/. Lighthouse alone only sees the first screen.
// Usage: node scripts/perf/axe-sweep.mjs <baselineSiteDir> <branchSiteDir> [outDir]   (axe-core comes with lighthouse)
import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {serve,launch,openApp} from '../../tests/lib.mjs';import {sessionOpts,HEX,table} from '../../tests/a11y-perf.test.mjs';
const require=createRequire(import.meta.url);const AXE=fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8');
const [baseDir,branchDir,out='lh-out']=process.argv.slice(2);fs.mkdirSync(out,{recursive:true});
const TAGS=['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'];
const logEntry={id:Date.now()-864e5,from:'ATL',fromCity:'Atlanta',to:'BOS',toCity:'Boston',flight:'TS 123',airline:'Test Air',start:Date.now()-864e5,end:Date.now()-864e5+7.2e6,minutes:120,distanceNm:820,status:'Landed',fromLL:[-84.43,33.64],toLL:[-71.01,42.37]};
const STATES={
  home:{opts:{},go:async p=>{await p.waitForSelector('#fams [data-fam=""]')}},
  welcome:{opts:{hello:false},go:async p=>{await p.waitForSelector('#hello[open]')}},
  filters:{opts:{},go:async p=>{await p.click('#filt');await p.waitForSelector('#filters[open]')}},
  shortcuts:{opts:{},go:async p=>{await p.evaluate(()=>document.getElementById('keys').showModal())}},
  flight:{opts:{},go:async p=>{await p.evaluate(h=>{const F=window.__ft;F.ingest([[h,'TST123',38,-78,35000,410,40,0,'A320','N123TS',0,'A3','','','']],Date.now());F.select(h)},HEX);await p.waitForSelector('#flight:not([hidden])');await p.waitForTimeout(800)}},
  session:{opts:sessionOpts(),go:async p=>{await p.waitForSelector('#xT .fp',{timeout:15000})}},
  logbook:{opts:{storage:{'ft2.log':[logEntry]}},go:async p=>{await p.click('#nav [data-v=logbook]');await p.waitForTimeout(600)}},
  saved:{opts:{},go:async p=>{await p.click('#nav [data-v=saved]');await p.waitForTimeout(600)}},
};
const res={};const browser=await launch();
for(const [name,dir] of [['baseline',baseDir],['branch',branchDir]]){const {server,url}=await serve(path.resolve(dir));res[name]={};
  try{for(const [st,{opts,go}] of Object.entries(STATES))for(const viewport of ['phone','desktop',...(st==='home'?['wide']:[])])for(const scheme of ['light','dark']){
    const key=`${st}/${viewport}/${scheme}`;let a;
    try{a=await openApp(browser,url,{...opts,viewport:viewport==='wide'?'desktop':viewport,scheme,storage:{...(opts.storage||{}),...(scheme==='dark'?{'ft2.theme':'dark'}:{'ft2.theme':'light'})}});
      if(viewport==='wide')await a.page.setViewportSize({width:1350,height:940});// Lighthouse's desktop window
      await a.page.waitForTimeout(1200);await go(a.page);await a.page.waitForTimeout(400);await a.page.addScriptTag({content:AXE});
      const r=await a.page.evaluate(t=>axe.run(document,{runOnly:{type:'tag',values:t},resultTypes:['violations']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,nodes:v.nodes.slice(0,6).map(n=>({t:n.target.join(' '),s:(n.failureSummary||'').split('\n').slice(1,2).join(' ').slice(0,160)+([...n.any,...n.all,...n.none].flatMap(c=>c.relatedNodes||[]).slice(0,3).map(r=>' [near '+r.target.join(' ')+']').join(''))}))}))),TAGS);
      res[name][key]=r}
    catch(e){res[name][key]=[{id:'sweep-error',n:1,nodes:[{t:'',s:String(e.message).slice(0,200)}]}]}
    finally{if(a)await a.close()}}}
  finally{server.close()}}
await browser.close();
const ids=new Set();for(const t of Object.values(res))for(const v of Object.values(t))for(const x of v)ids.add(x.id);
const rows=[...ids].sort().map(id=>({rule:id,baseline:Object.values(res.baseline).reduce((a,v)=>a+(v.find(x=>x.id===id)?.n||0),0),branch:Object.values(res.branch).reduce((a,v)=>a+(v.find(x=>x.id===id)?.n||0),0)}));
const md=`axe-core ${require('axe-core/package.json').version}, ${Object.keys(STATES).length} screens x phone/desktop x light/dark (home also at 1350x940, Lighthouse's desktop window), WCAG 2.2 A/AA rules; counts are failing elements summed over all ${Object.keys(res.branch).length} views\n\n`+table(rows,['rule','baseline','branch'])+'\n';
console.log(md);for(const [name,t] of Object.entries(res)){console.log(`\n## ${name} details`);for(const [k,v] of Object.entries(t))for(const x of v)console.log(`${k} ${x.id} (${x.impact}) x${x.n}: ${x.nodes.map(n=>n.t+(n.s?' — '+n.s:'')).join(' | ')}`)}
fs.writeFileSync(path.join(out,'axe.json'),JSON.stringify(res,null,1));fs.writeFileSync(path.join(out,'axe.md'),md);
