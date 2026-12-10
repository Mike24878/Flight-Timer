// Timetable support for Flight Timer: airport table (IANA time zones), CSV schedule parsing,
// DST-correct departure/arrival instants, and the flight-phase model used for simulated flights.
// Exposes window.SCHED.
(function(){
// ---------- reference data ----------
const SAMPLE=`Departs,Arrives,Flight #,Dept. Time,Arrival Time,Equipment,Classification,Airline
AKL,SFO,916,15:30,6:40,777,WB,UA
AMS,EWR,71,9:15,11:55,764,WB,UA
AMS,IAD,947,12:00,15:00,764,WB,UA
AMS,IAH,21,10:20,14:10,777,WB,UA
AMS,ORD,908,11:00,13:20,764,WB,UA
BCN,EWR,121,10:40,13:50,764,WB,UA
BOM,EWR,49,0:10,5:40,777,WB,UA
BOS,SFO,2400,18:20,21:45,777,WB,UA
BRU,EWR,998,10:00,12:25,777,WB,UA
BRU,IAD,951,11:55,14:35,777,WB,UA
BRU,ORD,973,11:05,13:30,764,WB,UA
CDG,EWR,56,9:25,12:10,763,WB,UA
CDG,IAD,914,12:05,14:55,777,WB,UA
CDG,ORD,986,11:00,13:25,777,WB,UA
CDG,SFO,989,10:05,13:00,777,WB,UA
DEN,HNL,328,11:45,15:18,777,WB,UA
DEN,NRT,143,12:35,15:30,787,WB,UA
EWR,AMS,70,17:55,7:30,764,WB,UA
EWR,BCN,120,19:15,8:55,764,WB,UA
EWR,BOM,48,20:10,21:40,777,WB,UA
EWR,BRU,999,18:20,7:45,777,WB,UA
EWR,CDG,57,18:20,7:45,763,WB,UA
EWR,FRA,960,19:50,9:40,777,WB,UA
EWR,GVA,956,17:55,7:45,763,WB,UA
EWR,HAM,864,17:45,7:40,763,WB,UA
EWR,HKG,179,15:05,20:00,777,WB,UA
EWR,HNL,15,9:10,14:23,764,WB,UA
EWR,LHR,14,19:00,7:10,763,WB,UA
EWR,LHR,110,18:00,6:20,763,WB,UA
EWR,LHR,924,20:30,8:40,763,WB,UA
EWR,LHR,17,9:00,21:20,763,WB,UA
EWR,LHR,940,22:00,10:10,763,WB,UA
EWR,LIM,1065,14:30,21:15,752,NB,UA
EWR,LIS,64,20:25,8:10,752,NB,UA
EWR,MAD,51,19:40,9:15,764,WB,UA
EWR,MUC,30,17:50,7:55,764,WB,UA
EWR,NRT,79,11:05,13:55,777,WB,UA
EWR,TLV,84,16:45,10:15,777,WB,UA
EWR,TLV,90,22:50,16:20,777,WB,UA
EWR,ZRH,134,18:25,8:15,763,WB,UA
FRA,EWR,961,11:20,14:00,777,WB,UA
FRA,IAD,933,17:10,20:05,777,WB,UA
FRA,IAH,47,13:55,18:05,777,WB,UA
FRA,ORD,945,8:30,10:50,777,WB,UA
FRA,ORD,906,12:45,15:05,763,WB,UA
FRA,SFO,59,13:55,16:25,747,WB,UA
FRA,SFO,927,17:25,19:55,777,WB,UA
GVA,EWR,957,9:20,12:15,763,WB,UA
GVA,IAD,975,12:00,15:05,763,WB,UA
HAM,EWR,865,9:00,11:45,763,WB,UA
HKG,EWR,180,10:25,14:05,777,WB,UA
HKG,ORD,896,11:40,13:25,777,WB,UA
HKG,SFO,862,11:15,8:40,747,WB,UA
HKG,SFO,870,14:00,11:20,747,WB,UA
HND,SFO,876,0:05,17:15,777,WB,UA
HNL,DEN,329,21:20,6:09,777,WB,UA
HNL,EWR,14,16:20,6:55,764,WB,UA
HNL,GUM,201,14:35,18:05,777,WB,UA
HNL,IAH,200,18:55,7:25,777,WB,UA
HNL,LAX,1230,7:00,15:26,777,WB,UA
HNL,ORD,2,17:05,5:54,777,WB,UA
HNL,SFO,72,7:10,15:10,777,WB,UA
HNL,SFO,300,13:30,21:30,777,WB,UA
HNL,SFO,396,22:55,6:55,777,WB,UA
IAD,AMS,946,17:40,7:15,764,WB,UA
IAD,BRU,950,17:55,7:40,777,WB,UA
IAD,CDG,915,17:20,6:55,777,WB,UA
IAD,DXB,976,22:10,19:10,777,WB,UA
IAD,FRA,932,22:05,12:15,777,WB,UA
IAD,GVA,974,17:45,7:50,763,WB,UA
IAD,KWI,982,21:05,17:05,777,WB,UA
IAD,LHR,918,18:20,6:40,777,WB,UA
IAD,LHR,922,22:05,10:25,752,NB,UA
IAD,LHR,122,8:50,21:05,752,NB,UA
IAD,MUC,106,17:35,7:55,764,WB,UA
IAD,NRT,803,12:20,15:25,777,WB,UA
IAD,PEK,897,12:20,13:55,777,WB,UA
IAD,ZRH,936,17:40,7:50,763,WB,UA
IAH,AMS,20,16:05,8:35,777,WB,UA
IAH,EZE,819,21:15,9:45,777,WB,UA
IAH,FRA,46,16:10,8:50,777,WB,UA
IAH,GRU,62,21:00,9:35,763,WB,UA
IAH,HNL,201,9:40,13:17,777,WB,UA
IAH,LHR,5,20:45,11:45,777,WB,UA
IAH,LHR,4,15:40,6:50,763,WB,UA
IAH,LIM,854,16:05,22:35,763,WB,UA
IAH,LOS,142,16:50,11:05,787,WB,UA
IAH,NRT,7,10:55,14:40,777,WB,UA
IAH,GIG,129,21:00,9:45,763,WB,UA
KWI,IAD,981,0:50,6:50,777,WB,UA
LAS,ORD,556,12:43,18:18,320,NB,UA
LAX,HNL,1231,9:00,11:51,777,WB,UA
LAX,LHR,934,17:55,12:30,777,WB,UA
LAX,MEL,98,21:25,7:15,787,WB,UA
LAX,NRT,32,11:25,15:00,777,WB,UA
LAX,PVG,878,12:45,18:15,777,WB,UA
LAX,SYD,839,22:40,7:25,747,WB,UA
LHR,EWR,15,12:00,15:00,763,WB,UA
LHR,EWR,111,8:40,11:45,763,WB,UA
LHR,EWR,925,16:20,19:30,763,WB,UA
LHR,EWR,16,8:00,11:10,763,WB,UA
LHR,EWR,941,13:30,16:45,763,WB,UA
LHR,IAD,919,12:20,15:25,777,WB,UA
LHR,IAD,923,7:30,10:55,752,NB,UA
LHR,IAD,123,10:25,13:50,752,NB,UA
LHR,IAH,34,9:30,13:45,777,WB,UA
LHR,IAH,4,11:40,16:00,763,WB,UA
LHR,LAX,935,10:30,13:45,777,WB,UA
LHR,ORD,959,15:30,18:15,763,WB,UA
LHR,ORD,929,7:45,10:20,763,WB,UA
LHR,ORD,931,14:00,16:50,777,WB,UA
LHR,SFO,900,10:30,13:35,747,WB,UA
LHR,SFO,930,13:30,16:35,747,WB,UA
LIM,EWR,1064,23:45,8:40,752,NB,UA
LIM,IAH,855,1:20,8:00,763,WB,UA
LIS,EWR,65,10:45,13:50,752,NB,UA
MAD,EWR,50,11:15,13:50,764,WB,UA
MEL,LAX,99,10:15,6:50,787,WB,UA
MUC,EWR,31,9:30,12:50,764,WB,UA
MUC,IAD,107,11:55,15:20,764,WB,UA
MUC,ORD,907,12:45,15:15,777,WB,UA
NRT,DEN,142,17:25,13:00,787,WB,UA
NRT,EWR,78,17:35,17:20,777,WB,UA
NRT,HNL,902,19:15,7:40,777,WB,UA
NRT,IAD,804,16:00,15:35,777,WB,UA
NRT,IAH,6,17:55,15:55,777,WB,UA
NRT,LAX,33,17:55,11:40,777,WB,UA
NRT,ORD,882,17:45,15:20,747,WB,UA
NRT,SEA,876,17:30,10:55,777,WB,UA
NRT,SFO,838,18:10,11:20,747,WB,UA
ORD,AMS,909,18:05,9:20,764,WB,UA
ORD,BRU,972,17:55,9:15,764,WB,UA
ORD,CDG,987,17:25,8:45,777,WB,UA
ORD,FRA,944,14:20,9:50,777,WB,UA
ORD,FRA,905,18:15,9:50,763,WB,UA
ORD,HKG,895,13:25,18:05,777,WB,UA
ORD,HNL,1,10:15,14:20,777,WB,UA
ORD,LHR,958,16:35,6:25,763,WB,UA
ORD,LHR,928,18:00,7:55,763,WB,UA
ORD,LHR,931,21:10,11:00,777,WB,UA
ORD,MUC,906,18:25,10:15,777,WB,UA
ORD,NRT,881,12:25,15:40,747,WB,UA
ORD,PEK,851,12:35,15:15,777,WB,UA
ORD,PVG,835,10:35,14:50,777,WB,UA
ORD,GRU,845,21:30,11:00,777,WB,UA
ORD,SFO,363,6:15,8:45,752,NB,UA
PEK,IAD,898,18:25,19:05,777,WB,UA
PEK,ORD,850,16:55,16:35,777,WB,UA
PEK,SFO,889,12:00,8:25,747,WB,UA
PEK,SFO,850,16:10,12:40,747,WB,UA
PVG,LAX,879,20:10,16:50,777,WB,UA
PVG,ORD,836,17:00,17:45,777,WB,UA
PVG,SFO,858,12:15,8:10,747,WB,UA
SFO,AKL,917,22:45,8:55,777,WB,UA
SFO,BOS,2400,8:30,17:06,777,WB,UA
SFO,CDG,990,14:25,10:10,763,WB,UA
SFO,FRA,58,13:55,9:40,747,WB,UA
SFO,FRA,926,18:55,14:45,777,WB,UA
SFO,HKG,869,13:00,18:50,747,WB,UA
SFO,HKG,861,12:20,18:10,747,WB,UA
SFO,HND,875,18:35,22:20,777,WB,UA
SFO,HNL,73,9:05,11:32,777,WB,UA
SFO,HNL,301,17:00,19:27,777,WB,UA
SFO,HNL,395,14:35,17:02,777,WB,UA
SFO,LHR,901,12:40,7:05,747,WB,UA
SFO,LHR,930,19:15,13:40,747,WB,UA
SFO,NRT,837,11:35,15:00,747,WB,UA
SFO,ORD,606,13:00,19:04,752,NB,UA
SFO,PEK,888,11:30,14:40,747,WB,UA
SFO,PEK,849,14:50,18:00,747,WB,UA
SFO,PVG,857,13:20,17:45,747,WB,UA
SFO,SYD,863,22:35,7:55,747,WB,UA
SFO,TPE,871,11:55,16:50,777,WB,UA
SFO,KIX,885,11:05,15:00,777,WB,UA
SIN,HKG,896,6:00,9:50,777,WB,UA
SIN,NRT,804,6:10,14:00,777,WB,UA
SYD,LAX,840,9:30,6:00,747,WB,UA
SYD,SFO,870,14:05,9:20,747,WB,UA
TPE,SFO,872,12:20,8:20,777,WB,UA
KIX,SFO,886,16:50,9:50,777,WB,UA
ZRH,EWR,135,10:20,13:30,763,WB,UA
ZRH,IAD,937,11:55,15:15,763,WB,UA
YUL,IAD,4959,13:00,15:07,XMJ,UX,UA
YUL,IAD,4940,19:31,21:38,XMJ,UX,UA
YUL,ORD,3519,6:45,8:41,E7F,UX,UA
YUL,ORD,4745,10:00,12:01,XR4,UX,UA
YUL,ORD,5631,10:00,11:56,E75,UX,UA
YUL,ORD,3564,16:49,18:45,E7F,UX,UA
YVR,DEN,5979,7:45,11:41,E75,UX,UA
YVR,DEN,5307,15:00,18:56,E75,UX,UA
YVR,LAX,5547,14:40,17:53,E75,UX,UA
YVR,SFO,5615,11:39,14:10,CR7,UX,UA
YVR,SFO,5800,13:54,16:18,CR7,UX,UA
YWG,DEN,5974,8:55,10:29,CRJ,UX,UA
YWG,DEN,5928,13:00,14:34,CRJ,UX,UA
YWG,ORD,5960,6:00,8:19,CRJ,UX,UA
YWG,ORD,5844,11:20,13:39,CRJ,UX,UA
YWG,ORD,5670,16:15,18:34,CRJ,UX,UA`;

// code: [IANA zone, lat, lon, city]
const AP={
EWR:["America/New_York",40.692,-74.169,"Newark"],JFK:["America/New_York",40.640,-73.779,"New York"],LGA:["America/New_York",40.777,-73.873,"New York"],
IAD:["America/New_York",38.953,-77.456,"Washington"],DCA:["America/New_York",38.852,-77.038,"Washington"],BWI:["America/New_York",39.177,-76.668,"Baltimore"],
BOS:["America/New_York",42.366,-71.010,"Boston"],PHL:["America/New_York",39.872,-75.241,"Philadelphia"],MCO:["America/New_York",28.429,-81.309,"Orlando"],
MIA:["America/New_York",25.793,-80.291,"Miami"],FLL:["America/New_York",26.072,-80.153,"Fort Lauderdale"],TPA:["America/New_York",27.976,-82.533,"Tampa"],
ATL:["America/New_York",33.641,-84.428,"Atlanta"],CLT:["America/New_York",35.214,-80.943,"Charlotte"],DTW:["America/Detroit",42.212,-83.353,"Detroit"],
YYZ:["America/Toronto",43.678,-79.625,"Toronto"],YUL:["America/Toronto",45.470,-73.741,"Montréal"],YOW:["America/Toronto",45.322,-75.667,"Ottawa"],
ORD:["America/Chicago",41.978,-87.905,"Chicago"],IAH:["America/Chicago",29.984,-95.341,"Houston"],DFW:["America/Chicago",32.900,-97.040,"Dallas"],
AUS:["America/Chicago",30.197,-97.666,"Austin"],BNA:["America/Chicago",36.124,-86.678,"Nashville"],MSP:["America/Chicago",44.885,-93.222,"Minneapolis"],
STL:["America/Chicago",38.749,-90.370,"St. Louis"],MSY:["America/Chicago",29.993,-90.258,"New Orleans"],MEX:["America/Mexico_City",19.436,-99.072,"Mexico City"],
CUN:["America/Cancun",21.037,-86.877,"Cancún"],YWG:["America/Winnipeg",49.910,-97.240,"Winnipeg"],DEN:["America/Denver",39.856,-104.674,"Denver"],
SLC:["America/Denver",40.790,-111.978,"Salt Lake City"],PHX:["America/Phoenix",33.437,-112.008,"Phoenix"],YYC:["America/Edmonton",51.131,-114.010,"Calgary"],
LAX:["America/Los_Angeles",33.942,-118.408,"Los Angeles"],SFO:["America/Los_Angeles",37.619,-122.375,"San Francisco"],SEA:["America/Los_Angeles",47.450,-122.309,"Seattle"],
PDX:["America/Los_Angeles",45.589,-122.597,"Portland"],LAS:["America/Los_Angeles",36.084,-115.154,"Las Vegas"],SAN:["America/Los_Angeles",32.734,-117.190,"San Diego"],
YVR:["America/Vancouver",49.195,-123.184,"Vancouver"],ANC:["America/Anchorage",61.174,-149.996,"Anchorage"],HNL:["Pacific/Honolulu",21.319,-157.922,"Honolulu"],
OGG:["Pacific/Honolulu",20.899,-156.430,"Maui"],KOA:["Pacific/Honolulu",19.739,-156.046,"Kona"],LIH:["Pacific/Honolulu",21.976,-159.339,"Lihue"],
GUM:["Pacific/Guam",13.484,144.796,"Guam"],GRU:["America/Sao_Paulo",-23.436,-46.473,"São Paulo"],GIG:["America/Sao_Paulo",-22.810,-43.251,"Rio de Janeiro"],
EZE:["America/Argentina/Buenos_Aires",-34.822,-58.536,"Buenos Aires"],SCL:["America/Santiago",-33.393,-70.786,"Santiago"],LIM:["America/Lima",-12.022,-77.114,"Lima"],
BOG:["America/Bogota",4.702,-74.147,"Bogotá"],LHR:["Europe/London",51.470,-0.454,"London"],EDI:["Europe/London",55.950,-3.373,"Edinburgh"],
DUB:["Europe/Dublin",53.421,-6.270,"Dublin"],LIS:["Europe/Lisbon",38.774,-9.134,"Lisbon"],FRA:["Europe/Berlin",50.033,8.571,"Frankfurt"],
MUC:["Europe/Berlin",48.354,11.786,"Munich"],HAM:["Europe/Berlin",53.630,9.988,"Hamburg"],AMS:["Europe/Amsterdam",52.310,4.768,"Amsterdam"],
CDG:["Europe/Paris",49.010,2.548,"Paris"],BRU:["Europe/Brussels",50.901,4.484,"Brussels"],ZRH:["Europe/Zurich",47.465,8.549,"Zurich"],
GVA:["Europe/Zurich",46.238,6.109,"Geneva"],FCO:["Europe/Rome",41.800,12.239,"Rome"],MXP:["Europe/Rome",45.630,8.723,"Milan"],
MAD:["Europe/Madrid",40.472,-3.561,"Madrid"],BCN:["Europe/Madrid",41.297,2.078,"Barcelona"],CPH:["Europe/Copenhagen",55.618,12.656,"Copenhagen"],
ARN:["Europe/Stockholm",59.652,17.919,"Stockholm"],OSL:["Europe/Oslo",60.194,11.100,"Oslo"],TLV:["Asia/Jerusalem",32.011,34.887,"Tel Aviv"],
KWI:["Asia/Kuwait",29.227,47.969,"Kuwait City"],DXB:["Asia/Dubai",25.253,55.366,"Dubai"],BOM:["Asia/Kolkata",19.089,72.868,"Mumbai"],
DEL:["Asia/Kolkata",28.556,77.100,"Delhi"],SIN:["Asia/Singapore",1.364,103.991,"Singapore"],HKG:["Asia/Hong_Kong",22.308,113.918,"Hong Kong"],
PEK:["Asia/Shanghai",40.080,116.585,"Beijing"],PVG:["Asia/Shanghai",31.143,121.805,"Shanghai"],TPE:["Asia/Taipei",25.080,121.233,"Taipei"],
ICN:["Asia/Seoul",37.460,126.441,"Seoul"],NRT:["Asia/Tokyo",35.765,140.386,"Tokyo"],HND:["Asia/Tokyo",35.552,139.780,"Tokyo"],
KIX:["Asia/Tokyo",34.427,135.244,"Osaka"],SYD:["Australia/Sydney",-33.946,151.177,"Sydney"],MEL:["Australia/Melbourne",-37.669,144.841,"Melbourne"],
BNE:["Australia/Brisbane",-27.384,153.117,"Brisbane"],AKL:["Pacific/Auckland",-37.008,174.792,"Auckland"],LOS:["Africa/Lagos",6.577,3.321,"Lagos"]
};
const AC={
'777':['Boeing 777','WB'],'772':['Boeing 777-200','WB'],'77W':['Boeing 777-300ER','WB'],'787':['Boeing 787 Dreamliner','WB'],'788':['Boeing 787-8','WB'],
'789':['Boeing 787-9','WB'],'78J':['Boeing 787-10','WB'],'764':['Boeing 767-400ER','WB'],'763':['Boeing 767-300ER','WB'],'747':['Boeing 747-400','WB'],
'752':['Boeing 757-200','NB'],'753':['Boeing 757-300','NB'],'738':['Boeing 737-800','NB'],'739':['Boeing 737-900','NB'],'7M9':['Boeing 737 MAX 9','NB'],
'320':['Airbus A320','NB'],'319':['Airbus A319','NB'],'321':['Airbus A321','NB'],'E75':['Embraer 175','UX'],'E7F':['Embraer 175','UX'],
'CR7':['Bombardier CRJ700','UX'],'CRJ':['Bombardier CRJ200','UX'],'CR2':['Bombardier CRJ200','UX'],'XMJ':['Regional jet','UX'],'XR4':['Regional jet','UX']
};
const CLS={UX:['Short haul','United Express',33000],NB:['Medium haul','Narrowbody',35000],WB:['Long haul','Widebody',37000]};
const NM=3440.065,MIN=6e4,HR=36e5,DAY=864e5;

// ---------- time zones (DST-correct via Intl) ----------
const fmts={};
const fmt=tz=>fmts[tz]||(fmts[tz]=new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'}));
const parts=(tz,ms)=>{const o={};for(const p of fmt(tz).formatToParts(new Date(ms)))o[p.type]=+p.value;return o};
const offset=(tz,ms)=>{const o=parts(tz,ms);return Date.UTC(o.year,o.month-1,o.day,o.hour%24,o.minute,o.second)-Math.floor(ms/1000)*1000};
const zoned=(y,m,d,h,mi,tz)=>{const g=Date.UTC(y,m,d,h,mi);let t=g-offset(tz,g);const o2=offset(tz,t);if(g-o2!==t)t=g-o2;return t};
const hm=s=>{const m=/^(\d{1,2}):(\d{2})/.exec(s||'');return m&&+m[1]<24&&+m[2]<60?[+m[1],+m[2]]:null};

// One flight, every concrete departure near `now`: [{dep,arr}]
function instances(f,now,days){
  const out=[],a=AP[f.from],b=AP[f.to],o=parts(a[0],now);
  for(const di of days){
    const y=o.year,m=o.month-1,d=o.day+di,dep=zoned(y,m,d,f.dh[0],f.dh[1],a[0]);
    for(const k of [-1,0,1,2]){
      const arr=zoned(y,m,d+k,f.ah[0],f.ah[1],b[0]),dur=arr-dep;
      if(dur>=20*MIN&&dur<=20*HR){out.push({dep,arr});break}
    }
  }
  return out;
}

// ---------- schedule parsing ----------
function splitLine(l){const r=[];let cur='',q=false;for(const ch of l){if(ch==='"')q=!q;else if(ch===','&&!q){r.push(cur);cur=''}else cur+=ch}r.push(cur);return r.map(s=>s.trim())}
const pick=(h,names)=>h.findIndex(x=>names.includes(x.toLowerCase().replace(/[^a-z#]/g,'')));
function parseCSV(text){
  const lines=text.replace(/^﻿/,'').split(/\r?\n/).filter(l=>l.trim());
  if(lines.length<2)throw new Error('The file has no rows.');
  const h=splitLine(lines[0]);
  const ix={from:pick(h,['departs','from','origin','dep']),to:pick(h,['arrives','to','destination','dest','arr']),fn:pick(h,['flight#','flight','flightno','flightnumber']),
    dt:pick(h,['depttime','departuretime','deptime','std']),at:pick(h,['arrivaltime','arrtime','sta']),eq:pick(h,['equipment','aircraft','type']),cl:pick(h,['classification','class','category'])};
  const miss=['from','to','fn','dt','at'].filter(k=>ix[k]<0);
  if(miss.length)throw new Error('Missing columns. Expected: Departs, Arrives, Flight #, Dept. Time, Arrival Time.');
  const ok=[],bad=new Set();let badTime=0;
  for(const l of lines.slice(1)){
    const v=splitLine(l),from=(v[ix.from]||'').toUpperCase(),to=(v[ix.to]||'').toUpperCase(),dh=hm(v[ix.dt]),ah=hm(v[ix.at]);
    if(!dh||!ah){badTime++;continue}
    if(!AP[from]||!AP[to]){if(!AP[from])bad.add(from);if(!AP[to])bad.add(to);continue}
    const eq=(v[ix.eq]||'').toUpperCase(),num=(v[ix.fn]||'').replace(/\s+/g,'').toUpperCase();
    let cls=ix.cl>=0?(v[ix.cl]||'').toUpperCase():'';
    if(!CLS[cls])cls=(AC[eq]||[])[1]||'NB';
    ok.push({fn:/^\d+$/.test(num)?'UA'+num:num,from,to,dh,ah,dt:v[ix.dt],at:v[ix.at],eq,cls});
  }
  if(!ok.length)throw new Error('No usable rows found.');
  return {rows:ok,bad:[...bad].filter(Boolean),badTime};
}

// ---------- flight model ----------
const rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
const ll=c=>[AP[c][2],AP[c][1]];
const gcd=(a,b)=>{const[l1,p1]=a.map(rad),[l2,p2]=b.map(rad);return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2)))*NM};
const interp=(a,b,t)=>{const d=gcd(a,b)/NM;if(d<1e-9)return a;const A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d),[l1,p1]=a.map(rad),[l2,p2]=b.map(rad);const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);return [deg(Math.atan2(y,x)),deg(Math.atan2(z,Math.hypot(x,y)))]};
function model(f,dep,arr,sim){
  const T=arr-dep,A=ll(f.from),B=ll(f.to),D=gcd(A,B),ux=f.cls==='UX';
  const tOut=Math.min(15*MIN,.08*T),tIn=Math.min(8*MIN,.05*T),air=T-tOut-tIn;
  let cl=ux?17*MIN:22*MIN,de=ux?22*MIN:30*MIN;
  if(cl+de>.6*air){const s=.6*air/(cl+de);cl*=s;de*=s}
  const cr=air-cl-de,V=D/(.65*cl+cr+.7*de),alt=CLS[f.cls][2];
  return {f,dep,arr,T,A,B,D,tOut,tIn,cl,cr,de,V,alt,sim,key:f.fn+f.from+f.to+f.dt};
}
function state(m,now){
  const e=now-m.dep;let dist=0,gs=0,alt=0,ph;
  if(e<0)ph='At gate';
  else if(e<m.tOut)ph='Taxi out';
  else if(e<m.tOut+m.cl){const x=(e-m.tOut)/m.cl;dist=m.V*m.cl*(.3*x+.35*x*x);gs=m.V*(.3+.7*x);alt=m.alt*(1-(1-x)**2);ph='Climb'}
  else if(e<m.tOut+m.cl+m.cr){const t=e-m.tOut-m.cl;dist=m.V*(.65*m.cl+t);gs=m.V;ph='Cruise';
    alt=m.cr>6*HR?m.alt-2000+2000*Math.min(2,Math.floor(3*t/m.cr)):m.alt}
  else if(e<m.T-m.tIn){const x=(e-m.tOut-m.cl-m.cr)/m.de;dist=m.V*(.65*m.cl+m.cr+m.de*(x-.3*x*x));gs=m.V*(1-.6*x);alt=m.alt*(1-x);ph='Descent'}
  else if(e<m.T){dist=m.D;ph='Taxi in'}
  else{dist=m.D;ph='Arrived'}
  dist=Math.min(dist,m.D);
  const fr=m.D?dist/m.D:0,pos=interp(m.A,m.B,fr);
  return {ph,dist,gs:gs*HR,alt:Math.round(alt/100)*100,fr,pos,left:Math.max(0,m.arr-now),pct:Math.min(1,Math.max(0,e/m.T))};
}
const TZX={LGW:'Europe/London',STN:'Europe/London',LTN:'Europe/London',LCY:'Europe/London',MAN:'Europe/London',BHX:'Europe/London',GLA:'Europe/London',BRS:'Europe/London',NCL:'Europe/London',ORY:'Europe/Paris',NCE:'Europe/Paris',LYS:'Europe/Paris',MRS:'Europe/Paris',TLS:'Europe/Paris',BOD:'Europe/Paris',NTE:'Europe/Paris',TXL:'Europe/Berlin',BER:'Europe/Berlin',DUS:'Europe/Berlin',CGN:'Europe/Berlin',STR:'Europe/Berlin',HAJ:'Europe/Berlin',NUE:'Europe/Berlin',LEJ:'Europe/Berlin',PMI:'Europe/Madrid',AGP:'Europe/Madrid',ALC:'Europe/Madrid',VLC:'Europe/Madrid',SVQ:'Europe/Madrid',BIO:'Europe/Madrid',LPA:'Atlantic/Canary',TFS:'Atlantic/Canary',ACE:'Atlantic/Canary',LIN:'Europe/Rome',BGY:'Europe/Rome',VCE:'Europe/Rome',NAP:'Europe/Rome',CTA:'Europe/Rome',BLQ:'Europe/Rome',PSA:'Europe/Rome',EIN:'Europe/Amsterdam',RTM:'Europe/Amsterdam',VIE:'Europe/Vienna',PRG:'Europe/Prague',WAW:'Europe/Warsaw',KRK:'Europe/Warsaw',BUD:'Europe/Budapest',ATH:'Europe/Athens',HER:'Europe/Athens',IST:'Europe/Istanbul',SAW:'Europe/Istanbul',AYT:'Europe/Istanbul',HEL:'Europe/Helsinki',OPO:'Europe/Lisbon',FAO:'Europe/Lisbon',CRL:'Europe/Brussels',BSL:'Europe/Zurich',SNN:'Europe/Dublin',ORK:'Europe/Dublin',KEF:'Atlantic/Reykjavik',DOH:'Asia/Qatar',RUH:'Asia/Riyadh',JED:'Asia/Riyadh',CAI:'Africa/Cairo',JNB:'Africa/Johannesburg',CPT:'Africa/Johannesburg',NBO:'Africa/Nairobi',CMN:'Africa/Casablanca',BKK:'Asia/Bangkok',DMK:'Asia/Bangkok',HKT:'Asia/Bangkok',KUL:'Asia/Kuala_Lumpur',CGK:'Asia/Jakarta',MNL:'Asia/Manila',SGN:'Asia/Ho_Chi_Minh',CAN:'Asia/Shanghai',SZX:'Asia/Shanghai',CTU:'Asia/Shanghai',NGO:'Asia/Tokyo',FUK:'Asia/Tokyo',CTS:'Asia/Tokyo',GMP:'Asia/Seoul',PER:'Australia/Perth',ADL:'Australia/Adelaide',CLE:'America/New_York',PIT:'America/New_York',RDU:'America/New_York',RIC:'America/New_York',ORF:'America/New_York',SAV:'America/New_York',JAX:'America/New_York',RSW:'America/New_York',PBI:'America/New_York',BDL:'America/New_York',PVD:'America/New_York',ALB:'America/New_York',BUF:'America/New_York',SYR:'America/New_York',ROC:'America/New_York',IND:'America/New_York',CMH:'America/New_York',CVG:'America/New_York',MCI:'America/Chicago',OMA:'America/Chicago',MKE:'America/Chicago',MDW:'America/Chicago',HOU:'America/Chicago',SAT:'America/Chicago',MEM:'America/Chicago',OKC:'America/Chicago',TUL:'America/Chicago',DSM:'America/Chicago',ABQ:'America/Denver',COS:'America/Denver',BOI:'America/Denver',TUS:'America/Phoenix',SJC:'America/Los_Angeles',OAK:'America/Los_Angeles',SMF:'America/Los_Angeles',ONT:'America/Los_Angeles',SNA:'America/Los_Angeles',BUR:'America/Los_Angeles',LGB:'America/Los_Angeles',PSP:'America/Los_Angeles',RNO:'America/Los_Angeles',YHZ:'America/Halifax',SJU:'America/Puerto_Rico',PTY:'America/Panama',SJO:'America/Costa_Rica',SAL:'America/El_Salvador',GUA:'America/Guatemala',GDL:'America/Mexico_City',MTY:'America/Mexico_City',SJD:'America/Mazatlan',PVR:'America/Bahia_Banderas'};
const tzOf=code=>AP[code]?AP[code][0]:TZX[code]||null;
const tfc={};
const clockIn=(tz,ms,day)=>{const k=tz+(day?1:0);try{tfc[k]=tfc[k]||new Intl.DateTimeFormat([], {timeZone:tz,hour:'numeric',minute:'2-digit',...(day?{weekday:'short'}:{}),timeZoneName:'short'});return tfc[k].format(new Date(ms))}catch(e){return null}};// a zone this browser doesn't know
window.SCHED={SAMPLE,AP,AC,CLS,parseCSV,instances,model,state,tzOf,clockIn,gcd,interp,ll};
})();
