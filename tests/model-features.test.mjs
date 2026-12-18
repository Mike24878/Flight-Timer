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
  bad(s=>s.inputs[3]='hour_sin',/unknown input name.*hour_sin/);bad(s=>s.version=2,/version/);bad(s=>s.mean.pop(),/mean must be 13/);bad(s=>s.std[0]=0,/std must be above 0/);
  bad(s=>s.classes[0]='cdg',/IATA/);bad(s=>s.classes[1]=s.classes[0],/unique/);bad(s=>s.output='softmax',/output/);bad(s=>delete s.std,/both mean and std/);bad(s=>s.inputs.push('lat'),/unique names/);
  // features for the course model: 13 numbers, all finite
  const x=M.features(course,[{t:0,lat:48,lon:2,alt:9000,gs:250,trk:90,rate:-1500}],{});assert.equal(x.length,13);assert.ok(Array.from(x).every(Number.isFinite))}},
{name:'outputs: softmax for logits, renormalised probs, top 3',fn:async({assert})=>{
  const M=loadModel(),s={classes:['CDG','FRA','AMS','LHR'],output:'logits'};
  const t=M.top(s,new Float32Array([2,0,-2,-50]));assert.deepEqual([...t.map(x=>x.code)],['CDG','FRA','AMS']);assert.ok(Math.abs(t[0].p-.8668)<1e-3&&Math.abs(t[1].p-.1173)<1e-3);
  const p=M.top({...s,output:'probs'},[.1,.2,.4,.1]);assert.deepEqual([...p.map(x=>x.code)],['AMS','FRA','CDG']);assert.ok(Math.abs(p[0].p-.5)<1e-9);
  assert.ok(Math.abs(M.probs(s,[1000,1000,0,0])[0]-.5)<1e-9,'no overflow on big logits')}},
];
