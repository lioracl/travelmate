const {test,expect}=require('@playwright/test');
const {seedWeatherSdk}=require('./tm98-ci-legacy-sdk.cjs');
test.use({serviceWorkers:'block'}); // Deterministic component routing; offline PWA has separate regression coverage.
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../trip/custom/index.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
for(const width of [390,430,768,1440]) for(const theme of ['light','dark']) {
 test(`release Weather and notification offline boundary ${width} ${theme}`,async({page,context})=>{
  await page.setViewportSize({width,height:1000});
  await page.clock.setFixedTime(new Date('2026-10-10T12:00:00+03:00'));
  await seedWeatherSdk(page);
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  await page.route('https://geocoding-api.open-meteo.com/**',route=>route.fulfill({json:{results:[{name:'QA',country:'Italy',latitude:41.9,longitude:12.5,timezone:'Europe/Rome'}]}}));
  const times = Array.from({length:48}, (_, i) => '2026-10-' + (10 + Math.floor(i / 24)) + 'T' + String(i % 24).padStart(2, '0') + ':00');
  const hourly = {time:times, weather_code:times.map(()=>2), temperature_2m:times.map(()=>22), precipitation_probability:times.map(()=>10), wind_speed_10m:times.map(()=>12)};
  await page.route('https://api.open-meteo.com/**',route=>route.fulfill({json:{hourly, timezone_abbreviation:'CEST',current:{temperature_2m:22,apparent_temperature:21,weather_code:2,is_day:1},daily:{time:['2026-10-10','2026-10-11'],weather_code:[2,3],temperature_2m_max:[24,23],temperature_2m_min:[16,15],precipitation_probability_max:[10,20],wind_speed_10m_max:[12,10],uv_index_max:[4,3]}}}));
  await page.addInitScript(({theme})=>{
   const today=new Date().toLocaleDateString('en-CA');
   const trip={id:'release-ui',ownerId:'qa-A',city:'QA',country:'Italy',start:today,end:today,days:1,budget:1000,planInitialized:true,activities:[],savedPlaces:[],expenses:[]};
   localStorage.setItem('travelmate-trips',JSON.stringify([trip]));localStorage.setItem('travelmate-trips-user:qa-A',JSON.stringify([trip]));localStorage.setItem('travelmate-active-user','qa-A');localStorage.setItem('travelmate-theme',theme);
  },{theme});
  await page.goto('/trip/custom/index.html?id=release-ui&owner=qa-A&view=overview');
  await expect.poll(()=>page.evaluate(()=>window.TravelMateCloud?.currentUserId())).toBe('qa-A');
  await expect.poll(()=>page.evaluate(()=>window.TravelMateWeatherContext?.snapshot().ready)).toBe(true);
  const weather=page.locator('[data-weather-top-widget]');await expect(weather).toBeVisible();
  const material=await weather.evaluate(el=>({background:getComputedStyle(el).backgroundColor,insideHero:!!el.closest('.hero'),direction:getComputedStyle(document.documentElement).direction,overflow:document.documentElement.scrollWidth>innerWidth+2}));
  expect(material).toEqual({background:'rgba(0, 0, 0, 0)',insideHero:false,direction:'rtl',overflow:false});
  await page.screenshot({path:test.info().outputPath(`weather-${width}-${theme}.png`)});
  await weather.click();
  const forecast=page.locator('#modal-weather-live');await expect(forecast).toBeVisible();await expect(forecast).toHaveAttribute('role','dialog');
  const back=forecast.getByRole('button',{name:'חזרה לסקירה',exact:true});
  await expect(back).toBeFocused();
  await expect(weather).toHaveAttribute('aria-expanded','true');
  await expect(forecast.locator('[data-v121-weather29-day]')).toHaveCount(2);
  await page.keyboard.press('Shift+Tab');
  expect(await forecast.evaluate(dialog=>dialog.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
  const usingDark=theme==='dark';
  const surface=forecast.locator('.v121-weather29-card').first();
  const hero=forecast.locator('.v121-weather29-hero');
  await expect(surface).toHaveCSS('background-color',usingDark?'rgb(27, 45, 69)':'rgb(234, 245, 255)');
  await expect(surface).toHaveCSS('color',usingDark?'rgb(231, 241, 255)':'rgb(24, 55, 94)');
  await expect(hero).toHaveCSS('background-color',usingDark?'rgb(231, 241, 255)':'rgb(80, 117, 161)');
  const size=await back.boundingBox();
  expect(size.width).toBeGreaterThanOrEqual(44);
  expect(size.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
  await page.screenshot({path:test.info().outputPath('weather-expanded-'+width+'-'+theme+'.png')});
  await page.keyboard.press('Escape');
  await expect(forecast).toBeHidden();
  await expect(weather).toBeFocused();
  await expect(weather).toHaveAttribute('aria-expanded','false');
  // Component fixture: no provider access. Exercise the production notification UI with an explicit Cloud API stub.
  await page.route('**/release-notifications.html',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.goto('/release-notifications.html');
  await page.evaluate(theme=>{
   document.documentElement.dataset.theme=theme;document.body.dataset.tripView='overview';
   const events=[{id:1,actor_user_id:'qa-B',entity_type:'activity',action:'added',created_at:new Date().toISOString()}];
   let lastRead=0;window.releaseQA={events,reads:0};
   window.travelMateTripReady=Promise.resolve({id:'release-ui',ownerId:'qa-A'});
   const lease=Object.freeze({lineage:'qa-notification-A',actor:'qa-A',generation:1,expiresAt:Date.now()+60000});
   const scope=(owner,trip)=>{if(owner!=='qa-A'||trip!=='release-ui')throw Error('NOTIFICATION_FIXTURE_SCOPE');};
   window.TravelMateCloud={
    getSession:async()=>({user:{id:'qa-A'}}),onAuthChange:()=>{},
    currentUserId:()=>lease.actor,currentIdentityGeneration:()=>lease.generation,currentSessionLease:()=>lease,
    listTripChangeEvents:async(owner,trip)=>{scope(owner,trip);releaseQA.reads++;return events.slice();},
    getTripChangeReadState:async(owner,trip)=>{scope(owner,trip);return {last_read_event_id:lastRead};},
    listTripMembers:async(owner,trip)=>{scope(owner,trip);return [{user_id:'qa-A',role:'owner'},{user_id:'qa-B',role:'editor',display_name:'משתמש בדיקה'}];},
    subscribeToTripChangeEvents:async(owner,trip)=>{scope(owner,trip);return ()=>{};},
    markTripChangesRead:async(owner,trip,id)=>{scope(owner,trip);lastRead=id;return id;}
   };
  },theme);
  await page.addScriptTag({url:'/assets/app-shell.js'});
  await page.evaluate(()=>{
   const slot=document.createElement('header');
   slot.dataset.qaTripHeader='';
   document.body.prepend(slot);
   TravelMateAppShell.mountTripHeader(slot);
  });
  await page.addScriptTag({url:'/assets/trip-change-notifications.js'});
  const launcher=page.locator('[data-qa-trip-header] .trip-notification-mobile');await expect(launcher).toBeVisible();await launcher.click();
  const panel=page.locator('.trip-notification-panel');await expect(panel).toBeVisible();await expect(panel.locator('[data-trip-change-id]')).toHaveCount(1);
  await panel.locator('[data-trip-notification-read-all]').click();await expect.poll(()=>page.evaluate(()=>TravelMateTripChangeContext.snapshot().unreadCount)).toBe(0);
  await context.setOffline(true);
  const publicNotice=page.locator('[data-trip-public-offline-notice]');
  await expect(panel).toBeHidden();
  await expect(launcher).toBeHidden();
  await expect(panel.locator('[data-trip-change-id]')).toHaveCount(0);
  await expect(publicNotice).toHaveText('לא מקוון. חלק מהפעולות אינן זמינות כעת.');
  await expect(publicNotice).toHaveAttribute('role','status');
  expect(await publicNotice.evaluate(node=>[...node.attributes].map(attribute=>attribute.name).sort()))
   .toEqual(['data-trip-public-offline-notice','role']);
  await page.evaluate(()=>releaseQA.events.push({id:2,actor_user_id:'qa-B',entity_type:'place',action:'added',created_at:new Date().toISOString()}));
  await context.setOffline(false);
  await expect(publicNotice).toHaveCount(0);
  await expect(launcher).toBeVisible();
  await expect(panel).toBeHidden();
  await launcher.click();
  await expect(panel.locator('[data-trip-change-id]')).toHaveCount(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
  await page.screenshot({path:test.info().outputPath(`notifications-${width}-${theme}.png`)});
 });
}
