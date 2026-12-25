const {test,expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');
test.use({serviceWorkers:'block'});

const trip={id:'native-profile-qa',ownerId:'native-profile-A',city:'Rome QA',country:'Italy',start:'2026-10-10',end:'2026-10-12',
  days:3,planInitialized:true,activities:[],savedPlaces:[],expenses:[]};
const profile={display_name:'דנה ישראלי'};

for(const width of [360,390,430])for(const theme of ['light','dark'])
test('native header avatar '+width+' '+theme,async({page,baseURL})=>{
 await page.setViewportSize({width,height:568});
 await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
 await seedOwnedTrip(page,{origin:baseURL,trip,foreign:{...trip,ownerId:'native-profile-B'},
   instant:'2026-10-10T09:00:00Z',notificationMemberId:'native-profile-member',profileMetadata:profile});
 await page.addInitScript(theme=>{
  localStorage.setItem('travelmate-theme',theme);
  document.addEventListener('DOMContentLoaded',()=>{
   document.documentElement.dataset.nativeShell='android';
   document.documentElement.style.setProperty('--safe-area-inset-top','32px');
   document.documentElement.style.setProperty('--safe-area-inset-bottom','24px');
  });
 },theme);
 await page.goto('/trip/custom/index.html?'+new URLSearchParams({id:trip.id,owner:trip.ownerId,view:'plan'}),{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(trip.ownerId);
 const header=page.locator('#plan .v121-plan-native .v121-plan-heading');
 const avatar=header.locator('[data-trip-profile-avatar]');
 const bell=header.locator('.trip-notification-mobile');
 await expect(header).toBeVisible();
 await expect(page.locator('.mobile-header')).toBeHidden();
 await expect(avatar).toContainText('די');
 await expect(avatar).toHaveAccessibleName(/פרופיל/);
 await expect(bell).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--tm-shell-header-height').trim())).not.toBe('');
 const rects=await header.evaluate(header=>[...header.querySelectorAll('a,button,summary')]
   .filter(node=>node.getClientRects().length&&getComputedStyle(node).visibility==='visible')
   .map(node=>({name:node.getAttribute('aria-label')||node.textContent.trim(),...node.getBoundingClientRect().toJSON()})));
 for(const r of rects){expect(r.y,r.name).toBeGreaterThanOrEqual(32);expect(r.x,r.name).toBeGreaterThanOrEqual(0);expect(r.right,r.name).toBeLessThanOrEqual(width);expect(r.width,r.name).toBeGreaterThanOrEqual(44);}
 for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){
  const a=rects[i],b=rects[j];
  expect(a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y||b.bottom<=a.y,a.name+' overlaps '+b.name).toBe(true);
 }
 const panel=page.locator('.trip-notification-panel');
 await bell.click();await expect(panel).toBeVisible();
 await page.keyboard.press('Escape');await expect(panel).toBeHidden();
 await expect(bell).toBeFocused();
 await bell.click();
 await panel.locator('[data-trip-notification-close]').click();
 await expect(panel).toBeHidden();
 await expect(bell).toBeFocused();
 await expect(page.locator('[data-trip-notification-badge]')).toHaveCount(0);
 await page.evaluate(({id,profile})=>{
  dispatchEvent(new CustomEvent('travelmate:profile-change',{detail:{user:{id,
   user_metadata:{...profile,avatar_url:location.origin+'/assets/icons/travelmate-192.png'}}}}));
 },{id:trip.ownerId,profile});
 await expect(avatar.locator('.has-image')).toHaveCount(1);
 await expect(avatar.locator('[data-trip-profile-avatar-image]')).toHaveCSS('background-size','cover');
 await page.screenshot({path:test.info().outputPath('native-header.png')});
});
