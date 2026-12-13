// Runs every tests/*.test.mjs. Each file exports `tests`: [{name, fn: async ({browser, base, openApp, shot, shots4, assert}) => {}}].
// Usage: node tests/run-all.mjs [filter]. Exit code 1 if any test fails. Keep identical on every branch.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {serve,launch,openApp,shot,shots4} from './lib.mjs';
const HERE=path.dirname(fileURLToPath(import.meta.url));const filter=process.argv[2]||'';
const files=fs.readdirSync(HERE).filter(f=>f.endsWith('.test.mjs')).sort();
const {server,url:base}=await serve();const browser=await launch();let pass=0,fail=0;const failed=[];
for(const f of files){const mod=await import(pathToFileURL(path.join(HERE,f)).href);for(const t of mod.tests||[]){const name=`${f} > ${t.name}`;if(filter&&!name.includes(filter))continue;const t0=Date.now();
  try{await Promise.race([t.fn({browser,base,openApp:(o)=>openApp(browser,base,o),shot,shots4:(n,o,s)=>shots4(browser,base,n,o,s),assert}),new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout 90s')),t.timeout||90000))]);pass++;console.log(`PASS ${name} (${Date.now()-t0} ms)`)}
  catch(e){fail++;failed.push(name);console.log(`FAIL ${name}\n  ${String(e&&e.stack||e).split('\n').slice(0,6).join('\n  ')}`)}}}
await browser.close();server.close();console.log(`\n${pass} passed, ${fail} failed`);if(fail){console.log('Failed:\n- '+failed.join('\n- '));process.exit(1)}
