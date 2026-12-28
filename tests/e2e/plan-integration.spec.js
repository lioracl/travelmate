const {test,expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

const dates={past:'2026-10-12',today:'2026-10-13',tomorrow:'2026-10-14',future2:'2026-10-15',future3:'2026-10-16'};
const trip= {
  id: 'qa-playwright',
  ownerId:'plan-QA-A',
  country: 'Czechia',
  city: 'Prague QA',
  start: dates.past,
  end: dates.future3,
  days: 5,
  type: 'סולו',
  budget: 1000,
  planInitialized: true,
  dayNotes: {},
  savedPlaces: [],
  activities: [
    { id: 'past-1', date: dates.past, time: '10:00', title: 'Old Town Walk', category: 'סיור', duration: 90, done: true, locationName: 'Old Town Square' },
    { id: 'today-1', date: dates.today, time: '09:30', title: 'Breakfast near Wenceslas Square', category: 'אוכל', duration: 60, done: false, locationName: 'Wenceslas Square', lat:50.082, lon:14.427 },
    { id: 'today-2', date: dates.today, time: '12:00', title: 'National Museum Visit', category: 'תרבות', duration: 120, done: false, locationName: 'National Museum, Prague' },
    { id: 'today-3', date: dates.today, time: '16:00', title: 'Charles Bridge Walk', category: 'סיור', duration: 90, done: false, locationName: 'Charles Bridge' },
    { id: 'future-1', date: dates.future2, time: '11:00', title: 'Prague Castle', category: 'אטרקציה', duration: 150, done: false, locationName: 'Prague Castle' }
  ]
};


async function open(page,baseURL,view,savedPlaces=[]){
 await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
 await seedOwnedTrip(page,{origin:baseURL,trip:{...trip,savedPlaces},foreign:{...trip,ownerId:'plan-QA-B',activities:[],savedPlaces:[]},
  instant:'2026-10-13T10:30:00Z'});
 await page.addInitScript(()=>localStorage.setItem('travelmate-theme','light'));
 await page.goto('/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:trip.ownerId,view}),{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(trip.ownerId);
 await expect(page.locator('body')).toHaveAttribute('data-trip-view',view);
}

const read=page=>page.evaluate(({id,ownerId})=>TravelMateTripStore.getTrip(id,ownerId),trip);
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2);

for(const [name,width,height] of [['phone-390',390,844],['phone-430',430,932],['tablet-768',768,1024],['desktop-1440',1440,1000]]){
 test.describe(name,()=>{
  test.use({viewport:{width,height}});

  test('Plan compact days and activity details',async({page,baseURL})=>{
   const errors=[];page.on('pageerror',error=>errors.push(String(error)));
   await open(page,baseURL,'plan',[{id:'next-direction',name:'Wenceslas Square',lat:50.082,lon:14.427}]);
   const plan=page.locator('#plan .v121-plan-native');
   const chip=d=>plan.locator('[data-wave-plan-date="'+d+'"]');
   const selected=d=>plan.locator('[data-wave-plan-day-section="'+d+'"]');
   await expect(plan.locator('[data-wave-plan-date]')).toHaveCount(5);
   await expect(chip(dates.today)).toHaveAttribute('aria-pressed','true');
   await expect(selected(dates.today)).toHaveJSProperty('open',true);
   for(const day of [dates.past,dates.tomorrow,dates.future2,dates.future3]){
    await expect(chip(day)).toHaveAttribute('aria-pressed','false');
    await expect(selected(day)).toHaveCount(0);
   }
   await chip(dates.past).click();
   await expect(selected(dates.past)).toBeVisible();
   await expect(selected(dates.past)).toContainText('Old Town Walk');
   await chip(dates.today).click();
   await expect(selected(dates.today).locator('[data-wave-activity-id]')).toHaveCount(3);
   const activity=id=>plan.locator('[data-wave-activity-id="'+id+'"]');
   const first=activity('today-1').locator('[data-wave-activity-open]');
   const second=activity('today-2').locator('[data-wave-activity-open]');
   await expect(activity('today-1').locator('.v121-plan-done')).toBeVisible();
   await first.click();
   const details=page.locator('[data-wave-screen="26"][role="dialog"]');
   await expect(details).toBeVisible();
   await expect(details.getByRole('heading',{name:'Breakfast near Wenceslas Square',exact:true})).toBeVisible();
   await expect(details.getByRole('button',{name:'דרכי הגעה',exact:true})).toBeEnabled();
   await page.keyboard.press('Escape');
   await expect(details).toHaveCount(0);
   await expect(first).toBeFocused();
   await second.click();
   await expect(details.getByRole('heading',{name:'National Museum Visit',exact:true})).toBeVisible();
   await expect(details.getByRole('heading',{name:'Breakfast near Wenceslas Square',exact:true})).toHaveCount(0);
   await page.keyboard.press('Escape');
   await chip(dates.tomorrow).click();
   await expect(selected(dates.tomorrow).locator('.v121-plan-empty')).toBeVisible();
   await expect(plan.locator('[data-wave-plan-add]:visible').first()).toBeVisible();
   expect(await noOverflow(page)).toBe(true);
   await plan.getByLabel('כלי תוכנית',{exact:true}).click();
   await plan.locator('[data-wave-plan-calendar]').click();
   const calendar=page.locator('[data-wave-screen="44"]');
   const chosen=calendar.locator('.v121-calendar-grid button').filter({hasText:/^15$/});
   await chosen.click();
   const add=calendar.getByRole('button',{name:'הוסף פעילות',exact:true});
   await add.press('Enter');
   const editor=page.locator('[data-wave-screen="27"]');
   await expect(editor.locator('[name=date]')).toHaveValue(dates.future2);
   await editor.getByRole('button',{name:'ביטול',exact:true}).click();
   await expect(chosen).toHaveAttribute('aria-pressed','true');
   await expect(calendar.locator('[data-calendar-activity="future-1"]')).toBeVisible();
   await expect(add).toBeFocused();
   await page.keyboard.press('Escape');
   await expect(calendar).toHaveCount(0);
   await expect(selected(dates.tomorrow).locator('.v121-plan-empty')).toBeVisible();
   expect(errors).toEqual([]);
  });

  test('Overview Today card is compact and reversible',async({page,baseURL})=>{
   await open(page,baseURL,'overview');
   const brief=page.locator('[data-screen06-today-brief]');
   const next=page.locator('[data-overview-next]');
   await expect(brief).toBeVisible();
   await expect(next.locator('[data-overview-next-title]')).toHaveText('National Museum Visit');
   const toggle=brief.locator('[data-readiness-open]');
   const details=page.locator('[data-readiness]');
   await expect(toggle).toHaveAttribute('aria-haspopup','dialog');
   await expect(details).toBeHidden();
   await toggle.click();
   await expect(details).toBeVisible();
   await expect(details.locator('[data-readiness-list]')).toContainText('תוכנית בסיסית');
   const close=details.locator('[data-readiness-close]');
   const dialogLinks=details.locator('a[href]');
   const refreshBrief=()=>page.evaluate(()=>document.dispatchEvent(new Event('travelmate:today-minute')));
   await expect(close).toBeFocused();
   await page.keyboard.press('Tab');
   await expect(dialogLinks.first()).toBeFocused();
   await page.keyboard.press('Shift+Tab');
   await expect(close).toBeFocused();
   await page.keyboard.press('Shift+Tab');
   await expect(dialogLinks.last()).toBeFocused();
   await page.keyboard.press('Tab');
   await expect(close).toBeFocused();
   await refreshBrief();
   await close.click();
   await expect(details).toBeHidden();
   await expect(toggle).toBeFocused();
   await page.keyboard.press('Enter');
   await expect(details).toBeVisible();
   await expect(close).toBeFocused();
   await refreshBrief();
   await page.keyboard.press('Escape');
   await expect(details).toBeHidden();
   await expect(toggle).toBeFocused();
   await refreshBrief();
   await expect(toggle).toBeFocused();
   await next.click();
   await expect(page.locator('body')).toHaveAttribute('data-trip-view','plan');
   await expect(page.locator('#plan [data-wave-plan-date="'+dates.today+'"]')).toHaveAttribute('aria-pressed','true');
   await expect(page.locator('#plan [data-wave-activity-id="today-2"]')).toBeVisible();
   expect(await noOverflow(page)).toBe(true);
  });

  test('Saved Places has a complete save-to-Plan lifecycle',async({page,baseURL})=>{
   const savedPlaces=[
    {id:'saved-only-1',name:'Saved Cafe',category:'בית קפה',description:'Saved for later',date:'',time:'10:00',lat:'50.081',lon:'14.425',imageResolutionVersion:3},
    {id:'scheduled-1',name:'Scheduled Museum',category:'מוזיאון',description:'Already planned',date:dates.today,time:'15:00',lat:'50.079',lon:'14.430',imageResolutionVersion:3}];
   page.on('dialog',dialog=>dialog.accept());
   await open(page,baseURL,'places',savedPlaces);
   await page.locator('#places .p40 [data-p40-key="screen-12"]:visible').first().click();
   const shelf=page.locator('.p40[data-wave-screen="12"]');
   const tabs=shelf.getByRole('navigation',{name:'מצב המקומות השמורים'});
   const tab=label=>tabs.getByRole('button',{name:label,exact:true});
   const count=n=>expect(shelf.locator('[data-p40-place-id]')).toHaveCount(n);
   const row=id=>shelf.locator('[data-p40-place-id="'+id+'"]');
   await count(2);
   await tab('בתוכנית').click();await count(1);
   await tab('שמור בלבד').click();await count(1);
   await expect(tab('שמור בלבד')).toHaveAttribute('aria-pressed','true');
   await row('saved-only-1').getByRole('button',{name:'שיבוץ בתוכנית: Saved Cafe',exact:true}).click();
   const form=page.locator('.p40[data-wave-screen="65"] form');
   await form.locator('[name=date]').fill(dates.tomorrow);
   await form.locator('[name=time]').fill('14:15');
   await form.getByRole('button',{name:'הוספה לתוכנית',exact:true}).click();
   await expect(shelf).toBeVisible();
   await tab('בתוכנית').click();await count(2);
   await expect.poll(async()=>(await read(page)).activities.find(a=>a.savedPlaceId==='saved-only-1')?.time).toBe('14:15');
   await row('scheduled-1').getByRole('button',{name:'ביטול שיבוץ',exact:true}).click();
   await count(1);
   await tab('שמור בלבד').click();await count(1);
   await row('scheduled-1').getByRole('button',{name:/הסרה מהמקומות השמורים/}).click();
   await tab('הכול').click();await count(1);
   await row('saved-only-1').getByRole('button',{name:'פתיחה בתוכנית',exact:true}).click();
   await expect(page.locator('body')).toHaveAttribute('data-trip-view','plan');
   const targetDay=page.locator('#plan [data-wave-plan-date="'+dates.tomorrow+'"]');
   const day=page.locator('#plan [data-wave-plan-day-section="'+dates.tomorrow+'"]');
   const record=(await read(page)).activities.find(a=>a.savedPlaceId==='saved-only-1');
   const target=day.locator('[data-wave-activity-id="'+record.id+'"] [data-wave-activity-open]');
   await expect(targetDay).toHaveAttribute('aria-pressed','true');
   await expect(day).toHaveJSProperty('open',true);
   await expect(target).toBeVisible();
   await expect(target).toBeFocused();
   expect(await noOverflow(page)).toBe(true);
  });
 });
}
