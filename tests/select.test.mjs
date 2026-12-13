// Plane selection and the session countdown, with /api/traffic and /api/world serving a realistic moving fleet.
import {FLEET,mocks,ft2} from './flightmock.mjs';
const secs=t=>{const m=/^(?:(\d+):)?(\d\d):(\d\d) · ORD→SFO$/.exec(t);return m?(+(m[1]||0))*3600+(+m[2])*60+(+m[3]):null};
export const tests=[
{name:'list shows the live fleet; selecting a plane shows its route and arrival',timeout:120000,fn:async({openApp,assert,shot})=>{
  const fleet=FLEET(),m=mocks(fleet);
  const a=await openApp({...m,storage:ft2({view:{c:[-95,40],z:4}})});const {page}=a;
  try{
    const row=page.locator('#list [data-hex="a1b2c3"]');await row.waitFor({state:'visible',timeout:30000});
    const txt=await page.locator('#list').innerText();assert.match(txt,/Chicago to San Francisco|UAL1234|United/,'list row for UAL1234');
    await row.click();
    await page.waitForFunction(()=>window.__ft.S.sel==='a1b2c3'&&window.__ft.S.route&&window.__ft.S.eta,null,{timeout:20000});
    const r=await page.evaluate(()=>{const S=window.__ft.S;return {o:S.route.o.code,d:S.route.d.code,view:S.view,left:(S.eta-Date.now())/6e4}});
    assert.deepEqual([r.o,r.d,r.view],['ORD','SFO','flight']);
    assert.ok(r.left>90&&r.left<240,`ETA ${r.left.toFixed(1)} min is not plausible for ~1,050 nm at 460 kt`);
    assert.equal(await page.locator('#fTitle').innerText(),'Chicago to San Francisco');
    assert.match(await page.locator('#fBanner').innerText(),/^Lands in \d+h \d\dm/);
    assert.match(await page.locator('#fKick').innerText(),/UA 1234/);
    assert.match(await page.locator('#fStart').innerText(),/^Board · \d+h \d\dm of focus$/);
    await shot(page,'select-flight');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
{name:'boarding starts a countdown that ticks down every second',timeout:120000,fn:async({openApp,assert,shot})=>{
  const fleet=FLEET(),m=mocks(fleet);
  const a=await openApp({...m,storage:ft2({view:{c:[-95,40],z:4},chime:false})});const {page}=a;
  try{
    await page.locator('#list [data-hex="a1b2c3"]').click({timeout:30000});
    await page.waitForFunction(()=>window.__ft.S.route&&window.__ft.S.eta,null,{timeout:20000});
    await page.waitForFunction(()=>!document.getElementById('fStart').disabled,null,{timeout:10000});
    await page.locator('#fStart').click();
    await page.waitForFunction(()=>window.__ft.S.view==='focus'&&/ · ORD→SFO$/.test(document.title),null,{timeout:10000});
    const t1=await page.title(),s1=secs(t1);assert.ok(s1!=null,`countdown title "${t1}"`);
    const lab=await page.locator('#xT').getAttribute('aria-label');assert.match(lab,/until landing$/);
    assert.match(await page.locator('#xSub').innerText(),/until touchdown in San Francisco/);
    await page.waitForTimeout(3200);
    const t2=await page.title(),s2=secs(t2);assert.ok(s2!=null,`countdown title "${t2}"`);
    assert.ok(s2<s1,`countdown did not tick down: ${t1} then ${t2}`);assert.ok(s1-s2<=30,`countdown jumped: ${t1} then ${t2}`);
    const f=await page.evaluate(()=>{const F=window.__ft.S.focus;return F&&{hex:F.hex,fn:F.fn,o:F.route.o.code,d:F.route.d.code}});
    assert.deepEqual(f,{hex:'a1b2c3',fn:'UA 1234',o:'ORD',d:'SFO'});
    await shot(page,'select-countdown');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}},
];
