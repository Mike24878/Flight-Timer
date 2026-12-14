// Builds site/routes/obs/: an "observed routes" table, callsign -> [origin, destination, days seen], from the flights
// that adsb.lol's receivers actually saw take off and land over the last N days (default 14).
// Input: ihateflying-opendata (https://github.com/psients/ihateflying-opendata), daily flights-YYYY-MM-DD.jsonl.gz,
// a database derived from the adsb.lol globe_history archive, (c) adsb.lol contributors, ODbL 1.0.
// Output: the same licence applies to what this writes (ODbL share-alike); see site/routes/obs/LICENSE.md.
//
// Usage: node scripts/build-observed-routes.mjs [--days 14] [--end YYYY-MM-DD] [--cache DIR] [--out DIR] [--min-days 1]
//   --end    last UTC day to include (default: the newest day in the source's MANIFEST.json)
//   --cache  where downloaded day files are kept (default: $TMPDIR/ihf-cache); files are checked against the manifest's SHA-256
// Behind a proxy, run with NODE_USE_ENV_PROXY=1. Needs Node 18+ and nothing else.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import zlib from 'node:zlib';import crypto from 'node:crypto';import {fileURLToPath} from 'node:url';

const HERE=path.dirname(fileURLToPath(import.meta.url));
const SRC='https://github.com/psients/ihateflying-opendata';
const MANIFEST='https://raw.githubusercontent.com/psients/ihateflying-opendata/main/MANIFEST.json';
const fileUrl=d=>`${SRC}/releases/download/data-${d.slice(0,7)}/flights-${d}.jsonl.gz`;

// ---- pure parts (unit-tested in tests/route-sources.unit.mjs) ----
export const CS_RE=/^[A-Z]{3}\d[A-Z0-9]{0,4}$/;
// an end of the leg we trust: the takeoff/landing itself was seen, or the plane was seen low and close to that airport
const nearOk=q=>Array.isArray(q)&&q[0]<=4000&&q[1]<=15;
export function legOk(j){if(!j||!CS_RE.test(j.cs||'')||!j.org||!j.dst||j.org===j.dst||j.sus)return false;
  return (j.tk===true||nearOk(j.oq))&&(j.ld===true||nearOk(j.dq))}
// days: {date: [leg,...]} -> Map(cs -> Map('ORG DST' -> days seen))
export function countDays(days){const m=new Map();
  for(const legs of days){const seen=new Set();
    for(const j of legs){if(!legOk(j))continue;const k=j.cs+' '+j.org+' '+j.dst;if(seen.has(k))continue;seen.add(k);
      let c=m.get(j.cs);if(!c)m.set(j.cs,c=new Map());const p=j.org+' '+j.dst;c.set(p,(c.get(p)||0)+1)}}
  return m}
// Keep the legs a callsign really flies: drop one-off pairs (a diversion, a swapped aircraft) when the same callsign
// has a regular route that was seen at least 4 times as often. Legs come out most-seen first.
export function keepLegs(pairs,minDays=1){const l=[...pairs].map(([p,n])=>[...p.split(' '),n]);const top=Math.max(0,...l.map(x=>x[2]));
  return l.filter(x=>x[2]>=minDays&&x[2]*4>=top).sort((a,b)=>b[2]-a[2]||(a[0]+a[1]<b[0]+b[1]?-1:1))}
// airports: [[iata, icao, lat, lon, city, ...]] (site/airports.json) -> shards {AAL: {...}} plus an index
export function shard(counts,airports,meta,minDays=1){const AP=new Map(airports.map(a=>[a[0],a]));const out={};let legs=0,dropAp=0;
  for(const [cs,pairs] of counts){let k=keepLegs(pairs,minDays).filter(x=>AP.has(x[0])&&AP.has(x[1])||(dropAp++,false));if(!k.length)continue;
    const al=cs.slice(0,3),s=out[al]||(out[al]={v:1,src:'observed',from:meta.from,to:meta.to,ap:{},r:{}});
    for(const x of k)for(const c of [x[0],x[1]])if(!s.ap[c]){const a=AP.get(c);s.ap[c]=[a[4]||a[5]||c,+(+a[3]).toFixed(3),+(+a[2]).toFixed(3)]}
    s.r[cs.slice(3)]=k;legs+=k.length}
  const index={v:1,src:'observed',from:meta.from,to:meta.to,built:meta.built,days:meta.days,airlines:Object.keys(out).sort(),callsigns:Object.values(out).reduce((n,s)=>n+Object.keys(s.r).length,0),legs,
    licence:'ODbL-1.0',attribution:'Contains information from adsb.lol, (c) adsb.lol contributors, ODbL 1.0, via ihateflying-opendata.'};
  return {shards:out,index,dropAp}}

// ---- I/O ----
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d};
async function get(url){for(let t=0;t<4;t++){try{const r=await fetch(url,{headers:{'user-agent':'flight-timer-build'}});if(r.ok)return Buffer.from(await r.arrayBuffer());if(r.status===404)return null;throw new Error(url+' '+r.status)}catch(e){if(t===3)throw e;await new Promise(r=>setTimeout(r,2000*(t+1)))}}}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
  const N=+arg('days',14),cache=arg('cache',path.join(os.tmpdir(),'ihf-cache')),out=path.resolve(arg('out',path.join(HERE,'..','site','routes','obs'))),minDays=+arg('min-days',1);
  fs.mkdirSync(cache,{recursive:true});
  const man=JSON.parse((await get(MANIFEST)).toString()).days,all=Object.keys(man).sort();
  const end=arg('end',all[all.length-1]),win=all.filter(d=>d<=end).slice(-N);if(!win.length)throw new Error('no days up to '+end);
  const days=[];
  for(const d of win){const fn=`flights-${d}.jsonl.gz`,want=man[d].sha256&&man[d].sha256[fn],p=path.join(cache,fn);
    let b=fs.existsSync(p)?fs.readFileSync(p):null;if(!b||want&&sha(b)!==want){b=await get(fileUrl(d));if(!b){console.warn('missing',d);continue}if(want&&sha(b)!==want)throw new Error('sha256 mismatch '+d);fs.writeFileSync(p,b)}
    days.push(zlib.gunzipSync(b).toString().split('\n').filter(Boolean).map(l=>JSON.parse(l)));console.log(d,days[days.length-1].length,'legs')}
  const airports=JSON.parse(fs.readFileSync(path.join(HERE,'..','site','airports.json'),'utf8'));
  const meta={from:win[0],to:win[win.length-1],days:days.length,built:new Date().toISOString().slice(0,10)};
  const {shards,index,dropAp}=shard(countDays(days),airports,meta,minDays);
  fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});let bytes=0;
  for(const [al,s] of Object.entries(shards)){const t=JSON.stringify(s);bytes+=t.length;fs.writeFileSync(path.join(out,al+'.json'),t)}
  fs.writeFileSync(path.join(out,'index.json'),JSON.stringify(index));
  fs.writeFileSync(path.join(out,'LICENSE.md'),LICENCE(meta));
  console.log(JSON.stringify({...index,airlines:index.airlines.length,legsDroppedNoAirport:dropAp,bytes}))}
const LICENCE=m=>`# Observed routes (site/routes/obs/)

Callsign -> origin/destination legs that adsb.lol's receivers saw flown between ${m.from} and ${m.to} (UTC),
with the number of days each leg was seen. Built ${m.built} by \`scripts/build-observed-routes.mjs\` from
ihateflying-opendata (${SRC}) daily flight files.

Contains information from adsb.lol (https://adsb.lol), (c) adsb.lol contributors, which is made available under the
Open Database License (ODbL) 1.0. The upstream files are a derived database published under ODbL 1.0 by
ihateflying-opendata. Airport positions: OurAirports (public domain), via site/airports.json.

This derived database (every .json file in this folder) is made available under the Open Database License (ODbL) 1.0:
https://opendatacommons.org/licenses/odbl/1-0/ . Any rights in individual contents of the database are licensed under
the Database Contents License: https://opendatacommons.org/licenses/dbcl/1-0/

Files: index.json (window, counts, airline list), <AIRLINE ICAO>.json: {from, to, ap: {IATA: [city, lon, lat]},
r: {flight part of the callsign: [[origin IATA, destination IATA, days seen], ...]}}.
`;
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e);process.exit(1)});
