// Shared fixtures for the feature tests: a small, realistic US fleet that moves with the clock, and mocks for the
// services the app calls (our /api/*, adsbdb, airplanes.live, OpenSky, Open-Meteo). Not a test file itself.
const NM=3440.065,HR=36e5,rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
export function gcd(a,b){const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2)))*NM}
export function bearing(a,b){const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return (deg(Math.atan2(Math.sin(l2-l1)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(l2-l1)))+360)%360}
export function along(p,brg,nm){const d=nm/NM,b=rad(brg),f1=rad(p[1]),l1=rad(p[0]);const f2=Math.asin(Math.sin(f1)*Math.cos(d)+Math.cos(f1)*Math.sin(d)*Math.cos(b));
  const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(f1),Math.cos(d)-Math.sin(f1)*Math.sin(f2));return [((deg(l2)+540)%360)-180,deg(f2)]}
export function interp(a,b,t){const d=gcd(a,b)/NM;if(d<1e-9)return a;const A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d);
  const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];
  const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);
  return [deg(Math.atan2(y,x)),deg(Math.atan2(z,Math.hypot(x,y)))]}
// Airports as adsbdb describes them (real coordinates).
export const AP={
  ORD:{iata_code:'ORD',icao_code:'KORD',municipality:'Chicago',name:'Chicago O\'Hare International Airport',latitude:41.9786,longitude:-87.9048},
  SFO:{iata_code:'SFO',icao_code:'KSFO',municipality:'San Francisco',name:'San Francisco International Airport',latitude:37.6190,longitude:-122.3750},
  DEN:{iata_code:'DEN',icao_code:'KDEN',municipality:'Denver',name:'Denver International Airport',latitude:39.8617,longitude:-104.6731},
  ATL:{iata_code:'ATL',icao_code:'KATL',municipality:'Atlanta',name:'Hartsfield-Jackson Atlanta International Airport',latitude:33.6367,longitude:-84.4281},
  BOS:{iata_code:'BOS',icao_code:'KBOS',municipality:'Boston',name:'General Edward Lawrence Logan International Airport',latitude:42.3643,longitude:-71.0052},
  MDW:{iata_code:'MDW',icao_code:'KMDW',municipality:'Chicago',name:'Chicago Midway International Airport',latitude:41.7868,longitude:-87.7522},
  PHX:{iata_code:'PHX',icao_code:'KPHX',municipality:'Phoenix',name:'Phoenix Sky Harbor International Airport',latitude:33.4343,longitude:-112.0116},
};
export const ll=c=>[AP[c].longitude,AP[c].latitude];
// One plane: starts at fraction f of o→d (or parked at o when ground), flies its initial heading at gs knots from t0.
export function plane(o){const s=o.ground?ll(o.o):interp(ll(o.o),ll(o.d),o.f??.3),trk=o.ground?0:bearing(s,ll(o.d));
  return {...o,start:s,trk,t0:o.t0||Date.now()}}
export function posAt(pl,t){return pl.ground?pl.start:along(pl.start,pl.trk,pl.gs*Math.max(0,t-pl.t0)/HR)}
// packed feed row: [hex,cs,lat,lon,alt,gs,trk,rate,type,reg,seen,cat,desc,op,sq]
export function packed(pl,t=Date.now()){const q=posAt(pl,t);return [pl.hex,pl.cs,+q[1].toFixed(5),+q[0].toFixed(5),pl.ground?-1:pl.alt,pl.ground?0:pl.gs,pl.ground?null:+pl.trk.toFixed(1),pl.rate||0,pl.type,pl.reg||'',0,pl.cat||'A3','','',pl.sq||'']}
export const FLEET=()=>[
  plane({hex:'a1b2c3',cs:'UAL1234',type:'B738',reg:'N37281',o:'ORD',d:'SFO',f:.35,alt:37000,gs:460,iata:'UA1234',airline:'United Airlines'}),
  plane({hex:'a4d5e6',cs:'DAL2178',type:'A321',reg:'N391DN',o:'ATL',d:'DEN',f:.5,alt:35000,gs:470,iata:'DL2178',airline:'Delta Air Lines'}),
  plane({hex:'a7f001',cs:'SWA3456',type:'B38M',reg:'N8701Q',o:'MDW',d:'PHX',f:.04,alt:14000,gs:330,rate:2200,iata:'WN3456',airline:'Southwest Airlines'}),
  plane({hex:'a8c0de',cs:'ENY3401',type:'E75L',reg:'N201NN',o:'ORD',d:'BOS',ground:true,iata:'AA3401',airline:'Envoy Air'}),
  plane({hex:'ab1234',cs:'N123AB',type:'C25B',reg:'N123AB',o:'DEN',d:'PHX',f:.6,alt:41000,gs:410,cat:'A1'}),
];
// adsbdb's /v0/callsign answer for a fleet plane (404 for anything else)
export function adsbdbRoute(fleet,cs){const pl=fleet.find(p=>p.cs===cs&&p.o&&p.d&&p.iata);if(!pl)return {status:404,json:{response:'unknown callsign'}};
  return {json:{response:{flightroute:{callsign:cs,callsign_icao:cs,callsign_iata:pl.iata,airline:{name:pl.airline,icao:cs.slice(0,3)},origin:AP[pl.o],destination:AP[pl.d]}}}}}
// Everything the app calls. opts.traffic(url) overrides /api/traffic; opts.wind(url) answers Open-Meteo's winds-aloft request; opts.log collects /api/traffic queries.
export function mocks(fleet,opts={}){const log=opts.log||[];
  const traffic=opts.traffic||(u=>{const now=Date.now(),hex=u.searchParams.get('hex'),cs=u.searchParams.get('cs');
    const ac=fleet.filter(p=>hex?p.hex===hex:cs?p.cs===cs:true).map(p=>packed(p,now));return {ac,now:now/1000}});
  const api={'/api/traffic':(u,req)=>{log.push(u.search.slice(1));return traffic(u,req)},
    '/api/world':()=>{const now=Date.now();return {ac:(opts.world===false?[]:fleet).map(p=>packed(p,now)),now:now/1000}},
    '/api/routeset':[]};
  const ext=[
    {match:/api\.adsbdb\.com\/v0\/callsign\//,fn:u=>adsbdbRoute(fleet,decodeURIComponent(u.pathname.split('/').pop()))},
    {match:/api\.adsbdb\.com\//,status:404,json:{response:'unknown aircraft'}},
    {match:/api\.airplanes\.live\//,status:503,body:''},
    {match:/opensky-network\.org\//,status:404,body:''},
    {match:/api\.open-meteo\.com\//,fn:u=>u.searchParams.get('hourly')&&opts.wind?opts.wind(u):{}},
    {match:/(wikipedia|wikimedia)\.org/,status:404,body:''},
  ];
  return {api,ext,log}}
// Open-Meteo winds-aloft answer: speed(i, pointLL) in knots for point i, blowing straight along the route toward dest (a tailwind).
export function windAnswer(u,dest,speed){const la=u.searchParams.get('latitude').split(',').map(Number),lo=u.searchParams.get('longitude').split(',').map(Number),hrs=+u.searchParams.get('forecast_hours')||6;
  const t0=Math.floor(Date.now()/36e5)*3600,time=Array.from({length:hrs},(_,i)=>t0+i*3600);
  return la.map((lat,i)=>{const p=[lo[i],lat],dir=(bearing(p,dest)+180)%360,v=speed(i,p),h={time};
    for(const l of [300,250,200]){h['wind_speed_'+l+'hPa']=time.map(()=>v);h['wind_direction_'+l+'hPa']=time.map(()=>+dir.toFixed(1))}
    return {latitude:lat,longitude:lo[i],hourly:h}})}
// today's date in the browser's own clock, as the app writes it (YYYY-MM-DD)
export const todayIn=page=>page.evaluate(()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())});
// openApp's storage option takes full localStorage keys: ft2({log:[...]}) -> {'ft2.log':[...]}
export const ft2=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>['ft2.'+k,v]));
