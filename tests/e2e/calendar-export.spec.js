const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');
const trip={
  id:'calendar-qa',city:'Prague QA',country:'Czechia',start:'2026-10-13',end:'2026-10-13',days:1,
  type:'סולו',budget:1000,planInitialized:true,dayNotes:{},savedPlaces:[
    {id:'saved-fixed',name:'מקום שמור',date:'2026-10-13',time:'15:00',scheduleMode:'reservation',address:'רחוב 1',imageResolutionVersion:3},
    {id:'saved-no-time',name:'מקום ללא שעה',date:'2026-10-13',imageResolutionVersion:3}
  ],
  activities:[
    {id:'exact',title:'סיור שלום 🌍 &?',date:'2026-10-13',time:'23:30',duration:90,scheduleMode:'booked',category:'סיור',locationName:'מוזיאון',address:'רחוב 2',notes:'PRIVATE_NOTES',description:'PRIVATE_DESCRIPTION'},
    {id:'flex',title:'גמיש',date:'2026-10-13',time:'12:00',duration:60,scheduleMode:'flexible'},
    {id:'window',title:'חלון זמן',date:'2026-10-13',time:'12:00',duration:60,scheduleMode:'window',timeWindowStart:'11:00',timeWindowEnd:'14:00'},
    {id:'missing',title:'ללא שעה',date:'2026-10-13',time:'',duration:60,scheduleMode:'fixed'}
  ]
};
async function seed(page,theme){
  await page.addInitScript(({trip,theme})=>{
    localStorage.setItem('travelmate-trips',JSON.stringify([trip]));
    localStorage.removeItem('travelmate-active-user');localStorage.setItem('travelmate-theme',theme);
    window.__calendarOpened=[];window.open=(...args)=>{window.__calendarOpened.push(args);return null};
  },{trip,theme});
  await page.goto('/trip/custom/index.html?id=calendar-qa&view=plan',{waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-calendar-export-activity]').first()).toBeAttached();
  const past=page.locator('[data-open-past-day="2026-10-13"]');if(await past.isVisible())await past.click();
}
async function openDetails(page,id='exact'){
  const row=page.locator('[data-activity-id="'+id+'"]');
  const day=row.locator('xpath=ancestor::article[contains(@class,"generated-day")]');
  if(await day.count()&&await day.evaluate(el=>el.classList.contains('day-collapsed')))await day.locator('[data-toggle-day]').click();
  await row.locator('[data-plan-details-toggle]').click();
  const trigger=row.locator('[data-calendar-export-activity]');
  await expect(trigger).toBeVisible();const box=await trigger.boundingBox();expect(box.height).toBeGreaterThanOrEqual(44);expect(box.width).toBeGreaterThanOrEqual(44);await trigger.focus();await page.keyboard.press('Enter');
  return trigger;
}
async function downloadIcs(page){
  const promise=page.waitForEvent('download');
  await page.locator('dialog [data-calendar-ics]').click();
  const download=await promise;expect(download.suggestedFilename()).toBe('travelmate-calendar.ics');
  return fs.readFileSync(await download.path(),'utf8').replace(/\r\n /g,'');
}
const calendarOwner='calendar-shared-QA-A';

async function seedNative(page,baseURL,theme){
  const owned={...trip,ownerId:calendarOwner};
  const other={...trip,ownerId:'calendar-shared-QA-B',activities:[],savedPlaces:[]};
  await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
  await seedOwnedTrip(page,{origin:baseURL,trip:owned,foreign:other,instant:'2026-10-13T09:00:00Z'});
  await page.addInitScript(theme=>{
    localStorage.setItem('travelmate-theme',theme);
    window.__calendarOpened=[];
    window.open=(...args)=>{window.__calendarOpened.push(args);return null;};
  },theme);
  await page.goto('/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:calendarOwner,view:'plan'}),{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(calendarOwner);
  await expect(page.locator('#plan [data-wave-activity-id="exact"] [data-wave-activity-open]')).toBeVisible();
}

function storedTrip(page){
  return page.evaluate(owner=>localStorage.getItem('travelmate-trips-user:'+owner),calendarOwner);
}

async function touchTarget(control){
  // The live owner projection may replace the row between the visibility and geometry checks.
  // Measure a real visible node and keep both original 44 px thresholds.
  await expect.poll(async()=>{
    const box=await control.boundingBox();
    return box?Math.min(box.width,box.height):0;
  }).toBeGreaterThanOrEqual(44);
}

async function openNativeDetails(page){
  const trigger=page.locator('#plan [data-wave-activity-id="exact"] [data-wave-activity-open]');
  await expect(trigger).toBeVisible();
  await touchTarget(trigger);
  await trigger.focus();
  await page.keyboard.press('Enter');
  return trigger;
}

async function downloadNativeIcs(page,button){
  const receiving=page.waitForEvent('download');
  await button.click();
  const download=await receiving;
  expect(download.suggestedFilename()).toBe('travelmate-calendar.ics');
  return fs.readFileSync(await download.path(),'utf8').replace(/\r\n /g,'');
}

for(const width of [360,390,430])for(const theme of ['light','dark']){
  test.describe(width+' RTL '+theme,()=>{
    test.use({viewport:{width,height:844}});
    test('details calendar Google and ICS; focus, touch, privacy, no automatic provider request',async({page,baseURL},testInfo)=>{
      const requests=[],errors=[];
      page.on('request',request=>{if(/^https:\/\/(?:calendar\.google\.com|www\.googleapis\.com|accounts\.google\.com)\//i.test(request.url()))requests.push(request.url());});
      page.on('pageerror',error=>errors.push(error.message));
      await seedNative(page,baseURL,theme);
      await expect.poll(()=>storedTrip(page)).toContain('PRIVATE_NOTES');
      const before=await storedTrip(page);
      const trigger=await openNativeDetails(page);
      const dialog=page.locator('[data-wave-screen="26"]');
      const icsButton=dialog.locator('[data-wave-single-ics]');
      const google=dialog.locator('[data-wave-single-google]');
      const launch=dialog.getByRole('button',{name:'פתיחה מפורשת ב-Google Calendar',exact:true});
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('dir','rtl');
      await expect(dialog.getByRole('button',{name:'חזרה לתוכנית',exact:true})).toBeFocused();
      await expect(icsButton).toBeEnabled();
      await expect(dialog).toContainText('יש לבדוק את אזור הזמן ביומן לפני ייבוא.');
      expect(await page.evaluate(()=>window.__calendarOpened)).toEqual([]);
      expect(requests).toEqual([]);
      for(const button of [icsButton,google]){
        await touchTarget(button);
      }
      for(let index=0;index<5;index++){
        await page.keyboard.press('Tab');
        expect(await dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
      }
      await page.screenshot({path:testInfo.outputPath('calendar-'+theme+'-'+width+'.png')});
      const ics=await downloadNativeIcs(page,icsButton);
      expect(ics).toContain('DTSTART:20261013T233000\r\nDTEND:20261014T010000');
      expect(ics).toContain('SUMMARY:סיור שלום 🌍 &?');
      expect(ics).not.toMatch(/PRIVATE|TZID|VTIMEZONE/);
      expect(requests).toEqual([]);
      await expect(launch).toBeHidden();
      await google.click();
      expect(await page.evaluate(()=>window.__calendarOpened)).toEqual([]);
      await launch.click();
      const opened=await page.evaluate(()=>window.__calendarOpened);
      expect(opened).toHaveLength(1);
      const url=new URL(opened[0][0]);
      expect(url.origin).toBe('https://calendar.google.com');
      expect(url.searchParams.get('text')).toBe(trip.activities[0].title);
      expect(url.searchParams.get('dates')).toBe('20261013T233000/20261014T010000');
      expect(url.searchParams.get('details')).toBe('TravelMate');
      expect(url.href).not.toContain('PRIVATE');
      expect(opened[0][2]).toBe('noopener,noreferrer');
      expect(requests).toEqual([]);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
      expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
      expect(await storedTrip(page)).toBe(before);
      expect(errors).toEqual([]);
    });
    test('offline ICS and Google disabled; recover online without store mutation',async({page,baseURL,context})=>{
      await seedNative(page,baseURL,theme);
      await expect.poll(()=>storedTrip(page)).toContain('PRIVATE_NOTES');
      const before=await storedTrip(page);
      await context.setOffline(true);
      await openNativeDetails(page);
      const dialog=page.locator('[data-wave-screen="26"]');
      const icsButton=dialog.locator('[data-wave-single-ics]');
      const google=dialog.locator('[data-wave-single-google]');
      await expect(icsButton).toBeEnabled();
      await expect(google).toBeDisabled();
      await expect(dialog).toContainText('אינו זמין ללא רשת');
      expect(await downloadNativeIcs(page,icsButton)).toContain('BEGIN:VEVENT');
      expect(await page.evaluate(()=>window.__calendarOpened)).toEqual([]);
      await context.setOffline(false);
      await expect(google).toBeEnabled();
      await expect(dialog.getByRole('button',{name:'פתיחה מפורשת ב-Google Calendar',exact:true})).toBeHidden();
      await page.keyboard.press('Escape');
      expect(await storedTrip(page)).toBe(before);
    });
  });
}
test('saved-place calendar action reused; missing times, flexible and windows cannot export',async({page,baseURL})=>{
  await seedNative(page,baseURL,'light');
  await expect.poll(()=>storedTrip(page)).toContain('saved-no-time');
  const canonicalBefore=await storedTrip(page);
  const visits=[];
  page.on('request',request=>{if(/^https:\/\/(?:calendar\.google\.com|www\.googleapis\.com|accounts\.google\.com)\//i.test(request.url()))visits.push(request.url());});
  for(const id of ['flex','window','missing']){
    const trigger=page.locator('#plan [data-wave-activity-id="'+id+'"] [data-wave-activity-open]');
    await expect(trigger).toBeVisible();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const details=page.locator('[data-wave-screen="26"]');
    await expect(details.getByRole('status').filter({hasText:'נדרשים תאריך תקין'})).toBeVisible();
    await expect(details.locator('[data-wave-single-google]')).toBeDisabled();
    await expect(details.locator('[data-wave-single-ics]')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  await page.locator('[data-v121-dock]').getByRole('button',{name:'מקומות',exact:true}).click();
  await page.locator('#places .p40 [data-p40-key="screen-12"]:visible').first().click();
  const list=page.locator('.p40[data-wave-screen="12"]');
  const fixed=list.locator('[data-p40-place-id="saved-fixed"]');
  const noTime=list.locator('[data-p40-place-id="saved-no-time"]');
  await expect(fixed.locator('[data-wave-single-ics]')).toHaveCount(1);
  await expect(noTime.locator('[data-wave-single-ics]')).toHaveCount(1);
  await expect(fixed.locator('[data-wave-single-ics]')).toBeEnabled();
  await expect(fixed.locator('[data-wave-single-google]')).toBeEnabled();
  const ics=await downloadNativeIcs(page,fixed.locator('[data-wave-single-ics]'));
  expect(ics).toContain('SUMMARY:מקום שמור');
  expect(ics).not.toContain('מקום ללא שעה');
  await expect(noTime.locator('[data-wave-single-ics]')).toBeDisabled();
  await expect(noTime.locator('[data-wave-single-google]')).toBeDisabled();
  await expect(noTime.getByRole('status').filter({hasText:'נדרשים תאריך תקין'})).toBeVisible();
  expect(await page.evaluate(()=>window.TravelMateTripStore.getTrip('calendar-qa').savedPlaces.find(item=>item.id==='saved-no-time').time)).toBeUndefined();
  expect(await storedTrip(page)).toBe(canonicalBefore);
  expect(await page.evaluate(()=>window.__calendarOpened)).toEqual([]);
  expect(visits).toEqual([]);
});
test('browser Back dismisses export and restores activity focus',async({page,baseURL})=>{
  await seedNative(page,baseURL,'light');
  const trigger=await openNativeDetails(page);
  const dialog=page.locator('[data-wave-screen="26"]');
  await expect(dialog.locator('[data-wave-single-ics]')).toBeEnabled();
  await page.goBack();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});
test('bulk export uses same eligible minimal events and truthful confirmation',async({page,baseURL})=>{
  const ownerId='calendar-QA-A';
  const owned={...trip,ownerId};
  const other={...trip,ownerId:'calendar-QA-B',activities:[],savedPlaces:[]};
  const route='/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:ownerId,view:'plan'});
  await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
  const requests=[];
  page.on('request',request=>{if(/^https:\/\/(?:calendar\.google\.com|www\.googleapis\.com|accounts\.google\.com)\//i.test(request.url()))requests.push(request.url());});
  await seedOwnedTrip(page,{origin:baseURL,trip:owned,foreign:other,instant:'2026-10-13T09:00:00Z'});
  await page.addInitScript(()=>{window.qaCalendarOpen=[];window.open=(...args)=>{window.qaCalendarOpen.push(args);return null;};});
  await page.goto(route,{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(ownerId);
  const snapshot=()=>page.evaluate(owner=>localStorage.getItem('travelmate-trips-user:'+owner),ownerId);
  await expect.poll(snapshot).toContain('PRIVATE_NOTES');
  const before=await snapshot();
  await page.getByLabel('כלי תוכנית',{exact:true}).click();
  await page.locator('#plan [data-wave-plan-export]').click();
  const screen=page.locator('[data-wave-screen="45"]');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('אזור הזמן של הטיול אינו ידוע');
  await expect(screen).toContainText('הערות וקבצים מצורפים לא נכללים');
  await expect(screen).toContainText('שיבוצי מקומות שטרם אומתו לא נכללים בייצוא');
  await screen.locator('[data-calendar-verify]').click();
  const calendar=page.getByLabel('לוח השנה של הטיול',{exact:true});
  await calendar.getByRole('button',{name:'אימות מחדש של השיבוצים',exact:true}).click();
  await expect(calendar.locator('.v121-visit-recovery')).toHaveCount(0);
  await calendar.getByRole('button',{name:'ייצוא ליומן',exact:true}).click();
  await expect(screen.locator('.v121-calendar-export-row')).toContainText(['מקום שמור']);
  const download=screen.getByRole('button',{name:'הורדת קובץ ICS',exact:true});
  await expect(download).toBeEnabled();
  const downloadPromise=page.waitForEvent('download');
  await download.click();
  const result=await downloadPromise;
  expect(result.suggestedFilename()).toBe('travelmate-calendar.ics');
  const ics=fs.readFileSync(await result.path(),'utf8');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics).toContain('SUMMARY:מקום שמור');
  expect(ics).toContain('SUMMARY:סיור שלום 🌍 &?');
  expect(ics).not.toMatch(/PRIVATE|TZID|SUMMARY:גמיש|SUMMARY:חלון/);
  const captured=()=>page.evaluate(()=>window.qaCalendarOpen);
  expect(await captured()).toEqual([]);
  const google=screen.getByRole('button',{name:'Google Calendar',exact:true});
  const launch=screen.getByRole('button',{name:'פתיחה מפורשת ב-Google Calendar',exact:true});
  await expect(google).toBeDisabled();
  await screen.locator('[data-wave-google-event]').selectOption({label:'23:30 · סיור שלום 🌍 &?'});
  await google.click();
  expect(await captured()).toEqual([]);
  await launch.click();
  const calls=await captured();
  expect(calls).toHaveLength(1);
  const url=new URL(calls[0][0]);
  expect(url.origin).toBe('https://calendar.google.com');
  expect(url.searchParams.get('text')).toBe(trip.activities[0].title);
  expect(url.searchParams.get('dates')).toBe('20261013T233000/20261014T010000');
  expect(url.href).not.toContain('PRIVATE');
  expect(calls[0].slice(1)).toEqual(['_blank','noopener,noreferrer']);
  expect(requests).toEqual([]);
  expect(await snapshot()).toBe(before);
});
