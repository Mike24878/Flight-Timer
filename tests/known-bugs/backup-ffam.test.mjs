// KNOWN BUG (kept out of the passing suite; run with: node tests/known-bugs/run.mjs).
// The app writes ft2.fFam = [] on every start (the startup code calls filtersChanged()), and a restore only fills
// settings that are missing, so the aircraft-type filter in a backup is never restored into a fresh browser.
import {mocks,ft2} from '../flightmock.mjs';
export const tests=[{name:'restore brings back the aircraft-type filter (fFam)',fn:async({openApp,assert})=>{
  const bk={app:'flight-timer',v:1,at:Date.now(),data:{fFam:['b737','a320']}};
  const a=await openApp({...mocks([])});const {page}=a;
  try{
    await page.locator('#nav [data-v="logbook"]').click();
    await page.setInputFiles('#restore',{name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bk))});
    await page.waitForFunction(()=>/Nothing new|Restored/.test(document.getElementById('toast').textContent),null,{timeout:15000});
    const r=await page.evaluate(()=>({stored:JSON.parse(localStorage.getItem('ft2.fFam')),live:[...window.__ft.S.f.fam]}));
    assert.deepEqual(r,{stored:['b737','a320'],live:['b737','a320']});
    assert.deepEqual(a.errors,[])}finally{await a.close()}}}];
