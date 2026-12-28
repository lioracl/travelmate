'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {runtime,trip,ledger,pause,copy} = require('./runtime.cjs');
const opts = ctx => ({userId:'A',generation:ctx.cloud.currentIdentityGeneration(),delay:90000});
function edits(row,patch) {const next=copy(row);Object.assign(next.activities[0],patch);return next;}
async function edit(c,from,patch,extra={}) {
  return c.store.saveTripFields(edits(from,patch),from,['activities'],{...opts(c),...extra});
}
function delayOnce(c,op) {
  const wait=pause();
  c.state.intercept=async (name,result)=>{
    if(name===op){c.state.intercept=null;await wait.wait();}
    return result;
  };
  return wait;
}
test('B01 list across pages reopens with exact owner, masks member finance, and purges revoked shared access',async t=>{
  const svc=ledger([trip(),trip('two'),trip('one','B',{budget:909}),trip('three','B')]);
  svc.share('one','B','A','member');
  const c=await runtime(t,svc);
  const all=await c.cloud.syncLocalTrips();
  assert.equal(all.length,3);
  assert.equal(c.disk().budget,75);
  assert.equal(c.disk('one','B').budget,undefined);
  assert.equal(svc.calls.some(x=>x.name==='wp_a_owner_projection'&&x.args.p_owner_id==='B'),false);
  await assert.rejects(c.cloud.saveTrip({...c.disk('one','B'),city:'London'},'A'),/TRIP_EDIT_FORBIDDEN/);
  svc.share('one','B','A',null);
  assert.equal(await c.cloud.getTrip('one','B'),null);
  assert.equal(c.disk('one','B'),undefined);
  assert.equal(c.backup('one','B','A'),undefined);
  assert.equal(c.disk().budget,75);
  assert.equal(svc.writes.length,0);
});
test('B02 A-B-A during owner projection retires the original response even for the same trip ID',async t=>{
  const c=await runtime(t,ledger([trip(),trip('one','B',{budget:909})]));
  const generation=c.cloud.currentIdentityGeneration(), gate=delayOnce(c,'wp_a_owner_projection');
  const pending=c.cloud.getTrip('one','A');
  await gate.started;
  await c.switchTo('B');
  assert.equal((await c.cloud.getTrip('one','B')).budget,909);
  assert.equal(c.disk(),undefined);
  await c.switchTo('A');
  assert.ok(c.cloud.currentIdentityGeneration()>generation);
  gate.resume();
  await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
  assert.equal(c.disk(),undefined);
  assert.equal(c.backup('one','B').budget,909);
  assert.equal(c.server.writes.length,0);
});
test('B03 delayed A acknowledgement after B sign-in cannot alter B or emit a false acknowledgement',async t=>{
  const c=await runtime(t,ledger([trip(),trip('one','B',{budget:909})]));
  const before=await c.cloud.getTrip('one','A'), gate=delayOnce(c,'wp_a_save_trip');
  const pending=c.cloud.saveTrip({...before,city:'Kyoto'},'A');
  await gate.started;
  await c.switchTo('B');
  await c.cloud.getTrip('one','B');
  const b=copy(c.disk('one','B'));
  gate.resume();
  await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
  assert.deepEqual(c.disk('one','B'),b);
  assert.equal(c.events.filter(x=>x.type==='travelmate:trip-synced').length,0);
  assert.equal(c.server.get().doc.city,'Kyoto');
  assert.equal(c.server.writes.length,1);
  assert.equal(c.disk(),undefined);
});
test('scheduled save rechecks its mutation after a pending readback receives the ACK',async t=>{
  const c=await runtime(t,ledger(),{observeSyncQueues:true});
  const before=await c.cloud.getTrip('one','A');
  const later=c.win.setTimeout;
  let fire;
  c.win.setTimeout=(fn,ms,...args)=>{
    if(ms!==90000)return later(fn,ms,...args);
    fire=()=>fn(...args);
  };
  const pending=await c.cloud.queueTripSave({...before,savedPlaces:[{id:'second',name:'Second'}]},90000);
  c.win.setTimeout=later;
  assert.ok(pending.syncMutationId);
  const gate=delayOnce(c,'wp_a_save_trip');
  const reading=c.cloud.getTrip('one','A');
  await gate.started;
  fire();
  gate.resume();
  await reading;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(c.win.readSyncQueueCounts().saves,0);
  assert.deepEqual(c.server.calls.filter(a=>a.name==='wp_a_save_trip').map(a=>a.args.p_mutation_id),
    [pending.syncMutationId]);
  assert.equal(c.server.writes.length,1);
  assert.equal(c.disk().cloudRevision,5);
  assert.equal(c.disk().syncStatus,'synced');
  assert.deepEqual(c.disk().savedPlaces,[{id:'second',name:'Second'}]);
  assert.deepEqual(c.backup(),c.disk());
  assert.equal(c.events.filter(e=>e.type==='travelmate:trip-synced').length,1);
});
test('B04 lost ACK after commit, restart, explicit reconnect uses one logical mutation',async t=>{
  const c=await runtime(t), from=await c.cloud.getTrip('one','A');
  c.state.intercept=async (op,result)=>op==='wp_a_save_trip'?{data:[]}:result;
  await assert.rejects(c.cloud.saveTrip({...from,city:'Kyoto'},'A'),/TRIP_WRITE_UNCONFIRMED/);
  assert.equal(c.disk().syncStatus,'unknown');
  const mutation=c.disk().syncMutationId;
  assert.ok(mutation);
  assert.equal(c.backup().syncMutationId,mutation);
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage});
  await fresh.cloud.syncLocalTrips();
  assert.equal(fresh.disk().syncStatus,'synced');
  assert.equal(fresh.disk().cloudRevision,5);
  assert.equal(fresh.disk().city,'Kyoto');
  assert.equal(fresh.backup().syncMutationId,undefined);
  assert.equal(fresh.disk().syncSaveAck.mutationId,mutation);
  assert.equal(c.server.writes.length,1);
  assert.deepEqual(c.server.calls.filter(a=>a.name==='wp_a_save_trip').map(a=>a.args.p_mutation_id),[mutation,mutation]);
});
test('B05 offline edit survives restart, pending intent is saved on reconnect without another revision',async t=>{
  const c=await runtime(t), from=await c.cloud.getTrip('one','A');
  c.nav.onLine=false;
  const saved=await edit(c,from,{note:'offline'});
  assert.equal(saved.syncStatus,'pending');
  assert.equal(c.backup().activities[0].note,'offline');
  assert.equal(c.server.writes.length,0);
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage,online:false});
  assert.equal(fresh.disk().syncMutationId,saved.syncMutationId);
  fresh.nav.onLine=true;
  await fresh.cloud.syncLocalTrips();
  assert.equal(c.server.get().doc.activities[0].note,'offline');
  assert.equal(fresh.disk().syncStatus,'synced');
  assert.equal(fresh.backup().cloudRevision,5);
  assert.equal(c.server.writes.length,1);
});
test('B06 same activity, different fields merge under one owner lock and same-field conflict preserves current bytes',async t=>{
  const c=await runtime(t), from=await c.cloud.getTrip('one','A');
  const first=await edit(c,from,{done:true});
  const next=await edit(c,from,{note:'changed'});
  assert.notEqual(first.syncMutationId,next.syncMutationId);
  assert.equal(next.activities[0].done,true);
  assert.equal(next.activities[0].note,'changed');
  await assert.rejects(edit(c,from,{note:'different'}),/TRIP_FIELD_CONFLICT/);
  assert.equal(c.disk().syncMutationId,next.syncMutationId);
  const outcome=await c.cloud.saveTrip(c.disk(),'A',true);
  assert.equal(outcome.saved,true);
  assert.equal(c.server.get().doc.activities[0].done,true);
  assert.equal(c.server.get().doc.activities[0].note,'changed');
  assert.equal(c.server.writes.length,1);
});
test('B07 server revision wins the RPC comparison and the rejected local edit remains available for reconciliation',async t=>{
  const c=await runtime(t), from=await c.cloud.getTrip('one','A');
  c.server.set(trip('one','A',{city:'Osaka'}),5);
  await assert.rejects(c.cloud.saveTrip({...from,city:'Kyoto'},'A'),/TRIP_CONFLICT/);
  assert.equal(c.disk().syncStatus,'conflict');
  assert.equal(c.disk().syncConflict.serverRevision,5);
  assert.equal(c.disk().city,'Kyoto');
  assert.equal(c.backup().syncStatus,'conflict');
  assert.equal(c.server.get().doc.city,'Osaka');
  assert.equal(c.server.writes.length,0);
});
test('B08 no lock, no write even for a valid owner',async t=>{
  const c=await runtime(t,ledger(),{noLocks:true});
  const from=await c.cloud.getTrip('one','A'), before=c.disk();
  await assert.rejects(c.cloud.saveTrip({...from,city:'Kyoto'},'A'),err=>err.code==='LOCK_UNAVAILABLE');
  assert.deepEqual(c.disk(),before);
  assert.equal(c.server.writes.length,0);
});
test('B09 MFA and expired session deny private reads before the projection service',async t=>{
  const c=await runtime(t);
  c.state.mfa=true;
  await assert.rejects(c.cloud.getTrip('one','A'),/MFA_REQUIRED/);
  c.state.mfa=false;
  c.state.session.expires_at=Math.floor(Date.now()/1000)-1;
  await assert.rejects(c.cloud.getTrip('one','A'),/AUTH_CONTEXT_CHANGED/);
  assert.equal(c.server.calls.length,0);
  assert.equal(c.disk(),undefined);
});
test('B10 full-sync tombstone prevents resurrection after restart and leaves another trip alone',async t=>{
  const c=await runtime(t,ledger([trip(),trip('two')]));
  await c.cloud.syncLocalTrips();
  c.server.set(trip(),5,true);
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage});
  await fresh.cloud.syncLocalTrips();
  assert.equal(fresh.disk(),undefined);
  assert.equal(fresh.backup(),undefined);
  assert.equal(fresh.disk('two').id,'two');
  assert.equal(await fresh.cloud.getTrip('one','A'),null);
  assert.equal(c.server.writes.length,0);
});
test('B11 selected day retired at the write boundary rejects the edit and preserves its local snapshot',async t=>{
  const c=await runtime(t), from=await c.cloud.getTrip('one','A');
  let checks=0;
  await assert.rejects(edit(c,from,{note:'stale'},{itineraryCurrent:()=>++checks<2}),/AUTH_CONTEXT_CHANGED/);
  assert.equal(checks,2);
  assert.equal(c.disk().activities[0].note,'before');
  assert.equal(c.backup().activities[0].note,'before');
  assert.equal(c.server.writes.length,0);
});
test('B12 delayed read cannot revive a confirmed deletion',async t=>{
  const c=await runtime(t), before=await c.cloud.getTrip('one','A');
  const gate=delayOnce(c,'wp_a_owner_projection'), late=c.cloud.getTrip('one','A');
  await gate.started;
  assert.equal((await c.cloud.deleteTrip(before,'A')).deleted,true);
  gate.resume();
  assert.equal(await late,null);
  assert.equal(c.disk(),undefined);
  assert.equal(c.backup(),undefined);
  assert.equal(c.server.get().deleted,true);
});
