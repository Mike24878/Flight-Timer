/* Flight Timer: holding detector (lazy-loaded when the selected plane is near its destination). Also loads in Node for tests.
 * A plane is "holding" when, inside the last 12 minutes, it has turned a net 360 degrees or more in one direction, at roughly one
 * altitude, within 60 nm of its destination. Heading samples can be far apart (recorded data: one fix per ~75 s, live: ~8 s), so each
 * step's turn is split at the chord course between the two fixes; that keeps a 180-degree turn between two samples from reading as 0.
 * A fix name is given only when the circle's centre is within a few nm of a holding fix whose coordinates come from a source. */
(function(G){
'use strict';
const NM=3440.065,R=x=>x*Math.PI/180,D=x=>x*180/Math.PI,isN=v=>typeof v==='number'&&isFinite(v);
const gcd=(a,b)=>2*Math.asin(Math.min(1,Math.sqrt(Math.sin(R(b[1]-a[1])/2)**2+Math.cos(R(a[1]))*Math.cos(R(b[1]))*Math.sin(R(b[0]-a[0])/2)**2)))*NM;
const brg=(a,b)=>{const y=Math.sin(R(b[0]-a[0]))*Math.cos(R(b[1])),x=Math.cos(R(a[1]))*Math.sin(R(b[1]))-Math.sin(R(a[1]))*Math.cos(R(b[1]))*Math.cos(R(b[0]-a[0]));return (D(Math.atan2(y,x))+360)%360};
const sdiff=(a,b)=>((b-a+540)%360)-180;// signed shortest turn a->b, + = right
// Tuned on the owner's recorded tracks (see NOTES.md, "arrival paths"): window, net turn, altitude band, distance to the destination,
// circle size, and how close the circle must be to a sourced fix to name it.
const CFG={win:12*6e4,minTurn:360,minChord:270,altSpan:4000,maxFpm:600,minAlt:3000,maxDest:80,minDest:5,maxRad:12,fixNm:5,minSpan:4*6e4,maxGap:150e3,minGs:140,maxDisp:.4,recent:90e3,recentTurn:30};
// fixes: [{t(ms),lon,lat,alt(ft),trk(deg)}] oldest first. Signed turn from fix a to fix b (degrees).
function stepTurn(a,b){if(!isN(a.trk)||!isN(b.trk))return 0;const p=[a.lon,a.lat],q=[b.lon,b.lat];if(gcd(p,q)<.3)return sdiff(a.trk,b.trk);const c=brg(p,q);return sdiff(a.trk,c)+sdiff(c,b.trk)}
// Is the plane holding at fix i (using only fixes up to i)? Returns null or {t0,t1,turn,alt,c:[lon,lat],rad,dir}.
function at(F,i,dest,cfg){cfg=cfg||CFG;const f=F[i];if(!f||!isN(f.alt)||f.alt<cfg.minAlt)return null;
  const d=gcd([f.lon,f.lat],dest);if(d>cfg.maxDest||d<cfg.minDest)return null;
  let j=i,turn=0,lo=f.alt,hi=f.alt;
  while(j>0&&f.t-F[j-1].t<=cfg.win){const a=F[j-1],b=F[j];if(b.t-a.t>cfg.maxGap||!isN(a.alt)||a.alt<cfg.minAlt)break;turn+=stepTurn(a,b);lo=Math.min(lo,a.alt);hi=Math.max(hi,a.alt);j--;
    if(Math.abs(turn)>=cfg.minTurn&&f.t-F[j].t>=cfg.minSpan)break}
  if(Math.abs(turn)<cfg.minTurn||f.t-F[j].t<cfg.minSpan||hi-lo>cfg.altSpan||Math.abs(F[j].alt-f.alt)/((f.t-F[j].t)/6e4)>cfg.maxFpm)return null;
  // the ground track itself must go round too (reported headings alone can wobble): turn of the course between successive fixes
  let ct=0,pc=null;for(let k=j;k<i;k++){const p=[F[k].lon,F[k].lat],q=[F[k+1].lon,F[k+1].lat];if(gcd(p,q)<.3)continue;const c=brg(p,q);if(pc!=null)ct+=sdiff(pc,c);pc=c}
  if(ct*turn<=0||Math.abs(ct)<cfg.minChord)return null;
  // slow aircraft (training, survey) circle for other reasons; and after a full turn a hold comes back near where it started
  let len=0,gs=0;for(let k=j;k<=i;k++){gs+=F[k].gs||0;if(k<i)len+=gcd([F[k].lon,F[k].lat],[F[k+1].lon,F[k+1].lat])}
  if(gs/(i-j+1)<cfg.minGs||gcd([F[j].lon,F[j].lat],[f.lon,f.lat])>cfg.maxDisp*len)return null;
  // the loop's points: centre and radius (a racetrack hold is a few nm long; a vectored approach is much wider)
  let sx=0,sy=0,n=0;for(let k=j;k<=i;k++){sx+=F[k].lon;sy+=F[k].lat;n++}const c=[sx/n,sy/n];let rad=0;for(let k=j;k<=i;k++)rad=Math.max(rad,gcd(c,[F[k].lon,F[k].lat]));
  if(rad>cfg.maxRad)return null;
  return {t0:F[j].t,t1:f.t,turn,alt:Math.round((lo+hi)/2),c,rad,dir:turn>0?'R':'L'}}
// Hold state at the newest fix. Once a hold is found it is extended back over the earlier fixes that stay in the same area at the same
// height and keep turning the same way, so `since` is when the circling began. fixes: optional [{id,lat,lon}] with sourced coordinates.
function state(F,dest,fixes,cfg){cfg=cfg||CFG;const i=F.length-1,h=at(F,i,dest,cfg);if(!h)return null;
  // the window above is 12 min, so it still sees the hold for a while after the plane rolled out: report it only while it is still turning (net turn over the last ~90 s)
  let r=i;while(r>0&&F[i].t-F[r-1].t<=cfg.recent)r--;if(r===i&&i>0)r--;let rt=0;for(let m=r;m<i;m++)rt+=stepTurn(F[m],F[m+1]);if(Math.abs(rt)<cfg.recentTurn)return null;let k=F.findIndex(x=>x.t===h.t0);
  while(k>0){const a=F[k-1];if(F[k].t-a.t>cfg.maxGap||!isN(a.alt)||Math.abs(a.alt-h.alt)>cfg.altSpan||gcd([a.lon,a.lat],h.c)>h.rad+3)break;const s=stepTurn(a,F[k]);if(Math.sign(s)!==Math.sign(h.turn)&&Math.abs(s)>45)break;k--}
  const since=F[k].t,mins=(F[i].t-since)/6e4;let turnAll=0;for(let m=k;m<i;m++)turnAll+=stepTurn(F[m],F[m+1]);
  const lap=Math.abs(turnAll)>=300?mins/(Math.abs(turnAll)/360):null;// minutes per full circle, when at least most of one was seen
  let fix=null;if(Array.isArray(fixes))for(const x of fixes){if(!x||!isN(x.lat)||!isN(x.lon))continue;const dd=gcd(h.c,[x.lon,x.lat]);if(dd<=cfg.fixNm+h.rad/2&&(!fix||dd<fix.d))fix={id:x.id,d:dd}}
  return {since,mins,lap,alt:h.alt,c:h.c,rad:h.rad,dir:h.dir,turn:turnAll,fix:fix?fix.id:null}}
// Minutes to add to a straight-in arrival estimate while holding: the rest of the circle the plane is flying now.
// Back-tested in scripts/holding-backtest.mjs; app.js uses it only if the back-test showed it helps (see NOTES.md).
function extraMin(st){if(!st)return 0;const lap=st.lap||4.5,done=(Math.abs(st.turn)%360)/360;return Math.max(0,Math.min(lap,lap*(1-done)))}
const API={CFG,at,state,extraMin,stepTurn,gcd,brg,sdiff};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else G.HOLD=API;
})(typeof window!=='undefined'?window:globalThis);
