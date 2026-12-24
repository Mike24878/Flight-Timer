// /api/pick: the one-flight endpoint behind the Claude widget. The live feed and the route files are mocked.
const mod=await import('../netlify/functions/pick.mts');
const JFK={iata:'JFK',icao:'KJFK',name:'Kennedy',location:'New York',lat:40.64,lon:-73.78},LAX={iata:'LAX',icao:'KLAX',name:'Los Angeles',location:'Los Angeles, CA',lat:33.94,lon:-118.41},ORD={iata:'ORD',icao:'KORD',name:"O'Hare",location:'Chicago',lat:41.98,lon:-87.9};
const plane=(hex,cs,lat,lon,o={})=>({hex,flight:cs,lat,lon,alt_baro:36000,gs:460,track:95,baro_rate:0,t:'B738',r:'N1',seen_pos:0,category:'A3',...o});
async function withFeed(planes,routes,fn){const f=globalThis.fetch;globalThis.fetch=async u=>{u=String(u&&u.url||u);
  if(/vrs-standing-data|raw\.githubusercontent/.test(u)){const cs=(u.match(/([A-Z0-9]+)\.json$/)||[])[1],r=routes[cs];return r?Response.json({callsign:cs,airline_code:cs.slice(0,3),number:cs.slice(3),_airports:r}):new Response('',{status:404})}
  return Response.json({now:Date.now(),ac:planes,aircraft:planes})};try{return await fn()}finally{globalThis.fetch=f}}
const get=q=>mod.default(new Request('https://x/api/pick?'+q));
export const tests=[
  {name:'picks the flight that lands closest to the wanted time, on the right leg',fn:async({assert})=>{
    const planes=[plane('aaaaa1','UAL10',40.9,-86),plane('aaaaa2','DAL20',41.2,-80),plane('aaaaa3','N123AB',41,-80),plane('aaaaa4','AAL30',41,-80,{alt_baro:'ground'})];
    await withFeed(planes,{UAL10:[LAX,ORD,JFK],DAL20:[LAX,JFK],AAL30:[LAX,JFK]},async()=>{
      const j=await (await get('min=80')).json();assert.equal(j.flights[0].hex,'aaaaa1');assert.equal(j.flights[0].from,'ORD','the second leg of LAX-ORD-JFK');assert.equal(j.flights[0].fn,'United 10');assert.equal(j.flights[0].city,'New York');
      assert.ok(Math.abs(j.flights[0].min-80)<12,j.flights[0].min);assert.ok(!j.flights.some(f=>f.hex==='aaaaa4'||f.hex==='aaaaa3'));
      const k=await (await get('min=80&not=aaaaa1')).json();assert.ok(!k.flights.some(f=>f.hex==='aaaaa1'),'"another" leaves out the last one')})}},
  {name:'tracks one plane to landing, and answers when it is out of sight',fn:async({assert})=>{
    await withFeed([plane('aaaaa1','UAL10',41.2,-80)],{},async()=>{const j=await (await get('hex=aaaaa1&to=40.64,-73.78')).json();assert.equal(j.seen,true);assert.equal(j.landed,false);assert.ok(j.min>35&&j.min<55,j.min)});
    await withFeed([plane('aaaaa1','UAL10',40.64,-73.79,{alt_baro:'ground',gs:12})],{},async()=>{const j=await (await get('hex=aaaaa1&to=40.64,-73.78')).json();assert.equal(j.landed,true);assert.equal(j.min,0)});
    await withFeed([],{},async()=>{const r=await get('hex=aaaaa1&to=40.64,-73.78');assert.equal(r.status,200);assert.equal((await r.json()).seen,false)})}},
  {name:'refuses bad input; a wrong direction or a big detour is no route',fn:async({assert})=>{
    for(const q of ['','min=5','min=9999','min=x','hex=zz&to=1,2','hex=aaaaa1','hex=aaaaa1&to=91,0'])assert.equal((await get(q)).status,400,q);
    assert.equal(mod.legFor([LAX,JFK],41,-80,275),null);assert.equal(mod.legFor([LAX,JFK],52,-95,95),null);assert.equal(mod.legFor([LAX,ORD,JFK],41.2,-80,95).o.iata,'ORD')}},
];
