// Measures route coverage of the route sources on recorded callsigns, offline (numbers in NOTES.md, "route sources").
// Usage: node scripts/route-coverage.mjs --data wip/model/data --obs DIR [--vrs DIR] [--truth f1.jsonl.gz,f2...]
//   --data   folder with adsbdb.jsonl.gz and routeset.jsonl.gz (the owner's recorded adsbdb and adsb.lol lookups) and sweeps*.jsonl.gz
//   --obs    an observed-routes folder from scripts/build-observed-routes.mjs (build it with --end before the sweep days, so no day overlaps)
//   --vrs    a checkout of github.com/vradarserver/standing-data (routes/ and airports/), optional
//   --truth  ihateflying-opendata flights files for the sweep days: legs whose takeoff and landing were both seen count as "what flew"
// Prints: share of callsigns with at least one route per source and combined (before = adsbdb + adsb.lol, after = + observed),
// and, for callsigns whose actual leg is known, the share whose source lists that leg (either direction, any leg).
import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d};
const jl=f=>zlib.gunzipSync(fs.readFileSync(f)).toString().split('\n').filter(Boolean).map(l=>JSON.parse(l));
const DATA=arg('data','wip/model/data'),OBS=arg('obs','site/routes/obs'),VRS=arg('vrs',''),TRUTH=(arg('truth','')||'').split(',').filter(Boolean);
const ad=new Map(jl(path.join(DATA,'adsbdb.jsonl.gz')).map(j=>[j.cs,j])),rs=new Map(jl(path.join(DATA,'routeset.jsonl.gz')).map(j=>[j.cs,j]));
const legs=c=>{const s=new Set();for(let i=0;i+1<c.length;i++)s.add(c[i]+'>'+c[i+1]);return s};
const src={
  adsbdb:c=>{const a=ad.get(c);return a&&a.o?new Set([a.o+'>'+a.d]):null},
  'adsb.lol':c=>{const a=rs.get(c);return a&&a.aps&&a.aps.length>1?legs(a.aps.map(x=>x[0])):null}};
if(VRS){const ia=new Map();const A=path.join(VRS,'airports/schema-01');for(const L of fs.readdirSync(A)){if(!fs.statSync(path.join(A,L)).isDirectory())continue;for(const f of fs.readdirSync(path.join(VRS,'airports/schema-01',L)))
    for(const l of fs.readFileSync(path.join(VRS,'airports/schema-01',L,f),'utf8').replace(/^﻿/,'').split('\n').slice(1)){const p=l.split(',');if(p[3])ia.set(p[0],p[3])}}
  const v=new Map();const R=path.join(VRS,'routes/schema-01');for(const L of fs.readdirSync(R)){if(!fs.statSync(path.join(R,L)).isDirectory())continue;for(const f of fs.readdirSync(path.join(R,L)))
    for(const l of fs.readFileSync(path.join(R,L,f),'utf8').replace(/^﻿/,'').split('\n').slice(1)){const p=l.trim().split(',');if(p.length>=5&&p[4])v.set(p[0],p[4].split('-').map(c=>ia.get(c)||c))}}
  src['VRS (GitHub)']=c=>{const a=v.get(c);return a&&a.length>1?legs(a):null}}
const shards=new Map();src.observed=c=>{const al=c.slice(0,3);if(!shards.has(al)){const f=path.join(OBS,al+'.json');shards.set(al,fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):null)}
  const s=shards.get(al),r=s&&s.r[c.slice(3)];return r?new Set(r.map(x=>x[0]+'>'+x[1])):null};
const S=[...ad.keys()].filter(c=>rs.has(c)).sort(),n=S.length,pc=k=>`${k}/${n} = ${(100*k/n).toFixed(1)}%`;
console.log(`sample: ${n} airline callsigns with both an adsbdb and an adsb.lol lookup recorded`);
const has=(c,names)=>names.some(s=>src[s](c));
for(const s of Object.keys(src))console.log(`  ${s}: ${pc(S.filter(c=>src[s](c)).length)}`);
const before=['adsbdb','adsb.lol'],after=[...before,'observed'];
console.log(`  BEFORE (adsbdb or adsb.lol): ${pc(S.filter(c=>has(c,before)).length)}`);
console.log(`  AFTER (+ observed): ${pc(S.filter(c=>has(c,after)).length)}`);
// Independent check with the owner's own positions: for each sample callsign seen above 20,000 ft in the sweeps, does
// any leg the source lists pass near the plane (within max(60 nm, 10% of the leg) of the great circle, between the ends)?
{const R=3440.065,v=([lo,la])=>{lo*=Math.PI/180;la*=Math.PI/180;return [Math.cos(la)*Math.cos(lo),Math.cos(la)*Math.sin(lo),Math.sin(la)]},dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
    gc=(a,b)=>Math.acos(Math.max(-1,Math.min(1,dot(v(a),v(b)))))*R,
    xt=(a,b,p)=>{const A=v(a),B=v(b),P=v(p),n=[A[1]*B[2]-A[2]*B[1],A[2]*B[0]-A[0]*B[2],A[0]*B[1]-A[1]*B[0]],nn=Math.hypot(...n)||1;return Math.abs(Math.asin(Math.max(-1,Math.min(1,dot(n,P)/nn))))*R},
    fits=(a,b,p)=>{const D=gc(a,b);return xt(a,b,p)<Math.max(60,.1*D)&&gc(a,p)<D+50&&gc(p,b)<D+50};
  const pos=new Map();for(const f of fs.readdirSync(DATA).filter(f=>/^sweeps.*\.jsonl\.gz$/.test(f)))for(const j of jl(path.join(DATA,f)))for(const a of j.ac){const c=String(a[2]||'').trim();if(ad.has(c)&&a[5]>20000)pos.set(c,[a[4],a[3]])}
  const geo={adsbdb:c=>{const a=ad.get(c);return a&&a.o&&a.oll?[[a.oll,a.dll]]:null},
    'adsb.lol':c=>{const a=rs.get(c),l=a&&a.aps;return l&&l.length>1?l.slice(1).map((x,i)=>[[l[i][1],l[i][2]],[x[1],x[2]]]):null},
    observed:c=>{src.observed(c);const s=shards.get(c.slice(0,3)),r=s&&s.r[c.slice(3)];return r?r.map(([o,d])=>[[s.ap[o][1],s.ap[o][2]],[s.ap[d][1],s.ap[d][2]]]):null}};
  console.log(`fit: ${pos.size} sample callsigns seen above 20,000 ft in the sweeps; share whose listed legs pass near the plane`);
  for(const [k,g] of Object.entries(geo)){let h=0,f=0;for(const [c,p] of pos){const L=g(c);if(!L)continue;h++;if(L.some(([a,b])=>fits(a,b,p)))f++}console.log(`  ${k}: ${f}/${h} = ${(100*f/Math.max(1,h)).toFixed(1)}%`)}
  const any=n=>[...pos].filter(([c,p])=>n.some(k=>{const L=geo[k](c);return L&&L.some(([a,b])=>fits(a,b,p))})).length;
  console.log(`  a fitting leg from any source: before ${any(['adsbdb','adsb.lol'])}/${pos.size} = ${(100*any(['adsbdb','adsb.lol'])/pos.size).toFixed(1)}%, after ${any(['adsbdb','adsb.lol','observed'])}/${pos.size} = ${(100*any(['adsbdb','adsb.lol','observed'])/pos.size).toFixed(1)}%`)}
// all recorded sweep callsigns (adsbdb not known for all of them, so VRS/adsb.lol vs observed only)
const sw=new Set();for(const f of fs.readdirSync(DATA).filter(f=>/^sweeps.*\.jsonl\.gz$/.test(f)))for(const j of jl(path.join(DATA,f)))for(const a of j.ac){const c=String(a[2]||'').trim();if(/^[A-Z]{3}\d/.test(c))sw.add(c)}
if(src['VRS (GitHub)']){const A=[...sw],m=A.length,p=k=>`${k}/${m} = ${(100*k/m).toFixed(1)}%`;
  console.log(`all ${m} recorded airline callsigns: VRS ${p(A.filter(c=>src['VRS (GitHub)'](c)).length)}, observed ${p(A.filter(c=>src.observed(c)).length)}, VRS or observed ${p(A.filter(c=>src['VRS (GitHub)'](c)||src.observed(c)).length)}`)}
if(TRUTH.length){const T=new Map();for(const f of TRUTH)for(const j of jl(f)){if(!(j.tk&&j.ld&&j.org&&j.dst&&j.org!==j.dst&&!j.sus))continue;let s=T.get(j.cs);if(!s)T.set(j.cs,s=new Set());s.add(j.org+'>'+j.dst)}
  const TS=S.filter(c=>T.has(c)),m=TS.length,p=k=>`${k}/${m} = ${(100*k/m).toFixed(1)}%`,right=(c,s)=>{const r=src[s](c);if(!r)return false;for(const k of T.get(c)){const [a,b]=k.split('>');if(r.has(k)||r.has(b+'>'+a))return true}return false};
  console.log(`right leg: ${m} sample callsigns whose takeoff and landing were both seen on the truth days`);
  for(const s of Object.keys(src)){const h=TS.filter(c=>src[s](c)).length,k=TS.filter(c=>right(c,s)).length;console.log(`  ${s}: lists the flown leg for ${p(k)} (${(100*k/Math.max(1,h)).toFixed(1)}% of the ${h} it has a route for)`)}
  console.log(`  BEFORE: ${p(TS.filter(c=>before.some(s=>right(c,s))).length)}  AFTER: ${p(TS.filter(c=>after.some(s=>right(c,s))).length)}`);
  const two=names=>TS.filter(c=>names.filter(s=>right(c,s)).length>=2).length;console.log(`  flown leg listed by 2+ sources: before ${p(two(before))}, after ${p(two(after))}`)}
