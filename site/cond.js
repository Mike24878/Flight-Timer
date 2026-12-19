/* Flight Timer: destination airport conditions (FAA NAS delays + METAR) for the last part of a flight.
 * app.js loads this file only when a tracked flight is within ~30 min or ~150 nm of its destination and the setting is on.
 * Data comes from /api/conditions (see netlify/functions/conditions.mts). Display only: the landing time is not changed.
 * Fetches at most once per airport every 5 minutes, never while the page is hidden, and starts no timers of its own:
 * app.js asks for the HTML from its existing once-a-second render. */
(function(){
'use strict';
const EVERY=5*60e3,C=new Map();// icao -> {t: last attempt, j: last good reply, busy}
function want(icao,faa){let c=C.get(icao);if(!c){c={t:0,j:null,busy:false};C.set(icao,c)}const now=Date.now();
  if(!c.busy&&!document.hidden&&now-c.t>=EVERY){c.busy=true;c.t=now;
    fetch('/api/conditions?icao='+encodeURIComponent(icao)+(faa?'&faa='+encodeURIComponent(faa):'')).then(r=>r.ok?r.json():null)
      .then(j=>{if(j&&j.icao===icao)c.j=j}).catch(()=>{}).finally(()=>{c.busy=false})}
  return c.j}
const fm=m=>m==null?'':m<60?`${m} min`:`${Math.floor(m/60)} h${m%60?' '+m%60+' min':''}`;
const FR={.25:'¼',.5:'½',.75:'¾'};
function visTxt(m,units){if(m.vis==null)return '';
  if(units===2){const km=m.vis*1.609;return m.visPlus?`${m.vis>=10?16:10}+ km`:km<5?`${Math.round(km*10)/10} km`:`${Math.round(km)} km`}
  const w=Math.floor(m.vis),f=Math.round((m.vis-w)*4)/4,fs=FR[f]||(f?String(Math.round((m.vis-w)*100)/100).slice(1):'');
  return `${w||!fs?w:''}${fs}${m.visPlus?'+':''} sm`}
function windTxt(m){if(m.wspd==null)return '';if(!m.wspd)return 'calm';
  return `${m.wdir==='VRB'?'Variable':typeof m.wdir==='number'?String(Math.round(m.wdir)).padStart(3,'0')+'°':''} ${m.wspd} kt${m.wgst?`, gusts ${m.wgst}`:''}`.trim()}
const CAT={VFR:'VFR: good visibility, high or no clouds',MVFR:'Marginal VFR: some low cloud or haze',IFR:'IFR: low cloud or poor visibility; instrument approaches',LIFR:'Low IFR: very low cloud or fog'};
// alerts that bear on an arriving airliner, most serious first: [tone, text, short text for the session line]
function alerts(nas){const out=[];if(!nas)return out;
  for(const x of nas.items)if(x.kind==='closed'){const u=x.reopen?` until ${new Date(x.reopen).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}`:'';
    out.push(['bad',`Airport closed${u}${x.daily?` (nightly ${x.daily.replace('-','–')} UTC)`:''}`,'Airport closed'+u])}
  for(const x of nas.items)if(x.kind==='gs'){const u=x.end?' until '+x.end:'';out.push(['bad',`Ground stop${u}${x.reason?' · '+x.reason:''}`,'Ground stop'+u])}
  const d=nas.arrDelay;
  if(d&&d.src==='gdp')out.push(['warn',`Arrivals delayed ~${fm(d.avg)}${d.max?` (up to ${fm(d.max)})`:''} · ground delay program`,`Arrivals ~${fm(d.avg)} late`]);
  else if(d&&d.src==='arr'){const r=d.min!=null&&d.max!=null&&d.min!==d.max?(d.max<60?d.min+'–'+fm(d.max):fm(d.min)+' – '+fm(d.max)):fm(d.max!=null?d.max:d.min);
    out.push(['warn',`Arrivals delayed ~${r}${d.trend?' · '+d.trend.toLowerCase():''}`,`Arrivals ~${r} late`])}
  return out}
// o: {icao, faa, code, where: 'flight'|'focus', units, esc}
function html(o){const j=want(o.icao,o.faa);if(!j)return '';const esc=o.esc,m=j.metar,nas=j.nas,al=alerts(nas);
  if(!m&&!nas)return '';
  const cat=m&&m.cat?`<span class="ccat c${esc(m.cat)}" title="${esc(CAT[m.cat]||'')}">${esc(m.cat)}</span>`:'';
  const wx=m?[windTxt(m)&&'Wind '+windTxt(m),visTxt(m,o.units)&&'Vis '+visTxt(m,o.units),m.ceil!=null?`Ceiling ${Math.round(m.ceil).toLocaleString()} ft`:m.vis!=null||m.wspd!=null?'No low ceiling':''].filter(Boolean):[];
  if(o.where==='focus'){
    // one or two short lines: the two most serious alerts, then the wind (the badge already sums up cloud and visibility)
    const lead=al.length?al.slice(0,2).map(a=>`<b class="${a[0]}">${esc(a[2])}</b>`).join(' · '):nas?'No FAA delays':'',w=al.length?wx.slice(0,1):wx;
    return `<div class="condl" role="note" aria-label="Conditions at ${esc(o.code)}">${cat}<span><span class="cc">${esc(o.code)}</span> ${lead}${lead&&w.length?' · ':''}${esc(w.join(' · '))}</span><button class="lnk" data-cond="off" aria-label="Hide destination conditions">Hide</button></div>`}
  const age=m&&m.obs?Math.max(0,Math.round((Date.now()-m.obs)/60e3)):null;
  const lines=al.map(a=>`<div class="cal ${a[0]}">${esc(a[1])}</div>`).join('')||(nas?'<div class="cal ok">No FAA delays reported</div>':'');
  return `<div class="card cond"><div class="hd"><h3>Arriving at ${esc(o.code)}</h3>${cat}</div>${lines}
  ${wx.length?`<div class="cmet">${esc(wx.join(' · '))}${m.wx?`<span> · ${esc(m.wx)}</span>`:''}</div>`:''}
  <div class="cft"><span>${[nas?'FAA airport status':'',m?`METAR${age!=null?age<90?`, ${age} min old`:`, ${Math.round(age/60)} h old`:''}`:''].filter(Boolean).join(' · ')}. Shown for information; the landing time doesn’t use it.</span><button class="lnk" data-cond="off">Turn off</button></div></div>`}
window.COND={html,_cache:C,peek:icao=>{const c=C.get(String(icao||'').toUpperCase());return c&&c.j||null}};// peek: the last good reply for an airport, no fetch
})();
