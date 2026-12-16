// Shared Playwright harness for Flight Timer. Keep this file identical on every branch so merges stay clean.
// Serves site/ on 127.0.0.1 (which turns on the window.__ft test hook), mocks /api/* and external hosts,
// and collects page errors. Usage: see tests/README.md.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const HERE=path.dirname(fileURLToPath(import.meta.url));
export const ROOT=path.resolve(HERE,'..','site');
export const OUT=path.resolve(HERE,'out');
// Offline runs: set FT_LOCAL_LIBS to a node_modules folder that holds maplibre-gl and onnxruntime-web at the pinned versions; CDN requests are then served from it.
const LOCAL_LIBS=process.env.FT_LOCAL_LIBS||'';
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.onnx':'application/octet-stream','.wasm':'application/wasm'};
export function serve(root=ROOT){return new Promise(res=>{const s=http.createServer((req,rsp)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){rsp.writeHead(404);return rsp.end()}rsp.writeHead(200,{'content-type':TYPES[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(rsp)});s.listen(0,'127.0.0.1',()=>res({server:s,url:`http://127.0.0.1:${s.address().port}`}))})}
export const BLANK_STYLE={version:8,glyphs:'https://glyphs.test/{fontstack}/{range}.pbf',sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#c9d6e3'}}]};
export function launch(){return chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})}
export const VIEWPORTS={desktop:{viewport:{width:1280,height:800}},phone:{viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'}};
// opts.api: {'/api/traffic': obj | (url,req)=>obj|{status,json|body}}; opts.ext: [{match:RegExp|string, json?, body?, status?, type?, fn?}]
// opts.storage: {'ft2.key': value} written to localStorage before the app starts (values are JSON-stringified unless already strings starting with ft-raw:)
export async function openApp(browser,base,opts={}){
  const {api={},ext=[],viewport='desktop',scheme='light',storage={},hash='',hello=true,waitFor='#map'}=opts;
  const ctx=await browser.newContext({...VIEWPORTS[viewport],colorScheme:scheme,serviceWorkers:'block'});
  const st={...(hello?{'ft2.hello':1}:{}),...storage};
  await ctx.addInitScript(s=>{for(const[k,v]of Object.entries(s))localStorage.setItem(k,typeof v==='string'&&v.startsWith('ft-raw:')?v.slice(7):JSON.stringify(v))},st);
  const unmocked=[];const B=new URL(base);
  const reply=async(route,r)=>{if(r==null)return route.fulfill({status:404,body:''});if(typeof r==='function')r=await r(new URL(route.request().url()),route.request());if(r&&(r.status||r.body!==undefined||r.json!==undefined)&&('status' in r||'body' in r||'json' in r))return route.fulfill({status:r.status||200,contentType:r.type||(r.json!==undefined?'application/json':'text/plain'),body:r.json!==undefined?JSON.stringify(r.json):String(r.body??'')});return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(r)})};
  await ctx.route('**/*',async route=>{const u=new URL(route.request().url());
    if(u.host===B.host){if(u.pathname.startsWith('/api/')){const h=api[u.pathname];if(h===undefined){unmocked.push(u.href);return route.fulfill({status:200,contentType:'application/json',body:'{}'})}return reply(route,h)}return route.continue()}
    for(const e of ext){if(typeof e.match==='string'?u.href.includes(e.match):e.match.test(u.href)){if(e.fn)return reply(route,e.fn);return route.fulfill({status:e.status||200,contentType:e.type||(e.json!==undefined?'application/json':'text/plain'),body:e.json!==undefined?JSON.stringify(e.json):String(e.body??'')})}}
    if(LOCAL_LIBS&&(u.host==='unpkg.com'||u.host==='cdn.jsdelivr.net')){const m=u.pathname.match(/^\/(?:npm\/)?((?:@[^/]+\/)?[^@/]+)@[^/]+\/(.+)$/);const f=m&&path.join(LOCAL_LIBS,m[1],m[2]);if(f&&fs.existsSync(f))return route.fulfill({status:200,contentType:TYPES[path.extname(f)]||(f.endsWith('.wasm')?'application/wasm':'application/octet-stream'),headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(f)})}
    if(u.host==='unpkg.com'||u.host==='cdn.jsdelivr.net')return route.continue();// real library code (MapLibre, ONNX Runtime Web)
    if(u.host.endsWith('openfreemap.org'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(BLANK_STYLE)});
    if(u.host==='fonts.googleapis.com')return route.fulfill({status:200,contentType:'text/css',body:''});
    if(u.host==='glyphs.test'||u.host==='fonts.gstatic.com')return route.fulfill({status:200,contentType:'application/x-protobuf',body:''});
    unmocked.push(u.href);return route.fulfill({status:404,body:''})});
  const page=await ctx.newPage();const errors=[];const consoleErrors=[];
  page.on('pageerror',e=>errors.push(String(e&&e.stack||e)));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});
  await page.goto(base+'/'+(hash?'#'+hash:''));if(waitFor)await page.waitForSelector(waitFor,{state:'attached',timeout:20000});
  await page.waitForFunction(()=>!!window.__ft,null,{timeout:20000});
  return {ctx,page,errors,consoleErrors,unmocked,close:()=>ctx.close()};
}
export async function shot(page,name){fs.mkdirSync(OUT,{recursive:true});await page.screenshot({path:path.join(OUT,name+'.png')});return path.join(OUT,name+'.png')}
// Take the 4 screenshots a UI change needs: phone/desktop x light/dark. setup(page) puts the UI in the state to show.
export async function shots4(browser,base,name,opts,setup){for(const viewport of['phone','desktop'])for(const scheme of['light','dark']){const a=await openApp(browser,base,{...opts,viewport,scheme,storage:{...(opts&&opts.storage||{}),...(scheme==='dark'?{'ft2.theme':'dark'}:{})}});try{if(setup)await setup(a.page);await shot(a.page,`${name}-${viewport}-${scheme}`)}finally{await a.close()}}}
// Page errors minus one MapLibre error that only happens under Playwright's fake clock (page.clock): fast-forwarding
// time mid-animation makes MapLibre's camera easing interpolate padding with a non-number and throw
// "Invalid value for edge-insets". The app's own padding values were checked (always numbers); use this only in
// tests that install the fake clock.
export const fakeClockErrors=errors=>errors.filter(e=>!/Invalid value for edge-insets/.test(e));
