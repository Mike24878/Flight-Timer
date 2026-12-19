// Model (beta), Node only (no browser): site/model.js builds the same features as wip/model/make_dataset.mjs,
// checks dest.json against contract v1, and turns outputs into the top 3. Runs under run-all.mjs like every test.
import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import vm from 'node:vm';import {fileURLToPath} from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url)),REPO=path.resolve(HERE,'..');
function loadModel(){const ctx={console};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(REPO,'site/model.js'),'utf8'),ctx);return ctx.MODEL}
// The reference: make_dataset.mjs's own code, cut out of the file (geo helpers, r1, rowsFor), so a change there shows up here.
function reference(){const src=fs.readFileSync(path.join(REPO,'wip/model/make_dataset.mjs'),'utf8');
  const line=re=>{const m=src.match(re);if(!m)throw new Error('make_dataset.mjs changed: '+re);return m[0]};
  const a=src.indexOf('function rowsFor(p, step) {'),b=src.indexOf('\n}\n',a);if(a<0||b<0)throw new Error('make_dataset.mjs changed: rowsFor not found');
  const code=[line(/^const MAX_MB.*$/m),line(/^const R = .*$/m),line(/^const sdiff = .*$/m),line(/^const r1 = .*$/m),src.slice(a,b+2),'return rowsFor'].join('\n');
  return new Function(code)()}
// Tracks as make_dataset.mjs builds them (key hex+callsign, airline-style callsigns, fixes more than 20 s apart, a 3 h gap starts a new flight).
function tracks(file){const tr=new Map(),AL=/^[A-Z]{3}\d/;
  for(const l of zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n')){if(!l)continue;
    for(const a of JSON.parse(l).ac){const [t,hex,cs0,lat,lon,alt,gs,trk,rate,type]=a,cs=(cs0||'').trim();if(!hex||lat==null||!AL.test(cs))continue;const T=t*1000;
      let s=tr.get(hex+cs);if(s&&T-s.fx[s.fx.length-1].t>3*3600e3){tr.set(hex+cs+'#'+T,s);s=null}if(!s)tr.set(hex+cs,s={hex,cs,type,fx:[]});
      if(!s.fx.length||s.fx[s.fx.length-1].t<T-20e3)s.fx.push({t:T,lon,lat,alt,gs,trk,rate:rate||0})}}
  const out=[...tr.values()];for(const s of out)s.fx.sort((a,b)=>a.t-b.t);return out}
const same=(ref,v)=>ref===''||ref==null?v==null:typeof ref==='number'&&v===ref;
export const tests=[
{name:'features equal make_dataset.mjs columns on recorded sweeps',timeout:120000,fn:async({assert})=>{
  const M=loadModel(),rowsFor=reference(),file=path.join(REPO,'wip/model/data/sweeps.jsonl.gz');
  assert.ok(fs.existsSync(file),'wip/model/data/sweeps.jsonl.gz is missing');
  const names=['lat','lon','alt_ft','gs_kt','vrate_fpm','track_now','track_avg5','turn_rate'],col={lat:6,lon:7,alt_ft:8,gs_kt:9,vrate_fpm:10,track_now:11,track_avg5:12,turn_rate:13};
  let n=0,avgN=0,turnN=0,bad=[];
  for(const s of tracks(file)){const F=s.fx;if(F.length<3)continue;
    const rows=rowsFor({...s,j0:F.length,landT:F[F.length-1].t+1e9,i0:-1,O:null,A:{c:'XXX'}},0);
    const idx=F.map((f,i)=>i).filter(i=>F[i].alt>0&&F[i].trk!=null);assert.equal(rows.length,idx.length,'one reference row per airborne fix with a track');
    for(let k=0;k<rows.length;k++){const i=idx[k],c=M.cols(F.slice(0,i+1));n++;if(c.track_avg5!=null)avgN++;if(c.turn_rate!=null)turnN++;
      for(const nm of names)if(!same(rows[k][col[nm]],c[nm])&&bad.length<5)bad.push(`${s.hex} fix ${i} ${nm}: make_dataset ${rows[k][col[nm]]} vs model.js ${c[nm]}`)}
    // feeding every fix of the track (the thinning is a no-op on fixes already 20 s apart)
    assert.equal(M.thin(F).length,F.length)}
  assert.deepEqual(bad,[]);assert.ok(n>5000,`only ${n} rows compared`);assert.ok(avgN>n/2&&turnN>n/2,'track_avg5 / turn_rate rarely filled: the test data has too little history');
  console.log(`    compared ${n} rows (${avgN} with track_avg5, ${turnN} with turn_rate)`)}},
{name:'live fixes: thinning, missing values and the index inputs',fn:async({assert})=>{
  const M=loadModel(),t0=1.7e12,fx=[];
  // a fix every 10 s for 6 minutes, turning right at 3 deg/min: the 20 s rule keeps every third one (gaps of more than 20 s), walking back from now
  for(let k=0;k<=36;k++)fx.push({t:t0+k*10e3,lat:50+k*.01,lon:5,alt:30000,gs:450,trk:(90+k*.5)%360,rate:0});
  const th=M.thin(fx);assert.equal(th[th.length-1].t,fx[fx.length-1].t,'the current fix is kept');assert.ok(th.every((f,i)=>!i||f.t-th[i-1].t>20e3));
  const c=M.cols(fx);assert.equal(c.turn_rate,3);assert.equal(c.track_avg5,100.5);assert.equal(c.lat,50.36);
  // first fix: no average heading, no turn rate; not airborne / no track: no row
  const one=M.cols(fx.slice(0,1));assert.equal(one.track_avg5,null);assert.equal(one.turn_rate,null);
  assert.equal(M.cols([{...fx[0],alt:-1}]),null);assert.equal(M.cols([{...fx[0],trk:null}]),null);assert.equal(M.cols([]),null);
  const spec={version:1,inputs:['lat','track_avg5','sin_track_avg5','cos_track_now','track_avg5_missing','turn_rate_missing','has_origin','airline_idx','aircraft_type_idx','vrate_fpm','gs_kt'],
    classes:['AAA','BBB'],output:'logits',mean:[50,180,0,0,0,0,0,0,0,0,400],std:[2,90,1,1,1,1,1,1,1,1,50],vocab:{airline:['<unk>','DLH','BAW'],aircraft_type:['<unk>','A320']}};
  assert.deepEqual([...M.validate(spec)],[]);
  const x=M.features(spec,[{t:t0,lat:51,lon:5,alt:30000,gs:null,trk:180,rate:undefined}],{cs:'BAW12 ',type:'B738',hasOrigin:true});
  // lat (51-50)/2; avg missing -> 0, sin of missing -> 0; cos(180)=-1; flags 1,1; origin 1; BAW=2; B738 unknown=0; rate||0 -> 0; gs missing -> 0
  assert.deepEqual(Array.from(x),[.5,0,0,-1,1,1,1,2,0,0,0]);
  const x2=M.features({...spec,vocab:undefined},[{t:t0,lat:51,lon:5,alt:30000,gs:450,trk:180,rate:-500}],{cs:'DLH1',type:'A320'});
  assert.equal(x2[7],0,'no vocab: index 0');assert.equal(x2[6],0,'no origin');assert.equal(x2[9],-500);assert.equal(x2[10],1)}},
{name:'shipped site/model files pass their checks; dest_idx is fed raw from the destination code',fn:async({assert})=>{
  const M=loadModel(),d=JSON.parse(fs.readFileSync(path.join(REPO,'site/model/dest.json'),'utf8')),e=JSON.parse(fs.readFileSync(path.join(REPO,'site/model/eta.json'),'utf8'));
  assert.deepEqual([...M.validate(d)],[]);assert.deepEqual([...M.validateEta(e)],[]);assert.deepEqual([...M.validateEta({...e,output:'logits'})],['output must be "minutes"']);
  const fx=[{t:0,lat:49.3,lon:3.2,alt:7000,gs:260,trk:240,rate:-1000},{t:60e3,lat:49.25,lon:3.05,alt:6000,gs:250,trk:240,rate:-1200}];
  const x=M.features(e,fx,{cs:'DLH4AB',type:'A320',dest:'CDG'}),y=M.features(e,fx,{cs:'DLH4AB',type:'A320',dest:'ZZZ'});
  assert.equal(x[x.length-1],e.classes.indexOf('CDG'));assert.equal(y[y.length-1],0)}},
{name:'dest.json checks: the course export passes, broken files are refused',fn:async({assert})=>{
  const M=loadModel(),course=JSON.parse(fs.readFileSync(path.join(HERE,'fixtures/model-course/dest.json'),'utf8')),dummy=JSON.parse(fs.readFileSync(path.join(HERE,'fixtures/model/dest.json'),'utf8'));
  assert.deepEqual([...M.validate(course)],[]);assert.equal(course.inputs.length,13);assert.equal(course.classes.length,416);assert.deepEqual([...M.validate(dummy)],[]);
  // the export lesson's live path, when it is there (the course folder lives outside this repo)
  const live='/home/claude/scratch/course-b/final09/dest.json';if(fs.existsSync(live))assert.deepEqual([...M.validate(JSON.parse(fs.readFileSync(live,'utf8')))],[]);
  const bad=(f,re)=>{const s=JSON.parse(JSON.stringify(course));f(s);const e=M.validate(s);assert.ok(e.some(m=>re.test(m)),`expected ${re} in ${JSON.stringify(e)}`)};
  bad(s=>s.inputs[3]='hour_sin',/unknown input name.*hour_sin/);bad(s=>s.version=3,/version must be 1 or 2/);bad(s=>s.mean.pop(),/mean must be 13/);bad(s=>s.std[0]=0,/std must be above 0/);
  bad(s=>s.classes[0]='cdg',/IATA/);bad(s=>s.classes[1]=s.classes[0],/unique/);bad(s=>s.output='softmax',/output/);bad(s=>delete s.std,/both mean and std/);bad(s=>s.inputs.push('lat'),/unique names/);
  // features for the course model: 13 numbers, all finite
  const x=M.features(course,[{t:0,lat:48,lon:2,alt:9000,gs:250,trk:90,rate:-1500}],{});assert.equal(x.length,13);assert.ok(Array.from(x).every(Number.isFinite))}},
{name:'outputs: softmax for logits, renormalised probs, top 3',fn:async({assert})=>{
  const M=loadModel(),s={classes:['CDG','FRA','AMS','LHR'],output:'logits'};
  const t=M.top(s,new Float32Array([2,0,-2,-50]));assert.deepEqual([...t.map(x=>x.code)],['CDG','FRA','AMS']);assert.ok(Math.abs(t[0].p-.8668)<1e-3&&Math.abs(t[1].p-.1173)<1e-3);
  const p=M.top({...s,output:'probs'},[.1,.2,.4,.1]);assert.deepEqual([...p.map(x=>x.code)],['AMS','FRA','CDG']);assert.ok(Math.abs(p[0].p-.5)<1e-9);
  assert.ok(Math.abs(M.probs(s,[1000,1000,0,0])[0]-.5)<1e-9,'no overflow on big logits')}},
];

// ---------- contract v2: new inputs, with hand-computed expectations and the Python reference ----------
const MIN=60e3,T0=Date.UTC(2026,0,5,6,30),near=(a,b,e=1e-6)=>Math.abs(a-b)<=e;
const fxs=(now,rows)=>rows.map(([m,lat,lon,alt=30000,gs=400,trk=90])=>({t:now-m*MIN,lat,lon,alt,gs,trk,rate:0}));// rows: minutes before now, oldest first
const feat=(M,names,fx,info={},extra={})=>{const sp={version:2,inputs:names,classes:['AAA'],output:'logits',...extra};assert_ok(M.validate(sp));return Array.from(M.features(sp,fx,info))};
function assert_ok(e){if(e.length)throw new Error('validate: '+e.join('; '))}
export const tests2=[
{name:'v2 time inputs: UTC hour and local solar hour, dateline and midnight wrap',fn:async({assert})=>{
  const M=loadModel(),tau=2*Math.PI/24,N=['utc_sin','utc_cos','sol_sin','sol_cos'];
  let x=feat(M,N,fxs(T0,[[0,10,-90]]));// 06:30 UTC, local solar 06:30-6:00 = 0.5 h
  [Math.sin(6.5*tau),Math.cos(6.5*tau),Math.sin(.5*tau),Math.cos(.5*tau)].forEach((v,i)=>assert.ok(near(x[i],v,1e-6),`${N[i]} ${x[i]} vs ${v}`));
  // 03:00 UTC at lon -170: 3 - 11.3333 = -8.3333 -> 15.6667 h (wraps up); at lon 179.9: 3 + 11.99333 = 14.99333
  x=feat(M,N,fxs(Date.UTC(2026,0,5,3,0),[[0,0,-170]]));assert.ok(near(x[3],Math.cos(15.666666667*tau),1e-6)&&near(x[2],Math.sin(15.666666667*tau),1e-6));
  x=feat(M,N,fxs(Date.UTC(2026,0,5,22,0)+30e3,[[0,0,179.9]]));// 22:00:30 UTC + 11.9933 = 34.0 -> 10.0094 h; seconds count
  assert.ok(near(feat(M,['utc_sin'],fxs(Date.UTC(2026,0,5,22,0)+30e3,[[0,0,0]]))[0],Math.sin((22+30/3600)*tau),1e-6)&&near(x[2],Math.sin(((22+30/3600+179.9/15)%24)*tau),1e-6)&&near(x[0],Math.sin((22+30/3600)*tau),1e-6)) }},
{name:'v2 hist inputs: distance / 100, bearing, missing flag, tolerance, dateline crossing',fn:async({assert})=>{
  const M=loadModel(),N=['h10_dist','h10_sin','h10_cos','h10_missing','h30_dist','h30_sin','h30_cos','h30_missing','h60_missing'];
  // equator, due east: 10 min ago lon 0 -> now lon 1/6 deg = 10 nm exactly (1 deg = 60 nm; haversine 3437.75 nm radius: 60.0000 nm per degree to 5 digits)
  const now=T0,fx=fxs(now,[[31,0,-.5],[20,0,-.25],[10,0,0],[0,0,1/6]]);let x=feat(M,N,fx);
  assert.ok(near(x[0],.1,1e-3),'10 nm / 100: '+x[0]);assert.ok(near(x[1],1,1e-9)&&near(x[2],0,1e-6));assert.equal(x[3],0);
  // the 30 min lag: the fix 31 min ago is within 3 min before now-30: used. 0.5 deg + 1/6 deg = 40 nm; the 60 min lag has no fix: missing
  assert.ok(near(x[4],.4,1e-3)&&near(x[5],1,1e-9)&&x[7]===0);assert.equal(x[8],1);
  // missing: dist, sin, cos are 0 (the mean after scaling) and the flag is 1
  x=feat(M,N,fxs(now,[[0,0,0]]));assert.deepEqual([x[0],x[1],x[2],x[3]],[0,0,0,1]);
  // a fix 4 min older than the lag is too old (tolerance 3), 3 min older is fine; one NEWER than the lag is not used in the default mode
  assert.equal(feat(M,['h10_missing'],fxs(now,[[14.1,0,0],[0,0,.1]]))[0],1);assert.equal(feat(M,['h10_missing'],fxs(now,[[13,0,0],[0,0,.1]]))[0],0);assert.equal(feat(M,['h10_missing'],fxs(now,[[9,0,0],[0,0,.1]]))[0],1);
  // mode "near" (closest within +-tol): the fix 9 min ago (1 min off) beats the one 12 min ago (2 min off); both are in tolerance
  const two=fxs(now,[[12,0,-.1],[9,0,0],[0,0,1/6]]),ne=feat(M,['h10_dist'],two,{},{hist:{mode:'near'}}),be=feat(M,['h10_dist'],two);
  assert.ok(near(ne[0],(1/6)*60/100,1e-3)&&near(be[0],(1/6+.1)*60/100,1e-3),`near ${ne[0]} before ${be[0]}`);
  // dateline: 179.9 -> -179.9 is 0.2 deg east = 12 nm, bearing 90; going west (-179.9 -> 179.9) bearing 270: sin -1
  x=feat(M,['h10_dist','h10_sin','h10_cos'],fxs(now,[[10,0,179.9],[0,0,-179.9]]));assert.ok(near(x[0],.12,1e-3)&&near(x[1],1,1e-9)&&near(x[2],0,1e-6));
  x=feat(M,['h10_dist','h10_sin'],fxs(now,[[10,0,-179.9],[0,0,179.9]]));assert.ok(near(x[0],.12,1e-3)&&near(x[1],-1,1e-9));
  // north, 0.5 deg = 30 nm: sin 0, cos 1; south: cos -1; the lags come from the spec
  x=feat(M,['h10_dist','h10_sin','h10_cos'],fxs(now,[[10,10,5],[0,10.5,5]]));assert.ok(near(x[0],.3,1e-3)&&near(x[1],0,1e-9)&&near(x[2],1,1e-9));
  assert.equal(feat(M,['h5_missing'],fxs(now,[[5,0,0],[0,0,.1]]),{},{hist:{lags:[5]}})[0],0);assert.ok(M.validate({version:2,inputs:['h5_missing'],classes:['AAA'],output:'logits'}).some(e=>/h5_missing/.test(e)))}},
{name:'v2 age_h: minutes since the first fix of this leg, capped, a gap over 15 min starts a new leg',fn:async({assert})=>{
  const M=loadModel(),a=fx=>feat(M,['age_h'],fx)[0];
  assert.ok(near(a(fxs(T0,[[40,0,0],[28,0,0],[14,0,0],[0,0,0]])),40/60));assert.equal(a(fxs(T0,[[0,0,0]])),0);
  assert.ok(near(a(fxs(T0,[[60,0,0],[48,0,0],[36,0,0],[24,0,0],[12,0,0],[0,0,0]])),1));assert.ok(near(a(fxs(T0,Array.from({length:21},(_,i)=>[200-10*i,0,0]))),2),'capped at 120 min = 2 h');
  // 40 min ago, then a 16 min gap: the leg starts after the gap (24 min ago); a 15 min gap is still one leg
  assert.ok(near(a(fxs(T0,[[40,0,0],[24,0,0],[12,0,0],[0,0,0]])),24/60));assert.ok(near(a(fxs(T0,[[40,0,0],[25,0,0],[12,0,0],[0,0,0]])),1.0*40/60));
  assert.ok(near(feat(M,['age_h'],fxs(T0,[[40,0,0],[22,0,0],[10,0,0],[0,0,0]]))[0],22/60));assert.ok(near(feat(M,['age_h'],fxs(T0,[[40,0,0],[22,0,0],[10,0,0],[0,0,0]]),{},{age:{gap_min:20}})[0],40/60))}},
{name:'v2 origin_idx: index in vocab.origin, 0 for unknown or none',fn:async({assert})=>{
  const M=loadModel(),vocab={origin:['<unk>','FRA','JFK']},o=(origin,v=vocab)=>feat(M,['origin_idx'],fxs(T0,[[0,0,0]]),{origin},{vocab:v})[0];
  assert.equal(o('JFK'),2);assert.equal(o('FRA'),1);assert.equal(o('ZZZ'),0);assert.equal(o(null),0);assert.equal(o('<unk>'),0);assert.equal(o('JFK',null),0);
  assert.ok(M.validate({version:2,inputs:['origin_idx'],classes:['AAA'],output:'logits',vocab:{origin:[1]}}).some(e=>/vocab.origin/.test(e)))}},
{name:'v2 trajectory grid: offsets in nm/100, clipped, fields, mask, track wrap, spec-sized',fn:async({assert})=>{
  const M=loadModel(),F=['de','dn','alt','gs','sin','cos','mask'],N=[];for(const k of [0,1,2,3])for(const f of F)N.push(`tr${k}_${f}`);
  // now: lat 60, lon 10, track 1 deg. 2 min ago (k=1): 0.1 deg west, 0.05 deg south, 30000 ft, 400 kt, track 359.  4 min ago (k=2): no fix (a 3 min old one is too old for the 2 min tolerance).
  // 6 min ago (k=3): 20 deg west (-6 -> clipped to -5), same latitude, 20000 ft, 250 kt, track 90
  const fx=fxs(T0,[[6.5,60,-10,20000,250,90],[2,60-.05,9.9,30000,400,359],[0,60,10,38000,480,1]]),x=feat(M,N,fx,{},{});
  const at=(k,f)=>x[k*7+F.indexOf(f)];
  assert.equal(at(0,'mask'),1);assert.equal(at(0,'de'),0);assert.equal(at(0,'dn'),0);assert.ok(near(at(0,'alt'),.95)&&near(at(0,'gs'),.96)&&near(at(0,'sin'),Math.sin(Math.PI/180))&&near(at(0,'cos'),Math.cos(Math.PI/180)));
  assert.ok(near(at(1,'de'),-.1*Math.cos(Math.PI/3)*60/100,1e-6),'de '+at(1,'de'));assert.ok(near(at(1,'dn'),-.05*60/100,1e-6));assert.ok(near(at(1,'alt'),.75)&&near(at(1,'gs'),.8));
  assert.ok(near(at(1,'sin'),-Math.sin(Math.PI/180))&&near(at(1,'cos'),Math.cos(Math.PI/180)),'track 359 wraps: sin -sin(1 deg)');assert.equal(at(1,'mask'),1);
  assert.deepEqual(F.map(f=>at(2,f)),[0,0,0,0,0,0,0],'no fix within 2 min: everything 0, mask 0');
  // 6.5 min before now is at or before t-6 min by 0.5 min: used for k=3, offsets clipped to +-5
  assert.equal(at(3,'mask'),1);assert.equal(at(3,'de'),-5);assert.equal(at(3,'dn'),0);assert.ok(near(at(3,'alt'),.5)&&near(at(3,'gs'),.5)&&near(at(3,'sin'),1)&&near(at(3,'cos'),0,1e-9));
  // dateline: now at lon -179.9, 2 min ago 179.9 (= -180.1): 0.2 deg west of now = 12 nm at the equator = -0.12; the other way round +0.12
  const d=feat(M,['tr1_de'],fxs(T0,[[2,0,179.9],[0,0,-179.9]]),{},{});assert.ok(near(d[0],-.12,1e-6),'dateline '+d[0]);assert.ok(near(feat(M,['tr1_de'],fxs(T0,[[2,0,-179.9],[0,0,179.9]]),{},{})[0],.12,1e-6));
  // sized by the spec: 4 points every 5 min, 7 min tolerance; tr4 is outside; a field list can be shorter
  const sp={version:2,inputs:['tr2_de','tr3_mask'],classes:['AAA'],output:'logits',traj:{n:4,step_min:5,tol_min:1,fields:['de','mask']}};assert_ok(M.validate(sp));
  const y=Array.from(M.features(sp,fxs(T0,[[10,0,-.1],[0,0,0]]),{}));assert.ok(near(y[0],-.06,1e-6)&&y[1]===0,'k=2 at 10 min, k=3 (15 min) has none: '+y);
  assert.ok(M.validate({...sp,inputs:['tr4_de']}).some(e=>/tr4_de/.test(e)));assert.ok(M.validate({...sp,inputs:['tr0_alt']}).some(e=>/tr0_alt/.test(e)));assert.ok(M.validate({...sp,traj:{n:0}}).some(e=>/traj.n/.test(e)))}},
{name:'v2 landing-time inputs: utc_hour, cond:*, hist:*',fn:async({assert})=>{
  const M=loadModel(),CN=['known','faa_known','arr_delay_avg_min/30','gdp','gdp_avg_min/60','ground_stop','closed','cat/3','cat_ifr_or_worse','wind_kt/20','gust_kt/20','log1p(ceil_ft)/10','vis_sm/10','metar_age_min/60'];
  const at=T0-5*MIN,rep={icao:'KJFK',at,nas:{items:[{kind:'gdp',avg:47,max:90},{kind:'gs'}],arrDelay:{src:'gdp',avg:47,max:90}},metar:{cat:'IFR',ceil:700,vis:2.5,wspd:18,wgst:31,obs:at-17*MIN}};
  const want=[1,1,47/30,1,47/60,1,0,2/3,1,18/20,31/20,Math.log1p(700)/10,.25,17/60],got=M.condRow(rep,T0);got.forEach((v,i)=>assert.ok(near(v,want[i],1e-9),`${CN[i]} ${v} vs ${want[i]}`));
  // METAR only: no FAA data -> faa_known 0, programs 0; VFR no ceiling -> ceil 1, vis 10 -> 1, no gust 0; 90-minute cap / 60 kt cap
  let r=M.condRow({icao:'EGLL',at,nas:null,metar:{cat:'VFR',ceil:null,vis:10,wspd:6,wgst:null,obs:at-41*MIN}},T0);assert.deepEqual(Array.from(r,v=>+v.toFixed(6)),[1,0,0,0,0,0,0,0,0,.3,0,1,1,+(41/60).toFixed(6)]);
  r=M.condRow({icao:'KBOS',at,nas:{items:[],arrDelay:{src:'arr',avg:200}},metar:{cat:'LIFR',wspd:99,wgst:99,obs:at-500*MIN,vis:20,ceil:0}},T0);assert.ok(near(r[2],3)&&near(r[7],1)&&near(r[9],3)&&near(r[10],4)&&near(r[13],2)&&near(r[12],1)&&near(r[11],0)&&r[1]===1&&r[3]===0&&r[8]===1);
  assert.deepEqual(Array.from(M.condRow(null,T0)),new Array(14).fill(0));assert.deepEqual(Array.from(M.condRow({...rep,at:T0-31*MIN},T0)),new Array(14).fill(0),'a poll over 30 min old counts as none');assert.equal(M.condRow({...rep,at:T0-30*MIN},T0)[0],1);
  // as features: the conditions come from info.cond; without it cond:known is 0
  const sp={version:2,kind:'minutes_to_land',inputs:['alt_ft','dest_idx','utc_hour','cond:known','cond:cat/3','cond:log1p(ceil_ft)/10','hist:known_10','hist:north_nm_10','hist:east_nm_10','hist:dalt_ft_10','hist:known_30'],classes:['KJFK','EGLL'],output:'quantiles',quantiles:[.1,.5,.9],mean:new Array(11).fill(0),std:new Array(11).fill(1)};
  assert_ok(M.validateEta(sp));
  // 10 min ago 0.1 deg south, 0.1 deg west, 2000 ft lower, at the equator: north 0.1*60/80 = 0.075, east the same, dalt 0.2; 30 min: none
  const fx=fxs(T0,[[10,-.1,-.1,28000],[0,0,0,30000]]),x=Array.from(M.features(sp,fx,{dest:'EGLL',cond:rep}));
  [30000,1,6.5,1,2/3,Math.log1p(700)/10,1,.075,.075,.2,0].forEach((v,i)=>assert.ok(near(x[i],v,1e-5),`${sp.inputs[i]} ${x[i]} vs ${v}`));
  assert.equal(M.features(sp,fx,{dest:'EGLL'})[3],0);assert.equal(M.features(sp,fx,{dest:'EGLL'})[4],0);
  // dateline in the eta history: east 0.2 deg at the equator = 12 nm / 80 (L = 10) = 0.15, no wrap blow-up
  assert.ok(near(M.features({...sp,inputs:['dest_idx','hist:east_nm_10']},fxs(T0,[[10,0,179.9],[0,0,-179.9]]),{dest:'KJFK'})[1],.2*60/80,1e-6));
  // ... and unlike the destination inputs, hist:* ignores the 15 min leg rule (prep_eta groups by plane only): a 20 min gap still finds the 30 min fix
  const g=Array.from(M.features({...sp,inputs:['dest_idx','hist:known_30']},fxs(T0,[[30,0,0],[0,0,.1]]),{dest:'KJFK'}));assert.equal(g[1],1)}},
{name:'v2 files: names, version, blocks, temperature, quantiles are checked',fn:async({assert})=>{
  const M=loadModel(),ok={version:2,inputs:['lat','utc_sin','sol_cos','h10_dist','h60_missing','age_h','origin_idx','tr0_de','tr15_mask'],classes:['CDG','FRA'],output:'logits',temperature:1.5,vocab:{origin:['<unk>','FRA']}};
  assert.deepEqual([...M.validate(ok)],[]);const bad=(sp,f,re)=>{const s=JSON.parse(JSON.stringify(sp));f(s);const e=M.validate(s);assert.ok(e.some(m=>re.test(m)),`expected ${re} in ${JSON.stringify(e)}`)};
  bad(ok,s=>s.version=1,/utc_sin.*need.*"version": 2/);bad(ok,s=>s.inputs.push('hour_sin'),/unknown input name.*hour_sin/);bad(ok,s=>s.inputs.push('tr16_de'),/unknown input name.*tr16_de/);bad(ok,s=>s.inputs.push('cond:known'),/unknown input name.*cond:known/);
  bad(ok,s=>s.temperature=0,/temperature/);bad(ok,s=>s.output='probs',/temperature/);bad(ok,s=>s.temperature='2',/temperature/);bad(ok,s=>s.version=3,/version must be 1 or 2/);bad(ok,s=>s.traj={n:16,step_min:-1},/step_min/);bad(ok,s=>s.hist={mode:'after'},/hist.mode/);bad(ok,s=>s.hist=[1],/hist must be an object/);
  assert.deepEqual([...M.validate({...ok,version:1,inputs:['lat','alt_ft']})],[]);assert.deepEqual([...M.validate({...ok,version:1,inputs:['lat'],temperature:2})],[],'temperature is fine in version 1');
  const eta=JSON.parse(fs.readFileSync(path.join(REPO,'site/model/eta.json'),'utf8'));assert.deepEqual([...M.validateEta(eta)],[]);
  const e2={version:2,kind:'minutes_to_land',inputs:['lat','dest_idx','utc_hour','cond:known','hist:known_60'],classes:['CDG'],output:'quantiles',quantiles:[.1,.5,.9],mean:[0,0,0,0,0],std:[1,1,1,1,1]};assert.deepEqual([...M.validateEta(e2)],[]);
  const be=(f,re)=>{const s=JSON.parse(JSON.stringify(e2));f(s);const e=M.validateEta(s);assert.ok(e.some(m=>re.test(m)),`expected ${re} in ${JSON.stringify(e)}`)};
  be(s=>s.version=1,/quantiles need|inputs must be known/);be(s=>s.quantiles=[.9,.5,.1],/ascending/);be(s=>s.quantiles=[.1,.9],/include 0.5/);be(s=>s.quantiles=[0,.5],/ascending/);be(s=>s.output='logits',/minutes" or "quantiles/);be(s=>s.inputs.push('dest_idx'),/dest_idx once/);
  be(s=>s.inputs[0]='nope',/unknown input name.*nope/);be(s=>s.std[1]=2,/dest_idx must be fed raw/);be(s=>s.inputs[3]='cond:wind',/unknown input name/);be(s=>s.inputs=['lat','utc_hour'],/dest_idx once/);
  assert.deepEqual([...M.validateEta({...e2,output:'minutes',quantiles:[.5]})],[],'Python style: output minutes with a quantile list');assert.deepEqual([...M.validateEta({...e2,inputs:['lat','dest_idx','h10_dist','age_h','origin_idx','sol_sin'],mean:[0,0,0,0,0,0],std:[1,1,1,1,1,1]})],[]);
  // version 1 eta stays strict: dest_idx last, no quantiles
  const e1={...eta};assert.ok(M.validateEta({...e1,inputs:['dest_idx',...e1.inputs.slice(0,-1)]}).length>0);assert.ok(M.validateEta({...e1,quantiles:[.5]}).some(m=>/need "version": 2/.test(m)))}},
{name:'temperature divides the logits; quantile columns are sorted, point = the 0.5 column',fn:async({assert})=>{
  const M=loadModel(),s={classes:['CDG','FRA','AMS'],output:'logits'},p=M.probs({...s,temperature:2},[2,0,-2]);[.6652,.2447,.0900].forEach((v,i)=>assert.ok(near(p[i],v,1e-3),`${i} ${p[i]}`));
  assert.ok(near(M.probs(s,[2,0,-2])[0],.8668,1e-3));assert.ok(near(M.probs({...s,temperature:1e-9},[2,0,-2])[0],1,1e-9),'a tiny temperature does not overflow');assert.ok(near(M.probs({...s,output:'probs',temperature:5},[.5,.3,.2])[0],.5,1e-9),'probs ignore it');
  const q={quantiles:[.1,.5,.9],max_minutes:120},a=M.etaOut(q,[24,17,20],'CDG');assert.deepEqual([a.lo,a.min,a.hi,a.beyond],[17,20,24,false]);
  const z=M.etaOut({quantiles:[.1,.5,.9]},[-3,-1,2],'X');assert.deepEqual([z.min,z.lo,z.hi,z.dest],[0,0,2,'X']);assert.equal(M.etaOut({quantiles:[.5],max_minutes:30},[40],'X').lo,undefined);assert.equal(M.etaOut({quantiles:[.5],max_minutes:30},[40],'X').beyond,true);
  assert.equal(M.etaOut({quantiles:[.25,.75],point_estimate_column:1},[10,30],'X').min,30)}},
{name:'python parity: dest v2 columns, landing-time history and conditions equal prep.py / prep_eta.py on hand-made tracks',fn:async({assert})=>{
  const M=loadModel(),P=JSON.parse(fs.readFileSync(path.join(HERE,'fixtures/model2/parity.json'),'utf8')),names=Object.keys(P.tracks[0].dest);let n=0;
  const fq=(nm)=>nm;
  for(const tr of P.tracks){
    const sp={version:2,inputs:names,classes:['AAA'],output:'logits',vocab:{origin:P.voc}};assert_ok(M.validate(sp));
    const x=M.features(sp,tr.fixes,{origin:tr.origin});assert.ok(x);
    names.forEach((nm,i)=>{const e=tr.dest[nm];if(e===null){assert.equal(x[i],0,`${tr.name} ${nm}: Python NaN (missing) -> 0 here`);return}assert.ok(near(x[i],e,2e-5),`${tr.name} ${nm}: js ${x[i]} python ${e}`);n++});
    const hn=Object.keys(tr.eta_hist).map(k=>'hist:'+k),es={version:2,kind:'minutes_to_land',inputs:['dest_idx',...hn],classes:['AAA'],output:'minutes',mean:new Array(13).fill(0),std:new Array(13).fill(1)};assert_ok(M.validateEta(es));
    const y=M.features(es,tr.fixes,{dest:'AAA'});hn.forEach((nm,i)=>{const e=tr.eta_hist[nm.slice(5)];assert.ok(near(y[i+1],e,2e-5),`${tr.name} ${nm}: js ${y[i+1]} python ${e}`);n++})}
  assert.ok(P.tracks[0].dest.h60_missing===0&&P.tracks[2].dest.h30_missing===1&&P.tracks[2].dest.age_h<.7&&P.tracks[3].dest.h10_missing===1,'the hand-made tracks cover known and missing cases');
  for(const c of P.cond){const got=M.condRow(c.reply,c.now);c.expect.forEach((e,i)=>{assert.ok(near(got[i],e,1e-9),`cond ${c.reply&&c.reply.icao} ${P.names[i]}: js ${got[i]} python ${e}`);n++})}
  console.log(`    compared ${n} numbers against the Python reference`)}},
];
tests.push(...tests2);
