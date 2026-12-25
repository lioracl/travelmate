'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=name=>fs.readFileSync(require('node:path').join(__dirname,'../assets',name),'utf8');
const extract=(src,first,last)=>{const i=src.indexOf(first),j=src.indexOf(last,i+first.length);assert.ok(i>=0&&j>i);return src.slice(i,j);};
test('Nearby retires native coordinates after the scope closes',async()=>{
 const nearby=read('nearby.js'); let allowed=true, resolvePosition, startPosition;
 const pendingPosition=new Promise(resolve=>{startPosition=resolve;});
 const geo={checkPermissions:async()=>({location:'granted'}),getCurrentPosition:()=>{startPosition();return new Promise(resolve=>{resolvePosition=resolve;});}};
 const ctx={DOMException,window:{Capacitor:{Plugins:{Geolocation:geo},isNativePlatform:()=>true,getPlatform:()=> 'android'}}};
 vm.runInNewContext(extract(nearby,'  async function nativeCurrentPosition','  function gpsSearchRadius')+';this.position=currentPosition;',ctx);
 const result=ctx.position(()=>allowed);await pendingPosition;allowed=false;resolvePosition({coords:{latitude:1,longitude:2}});
 await assert.rejects(result,{name:'AbortError'});
});
test('Nearby cancels a native permission prompt when context changes during the permission check', async () => {
 const source = read('nearby.js');
 let allowed = true;
 let finishCheck;
 let prompts = 0;
 const geo = {
  checkPermissions: () => new Promise(resolve => { finishCheck = resolve; }),
  requestPermissions: () => { prompts++; }
 };
 const ctx = { DOMException };
 vm.runInNewContext(extract(source, '  async function nativeCurrentPosition', '  function gpsSearchRadius') +
  ';this.nativePosition=nativeCurrentPosition;', ctx);
 const pending = ctx.nativePosition({ Plugins: { Geolocation: geo } }, () => allowed);
 allowed = false;
 finishCheck({ location: 'prompt', coarseLocation: 'prompt' });
 await assert.rejects(pending, { name: 'AbortError' });
 assert.equal(prompts, 0);
});
test('Nearby never prompts on an already retired browser route',async()=>{
 const nearby=read('nearby.js');let requests=0;
 const ctx={DOMException,window:{isSecureContext:true},navigator:{geolocation:{getCurrentPosition(resolve){requests++;resolve({coords:{}})}}}};
 vm.runInNewContext(extract(nearby,'  async function nativeCurrentPosition','  function gpsSearchRadius')+';this.position=currentPosition;',ctx);
 await assert.rejects(Promise.resolve().then(()=>ctx.position(()=>false)),{name:'AbortError'});
 assert.equal(requests,0);
});
test('legacy Nearby does not send coordinates after logout or navigation with a connected panel', async () => {
 const source = read('nearby.js');
 const listeners = new Map();
 let actor = 'A';
 let generation = 1;
 let finishPosition;
 let providerCalls = 0;
 let removedMaps = 0;
 const status = { classList: { add() {}, remove() {} } };
 const ctx = {
  AbortController, DOMException, searchSequence: 0, gpsRequestPending: false,
  location: { href: 'https://qa.invalid/trip#places' },
  document: { body: { dataset: { tripView: 'places' } } },
  panel: { isConnected: true, dataset: {} }, status, results: { replaceChildren() {} },
  selectedPoint: null, manualSelectionSequence: 0, detailSelectionSequence: 0, currentSearchController: null,
  detail: { replaceChildren() {} }, placeNameSearchInput: {}, mapSearch: {}, mapShell: {},
  centerMarker: null, userMarker: { setLngLat() {} }, clearPoiMarkers() {},
  controls: { executeButton: {}, resetResults: {} }, gpsButton: { setAttribute() {}, removeAttribute() {} },
  window: {
   TravelMateCloud: { currentUserId: () => actor, currentIdentityGeneration: () => generation },
   addEventListener: (name, listener) => listeners.set(name, listener),
   removeEventListener: name => listeners.delete(name)
  },
  requestGpsConsent: async () => 'once',
  currentPosition: () => new Promise(resolve => { finishPosition = resolve; }),
  searchAt: async () => { providerCalls++; }, map: null,
  lastGps: null, lastPoint: null, searchLocationContext: null
 };
 vm.runInNewContext(extract(source, '  function captureGpsScope', '  function requireGpsScope') +
  extract(source, '    var displayedGpsScope;', '    async function executePlacesSearch') +
  ';this.search=executeGpsSearch;', ctx);

 const position = { coords: { latitude: 1, longitude: 2, accuracy: 20 } };
 const first = ctx.search();
 await new Promise(setImmediate);
 actor = 'B';
 generation++;
 listeners.get('travelmate:account-context-changed')({ type: 'travelmate:account-context-changed' });
 finishPosition(position);
 await first;
 assert.equal(ctx.lastGps, null);
 assert.equal(providerCalls, 0);
 assert.equal(listeners.size, 0);

 const second = ctx.search();
 await new Promise(setImmediate);
 ctx.document.body.dataset.tripView = 'plan';
 listeners.get('travelmate:viewchange')({ type: 'travelmate:viewchange' });
 ctx.document.body.dataset.tripView = 'places';
 finishPosition(position);
 await second;
 assert.equal(providerCalls, 0);
 assert.equal(listeners.size, 0);

 ctx.map = { easeTo() {}, remove() { removedMaps++; } };
 const current = ctx.search();
 await new Promise(setImmediate);
 finishPosition(position);
 await current;
 assert.equal(providerCalls, 1);
 assert.equal(ctx.lastGps.lat, 1);
 assert.ok(listeners.has('travelmate:account-context-changed'));
 actor = 'A';
 generation++;
 listeners.get('travelmate:account-context-changed')({ type: 'travelmate:account-context-changed' });
 assert.equal(ctx.lastGps, null);
 assert.equal(ctx.lastPoint, null);
 assert.equal(ctx.map, null);
 assert.equal(removedMaps, 1);
 assert.equal(listeners.size, 0);

 let activeProviderSignal;
 let finishProvider;
 ctx.searchAt = (_, __, ___, request, guidance, gpsScope) => {
  activeProviderSignal = gpsScope.signal;
  return new Promise(resolve => { finishProvider = resolve; });
 };
 const inFlight = ctx.search();
 await new Promise(setImmediate);
 finishPosition(position);
 await new Promise(setImmediate);
 assert.equal(activeProviderSignal.aborted, false);
 ctx.document.body.dataset.tripView = 'plan';
 listeners.get('travelmate:viewchange')({ type: 'travelmate:viewchange' });
 assert.equal(activeProviderSignal.aborted, true);
 assert.equal(ctx.lastGps, null);
 finishProvider();
 await inFlight;
 assert.equal(listeners.size, 0);
});
test('map script timeout clears the failed loader so a later search can recover',async()=>{
 const src=read('nearby.js'); let watchdog;let token=0;const nodes=[];
 const ctx={mapLibraryPromise:null,window:{},setTimeout(fn){watchdog=fn;return ++token;},clearTimeout(){},
  document:{createElement(type){const item={type,remove(){this.removed=true;}};nodes.push(item);return item;},head:{appendChild(){}}},
  enableRtlText:lib=>Promise.resolve(lib)};
 vm.runInNewContext(extract(src,'  function loadMapLibrary()','  function keepHebrewOrEnglishLabels')+';this.load=loadMapLibrary;',ctx);
 const lost=ctx.load(); assert.equal(typeof watchdog,'function'); watchdog();
 await assert.rejects(lost); assert.ok(nodes[0].removed&&nodes[1].removed);
 const good=ctx.load(); ctx.window.maplibregl={ready:true};nodes[3].onload();
 assert.equal(await good,ctx.window.maplibregl);
});
test('reconnect coalesces duplicate broadcasts and suppresses old-account results',async()=>{
 const source=read('cloud-sync.js');const listeners=new Map(),events=[];
 let resolve,flight;const retry=()=>{flight=new Promise(r=>{resolve=r;});};retry();
 const ctx={window:{addEventListener:(n,fn)=>listeners.set(n,fn),dispatchEvent:o=>events.push(o)},
   authGeneration:1,activeUserId:()=> 'A',navigator:{onLine:true},getLocalTrips:()=>[],visibleTrips:x=>x,
   syncLocalTrips:()=>flight,CustomEvent:class{constructor(type){this.type=type;}}};
 vm.runInNewContext(extract(source,'  function retryPendingTrips()','  function captchaToken()')+
   extract(source,"  window.addEventListener('online', function ()","  window.TravelMateCloud ="),ctx);
 listeners.get('online')();listeners.get('online')();resolve([]);await new Promise(setImmediate);assert.equal(events.length,1);
 retry();listeners.get('online')();ctx.authGeneration++;resolve([]);await new Promise(setImmediate);assert.equal(events.length,1);
 retry();listeners.get('online')();ctx.navigator.onLine=false;resolve([]);await new Promise(setImmediate);assert.equal(events.length,1);
});
test('Today Brief delegates to the canonical recommendation and rejects stale actions',()=>{
 const s=read('today-brief.js');const bind=extract(s,'function smart()','function phase(');
 const before={id:1};let canonical=before,clicks=0;
 const action={isConnected:true,click(){clicks++;},getAttribute(){return '#places';},textContent:'למקומות'};
 const card={hidden:false,dataset:{},querySelector(sel){return sel==='h2'?{textContent:'הצעה'}:action;}};
 const ctx={document:{querySelector:()=>card},tripScope:()=>canonical,sameScope:(a,b)=>a===b,t:v=>v||''};
 vm.runInNewContext(bind+';this.run=activateSmartSuggestion;',ctx);
 ctx.run({isConnected:true,_todayBriefSuggestion:{scope:before,action}});assert.equal(clicks,1);
 canonical={id:2};ctx.run({isConnected:true,_todayBriefSuggestion:{scope:before,action}});assert.equal(clicks,1);
});
