// Lighthouse, baseline vs branch: mobile and desktop presets, 3 runs each, medians printed as a table.
// Usage: node scripts/perf/lighthouse-compare.mjs <baselineSiteDir> <branchSiteDir> [outDir] [runs]
// Needs CHROME_PATH (the workflow points it at Playwright's Chromium). Each copy of site/ is served gzip-compressed from
// 127.0.0.1 with a stub backend (/api/* answers an empty result), so the static app is measured. External hosts
// (map tiles, unpkg, fonts, flight feeds) are live, so performance numbers vary from run to run.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import {execFileSync} from 'node:child_process';
const [baseDir,branchDir,out='lh-out',runsArg='3']=process.argv.slice(2);const RUNS=+runsArg;fs.mkdirSync(out,{recursive:true});
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
function serve(root){root=path.resolve(root);return new Promise(res=>{const s=http.createServer((req,rsp)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(p.startsWith('/api/')){rsp.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return rsp.end(p==='/api/traffic'||p==='/api/world'?'{"ac":[]}':'{}')}
  if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){rsp.writeHead(404);return rsp.end()}
  const ext=path.extname(f),body=fs.readFileSync(f),h={'content-type':TYPES[ext]||'application/octet-stream','cache-control':'no-cache'};
  if(/gzip/.test(req.headers['accept-encoding']||'')&&!/\.png$/.test(f)){h['content-encoding']='gzip';rsp.writeHead(200,h);return rsp.end(zlib.gzipSync(body))}
  rsp.writeHead(200,h);rsp.end(body)});s.listen(0,'127.0.0.1',()=>res({server:s,url:`http://127.0.0.1:${s.address().port}/`}))})}
const LH=path.resolve('node_modules/.bin/lighthouse');
const FLAGS='--headless=new --no-sandbox --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist';
const CATS=['performance','accessibility','best-practices'];
const METRICS={'first-contentful-paint':'FCP ms','largest-contentful-paint':'LCP ms','total-blocking-time':'TBT ms','speed-index':'SI ms','cumulative-layout-shift':'CLS','total-byte-weight':'KB'};
const targets={baseline:await serve(baseDir),branch:await serve(branchDir)};const R={};
// LH_PROBE=1: one short Lighthouse run per browser set-up, to find one that loads the app (diagnostics only)
if(process.env.LH_PROBE){const shell=process.env.SHELL_PATH,full=process.env.CHROME_PATH,SW='--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist';
  fs.writeFileSync(path.join(path.resolve(branchDir),'lh-probe.html'),'<!doctype html><html lang=en><title>probe</title><h1>Hello</h1>');
  const sys=process.env.SYS_CHROME;
  for(const [label,bin,flags,page] of [['plain page, playwright chrome',full,'--headless=new --no-sandbox','lh-probe.html'],['plain page, runner google-chrome',sys,'--headless=new --no-sandbox','lh-probe.html'],['app, runner google-chrome',sys,'--headless=new --no-sandbox '+SW,'']]){if(!bin){console.log('probe '+label+': no browser');continue}
    const file=path.join(out,'probe-'+label.replace(/\W+/g,'-'));const t0=Date.now();
    try{execFileSync(LH,[targets.branch.url+page,'--output=json',`--output-path=${file}.json`,'--only-categories=accessibility,performance',`--chrome-flags=${flags}`,'--max-wait-for-load=30000'],{stdio:['ignore','ignore','pipe'],timeout:150e3,env:{...process.env,CHROME_PATH:bin}});
      const j=JSON.parse(fs.readFileSync(file+'.json','utf8'));console.log(`probe ${label}: ${Math.round((Date.now()-t0)/1000)} s, perf ${j.categories.performance.score}, a11y ${j.categories.accessibility.score}, FCP ${Math.round(j.audits['first-contentful-paint'].numericValue)}, runtimeError ${j.runtimeError?.code||'-'}`)}
    catch(e){console.log(`probe ${label}: failed after ${Math.round((Date.now()-t0)/1000)} s: ${String(e.stderr||e.message).split('\n').filter(l=>/error|ERR/i.test(l)).slice(0,4).join(' | ')}`)}}
  process.exit(0)}
for(let i=0;i<RUNS;i++)for(const preset of ['mobile','desktop'])for(const name of ['baseline','branch']){// interleaved, so drift hits both alike
  const file=path.join(out,`${name}-${preset}-${i+1}`);
  const args=[targets[name].url,'--output=json','--output=html',`--output-path=${file}`,`--only-categories=${CATS.join(',')}`,`--chrome-flags=${FLAGS}`,'--max-wait-for-load=45000',...(preset==='desktop'?['--preset=desktop']:[])];
  const t0=Date.now();try{execFileSync(LH,args,{stdio:['ignore','inherit','inherit'],timeout:+(process.env.LH_TIMEOUT||420)*1e3})}catch(e){console.log(`lighthouse failed: ${name} ${preset} ${i+1} after ${Math.round((Date.now()-t0)/1000)} s: ${e.message.split('\n')[0]}`);continue}
  console.log(`${name} ${preset} run ${i+1}: ${Math.round((Date.now()-t0)/1000)} s`);
  const j=JSON.parse(fs.readFileSync(file+'.report.json','utf8'));const row={};
  for(const c of CATS)row[c]=Math.round((j.categories[c]?.score??NaN)*100);
  for(const [k,lab] of Object.entries(METRICS)){const v=j.audits[k]?.numericValue;row[lab]=v==null?NaN:k==='cumulative-layout-shift'?Math.round(v*1000)/1000:k==='total-byte-weight'?Math.round(v/1024):Math.round(v)}
  row.requests=j.audits['network-requests']?.details?.items?.length??NaN;
  row.failing=Object.entries(j.categories.accessibility.auditRefs.filter(a=>a.weight>0).reduce((m,a)=>{const x=j.audits[a.id];if(x&&x.score!==null&&x.score<1)m[a.id]=x.details?.items?.length??1;return m},{}));
  row.bpFailing=j.categories['best-practices'].auditRefs.map(a=>j.audits[a.id]).filter(x=>x&&x.score!==null&&x.score<1).map(x=>x.id);
  (R[name+'|'+preset]=R[name+'|'+preset]||[]).push(row);console.log(name,preset,i+1,JSON.stringify(row))}
for(const t of Object.values(targets))t.server.close();
const med=a=>{const v=a.filter(x=>Number.isFinite(x)).sort((x,y)=>x-y);return v.length?v[(v.length-1)>>1]:NaN};// lower median for even counts
const cols=[...CATS,...Object.values(METRICS),'requests'];const lines=['| preset | metric | baseline | branch |','|---|---|---|---|'];const summary={};
for(const preset of ['mobile','desktop'])for(const c of cols){const b=med((R['baseline|'+preset]||[]).map(r=>r[c])),n=med((R['branch|'+preset]||[]).map(r=>r[c]));(summary[preset]=summary[preset]||{})[c]={baseline:b,branch:n};lines.push(`| ${preset} | ${c} | ${b} | ${n} |`)}
const fails={};for(const [k,rows] of Object.entries(R))fails[k]={a11y:[...new Set(rows.flatMap(r=>r.failing.map(f=>f[0]+'('+f[1]+')')))],bp:[...new Set(rows.flatMap(r=>r.bpFailing))]};
const md=`Lighthouse ${JSON.parse(fs.readFileSync(path.resolve('node_modules/lighthouse/package.json'),'utf8')).version}, median of ${RUNS} runs\n\n`+lines.join('\n')+'\n\nFailing audits:\n'+Object.entries(fails).map(([k,v])=>`- ${k}: accessibility ${v.a11y.join(', ')||'none'}; best practices ${v.bp.join(', ')||'none'}`).join('\n')+'\n';
console.log('\n'+md);fs.writeFileSync(path.join(out,'summary.md'),md);fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({summary,fails,runs:R},null,1));
