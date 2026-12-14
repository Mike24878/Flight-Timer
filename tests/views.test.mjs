// Every main section opens without a page error, on desktop and phone, with live traffic flowing.
import {FLEET,mocks,ft2} from './flightmock.mjs';
export const tests=['desktop','phone'].map(viewport=>({name:`all sections open without page errors (${viewport})`,timeout:120000,fn:async({openApp,assert})=>{
  const a=await openApp({...mocks(FLEET()),viewport,storage:ft2({view:{c:[-95,40],z:4}})});const {page}=a;
  try{
    await page.locator('#list [data-hex]').first().waitFor({state:'attached',timeout:30000});
    for(const v of ['saved','logbook','study','home']){await page.locator(`#nav [data-v="${v}"]`).click();await page.waitForFunction(v=>window.__ft.S.view===v,v,{timeout:10000});await page.waitForTimeout(600)}
    assert.ok(await page.evaluate(()=>window.__ft.S.planes.size>=4),'the fleet is on the map');
    assert.deepEqual(a.errors,[])}finally{await a.close()}}}));
