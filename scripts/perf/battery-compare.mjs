// Runs the 2-hour simulated flight from tests/a11y-perf.test.mjs against two copies of site/ and prints both.
// Usage: node scripts/perf/battery-compare.mjs <baselineSiteDir> <branchSiteDir> [outDir]
import fs from 'node:fs';import path from 'node:path';
import {serve,launch,openApp} from '../../tests/lib.mjs';import {measureFlight,table} from '../../tests/a11y-perf.test.mjs';
const [baseDir,branchDir,out='perf-out']=process.argv.slice(2);fs.mkdirSync(out,{recursive:true});
const COLS=['phase','minutes','timers','raf','renders','requests','scriptMs','taskMs','layouts','styles'];
const res={};const browser=await launch();
for(const [name,dir] of [['baseline',baseDir],['branch',branchDir]]){
  const {server,url}=await serve(path.resolve(dir));
  try{console.log(`\n${name}: simulating...`);const r=await measureFlight(o=>openApp(browser,url,o),{flightMin:+(process.env.FT_FLIGHT_MIN||120),log:console.log});
    res[name]={phases:r.phases,total:r.total,byHost:r.byHost,landed:r.state.landed,ann:r.state.ann.map(x=>[Math.round((x[0]-r.t0)/6e4),x[1]]),errors:r.a.errors};await r.a.close();
    console.log(`\n## ${name} (${dir})\n`+table([...r.phases,r.total],COLS)+'\nrequests: '+JSON.stringify(r.byHost)+`\nlanded: ${r.state.landed}, page errors: ${r.a.errors.length}`)}
  finally{server.close()}}
await browser.close();
// side by side for the whole flight and the hidden half hour
const rows=[];for(const k of ['whole flight','hidden']){const b=k==='hidden'?res.baseline.phases[1]:res.baseline.total,n=k==='hidden'?res.branch.phases[1]:res.branch.total;
  for(const c of COLS.slice(2)){const pct=b[c]?Math.round((n[c]-b[c])/b[c]*100):0;rows.push({scope:k,metric:c,baseline:b[c],branch:n[c],change:(pct>0?'+':'')+pct+'%'})}}
const md=table(rows,['scope','metric','baseline','branch','change']);
console.log('\n## Battery: baseline vs branch\n'+md);
fs.writeFileSync(path.join(out,'battery.json'),JSON.stringify(res,null,1));fs.writeFileSync(path.join(out,'battery.md'),md+'\n');
