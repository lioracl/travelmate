const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

async function openOwned(page,baseURL,{theme,trip,view,instant}){
  await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
  await seedOwnedTrip(page,{origin:baseURL,trip,foreign:{...trip,ownerId:'task4-QA-B',activities:[],savedPlaces:[]},instant});
  await page.addInitScript(theme=>localStorage.setItem('travelmate-theme',theme),theme);
  await page.goto('/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:trip.ownerId,view}),{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(trip.ownerId);
}

const ownerId='task4-QA-A';
for (const width of [360,390,430]) for (const theme of ['light','dark']) {
  test('Saved-place calendar end rolls into the next year: ' + width + ' ' + theme,async({page,baseURL})=>{
    await page.setViewportSize({width,height:844});
    const trip={id:'qa-task4-calendar',ownerId,country:'Italy',city:'Rome QA',start:'2026-12-31',end:'2027-01-01',
      days:2,planInitialized:true,activities:[],expenses:[],dayNotes:{},savedPlaces:[
        {id:'overnight',name:'QA late visit',date:'2026-12-31',time:'23:30',lat:41.9,lon:12.5,imageResolutionVersion:3}]};
    const errors=[];page.on('pageerror',error=>errors.push(String(error)));
    await openOwned(page,baseURL,{theme,trip,view:'places',instant:'2026-12-31T09:00:00Z'});
    await page.locator('#places .p40 [data-p40-key="screen-12"]:visible').first().click();
    const row=page.locator('.p40[data-wave-screen="12"] [data-p40-place-id="overnight"]');
    const link=row.locator('[data-wave-single-ics]');
    await expect(link).toHaveCount(1);
    await expect(link).toBeVisible();
    await expect(link).toBeEnabled();
    const receiving=page.waitForEvent('download');
    await link.click();
    const ics=fs.readFileSync(await (await receiving).path(),'utf8');
    expect(ics).toContain('DTSTART:20261231T233000\r\nDTEND:20270101T003000');
    expect(ics).toContain('SUMMARY:QA late visit');
    expect(await page.evaluate(({ownerId,id})=>TravelMateTripStore.getTrip(id,ownerId).savedPlaces[0].date,trip)).toBe('2026-12-31');
    expect(errors).toEqual([]);
  });
}

for (const width of [360,390,430]) for (const theme of ['light','dark']) {
  test('Completing a fixed activity releases timing guidance: ' + width + ' ' + theme,async({page,baseURL})=>{
    await page.setViewportSize({width,height:844});
    const trip={id:'qa-completion',ownerId,country:'Israel',city:'Tel Aviv QA',start:'2026-10-14',end:'2026-10-15',days:2,
      planInitialized:true,savedPlaces:[],expenses:[],dayNotes:{},activities:[
        {id:'first',title:'QA first booking',date:'2026-10-14',time:'12:00',duration:90,scheduleMode:'fixed',lat:32.08,lon:34.78},
        {id:'next',title:'QA next booking',date:'2026-10-14',time:'14:00',duration:60,scheduleMode:'fixed',lat:32.30,lon:34.90}]};
    const errors=[];page.on('pageerror',error=>errors.push(String(error)));
    await openOwned(page,baseURL,{theme,trip,view:'plan',instant:'2026-10-14T09:00:00Z'});
    await page.waitForFunction(()=>Boolean(window.TravelMateTripContext));
    expect(await page.evaluate(({id,ownerId})=>TravelMateTripContext.transitionAssessmentsForDate(TravelMateTripStore.getTrip(id,ownerId),'2026-10-14')['activity:next'].risk,trip)).toBe(true);
    const control=page.locator('#plan .v121-plan-native [data-wave-activity-id="first"] .v121-plan-done');
    await expect(control).toBeVisible();
    await control.click();
    await expect.poll(()=>page.evaluate(({id,ownerId})=>TravelMateTripStore.getTrip(id,ownerId).activities[0].done,trip)).toBe(true);
    expect(await page.evaluate(({id,ownerId})=>Object.keys(TravelMateTripContext.transitionAssessmentsForDate(TravelMateTripStore.getTrip(id,ownerId),'2026-10-14')),trip)).toEqual([]);
    expect(await page.evaluate(({id,ownerId})=>TravelMateTripContext.nextFixedActivity(TravelMateTripStore.getTrip(id,ownerId),new Date('2026-10-14T12:00:00')).record.id,trip)).toBe('next');
    expect(await page.evaluate(({id,ownerId})=>TravelMateTripContext.freeTimeWindowsForDate(TravelMateTripStore.getTrip(id,ownerId),'2026-10-14',{startTime:'12:00',endTime:'16:00'})[0].durationMinutes,trip)).toBe(120);
    await page.reload({waitUntil:'domcontentloaded'});
    await expect.poll(()=>page.evaluate(({id,ownerId})=>window.TravelMateTripStore?.getTrip(id,ownerId)?.activities[0].done,trip)).toBe(true);
    expect(errors).toEqual([]);
  });
}
