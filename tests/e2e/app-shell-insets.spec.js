const {test,expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

const trip={id:'shell-qa',city:'Rome QA',country:'Italy',start:'2026-10-10',end:'2026-10-12',days:3,
  ownerId:'shell-owner',isActive:true,planInitialized:true,activities:[],savedPlaces:[],expenses:[]};
const routes=view=>'/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:trip.ownerId,view});
for(const width of [390,430])for(const theme of ['light','dark'])for(const bottom of [0,24,48])
test('shared shell '+width+' '+theme+' bottom '+bottom,async({page,baseURL})=>{
 const height=844,top=bottom?32:0;
 await page.setViewportSize({width,height});
 await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
 await page.route('https://geocoding-api.open-meteo.com/**',route=>route.fulfill({json:{results:[{name:'Rome',country:'Italy',latitude:41.9,longitude:12.5,timezone:'Europe/Rome'}]}}));
 const times=Array.from({length:24},(_,i)=>'2026-10-10T'+String(i).padStart(2,'0')+':00');
 await page.route('https://api.open-meteo.com/**',route=>route.fulfill({json:{
   hourly:{time:times,weather_code:times.map(()=>2),temperature_2m:times.map(()=>22),precipitation_probability:times.map(()=>10),wind_speed_10m:times.map(()=>12)},
   timezone_abbreviation:'CEST',current:{temperature_2m:22,apparent_temperature:21,weather_code:2,precipitation:0,wind_speed_10m:12},
   daily:{time:['2026-10-10'],weather_code:[2],temperature_2m_max:[24],temperature_2m_min:[16],precipitation_probability_max:[10],wind_speed_10m_max:[12],uv_index_max:[4]}}}));
 await seedOwnedTrip(page,{origin:baseURL,trip,foreign:{...trip,ownerId:'shell-owner-B'},instant:'2026-10-10T09:00:00Z',notificationMemberId:'shell-member'});
 await page.addInitScript(({theme,top,bottom})=>{
   localStorage.setItem('travelmate-theme',theme);
   document.addEventListener('DOMContentLoaded',()=>{
     for(const [side,n] of Object.entries({top,bottom,left:0,right:0}))
       document.documentElement.style.setProperty('--safe-area-inset-'+side,n+'px');
     document.documentElement.dataset.nativeShell='android';
   });
 },{theme,top,bottom});
 await page.goto(routes('plan'),{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(trip.ownerId);
 const header=page.locator('#plan .v121-plan-native .v121-plan-heading');
 const dock=page.locator('[data-v121-dock]:visible');
 const openMenu=dock.locator('[data-mobile-menu]');
 await expect(header).toBeVisible();
 await expect(page.locator('.mobile-header')).toBeHidden();
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 // A planner render can replace the heading between locator resolution and evaluation.
 const geometry=await page.locator('main#main-content').evaluate(main=>{
   const plan=main.querySelector('#plan .v121-plan-native');
   const heading=plan?.querySelector('.v121-plan-heading');
   if(!heading?.nextElementSibling)throw new Error('Plan shell is missing its heading or content');
   return {
     header:heading.getBoundingClientRect().toJSON(),
     body:heading.nextElementSibling.getBoundingClientRect().toJSON(),
     tail:Number.parseFloat(getComputedStyle(main).paddingBottom)+
       Number.parseFloat(getComputedStyle(plan).marginBottom)
   };
 });
 expect(geometry.header.top).toBeGreaterThanOrEqual(top);
 expect(geometry.body.top).toBeGreaterThanOrEqual(geometry.header.bottom-1);
 expect(geometry.tail).toBeGreaterThanOrEqual(72+bottom);
 const dockBox=await dock.boundingBox();
 expect(dockBox.y+dockBox.height).toBeLessThanOrEqual(height-bottom+1);
 const profile=header.locator('[data-trip-profile-avatar]');
 const notifications=header.locator('.trip-notification-mobile');
 for(const control of [profile,openMenu]){
   await expect(control).toBeVisible();
   const box=await control.boundingBox();
   expect(box.width).toBeGreaterThanOrEqual(44);
   expect(box.height).toBeGreaterThanOrEqual(44);
 }
 await openMenu.focus();
 await page.keyboard.press('Enter');
 const drawer=page.locator('.workspace>.sidebar');
 await expect(drawer).toBeVisible();
 await expect(openMenu).toHaveAttribute('aria-expanded','true');
 expect(await drawer.evaluate(node=>node.contains(document.activeElement))).toBe(true);
 await expect.poll(async()=>Math.round((await drawer.boundingBox()).x)).toBeGreaterThanOrEqual(0);
 const box=await drawer.boundingBox();
 expect(box.y).toBeGreaterThanOrEqual(top);
 expect(box.y+box.height).toBeLessThanOrEqual(height-bottom+1);
 await expect.poll(async()=>Math.round((await drawer.boundingBox()).x+(await drawer.boundingBox()).width)).toBeLessThanOrEqual(width+1);
 await page.keyboard.press('Escape');
 await expect(drawer).toBeHidden();
 await expect(openMenu).toHaveAttribute('aria-expanded','false');
 await expect(openMenu).toBeFocused();
 await expect(profile).toHaveAccessibleName(/.+/);
 await expect(notifications).toBeVisible();
 await notifications.click();
 const panel=page.locator('.trip-notification-panel');
 await expect(panel).toBeVisible();
 const close=panel.locator('[data-trip-notification-close]');
 await expect(close).toBeFocused();
 await close.click();
 await expect(panel).toBeHidden();
 await expect(notifications).toBeFocused();
 await header.getByRole('button',{name:'חזרה לסקירת הטיול',exact:true}).click();
 await expect(page.locator('body')).toHaveAttribute('data-trip-view','overview');
 await page.locator('[data-weather-top-widget]').click();
 const overlay=page.locator('#modal-weather-live');
 await expect(overlay).toBeVisible();
 const modalBox=await overlay.boundingBox();
 expect(modalBox.y).toBeGreaterThanOrEqual(top);
 expect(modalBox.y+modalBox.height).toBeLessThanOrEqual(height-bottom+1);
 await page.keyboard.press('Escape');
 await expect(overlay).toBeHidden();
 await page.screenshot({path:test.info().outputPath('overview-shell.png')});
 await page.goto('/');
 await expect(page.locator('body')).toHaveClass(/has-cached-trips/);
 const home=page.locator('main.v121-home');
 const homeHeader=home.locator('.v121-home-header');
 const homeNav=home.getByRole('navigation',{name:'ניווט ראשי'});
 await expect(page.locator('.home-sidebar')).toBeHidden();
 await expect(homeHeader).toBeVisible();
 await expect(homeNav).toBeVisible();
 const homeGeometry=await home.evaluate(main=>{
   const heading=main.querySelector('.v121-home-header');
   const homeDock=main.querySelector('.v121-home-dock');
   if(!heading?.nextElementSibling||!homeDock)throw new Error('Home shell is missing its heading, content or dock');
   return {
     header:heading.getBoundingClientRect().toJSON(), body:heading.nextElementSibling.getBoundingClientRect().toJSON(),
     dock:homeDock.getBoundingClientRect().toJSON(),
     bottomPadding:parseFloat(getComputedStyle(main).paddingBottom)
   };
 });
 expect(homeGeometry.header.y).toBeGreaterThanOrEqual(top);
 expect(homeGeometry.body.top).toBeGreaterThanOrEqual(homeGeometry.header.bottom-1);
 expect(homeGeometry.dock.bottom).toBeLessThanOrEqual(height-bottom+1);
 expect(homeGeometry.bottomPadding).toBeGreaterThanOrEqual(homeGeometry.dock.height+bottom);
 await homeNav.getByRole('button',{name:'הטיולים שלי',exact:true}).click();
 await expect(home).toHaveAttribute('data-screen-id','01');
});
test('landscape cutout protects both sides of header and scroll content',async({page})=>{
 await page.setViewportSize({width:844,height:430});await page.goto('/trip/japan-2027/index.html');
 await page.evaluate(()=>{for(const [side,n] of Object.entries({top:24,bottom:24,left:44,right:12}))document.documentElement.style.setProperty('--safe-area-inset-'+side,n+'px');});
 const header=await page.locator('.mobile-header').boundingBox();expect(header.x).toBeGreaterThanOrEqual(44);expect(header.x+header.width).toBeLessThanOrEqual(832);expect(header.y).toBeGreaterThanOrEqual(24);
 const p=await page.locator('main.content').evaluate(el=>({left:parseFloat(getComputedStyle(el).paddingLeft),right:parseFloat(getComputedStyle(el).paddingRight)}));expect(p.left).toBeGreaterThanOrEqual(44);expect(p.right).toBeGreaterThanOrEqual(12);
});
