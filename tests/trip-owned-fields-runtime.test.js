'use strict';
const {runtime:authorizedRuntime,ledger,trip}=require('./tm22/runtime.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function runtime(){
 const storage=new Map([['travelmate-active-user','owner'],['travelmate-trips',JSON.stringify([{id:'trip',ownerId:'owner',activities:[{id:'a',title:'OLD',time:'10:00'}],savedPlaces:[],budget:1000,expenses:[],memories:[]}])]]);
 const context={localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},CustomEvent:function(t,o){this.type=t;this.detail=o.detail},window:{dispatchEvent(){}}};
 vm.runInNewContext(fs.readFileSync('assets/trip-store.js','utf8'),context);
 return {store:context.window.TravelMateTripStore,storage};
}
const copy=value=>JSON.parse(JSON.stringify(value));
function save(store,draft,baseline,fields){return store.saveTripFields(draft,baseline,fields,{userId:'owner'});}
async function projectedTrip(t) {
 const original=trip('owned-fields','A',{memories:[]});
 const c=await authorizedRuntime(t,ledger([original]));
 await c.cloud.syncLocalTrips();
 return {c,original,baseline:c.disk(original.id)};
}
test('Budget save preserves newer Plan and Memories fields',async t=>{
 const {c,original,baseline}=await projectedTrip(t);
 const remote={...original,activities:[{...original.activities[0],title:'NEW'}],memories:[{id:'m',note:'new memory'}]};
 c.server.set(remote,5);
 await c.cloud.syncLocalTrips();
 assert.equal(c.disk(original.id).cloudRevision,5);
 const saved=await c.store.saveTripFields({...baseline,budget:500},baseline,['budget','memories','expenses'],{
   userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000
 });
 assert.equal(saved.activities[0].title,'NEW');
 assert.equal(saved.memories[0].note,'new memory');
 assert.equal(saved.budget,500);
 assert.deepEqual(c.backup(original.id),c.disk(original.id));
});
test('Memories save preserves newer Budget and Plan',async t=>{
 const {c,original,baseline}=await projectedTrip(t);
 c.server.set({...original,activities:[{...original.activities[0],title:'NEW'}],budget:700,expenses:[{id:'e',amount:5}]},5);
 await c.cloud.syncLocalTrips();
 assert.equal(c.disk(original.id).cloudRevision,5);
 const saved=await c.store.saveTripFields({...baseline,memories:[{id:'m',note:'memory'}]},baseline,['budget','expenses','memories'],{
   userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000
 });
 assert.equal(saved.budget,700);
 assert.equal(saved.expenses[0].amount,5);
 assert.equal(saved.activities[0].title,'NEW');
 assert.equal(saved.memories.length,1);
 assert.equal(saved.memories[0].note,'memory');
 assert.deepEqual(c.backup(original.id),c.disk(original.id));
});

test('retained Plan patches an edited field and preserves realtime record edits/additions',async t=>{
 const {c,original,baseline}=await projectedTrip(t);
 const options={ownerId:'A',userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000,
   itineraryCurrent:()=>true};
 const draft=copy(baseline);
 draft.activities[0].time='11:00';
 const added={id:'b',date:baseline.activities[0].date,title:'remote'};
 const next={...baseline.activities[0],title:'NEW'};
 await c.store.updateTrip(original.id,row=>({...row,activities:[next,added],budget:800}),options);

 const saved=await c.store.saveTripFields(draft,baseline,['activities'],options);
 assert.equal(saved.activities[0].title,'NEW');
 assert.equal(saved.activities[0].time,'11:00');
 assert.equal(saved.activities[1].id,'b');
 assert.equal(saved.budget,800);
 assert.deepEqual(c.backup(original.id),c.disk(original.id));
 assert.equal(c.server.writes.length,0);

 // A newer server revision requires a fresh read even when the old intent
 // touches a different field. Verify that the refreshed editor can still apply it.
 const {c:other,original:remoteTrip,baseline:prior}=await projectedTrip(t);
 const retained=copy(prior);
 retained.activities[0].time='11:00';
 other.server.set({...remoteTrip,activities:[next,added],budget:800},5);
 await other.cloud.syncLocalTrips();
 const authoritative=other.disk(remoteTrip.id);
 assert.equal(authoritative.cloudRevision,5);
 const remoteOptions={...options,generation:other.cloud.currentIdentityGeneration()};
 await assert.rejects(other.store.saveTripFields(retained,prior,['activities'],remoteOptions),{code:'REBASE_REQUIRED'});
 assert.deepEqual(other.disk(remoteTrip.id),authoritative);
 assert.equal(authoritative.activities[0].time,prior.activities[0].time);
 const refreshed=copy(authoritative);
 refreshed.activities[0].time=retained.activities[0].time;
 const applied=await other.store.saveTripFields(refreshed,authoritative,['activities'],remoteOptions);
 assert.equal(applied.activities[0].title,'NEW');
 assert.equal(applied.activities[0].time,'11:00');
 assert.equal(applied.activities[1].id,'b');
 assert.equal(applied.budget,800);
 assert.deepEqual(other.backup(remoteTrip.id),other.disk(remoteTrip.id));
 assert.equal(other.server.writes.length,0);
});
test('canonical deletion is not resurrected by a stale record edit',async t=>{
 const {c,original,baseline}=await projectedTrip(t);
 const draft=copy(baseline);
 draft.activities[0].time='11:00';
 c.server.set({...original,activities:[]},5);
 await c.cloud.syncLocalTrips();
 const canonical=c.disk(original.id);
 assert.equal(canonical.cloudRevision,5);
 assert.deepEqual(canonical.activities,[]);
 await assert.rejects(c.store.saveTripFields(draft,baseline,['activities'],{
   userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000,
   itineraryCurrent:()=>true
 }),{code:'REBASE_REQUIRED'});
 assert.deepEqual(c.disk(original.id),canonical);
 assert.deepEqual(c.backup(original.id),canonical);
 assert.deepEqual(c.server.get(original.id).doc.activities,[]);
 assert.equal(c.server.writes.length,0);
});

test('account switch rejects retained writes even for same trip id',()=>{
 const {store,storage}=runtime(),baseline=copy(store.getTrip('trip')),draft=copy(baseline);draft.budget=500;storage.set('travelmate-active-user','other');assert.equal(save(store,draft,baseline,['budget']),null);assert.equal(store.getTrip('trip').budget,1000);
});
test('owner mismatch and absent canonical trip cannot create a new trip',()=>{
 const {store}=runtime(),baseline=copy(store.getTrip('trip')),draft=copy(baseline);draft.ownerId='other';draft.budget=500;assert.equal(save(store,draft,baseline,['budget']),null);store.removeTrip('trip');assert.equal(save(store,baseline,baseline,['budget']),null);
});
test('identity fields cannot be patched and draft does not mutate canonical before save',()=>{
 const {store}=runtime(),baseline=copy(store.getTrip('trip')),draft=copy(baseline);draft.activities[0].title='changed';assert.equal(store.getTrip('trip').activities[0].title,'OLD');assert.throws(()=>save(store,draft,baseline,['ownerId']),/FIELD/);
});

test('actual experience Budget writer retains NEW Plan after OLD snapshot',async t=>{
 const {c,original,baseline}=await projectedTrip(t);
 const source=fs.readFileSync('assets/trip-experience.js','utf8');
 function section(start,next){
   const from=source.indexOf(start),to=source.indexOf(next,from+start.length);
   assert.ok(from>=0&&to>from);
   return source.slice(from,to);
 }
 const pendingWrites=[];
 const context={
   state:{trip:copy(baseline),expenses:[],memories:[],budgetCategories:[],albumUrl:'',fee:2.5,secondaryCurrency:'ILS',budgetUnlimited:false},
   experienceBaseline:copy(baseline),experienceAccountId:'A',experienceAvailable:true,lifecycleGeneration:0,
   window:c.win,localStorage:c.win.localStorage,location:{search:'?id='+original.id},URLSearchParams,
   writeJson:(key,value)=>pendingWrites.push([key,value]),safeExpenses:()=>[],localTextRow:()=>false
 };
 vm.runInNewContext(section('  function experienceContext(','  function legacyMatchesCanonical(')+
   section('  function saveTripData(','  async function admitExperienceEdit('),context);
 const remote={...original,activities:[{...original.activities[0],title:'NEW'}]};
 c.server.set(remote,5);
 await c.cloud.syncLocalTrips();
 assert.equal(context.state.trip.activities[0].title,'Park');
 assert.equal(c.disk(original.id).activities[0].title,'NEW');
 context.state.trip.budget=500;
 const changed=await context.saveTripData();
 assert.equal(changed.activities[0].title,'NEW');
 assert.equal(changed.budget,500);
 assert.equal(c.disk(original.id).activities[0].title,'NEW');
 assert.equal(c.disk(original.id).budget,500);
 assert.deepEqual(c.backup(original.id),c.disk(original.id));
 assert.deepEqual(pendingWrites,[['travelmate-experience:A:'+original.id+':budget-unlimited',false]]);
});
test('new owned map and collection preserve canonical additions made after absent baseline fields',async t=>{
 const original=trip('owned-fields','A');
 const c=await authorizedRuntime(t,ledger([original]));
 await c.cloud.syncLocalTrips();
 const baseline=c.disk(original.id);
 assert.equal(Object.hasOwn(baseline,'dayModes'),false);
 assert.equal(Object.hasOwn(baseline,'memories'),false);
 const options={ownerId:'A',userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000};
 const current=await c.store.updateTrip(original.id,row=>{
   row.dayModes={'2028-03-01':'fixed'};
   row.memories=[{id:'remote',note:'remote'}];
   return row;
 },options);
 assert.equal(current.cloudRevision,baseline.cloudRevision);
 assert.ok(current.syncMutationId);
 const draft={...baseline,dayModes:{'2028-02-29':'flexible'},memories:[{id:'local',note:'local'}]};
 const saved=await c.store.saveTripFields(draft,baseline,['dayModes','memories'],options);
 assert.equal(saved.dayModes['2028-03-01'],'fixed');
 assert.equal(saved.dayModes['2028-02-29'],'flexible');
 assert.deepEqual(copy(saved.memories).map(row=>row.id),['remote','local']);
 assert.notEqual(saved.syncMutationId,current.syncMutationId);
 assert.deepEqual(c.backup(original.id),c.disk(original.id));
 assert.equal(c.server.writes.length,0);
});
