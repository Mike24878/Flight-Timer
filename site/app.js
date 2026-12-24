{
// ---------- helpers ----------
const $=id=>document.getElementById(id);
const NM=3440.065,MIN=6e4,HR=36e5;
const rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n0=x=>Math.round(x).toLocaleString();
const pad=n=>String(n).padStart(2,'0');
const store={get(k,d){try{const v=localStorage.getItem('ft2.'+k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem('ft2.'+k,JSON.stringify(v));return true}catch(e){return false}}};
// ---------- backup / move between addresses ----------
// Keys worth carrying to a new address or device. Tokens and caches stay behind.
// Foqos (iOS app blocker): its profile link toggles the profile, so one tap starts blocking and another stops it
const FQ_RE=/^(?:https:\/\/foqos\.app\/profile\/)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
function fqNorm(s){const m=typeof s==='string'&&FQ_RE.exec(s.trim());return m?'https://foqos.app/profile/'+m[1].toLowerCase():''}
function fqOpen(u){u=fqNorm(u);if(!u)return false;try{const a=document.createElement('a');a.href=u;a.target='_blank';a.rel='noopener noreferrer';a.style.display='none';document.body.appendChild(a);a.click();a.remove();return true}catch(e){return false}}
const KEEP=['log','saved','goal','theme','units','chime','deck','noiseVol','showLog','fFam','sp','spCid','csv','hello','decks','studylog','study','plan','scratch','planned','foqos','foqosOn','cond','arrPaths','holdEta','apLive','model','modelEta','push',
  // in-flight study tools (cabin.js)
  'descentQuiz','descentQuizN','descentQuizDeck','descentQuizMix','breaks','breakEvery','breakLen','intent','debrief','cabinCount','preflight','intentLast'];
function backupData(){const d={};for(const k of KEEP){const v=localStorage.getItem('ft2.'+k);if(v!=null)try{d[k]=JSON.parse(v)}catch(e){}}return {app:'flight-timer',v:1,at:Date.now(),data:d}}
// Imported data comes from a file or a link anyone can craft: keep only well-formed values.
const isN=v=>typeof v==='number'&&isFinite(v),str=(v,n)=>typeof v==='string'&&v.length<=n?v:'';
const isLL=v=>Array.isArray(v)&&v.length===2&&isN(v[0])&&isN(v[1])&&Math.abs(v[0])<=180&&Math.abs(v[1])<=90;
function cleanLog(x){if(!x||!isN(x.id)||!isN(x.start)||!isN(x.end)||!isN(x.minutes)||x.minutes<0)return null;
  const e={id:x.id,from:str(x.from,8),fromCity:str(x.fromCity,80),to:str(x.to,8),toCity:str(x.toCity,80),flight:str(x.flight,24),airline:str(x.airline,80),
    start:x.start,end:x.end,minutes:Math.round(x.minutes),distanceNm:isN(x.distanceNm)&&x.distanceNm>=0?Math.round(x.distanceNm):0,status:x.status==='Diverted'?'Diverted':x.status==='Ended early'?'Ended early':'Landed'};
  if(e.status==='Diverted'){const dv=str(x.divCity,80);if(dv)e.divCity=dv}
  if(e.status==='Landed'&&x.pred&&typeof x.pred==='object'){const q={};for(const k of ['m60','m30','m10'])if(isN(x.pred[k])&&Math.abs(x.pred[k])<=600)q[k]=Math.round(x.pred[k]*10)/10;if(Object.keys(q).length)e.pred=q}
  if(e.pred&&x.predB&&typeof x.predB==='object'){const q={};for(const k of ['m60','m30','m10'])if(isN(x.predB[k])&&Math.abs(x.predB[k])<=600)q[k]=Math.round(x.predB[k]*10)/10;if(Object.keys(q).length)e.predB=q}
  if(isLL(x.fromLL))e.fromLL=x.fromLL;if(isLL(x.toLL))e.toLL=x.toLL;const t=str(x.task,60);if(t)e.task=t;if(isN(x.cards)&&x.cards>0)e.cards=Math.min(1e5,Math.round(x.cards));if(x.sim)e.sim=1;
  // in-flight study tools: boarding plan, debrief, hidden count, descent review [correct, graded], breaks [taken, skipped]
  const it=str(x.intent,80);if(it)e.intent=it;const ln=str(x.learned,280);if(ln)e.learned=ln;if(Number.isInteger(x.focus)&&x.focus>=1&&x.focus<=5)e.focus=x.focus;if(Number.isInteger(x.hidden)&&x.hidden>=0&&x.hidden<=1e4)e.hidden=x.hidden;
  const pr=(a,hi)=>Array.isArray(a)&&a.length===2&&a.every(v=>Number.isInteger(v)&&v>=0&&v<=hi);if(pr(x.dq,50)&&x.dq[0]<=x.dq[1]&&x.dq[1]>0)e.dq=[x.dq[0],x.dq[1]];if(pr(x.brk,100)&&x.brk[0]+x.brk[1]>0)e.brk=[x.brk[0],x.brk[1]];return e}
const cleanAp=a=>a&&typeof a==='object'&&str(a.code,8)&&isLL(a.ll)?{code:a.code,city:str(a.city,80)||a.code,ll:a.ll}:null;
function cleanSaved(x){if(!x||!/^[0-9a-f]{6}$/i.test(x.hex||''))return null;const r=x.route,o=r&&cleanAp(r.o),d=r&&cleanAp(r.d);
  return {hex:x.hex.toLowerCase(),cs:str(x.cs,12),fn:str(x.fn,24),route:o&&d?{o,d,airline:str(r.airline,80),iata:str(r.iata,12)}:null,ts:isN(x.ts)?x.ts:Date.now()}}
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const okYmd=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&ymd(new Date(+v.slice(0,4),+v.slice(5,7)-1,+v.slice(8)))===v;
const planKey=x=>x.fn+'|'+x.date+'|'+x.label.toLowerCase();
function cleanPlanned(x){if(!x||typeof x!=='object')return null;const fn=str(x.fn,12).toUpperCase();if(!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(fn)||!okYmd(x.date))return null;
  const e={id:/^[a-z0-9]{4,24}$/i.test(x.id||'')?x.id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),fn,cs:/^[A-Z0-9]{3,10}$/.test(x.cs||'')?x.cs:'',date:x.date,label:str(x.label,40).replace(/\s+/g,' ').trim(),at:isN(x.at)?x.at:Date.now()};
  if(x.up)e.up=1;if(x.ld)e.ld=1;if(e.cs&&/^(cs|db|pad|reg)$/.test(x.via||''))e.via=x.via;return e}
const SETTING_OK={goal:v=>isN(v)&&v>=15&&v<=600,theme:v=>v===null||v==='light'||v==='dark',units:v=>v===0||v===1||v===2,
  chime:v=>typeof v==='boolean',deck:v=>typeof v==='boolean',cond:v=>typeof v==='boolean',showLog:v=>typeof v==='boolean',noiseVol:v=>isN(v)&&v>=0&&v<=100,
  fFam:v=>Array.isArray(v)&&v.length<=40&&v.every(x=>typeof x==='string'&&x.length<=24),sp:v=>typeof v==='string'&&/^(playlist|album|artist|show|episode|track)\/[A-Za-z0-9]{10,40}$/.test(v),
  spCid:v=>typeof v==='string'&&/^[0-9a-f]{32}$/i.test(v),csv:v=>v===null||typeof v==='string'&&v.length<1e6,hello:v=>v===1||v===true||v==='1',foqos:v=>v===''||typeof v==='string'&&fqNorm(v)===v,foqosOn:v=>typeof v==='boolean',arrPaths:v=>typeof v==='boolean',holdEta:v=>typeof v==='boolean',apLive:v=>typeof v==='boolean',model:v=>typeof v==='boolean',modelEta:v=>typeof v==='boolean',push:v=>typeof v==='boolean',
  descentQuiz:v=>typeof v==='boolean',descentQuizN:v=>v===3||v===5||v===10,descentQuizDeck:v=>v==='cur'||v==='all'||Array.isArray(v)&&v.length<=50&&v.every(x=>typeof x==='string'&&x.length>0&&x.length<64),descentQuizMix:v=>typeof v==='boolean',
  breaks:v=>v==='off'||v==='phase'||v==='fixed',breakEvery:v=>v===25||v===50||v===90,breakLen:v=>v==='auto'||v===3||v===5||v===10,intent:v=>typeof v==='boolean',debrief:v=>typeof v==='boolean',cabinCount:v=>typeof v==='boolean',
  preflight:v=>Array.isArray(v)&&v.length<=4&&v.every(x=>['foc','ntf','wat','mat'].includes(x)),intentLast:v=>typeof v==='string'&&v.length<=80};
// Merge a backup: logbook and saved flights are unioned, settings only fill gaps.
function mergeBackup(b){
  if(!b||b.app!=='flight-timer'||!b.data||typeof b.data!=='object')throw new Error('This file is not a Flight Timer backup.');
  const d=b.data;let added=0;
  if(Array.isArray(d.log)){const cur=store.get('log',[]),ids=new Set(cur.map(x=>x.id)),add=[];
    for(const x of d.log.slice(0,2000)){const e=cleanLog(x);if(e&&!ids.has(e.id)){ids.add(e.id);add.push(e)}}
    const all=cur.concat(add).sort((a,b)=>b.start-a.start).slice(0,500),kept=new Set(all.map(x=>x.id));added=add.filter(x=>kept.has(x.id)).length;store.set('log',all)}
  if(Array.isArray(d.saved)){const cur=store.get('saved',[]),hx=new Set(cur.map(x=>x.hex));
    for(const x of d.saved.slice(0,100)){const e=cleanSaved(x);if(e&&!hx.has(e.hex)){hx.add(e.hex);cur.push(e)}}store.set('saved',cur.slice(0,30))}
  if(Array.isArray(d.planned)){const cur=store.get('planned',[]).map(cleanPlanned).filter(Boolean),ks=new Set(cur.map(x=>x.id)),kk=new Set(cur.map(planKey));
    for(const x of d.planned.slice(0,100)){const e=cleanPlanned(x);if(e&&!ks.has(e.id)&&!kk.has(planKey(e))){ks.add(e.id);kk.add(planKey(e));cur.push(e)}}store.set('planned',cur.slice(0,50))}
  for(const k of KEEP)if(SETTING_OK[k]&&k in d&&localStorage.getItem('ft2.'+k)==null&&SETTING_OK[k](d[k]))store.set(k,d[k]);
  return added}
// Flashcards and planner live in lazy-loaded modules that sanitize + merge their own data.
async function mergeExtras(d){const r={decks:0,tasks:0,courses:0,scratch:0,reviews:0};if(!d||typeof d!=='object')return r;
  if(['decks','studylog','study'].some(k=>k in d))try{await loadStudy();if(window.STUDY?.importAll)Object.assign(r,STUDY.importAll({decks:d.decks,studylog:d.studylog,study:d.study}))}catch(e){}
  if(['plan','scratch'].some(k=>k in d))try{await loadPlan();if(window.PLAN?.importAll)Object.assign(r,PLAN.importAll({plan:d.plan,scratch:d.scratch}))}catch(e){}
  return r}
const plu=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
function extrasText(x){const p=[];if(x.decks)p.push(plu(x.decks,'deck'));if(x.tasks)p.push(plu(x.tasks,'task'));if(x.courses)p.push(plu(x.courses,'course'));if(x.scratch)p.push(plu(x.scratch,'scratch list'));return p}
function afterRestore(){try{window.CABIN?.reload();if(S.view==='study')mountStudyTab();dueTick();fillTasks()}catch(e){}}
const txt64={enc:s=>btoa(unescape(encodeURIComponent(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),
  dec:s=>decodeURIComponent(escape(atob(s.replace(/-/g,'+').replace(/_/g,'/'))))};
// Arriving from the old address with data in the URL (#import=...): merge it before anything reads storage.
let importNote='',importExtra=null;
if(location.hash.startsWith('#import=')){
  try{const bk=JSON.parse(txt64.dec(location.hash.slice(8))),n=mergeBackup(bk);importExtra=bk.data;importNote=n?`Welcome back. ${n} logbook flight${n===1?'':'s'} moved over.`:'Welcome back. Your settings moved over.'}
  catch(e){importNote='Could not bring your data over. Use Logbook → Restore from a backup file.'}
  history.replaceState(null,'',location.pathname+location.search);
}
function gcd(a,b){const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2)))*NM}
function bearing(a,b){const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];return (deg(Math.atan2(Math.sin(l2-l1)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(l2-l1)))+360)%360}
const angDiff=(a,b)=>Math.abs(((a-b)%360+540)%360-180);
function along(p,brg,nm){const d=nm/NM,b=rad(brg),f1=rad(p[1]),l1=rad(p[0]);
  const f2=Math.asin(Math.sin(f1)*Math.cos(d)+Math.cos(f1)*Math.sin(d)*Math.cos(b));
  const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(f1),Math.cos(d)-Math.sin(f1)*Math.sin(f2));return [((deg(l2)+540)%360)-180,deg(f2)]}
function interp(a,b,t){const d=gcd(a,b)/NM;if(d<1e-9)return a;const A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d);
  const[l1,p1]=[rad(a[0]),rad(a[1])],[l2,p2]=[rad(b[0]),rad(b[1])];
  const x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);
  return [deg(Math.atan2(y,x)),deg(Math.atan2(z,Math.hypot(x,y)))]}
function unwrap(pts){const o=[];let pv=null;for(let p of pts){if(pv){while(p[0]-pv[0]>180)p=[p[0]-360,p[1]];while(p[0]-pv[0]<-180)p=[p[0]+360,p[1]]}o.push(p);pv=p}return o}
function arc(a,b,n){n=n||Math.max(8,Math.min(128,Math.round(gcd(a,b)/25)));const o=[];for(let i=0;i<=n;i++)o.push(interp(a,b,i/n));return unwrap(o)}
// A smooth path from a to b. It leaves a along heading ha and arrives at b along heading hb (either may be null).
// The pull toward a heading shrinks as the heading turns away from the target, so a plane in a turn never draws a loop.
function curve(a,ha,b,hb){const D=gcd(a,b);if(D<2)return [a,b];const base=Math.min(D*.3,140);
  const kA=ha==null?0:base*Math.max(0,Math.cos(rad(angDiff(ha,bearing(a,b))))),kB=hb==null?0:base*Math.max(0,Math.cos(rad(angDiff(hb,(bearing(b,a)+180)%360))));
  if(kA<1&&kB<1)return arc(a,b);
  const c1=kA>=1?along(a,ha,kA):interp(a,b,1/3),c2=kB>=1?along(b,(hb+180)%360,kB):interp(a,b,2/3),n=Math.max(12,Math.min(96,Math.round(D/20))),o=[];
  for(let i=0;i<=n;i++){const t=i/n,p01=interp(a,c1,t),p12=interp(c1,c2,t),p23=interp(c2,b,t);o.push(interp(interp(p01,p12,t),interp(p12,p23,t),t))}return unwrap(o)}
const dur=ms=>{const m=Math.max(0,Math.round(ms/MIN));if(m<1)return 'under a minute';return m>=60?`${Math.floor(m/60)} h ${pad(m%60)} min`:`${m} min`};
const durS=ms=>{const m=Math.max(0,Math.round(ms/MIN));return m>=60?`${Math.floor(m/60)}h ${pad(m%60)}m`:`${m}m`};
const hms=ms=>{const s=Math.max(0,Math.floor(ms/1000));return [Math.floor(s/3600),Math.floor(s%3600/60),s%60]};
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const title=s=>String(s||'').toLowerCase().replace(/\b(inc|llc|corp|corporation|co|ltd|plc|sa|ag)\b\.?/g,'').replace(/\s+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase()).replace(/\b([A-Za-z]{1,3})(-?\d)/g,(m,a,b)=>a.toUpperCase()+b).replace(/\bMc([a-z])/g,(m,c)=>'Mc'+c.toUpperCase());// model codes stay capitals (EC-145, MD-11); McDonnell
let toastT;function toast(msg){const t=$('toast');t.textContent=msg;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),3800)}
const AIRLINE_CS=/^[A-Z]{3}\d{1,4}[A-Z]{0,2}$/;
const IATA_FN=/^([A-Z][A-Z0-9]|[0-9][A-Z])\d{1,4}[A-Z]?$/;
const fmtFn=s=>String(s||'').replace(/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/,'$1 $2');
const hue=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))%360;return h};
const mobile=()=>innerWidth<=760;
const tsplit=s=>{const m=/^(\d{1,2}:\d{2})\s*(AM|PM)?\s*(.*)$/i.exec(s||'');return m?{t:m[1]+(m[2]?' '+m[2]:''),z:m[3]}:{t:s||'—',z:''}};

// ---------- reference data ----------
const AIRLINES={AAL:'American',UAL:'United',DAL:'Delta',SWA:'Southwest',JBU:'JetBlue',ASA:'Alaska',NKS:'Spirit',FFT:'Frontier',SKW:'SkyWest',RPA:'Republic',ENY:'Envoy',EDV:'Endeavor',JIA:'PSA',
  ACA:'Air Canada',WJA:'WestJet',JZA:'Jazz',BAW:'British Airways',VIR:'Virgin Atlantic',EZY:'easyJet',EJU:'easyJet Europe',RYR:'Ryanair',DLH:'Lufthansa',AFR:'Air France',KLM:'KLM',IBE:'Iberia',VLG:'Vueling',
  SAS:'SAS',FIN:'Finnair',SWR:'Swiss',AUA:'Austrian',THY:'Turkish Airlines',PGT:'Pegasus',UAE:'Emirates',QTR:'Qatar Airways',ETD:'Etihad',SIA:'Singapore Airlines',CPA:'Cathay Pacific',JAL:'Japan Airlines',
  ANA:'ANA',KAL:'Korean Air',AAR:'Asiana',CCA:'Air China',CES:'China Eastern',CSN:'China Southern',QFA:'Qantas',ANZ:'Air New Zealand',VOZ:'Virgin Australia',AMX:'Aeromexico',VOI:'Volaris',AVA:'Avianca',
  LAN:'LATAM',TAM:'LATAM Brasil',GLO:'GOL',AZU:'Azul',ETH:'Ethiopian',SAA:'South African',MSR:'EgyptAir',RAM:'Royal Air Maroc',AIC:'Air India',IGO:'IndiGo',FDX:'FedEx',UPS:'UPS',GTI:'Atlas Air',
  WZZ:'Wizz Air',EIN:'Aer Lingus',TAP:'TAP Air Portugal',LOT:'LOT',CFG:'Condor',EWG:'Eurowings',TOM:'TUI',HAL:'Hawaiian',SCX:'Sun Country',AAY:'Allegiant',MXY:'Breeze',CMP:'Copa',ICE:'Icelandair',
  ELY:'El Al',SVA:'Saudia',BEL:'Brussels Airlines',ITY:'ITA Airways',EVA:'EVA Air',CAL:'China Airlines',PAL:'Philippine Airlines',GIA:'Garuda',MAS:'Malaysia Airlines',THA:'Thai Airways',VJC:'VietJet',
  HVN:'Vietnam Airlines',AXM:'AirAsia',JST:'Jetstar',CHH:'Hainan',CXA:'Xiamen Air',QXE:'Horizon',GJS:'GoJet',CPZ:'Compass',ASH:'Mesa',AWI:'Air Wisconsin',PDT:'Piedmont',FLE:'Flair',TSC:'Air Transat',
  POE:'Porter',SXS:'SunExpress',TVF:'Transavia France',TRA:'Transavia',NAX:'Norwegian',NSZ:'Norwegian',DLA:'Air Dolomiti',CLH:'Lufthansa CityLine',KLC:'KLM Cityhopper',BCY:'CityJet',LOG:'Loganair',
  OMA:'Oman Air',GFA:'Gulf Air',KAC:'Kuwait Airways',RJA:'Royal Jordanian',MEA:'Middle East Airlines',FDB:'flydubai',ABY:'Air Arabia',AFL:'Aeroflot',CLX:'Cargolux',BOX:'AeroLogic',
  CKS:'Kalitta',ABX:'ABX Air',ATN:'ATI',DHK:'DHL',BCS:'DHL',PAC:'Polar',NCA:'Nippon Cargo'};
const FAMS=[['b737','737',/^B73|^B3[789]M|^B3XM/],['a320','A320',/^A3(18|19|20|21)$|^A(19|20|21)N$/],['b777','777',/^B77/],['b787','787',/^B78/],['a350','A350',/^A35/],['a330','A330',/^A33/],
  ['a380','A380',/^A38/],['b747','747',/^B74/],['b757','757',/^B75/],['b767','767',/^B76/],['a220','A220',/^BCS|^A22/],['emb','E-Jet',/^E1[79]\d|^E75|^E29/],['crj','CRJ',/^CRJ/],
  ['prop','Turboprop',/^AT[4-7]|^DH8|^SF34|^B190|^C208|^PC12|^SW4|^JS4|^D328/],['biz','Bizjet',/^(GLF|GL[5-7X]|GLEX|CL[36]0|C25|C5[0-9]|C6[58]|C7|E5[05]|E35L|F2TH|F900|FA[5-8X]|LJ|H25|PC24|G280|BE40|HDJT)/]];
const famOf=t=>{if(!t)return null;for(const f of FAMS)if(f[2].test(t))return f[0];return null};
const famName=t=>(FAMS.find(f=>f[0]===famOf(t))||[])[1]||t;
// rough nonstop range by type (nm, with margin); a route longer than this can't be the flight this plane is on
const RANGE=[[/^A21N/,4300],[/^B3[89]M|^B37M|^B3XM/,3600],[/^B73|^A3(18|19|20|21)$|^A(19|20)N$/,3300],[/^BCS|^A22/,3500],[/^E1[79]\d|^E75|^E29|^CRJ/,2400],[/^AT[4-7]|^DH8|^SF34|^B190|^C208|^PC12|^SW4|^JS4|^D328/,1200]];
const maxRange=t=>{if(t)for(const[re,n]of RANGE)if(re.test(t))return n;return 1e9};
const PHS=[['gnd','On ground'],['clb','Climbing'],['crz','Cruising'],['dsc','Descending']];
const phKey=p=>p.alt===-1?'gnd':p.rate>500?'clb':p.rate<-500?'dsc':'crz';
const IATA2ICAO={'UA':'UAL','AA':'AAL','DL':'DAL','WN':'SWA','B6':'JBU','AS':'ASA','NK':'NKS','F9':'FFT','OO':'SKW','YX':'RPA','MQ':'ENY','9E':'EDV','OH':'JIA','G4':'AAY','SY':'SCX','MX':'MXY','HA':'HAL','QX':'QXE','G7':'GJS','ZW':'AWI','PT':'PDT','AC':'ACA','WS':'WJA','QK':'JZA','PD':'POE','TS':'TSC','F8':'FLE','BA':'BAW','VS':'VIR','U2':'EZY','FR':'RYR','LH':'DLH','AF':'AFR','KL':'KLM','IB':'IBE','VY':'VLG','SK':'SAS','AY':'FIN','LX':'SWR','OS':'AUA','TK':'THY','PC':'PGT','EK':'UAE','QR':'QTR','EY':'ETD','SQ':'SIA','CX':'CPA','JL':'JAL','NH':'ANA','KE':'KAL','OZ':'AAR','CA':'CCA','MU':'CES','CZ':'CSN','QF':'QFA','NZ':'ANZ','VA':'VOZ','AM':'AMX','Y4':'VOI','AV':'AVA','LA':'LAN','JJ':'TAM','G3':'GLO','AD':'AZU','ET':'ETH','SA':'SAA','MS':'MSR','AT':'RAM','AI':'AIC','6E':'IGO','FX':'FDX','5X':'UPS','5Y':'GTI','W6':'WZZ','EI':'EIN','TP':'TAP','LO':'LOT','DE':'CFG','EW':'EWG','CM':'CMP','FI':'ICE','LY':'ELY','SV':'SVA','SN':'BEL','AZ':'ITY','BR':'EVA','CI':'CAL','PR':'PAL','MH':'MAS','TG':'THA','VJ':'VJC','VN':'HVN','AK':'AXM','JQ':'JST','HU':'CHH','MF':'CXA','C5':'CPZ','YV':'ASH','XP':'CXP','WG':'SWG'};
const ICAO2IATA=Object.fromEntries(Object.entries(IATA2ICAO).map(([a,b])=>[b,a]));
// 'UA916', 'UA 916' or 'UAL916' all become the radio callsign UAL916
const toCallsign=q=>{const m=/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/.exec(q);if(m&&!/^[A-Z]{3}/.test(q)&&IATA2ICAO[m[1]])return IATA2ICAO[m[1]]+String(+m[2].replace(/[A-Z]$/,''))+(m[2].match(/[A-Z]$/)||[''])[0];return q};
// Flight number -> callsign rules (exact, zero-padded, US regional partners, route-database-confirmed for airlines that
// broadcast letters instead of the flight number) live in callsigns.js, generated from the research table.
CSF.use(IATA2ICAO);
const alOf=p=>AIRLINE_CS.test(p.cs||'')?p.cs.slice(0,3):'';
const alName=p=>AIRLINES[alOf(p)]||'';

// ---------- state ----------
const S={planes:new Map(),sel:null,route:null,ac:null,trail:[],alts:[],maxAlt:0,follow:false,focus:store.get('focus',null),fq:fqNorm(store.get('foqos','')),fqOn:store.get('foqosOn',true)!==false,apLive:store.get('apLive',true)!==false,dur:0,
  feed:{n:0},theme:store.get('theme',null),chime:store.get('chime',false),cond:store.get('cond',true)!==false,pip:null,wake:null,lastSelFix:0,
  units:store.get('units',0),tab:store.get('tab','near'),sim:null,custom:store.get('csv',null),sched:[],view:'home',sheet:'half',
  log:store.get('log',[]),showLog:store.get('showLog',false),arrPaths:store.get('arrPaths',true),holdEta:store.get('holdEta',false)===true,hold:null,mdl:store.get('model',false)===true,mdlEta:store.get('modelEta',false)===true,noise:false,noiseVol:store.get('noiseVol',40),saved:store.get('saved',[]),planned:(v=>Array.isArray(v)?v.map(cleanPlanned).filter(Boolean).slice(0,50):[])(store.get('planned',[])),goal:store.get('goal',60),
  f:{fam:new Set((v=>Array.isArray(v)?v:[])(store.get('fFam',[]))),ph:new Set(),al:new Set(),haul:'all',airliners:store.get('airliners2',false)},token:0,bad:0,warned:0};
const SC=window.SCHED;
const UNITS=[{lab:'NM',d:1,dl:'nm',s:1,sl:'kt',a:1,al:'ft'},{lab:'MI',d:1.15078,dl:'mi',s:1.15078,sl:'mph',a:1,al:'ft'},{lab:'KM',d:1.852,dl:'km',s:1.852,sl:'km/h',a:.3048,al:'m'}];
const U=()=>UNITS[S.units]||UNITS[0];
const fD=nm=>n0(nm*U().d)+' '+U().dl,fS=kt=>n0(kt*U().s)+' '+U().sl,fA=ft=>n0(ft*U().a)+' '+U().al;
const haulOf=nm=>nm<800?'s':nm<2500?'m':'l';
// airport elevation in feet (airports.json column 9; 0 if unknown): approach and landing heights are measured above the airport, so DEN (5,431 ft) behaves like a sea-level field
const apEl=a=>a?(a.el!=null?a.el:(KNOWN.get(a.code)||{}).el||0):0;
function phaseOf(p){if(p.simPh)return p.simPh;if(p.alt===-1)return 'On ground';if(holdOn(p))return holdTxt();
  // climbing close to the destination is a level-off or go-around on approach, not the climb-out
  if(p.rate>500)return p.hex===S.sel&&S.route&&p.alt<10000&&gcd([p.lon,p.lat],S.route.d.ll)<40&&gcd([p.lon,p.lat],S.route.o.ll)>60?'Approach':'Climbing';
  if(p.rate<-500){// a short step-down at cruise height, far from the destination, is not the descent
    if(p.alt>24000&&p.hex===S.sel&&S.route&&gcd([p.lon,p.lat],S.route.d.ll)>250)return 'Cruising';
    return p.alt!=null&&p.alt-(p.hex===S.sel&&S.route?apEl(S.route.d):0)<4000?'Final approach':'Descending'}
  // level below cruise height: near which end of the trip? (only known for the selected plane)
  const r=p.hex===S.sel&&S.route;
  if(r&&p.alt!=null&&p.alt<18000){const q=[p.lon,p.lat],toD=gcd(q,r.d.ll),toO=gcd(q,r.o.ll);
    if(toD<80&&toD<toO)return p.alt-apEl(r.d)<4000?'Final approach':'Approach';if(toO<60)return 'Departing'}
  return p.alt!=null&&p.alt<10000?'Low level':'Cruising'}
// airport time zones: built-in table first, then looked up once per airport and remembered
const TZC=store.get('tz',{});let tzQ=[],tzBusy=0,tzSave=0;
const tzAt=code=>SC&&SC.tzOf(code)||KNOWN.get(code)?.tz||TZC[code]||null;
// Time zones come with the airport table; the weather service is only asked about airports missing from it.
function needTz(a){if(!a||!a.code||!a.ll||tzAt(a.code))return;if(apLoad<2){loadAirports();return}if(
  tzQ.some(x=>x.code===a.code)||TZC['?'+a.code]>Date.now())return;tzQ.push(a);tzPump()}
async function tzPump(){if(tzBusy||!tzQ.length)return;tzBusy=1;const a=tzQ.shift();
  try{const j=await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${a.ll[1].toFixed(3)}&longitude=${a.ll[0].toFixed(3)}&timezone=auto&forecast_days=1&current=temperature_2m`)).json();
    if(j&&j.timezone&&j.timezone!=='GMT'){TZC[a.code]=j.timezone;clearTimeout(tzSave);tzSave=setTimeout(()=>store.set('tz',TZC),1500);if(S.sel&&S.view==='flight')renderFlight()}else TZC['?'+a.code]=Date.now()+HR}
  catch(e){TZC['?'+a.code]=Date.now()+10*MIN}
  tzBusy=0;setTimeout(tzPump,250)}
const localAt=(code,ms)=>{const tz=tzAt(code);return tz?SC.clockIn(tz,ms):null};
// plane record: {hex,cs,lat,lon,alt(-1 = ground),gs,trk,rate,type,reg,cat,desc,op,sq,t}
function ingest(arr,now){
  if(!now||now<1e11)now=now?now*1000:Date.now();
  for(const a of arr){
    const [hex,cs,lat,lon,alt,gs,trk0,rate,type,reg,seen,cat,desc,op,sq]=a;if(!hex||lat==null||lon==null)continue;
    const t=now-(seen||0)*1000,old=S.planes.get(hex);if(old&&old.t>=t)continue;
    // some aircraft report no track: work it out from the movement since the last fix
    let trk=trk0;if(trk==null&&old){trk=gcd([old.lon,old.lat],[lon,lat])>.3?bearing([old.lon,old.lat],[lon,lat]):old.trk}
    // the last ~6 minutes of fixes, for a running direction (planes hold, get vectored and turn)
    const h=old&&old.h||[];while(h.length&&t-h[0][3]>6*MIN)h.shift();const lh=h[h.length-1];if(!lh||t-lh[3]>=8e3){h.push([lon,lat,trk,t]);if(h.length>40)h.shift()}
    S.planes.set(hex,{hex,cs:cs||(old&&old.cs)||'',lat,lon,alt,gs:gs||0,trk,rate:rate||0,type:type||(old&&old.type)||'',reg:reg||(old&&old.reg)||'',cat:cat||(old&&old.cat)||'',
      desc:desc||(old&&old.desc)||'',op:op||(old&&old.op)||'',sq:sq||(old&&old.sq)||'',t,h,osky:old&&old.osky&&!type?1:0});
  }
}
// how long a plane is projected forward along its track between refreshes: cruising planes fly straight for a long
// time, climbing or descending ones don't
const PROJ_CRUISE=20*MIN,PROJ_LOW=3*MIN;
function pos(p,now){if(p.alt===-1||!p.gs||p.trk==null)return [p.lon,p.lat];const dt=Math.min(Math.max(0,now-p.t),p.alt>8000&&p.gs>150?PROJ_CRUISE:PROJ_LOW);return along([p.lon,p.lat],p.trk,p.gs*dt/HR)}
const isAirliner=p=>AIRLINE_CS.test(p.cs||'')&&(p.cat?/^A[2-5]$/.test(p.cat):true);
function passes(p){
  if(S.f.airliners&&!isAirliner(p))return false;
  if(S.f.fam.size){const f=famOf(p.type);if(!f||!S.f.fam.has(f))return false}
  if(S.f.ph.size&&!S.f.ph.has(phKey(p)))return false;
  if(S.f.al.size&&!S.f.al.has(alOf(p)))return false;
  return true;
}
const nFilters=()=>S.f.fam.size+S.f.ph.size+S.f.al.size+(S.f.haul!=='all'?1:0)+(S.f.airliners?1:0);

// ---------- route checks ----------
// Airlines reuse flight numbers for different legs, and the route database is not always current.
// A listed route is only accepted if this plane could physically be flying it right now. Each test
// below rules out one way a wrong route looks, and returns the reason in plain words.
// Cross-track (x) and along-track (a) distance of q from the great circle o→d, in nm.
function xtat(r,q){const d13=gcd(r.o.ll,q)/NM;if(d13<1e-7)return {x:0,a:0};const dt=rad(bearing(r.o.ll,q)-bearing(r.o.ll,r.d.ll));
  const x=Math.asin(Math.sin(d13)*Math.sin(dt)),a=Math.acos(Math.max(-1,Math.min(1,Math.cos(d13)/Math.cos(x))))*(Math.cos(dt)<0?-1:1);return {x:Math.abs(x)*NM,a:a*NM}}
// Real tracks wander off the great circle (airways, oceanic tracks, weather), more on long routes.
function fits(r,q){const D=gcd(r.o.ll,r.d.ll);if(gcd(q,r.o.ll)<30||gcd(q,r.d.ll)<30)return true;const {x,a}=xtat(r,q);return x<=Math.min(420,70+.12*D)&&a>-40&&a<D+40}
// Direction over the last few minutes, not one report: planes hold, circle, get vectored and turn. The net
// displacement over the window is blended with the circular mean of the reported tracks. turn: the plane is turning
// or circling (tracks spread out, or its path is much longer than the ground it covered), so its heading says little
// about where it is going and heading checks are skipped. back: where it was at the start of the window.
const motC=new WeakMap();
function motion(p){let m=motC.get(p);if(m)return m;
  const H=(p.h||[]).filter(x=>x[3]<p.t-4e3&&p.t-x[3]<=5*MIN);H.push([p.lon,p.lat,p.trk,p.t]);
  if(H.length<3||p.t-H[0][3]<75e3)m={trk:p.trk,turn:false,back:H.length>1?H[0]:null};
  else{let x=0,y=0,n=0,path=0,tc=0;
    for(let i=0;i<H.length;i++){const t=H[i][2];if(t!=null){const w=i>=H.length/2?2:1;x+=w*Math.cos(rad(t));y+=w*Math.sin(rad(t));n+=w}
      if(i){path+=gcd(H[i-1],H[i]);if(t!=null&&H[i-1][2]!=null)tc+=angDiff(t,H[i-1][2])}}
    const R=n?Math.hypot(x,y)/n:1,net=gcd(H[0],H[H.length-1]),st=path>2?net/path:1,turn=1-R>.15||st<.8||tc>100;
    if(net>2){const b=rad(bearing(H[0],H[H.length-1])),w=Math.min(1,net/8);x=x/(n||1)+w*Math.cos(b);y=y/(n||1)+w*Math.sin(b)}
    m={trk:n||net>2?(deg(Math.atan2(y,x))+360)%360:p.trk,turn,back:H[0],R,st}}
  motC.set(p,m);return m}
const trkOf=p=>motion(p).trk;
const turning=p=>motion(p).turn;
// Every rule this plane breaks for that route, as [rule number, reason]; routeWhy is the first. Rules 0-2 are firm (nowhere near the path, too far for the type, on the ground elsewhere); the rest only count in routeScore.
function whyAll(r,p){const out=[],q=[p.lon,p.lat],D=gcd(r.o.ll,r.d.ll),toO=gcd(q,r.o.ll),toD=gcd(q,r.d.ll),alt=p.alt,trk=trkOf(p),add=(i,m)=>out.push([i,m]);
  if(!fits(r,q))add(0,'this plane is nowhere near that path');
  if(D>maxRange(p.type))add(1,`a ${famName(p.type)} can't fly ${fD(D)} nonstop`);
  if(alt===-1){if(!(toO<15||toD<15))add(2,'this plane is on the ground at another airport');return out}
  // no airliner climbs or descends steeper than about 600 ft per nm, so cruise height close to an airport means it's passing over
  const over=n=>alt!=null&&alt>n*600+9000;
  if(toO<=toD&&toO<100&&over(toO)&&!(p.rate<-500))add(3,`this plane is cruising over ${r.o.city}, not departing from it`);
  if(toD<toO&&toD<100&&over(toD))add(4,`this plane is cruising past ${r.d.city}, not landing there`);
  // heading rules only for a plane flying a steady course: one that is holding, circling or being vectored can point anywhere
  const hd=trk!=null&&p.gs>80&&!turning(p);
  if(hd&&toD>150&&toO>60&&angDiff(trk,bearing(q,r.d.ll))>70)add(5,`this plane is heading away from ${r.d.city}`);
  if(hd&&toD<=150&&toD>30&&toO>45&&alt!=null&&alt<15000&&angDiff(trk,bearing(q,r.d.ll))>110)add(6,`this plane is flying away from ${r.d.city}`);
  if(p.rate<-600&&alt!=null&&alt<12000&&toD>80)add(7,`this plane is coming in to land far from ${r.d.city}`);
  // airliners are only this low near an airport: low and level far from both ends means it's on another trip
  if(alt!=null&&alt<9000&&toO>70&&toD>70&&D>250)add(8,`this plane is too low to be between ${r.o.city} and ${r.d.city}`);
  if(p.rate>1000&&alt!=null&&alt<10000&&toO>100&&toD>100)add(9,`this plane just took off far from ${r.o.city}`);
  return out}
function routeWhy(r,p){const h=whyAll(r,p);return h.length?h[0][1]:null}
// Accept the listed route, or its return leg when the plane fits that instead (the database often holds one direction).
function resolveRoute(r,p){if(!r)return {r:null,why:null};const why=routeWhy(r,p);if(!why)return {r,why:null};
  const rev={...r,o:r.d,d:r.o,inferred:'reverse'},t=trkOf(p),q=[p.lon,p.lat];
  if(!routeWhy(rev,p)&&p.alt!==-1&&t!=null&&(angDiff(t,bearing(q,rev.d.ll))<35&&!turning(p)||gcd(q,rev.d.ll)<60)&&gcd(q,rev.o.ll)>40)return {r:rev,why:null};
  return {r:null,why}}
const plausible=(r,p)=>!!r&&!routeWhy(r,p);
// Airports we have seen in any route, plus the timetable's, used to guess where an unmatched plane is landing.
const KNOWN=new Map();
const noteAp=a=>{if(a&&a.code&&a.ll&&!KNOWN.has(a.code))KNOWN.set(a.code,a)};
function guessDest(p){
  if(p.alt==null||p.alt<=0||p.alt>14000||p.rate>-300||!(p.gs>100))return null;const t=trkOf(p);if(t==null)return null;
  const q=[p.lon,p.lat];let best=null,bs=1e9;
  for(const [d,a] of apNear(q,p.alt/150+15)){
    // the airport must be ahead (any direction while holding close in), and reachable on a normal descent from this height (150 to 550 ft per nm)
    if(d<1||d<p.alt/550-5)continue;const off=angDiff(t,bearing(q,a.ll));if(off>(d<15||turning(p)&&d<45?80:35)&&!(turning(p)&&d<30))continue;
    const sc=d*(1+off/20)*(a.big===false?1.25:1);/* airliners favour the big airports */if(sc<bs){bs=sc;best=a}}
  return best}
// Nearest-airport lookups over every known airport (the full table once loaded), via 2-degree cells.
let apIdx=null,apIdxN=0;
function apNear(q,nm){knownAps();if(!apIdx||apIdxN!==KNOWN.size){apIdx=new Map();apIdxN=KNOWN.size;
    for(const a of KNOWN.values()){const k=Math.floor(a.ll[1]/2)*1000+Math.floor(a.ll[0]/2);let c=apIdx.get(k);if(!c)apIdx.set(k,c=[]);c.push(a)}}
  const out=[],cy=Math.floor(q[1]/2),cx=Math.floor(q[0]/2),dy=Math.ceil(nm/120),dx=Math.min(90,Math.ceil(nm/(120*Math.max(.1,Math.cos(rad(q[1]))))));
  for(let i=cy-dy;i<=cy+dy;i++)for(let j=cx-dx;j<=cx+dx;j++){const c=apIdx.get(i*1000+(((j+90)%180+180)%180-90));if(c)for(const a of c){const d=gcd(q,a.ll);if(d<=nm)out.push([d,a])}}
  return out}
// The airport a plane is just leaving: low, climbing, and moving away from it.
function departAp(p){if(p.alt==null||p.alt<=0||p.alt>10000||!(p.rate>300))return null;const q=[p.lon,p.lat],t=trkOf(p);let best=null,bs=1e9;
  for(const [d,a] of apNear(q,25)){const off=d<3||t==null?0:angDiff(t,bearing(a.ll,q));if(off>70||p.alt>d*700+3000)continue;const s=d*(1+off/30)*(a.big===false?1.5:1);if(s<bs){bs=s;best=a}}
  return best}
const nearAp=(ll,nm)=>{let b=null,bd=nm;for(const [d,a] of apNear(ll,nm))if(d<bd){bd=d;b=a}return b};

// ---------- route matching ----------
// Both databases (adsbdb and adsb.lol) are often wrong for today's flight: airlines fly one flight number over several
// legs a day and the databases store only the end points, or an old route. So every route either offers is a
// candidate, each way round, plus legs through a hidden stop: when the plane took off from, or is landing at, an
// airport S that lies on the listed trip o→d (or the plane is plainly flying S→d / o→S), o→S and S→d are candidates
// too. Candidates that can't be this plane (routeWhy, depWhy) are out; the rest are scored and the best one wins.
const rkey=r=>r.o.code+'>'+r.d.code;
// S is a believable stop on o→d: a real leg away from either end, and not much of a detour
const onWay=(o,S,d)=>{const D=gcd(o.ll,d.ll),a=gcd(o.ll,S.ll),b=gcd(S.ll,d.ll),m=Math.max(80,.15*D);return a>m&&b>m&&a+b<=D*1.15+50};
// anchors: where this trip started (OpenSky's takeoff point, or an airport it is climbing out of) and where it is landing
function anchors(p,ts){return {dep:ts?nearAp(ts.ll,12):departAp(p),arr:guessDest(p)}}
function routeCands(list,p,ts,an){const base=new Map();
  for(const r of list){if(!r||!r.o||!r.d||!r.o.ll||!r.d.ll||r.o.code===r.d.code)continue;const src=r.src||'adsbdb',k=rkey(r),b=base.get(k);
    if(b){if(!b.srcs.includes(src))b.srcs.push(src)}else base.set(k,{...r,srcs:[src]})}
  // an observed-only leg that is the exact reverse of a listed (non-observed) route is only an inferred reverse: same heading gate, penalty and threshold
  for(const [k,r] of base)if(r.srcs.every(x=>x==='observed')){const v=base.get(r.d.code+'>'+r.o.code);if(v&&v.srcs.some(x=>x!=='observed'))base.set(k,{...r,inferred:'reverse'})}
  const out=new Map(base);
  for(const r of base.values()){const k=r.d.code+'>'+r.o.code;if(!out.has(k))out.set(k,{...r,o:r.d,d:r.o,inferred:'reverse'})}
  an=an||anchors(p,ts);if(!an.dep&&!an.arr)return [...out.values()];
  const q=[p.lon,p.lat],m=motion(p),steady=m.trk!=null&&!m.turn&&p.gs>80,add=(r,o,d,via)=>{if(o.code===d.code||gcd(o.ll,d.ll)<40)return;const k=o.code+'>'+d.code,x=out.get(k);
    if(x&&!x.inferred)return;if(!x||x.inferred==='track'&&via)out.set(k,{...r,o,d,inferred:via?'stop':'track',via:via?{o:r.o,d:r.d}:null})};
  // a plane coming down within reach of a listed destination is most likely landing there, whatever airport it points at
  // during vectors: then the landing guess makes no new legs
  const reach=p.alt>0?p.alt/150+30:30,nearEnd=[...out.values()].some(r=>gcd(q,r.d.ll)<reach&&!routeWhy(r,p));
  for(const r of [...out.values()]){if(r.inferred==='stop'||r.inferred==='track')continue;
    const S=an.dep;// took off from S: the trip is S→d, if S is on the way or the plane is plainly heading for d
    if(S&&gcd(S.ll,r.o.ll)>25&&gcd(S.ll,r.d.ll)>40){const w=onWay(r.o,S,r.d);if(w||steady&&gcd(q,r.d.ll)>60&&angDiff(m.trk,bearing(q,r.d.ll))<20)add(r,S,r.d,w)}
    const L=nearEnd?null:an.arr;// landing at L: the trip is o→L, if L is on the way or the plane plainly came from o
    if(L&&gcd(L.ll,r.d.ll)>25&&gcd(L.ll,r.o.ll)>100){const w=onWay(r.o,L,r.d),b=m.back;
      if(w||!m.turn&&b&&gcd(b,q)>5&&gcd(q,r.o.ll)>100&&gcd(q,r.o.ll)-gcd(b,r.o.ll)>.7*gcd(b,q)&&xtat({o:r.o,d:L},q).x<30+.04*gcd(r.o.ll,L.ll))add(r,r.o,L,w)}}
  // took off from A and landing at L: that is the trip, whatever the databases say
  if(an.dep&&an.arr&&!nearEnd&&base.size){const r=base.values().next().value;add(r,an.dep,an.arr,false)}
  return [...out.values()]}
// Higher is better. Hard limits are applied before this; this ranks the routes that could all be right.
function routeScore(r,p,ts,an){const q=[p.lon,p.lat],D=gcd(r.o.ll,r.d.ll),toO=gcd(q,r.o.ll),toD=gcd(q,r.d.ll),m=motion(p),t=m.trk,alt=p.alt;let s=0;
  if(toO>30&&toD>30)s-=TUNE.xt*xtat(r,q).x/Math.min(420,70+.12*D);// off the great circle, as a share of what fits() allows
  if(t!=null&&p.gs>80&&!m.turn){if(toD>30)s-=angDiff(t,bearing(q,r.d.ll))/45;if(toO>30)s-=Math.max(0,angDiff(t,bearing(r.o.ll,q))-60)/40}
  const b=m.back;if(b&&gcd(b,q)>5){const g=gcd(b,q);if(toO>20)s-=Math.max(0,gcd(b,r.o.ll)-toO)/g*1.5;if(toD>20)s-=Math.max(0,toD-gcd(b,r.d.ll))/g*1.5}// moving toward the origin or away from the destination
  if(alt!=null&&alt>0&&alt<14000){if(toD<60&&p.rate>800)s-=2;if(toO<60&&p.rate<-800)s-=2}// phase: climbing near the destination or descending near the origin means that end is the other one
  if(alt!=null&&alt>0){if(p.rate<-800&&alt<20000&&toD>200)s-=1.5;if(p.rate>800&&alt<20000&&toO>150)s-=1.5;
    if(alt<12000&&Math.min(toO,toD)>alt/250+25)s-=1;if(alt>28000&&Math.min(toO,toD)<40)s-=1}
  if(ts&&gcd(ts.ll,r.o.ll)<25)s+=3;else if(an.dep&&gcd(an.dep.ll,r.o.ll)<15)s+=2;
  if(an.arr){if(gcd(an.arr.ll,r.d.ll)<15)s+=1.5;else if(toD>(alt>0?alt/150+25:40))s-=TUNE.am}
  if((r.srcs||[]).length>1)s+=TUNE.mu;
  s-=r.inferred==='reverse'?TUNE.rp:r.inferred==='stop'?.8:r.inferred==='track'?1.5:0;
  return s}
// The best candidate that fits the plane now: {r, why, cand} like pickRoute; why/cand describe the listed route when none fits.
// matcher settings: score weights (xt cross-track, am landing airport mismatch, mu both databases agree, rp flipped route) and the lowest score each kind of candidate may be shown at (below it: no route, so "Probably" or unknown)
const TUNE={xt:1.5,am:1,mu:1,rp:.4,gate:1,min:-2.5,rev:-1,trk:-.5,stp:-1};
// opt.not: leave this route out; opt.cur: also report its score (curScore, -1e9 when it no longer fits).
function matchRoute(list,p,ts,opt={}){list=(list||[]).filter(Boolean);if(!list.length||!p)return {r:null,why:null,cand:null};
  const an=anchors(p,ts),C=routeCands(list,p,ts,an),q=[p.lon,p.lat],t=trkOf(p),all=[];let best=null,bs=-1e9,cur=-1e9;
  for(const r of C){if(opt.not&&rkey(r)===rkey(opt.not))continue;if(routeWhy(r,p)||depWhy(r,ts))continue;
    // a database route flipped round needs the plane to be clearly flying it, unless the takeoff point or landing airport says so
    if(TUNE.gate&&r.inferred==='reverse'&&!(ts&&gcd(ts.ll,r.o.ll)<25||an.arr&&gcd(an.arr.ll,r.d.ll)<15||an.dep&&gcd(an.dep.ll,r.o.ll)<15)&&
      !(p.alt!==-1&&t!=null&&(angDiff(t,bearing(q,r.d.ll))<35&&!turning(p)||gcd(q,r.d.ll)<60&&p.rate<500)&&gcd(q,r.o.ll)>40))continue;
    const sc=routeScore(r,p,ts,an);if(opt.cur&&rkey(r)===rkey(opt.cur))cur=sc;if(sc<(r.inferred==='reverse'?TUNE.rev:r.inferred==='track'?TUNE.trk:r.inferred==='stop'?TUNE.stp:TUNE.min))continue;all.push([sc,r]);if(sc>bs){bs=sc;best=r}}
  if(best){let s2=-1e9;for(const [sc,r] of all)if(r!==best&&r.d.code!==best.d.code&&sc>s2)s2=sc;return {r:best,why:null,score:bs,margin:bs-s2,n:all.length,cur}}
  const l=list[0];return {r:null,why:routeWhy(l,p)||depWhy(l,ts)||'the plane doesn’t match it',cand:l}}
const fnOf=(r,p)=>r&&r.iata?fmtFn(r.iata):(p&&(p.cs||p.reg||p.hex.toUpperCase()))||'';
// One short plain-words line on why a route is less than certain; '' when it is a listed route (a tiny note when 2 or more sources agree).
function routeNote(r,p,g){if(!r){if(!g)return '';const m=S.routeMismatch;return `Probably ${g.city||g.code}: descending toward ${g.code}${m&&S.mismatchWhy?`; the listed ${fnOf(m,p)} route doesn’t fit, as ${S.mismatchWhy}`:''}`}
  const k=r.inferred;if(k==='reverse')return `Return of the listed ${fnOf(r,p)?fnOf(r,p)+' ':''}route`;
  if(k==='stop'&&r.via){const c=[r.via.o,r.o,r.d,r.via.d].map(x=>x.code).filter((x,i,l)=>x!==l[i-1]);return `One leg of ${c.join('–')}`}
  if(k==='track'){const t=takeoffAp()||(p&&departAp(p));return t&&t.code===r.o.code?`Inferred from takeoff at ${t.code}`:`Inferred from its heading and descent toward ${r.d.code}`}
  const n=(r.srcs||[]).length;return n>1?`Confirmed by ${n} sources`:''}

// ---------- map ----------
const prefersDark=matchMedia('(prefers-color-scheme: dark)');
const dark=()=>S.theme?S.theme==='dark':prefersDark.matches;
const styleUrl=()=>`https://tiles.openfreemap.org/styles/${dark()?'dark':'positron'}`;
function applyTheme(){const d=dark();document.documentElement.dataset.theme=d?'dark':'light';document.querySelector('meta[name=theme-color]').content=d?'#000000':'#F2F2F7'}
applyTheme();
const view=store.get('view',null);
const map=new maplibregl.Map({container:'map',style:styleUrl(),center:view?view.c:[-40,35],zoom:view?view.z:2.2,attributionControl:{compact:true},maxPitch:0,dragRotate:false,fadeDuration:0});
map.touchZoomRotate.disableRotation();
function planeImage(){
  const s=64,c=document.createElement('canvas');c.width=c.height=s;const x=c.getContext('2d');
  x.translate(s/2,s/2);x.scale(2,2);x.fillStyle='#fff';x.fill(new Path2D(document.getElementById('pl').getAttribute('d')));
  return {width:s,height:s,data:x.getImageData(0,0,s,s).data};
}
const EMPTY={type:'FeatureCollection',features:[]};
function tint(){const d=dark();for(const l of map.getStyle().layers){
  try{if(l.type==='background')map.setPaintProperty(l.id,'background-color',d?'#111214':'#F2F2F4');
  else if(l.type==='fill'&&/water/.test(l.id))map.setPaintProperty(l.id,'fill-color',d?'#05070B':'#C9DAE8');
  else if(l.type==='fill'&&/landcover|landuse|park|wood|grass/.test(l.id))map.setPaintProperty(l.id,'fill-opacity',d?.18:.3);
  else if(l.type==='line'&&/boundary|admin/.test(l.id)&&d)map.setPaintProperty(l.id,'line-color','#3A3B40');
  else if(l.type==='symbol'&&d)map.setPaintProperty(l.id,'text-color','#8E8E93')}catch(e){}}}
function addLayers(){
  try{map.setProjection({type:'globe'})}catch(e){}
  tint();
  if(!map.hasImage('plane'))map.addImage('plane',planeImage(),{sdf:true,pixelRatio:2});
  for(const id of ['planes','sel','route','flown','apts','night','logr','arr'])if(!map.getSource(id))map.addSource(id,{type:'geojson',data:EMPTY});
  const d=dark(),blue=d?'#0A84FF':'#007AFF',ink=d?'#F2F2F7':'#1C1C1E';
  map.addLayer({id:'night',type:'fill',source:'night',paint:{'fill-color':'#000','fill-opacity':d?.3:.07}});
  map.getSource('night').setData(nightPoly(Date.now()));
  // likely arrival corridor (arrivals.json): faint wedges toward the destination, below every route line
  map.addLayer({id:'arr-f',type:'fill',source:'arr',filter:['==',['get','k'],'w'],paint:{'fill-color':blue,'fill-opacity':['*',['get','o'],d?.42:.32]}});
  map.addLayer({id:'arr-l',type:'line',source:'arr',filter:['==',['get','k'],'w'],paint:{'line-color':blue,'line-width':1,'line-opacity':d?.4:.3,'line-dasharray':[2,2]}});
  map.addLayer({id:'arr-h',type:'circle',source:'arr',filter:['==',['get','k'],'h'],paint:{'circle-radius':4,'circle-color':'rgba(0,0,0,0)','circle-stroke-color':blue,'circle-stroke-width':1.6,'circle-stroke-opacity':.8}});
  map.addLayer({id:'arr-t',type:'symbol',source:'arr',filter:['!=',['get','k'],'w'],layout:{'text-field':['get','t'],'text-font':['Noto Sans Regular'],'text-size':11,'text-offset':[0,1.1],'text-anchor':'top','text-max-width':12,'text-optional':true},paint:{'text-color':d?'#AEAEB2':'#3A3A3C','text-halo-color':d?'#000':'#fff','text-halo-width':1.4}});
  map.addLayer({id:'logr',type:'line',source:'logr',layout:{'line-cap':'round'},paint:{'line-color':blue,'line-width':1.6,'line-opacity':.7}});
  map.addLayer({id:'route',type:'line',source:'route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':ink,'line-width':2,'line-dasharray':[1,2.2],'line-opacity':.6}});
  map.addLayer({id:'flown',type:'line',source:'flown',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':blue,'line-width':3.4}});
  map.addLayer({id:'apts',type:'circle',source:'apts',paint:{'circle-radius':5,'circle-color':d?'#000':'#fff','circle-stroke-color':ink,'circle-stroke-width':2.4}});
  map.addLayer({id:'apts-l',type:'symbol',source:'apts',layout:{'text-field':['get','code'],'text-font':['Noto Sans Bold'],'text-size':13,'text-offset':[0,-1.3]},paint:{'text-color':ink,'text-halo-color':d?'#000':'#fff','text-halo-width':1.6}});
  map.addLayer({id:'planes',type:'symbol',source:'planes',layout:{'icon-image':'plane','icon-rotate':['get','trk'],'icon-rotation-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true,
    'icon-size':['interpolate',['linear'],['zoom'],2,['*',.3,['get','k']],6,['*',.48,['get','k']],10,['*',.8,['get','k']]],
    'text-field':['step',['zoom'],'',7.5,['get','cs']],'text-font':['Noto Sans Regular'],'text-size':10.5,'text-offset':[0,1.5],'text-anchor':'top','text-optional':true},
    paint:{'icon-color':ink,'icon-opacity':['case',['==',['get','g'],1],.3,['==',['get','q'],1],.5,.9],'icon-halo-color':d?'rgba(0,0,0,.7)':'rgba(255,255,255,.8)','icon-halo-width':1,
      'text-color':d?'#AEAEB2':'#3A3A3C','text-halo-color':d?'#000':'#fff','text-halo-width':1.2}});
  map.addLayer({id:'sel-glow',type:'circle',source:'sel',paint:{'circle-radius':20,'circle-color':blue,'circle-opacity':.28,'circle-blur':.6,'circle-radius-transition':{duration:900}}});
  map.addLayer({id:'sel',type:'symbol',source:'sel',layout:{'icon-image':'plane','icon-rotate':['get','trk'],'icon-rotation-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true,
    'icon-size':['interpolate',['linear'],['zoom'],2,.6,6,.92,10,1.2]},paint:{'icon-color':d?'#fff':'#000','icon-halo-color':blue,'icon-halo-width':2}});
  setRouteLayers();setLogLayer();render(true);
}
map.on('style.load',addLayers);
// opened offline, the map style can't load: try again once the connection is back
let styleOk=false;map.on('style.load',()=>{styleOk=true});const styleRetry=()=>{if(!styleOk&&navigator.onLine!==false&&!document.hidden)map.setStyle(styleUrl(),{diff:false})};
let styleErr=false;map.on('error',()=>{if(!styleOk)styleErr=true});addEventListener('online',()=>setTimeout(styleRetry,1500));setInterval(()=>{if(styleErr&&!styleOk){styleErr=false;styleRetry()}},15e3);
// phones: map credits start folded into the (i) button instead of a bar across the map
map.once('load',()=>{if(!mobile())return;const a=document.querySelector('.maplibregl-ctrl-attrib');if(a){a.classList.remove('maplibregl-compact-show');a.removeAttribute('open')}});
function nightPoly(now){
  const d=new Date(now),doy=(now-Date.UTC(d.getUTCFullYear(),0,0))/864e5,decl=-23.44*Math.cos(2*Math.PI/365*(doy+10)),dd=Math.abs(decl)<.1?.1*(decl<0?-1:1):decl;
  const sunLon=-((d.getUTCHours()+d.getUTCMinutes()/60)-12)*15,pts=[];
  for(let lo=-180;lo<=180;lo+=2)pts.push([lo,Math.max(-85,Math.min(85,deg(Math.atan(-Math.cos(rad(lo-sunLon))/Math.tan(rad(dd))))))]);
  const pole=dd>0?-85:85;pts.push([180,pole],[-180,pole],pts[0]);
  return {type:'Feature',geometry:{type:'Polygon',coordinates:[pts]},properties:{}};
}
// the night shade moves a quarter degree a minute: not redrawn while the page is hidden, and caught up when it shows again
const nightTick=()=>{if(!document.hidden&&map.getSource('night'))map.getSource('night').setData(nightPoly(Date.now()))};setInterval(nightTick,60e3);
// Polling that only serves a visible page (it returns at once while hidden) is paused while hidden instead of waking the
// page to do nothing; the visibilitychange handler restarts it and catches up (gridPump(), render(true)). ms may be a
// function: during a session the map lanes only refresh on-screen cells every 10 minutes, so they look less often.
const fgT=[];function fgEvery(fn,ms){const t={id:0};t.go=()=>{t.id=setTimeout(()=>{t.id=0;if(!document.hidden)t.go();fn()},typeof ms==='function'?ms():ms)};fgT.push(t);if(!document.hidden)t.go()}
document.addEventListener('visibilitychange',()=>{for(const t of fgT){if(document.hidden){clearTimeout(t.id);t.id=0}else if(!t.id)t.go()}});
prefersDark.addEventListener('change',()=>{if(!S.theme)setTheme()});
function camPad(){return mobile()?{left:0,right:0,top:0,bottom:sheetH(S.sheet)}:{left:428,right:0,top:0,bottom:0}}

// ---------- live traffic ----------
let feedOk=0,feedErr='';
// The site sits behind a login; once it expires every call returns 401. Stop polling and say so, once.
function signedOut(){if(S.signedOut)return;S.signedOut=true;feedState(false,'Signed out');toast('Your sign-in to this site expired. Reload the page to continue.')}
async function api(q){if(S.signedOut)throw new Error('Signed out');const r=await fetch('/api/traffic?'+q,{cache:'no-store'});if(r.status===401){signedOut();throw new Error('Signed out')}const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j}
// Per-source health, shown when hovering the live pill (helps tell which feeds work in this browser).
const SRC={};function srcNote(name,ok,info){const x=SRC[name]||(SRC[name]={ok:0,fail:0,last:''});ok?x.ok++:x.fail++;x.last=info;x.at=Date.now();
  $('feed').title=Object.entries(SRC).map(([k,v])=>`${k}: ${v.ok} ok, ${v.fail} failed (last: ${v.last})`).join('\n')}
function feedState(ok,err){if(ok){feedOk=Date.now();feedErr=''}else feedErr=err||'error'}
// ---------- coverage grid ----------
// The free feeds only answer 250 nm circles. grid.json is a gap-free hexagonal grid of circle centres (~400 nm apart)
// over every area with traffic. Each cell has its own refresh time: cells on screen often, busy cells every few
// minutes, empty ones rarely. Between refreshes planes are projected forward (pos()), so the map stays full of
// real flights at a fraction of the requests. Two lanes fetch cells: airplanes.live straight from the browser
// (each visitor has their own quota) and our server (up to 3 cells per request).
// Quiet mode: while a session runs, only the boarded flight is tracked live (pollSel, every 8 s); every other
// cell refreshes at most every 10 minutes and the map redraws every 15 s.
const QUIET_EVERY=600e3;let quietEnd=0;
const quiet=()=>!!S.focus;
const G={c:[],w:[],last:[],n:[],busy:new Set(),srvBusy:0,srvOff:0,srvFails:0,srvAt:0};
fetch('/grid.json').then(r=>r.json()).then(c=>{if(!Array.isArray(c)||!c.length)return;G.c=c.map(x=>[x[1],x[0]]);G.w=c.map(x=>x[2]||10);G.last=new Array(c.length).fill(0);
  const n=store.get('gridn',null);G.n=Array.isArray(n)&&n.length===c.length?n.map(v=>typeof v==='number'?v:-1):new Array(c.length).fill(-1);gridPump()}).catch(()=>{});
setInterval(()=>{if(G.n.length)store.set('gridn',G.n)},60e3);
// a cell counts as on screen if its circle reaches the view
function cellVis(xy,b){if(!b)return false;const S0=b.getSouth()-4.2,N0=b.getNorth()+4.2;if(xy[1]<S0||xy[1]>N0)return false;let W=b.getWest(),E=b.getEast();if(E-W>=350)return true;
  const m=4.2/Math.max(.2,Math.cos(rad(xy[1])));for(const o of [0,360,-360]){const x=xy[0]+o;if(x>=W-m&&x<=E+m)return true}return false}
function cellEvery(i,vis,z){
  if(quiet())return vis?QUIET_EVERY:QUIET_EVERY*2;
  if(vis&&z>=4.5)return z>=6?30e3:60e3;
  const n=G.n[i]<0?G.w[i]:G.n[i];return n>=60?180e3:n>=15?300e3:n>0?600e3:1200e3}
// due cells, most urgent first: on screen, then long overdue and busy
function dueCells(){const now=Date.now(),b=map.getBounds(),z=map.getZoom(),out=[];
  const q=quiet();for(let i=0;i<G.c.length;i++){if(G.busy.has(i))continue;const vis=cellVis(G.c[i],b);if(q&&!vis)continue;// a session never sweeps the world
    const ev=cellEvery(i,vis,z),sc=(now-G.last[i])/ev;if(sc<1)continue;
    const n=G.n[i]<0?G.w[i]:G.n[i];out.push([Math.min(sc,40)*(vis?(z>=4.5?400:20):1)*(1+Math.min(n,300)/30),i])}
  return out.sort((x,y)=>y[0]-x[0]).map(x=>x[1])}
function cellDone(i,n){G.busy.delete(i);G.last[i]=Date.now();if(n!=null)G.n[i]=n}
function cellFail(i){G.busy.delete(i);const b=map.getBounds(),z=map.getZoom();G.last[i]=Date.now()-cellEvery(i,cellVis(G.c[i],b),z)+20e3}// try again in 20 s
// server lane: up to 3 due cells per request
// While many cells are due (first visit, back from a hidden tab) two requests run at once, one every half second;
// after that one at a time, every 1.5 s at most.
async function gridServer(){
  const now=Date.now();if(G.srvBusy>=2||document.hidden||S.signedOut||now<G.srvOff||!G.c.length)return;
  // while the browser-direct lane is healthy, the server takes only what that lane can't keep up with
  const direct=SRC['airplanes.live']&&SRC['airplanes.live'].ok>0&&!dir.fails,due=dueCells(),rush=due.length>20;
  if(!due.length||direct&&due.length<3||G.srvBusy&&!rush||now-G.srvAt<(rush?500:1500))return;G.srvAt=now;
  const ids=(direct?due.slice(1):due).slice(0,3);if(!ids.length)return;G.srvBusy++;ids.forEach(i=>G.busy.add(i));
  try{const r=await fetch('/api/world?c='+ids.join(','));if(r.status===401){signedOut();throw new Error('Signed out')}const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);
    ingest(j.ac,j.now);
    for(const i of ids){let n=0;for(const a of j.ac)if(a[2]!=null&&gcd(G.c[i],[a[3],a[2]])<250)n++;cellDone(i,n)}
    G.srvFails=0;feedState(true);srcNote('Map (server)',true,`${j.ac.length} planes in ${ids.length} areas`)}
  catch(e){ids.forEach(cellFail);G.srvFails++;G.srvOff=Date.now()+Math.min(120e3,4e3*2**G.srvFails);feedState(false,e.message);srcNote('Map (server)',false,e.message)}
  finally{G.srvBusy--}}
fgEvery(gridServer,()=>quiet()?5e3:500);
// OpenSky fills regions our feed reaches poorly (Asia, Africa, South America), straight from the browser.
// Anonymous use is rate-limited per visitor, so it runs only on the zoomed-out globe and backs off on errors.
const osky={last:0,off:0,fails:0};
async function pumpOpenSky(){
  const now=Date.now();if(document.hidden||quiet()||osky.last&&map.getZoom()>=4.5||now<osky.off||now-osky.last<100e3)return;osky.last=now;
  try{const r=await fetch('https://opensky-network.org/api/states/all?extended=1',{signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error(r.status);const j=await r.json();
    const t=(j.time||now/1000)*1000,arr=[];
    for(const s of j.states||[]){if(s[5]==null||s[6]==null)continue;const old=S.planes.get(s[0]);if(old&&!old.osky&&now-old.t<120e3)continue;
      const c=s[17];arr.push([s[0],(s[1]||'').trim(),s[6],s[5],s[8]?-1:s[7]!=null?Math.round(s[7]*3.28084):null,s[9]!=null?Math.round(s[9]*1.94384):0,s[10],s[11]!=null?Math.round(s[11]*196.85):0,'','',Math.max(0,(t-(s[3]||s[4]||t/1000)*1000)/1000),c>=2&&c<=7?'A'+(c-1):''])}
    ingest(arr,t);for(const a of arr){const p=S.planes.get(a[0]);if(p&&!p.type)p.osky=1}osky.fails=0;feedState(true);srcNote('OpenSky',true,`${arr.length} new planes`)}
  catch(e){srcNote('OpenSky',false,e.message);osky.fails++;osky.off=now+Math.min(3600e3,120e3*2**osky.fails)}
}
fgEvery(pumpOpenSky,()=>quiet()?30e3:5e3);
// browser-direct lane (airplanes.live allows it). The free feeds limit requests per IP address; our server shares
// its addresses with many other sites and gets refused, while each visitor has their own quota. One cell every ~1.1 s.
const dir={off:0,fails:0,busy:0};
const packAc=a=>[String(a.hex||'').trim(),String(a.flight||'').trim(),a.lat,a.lon,a.alt_baro==='ground'?-1:typeof a.alt_baro==='number'?a.alt_baro:null,a.gs??null,a.track??null,a.baro_rate??a.geom_rate??null,a.t||'',a.r||'',a.seen_pos??0,a.category||'',a.desc||'',a.ownOp||'',a.squawk||''];
async function gridDirect(){
  const now=Date.now();if(document.hidden||S.signedOut||now<dir.off||dir.busy||!G.c.length)return;
  const i=dueCells()[0];if(i==null)return;dir.busy=1;G.busy.add(i);const [lo,la]=G.c[i];
  try{const r=await fetch(`https://api.airplanes.live/v2/point/${la}/${lo}/250`,{signal:AbortSignal.timeout(6000)});if(!r.ok)throw new Error(r.status);
    const j=await r.json(),arr=(j.ac||[]).filter(a=>a&&typeof a.lat==='number').map(packAc);ingest(arr,j.now||now);
    cellDone(i,arr.length);dir.fails=0;feedState(true);srcNote('airplanes.live',true,`${arr.length} planes`)}
  catch(e){cellFail(i);srcNote('airplanes.live',false,e.message);dir.fails++;dir.off=Date.now()+Math.min(600e3,5e3*2**dir.fails)}
  finally{dir.busy=0}}
fgEvery(gridDirect,()=>quiet()?5e3:1100);
function gridPump(){gridDirect();gridServer()}
// the selected plane is polled directly, also while the tab is hidden during a session (the pop-out relies on it)
// hidden (a locked phone) the session still polls for the landing, but every 30 s: the radio wakes a quarter as often
let selPolled=0;
async function pollSel(){
  const hex=S.sel;if(!hex||hex==='sim'||(document.hidden&&!S.focus))return;
  if(document.hidden&&Date.now()-selPolled<29e3)return;
  // browser-direct first (free, own rate limit); the server only when the direct feed is failing
  let ac=null,now=Date.now();
  if(Date.now()>=dir.off)try{const r=await fetch(`https://api.airplanes.live/v2/hex/${hex}`,{signal:AbortSignal.timeout(6000)});if(!r.ok)throw new Error(r.status);
    const j=await r.json();ac=(j.ac||[]).filter(a=>a&&typeof a.lat==='number').map(packAc);now=j.now||now;srcNote('airplanes.live',true,'your flight')}catch(e){ac=null}
  if(!ac||!ac.length)try{const j=await api('hex='+hex);ac=j.ac;now=j.now}catch(e){}
  if(!ac)return;selPolled=Date.now();ingest(ac,now);feedState(true);const p=S.planes.get(hex);if(p&&S.sel===hex&&p.t>S.lastSelFix){S.lastSelFix=p.t;onFix(p)}
}
setInterval(pollSel,8000);
setInterval(()=>{const now=Date.now();for(const[h,p]of S.planes)if(h!==S.sel&&h!=='sim'&&now-p.t>(p.alt>8000&&p.gs>150?PROJ_CRUISE+5*MIN:PROJ_LOW+3*MIN))S.planes.delete(h);
  if(rinfo.size>3000)for(const k of [...rinfo.keys()].slice(0,1000))rinfo.delete(k)},15e3);

// ---------- rendering ----------
let lastList=0,glow=0,listHover=false;
function selTrk(now){const p=S.planes.get(S.sel);if(!p)return 0;
  // without a signal the plane is carried toward the destination, so point it that way
  if(S.route&&p.hex!=='sim'&&p.alt!==-1&&now-p.t>60e3&&!S.landedAt)return bearing(selPos(now),S.route.d.ll);return p.trk||0}
let lastQuiet=false,lastPlanes=0,lowPow=false;
{const rm=matchMedia('(prefers-reduced-motion: reduce)'),set=b=>{lowPow=rm.matches||!!(b&&!b.charging)};let bat=null;set();
  rm.addEventListener&&rm.addEventListener('change',()=>set(bat));
  if(navigator.getBattery)navigator.getBattery().then(b=>{bat=b;set(b);b.addEventListener('chargingchange',()=>set(b))}).catch(()=>{})}
// the boarded/selected plane, its glow and the flown line: every second, in every mode
// nothing selected: the empty layers were set once, so the per-second pass only refreshes the pill
let selIdle=false,glowN=0,selLast=null,flownLast=null;
function updateSel(now){
  const sp=S.sel&&S.planes.get(S.sel);
  if(!S.sel&&selIdle){feedPill();return}selIdle=!S.sel;
  // skip updates that would move the plane less than half a pixel (zoomed out that is several seconds of flight): each setData repaints the map several times
  if(sp){const c=selPos(now),t=selTrk(now),xy=map.project(c),L=selLast,key=S.sel+'|'+map.getZoom().toFixed(2);
    if(L&&L.key===key&&Math.hypot(xy.x-L.x,xy.y-L.y)<.5&&Math.abs(((t-L.t+540)%360)-180)<1&&now-L.at<30e3){feedPill();return}
    selLast={key,x:xy.x,y:xy.y,t,at:now}}else selLast=null;
  map.getSource('sel').setData(sp?{type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:selPos(now)},properties:{trk:selTrk(now)}}]}:EMPTY);
  // the pulse is a 900 ms transition, so it keeps the map repainting: only while a plane is selected, every 4th second in a session or on low power
  if(sp&&(!(lowPow||S.focus)||++glowN%4===0)&&map.getLayer('sel-glow')){glow=1-glow;map.setPaintProperty('sel-glow','circle-radius',glow?26:16)}
  setFlown(now);feedPill()}
function render(force){
  simTick(Date.now());
  if(document.hidden&&!force)return;
  if(!map.isStyleLoaded()||!map.getSource('planes'))return;
  const now=Date.now(),q=quiet();
  if(q!==lastQuiet){if(!q)quietEnd=now;lastQuiet=q;lastPlanes=0}
  // A plane at 450 kt moves under a pixel per second below zoom 7: redraw the crowd only as often as it visibly moves.
  // Study and Logbook cover the map, so the crowd redraws as slowly as in a session; on low power (battery or reduced motion) never faster than 10 s zoomed out, 5 s zoomed in
  const z=map.getZoom();let every=q?15e3:S.view==='study'||S.view==='logbook'?10e3:z<5?10e3:z<7?3e3:1e3;if(lowPow)every=Math.max(every,z<7?10e3:5e3);
  if(!force&&now-lastPlanes<every-50){updateSel(now);feedTick(now);return}
  lastPlanes=now;const feats=[];let n=0;
  // zoomed in, only planes near the view go to the map (the rest still count as live)
  let bb=z>=5&&map.getBounds();if(bb&&(bb.getWest()<-180||bb.getEast()>180))bb=null;// no culling across the date line
  const w=bb&&(bb.getEast()-bb.getWest())*.6,h=bb&&(bb.getNorth()-bb.getSouth())*.6;
  for(const p of S.planes.values()){
    if(p.hex===S.sel||p.hex==='sim')continue;if(!passes(p))continue;
    const xy=pos(p,now);if(bb&&(xy[1]<bb.getSouth()-h||xy[1]>bb.getNorth()+h||xy[0]<bb.getWest()-w||xy[0]>bb.getEast()+w)){n++;continue}
    const k=/^A[45]/.test(p.cat)?1.22:/^A1|^B/.test(p.cat)||!AIRLINE_CS.test(p.cs||'')?.72:1;
    feats.push({type:'Feature',geometry:{type:'Point',coordinates:xy},properties:{hex:p.hex,trk:p.trk||0,cs:p.cs||p.reg||'',g:p.alt===-1||now-p.t>PROJ_CRUISE?1:0,q:q?1:0,k}});n++;
  }
  map.getSource('planes').setData({type:'FeatureCollection',features:feats});
  S.feed.n=n;updateSel(now);feedTick(now);
}
// list and route lookups keep their own pace, whatever the map redraw rate
// a periodic redraw must not pull keyboard focus out of a list: wait while focus is inside it
const kbIn=sel=>{const a=document.activeElement;return !!(a&&a!==document.body&&a.closest&&a.closest(sel))};
function feedTick(now){
  if(now-lastList>3000&&!listHover&&!kbIn('#list,#fams,#saved,#soon')){lastList=now;if(S.view==='home')renderList();if(S.view==='saved')renderSavedList()}
  feedRoutes()}
setInterval(()=>render(false),1000);
function feedPill(){if(document.hidden)return;const el=$('feed'),ok=Date.now()-feedOk<90e3;setLive(el,[ok?'ok':feedErr?'warn':'',S.signedOut?'Reload to sign in':ok?`${n0(S.feed.n)} live`:feedErr?'Reconnecting':'Connecting'])}

// ---------- lists ----------
const rinfo=new Map();
// The list's route for a plane: the best fit among adsbdb's route, adsb.lol's legs and the observed legs (same matcher as the flight
// view, without the OpenSky takeoff point). Remembered per position fix.
const lrC=new WeakMap();
function liveRoute(p){const x=p.cs&&rinfo.get(p.cs);if(!x||x.pending)return null;const l=lolCache.get(p.cs),ls=l&&l.rs||null,ob=obsSync(p.cs),c=lrC.get(p);
  if(c&&c.x===x&&c.l===ls&&c.ob===ob&&c.n===KNOWN.size)return c.r;
  let r=matchRoute([x.r,...(ls||[]),...(ob||[])],p,null).r;if(!r&&!l)lolQueue(p);// adsb.lol is only asked when adsbdb's route is missing or doesn't fit
  lrC.set(p,{x,l:ls,ob,n:KNOWN.size,r});return r}
// Minutes to touchdown. A plane still climbing or slowed by ATC will speed up to cruise, so far from the destination
// we assume a typical cruise ground speed rather than today's speed; close in, the real speed (min 160 kt) is better.
function cruiseKt(p){return famOf(p.type)==='prop'?270:famOf(p.type)==='crj'||famOf(p.type)==='emb'?410:450}
// Observed ground speed of the selected plane over the last 10-15 min of its trail (entries are [lon,lat,trk,t]; older saved ones have no t), or 0.
function gsAvg(p){if(p.hex!==S.sel||p.stub)return 0;const T=S.trail,n=T.length,l=T[n-1];if(n<2||!l||!isN(l[3]))return 0;let j=n-1,d=0;
  while(j>0&&isN(T[j-1][3])&&l[3]-T[j-1][3]<=15*MIN){j--;d+=gcd([T[j][0],T[j][1]],[T[j+1][0],T[j+1][1]])}
  const dt=l[3]-T[j][3];return dt>=6*MIN?d/dt*HR:0}
// In established cruise the plane's real ground speed (headwind included) is the best guide, so use it all the way; typical cruise is assumed only for climbing or low planes.
function etaMin(p,left,sr){if(!sr)return etaBase(p,left);S.wmode=null;const we=windEta(p,left);if(we!=null)return we;return etaBase(p,left)}// sr: left is the selected plane's distance to S.route, so wind mode may apply
// What the formula below misses (climb, slowing down, the turns before the runway), in tenths of a minute: rows are distances ECD, columns
// heights of 0 to 40,000 ft in steps of 10,000, first level or descending, then climbing. Fitted on 748,000 readings of real landings
// (wip/model/fit_eta_corr.py). On 124,000 readings of other planes the average error fell from 5.1 to 4.1 min. Copies: netlify/functions/pick.mts, the iPhone script.
const ECD=[0,5,10,30,60,100,150,250,400,700],EC=[[0,0,0,0,0,-17,71,74,45,35,-39,80,117,78,62,-11,19,99,96,77,15,21,35,71,78,-36,20,37,37,52,-71,-26,12,23,15,-23,-4,-2,-2,0,14,25,28,10,12,11,9,9,14,10],[0,0,0,0,0,14,45,45,36,31,3,46,67,61,55,12,41,66,69,66,-16,15,43,56,61,-93,-19,22,37,44,-166,-72,-4,7,19,-33,-40,-31,-1,6,24,2,-6,23,28,7,-14,-20,19,26]];
function etaCorr(alt,rate,left){let i=0;while(i<8&&left>=ECD[i+1])i++;const f=Math.min(1,Math.max(0,(left-ECD[i])/(ECD[i+1]-ECD[i]))),h=Math.min(40,Math.max(0,(alt||0)/1e3)),j=Math.min(3,Math.floor(h/10)),g=h/10-j,c=Math.min(1,Math.max(0,(rate||0)/1e3)),
  at=T=>(T[i*5+j]*(1-f)+T[i*5+5+j]*f)*(1-g)+(T[i*5+1+j]*(1-f)+T[i*5+6+j]*f)*g;return (at(EC[0])*(1-c)+at(EC[1])*c)/10}
function etaBase(p,left){const cr=p.alt>=25000&&Math.abs(p.rate||0)<300,g=cr?gsAvg(p)||p.gs||0:0,gg=cr&&g>=100?g:p.gs||0,
  far=cr&&g>=100?g:Math.max(p.gs||0,cruiseKt(p)*Math.min(1,.75+left/2000)),near=Math.max(gg,160),w=Math.min(1,Math.max(0,(left-150)/100)),v=near+(far-near)*w;return Math.max(Math.min(.2,left/10),left/v*60+Math.min(10,left/20)+etaCorr(p.alt,p.rate,left))}
function minsLeft(p,r,now){return etaMin(p,gcd(pos(p,now),r.d.ll),p.hex===S.sel&&r===S.route)}
function bigNum(ms){const m=Math.max(0,Math.round(ms/MIN));return m<60?[m,'MIN']:m<600?[`${Math.floor(m/60)}:${pad(m%60)}`,'HRS']:[Math.round(m/60),'HRS']}
const planeBadge='<span class="pl"><svg viewBox="-15 -15 30 30"><use href="#pl"/></svg></span>';
const lt=(code,ms)=>esc(tsplit(localAt(code,ms)||clock(ms)).t);
function rowHTML(p,now,why){
  const r=liveRoute(p),al=alName(p)||(r&&r.airline)||'',name=fnOf(r,p),wl=why?`<span class="why">${esc(why)}</span>`:'';
  if(r&&p.alt!==-1){needTz(r.o);needTz(r.d);
    const m=minsLeft(p,r,now),[v,u]=bigNum(m*MIN),eta=now+m*MIN,tko=takeoffEstFor(p,r,now);
    return `<button class="fl" data-hex="${esc(p.hex)}"><span class="big"><b class="num">${v}</b><small>${u}</small></span><span class="m"><small>${esc(name)}${al?' · '+esc(al):''}</small><b>${esc(r.o.city)} to ${esc(r.d.city)}</b><span class="tm num"><span><i>${esc(r.o.code)}</i> ${lt(r.o.code,tko)}</span><span><i>${esc(r.d.code)}</i> ${lt(r.d.code,eta)}</span></span>${wl}</span><span class="rt"><b class="st-ok">${esc(phaseOf(p))}</b>${esc(p.type||'')}</span></button>`;
  }
  const sub=[al,typeName(p)].filter(Boolean).join(' · ')||'Aircraft';
  return `<button class="fl" data-hex="${esc(p.hex)}"><span class="big">${planeBadge}</span><span class="m"><small>${esc(sub)}</small><b>${esc(name)}</b>${wl}</span><span class="rt num"><b>${p.alt===-1?'Ground':p.alt!=null?fA(p.alt):'—'}</b>${p.gs?fS(p.gs):''}</span></button>`;
}
function fracAt(r,q){const a=gcd(r.o.ll,q),b=gcd(q,r.d.ll);return Math.min(1,Math.max(0,a/(a+b||1)))}
function inBounds(b,q){return b.contains(q)||b.contains([q[0]+360,q[1]])||b.contains([q[0]-360,q[1]])}
function inView(){const b=map.getBounds(),now=Date.now(),c=map.getCenter(),out=[];
  // Nearest first, but flights before ground traffic: parked and taxiing planes sort as if 400 nm away, unknown types 150 nm.
  for(const p of S.planes.values()){if(p.hex==='sim'||!passes(p)||/^C/.test(p.cat))continue;const q=pos(p,now);if(inBounds(b,q))out.push([gcd(q,[c.lng,c.lat])+(p.alt===-1||p.gs>0&&p.gs<50&&(p.alt??0)<2000?400:0)+(isAirliner(p)?0:p.type?250:300),p])}
  return out.sort((a,b)=>a[0]-b[0]).map(x=>x[1])}
function inViewAll(){const b=map.getBounds(),now=Date.now(),out=[];for(const p of S.planes.values()){if(p.hex==='sim'||(S.f.airliners&&!isAirliner(p)))continue;if(inBounds(b,pos(p,now)))out.push(p)}return out}
let rq=[],rBusy=0,routeOff=0;
// adsbdb refused or failed: back off for everyone instead of asking again every second
const routeFail=cs=>{rinfo.delete(cs);routeOff=Date.now()+30e3};
function feedRoutes(){
  if(S.view!=='home'||S.tab==='sched'||Date.now()<routeOff)return;
  // only the planes the list can show (nearest first): looking up every plane in view floods the free route service
  const want=inView().filter(p=>isAirliner(p)&&p.cs).slice(0,S.tab==='time'||S.f.haul!=='all'?150:50).filter(p=>!rinfo.has(p.cs));
  rq=want.map(p=>p.cs);
  while(rBusy<4&&rq.length){const cs=rq.shift();rinfo.set(cs,{pending:true});rBusy++;
    routeFor(cs).then(r=>rinfo.set(cs,{r})).catch(()=>routeFail(cs)).finally(()=>{rBusy--})}
}
const SKEL='<div class="sk"></div>'.repeat(5);
const setHTML=(el,h)=>{if(el._h!==h){el._h=h;el.innerHTML=h}};
// per-second redraws write only what changed (an unchanged write still costs a style pass)
const setText=(el,t)=>{if(el.textContent!==t)el.textContent=t},setAttr=(el,k,v)=>{if(el.getAttribute(k)!==v)el.setAttribute(k,v)};
function famChips(){
  const cnt=new Map();for(const p of inViewAll()){const f=famOf(p.type);if(f)cnt.set(f,(cnt.get(f)||0)+1)}
  const n=nFilters();
  $('fams').innerHTML=`<button class="chip more" data-filt="1">Filters${n?` <b>${n}</b>`:''}</button><button class="chip" data-fam="" aria-pressed="${!S.f.fam.size}">All aircraft</button>`+
    FAMS.filter(f=>cnt.get(f[0])||S.f.fam.has(f[0])).map(f=>`<button class="chip" data-fam="${f[0]}" aria-pressed="${S.f.fam.has(f[0])}">${f[1]}<small>${cnt.get(f[0])||0}</small></button>`).join('');
}
function renderList(){
  const now=Date.now(),sched=S.tab==='sched';$('schedX').hidden=!sched;
  $('listH').textContent=sched?'In the air now':S.tab==='time'?'Landing soon':'Nearby';
  if(sched){renderSched(now);return}
  famChips();
  let v=inView();
  if(S.f.haul!=='all')v=v.filter(p=>{const r=liveRoute(p);return r&&haulOf(gcd(r.o.ll,r.d.ll))===S.f.haul});
  if(S.tab==='time')v=v.filter(p=>liveRoute(p)&&p.alt!==-1&&minsLeft(p,liveRoute(p),now)>=3).map(p=>[minsLeft(p,liveRoute(p),now),p]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
  const pending=[...rinfo.values()].some(x=>x.pending);
  $('inview').textContent=`${n0(v.length)} ${S.tab==='time'?'with routes':'in view'}`;
  const loading=!feedOk&&!feedErr;
  setHTML($('list'),v.slice(0,40).map(p=>rowHTML(p,now)).join('')||(loading||(S.tab!=='near'||S.f.haul!=='all')&&(pending||rq.length)?SKEL:`<div class="empty">${feedErr&&!feedOk?'Live data is paused. Retrying…':nFilters()?'No flights match your filters here.':'No flights here. Move or zoom the map.'}</div>`));
}

// ---------- timetable ----------
function loadSched(){
  let r;try{r=SC.parseCSV(S.custom||SC.SAMPLE)}catch(e){S.custom=null;store.set('csv',null);r=SC.parseCSV(SC.SAMPLE)}
  S.sched=r.rows;
  $('src').textContent=S.custom?`Your schedule: ${r.rows.length} flights. Times are read as each airport's local time.`:'Sample United timetable (some flights may no longer operate). Load your own CSV with Departs, Arrives, Flight #, Dept. Time and Arrival Time columns.';
  $('csvReset').hidden=!S.custom;
  $('skip').textContent=[r.bad.length?`Skipped airports without time-zone data: ${r.bad.join(', ')}.`:'',r.badTime?`Skipped ${r.badTime} rows with unreadable times.`:''].join(' ').trim();
}
const schedHaul=f=>({UX:'s',NB:'m',WB:'l'})[f.cls];
let schedMap=new Map();
function schedRow(f,i,kind,now){
  const k=`${f.fn}|${f.from}|${i.dep}`;schedMap.set(k,{f,i});const land=i.arr-Math.min(8*MIN,.05*(i.arr-i.dep));
  const [v,u]=bigNum(kind==='air'?land-now:i.dep-now);
  return `<button class="fl" data-sk="${esc(k)}"><span class="big"><b class="num">${v}</b><small>${u}</small></span><span class="m"><small>${esc(fmtFn(f.fn))} · ${esc((SC.AC[f.eq]||[f.eq||'Aircraft'])[0])}</small><b>${esc(SC.AP[f.from][3])} to ${esc(SC.AP[f.to][3])}</b><span class="tm num"><span><i>${esc(f.from)}</i> ${lt(f.from,i.dep)}</span><span><i>${esc(f.to)}</i> ${lt(f.to,i.arr)}</span></span></span><span class="rt"><b class="${kind==='air'?'st-ok':'st-mute'}">${kind==='air'?'In flight':'Departs'}</b>${kind==='air'?'to land':'scheduled'}</span></button>`;
}
function renderSched(now){
  schedMap=new Map();const air=[],soon=[];
  for(const f of S.sched){if(S.f.haul!=='all'&&schedHaul(f)!==S.f.haul)continue;
    for(const i of SC.instances(f,now,[-1,0,1])){if(now>=i.dep&&now<i.arr)air.push([f,i]);else if(i.dep>now&&i.dep-now<=3*HR)soon.push([f,i])}}
  air.sort((a,b)=>a[1].arr-b[1].arr);soon.sort((a,b)=>a[1].dep-b[1].dep);
  $('inview').textContent=`${air.length} airborne`;$('fams').innerHTML='';
  $('list').innerHTML=air.slice(0,60).map(([f,i])=>schedRow(f,i,'air',now)).join('')||'<div class="empty">No scheduled flights in the air right now.</div>';
  $('soon').innerHTML=soon.slice(0,30).map(([f,i])=>schedRow(f,i,'soon',now)).join('')||'<div class="empty">Nothing departs in the next 3 hours.</div>';
}
const apRoute=f=>({o:{code:f.from,city:SC.AP[f.from][3],ll:SC.ll(f.from)},d:{code:f.to,city:SC.AP[f.to][3],ll:SC.ll(f.to)},airline:/^UA\d/.test(f.fn)?'United Airlines':'',iata:IATA_FN.test(f.fn)?f.fn:'',icao:''});
async function openSched(k){
  const x=schedMap.get(k);if(!x)return;const {f,i}=x,route=apRoute(f),now=Date.now(),num=String(+(f.fn.match(/\d+/)||[0])[0]);
  if(S.focus){toast('End your focus session first.');return}
  if(now<i.arr&&f.cls!=='UX'){
    toast(`Looking for ${fmtFn(f.fn)}…`);
    try{let cs=/^UA\d/.test(f.fn)?'UAL'+num:null;if(!cs){const r=await routeFor(f.fn);cs=r&&r.icao}
      if(cs){const j=await api('cs='+encodeURIComponent(cs));ingest(j.ac,j.now);const a=j.ac.find(a=>{const p=S.planes.get(a[0]);return p&&plausible(route,p)});if(a){await select(a[0],true,{route});return}}}catch(e){}
  }
  startSim(SC.model(f,i.dep,i.arr,false),route,'sched',(SC.AC[f.eq]||[''])[0]);
  toast(`${fmtFn(f.fn)} isn't broadcasting, so it follows the timetable.`);
}

// ---------- simulated flights ----------
function simModel(A,B,dep,T,cls){
  const D=gcd(A,B),tOut=Math.min(15*MIN,.08*T),tIn=Math.min(8*MIN,.05*T),air=T-tOut-tIn;let cl=22*MIN,de=30*MIN;
  if(cl+de>.6*air){const s=.6*air/(cl+de);cl*=s;de*=s}const cr=air-cl-de;
  return {f:{cls},dep,arr:dep+T,T,A,B,D,tOut,tIn,cl,cr,de,V:D/(.65*cl+cr+.7*de),alt:({UX:33000,NB:35000,WB:37000})[cls]||35000,sim:true,key:'sim'};
}
function startSim(m,route,kind,desc){
  if(S.focus){toast('End your focus session first.');return}
  S.token++;S.sim={m,kind,route,desc};S.sel='sim';S.route=route;S.trail=[];S.alts=[];S.maxAlt=0;S.ac=null;S.routeMismatch=null;S.landedAt=null;S.eta=m.arr-m.tIn;S.wx=null;
  simTick(Date.now());show('flight');setRouteLayers();renderFlight();fitRoute();loadWx(route);setHash('');
}
function simTick(now){
  const s=S.sim;if(!s)return;const m=s.m,st=SC.state(m,now),ahead=SC.interp(m.A,m.B,Math.min(1,st.fr+.003));
  const ground=['At gate','Taxi out','Taxi in','Arrived'].includes(st.ph);
  S.planes.set('sim',{hex:'sim',cs:s.route.iata||'SIM',lat:st.pos[1],lon:st.pos[0],alt:ground?-1:st.alt,gs:st.gs||0,trk:bearing(st.pos,ahead),rate:st.ph==='Climb'?2200:st.ph==='Descent'?-1800:0,
    type:'',reg:'',cat:'A3',desc:s.desc||'',op:'',sq:'',t:now,simPh:st.ph});
  const p=S.planes.get('sim');if(S.sel==='sim'&&S.route&&now-(S.lastSimAlt||0)>20e3){S.lastSimAlt=now;if(p.alt>0){S.alts.push([fracAt(S.route,[p.lon,p.lat]),p.alt]);S.maxAlt=Math.max(S.maxAlt,p.alt)}}
  if(!S.landedAt&&now>=m.arr-m.tIn){S.landedAt=m.arr-m.tIn;if(S.focus&&S.focus.hex==='sim'){S.focus.landedAt=S.landedAt;store.set('focus',S.focus)}}
  topOfDescent(p);window.CABIN?.onFix(p);
}
function fitRoute(){const r=S.route;if(!r)return;S.follow=false;const D=gcd(r.o.ll,r.d.ll),pad0=camPad();
  if(D>2200){map.easeTo({center:interp(r.o.ll,r.d.ll,.5),zoom:D>5500?1.2:D>3500?1.7:2.3,padding:pad0,duration:1100});return}
  const pts=arc(r.o.ll,r.d.ll,32);const b=new maplibregl.LngLatBounds(pts[0],pts[0]);for(const q of pts)b.extend(q);
  map.fitBounds(b,{padding:{left:pad0.left+70,right:pad0.right+80,top:pad0.top+70,bottom:pad0.bottom+50},maxZoom:7,duration:1100})}
function topOfDescent(p){const f=S.focus;if(!f||!p||f.tod||f.hex!==p.hex)return;
  if(p.rate<-800&&p.alt>16000&&phaseOf(p)==='Descending'){f.tod=true;store.set('focus',f);notify('Top of descent',`About ${dur((S.eta||f.eta)-Date.now())} to go. Start wrapping up.`,[660,880])}}

// ---------- airport searches: "to JFK", "from Chicago", "ORD to LAX", "JFK-LHR" ----------
let scAps=false;function knownAps(){if(!scAps&&typeof SC!=='undefined'&&SC){scAps=true;for(const c in SC.AP){const a=KNOWN.get(c),city=SC.AP[c][3];if(a)a.city=city;else noteAp({code:c,city,name:city,ll:SC.ll(c)})}}return KNOWN}
// Full airport table (3,245 airports with scheduled service, from OurAirports), loaded after start or on first search.
let apLoad=0,apP=null;
// Airport tables name cities like "Chicago/Rockford" or "Oslo (Gardermoen)". Show the one name a traveller would say.
const CITY_FIX={RFD:'Rockford',RDU:'Raleigh-Durham',DFW:'Dallas-Fort Worth',MSP:'Minneapolis',HHN:'Frankfurt-Hahn',CGN:'Cologne',ABE:'Allentown',AVP:'Scranton',BMI:'Bloomington',GSP:'Greenville',PVD:'Providence',SRQ:'Sarasota',NBJ:'Luanda',PLZ:'Gqeberha',VST:'Västerås'};
const cityName=(c,code)=>CITY_FIX[code]||String(c||'').replace(/\s*\([^)]*\)\s*/g,' ').split(/\s*\/\s*/)[0].trim().replace(/ (De|Da|Do|Dos|Das|Del|La|Le) /g,m=>m.toLowerCase())||c;
function loadAirports(){if(apLoad)return apP;apLoad=1;return apP=fetch('/airports.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(rows=>{knownAps();
  for(const [c,i,la,lo,city,name,t,tz,el] of rows){const a=KNOWN.get(c);if(a){a.big=t==='l';if(!a.icao)a.icao=i;if(tz)a.tz=tz;if(el)a.el=el}else KNOWN.set(c,{code:c,icao:i,city:cityName(city||name,c),name,ll:[lo,la],big:t==='l',tz,el:el||0})}
  apLoad=2}).then(()=>{try{if($('q').value.trim())search();if(S.view==='flight')renderFlight();else if(S.view==='focus')renderFocus();renderList()}catch(e){console.error(e)}},()=>{apLoad=3;setTimeout(()=>{if(apLoad===3)apLoad=0},60e3)})}
setTimeout(loadAirports,4000);
// Airports a phrase names: an exact IATA/ICAO code, else every airport whose city or name starts with it (up to 6).
const fold=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
// Cities whose airports sit under different town names in airport tables.
const METRO={'NEW YORK':'JFK LGA EWR','LONDON':'LHR LGW STN LTN LCY','WASHINGTON':'IAD DCA BWI','TOKYO':'HND NRT','PARIS':'CDG ORY','SAN FRANCISCO':'SFO OAK SJC','BAY AREA':'SFO OAK SJC',
  'LOS ANGELES':'LAX BUR LGB SNA ONT','MILAN':'MXP LIN BGY','MOSCOW':'SVO DME VKO','SHANGHAI':'PVG SHA','BEIJING':'PEK PKX','SEOUL':'ICN GMP','SAO PAULO':'GRU CGH VCP',
  'BUENOS AIRES':'EZE AEP','DALLAS':'DFW DAL','HOUSTON':'IAH HOU','MIAMI':'MIA FLL','TORONTO':'YYZ YTZ','STOCKHOLM':'ARN BMA','ISTANBUL':'IST SAW','BANGKOK':'BKK DMK',
  'OSAKA':'KIX ITM','DUBAI':'DXB DWC','ROME':'FCO CIA','CHICAGO':'ORD MDW','RIO DE JANEIRO':'GIG SDU','MEXICO CITY':'MEX NLU','ORLANDO':'MCO SFB','DETROIT':'DTW','BOSTON':'BOS'};
function apFind(t){const T=fold(t.trim()).replace(/\s+(AIRPORT|INTL|INTERNATIONAL)$/,'');if(T.length<3)return [];const all=[...knownAps().values()];
  const ex=all.filter(a=>a.code===T||a.icao===T);if(ex.length)return ex.slice(0,1);
  const mk=T.length>=4&&Object.keys(METRO).find(k=>k.startsWith(T));if(mk){const g=METRO[mk].split(' ').map(c=>KNOWN.get(c)).filter(Boolean);if(g.length)return g}
  const word=new RegExp('(^|[^A-Z])'+T.replace(/[^A-Z0-9 ]/g,''));
  let m=all.filter(a=>fold(a.city).startsWith(T)||word.test(fold(a.name)));
  if(m.some(a=>a.big!==false))m=m.filter(a=>a.big!==false);// a city's main airports, not every airstrip near it
  m.sort((a,b)=>(b.big?1:0)-(a.big?1:0));return m.slice(0,6)}
function parseRouteQ(raw){const s=raw.trim().replace(/^flights?\s+/i,'');let m,o=null,d=null;
  if(m=s.match(/^(?:from|leaving|departing(?:\s+from)?)\s+(.+?)(?:\s+(?:to|into)\s+(.+))?$/i)){o=m[1];d=m[2]||null}
  else if(m=s.match(/^(?:to|into|arriving(?:\s+(?:at|in))?|landing\s+(?:at|in)|going\s+to)\s+(.+)$/i))d=m[1];
  else if(m=s.match(/^([A-Za-z]{3,4})\s*(?:-+|–|—|>|→|->)\s*([A-Za-z]{3,4})$/))[o,d]=[m[1],m[2]];
  else if(m=s.match(/^(.+?)\s+(?:to|→|->|>)\s+(.+)$/i)){o=m[1];d=m[2]}
  else return null;
  const O=o?apFind(o):null,D=d?apFind(d):null;if(o&&!O.length||d&&!D.length)return null;return {o:O,d:D}}
const apLabel=a=>a.length===1?`${a[0].city} (${a[0].code})`:`${a[0].city} (${a.map(x=>x.code).join(', ')})`;
// Planes we haven't looked up yet that could be on this route: near the airport and pointing the right way.
// Their routes are fetched in the background and the results refresh as answers arrive.
let rsQ=[],rsBusy=0;
function rsPump(){while(rsBusy<6&&rsQ.length&&Date.now()>=routeOff){const cs=rsQ.shift();if(rinfo.has(cs))continue;rinfo.set(cs,{pending:true});rsBusy++;
  routeFor(cs).then(r=>rinfo.set(cs,{r})).catch(()=>routeFail(cs)).finally(()=>{rsBusy--;rsPump()})}}
const rsLoaded=new Map();
function rsLoad(rq){const pts=[...(rq.o||[]),...(rq.d||[])].slice(0,4).map(a=>a.ll);
  if(rq.o&&rq.d){const D=gcd(rq.o[0].ll,rq.d[0].ll);if(D>500)pts.push(interp(rq.o[0].ll,rq.d[0].ll,.5))}
  for(const ll of pts){const k=ll.map(v=>v.toFixed(1)).join(',');if(Date.now()-(rsLoaded.get(k)||0)<60e3)continue;rsLoaded.set(k,Date.now());
    api(`lat=${ll[1].toFixed(2)}&lon=${ll[0].toFixed(2)}`).then(j=>{ingest(j.ac,j.now);feedState(true)}).catch(()=>rsLoaded.delete(k))}}
function routeSearch(rq){rsLoad(rq);
  const now=Date.now(),inSet=(set,a)=>set.some(x=>x.code===a.code),hits=[],cand=[];
  for(const p of S.planes.values()){if(p.hex==='sim'||!p.cs||p.alt===-1)continue;const r=liveRoute(p),q=pos(p,now);
    if(r){if((!rq.o||inSet(rq.o,r.o))&&(!rq.d||inSet(rq.d,r.d)))hits.push([rq.d?minsLeft(p,r,now):gcd(q,r.o.ll),p]);continue}
    if(rinfo.has(p.cs)||!isAirliner(p))continue;
    // nearest named airport, and whether the plane points toward it (arrivals) or away from it (departures)
    let best=1e9;for(const a of rq.d||rq.o){const dd=gcd(q,a.ll);if(dd>2500)continue;
      const off=p.trk==null?0:angDiff(p.trk,bearing(q,a.ll));if(rq.d?off<60:off>100||dd<30)best=Math.min(best,dd)}
    if(best<1e9)cand.push([best,p.cs])}
  cand.sort((a,b)=>a[0]-b[0]);rsQ=cand.slice(0,80).map(x=>x[1]);rsPump();
  hits.sort((a,b)=>a[0]-b[0]);const pending=rsQ.length+rsBusy;
  return {hits:hits.map(x=>x[1]),pending}}
// Frame every plane in the current route search, plus the airports it names.
// After landing: live departures from the arrival airport, newest first (the most flight left to focus on).
function connectFrom(code,ll){if(S.focus)endFocus();deselect();show('home');
  $('q').value='from '+code;search();map.flyTo({center:ll,zoom:6.2,padding:camPad(),duration:1400});
  if(mobile())snap('half');toast(`Looking for flights leaving ${code}…`)}
function fitHits(){const now=Date.now(),b=new maplibregl.LngLatBounds();let n=0;
  for(const h of S.hits||[]){const p=S.planes.get(h);if(p){b.extend(pos(p,now));n++}}
  for(const a of (S.rq&&[...(S.rq.o||[]),...(S.rq.d||[])])||[])b.extend(a.ll);
  if(!n)return;const pd=camPad();if(mobile())snap('peek');
  map.fitBounds(b,{padding:{left:pd.left+60,right:pd.right+70,top:pd.top+60,bottom:(mobile()?sheetH('peek'):pd.bottom)+40},maxZoom:8,duration:1000})}
function search(){
  const raw=$('q').value.trim(),q=raw.toUpperCase().replace(/\s+/g,''),cs=toCallsign(q),qw=raw.toUpperCase();$('resG').hidden=!q;if(!q){$('res').innerHTML='';S.rq=null;return}
  loadAirports();const rq=parseRouteQ(raw);S.rq=rq;
  // a bare airport or city ("JFK", "Denver"): offer arrivals and departures as one tap each
  const bare=!rq&&raw.length>=3&&!/^[A-Z0-9]{2,3}\s?\d{1,4}[A-Z]?$/i.test(raw)?apFind(raw):[];
  const apChips=bare.length?`<div class="apq"><button class="chip" data-rq="to ${esc(raw)}">${ARR_DN}Landing at ${esc(apLabel(bare))}</button><button class="chip" data-rq="from ${esc(raw)}">${ARR_UP}Departing from ${esc(apLabel(bare))}</button></div>`:'';
  if(rq){const {hits,pending}=routeSearch(rq);S.hits=hits.slice(0,20).map(p=>p.hex);
    const what=`${rq.o?'from <b>'+esc(apLabel(rq.o))+'</b>':''}${rq.o&&rq.d?' ':''}${rq.d?'to <b>'+esc(apLabel(rq.d))+'</b>':''}`;
    const cityOf=a=>esc(a[0].city),codes=a=>a.map(x=>x.code).join(', ');
    const title=rq.o&&rq.d?`${cityOf(rq.o)} to ${cityOf(rq.d)}`:rq.d?`Flights to ${cityOf(rq.d)}`:`Flights from ${cityOf(rq.o)}`;
    const sub=[rq.o&&rq.d?`${codes(rq.o)} → ${codes(rq.d)}`:codes(rq.d||rq.o),hits.length?n0(hits.length)+' in the air':'',pending?'checking nearby planes…':''].filter(Boolean).join(' · ');
    const head=`<div class="rqh"><div><b>${title}</b><span class="num">${sub}</span></div>${hits.length?'<button class="lnk" data-act="fitHits">Show on map</button>':''}</div>`;
    setHTML($('res'),head+(hits.slice(0,20).map(p=>rowHTML(p,Date.now())).join('')||(pending?SKEL:`<div class="empty">No flights ${what} in the air right now that we can see.</div>`)));return}
  // airlines that broadcast letters (BAW29G for BA 238) get no callsign built from the number: only the route database can match them
  const hits=[],fnq=!!CSF.parse(q),ecs=CSF.hides(q)?'':cs;for(const p of S.planes.values()){if(p.hex==='sim')continue;const r=liveRoute(p),pc=p.cs||'';
    // flight number in either form: callsign UAL916 or marketing UA916 (not spelled out for airlines whose callsigns hide the number)
    const iata=r&&r.iata||(ICAO2IATA[pc.slice(0,3)]&&/^[A-Z]{3}\d/.test(pc)&&!/[am]/.test(CSF.tier(pc.slice(0,3)))?ICAO2IATA[pc.slice(0,3)]+pc.slice(3):'');
    const keys=[pc,iata,p.reg,p.hex.toUpperCase()].filter(Boolean);
    // the route database's flight numbers for this callsign: adsbdb's, and adsb.lol's when it isn't just the callsign re-spelled
    const db=rinfo.get(pc),lol=r&&r.src==='adsb.lol'&&r.iata&&!CSF.same(r.iata,pc)?r.iata:'',m=fnq&&pc?CSF.rank(q,pc,[db&&db.r&&db.r.iata,lol]):null;
    let rank=q===pc||q===p.reg||q===p.hex.toUpperCase()||ecs&&pc===ecs?0:m?m.rank:keys.some(k=>k.startsWith(q)||ecs&&k.startsWith(ecs))?1:-1,why=rank>0&&rank<1&&m?CSF.whyText(m.why,pc):'';
    if(rank<0&&q.length>=3){const hay=[p.type,alName(p),r&&r.airline,r&&r.o.code,r&&r.d.code,r&&r.o.city,r&&r.d.city].filter(Boolean).join('|').toUpperCase();if(hay.includes(qw)||hay.replace(/\s/g,'').includes(q))rank=2}
    if(rank>=0)hits.push([rank,p,why]);if(hits.length>600)break}
  hits.sort((a,b)=>a[0]-b[0]);S.hits=hits.slice(0,8).map(x=>x[1].hex);// stable sort: equal ranks keep map order
  let h=hits.slice(0,8).map(x=>rowHTML(x[1],Date.now(),x[2])).join('');
  if(/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(q)&&!hits.some(x=>x[0]===0))h+=`<button class="fl" data-find="${esc(q)}"><span class="big"><span class="pl" style="background:var(--blue)"><svg viewBox="0 0 24 24" style="fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></span></span><span class="m"><small>Search every plane in the air</small><b>Find ${esc(fmtFn(q))} anywhere</b></span><span class="rt"></span></button>`;
  if(/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(q)&&planNorm(q))h+=`<button class="fl" data-plan="${esc(q)}"><span class="big"><span class="pl"><svg viewBox="0 0 24 24" style="fill:none;stroke:var(--blue);stroke-width:2.4;stroke-linecap:round"><path d="M12 5v14M5 12h14"/></svg></span></span><span class="m"><small>Follow it on a date</small><b>Save ${esc(fmtFn(q))} for later</b></span><span class="rt"></span></button>`;
  $('res').innerHTML=apChips+(h||(apChips?'':`<div class="empty">No match on the loaded map. Try a flight number like UA 916, a registration, an airline, or a route like “to JFK”, “from Chicago” or “ORD to LAX”.</div>`));
}
async function findAnywhere(q){
  toast(`Looking for ${fmtFn(q)}…`);const cs=toCallsign(q),hide=CSF.hides(q),L=[];
  // unknown airline code, or an airline whose callsigns hide the flight number: ask the route database for the callsign
  // (for the latter it has to confirm the flight number)
  if((cs===q||hide)&&/^[A-Z0-9]{2}\d/.test(q)&&!/^[A-Z]{3}\d/.test(q)){try{const r=await routeFor(q);if(r&&r.icao&&(!hide||CSF.same(r.iata,q)))L.push({cs:r.icao,why:'db',confirm:0})}catch(e){}}
  // then exact, zero-padded and regional callsigns, best first; guesses for hiding airlines only count once the database confirms them
  L.push(...(CSF.cands(q,true).length?CSF.cands(q,true):L.length?[]:[{cs,why:'',confirm:0}]));
  try{const seen=new Set();for(const c of L){if(seen.has(c.cs))continue;seen.add(c.cs);
      const j=await api('cs='+encodeURIComponent(c.cs));ingest(j.ac,j.now);if(!j.ac[0])continue;
      if(c.confirm){const r=await routeFor(c.cs).catch(()=>null);if(!r||!CSF.same(r.iata,q))continue}
      $('q').value='';search();$('q').blur();select(j.ac[0][0],true);if(c.why||c.confirm)toast(`${fmtFn(q)}: ${CSF.whyText(c.confirm?'db':c.why,c.cs)}`);return}
    toast(`${fmtFn(q)} isn't in the air or broadcasting right now.`)}catch(e){toast('Search failed. Try again.')}
}

// ---------- routes, aircraft, weather ----------
const routeCache=new Map(Object.entries(store.get('routes2',{})));
for(const c of routeCache.values())if(c.r){for(const a of [c.r.o,c.r.d])a.city=cityName(a.city,a.code);noteAp(c.r.o);noteAp(c.r.d)}
let routeSave=0;
async function routeFor(cs){
  // a flight number keeps its route day to day; the plausibility checks catch the ones that change
  const c=routeCache.get(cs);if(c&&c.ts>Date.now()-(c.r?24:6)*HR)return c.r;
  let r=null;
  const res=await fetch('https://api.adsbdb.com/v0/callsign/'+encodeURIComponent(cs));
  if(!res.ok&&res.status!==404)throw new Error('route lookup '+res.status);// temporary failures are not remembered
  try{const j=await res.json();const fr=j&&j.response&&j.response.flightroute;
    if(fr&&fr.origin&&fr.destination){const ap=a=>({code:a.iata_code||a.icao_code,icao:a.icao_code,city:cityName(a.municipality||a.name,a.iata_code),name:a.name,ll:[a.longitude,a.latitude]});
      const iata=fr.callsign_iata||'';
      r={o:ap(fr.origin),d:ap(fr.destination),airline:fr.airline&&fr.airline.name||'',iata:IATA_FN.test(iata)?iata:'',icao:fr.callsign_icao||fr.callsign||cs}}}catch(e){}
  if(r){noteAp(r.o);noteAp(r.d)}
  routeCache.delete(cs);routeCache.set(cs,{ts:Date.now(),r});// newest last, so the oldest is evicted first
  while(routeCache.size>1500)routeCache.delete(routeCache.keys().next().value);
  clearTimeout(routeSave);routeSave=setTimeout(()=>store.set('routes2',Object.fromEntries(routeCache)),2000);return r;
}
// ---------- second route source: adsb.lol ----------
// adsb.lol keeps its own callsign → route list (a different crowd-sourced set from adsbdb). Batched POSTs from the
// browser; a callsign is only sent when adsbdb has no route for it or adsbdb's route doesn't fit the plane.
// Multi-stop routes come back as a list of airports, so each leg is a candidate.
const lolCache=new Map(),lolQ=new Map();let lolT=0,lolOff=0;
const lolAp=a=>({code:a.iata||a.icao,icao:a.icao,city:a.location||a.name,name:a.name,ll:[+a.lon,+a.lat]});
function lolLegs(x){const aps=(x._airports||[]).filter(a=>a&&a.lat!=null&&a.lon!=null&&(a.iata||a.icao)),out=[];
  const al=(x.airline_code||'').trim(),num=(x.number||'').trim(),ia=ICAO2IATA[al]?ICAO2IATA[al]+num:/^[A-Z0-9]{2}$/.test(al)?al+num:'';
  for(let i=0;i+1<aps.length;i++)out.push({o:lolAp(aps[i]),d:lolAp(aps[i+1]),airline:AIRLINES[al]||'',iata:IATA_FN.test(ia)?ia:'',icao:(x.callsign||'').trim(),src:'adsb.lol'});
  return out}
function lolQueue(p){if(!p.cs||p.hex==='sim'||lolCache.has(p.cs)||lolQ.has(p.cs)||Date.now()<lolOff)return;
  lolQ.set(p.cs,{callsign:p.cs,lat:+p.lat.toFixed(3),lng:+p.lon.toFixed(3)});if(!lolT)lolT=setTimeout(lolFlush,500)}
async function lolFlush(){lolT=0;const batch=[...lolQ.values()].slice(0,40);for(const b of batch){lolQ.delete(b.callsign);lolCache.set(b.callsign,{pending:true})}
  if(!batch.length)return;
  try{const res=await fetch('/api/routeset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({planes:batch}),signal:AbortSignal.timeout(9000)});
    if(!res.ok)throw new Error(res.status);const txt=await res.text(),j=txt?JSON.parse(txt):[],got=new Map();
    for(const x of Array.isArray(j)?j:[])if(x&&x.callsign)got.set(String(x.callsign).trim(),lolLegs(x));
    for(const b of batch){const rs=got.get(b.callsign)||[];lolCache.set(b.callsign,{ts:Date.now(),rs});for(const r of rs){noteAp(r.o);noteAp(r.d)}}}
  catch(e){for(const b of batch)lolCache.delete(b.callsign);lolOff=Date.now()+90e3}
  if(lolCache.size>3000)for(const k of [...lolCache.keys()].slice(0,1000))lolCache.delete(k);
  if(lolQ.size&&!lolT)lolT=setTimeout(lolFlush,800)}
async function lolFor(p){if(!p.cs||p.hex==='sim')return [];lolQueue(p);
  for(let i=0;i<30;i++){const c=lolCache.get(p.cs);if(c&&c.rs)return c.rs;if(!c&&!lolQ.has(p.cs))return [];await new Promise(r=>setTimeout(r,300))}return []}

// ---------- third route source: observed flights ----------
// The legs adsb.lol's receivers saw each callsign take off and land over two weeks (site/routes/obs/, built by
// scripts/build-observed-routes.mjs from ihateflying-opendata; (c) adsb.lol contributors, ODbL 1.0). It catches the
// schedule changes the crowd-edited databases miss. One small static file per airline, fetched only when a plane of
// that airline needs a route, then kept for the session. Flight numbers are not taken from it (callsign numbers often differ).
const obsF=new Map();let obsIx=null,obsOff=0;
const obsGet=u=>fetch(u,{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()});
function obsIndex(){if(!obsIx&&Date.now()>=obsOff)obsIx=obsGet('/routes/obs/index.json').then(j=>{const t=j&&Date.parse(j.to);if(t&&Date.now()-t>35*864e5)return new Set();return new Set(j&&j.airlines||[])}).catch(()=>{obsIx=null;obsOff=Date.now()+300e3;return null});return obsIx||Promise.resolve(null)}
function obsLoad(al){const f=obsF.get(al);if(f)return f.p;const x={v:null,m:new Map(),p:null};obsF.set(al,x);
  x.p=obsIndex().then(ix=>{if(!ix)throw 0;return ix.has(al)?obsGet('/routes/obs/'+al+'.json'):{r:{}}}).then(j=>x.v=j&&j.r?j:{r:{}}).catch(()=>{x.v={r:{}};x.until=Date.now()+300e3;return null});return x.p}
function obsLegs(s,cs){const x=s.r[cs.slice(3)],al=cs.slice(0,3),out=[];if(!Array.isArray(x))return out;
  const ap=c=>{const k=KNOWN.get(c);if(k&&k.ll)return k;const a=s.ap&&s.ap[c];if(!a||!isN(+a[1])||!isN(+a[2]))return null;const n={code:c,city:cityName(a[0],c),name:a[0],ll:[+a[1],+a[2]]};noteAp(n);return n};
  for(const [o,d,n] of x){const O=ap(o),D=ap(d);if(O&&D&&O!==D)out.push({o:O,d:D,airline:AIRLINES[al]||'',iata:'',icao:cs,src:'observed',seen:n})}return out}
// the legs now when this airline's file is loaded (the same array each time), else null and the file starts loading;
// a failed load counts as no legs and is tried again after 5 minutes
function obsSync(cs){if(!cs||!AIRLINE_CS.test(cs))return null;const al=cs.slice(0,3),f=obsF.get(al);if(!f||f.until&&Date.now()>f.until){obsF.delete(al);obsLoad(al);return null}if(!f.v)return null;
  let l=f.m.get(cs);if(!l){l=obsLegs(f.v,cs);f.m.set(cs,l)}return l}
async function obsFor(cs){if(!cs||!AIRLINE_CS.test(cs))return [];await obsLoad(cs.slice(0,3));return obsSync(cs)||[]}

// ---------- where the plane took off: OpenSky track ----------
// OpenSky keeps the track of the flight in progress. If its first point is low (under ~5,000 ft), it shows where
// this trip started, which confirms or rules out a route's origin. Asked once per selected plane.
const trackCache=new Map();
async function takeoffOf(hex){if(!hex||hex==='sim')return null;if(trackCache.has(hex))return trackCache.get(hex);let out=null;
  try{const r=await fetch(`https://opensky-network.org/api/tracks/all?icao24=${hex.toLowerCase()}&time=0`,{signal:AbortSignal.timeout(5000)});
    if(r.ok){const j=await r.json(),pt=j&&Array.isArray(j.path)&&j.path[0];// [time, lat, lon, baro alt (m), track, on ground]
      if(pt&&pt[1]!=null&&pt[2]!=null&&(pt[5]||pt[3]!=null&&pt[3]<1500)&&Date.now()/1000-pt[0]<20*3600)out={ll:[pt[2],pt[1]],t:pt[0]*1000}}}catch(e){}
  trackCache.set(hex,out);return out}
function depWhy(r,ts){if(!ts||gcd(ts.ll,r.o.ll)<40)return null;
  let near=null,bd=30;for(const a of KNOWN.values()){const x=gcd(ts.ll,a.ll);if(x<bd){bd=x;near=a}}
  return `this plane took off from ${near?near.city:'somewhere else'}, not ${r.o.city}`}
// First candidate that fits the plane now and (when known) where it took off. A route whose origin clashes with the
// takeoff point is tried the other way round, since the databases often hold only one direction.
function pickRoute(cands,p,ts){let miss=null;
  for(const r of cands){if(!r)continue;const res=resolveRoute(r,p);
    if(res.r){const w=depWhy(res.r,ts);if(!w)return {r:res.r,why:null};
      const rev={...r,o:r.d,d:r.o,inferred:'reverse'};if(!routeWhy(rev,p)&&!depWhy(rev,ts))return {r:rev,why:null};
      miss=miss||{r,why:w}}
    else miss=miss||{r,why:res.why}}
  return {r:null,why:miss&&miss.why,cand:miss&&miss.r}}
const acCache=new Map();
async function aircraftFor(hex){if(acCache.has(hex))return acCache.get(hex);let a=null;
  try{const r=await fetch('https://api.adsbdb.com/v0/aircraft/'+hex);if(r.ok){const j=await r.json();a=j&&j.response&&j.response.aircraft||null}else if(r.status!==404)return null}catch(e){return null}
  acCache.set(hex,a);return a}
const WX={0:'Clear',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',
  71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',80:'Showers',81:'Showers',82:'Heavy showers',85:'Snow showers',86:'Snow showers',95:'Thunderstorms',96:'Thunderstorms',99:'Thunderstorms'};
const wxCache=new Map();
const useF=()=>/^en-US/.test(navigator.language)&&S.units!==2;
async function loadWx(r){if(!r)return;const k=r.d.code,c=wxCache.get(k);if(c&&Date.now()-c.t<15*MIN){S.wx=c.w;return}
  try{const j=await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${r.d.ll[1].toFixed(3)}&longitude=${r.d.ll[0].toFixed(3)}&current=temperature_2m,weather_code,wind_speed_10m&wind_speed_unit=kn`)).json();
    const w=j.current;if(!w)return;wxCache.set(k,{t:Date.now(),w});if(S.route&&S.route.d.code===k){S.wx=w;if(S.view==='flight')renderFlight()}}catch(e){}}

// ---------- winds aloft (selected plane, established cruise only) ----------
// Open-Meteo pressure-level winds at 6 points along the remaining great circle; 300/250/200 hPa ~ FL300/FL340/FL386, interpolated by altitude. One request, cached per route, refetched at most every 20 min, 10 min back-off on failure.
const WLV=[[300,30000],[250,34000],[200,38600]];let windBusy=0,windNext={k:'',t:0};
const windKey=r=>r.o.code+'>'+r.d.code;
function windUrl(pts,hrs){return `https://api.open-meteo.com/v1/forecast?latitude=${pts.map(q=>q.ll[1].toFixed(2)).join(',')}&longitude=${pts.map(q=>q.ll[0].toFixed(2)).join(',')}&hourly=${WLV.map(l=>`wind_speed_${l[0]}hPa,wind_direction_${l[0]}hPa`).join(',')}&wind_speed_unit=kn&timeformat=unixtime&forecast_hours=${hrs}`}
// tailwind (kt, + = tailwind) at distance d nm from the destination at time tms, altitude alt ft
function tailAt(W,d,tms,alt){const P=W.pts,A=Math.min(WLV[2][1],Math.max(WLV[0][1],alt||36000));
  const one=q=>{const T=q.t,i=Math.max(0,Math.min(T.length-1,Math.round((tms/1e3-T[0])/3600)));let k=A<=WLV[1][1]?0:1;const f=(A-WLV[k][1])/(WLV[k+1][1]-WLV[k][1]),c=j=>-q.lv[j][0][i]*Math.cos((q.lv[j][1][i]-q.b)*Math.PI/180);return c(k)+(c(k+1)-c(k))*f};
  if(d>=P[0].d)return one(P[0]);const n=P.length-1;if(d<=P[n].d)return one(P[n]);let j=0;while(j<n-1&&P[j+1].d>=d)j++;const a=P[j],b=P[j+1],f=(a.d-d)/(a.d-b.d||1);return one(a)+(one(b)-one(a))*f}
// cruise part by segments with wind-adjusted speed down to 150 nm out, then the usual near/terminal logic; null = no wind mode
function windEta(p,left){const W=S.wind,r=S.route,now=Date.now();if(!W||!r||p.hex!==S.sel||p.stub||W.k!==windKey(r)||now-W.t>90*MIN||famOf(p.type)==='prop'||left<=170||!(p.alt>=25000&&Math.abs(p.rate||0)<300))return null;
  const g=gsAvg(p)||p.gs||0;if(g<250)return null;const tas0=g-tailAt(W,left,now,p.alt);if(!(tas0>=280&&tas0<=540))return null;const tas=Math.min(520,Math.max(300,tas0));
  const N=Math.min(40,Math.max(4,Math.ceil((left-150)/60))),dl=(left-150)/N;let m=0,tw=0;
  for(let i=0;i<N;i++){const t=tailAt(W,left-(i+.5)*dl,now+m*MIN,p.alt);tw+=t;m+=dl/Math.max(150,tas+t)*60}
  S.wmode={tail:tw/N,t:now};return m+150/Math.max(g,160)*60+Math.min(10,left/20)+etaCorr(p.alt,p.rate,left)}
async function loadWind(p){const r=S.route,now=Date.now();if(!r||!p||p.hex!==S.sel||p.stub||windBusy||!(p.alt>=25000&&Math.abs(p.rate||0)<300)||famOf(p.type)==='prop')return;
  const k=windKey(r),W=S.wind;if(windNext.k===k&&now<windNext.t||W&&W.k===k&&now-W.t<20*MIN)return;
  const q=selPos(now),left=gcd(q,r.d.ll);if(left<300)return;
  const pts=[0,1,2,3,4,5].map(i=>{const ll=interp(q,r.d.ll,i*.18);return {ll,d:left*(1-i*.18),b:bearing(ll,r.d.ll)}}),hrs=Math.min(24,Math.max(3,Math.ceil(left/Math.max(250,p.gs||400))+2));
  windBusy=1;windNext={k,t:now+10*MIN};const sel0=S.sel;
  try{const res=await fetch(windUrl(pts,hrs),{signal:AbortSignal.timeout(10000)});if(!res.ok)throw 0;const j=await res.json();if(!Array.isArray(j)||j.length!==pts.length)throw 0;
    const P=j.map((o,i)=>{const h=o&&o.hourly;if(!h||!Array.isArray(h.time)||!h.time.length)throw 0;const lv=WLV.map(l=>{const a=h['wind_speed_'+l[0]+'hPa'],b=h['wind_direction_'+l[0]+'hPa'];if(!Array.isArray(a)||!Array.isArray(b)||a.length<h.time.length||b.length<h.time.length||a.some(v=>!isN(v))||b.some(v=>!isN(v)))throw 0;return [a,b]});return {d:pts[i].d,b:pts[i].b,t:h.time,lv}});
    if(S.sel===sel0&&S.route&&windKey(S.route)===k){S.wind={k,t:Date.now(),pts:P};windNext={k,t:Date.now()+20*MIN};if(S.view==='flight')renderFlight()}}catch(e){}finally{windBusy=0}}
function windLine(){const w=S.wmode;if(!w||!S.route||Date.now()-w.t>3*MIN)return '';const a=Math.abs(w.tail);return `<div class="wnd" style="grid-column:1/-1"><span>${a<5?'Light winds ahead':(w.tail<0?'Headwind ':'Tailwind ')+fS(a)+' ahead'}</span></div>`}

// ---------- arrival paths & holding (optional: setting "Arrival paths and holding") ----------
// arrivals.json (scripts/make-arrivals.mjs): per destination, the bearing sectors its arrivals came from in the owner's recorded
// ADS-B, and published holding fixes, only those with sourced coordinates. holding.js: the circling detector. Both load lazily:
// the data when a flight with a route is shown, the detector when the selected plane is within 150 nm of its destination.
let ARR=null,arrReq=null,holdReq=null;
function loadArrData(){if(ARR||arrReq)return arrReq;arrReq=fetch('/arrivals.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{if(j&&j.v===1&&j.a){ARR=j;setArr()}},()=>{setTimeout(()=>{arrReq=null},5*MIN)});return arrReq}
function loadHold(){if(window.HOLD||holdReq)return;holdReq=new Promise(ok=>{const s=document.createElement('script');s.src='holding.js';s.onload=ok;s.onerror=()=>{setTimeout(()=>{holdReq=null},5*MIN);ok()};document.head.appendChild(s)})}
const SECT={N:0,NE:45,E:90,SE:135,S:180,SW:225,W:270,NW:315};
function fwd(ll,b,d){const p1=rad(ll[1]),l1=rad(ll[0]),t=rad(b),dr=d/NM,p2=Math.asin(Math.sin(p1)*Math.cos(dr)+Math.cos(p1)*Math.sin(dr)*Math.cos(t));
  return [deg(l1+Math.atan2(Math.sin(t)*Math.sin(dr)*Math.cos(p1),Math.cos(dr)-Math.sin(p1)*Math.sin(p2))),deg(p2)]}
// wedges 12-100 nm out from the destination, one per main sector, opacity by share; a label on the busiest one; holding fixes as rings
function arrWedges(code,ll){const a=ARR&&ARR.a[code];if(!a)return EMPTY;const F=[];
  for(const [s,o] of a.s){const c=SECT[s],ring=[];for(let k=0;k<=9;k++)ring.push(fwd(ll,c-22.5+k*5,100));for(let k=9;k>=0;k--)ring.push(fwd(ll,c-22.5+k*5,12));ring.push(ring[0]);
    F.push({type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{k:'w',o:Math.max(.12,Math.min(1,o*1.6))}})}
  const top=a.s[0];F.push({type:'Feature',geometry:{type:'Point',coordinates:fwd(ll,SECT[top[0]],100)},properties:{k:'t',t:`Usual arrivals · from your recorded flights`}});
  for(const h of ARR.h&&ARR.h[code]||[])F.push({type:'Feature',geometry:{type:'Point',coordinates:[h.lon,h.lat]},properties:{k:'h',t:h.id}});
  return {type:'FeatureCollection',features:F}}
function setArr(){if(!map.getSource('arr'))return;const r=S.route,on=S.arrPaths&&r&&!S.landedAt&&S.sel!=='sim';if(on&&!ARR)loadArrData();
  map.getSource('arr').setData(on&&ARR?arrWedges(r.d.code,r.d.ll):EMPTY)}
// Called on each fix of the selected plane: minutes to add to the straight-in estimate while it circles (the rest of the current
// circle, see holding.js extraMin and NOTES.md for the back-test), and S.hold for the "Holding" label.
function holdCheck(p,r,now){if(!S.arrPaths||p.hex==='sim'||p.stub||!r){S.hold=null;return 0}const left=gcd(selPos(now),r.d.ll);if(left>150){S.hold=null;return 0}
  if(!window.HOLD){loadHold();if(!ARR)loadArrData();return 0}
  const F=[];for(const q of S.trail.slice(-300))if(isN(q[3])&&q[3]>=now-25*MIN&&isN(q[4]))F.push({lon:q[0],lat:q[1],trk:q[2],t:q[3],alt:q[4],gs:q[5]});
  const st=F.length>3?HOLD.state(F,r.d.ll,ARR&&ARR.h&&ARR.h[r.d.code]):null;if(!st){S.hold=null;return 0}
  const x=HOLD.extraMin(st);S.hold={...st,at:now,extra:x};return x}
function holdOn(p){return !!(S.hold&&p&&p.hex===S.sel&&!S.landedAt&&Date.now()-S.hold.at<3*MIN)}
function holdTxt(){return S.hold&&S.hold.fix?'Holding at '+S.hold.fix:'Holding'}
function holdLine(p){if(!holdOn(p))return '';const h=S.hold,m=Math.max(1,Math.round(h.mins)),x=h.extra>=.5?Math.max(1,Math.round(h.extra)):0;
  return `<div class="wnd hold" style="grid-column:1/-1"><span>${esc(holdTxt())} for ${m} min${x>=1&&S.holdEta?` · about ${x} min added for the rest of the circle`:''}</span></div>`}

// ---------- arrival estimate ----------
// has the selected plane flown this session (so a ground report far from the destination is a diversion, not the gate before departure)?
function airborneSeen(){const T=S.trail;return S.maxAlt>10000||(T.length>1&&gcd([T[0][0],T[0][1]],[T[T.length-1][0],T[T.length-1][1]])>50)}
function nearestAp(q){knownAps();let b=null,bd=25;for(const a of KNOWN.values()){const d=gcd(q,a.ll);if(d<bd){bd=d;b=a}}return b}
function rawEta(p,r,now){
  const q=selPos(now),left=gcd(q,r.d.ll);
  if(p.alt!==-1&&p.gs!=null&&p.gs<60&&left<8)return {landed:true,eta:p.t};
  if(p.alt===-1){if(left<8)return {landed:true,eta:p.t};if(p.hex!=='sim'&&airborneSeen())return {landed:true,eta:p.t,diverted:true};return {eta:now+20*MIN+gcd(r.o.ll,r.d.ll)/440*HR,ground:true}}
  return {eta:now+mdlMin(p,r,now,etaMin(p,left,1))*MIN};
}
function onFix(p){mdlFix(p);
  if(!p.stub){const T=S.trail,l=T[T.length-1];if(!l||gcd([l[0],l[1]],[p.lon,p.lat])>.05){T.push([p.lon,p.lat,p.trk,p.t,p.alt,p.gs]);if(T.length>2000)T.shift()}}
  topOfDescent(p);window.CABIN?.onFix(p);
  if(!S.route&&!p.stub&&p.hex!=='sim'){S.guess=guessDest(p);
    // no route yet: as the plane climbs out or starts down, one of the candidates (or a leg through a stop) may now fit
    if(S.cands&&S.cands.length&&!S.focus&&Date.now()-(S.rematchT||0)>20e3){S.rematchT=Date.now();const m=matchRoute(S.cands,p,S.takeoff);if(m.r)setRoute(m.r,p)}return}
  const r=S.route;if(!r||p.stub)return;const now=Date.now();
  // keep checking the route: if the plane stops matching it, it is on another leg. Heading checks are skipped while
  // it turns or holds (routeWhy), so a hold near the destination doesn't count against it.
  if(p.hex!=='sim'&&!S.landedAt&&!r.fixed){const why=routeWhy(r,p);S.bad=why?S.bad+1:0;
    // Another candidate must beat the current route clearly (score) and keep doing so for three checks a minute apart, and a
    // switch is final for 3 minutes, so a plane that wanders (a hold, a vector) doesn't flip the route back and forth.
    if(S.cands&&S.cands.length&&(S.bad>=3||now-(S.rematchT||0)>20e3&&now-(S.swT||0)>3*MIN)){S.rematchT=now;const m=matchRoute(S.cands,p,S.takeoff,{cur:r});
      if(m.r&&rkey(m.r)!==rkey(r)&&(S.bad>=3||m.score-m.cur>=1.5)){const k=rkey(m.r);S.altN=S.altK===k?(S.altN||0)+1:1;S.altK=k;
        if(S.altN>=3||S.bad>=3){S.altN=0;S.altK='';S.swT=now;setRoute(m.r,p);toast(`Updated route: ${m.r.o.code} → ${m.r.d.code}`);return}}else{S.altN=0;S.altK=''}}
    if(S.bad>=3){if(!S.focus){S.routeMismatch=r;S.mismatchWhy=why;S.route=null;S.eta=null;S.etaB=null;S.guess=guessDest(p);setRouteLayers();renderFlight();return}
      if(!S.warned){S.warned=1;toast('This plane no longer matches its listed route, so the landing time may be off.')}}}
  // flying again: it had not landed after all (go-around or a coverage gap)
  if(S.landedAt&&Date.now()-(S.landSeen||S.landedAt)<10*MIN&&p.alt-apEl(r.d)>2500&&p.hex!=='sim'&&gcd([p.lon,p.lat],r.d.ll)>3){S.landedAt=null;S.landSeen=0;S.diverted=null;const f=S.focus;
    if(f){f.landedAt=null;f.diverted=null;f.chimed=false;if(f.logged){f.logged=false;S.log=S.log.filter(x=>x.id!==f.start);store.set('log',S.log);S.lastLog=null;setLogLayer()}store.set('focus',f)}}// a go-around, not the next leg
  const e=rawEta(p,r,now),hx=e.landed||e.ground?(S.hold=null,0):holdCheck(p,r,now);if(hx&&S.holdEta)e.eta+=hx*MIN;
  if(p.alt>0){S.alts.push([fracAt(r,[p.lon,p.lat]),p.alt]);if(S.alts.length>1500)S.alts.shift();S.maxAlt=Math.max(S.maxAlt,p.alt)}
  if(p.alt!==-1&&p.alt!=null)S.airT=p.t;
  // touchdown time: a ground report that follows live airborne fixes is genuine; one first seen after a gap (restored tab, coverage hole) is not, so fall back to the last estimate
  if(e.landed){if(!S.landedAt)if(S.focus&&S.focus.eta&&S.focus.eta<e.eta&&!(S.airT&&e.eta-S.airT<4*MIN)){S.landedAt=Math.max(S.focus.start,S.focus.eta);S.focus.landGuess=true}else S.landedAt=e.eta;S.eta=S.landedAt;
    if(e.diverted&&!S.diverted){const a=nearestAp([p.lon,p.lat]);S.diverted={code:a?a.code:'',city:a?a.city:''}}}
  else S.eta=S.eta&&!e.ground?S.eta+.35*(e.eta-S.eta):e.eta;
  if(!e.landed&&!e.ground){const b=now+(etaBase(p,gcd(selPos(now),r.d.ll))+(S.holdEta?hx:0))*MIN;if(isN(b))S.etaB=S.etaB?S.etaB+.35*(b-S.etaB):b}else S.etaB=null;// same smoothing for the no-wind estimate, so the scorecard compares like with like
  loadWind(p);saveFocus();
}
function saveFocus(){if(S.focus&&S.focus.hex===S.sel){S.focus.eta=S.eta;S.focus.landedAt=S.landedAt||null;S.focus.diverted=S.diverted||null;S.focus.maxAlt=S.maxAlt;S.focus.seen=Date.now();S.focus.trail=S.trail.slice(-600);S.focus.alts=S.alts.slice(-400);store.set('focus',S.focus)}}
function selPos(now){const p=S.planes.get(S.sel);if(!p)return [0,0];
  if(now-p.t<=60e3||!S.route||p.alt===-1)return pos(p,now);
  const q=pos(p,p.t+60e3),dd=gcd(q,S.route.d.ll),go=p.gs*Math.min(now-p.t-60e3,3*HR)/HR;return dd?interp(q,S.route.d.ll,Math.min(1,go/dd)):q}
function takeoffEstFor(p,r,now){const flown=gcd(r.o.ll,pos(p,now)),v=Math.max(260,(p.gs&&p.alt>20000?p.gs:450)*.86);return now-flown/v*HR-8*MIN}
function takeoffEst(p,r,now){if(!p)return null;if(p.hex==='sim'&&S.sim)return S.sim.m.dep+S.sim.m.tOut;if(p.alt===-1&&!S.landedAt)return null;
  if(S.landedAt)return S.landedAt-gcd(r.o.ll,r.d.ll)/Math.max(260,(S.maxAlt>20000?440:330)*.9)*HR-8*MIN;
  const flown=gcd(r.o.ll,selPos(now)),v=Math.max(260,(p.gs&&p.alt>20000?p.gs:450)*.86);return now-flown/v*HR-8*MIN}

// ---------- selection & views ----------
const ORDER={home:0,saved:0,logbook:0,study:0,flight:1,focus:2};
function show(which){
  const prev=S.view;if(prev!==which)window.LIVE?.closeAll();
  if(prev==='study'&&which!=='study'){window.STUDY?.unmount();window.PLAN?.unmount()}
  if(prev==='focus'&&which!=='focus')window.PLAN?.unmountScratch();
  for(const id of ['home','saved','logbook','study','flight','focus']){const el=$(id);el.hidden=id!==which;el.classList.remove('in','back')}
  const el=$(which);if(prev!==which){void el.offsetWidth;el.classList.add(ORDER[which]>=ORDER[prev]?'in':'back')}
  S.view=which;document.body.classList.toggle('v-focus',which==='focus');if(prev!==which&&(prev==='study'||prev==='logbook'))lastPlanes=0;// leaving a slow-redraw view: bring the crowd up to date
  // during a session Study is reached from the session screen and leads back to it, not to the other sections
  $('studyBack').hidden=!(which==='study'&&S.focus);
  if(['home','saved','logbook'].includes(which)||which==='study'&&!S.focus){const nav=$('nav');el.prepend(nav);for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.v===which))}
  if(which==='home')$('home').insertBefore($('spot'),$('home').lastElementChild);if(which==='focus')$('focus').insertBefore($('spot'),$('xEnd').parentNode);
  $('pb').scrollTop=0;if(mobile()&&S.sheet==='peek')snap('half');
  if(which==='logbook')renderLog();if(which==='flight'){fillTasks();const p=S.sel&&S.planes.get(S.sel);if(p)mdlFix(p);loadCabin().then(()=>{if(S.view==='flight')CABIN.board($('fCab'))}).catch(()=>{})}if(which==='home'){renderList();dueTick()}if(which==='saved')renderSaved();if(which==='focus')spPoll();if(which==='study')mountStudyTab();if(which==='focus')mountScratch();
  // keyboard and screen-reader users land on the new view, not on <body>, when the control they used disappears
  if(prev!==which){const a=document.activeElement;if(!a||a===document.body||!a.offsetParent||!a.isConnected){
    const t=which==='flight'?$('fTitle'):which==='focus'?$('xTitle'):which==='study'&&S.focus?$('studyBack'):[...$('nav').children].find(b=>b.dataset.v===which);if(t)t.focus({preventScroll:true})}}
}
async function select(hex,fly,opt={}){
  if(S.focus&&S.focus.hex!==hex){toast('End your focus session to pick another flight.');return}
  if(S.sim&&hex!=='sim'){S.sim=null;S.planes.delete('sim')}
  const p=S.planes.get(hex);if(!p)return;const same=S.sel===hex;S.sel=hex;lastPlanes=0;const tok=same?S.token:++S.token;
  if(!same){S.cands=null;S.rematchT=0;S.swT=0;S.altN=0;S.altK='';S.route=null;S.ac=null;S.eta=null;S.etaB=null;S.landedAt=null;S.trail=[];S.alts=[];S.maxAlt=0;S.airT=0;S.diverted=null;S.lastSelFix=0;S.routeMismatch=null;S.mismatchWhy=null;S.wx=null;S.wind=null;S.wmode=null;S.bad=0;S.warned=0;S.guess=null;S.takeoff=null;S.landSeen=0;S.hold=null}
  if(!S.focus)show('flight');
  if(fly)map.flyTo({center:pos(p,Date.now()),zoom:Math.max(map.getZoom(),5.5),padding:camPad(),duration:1200});
  renderFlight();setRouteLayers();setHash(hex);
  if(!same){
    // the route databases, the observed legs, the takeoff point and the airport table, all at once
    const tsP=p.stub?Promise.resolve(null):takeoffOf(hex),lolP=!opt.route&&p.cs?lolFor(p):Promise.resolve([]),obP=!opt.route&&p.cs?obsFor(p.cs).catch(()=>[]):Promise.resolve([]),wait=(x,ms)=>Promise.race([x,new Promise(r=>setTimeout(()=>r(undefined),ms))]);
    const [r0,a]=await Promise.all([opt.route?opt.route:p.cs?routeFor(p.cs).catch(()=>null):null,aircraftFor(hex),wait(loadAirports(),1500)]);if(S.token!==tok)return;
    const ts=await wait(tsP,600);if(S.token!==tok)return;
    let r=r0;if(opt.route&&r0&&p.cs){const live=await routeFor(p.cs).catch(()=>null);if(S.token!==tok)return;if(live&&live.airline)r={...r0,airline:live.airline}}
    // adsb.lol is slower: don't hold up a route that already fits for it
    let lol=await wait(lolP,r&&plausible(r,p)?1500:9500);if(S.token!==tok)return;const ob=await wait(obP,300);if(S.token!==tok)return;
    // an answer that comes later joins the candidates (and gives a route if none fitted yet)
    const late=()=>{if(S.token!==tok)return;S.cands=[r,...(lolCache.get(p.cs)?.rs||[]),...(obsSync(p.cs)||[])];if(!S.route&&!S.focus){const m=matchRoute(S.cands,S.planes.get(hex)||p,S.takeoff);if(m.r)setRoute(m.r,p)}};
    if(lol===undefined)lolP.then(l=>{if(l.length)late()});if(ob===undefined)obP.then(o=>{if(o.length)late()});
    S.cands=opt.route?null:[r,...(lol||[]),...(ob||[])];const res=opt.route?pickRoute([r],p,ts||null):matchRoute(S.cands,p,ts||null);
    if(ts===undefined)tsP.then(t=>{if(t&&S.token===tok&&!S.focus)recheckTakeoff(t,p)});
    S.takeoff=ts||null;S.route=res.r;S.routeMismatch=res.why?res.cand||r:null;S.mismatchWhy=res.why;S.ac=a;S.guess=S.route?null:guessDest(p);if(S.route){needTz(S.route.o);needTz(S.route.d)}
    S.lastSelFix=p.t;onFix(p);setRouteLayers();renderFlight();loadWx(S.route);
    if(S.route&&!fly&&!S.focus)fitRoute();
  }
}
// OpenSky answered after the route was shown: drop or flip a route whose origin clashes with the takeoff point.
function recheckTakeoff(ts,p){S.takeoff=ts;const r=S.route,q=S.planes.get(p.hex)||p;if(!S.cands||!S.cands.length){if(!r||!depWhy(r,ts))return}
  const res=S.cands&&S.cands.length?matchRoute(S.cands,q,ts):pickRoute([r],q,ts);if(res.r&&r&&rkey(res.r)===rkey(r))return;
  S.route=res.r;S.routeMismatch=res.r?null:res.cand||r;S.mismatchWhy=res.why;S.eta=null;S.etaB=null;
  if(!S.route)S.guess=guessDest(p);else{needTz(S.route.o);needTz(S.route.d)}
  onFix(S.planes.get(p.hex)||p);setRouteLayers();renderFlight()}
// Switch the selected plane to another route found by the matcher (also inside a focus session: the plane is on that leg).
function setRoute(r,p){S.route=r;S.bad=0;S.hold=null;S.eta=null;S.etaB=null;S.alts=[];S.routeMismatch=null;S.mismatchWhy=null;S.guess=null;needTz(r.o);needTz(r.d);
  if(S.focus&&S.focus.hex===p.hex){const F=S.focus;F.route=r;F.preds=[];F.fn=fnOf(r,p);const b=S.trail.find(t=>isN(t[3])&&t[3]>=F.start),q=b?[b[0],b[1]]:selPos(Date.now()),a=gcd(r.o.ll,q),c=gcd(q,r.d.ll);F.startFrac=Math.min(1,Math.max(0,a/(a+c||1)));store.set('focus',F)}
  onFix(S.planes.get(p.hex)||p);setRouteLayers();if(S.view==='flight')renderFlight();loadWx(r)}
function deselect(){if(S.focus)return;S.token++;if(S.sim){S.sim=null;S.planes.delete('sim')}S.sel=null;S.route=null;S.follow=false;S.trail=[];S.alts=[];setRouteLayers();setHash('');show('home');lastPlanes=0}
function setHash(h){try{history.replaceState(null,'',h&&h!=='sim'?'#f='+h:location.pathname+location.search)}catch(e){}}
function setRouteLayers(){
  if(!map.getSource('apts'))return;const r=S.route;setArr();
  map.getSource('apts').setData(r?{type:'FeatureCollection',features:[r.o,r.d].map(a=>({type:'Feature',geometry:{type:'Point',coordinates:a.ll},properties:{code:a.code}}))}:EMPTY);
  setFlown(Date.now());
}
// Flown path: the real track we saw, led in from the origin by a smooth estimate that arrives on the plane's first heading.
// Path ahead: a smooth curve that leaves along the plane's current heading and ends at the destination.
function setFlown(now,force){
  if(!map.getSource('flown'))return;const r=S.route,p=S.sel&&S.planes.get(S.sel);
  // the lines end at the plane: redraw them only when it has moved a pixel on screen or the route/state changed
  if(p&&!force){const xy=map.project(selPos(now)),key=[S.sel,r&&r.o.code,r&&r.d.code,S.guess&&S.guess.code,!!S.landedAt,S.trail.length>1,map.getZoom().toFixed(2)].join('|'),L=flownLast;
    if(L&&L.key===key&&Math.hypot(xy.x-L.x,xy.y-L.y)<1&&now-L.at<30e3)return;flownLast={key,x:xy.x,y:xy.y,at:now}}else flownLast=null;
  if(!r&&p&&S.guess&&p.alt>0){const here=selPos(now);map.getSource('flown').setData(S.trail.length>1?{type:'Feature',geometry:{type:'LineString',coordinates:unwrap([...S.trail.map(q=>[q[0],q[1]]),here])},properties:{}}:EMPTY);
    map.getSource('route').setData({type:'Feature',geometry:{type:'LineString',coordinates:curve(here,trkOf(p),S.guess.ll,null)},properties:{}});
    map.getSource('apts').setData({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:S.guess.ll},properties:{code:S.guess.code}}]});return}
  if(!r||!p){map.getSource('flown').setData(EMPTY);map.getSource('route').setData(EMPTY);return}
  const here=selPos(now);let done;
  if(p.hex==='sim')done=arc(r.o.ll,here);
  else{const T=S.trail,first=T.length?T[0]:[here[0],here[1],p.trk];
    done=gcd(r.o.ll,[first[0],first[1]])>5?curve(r.o.ll,null,[first[0],first[1]],p.alt===-1?null:first[2]):[r.o.ll,[first[0],first[1]]];
    for(const q of T.slice(1))done.push([q[0],q[1]]);done.push(S.landedAt?r.d.ll:here);done=unwrap(done)}
  map.getSource('flown').setData({type:'Feature',geometry:{type:'LineString',coordinates:done},properties:{}});
  const left=gcd(here,r.d.ll);
  map.getSource('route').setData(S.landedAt||left<2?EMPTY:{type:'Feature',geometry:{type:'LineString',coordinates:p.alt===-1||p.hex==='sim'?arc(here,r.d.ll):curve(here,selTrk(now),r.d.ll,null)},properties:{}});
}
function liveState(p,now){if(p.hex==='sim')return S.sim&&S.sim.kind==='sched'?['','Timetable']:['warn','Simulated'];const age=now-p.t;return age<30e3?['ok','Live']:age<120e3?['','Weak signal']:['warn','No signal']}
function setLive(el,[c,t]){if(el.className!=='live '+c)el.className='live '+c;if(el.lastChild.textContent!==t)el.lastChild.textContent=t}
function progress(r,now){const q=selPos(now),a=gcd(r.o.ll,q),b=gcd(q,r.d.ll);return {f:Math.min(1,Math.max(0,a/(a+b||1))),left:b,flown:a,total:gcd(r.o.ll,r.d.ll)}}
const PH=['Gate','Climb','Cruise','Descent','Landed'];
function phIdx(p){if(S.landedAt)return 4;const ph=phaseOf(p);if(/gate|Taxi out|On ground/i.test(ph))return 0;if(/Climb|Departing/.test(ph))return 1;if(/Descen|Final|Approach/.test(ph))return 3;if(/Taxi in|Arrived/.test(ph))return 4;
  if(ph==='Low level'&&S.route){const q=[p.lon,p.lat];return gcd(q,S.route.d.ll)<gcd(q,S.route.o.ll)?3:1}return 2}
const ARR_UP='<svg viewBox="0 0 12 12"><path d="M3 9 9 3M4 3h5v5"/></svg>',ARR_DN='<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 4v5H4"/></svg>';
function midHTML(r,now,lead){const g=progress(r,now),pct=S.landedAt?100:+(g.f*100).toFixed(1);
  return `<div class="mid num">${lead?`<span>${lead}</span>`:''}<span>${fD(S.landedAt?g.total:g.flown)}</span><span class="ln" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="Route progress"><i style="width:${pct}%"></i><svg viewBox="-15 -15 30 30" style="left:${Math.min(96,Math.max(4,pct))}%"><use href="#pl"/></svg></span><span>${S.landedAt?'0 '+U().dl:fD(g.left)}</span></div>`}
// The airport this trip started at, from OpenSky's track (selected plane only), if one is within 12 nm of the first point.
let toMemo=[null,0,null];function takeoffAp(){const t=S.takeoff;if(!t)return null;if(toMemo[0]===t&&toMemo[1]===KNOWN.size)return toMemo[2];let best=null,bd=12;for(const a of KNOWN.values()){const d=gcd(t.ll,a.ll);if(d<bd){bd=d;best=a}}toMemo=[t,KNOWN.size,best];return best}
function legsHTML(r,p,now){
  if(!r&&S.guess&&p.alt>0){const g=S.guess,left=gcd(selPos(now),g.ll),eta=now+left/Math.max(p.gs,140)*HR+Math.min(6,left/20)*MIN,A=tsplit(localAt(g.code,eta)||clock(eta));
    return `<div class="legs"><div class="leg"><div class="lh"><span class="ar">${ARR_DN}</span>${esc(g.code)}<span>· ${esc(g.name||g.city)}</span></div>
    <div class="lr"><div class="tbig num">${esc(A.t)}${A.z?`<small> ${esc(A.z)}</small>`:''}</div><span class="gate">${ARR_DN}${esc(g.code)}</span></div>
    <div class="ls">Probably landing here in about <b>${durS(eta-now)}</b>.${takeoffAp()?` Took off from ${esc(takeoffAp().city)}.`:''} ${S.routeMismatch?'Its flight number is listed for another trip, so this':'This'} is worked out from its descent and heading.</div></div></div>`}
  if(!r){const m=S.routeMismatch,dep=takeoffAp();
    return `<div class="card"><h3>${m?'Different trip today':'Route unknown'}</h3>${dep?`<p><b>Took off from ${esc(dep.city||dep.name)} (${esc(dep.code)})</b>, ${esc(durS(now-S.takeoff.t))} ago.</p>`:''}<p>${m?`Our route database lists ${esc(fnOf(m,p))} as ${esc(m.o.code)} → ${esc(m.d.code)}, but ${esc(S.mismatchWhy||'the plane doesn’t match it')}. Airlines reuse flight numbers, so this plane is flying a different leg and we don’t know where it will land.`:'This flight isn’t in our route database, so we don’t know where it will land.'} You can still follow it live. To study, pick another flight or tap Find a flight.</p></div>`}
  const tko=takeoffEst(p,r,now),eta=S.landedAt||S.eta;
  const D=tsplit(tko?localAt(r.o.code,tko)||clock(tko):''),A=tsplit(eta?localAt(r.d.code,eta)||clock(eta):'');
  const zD=D.z||(tko&&!tzAt(r.o.code)?'your time':''),zA=A.z||(eta&&!tzAt(r.d.code)?'your time':'');
  const depS=p.alt===-1&&!S.landedAt&&p.hex!=='sim'?'Waiting to depart':tko?(tko>now?`Departs in ${durS(tko-now)}`:`Took off ${durS(now-tko)} ago · estimated`):'';
  const arrS=S.landedAt?`Landed ${durS(now-S.landedAt)} ago`:eta?`Lands in <b>${durS(eta-now)}</b> · estimated${mdlTag()}`:'';
  const i=phIdx(p);
  return `<div class="legs">
  <div class="leg"><div class="lh"><span class="ar">${ARR_UP}</span>${esc(r.o.code)}<span>· ${esc(r.o.name||r.o.city)}</span></div>
    <div class="lr"><div class="tbig num ${tko?'':'mute'}">${esc(D.t)}${zD?`<small> ${esc(zD)}</small>`:''}</div><span class="gate">${ARR_UP}${esc(r.o.code)}</span></div><div class="ls">${depS}</div></div>
  ${midHTML(r,now,tko&&eta?durS(eta-tko)+' ·':'')}
  <div class="leg"><div class="lh"><span class="ar">${ARR_DN}</span>${esc(r.d.code)}<span>· ${esc(r.d.name||r.d.city)}</span></div>
    <div class="lr"><div class="tbig num ${eta?'':'mute'}">${esc(A.t)}${zA?`<small> ${esc(zA)}</small>`:''}</div><span class="gate">${ARR_DN}${esc(r.d.code)}</span></div><div class="ls">${arrS}</div></div>
  ${(n=>n?`<p class="note rn">${esc(n)}</p>`:'')(routeNote(r,p))}
  <div class="phases"><span class="bar" style="width:${i*20}%"></span>${PH.map((s,k)=>`<div class="${k<i?'done':k===i?'now':''}"><i></i>${s}</div>`).join('')}</div></div>`;
}
function cruiseGuess(D){return D<250?17000:D<500?27000:D<1200?35000:37000}
function profHTML(r,p,now){
  if(!r)return '';const D=gcd(r.o.ll,r.d.ll),g=progress(r,now),W=360,H=84;
  const guess=cruiseGuess(D);let cr=Math.max(S.maxAlt,(p.alt>0&&phaseOf(p)==='Cruising')?p.alt:0);if(cr<guess*.6)cr=guess;
  const c=Math.min(.42,cr/1000*3.3/D),d=Math.min(.45,cr/1000*3.1/D),yMax=cr*1.15;
  const X=f=>(f*W).toFixed(1),Y=a=>(H-a/yMax*H).toFixed(1);
  const act=S.alts.filter(a=>a[0]>=0&&a[0]<=1).sort((a,b)=>a[0]-b[0]);
  const line=act.length>1?`<path d="M${act.map(a=>X(a[0])+','+Y(a[1])).join(' L')}" fill="none" stroke="var(--blue)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`:'';
  const pa=S.landedAt?0:p.alt>0?p.alt:0,px=S.landedAt?1:g.f;
  return `<div class="card prof"><div class="hd"><h3>Altitude</h3><span class="num">${p.alt===-1?'On ground':fA(p.alt||0)}</span></div>
  <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Altitude profile"><line x1="0" y1="${H}" x2="${W}" y2="${H}" stroke="var(--sep)" vector-effect="non-scaling-stroke"/>
  <path d="M0,${H} L${X(c)},${Y(cr)} L${X(1-d)},${Y(cr)} L${W},${H}" fill="none" stroke="var(--ink3)" stroke-width="1.6" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>${line}
  <circle cx="${X(px)}" cy="${Y(pa)}" r="5" fill="var(--blue)" stroke="var(--s1)" stroke-width="2"/></svg>
  <div class="lg"><span><i></i>Live</span><span><i class="e"></i>Typical</span><span style="margin-left:auto">${fD(D)} trip</span></div></div>`;
}
function wxHTML(r){const w=S.wx;if(!r||!w)return '';const F=useF(),t=F?w.temperature_2m*9/5+32:w.temperature_2m;
  const wind=S.units===2?`${Math.round(w.wind_speed_10m*1.852)} km/h`:S.units===1?`${Math.round(w.wind_speed_10m*1.15078)} mph`:`${Math.round(w.wind_speed_10m)} kt`;
  return `<div class="card"><div class="hd"><h3>Weather in ${esc(r.d.city)}</h3><span>Now</span></div><div class="wx" style="margin-top:8px"><div class="t num">${Math.round(t)}°${F?'F':'C'}</div><div><b>${WX[w.weather_code]||'—'}</b><span>Wind ${wind}</span></div></div></div>`}
function statsHTML(p,r,now,compact){
  const vs=p.alt===-1?'—':(p.rate>0?'+':'')+n0(p.rate*U().a)+' '+U().al+'/min';
  const wl=windLine()+holdLine(p);
  if(compact)return [['Altitude',p.alt===-1?'Ground':p.alt!=null&&(p.alt||!p.stub)?fA(p.alt):'—'],['Speed',p.gs?fS(p.gs):'—'],['To go',r?fD(progress(r,now).left):'—']].map(([k,v])=>`<div><span>${k}</span><b class="num">${esc(v)}</b></div>`).join('')+wl;
  const a=S.ac,cells=[['Altitude',p.alt===-1?'On ground':p.alt!=null?fA(p.alt):'—'],['Ground speed',p.gs?fS(p.gs):'—'],['Vertical speed',vs],['Heading',p.trk!=null?Math.round(p.trk)+'°':'—'],
    ['Registration',p.reg||(a&&a.registration)||'—'],['Type code',p.type||(a&&a.icao_type)||'—'],['Airline',(r&&r.airline)||alName(p)||'—'],['Squawk',p.sq||'—']];
  return cells.map(([k,v])=>`<div><span>${k}</span><b class="num" title="${esc(v)}">${esc(v)}</b></div>`).join('')+wl;
}
function bannerOf(p,r,now){
  if(S.landedAt)return ['ok',`Landed${r?' in '+esc(r.d.city):''}`,r?`Touched down ${lt(r.d.code,S.landedAt)}`:''];
  if(p.hex==='sim')return ['warn',S.sim&&S.sim.kind==='sched'?'Following the timetable':'Simulated flight',S.sim&&S.sim.kind==='sched'?'Not broadcasting right now':'Flown from the gate, starting now'];
  if(!r&&S.guess&&p.alt>0)return ['blue',`Descending toward ${esc(S.guess.city)}`,`${fA(p.alt)} · ${fD(gcd([p.lon,p.lat],S.guess.ll))} out · destination estimated`];
  if(!r)return ['mute',esc(phaseOf(p)),p.alt>0?`${fA(p.alt)} · ${fS(p.gs)}`:''];
  if(p.alt===-1)return ['mute','Waiting to depart',`At ${esc(r.o.city)}`];
  if(now-p.t>120e3)return ['warn','Signal lost','Position and arrival are estimated until it reappears'];
  if(!S.eta)return ['blue','In flight',''];
  return ['blue',`Lands in ${durS(S.eta-now)}${mdlTag()}`,`${esc(phaseOf(p))}${holdOn(p)?' ·':' at'} ${fA(p.alt||0)} · ${fD(progress(r,now).left)} to go`];
}
const badImg=new Set();
// the aircraft database writes variants with a space ("787 9", "A320 214"); the usual form has a hyphen
// Readable names for common ICAO type codes, for planes whose feed sends no description.
const TYPE_NAME=Object.fromEntries(('A318:Airbus A318|A319:Airbus A319|A320:Airbus A320|A321:Airbus A321|A19N:Airbus A319neo|A20N:Airbus A320neo|A21N:Airbus A321neo|'+
 'A306:Airbus A300-600|A332:Airbus A330-200|A333:Airbus A330-300|A338:Airbus A330-800neo|A339:Airbus A330-900neo|A343:Airbus A340-300|A346:Airbus A340-600|'+
 'A359:Airbus A350-900|A35K:Airbus A350-1000|A388:Airbus A380|BCS1:Airbus A220-100|BCS3:Airbus A220-300|B712:Boeing 717|B733:Boeing 737-300|B734:Boeing 737-400|'+
 'B735:Boeing 737-500|B736:Boeing 737-600|B737:Boeing 737-700|B738:Boeing 737-800|B739:Boeing 737-900|B37M:Boeing 737 MAX 7|B38M:Boeing 737 MAX 8|B39M:Boeing 737 MAX 9|'+
 'B3XM:Boeing 737 MAX 10|B744:Boeing 747-400|B748:Boeing 747-8|B752:Boeing 757-200|B753:Boeing 757-300|B762:Boeing 767-200|B763:Boeing 767-300|B764:Boeing 767-400|'+
 'B772:Boeing 777-200|B77L:Boeing 777-200LR|B773:Boeing 777-300|B77W:Boeing 777-300ER|B778:Boeing 777-8|B779:Boeing 777-9|B788:Boeing 787-8|B789:Boeing 787-9|B78X:Boeing 787-10|'+
 'MD11:McDonnell Douglas MD-11|MD88:McDonnell Douglas MD-88|MD90:McDonnell Douglas MD-90|A124:Antonov An-124|'+
 'E170:Embraer E170|E75L:Embraer E175|E75S:Embraer E175|E190:Embraer E190|E195:Embraer E195|E290:Embraer E190-E2|E295:Embraer E195-E2|E135:Embraer ERJ 135|E145:Embraer ERJ 145|'+
 'E50P:Embraer Phenom 100|E55P:Embraer Phenom 300|E545:Embraer Praetor 500|E550:Embraer Praetor 600|E35L:Embraer Legacy 600|'+
 'CRJ2:Bombardier CRJ200|CRJ7:Bombardier CRJ700|CRJ9:Bombardier CRJ900|CRJX:Bombardier CRJ1000|CL30:Bombardier Challenger 300|CL35:Bombardier Challenger 350|'+
 'CL60:Bombardier Challenger 600|GL5T:Bombardier Global 5000|GLEX:Bombardier Global Express|GL7T:Bombardier Global 7500|'+
 'DH8A:De Havilland Dash 8-100|DH8B:De Havilland Dash 8-200|DH8C:De Havilland Dash 8-300|DH8D:De Havilland Dash 8-400|'+
 'AT43:ATR 42-300|AT45:ATR 42-500|AT46:ATR 42-600|AT72:ATR 72|AT75:ATR 72-500|AT76:ATR 72-600|'+
 'C172:Cessna 172|C182:Cessna 182|C208:Cessna Caravan|C510:Cessna Citation Mustang|C525:Cessna CitationJet|C25A:Cessna Citation CJ2|C25B:Cessna Citation CJ3|C25C:Cessna Citation CJ4|'+
 'C560:Cessna Citation V|C56X:Cessna Citation Excel|C680:Cessna Citation Sovereign|C68A:Cessna Citation Latitude|C700:Cessna Citation Longitude|C750:Cessna Citation X|'+
 'GLF4:Gulfstream IV|GLF5:Gulfstream V|GLF6:Gulfstream G650|G280:Gulfstream G280|F2TH:Dassault Falcon 2000|FA7X:Dassault Falcon 7X|FA8X:Dassault Falcon 8X|F900:Dassault Falcon 900|'+
 'LJ45:Learjet 45|LJ60:Learjet 60|LJ75:Learjet 75|H25B:Hawker 800|PC12:Pilatus PC-12|PC24:Pilatus PC-24|BE20:Beechcraft King Air 200|B350:Beechcraft King Air 350|BE9L:Beechcraft King Air 90|'+
 'SR22:Cirrus SR22|SF50:Cirrus Vision Jet|P28A:Piper Cherokee|EC35:Airbus H135|EC45:Airbus H145|AS50:Airbus AS350|B407:Bell 407|S76:Sikorsky S-76'
 ).split('|').map(x=>x.split(':')));
const typeName=p=>p.desc?title(p.desc):TYPE_NAME[p.type]||p.type||'';
function acName(p){const a=S.ac;return a?`${a.manufacturer} ${String(a.type||'').replace(/^([A-Z]?\d{3}) (\d{1,3}[A-Z]*)\b/,'$1-$2')}`.replace(/\s+/g,' ').trim():typeName(p)}
function renderFlight(){
  const p=S.planes.get(S.sel);if(!p)return;const r=S.route,now=Date.now();
  const al=(r&&r.airline)||alName(p)||'',fn=fnOf(r,p),code=(r&&r.iata||'').slice(0,2)||ICAO2IATA[alOf(p)]||alOf(p);
  setHTML($('fKick'),`${al?`<span class="alc" style="--h:${hue(code||al)}">${esc((code||al).slice(0,2))}</span>`:''}${esc(fn)}${al?' · '+esc(al):''}`);
  $('fTitle').textContent=r?`${r.o.city} to ${r.d.city}`:(acName(p)||'Aircraft');
  const [c,a,b]=bannerOf(p,r,now);if($('fBanner').className!=='banner '+c)$('fBanner').className='banner '+c;setHTML($('fBanner'),`${a}${b?`<small>${b}</small>`:''}`);
  const img=S.ac&&(S.ac.url_photo||S.ac.url_photo_thumbnail),name=acName(p),sub=[p.reg||(S.ac&&S.ac.registration),p.type].filter(Boolean).join(' · ');
  const showImg=img&&!badImg.has(img);
  if(showImg&&$('fImg').dataset.src!==img){$('fImg').dataset.src=img;$('fImg').classList.remove('on');$('fImg').src=img}
  $('fPhoto').hidden=!showImg;$('fAcName').textContent=name;$('fAcSub').textContent=sub;
  $('fAcBar').hidden=!!showImg||!name;$('fAcName2').textContent=name;$('fAcSub2').textContent=sub;
  camChip($('fCam'),$('fCamBox'),r,S.landedAt?'landed':camNear(p,r,now,S.eta)?'near':'');
  setHTML($('fLegs'),legsHTML(r,p,now));renderMdl();
  condSet($('fCond'),r,S.eta,'flight');setHTML($('fWx'),wxHTML(r));
  setHTML($('fProf'),profHTML(r,p,now));
  setHTML($('fStats'),statsHTML(p,r,now));
  const can=!!(r&&S.eta&&!S.landedAt&&S.eta>now+60e3);$('fStart').disabled=!can;$('fStart').textContent=can?`Board · ${durS(S.eta-now)} of focus`:'Board this flight';
  $('fSim').hidden=!r||S.sel==='sim'&&S.sim&&S.sim.kind==='sim';$('fFit').hidden=!r;
  $('fNote').textContent=!r?'':S.landedAt?'This flight has landed. Fly it from the gate to study for the whole trip.':S.eta&&S.eta<=now+60e3?'Less than a minute to go. Pick another flight, or fly this one from the gate.':'';
  $('fFollow').setAttribute('aria-pressed',String(S.follow));
  const saved=S.saved.some(x=>x.hex===p.hex);$('fStar').setAttribute('aria-pressed',String(saved));$('fStar').setAttribute('aria-label',saved?'Remove from saved':'Save flight');$('fStar').hidden=p.hex==='sim';$('fShare').hidden=p.hex==='sim';
}

// ---------- saved flights ----------
function toggleSave(){const p=S.planes.get(S.sel);if(!p||p.hex==='sim')return;const i=S.saved.findIndex(x=>x.hex===p.hex);
  if(i>=0){S.saved.splice(i,1);toast('Removed from Saved')}else{const r=S.route;S.saved.unshift({hex:p.hex,cs:p.cs,fn:fnOf(r,p),route:r?{o:r.o,d:r.d,airline:r.airline,iata:r.iata}:null,ts:Date.now()});S.saved=S.saved.slice(0,30);toast('Saved. Find it under Saved.')}
  store.set('saved',S.saved);renderFlight()}
let savedPoll=0;
function renderSaved(){
  const el=$('saved'),nav=$('nav');el.innerHTML='';el.append(nav);
  el.insertAdjacentHTML('beforeend',`<div class="ghead"><h3>Planned flights</h3><span>${S.planned.length||''}</span></div><div class="group"><div id="plannedL"></div><div id="plannedF"></div></div><p class="note">Add a flight number and date, your own or a friend’s. We watch for it while this tab is open and tell you when it takes off.</p><div id="pushBox"></div>`);
  renderPlanned(true);loadPush().then(()=>{const b=$('pushBox');if(b)PUSH.mount(b,{toast,flights:pushList})}).catch(()=>{});
  if(!S.saved.length){el.insertAdjacentHTML('beforeend',`<div class="lgempty"><div class="ico" style="background:linear-gradient(160deg,#FFD60A,#FF9F0A)"><svg viewBox="0 0 24 24" style="transform:none"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg></div><b>No saved flights</b>Select the star on any flight to keep an eye on it here.<div style="margin-top:18px"><button class="btn pri" data-act="explore">Explore flights</button></div></div>`);return}
  el.insertAdjacentHTML('beforeend',`<div class="ghead"><h3>Saved flights</h3><span>${S.saved.length}</span></div><div class="group"><div id="savedL"></div></div><p class="note">Live status updates every 30 seconds while this tab is open.</p>`);
  renderSavedList();
}
// ---------- planned flights: a flight number + date, followed until it lands ----------
const pst=new Map();let planLast=0,planBusy=false,planFormOpen=false,planHTML='';
const planStore=()=>{store.set('planned',S.planned);if(store.get('push',false)===true)pushSoon()};
// ---------- push alerts (push.js, loaded with the Saved view or while push alerts are on): the server watches planned flights with the app closed ----------
let pushReq=null,pushT=0;function loadPush(){if(window.PUSH)return Promise.resolve();if(!pushReq)pushReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='push.js';s.onload=ok;s.onerror=()=>{pushReq=null;no()};document.head.appendChild(s)});return pushReq}
// what the server needs per planned flight: its callsigns and the window planActive() uses (local midnight to 06:00 the next day)
const pushList=()=>S.planned.map(x=>{const y=+x.date.slice(0,4),m=+x.date.slice(5,7)-1,d=+x.date.slice(8);return {id:x.id,fn:x.fn,cs:x.via==='cs'||x.via==='db'||x.cs&&x.cs===CSF.exact(x.fn)?x.cs:'',alts:CSF.cands(x.fn,true).filter(c=>!c.confirm&&c.cs!==CSF.exact(x.fn)).map(c=>c.cs),label:x.label,a:new Date(y,m,d).getTime(),b:new Date(y,m,d+1,6).getTime(),up:x.up?1:0,ld:x.ld?1:0}});
function pushSoon(){clearTimeout(pushT);pushT=setTimeout(()=>loadPush().then(()=>PUSH.sync(pushList())).catch(()=>{}),2500)}
// takeoffs and landings a push already announced: mark them so the open app doesn't announce them again
async function pushAbsorb(){try{await loadPush();const m=await PUSH.seen();let ch=0;
  for(const x of S.planned){const s=m[x.id];if(!s)continue;if(s.up&&!x.up){x.up=1;ch=1}if(s.ld&&!x.ld){x.ld=1;ch=1;const q=pst.get(x.id);if(q){q.s='landed';q.air=false;q.eta=null}}}
  if(ch)store.set('planned',S.planned);PUSH.sync(pushList())}catch(e){}}
function planNorm(raw){const q=String(raw||'').toUpperCase().replace(/[\s-]+/g,'');if(!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(q))return null;
  if(/^[A-Z]{3}\d/.test(q)){const ia=ICAO2IATA[q.slice(0,3)];return {fn:ia?ia+q.slice(3):q,cs:q,via:'cs'}}// a typed callsign is used as typed
  const cs=toCallsign(q);return {fn:q,cs:cs!==q?cs:''}}
function planAdd(rawFn,date,label){const n=planNorm(rawFn);if(!n)return 'Enter a flight number like UA 916 or BA117.';
  const t=new Date(),y=new Date(t.getFullYear(),t.getMonth(),t.getDate()-1);
  if(!okYmd(date))return 'Pick a valid date.';if(date<ymd(y))return 'That date has already passed.';if(date>ymd(new Date(t.getFullYear()+1,t.getMonth(),t.getDate())))return 'That date is too far ahead.';
  const e=cleanPlanned({fn:n.fn,cs:n.cs,via:n.via,date,label:String(label||'').replace(/\s+/g,' ').trim().slice(0,40),at:Date.now()});if(!e)return 'Enter a flight number like UA 916 or BA117.';
  if(S.planned.some(x=>planKey(x)===planKey(e)))return 'You already saved that flight.';
  if(S.planned.length>=50)return 'You can keep up to 50 planned flights. Remove one first.';
  S.planned.unshift(e);planStore();toast(`Saved ${fmtFn(e.fn)}. We’ll watch for it.`);planTick(true);return ''}
const planDay=d=>{const t=new Date(),a=new Date(t.getFullYear(),t.getMonth(),t.getDate()),b=new Date(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8)),k=Math.round((b-a)/864e5);
  return k===0?'Today':k===1?'Tomorrow':k===-1?'Yesterday':b.toLocaleDateString([],{month:'short',day:'numeric'})}
function planPrune(){const t=new Date(),lim=ymd(new Date(t.getFullYear(),t.getMonth(),t.getDate()-2)),n=S.planned.length;S.planned=S.planned.filter(x=>x.date>=lim);if(S.planned.length!==n)planStore()}
function planActive(x){const t=new Date(),td=ymd(t);return x.date===td||(x.date===ymd(new Date(t.getFullYear(),t.getMonth(),t.getDate()-1))&&t.getHours()<6)}
async function planCheck(x){
  const st=pst.get(x.id)||{};pst.set(x.id,st);
  // x.via says how x.cs was found: cs typed by the user, db route database, pad zero-padded, reg regional partner, none exact.
  // Airlines whose callsigns hide the flight number (BA 238 flies as BAW29G): only a callsign the route database ties to
  // this flight number counts, so ask it for the callsign (also for unknown airline codes, as before).
  const hide=CSF.hides(x.fn)&&x.via!=='cs';
  if(!x.via&&(!x.cs||hide)){const c=st.cs;if(c&&!hide)x.cs=c;else{try{const r=await routeFor(x.fn);if(r&&/^[A-Z]{3}\d[A-Z0-9]{0,6}$/.test(r.icao||'')&&r.icao!==x.fn&&(!hide||CSF.same(r.iata,x.fn))){x.cs=r.icao;x.via='db';planStore()}}catch(e){}}}
  if(!x.cs){st.s=x.ld?'landed':'wait';return st}
  // callsigns to try, most certain first (exact, route database, zero-padded, regional), so a less certain one never wins
  const RK={'':0,cs:0,db:.2,pad:.3,reg:.5},rk=c=>c.confirm?.2:RK[c.why]??.4;
  const own=x.via?{why:x.via,confirm:CSF.hides(x.fn)&&(x.via==='db'||x.via==='pad'||x.via==='reg')?1:0}:CSF.cands(x.fn,false).find(c=>c.cs===x.cs)||{why:'',confirm:0};// older entries have no via
  const L=[{cs:x.cs,why:own.why,confirm:own.confirm},...CSF.cands(x.fn,true)].sort((a,b)=>rk(a)-rk(b));
  let ac=[];try{const seen=new Set();for(const c of L){if(!c.cs||seen.has(c.cs))continue;seen.add(c.cs);
      const j=await api('cs='+encodeURIComponent(c.cs));ingest(j.ac,j.now);if(!(j.ac||[]).length)continue;
      if(c.confirm){const r=await routeFor(c.cs).catch(()=>null);if(!(r&&CSF.same(r.iata,x.fn))){const f=await routeFor(x.fn).catch(()=>null);if(!(f&&f.icao===c.cs&&CSF.same(f.iata,x.fn)))continue}}
      ac=j.ac;const via=c.confirm?'db':c.why;
      if(/^[A-Z]{3}\d/.test(c.cs)&&c.cs!==x.fn&&(c.cs!==x.cs||via!==(x.via||''))){x.cs=c.cs;if(via)x.via=via;else delete x.via;planStore()}
      break}}catch(e){return st}
  const cand=ac.map(a=>S.planes.get(a[0])).filter(p=>p&&p.hex!=='sim').sort((a,b)=>(a.alt===-1)-(b.alt===-1));
  let p=cand[0];if(p&&p.alt===-1&&cand.length>1)p=cand[0];
  const now=Date.now(),land=()=>{st.s='landed';st.air=false;st.hex=p&&p.hex||null;st.eta=null;if(!x.ld){x.ld=1;planStore()}return st};
  // one empty answer is a coverage gap, not a landing: only a ground report, or a long silence near the end of the trip, counts
  if(!p){if(st.air&&st.seenAt&&now-st.seenAt>20*MIN&&st.eta&&now>st.eta-20*MIN)return land();if(!st.air)st.s=x.ld?'landed':'wait';return st}
  if(p.alt===-1){if(st.air||x.up||x.ld)return land();st.s='wait';st.hex=p.hex;st.eta=null;return st}
  if(x.ld){x.ld=0;planStore()}st.seenAt=now;
  let r=null;try{const q=await routeFor(p.cs);r=q?pickRoute([q],p,null).r:null}catch(e){}
  st.s='air';st.hex=p.hex;st.route=r;st.eta=r?Date.now()+etaMin(p,gcd(pos(p,Date.now()),r.d.ll))*MIN:null;
  if(!x.up){x.up=1;planStore();notify(`${fmtFn(x.fn)} ${st.wasWait?'just took off':'is in the air'}`,`${x.label?x.label+': study':'Study'} until it lands?`,[523,659]);if(S.view==='saved')renderPlanned()}
  st.air=true;return st}
async function planTick(force){if(planBusy||document.hidden)return;const now=Date.now();if(!force&&now-planLast<110e3)return;
  if(store.get('push',false)===true){planBusy=true;try{await pushAbsorb()}finally{planBusy=false}}
  planPrune();const act=S.planned.filter(x=>planActive(x)&&!x.ld);if(!act.length){if(S.view==='saved')renderPlanned();return}
  planBusy=true;planLast=now;
  try{for(const x of act){const was=pst.get(x.id);if(was&&was.s==='wait')was.wasWait=true;await planCheck(x).catch(()=>{});if(was)was.wasWait=false}}finally{planBusy=false}
  if(S.view==='saved')renderPlanned()}
function planRow(x){const st=pst.get(x.id)||{},act=planActive(x),fn=fmtFn(x.fn);
  let stat,cls='st-mute';
  if(!act)stat=x.date<ymd(new Date())?'Past':`Scheduled`;
  else if(st.s==='air'){cls='st-ok';stat=st.eta?`Airborne, lands ~${clock(st.eta)}`:'Airborne'}
  else if(st.s==='landed'||x.ld)stat='Landed';else stat=st.s==='wait'?'Not in the air yet':'Checking…';
  const route=st.route?` · ${esc(st.route.o.city)} to ${esc(st.route.d.city)}`:'';
  return `<div class="fl pf"><span class="big"><span class="pl"><svg viewBox="0 0 24 24" style="transform:rotate(45deg)"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg></span></span><span class="m"><small>${esc(planDay(x.date))}${route}</small><b>${esc(x.label||fn)}${x.label?` <span class="st-mute" style="font-weight:500">· ${esc(fn)}</span>`:''}</b><span class="pst ${cls}">${esc(stat)}</span>${act&&(st.s==='air'||st.s==='landed')&&/^(db|pad|reg)$/.test(x.via||'')?`<span class="why">${esc(CSF.whyText(x.via,x.cs))}</span>`:''}</span><span class="rt">${act?`<button class="btn pri pgo" data-pgo="${esc(x.id)}">Study until it lands</button>`:''}<button class="pdel" data-pdel="${esc(x.id)}" aria-label="Remove ${esc(fn)} on ${esc(planDay(x.date))}">&times;</button></span></div>`}
function planFormHTML(v={}){const t=new Date(),y=ymd(new Date(t.getFullYear(),t.getMonth(),t.getDate()-1));
  return planFormOpen?`<form class="pform" id="pForm" novalidate><label>Flight number<input id="pFn" type="text" maxlength="12" placeholder="UA 916" autocomplete="off" autocapitalize="characters" value="${esc(v.fn||'')}"></label><label>Date<input id="pDate" type="date" min="${y}" value="${esc(v.date||ymd(t))}"></label><label>Label (optional)<input id="pLb" type="text" maxlength="40" placeholder="Sam, or My flight to Denver" autocomplete="off"></label><div class="perr" id="pErr" role="alert"></div><div class="xrow"><button type="button" class="btn" data-pcancel>Cancel</button><button type="submit" class="btn pri">Save flight</button></div></form>`
    :`<button class="fl padd" data-padd><span class="big"><span class="pl"><svg viewBox="0 0 24 24" style="fill:none;stroke:var(--blue);stroke-width:2.4;stroke-linecap:round"><path d="M12 5v14M5 12h14"/></svg></span></span><span class="m"><b style="color:var(--blue)">Add a flight</b><small>By flight number and date</small></span><span class="rt"></span></button>`}
function renderPlanned(full){const L=$('plannedL');if(!L)return;
  const h=S.planned.map(planRow).join('');if(h!==planHTML||full){planHTML=h;if(!kbIn('#plannedL')||full)L.innerHTML=h}
  const F=$('plannedF');if(F&&(full||!F.firstChild))F.innerHTML=planFormHTML(F._v)}
function planOpenForm(v){planFormOpen=true;const F=$('plannedF');if(!F)return;F._v=v;F.innerHTML=planFormHTML(v);(v&&v.fn?$('pLb'):$('pFn'))?.focus()}
async function planStudy(id){const x=S.planned.find(q=>q.id===id);if(!x)return;
  if(S.focus){toast('You’re already on a flight. End it first.');return}
  const st=await planCheck(x).catch(()=>pst.get(id)||{});renderPlanned();
  if(!st||st.s!=='air'||!st.hex||!S.planes.has(st.hex)){toast(st&&st.s==='landed'?`${fmtFn(x.fn)} has landed.`:`${fmtFn(x.fn)} isn’t in the air yet. We’ll tell you when it takes off.`);return}
  await select(st.hex,true,st.route?{route:st.route}:{});
  for(let i=0;i<40&&!(S.sel===st.hex&&S.route&&S.eta);i++)await new Promise(r=>setTimeout(r,200));
  if(S.focus||S.sel!==st.hex)return;if(!S.route||!S.eta||S.landedAt){toast('Couldn’t work out when that flight lands yet. Try again in a moment.');return}
  $('fTask').value=x.label?`Until ${x.label} lands`.slice(0,60):'';startFocus(1)}
document.addEventListener('click',e=>{const t=e.target;if(!t.closest)return;
  const a=t.closest('[data-padd]');if(a){planOpenForm();return}
  if(t.closest('[data-pcancel]')){planFormOpen=false;renderPlanned(true);return}
  const d=t.closest('[data-pdel]');if(d){S.planned=S.planned.filter(x=>x.id!==d.dataset.pdel);pst.delete(d.dataset.pdel);planStore();renderPlanned(true);const h=document.querySelector('#saved .ghead span');if(h)h.textContent=S.planned.length||'';toast('Removed');return}
  const g=t.closest('[data-pgo]');if(g){planStudy(g.dataset.pgo);return}
  const f=t.closest('[data-plan]');if(f){const q=f.dataset.plan,n=planNorm(q);$('q').value='';search();show('saved');planOpenForm({fn:n?fmtFn(n.fn):q,date:ymd(new Date())})}});
document.addEventListener('submit',e=>{if(e.target.id!=='pForm')return;e.preventDefault();
  const err=planAdd($('pFn').value,$('pDate').value,$('pLb').value);if(err){$('pErr').textContent=err;return}
  planFormOpen=false;renderSaved()});
setTimeout(()=>planTick(true),2500);fgEvery(()=>planTick(),30e3);
function renderSavedList(){const el=$('savedL');if(!el)return;const now=Date.now();
  if(now-savedPoll>30e3){savedPoll=now;S.saved.slice(0,10).forEach((x,i)=>setTimeout(()=>api('hex='+x.hex).then(j=>{ingest(j.ac,j.now)}).catch(()=>{}),i*400))}
  el.innerHTML=S.saved.map(x=>{const p=S.planes.get(x.hex),r=x.route;
    if(p&&r&&p.alt!==-1&&plausible(r,p)&&now-p.t<300e3&&p.cs){rinfo.set(p.cs,{r:{...r,icao:p.cs}});return rowHTML(p,now)}
    return `<button class="fl" data-hex="${esc(x.hex)}" data-saved="1"><span class="big">${planeBadge}</span><span class="m"><small>${esc(x.fn||x.cs||x.hex)}${r&&r.airline?' · '+esc(r.airline):''}</small><b>${r?`${esc(r.o.city)} to ${esc(r.d.city)}`:esc(x.cs||x.hex)}</b></span><span class="rt"><b class="st-mute">${p?(p.alt===-1?'On ground':'Tracking'):'Not broadcasting'}</b>saved ${new Date(x.ts).toLocaleDateString([],{month:'short',day:'numeric'})}</span></button>`}).join('')}
async function shareFlight(){const p=S.planes.get(S.sel);if(!p)return;const r=S.route,url=location.origin+location.pathname+'#f='+p.hex;
  const text=r?`${fnOf(r,p)} ${r.o.city} to ${r.d.city}${S.eta&&!S.landedAt?`, landing in ${dur(S.eta-Date.now())}`:''}`:`${p.cs||p.hex} on Flight Timer`;
  try{if(navigator.share){await navigator.share({title:'Flight Timer',text,url});return}}catch(e){if(e.name==='AbortError')return}
  try{await navigator.clipboard.writeText(url);toast('Link copied')}catch(e){toast(url)}}

// ---------- focus session ----------
function startFocus(noFq){
  const p=S.planes.get(S.sel);if(!p||!S.route||!S.eta)return;
  const task=$('fTask').value.replace(/\s+/g,' ').trim().slice(0,60);
  S.focus={hex:p.hex,cs:p.cs,fn:fnOf(S.route,p),route:S.route,start:Date.now(),seen:Date.now(),maxAlt:S.maxAlt,preds:S.eta&&!S.sim?[[Date.now(),S.eta]]:[],task,eta:S.eta,landedAt:null,trail:S.trail.slice(-600),alts:S.alts.slice(-400),chimed:false,startFrac:progress(S.route,Date.now()).f,
    sim:S.sim?{m:S.sim.m,kind:S.sim.kind,desc:S.sim.desc}:null};if(window.CABIN){const it=CABIN.boarding();if(it)S.focus.intent=it;if(CABIN.cfg().cabinCount)S.focus.hid=0}else loadCabin().catch(()=>{});const fqPend=fqNorm(store.get('fqPend',''));if(!noFq&&S.fq&&S.fqOn){S.focus.foqos=1;S.focus.fql=S.fq;if(fqPend)fqDone();else fqOpen(S.fq)}store.set('focus',S.focus);fqBar();
  if(S.lay)endLayover();S.follow=true;deckShown=-1;show('focus');
  // first flight: turn landing alerts on (the Board tap allows the notification prompt); Alerts turns them off
  if(store.get('chime',null)===null){S.chime=true;store.set('chime',true);if('Notification' in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{});setTimeout(()=>toast('Landing alerts are on. Tap Alerts to turn them off.'),1200)}if(mobile())snap('half');renderFocus();ensureAudio();chime([523,784]);
}
function endFocus(){window.CABIN?.end?.();S.badge=0;$('xSr').textContent='';deckShown=-1;try{navigator.clearAppBadge?.()?.catch(()=>{})}catch(e){}const f=S.focus;if(f&&!f.logged)logSession(S.landedAt?S.diverted?'Diverted':'Landed':'Ended early');if(f&&S.shortNote)toast('Sessions under a minute aren’t logged.');fqEnded(f);S.focus=null;S.lastLog=null;store.set('focus',null);fqBar();releaseWake();closePip();noiseSet(false);S.follow=false;delete $('xDone').dataset.on;show('flight');renderFlight()}
function announce(p,r){
  if(S.landedAt){const l=localAt(r.d.code,Date.now());return `Welcome to ${r.d.city}.${l?` Local time is ${tsplit(l).t}.`:''}`}
  if(!p)return 'Reconnecting to the aircraft…';
  const i=phIdx(p),ph=phaseOf(p);
  return i===0?'Boarding complete. Phone face down, notes out.':i===1?'Cleared for takeoff. The hardest part is starting.':i===3?(ph==='Final approach'?'Final approach. Finish your last thought.':'We’ve started our descent. Begin wrapping up.'):'Seatbelt sign is off. Settle in for deep work.';
}
function flaps(el,str){
  if(el.dataset.v===str)return;const old=el.dataset.v||'';el.dataset.v=str;
  if(old.length!==str.length){el.innerHTML=[...str].map(c=>c===':'?'<i class="sep">:</i>':`<span class="fp"><b>${c}</b></span>`).join('');return}
  [...str].forEach((c,i)=>{if(c===':'||old[i]===c)return;const n=el.children[i];n.firstChild.textContent=c;n.classList.remove('flip');void n.offsetWidth;n.classList.add('flip')});
}
function ticketHTML(f,r){const eta=S.landedAt||S.eta||f.eta;
  return `<div class="top"><div><div class="c">${esc(r.o.code)}</div><div class="city">${esc(r.o.city)}</div></div><div class="mid2"><svg viewBox="-15 -15 30 30"><use href="#pl"/></svg></div><div class="r"><div class="c">${esc(r.d.code)}</div><div class="city">${esc(r.d.city)}</div></div></div>
  <div class="perf"></div><div class="bot"><div><span>Flight</span><b>${esc(f.fn||fmtFn(r.iata)||f.cs)}</b></div><div><span>Boarded</span><b class="num">${clock(f.start)}</b></div><div><span>${S.landedAt?'Landed':'Lands'} <i class="tz">${esc(myZone(eta))}</i></span><b class="num">${clock(eta)}</b></div><div><span>Seat</span><b>1A</b></div></div>${f.task?`<div class="tsk"><span>Working on</span><b>${esc(f.task)}</b></div>`:''}${f.intent?`<div class="tsk"><span>Flight plan · if I reach for my phone</span><b>I will ${esc(f.intent)}</b></div>`:''}`}
let endArm=0;
function fqRender(f,done){const el=$('xFq');if(!el)return;const u=fqNorm(f.fql||S.fq);let h='';
  if(!done){if(f.foqos)h='<button class="chip fq on" data-fq="chip">Apps blocked · Foqos</button>';else if(S.fq)h=`<a class="chip fq" data-fq="block" href="${esc(S.fq)}" target="_blank" rel="noopener noreferrer">Block apps</a>`}
  if(el.dataset.v!==h){el.dataset.v=h;el.innerHTML=h}el.hidden=!h}
// persistent "unblock" bar for when a session closes with apps still blocked
function fqBar(){const el=$('fqBar');if(!el)return;const u=fqNorm(store.get('fqPend',''));
  el.hidden=!u||!!S.focus;el.innerHTML=u?`<span>Your apps may still be blocked.</span><a class="go fqun" data-fq="unblock" href="${esc(u)}" target="_blank" rel="noopener noreferrer">Unblock apps</a><button class="lnk" data-fq="dismiss" aria-label="Dismiss">Done</button>`:''}
function fqDone(){store.set('fqPend','');fqBar()}
function fqEnded(f){const u=f&&f.foqos&&fqNorm(f.fql||S.fq);if(u)store.set('fqPend',u)}
function fqSave(v){v=String(v||'').trim();if(!v){S.fq='';store.set('foqos','');return ''}const u=fqNorm(v);if(!u)return null;S.fq=u;store.set('foqos',u);if(store.get('foqosOn',null)===null){S.fqOn=true;store.set('foqosOn',true)}return u}
function fqCard(){return `<div class="card fqc"><div class="hd"><h3>Block distracting apps with Foqos</h3></div><form id="fqForm"><input id="fqIn" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://foqos.app/profile/…" aria-label="Foqos profile link" value="${esc(S.fq)}"><button class="btn">Save</button></form><div class="fqerr" id="fqErr" role="alert"></div>
  <label class="sw">Start blocking when I board<input type="checkbox" class="tog" id="fqOn" ${S.fqOn?'checked':''}></label>
  <p>In Foqos, open your profile and copy its link. Uses a manual or NFC/QR profile; a tap starts blocking and a tap after landing stops it. Get <a href="https://foqos.app" target="_blank" rel="noopener">Foqos</a>.</p></div>`}
// ---------- layover: a short break between flights ----------
S.lay=store.get('lay',null);fqBar();
function startLayover(m){const f=S.focus,r=f&&f.route;if(!r||!(m>0))return;
  S.lay={end:Date.now()+m*MIN,mins:m,code:r.d.code,city:r.d.city,ll:r.d.ll,done:false};store.set('lay',S.lay);
  endFocus();deselect();show('home');layTick(Date.now());$('lay').querySelector('button')?.focus({preventScroll:true});
  toast(`Layover in ${r.d.city}. Stretch, drink some water.`)}
function endLayover(){S.lay=null;store.set('lay',null);$('lay').hidden=true;$('lay').innerHTML='';$('lay').dataset.v='';document.title='Flight Timer'}
function layTick(now){const l=S.lay,el=$('lay');if(!l){if(!el.hidden)el.hidden=true;return}
  if(S.focus){return}
  const left=Math.max(0,l.end-now);
  if(!left&&!l.done){l.done=true;store.set('lay',l);notify('Layover over',`Time to board your next flight from ${l.city}.`,[659,784,988])}
  if(!left&&now-l.end>2*HR){endLayover();return}
  const [h,m,s]=hms(left),t=`${+h?h+':':''}${pad(m)}:${pad(s)}`;
  document.title=left?`${t} · Layover`:'Boarding · Flight Timer';
  const html=left?`<div><div class="k">Layover in ${esc(l.city)}</div><b>${t}</b></div><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2M11 3v2"/></svg><small>Stand up, stretch, refill your water. We'll chime when it's time to board.</small><div class="acts"><button data-act="layEnd">End layover</button><button class="go" data-act="layConn">Board now</button></div>`
    :`<div><div class="k">Now boarding</div><b>Layover over</b></div><span></span><small>Pick your next flight from ${esc(l.city)}.</small><div class="acts"><button data-act="layEnd">Dismiss</button><button class="go" data-act="layConn">Connecting flights</button></div>`;
  if(el.dataset.v!==html){const keep=el.contains(document.activeElement)&&document.activeElement.dataset.act;el.dataset.v=html;el.innerHTML=html;if(keep)el.querySelector(`[data-act="${keep}"]`)?.focus({preventScroll:true})}
  el.hidden=false}
// a pop-out needs Document Picture-in-Picture, or a desktop browser that can open a small window (phones open a full tab instead)
const canPip=!!window.documentPictureInPicture||!matchMedia('(pointer:coarse)').matches;
// ---------- destination photo (Wikipedia) for the landed card ----------
const CITY_TTL=30*864e5,CITY_NONE=864e5,CITY_MAX=60,cityMem={},cityBusy={},cityWait={};
const ICAO_CC={K:'United States',PA:'United States',PH:'United States',C:'Canada',EG:'United Kingdom',LF:'France',ED:'Germany',ET:'Germany',LE:'Spain',LI:'Italy',EH:'Netherlands',EB:'Belgium',LS:'Switzerland',LO:'Austria',EI:'Ireland',EK:'Denmark',EN:'Norway',ES:'Sweden',EF:'Finland',LP:'Portugal',LG:'Greece',LT:'Turkey',UU:'Russia',UL:'Russia',RJ:'Japan',RO:'Japan',RK:'South Korea',ZB:'China',ZS:'China',ZG:'China',ZU:'China',ZH:'China',ZL:'China',ZY:'China',ZP:'China',ZW:'China',VH:'Hong Kong',RC:'Taiwan',VT:'Thailand',WS:'Singapore',WM:'Malaysia',WI:'Indonesia',WA:'Indonesia',RP:'Philippines',VV:'Vietnam',VI:'India',VA:'India',VO:'India',VE:'India',OM:'United Arab Emirates',OT:'Qatar',OE:'Saudi Arabia',LL:'Israel',HE:'Egypt',FA:'South Africa',HK:'Kenya',SB:'Brazil',SA:'Argentina',SC:'Chile',SK:'Colombia',SP:'Peru',MM:'Mexico',NZ:'New Zealand',Y:'Australia',EP:'Poland',LK:'Czech Republic',LH:'Hungary',LR:'Romania',LB:'Bulgaria',LD:'Croatia',BI:'Iceland',OI:'Iran',OP:'Pakistan',VG:'Bangladesh'};
function icaoCountry(ic){ic=String(ic||'').toUpperCase();for(const n of [2,1]){const c=ICAO_CC[ic.slice(0,n)];if(c)return c}return ''}
const PLACE_RE=/\b(city|town|capital|municipal|municipality|county|borough|village|metropolis|metropolitan|commune|prefecture|province|state|district|island|region|urban|locality|settlement|suburb|seat|resort|port|megacity|territory|canton|department|arrondissement|governorate|emirate)\b/i,BAD_IMG=/(^|[^a-z])(flag|seal|coat_of_arms|logo|map|locator)/i;
function cityPick(j){ // -> {u,w,h,page,ok:'land'|'port'} or null
  const o=j&&j.originalimage,t=j&&j.thumbnail,src=(o&&o.source)||(t&&t.source);if(!src)return null;
  let fn='';try{fn=decodeURIComponent(src.split('/').pop())}catch(e){fn=src}
  if(/\.svg(\.png)?$/i.test(src)||/\.svg(\.png)?$/i.test(fn)||BAD_IMG.test(fn))return null;
  const ow=o&&o.width||0,oh=o&&o.height||0,w0=ow||t.width||0,h0=oh||t.height||0;let u=src;
  if(t&&t.source&&/\/thumb\/.*\/\d+px-[^/]+$/.test(t.source)&&(!ow||ow>1000))u=t.source.replace(/\/\d+px-([^/]+)$/,'/1000px-$1');
  else if(o&&o.source)u=o.source;
  return /^https:\/\//.test(u)?{u,w:w0,h:h0,page:j.content_urls&&j.content_urls.desktop&&j.content_urls.desktop.page||'',land:!w0||!h0||w0>=h0*1.1}:null}
async function cityLookup(d){
  const cc=icaoCountry(d.icao),tries=[...new Set([d.city,cc&&cc!==d.city?`${d.city}, ${cc}`:'',d.name].filter(Boolean))].slice(0,3);let fb=null,net=false;
  for(const q of tries){
    try{const ac=new AbortController(),tm=setTimeout(()=>ac.abort(),7000);
      const r=await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(q.replace(/ /g,'_')),{signal:ac.signal,headers:{Accept:'application/json'}});clearTimeout(tm);
      if(r.status===404)continue;if(!r.ok){net=true;continue}
      const j=await r.json();if(!j||j.type==='disambiguation')continue;
      if(q!==d.name&&!(j.coordinates||PLACE_RE.test(j.description||'')))continue;
      const p=cityPick(j);if(!p)continue;if(p.land)return p;fb=fb||p}
    catch(e){net=true}}
  return fb||(net?undefined:null)}
function cityCache(){const c=store.get('cityimg',{});return c&&typeof c==='object'?c:{}}
function cityFetch(d){ // prefetch + cache; resolves to {u,page} | null
  const k=d.code;if(!k)return Promise.resolve(null);
  if(k in cityMem)return Promise.resolve(cityMem[k]);
  const c=cityCache()[k];if(c&&Date.now()-c.t<(c.v?CITY_TTL:CITY_NONE)){cityMem[k]=c.v||null;if(c.v)cityPreload(c.v.u);return Promise.resolve(cityMem[k])}
  if(cityBusy[k])return cityBusy[k];if(cityWait[k]>Date.now())return Promise.resolve(null);
  return cityBusy[k]=cityLookup(d).then(v=>{delete cityBusy[k];
    if(v===undefined){cityWait[k]=Date.now()+120e3;return null} // network trouble: retry in 2 min
    cityMem[k]=v;const c=cityCache();c[k]={t:Date.now(),v:v?{u:v.u,page:v.page}:null};
    const ks=Object.keys(c);if(ks.length>CITY_MAX)ks.sort((a,b)=>c[a].t-c[b].t).slice(0,ks.length-CITY_MAX).forEach(x=>delete c[x]);
    store.set('cityimg',c);if(v){cityPreload(v.u);cityHeroFill(k)}return v}).catch(()=>{delete cityBusy[k];return null})}
function cityPreload(u){try{const i=new Image();i.referrerPolicy='no-referrer';i.decoding='async';i.src=u}catch(e){}}
function cityHeroFill(code){ // insert into the already-rendered landed card without rebuilding it
  const el=document.querySelector('#xDone .lhero'),v=cityMem[code];if(!el||el.dataset.code!==code||!v||el.dataset.done)return;
  el.dataset.done='1';const im=new Image();im.alt=el.dataset.city||'';im.referrerPolicy='no-referrer';im.decoding='async';
  im.onload=()=>{el.hidden=false;requestAnimationFrame(()=>im.classList.add('on'))};im.onerror=()=>{el.remove()};
  el.prepend(im);if(v.page){const a=document.createElement('a');a.className='cr';a.href=v.page;a.target='_blank';a.rel='noopener';a.textContent='Wikipedia';el.append(a)}im.src=v.u}
// Screen readers: the countdown speaks through #xSr (a polite live region) only at 30, 10, 5 and 1 minutes to go, never
// every second. The thresholds already passed when a session starts or is restored stay quiet; a later estimate that
// moves the landing back does not repeat one. Landing is spoken by the landing toast (also a live region).
const SR_AT=[30,10,5,1];let srK=null,srSaid=Infinity;// srSaid: the last threshold spoken or already passed
function srTick(f,left,done,r){const t=SR_AT.filter(x=>left<=x*MIN).pop();// the smallest threshold reached
  if(srK!==f.start){srK=f.start;srSaid=t??Infinity;return}
  if(done||t==null||t>=srSaid)return;srSaid=t;$('xSr').textContent=`${t} minute${t===1?'':'s'} to landing in ${r.d.city}.`}
function renderFocus(){
  const f=S.focus;if(!f)return;if(f.route&&f.route.d)cityFetch(f.route.d);const now=Date.now(),p=S.planes.get(f.hex),r=f.route,fn=f.fn||fmtFn(r.iata)||f.cs;
  const left=S.landedAt?0:Math.max(0,(S.eta||f.eta)-now),[h,m,s]=hms(left),done=!!S.landedAt;srTick(f,left,done,r);
  const clk=`${+h?h+':':''}${pad(m)}:${pad(s)}`;
  // a hidden page draws nothing: landing, alerts, the badge, the title and the pop-out timer below still run
  if(!document.hidden){
  $('xKick').textContent=done?S.diverted?'Diverted':'Arrived':p?phaseOf(p):'In flight';$('xTitle').textContent=`${r.o.city} to ${r.d.city}`;
  const img=S.ac&&(S.ac.url_photo||S.ac.url_photo_thumbnail),showImg=img&&!badImg.has(img);$('xPhoto').hidden=!showImg;
  if(showImg&&$('xImg').dataset.src!==img){$('xImg').dataset.src=img;$('xImg').classList.remove('on');$('xImg').src=img;$('xAcName').textContent=acName(p||{});$('xAcSub').textContent=[S.ac.registration,S.ac.registered_owner&&title(S.ac.registered_owner)].filter(Boolean).join(' · ')}
  const tk=ticketHTML(f,r);if($('xTicket').dataset.v!==tk){$('xTicket').dataset.v=tk;$('xTicket').innerHTML=tk}
  flaps($('xT'),clk);$('studyT').textContent=done?'Landed':clk;{const c=cardsSince(f.start),t=c?`Flashcards · ${c}`:'Flashcards';if($('xStudyL').textContent!==t)$('xStudyL').textContent=t}$('xT').classList.toggle('mmss',!+h);
  // the timer's name changes once a minute, not every second (it is not a live region; #xSr speaks)
  setAttr($('xT'),'aria-label',done?'Landed':left<MIN?'Less than a minute until landing':[[+h,'hour'],[+m,'minute']].filter(x=>x[0]).map(([v,u])=>`${v} ${u}${v===1?'':'s'}`).join(' ')+' until landing');
  setHTML($('xSub'),left>0?`until touchdown in <b>${esc(r.d.city)}</b> · <span style="white-space:nowrap">${esc(landLocal(r,S.eta||f.eta))}</span>${mdlTag()}`:`Any moment now · waiting for touchdown in <b>${esc(r.d.city)}</b>`);
  setText($('xAnn').lastChild,announce(p,r));fqRender(f,done);{const n=routeNote(r,p),e=$('xWhy');if(e.textContent!==n)e.textContent=n;e.hidden=!n}
  if(S.apLive&&!camD)camData();// one small file per session, so the landed card knows too
  camChip($('xCam'),$('xCamBox'),r,!done&&camNear(p,r,now,S.eta||f.eta)?'near':'');
  condSet($('xCond'),r,S.eta||f.eta,'focus');setHTML($('xMid'),p?midHTML(r,now):'');
  setHTML($('xStats'),p?statsHTML(p,r,now,true):'');
  setLive($('xLive'),p?liveState(p,now):['warn','Reconnecting']);
  }
  renderDeck(f,now,done);
  $('xDone').hidden=!done;$('xScratch').hidden=done;if(done&&!$('xDone').dataset.on)window.PLAN?.unmountScratch();$('xT').hidden=done;$('xSub').hidden=done;$('xAnn').hidden=done;$('xStats').hidden=done;$('xMid').hidden=done;$('xLive').hidden=done;$('xPip').hidden=done||!canPip;
  if(done){
    if(!f.chimed){f.chimed=true;S.landSeen=Date.now();store.set('focus',f);logSession(S.diverted?'Diverted':'Landed');notify(`${fn} has landed${S.diverted?' away from '+r.d.city:''}`,`${(d=>d[0].toUpperCase()+d.slice(1))(dur(S.landedAt-f.start))} of focus. Welcome to ${r.d.city}.${f.foqos?' Tap to unblock your apps.':''}`,[523,659,784])}
    if(!$('xDone').dataset.on){$('xDone').dataset.on='1';
      $('xDone').innerHTML=`<div class="landed${S.diverted?' div':''}">${S.diverted?'':`<div class="lhero" hidden data-code="${esc(r.d.code)}" data-city="${esc(r.d.city)}"></div>`}<div class="k">${S.diverted?'Diverted · session complete':'Session complete'}</div><h2>${S.diverted?esc(S.diverted.city?`Landed in ${S.diverted.city} instead of ${r.d.city}`:`Landed away from ${r.d.city}`):`Welcome to ${esc(r.d.city)}`}</h2><p>You focused for <b>${dur(S.landedAt-f.start)}</b>${f.task?` on ${esc(f.task)}`:''} while ${esc(fn)} flew ${esc(r.o.code)} → ${esc(r.d.code)}.${(c=>c?` You reviewed <b>${c} flashcard${c===1?'':'s'}</b>.`:'')(cardsSince(f.start,S.landedAt))}${(q=>q&&q.g?` Descent review: <b>${q.ok}/${q.g}</b>.`:'')(f.cab&&f.cab.dq)}${(t=>t?` ${esc(t)}`:'')(predLine(S.lastLog&&S.lastLog.pred))}${S.shortNote?' Sessions under a minute aren’t logged.':''}</p>
      <div id="xDeb" hidden></div><div class="lgoal">${ringSVG(todayMins()/S.goal,36)}<span>${todayMins()>=S.goal?`Daily goal reached: ${durS(todayMins()*MIN)} today`:`${durS(todayMins()*MIN)} of your ${durS(S.goal*MIN)} goal today`}</span></div>
      ${f.foqos&&fqNorm(f.fql||S.fq)?`<a class="go fqun" data-fq="unblock" href="${esc(fqNorm(f.fql||S.fq))}" target="_blank" rel="noopener noreferrer">Unblock apps</a>`:''}${S.lastLog?'<button class="go" data-share="last">Share boarding pass</button>':''}${(m=>m?`<button class="go conn" data-act="planDone" data-id="${esc(m.id)}">Mark “${esc(f.task)}” done</button>`:'')(planMatch(f.task))}${(n=>n?`<button class="go conn" data-act="scratchPlan">Add ${n} scratch note${n===1?'':'s'} to your planner</button>`:'')(scratchOpen(f))}${(a=>!a?'':`<button class="go conn" data-act="connect" data-ap="${esc(a.code)}" data-ll="${a.ll.join(',')}">Take a connecting flight from ${esc(a.code)}</button>`)(S.diverted?S.diverted.code&&KNOWN.get(S.diverted.code):r.d)}${camLanded(S.diverted?S.diverted.code&&KNOWN.get(S.diverted.code):r.d)}<div class="brk"><span>Layover:</span><button data-act="layover" data-m="5">5 min</button><button data-act="layover" data-m="10">10 min</button><button data-act="layover" data-m="15">15 min</button></div><div class="row2"><button data-act="again">Find another flight</button><button data-act="log">Logbook</button></div></div>`;cityHeroFill(r.d.code);
      {const le=S.lastLog||S.log.find(x=>x.id===f.start);if(le)loadCabin().then(()=>{if(S.focus===f)CABIN.debrief($('xDeb'),le)}).catch(()=>{})}}
  }else delete $('xDone').dataset.on;
  setText($('xEnd'),done?'Close session':endArm&&now-endArm<3500?'Tap again to end':'End session early');
  setAttr($('xFollow'),'aria-pressed',String(S.follow));setAttr($('xChime'),'aria-pressed',String(S.chime));
  // installed app: minutes left on the app icon (Badging API; iOS 16.4+ home-screen apps, desktop PWAs)
  const bm=done?0:Math.max(1,Math.ceil(left/MIN));if(bm!==S.badge){S.badge=bm;try{(bm?navigator.setAppBadge?.(bm):navigator.clearAppBadge?.())?.catch(()=>{})}catch(e){}}
  document.title=done?'Landed · Flight Timer':`${clk} · ${r.o.code}→${r.d.code}`;
  if(!document.hidden)spTick();if(S.noise)mediaState();
  pipUpdate(h,m,s,r,p,now,done);window.CABIN?.tick(now);
}
// the viewer's own time-zone abbreviation ("CST"), for times shown in their clock next to airport-local ones
const myZone=ms=>{try{return new Intl.DateTimeFormat([],{timeZoneName:'short'}).formatToParts(ms).find(x=>x.type==='timeZoneName').value}catch(e){return ''}};
function landLocal(r,ms){const l=localAt(r.d.code,ms);return l?`${tsplit(l).t} local`:`${clock(ms)} your time`}
setInterval(()=>{const now=Date.now();layTick(now);
  if(S.sel&&S.view==='flight'&&!document.hidden)renderFlight();
  // landing fallback for when the feed never reports "on ground" (coverage gaps, ocean arrivals)
  if(S.sel&&S.route&&!S.landedAt&&S.sel!=='sim'){const p=S.planes.get(S.sel);
    // only when the plane is (or by extrapolation should be) near the destination, or the feed has been silent a long time; otherwise keep waiting
    if(p&&!p.stub){const near=gcd([p.lon,p.lat],S.route.d.ll),silent=now-p.t,nearX=gcd(selPos(now),S.route.d.ll),close=nearX<60||silent>15*MIN;
      const agl=p.alt!=null&&p.alt!==-1?p.alt-apEl(S.route.d):p.alt;// height above the destination (-1 = on the ground)
      if((silent>120e3&&agl!=null&&agl<4000&&near<25)||(S.eta&&now>S.eta+5*MIN&&close&&(silent>120e3||agl!=null&&agl<300&&p.gs<60&&near<10))){S.landedAt=Math.max(S.focus?S.focus.start:0,near<25?Math.min(S.eta||Infinity,p.t+near/Math.max(p.gs||0,140)*HR):(S.eta||p.t));S.eta=S.landedAt;if(S.focus)S.focus.landGuess=true;saveFocus()}
      else if(S.eta&&now>S.eta+5*MIN&&silent>120e3&&!close){S.eta=Math.max(S.eta,now+etaMin(p,nearX,1)*MIN);saveFocus()}}// late and out of sight but still far away: push the estimate out
    else if(p&&p.stub&&S.eta&&now>S.eta+15*MIN&&(gcd([p.lon,p.lat],S.route.d.ll)<60||now>S.eta+45*MIN)){S.landedAt=S.eta;if(S.focus)S.focus.landGuess=true;saveFocus()}}
  if(S.focus&&S.sel===S.focus.hex&&!S.focus.logged&&!S.landedAt&&S.eta&&!S.focus.sim){const P=S.focus.preds||(S.focus.preds=[]);if(!P.length||now-P[P.length-1][0]>=5*MIN){P.push(predSnap(now));if(P.length>60)P.shift();saveFocus()}}// prediction scorecard snapshots
  if(S.focus)renderFocus();
  // follow camera: an ease keeps the map repainting every frame, so skip it while the plane is within 2 px of the view centre (zoomed out that is minutes of flight)
  if(S.follow&&S.sel&&!document.hidden&&!map.isMoving()){const c=selPos(now),pd=camPad(),mp=map.getPadding(),a=map.project(c),b=map.project(map.getCenter());
    if(Math.hypot(a.x-b.x,a.y-b.y)>=2||['left','right','top','bottom'].some(k=>(pd[k]||0)!==(mp[k]||0)))map.easeTo({center:c,padding:pd,duration:900,easing:t=>t})}
  if(!S.focus&&!S.lay)document.title='Flight Timer';
},1000);

// presence heartbeat: lets a later restore tell how long the page was really open
setInterval(()=>{if(S.focus&&!S.focus.logged)saveFocus()},30e3);addEventListener('pagehide',()=>{if(S.focus&&!S.focus.logged)saveFocus()});
// ---------- logbook ----------
function predSnap(now){const x=[now,S.eta],w=S.wmode,p=S.planes.get(S.sel),r=S.route;if(w&&now-w.t<3*MIN&&p&&r){const b=S.etaB||now+etaBase(p,gcd(selPos(now),r.d.ll))*MIN;if(isN(b)){x.push(1,Math.round(b))}}return x}// [t,eta] or [t,eta,1,baseEta] when the wind model produced eta
function scorePreds(f,at){const P=f.preds||[],q={},qb={};let wd=0;for(const [k,m] of [['m60',60],['m30',30],['m10',10]]){const tg=at-m*MIN;let b=null,bd=1e18;for(const x of P){const d=Math.abs(x[0]-tg);if(d<bd){bd=d;b=x}}if(b&&bd<=3*MIN&&b[0]<at&&isN(b[1])){q[k]=Math.round((b[1]-at)/MIN*10)/10;const u=b[2]===1&&isN(b[3])?b[3]:b[1];if(b[2]===1&&isN(b[3]))wd=1;qb[k]=Math.round((u-at)/MIN*10)/10}}if(!Object.keys(q).length)return null;if(wd)q.B=qb;return q}// q.B = base-method errors, only when wind was used
function logSession(status,endAt){
  const f=S.focus;if(!f||f.logged)return;const r=f.route,landed=status==='Landed'||status==='Diverted',end=endAt||(landed&&S.landedAt?S.landedAt:Date.now()),minutes=Math.round((end-f.start)/MIN);
  f.logged=true;store.set('focus',f);S.lastLog=null;S.shortNote=minutes<1;if(minutes<1)return;
  const D=gcd(r.o.ll,r.d.ll),tl=(f.trail||[]).at(-1),endFrac=status==='Landed'?1:(landed||endAt)&&tl?fracAt(r,[tl[0],tl[1]]):S.planes.get(f.hex)?progress(r,Date.now()).f:f.startFrac||0;
  const e={id:f.start,from:r.o.code,fromCity:r.o.city,fromLL:r.o.ll,to:r.d.code,toCity:r.d.city,toLL:r.d.ll,flight:f.fn||fmtFn(r.iata)||f.cs,airline:r.airline||'',start:f.start,end,minutes,distanceNm:Math.round(Math.max(0,D*(endFrac-(f.startFrac||0)))),status};if(f.task)e.task=f.task;if(f.sim)e.sim=1;const cards=cardsSince(f.start,end);if(cards)e.cards=cards;
  {const c=f.cab||{};if(f.intent)e.intent=f.intent;if(c.dq&&c.dq.g)e.dq=[c.dq.ok||0,c.dq.g];if(c.b&&(c.b.t||c.b.s))e.brk=[c.b.t||0,c.b.s||0];if(isN(f.hid))e.hidden=f.hid}
  if(status==='Diverted'&&S.diverted&&S.diverted.city)e.divCity=S.diverted.city;if(status==='Landed'&&!f.sim&&!f.landGuess){const q=scorePreds(f,end);if(q){if(q.B){e.predB=q.B;delete q.B}e.pred=q}}
  S.log.unshift(e);S.log=S.log.slice(0,500);S.lastLog=e;if(!store.set('log',S.log))toast('Storage is full, so this flight may not be saved.');setLogLayer();
}
// "Our landing estimate 30 min out was 4 min early"
function predLine(q){if(!q)return '';const k=q.m30!=null?30:q.m10!=null?10:q.m60!=null?60:0;if(!k)return '';const v=q['m'+k],a=Math.abs(v);return `Our landing estimate ${k} min out was ${a<1.5?'spot on':`${Math.round(a)} min ${v<0?'early':'late'}`}.`}
function accHTML(){const L=S.log.filter(x=>x.status==='Landed'&&x.pred).slice(0,30);if(!L.length)return '';
  const med=a=>{a.sort((x,y)=>x-y);const n=a.length,h=n>>1;return n%2?a[h]:(a[h-1]+a[h])/2};
  const c=[['m60','1 hr out'],['m30','30 min out'],['m10','10 min out']].map(([k,l])=>{const v=L.map(x=>x.pred[k]).filter(isN).map(Math.abs);return v.length?`<div><b class="num">${med(v)<.5?'<1':Math.round(med(v))} <span>min</span></b><small>${l}</small></div>`:''}).join('');
  return `<div class="card"><div class="hd"><h3>Prediction accuracy</h3><span>${L.length} flight${L.length===1?'':'s'}</span></div><div class="acc">${c}</div><p class="note" style="margin:8px 0 0">Median error of our landing estimate before touchdown.</p>${windAcc(L)}</div>`}
// wind-aware vs base estimate error, from flights that carry predB: "off by 4 min on average 60 min out (without winds: 7 min) · 3 flights"
function windAccStat(L){for(const [k,m] of [['m60',60],['m30',30],['m10',10]]){const v=L.filter(x=>x.predB&&isN(x.pred[k])&&isN(x.predB[k]));if(v.length){const av=f=>v.reduce((a,x)=>a+Math.abs(f(x)),0)/v.length;return {m,n:v.length,w:av(x=>x.pred[k]),b:av(x=>x.predB[k])}}}return null}
function windAcc(L){const s=windAccStat(L);if(!s)return '';const r=v=>v<.5?'<1':Math.round(v);return `<p class="note" style="margin:4px 0 0">Wind-aware estimates: off by ${r(s.w)} min on average ${s.m} min out (without winds: ${r(s.b)} min) · ${s.n} flight${s.n===1?'':'s'}</p>`}
// a session's minutes per local day: one that crosses midnight counts on both days
function splitDays(x){const out=[],end=x.end||x.start+x.minutes*MIN,span=Math.max(1,end-x.start);let t=x.start;
  while(t<end){const d=new Date(t);d.setHours(24,0,0,0);const e=Math.min(end,+d);out.push([new Date(t).toDateString(),x.minutes*(e-t)/span,t]);t=e}
  if(!out.length)out.push([new Date(x.start).toDateString(),x.minutes,x.start]);return out}
function logStats(){
  // simulated ("from gate") flights count as study time, not as distance or airports
  const L=S.log,R=L.filter(x=>!x.sim),mins=L.reduce((a,x)=>a+x.minutes,0),dist=R.reduce((a,x)=>a+x.distanceNm,0),aps=new Set(R.flatMap(x=>[x.from,x.to])),als=new Set(R.map(x=>x.airline).filter(Boolean));
  const days=new Set(L.flatMap(x=>splitDays(x).map(p=>p[0])));let streak=0;const d=new Date();if(!days.has(d.toDateString()))d.setDate(d.getDate()-1);
  while(days.has(d.toDateString())){streak++;d.setDate(d.getDate()-1)}
  const week=[];for(let i=6;i>=0;i--){const x=new Date();x.setHours(0,0,0,0);x.setDate(x.getDate()-i);const e=new Date(x);e.setDate(e.getDate()+1);const k=x.toDateString();week.push({d:x,m:Math.round(L.reduce((a,s)=>a+splitDays(s).reduce((b,p)=>b+(p[0]===k?p[1]:0),0),0))})}
  return {mins,dist,aps:aps.size,als:als.size,n:L.length,streak,week,longest:L.reduce((a,x)=>Math.max(a,x.minutes),0)};
}
// ---------- daily goal ----------
// Today's focus minutes (logged sessions plus the one in progress) against a goal, drawn as a ring.
function todayMins(){const d0=new Date();d0.setHours(0,0,0,0);let m=S.log.reduce((a,x)=>a+Math.max(0,Math.round((Math.min(x.end||x.start+x.minutes*MIN,Date.now())-Math.max(x.start,+d0))/MIN)),0);
  if(S.focus&&!S.focus.logged)m+=Math.max(0,Math.round((Date.now()-Math.max(S.focus.start,+d0))/MIN));return m}
function ringSVG(frac,size=64){const r=size/2-6,c=2*Math.PI*r,f=Math.min(1,frac);
  return `<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${size/2}" cy="${size/2}" r="${r}" class="bg"/>${f>0?`<circle cx="${size/2}" cy="${size/2}" r="${r}" class="fg" stroke-dasharray="${(c*f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size/2} ${size/2})"/>`:''}${frac>1?`<circle cx="${size/2}" cy="${size/2}" r="${r}" class="fg over" stroke-dasharray="${(c*Math.min(1,frac-1)).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size/2} ${size/2})"/>`:''}</svg>`}
function goalHTML(){const g=S.goal,m=todayMins(),left=g-m;
  return `<div class="card goal" role="group" aria-label="Daily goal">${ringSVG(m/g)}<div class="gt"><h3>Today</h3><b class="num">${durS(m*MIN)} <span>of ${durS(g*MIN)}</span></b><small>${left>0?`${durS(left*MIN)} to reach your goal`:'Goal reached. Nice flying.'}</small></div>
    <div class="stp"><button class="ib" data-goal="-15" aria-label="Lower daily goal by 15 minutes" ${g<=15?'disabled':''}>−</button><button class="ib" data-goal="15" aria-label="Raise daily goal by 15 minutes" ${g>=600?'disabled':''}>+</button></div></div>`}
// focus minutes per local day, for the heatmap
function dayMins(){const m=new Map();for(const x of S.log)for(const [k,v] of splitDays(x))m.set(k,(m.get(k)||0)+v);for(const [k,v] of m)m.set(k,Math.round(v));return m}
function heatHTML(){const m=dayMins(),W=12,today=new Date();today.setHours(12,0,0,0);
  const start=new Date(today);start.setDate(start.getDate()-today.getDay()-(W-1)*7);// Sunday, 12 weeks back
  let cells='',tot=0,days=0;for(let w=0;w<W;w++){cells+='<div class="hcol">';for(let d=0;d<7;d++){const t=new Date(start);t.setDate(start.getDate()+w*7+d);
      if(t>today){cells+='<i class="f"></i>';continue}const v=m.get(t.toDateString())||0;if(v){tot+=v;days++}
      cells+=`<i class="l${v?v>=120?4:v>=60?3:v>=25?2:1:0}" title="${t.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'})}: ${v?durS(v*MIN):'no focus'}"></i>`}cells+='</div>'}
  return `<div class="card"><div class="hd"><h3>Last 12 weeks</h3><span class="num">${durS(tot*MIN)}</span></div><div class="heat" role="img" aria-label="Focus over the last 12 weeks: ${durS(tot*MIN)} on ${days} day${days===1?'':'s'}">${cells}</div>
    <div class="hkey" aria-hidden="true"><span>Less</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>More</span></div></div>`}
// time per task over the last 30 days; tapping one filters the flight list
function tasksHTML(){const since=Date.now()-30*864e5,m=new Map();for(const x of S.log){if(!x.task||x.start<since)continue;const k=x.task.toLowerCase(),o=m.get(k)||{t:x.task,m:0,n:0};o.m+=x.minutes;o.n++;m.set(k,o)}
  const top=[...m.values()].sort((a,b)=>b.m-a.m).slice(0,6);if(!top.length)return '';const mx=top[0].m;
  return `<div class="card"><div class="hd"><h3>Tasks</h3><span>Last 30 days</span></div><div class="tasks">${top.map(o=>`<button class="tk${S.logTask&&S.logTask.toLowerCase()===o.t.toLowerCase()?' on':''}" data-act="logTask" data-t="${esc(o.t)}" aria-pressed="${S.logTask&&S.logTask.toLowerCase()===o.t.toLowerCase()?'true':'false'}"><span class="tn">${esc(o.t)}</span><span class="tb"><i style="width:${Math.max(4,Math.round(o.m/mx*100))}%"></i></span><b class="num">${durS(o.m*MIN)}</b></button>`).join('')}</div></div>`}
function renderLog(){
  const el=$('logbook'),nav=$('nav');el.innerHTML='';el.append(nav);
  const L=S.log,st=logStats();
  if(!L.length){el.insertAdjacentHTML('beforeend',`<div class="lgempty"><div class="ico"><svg viewBox="-15 -15 30 30"><use href="#pl"/></svg></div><b>Your logbook is empty</b>Board a flight and every study session lands here, with hours, miles and airports.<div style="margin-top:18px"><button class="btn pri" data-act="again">Find my first flight</button></div><div style="margin-top:10px"><label class="btn plain" for="restore" tabindex="0">Restore from a backup</label></div></div>${fqCard()}<div class="group"><label class="sw">Arrival paths and holding<input type="checkbox" class="tog" id="arrPaths" ${S.arrPaths?'checked':''}></label><label class="sw">Add holding time to the estimate (experimental)<input type="checkbox" class="tog" id="holdEta" ${S.holdEta?'checked':''}></label></div><div class="group">${mdlTog()}</div><div id="cabSet"></div>`);cabSettings();return}
  const mx=Math.max(30,...st.week.map(w=>w.m)),earth=st.dist/21639;
  el.insertAdjacentHTML('beforeend',`<div class="pass" style="margin-top:14px"><div class="k">Flight Timer passport</div><h2>Your time in the air</h2><div class="g">
    <div><span>Focus time</span><b class="num">${durS(st.mins*MIN)}</b><small>${st.n} session${st.n===1?'':'s'} · longest ${durS(st.longest*MIN)}</small></div>
    <div><span>Distance</span><b class="num">${n0(st.dist*U().d)}</b><small>${U().dl}${earth>=1?` · ${earth.toFixed(1)}× around Earth`:earth>=.01?` · ${Math.round(earth*100)}% around Earth`:''}</small></div>
    <div><span>Airports</span><b class="num">${st.aps}</b><small>${st.als} airline${st.als===1?'':'s'}</small></div>
    <div><span>Streak</span><b class="num">${st.streak}</b><small>day${st.streak===1?'':'s'} in a row</small></div></div></div>
  ${goalHTML()}
  <div class="card"><div class="hd"><h3>This week</h3><span class="num">${durS(st.week.reduce((a,w)=>a+w.m,0)*MIN)}</span></div>
    <div class="week">${st.week.map((w,i)=>`<div class="${i===6?'td':''}"><span class="v">${w.m?durS(w.m*MIN):''}</span><i class="${w.m?'':'z'}" style="height:${w.m?Math.max(4,Math.round(w.m/mx*78))+'%':'2px'}"></i>${w.d.toLocaleDateString([],{weekday:'narrow'})}</div>`).join('')}</div></div>
  ${heatHTML()}${tasksHTML()}${accHTML()}
  <div class="group"><button class="btn big" data-act="getapp">App and widgets</button></div>${fqCard()}<div id="cabSet"></div><div class="group"><label class="sw">Show my routes on the map<input type="checkbox" class="tog" id="showLog" ${S.showLog?'checked':''}></label>${mdlTog()}<label class="sw">Arrival paths and holding<input type="checkbox" class="tog" id="arrPaths" ${S.arrPaths?'checked':''}></label><label class="sw">Add holding time to the estimate (experimental)<input type="checkbox" class="tog" id="holdEta" ${S.holdEta?'checked':''}></label><label class="sw">Live airport cameras near landing<input type="checkbox" class="tog" id="apLive" ${S.apLive?'checked':''}></label></div>
  <div class="ghead"><h3>${S.logTask?`Flights · ${esc(S.logTask)}`:'Flights'}</h3>${S.logTask?'<button class="btn link" data-act="logAll">Show all</button>':'<span>Tap to share</span>'}</div>
  <div class="group">${L.map((x,i)=>[x,i]).filter(([x])=>!S.logTask||(x.task||'').toLowerCase()===S.logTask.toLowerCase()).slice(0,100).map(([x,i])=>{const [v,u]=bigNum(x.minutes*MIN);return `<button class="fl" data-share="${i}"><span class="big"><b class="num">${v}</b><small>${u}</small></span><span class="m"><small>${esc(x.flight)} · ${new Date(x.start).toLocaleDateString([],{month:'short',day:'numeric'})}</small><b>${esc(x.fromCity)} to ${esc(x.toCity)}</b>${(t=>t?`<span class="lgtask">${t}</span>`:'')([x.task&&esc(x.task),x.cards&&`${x.cards} card${x.cards===1?'':'s'}`,x.focus&&`Focus ${x.focus}/5`,x.dq&&`Descent review: ${x.dq[0]}/${x.dq[1]}`,x.brk&&x.brk[0]&&plu(x.brk[0],'break')].filter(Boolean).join(' · '))}${x.learned?`<span class="lgtask lglearn">“${esc(x.learned)}”</span>`:''}</span><span class="rt">${x.sim?'<span class="tag neu">Simulated</span> ':''}<span class="tag ${x.status==='Landed'?'ok':x.status==='Ended early'?'neu':'warn'}">${esc(x.status)}</span></span></button>`}).join('')}</div>
  <div class="lgtools"><button class="btn plain" data-act="backup">Back up</button><label class="btn plain" for="restore" tabindex="0">Restore</label></div><div class="lgclear"><button class="btn plain danger" id="lClear">Clear logbook</button></div>`);cabSettings();
}
function cabSettings(){loadCabin().then(()=>{if(S.view==='logbook')CABIN.settings($('cabSet'))}).catch(()=>{})}
function setLogLayer(){if(!map.getSource('logr'))return;map.getSource('logr').setData(S.showLog?{type:'FeatureCollection',features:S.log.filter(x=>x.fromLL&&x.toLL).map(x=>({type:'Feature',geometry:{type:'LineString',coordinates:arc(x.fromLL,x.toLL,48)},properties:{}}))}:EMPTY)}
// flashcards reviewed during a session (study.js keeps a review log)
function cardsSince(a,b=Date.now()){try{return window.STUDY?.stats?STUDY.stats(a).reviewed:0}catch(e){return 0}}
// ---------- live airport cameras: airport_live.json loads near landing, live.js on the first tap ----------
// A chip appears only within about 30 min or 150 nm of a destination that has cameras; nothing opens or plays by itself.
let camD=null,camReq=null,camWait=0,liveReq=null;
function camData(){if(!camReq&&Date.now()>camWait)camReq=fetch('/airport_live.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>camD=d&&typeof d==='object'?d:{},()=>{camReq=null;camWait=Date.now()+5*MIN;return null});return camReq||Promise.resolve(null)}
const camList=code=>camD&&typeof code==='string'&&/^[A-Z]{3}$/.test(code)&&Object.prototype.hasOwnProperty.call(camD,code)&&Array.isArray(camD[code])?camD[code]:[];
// true / false, or null while the list loads (the view redraws once it's in)
let camPend=0;function camHas(code){if(!S.apLive||!code)return false;if(!camD){if(!camPend){camPend=1;camData().then(d=>{camPend=0;if(!d)return;if(S.focus)renderFocus();else if(S.sel&&S.view==='flight')renderFlight()})}return null}return camList(code).length>0}
function camNear(p,r,now,eta){if(!S.apLive||!r||!p||S.landedAt||p.alt===-1||p.hex==='sim')return false;return gcd(selPos(now),r.d.ll)<=150||!!eta&&eta>now-5*MIN&&eta-now<=30*MIN}
function camChip(el,box,r,mode){const code=r&&r.d&&r.d.code,on=!!mode&&camHas(code)===true,k=on?mode+'|'+code:'';
  if(box.dataset.code&&(box.dataset.code!==code||!S.apLive))window.LIVE?.close(box);if(el.dataset.k===k)return;el.dataset.k=k;el.hidden=!on;
  el.innerHTML=on?`<button class="chip cam" data-cam="${esc(code)}" data-city="${esc(r.d.city)}" aria-controls="${box.id}" aria-expanded="${box.dataset.code===code}"><i aria-hidden="true"></i>${mode==='landed'?'See the airport now':'Watch arrival live'}</button>`:''}
function camLanded(a){return a&&camHas(a.code)===true?`<button class="go conn" data-cam="${esc(a.code)}" data-city="${esc(a.city)}" aria-controls="xDoneCam" aria-expanded="false">See the airport now</button><div class="camBox" id="xDoneCam"></div>`:''}
function loadLive(){if(!liveReq)liveReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='live.js';s.onload=ok;s.onerror=()=>{liveReq=null;no()};document.head.appendChild(s)});return liveReq}
function camOff(){S.apLive=false;store.set('apLive',false);window.LIVE?.closeAll();if(S.focus)renderFocus();else if(S.sel&&S.view==='flight')renderFlight();if(S.view==='logbook')renderLog()}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-cam]');if(!b)return;const code=b.dataset.cam,box=b.nextElementSibling&&b.nextElementSibling.classList.contains('camBox')?b.nextElementSibling:$(b.closest('#focus')?'xCamBox':'fCamBox');
  if(window.LIVE&&LIVE.isOpen(box)){LIVE.close(box);return}
  loadLive().then(()=>{const a=KNOWN.get(code);LIVE.open(box,{code,city:b.dataset.city||code,name:a&&a.name||'',items:camList(code),btn:b,toast,off:()=>{camOff();toast('Airport cameras are off. Turn them back on in Logbook.')}})}).catch(()=>toast('Couldn’t load the live cameras. Check your connection.'))});
document.addEventListener('change',e=>{if(e.target.id==='apLive'){S.apLive=e.target.checked;store.set('apLive',S.apLive);if(!S.apLive)window.LIVE?.closeAll()}});
// ---------- study (flashcards): study.js loads the first time it's opened ----------
let studyReq=null;
function loadStudy(){if(!studyReq)studyReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='study.js';s.onload=ok;s.onerror=()=>{studyReq=null;no()};document.head.appendChild(s)});return studyReq}
// Home: flashcards due for review (study.js is preloaded at idle only when there are decks)
function dueTick(){const el=$('due');let n=0;try{n=window.STUDY?.dueCount?STUDY.dueCount():0}catch(e){}if(!n||S.focus){el.hidden=true;return}$('dueN').textContent=n>99?'99+':n;$('dueT').textContent=`${n} flashcard${n===1?'':'s'} due`;el.setAttribute('aria-label',`${n} flashcard${n===1?'':'s'} due. Review now`);el.hidden=false}
$('due').addEventListener('click',()=>{const u=store.get('study',{})||{};store.set('study',{...u,mode:'review'});S.studyTab='cards';store.set('studyTab','cards');show('study')});
fgEvery(()=>{if(S.view==='home')dueTick()},60e3);
function openStudy(){loadStudy();
  studyReq.then(()=>{if(S.view!=='study'||S.studyTab!=='cards'||!window.STUDY)return;STUDY.mount($('studyMount'),{toast});
    // keyboard users start on the card (Space flips it), not on the back button
    const a=document.activeElement;if(a===$('studyBack')||a===document.body||!a||$('nav').contains(a)||$('due').contains(a))($('studyMount').querySelector('[data-k=rv-show],[data-k=flip],[data-k=wr-in]')||$('studyMount').querySelector('button'))?.focus({preventScroll:true})}).catch(()=>{$('studyMount').innerHTML='<p class="note">Couldn’t load flashcards. Check your connection and try again.</p>'})}
// ---------- planner (assignments + in-flight scratch pad): planner.js loads at idle ----------
let planReq=null;function loadPlan(){if(window.PLAN)return Promise.resolve();if(!planReq)planReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='planner.js';s.onload=ok;s.onerror=()=>{planReq=null;no()};document.head.appendChild(s)});return planReq}
S.studyTab=store.get('studyTab')==='plan'?'plan':'cards';
function mountStudyTab(){const m=$('studyMount');for(const b of $('stSeg').children)b.setAttribute('aria-pressed',String(b.dataset.st===S.studyTab));
  window.STUDY?.unmount();window.PLAN?.unmount();m.innerHTML='<p class="note">Loading…</p>';
  if(S.studyTab==='plan')loadPlan().then(()=>{if(S.view!=='study'||S.studyTab!=='plan')return;PLAN.mount(m,{toast,onChange:fillTasks,onFocus:t=>{$('fTask').value=String(t).slice(0,60);if(S.focus){toast('You’re already on a flight. Finish it to start this task.');return}show('home');toast(`Pick a flight for “${t}”`)}})}).catch(()=>{m.innerHTML='<p class="note">Couldn’t load the planner. Check your connection and try again.</p>'});
  else openStudy()}
$('stSeg').addEventListener('click',e=>{const b=e.target.closest('[data-st]');if(!b||b.dataset.st===S.studyTab)return;S.studyTab=b.dataset.st;store.set('studyTab',S.studyTab);mountStudyTab()});
function mountScratch(){const f=S.focus;if(!f)return;loadPlan().then(()=>{if(S.view==='focus'&&S.focus===f&&!S.landedAt)PLAN.mountScratch($('xScratch'),String(f.start))}).catch(()=>{})}
function planMatch(t){try{t=String(t||'').toLowerCase();return t&&window.PLAN?PLAN.upcoming(50).find(x=>x.title.slice(0,60).toLowerCase()===t):null}catch(e){return null}}
function scratchOpen(f){try{return window.PLAN&&f?PLAN.scratch(String(f.start)).length:0}catch(e){return 0}}
$('xStudy').addEventListener('click',()=>show('study'));$('studyBack').addEventListener('click',()=>show('focus'));
// ---------- destination conditions: FAA delays + METAR near the end of a flight; cond.js loads only then ----------
// Near = within 30 min or 150 nm of the destination. Display only: the landing time does not use it.
let condReq=null;function loadCond(){if(window.COND)return Promise.resolve();if(!condReq)condReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='cond.js';s.onload=ok;s.onerror=()=>{condReq=null;no()};document.head.appendChild(s)});return condReq}
function condHTML(r,eta,where){if(!r||!r.d||!r.d.ll||S.landedAt||!eta)return '';const now=Date.now();if(eta-now>30*MIN&&progress(r,now).left>150)return '';
  const a=r.d,icao=String(a.icao||(KNOWN.get(a.code)||{}).icao||'').toUpperCase();if(!/^[A-Z][A-Z0-9]{3}$/.test(icao))return '';
  if(!S.cond)return where==='flight'?'<div class="condoff">Destination airport status is off.<button class="lnk" data-cond="on">Turn on</button></div>':'';
  if(!window.COND){if(!document.hidden)loadCond().catch(()=>{});return ''}
  try{return COND.html({icao,faa:/^[A-Z0-9]{3}$/.test(a.code||'')?a.code:'',code:a.code||icao,where,units:S.units,esc})}catch(e){return ''}}
function condSet(el,r,eta,where){const h=condHTML(r,eta,where);if(el.dataset.v!==h){el.dataset.v=h;el.innerHTML=h}el.hidden=!h}
for(const id of ['fCond','xCond'])$(id).addEventListener('click',e=>{const b=e.target.closest('[data-cond]');if(!b)return;S.cond=b.dataset.cond==='on';store.set('cond',S.cond);if(S.view==='flight')renderFlight();if(S.focus)renderFocus()});
// ---------- in-flight study tools (descent review, breaks, boarding plan, debrief): cabin.js loads at idle ----------
let cabReq=null;function loadCabin(){if(window.CABIN&&cabReq)return cabReq;if(!cabReq)cabReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='cabin.js';
  s.onload=()=>{try{CABIN.init({S,store,esc,gcd,phaseOf,chime,durS,loadStudy,logPatch,ok:SETTING_OK,save:()=>{if(S.focus)store.set('focus',S.focus)},render:()=>{if(S.focus&&S.view==='focus')renderFocus()}});ok()}catch(e){cabReq=null;no(e)}};s.onerror=()=>{cabReq=null;no(new Error('cabin.js'))};document.head.appendChild(s)});return cabReq}
// change a logbook entry in place (the landing debrief); values are cleaned the same way as a restored backup
function logPatch(id,o){const i=S.log.findIndex(x=>x.id===id);if(i<0)return false;const e=cleanLog({...S.log[i],...o});if(!e)return false;for(const k of ['learned','focus'])if(k in o&&!(k in e))delete S.log[i][k];S.log[i]={...S.log[i],...e};if(S.lastLog&&S.lastLog.id===id)S.lastLog=S.log[i];return store.set('log',S.log)}
let passReq=null;function loadPass(){if(window.PASS||passReq)return passReq;passReq=new Promise(ok=>{const s=document.createElement('script');s.src='pass.js';s.onload=ok;s.onerror=()=>{passReq=null;ok()};document.head.appendChild(s)});return passReq}
(window.requestIdleCallback||(f=>setTimeout(f,3000)))(()=>{loadPass();loadCabin().catch(()=>{});loadPlan().then(fillTasks).catch(()=>{});try{if(localStorage.getItem('ft2.decks'))loadStudy().then(dueTick).catch(()=>{})}catch(e){}},{timeout:8000});
// ---------- Model (beta) ----------
// The owner's destination model (site/model/dest.onnx + dest.json) runs in model.js, which is loaded only while this setting is on
// and the flight view shows a plane. One run per new fix of the selected plane, none while the page is hidden.
let mdlReq=null;function loadMdl(){if(window.MODEL)return Promise.resolve();if(!mdlReq)mdlReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='model.js';s.onload=ok;s.onerror=()=>{mdlReq=null;s.remove();no()};document.head.appendChild(s)});return mdlReq}
const mdlTog=()=>`<label class="sw"><span>Model (beta)<small class="swsub">Show where your own trained model thinks the plane lands</small></span><input type="checkbox" class="tog" id="mdlOn" ${S.mdl?'checked':''}></label><label class="sw"><span>Use model for landing time (beta)<small class="swsub">Count down to the model’s landing time when it is recent and sure enough, else the app’s own estimate</small></span><input type="checkbox" class="tog" id="mdlEta" ${S.mdlEta?'checked':''} ${S.mdl?'':'disabled'}></label>`;
// Landing time from the model (opt-in, needs Model (beta)). Used for the selected plane's countdown only when ALL hold: the model gave minutes for the LISTED route's destination (not its own guess),
// they come from a fix at most 60 s old, the plane is airborne, minutes <= its training range (eta.json max_minutes, else 120), and a 10-90 % range, if it gives one, is narrower than 40 min. Else the formula, silently.
// Switching source blends over 30 s (weight) and the shift moves at most 1 min per update, so the countdown never jumps. Landing detection is rule-based and does not look at any of this.
const MDL_FRESH=60e3,MDL_RAMP=30e3,MDL_SLEW=1,MDL_WIDE=40;
function mdlUsable(p,r,now){const m=S.mdlRes,e=m&&m.eta;if(!S.mdl||!S.mdlEta||!e||m.state!=='ok'||!r||!p||p.hex!==S.sel||m.hex!==p.hex||p.hex==='sim')return null;
  if(e.from!=='route'||e.dest!==r.d.code||e.beyond||!isN(e.min)||!(p.alt>0)||!isN(m.ft)||now-m.ft>MDL_FRESH||m.ft-now>MDL_FRESH)return null;
  if(e.min>(e.max>0?e.max:120)||(e.lo!=null&&e.hi!=null&&!(e.hi-e.lo<MDL_WIDE)))return null;return Math.max(0,e.min-(now-m.ft)/MIN)}
function mdlMin(p,r,now,f){let W=S.mdlB;if(!W||W.hex!==p.hex)W=S.mdlB={hex:p.hex,w:0,d:0,o:0,t:now};const u=mdlUsable(p,r,now),dt=Math.max(0,now-W.t);W.t=now;
  W.w=Math.min(1,Math.max(0,W.w+(u!=null?1:-1)*dt/MDL_RAMP));if(u!=null)W.d=u-f;const g=W.w*W.d;W.o+=Math.max(-MDL_SLEW,Math.min(MDL_SLEW,g-W.o));
  if(u!=null){S.mdlUse=now;S.mdlUseHex=p.hex}else if(!W.o)W.d=0;return Math.max(0,f+W.o)}
const mdlTag=()=>S.mdlUse&&S.mdlUseHex===S.sel&&Date.now()-S.mdlUse<=2*MDL_FRESH&&!S.landedAt?' <span class="mtag" title="This landing time comes from your own model">model</span>':'';
// has_origin as in the training set (wip/model/make_dataset.mjs origAt): a fix with climb > 500 ft/min, alt < 10000 ft, within 25 nm of an airport it points away from and is not too high for
const mdlDeps=new Map();// hex -> code of the airport it was seen climbing out of (origin_idx; has_origin is just 'has an entry')
function mdlOrig(p){if(!(p.rate>500&&p.alt>0&&p.alt<10000))return false;const t=trkOf(p);if(t==null)return false;for(const [d,a] of apNear([p.lon,p.lat],25)){const bg=a.big!==false,off=d<3?0:angDiff(t,bearing(a.ll,[p.lon,p.lat]));if(off<=60&&p.alt<=d*(bg?700:400)+(bg?3000:1500))return a.code||true}return false}
function mdlFix(p){if(!S.mdl||!p||p.stub||p.hex==='sim'||p.hex!==S.sel||S.view!=='flight'||document.hidden)return;if(S.mdlAt&&S.mdlAt[0]===p.hex&&S.mdlAt[1]===p.t)return;S.mdlAt=[p.hex,p.t];
  const o=mdlOrig(p);if(o&&!mdlDeps.has(p.hex))mdlDeps.set(p.hex,o);// it was seen climbing out of an airport, like the dataset's origin (the first one seen stays)
  // the fixes the model sees: this session's own log of the selected plane (every >= 10 s, 65 min, with altitude and speed; p.h only keeps 6 min of lon/lat/track), older p.h fixes in front of it
  let H=S.mdlH;if(!H||H.hex!==p.hex)H=S.mdlH={hex:p.hex,a:[]};const la=H.a[H.a.length-1];if(!la||p.t-la.t>=10e3)H.a.push({t:p.t,lat:p.lat,lon:p.lon,alt:p.alt,gs:p.gs,trk:p.trk,rate:p.rate});while(H.a.length&&p.t-H.a[0].t>65*MIN)H.a.shift();
  const t0=H.a[0].t,fx=(p.h||[]).filter(x=>x[3]<t0).map(x=>({t:x[3],lat:x[1],lon:x[0],trk:x[2]})).concat(H.a.filter(f=>f.t<p.t),[{t:p.t,lat:p.lat,lon:p.lon,alt:p.alt,gs:p.gs,trk:p.trk,rate:p.rate}]),hex=p.hex;
  const ft=p.t,dc=S.route&&S.route.d?S.route.d.code:null,info={cs:p.cs,type:p.type,hasOrigin:mdlDeps.has(hex),origin:typeof mdlDeps.get(hex)==='string'?mdlDeps.get(hex):null,dest:dc,
    cond:window.COND&&window.COND.peek&&dc?COND.peek(S.route.d.icao||(KNOWN.get(dc)||{}).icao):null};// cond: the destination's /api/conditions reply when the conditions card already fetched it (else cond_known = 0)
  loadMdl().then(()=>{if(S.mdl)return MODEL.fix(fx,info,res=>{if(!S.mdl||S.sel!==hex)return;S.mdlRes={hex,ft,...res};if(S.view==='flight')renderMdl()})}).catch(()=>{})}
function mdlSet(on){if(S.mdl===on)return;S.mdl=on;store.set('model',on);S.mdlRes=null;S.mdlAt=null;S.mdlB=null;S.mdlUse=0;if(!on)window.MODEL?.stop();else{const p=S.sel&&S.planes.get(S.sel);if(p)mdlFix(p)}if(S.sel&&S.view==='flight')renderMdl()}
// the card: the model's three likeliest airports beside the app's own rule-based answer
function renderMdl(){const el=$('fMdl');if(!el)return;const m=S.mdlRes,p=S.planes.get(S.sel);
  if(!S.mdl||!m||m.hex!==S.sel||!p||!['ok','skip','bad','error'].includes(m.state)){el.hidden=true;el.innerHTML='';return}
  const r=S.route,rule=r?`<b>${esc(r.d.code)}</b> (the listed route)`:S.guess?`<b>${esc(S.guess.code)}</b> (from its descent and heading)`:'none yet';
  const body=m.state==='ok'?`<div class="mdl">${m.top.map(t=>{const a=KNOWN.get(t.code),pc=Math.round(t.p*100);return `<div class="mr"><b class="mc">${esc(t.code)}</b><span class="mn">${esc(a?a.city:'')}</span><span class="tb"><i style="width:${Math.max(2,pc)}%"></i></span><b class="num mp">${pc<1&&t.p>0?'<1':pc}%</b></div>`}).join('')}</div>`
    :`<p>${m.state==='skip'?(m.why==='airline'?'It only knows airline flights.':'It waits until the plane is in the air with a heading.'):m.state==='bad'?'The model files don’t match what the app expects. The browser console says why.':'The model couldn’t run here.'}</p>`;
  el.hidden=false;el.innerHTML=`<div class="card"><div class="hd"><h3>Model (beta)</h3><span>Where it lands</span></div><p class="mrule">Experimental: your own model. The app’s estimate above is unchanged.</p>${body}${mdlEtaHTML(m,p)}<p class="mrule">Rule-based guess: ${rule}</p></div>`}
// the landing-time model's minutes beside the app's own estimate (same airport when the route is listed)
function mdlEtaHTML(m,p){const e=m.state==='ok'&&m.eta;if(!e)return '';const r=S.route,app=r&&r.d.code===e.dest?Math.round(minsLeft(p,r,Date.now())):null;
  return `<p class="mrule meta">Lands in about <b class="num">${e.beyond?'2 h+':Math.round(e.min)+' min'+(e.lo!=null&&(Math.round(e.lo)<Math.round(e.min)||Math.round(e.hi)>Math.round(e.min))?` (${Math.round(e.lo)}–${Math.round(e.hi)})`:'')}</b> at ${esc(e.dest)} (${e.from==='route'?'listed route':'model’s top guess'})${app!=null?` · app’s estimate ${app} min`:''}</p>`}
async function sharePass(x){if(!x)return;if(!window.PASS){loadPass();toast('Sharing is still loading. Try again in a second.');return}
  try{const res=await PASS.share({from:x.from,fromCity:x.fromCity,to:x.to,toCity:x.toCity,flight:x.flight,airline:x.airline,start:x.start,end:x.end,minutes:x.minutes,distanceNm:x.distanceNm,status:x.status,plan:x.intent||''});
    if(res==='downloaded')toast('Boarding pass saved to Downloads')}catch(e){toast('Couldn’t make the boarding pass.')}}

// ---------- messages from the flight deck ----------
// One of the owner's quotes every 10 minutes. The order is a shuffle seeded by the
// session start, so a reload shows the same message; "Next" moves ahead by one.
// quotes.js is only needed during a session, so it loads when the session screen first draws (it is precached for offline use)
let QS=window.QUOTES||[],quotesReq=null;const DECK_EVERY=10*MIN;
function loadQuotes(){if(QS.length||quotesReq)return;quotesReq=1;const s=document.createElement('script');s.src='quotes.js';s.onload=()=>{QS=window.QUOTES||[];deckOrd=null;if(S.focus)renderFocus()};s.onerror=()=>{quotesReq=null};document.head.appendChild(s)}
S.deck=store.get('deck',true);
let deckOrd=null,deckSeed=0,deckShown=-1;
function deckOrder(seed){if(deckSeed===seed&&deckOrd)return deckOrd;const a=QS.map((_,i)=>i);let x=(seed%2147483647)||1;
  for(let i=a.length-1;i>0;i--){x=x*16807%2147483647;const j=x%(i+1);[a[i],a[j]]=[a[j],a[i]]}deckSeed=seed;return deckOrd=a}
function deckN(f,now){return Math.max(0,Math.floor((now-f.start)/DECK_EVERY))+(f.qOff||0)}
function deckQuote(f,now){if(!QS.length||!f)return null;const o=deckOrder(f.start);const q=QS[o[deckN(f,now)%o.length]];return [q[0].charAt(0).toUpperCase()+q[0].slice(1),q[1]]}
function renderDeck(f,now,done){
  if(!QS.length)loadQuotes();const box=$('xDeck');box.hidden=done||!QS.length;if(box.hidden)return;
  $('xDeckBody').hidden=!S.deck;$('xDeckMuted').hidden=S.deck;if(!S.deck){deckShown=-1;return}
  const n=deckN(f,now);if(n===deckShown)return;
  const q=deckQuote(f,now),slot=f.start+Math.floor((now-f.start)/DECK_EVERY)*DECK_EVERY;
  $('xDeckQ').textContent=q[0];$('xDeckQ').classList.toggle('long',q[0].length>180);$('xDeckBy').textContent=q[1]?'— '+q[1]:'';
  $('xDeckAt').textContent=clock(Math.max(slot,f.qAt||0));
  if(deckShown>=0){box.classList.remove('new');void box.offsetWidth;box.classList.add('new');
    if(!f.qAt||now-f.qAt>2000){chime([659,880]);
      if(S.chime&&document.hidden&&'Notification' in window&&Notification.permission==='granted')showNote('Message from the flight deck',{body:q[0]+(q[1]?' — '+q[1]:''),icon:'/icons/icon-192.png',tag:'flight-deck'})}}
  deckShown=n}
$('xDeckNext').addEventListener('click',()=>{const f=S.focus;if(!f)return;f.qOff=(f.qOff||0)+1;f.qAt=Date.now();store.set('focus',f);renderFocus()});
$('xDeckOff').addEventListener('click',()=>{S.deck=false;store.set('deck',false);renderFocus()});
$('xDeckOn').addEventListener('click',()=>{S.deck=true;store.set('deck',true);deckShown=-1;renderFocus()});

// ---------- pop-out timer ----------
const PIP_HTML=`<div class="pip"><div class="pr"><b id="pr"></b><span class="live ok" id="pp"><i></i><span>Live</span></span></div><div class="flaps sm" id="pt"></div><div class="pd" id="pd"></div><div id="pm"></div><div class="ps num" id="ps"></div><div class="pq" id="pq"></div></div>`;
const PIP_CSS=`body{margin:0;background:var(--s1);color:var(--ink);font:14px/1.4 var(--font);display:grid;place-items:center;height:100vh;overflow:hidden}.pip{width:100%;padding:12px 16px}.pr{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px}.pip .flaps{margin:12px 0 4px}.pip .fp{width:min(14.5%,46px);font-size:min(12.5vw,44px)}.pd{text-align:center;font-size:24px;font-weight:800;color:var(--green);margin:14px 0 6px;letter-spacing:-.02em}.pd:empty{display:none}.pip .mid{margin:8px 0 2px}.ps{color:var(--ink2);font-size:12.5px;text-align:center}.pq{margin-top:8px;font-size:12.5px;line-height:1.35;text-align:center;color:var(--ink);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.pq:empty{display:none}`;
async function popOut(){
  if(S.pip&&!S.pip.closed){S.pip.focus();return}
  let w=null;
  try{if(window.documentPictureInPicture)w=await documentPictureInPicture.requestWindow({width:340,height:260})}catch(e){}
  if(!w){w=window.open('','ftpip','popup,width=360,height=290');if(!w){toast('Your browser blocked the pop-out window.');return}}
  const d=w.document;d.title='Flight Timer';d.documentElement.dataset.theme=document.documentElement.dataset.theme;
  d.head.innerHTML=`<meta name="viewport" content="width=device-width"><style>${$('appcss').textContent}${PIP_CSS}</style>`;
  d.body.innerHTML=PIP_HTML;S.pip=w;w.addEventListener('pagehide',()=>{if(S.pip===w)S.pip=null});renderFocus();
}
function closePip(){try{S.pip&&S.pip.close()}catch(e){}S.pip=null}
function pipUpdate(h,m,s,r,p,now,done){
  const w=S.pip;if(!w||w.closed)return;const d=w.document,el=d.getElementById('pt');if(!el)return;
  d.getElementById('pr').textContent=`${S.focus.fn||S.focus.cs} · ${r.o.code} → ${r.d.code}`;
  const ls=p?liveState(p,now):['warn','Reconnecting'],pp=d.getElementById('pp');pp.className='live '+ls[0];pp.lastChild.textContent=ls[1];
  el.hidden=done;if(!done){flaps(el,`${+h?h+':':''}${pad(m)}:${pad(s)}`);el.classList.toggle('mmss',!+h)}d.getElementById('pd').textContent=done?`Landed in ${r.d.city}`:'';
  d.getElementById('pm').innerHTML=p?midHTML(r,now):'';
  const q=!done&&S.deck&&deckQuote(S.focus,now);d.getElementById('pq').textContent=q?`“${q[0]}”${q[1]?' — '+q[1]:''}`:'';
  d.getElementById('ps').textContent=done?`Session complete: ${dur(S.landedAt-S.focus.start)}`:p?`${p.alt===-1?'On ground':fA(p.alt||0)} · ${fS(p.gs||0)}`:'';
}

// ---------- sound, alerts, wake lock ----------
let actx=null;function ensureAudio(){try{actx=actx||new (window.AudioContext||window.webkitAudioContext)();if(actx.state==='suspended')actx.resume()}catch(e){}}
addEventListener('pointerdown',()=>{if(S.focus)ensureAudio()},{capture:true});
function chime(fr=[523,659,784]){if(!S.chime||!actx)return;try{let t=actx.currentTime;for(const f of fr){const o=actx.createOscillator(),g=actx.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.18,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+1.1);o.connect(g).connect(actx.destination);o.start(t);o.stop(t+1.2);t+=.28}}catch(e){}}
function notify(head,body,tones){chime(tones);if(S.chime)try{navigator.vibrate?.([70,50,70])}catch(e){}toast(`${head}. ${body}`);
  if(S.chime&&document.hidden&&'Notification' in window&&Notification.permission==='granted')showNote(head,{body,icon:'/icons/icon-192.png',tag:'flight-timer'})}
// Android Chrome refuses new Notification(); a service worker registration can always show one
function showNote(t,o){const fb=()=>{try{new Notification(t,o)}catch(e){}};if(navigator.serviceWorker&&navigator.serviceWorker.controller)navigator.serviceWorker.ready.then(r=>r.showNotification(t,o)).catch(fb);else fb()}
const noise={src:null,g:null};
function noiseSet(on){
  S.noise=on;$('xNoise').setAttribute('aria-pressed',String(on));$('noiseCard').hidden=!on;
  if(!on){if(noise.g&&actx)noise.g.gain.setTargetAtTime(0,actx.currentTime,.3);if(noise.el)setTimeout(()=>{if(!S.noise)noise.el.pause()},900);mediaState();return}
  ensureAudio();if(!actx)return;
  if(!noise.src){const sr=actx.sampleRate,len=sr*10,N=sr,buf=actx.createBuffer(2,len,sr);
    for(let ch=0;ch<2;ch++){const d=buf.getChannelData(ch);let last=0;for(let i=0;i<len;i++){last=(last+.02*(Math.random()*2-1))/1.02;d[i]=last*3.2}
      for(let i=0;i<N;i++){const k=i/N;d[i]=d[i]*k+d[len-N+i]*(1-k)}}
    const src=actx.createBufferSource();src.buffer=buf;src.loop=true;src.loopEnd=(len-N)/sr;
    const lp=actx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=520;const hp=actx.createBiquadFilter();hp.type='highpass';hp.frequency.value=40;
    const g=actx.createGain();g.gain.value=0;src.connect(hp).connect(lp).connect(g);src.start();noise.src=src;noise.g=g;
    // through an <audio> element where possible: the lock screen and Control Center then show the flight (Media Session),
    // and iPhones keep the sound going in the background. Straight to the speakers if that fails.
    if('mediaSession' in navigator&&actx.createMediaStreamDestination)try{const d=actx.createMediaStreamDestination();g.connect(d);const el=new Audio();el.srcObject=d.stream;noise.el=el}catch(e){noise.el=null}
    if(!noise.el)g.connect(actx.destination)}
  if(noise.el)noise.el.play().catch(()=>{try{noise.g.connect(actx.destination)}catch(e){}noise.el=null});
  noise.g.gain.setTargetAtTime(S.noiseVol/100*.9,actx.currentTime,.4);mediaState();
}
// lock screen / Control Center: the countdown as the 'now playing' item, with a progress bar for the flight
let mediaKey='';
function mediaState(){const ms=navigator.mediaSession;if(!ms)return;const f=S.focus;
  if(!f||!S.noise){if(mediaKey){mediaKey='';try{ms.metadata=null;ms.playbackState='none'}catch(e){}}return}
  const r=f.route,now=Date.now(),end=S.landedAt||S.eta||f.eta,left=Math.max(0,end-now),fn=f.fn||fmtFn(r.iata)||f.cs;
  const title=S.landedAt?`Landed in ${r.d.city}`:`${left<MIN?'Under a minute':durS(left)} to ${r.d.city}`,key=title+fn;
  try{ms.playbackState='playing';if(key!==mediaKey){mediaKey=key;ms.metadata=new MediaMetadata({title,artist:`${fn} · ${r.o.code} → ${r.d.code}`,album:f.task||'Flight Timer',
      artwork:[{src:'/icons/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icons/icon-512.png',sizes:'512x512',type:'image/png'}]})}
    const dur=Math.max(1,(end-f.start)/1000);ms.setPositionState?.({duration:dur,position:Math.min(dur,Math.max(0,(now-f.start)/1000)),playbackRate:1})}catch(e){}}
if('mediaSession' in navigator)try{navigator.mediaSession.setActionHandler('play',()=>noiseSet(true));navigator.mediaSession.setActionHandler('pause',()=>noiseSet(false))}catch(e){}
async function getWake(){try{S.wake=await navigator.wakeLock.request('screen');$('xWake').setAttribute('aria-pressed','true');S.wake.addEventListener('release',()=>{S.wake=null;if(!document.hidden)$('xWake').setAttribute('aria-pressed','false')})}catch(e){toast('This browser can’t keep the screen on.')}}
function releaseWake(){try{S.wake&&S.wake.release()}catch(e){}S.wake=null;$('xWake').setAttribute('aria-pressed','false')}

// ---------- Spotify ----------
// Without an account link the embed player plays focus playlists. With one (Authorization Code + PKCE, no secret),
// the card controls whatever Spotify is playing on the user's phone, computer or speaker.
const SP=[['Deep Focus','playlist/37i9dQZF1DWZeKCadgRdKQ'],['Lo-fi Beats','playlist/37i9dQZF1DWWQRwui0ExPn'],['Peaceful Piano','playlist/37i9dQZF1DX4sWSpwq3LiO'],['Intense Studying','playlist/37i9dQZF1DX8NTLI2TtZa6'],['Jazz in the Background','playlist/37i9dQZF1DWV7EzJMK2FUI']];
const SPS='user-read-playback-state user-modify-playback-state user-read-currently-playing';
const spA={cid:store.get('spCid',''),tok:store.get('spTok',null),st:null,at:0,cfg:''};
const b64u=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const spRedirect=()=>location.origin+'/';
const spCid=()=>spA.cid||spA.cfg;
function spPath(s){s=String(s||'').trim();const m=/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|track|episode|show|artist)\/([A-Za-z0-9]{10,40})/.exec(s)||/^spotify:(playlist|album|track|episode|show|artist):([A-Za-z0-9]{10,40})$/.exec(s);return m?`${m[1]}/${m[2]}`:null}
// The Spotify player is a heavy third-party page: it is built when its card scrolls near the view (or at once once it exists),
// not while the app starts.
let spPend=null,spIO=null;
function spEmbed(path){if(!path)return;store.set('sp',path);spPend=path;
  if($('spBox').firstElementChild||!('IntersectionObserver' in window))spEmbedNow();
  else if(!spIO){spIO=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting))spEmbedNow()},{root:$('pb'),rootMargin:'200px'});spIO.observe($('spBox'))}
  for(const b of $('sp').children)b.setAttribute('aria-pressed',String(b.dataset.p===path))}
function spEmbedNow(){const path=spPend;if(!path)return;spPend=null;if(spIO){spIO.disconnect();spIO=null}
  $('spBox').innerHTML=`<iframe title="Spotify player" src="https://open.spotify.com/embed/${esc(path)}?utm_source=generator&theme=0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`}
async function spLogin(){
  if(!spCid()){$('spSetup').hidden=false;$('spRedir').textContent=spRedirect();$('spCid').focus();return}
  const v=b64u(crypto.getRandomValues(new Uint8Array(48))),st=b64u(crypto.getRandomValues(new Uint8Array(12)));
  const ch=b64u(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
  sessionStorage.setItem('spPkce',JSON.stringify({v,st}));
  location.href='https://accounts.spotify.com/authorize?'+new URLSearchParams({client_id:spCid(),response_type:'code',redirect_uri:spRedirect(),code_challenge_method:'S256',code_challenge:ch,scope:SPS,state:st});
}
async function spTokenReq(body){const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:spCid(),...body})});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error_description||j.error||String(r.status));
  spA.tok={a:j.access_token,r:j.refresh_token||(spA.tok&&spA.tok.r),e:Date.now()+(j.expires_in-60)*1000};store.set('spTok',spA.tok);return spA.tok.a}
async function spCallback(){const u=new URL(location.href),code=u.searchParams.get('code'),st=u.searchParams.get('state'),err=u.searchParams.get('error');if(!code&&!err)return;
  let pk=null;try{pk=JSON.parse(sessionStorage.getItem('spPkce'))}catch(e){}sessionStorage.removeItem('spPkce');
  history.replaceState(null,'',location.pathname);
  if(err||!pk||pk.st!==st){toast('Spotify sign-in was cancelled.');return}
  try{await spTokenReq({grant_type:'authorization_code',code,redirect_uri:spRedirect(),code_verifier:pk.v});toast('Spotify connected')}catch(e){toast('Spotify sign-in failed: '+e.message)}}
async function spToken(){const t=spA.tok;if(!t)return null;if(Date.now()<t.e)return t.a;if(!t.r)return null;
  try{return await spTokenReq({grant_type:'refresh_token',refresh_token:t.r})}catch(e){spA.tok=null;store.set('spTok',null);spRender();return null}}
async function spApi(path,method='GET',body){const t=await spToken();if(!t)throw new Error('Connect Spotify first.');
  const r=await fetch('https://api.spotify.com/v1'+path,{method,headers:{Authorization:'Bearer '+t,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  if(r.status===401){spA.tok=null;store.set('spTok',null);spRender();throw new Error('Spotify sign-in expired. Connect again.')}
  if(r.status===204||r.status===202)return null;const j=await r.json().catch(()=>null);
  if(!r.ok){const e=j&&j.error||{},m=e.reason||e.message||String(r.status);
    throw new Error(m==='PREMIUM_REQUIRED'?'Controlling Spotify needs Premium.':m==='NO_ACTIVE_DEVICE'||/no active device/i.test(m)?'NO_DEVICE':m)}
  return j}
async function spPoll(){if(!spA.tok||!['focus','home'].includes(S.view)||document.hidden)return;try{spA.st=await spApi('/me/player');spA.at=Date.now()}catch(e){spA.st=null}spRender()}
fgEvery(spPoll,5000);
const mmss=ms=>{const s=Math.max(0,Math.floor(ms/1000));return `${Math.floor(s/60)}:${pad(s%60)}`};
const PLAY_I='<path d="M7 4v16l13-8z"/>',PAUSE_I='<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>';
let volT=0,volBusy=0;
function spRender(){const on=!!spA.tok,s=spA.st,it=s&&s.item;
  $('spConn').textContent=on?'Disconnect':'Connect Spotify';$('spNow').hidden=!on;$('spBox').hidden=on;$('spHint').hidden=on;
  if(on)$('spSetup').hidden=true;
  if(!on)return;
  $('spTrack').textContent=it?it.name:'Nothing playing';
  $('spArtist').textContent=it?((it.artists||[]).map(a=>a.name).join(', ')||(it.show&&it.show.name)||''):'Start Spotify on any device, or pick a playlist below.';
  const imgs=it&&((it.album&&it.album.images)||it.images)||[],src=imgs.length?imgs[Math.min(1,imgs.length-1)].url:'';
  if(src){if($('spArt').getAttribute('src')!==src)$('spArt').src=src}else $('spArt').removeAttribute('src');
  $('spIco').innerHTML=s&&s.is_playing?PAUSE_I:PLAY_I;$('spToggle').setAttribute('aria-label',s&&s.is_playing?'Pause':'Play');
  $('spDev').textContent=s&&s.device?s.device.name:'No active device';
  if(s&&s.device&&s.device.volume_percent!=null&&!volBusy&&document.activeElement!==$('spVol'))$('spVol').value=s.device.volume_percent;
  $('spVol').disabled=!(s&&s.device&&s.device.supports_volume!==false);
  spTick();
}
function spTick(){const s=spA.st,it=s&&s.item;if(!spA.tok||!it){$('spProg').style.width='0';$('spCur').textContent='0:00';$('spLen').textContent='0:00';return}
  const cur=Math.min(it.duration_ms,(s.progress_ms||0)+(s.is_playing?Date.now()-spA.at:0));
  $('spProg').style.width=(cur/it.duration_ms*100).toFixed(2)+'%';$('spCur').textContent=mmss(cur);$('spLen').textContent=mmss(it.duration_ms)}
async function spCmd(path,method,body){
  try{await spApi(path,method,body)}
  catch(e){if(e.message!=='NO_DEVICE'){toast(e.message);return}
    // nothing is active: wake the first available device and try again there
    const d=await spApi('/me/player/devices').catch(()=>null),dev=d&&d.devices&&d.devices[0];
    if(!dev){toast('Open Spotify on your phone or computer first, then try again.');return}
    try{await spApi(path+(path.includes('?')?'&':'?')+'device_id='+dev.id,method,body||(path==='/me/player/play'?{}:undefined))}catch(e2){toast(e2.message==='NO_DEVICE'?'Open Spotify on your phone or computer first.':e2.message);return}}
  setTimeout(spPoll,400);setTimeout(spPoll,1500)}
function spPlayPath(path){if(!path)return;store.set('sp',path);
  for(const b of $('sp').children)b.setAttribute('aria-pressed',String(b.dataset.p===path));
  if(!spA.tok){spEmbed(path);return}
  const [kind,id]=path.split('/'),body=kind==='track'||kind==='episode'?{uris:[`spotify:${kind}:${id}`]}:{context_uri:`spotify:${kind}:${id}`};
  spCmd('/me/player/play','PUT',body)}
$('sp').innerHTML=SP.map(([n,p])=>`<button class="chip" data-p="${p}" aria-pressed="false">${esc(n)}</button>`).join('');
$('sp').addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(b)spPlayPath(b.dataset.p)});
$('spForm').addEventListener('submit',e=>{e.preventDefault();const p=spPath($('spUrl').value);if(!p){toast('That doesn’t look like a Spotify link.');return}$('spUrl').value='';spPlayPath(p)});
$('spConn').addEventListener('click',()=>{if(spA.tok){spA.tok=null;spA.st=null;store.set('spTok',null);spRender();spEmbed(store.get('sp',SP[0][1]));toast('Spotify disconnected')}else spLogin()});
$('spCidForm').addEventListener('submit',e=>{e.preventDefault();const v=$('spCid').value.trim();if(!/^[0-9a-f]{32}$/i.test(v)){toast('A Spotify Client ID is 32 letters and numbers.');return}spA.cid=v;store.set('spCid',v);spLogin()});
$('spToggle').addEventListener('click',()=>{const s=spA.st;if(s&&s.is_playing){s.is_playing=false;spRender();spCmd('/me/player/pause','PUT')}else{if(s){s.is_playing=true;spA.at=Date.now();spRender()}spCmd('/me/player/play','PUT')}});
$('spNext').addEventListener('click',()=>spCmd('/me/player/next','POST'));
$('spPrev').addEventListener('click',()=>spCmd('/me/player/previous','POST'));
$('spVol').addEventListener('input',e=>{volBusy=1;clearTimeout(volT);volT=setTimeout(async()=>{try{await spApi('/me/player/volume?volume_percent='+e.target.value,'PUT')}catch(err){toast(err.message==='NO_DEVICE'?'Nothing is playing.':err.message)}volBusy=0},250)});

// ---------- find my flight ----------
async function surprise(){
  const btn=$('surprise');if(btn.disabled)return;if(S.focus){toast('End your focus session first.');return}
  btn.disabled=true;const lab=btn.innerHTML;btn.innerHTML='<span class="spin"></span><span>Searching departures…</span>';const tok=++S.token;
  try{
    const now=Date.now(),target=S.dur;
    let pool=inView().filter(p=>isAirliner(p)&&p.alt>8000&&p.gs>220);
    if(pool.length<20)pool=[...S.planes.values()].filter(p=>p.hex!=='sim'&&passes(p)&&isAirliner(p)&&p.alt>8000&&p.gs>220);
    for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]}
    if(!pool.length){toast('Live traffic is still loading. Try again in a few seconds.');return}
    pool.sort((a,b)=>(liveRoute(b)?1:0)-(liveRoute(a)?1:0));
    const found=[];let i=0;
    const worker=async()=>{while(i<pool.length&&i<50&&found.length<(target?8:1)&&S.token===tok){const p=pool[i++];const r=await routeFor(p.cs).catch(()=>null);
      const ob=await obsFor(p.cs).catch(()=>[]),rr=matchRoute([r,...(lolCache.get(p.cs)?.rs||[]),...ob],p,null).r;if(!rr)continue;const left=gcd(pos(p,now),rr.d.ll),mins=etaMin(p,left);
      if(mins<12)continue;found.push({p,mins,score:target?Math.abs(Math.log(mins/target))-(target>=240&&mins>=210?9:0):Math.random()})}};
    await Promise.all([worker(),worker(),worker(),worker()]);
    if(S.token!==tok||S.focus)return;
    if(!found.length){toast('No route matched yet. Try again, or zoom out to a busier area.');return}
    found.sort((a,b)=>a.score-b.score);const pick=found[0];
    if(target&&Math.abs(pick.mins-target)>target*.35&&!(target>=240&&pick.mins>=210))toast(`Closest match lands in ${dur(pick.mins*MIN)}.`);
    await select(pick.p.hex,false);if(S.sel===pick.p.hex&&S.route&&!S.focus)fitRoute();
  }finally{btn.disabled=false;btn.innerHTML=lab}
}

// ---------- filters ----------
function renderFilters(){
  const cnt=new Map(),als=new Map();for(const p of inViewAll()){const f=famOf(p.type);if(f)cnt.set(f,(cnt.get(f)||0)+1);const a=alOf(p);if(a&&AIRLINES[a])als.set(a,(als.get(a)||0)+1)}
  $('fFam').innerHTML=FAMS.map(f=>`<button class="chip" data-ff="${f[0]}" aria-pressed="${S.f.fam.has(f[0])}">${f[1]}<small>${cnt.get(f[0])||0}</small></button>`).join('');
  $('fPh').innerHTML=PHS.map(([k,l])=>`<button class="chip" data-fp="${k}" aria-pressed="${S.f.ph.has(k)}">${l}</button>`).join('');
  const top=[...als.entries()].sort((a,b)=>b[1]-a[1]).slice(0,14).map(x=>x[0]);for(const a of S.f.al)if(!top.includes(a))top.push(a);
  $('fAl').innerHTML=top.map(a=>`<button class="chip" data-fa="${a}" aria-pressed="${S.f.al.has(a)}">${esc(AIRLINES[a])}<small>${als.get(a)||0}</small></button>`).join('')||'<span class="note" style="margin:0">Zoom in on a busy area to filter by airline.</span>';
  $('fHaul').innerHTML=[['all','Any'],['s','Short'],['m','Medium'],['l','Long']].map(([k,l])=>`<button class="chip" data-fh="${k}" aria-pressed="${S.f.haul===k}">${l}</button>`).join('');
  $('airliners').checked=S.f.airliners;
}
function filtersChanged(){store.set('fFam',[...S.f.fam]);store.set('airliners2',S.f.airliners);render(true);if(S.view==='home')renderList();if($('filters').open)renderFilters();
  const n=nFilters();$('filt').innerHTML=`<svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg>${n?'<i class="dot"></i>':''}`}
function openFilters(){renderFilters();$('filters').showModal()}
$('filters').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const tog=(set,k)=>set.has(k)?set.delete(k):set.add(k);
  if(b.dataset.ff)tog(S.f.fam,b.dataset.ff);else if(b.dataset.fp)tog(S.f.ph,b.dataset.fp);else if(b.dataset.fa)tog(S.f.al,b.dataset.fa);else if(b.dataset.fh)S.f.haul=b.dataset.fh;else return;
  filtersChanged()});
$('airliners').addEventListener('change',e=>{S.f.airliners=e.target.checked;filtersChanged()});
$('filtReset').addEventListener('click',()=>{S.f.fam.clear();S.f.ph.clear();S.f.al.clear();S.f.haul='all';S.f.airliners=false;filtersChanged()});
$('filtDone').addEventListener('click',()=>$('filters').close());$('filtX').addEventListener('click',()=>$('filters').close());
$('fams').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.filt){openFilters();return}
  if(b.dataset.fam==='')S.f.fam.clear();else if(b.dataset.fam){S.f.fam.has(b.dataset.fam)?S.f.fam.delete(b.dataset.fam):S.f.fam.add(b.dataset.fam)}filtersChanged()});

// ---------- mobile sheet with detents ----------
function sheetH(st){const H=innerHeight;return st==='peek'?Math.round(Math.min(132,H*.2)):st==='full'?Math.round(H*.93):Math.round(H*.52)}
function snap(st){S.sheet=st;$('panel').style.height=mobile()?sheetH(st)+'px':''}
// keyboard and switch users: Enter or Space on the handle steps through the sizes, as a tap does (a pointer press is handled below)
$('grab').addEventListener('click',e=>{if(e.detail===0&&mobile())snap(S.sheet==='peek'?'half':S.sheet==='half'?'full':'peek')});
{let y0=0,h0=0,dragging=false,moved=false,yl=0,tl=0,v=0;const P=$('panel');
  const down=e=>{if(!mobile()||e.target.closest('button:not(#grab),input,a,.live'))return;dragging=true;moved=false;y0=yl=e.clientY;tl=performance.now();v=0;h0=P.getBoundingClientRect().height;P.classList.add('drag');e.target.setPointerCapture&&e.target.setPointerCapture(e.pointerId)};
  const move=e=>{if(!dragging)return;const dy=e.clientY-y0,t=performance.now();if(Math.abs(dy)>4)moved=true;v=(e.clientY-yl)/Math.max(1,t-tl);yl=e.clientY;tl=t;
    let h=h0-dy;const max=innerHeight*.95;if(h>max)h=max+(h-max)*.25;P.style.height=Math.max(90,h)+'px'};
  const up=()=>{if(!dragging)return;dragging=false;P.classList.remove('drag');const h=P.getBoundingClientRect().height,opts=['peek','half','full'];
    if(!moved){snap(S.sheet==='peek'?'half':S.sheet==='half'?'full':'peek');return}
    const near=opts.reduce((a,o)=>Math.abs(sheetH(o)-h)<Math.abs(sheetH(a)-h)?o:a,'half');let best=near;
    // a flick moves one detent in the flick's direction
    if(Math.abs(v)>.5){const i=opts.indexOf(near);best=v<0?opts[Math.min(2,sheetH(near)<=h?i+1:i)]:opts[Math.max(0,sheetH(near)>=h?i-1:i)]}
    snap(best)};
  for(const el of [$('grab'),$('ph')]){el.addEventListener('pointerdown',down);el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up)}
  addEventListener('resize',()=>snap(S.sheet));
}

// ---------- events ----------
function hitPlane(pt){const f=map.queryRenderedFeatures([[pt.x-12,pt.y-12],[pt.x+12,pt.y+12]],{layers:['planes']});return f[0]||null}
map.on('click',e=>{const f=hitPlane(e.point);if(f){select(f.properties.hex,false);if(mobile()&&S.sheet==='peek')snap('half')}else if(!S.focus&&S.sel&&!map.queryRenderedFeatures([[e.point.x-14,e.point.y-14],[e.point.x+14,e.point.y+14]],{layers:['sel']}).length)deselect()});
map.on('mousemove',e=>{const f=hitPlane(e.point),tip=$('tip');map.getCanvas().style.cursor=f?'pointer':'';
  if(!f){tip.style.display='none';return}const p=S.planes.get(f.properties.hex);if(!p)return;const r=liveRoute(p);
  tip.innerHTML=`<b>${esc(fnOf(r,p))}</b>${r?` · ${esc(r.o.code)} → ${esc(r.d.code)}`:alName(p)?' · '+esc(alName(p)):''}<small>${esc([p.type,p.alt===-1?'Ground':fA(p.alt||0),p.gs?fS(p.gs):''].filter(Boolean).join(' · '))}</small>`;tip.style.display='block';
  const x=e.originalEvent.clientX,y=e.originalEvent.clientY;tip.style.left=Math.min(x+14,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(y+14)+'px'});
map.on('mouseout',()=>{$('tip').style.display='none'});
map.on('dragstart',()=>{if(S.follow){S.follow=false;if(S.view==='flight')renderFlight()}});
map.on('moveend',e=>{if(e.originalEvent||!S.follow)render(true);const c=map.getCenter();store.set('view',{c:[c.lng,c.lat],z:map.getZoom()});if(S.view==='home'&&!listHover)renderList()});
$('nav').addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(b)show(b.dataset.v)});
for(const id of ['list','soon','res','listG'])$(id).addEventListener('pointerenter',()=>listHover=true),$(id).addEventListener('pointerleave',()=>listHover=false);
document.addEventListener('click',e=>{const b=e.target.closest('[data-hex]');if(b&&!e.target.closest('dialog')){if(b.closest('#res')){$('q').value='';search()}
  if(b.dataset.saved&&!S.planes.has(b.dataset.hex)){toast('That flight isn’t broadcasting right now.');return}select(b.dataset.hex,true)}});
$('list').addEventListener('click',e=>{const k=e.target.closest('[data-sk]');if(k)openSched(k.dataset.sk)});
$('soon').addEventListener('click',e=>{const b=e.target.closest('[data-sk]');if(b)openSched(b.dataset.sk)});
$('res').addEventListener('click',e=>{const b=e.target.closest('[data-find]');if(b)findAnywhere(b.dataset.find)});
$('q').addEventListener('input',search);
$('res').addEventListener('click',e=>{const b=e.target.closest('[data-rq]');if(!b)return;$('q').value=b.dataset.rq;search();$('q').focus()});
fgEvery(()=>{if(S.rq&&$('q').value.trim()&&!$('resG').hidden&&!kbIn('#res'))search()},()=>quiet()?10e3:2e3);
$('q').addEventListener('keydown',e=>{if(e.key==='Enter'){const q=$('q').value.trim().toUpperCase().replace(/\s+/g,'');if(!q)return;if(S.hits&&S.hits.length){const h=S.hits[0];$('q').value='';search();$('q').blur();select(h,true)}else if(/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(q))findAnywhere(q)}if(e.key==='Escape'){$('q').value='';search();$('q').blur()}});
$('dur').addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(!b)return;S.dur=+b.dataset.m;for(const c of $('dur').children)c.setAttribute('aria-pressed',String(c===b))});
$('surprise').addEventListener('click',surprise);
$('fImg').addEventListener('load',()=>$('fImg').classList.add('on'));$('xImg').addEventListener('load',()=>$('xImg').classList.add('on'));$('xImg').addEventListener('error',()=>{badImg.add($('xImg').dataset.src);$('xPhoto').hidden=true});$('fImg').addEventListener('error',()=>{badImg.add($('fImg').dataset.src);renderFlight()});
$('fClose').addEventListener('click',deselect);$('fStar').addEventListener('click',toggleSave);$('fShare').addEventListener('click',shareFlight);
$('fFit').addEventListener('click',fitRoute);$('xFit').addEventListener('click',fitRoute);
$('fSim').addEventListener('click',()=>{const r=S.route;if(!r)return;const D=gcd(r.o.ll,r.d.ll),cls=D<700?'UX':D>2500?'WB':'NB',desc=S.ac?acName({}):'';
  if(S.sim){S.sim=null;S.planes.delete('sim')}startSim(simModel(r.o.ll,r.d.ll,Date.now(),D/460*HR+35*MIN,cls),{...r},'sim',desc)});
$('xFull').addEventListener('click',()=>{try{document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>toast('Full screen isn’t available here.'))}catch(e){toast('Full screen isn’t available here.')}});
$('tabs').addEventListener('click',e=>{const b=e.target.closest('[data-t]');if(!b)return;S.tab=b.dataset.t;store.set('tab',S.tab);for(const c of $('tabs').children)c.setAttribute('aria-pressed',String(c===b));renderList()});
$('csv').addEventListener('change',e=>{const file=e.target.files[0];if(!file)return;const rd=new FileReader();
  rd.onload=()=>{try{SC.parseCSV(rd.result);S.custom=rd.result;if(!store.set('csv',rd.result.length<1e6?rd.result:null))toast('Schedule loaded for this visit only (too large to keep).');loadSched();renderList();toast('Schedule loaded')}catch(err){$('skip').innerHTML=`<span class="err">${esc(err.message)}</span>`}};rd.readAsText(file);e.target.value=''});
document.querySelector('label[for=csv]').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('csv').click()}});
function downloadBackup(){const blob=new Blob([JSON.stringify(backupData())],{type:'application/json'}),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=`flight-timer-backup-${new Date().toISOString().slice(0,10)}.json`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5e3);toast('Backup saved to your downloads')}
$('restore').addEventListener('change',e=>{const file=e.target.files[0];e.target.value='';if(!file)return;const rd=new FileReader();
  rd.onload=async()=>{try{const bk=JSON.parse(rd.result),n=mergeBackup(bk),x=await mergeExtras(bk.data);S.log=store.get('log',[]);S.saved=store.get('saved',[]);S.planned=store.get('planned',[]).map(cleanPlanned).filter(Boolean);planTick(true);S.fq=fqNorm(store.get('foqos',''));S.fqOn=store.get('foqosOn',true)!==false;
    const th=S.theme;S.goal=store.get('goal',60);S.units=store.get('units',0);S.theme=store.get('theme',null);S.chime=store.get('chime',false);S.deck=store.get('deck',true);S.noiseVol=store.get('noiseVol',40);S.showLog=store.get('showLog',false);S.arrPaths=store.get('arrPaths',true);S.f.fam=new Set(store.get('fFam',[]));S.mdlEta=store.get('modelEta',false)===true;mdlSet(store.get('model',false)===true);
    unitsLab();if(S.theme!==th)setTheme();setLogLayer();renderLog();afterRestore();const p=extrasText(x);if(n)p.unshift(plu(n,'flight'));toast(p.length?'Restored '+p.join(', '):'Nothing new in that backup')}catch(err){toast(err instanceof SyntaxError?'This file is not a Flight Timer backup.':err.message)}};rd.readAsText(file)});
document.addEventListener('keydown',e=>{const l=e.target.closest&&e.target.closest('label[for=restore]');if(l&&(e.key==='Enter'||e.key===' ')){e.preventDefault();$('restore').click()}});
$('csvReset').addEventListener('click',()=>{S.custom=null;store.set('csv',null);loadSched();renderList()});
const unitsLab=()=>{$('units').textContent=U().lab;$('units').setAttribute('aria-label',`${U().lab}: change units`)};unitsLab();$('units').addEventListener('click',()=>{S.units=(S.units+1)%UNITS.length;store.set('units',S.units);unitsLab();toast(`Units: ${U().dl}, ${U().sl}, ${U().al}`);
  if(S.view==='home')renderList();if(S.view==='logbook')renderLog();if(S.sel&&S.view==='flight')renderFlight();if(S.focus)renderFocus()});
$('fStart').addEventListener('click',()=>startFocus());
document.addEventListener('click',e=>{const t=e.target.closest&&e.target.closest('[data-fq]');if(!t)return;const k=t.dataset.fq;
  if(k==='chip'){toast('Foqos is blocking apps until landing');return}
  if(k==='block'){if(S.focus){S.focus.foqos=1;S.focus.fql=S.fq;store.set('focus',S.focus);setTimeout(()=>renderFocus(),0)}return}
  if(k==='dismiss'){fqDone();return}
  if(k==='unblock'){if(S.focus){S.focus.foqos=0;delete S.focus.fql;store.set('focus',S.focus)}fqDone();setTimeout(()=>{const n=document.createElement('span');n.className='fqok';n.textContent='Apps unblocked';t.replaceWith(n)},0)}});
document.addEventListener('submit',e=>{if(e.target.id!=='fqForm')return;e.preventDefault();const r=fqSave($('fqIn').value);if(r===null){$('fqErr').textContent='That isn’t a Foqos profile link. Use https://foqos.app/profile/ followed by the profile ID.';return}
  $('fqErr').textContent='';$('fqIn').value=r;toast(r?'Foqos link saved':'Foqos link removed')});
document.addEventListener('change',e=>{if(e.target.id==='fqOn'){S.fqOn=e.target.checked;store.set('foqosOn',S.fqOn)}});
$('fTask').addEventListener('keydown',e=>{if(e.key==='Enter'&&!$('fStart').disabled){e.preventDefault();startFocus()}});
function fillTasks(){const m=new Map();try{for(const t of window.PLAN?PLAN.upcoming(6):[])if(!m.has(t.title.toLowerCase()))m.set(t.title.toLowerCase(),t.title.slice(0,60))}catch(e){}for(const x of S.log)if(x.task&&!m.has(x.task.toLowerCase()))m.set(x.task.toLowerCase(),x.task);$('taskList').innerHTML=[...m.values()].slice(0,10).map(t=>`<option value="${esc(t)}">`).join('')}
$('fFollow').addEventListener('click',()=>{S.follow=!S.follow;renderFlight()});
$('xFollow').addEventListener('click',()=>{S.follow=!S.follow;renderFocus()});
$('xPip').addEventListener('click',popOut);
$('xChime').addEventListener('click',()=>{S.chime=!S.chime;store.set('chime',S.chime);ensureAudio();if(S.chime){chime([880]);if('Notification' in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{})}renderFocus()});
$('xNoise').addEventListener('click',()=>noiseSet(!S.noise));
$('noiseVol').value=S.noiseVol;$('noiseV').textContent=S.noiseVol+'%';
$('noiseVol').addEventListener('input',e=>{S.noiseVol=+e.target.value;store.set('noiseVol',S.noiseVol);$('noiseV').textContent=S.noiseVol+'%';if(S.noise&&noise.g)noise.g.gain.setTargetAtTime(S.noiseVol/100*.9,actx.currentTime,.1)});
$('xWake').addEventListener('click',()=>{S.wake?releaseWake():getWake()});
$('xEnd').addEventListener('click',()=>{if(S.landedAt){endArm=0;endFocus();deselect();return}if(Date.now()-endArm<3500){endArm=0;endFocus();return}endArm=Date.now();renderFocus()});
$('zIn').addEventListener('click',()=>map.zoomIn());$('zOut').addEventListener('click',()=>map.zoomOut());
$('filt').addEventListener('click',openFilters);
$('loc').addEventListener('click',()=>{if(!navigator.geolocation){toast('Location isn’t available here.');return}
  navigator.geolocation.getCurrentPosition(g=>map.flyTo({center:[g.coords.longitude,g.coords.latitude],zoom:7,padding:camPad()}),()=>toast('Location permission wasn’t given.'),{timeout:8000})});
function setTheme(){applyTheme();map.setStyle(styleUrl());if(S.pip&&!S.pip.closed)S.pip.document.documentElement.dataset.theme=document.documentElement.dataset.theme}
$('thm').addEventListener('click',()=>{S.theme=dark()?'light':'dark';store.set('theme',S.theme);setTheme()});
document.addEventListener('click',e=>{
  const sh=e.target.closest('[data-share]');if(sh){sharePass(sh.dataset.share==='last'?S.lastLog:S.log[+sh.dataset.share]);return}
  const gb=e.target.closest('[data-goal]');if(gb){S.goal=Math.max(15,Math.min(600,S.goal+Number(gb.dataset.goal)));store.set('goal',S.goal);renderLog();const nb=$('logbook').querySelector(`[data-goal="${gb.dataset.goal}"]`);(nb&&!nb.disabled?nb:$('logbook').querySelector('[data-goal]:not(:disabled)'))?.focus();return}
  const a=e.target.closest('[data-act]');if(a){if(a.dataset.act==='getapp'){openGetApp();return}if(a.dataset.act==='planDone'){const ok=window.PLAN?.complete(a.dataset.id);a.remove();toast(ok?'Nice work. Marked done.':'Already done');fillTasks()}else if(a.dataset.act==='scratchPlan'){const n=window.PLAN&&S.focus?PLAN.scratchToTasks(String(S.focus.start)):0;a.remove();toast(n?`Added ${n} to your planner`:'Nothing to add');fillTasks()}else if(a.dataset.act==='again'){if(S.focus)endFocus();deselect();show('home');surprise()}else if(a.dataset.act==='log'){if(S.focus)endFocus();deselect();show('logbook')}else if(a.dataset.act==='backup')downloadBackup();else if(a.dataset.act==='fitHits')fitHits();else if(a.dataset.act==='explore')show('home');else if(a.dataset.act==='connect')connectFrom(a.dataset.ap,a.dataset.ll.split(',').map(Number));else if(a.dataset.act==='layover')startLayover(+a.dataset.m);else if(a.dataset.act==='logTask'){S.logTask=S.logTask&&S.logTask.toLowerCase()===a.dataset.t.toLowerCase()?null:a.dataset.t;renderLog()}else if(a.dataset.act==='logAll'){S.logTask=null;renderLog()}else if(a.dataset.act==='layEnd')endLayover();else if(a.dataset.act==='layConn'){const l=S.lay;endLayover();if(l)connectFrom(l.code,l.ll)}return}
  if(e.target.id==='lClear'){if(e.target.dataset.arm){S.log=[];store.set('log',S.log);setLogLayer();renderLog();toast('Logbook cleared')}else{e.target.dataset.arm='1';e.target.textContent=`Tap again to delete ${S.log.length} flight${S.log.length===1?'':'s'}`;setTimeout(()=>{if(e.target.isConnected){delete e.target.dataset.arm;e.target.textContent='Clear logbook'}},4000)}}
});
document.addEventListener('change',e=>{if(e.target.id==='holdEta'){S.holdEta=e.target.checked;store.set('holdEta',S.holdEta);return}if(e.target.id==='arrPaths'){S.arrPaths=e.target.checked;store.set('arrPaths',S.arrPaths);if(!S.arrPaths)S.hold=null;setArr();return}if(e.target.id==='mdlOn'){mdlSet(e.target.checked);const x=$('mdlEta');if(x)x.disabled=!S.mdl;return}if(e.target.id==='mdlEta'){S.mdlEta=e.target.checked;store.set('modelEta',S.mdlEta);S.mdlB=null;S.mdlUse=0;return}if(e.target.id==='showLog'){S.showLog=e.target.checked;store.set('showLog',S.showLog);setLogLayer();if(S.showLog&&S.log.length){const b=new maplibregl.LngLatBounds();for(const x of S.log)if(x.fromLL&&x.toLL){b.extend(x.fromLL);b.extend(x.toLL)}const pd=camPad();map.fitBounds(b,{padding:{left:pd.left+60,right:pd.right+70,top:pd.top+60,bottom:pd.bottom+60},maxZoom:5,duration:1000})}}});
// ---------- Ramp board (calendar sign): board.js loads on first open ----------
let boardReq=null;function loadBoard(){if(window.BOARD)return Promise.resolve();if(!boardReq)boardReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='board.js';s.onload=ok;s.onerror=()=>{boardReq=null;no()};document.head.appendChild(s)});return boardReq}
const boardCtx=()=>({fl:S.focus&&S.route&&S.eta&&!S.landedAt?{to:S.route.d.code,eta:S.eta}:null,wx:S.wx&&S.route?{code:S.route.d.code,t:S.wx.temperature_2m,w:WX[S.wx.weather_code]||'',F:useF()}:null});
function openBoard(){loadBoard().then(()=>BOARD.open(boardCtx)).catch(()=>toast('Couldn’t open the ramp board. Check your connection.'))}
$('boardBtn').addEventListener('click',openBoard);
// ---------- install and widgets: getapp.js loads on first open ----------
let instEv=null,gaReq=null,gaAdded=false;const isApp=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
// kept on iPhone and iPad after installing: that is where a flight is sent to the widget
const isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
function appBtnShow(){$('appBtn').hidden=isApp()&&!isIOS()}appBtnShow();
addEventListener('beforeinstallprompt',e=>{e.preventDefault();instEv=e;window.GETAPP?.redraw()});
addEventListener('appinstalled',()=>{instEv=null;gaAdded=true;$('appBtn').hidden=!isIOS();window.GETAPP?.redraw()});
function loadGetApp(){if(window.GETAPP)return Promise.resolve();if(!gaReq)gaReq=new Promise((ok,no)=>{const s=document.createElement('script');s.src='getapp.js';s.onload=ok;s.onerror=()=>{gaReq=null;no()};document.head.appendChild(s)});return gaReq}
// the open flight as the widget needs it, or null (no route, already landed, or a replay)
function widgetFlight(){const p=S.planes.get(S.sel),r=S.route;if(!p||!r||!S.eta||S.landedAt||S.sim)return null;
  return {fn:S.focus&&S.focus.fn||fnOf(r,p),o:r.o.code,d:r.d.code,city:r.d.city||'',hex:p.hex,la:r.d.ll[1],lo:r.d.ll[0],eta:S.eta,base:etaBase(p,gcd(pos(p,Date.now()),r.d.ll)),ck:cruiseKt(p)}}
function openGetApp(){loadGetApp().then(()=>GETAPP.open({get installed(){return isApp()},get added(){return gaAdded},get prompt(){return !!instEv},flight:widgetFlight,
  install:async()=>{const e=instEv;instEv=null;if(!e)return false;e.prompt();const ok=(await e.userChoice).outcome==='accepted';if(ok)gaAdded=true;return ok}})).catch(()=>toast('Couldn’t open that. Check your connection.'))}
$('appBtn').addEventListener('click',openGetApp);
// Windows 11 widget: only the installed app in Edge has one. The service worker keeps this small state and draws the card.
let wsKey='';
function widgetTick(){const c=navigator.serviceWorker&&navigator.serviceWorker.controller;if(!c||!isApp()||!/Windows/.test(navigator.userAgent)||!/Edg\//.test(navigator.userAgent))return;
  // sent at once when it can be: the window may be closing
  const send=()=>{const f=S.focus,now=Date.now();let n=null;try{n=window.BOARD&&BOARD.current(now)}catch(e){}
    const st={f:f&&f.route?{fn:f.fn||f.cs,o:f.route.o.code,d:f.route.d.code,city:f.route.d.city||'',eta:S.eta||f.eta||0,ld:S.landedAt||0,task:f.task||''}:null,n:n?{t:n.t,s:n.s,e:n.e,l:n.l||''}:null};
    if(st.f&&S.diverted)st.f.dv=S.diverted.city||'';
    const x=st.f,k=JSON.stringify([x&&[x.fn,x.o,x.d,Math.round(x.eta/MIN),!!x.ld,x.task,x.dv],st.n]);if(k===wsKey)return;wsKey=k;c.postMessage({type:'widget-state',state:st})};
  // board.js only when there is a calendar or a planner to read
  if(window.BOARD||!store.get('board',0)&&!store.get('plan',0))send();else loadBoard().then(send,send)}
setInterval(widgetTick,20e3);setTimeout(widgetTick,3e3);
// also when the window is hidden or closed, so an ended session doesn't stay on the card
addEventListener('visibilitychange',widgetTick);addEventListener('pagehide',widgetTick);
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data&&e.data.type==='go'&&e.data.go==='board')openBoard()});
// app-icon shortcuts (manifest.webmanifest) open /?go=...
function goLink(){const u=new URL(location.href),g=u.searchParams.get('go');if(!g)return '';u.searchParams.delete('go');history.replaceState(null,'',u.pathname+u.search+u.hash);
  if(g==='board')openBoard();else if(g==='app')openGetApp();else if(g==='log'&&!S.focus)show('logbook');else if(g==='find')goFind(0);return g}
// opened cold by the shortcut there is no traffic yet: wait for it, up to 20 s, unless the user moves on
function goFind(n){if(S.focus||S.sel||S.view!=='home')return;if(n<40&&![...S.planes.values()].some(p=>isAirliner(p)&&p.alt>8000&&p.gs>220))return void setTimeout(goFind,500,n+1);surprise()}
$('keysBtn').addEventListener('click',()=>$('keys').showModal());$('keysOk').addEventListener('click',()=>$('keys').close());
document.addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return;const typing=/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);if(typing||document.querySelector('dialog[open]'))return;
  if(S.view==='study'){if(S.studyTab==='plan'?window.PLAN?.handleKey(e):window.STUDY?.handleKey(e))return;if(e.key==='Escape'&&S.focus){show('focus');return}}
  const k=e.key.toLowerCase();
  if(e.key==='/'){e.preventDefault();if(S.view!=='home'&&!S.focus){deselect();show('home')}if(!S.focus)$('q').focus()}
  else if(e.key==='Escape'){if(S.view==='flight')deselect();else if(S.view!=='home'&&!S.focus)show('home')}
  else if(k==='s'&&!S.focus){if(S.view!=='home'){deselect();show('home')}surprise()}
  else if(k==='f'&&S.sel){S.follow=!S.follow;S.focus?renderFocus():renderFlight()}
  else if(k==='r'&&S.route)fitRoute();
  else if(k==='p'&&S.focus)popOut();
  else if(k==='g')openFilters();
  else if(k==='l'&&!S.focus){deselect();show('logbook')}
  else if(k==='t')$('thm').click();
  else if(k==='b')openBoard();
  else if(e.key==='?')$('keys').showModal();
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){planTick(Date.now()-planLast>30e3);render(true);nightTick();if(S.focus)renderFocus();if(S.view==='home')dueTick();gridPump();pollSel();spPoll();if($('xWake').getAttribute('aria-pressed')==='true'&&!S.wake)getWake()}});
$('helloGo').addEventListener('click',()=>{store.set('hello',1);$('hello').close()});
$('hello').addEventListener('close',()=>store.set('hello',1));
for(const d of document.querySelectorAll('dialog'))d.addEventListener('click',e=>{if(e.target===d)d.close()});

// ---------- start ----------
if(/^(127\.0\.0\.1|localhost)$/.test(location.hostname))window.__ft={routeNote,fqNorm,fqOpen,fqSave,fqCard,fqBar,fqRender,etaCorr,windEta,tailAt,loadWind,windUrl,windLine,planTick,planNorm,planAdd,cleanPlanned,pst,planPrune,logStats,rawEta,onFix,gsAvg,scorePreds,predSnap,etaBase,windAccStat,windAcc,predLine,accHTML,logSession,renderFocus,saveFocus,map,S,legsHTML,apFind,etaMin,ticketHTML,phaseOf,pickRoute,depWhy,lolLegs,takeoffOf,lolCache,obsSync,obsFor,obsF,along,arc,curve,routeWhy,resolveRoute,guessDest,routeFor,KNOWN,ingest,select,TUNE,whyAll,matchRoute,routeCands,routeScore,lolFor,motion,trkOf,departAp,loadAirports,onFix,setRoute,condHTML,holdCheck,setArr,arrWedges,renderFlight,camNear,camHas,camData,mdlSet,mdlFix,renderMdl,mdlMin,mdlUsable,cleanLog,backupData,mergeBackup,loadCabin,logPatch,startFocus,endFocus,simModel,startSim,show,SETTING_OK,KEEP};// test hook, local only
(async()=>{
  snap('half');filtersChanged();
  fetch('/api/config').then(r=>r.ok?r.json():{}).then(c=>{spA.cfg=c.spotifyClientId||'';}).catch(()=>{});
  if(spA.cid||new URL(location.href).searchParams.has('code')){if(!spA.cid){try{const c=await (await fetch('/api/config')).json();spA.cfg=c.spotifyClientId||''}catch(e){}}await spCallback()}
  const hash=/^#f=([0-9a-f]{6})$/i.exec(location.hash);
  if(!view&&!hash){try{const g=await (await fetch('/api/geo')).json();if(g&&g.lat!=null)map.jumpTo({center:[g.lon,g.lat],zoom:5.2})}catch(e){}}
  for(const c of $('tabs').children)c.setAttribute('aria-pressed',String(c.dataset.t===S.tab));
  loadSched();
  const sp0=store.get('sp',SP[0][1]);for(const b of $('sp').children)b.setAttribute('aria-pressed',String(b.dataset.p===sp0));
  if(spA.tok)spRender();else spEmbed(sp0);
  const f=S.focus;let restored=false;
  try{
    if(!f){const raw=localStorage.getItem('ft2.focus');if(raw&&raw!=='null'){localStorage.removeItem('ft2.focus');toast('Couldn’t restore your last session, so it was cleared.')}}
    const bad=f&&(typeof f!=='object'||!isN(f.start)||!f.route||!f.route.o||!f.route.d||!isLL(f.route.o.ll)||!isLL(f.route.d.ll)||typeof f.hex!=='string');
    if(bad)throw new Error('bad saved session');
    const now0=Date.now();
    if(f&&!f.logged&&isN(f.seen)&&now0-f.seen>10*MIN){
      // the tab was closed for a while: credit only the time we know the page was open (plus a minute's grace)
      const end=Math.min(f.seen+MIN,f.landedAt||Infinity,now0);S.landedAt=null;S.diverted=null;logSession('Ended early',end);
      fqEnded(f);S.focus=null;store.set('focus',null);
      toast(S.shortNote?`You were away for ${dur(now0-f.seen)}, and the session was under a minute, so it wasn’t logged.`:`You were away for ${dur(now0-f.seen)}, so we counted ${dur(end-f.start)} of focus (until you left) and logged it as ended early.`);
    }else if(f&&f.eta&&now0<(f.landedAt||f.eta)+3*HR){
      S.sel=f.hex;S.route=f.route;S.eta=f.eta;S.landedAt=f.landedAt;S.diverted=f.diverted||null;S.trail=Array.isArray(f.trail)?f.trail.filter(t=>Array.isArray(t)&&isN(t[0])&&isN(t[1])):[];S.alts=Array.isArray(f.alts)?f.alts:[];S.maxAlt=isN(f.maxAlt)?f.maxAlt:S.alts.reduce((a,x)=>Math.max(a,x&&x[1]||0),0);S.follow=true;
      if(f.sim){S.sim={...f.sim,route:f.route};S.landedAt=null;simTick(Date.now())}
      else try{const j=await api('hex='+f.hex);ingest(j.ac,j.now)}catch(e){}
      let pl=S.planes.get(f.hex);const tl=S.trail.at(-1);
      if(!pl&&tl)S.planes.set(f.hex,pl={hex:f.hex,cs:f.cs,lat:tl[1],lon:tl[0],alt:null,gs:0,trk:tl[2]||0,rate:0,type:'',t:Date.now()-5*MIN,stub:1});
      else if(!pl&&!f.sim){// nothing known about where it is: place it along the route by the clock so the late-landing fallback can still run
        const q=interp(f.route.o.ll,f.route.d.ll,Math.min(1,Math.max(0,(now0-f.start)/Math.max(MIN,f.eta-f.start))));S.planes.set(f.hex,pl={hex:f.hex,cs:f.cs,lat:q[1],lon:q[0],alt:null,gs:0,trk:bearing(f.route.o.ll,f.route.d.ll),rate:0,type:'',t:now0-5*MIN,stub:1})}
      if(pl&&!pl.stub&&!f.sim){S.lastSelFix=pl.t;onFix(pl)}else S.lastSelFix=pl?pl.t:0;// the first fresh fix counts
      if(!f.sim)aircraftFor(f.hex).then(a=>{if(S.focus&&S.focus.hex===f.hex){S.ac=a;renderFocus()}});
      show('focus');setRouteLayers();renderFocus();restored=true;loadCabin().then(()=>renderFocus()).catch(()=>{});
    }else{
      if(f){if(!f.logged){S.landedAt=f.landedAt||f.eta;logSession(S.diverted||f.diverted?'Diverted':'Landed');S.landedAt=null}fqEnded(f);S.focus=null;store.set('focus',null)}
    }
  }catch(err){
    fqEnded(f);S.focus=null;store.set('focus',null);S.sel=null;S.route=null;S.landedAt=null;S.eta=null;S.etaB=null;S.diverted=null;S.trail=[];S.alts=[];S.follow=false;
    toast('Couldn’t restore your last session, so it was cleared.');
  }
  fqBar();
  if(!restored){
    show('home');
    if(hash){try{const j=await api('hex='+hash[1].toLowerCase());ingest(j.ac,j.now);if(j.ac.length)select(hash[1].toLowerCase(),true);else toast('That flight isn’t broadcasting right now.')}catch(e){}}
  }
  gridPump();
  if(importNote){toast(importNote);if(S.log.length&&!S.focus)show('logbook');if(importExtra)mergeExtras(importExtra).then(x=>{const p=extrasText(x);if(p.length)toast(importNote+' Also '+p.join(', ')+'.');afterRestore()})}
  else if(goLink()){}
  else if(!store.get('hello',0)&&!S.focus&&!hash){flaps($('helloF'),'1:24:07');$('hello').showModal()}
  if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('/sw.js').catch(()=>{});
})();
}
