'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {runtime,trip,ledger,pause,copy} = require('./runtime.cjs');

test('T01 deletion is pinned to its admitted trip even if the caller immediately selects another trip',async t=>{
  const c=await runtime(t,ledger([trip(),trip('two')]));
  await c.cloud.syncLocalTrips();
  const selected=c.disk();
  const pending=c.cloud.deleteTrip(selected,'A');
  selected.id='two';
  selected.deleteMutationId='retargeted';
  assert.equal((await pending).deleted,true);
  assert.deepEqual(c.server.writes.map(r=>r.id),['one']);
  assert.equal(c.server.get('two').deleted,false);
  assert.equal(c.disk(),undefined);
  assert.equal(c.backup('two').id,'two');
});
test('T02 selection changes while the delete acknowledgement is in flight never remove another trip',async t=>{
  const c=await runtime(t,ledger([trip(),trip('two')]));
  await c.cloud.syncLocalTrips();
  const gate=pause();
  c.state.intercept=async (name,result)=>{if(name==='delete_travel_trip') await gate.wait();return result;};
  const selected=c.disk(), pending=c.cloud.deleteTrip(selected,'A');
  await gate.started;
  selected.id='two';
  gate.resume();
  assert.equal((await pending).deleted,true);
  assert.equal(c.disk(),undefined);
  assert.equal(c.backup(),undefined);
  assert.equal(c.disk('two').id,'two');
  assert.deepEqual(c.events.filter(e=>e.type==='travelmate:trip-deleted').map(e=>e.detail.id),['one']);
});
for(const [label,patch] of [
  ['T03 status-only collision',{result_deleted_at:null}],
  ['T04 invalid deletion time',{result_deleted_at:'not-a-date'}],
  ['T05 stale revision',{result_revision:3}],
  ['T06 missing update time',{result_updated_at:null}]
]) test(label+' cannot discard either local recovery copy',async t=>{
  const c=await runtime(t);
  const from=await c.cloud.getTrip('one','A');
  c.state.intercept=async (op,result)=>{
    if(op==='delete_travel_trip') Object.assign(result.data[0],patch);
    return result;
  };
  await assert.rejects(c.cloud.deleteTrip(from,'A'),/TRIP_WRITE_UNCONFIRMED/);
  assert.equal(c.disk().deletePending,true);
  assert.equal(c.disk().syncStatus,'unknown');
  assert.equal(c.backup().deleteMutationId,c.server.writes[0].mutation);
  assert.equal(c.events.some(e=>e.type==='travelmate:trip-deleted'),false);
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage});
  await fresh.cloud.syncLocalTrips();
  assert.equal(fresh.disk(),undefined);
  assert.equal(fresh.backup(),undefined);
  assert.equal(c.server.writes.length,1);
});
test('T07 partial deleted reply to a save retains the only outstanding edit for reconciliation',async t=>{
  const c=await runtime(t);
  const from=await c.cloud.getTrip('one','A');
  c.server.set(trip(),5,true);
  c.state.intercept=async (op,result)=>{
    if(op==='wp_a_save_trip') result.data[0].result_deleted_at=null;
    return result;
  };
  await assert.rejects(c.cloud.saveTrip({...from,city:'Kyoto'},'A'),/TRIP_WRITE_UNCONFIRMED/);
  assert.equal(c.disk().city,'Kyoto');
  assert.equal(c.disk().syncStatus,'unknown');
  assert.equal(c.backup().syncMutationId,c.disk().syncMutationId);
  assert.equal(c.server.writes.length,0);
});
for (const [label,change] of [
  ['T08 missing timestamp',{deleted_at:null}],
  ['T09 nonintegral revision',{revision:4.5}],
  ['T10 stale tombstone',{revision:3}],
  ['T11 invalid identity',{owner_id:null}]
]) test(label+' invalidates the batch before any local removal',async t=>{
  const c=await runtime(t,ledger([trip(),trip('two')]));
  await c.cloud.syncLocalTrips();
  const before=copy(c.disk()),other=copy(c.disk('two'));
  c.server.set(trip(),5,true);
  c.server.set(trip('two'),5,true);
  c.state.intercept=async (op,result)=>{
    if(op==='list_travel_trip_tombstones') Object.assign(result.data[1],change);
    return result;
  };
  await assert.rejects(c.cloud.syncLocalTrips(),/TRIP_PROJECTION_INVALID/);
  assert.deepEqual(c.disk(),before);
  assert.deepEqual(c.backup(),before);
  assert.deepEqual(c.disk('two'),other);
  assert.deepEqual(c.backup('two'),other);
  assert.equal(c.server.writes.length,0);
});
test('T12 lost response after delete plus restart discovers the real tombstone exactly once',async t=>{
  const c=await runtime(t,ledger([trip(),trip('one','B')]));
  c.server.share('one','B','A','member');
  await c.cloud.syncLocalTrips();
  const shared=c.disk('one','B');
  await assert.rejects(c.cloud.deleteTrip(shared,'A'),/TRIP_DELETE_FORBIDDEN/);
  c.state.intercept=async (op,result)=>op==='delete_travel_trip'?{data:[]}:result;
  await assert.rejects(c.cloud.deleteTrip(c.disk(),'A'),/TRIP_WRITE_UNCONFIRMED/);
  assert.equal(c.disk().deletePending,true);
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage});
  await fresh.cloud.syncLocalTrips();
  assert.equal(c.server.writes.length,1);
  assert.equal(fresh.disk(),undefined);
  assert.equal(fresh.backup(),undefined);
  assert.equal(fresh.disk('one','B').ownerId,'B');
  assert.equal(c.server.get('one','B').deleted,false);
});
test('T13 confirmed remote deletion cannot erase an outstanding unsaved edit or resurrect a trip',async t=>{
  const c=await runtime(t);
  const from=await c.cloud.getTrip('one','A');
  c.server.set(trip(),8,true);
  await assert.rejects(c.cloud.saveTrip({...from,city:'Kyoto'},'A'),/UPGRADE_REQUIRED_PENDING_EDIT_RETAINED/);
  assert.equal(c.disk().city,'Kyoto');
  assert.ok(c.disk().syncMutationId);
  assert.equal(c.backup().syncMutationId,c.disk().syncMutationId);
  assert.equal(c.server.get().deleted,true);
  assert.equal(c.server.writes.length,0);
});
test('T14 outstanding edits also survive when a deletion and a local edit share the same recovery row',async t=>{
  const c=await runtime(t);
  const from=await c.cloud.getTrip('one','A');
  c.nav.onLine=false;
  await assert.rejects(c.cloud.saveTrip({...from,city:'Kyoto'},'A'),/OFFLINE/);
  const pending=c.disk();
  await assert.rejects(c.cloud.deleteTrip(pending,'A'),/OFFLINE/);
  assert.equal(c.disk().deletePending,true);
  assert.ok(c.disk().syncMutationId);
  c.server.set(trip(),6,true);
  c.nav.onLine=true;
  await assert.rejects(c.cloud.syncLocalTrips(),/UPGRADE_REQUIRED_PENDING_EDIT_RETAINED/);
  assert.equal(c.disk().city,'Kyoto');
  assert.equal(c.backup().syncMutationId,pending.syncMutationId);
  assert.equal(c.server.writes.length,0);
});
test('T15 a card opened before a pending edit cannot overwrite it or dispatch a delete',async t=>{
  const c=await runtime(t), saved=await c.cloud.getTrip('one','A');
  c.nav.onLine=false;
  await assert.rejects(c.cloud.saveTrip({...saved,city:'Kyoto'},'A'),/OFFLINE/);
  const before=c.disk();
  c.nav.onLine=true;
  await assert.rejects(c.cloud.deleteTrip(saved,'A'),/REBASE_REQUIRED|UPGRADE_REQUIRED_PENDING_EDIT_RETAINED/);
  assert.deepEqual(c.disk(),before);
  assert.deepEqual(c.backup(),before);
  assert.equal(c.server.writes.length,0);
});
test('T16 a current card with a pending edit cannot trigger online destruction of that edit',async t=>{
  const c=await runtime(t), saved=await c.cloud.getTrip('one','A');
  c.nav.onLine=false;
  await assert.rejects(c.cloud.saveTrip({...saved,city:'Kyoto'},'A'),/OFFLINE/);
  const before=c.disk();
  c.nav.onLine=true;
  await assert.rejects(c.cloud.deleteTrip(c.disk(),'A'),/UPGRADE_REQUIRED_PENDING_EDIT_RETAINED/);
  assert.deepEqual(c.disk(),before);
  assert.deepEqual(c.backup(),before);
  assert.equal(c.server.writes.length,0);
});
for(const kind of ['receipt','failure']) test('T17 delayed '+kind+' cannot touch a new local mutation after dispatch',async t=>{
  const c=await runtime(t), saved=await c.cloud.getTrip('one','A');
  const gate=pause();
  c.state.intercept=async (op,result)=>{
    if(op!=='delete_travel_trip') return result;
    await gate.wait();
    return kind==='receipt'?result:{data:[]};
  };
  const pending=c.cloud.deleteTrip(saved,'A');
  await gate.started;
  const replacement={...trip(),city:'Kyoto',cloudRevision:4,syncStatus:'pending',syncMutationId:'new-intent'};
  for (const key of ['travelmate-trips','travelmate-trips-user:A']) c.storage.set(key,JSON.stringify([replacement]));
  gate.resume();
  await assert.rejects(pending,/TRIP_WRITE_UNCONFIRMED|REBASE_REQUIRED|UPGRADE_REQUIRED_PENDING_EDIT_RETAINED/);
  assert.deepEqual(c.disk(),replacement);
  assert.deepEqual(c.backup(),replacement);
  assert.equal(c.events.some(x=>x.type==='travelmate:trip-deleted'),false);
});
test('T18 confirmed deletion response cannot cross A-B-A even when both actors own the same short id',async t=>{
  const c=await runtime(t,ledger([trip(),trip('one','B',{budget:901})]));
  const saved=await c.cloud.getTrip('one','A'),gate=pause();
  c.state.intercept=async (op,result)=>{if(op==='delete_travel_trip') await gate.wait();return result;};
  const pending=c.cloud.deleteTrip(saved,'A');
  await gate.started;
  await c.switchTo('B');
  await c.cloud.getTrip('one','B');
  await c.switchTo('A');
  gate.resume();
  await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
  assert.equal(c.backup('one','B').budget,901);
  assert.equal(c.events.some(x=>x.type==='travelmate:trip-deleted'),false);
});
test('T19 explicit reconnect settles only the original delete mutation when the first request did not arrive',async t=>{
  const c=await runtime(t);
  const saved=await c.cloud.getTrip('one','A');
  c.nav.onLine=false;
  await assert.rejects(c.cloud.deleteTrip(saved,'A'),/OFFLINE/);
  const frozen=c.disk();
  assert.equal(frozen.deletePending,true);
  assert.ok(frozen.deleteMutationId);
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage});
  await fresh.cloud.syncLocalTrips();
  assert.equal(fresh.disk(),undefined);
  assert.equal(fresh.backup(),undefined);
  assert.equal(c.server.writes.length,1);
  assert.equal(c.server.writes[0].mutation,frozen.deleteMutationId);
});
test('T20 a newer pending copy appearing after a list request is never removed by its delayed tombstone',async t=>{
  const c=await runtime(t);
  const saved=await c.cloud.getTrip('one','A');
  const gate=pause();
  c.server.set(trip(),5,true);
  c.state.intercept=async (op,result)=>{if(op==='list_travel_trip_tombstones') await gate.wait();return result;};
  const pending=c.cloud.syncLocalTrips();
  await gate.started;
  const replacement={...saved,city:'Kyoto',syncStatus:'pending',syncMutationId:'new-intent'};
  for (const key of ['travelmate-trips','travelmate-trips-user:A']) c.storage.set(key,JSON.stringify([replacement]));
  gate.resume();
  await assert.rejects(pending,/UPGRADE_REQUIRED_PENDING_EDIT_RETAINED/);
  assert.deepEqual(c.disk(),replacement);
  assert.deepEqual(c.backup(),replacement);
  assert.equal(c.server.writes.length,0);
});
for(const kind of ['tombstones','ack']) test('T21 session expires in the same generation before '+kind+' reaches storage',async t=>{
  const c=await runtime(t);
  const from=await c.cloud.getTrip('one','A');
  if(kind==='tombstones') c.server.set(trip(),5,true);
  const hold=kind==='ack'?'delete_travel_trip':'list_travel_trip_tombstones';
  const gate=pause();
  c.state.intercept=async(op,result)=>{if(op===hold)await gate.wait();return result;};
  const before=c.cloud.currentIdentityGeneration();
  const pending=kind==='ack'?c.cloud.deleteTrip(from,'A'):c.cloud.syncLocalTrips();
  await gate.started;
  // Drain the parallel page read while its owner lease is still valid.
  await new Promise(resolve=>setImmediate(resolve));
  if(kind==='tombstones') assert.ok(c.server.calls.some(x=>x.name==='wp_a_trip_rows'&&!x.args.p_trip_id));
  await c.switchTo('A','TOKEN_REFRESHED',-1,'first');
  assert.equal(c.cloud.currentIdentityGeneration(),before);
  assert.equal(c.cloud.currentSessionLease(),null);
  const prior=c.disk();
  gate.resume();
  await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
  assert.deepEqual(c.disk(),prior);
  assert.deepEqual(c.backup(),prior);
  assert.equal(c.events.some(e=>e.type==='travelmate:trip-deleted'),false);
});
test('T22 duplicate clicks while the first delete is in flight never admit a second mutation',async t=>{
  const c=await runtime(t);
  const from=await c.cloud.getTrip('one','A'), second=copy(from);
  const gate=pause();
  c.state.intercept=async(op,result)=>{if(op==='delete_travel_trip')await gate.wait();return result;};
  const first=c.cloud.deleteTrip(from,'A');
  await gate.started;
  const again=Promise.resolve().then(()=>c.cloud.deleteTrip(second,'A')).then(()=>null,error=>error.code);
  gate.resume();
  assert.equal((await first).deleted,true);
  assert.ok([null,'TRIP_DELETE_PENDING','REBASE_REQUIRED'].includes(await again));
  assert.equal(c.server.calls.filter(x=>x.name==='delete_travel_trip').length,1);
  assert.equal(c.events.filter(e=>e.type==='travelmate:trip-deleted').length,1);
});
test('T23 a financial hold never loses private fields because a card projects only safe fields before a failed delete',async t=>{
  const c=await runtime(t);
  await c.cloud.getTrip('one','A');
  c.state.intercept=async(op,result)=>{
    if(op==='wp_a_owner_projection') {result.data.state='held';result.data.document=null;}
    return result;
  };
  const card=await c.cloud.getTrip('one','A');
  assert.equal(card.budget,undefined);
  c.nav.onLine=false;
  await assert.rejects(c.cloud.deleteTrip(card,'A'),/OFFLINE|BUDGET_ACCESS_FORBIDDEN/);
  assert.equal(c.disk().budget,75);
  assert.equal(c.backup().budget,75);
  assert.equal(c.server.writes.length,0);
});
const projectionLock='travelmate:trip-projection:v1';
async function holdProjection(peer) {
  const gate=pause();
  const parked=peer.nav.locks.request(projectionLock,{mode:'exclusive'},async lock=>{
    assert.equal(lock.name,projectionLock);
    await gate.wait();
  });
  await gate.started;
  return {release:async()=>{gate.resume();await parked;}};
}
test('T24 a peer already holding the projection lock wins admission and preserves its real queued edit',async t=>{
  const c=await runtime(t), card=await c.cloud.getTrip('one','A');
  const peer=await runtime(t,c.server,{storage:c.storage});
  const original=await peer.cloud.getTrip('one','A');
  const lock=await holdProjection(peer);
  const changed=copy(original);changed.activities[0].note='peer';
  const edit=peer.store.saveTripFields(changed,original,['activities'],{
    userId:'A',generation:peer.cloud.currentIdentityGeneration(),delay:90000
  });
  const outcome=Promise.allSettled([edit,c.cloud.deleteTrip(card,'A')]);
  await new Promise(resolve=>setImmediate(resolve));
  const early=c.disk();
  await lock.release();
  const [result,deletion]=await outcome;
  assert.equal(early.deletePending,undefined);
  assert.equal(result.status,'fulfilled');
  assert.equal(deletion.status,'rejected');
  assert.equal(c.disk().activities[0].note,'peer');
  assert.equal(c.backup().syncMutationId,result.value.syncMutationId);
  assert.equal(c.server.writes.length,0);
});
for (const kind of ['ack','tombstones','error']) test('T25 '+kind+' waits for a peer holding the existing projection lock before changing either copy',async t=>{
  const c=await runtime(t), saved=await c.cloud.getTrip('one','A');
  const peer=await runtime(t,c.server,{storage:c.storage});
  const sweep=kind==='tombstones';
  if(sweep)c.server.set(trip(),5,true);
  const gate=pause();
  c.state.intercept=async (op,result)=>{
    if(op===(sweep?'list_travel_trip_tombstones':'delete_travel_trip')){
      await gate.wait();
      if(kind==='error') return {data:[]};
    }
    return result;
  };
  const pending=sweep?c.cloud.syncLocalTrips():c.cloud.deleteTrip(saved,'A');
  const settled=Promise.allSettled([pending]);
  await gate.started;
  const lock=await holdProjection(peer);
  const initial=c.disk();
  gate.resume();
  await new Promise(resolve=>setImmediate(resolve));
  const early=c.disk(),backup=c.backup();
  await lock.release();
  const [result]=await settled;
  assert.deepEqual(early,initial);
  assert.deepEqual(backup,initial);
  assert.equal(result.status,kind==='error'?'rejected':'fulfilled');
  if(kind==='error') assert.equal(c.disk().syncStatus,'unknown');
  else assert.equal(c.disk(),undefined);
});
test('T26 without Web Locks there is no destructive local write, deletion or authority fallback',async t=>{
  const c=await runtime(t,ledger(),{noLocks:true});
  const card=await c.cloud.getTrip('one','A'), before=c.disk();
  await assert.rejects(c.cloud.deleteTrip(card,'A'),e=>e.code==='LOCK_UNAVAILABLE');
  assert.deepEqual(c.disk(),before);
  assert.deepEqual(c.backup(),before);
  assert.equal(c.server.writes.length,0);
});
test('T27 a missing deletion RPC keeps a retryable intent without a direct write',async t=>{
  const c=await runtime(t), saved=await c.cloud.getTrip('one','A');
  const old=c.sdk.rpc;
  c.sdk.rpc=(op,args)=>op==='delete_travel_trip'
    ?Promise.resolve({error:{code:'PGRST202',message:'Could not find the function public.delete_travel_trip'}})
    :old(op,args);
  await assert.rejects(c.cloud.deleteTrip(saved,'A'),e=>e.code==='TRIP_SYNC_RPC_UNAVAILABLE');
  assert.equal(c.disk().deletePending,true);
  assert.equal(c.disk().syncStatus,'failed');
  assert.equal(c.backup().deleteMutationId,c.disk().deleteMutationId);
  assert.equal(c.server.writes.length,0);
});
