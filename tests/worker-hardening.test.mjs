// Pure Node tests for cloudflare/cachekey.ts: the 405 guard for read-only endpoints and the canonical cache key.
// No browser needed: `node tests/worker-hardening.test.mjs` runs them alone; tests/run-all.mjs runs them with the rest.
import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
import {cacheKey,methodNotAllowed} from '../cloudflare/cachekey.ts';
const K=p=>cacheKey('https://x.example'+p);

export const tests=[
{name:'read-only endpoints answer POST/PUT/DELETE/PATCH with 405 + Allow',fn:async()=>{
  for(const p of ['/api/traffic','/api/world','/api/conditions','/api/live','/api/config','/api/geo'])for(const m of ['POST','PUT','DELETE','PATCH']){
    const r=methodNotAllowed(m,p);assert.equal(r.status,405,m+' '+p);assert.equal(r.headers.get('allow'),'GET, HEAD');assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{error:'GET only'})}}},
{name:'GET, HEAD, OPTIONS pass through; POST endpoints and unknown paths are not guarded',fn:async()=>{
  for(const m of ['GET','HEAD','OPTIONS'])assert.equal(methodNotAllowed(m,'/api/traffic'),null);
  assert.equal(methodNotAllowed('POST','/api/routeset'),null);assert.equal(methodNotAllowed('POST','/api/push/sub'),null);assert.equal(methodNotAllowed('POST','/api/nope'),null)}},
{name:'cache key: traffic keeps only the used parameter, case folded',fn:async()=>{
  assert.equal(K('/api/traffic?hex=A1B2C3&junk=1&cs=x'),K('/api/traffic?junk=2&hex=a1b2c3'));
  assert.equal(K('/api/traffic?cs=ual916&z=1'),K('/api/traffic?z=2&cs=UAL916'));
  assert.equal(K('/api/traffic?lat=40.04&lon=-74.11&q=1'),K('/api/traffic?lon=-74.1&lat=40.0'));
  assert.notEqual(K('/api/traffic?cs=UAL916'),K('/api/traffic?cs=UAL917'));
  assert.equal(K('/api/traffic?cs=UAL916'),'https://x.example/api/traffic?cs=UAL916')}},
{name:'cache key: world, conditions, live',fn:async()=>{
  assert.equal(K('/api/world?c=1,2&x=9'),K('/api/world?x=8&c=1,2,1&s=3'));
  assert.notEqual(K('/api/world?c=1,2'),K('/api/world?c=2,1'));
  assert.equal(K('/api/world?s=3&of=36&j=1'),K('/api/world?j=2&of=36&s=3'));
  assert.equal(K('/api/conditions?icao=kjfk&faa=jfk&a=1'),K('/api/conditions?faa=JFK&icao=KJFK'));
  assert.equal(K('/api/live?iata=jfk&a=1'),K('/api/live?iata=JFK&b=2'));
  assert.equal(K('/api/live?iata=JFK&a=1').includes('&'),false)}},
{name:'cache key: uncached paths give null',fn:async()=>{assert.equal(K('/api/config'),null);assert.equal(K('/api/geo?x=1'),null)}},
];

// run alone: node tests/worker-hardening.test.mjs
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){let pass=0,fail=0;
  for(const t of tests){try{await t.fn({assert});pass++;console.log('PASS '+t.name)}catch(e){fail++;console.log('FAIL '+t.name+'\n  '+String(e&&e.stack||e).split('\n').slice(0,6).join('\n  '))}}
  console.log(`\n${pass} passed, ${fail} failed`);if(fail)process.exit(1)}
