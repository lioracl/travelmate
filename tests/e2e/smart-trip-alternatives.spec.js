const {test,expect}=require('@playwright/test');
const {openSmart}=require('./tm98-smart-flow.cjs');

test('real Smart Trip alternative stays preview-only until confirm and apply, then supports undo',async({page,baseURL})=>{
 await page.setViewportSize({width:390,height:568});
 const flow=await openSmart(page,baseURL,'light');
 const {panel}=await flow.open();
 const before=await flow.read();
 const {next,click}=await flow.preview(panel);
 expect(before.activities.map(row=>row.time)).toEqual(['15:00','18:00']);
 expect(await flow.read()).toEqual(before);
 await click('confirm').click();
 await expect(click('apply')).toBeVisible();
 expect(await flow.read()).toEqual(before);
 await click('apply').click();
 await expect.poll(async()=>(await flow.read()).activities.map(row=>row.time)).toEqual([next,'18:00']);
 await click('undo').click();
 await expect.poll(async()=>(await flow.read()).activities.map(row=>row.time)).toEqual(['15:00','18:00']);
 expect(await page.evaluate(()=>qaSmartGps)).toBe(0);
 expect(flow.requests()).toBe(0);
});
