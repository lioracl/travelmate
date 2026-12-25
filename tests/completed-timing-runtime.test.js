'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'../assets',f),'utf8');
function context(){const window={};vm.runInNewContext(read('trip-context.js'),{window,Date,URLSearchParams});return window.TravelMateTripContext;}
const now=new Date();const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
const record=(id,time,done=false)=>({id,date,time,done,duration:90,scheduleMode:'fixed',travelMode:'walk',lat:32.08+(id==='next'?.2:0),lon:34.78+(id==='next'?.1:0)});
for(const kind of ['activities','savedPlaces']) {
 test('Completed '+kind+' release the free window and fixed commitment without deleting history',()=>{const api=context(),item=record('done','13:00',true),trip={id:'t',activities:[],savedPlaces:[],[kind]:[item]},before=JSON.stringify(trip);const windows=api.freeTimeWindowsForDate(trip,date,{startTime:'12:00',endTime:'16:00'});assert.equal(windows.length,1);assert.equal(windows[0].durationMinutes,240);assert.equal(api.nextFixedActivity(trip,new Date(date+'T12:00:00')),null);assert.equal(api.availableMinutesUntilNextFixed(trip,new Date(date+'T12:00:00'),30),null);assert.equal(api.recordsForDate(trip,date).length,1);assert.equal(JSON.stringify(trip),before);});
 test('Completed '+kind+' cannot create a false transition risk',()=>{const api=context(),trip={id:'t',activities:[record('next','14:00')],savedPlaces:[]};trip[kind].unshift(record('done','12:00',true));assert.equal(Object.keys(api.transitionAssessmentsForDate(trip,date)).length,0);trip[kind][0].done=false;assert.equal(api.transitionAssessmentsForDate(trip,date)['activity:next'].risk,true);});
}
function runtime(trip,matrix){
 const storage={user:'owner',getItem(){return this.user}},events=[],listeners={};
 trip.ownerId=trip.ownerId||'owner';
 const window={location:{pathname:'/trip/custom/index.html',search:'?id=t'},navigator:{onLine:true},TravelMateTripContext:context(),
  TravelMateCloud:{currentUserId:()=>storage.user,currentIdentityGeneration:()=>storage.user==='owner'?1:2,localStorageStatus:()=>({state:'READY',userId:storage.user}),getSession:async()=>({user:{id:storage.user},expires_at:Math.floor(Date.now()/1000)+600})},
  TravelMateTripStore:{getRouteTrip:()=>trip},TravelMateRouting:{matrix},addEventListener(name,fn){listeners[name]=fn},dispatchEvent(event){if(event.detail)events.push(event.detail);}};
 const document={readyState:'loading',body:{dataset:{tripView:'plan'}},addEventListener(){}};
 vm.runInNewContext(read('plan-live-routing.js'),{window,document,localStorage:storage,navigator:window.navigator,location:window.location,URLSearchParams,Date,CustomEvent:function(name,options){this.detail=options?.detail;},setTimeout(){},clearTimeout(){}});
 return {api:window.TravelMatePlanLiveRouting,events,storage,listeners};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('Live routing excludes completed records from both collections',()=>{for(const kind of ['activities','savedPlaces']){const trip={id:'t',activities:[record('next','14:00')],savedPlaces:[]};trip[kind].unshift(record('done','12:00',true));const {api}=runtime(trip,()=>{throw Error('unexpected provider call');});assert.equal(api.collectPairs(trip,date).length,0);trip[kind][0].done=false;assert.equal(api.collectPairs(trip,date).length,1);}});
test('Completing an activity invalidates an in-flight route response when no pairs remain',async()=>{const trip={id:'t',activities:[record('previous','12:00'),record('next','14:00')],savedPlaces:[]};let resolve,calls=0;const {api,events}=runtime(trip,()=>{calls++;return new Promise(r=>resolve=r);});const pending=api.refresh(true);await settle();assert.equal(calls,1);trip.activities[0].done=true;const after=api.refresh(true);resolve({leg:()=>({minutes:120,distanceKm:25,provider:'QA deterministic routing'})});await Promise.all([pending,after]);assert.equal(Object.keys(api.getTransitions()).length,0);assert.ok(events.every(e=>e.liveCount===0));});

test('Editing the previous duration refreshes cached live transition advice',async()=>{const trip={id:'t',activities:[record('previous','12:00'),record('next','14:00')],savedPlaces:[]};let calls=0;const {api}=runtime(trip,async()=>{calls++;return {leg:()=>({minutes:20,distanceKm:1,provider:'QA deterministic routing'})};});await api.refresh(false);assert.equal(api.getTransitions()['activity:next'].risk,false);trip.activities[0].duration=110;await api.refresh(false);assert.equal(calls,2);assert.equal(api.getTransitions()['activity:next'].risk,true);});

test('account change invalidates cached and late routing responses for the same trip',async()=>{
 const trip={id:'t',ownerId:'owner',activities:[record('previous','12:00'),record('next','14:00')],savedPlaces:[]};let resolve;const {api,storage,listeners}=runtime(trip,()=>new Promise(r=>resolve=r));const pending=api.refresh(true);await settle();assert.equal(typeof resolve,'function');storage.user='other';listeners['travelmate:account-context-changed']();resolve({leg:()=>({minutes:100,distanceKm:1,provider:'QA'})});await pending;assert.equal(api.getSnapshot().updatedAt,0);assert.equal(Object.keys(api.getTransitions()).length,0);
});
