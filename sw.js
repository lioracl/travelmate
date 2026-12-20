const ASSET_VERSION='20261015-03';
const CACHE_SCHEMA='v266';
const CACHE_NAME='travelmate-smart-'+CACHE_SCHEMA+'-'+ASSET_VERSION;
const RELEASE_CACHE_PREFIX=CACHE_NAME.slice(0,-ASSET_VERSION.length);
const BUNDLE_BUILD_ID=/^(?:[a-f0-9]{40}|snapshot-[a-f0-9]{64})$/;
let refreshClientId=null;
const TRAVELMATE_CACHE_PATTERN=/^travelmate-smart-v\d+(?:-(?:20\d{6}-\d+|[a-f0-9]{40}|snapshot-[a-f0-9]{64}))?$/;
const CORE_PATHS=[
  './',
  './index.html',
  './trip/custom/index.html',
  './trip/italy-2028/index.html',
  './trip/japan-2027/index.html',
  './assets/styles.css',
  './assets/app.js',
  './assets/currency-metadata.js',
  './assets/settings-preferences.js',
  './assets/mate-voice.js',
  './assets/voice-providers.js',
  './assets/smart-trip-decisions.js',
  './assets/smart-trip-actions.js',
  './assets/smart-trip-mode.js',
  './assets/smart-trip-mode.css',
  './assets/calendar-export.js',
  './assets/calendar-export-ui.js',
  './assets/calendar-export.css',
  './assets/app-shell.js',
  './assets/app-shell.css',
  './assets/readable-glass.css',
  './assets/home.js',
  './assets/v121-home-account.js',
  './assets/v121-home-account.css',
  './assets/v121-wave20-shell.css',
  './assets/wizard-03-japan.webp',
  './assets/profile-wizard.js',
  './assets/profile-wizard.css',
  './assets/profile-avatar-previews/classic.svg',
  './assets/profile-avatar-previews/tokyo-neon.svg',
  './assets/profile-avatar-previews/japanese-calm.svg',
  './assets/profile-avatar-previews/beach-journey.svg',
  './assets/profile-avatar-previews/manga-action.svg',
  './assets/profile-avatar-previews/cinematic.svg',
  './assets/destination-images.js',
  './assets/home-organizer.css',
  './assets/custom-trip.js',
  './assets/today-brief.css',
  './assets/today-brief.js',
  './assets/cloud-sync.css',
  './assets/cloud-sync.js',
  './assets/trip-store.js',
  './assets/trip-change-notifications.css',
  './assets/trip-change-notifications.js',
  './assets/event-contracts.js',
  './assets/user-profile.js',
  './assets/fixed-reminders.css',
  './assets/fixed-reminders.js',
  './assets/supabase-config.js',
  './assets/mobile-menu.css',
  './assets/language.css',
  './assets/language.js',
  './assets/navigation-memory.css',
  './assets/navigation-memory.js',
  './assets/network-usage.css',
  './assets/network-usage.js',
  './assets/trip-redesign.css',
  './assets/trip-redesign.js',
  './assets/modal-system.css',
  './assets/theme.css',
  './assets/theme.js',
  './assets/weather-widget.css',
  './assets/weather-widget.js',
  './assets/trip-intelligence.css',
  './assets/today-activities.css',
  './assets/today-activities.js',
  './assets/app-icon.svg',
  './assets/icons/travelmate-48.png',
  './assets/icons/travelmate-72.png',
  './assets/icons/travelmate-180.png',
  './assets/icons/travelmate-192.png',
  './assets/icons/travelmate-512.png',
  './assets/icons/travelmate-maskable-192.png',
  './assets/icons/travelmate-maskable-512.png',
  './manifest.webmanifest'
];
// Vendor assets use bare URLs. The live QA link keeps its exact patch query.
const CORE=CORE_PATHS.map(path=>/\.(?:js|css|json)$/i.test(path)?path+'?v='+ASSET_VERSION:path).concat([
  './assets/vendor/fontawesome-free-6.5.2/css/all.min.css',
  './assets/vendor/fontawesome-free-6.5.2/webfonts/fa-solid-900.woff2',
  './assets/vendor/fontawesome-free-6.5.2/webfonts/fa-regular-400.woff2',
  './assets/vendor/fontawesome-free-6.5.2/webfonts/fa-brands-400.woff2',
  './assets/vendor/fontawesome-free-6.5.2/webfonts/fa-v4compatibility.woff2',
  './assets/vendor/rubik/2.300-8b0a1d0f5983/rubik.css',
  './assets/vendor/rubik/2.300-8b0a1d0f5983/Rubik%5Bwght%5D.ttf',
  './assets/phone-visual-qa.css?v='+ASSET_VERSION+'&patch=2'
]);
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(CORE))));
async function previousCacheForOpenTab(keys){
  if(!refreshClientId)return null;
  const scope=new URL('./',self.location.href);
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  if(!windows.some(client=>client.id!==refreshClientId&&client.url.startsWith(scope.href)))return null;

  // Keep at most the newest installed predecessor for tabs that have yet to refresh.
  for(const cacheName of keys.slice().reverse()){
    if(!cacheName.startsWith(RELEASE_CACHE_PREFIX))continue;
    const version=cacheName.slice(RELEASE_CACHE_PREFIX.length);
    if(!BUNDLE_BUILD_ID.test(version))continue;
    const marker=new URL('assets/web-build.js?v='+version,scope);
    if(await caches.match(marker.href,{cacheName}))return cacheName;
  }
  return null;
}
async function activateBuild(){
  const keys=await caches.keys();
  const stale=keys.filter(key=>TRAVELMATE_CACHE_PATTERN.test(key)&&key!==CACHE_NAME);
  const previous=await previousCacheForOpenTab(stale);
  await Promise.all(stale.filter(key=>key!==previous).map(key=>caches.delete(key)));
  await self.clients.claim();
}
self.addEventListener('activate',event=>event.waitUntil(activateBuild()));
self.addEventListener('message',event=>{
  if(event.data&&event.data.type==='SKIP_WAITING'){
    refreshClientId=event.source?.id||null;
    const activation=self.skipWaiting();
    event.waitUntil?.(activation);
  }
  if(event.data&&event.data.type==='GET_BUILD'&&event.ports[0])event.ports[0].postMessage({sha:ASSET_VERSION,cacheRevision:CACHE_NAME});
});
function reminderRouteParam(url,name){
  const values=url.searchParams.getAll(name);
  return values.length===1&&values[0].trim()?values[0]:null;
}
function reminderNotificationTarget(raw){
  try{
    const target=new URL(String(raw||''),self.location.origin),base=new URL('./',self.location.href);
    if(target.origin!==self.location.origin||!target.pathname.startsWith(base.pathname))return null;
    const relative=target.pathname.slice(base.pathname.length);
    if(!/^trip\/[^/]+\/(?:index\.html)?$/.test(relative)||!reminderRouteParam(target,'id')||!reminderRouteParam(target,'owner'))return null;
    target.searchParams.set('view','plan');
    target.hash='';
    return target;
  }catch(error){return null}
}
function matchesReminderWindow(client,target){
  if(!client)return false;
  try{
    const current=new URL(client.url);
    return current.origin===target.origin&&current.pathname===target.pathname&&
      reminderRouteParam(current,'id')===target.searchParams.get('id')&&
      reminderRouteParam(current,'owner')===target.searchParams.get('owner');
  }catch(error){return false}
}
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=reminderNotificationTarget(event.notification?.data?.url);
  if(!target)return;
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(async list=>{
    const matches=list.filter(client=>matchesReminderWindow(client,target));
    if(matches.length!==1||typeof matches[0].navigate!=='function')return clients.openWindow(target.href);
    const match=matches[0];
    const navigated=await match.navigate(target.href).catch(()=>null);
    if(!matchesReminderWindow(navigated,target))return clients.openWindow(target.href);
    return navigated.focus();
  }));
});
function persistResponse(event,request,response){
  if(!event||!response||!response.ok||response.status===206||
      response.headers.get('vary')?.split(',').some(value=>value.trim()==='*'))return;
  const copy=response.clone();
  // A runtime cache write is best-effort; the network response is already available.
  const task=caches.open(CACHE_NAME).then(cache=>cache.put(request,copy)).catch(()=>{});
  event.waitUntil(task);
}
async function networkFirst(request,event,ignoreSearch){
  const matchOptions=ignoreSearch?{ignoreSearch:true}:undefined;
  try{
    const response=await fetch(request,{cache:'no-store'});
    if(response.ok){
      persistResponse(event,request,response);
      return response;
    }
    if(response.status>=500){
      const hit=await caches.match(request,Object.assign({cacheName:CACHE_NAME},matchOptions));
      if(hit)return hit;
      throw new Error('http-'+response.status);
    }
    return response;
  }catch(error){
    return caches.match(request,Object.assign({cacheName:CACHE_NAME},matchOptions)).then(hit=>hit||Promise.reject(error));
  }
}
async function cacheFirstVersioned(request,event){
  const url=new URL(request.url);
  const version=url.searchParams.get('v')||'';
  const assetBase=new URL('./assets/',self.location.href);
  if(version!==ASSET_VERSION&&BUNDLE_BUILD_ID.test(version)&&url.search==='?v='+version&&
      url.origin===assetBase.origin&&url.pathname.startsWith(assetBase.pathname)&&
      /^[a-z0-9_.-]+\.(?:js|css)$/i.test(url.pathname.slice(assetBase.pathname.length))){
    const prior=await caches.match(request,{cacheName:RELEASE_CACHE_PREFIX+version});
    if(prior)return prior;
    // The origin serves the current deployment, not an immutable old build.
    // Never label new executable bytes (or a current-cache alias) as an older SHA.
    return new Response('Requested build is no longer cached. Refresh TravelMate.',{
      status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}
    });
  }
  const hit=await caches.match(request,{cacheName:CACHE_NAME});
  if(hit)return hit;
  const response=await fetch(request,{cache:'no-store'});
  persistResponse(event,request,response);
  return response;
}
// Canonical entry shells are independent of query strings and directory URLs.
// Online navigation caches new trip routes automatically; no future route list is needed.
async function navigationFallback(url){
  const base=new URL('./',self.location.href);
  const relative=url.pathname.startsWith(base.pathname)?url.pathname.slice(base.pathname.length):'';
  const trip=relative.match(/^trip\/([^/]+)(?:\/(?:index\.html)?)?$/);
  const entry=trip?new URL('trip/'+trip[1]+'/index.html',base):new URL('index.html',base);
  const hit=await caches.match(entry.href,{ignoreSearch:true,cacheName:CACHE_NAME});
  if(hit)return hit;
  // Never disguise an uncached trip as Home.
  return new Response('הטיול אינו זמין במצב לא מקוון. יש להתחבר כדי לטעון אותו.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
}
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  const url=new URL(event.request.url);
  const freshAsset=/\.(?:js|css|json|webmanifest)$/i.test(url.pathname);
  const livePatchAsset=/\/assets\/phone-visual-qa\.css$/i.test(url.pathname);
  const versionedAsset=freshAsset&&url.searchParams.has('v');
  event.respondWith(event.request.mode==='navigate'
    ?networkFirst(event.request,event,true).catch(()=>navigationFallback(url))
    :livePatchAsset
      ?networkFirst(event.request,event,false)
    :versionedAsset
      ?cacheFirstVersioned(event.request,event)
    :freshAsset
      ?networkFirst(event.request,event,false)
    :caches.match(event.request,{cacheName:CACHE_NAME}).then(hit=>hit||fetch(event.request).then(response=>{
      persistResponse(event,event.request,response);
      return response;
    }).catch(()=>caches.match(event.request,{cacheName:CACHE_NAME})))
  );
});
