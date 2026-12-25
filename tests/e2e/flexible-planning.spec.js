const { test, expect } = require('@playwright/test');

function localDateKey(offset) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + offset));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0')
  ].join('-');
}

const {openOwned,ownerTrip}=require('./tm98-v121-fixtures.cjs');
const date='2026-10-13';
const trip={id:'qa-flexible-owned',ownerId:'flexible-QA-A',country:'Israel',city:'Tel Aviv',start:date,end:'2026-10-15',
 days:3,type:'סולו',budget:1000,planInitialized:true,dayNotes:{},savedPlaces:[],activities:[],expenses:[]};
async function openPlan(page,baseURL,doc=trip){
 await openOwned(page,baseURL,{trip:doc,view:'plan',instant:'2026-10-13T07:00:00Z'});
 await expect(page.locator('#plan .v121-plan-native')).toBeVisible();
}
const quick=page=>page.locator('#plan [data-wave-plan-add]:visible').last();
const editor=page=>page.locator('[data-wave-screen="27"] form');
const advanced=form=>form.locator('[data-activity-advanced]');
const row=(page,title)=>page.locator('#plan .v121-plan-native [data-wave-activity-id]').filter({hasText:title});
const labels={flexible:'גמיש',fixed:'שעה קבועה',window:'חלון זמן'};
async function fillActivity(form,o){
 await form.locator('[name=title]').fill(o.title);
 await form.locator('[name=time]').fill(o.time);
 await form.locator('[name=category]').selectOption('אטרקציה');
 if(o.duration)await form.locator('[name=duration]').fill(String(o.duration));
}
async function setMode(form,mode){
 if(!(await advanced(form).evaluate(node=>node.open)))await advanced(form).locator('summary').click();
 await advanced(form).getByRole('button',{name:labels[mode],exact:true}).click();
}
async function save(form){
 await form.getByRole('button',{name:'שמירת הפעילות',exact:true}).click();
 await expect(form).toBeHidden();
}
async function addActivity(page,o){
 await quick(page).click();
 const form=editor(page);
 await expect(form).toBeVisible();
 await fillActivity(form,o);
 await setMode(form,o.mode);
 if(o.mode==='window'){
  await form.locator('[name=timeWindowStart]').fill(o.windowStart);
  await form.locator('[name=timeWindowEnd]').fill(o.windowEnd);
 }
 await save(form);
}
async function edit(page,title){
 await row(page,title).locator('[data-wave-activity-open]').click();
 await page.locator('[data-wave-screen="26"]').getByRole('button',{name:'עריכת הפעילות',exact:true}).click();
 await expect(editor(page)).toBeVisible();
 return editor(page);
}
async function summary(page){
 const surface=page.locator('[data-plan-day-summary]');
 if(!(await surface.evaluate(node=>node.open)))await surface.locator('summary').click();
 return surface;
}

test.use({viewport:{width:390,height:844}});

test('Flexible, window and fixed activities persist distinct timing semantics',async({page,baseURL})=>{
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await openPlan(page,baseURL);
 await addActivity(page,{title:'Flexible Cafe',time:'10:00',mode:'flexible',duration:60});
 await addActivity(page,{title:'Window Market',time:'13:00',mode:'window',windowStart:'12:00',windowEnd:'14:00',duration:60});
 await addActivity(page,{title:'Fixed Tour A',time:'16:00',mode:'fixed',duration:90});
 await addActivity(page,{title:'Fixed Tour B',time:'16:30',mode:'fixed',duration:60});
 for(const title of ['Flexible Cafe','Window Market','Fixed Tour A','Fixed Tour B'])await expect(row(page,title)).toBeVisible();
 await expect(row(page,'Flexible Cafe')).toContainText('זמן גמיש');
 await expect(row(page,'Window Market')).toContainText('חלון זמן');
 await expect(row(page,'Window Market')).toContainText('12:00–14:00');
 await expect(row(page,'Fixed Tour A')).toContainText('זמן קבוע');
 const daily=await summary(page);
 const conflicts=daily.locator('.v121-day-summary-conflicts');
 await expect(conflicts.locator('.v121-day-summary-pair')).toHaveCount(1);
 await expect(conflicts).toContainText('Fixed Tour A');
 await expect(conflicts).toContainText('Fixed Tour B');
 await expect(conflicts).not.toContainText('Flexible Cafe');
 await expect(conflicts).not.toContainText('Window Market');
 const stored=(await ownerTrip(page,trip)).activities.map(a=>({title:a.title,mode:a.scheduleMode,start:a.timeWindowStart||'',end:a.timeWindowEnd||''}));
 expect(stored).toEqual(expect.arrayContaining([
  {title:'Flexible Cafe',mode:'flexible',start:'',end:''},
  {title:'Window Market',mode:'window',start:'12:00',end:'14:00'},
  {title:'Fixed Tour A',mode:'fixed',start:'',end:''},
  {title:'Fixed Tour B',mode:'fixed',start:'',end:''}
 ]));
 const inferred=await page.evaluate(({id,ownerId,date})=>TravelMateTripContext.dayMode(TravelMateTripStore.getTrip(id,ownerId),date),
   {id:trip.id,ownerId:trip.ownerId,date});
 expect(['balanced','scheduled']).toContain(inferred);
 await expect(page.locator('#plan .v121-plan-native').getByText(/^(יום מאוזן|יום מתוזמן)$/)).toBeVisible();
 const form=await edit(page,'Window Market');
 await expect(advanced(form).getByRole('button',{name:'חלון זמן',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(form.locator('[name=timeWindowStart]')).toBeVisible();
 await expect(form.locator('[name=timeWindowStart]')).toHaveValue('12:00');
 await expect(form.locator('[name=timeWindowEnd]')).toHaveValue('14:00');
 expect(errors).toEqual([]);
});

test('Quick Add creates a flexible activity with advanced details collapsed by default',async({page,baseURL})=>{
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await openPlan(page,baseURL);
 await quick(page).click();
 const form=editor(page);
 await expect(form).toBeVisible();
 await expect(advanced(form)).toHaveJSProperty('open',false);
 await expect(advanced(form).getByRole('button',{name:'גמיש',exact:true})).toBeHidden();
 await fillActivity(form,{title:'Quick Coffee',time:'11:15'});
 await expect(advanced(form)).toHaveJSProperty('open',false);
 await save(form);
 await expect(row(page,'Quick Coffee')).toContainText('זמן גמיש');
 const stored=(await ownerTrip(page,trip)).activities.find(a=>a.title==='Quick Coffee');
 expect(stored).toMatchObject({date,time:'11:15',category:'אטרקציה',duration:60,scheduleMode:'flexible'});
 const reopened=await edit(page,'Quick Coffee');
 await expect(advanced(reopened)).toHaveJSProperty('open',true);
 await expect(advanced(reopened).getByRole('button',{name:'גמיש',exact:true})).toHaveAttribute('aria-pressed','true');
 expect(errors).toEqual([]);
});

test('Day Mode can override and restore automatic inference',async({page,baseURL})=>{
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await openPlan(page,baseURL);
 await addActivity(page,{title:'Flexible Walk',time:'10:30',mode:'flexible',duration:60});
 const select=page.locator('#plan [data-wave-plan-day-mode]');
 const badge=label=>page.locator('#plan .v121-plan-native .v121-plan-day-mode').getByText(label,{exact:true});
 const inferred=()=>page.evaluate(({id,ownerId,date})=>TravelMateTripContext.dayMode(TravelMateTripStore.getTrip(id,ownerId),date),{id:trip.id,ownerId:trip.ownerId,date});
 await expect(select).toBeVisible();
 await expect(select).toHaveValue('auto');
 expect(await inferred()).toBe('flexible');
 await expect(badge('יום גמיש')).toBeVisible();
 await select.selectOption('scheduled');
 await expect.poll(async()=>(await ownerTrip(page,trip)).dayModes?.[date]).toBe('scheduled');
 await expect(select).toHaveValue('scheduled');
 expect(await inferred()).toBe('scheduled');
 await expect(badge('יום מתוזמן')).toBeVisible();
 await select.selectOption('auto');
 await expect.poll(async()=>Object.hasOwn((await ownerTrip(page,trip)).dayModes||{},date)).toBe(false);
 await expect(select).toHaveValue('auto');
 expect(await inferred()).toBe('flexible');
 await expect(badge('יום גמיש')).toBeVisible();
 expect(errors).toEqual([]);
});

test('Travel Time warns about an estimated transition risk without creating a hard overlap',async({page,baseURL})=>{
 const doc={...trip,id:'qa-owned-travel-time',activities:[
  {id:'fixed-a',date,time:'10:00',title:'Museum A',category:'תרבות',duration:60,scheduleMode:'fixed',lat:32.0853,lon:34.7818},
  {id:'fixed-b',date,time:'11:15',title:'Tour B',category:'סיור',duration:60,scheduleMode:'fixed',lat:32.1093,lon:34.8555}]};
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await openPlan(page,baseURL,doc);
 await expect(row(page,'Tour B')).toBeVisible();
 const daily=await summary(page);
 await expect(daily.locator('.v121-day-summary-conflicts')).toContainText('אין חפיפה מאומתת');
 const transition=()=>page.evaluate(({id,ownerId,date})=>TravelMateTripContext.transitionAssessmentsForDate(TravelMateTripStore.getTrip(id,ownerId),date)['activity:fixed-b'],
  {id:doc.id,ownerId:doc.ownerId,date});
 expect(await transition()).toMatchObject({risk:true,bufferMinutes:10});
 const advisory=row(page,'Tour B').getByText(/הערכת מעבר/);
 await expect(advisory).toBeVisible();
 await expect(advisory).toContainText('חסרות');
 await expect(page.locator('#plan .v121-plan-native').getByText('סיכון מעבר · 1',{exact:true})).toBeVisible();
 await page.locator('#plan .v121-plan-menu summary').click();
 await page.locator('#plan [data-wave-plan-smart]').click();
 const smart=page.locator('[data-wave-screen="28"]');
 await expect(smart).toBeVisible();
 await expect(smart).toContainText(/חסרות|מרווח מעבר/);
 await page.keyboard.press('Escape');
 const form=await edit(page,'Tour B');
 const buffer=form.locator('[name="arrivalBufferMinutes"]');
 await expect(buffer).toHaveValue('10');
 await buffer.selectOption('30');
 await save(form);
 expect(await transition()).toMatchObject({risk:true,bufferMinutes:30});
 await expect(advisory).toContainText('30');
 expect(errors).toEqual([]);
});

test('Fixed arrival buffer saves and reopens in Quick Add and calendar at mobile width',async({page,baseURL})=>{
 await openPlan(page,baseURL);
 await addActivity(page,{title:'Buffer Tour',time:'16:00',mode:'fixed'});
 const form=await edit(page,'Buffer Tour');
 const buffer=form.locator('[name="arrivalBufferMinutes"]');
 await expect(buffer).toHaveValue('10');
 await buffer.selectOption('30');
 await save(form);
 await edit(page,'Buffer Tour');
 await expect(buffer).toHaveValue('30');
 await save(form);
 await page.locator('#plan .v121-plan-menu summary').click();
 await page.locator('#plan [data-wave-plan-calendar]').click();
 const calendar=page.locator('[data-wave-screen="44"]');
 const event=calendar.locator('[data-calendar-activity]').filter({hasText:'Buffer Tour'});
 const entry=page.locator('[data-wave-screen="66"] [data-calendar-full-editor]');
 await event.click();
 await entry.click();
 await expect(buffer).toHaveValue('30');
 await buffer.selectOption('20');
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'יציאה ללא שמירה',exact:true}).click();
 await expect(entry).toBeFocused();
 await entry.click();
 await expect(buffer).toHaveValue('30');
 await buffer.selectOption('0');
 await save(editor(page));
 await expect(entry).toBeFocused();
 await entry.click();
 await expect(buffer).toHaveValue('0');
 await setMode(editor(page),'flexible');
 await expect(editor(page).locator('[data-arrival-buffer]')).toBeHidden();
 await save(editor(page));
 await expect.poll(async()=>(await ownerTrip(page,trip)).activities.find(a=>a.title==='Buffer Tour')?.scheduleMode).toBe('flexible');
 const saved=(await ownerTrip(page,trip)).activities.find(a=>a.title==='Buffer Tour');
 expect(saved).not.toHaveProperty('arrivalBufferMinutes');
});

test('Plan upgrades a supported transition to live routing without persisting it as actual travel', async ({ page }) => {
  const date = localDateKey(0);
  const liveTrip = {
    id: 'qa-live-plan-routing', country: 'Israel', city: 'Tel Aviv', start: date, end: localDateKey(1), days: 2,
    type: 'solo', budget: 1000, planInitialized: true, dayNotes: {}, savedPlaces: [],
    activities: [
      { id:'from', date, time:'10:00', title:'Start', category:'test', duration:60, scheduleMode:'fixed', lat:32.0853, lon:34.7818, done:false },
      { id:'to', date, time:'11:20', title:'Live Route Target', category:'test', duration:60, scheduleMode:'fixed', travelMode:'walk', arrivalBufferMinutes:10, lat:32.1093, lon:34.8555, done:false }
    ]
  };
  await page.route('**/table/v1/driving/**', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code:'Ok', durations:[[0,300],[300,0]], distances:[[0,500],[500,0]] }) });
  });
  await page.addInitScript(value => {
    localStorage.setItem('travelmate-trips', JSON.stringify([value]));
    localStorage.removeItem('travelmate-active-user');
    localStorage.setItem('travelmate-theme', 'light');
  }, liveTrip);
  await page.goto('/trip/custom/index.html?id=qa-live-plan-routing&view=plan', { waitUntil: 'domcontentloaded' });
  const row = page.locator('.planned-activity').filter({ hasText: 'Live Route Target' });
  const transition = row.locator('.tm-plan-transition');
  await expect(transition).toHaveAttribute('data-transition-source', 'live');
  await expect(row).not.toHaveClass(/tm-plan-travel-risk/);
  const saved = await page.evaluate(() => window.TravelMateTripStore.getTrip('qa-live-plan-routing').activities.find(item => item.id === 'to'));
  expect(saved).not.toHaveProperty('travelMinutesBefore');
  expect(saved).not.toHaveProperty('travelDistanceKmBefore');
  expect(saved).not.toHaveProperty('travelSourceBefore');
});

test('Plan opening-hours warns on factual OSM schedule risk without persisting derived status', async ({ page }) => {
  const date = localDateKey(0);
  const dayToken = ['Su','Mo','Tu','We','Th','Fr','Sa'][new Date(date + 'T12:00:00').getDay()];
  const trip = {
    id: 'qa-opening-hours-plan', country: 'Israel', city: 'Tel Aviv', start: date, end: localDateKey(1), days: 2,
    type: 'solo', budget: 1000, planInitialized: true, dayNotes: {}, savedPlaces: [],
    activities: [
      { id:'closed', date, time:'09:00', title:'Closed Museum', category:'museum', duration:60, scheduleMode:'fixed', openingHours:dayToken+' 12:00-13:00', done:false },
      { id:'closing', date, time:'12:30', title:'Closing Gallery', category:'museum', duration:60, scheduleMode:'fixed', openingHours:dayToken+' 12:00-13:00', done:false }
    ]
  };
  await page.addInitScript(value => {
    localStorage.setItem('travelmate-trips', JSON.stringify([value]));
    localStorage.removeItem('travelmate-active-user');
    localStorage.setItem('travelmate-theme', 'light');
  }, trip);
  await page.goto('/trip/custom/index.html?id=qa-opening-hours-plan&view=plan', { waitUntil: 'domcontentloaded' });
  const closed = page.locator('.planned-activity').filter({ hasText: 'Closed Museum' });
  const closing = page.locator('.planned-activity').filter({ hasText: 'Closing Gallery' });
  await expect(closed).toHaveAttribute('data-plan-opening-status', 'closed');
  await expect(closed.locator('.tm-plan-opening-status')).toContainText('צפוי להיות סגור בזמן ההגעה');
  await expect(closing).toHaveAttribute('data-plan-opening-status', 'closing');
  await expect(closing.locator('.tm-plan-opening-status')).toContainText('עשוי להיסגר במהלך הפעילות');
  const saved = await page.evaluate(() => window.TravelMateTripStore.getTrip('qa-opening-hours-plan').activities);
  for (const item of saved) {
    expect(item).not.toHaveProperty('openingStatus');
    expect(item).not.toHaveProperty('openingWarning');
  }
});
