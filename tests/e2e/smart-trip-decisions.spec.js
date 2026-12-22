const {test,expect}=require('@playwright/test');
const {openSmart}=require('./tm98-smart-flow.cjs');

for(const width of [360,390,430])for(const theme of ['light','dark'])
test(width+' RTL '+theme+' preview confirm apply bounded undo offline and keyboard',async({page,context,baseURL})=>{
 await page.setViewportSize({width,height:568});
 const flow=await openSmart(page,baseURL,theme);
 let {panel,opener}=await flow.open();
 const before=await flow.read();
 let {details,click,next}=await flow.preview(panel);
 const date=flow.trip.start;
 await expect(details).toContainText(date);
 await expect(details.getByRole('heading',{level:1})).toBeFocused();
 await page.evaluate(()=>dispatchEvent(new Event('travelmate:weather-context-change')));
 await expect(details.locator('[data-m30-new-time]')).toHaveText(next);
 expect(await flow.read()).toEqual(before);
 await click('confirm').press('Enter');
 await page.evaluate(()=>{
  document.dispatchEvent(new Event('travelmate:smart-trip-updated'));
  dispatchEvent(new Event('travelmate:weather-context-change'));
 });
 await expect(click('apply')).toBeFocused();
 expect(await flow.read()).toEqual(before);
 await context.setOffline(true);
 await click('apply').press('Enter');
 await expect.poll(async()=>(await flow.read()).activities.map(row=>row.time)).toEqual([next,'18:00']);
 await expect(click('undo')).toBeFocused();
 await click('undo').press('Enter');
 await expect.poll(async()=>(await flow.read()).activities.map(row=>row.time)).toEqual(['15:00','18:00']);
 await context.setOffline(false);
 expect(await page.evaluate(()=>qaSmartGps)).toBe(0);
 expect(flow.requests()).toBe(0);
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 if(await details.isVisible())await click('cancel').click();
 if(await panel.isVisible())await page.keyboard.press('Escape');
 ({panel,opener}=await flow.open());
 ({details,click,next}=await flow.preview(panel));
 await click('confirm').click();
 await expect(click('apply')).toBeVisible();
 const nextFixed=await page.evaluate(async({id,ownerId})=>{
  const baseline=TravelMateTripStore.getTrip(id,ownerId);
  const next={...baseline,activities:baseline.activities.map(a=>a.id==='fixed'?{...a,time:'17:15'}:a)};
  const saved=await TravelMateTripStore.saveTripFields(next,baseline,['activities'],{userId:ownerId});
  return saved.activities.find(a=>a.id==='fixed').time;
 },flow.trip);
 expect(nextFixed).toBe('17:15');
 await click('apply').click();
 await expect(details.getByRole('status')).toHaveText('התוכנית השתנתה או שיש בה שמירה ממתינה. ההצעה נשמרת לבדיקה.');
 expect((await flow.read()).activities.map(row=>row.time)).toEqual(['15:00','17:15']);
 await click('cancel').click();
 await expect(details).toBeHidden();
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await expect(opener).toBeFocused();
});
