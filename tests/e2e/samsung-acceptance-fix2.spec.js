const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const {openOwned,ownerTrip}=require('./tm98-v121-fixtures.cjs');
test.use({serviceWorkers:'block'});
test.beforeEach(async({page})=>{await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());});
for(const width of [360,390,430])for(const theme of ['light','dark'])test(`public landing inset ${width} ${theme}`,async({page})=>{
 await page.setViewportSize({width,height:844});
 await page.addInitScript(theme=>{localStorage.setItem('travelmate-theme',theme);document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.setProperty('--safe-area-inset-top','32px');document.documentElement.dataset.nativeShell='android';});},theme);
 await page.goto('/');
 const home=page.locator('main.v121-home');
 const login=home.getByRole('button',{name:'כניסה לחשבון',exact:true});
 await expect(login).toBeVisible();
 await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
 const bar=await page.evaluate(()=>getComputedStyle(document.documentElement,'::before').backgroundColor);
 expect(bar).toBe(theme==='dark'?'rgb(38, 48, 51)':'rgb(244, 243, 239)');
 const box=await login.boundingBox();
 expect(box.y).toBeGreaterThanOrEqual(32);
 expect(box.height).toBeGreaterThanOrEqual(44);
 const header=await home.locator('.v121-home-header').boundingBox();
 expect(header.y).toBeGreaterThanOrEqual(32);
 await login.press('Enter');
 const account=page.locator('.cloud-account-backdrop:visible');
 await expect(account).toBeVisible();
 expect((await account.boundingBox()).y).toBeGreaterThanOrEqual(32);
});
const fixture=fs.readFileSync('trip/custom/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
async function notifications(page,shared){
 await page.route('**/notification-acceptance.html',r=>r.fulfill({contentType:'text/html',body:fixture}));
 await page.goto('/notification-acceptance.html');
 await page.evaluate(shared=>{
  document.body.dataset.tripView='overview';
  window.qa={members:shared?[{user_id:'A',role:'owner'},{user_id:'B',role:'editor'}]:[{user_id:'A',role:'owner'}],events:[],reads:0,auth:null};
  window.travelMateTripReady=Promise.resolve({id:'qa',ownerId:'A'});
  let actor='A',generation=1,signIn={user:{id:actor}};
  const getLease=()=>actor?Object.freeze({lineage:'fix2-notifications-'+generation,actor,generation,expiresAt:Date.now()+60000}):null;
  let lease=getLease();
  const scope=(owner,trip)=>{if(owner!=='A'||trip!=='qa')throw Error('NOTIFICATION_FIXTURE_SCOPE');};
  window.TravelMateCloud={
   getSession:async()=>signIn,
   onAuthChange:cb=>{qa.auth=(event,session)=>{signIn=session;actor=session?.user.id;generation++;lease=getLease();cb(event,session);};},
   currentUserId:()=>actor,currentIdentityGeneration:()=>generation,currentSessionLease:()=>lease,
   listTripMembers:async(owner,trip)=>{scope(owner,trip);return qa.members;},
   listTripChangeEvents:async(owner,trip)=>{scope(owner,trip);qa.reads++;return qa.events;},
   getTripChangeReadState:async(owner,trip)=>{scope(owner,trip);return {last_read_event_id:0};},
   subscribeToTripChangeEvents:async(owner,trip)=>{scope(owner,trip);return ()=>{};}
  };
 },shared);
 await page.addScriptTag({url:'/assets/app-shell.js'});
 await page.evaluate(()=>{
  const header=document.createElement('header');
  header.dataset.qaTripHeader='';
  document.body.prepend(header);
  TravelMateAppShell.mountTripHeader(header);
 });
 await page.addScriptTag({url:'/assets/trip-change-notifications.js'});
 await expect.poll(()=>page.evaluate(()=>typeof qa.auth)).toBe('function');
}
test('solo launcher and zero badges stay hidden, including stale clicks and reconnect',async({page,context})=>{
 await notifications(page,false);const buttons=page.locator('.trip-notification-launcher');
 for(const button of await buttons.all())await expect(button).toBeHidden();
 await buttons.first().evaluate(el=>el.click());await expect(page.locator('.trip-notification-panel')).toBeHidden();
 await context.setOffline(true);await context.setOffline(false);for(const button of await buttons.all())await expect(button).toBeHidden();
});
test('shared zero/nonzero badge and panel refresh, account switch/logout isolation',async({page,context})=>{
 await notifications(page,true);
 const button=page.locator('[data-qa-trip-header] .trip-notification-mobile');
 const panel=page.locator('.trip-notification-panel');
 await expect(button).toBeVisible();
 await expect(page.locator('[data-trip-notification-badge]')).toHaveCount(0);
 await button.click();await expect(panel).toBeVisible();
 await page.evaluate(()=>{qa.events=[{id:1,actor_user_id:'B',entity_type:'activity',action:'added',created_at:new Date().toISOString()}];dispatchEvent(new Event('travelmate:sync-restored'));});
 const badge=button.locator('[data-trip-notification-badge]');
 await expect(badge).toHaveText('1');
 await expect(badge).toBeVisible();
 await expect(panel.locator('[data-trip-change-id]')).toHaveCount(1);
 await expect(panel).toBeVisible();
 await context.setOffline(true);
 await expect(panel).toBeHidden();
 await expect(panel.locator('[data-trip-change-id]')).toHaveCount(0);
 await page.evaluate(()=>qa.auth('SIGNED_IN',{user:{id:'C'}}));
 await expect(button).toBeHidden();
 await page.evaluate(()=>{qa.members=[{user_id:'C',role:'viewer'}];qa.events=[];});
 const readsBefore=await page.evaluate(()=>qa.reads);
 await context.setOffline(false);
 await expect(page.locator('[data-trip-public-offline-notice]')).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>qa.reads)).toBeGreaterThan(readsBefore);
 await expect(button).toBeHidden();
 await expect(panel.locator('[data-trip-change-id]')).toHaveCount(0);
 await page.evaluate(()=>qa.auth('SIGNED_OUT',null));
 await expect(page.locator('[data-trip-notification-badge]')).toHaveCount(0);
 await expect(panel.locator('[data-trip-change-id]')).toHaveCount(0);
});
for(const width of [360,390,430])test(`authenticated home inset remains intact ${width}`,async({page})=>{
 await page.setViewportSize({width,height:844});
 await page.addInitScript(()=>{
  localStorage.setItem('travelmate-active-user','A');
  localStorage.setItem('travelmate-trips',JSON.stringify([{id:'qa-home',ownerId:'A',city:'QA',country:'Italy',start:'2026-10-10',end:'2026-10-12',days:3,activities:[],savedPlaces:[],expenses:[]}]));
  document.addEventListener('DOMContentLoaded',()=>{
   document.documentElement.dataset.nativeShell='android';
   document.documentElement.style.setProperty('--safe-area-inset-top','32px');
  });
 });
 await page.goto('/');
 await expect(page.locator('body')).toHaveClass(/has-cached-trips/);
 const home=page.locator('main.v121-home');
 const header=home.locator('.v121-home-header');
 await expect(header).toBeVisible();
 const geometry=await header.evaluate(node=>({top:node.getBoundingClientRect().top,bottom:node.getBoundingClientRect().bottom,
  next:node.nextElementSibling.getBoundingClientRect().top}));
 expect(geometry.top).toBeGreaterThanOrEqual(32);
 expect(geometry.next).toBeGreaterThanOrEqual(geometry.bottom);
 await home.getByRole('button',{name:'הטיולים שלי',exact:true}).click();
 await expect(home).toHaveAttribute('data-screen-id','01');
});
test('planned saved place has one canonical ratings action after detail expansion',async({page,baseURL})=>{
 await page.setViewportSize({width:390,height:844});
 const trip={id:'qa-fix2-ratings',ownerId:'fix2-QA-A',country:'Israel',city:'QA',start:'2026-10-13',end:'2026-10-13',days:1,
  planInitialized:true,activities:[],expenses:[],savedPlaces:[
   {id:'p1',name:'QA Museum',category:'attraction',description:'QA description',date:'2026-10-13',time:'12:00',ratingsUrl:'https://maps.google.com/?q=qa',imageResolutionVersion:3}]};
 await openOwned(page,baseURL,{trip,view:'plan',canonicalRead:true});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentSessionLease()?.actor)).toBe(trip.ownerId);
 const planned=page.locator('#plan .v121-plan-native [data-wave-saved-place-id="p1"]');
 await expect(planned).toContainText('אטרקציה');
 const disclosure=planned.locator('details');
 await expect(disclosure).toBeVisible();
 await disclosure.locator('summary').press('Enter');
 await expect(disclosure).toHaveAttribute('open','');
 const planLink=planned.getByRole('link',{name:'ציונים וביקורות',exact:true,includeHidden:true});
 await expect(planLink).toHaveCount(1);
 await expect(planLink).toBeVisible();
 await expect(planLink).toHaveAttribute('href','https://maps.google.com/?q=qa');
 await page.locator('[data-v121-dock]').getByRole('button',{name:'מקומות',exact:true}).click();
 await page.locator('#places .p40 [data-p40-key="screen-12"]:visible').first().click();
 const row=page.locator('.p40[data-wave-screen="12"] [data-p40-place-id="p1"]');
 await row.getByRole('button',{name:'פרטי QA Museum',exact:true}).click();
 const details=page.locator('.p40[data-wave-screen="11"]');
 await expect(details).toContainText('אטרקציה');
 await expect(details).not.toContainText('attraction');
 const more=details.getByRole('button',{name:'ביקורות ומקומות נוספים',exact:true});
 await more.click();
 const ratings=details.getByRole('link',{name:'ביקורות באתר המקור',exact:true,includeHidden:true});
 await expect(ratings).toHaveCount(1);
 await expect(ratings).toBeVisible();
 await expect(ratings).toHaveAttribute('href','https://maps.google.com/?q=qa');
 await expect(ratings).toHaveAttribute('rel','noopener noreferrer');
 expect((await ownerTrip(page,trip)).savedPlaces[0].category).toBe('attraction');
 await details.getByRole('button',{name:'חזרה למקומות השמורים',exact:true}).click();
 await expect(row.getByRole('button',{name:'פרטי QA Museum',exact:true})).toBeFocused();
 await page.locator('[data-v121-dock]').getByRole('button',{name:'תוכנית',exact:true}).click();
 const back=page.locator('#plan .v121-plan-heading').getByRole('button',{name:'חזרה לסקירת הטיול',exact:true});
 await expect(back).toBeVisible();
 const box=await back.boundingBox();
 expect(box.width).toBeGreaterThanOrEqual(44);
 expect(box.height).toBeGreaterThanOrEqual(44);
 await back.click();
 await expect(page.locator('body')).toHaveAttribute('data-trip-view','overview');
});
for(const width of [360,390,430])test(`short landing remains scrollable with full carousel ${width}`,async({page})=>{
 await page.setViewportSize({width,height:568});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');
 await page.evaluate(()=>{
  document.documentElement.style.setProperty('--safe-area-inset-top','32px');
  document.documentElement.style.setProperty('--safe-area-inset-bottom','48px');
  document.documentElement.dataset.nativeShell='android';
 });
 const login=page.locator('.v121-home').getByRole('button',{name:'כניסה לחשבון',exact:true});
 await expect(login).toBeVisible();
 const loginBox=await login.boundingBox();
 expect(loginBox.height).toBeGreaterThanOrEqual(44);expect(loginBox.y).toBeGreaterThanOrEqual(32);
 const region=page.getByRole('region',{name:'רעיונות ליעד הבא'});
 const title=region.getByRole('heading');
 await expect(title).toHaveText('רומא וטוסקנה');
 const next=region.getByRole('button',{name:'היעד הבא',exact:true});
 await next.press('Enter');
 await expect(next).toBeFocused();
 await expect(title).toHaveText('היעד הבא');
 await region.getByRole('button',{name:'היעד הקודם',exact:true}).click();
 await expect(title).toHaveText('רומא וטוסקנה');
 await expect(region.getByRole('link',{name:'לצאת לדרך'})).toHaveAttribute('href','trip/italy-2028/index.html');
 await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
 const geometry=await region.evaluate(el=>({
  slide:el.querySelector('article').getBoundingClientRect().toJSON(),
  scene:el.closest('main').getBoundingClientRect().toJSON(),
  controls:el.querySelector('.v121-home-inspiration-controls').getBoundingClientRect().toJSON(),
  dock:document.querySelector('.v121-home-dock')?.getBoundingClientRect().top ?? innerHeight
 }));
 expect(geometry.slide.bottom).toBeLessThanOrEqual(geometry.scene.bottom-48);
 expect(geometry.slide.bottom).toBeLessThanOrEqual(568-48+1);
 expect(geometry.slide.top).toBeGreaterThanOrEqual(Math.max(geometry.scene.top,0));
 expect(geometry.controls.bottom).toBeLessThanOrEqual(geometry.dock+1);
 await page.screenshot({path:test.info().outputPath('short-landing.png')});
});
