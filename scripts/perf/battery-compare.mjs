// Runs the 2-hour simulated flight from tests/a11y-perf.test.mjs against a copy of site/, and compares two such runs.
// Usage: node scripts/perf/battery-compare.mjs run <name> <siteDir> <outDir>    -> <outDir>/battery-<name>.json
//        node scripts/perf/battery-compare.mjs compare <baseline.json> <branch.json> <outDir>   -> battery.md
// FT_FLIGHT_MIN sets the flight length (default 120): the tab is visible for the first half, hidden (a locked phone)
// for a quarter, then visible again until 5 minutes after landing.
import fs from 'node:fs';import path from 'node:path';
import {serve,launch,openApp} from '../../tests/lib.mjs';import {measureFlight,table} from '../../tests/a11y-perf.test.mjs';
const COLS=['phase','minutes','timers','raf','renders','eases','setData','paints','requests','scriptMs','taskMs','layouts','styles','realS'];
const [mode,...args]=process.argv.slice(2);
if(mode==='run'){
  const [name,dir,out]=args;fs.mkdirSync(out,{recursive:true});
  const browser=await launch();const {server,url}=await serve(path.resolve(dir));
  try{console.log(`${name}: simulating...`);const r=await measureFlight(o=>openApp(browser,url,o),{flightMin:+(process.env.FT_FLIGHT_MIN||120),log:console.log});
    const res={name,phases:r.phases,total:r.total,byHost:r.byHost,landed:r.state.landed,ann:r.state.ann.map(x=>[Math.round((x[0]-r.t0)/6e4),x[1]]),errors:r.a.errors};await r.a.close();
    console.log(`\n## ${name} (${dir})\n`+table([...r.phases,r.total],COLS)+'\nframes by reason: '+JSON.stringify(r.total.why)+'\ncamera moves: '+r.phases.map(p=>p.phase+' '+JSON.stringify(p.easeWhy)).join('; ')+'\nrequests: '+JSON.stringify(r.byHost)+'\nannouncements: '+JSON.stringify(res.ann)+`\nlanded: ${r.state.landed}, page errors: ${JSON.stringify(r.a.errors)}`);
    fs.writeFileSync(path.join(out,`battery-${name}.json`),JSON.stringify(res,null,1))}
  finally{server.close();await browser.close()}}
else if(mode==='compare'){
  const [bf,nf,out]=args;fs.mkdirSync(out,{recursive:true});const B=JSON.parse(fs.readFileSync(bf,'utf8')),N=JSON.parse(fs.readFileSync(nf,'utf8'));
  const vis=r=>Object.fromEntries(COLS.slice(1).map(c=>[c,(r.phases[0][c]||0)+(r.phases[2][c]||0)]));
  const rows=[];for(const k of ['whole flight','visible','hidden']){const pick=r=>k==='hidden'?r.phases[1]:k==='visible'?vis(r):r.total,b=pick(B),n=pick(N);
    for(const c of COLS.slice(2,-1)){const pct=b[c]?Math.round((n[c]-b[c])/b[c]*100):0;rows.push({scope:`${k} (${b.minutes} min)`,metric:c,baseline:b[c],branch:n[c],change:(pct>0?'+':'')+pct+'%'})}}
  const ann=r=>r.ann.map(a=>`${a[0]}m ${a[1]}`).join(' / ');
  const md='### Battery: simulated flight, baseline vs branch\n\n'+table(rows,['scope','metric','baseline','branch','change'])+
    `\n\nlanded: baseline ${B.landed}, branch ${N.landed}; page errors: baseline ${B.errors.length}, branch ${N.errors.length}\n\nannouncements, baseline: ${ann(B)}\n\nannouncements, branch: ${ann(N)}\n`;
  console.log(md);fs.writeFileSync(path.join(out,'battery.md'),md)}
else{console.error('usage: battery-compare.mjs run <name> <siteDir> <outDir> | compare <baseline.json> <branch.json> <outDir>');process.exit(2)}
