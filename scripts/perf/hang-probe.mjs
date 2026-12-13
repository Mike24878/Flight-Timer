// Diagnostics: loads a copy of site/ the way Lighthouse sees it (fresh profile, service worker allowed, stub /api/*)
// and, if the page stops answering, pauses it in the debugger and prints where its script is stuck.
// Usage: node scripts/perf/hang-probe.mjs <siteDir>
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {chromium} from 'playwright';
const root=path.resolve(process.argv[2]||'site');
const srv=http.createServer((req,rsp)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);console.log('  GET',p);
  if(p.startsWith('/api/')){rsp.writeHead(200,{'content-type':'application/json'});return rsp.end(p==='/api/traffic'||p==='/api/world'?'{"ac":[]}':'{}')}
  if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){rsp.writeHead(404);return rsp.end()}
  rsp.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css'}[path.extname(f)]||'application/octet-stream'});rsp.end(fs.readFileSync(f))});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${srv.address().port}/`;
for(const sw of ['allow','block']){
  const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await browser.newContext({viewport:{width:412,height:823},serviceWorkers:sw});const page=await ctx.newPage();
  page.on('console',m=>console.log('  console',m.type(),m.text().slice(0,200)));page.on('pageerror',e=>console.log('  pageerror',String(e).slice(0,300)));
  const cdp=await ctx.newCDPSession(page);await cdp.send('Debugger.enable');
  console.log(`service workers ${sw}: loading`);const t0=Date.now();
  await page.goto(url,{waitUntil:'commit',timeout:30000}).catch(e=>console.log('  goto',e.message.split('\n')[0]));
  for(let i=0;i<6;i++){await new Promise(r=>setTimeout(r,5000));
    const ok=await Promise.race([page.evaluate(()=>document.readyState+' '+document.body?.childElementCount).then(v=>'answers: '+v),new Promise(r=>setTimeout(()=>r(null),5000))]);
    console.log(`  +${Math.round((Date.now()-t0)/1000)} s:`,ok||'page does not answer');
    if(!ok){const paused=new Promise(r=>cdp.once('Debugger.paused',r));await cdp.send('Debugger.pause');const ev=await Promise.race([paused,new Promise(r=>setTimeout(()=>r(null),10000))]);
      if(ev){console.log('  stuck in:');for(const f of ev.callFrames.slice(0,12))console.log(`    ${f.functionName||'(anon)'} ${f.url.split('/').pop()}:${f.location.lineNumber+1}:${f.location.columnNumber+1}`)}else console.log('  could not pause');break}}
  await browser.close().catch(()=>{})}
srv.close();process.exit(0);
