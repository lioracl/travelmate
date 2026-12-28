'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
const {createRequire}=require('node:module');
const {read,pause,trip,runtime,ledger}=require('../tm22/runtime.cjs');

// Same TripStore and member/session fixture as the frozen TM21 selection tests.
const file=require.resolve('../tm21-places-selection.test.js');
const code=read('tests/tm21-places-selection.test.js');
const first=code.indexOf('for(const [name,search]');
assert.ok(first>0);
const {fixture,slice}=vm.runInNewContext(code.slice(0,first)+'\n({fixture,slice})',
  {require:createRequire(file),__dirname:path.dirname(file),URLSearchParams});
function view(){
  const f=fixture(), s=f.ctx;
  let picks=[],opened=[],back=0,status={};
  const node=()=>({isConnected:true,dataset:{},children:[],listeners:{},textContent:'',
    setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];},removeAttribute(k){delete this[k];},
    append(...nodes){this.children.push(...nodes);},prepend(...nodes){this.children.unshift(...nodes);},
    addEventListener(k,fn){this.listeners[k]=fn;},click(){if(!this.disabled)this.listeners.click();}});
  Object.assign(s,{screen:'08',query:'',category:'all',disposed:false,root:{isConnected:true,querySelector:()=>status},
    history:{back(){back++;}},document:{createElement:node,body:{dataset:{tripView:'places'}}},URL,
    renderVersion:1,placeViewVersion:1,identity:s.context(),assetBase:'https://offline.invalid/assets/',
    open:(...args)=>opened.push(args),media:node,dispose:()=>{s.disposed=true;},
    label:()=>'',location:{...s.location,href:'https://offline.invalid/index.html?id=T&owner=A'}});
  vm.runInContext(slice('el','back')+slice('matchesCategory','returnFromPlan')+
    slice('rowsFor','renderResults')+slice('matchingProviderPlaces','providerShelf'),s);
  function button(picker=false){
    s.draftPicker=picker?{select:p=>{picks.push(p.name);return true;}}:null;
    const scope=s.context(),p=s.places(scope)[0];
    return s.row(p,scope).children[0];
  }
  return {...f,s,button,picks,opened,status,back:()=>back};
}
for(const invalid of [{ownerId:'B'},{tripId:'U'},{deletedAt:'2028-01-02'},{deletePending:true},{deleted_at:'gone'}]){
  test('08/11/12/53 | a nested place with '+JSON.stringify(invalid)+' cannot disclose private data',()=>{
    const f=view();Object.assign(f.trip.savedPlaces[0],invalid);
    const c=f.s.context();
    assert.equal(f.s.places(c).length,0);
    assert.equal(f.s.uniquePlace(c,'7'),null);
    assert.equal(f.render().includes('A only'),false);
  });
}
for(const kind of ['valid','retired','duplicate','owner','gone']){
  test('53 | back resolves the current saved identity or returns to its list: '+kind,()=>{
    const f=view(), s=f.s, place=f.trip.savedPlaces[0];
    Object.assign(s,{screen:'53',selectedId:String(place.id),providerDetail:null,draftPicker:null,planFreeTime:null,
      savedDetailOpener:{screen:'12',key:'place-'+place.id},placementControl:()=>null});
    s.root.querySelector=()=>null;
    vm.runInContext(slice('back','closeSub'),s);
    if(kind==='retired')place.deletedAt='2028-01-02';
    if(kind==='owner')place.ownerId='B';
    if(kind==='gone')f.trip.savedPlaces=[];
    if(kind==='duplicate')f.trip.savedPlaces.push({...place});
    s.back();
    assert.deepEqual(f.opened,kind==='valid'?[['11',null,String(place.id)]]:[['12']]);
  });
}
for(const bad of ['','  ',{},false,[]]){
  test('08 | reject ambiguous row identifiers '+JSON.stringify(bad),()=>{
    const f=view();f.trip.savedPlaces[0].id=bad;
    assert.equal(f.s.places(f.s.context()).length,0);
    assert.equal(f.s.uniquePlace(f.s.context(),String(bad)),null);
  });
}
test('08 | same local ID held by an unowned row still blocks access to the visible duplicate',()=>{
  const f=view();f.trip.savedPlaces.push({id:7,ownerId:'B',name:'PRIVATE'});
  assert.equal(f.s.places(f.s.context()).length,1);
  assert.equal(f.s.uniquePlace(f.s.context(),7),null);
  assert.equal(f.button().disabled,true);
});
test('08 | a retired live user blocks the previous owner even before the navigation snapshot changes',()=>{
  const f=view();
  f.s.window.TravelMateCloud.currentUserId=()=> 'B';
  assert.equal(f.s.context(),null);
});
for(const picker of [true,false])for(const changed of [true,false]){
  test('08 | '+(picker?'activity picker':'details')+' admits only the rendered place, replacement='+changed,()=>{
    const f=view();const click=f.button(picker);
    f.trip.savedPlaces=[{...f.trip.savedPlaces[0],name:changed?'Replacement':'Park'}];
    click.click();
    assert.deepEqual(f.picks,(!changed&&picker)?['Park']:[]);
    assert.equal(f.opened.length,(!changed&&!picker)?1:0);
    assert.equal(f.back(),(!changed&&picker)?1:0);
    if(changed)assert.ok(f.status.textContent);
  });
}
for(const extra of [{tripId:'U'},{ownerId:'B'},{deletedAt:'2028-01-02'},{deletePending:true}]){
  test('12/65 | linked activity with '+JSON.stringify(extra)+' cannot be edited or exported from this trip',()=>{
    const f=view(), p=f.trip.savedPlaces[0];p.linkedActivityId='linked';
    f.trip.activities=[{id:'linked',savedPlaceId:7,date:'2028-03-01',...extra}];
    const relation=f.s.relationship(f.trip,p);
    assert.ok(relation.protected);
    assert.equal(relation.activity,undefined);
    assert.equal(relation.scheduled,null);
  });
}
for(const conflict of ['duplicate','reverse','hotel','deleted','orphan']){
  test('12 | neither status filter claims a protected '+conflict+' relationship',()=>{
    const f=view(),p=f.trip.savedPlaces[0];
    p.linkedActivityId='a';
    const a={id:'a',savedPlaceId:p.id,date:'2028-03-01'};
    f.trip.activities=[a];
    if(conflict==='duplicate')f.trip.savedPlaces.push({...p});
    if(conflict==='reverse')f.trip.activities.push({...a,id:'b'});
    if(conflict==='hotel')a.linkedHotelId='other';
    if(conflict==='deleted')a.deletedAt='2028-03-01';
    if(conflict==='orphan')delete p.linkedActivityId;
    f.s.screen='12';
    if(conflict!=='duplicate')assert.equal(f.s.relationship(f.trip,p).protected,true);
    for(const filter of ['scheduled','only']){
      f.s.savedMode=filter;
      assert.equal(f.s.rowsFor(f.s.context(),null).length,0);
    }
    f.s.savedMode='all';
    assert.ok(f.s.rowsFor(f.s.context(),null).length);
  });
}
test('12 | two places cannot both claim the same visit, including an invalid hidden row',()=>{
  const f=view(),p=f.trip.savedPlaces[0];p.linkedActivityId='a';
  f.trip.savedPlaces.push({id:'x',name:'',linkedActivityId:'a'});
  f.trip.activities=[{id:'a',savedPlaceId:7,date:'2028-03-01'}];
  assert.ok(f.s.relationship(f.trip,p).protected);
});
test('12 | a fully matching legacy relationship and unrelated null rows are safe to read',()=>{
  const f=view(),p=f.trip.savedPlaces[0];p.linkedActivityId='a';
  f.trip.savedPlaces.push(null);
  f.trip.activities=[null,{id:'a',savedPlaceId:7,ownerId:'A',tripId:'T',date:'2028-03-01'}];
  assert.equal(f.s.relationship(f.trip,p).activity.id,'a');
  assert.equal(f.s.uniquePlace(f.s.context(),'7').name,'Park');
});

function syntheticView(){
  const f=view(),s=f.s;
  const src=read('assets/v121-places40.js');
  const a=src.indexOf('async function openWithLinks('), b=src.indexOf('function open(',a+1);
  assert.ok(a>0&&b>a);
  vm.runInContext(src.slice(a,b)+slice('providerDetailSave','details'),s);
  s.savedRead=null;
  const projected=pause(), active=s.window.TravelMateCloud;
  active.currentSessionLease=()=>({actor:'A',generation:7,lineage:'test'});
  active.refreshOwnedItineraryProjection=async()=>{await projected.wait();return true;};
  return {...f,projected,active};
}
for(const effect of ['load','new name','in place','new owner','duplicate','expired route','observer gone']){
  test('11 | delayed list admission validates what was selected after '+effect,async()=>{
    const f=syntheticView(),s=f.s,button=f.button(),scope=s.context();
    const pending=s.openWithLinks(scope,'11',button,'7',f.active);
    await f.projected.started;
    assert.equal(button['aria-busy'],'true');
    if(effect==='new name')f.trip.savedPlaces=[{...f.trip.savedPlaces[0],name:'new'}];
    if(effect==='in place')f.trip.savedPlaces[0].address='new';
    if(effect==='load')f.trip.savedPlaces=[{...f.trip.savedPlaces[0],linkedActivityId:'link'}];
    if(effect==='new owner')f.trip.savedPlaces[0].ownerId='B';
    if(effect==='duplicate')f.trip.savedPlaces.push({id:7,name:''});
    if(effect==='expired route')s.location.href+='#left';
    if(effect==='observer gone')button.isConnected=false;
    f.projected.resume();await pending;
    assert.equal(f.opened.length,effect==='load'?1:0);
    assert.equal(button['aria-busy'],undefined);
  });
}
for(const mode of ['foreign','unrelated','matched','retired','duplicate']){
  test('11 | stored identity for local source marker: '+mode,()=>{
    const f=syntheticView(),s=f.s;
    const place={name:'Park',providerIds:['park'],sourceId:'park'};
    s.providerDetail={place};
    const p=f.trip.savedPlaces[0];
    p.sourceId=mode==='unrelated'?'else':'park';
    f.trip.savedPlaces.push(null);
    if(mode==='foreign')p.tripId='OTHER';
    if(mode==='retired')p.deletedAt='2028-01-01';
    if(mode==='duplicate')f.trip.savedPlaces.push({...p,id:'8'});
    const save=s.providerDetailSave(s.context(),place);
    assert.equal(save.getAttribute('aria-pressed'),String(mode==='matched'));
    if(mode==='matched')assert.match(save.textContent,/הסרה/);
    if(mode==='unrelated')assert.match(save.textContent,/שמירת/);
    if(!['matched','unrelated'].includes(mode)) {
      assert.equal(save.disabled,true);
      assert.doesNotMatch(save.textContent,/הסרה/);
    }
  });
}

async function placesWriter(t,extra={}){
  const savedPlaces=[{id:'7',name:'Museum',tripId:'one',ownerId:'A',...extra}];
  const c=await runtime(t,ledger([trip('one','A',{savedPlaces})]));
  await c.cloud.getTrip('one','A');
  const f=view(), s=f.s;
  c.win.TravelMateNext25Source={snapshot:()=>({tripId:'one',ownerId:'A',userId:'A',epoch:11})};
  s.window=c.win;s.crypto=c.win.crypto;s.document.dispatchEvent=()=>true;s.Event=Event;
  s.location={search:'?id=one&owner=A',href:'https://fixture.invalid/?id=one&owner=A'};
  const scope=s.context(),place=scope.trip.savedPlaces[0],guard=s.itemGuard(scope);
  const fields={date:'2028-02-29',time:'11:00',duration:55,title:'Museum',locationName:'Park'};
  const lineage=c.cloud.currentSessionLease().lineage;
  return {...c,s,scope,guard,place,schedule:()=>s.createPlaceSchedule(scope,place,fields,guard,lineage)};
}
test('65 | a local visit and its undo re-read both owned storage copies',async t=>{
  const x=await placesWriter(t), receipt=await x.schedule();
  assert.ok(receipt.activityId);
  for(const row of [x.disk(),x.backup()]){
    assert.equal(row.savedPlaces[0].linkedActivityId,receipt.activityId);
    assert.equal(row.activities.filter(a=>a.savedPlaceId==='7').length,1);
    assert.equal(row.budget,75);
  }
  await receipt.undo(x.guard);
  for(const row of [x.disk(),x.backup()]){
    assert.equal(row.savedPlaces[0].linkedActivityId,undefined);
    assert.deepEqual(row.activities.map(a=>a.id),['x']);
  }
});
test('65 | under-lock writer refuses a nested foreign place even with an admitted parent trip',async t=>{
  const x=await placesWriter(t,{ownerId:'B'}),before=JSON.stringify(x.disk());
  await assert.rejects(x.schedule(),/PLACE_CHANGED/);
  assert.equal(JSON.stringify(x.disk()),before);
  assert.equal(x.server.writes.length,0);
});

for(const linked of [false,true]) for(const changed of [false,true]) {
  test('12 | single ICS pinned to screen, linked='+linked+' replacement='+changed,async()=>{
    const f=view(),s=f.s, downloads=[];
    const item={id:'visit',savedPlaceId:'7',title:'Park activity',time:'10:00',date:'2028-02-29'};
    if(linked){f.trip.savedPlaces[0].linkedActivityId=item.id;f.trip.activities=[item];}
    else Object.assign(f.trip.savedPlaces[0],{date:item.date,time:item.time});
    const src=read('assets/v121-plan-activity.js'),a=src.indexOf('function deriveCalendarItem('),b=src.indexOf('function calendarRows(',a+1);
    assert.ok(a>0&&b>a);
    vm.runInContext(src.slice(a,b),s);
    s.window.TravelMateActivityPresentation={calendarRecord:s.calendarRecord,singleCalendarControl:s.singleCalendarControl};
    s.window.TravelMateCalendarExportUI={download:event=>downloads.push(event)};
    s.window.TravelMateCalendarExport={eligible:r=>!!r.date&&!!r.time,deriveEvent:async(t,row)=>row};
    s.btn=(text,run)=>{const k=s.document.createElement('button');k.click=run;return k;};
    const container=s.document.createElement('div'),scope=s.context();
    if(changed) {
      if(linked)f.trip.activities=[{...item,time:'23:00'}];
      else f.trip.savedPlaces=[{...f.trip.savedPlaces[0],time:'23:00'}];
    }
    s.itemTools(container,scope,scope.trip.savedPlaces[0]);
    await container.children.find(k=>k.dataset.waveSingleIcs==='').click();
    assert.deepEqual(downloads.map(x=>x.time),changed?[]:['10:00']);
  });
}

// PR157: model the existing advisory path with its real planner and synthetic coordinates only.
function guidance(){
  const env={window:{dispatchEvent(){}},document:{querySelectorAll:()=>[],documentElement:{},createElement:()=>({})},
    Date,URL,CustomEvent:class{},navigator:{onLine:false},MutationObserver:class{observe(){}}};
  vm.runInNewContext(read('assets/trip-context.js'),env);
  env.window.TravelMateOpeningHours={statusAtMinutes:()=>({state:'open'})};
  vm.runInNewContext(read('assets/nearby.js'),env);
  return {helper:env.window.TravelMateTripContext,html:env.window.TravelMateNearbyTest};
}
const stops=[{id:'a',name:'A',lat:32.101,lon:34.800},{id:'b',name:'B',lat:32.102,lon:34.801},
  {id:'c',name:'C',lat:32.103,lon:34.802}];
const search={lat:32.1,lon:34.8,availableMinutes:90,requestedAt:'2028-03-01T08:00:00Z',routeStops:3};

for(const prop of ['travelMinutesBefore','transitionMinutes','travelMinutes']){
  test('56 | never borrow '+prop+' from another leg for an unknown onward location',async()=>{
    const {helper,html}=guidance(),next={id:'n',scheduleMode:'fixed',time:'10:00',[prop]:2};
    const request={...search,nextFixedActivity:{record:next}};
    assert.equal(helper.estimateTravelMinutes(stops[0],next).minutes,2,'original Plan data kept');
    const results={dataset:{},querySelector:()=>null,querySelectorAll:()=>[],removeAttribute(){}};
    const returned=await html.applyContextualResults(results,stops.map(p=>({...p,openingHours:'24/7'})),request);
    assert.equal(returned.length,3,'uncertainty cannot hide the matching places');
    assert.equal(results.dataset.contextualYellowCount,'3');
    assert.equal(helper.buildMiniRoute(stops,request),null);
  });
}
test('56 | a saved zero-duration transfer cannot erase a long return trip',()=>{
  const {helper}=guidance();
  const far={id:'far',lat:35.68,lon:139.7,travelMinutesBefore:0};
  assert.equal(helper.buildMiniRoute(stops,{...search,nextFixedActivity:{record:far}}),null);
});
test('56 | fit and advisory warning both retain the actual trip window',()=>{
  const {helper}=guidance();
  for(const invalid of [null,'',false,[],NaN]){
    const fit=helper.classifyNearbyTimeFit({availableMinutes:90,outboundMinutes:invalid,openingState:'open'});
    assert.equal(fit.travelKnown,false);
    assert.equal(fit.status,'yellow');
    assert.equal(fit.usableMinutes,null);
    assert.equal(fit.constrained,true);
  }
  assert.equal(helper.classifyNearbyTimeFit({availableMinutes:60,outboundMinutes:0}).status,'green');
});
for(const [n,limit] of [[3,150],[2,75],[0,60]])test('56 | '+n+' different stops fit '+limit+' minutes',()=>{
  const {helper}=guidance();
  const route=helper.buildMiniRoute(stops,{...search,availableMinutes:limit});
  assert.equal(route?.stops.length||0,n);
  if(route)assert.ok(route.totalEstimatedMinutes<=limit&&route.totalTravelMinutes>0);
});
test('56 | two listings for one place never make a two-stop route',()=>{
  const {helper}=guidance();
  assert.equal(helper.buildMiniRoute([stops[0],{...stops[0],name:'A again'}],search),null);
  const mixed=helper.buildMiniRoute([stops[0],...stops],{...search,availableMinutes:150});
  assert.equal(new Set(mixed.stops.map(x=>x.place.id)).size,3);
});
test('56 | a saved prior-leg estimate is not reused when the destination does have coordinates',()=>{
  const {helper}=guidance(),next={...stops[2],id:'n',travelMinutesBefore:120};
  const route=helper.buildMiniRoute(stops.slice(0,2),{...search,nextFixedActivity:{record:next}});
  assert.equal(route.stops.length,2);
  assert.ok(route.onwardMinutes>0 && route.onwardMinutes<30);
});
for(const [k,extra] of Object.entries({owner:{ownerId:'B'},trip:{tripId:'other'},retired:{deletedAt:'2026'},pending:{deletePending:true}})){
  test('55/56 | '+k+' row cannot name a fixed activity or mask an available gap',()=>{
    const {helper}=guidance(),now=new Date(2028,1,29,9),date='2028-02-29';
    const fixed={date,scheduleMode:'fixed',duration:30};
    const actual={...fixed,id:'own',ownerId:'A',tripId:'one',time:'12:00',title:'owned'};
    const row=trip('one','A',{activities:[actual],savedPlaces:[{...fixed,id:'other',time:'09:05',name:'PRIVATE',...extra}]});
    assert.equal(helper.nextFixedActivity(row,now).record.id,'own');
    assert.equal(helper.availableMinutesForNearby(row,now),150);
    assert.deepEqual(Array.from(helper.recordsForDate(row,date),x=>x.record.id),['own']);
  });
}
test('55 | unrelated null rows do not crash the clock or hide the real next commitment',()=>{
  const {helper}=guidance();
  const model=trip('one','A',{activities:[null,{date:'2028-02-29',id:'x',time:'10:00',scheduleMode:'fixed'}]});
  assert.equal(helper.nextFixedActivity(model,new Date(2028,1,29,9)).record.id,'x');
});

for (const value of [false,true,[],{},' ','01.2N']) test('55 | invalid map input '+JSON.stringify(value)+' does not become a known location',()=>{
  const {helper}=guidance();
  assert.equal(helper.coordinates({lat:value,lon:0}),null);
  assert.equal(helper.coordinates({lat:0,lon:value}),null);
  assert.equal(helper.coordinates({lat:'0',lon:0}).lat,0);
});
function lateGuidance(when,change){
  const src=read('assets/nearby.js'),start=src.indexOf('    async function searchAt(');
  const middle=src.indexOf('    async function executeGpsSearch',start);
  const eventStart=src.indexOf("    panel.addEventListener('travelmate:contextual-nearby',");
  const eventEnd=src.indexOf("    mapButton.addEventListener",eventStart);
  assert.ok(start>0 && middle>start && eventEnd>eventStart && eventStart>middle);
  const now=new Date(2028,1,29,8),model=trip('one','A',{activities:[{id:'next',title:'Private',date:'2028-02-29',time:'12:00',lat:32,lon:34,scheduleMode:'fixed'}]});
  let stamp=+now, pendingHint;
  let actor='A',epoch=1,gps=0,asks=0,queries=0,matrix=0,events=0,handler;
  const clock={search:'?id=one&owner=A'},store={getRouteTrip:()=>structuredClone(model)},stats=()=>({gps,asks,queries,matrix,events});
  const mutate=point=>{if(when!==point)return;
    if(change==='half-hour')stamp+=30*60*1000;
    if(change==='trip')clock.search='?id=other&owner=A';
    if(change==='switch')actor='other';
    if(change==='aba')epoch+=2;
    if(change==='edit')model.activities[0].time='09:00';
    if(change==='retire')model.deletedAt='2028-02-29';
  };
  const results={dataset:{},querySelector:()=>null,querySelectorAll:()=>[],removeAttribute(){},dispatchEvent(){events++}};
  const panel={dataset:{},addEventListener(k,fn){handler=fn},querySelector:()=>({value:'800'})};
  const env={panel,results,Date:class extends Date{constructor(...args){super(...(args.length?args:[stamp]));}},URL,URLSearchParams,AbortController,CustomEvent:class{},MutationObserver:class{observe(){}},
    location:clock,document:{querySelectorAll:()=>[],documentElement:{}},navigator:{onLine:true},window:{dispatchEvent(){},
      TravelMateCloud:{currentUserId:()=>actor,currentIdentityGeneration:()=>epoch},TravelMateTripStore:store,
      TravelMateRouting:{matrix:async()=>{matrix++;mutate('matrix');pendingHint=results.dataset.contextualRouting;return null}}},
    searchLocationContext:{type:'gps'},searchSequence:0,currentSearchController:null,currentPlaces:[],selectedCategoryKeys:['food'],
    gpsButton:{},mapSearch:{},controls:{executeButton:{},resetResults:{}},status:{classList:{remove(){},add(){}}},
    gpsRequestPending:false,placeNameSearchInput:{value:''},selectedPoint:null,lastPoint:null,lastGps:null,
    requestGpsConsent:async()=>{asks++;mutate('prompt');return 'once'},currentPosition:async()=>{gps++;mutate('gps');return {coords:{latitude:32.1,longitude:34.8,accuracy:3}}},
    normalizeCategoryKeys:x=>x,renderMapMarkers(){},queryFor:()=>'',isAbortError:()=>false,
    overpassPlaces:async()=>{queries++;mutate('lookup');return {elements:[]}},renderPlaces:()=>stops.slice()};
  vm.runInNewContext(read('assets/trip-context.js'),env);
  vm.runInNewContext(src,env);
  env.applyContextualResults=env.window.TravelMateNearbyTest.applyContextualResults;
  const gpsStart=src.indexOf('  function captureGpsScope('),gpsEnd=src.indexOf('  function requireGpsScope(',gpsStart);
  assert.ok(gpsStart>=0&&gpsEnd>gpsStart);
  Object.assign(env.window,{addEventListener(){},removeEventListener(){}});
  vm.runInNewContext(src.slice(gpsStart,gpsEnd)+src.slice(start,middle)+src.slice(eventStart,eventEnd),env);
  const detail={trip:structuredClone(model),now,bufferMinutes:30,categories:['food']};
  mutate('initial');
  return {results,stats,env,pendingHint:()=>pendingHint,run:()=>handler({detail}),auto:()=>env.searchAt(32.1,34.8,3)};
}
for(const [when,change] of [['initial','trip'],['initial','switch'],['prompt','aba'],['prompt','retire'],['gps','switch'],['gps','edit'],['lookup','trip'],['lookup','switch'],['matrix','aba'],['matrix','edit'],['matrix','retire'],['prompt','half-hour'],['gps','half-hour'],['matrix','half-hour'],['lookup','half-hour'],['none','stable']]){
  test('55 | contextual selection at '+when+' / '+change+' preserves matching places without stale advice',async()=>{
    const h=lateGuidance(when,change);await h.run();
    const lookup=['lookup','matrix','none'].includes(when),routed=['matrix','none'].includes(when);
    assert.deepEqual(h.stats(),{asks:+(when!=='initial'),gps:+!['initial','prompt'].includes(when),queries:+lookup,matrix:+routed,events:+(when==='none')});
    const currentResults=lookup && !(when==='lookup' && change==='switch');
    assert.equal(h.env.currentPlaces.length,currentResults?3:0);
    assert.equal(h.results.dataset.contextualRouting,when==='none'?'estimate':undefined);
    assert.equal(h.env.gpsRequestPending,false);
    if(currentResults)assert.equal(h.env.controls.resetResults.disabled,false);
  });
}
test('55 | automatic context invalidated by a rescheduled commitment during matrix lookup',async()=>{
  const h=lateGuidance('matrix','edit');await h.auto();
  assert.equal(h.stats().matrix,1);assert.equal(h.stats().events,0);
  assert.equal(h.env.currentPlaces.length,3);assert.equal(h.results.dataset.contextualRouting,undefined);
});

test('55 | only ordinary matching places appear while awaiting a scoped matrix response',async()=>{
  const h=lateGuidance('matrix','switch');await h.run();
  assert.equal(h.stats().matrix,1);
  assert.equal(h.pendingHint(),undefined);
  assert.equal(h.env.currentPlaces.length,3);
});

test('E1 • Undo visit signals the specific activity once after verified restoration',async t=>{
  const x=await placesWriter(t),out=[];
  x.win.document=x.s.document;
  x.s.document.dispatchEvent=e=>{if(e.type==='travelmate:activities-updated')out.push({...e.detail,remaining:x.disk().activities.length});};
  x.load('assets/event-contracts.js');
  const receipt=await x.schedule();
  assert.ok(receipt.activityId);assert.deepEqual(out,[]);
  await receipt.undo(x.guard);
  assert.deepEqual(out,[{tripId:'one',activityId:receipt.activityId,action:'undo',source:'places',remaining:1}]);
});

for(const mode of ['no-op','change','retired','lease'])test('E1 • time edit receipt and pending Undo only admit a live change '+mode,async t=>{
  const x=await placesWriter(t),out=[],activity=x.scope.trip.activities[0],before={...activity,time:'10:00'};
  const token=x.cloud.currentSessionLease().lineage;
  const next=mode==='no-op'?before.time:'11:00';
  let visible=true,epoch=token,count=0;
  x.win.TravelMateEvents={names:{activitiesUpdated:'updated'},emit(name,detail){out.push({...detail});}};
  x.win.TravelMateCloud={...x.cloud,currentSessionLease:()=>({lineage:epoch}),
   async editOwnedSavedPlaceTime(binding,active){
    assert.ok(active());count++;
    assert.equal(binding.time,count===1?next:before.time);
    const saved={...x.scope.trip,activities:[{...before,time:binding.time}]};
    if(count===2){
     if(mode==='retired')visible=false;
     if(mode==='lease')epoch='other';
    }
    return saved;
   }};
  const receipt=await x.s.editPlaceTime(x.scope,x.place,before,next,()=>visible,token,false);
  if(mode==='no-op'){assert.equal(receipt.changed,false);assert.equal(receipt.undo,null);}
  else{
   assert.ok(receipt.undo);
   await receipt.undo(()=>visible);
  }
  assert.deepEqual(out,mode==='change'?[{tripId:'one',activityId:before.id,source:'places',action:'undo'}]:[]);
  assert.equal(count,mode==='no-op'?1:2);
});
test('E1 • retirement in the final microtask of a restored visit prevents an obsolete event',async t=>{
 const x=await placesWriter(t),out=[];
 x.win.TravelMateEvents={names:{activitiesUpdated:'updated'},emit(name,detail){out.push({...detail});}};
 const receipt=await x.schedule(),cloud=x.win.TravelMateCloud;
 let visible=true,matched=false;
 x.win.TravelMateCloud={...cloud,async editTripFields(...args){
  const row=await cloud.editTripFields(...args);
  return new Proxy(row,{get(target,key){
   if(key==='saved'){matched=true;queueMicrotask(()=>{visible=false;});}
   return target[key];
  }});
 }};
 await receipt.undo(()=>visible&&x.guard());
 assert.equal(matched,true);assert.equal(visible,false);
 assert.deepEqual(out,[]);assert.equal(x.disk().activities.length,1);
});

function filters08(){
 const f=view(),s=f.s,source=read('assets/v121-places40.js'),made=[],scrolled=[];
 const categories=source.slice(source.indexOf('var categories = [['),source.indexOf('var script = document.currentScript'));
 vm.runInContext(categories+slice('categoryBar','reviewMap')+slice('closeSub','placementControl')+slice('open','openProviderDetails'),s);
 const orig=s.document.createElement;
 function chips(n){return [n,...n.children.flatMap(chips)].filter(x=>x.dataset.p40Category!==undefined||x===n);}
 s.document.createElement=tag=>{
  const n=orig(tag),append=n.append.bind(n);
  Object.assign(n,{append(...items){for(const x of items)x.parentElement=n;append(...items);},
   focus(){s.document.activeElement=n;},
   querySelectorAll:k=>k.includes('category')?chips(n).filter(x=>x.dataset.p40Category):[],
   getBoundingClientRect(){return n.dataset.p40Category===s.category?s.selectedBox:{left:0,right:300};},
   scrollBy(delta){scrolled.push(delta.left);}
  });
  made.push(n);return n;
 };
 f.trip.savedPlaces=[{id:'a',name:'Café',category:'cafe'},{id:'b',name:'Museum',category:'museum'},
  {id:'c',name:'Park',category:'park'},{id:'z',ownerId:'B',name:'Private',category:'park'}];
 s.window.TravelMateHistory={pushOverlay(){},closeOverlay(){}};
 Object.assign(s,{mapCategories:new Set(),mapResults:false,mapSelection:null,selectedBox:{left:10,right:100},
  overlay:false,invoker:null,hubScrollTop:0,titles:{'10':'Map','11':'Detail','12':'Saved','64':'Filters','08':'Places'},
  planFreeTime:null,cancelProviderSearch:null,sortOrder:'original',savedMode:'all',placementOrigin:'11',providerDetail:null,
  placementOpenerKey:null,savedDetailOpener:null,renderResults(){s.names=Array.from(s.rowsFor(s.context()),p=>p.name);},
  render(){s.renderVersion++;s.nav=s.screen==='10'?s.mapCategoryBar():s.categoryBar();s.renderResults();}});
 const head=s.document.createElement('h1');
 s.root.querySelectorAll=k=>s.nav.querySelectorAll(k);
 s.root.querySelector=k=>k==='h1'?head:k.includes('aria-pressed')?s.nav.querySelectorAll(k).find(n=>n['aria-pressed']==='true'):null;
 s.root.contains=()=>false;
 s.render();
 return {...f,s,scrolled,chip:k=>s.nav.querySelectorAll('category').find(n=>n.dataset.p40Category===k),
  enter:()=>s.open('10',{dataset:{p40Key:'screen-10'}}),back:()=>s.closeSub(true)};
}
for(const next of ['cafes','all'])test('L3 • 08 → 10 uses the newly chosen category after an earlier map session: '+next,()=>{
 const f=filters08();f.chip('parks').click();f.enter();assert.deepEqual(f.s.names,['Park']);
 f.chip('attractions').click();assert.deepEqual(f.s.names,['Museum','Park']);
 f.back();assert.deepEqual(f.s.names,['Park']);f.chip(next).click();
 const selected=next==='all'?['Café','Museum','Park']:['Café'];
 assert.deepEqual(f.s.names,selected);f.enter();
 assert.deepEqual(f.s.names,selected);assert.equal(f.chip(next)['aria-pressed'],'true');
});
for(const [side,box,dx] of [['RTL',{left:-38,right:4},-38],['LTR',{left:288,right:332},32],['visible',{left:1,right:38},0]]){
 test('L3 • 08 reveals selected category after leaving filters, keeping the opener vertical position: '+side,()=>{
  const f=filters08();f.s.open('64',{dataset:{p40Key:'screen-64'}});
  f.s.category='parks';f.s.selectedBox=box;f.back();assert.deepEqual(f.s.names,['Park']);
  assert.deepEqual(f.scrolled,dx?[dx]:[]);
 });
}
test('L3 • a detached category cannot change the live map or show a foreign row',()=>{
 const f=filters08(),old=f.chip('parks');f.enter();old.click();assert.deepEqual(f.s.names,['Café','Museum','Park']);
 f.rotate();f.chip('attractions').click();assert.equal(f.s.disposed,true);
});

test('L3 • choosing the same category explicitly resets extra map filters and updates the chip',()=>{
 const f=filters08();f.chip('parks').click();f.enter();f.chip('cafes').click();f.back();
 f.chip('parks').click();f.enter();
 assert.deepEqual(f.s.names,['Park']);assert.equal(f.chip('cafes')['aria-pressed'],'false');
 assert.equal(f.chip('parks')['aria-pressed'],'true');
});
test('L3 • returning from the map without changing selection preserves its multi-category results',()=>{
 const f=filters08();f.chip('parks').click();f.enter();f.chip('attractions').click();f.back();f.enter();
 assert.deepEqual(f.s.names,['Museum','Park']);
});
test('L3 • screen 08 exposes the local count for speech and a non-color selected state in both themes',()=>{
 const {s}=filters08(),body=s.document.createElement('div');
 Object.assign(s,{routeButton:()=>s.document.createElement('button'),header:()=>s.document.createElement('header'),
  search:()=>s.document.createElement('input'),map:()=>s.document.createElement('div'),resultList:()=>{},providerShelf:()=>{}});
 vm.runInContext(slice('hub','permission'),s);
 s.hub(body,s.context());
 const count=body.children.find(n=>n.dataset.p40Count!==undefined);
 assert.equal(count['aria-live'],'polite');assert.equal(count['aria-atomic'],'true');
 assert.match(read('assets/v121-places40.css'),/\.p40\[data-wave-screen="08"\] \.p40-categories \.p40-chip\[aria-pressed="true"\]\s*\{[^}]*text-decoration[^:]*:\s*underline/);
});

for(const key of ['all','parks'])test('L3 • explicit All (including final toggle off) survives map-list-map: '+key,()=>{
 const f=filters08();f.chip('parks').click();f.enter();f.chip(key).click();
 assert.equal(f.chip('all')['aria-pressed'],'true');
 f.back();assert.deepEqual(f.s.names,['Park']);f.enter();
 assert.deepEqual(f.s.names,['Café','Museum','Park']);assert.equal(f.chip('all')['aria-pressed'],'true');
});
test('L3 • 10 shows active extra categories when collapsed and clears the label with All',()=>{
 const f=filters08();f.chip('cafes').click();f.enter();
 const more=f.s.nav.children.find(n=>n['aria-controls']==='p40-map-category-options');
 const visible=n=>[n.textContent,...(n.children||[]).map(visible)].join(' ');
 assert.equal(more['aria-expanded'],'false');
 assert.match(more['aria-label']||'',/בתי קפה/);assert.match(visible(more),/בתי קפה/);
 more.click();f.chip('shopping').click();more.click();
 assert.match(more['aria-label'],/קניות/);assert.match(more['aria-label'],/בתי קפה/);assert.match(visible(more),/2/);
 more.click();f.chip('all').click();more.click();
 assert.doesNotMatch(more['aria-label'],/קניות|בתי קפה/);
 assert.equal(more['aria-expanded'],'false');
});

test('L3 • 10 the visible count remains part of the accessible command name',()=>{
 const f=filters08();f.chip('cafes').click();f.enter();
 const more=f.s.nav.children.find(n=>n['aria-controls']==='p40-map-category-options');
 more.click();f.chip('shopping').click();more.click();
 assert.ok(more['aria-label'].includes(more.children.at(-1).textContent));
});

function lazyPlaces({initial=false,cache=false,mounted=false,memory=new Map(),onEvent=()=>{}}={}){
 const observed=[],localObservers=[],nodes=[],lookups=[],effects=[];
 const window={addEventListener(){},dispatchEvent(e){effects.push(e.type);onEvent(e);}};
 function element(){
  const queries=new Map(),events=new Map();
  return {nodeType:1,isConnected:true,dataset:{},style:{},value:'',classList:{toggle(){},add(){},remove(){},contains:()=>false},
   querySelector(k){if(!queries.has(k))queries.set(k,element());return queries.get(k);},
   querySelectorAll(){return [];},setAttribute(k,v){this[k]=v;},toggleAttribute(){},listeners:[],
   append(){},appendChild(){},insertAdjacentElement(){},insertAdjacentHTML(){},before(){},after(){},
   replaceChildren(){},addEventListener(k,cb){this.listeners.push(k);events.set(k,cb);},signal(k,detail){events.get(k)({detail});},contains(n){return n===this;},matches:()=>false,closest(){return null;}};
 }
 const doc={nodeType:9,currentScript:{dataset:{travelmateNearbyCacheOnly:String(cache)}},documentElement:element(),
  getElementById:()=>null,querySelectorAll(k){lookups.push(k);return nodes;},createElement:element,
  querySelector:k=>{lookups.push(k);return nodes.find(n=>!k.includes('initialized') || n.dataset.nearbyInitialized==='true')||null;}};
 function panel(isConnected=true,missing=''){
  const n=element();n.isConnected=isConnected;n.missing=missing;n.matches=k=>k==='[data-nearby-places]';
  const select=n.querySelector.bind(n);
  n.querySelector=k=>n.missing && k==='[data-nearby-'+n.missing+']'?null:select(k);
  n.closest=k=>n.matches(k)?n:null;
  n.ownerDocument=doc;n.firstElementChild=element();
  if(isConnected)nodes.push(n);return n;
 }
 if(initial){const p=panel();if(mounted)p.dataset.nearbyInitialized='true';}
 class Observer{
  constructor(cb){this.update=cb;}
  observe(root){this.root=root;(root===doc.documentElement?observed:localObservers).push(this);}
  disconnect(){this.stopped=true;}
 }
 function add(target,...addedNodes){
  observed.forEach(o=>{if(!o.stopped)o.update([{target,addedNodes}]);});
 }
 const env={window,document:doc,MutationObserver:Observer,navigator:{onLine:false},
  sessionStorage:{getItem:k=>memory.get(k)||null,removeItem:k=>memory.delete(k)},
  CustomEvent:class{constructor(type){this.type=type;}},location:{pathname:'/trip/italy-2028/',search:'?id=one'},
  URL,URLSearchParams,fetch(){assert.fail('no network');}};
 vm.runInNewContext(read('assets/nearby.js'),env);
 return {window,doc,nodes,panel,add,element,observed,localObservers,lookups,effects};
}
test('L4 • delayed Places does not bind a removed subtree instead of the live panel',()=>{
 const h=lazyPlaces(),lost=h.panel(false);
 h.add(h.doc.documentElement,lost);
 assert.equal(lost.dataset.nearbyInitialized,undefined);assert.equal(h.observed[0].stopped,undefined);
 const current=h.panel();h.add(h.doc.documentElement,current);
 assert.equal(current.dataset.nearbyInitialized,'true');assert.equal(h.observed[0].stopped,true);
 assert.equal(current.listeners.filter(n=>n==='nearby:search').length,1);
});
for(const missing of ['category','map-shell','map-button','status','results','radius','search','map-search','map','map-hint']){
 test('L4 • wait for all mounted controls and initialize exactly once: '+missing,()=>{
  const h=lazyPlaces(),p=h.panel(true,missing);
  h.add(h.doc.documentElement,p);
  assert.equal(p.dataset.nearbyInitialized,undefined);assert.equal(p.listeners.length,0);
  const controls=h.element();controls.closest=k=>p.closest(k);
  p.missing='';h.add(controls,h.element(),h.element());
  assert.equal(p.dataset.nearbyInitialized,'true');assert.equal(h.observed[0].stopped,true);
  assert.equal(h.window.TravelMateNearby.init(h.doc),0);
  assert.equal(p.listeners.filter(k=>k==='nearby:search').length,1);
 });
}
test('L4 • cache-only script never searches the document, mounts a panel or installs an observer',()=>{
 const h=lazyPlaces({initial:true,cache:true});
 assert.equal(h.nodes[0].dataset.nearbyInitialized,undefined);
 assert.equal(h.lookups.length,0);assert.equal(h.observed.length,0);
 assert.equal(typeof h.window.TravelMateNearby.readDestinationCache,'function');
});
test('L4 • existing panel and a previously bound panel do not need a document-wide observer',()=>{
 for(const mounted of [false,true]){
  const h=lazyPlaces({initial:true,mounted});
  assert.equal(h.nodes[0].dataset.nearbyInitialized,'true');assert.equal(h.observed.length,0);
  assert.equal(h.localObservers.length,mounted?0:1);
  if(!mounted)assert.equal(h.localObservers[0].root,h.nodes[0].querySelector('[data-nearby-status]'));
  assert.equal(h.nodes[0].listeners.filter(n=>n==='nearby:search').length,mounted?0:1);
 }
});

test('L4 • explicit local init racing the delayed observer retires its document listener and keeps status updates',()=>{
 const h=lazyPlaces(),panel=h.panel();
 assert.equal(h.window.TravelMateNearby.init(panel),1);
 h.add(h.doc.documentElement,panel);
 assert.equal(h.observed[0].stopped,true);
 assert.equal(h.localObservers.length,1);const status=panel.querySelector('[data-nearby-status]');
 status.textContent='נמצא מקום אחד';h.localObservers[0].update();assert.equal(status.dataset.state,'success');
 assert.equal(panel.listeners.filter(n=>n==='nearby:search').length,1);
});

test('C4 trip id alone cannot import or consume another session’s Smart Trip category',()=>{
  const key='travelmate-smart-place-hint:one',memory=new Map([[key,JSON.stringify({category:'parks',savedAt:Date.now()})]]);
  const h=lazyPlaces({initial:true,memory});
  assert.equal(h.nodes[0].dataset.selectedCategory,'all');
  assert.equal(memory.has(key),true);
});
test('C4 authorized fresh Smart Trip category selects without executing a search',()=>{
  const h=lazyPlaces({initial:true}),p=h.nodes[0];
  p.signal('travelmate:smart-category',{category:'parks',savedAt:Date.now()});
  assert.equal(p.dataset.selectedCategory,'parks');assert.equal(p.dataset.searchExecutedWithCategory,undefined);
  p.signal('travelmate:smart-category',{category:'cafes'});
  assert.equal(p.dataset.selectedCategory,'cafes');assert.equal(p.dataset.searchExecutedWithCategory,undefined);
});
for(const [label,detail]of [['expired',{category:'parks',savedAt:Date.now()-600001}],
  ['future',{category:'parks',savedAt:Date.now()+7200000}],['invalid',{category:'parks',savedAt:null}],
  ['inherited',{category:'constructor'}],['array',{category:['parks']}]]){
  test('C4 category ignores '+label+' without changing local selection or searching',()=>{
    const p=lazyPlaces({initial:true}).nodes[0];
    p.signal('travelmate:smart-category',detail);assert.equal(p.dataset.selectedCategory,'all');
    assert.equal(p.dataset.searchExecutedWithCategory,undefined);
  });
}

for(const mode of ['ready','late mount','explicit','expired','replacement','retired','anonymous','same lease refresh'])test('C4 Smart Trip → Places via '+mode,async()=>{
  const events=new Map(),listeners=new Map(),cache=new Map();
  const b=lazyPlaces({onEvent:e=>events.get(e.type)?.()});
  const p=b.panel();
  let now=Date.now(),mounted=false,lease={actor:'A',generation:1,lineage:{}};
  if(mode==='ready')b.add(b.doc.documentElement,p);
  const card={dataset:{},hidden:true,isConnected:true,addEventListener:(k,f)=>listeners.set(k,f)};
  const actor=mode==='anonymous'?'':'A';
  const readScope={key:actor+'/one/session7',verify:async()=>({id:'one',ownerId:actor}),current:()=>true,expiresAt:()=>Infinity,close(){}};
  const document={addEventListener(){},dispatchEvent(){},querySelector:k=>k==='#overview'?{}:k==='[data-smart-trip-mode]'?card:
    k==='[data-nearby-places]'&&mounted?p:null};
  p.dispatchEvent=e=>p.signal(e.type,e.detail);
  const win={document,location:{search:'?id=one'},addEventListener:(k,f)=>events.set(k,f),setInterval(){},
    TravelMateCloud:{currentUserId:()=>actor,currentSessionLease:()=>lease},
    TravelMateToday:{model:()=>({phase:'active'})},TravelMateTripContext:{captureRouteRead:()=>readScope},
    sessionStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)}};
  class Clock extends Date {static now(){return now;}}
  class Signal {constructor(type,options={}){this.type=type;this.detail=options.detail;}}
  vm.runInNewContext(read('assets/smart-trip-mode.js'),{window:win,Date:Clock,CustomEvent:Signal,URLSearchParams,clearTimeout});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(card.hidden,false);
  const btn={dataset:{smartTripCategory:'parks'},getAttribute:()=>'#places'};
  await listeners.get('click')({preventDefault(){},target:{closest:key=>key==='[data-smart-trip-action]'?btn:null}});
  assert.equal(win.location.hash,'#places');assert.equal(p.dataset.selectedCategory,mode==='ready'?'all':undefined);
  if(mode==='expired')now+=600001;
  if(mode==='replacement')lease={...lease,lineage:{}};
  if(mode==='retired')lease=null;
  if(mode==='same lease refresh')lease={...lease};
  assert.equal(cache.has('travelmate-smart-place-hint:'+readScope.key),!actor);
  mounted=true;
  if(mode==='ready')await events.get('travelmate:nearby-ready')();
  else if(mode==='explicit')b.window.TravelMateNearby.init(p);
  else b.add(b.doc.documentElement,p);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(p.dataset.selectedCategory,['expired','replacement','retired'].includes(mode)?'all':'parks');
  assert.equal(cache.size,0);
  assert.equal(p.dataset.searchExecutedWithCategory,undefined);
});

for(const route of ['observer','explicit'])test('C4 '+route+' mount must not notify legacy network or saved-image listeners twice',()=>{
  const h=lazyPlaces(),panel=h.panel();
  assert.deepEqual(h.effects,['travelmate:nearby-ready']);
  if(route==='observer')h.add(h.doc.documentElement,panel);
  else h.window.TravelMateNearby.init(panel);
  assert.equal(h.effects.filter(type=>type==='travelmate:nearby-ready').length,1);
  assert.equal(h.effects.length,2);
  assert.equal(panel.dataset.searchExecutedWithCategory,undefined);
});

for(const kind of ['collision','forward','undo-forward','undo-reverse','undo-pad','undo-hotel','undo-unrelated']){
 test('65 | no draft crosses a conflicting identity under the lock: '+kind,async t=>{
   const x=await placesWriter(t,{id:' 7 '}),receipt=kind.startsWith('undo')?await x.schedule():null;
   const id=receipt?.activityId||'activity-place-fixed';
   x.s.crypto={randomUUID:()=> 'fixed'};
   const edit=x.cloud.editTripFields,before=JSON.stringify(x.disk());
   let reached=false,proposed=false,retained=false;
   x.cloud.editTripFields=(...args)=>{
     const build=args[5];
     args[5]=row=>{
       reached=true;
       const live=JSON.parse(JSON.stringify(row));
       if(kind==='collision')live.activities.push({id,title:'Unrelated'});
       else if(kind==='undo-reverse')live.activities.push({id:'other',savedPlaceId:'7'});
       else if(kind==='undo-pad')live.activities.push({id:'other',savedPlaceId:' 7 '});
       else if(kind==='undo-hotel')live.activities.push({id:'other',linkedHotelId:' 7 '});
       else if(kind==='undo-unrelated')live.activities.push({id:'other',savedPlaceId:'8'});
       else live.savedPlaces.push({id:'other',linkedActivityId:id});
       const draft=build(live);proposed=true;
       if(kind==='undo-unrelated')retained=draft.activities.at(-1).savedPlaceId==='8';
       throw Error('STOP_BEFORE_WRITE');
     };
     return edit.apply(x.cloud,args);
   };
   await assert.rejects(receipt?receipt.undo(x.guard):x.schedule());
   assert.equal(reached,true);assert.equal(proposed,kind==='undo-unrelated');assert.equal(retained,proposed);assert.equal(JSON.stringify(x.disk()),before);
 });
}
