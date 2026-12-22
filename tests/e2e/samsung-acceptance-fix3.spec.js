const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');
const {openOwned,ownerTrip}=require('./tm98-v121-fixtures.cjs');
test.use({serviceWorkers:'block'});
test.beforeEach(async({page})=>{await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());});
const fixture=fs.readFileSync('trip/custom/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
async function notifications(page,shared=true){
 await page.route('**/notification-device.html',r=>r.fulfill({contentType:'text/html',body:fixture}));await page.goto('/notification-device.html');
 await page.evaluate(shared=>{
  document.body.classList.add('tm-new-design');document.body.dataset.tripKind='custom';document.body.dataset.tripView='overview';
  document.documentElement.dataset.nativeShell='android';document.documentElement.style.setProperty('--safe-area-inset-top','32px');document.documentElement.style.setProperty('--safe-area-inset-bottom','48px');
  window.qa={members:shared?[{user_id:'A',role:'owner'},{user_id:'B',role:'editor'}]:[{user_id:'A',role:'owner'}],events:[],reads:0,auth:null,realtime:null};
  window.travelMateTripReady=Promise.resolve({id:'qa',ownerId:'A'});
  let actor='A',generation=1,signIn={user:{id:actor}};
  const createLease=()=>actor?Object.freeze({lineage:'qa-notification-'+generation,actor,generation,expiresAt:Date.now()+60000}):null;
  let lease=createLease();
  const scope=(owner,trip)=>{if(owner!=='A'||trip!=='qa')throw Error('NOTIFICATION_FIXTURE_SCOPE');};
  window.TravelMateCloud={
   getSession:async()=>signIn,
   onAuthChange:cb=>{qa.auth=(event,session)=>{signIn=session;actor=session?.user.id;generation++;lease=createLease();cb(event,session);};},
   currentUserId:()=>actor,currentIdentityGeneration:()=>generation,currentSessionLease:()=>lease,
   listTripMembers:async(owner,trip)=>{scope(owner,trip);return qa.members;},
   listTripChangeEvents:async(owner,trip)=>{scope(owner,trip);qa.reads++;return qa.events;},
   getTripChangeReadState:async(owner,trip)=>{scope(owner,trip);return {last_read_event_id:0};},
   subscribeToTripChangeEvents:async(owner,trip,cb)=>{scope(owner,trip);qa.realtime=cb;return ()=>{};}
  };
 },shared);await page.addScriptTag({url:'/assets/trip-change-notifications.js'});await expect.poll(()=>page.evaluate(()=>typeof qa.auth)).toBe('function');
}
for(const width of [360,390,430])for(const height of [844,568])
test('notification real chrome toggle and close '+width+'x'+height,async({page,baseURL})=>{
 await page.setViewportSize({width,height});
 const trip={id:'fix3-notifications',ownerId:'fix3-QA-A',city:'Rome QA',country:'Italy',start:'2026-10-10',end:'2026-10-12',
   days:3,planInitialized:true,activities:[],savedPlaces:[],expenses:[]};
 await seedOwnedTrip(page,{origin:baseURL,trip,foreign:{...trip,ownerId:'fix3-QA-B'},
   instant:'2026-10-10T09:00:00Z',notificationMemberId:'fix3-QA-editor'});
 await page.addInitScript(()=>{
  document.addEventListener('DOMContentLoaded',()=>{
   document.documentElement.dataset.nativeShell='android';
   document.documentElement.style.setProperty('--safe-area-inset-top','32px');
   document.documentElement.style.setProperty('--safe-area-inset-bottom','48px');
  });
 });
 await page.goto('/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:trip.ownerId,view:'plan'}),{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(trip.ownerId);
 const header=page.locator('#plan .v121-plan-native .v121-plan-heading');
 const bell=header.locator('.trip-notification-mobile'),panel=page.locator('.trip-notification-panel[data-wave-screen="49"]');
 const close=panel.locator('[data-trip-notification-close]');
 await expect(bell).toBeVisible();
 await bell.click();
 await expect(panel).toBeVisible();
 await expect(close).toBeFocused();
 await close.click({trial:true});
 const geo=await close.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return {width:r.width,height:r.height,top:r.top,bottom:r.bottom,viewport:innerHeight,
    hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
 });
 expect(geo.width).toBeGreaterThanOrEqual(44);
 expect(geo.height).toBeGreaterThanOrEqual(44);
 expect(geo.top).toBeGreaterThanOrEqual(32);
 expect(geo.bottom).toBeLessThanOrEqual(geo.viewport-48);
 expect(geo.hit).toBe(true);
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await expect(bell).toBeFocused();
 await bell.click();
 await expect(panel).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>tm98NotificationReadCount())).toBeGreaterThanOrEqual(3);
 const reads=await page.evaluate(()=>tm98NotificationReadCount());
 await page.evaluate(()=>dispatchEvent(new Event('travelmate:sync-restored')));
 await expect.poll(()=>page.evaluate(()=>tm98NotificationReadCount())).toBeGreaterThan(reads);
 await expect(panel).toBeVisible();
 await close.click();
 await expect(panel).toBeHidden();
 await expect(bell).toBeFocused();
 await bell.click();
 await expect(panel).toBeVisible();
 await page.screenshot({path:test.info().outputPath('notification-chrome.png')});
});
test('zero has no badge DOM; exact count, account/logout and reconnect isolate state',async({page,context})=>{
 await notifications(page);await expect(page.locator('[data-trip-notification-badge]')).toHaveCount(0);
 await page.evaluate(()=>{qa.events=Array.from({length:101},(_,i)=>({id:i+1,actor_user_id:'B',entity_type:'activity'}));dispatchEvent(new Event('travelmate:sync-restored'));});
 await expect(page.locator('.trip-notification-mobile [data-trip-notification-badge]')).toHaveText('101');
 await context.setOffline(true);await page.evaluate(()=>qa.auth('SIGNED_IN',{user:{id:'C'}}));await expect(page.locator('[data-trip-notification-badge]')).toHaveCount(0);
 await expect(page.locator('.trip-notification-mobile')).toBeHidden();await page.evaluate(()=>{qa.members=[{user_id:'C'}];qa.events=[];});await context.setOffline(false);await expect(page.locator('.trip-notification-mobile')).toBeHidden();
 await page.locator('.trip-notification-mobile').evaluate(el=>el.click());await expect(page.locator('.trip-notification-panel')).toBeHidden();
 await page.evaluate(()=>qa.auth('SIGNED_OUT',null));await expect(page.locator('[data-trip-notification-badge]')).toHaveCount(0);
});
for(const width of [360,390,430])test('actual plan activity and saved place labels and one reviews action '+width,async({page,baseURL})=>{
 await page.setViewportSize({width,height:844});
 const common={date:'2026-10-13',time:'12:00',duration:60,category:'attraction',address:'QA address',description:'QA description',imageResolutionVersion:3};
 const activityRating='https://maps.google.com/?q=qa-activity';
 const placeRating='https://maps.google.com/?q=qa-place';
 const trip={id:'qa-device-owned',ownerId:'fix3-device-QA-A',country:'Israel',city:'QA',start:common.date,end:common.date,
  days:1,planInitialized:true,activities:[{...common,id:'a1',title:'QA Activity',savedPlaceId:'p1',ratingsUrl:activityRating}],
  expenses:[],savedPlaces:[{...common,id:'p1',name:'QA Place',linkedActivityId:'a1',ratingsUrl:placeRating}]};
 await openOwned(page,baseURL,{trip,view:'plan',canonicalRead:true});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentSessionLease()?.actor)).toBe(trip.ownerId);
 await expect.poll(async()=>(await ownerTrip(page,trip)).activities[0].ratingsUrl).toBe(activityRating);
 await expect.poll(()=>page.evaluate(()=>window.TravelMatePlanner?.context()?.trip.activities.find(row=>row.id==='a1')?.ratingsUrl)).toBe(activityRating);
 await page.locator('#plan .v121-plan-native [data-wave-activity-id="a1"] [data-wave-activity-open]').click();
 const activity=page.locator('[data-wave-screen="26"]');
 await expect(activity).toBeVisible();
 await expect(activity).not.toContainText('attraction');
 const primary=activity.getByRole('link',{name:/ציונים וביקורות/,includeHidden:true});
 await expect(primary).toHaveCount(1);
 await expect(primary).toBeVisible();
 await expect(primary).toHaveAttribute('href',activityRating);
 await expect(primary).toHaveAttribute('rel',/noopener/);
 await page.keyboard.press('Escape');
 await page.locator('[data-v121-dock]').getByRole('button',{name:'מקומות',exact:true}).click();
 await page.locator('#places .p40 [data-p40-key="screen-12"]:visible').first().click();
 await page.locator('[data-p40-place-id="p1"]').getByRole('button',{name:'פרטי QA Place',exact:true}).click();
 const saved=page.locator('.p40[data-wave-screen="11"]');
 await expect(saved).toContainText('אטרקציה');
 await expect(saved).not.toContainText('attraction');
 await saved.getByRole('button',{name:'ביקורות ומקומות נוספים',exact:true}).click();
 const source=saved.getByRole('link',{name:'ביקורות באתר המקור',exact:true,includeHidden:true});
 await expect(source).toHaveCount(1);
 await expect(source).toBeVisible();
 await expect(source).toHaveAttribute('href',placeRating);
 await expect(source).toHaveAttribute('rel',/noopener/);
 const canonical=await ownerTrip(page,trip);
 expect([canonical.activities[0].category,canonical.savedPlaces[0].category]).toEqual(['attraction','attraction']);
});
