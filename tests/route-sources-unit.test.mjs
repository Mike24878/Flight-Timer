// Node-only unit tests for the route sources (no browser): the observed-routes builder and the /api/routeset
// VRS fallback. Run alone with `node tests/route-sources-unit.test.mjs`; run-all also runs them.
import assert from 'node:assert/strict';import {fileURLToPath,pathToFileURL} from 'node:url';import path from 'node:path';import fs from 'node:fs';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const B=await import(pathToFileURL(path.join(HERE,'..','scripts','build-observed-routes.mjs')).href);
const RS=()=>import(pathToFileURL(path.join(HERE,'..','netlify','functions','routeset.mts')).href+'?'+Math.random());
const leg=(cs,org,dst,x={})=>({cs,org,dst,tk:true,ld:true,sus:0,oq:[0,1],dq:[0,1],...x});
// fetch mock: map of url part -> {status, body}; records the urls asked
function mockFetch(map){const asked=[];const old=globalThis.fetch;globalThis.fetch=async(u)=>{u=String(u);asked.push(u);for(const [k,v] of Object.entries(map))if(u.includes(k)){if(v instanceof Error)throw v;return new Response(v.body??'',{status:v.status||200})}return new Response('',{status:404})};return {asked,restore:()=>{globalThis.fetch=old}}}
const VRS_UAL='﻿Callsign,Code,Number,AirlineCode,AirportCodes\nUAL1,UAL,1,UAL,KSFO-WSSS\nUAL90,UAL,90,UAL,KEWR-"KORD"\n';
const VRS_K1='﻿Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nKSFO,"San Francisco International Airport, ""SFO""",KSFO,SFO,San Francisco,US,37.618999,-122.375,13\n';
const VRS_KS={'KSFO':VRS_K1};
export const tests=[
{name:'observed builder: which legs count',fn:async()=>{
  assert.equal(B.legOk(leg('AAL1014','DFW','TUS')),true);
  assert.equal(B.legOk(leg('AAL1014','DFW','DFW')),false,'same airport both ends');
  assert.equal(B.legOk(leg('AAL1014',null,'TUS')),false,'no origin');
  assert.equal(B.legOk(leg('AAL1014','DFW','TUS',{sus:2})),false,'suspect motion');
  assert.equal(B.legOk(leg('N123AB','DFW','TUS')),false,'not an airline callsign');
  assert.equal(B.legOk(leg('AAL1014','DFW','TUS',{tk:false,oq:[3500,9]})),true,'seen low near the origin');
  assert.equal(B.legOk(leg('AAL1014','DFW','TUS',{tk:false,oq:[9000,9]})),false,'only seen high near the origin');
  assert.equal(B.legOk(leg('AAL1014','DFW','TUS',{ld:false,dq:[100,40]})),false,'only seen far from the destination');
  assert.equal(B.legOk(leg('RYR28EZ','CRL','MRS')),true,'letter suffix')}},
{name:'observed builder: days counted once per day, one-off diversions dropped',fn:async()=>{
  const day=extra=>[leg('AAL1014','DFW','TUS'),leg('AAL1014','DFW','TUS'),leg('AAL1014','TUS','DFW'),...extra];
  const days=[day([]),day([]),day([]),day([]),day([leg('AAL1014','DFW','PHX')]),[leg('UAL1','SFO','SIN')]];
  const c=B.countDays(days);
  assert.deepEqual([...c.get('AAL1014')],[['DFW TUS',5],['TUS DFW',5],['DFW PHX',1]]);
  assert.deepEqual(B.keepLegs(c.get('AAL1014')),[['DFW','TUS',5],['TUS','DFW',5]],'1 day vs 5: a diversion');
  assert.deepEqual(B.keepLegs(c.get('UAL1')),[['SFO','SIN',1]],'a flight seen once is kept when it is all we have');
  assert.deepEqual(B.keepLegs(c.get('UAL1'),2),[],'--min-days 2')}},
{name:'observed builder: shards per airline with airport positions',fn:async()=>{
  const aps=[['DFW','KDFW',32.897,-97.038,'Dallas','Dallas Fort Worth International Airport','l','America/Chicago'],['TUS','KTUS',32.116,-110.941,'Tucson','Tucson International Airport','m','America/Phoenix'],['SFO','KSFO',37.619,-122.375,'San Francisco','SFO','l','']];
  const c=B.countDays([[leg('AAL1014','DFW','TUS'),leg('AAL1014','TUS','DFW'),leg('UAL1','SFO','SIN')]]);
  const {shards,index,dropAp}=B.shard(c,aps,{from:'2026-12-01',to:'2026-12-01',days:1,built:'2026-12-13'});
  assert.deepEqual(Object.keys(shards),['AAL'],'UAL1 dropped: SIN is not in the airport table');assert.equal(dropAp,1);
  assert.deepEqual(shards.AAL.r,{'1014':[['DFW','TUS',1],['TUS','DFW',1]]});
  assert.deepEqual(shards.AAL.ap.DFW,['Dallas',-97.038,32.897]);
  assert.equal(index.callsigns,1);assert.equal(index.legs,2);assert.deepEqual(index.airlines,['AAL']);assert.equal(index.licence,'ODbL-1.0');assert.match(index.attribution,/adsb\.lol contributors/)}},
{name:'committed observed table is well formed and small',fn:async()=>{
  const dir=path.join(HERE,'..','site','routes','obs'),ix=JSON.parse(fs.readFileSync(path.join(dir,'index.json'),'utf8'));
  assert.ok(ix.airlines.length>50,'airlines');assert.ok(fs.existsSync(path.join(dir,'LICENSE.md')),'ODbL notice next to the data');
  let bytes=0;for(const al of ix.airlines){const t=fs.readFileSync(path.join(dir,al+'.json'),'utf8');bytes+=t.length;assert.ok(t.length<400e3,al+' file too big');const s=JSON.parse(t);
    for(const [k,legs] of Object.entries(s.r)){assert.match(al+k,B.CS_RE);for(const [o,d,n] of legs){assert.ok(s.ap[o]&&s.ap[d],al+k+' airport');assert.ok(n>=1&&n<=ix.days)}}}
  assert.ok(bytes<4e6,`table is ${bytes} bytes`)}},
{name:'routeset fallback: VRS csv parsing and callsign normalisation',fn:async()=>{
  const m=await RS();
  assert.deepEqual(m.csvRows('h1,h2\na,"b, ""c"""\n\n'),[['a','b, "c"']]);
  assert.deepEqual(m.csvRows(VRS_UAL)[1],['UAL90','UAL','90','UAL','KEWR-KORD']);
  assert.deepEqual(m.vrsKey('AMX090'),{code:'AMX',num:'90'});assert.deepEqual(m.vrsKey('EZY00AB'),{code:'EZY',num:'0AB'});assert.deepEqual(m.vrsKey('EZY0000'),{code:'EZY',num:'0'});
  assert.equal(m.vrsKey('N123AB'),null)}},
{name:'routeset fallback: GitHub VRS answers when the adsb.lol mirror fails',fn:async()=>{
  const m=await RS();const W='﻿Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nWSSS,Singapore Changi,WSSS,SIN,Singapore,SG,1.35019,103.994003,22\n';
  const f=mockFetch({'vrs-standing-data.adsb.lol':{status:503},'routes/schema-01/U/UAL-all.csv':{body:VRS_UAL},'airports/schema-01/K/KS.csv':{body:VRS_K1},'airports/schema-01/W/WS.csv':{body:W}});
  try{const res=await m.default(new Request('http://x/api/routeset',{method:'POST',body:JSON.stringify({planes:[{callsign:'UAL1'},{callsign:'UAL0001'},{callsign:'UAL777'}]})}));
    const j=await res.json();assert.equal(j.length,2,JSON.stringify(j));
    const u=j.find(x=>x.callsign==='UAL1');assert.deepEqual(u._airports.map(a=>a.iata),['SFO','SIN']);assert.equal(u._airports[0].name,'San Francisco International Airport, "SFO"');assert.equal(u._airports[1].lon,103.994003);
    assert.ok(j.find(x=>x.callsign==='UAL0001'),'leading zeros normalised');
    assert.equal(f.asked.filter(x=>x.includes('UAL-all.csv')).length,1,'route file fetched once');
    assert.ok(f.asked.filter(x=>x.includes('vrs-standing-data')).length<=3,'mirror skipped once it failed')}finally{f.restore()}}},
{name:'routeset: the mirror answers first; a 404 there is final',fn:async()=>{
  const m=await RS();const f=mockFetch({'/routes/BA/BAW1.json':{body:JSON.stringify({callsign:'BAW1',airline_code:'BAW',number:'1',_airports:[{iata:'LHR',icao:'EGLL',name:'Heathrow',location:'London',lat:51.47,lon:-0.46},{iata:'JFK',icao:'KJFK',name:'JFK',location:'New York',lat:40.64,lon:-73.78}]})},'/routes/BA/BAW2.json':{status:404}});
  try{const j=await (await m.default(new Request('http://x/api/routeset',{method:'POST',body:JSON.stringify({planes:[{callsign:'BAW1'},{callsign:'BAW2'}]})}))).json();
    assert.deepEqual(j.map(x=>x.callsign),['BAW1']);assert.ok(!f.asked.some(x=>x.includes('githubusercontent')),'no fallback when the mirror works')}finally{f.restore()}}},
];
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){let fail=0;for(const t of tests){try{await t.fn({assert});console.log('PASS',t.name)}catch(e){fail++;console.log('FAIL',t.name,'\n ',e&&e.stack||e)}}process.exit(fail?1:0)}
