// Model (beta): runs the owner's destination model on the selected plane. Loaded only while the setting is on.
// Files: model/dest.json + model/dest.onnx (contract v1, see model/README.md). Missing files: does nothing.
// Optional: model/eta.json + model/eta.onnx (minutes to landing, given a destination); used only when the destination model runs.
// ONNX Runtime Web comes from cdn.jsdelivr.net, pinned, and only once both files are there and dest.json is valid.
// The pure parts (feature building, checks, softmax) also run in Node for the tests (tests/model-features.test.mjs).
(G=>{
const ORT_V='1.31.1',ORT_BASE=`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_V}/dist/`,ORT_SRI='sha384-tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8';
// the input names the app can compute (MODEL_CONTRACT v1); anything else and the model is refused
const KNOWN=['lat','lon','alt_ft','gs_kt','vrate_fpm','track_now','track_avg5','turn_rate','sin_track_now','cos_track_now','sin_track_avg5','cos_track_avg5',
  'airline_idx','aircraft_type_idx','has_origin','track_avg5_missing','turn_rate_missing'];
const AL=/^[A-Z]{3}\d/,num=v=>typeof v==='number'&&isFinite(v);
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
// one named input from the columns; null = missing (fed as the mean, so 0 after scaling)
function value(n,c,info,spec){const rad=Math.PI/180;
  if(n in c)return c[n];
  if(n.startsWith('sin_')||n.startsWith('cos_')){const b=c[n.slice(4)];return b==null?null:n[0]==='s'?Math.sin(b*rad):Math.cos(b*rad)}
  if(n.endsWith('_missing'))return c[n.slice(0,-8)]==null?1:0;
  if(n==='has_origin')return info.hasOrigin?1:0;
  if(n==='dest_idx'){const j=Array.isArray(spec.classes)&&info.dest?spec.classes.indexOf(info.dest):-1;return j>=0?j:null}
  if(n==='airline_idx'||n==='aircraft_type_idx'){const v=spec.vocab&&spec.vocab[n.slice(0,-4)],k=n==='airline_idx'?String(info.cs||'').trim().slice(0,3):String(info.type||'').trim();const j=Array.isArray(v)&&k?v.indexOf(k):-1;return j>0?j:0}
  return null}
// the model's input row x (Float32Array of F), or null when no row can be made for this moment
function features(spec,fx,info={}){const c=cols(fx);if(!c)return null;const F=spec.inputs.length,x=new Float32Array(F);
  for(let j=0;j<F;j++){const v=value(spec.inputs[j],c,info,spec);x[j]=v==null||!num(v)?0:spec.mean?(v-spec.mean[j])/spec.std[j]:v}return x}
// ---------- dest.json checks ----------
function validate(s){const e=[],F=s&&Array.isArray(s.inputs)?s.inputs.length:0;
  if(!s||typeof s!=='object')return ['dest.json is not a JSON object'];
  if(s.version!==1)e.push(`version must be 1 (got ${JSON.stringify(s.version)})`);
  if(!F||!s.inputs.every(n=>typeof n==='string')||new Set(s.inputs).size!==F)e.push('inputs must be a non-empty list of unique names');
  else{const u=s.inputs.filter(n=>!KNOWN.includes(n));if(u.length)e.push(`unknown input name${u.length>1?'s':''} ${u.join(', ')}: the app can only compute ${KNOWN.join(', ')}`)}
  const C=Array.isArray(s.classes)?s.classes.length:0;
  if(!C||!s.classes.every(c=>typeof c==='string'&&/^[A-Z0-9]{3}$/.test(c))||new Set(s.classes).size!==C)e.push('classes must be a non-empty list of unique 3-letter IATA codes');
  if(s.output!=='logits'&&s.output!=='probs')e.push('output must be "logits" or "probs"');
  if(('mean' in s)!==('std' in s))e.push('give both mean and std, or neither');
  for(const k of ['mean','std'])if(k in s&&!(Array.isArray(s[k])&&s[k].length===F&&s[k].every(num)))e.push(`${k} must be ${F} finite numbers, one per input`);
  if(Array.isArray(s.std)&&s.std.some(v=>!(v>0)))e.push('every std must be above 0');
  if(s.vocab!=null){if(typeof s.vocab!=='object')e.push('vocab must be an object');else for(const k of ['airline','aircraft_type'])if(k in s.vocab&&!(Array.isArray(s.vocab[k])&&s.vocab[k].every(v=>typeof v==='string')))e.push(`vocab.${k} must be a list of strings`)}
  return e}
// eta.json checks: the destination inputs plus dest_idx last (raw: mean 0, std 1), output "minutes"
function validateEta(s){if(!s||typeof s!=='object')return ['eta.json is not a JSON object'];const e=[],F=Array.isArray(s.inputs)?s.inputs.length:0;
  if(s.version!==1||s.kind!=='minutes_to_land')e.push('version must be 1 and kind "minutes_to_land"');
  if(!F||s.inputs[F-1]!=='dest_idx'||s.inputs.slice(0,-1).some(n=>!KNOWN.includes(n)))e.push('inputs must be known input names followed by dest_idx');
  if(!Array.isArray(s.classes)||!s.classes.length)e.push('classes must list the destination airports');
  if(s.output!=='minutes')e.push('output must be "minutes"');
  for(const k of ['mean','std'])if(!(Array.isArray(s[k])&&s[k].length===F&&s[k].every(num)))e.push(`${k} must be ${F} finite numbers`);
  if(Array.isArray(s.std)&&s.std.some(v=>!(v>0)))e.push('every std must be above 0');
  if(F&&Array.isArray(s.mean)&&(s.mean[F-1]!==0||s.std[F-1]!==1))e.push('dest_idx must be fed raw (mean 0, std 1)');
  return e}
// output row -> probabilities (softmax for logits; probs are only renormalised), then the k best
function probs(spec,y){const a=Array.from(y);if(spec.output==='logits'){const m=Math.max(...a);for(let i=0;i<a.length;i++)a[i]=Math.exp(a[i]-m)}let s=0;for(const v of a)s+=v;return a.map(v=>s>0?v/s:0)}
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
  const o=await eSess.run({x:new G.ort.Tensor('float32',x,[1,x.length])}),y=o[eSess.outputNames[0]],m=y&&y.data&&y.data[0];
  return num(m)?{min:Math.max(0,m),dest:d,beyond:eSpec.max_minutes!=null&&m>eSpec.max_minutes}:null}
async function run1(fx,info){const s=await ensure();if(s!=='ready')return {state:s};
  if(info.cs!=null&&!AL.test(String(info.cs).trim()))return {state:'skip',why:'airline'};
  const x=features(spec,fx,info);if(!x)return {state:'skip',why:'air'};
  const ort=G.ort,o=await sess.run({x:new ort.Tensor('float32',x,[1,x.length])}),y=o[sess.outputNames[0]];
  if(!y||y.dims.length!==2||y.dims[1]!==spec.classes.length){say(`refused model/dest.onnx: its output has shape [${y&&y.dims}] but dest.json lists ${spec.classes.length} classes.`);sess.release?.();sess=null;st='bad';return {state:'bad'}}
  const tp=top(spec,y.data,3);let eta=null;try{eta=await eta1(fx,info,info.dest&&eSpec&&eSpec.classes.includes(info.dest)?info.dest:tp[0].code)}catch(e){say('landing-time run failed:',e&&e.message||e)}
  if(eta)eta.from=eta.dest===info.dest?'route':'model';return {state:'ok',top:tp,eta}}
// one run at a time; a fix that arrives meanwhile replaces any waiting one (the newest wins)
function fix(fx,info,cb){next={fx,info,cb};if(busy)return busy;busy=(async()=>{while(next){const j=next;next=null;let r;try{r=await run1(j.fx,j.info)}catch(e){say('run failed:',e&&e.message||e);r={state:'error'}}try{j.cb(r)}catch(e){}}busy=null})();return busy}
// setting off: drop the session (and look for the files again next time)
function stop(){gen++;next=null;try{sess&&sess.release&&sess.release();eSess&&eSess.release&&eSess.release()}catch(e){}sess=null;spec=null;eSess=null;eSpec=null;st=null;loadP=null}
G.MODEL={KNOWN,thin,cols,features,validate,validateEta,probs,top,fix,stop,state:()=>st,ORT_V};
})(typeof window!=='undefined'?window:globalThis);
