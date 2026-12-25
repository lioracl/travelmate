const {test,expect}=require('@playwright/test');
const {openOwned,tripRoute,ownerTrip,budgetField,enterExpense,openConverter,changeConversion}=require('./tm98-v121-fixtures.cjs');
// Controlled deterministic fixtures only: no real GPS, tiles or exchange-rate claims.
function date(offset=0){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
async function seed(page,theme){
 const trip={id:'recovery-qa',country:'Italy',city:'Rome',start:date(-1),end:date(2),days:4,budget:1000,planInitialized:true,dayNotes:{},savedPlaces:[],expenses:[],activities:[{id:'future',title:'Deterministic next activity',date:date(1),time:'12:00',duration:60,scheduleMode:'fixed',lat:'',lon:'',locationName:'Museum Rome'},{id:'flex',title:'Flexible QA',date:date(),time:'10:00',scheduleMode:'flexible'}]};
 await page.addInitScript(({trip,theme})=>{if(!localStorage.getItem('travelmate-trips'))localStorage.setItem('travelmate-trips',JSON.stringify([trip]));localStorage.removeItem('travelmate-active-user');localStorage.setItem('travelmate-theme',theme);localStorage.setItem('travelmate-eur-rates:EUR',JSON.stringify({rate:3.72,rates:{ILS:3.72,EUR:1,USD:1.17,GBP:.87},ilsRates:{ILS:1,EUR:3.72,USD:3.72/1.17,GBP:3.72/.87},source:'Deterministic QA cache',date:'2026-10-12',savedAt:Date.now()}));
 window.__qaGpsCalls=0;window.__qaGpsError=0;Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(success,failure){window.__qaGpsCalls++;setTimeout(()=>window.__qaGpsError?failure({code:window.__qaGpsError}):success({coords:{latitude:32.1,longitude:34.8,accuracy:125}}),30)}}});
 class MapMock{constructor(options){this.el=options.container;this.el.textContent='DETERMINISTIC MAP MOCK';this.handlers={};this.center={lat:32.1,lng:34.8};this.zoom=14;}on(name,fn){this.handlers[name]=fn;if(name==='style.load'||name==='load')setTimeout(fn,0);}off(){}addControl(){}getStyle(){return {layers:[]}}setLayoutProperty(){}getCenter(){return this.center}getZoom(){return this.zoom}easeTo(value){this.center={lat:value.center[1],lng:value.center[0]};this.zoom=value.zoom||this.zoom;}resize(){}getBounds(){return {getSouth:()=>32.09,getNorth:()=>32.11,getWest:()=>34.79,getEast:()=>34.81}}}
 class MarkerMock{constructor(options){this.el=options.element||document.createElement('span');this.el.classList.add('qa-marker');}setLngLat(value){this.coords=value;return this}addTo(map){map.el.append(this.el);return this}remove(){this.el.remove()}}
 window.maplibregl={Map:MapMock,Marker:MarkerMock,NavigationControl:class{},AttributionControl:class{},getRTLTextPluginStatus:()=> 'loaded',setRTLTextPlugin:()=>Promise.resolve()};
 },{trip,theme});
 await page.route(/overpass.*\/api\/interpreter/,route=>route.fulfill({json:{elements:[{type:'node',id:123,lat:32.101,lon:34.801,tags:{name:'Deterministic QA Cafe','name:he':'בית קפה בדיקה',amenity:'cafe',website:'https://example.invalid/cafe','addr:street':'רחוב בדיקה',image:'https://example.invalid/qa.png'}}]}}));
 await page.route(/nominatim.*\/search/,route=>route.fulfill({json:[{lat:'32.1',lon:'34.8',display_name:'Deterministic QA destination'}]}));
 await page.route(/nominatim.*\/reverse/,route=>route.fulfill({status:503,json:{error:'Controlled reverse-geocode failure'}}));
 await page.route(/wikipedia.*api.php/,route=>route.fulfill({json:{query:{pages:{}}}}));
 await page.route(/example.invalid/,route=>route.abort());
}
const qaTrip={id:'recovery-owner-qa',ownerId:'recovery-QA-A',country:'Italy',city:'Rome QA',start:'2026-10-12',end:'2026-10-15',
 days:4,budget:1000,budgetCurrency:'EUR',budgetSpecified:true,planInitialized:true,dayNotes:{},savedPlaces:[],expenses:[],activities:[]};
const fresh={currency:'EUR',base:'EUR',rates:{EUR:1,ILS:3.72,USD:1.17},source:'Deterministic QA cache',date:'2026-10-12'};
async function gpsFixture(page,baseURL,op){
 await page.addInitScript(({origin,op})=>{
  if(location.origin!==origin)return;
  window.qaGps={calls:0,watch:0};
  Object.defineProperty(navigator,'geolocation',{value:{
   getCurrentPosition(success,failure){qaGps.calls++;queueMicrotask(()=>op?failure({code:op}):success({coords:{latitude:32.1,longitude:34.8,accuracy:25}}));},
   watchPosition(){qaGps.watch++;throw Error('BACKGROUND_GPS');}
  }});
 },{origin:baseURL,op});
}
async function openNearby(page,baseURL,op,response,theme,nearbyWriteExpected){
 await gpsFixture(page,baseURL,op);
 await openOwned(page,baseURL,{trip:qaTrip,view:'places',theme,nearbyWriteExpected});
 await page.route('https://overpass-api.de/api/interpreter',route=>{
  if(typeof response==='function')return response(route);
  return route.abort();
 });
 await page.locator('#places .p40 [data-p40-key="screen-56"]').click();
 const nearby=page.locator('.p40[data-wave-screen="56"]');
 await expect(nearby).toBeVisible();
 return nearby;
}
async function overflow(page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2)).toBeTruthy();}
for(const width of [360,390,430])for(const theme of ['light','dark']){
 test.describe(width+' RTL '+theme,()=>{
 test.use({viewport:{width,height:844}});
 test('Nearby explicit GPS to results, map/details, save and persisted return (deterministic mocks)',async({page,baseURL})=>{
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(origin=>{
   if(location.origin!==origin)return;
   window.qaMaps={mounted:0,removed:0};
   class TestMap{
    constructor({container}){this.container=container;qaMaps.mounted++;}
    addControl(){}
    on(name,fn){if(name==='style.load'||name==='load')queueMicrotask(fn);}
    off(){}
    getStyle(){return {layers:[]};}
    remove(){qaMaps.removed++;this.container.replaceChildren();}
   }
   class Marker{
    constructor({element}){this.element=element;}
    setLngLat(){return this;}
    addTo(map){map.container.append(this.element);return this;}
   }
   window.maplibregl={Map:TestMap,Marker,NavigationControl:class{},AttributionControl:class{},
     getRTLTextPluginStatus:()=> 'loaded',setRTLTextPlugin(){}};
  },baseURL);
  let providerRequests=0,mapsRequests=0;
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.hostname==='www.google.com'&&url.pathname==='/maps/search/')mapsRequests++;
  });
  const nearby=await openNearby(page,baseURL,0,route=>{
   providerRequests++;
   expect(route.request().method()).toBe('POST');
   return route.fulfill({json:{elements:[{type:'node',id:123,lat:32.101,lon:34.801,
    tags:{name:'Deterministic QA Cafe','name:he':'בית קפה בדיקה',amenity:'cafe',website:'https://example.invalid/cafe','addr:street':'רחוב בדיקה'}}]}});
  },theme,{id:'osm:node:123',sourceId:'osm:node:123',source:'OpenStreetMap',name:'בית קפה בדיקה',
   officialUrl:'https://example.invalid/cafe',sourceUrl:'https://www.openstreetmap.org/node/123',
   lat:32.101,lon:34.801,category:'food',address:'רחוב בדיקה',providerIds:['osm:node:123'],
   description:'רחוב בדיקה',wikidata:'',openingHours:'',image:'',imageSource:'',imageAttribution:''});
  const gps=nearby.locator('[data-p40-gps-search]');
  const row=nearby.locator('[data-p40-provider-id="osm:node:123"]');
  expect(await page.evaluate(()=>qaGps.calls)).toBe(0);
  await gps.click();
  const consent=nearby.locator('[data-gps-once]');
  await expect(consent).toHaveCount(1);
  await expect(consent).toBeFocused();
  expect(await page.evaluate(()=>qaGps.calls)).toBe(0);
  await consent.click();
  await expect(row).toContainText('בית קפה בדיקה');
  expect(await page.evaluate(()=>qaGps)).toEqual({calls:1,watch:0});
  expect(providerRequests).toBe(1);
  await nearby.locator('[data-p40-provider-map-toggle]').click();
  const marker=nearby.locator('[data-marker-place-id="osm:node:123"]');
  await expect(marker).toBeVisible();
  await marker.press('Enter');
  const details=page.locator('.p40[data-wave-screen="11"]');
  await expect(details).toContainText('בית קפה בדיקה');
  await details.getByRole('button',{name:'ביקורות ומקומות נוספים',exact:true}).click();
  await expect(details.getByRole('link',{name:'אתר המקום',exact:true})).toHaveAttribute('href','https://example.invalid/cafe');
  await expect(details.getByRole('link',{name:'אתר המקום',exact:true})).toHaveAttribute('rel',/noopener/);
  const google=details.getByRole('link',{name:'פתיחה ב־Google Maps',exact:true});
  await expect(google).toHaveCount(1);
  await expect(google).toHaveAttribute('rel','noopener noreferrer');
  await expect(google).toHaveAttribute('target','_blank');
  const destination=new URL(await google.getAttribute('href'));
  expect([destination.origin,destination.pathname,destination.searchParams.get('query')]).toEqual([
   'https://www.google.com','/maps/search/','32.101,34.801'
  ]);
  expect(await page.evaluate(()=>qaMaps)).toEqual({mounted:1,removed:1});
  await details.locator('[data-p40-provider-save]').click();
  await expect.poll(async()=>(await ownerTrip(page,qaTrip)).savedPlaces.length).toBe(1);
  expect((await ownerTrip(page,qaTrip)).savedPlaces[0].officialUrl).toBe('https://example.invalid/cafe');
  await expect.poll(()=>page.evaluate(()=>tm98NearbyWriteCount())).toBe(1);
  await expect.poll(async()=>(await ownerTrip(page,qaTrip)).cloudRevision).toBe(5);
  await page.goBack();
  await expect(row.locator('[data-p40-provider-details]')).toBeFocused();
  await page.goto(tripRoute(qaTrip,'overview'),{waitUntil:'domcontentloaded'});
  await page.goto(tripRoute(qaTrip,'places'),{waitUntil:'domcontentloaded'});
  await page.locator('#places .p40 [data-p40-key="screen-12"]:visible').first().click();
  const saved=page.locator('.p40[data-wave-screen="12"] [data-p40-place-id="osm:node:123"]');
  await expect(saved).toContainText('בית קפה בדיקה');
  await saved.getByRole('button',{name:'פרטי בית קפה בדיקה',exact:true}).click();
  await details.getByRole('button',{name:'ביקורות ומקומות נוספים',exact:true}).click();
  await expect(details.locator('a[href="https://example.invalid/cafe"]')).toHaveAttribute('rel',/noopener/);
  await expect(details.getByRole('link',{name:'פתיחה ב־Google Maps',exact:true})).toHaveCount(0);
  await overflow(page);expect(errors).toEqual([]);
  expect(providerRequests).toBe(1);
  expect(mapsRequests).toBe(0);
 });
 test('Budget quick expense, converter direction and persisted summary (deterministic rate cache)',async({page,baseURL})=>{
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await openOwned(page,baseURL,{trip:qaTrip,view:'budget',theme,quote:fresh});
  await enterExpense(page,{amount:42.50,currency:'EUR',note:'Deterministic QA expense'});
  await expect.poll(async()=>(await ownerTrip(page,qaTrip)).expenses).toEqual([expect.objectContaining({amount:42.5,currency:'EUR',note:'Deterministic QA expense'})]);
  await expect(page.locator('[data-b15-spent]')).toContainText('42.50');
  await expect(page.getByText('Deterministic QA expense',{exact:true}).first()).toBeVisible();
  const converter=await openConverter(page);
  await budgetField(converter,'fxAmount').fill('100');
  await changeConversion(converter,'EUR','ILS');
  await expect(converter.locator('output')).toContainText('372');
  await changeConversion(converter,'ILS','EUR');
  await expect(converter.locator('output')).toContainText('26.88');
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.locator('[data-b15-spent]')).toContainText('42.50');
  expect((await ownerTrip(page,qaTrip)).budget).toBe(1000);
  await overflow(page);expect(errors).toEqual([]);
 });
 test('Plan next banner, pin, existing details, past-day reopening and no-next',async({page,baseURL,context})=>{
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  const trip={...qaTrip,savedPlaces:[{id:'qa-museum',name:'Museum Rome',address:'QA Museum address',lat:41.904,lon:12.495}],activities:[
   {id:'past',title:'Earlier QA activity',date:'2026-10-12',time:'12:00',duration:60,scheduleMode:'fixed'},
   {id:'future',title:'Deterministic next activity',date:'2026-10-14',time:width===390?'00:00':'12:00',duration:60,scheduleMode:'fixed',
    savedPlaceId:'qa-museum',locationName:'Museum Rome',address:'QA Museum address'}
  ]};
  await openOwned(page,baseURL,{trip,view:'plan',theme});
  const plan=page.locator('.v121-plan-native');
  const next=plan.locator('[data-wave-plan-today]');
  const pin=plan.locator('[data-wave-plan-today-pin]');
  await expect(next).toContainText('Deterministic next activity');
  await expect(next).toContainText('הפעילות הבאה');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed','true');
  await page.screenshot({path:test.info().outputPath('banner-'+width+'-'+theme+'.png')});
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed','false');
  await next.click();
  const details=page.locator('[data-wave-screen="26"]');
  await expect(details).toHaveAccessibleName('Deterministic next activity');
  const directions=details.getByRole('button',{name:'דרכי הגעה',exact:true});
  await expect(directions).toBeEnabled();
  await directions.click();
  const directionsView=page.locator('.p40[data-wave-screen="53"]');
  await expect(directionsView.getByText('Museum Rome',{exact:true})).toBeVisible();
  expect(await page.locator('a[href*="destination=0%2C0"]:visible').count()).toBe(0);
  await page.keyboard.press('Escape');
  if(await details.isVisible())await page.keyboard.press('Escape');
  await expect(pin).toHaveAttribute('aria-pressed','false');
  await plan.locator('[data-wave-activity-id="future"] [aria-pressed=false]').click();
  await expect(next).toBeHidden();
  await expect(pin).toBeHidden();
  await plan.locator('[data-wave-plan-date="2026-10-12"]').click();
  await expect(plan.getByRole('button',{name:'פרטי הפעילות Earlier QA activity',exact:true})).toBeVisible();
  await overflow(page);
  await page.screenshot({path:test.info().outputPath('plan-'+width+'-'+theme+'.png'),fullPage:true});
  expect(errors).toEqual([]);
  if(width===390 && theme==='light'){
   const isolation=await context.newPage();
   try{
    const other={...trip,ownerId:'recovery-QA-B',activities:[{...trip.activities[1],title:'B next activity'}]};
    await openOwned(isolation,baseURL,{trip,view:'plan',theme,foreign:other,allowForeignRoute:true});
    const toggle=isolation.locator('[data-wave-plan-today-pin]');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed','true');
    const retired=isolation.waitForURL(url=>url.pathname!=='/trip/custom/index.html');
    await isolation.evaluate(()=>tm98OwnedTripAuth.switchToForeign());
    await retired;
    await isolation.goto(tripRoute(other,'plan'),{waitUntil:'domcontentloaded'});
    await expect(isolation.locator('[data-wave-plan-today]')).toContainText('B next activity');
    await expect(toggle).toHaveAttribute('aria-pressed','false');
    await expect(isolation.getByText('Deterministic next activity',{exact:true})).toHaveCount(0);
   }finally{await isolation.close();}
  }
 });
 });
}
for(const code of [1,2,3])test('Controlled GPS error '+code+' recovers controls without saving',async({page,baseURL})=>{
 const nearby=await openNearby(page,baseURL,code);
 const gps=nearby.locator('[data-p40-gps-search]');
 await gps.click();
 await nearby.locator('[data-gps-once]').click();
 await expect(nearby.getByText('המיקום או שירות המקומות אינם זמינים כעת. אפשר לבחור אזור ידנית.',{exact:true})).toBeVisible();
 await expect(gps).toBeEnabled();
 expect(await page.evaluate(()=>qaGps)).toEqual({calls:1,watch:0});
 expect((await ownerTrip(page,qaTrip)).savedPlaces).toEqual([]);
});

test('Consent denial makes no GPS call and secure-context failure remains actionable',async({page,baseURL})=>{
 const nearby=await openNearby(page,baseURL,0);
 const gps=nearby.locator('[data-p40-gps-search]');
 await gps.click();await nearby.locator('[data-gps-deny]').click();
 await expect(gps).toBeEnabled();
 expect(await page.evaluate(()=>qaGps.calls)).toBe(0);
 await page.evaluate(()=>Object.defineProperty(window,'isSecureContext',{value:false}));
 await gps.click();
 await expect(nearby.getByText(/אתר מאובטח/)).toBeVisible();
 await expect(gps).toBeEnabled();
 await expect(nearby.locator('[data-p40-provider-search]')).toBeEnabled();
 expect(await page.evaluate(()=>qaGps)).toEqual({calls:0,watch:0});
});

test('Controlled empty and failed Overpass searches recover without saving',async({page,baseURL})=>{
 let requestCount=0;
 const nearby=await openNearby(page,baseURL,0,route=>{
  requestCount++;
  return requestCount===1?route.fulfill({json:{elements:[]}}):route.abort();
 });
 const gps=nearby.locator('[data-p40-gps-search]');
 await gps.click();await nearby.locator('[data-gps-once]').click();
 await expect(nearby.getByText('לא נמצאו מקומות מתאימים באזור הנוכחי.',{exact:true})).toBeVisible();
 await expect(gps).toBeEnabled();
 await page.unroute('https://overpass-api.de/api/interpreter');
 await page.route(/overpass.*\/api\/interpreter/,route=>route.abort());
 await gps.click();await nearby.locator('[data-gps-once]').click();
 await expect(nearby.getByText('המיקום או שירות המקומות אינם זמינים כעת. אפשר לבחור אזור ידנית.',{exact:true})).toBeVisible();
 await expect(gps).toBeEnabled();
 expect((await ownerTrip(page,qaTrip)).savedPlaces).toEqual([]);
});
test('Controlled manual-selection handler preserves a point when reverse geocoding fails',async({page,baseURL})=>{
 await page.addInitScript(origin=>{
  if(location.origin!==origin)return;
  localStorage.setItem('travelmate-destination-coords:rome qa|italy',JSON.stringify({lat:32.1,lon:34.8,savedAt:Date.parse('2026-10-13T08:30:00Z')}));
  class TestMap{
   constructor({container}){this.container=container;this.pin=document.createElement('button');this.pin.textContent='QA map point';container.append(this.pin);}
   off(){}
   on(name,fn){if(name==='load')queueMicrotask(fn);if(name==='click')this.pin.addEventListener('click',event=>fn({originalEvent:event,lngLat:{lat:32.102,lng:34.802}}));}
   addControl(){}
   getCenter(){return {lat:32.1,lng:34.8};}
   remove(){this.container.replaceChildren();}
  }
  window.maplibregl={Map:TestMap,NavigationControl:class{},AttributionControl:class{},
   getRTLTextPluginStatus:()=> 'loaded',setRTLTextPlugin(){}};
 },baseURL);
 let attempts=0;
 const fixture={id:'manual:32.102000,34.802000',sourceId:'manual:32.102000,34.802000',
  name:'Controlled manual point',category:'manual',address:'',lat:32.102,lon:34.802,
  providerIds:['manual:32.102000,34.802000']};
 const nearby=await openNearby(page,baseURL,0,null,'light',fixture);
 await page.route('https://nominatim.openstreetmap.org/reverse?*',route=>{
  attempts++;
  const url=new URL(route.request().url());
  expect([url.searchParams.get('lat'),url.searchParams.get('lon')]).toEqual(['32.102','34.802']);
  return route.fulfill({status:503,json:{error:'Controlled reverse lookup failure'}});
 });
 expect(attempts).toBe(0);
 await nearby.locator('[data-p40-manual-map]').click();
 await expect(nearby.getByRole('status').last()).toContainText('בחרו נקודה או את מרכז המפה.');
 expect(attempts).toBe(0);
 await nearby.getByRole('button',{name:'QA map point',exact:true}).click();
 await expect(nearby.getByText('לא נמצאה כתובת. עדיין אפשר לשמור את הנקודה.',{exact:true})).toBeVisible();
 expect(attempts).toBe(1);
 expect(await page.evaluate(()=>qaGps)).toEqual({calls:0,watch:0});
 await nearby.getByLabel('שם המקום',{exact:true}).fill('Controlled manual point');
 await nearby.getByRole('button',{name:'שמירת הנקודה',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>tm98NearbyWriteCount())).toBe(1);
 await page.reload({waitUntil:'domcontentloaded'});
 await expect.poll(async()=>(await ownerTrip(page,qaTrip)).savedPlaces[0]).toEqual(fixture);
});
for(const cached of [false,true])test('Controlled currency provider failure '+(cached?'uses labelled stale cache':'shows unavailable and preserves identity conversion'),async({page,baseURL})=>{
 const stale={...fresh,date:'2026-10-01'};
 await openOwned(page,baseURL,{trip:qaTrip,view:'budget',quote:cached?stale:undefined});
 const converter=await openConverter(page);
 await budgetField(converter,'fxAmount').fill('100');
 await changeConversion(converter,'EUR','ILS');
 const result=converter.locator('output');
 if(cached){
  await expect(converter.getByText(/אומדן משער ישן מ־7 ימים.*Deterministic QA cache/)).toBeVisible();
  await expect(result).toContainText('372');
 }else{
  await expect(result).toHaveAttribute('data-quote-state','unavailable');
  await expect(result).toContainText('ממתין לשער מאומת');
  await changeConversion(converter,'EUR','EUR');
  await expect(result).toContainText('100');
 }
 expect((await ownerTrip(page,qaTrip)).budget).toBe(1000);
});

test('Controlled SDK-load failure keeps local Settings usable without unhandled rejection',async({page})=>{await seed(page,'light');await page.route('**/supabase.min.js',route=>route.abort());const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto('/trip/custom/index.html?id=recovery-qa&view=overview');await page.evaluate(()=>TravelMateFeatures.load('account'));await expect(page.locator('[data-security-status]')).toContainText('אינו זמין');await page.evaluate(()=>TravelMateSettings.open());await page.locator('[data-theme-choice="dark"]').click();expect(await page.evaluate(()=>localStorage.getItem('travelmate-theme'))).toBe('dark');await page.evaluate(()=>TravelMateSettings.close());expect(errors).toEqual([]);});

for(const unlimited of [false,true])test('Unavailable rates keep raw expenses and mark summaries pending '+(unlimited?'unlimited':'limited'),async({page,baseURL})=>{
 const trip={...qaTrip,budgetUnlimited:unlimited,budgetSpecified:!unlimited};
 await openOwned(page,baseURL,{trip,view:'budget'});
 await enterExpense(page,{amount:100,currency:'ILS',note:'Raw pending QA expense'});
 await expect(page.locator('[data-b15-spent]')).toContainText('ממתין לשער');
 await page.locator('[data-b15-action="list"]').click();
 const list=page.locator('.b40[data-wave-screen="list"]');
 await expect(list.getByRole('heading',{name:'הוצאות הטיול',exact:true})).toBeVisible();
 await expect(list.locator('.b70-total')).toContainText('ממתין לשער');
 await expect(list.getByRole('region',{name:'רשימת הוצאות'})).toContainText('100');
 await expect(list.getByRole('region',{name:'רשימת הוצאות'})).toContainText('Raw pending QA expense');
 await page.goto(tripRoute(trip,'overview'),{waitUntil:'domcontentloaded'});
 await expect(page.locator('[data-overview-budget-meta]')).toContainText('יתעדכן לאחר טעינת שער');
 if(!unlimited)await expect(page.locator('[data-overview-budget-title]')).toHaveText('יתרה ממתינה לשער');
 const saved=await ownerTrip(page,trip);
 expect(saved.expenses[0]).toMatchObject({amount:100,currency:'ILS'});
 expect(saved.budget).toBe(1000);
});
