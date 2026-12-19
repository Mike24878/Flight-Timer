// Model (beta): runs the owner's destination model on the selected plane. Loaded only while the setting is on.
// Files: model/dest.json + model/dest.onnx (contract v1 or v2, see model/README.md). Missing files: does nothing.
// Optional: model/eta.json + model/eta.onnx (minutes to landing, given a destination); used only when the destination model runs.
// ONNX Runtime Web comes from cdn.jsdelivr.net, pinned, and only once both files are there and dest.json is valid.
// The pure parts (feature building, checks, softmax) also run in Node for the tests (tests/model-features.test.mjs).
(G=>{
const ORT_V='1.31.1',ORT_BASE=`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_V}/dist/`,ORT_SRI='sha384-tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8';
// the input names the app can compute (MODEL_CONTRACT v1); anything else and the model is refused
const KNOWN=['lat','lon','alt_ft','gs_kt','vrate_fpm','track_now','track_avg5','turn_rate','sin_track_now','cos_track_now','sin_track_avg5','cos_track_avg5',
  'airline_idx','aircraft_type_idx','has_origin','track_avg5_missing','turn_rate_missing'];
// contract v2 adds (only in files with "version": 2): utc_sin utc_cos sol_sin sol_cos, h<L>_dist|sin|cos|missing, age_h, origin_idx, tr<k>_de|dn|alt|gs|sin|cos|mask;
// the landing-time model also: utc_hour, cond:<name> (14), hist:<known|north_nm|east_nm|dalt_ft>_<L> (12). Sizes/lags/tolerances come from the spec (traj, hist, age).
const AL=/^[A-Z]{3}\d/,num=v=>typeof v==='number'&&isFinite(v);
const TF=['de','dn','alt','gs','sin','cos','mask'],CN=['known','faa_known','arr_delay_avg_min/30','gdp','gdp_avg_min/60','ground_stop','closed','cat/3','cat_ifr_or_worse','wind_kt/20','gust_kt/20','log1p(ceil_ft)/10','vis_sm/10','metar_age_min/60'];
const trajS=s=>({n:16,step_min:2,fields:TF,...(s&&s.traj||{})}),histS=s=>({lags:[10,30,60],tol_min:3,mode:'before',...(s&&s.hist||{})}),ageS=s=>({gap_min:15,max_min:120,...(s&&s.age||{})});
// 0 = unknown name, 1 = contract v1 name, 2 = needs version 2 (eta: names only the landing-time model has)
function lvl(n,s,eta){if(KNOWN.includes(n))return 1;let m;if(['utc_sin','utc_cos','sol_sin','sol_cos','age_h','origin_idx'].includes(n))return 2;
  if(m=/^h(\d+)_(dist|sin|cos|missing)$/.exec(n))return histS(s).lags.includes(+m[1])?2:0;
  if(m=/^tr(\d+)_([a-z]+)$/.exec(n)){const T=trajS(s);return +m[1]<T.n&&T.fields.includes(m[2])?2:0}
  if(eta){if(n==='utc_hour')return 2;if(n.startsWith('cond:'))return CN.includes(n.slice(5))?2:0;if(m=/^hist:(known|north_nm|east_nm|dalt_ft)_(\d+)$/.exec(n))return histS(s).lags.includes(+m[2])?2:0}
  return 0}
// ---------- dataset columns, exactly as wip/model/make_dataset.mjs computes them ----------
const R=x=>x*Math.PI/180,sdiff=(a,b)=>((b-a+540)%360)-180,r1=(x,d=1)=>x==null?null:+x.toFixed(d);
// make_dataset keeps a fix only when it is more than 20 s after the previous kept one. Here we walk back from the newest
// fix, so the current fix is always the row's moment; on fixes already 20 s apart (the recorded sweeps) nothing changes.
function thin(fx){const out=[];for(let i=fx.length-1;i>=0;i--){const f=fx[i];if(!f||!num(f.t))continue;if(!out.length||f.t<out[0].t-20e3)out.unshift(f)}return out}
// fx: fixes {t (ms), lat, lon, alt (ft), gs (kt), trk (deg), rate (ft/min)}, oldest first; the last one is now.
// Returns the raw columns (null = empty in the CSV), or null when make_dataset would make no row (not airborne, no track).
function cols(fx){const F=thin(fx||[]),i=F.length-1,f=F[i];if(!f||!(f.alt>0)||f.trk==null||!num(f.lat)||!num(f.lon))return null;
  const W=[];for(let k=i;k>=0&&F[k].t>=f.t-5*60e3;k--)if(F[k].trk!=null)W.unshift(F[k]);
  let sx=0,sy=0;for(const w of W){sx+=Math.sin(R(w.trk));sy+=Math.cos(R(w.trk))}
  const avg=W.length>=2?(Math.atan2(sx,sy)*180/Math.PI+360)%360:null,dtm=(f.t-W[0].t)/6e4,turn=dtm>=1?sdiff(W[0].trk,f.trk)/dtm:null;
  return {lat:r1(f.lat,4),lon:r1(f.lon,4),alt_ft:f.alt,gs_kt:num(f.gs)?f.gs:null,vrate_fpm:f.rate||0,track_now:f.trk,track_avg5:r1(avg),turn_rate:r1(turn)}}
// the fixes of this flight leg: thinned, back to the first fix after a gap of more than age.gap_min (as prep.py's track segments)
function seg(F,gap){let i=F.length-1;while(i>0&&F[i].t-F[i-1].t<=gap*6e4)i--;return F.slice(i)}
// the fix at time tt: mode 'before' = the latest one at or before tt and at most tol min older (prep.py); 'near' = the closest within +-tol min
function at(S,tt,tol,mode){if(mode==='near'){let b=null,bd=1/0;for(const f of S){const d=Math.abs(tt-f.t);if(d<=tol*6e4&&d<bd){b=f;bd=d}}return b}
  for(let i=S.length-1;i>=0;i--)if(tt>=S[i].t)return tt-S[i].t<=tol*6e4?S[i]:null;return null}
// distance (nm) and initial bearing (deg, from a toward b), haversine as prep.py
function gcb(a,b){const p1=R(a.lat),p2=R(b.lat),dl=R(b.lon-a.lon),h=Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
  return {nm:2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))*3437.75,brg:Math.atan2(Math.sin(dl)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(dl))}}
const q4=f=>({...f,lat:r1(f.lat,4),lon:r1(f.lon,4)}),clip=(v,m)=>Math.max(-m,Math.min(m,v));
// conditions row (prep_eta.cond_features) from an /api/conditions reply j; zeros (known = 0) without one or when it is over 30 min old
function condRow(j,now){const z=new Array(14).fill(0);if(!j||typeof j!=='object'||(num(j.at)&&now-j.at>30*60e3))return z;
  const m=j.metar||{},nas=j.nas||null,it=nas&&Array.isArray(nas.items)?nas.items:[],k=x=>it.find(i=>i.kind===x),gdp=k('gdp'),n0=v=>num(v)?v:null,f=v=>v==null?0:v,
    arr=nas&&nas.arrDelay?n0(nas.arrDelay.avg):null,gs=nas?+!!k('gs'):null,gp=nas?+!!gdp:null,ga=gdp?n0(gdp.avg):null,cl=nas?+!!k('closed'):null,
    cat=typeof ({VFR:0,MVFR:1,IFR:2,LIFR:3})[m.cat]==='number'?({VFR:0,MVFR:1,IFR:2,LIFR:3})[m.cat]:null,ceil=n0(m.ceil),vis=n0(m.vis),age=num(m.obs)?Math.round(((num(j.at)?j.at:now)-m.obs)/6e4):null;
  return [1,+[arr,gs,gp,cl].some(v=>v!=null),Math.min(f(arr),90)/30,f(gp),f(ga)/60,f(gs),f(cl),cat==null?0:cat/3,+(cat!=null&&cat>=2),Math.min(f(n0(m.wspd)),60)/20,Math.min(f(n0(m.wgst)),80)/20,
    ceil==null?1:Math.log1p(ceil)/10,vis==null?1:Math.min(vis,10)/10,Math.min(f(age),120)/60]}
// the v2 inputs (undefined = not one of them). X: {f: the current fix, S: its leg, c: the columns}
function ext(n,info,spec,X){const {f,S}=X;let m;
  if(/^(utc|sol)_(sin|cos)$/.test(n)){const hr=((f.t/6e4)%1440)/60,h=n[0]==='u'?hr:((hr+X.c.lon/15)%24+24)%24,a=h*2*Math.PI/24;return n.endsWith('sin')?Math.sin(a):Math.cos(a)}
  if(n==='utc_hour')return (f.t%864e5)/3.6e6;
  if(n==='age_h'){const A=ageS(spec);return Math.min((f.t-S[0].t)/6e4,A.max_min)/60}
  if(n==='origin_idx'){const v=spec.vocab&&spec.vocab.origin,k=String(info.origin||'').trim(),j=Array.isArray(v)&&k?v.indexOf(k):-1;return j>0?j:0}
  if(m=/^h(\d+)_(dist|sin|cos|missing)$/.exec(n)){const H=histS(spec),g=at(S,f.t-m[1]*6e4,H.tol_min,H.mode);if(m[2]==='missing')return g?0:1;if(!g)return m[2]==='dist'?null:0;
    const r=gcb(q4(g),q4(f));return m[2]==='dist'?r.nm/100:m[2]==='sin'?Math.sin(r.brg):Math.cos(r.brg)}
  if(m=/^tr(\d+)_([a-z]+)$/.exec(n)){const T=trajS(spec),g=at(S,f.t-m[1]*T.step_min*6e4,T.tol_min==null?T.step_min:T.tol_min,'before');if(!g)return 0;const a=q4(g),b=q4(f);
    switch(m[2]){case 'de':return clip(sdiff(b.lon,a.lon)*Math.cos(R(b.lat))*60/100,5);case 'dn':return clip((a.lat-b.lat)*60/100,5);case 'alt':return num(g.alt)?g.alt/40000:null;case 'gs':return num(g.gs)?g.gs/500:null;
      case 'sin':return g.trk==null?null:Math.sin(R(g.trk));case 'cos':return g.trk==null?null:Math.cos(R(g.trk));case 'mask':return 1}}
  if(n.startsWith('cond:'))return (X.cond||(X.cond=condRow(info.cond,f.t)))[CN.indexOf(n.slice(5))];
  if(m=/^hist:(known|north_nm|east_nm|dalt_ft)_(\d+)$/.exec(n)){const H=histS(spec),L=+m[2],g=at(X.T,f.t-L*6e4,H.tol_min,'before');if(!g)return 0;const a=q4(g),b=q4(f);
    return m[1]==='known'?1:m[1]==='north_nm'?(b.lat-a.lat)*60/(8*L):m[1]==='east_nm'?sdiff(a.lon,b.lon)*60*Math.cos(R((b.lat+a.lat)/2))/(8*L):((f.alt||0)-(g.alt||0))/10000}}
// one named input from the columns; null = missing (fed as the mean, so 0 after scaling)
function value(n,c,info,spec,X){const rad=Math.PI/180;
  if(n in c)return c[n];
  if(X&&lvl(n,spec,true)===2){const v=ext(n,info,spec,X);if(v!==undefined)return v}
  if(n.startsWith('sin_')||n.startsWith('cos_')){const b=c[n.slice(4)];return b==null?null:n[0]==='s'?Math.sin(b*rad):Math.cos(b*rad)}
  if(n.endsWith('_missing'))return c[n.slice(0,-8)]==null?1:0;
  if(n==='has_origin')return info.hasOrigin?1:0;
  if(n==='dest_idx'){const j=Array.isArray(spec.classes)&&info.dest?spec.classes.indexOf(info.dest):-1;return j>=0?j:null}
  if(n==='airline_idx'||n==='aircraft_type_idx'){const v=spec.vocab&&spec.vocab[n.slice(0,-4)],k=n==='airline_idx'?String(info.cs||'').trim().slice(0,3):String(info.type||'').trim();const j=Array.isArray(v)&&k?v.indexOf(k):-1;return j>0?j:0}
  return null}
// the model's input row x (Float32Array of F), or null when no row can be made for this moment
function features(spec,fx,info={}){const c=cols(fx);if(!c)return null;const F=spec.inputs.length,x=new Float32Array(F),T=thin(fx).filter(f=>num(f.lat)&&num(f.lon)),X={f:T[T.length-1],T,S:seg(T,ageS(spec).gap_min),c};
  for(let j=0;j<F;j++){const v=value(spec.inputs[j],c,info,spec,X);x[j]=v==null||!num(v)?0:spec.mean?(v-spec.mean[j])/spec.std[j]:v}return x}
// ---------- dest.json checks ----------
// names the file may use: v1 names always, v2 names only with "version": 2 (eta: names only the landing-time model has too)
function namesErr(inputs,s,eta,skip){const u=[],w=[];for(const n of inputs){if(n===skip)continue;const l=lvl(n,s,eta);if(!l)u.push(n);else if(l===2&&s.version!==2)w.push(n)}const e=[];
  if(u.length)e.push(`unknown input name${u.length>1?'s':''} ${u.join(', ')}: the app can only compute ${KNOWN.join(', ')} and, in version 2 files, utc_sin, utc_cos, sol_sin, sol_cos, h<lag>_dist|sin|cos|missing, age_h, origin_idx, tr<k>_de|dn|alt|gs|sin|cos|mask${eta?', utc_hour, cond:<name>, hist:<name>_<lag>':''} (see model/README.md)`);
  if(w.length)e.push(`input${w.length>1?'s':''} ${w.join(', ')} need${w.length>1?'':'s'} "version": 2`);return e}
// the optional blocks that size the v2 inputs
function blocksErr(s){const e=[],o=k=>k in s&&(!s[k]||typeof s[k]!=='object'||Array.isArray(s[k])),pos=v=>num(v)&&v>0;
  for(const k of ['traj','hist','age'])if(o(k))e.push(k+' must be an object');
  if(!o('traj')&&s.traj){const t=s.traj;if(!(Number.isInteger(t.n)&&t.n>=1&&t.n<=64))e.push('traj.n must be a whole number from 1 to 64');if('step_min' in t&&!pos(t.step_min))e.push('traj.step_min must be above 0');if('tol_min' in t&&!pos(t.tol_min))e.push('traj.tol_min must be above 0');
    if('fields' in t&&!(Array.isArray(t.fields)&&t.fields.every(f=>TF.includes(f))))e.push('traj.fields must be a list of '+TF.join(', '))}
  if(!o('hist')&&s.hist){const h=s.hist;if('lags' in h&&!(Array.isArray(h.lags)&&h.lags.length&&h.lags.every(v=>Number.isInteger(v)&&v>0)))e.push('hist.lags must be a list of whole minutes');if('tol_min' in h&&!pos(h.tol_min))e.push('hist.tol_min must be above 0');
    if('mode' in h&&h.mode!=='before'&&h.mode!=='near')e.push('hist.mode must be "before" or "near"')}
  if(!o('age')&&s.age){const a=s.age;if('gap_min' in a&&!pos(a.gap_min))e.push('age.gap_min must be above 0');if('max_min' in a&&!pos(a.max_min))e.push('age.max_min must be above 0')}
  return e}
function validate(s){const e=[],F=s&&Array.isArray(s.inputs)?s.inputs.length:0;
  if(!s||typeof s!=='object')return ['dest.json is not a JSON object'];
  if(s.version!==1&&s.version!==2)e.push(`version must be 1 or 2 (got ${JSON.stringify(s.version)})`);
  if(!F||!s.inputs.every(n=>typeof n==='string')||new Set(s.inputs).size!==F)e.push('inputs must be a non-empty list of unique names');
  else e.push(...blocksErr(s),...namesErr(s.inputs,s,false));
  const C=Array.isArray(s.classes)?s.classes.length:0;
  if(!C||!s.classes.every(c=>typeof c==='string'&&/^[A-Z0-9]{3}$/.test(c))||new Set(s.classes).size!==C)e.push('classes must be a non-empty list of unique 3-letter IATA codes');
  if(s.output!=='logits'&&s.output!=='probs')e.push('output must be "logits" or "probs"');
  if('temperature' in s&&!(num(s.temperature)&&s.temperature>0&&s.output==='logits'))e.push('temperature must be a number above 0, and only goes with output "logits"');
  if(('mean' in s)!==('std' in s))e.push('give both mean and std, or neither');
  for(const k of ['mean','std'])if(k in s&&!(Array.isArray(s[k])&&s[k].length===F&&s[k].every(num)))e.push(`${k} must be ${F} finite numbers, one per input`);
  if(Array.isArray(s.std)&&s.std.some(v=>!(v>0)))e.push('every std must be above 0');
  if(s.vocab!=null){if(typeof s.vocab!=='object')e.push('vocab must be an object');else for(const k of ['airline','aircraft_type','origin'])if(k in s.vocab&&!(Array.isArray(s.vocab[k])&&s.vocab[k].every(v=>typeof v==='string')))e.push(`vocab.${k} must be a list of strings`)}
  return e}
// eta.json checks: version 1 = the destination inputs plus dest_idx last (raw: mean 0, std 1), output "minutes";
// version 2 = any known names with dest_idx anywhere (once), and output "minutes" or "quantiles" (quantiles: ascending list of fractions, e.g. [0.1,0.5,0.9]; the answer has one column each)
function validateEta(s){if(!s||typeof s!=='object')return ['eta.json is not a JSON object'];const e=[],F=Array.isArray(s.inputs)?s.inputs.length:0,v=s.version,di=F?s.inputs.indexOf('dest_idx'):-1;
  if((v!==1&&v!==2)||s.kind!=='minutes_to_land')e.push('version must be 1 or 2 and kind "minutes_to_land"');
  if(!F||di<0||s.inputs.lastIndexOf('dest_idx')!==di||(v!==2&&di!==F-1)||!s.inputs.every(n=>typeof n==='string'))e.push(v===2?'inputs must include dest_idx once':'inputs must be known input names followed by dest_idx');
  else if(v===2)e.push(...blocksErr(s),...namesErr(s.inputs,s,true,'dest_idx'));else if(s.inputs.slice(0,-1).some(n=>!KNOWN.includes(n)))e.push('inputs must be known input names followed by dest_idx');
  if(!Array.isArray(s.classes)||!s.classes.length)e.push('classes must list the destination airports');
  if(s.output!=='minutes'&&!(v===2&&s.output==='quantiles'))e.push(v===2?'output must be "minutes" or "quantiles"':'output must be "minutes"');
  const Q=s.quantiles;if(s.output==='quantiles'||'quantiles' in s){if(v!==2)e.push('quantiles need "version": 2');
    else if(!(Array.isArray(Q)&&Q.length>=1&&Q.length<=9&&Q.every(x=>num(x)&&x>0&&x<1)&&Q.every((x,i)=>!i||x>Q[i-1])))e.push('quantiles must be an ascending list of 1 to 9 fractions between 0 and 1');
    else if(s.output==='quantiles'&&!Q.includes(.5))e.push('quantiles must include 0.5 (the middle value shown)')}
  for(const k of ['mean','std'])if(!(Array.isArray(s[k])&&s[k].length===F&&s[k].every(num)))e.push(`${k} must be ${F} finite numbers`);
  if(Array.isArray(s.std)&&s.std.some(v=>!(v>0)))e.push('every std must be above 0');
  if(F&&di>=0&&Array.isArray(s.mean)&&Array.isArray(s.std)&&(s.mean[di]!==0||s.std[di]!==1))e.push('dest_idx must be fed raw (mean 0, std 1)');
  return e}
// output row -> probabilities (softmax for logits; probs are only renormalised), then the k best
function probs(spec,y){const a=Array.from(y);if(spec.output==='logits'){const T=spec.temperature>0?spec.temperature:1;for(let i=0;i<a.length;i++)a[i]/=T;const m=Math.max(...a);for(let i=0;i<a.length;i++)a[i]=Math.exp(a[i]-m)}let s=0;for(const v of a)s+=v;return a.map(v=>s>0?v/s:0)}
function top(spec,y,k=3){return probs(spec,y).map((p,i)=>({code:spec.classes[i],p})).sort((a,b)=>b.p-a.p).slice(0,k)}
// ---------- runtime (browser only) ----------
let st=null,spec=null,sess=null,eSpec=null,eSess=null,loadP=null,busy=null,next=null,gen=0;
const say=(...a)=>{try{console.warn('[Model (beta)]',...a)}catch(e){}};
function loadOrt(){if(G.ort)return Promise.resolve(G.ort);return new Promise((ok,no)=>{const s=document.createElement('script');s.src=ORT_BASE+'ort.wasm.min.js';s.integrity=ORT_SRI;s.crossOrigin='anonymous';
  s.onload=()=>G.ort?ok(G.ort):no(new Error('ONNX Runtime Web did not start'));s.onerror=()=>{s.remove();no(new Error('could not load ONNX Runtime Web from cdn.jsdelivr.net'))};document.head.appendChild(s)})}
// states: absent (no files: quiet), bad (refused: says why in the console), error (runtime failed), ready
function ensure(){if(loadP)return loadP;const g=gen;loadP=(async()=>{
  let r;try{r=await fetch('model/dest.json',{cache:'no-cache'})}catch(e){return st='absent'}
  const html=x=>/html/i.test(x.headers.get('content-type')||'');// a host that answers a missing file with a page
  if(!r.ok||html(r))return st='absent';let s;try{s=await r.json()}catch(e){say('dest.json is not valid JSON, so the model is not used.');return st='bad'}
  const er=validate(s);if(er.length){say('refused model/dest.json:\n- '+er.join('\n- '));return st='bad'}
  let b;try{const o=await fetch('model/dest.onnx',{cache:'no-cache'});if(!o.ok||html(o))return st='absent';b=await o.arrayBuffer()}catch(e){return st='absent'}
  try{const ort=await loadOrt();if(g!==gen)return st;ort.env.wasm.wasmPaths=ORT_BASE;ort.env.wasm.numThreads=1;
    const x=await ort.InferenceSession.create(b,{executionProviders:['wasm']});if(g!==gen){x.release?.();return st}
    if(x.inputNames.length!==1||x.inputNames[0]!=='x'||x.outputNames.length!==1){say(`refused model/dest.onnx: it needs exactly one input named x and one output (has inputs ${x.inputNames.join(', ')}; outputs ${x.outputNames.join(', ')}).`);x.release?.();return st='bad'}
    sess=x;spec=s;await ensureEta(ort,b=>b===g);return st='ready'}catch(e){say('could not start the model:',e&&e.message||e);return st='error'}})();return loadP}
// the landing-time model is optional: missing files mean no minutes, a bad file is refused with a console note
async function ensureEta(ort,live){try{const r=await fetch('model/eta.json',{cache:'no-cache'});if(!r.ok||/html/i.test(r.headers.get('content-type')||''))return;
  const s=await r.json(),er=validateEta(s);if(er.length){say('refused model/eta.json:\n- '+er.join('\n- '));return}
  const o=await fetch('model/eta.onnx',{cache:'no-cache'});if(!o.ok||/html/i.test(o.headers.get('content-type')||''))return;
  const x=await ort.InferenceSession.create(await o.arrayBuffer(),{executionProviders:['wasm']});if(!live(gen)){x.release?.();return}
  if(x.inputNames.length!==1||x.inputNames[0]!=='x'||x.outputNames.length!==1){say('refused model/eta.onnx: it needs one input named x and one output.');x.release?.();return}
  eSess=x;eSpec=s}catch(e){say('landing-time model not used:',e&&e.message||e)}}
// minutes to landing at airport code d (null when there is no landing-time model, d is unknown to it, or no row can be made)
async function eta1(fx,info,d){if(!eSess||!d||!eSpec.classes.includes(d))return null;const x=features(eSpec,fx,{...info,dest:d});if(!x)return null;
  const o=await eSess.run({x:new G.ort.Tensor('float32',x,[1,x.length])}),y=o[eSess.outputNames[0]],nq=eSpec.output==='quantiles'||eSpec.quantiles?eSpec.quantiles.length:1,Y=y&&y.data?Array.from(y.data):[];
  if(Y.length!==nq||!Y.every(num)){if(Y.length!==nq)say(`landing-time model gave ${Y.length} numbers but eta.json lists ${nq} quantiles.`);return null}
  return etaOut(eSpec,Y,d)}
// the answer from the model's output row: the point value (0.5 column, else point_estimate_column, else the only one) and, with several quantiles, the lowest and highest. Columns are sorted first (they may cross).
function etaOut(s,Y,d){const Q=s.quantiles,nq=Y.length,v=Y.slice().sort((a,b)=>a-b),i=nq===1?0:Q.includes(.5)?Q.indexOf(.5):Number.isInteger(s.point_estimate_column)?s.point_estimate_column:nq>>1,m=v[Math.min(i,nq-1)];
  return {min:Math.max(0,m),...(nq>1?{lo:Math.max(0,v[0]),hi:Math.max(0,v[nq-1])}:{}),dest:d,beyond:s.max_minutes!=null&&m>s.max_minutes}}
async function run1(fx,info){const s=await ensure();if(s!=='ready')return {state:s};
  if(info.cs!=null&&!AL.test(String(info.cs).trim()))return {state:'skip',why:'airline'};
  const x=features(spec,fx,info);if(!x)return {state:'skip',why:'air'};
  const ort=G.ort,o=await sess.run({x:new ort.Tensor('float32',x,[1,x.length])}),y=o[sess.outputNames[0]];
  if(!y||y.dims.length!==2||y.dims[1]!==spec.classes.length){say(`refused model/dest.onnx: its output has shape [${y&&y.dims}] but dest.json lists ${spec.classes.length} classes.`);sess.release?.();sess=null;st='bad';return {state:'bad'}}
  const tp=top(spec,y.data,3);let eta=null;try{eta=await eta1(fx,info,info.dest&&eSpec&&eSpec.classes.includes(info.dest)?info.dest:tp[0].code)}catch(e){say('landing-time run failed:',e&&e.message||e)}
  if(eta){eta.from=eta.dest===info.dest?'route':'model';eta.max=eSpec.max_minutes>0?eSpec.max_minutes:120}return {state:'ok',top:tp,eta}}
// one run at a time; a fix that arrives meanwhile replaces any waiting one (the newest wins)
function fix(fx,info,cb){next={fx,info,cb};if(busy)return busy;busy=(async()=>{while(next){const j=next;next=null;let r;try{r=await run1(j.fx,j.info)}catch(e){say('run failed:',e&&e.message||e);r={state:'error'}}try{j.cb(r)}catch(e){}}busy=null})();return busy}
// setting off: drop the session (and look for the files again next time)
function stop(){gen++;next=null;try{sess&&sess.release&&sess.release();eSess&&eSess.release&&eSess.release()}catch(e){}sess=null;spec=null;eSess=null;eSpec=null;st=null;loadP=null}
G.MODEL={KNOWN,lvl,condRow,etaOut,thin,cols,features,validate,validateEta,probs,top,fix,stop,state:()=>st,ORT_V};
})(typeof window!=='undefined'?window:globalThis);
