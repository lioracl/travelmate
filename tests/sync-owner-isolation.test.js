const {runtime: ownerRuntime, ledger, trip, pause} = require('./tm22/runtime.cjs');
const assert = require('node:assert/strict');
const test = require('node:test');

async function sharedTripFixture(t) {
  const own=trip('same-id','A',{city:'Own'});
  const shared=trip(own.id,'B',{city:'Shared'});
  const server=ledger([own,shared]);
  server.share(shared.id,'B','A','editor');
  const c=await ownerRuntime(t,server);
  await c.cloud.syncLocalTrips();
  assert.equal(c.disk(own.id,'A').city,'Own');
  assert.equal(c.disk(shared.id,'B').city,'Shared');
  assert.equal(c.disk(shared.id,'B').budget,undefined);

  // The test observes the client at the shared RPC boundary. A deterministic
  // acknowledgement exercises client routing; it does not qualify a deployed RPC.
  const rpc=c.sdk.rpc;
  const observed=[], sharedMutationIds=new Set();
  c.sdk.rpc=async (name,args)=>{
    if(name==='wp_a_save_trip' && args.p_owner_id==='B'){
      const calls=server.calls.filter(call=>call.name==='can_edit_trip'&&
        call.actor==='A'&&call.args.p_owner==='B'&&call.args.p_trip_id===shared.id);
      assert.ok(calls.length>0);
      assert.equal(c.cloud.currentUserId(),'A');
      assert.equal(args.p_trip_id,shared.id);
      assert.equal(args.p_trip.id,shared.id);
      assert.equal(args.p_trip.ownerId,'B');
      assert.equal(args.p_expected_revision,4);
      assert.ok(args.p_mutation_id && !sharedMutationIds.has(args.p_mutation_id));
      assert.equal(args.p_trip.budget,undefined);
      assert.equal(args.p_trip.expenses,undefined);
      sharedMutationIds.add(args.p_mutation_id);
      observed.push({owner:'B',id:args.p_trip_id,mutation:args.p_mutation_id});
      return {data:[{result_status:'saved',result_revision:5,result_updated_at:'2026-07-01T00:00:05.000Z'}]};
    }
    if(name==='wp_a_save_trip')observed.push({owner:args.p_owner_id,id:args.p_trip_id,mutation:args.p_mutation_id});
    return rpc(name,args);
  };
  return {c,own,shared,observed};
}

test('deleting one owner trip does not suppress a shared trip with the same id', async t => {
  const {c,own,shared,observed}=await sharedTripFixture(t);
  const deleted=await c.cloud.deleteTrip(c.disk(own.id,'A'),'A');
  assert.equal(deleted.deleted,true);
  assert.equal(c.disk(own.id,'A'),undefined);
  assert.equal(c.backup(own.id,'A'),undefined);
  assert.equal(c.server.get(own.id,'A').deleted,true);
  assert.equal(c.disk(shared.id,'B').city,'Shared');

  const result=await c.cloud.saveTrip({...c.disk(shared.id,'B'),city:'Shared updated'},'A');
  assert.equal(result.saved,true);
  assert.deepEqual(observed.map(({owner,id})=>[owner,id]),[['B',shared.id]]);
  assert.equal(c.disk(shared.id,'B').city,'Shared updated');
  assert.equal(c.backup(shared.id,'B','A').city,'Shared updated');
  assert.equal(c.disk(own.id,'A'),undefined);

  c.server.share(shared.id,'B','A','viewer');
  const before=c.disk(shared.id,'B');
  await assert.rejects(c.cloud.saveTrip({...before,city:'Denied viewer edit'},'A'),{code:'TRIP_EDIT_FORBIDDEN'});
  assert.equal(observed.length,1);
  assert.deepEqual(c.disk(shared.id,'B'),before);
});

test('debounced saves for equal trip ids stay isolated by owner', {timeout:3500}, async t => {
  const {c,own,shared,observed}=await sharedTripFixture(t);
  const ownerAck=Promise.withResolvers(), sharedAck=Promise.withResolvers();
  const failed=Promise.withResolvers();
  failed.promise.catch(()=>{});
  c.win.addEventListener('travelmate:trip-synced',event=>{
    if(event.detail.id!==own.id)return;
    if(event.detail.ownerId==='A')ownerAck.resolve(event.detail);
    if(event.detail.ownerId==='B')sharedAck.resolve(event.detail);
  });
  c.win.addEventListener('travelmate:sync-error',event=>failed.reject(event.detail));
  const queuedTimers=new Map();
  const schedule=c.win.setTimeout,clear=c.win.clearTimeout,debounceDelay=12000;
  c.win.setTimeout=(callback,delay,...args)=>{
    if(delay!==debounceDelay)return schedule(callback,delay,...args);
    const handle={};
    queuedTimers.set(handle,()=>callback(...args));
    return handle;
  };
  c.win.clearTimeout=handle=>{
    if(!queuedTimers.delete(handle))clear(handle);
  };
  const updates=await Promise.all([
    c.cloud.queueTripSave({...c.disk(own.id,'A'),city:'Own updated'},debounceDelay),
    c.cloud.queueTripSave({...c.disk(shared.id,'B'),city:'Shared updated'},debounceDelay)
  ]);
  assert.equal(queuedTimers.size,2,'both owner-scoped debounces must coexist');
  assert.deepEqual(observed,[],'neither write may start until both timers are queued');
  for(const [handle,callback] of queuedTimers){
    queuedTimers.delete(handle);
    callback();
  }
  const results=await Promise.race([Promise.all([ownerAck.promise,sharedAck.promise]),failed.promise]);
  assert.deepEqual(observed.map(({owner,id})=>[owner,id]).sort(),[['A',own.id],['B',shared.id]]);
  assert.notEqual(updates[0].syncMutationId,updates[1].syncMutationId);
  assert.deepEqual(results.map(row=>row.mutationId),updates.map(row=>row.syncMutationId));
  assert.equal(c.disk(own.id,'A').city,'Own updated');
  assert.equal(c.disk(shared.id,'B').city,'Shared updated');
  assert.equal(c.backup(shared.id,'B','A').city,'Shared updated');
});


test('an in-flight save from user A does not block user B with the same trip id', async t => {
  const a = trip('same-id','A'), b = trip(a.id,'B');
  const c = await ownerRuntime(t,ledger([a,b]));
  const beforeA = await c.cloud.getTrip(a.id,'A');
  const gate = pause();
  c.state.intercept = async (name,result,args) => {
    if (name === 'wp_a_save_trip' && args.p_owner_id === 'A') await gate.wait();
    return result;
  };
  const first = c.cloud.saveTrip({...beforeA,city:'A edit'},'A');
  const retired = assert.rejects(first,/AUTH_CONTEXT_CHANGED/);
  await gate.started;
  try {
    await c.switchTo('B');
    const beforeB = await c.cloud.getTrip(b.id,'B');
    const outcome = await c.cloud.saveTrip({...beforeB,city:'B edit'},'B');
    assert.equal(outcome.saved,true);
    assert.equal(c.disk(b.id,'B').city,'B edit');
    assert.equal(c.disk(a.id,'A'),undefined);
    assert.deepEqual(c.server.writes.map(x=>[x.actor,x.id]),[['A',a.id],['B',b.id]]);
  } finally { gate.resume(); }
  await retired;
  assert.equal(c.disk(b.id,'B').city,'B edit');
  assert.equal(c.backup(a.id,'A','B'),undefined);
});
