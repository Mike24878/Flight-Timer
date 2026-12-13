// Runs the known-bug checks in this folder (each one fails until its bug is fixed). Usage: node tests/known-bugs/run.mjs
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {serve,launch,openApp,shot,shots4} from '../lib.mjs';
const HERE=path.dirname(fileURLToPath(import.meta.url));const files=fs.readdirSync(HERE).filter(f=>f.endsWith('.test.mjs')).sort();
const {server,url:base}=await serve();const browser=await launch();let pass=0,fail=0;
for(const f of files){const mod=await import(pathToFileURL(path.join(HERE,f)).href);for(const t of mod.tests||[]){const name=`known-bugs/${f} > ${t.name}`;
  try{await t.fn({browser,base,openApp:o=>openApp(browser,base,o),shot,shots4:(n,o,s)=>shots4(browser,base,n,o,s),assert});pass++;console.log(`FIXED ${name}`)}
  catch(e){fail++;console.log(`STILL BROKEN ${name}\n  ${String(e&&e.message||e).split('\n').slice(0,8).join('\n  ')}`)}}}
await browser.close();server.close();console.log(`\n${pass} fixed, ${fail} still broken`);
