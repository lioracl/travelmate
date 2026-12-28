'use strict';

const {test,expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');
const pois=Array.from({length:8},(_,i)=>({type:'node',id:8000+i,lat:32+i*.00025,lon:34,
  tags:{name:'Controlled POI '+i,amenity:'cafe',opening_hours:i===0?'Tu 00:00-00:01':'24/7'}}));
const owner='nearby-contract-A',id='qa-soft-time';
const instant='2026-10-13T09:00:00Z';
const trip={id,ownerId:owner,city:'Controlled QA',country:'Israel',start:'2026-10-13',end:'2026-10-15',
  days:3,type:'solo',budget:500,planInitialized:true,savedPlaces:[],expenses:[]};
const surface=page=>page.locator('.p40[data-wave-screen="56"]');
const cards=page=>surface(page).locator('[data-p40-provider-id]');
const timeBadges=page=>surface(page).locator('[data-p40-time-fit]');

async function start(page,baseURL,theme,fixed,response='pois',delayedRouting=false){
  const owned={...trip,activities:fixed?[{
    id:'fixed',title:'Controlled commitment',date:'2026-10-13',time:'12:20',duration:60,
    scheduleMode:'fixed',lat:32,lon:34
  }]:[]};
  const fixture={...owned,ownerId:'nearby-contract-B',activities:[]};
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===baseURL)return route.fallback();
    if(url.origin==='https://overpass-api.de'&&url.pathname==='/api/interpreter'&&route.request().method()==='POST'){
      if(response==='failure')return route.fulfill({status:429,body:'Controlled failure'});
      return route.fulfill({json:{elements:response==='empty'?[]:pois}});
    }
    return route.abort();
  });
  await seedOwnedTrip(page,{origin:baseURL,trip:owned,foreign:fixture,instant});
  await page.addInitScript(({origin,theme,delayedRouting})=>{
    if(location.origin!==origin)return;
    localStorage.setItem('travelmate-theme',theme);
    window.gpsMockCalls=0;
    window.baseResultSnapshots=[];
    Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(done){
      window.gpsMockCalls++;
      done({coords:{latitude:32,longitude:34,accuracy:5}});
    }}});
    if(delayedRouting)window.TravelMateRouting={matrix:()=>new Promise(resolve=>{window.finishQaRouting=()=>resolve(null);})};
    document.addEventListener('DOMContentLoaded',()=>{
      const observer=new MutationObserver(()=>{
        const panel=document.querySelector('.p40[data-wave-screen="56"]');
        if(panel)window.baseResultSnapshots.push({
          count:panel.querySelectorAll('[data-p40-provider-id]').length,
          guided:panel.querySelectorAll('[data-p40-time-fit]').length
        });
      });
      observer.observe(document.body,{subtree:true,childList:true});
    },{once:true});
    class MapMock {
      constructor({container}){this.container=container;}
      addControl(){}
      on(name,callback){if(name==='style.load'||name==='load')queueMicrotask(callback);}
      off(){}
      getStyle(){return {layers:[]};}
      remove(){this.container.replaceChildren();}
    }
    class Marker {
      constructor({element}){this.element=element;}
      setLngLat(){return this;}
      addTo(map){map.container.appendChild(this.element);return this;}
    }
    window.maplibregl={Map:MapMock,Marker,NavigationControl:class {},AttributionControl:class {},
      getRTLTextPluginStatus:()=> 'loaded',setRTLTextPlugin(){}};
  },{origin:baseURL,theme,delayedRouting});
  await page.goto('/trip/custom/index.html?'+new URLSearchParams({id,owner,view:'places'}),{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(owner);
  await page.locator('#places .p40 [data-p40-key="screen-56"]').click();
  await expect(surface(page)).toBeVisible();
}

async function consent(page){
  await surface(page).locator('[data-p40-gps-search]').click();
  const once=surface(page).locator('[data-gps-once]');
  await expect(once).toBeVisible();
  expect(await page.evaluate(()=>gpsMockCalls)).toBe(0);
  await once.click();
}

for(const width of [360,390,430])for(const theme of ['light','dark']){
  test.describe(width+' RTL '+theme,()=>{
    test.use({viewport:{width,height:844}});
    test('zero green keeps every POI selectable and map/list synchronized',async({page,baseURL})=>{
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      await start(page,baseURL,theme,true);
      await consent(page);
      await expect(cards(page)).toHaveCount(8);
      await expect(surface(page).locator('[data-p40-time-fit="red"]')).toHaveCount(8);
      await expect(surface(page).locator('[data-p40-time-fit="green"]')).toHaveCount(0);
      const ids=await cards(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.p40ProviderId));
      const first=cards(page).first().locator('[data-p40-provider-details]');
      await first.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.p40[data-wave-screen="11"]')).toContainText('Controlled POI 0');
      await page.goBack();
      await expect(first).toBeFocused();
      await surface(page).locator('[data-p40-provider-map-toggle]').click();
      const markers=surface(page).locator('[data-marker-place-id]');
      await expect(markers).toHaveCount(8);
      expect(await markers.evaluateAll(nodes=>nodes.map(node=>node.dataset.markerPlaceId))).toEqual(ids);
      await markers.last().click();
      await expect(page.locator('.p40[data-wave-screen="11"]')).toContainText('Controlled POI 7');
      await page.goBack();
      await expect(cards(page).last().locator('[data-p40-provider-details]')).toBeFocused();
      expect(await page.evaluate(()=>gpsMockCalls)).toBe(1);
      expect(await page.evaluate(()=>baseResultSnapshots.some(snapshot=>snapshot.count===8&&snapshot.guided===0))).toBe(true);
      expect(await page.evaluate(()=>baseResultSnapshots.some(snapshot=>snapshot.count===8&&snapshot.guided===8))).toBe(true);
      await expect(page.locator('html')).toHaveAttribute('dir','rtl');
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2)).toBe(true);
      expect(errors).toEqual([]);
    });
    test('first click without fixed commitment starts base search without time choice',async({page,baseURL})=>{
      await start(page,baseURL,theme,false);
      await consent(page);
      await expect(cards(page)).toHaveCount(8);
      await expect(surface(page).locator('[data-contextual-window-label]')).toBeHidden();
      await expect(timeBadges(page)).toHaveCount(0);
      expect(await page.evaluate(()=>gpsMockCalls)).toBe(1);
    });
  });
}

for(const response of ['empty','failure'])test(response+' API result remains distinct from time guidance',async({page,baseURL})=>{
  await start(page,baseURL,'light',false,response);
  await consent(page);
  await expect(surface(page).getByText(response==='empty'?'לא נמצאו מקומות מתאימים באזור הנוכחי.':
    'המיקום או שירות המקומות אינם זמינים כעת. אפשר לבחור אזור ידנית.',{exact:true})).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(timeBadges(page)).toHaveCount(0);
});

test('pending live routing never delays estimate tags or hides base POIs',async({page,baseURL})=>{
  await start(page,baseURL,'light',true,'pois',true);
  await consent(page);
  await expect(cards(page)).toHaveCount(8);
  await expect(timeBadges(page)).toHaveCount(8);
  const ids=await cards(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.p40ProviderId));
  await page.evaluate(()=>window.finishQaRouting?.());
  await expect(timeBadges(page)).toHaveCount(8);
  expect(await cards(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.p40ProviderId))).toEqual(ids);
});

test('contextual Nearby waits for its delayed trip helper before GPS and time guidance',async({page,baseURL})=>{
  let release,requested;
  const gate=new Promise(resolve=>{release=resolve;}),seen=new Promise(resolve=>{requested=resolve;});
  await page.route('**/assets/trip-context.js*',async route=>{requested();await gate;await route.continue();});
  try{
    await start(page,baseURL,'dark',true);
    await surface(page).locator('[data-p40-gps-search]').click();
    await seen;
    await expect(surface(page).locator('[data-gps-once]')).toBeHidden();
    expect(await page.evaluate(()=>gpsMockCalls)).toBe(0);
    release();
    await expect(surface(page).locator('[data-gps-once]')).toBeVisible();
    await surface(page).locator('[data-gps-once]').click();
    await expect(surface(page).locator('[data-p40-time-fit="red"]')).toHaveCount(8);
    await expect(surface(page).locator('[data-p40-time-fit="green"]')).toHaveCount(0);
    expect(await page.evaluate(()=>gpsMockCalls)).toBe(1);
  }finally{release();}
});
