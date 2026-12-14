// KNOWN BUG (kept out of the passing suite; run with: node tests/known-bugs/run.mjs).
// A planned flight that was already seen airborne (stored up:1) and is out of feed coverage after a reload reads
// "Not in the air yet": planCheck only keeps its in-the-air state in memory (pst), and with no fix it falls back to 'wait'.
import {mocks,ft2,todayIn} from '../flightmock.mjs';
const pad=n=>String(n).padStart(2,'0'),d=new Date(),today=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
export const tests=[{name:'a planned flight seen airborne does not go back to "Not in the air yet" after a reload',fn:async({openApp,assert})=>{
  const m=mocks([],{world:false,traffic:()=>({ac:[],now:Date.now()/1000})});// the feed has no fix for it right now
  const a=await openApp({...m,storage:ft2({planned:[{id:'k3f9a1b2',fn:'UA916',cs:'UAL916',date:today,label:'',at:Date.now()-3*36e5,up:1}]})});const {page}=a;
  try{
    assert.equal(await todayIn(page),today);
    await page.locator('#nav [data-v="saved"]').click();
    await page.waitForFunction(()=>{const st=window.__ft.pst.get('k3f9a1b2');return !!(st&&st.s)},null,{timeout:20000});
    const txt=await page.locator('#plannedL .pst').first().innerText();
    assert.notEqual(txt,'Not in the air yet');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}}];
