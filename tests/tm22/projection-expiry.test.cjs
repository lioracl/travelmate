'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {runtime,trip,ledger,pause} = require('./runtime.cjs');
async function retire(c,why) {
  const initial=c.cloud.currentSessionLease();
  assert.equal(initial.actor,'A');
  if(why==='expiry') await c.switchTo('A','TOKEN_REFRESHED',-1,'first');
  else await c.switchTo('A','SIGNED_IN',3600,'new');
  assert.equal(c.cloud.currentIdentityGeneration(),initial.generation);
  assert.notEqual(c.cloud.currentSessionLease()?.lineage,initial.lineage);
}
for(const why of ['expiry','replacement']){
  test('L01 owner cache hides prior grant on same-actor '+why+' without deleting the person’s retained data',async t=>{
    const c=await runtime(t);
    const original=await c.cloud.getTrip('one','A');
    assert.equal(original.budget,75);
    assert.equal(c.store.getTrip('one','A').budget,75);
    const disk=c.disk();
    await retire(c,why);
    for(const row of [c.cloud.getCachedTrips()[0],c.cloud.getLocalTrips()[0],c.cloud.getLocalTripsStrict()[0],c.store.getTrip('one','A')]){
      assert.equal(Object.hasOwn(row,'budget'),false);
      assert.equal(Object.hasOwn(row,'expenses'),false);
    }
    assert.equal(c.cloud.budgetProjectionState('one','A',4),'unavailable');
    assert.deepEqual(c.disk(),disk);
    assert.deepEqual(c.backup(),disk);
    if(why==='replacement') assert.equal((await c.cloud.getTrip('one','A')).budget,75);
    assert.equal(c.server.writes.length,0);
  });
  test('L02 delayed owner read is denied on same-actor '+why+' before cache commit',async t=>{
    const c=await runtime(t), gate=pause();
    c.state.intercept=async (op,result)=>{if(op==='wp_a_owner_projection')await gate.wait();return result;};
    const pending=c.cloud.getTrip('one','A');
    await gate.started;
    await retire(c,why);
    gate.resume();
    await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
    assert.equal(c.disk(),undefined);
    assert.equal(c.backup(),undefined);
    assert.equal(c.server.writes.length,0);
  });
  test('L03 former membership does not supply visibility on same-actor '+why,async t=>{
    const server=ledger([trip('shared','B',{budget:950})]);
    server.share('shared','B','A','member');
    const c=await runtime(t,server);
    const shared=await c.cloud.getTrip('shared','B');
    assert.equal(shared.city,'Tokyo');
    assert.equal(shared.budget,undefined);
    assert.equal(c.cloud.getCachedTrips().length,1);
    await retire(c,why);
    assert.equal(c.cloud.getCachedTrips().length,0);
    assert.equal(c.store.getTrip('shared','B'),null);
    assert.equal(c.disk('shared','B').budget,undefined);
    assert.equal(c.server.writes.length,0);
  });
}
test('L04 same-lineage refresh preserves access within its valid lifetime and does not invent a refresh',async t=>{
  const c=await runtime(t);
  await c.cloud.getTrip('one','A');
  const count=c.server.calls.length, lease=c.cloud.currentSessionLease();
  await c.switchTo('A','TOKEN_REFRESHED',120,'first');
  assert.equal(c.cloud.currentSessionLease().lineage,lease.lineage);
  assert.ok(c.cloud.currentSessionLease().expiresAt<lease.expiresAt);
  assert.equal(c.cloud.getCachedTrips()[0].budget,75);
  assert.equal(c.server.calls.length,count);
});
test('L05 same-lineage shortened expiry takes effect before the original grant ends',async t=>{
  const c=await runtime(t);
  const vm=require('node:vm');
  const clock=Date.now();
  const oldTime=vm.runInContext('Date',c.win);
  c.win.Date=class extends oldTime {static now(){return clock;}};
  await c.cloud.getTrip('one','A');
  const initial=c.cloud.currentSessionLease();
  await c.switchTo('A','TOKEN_REFRESHED',120,'first');
  const newer=c.cloud.currentSessionLease();
  assert.ok(newer.expiresAt<initial.expiresAt);
  assert.equal(c.store.getTrip('one','A').budget,75);
  c.win.Date=class extends oldTime {static now(){return newer.expiresAt;}};
  assert.equal(c.cloud.currentSessionLease(),null);
  assert.equal(c.store.getTrip('one','A').budget,undefined);
  assert.equal(c.server.writes.length,0);
});
test('L06 revision mismatch is never a valid financial projection',async t=>{
  const c=await runtime(t);
  c.state.intercept=async (op,result)=>{
    if(op==='wp_a_owner_projection') result.data.revision++;
    return result;
  };
  await assert.rejects(c.cloud.getTrip('one','A'),/FINANCIAL_REVISION_CHANGED/);
  assert.equal(c.disk(),undefined);
  assert.equal(c.backup(),undefined);
});
test('L07 an older owner projection never supersedes a newer financial hold',async t=>{
  const c=await runtime(t),gate=pause();
  let calls=0;
  c.state.intercept=async (op,result)=>{
    if(op==='wp_a_owner_projection'){
      if(++calls===1) await gate.wait();
      else {result.data.state='held';result.data.document=null;}
    }
    return result;
  };
  const late=c.cloud.getTrip('one','A');
  await gate.started;
  const current=await c.cloud.getTrip('one','A');
  assert.equal(current.budget,undefined);
  gate.resume();
  await assert.rejects(late,/FINANCIAL_READ_SUPERSEDED/);
  assert.equal(c.cloud.getCachedTrips().some(row=>Object.hasOwn(row,'budget')),false);
  assert.equal(c.server.writes.length,0);
});
for(const hold of ['ack','conflict','proof']) for(const why of ['expiry','replacement']) {
  test('L08 pending readback delayed at '+hold+' cannot reuse private authority after '+why,async t=>{
    const c=await runtime(t);
    const saved=await c.cloud.getTrip('one','A');
    c.nav.onLine=false;
    await assert.rejects(c.cloud.saveTrip({...saved,city:'Kyoto'},'A'),/OFFLINE/);
    const mutation=c.disk().syncMutationId;
    c.nav.onLine=true;
    if(hold==='conflict') c.server.set(trip('one','A',{city:'Osaka'}),5);
    const gate=pause();
    let proofs=0;
    c.state.intercept=async(op,result)=>{
      if(hold!=='proof'?op==='wp_a_save_trip':op==='wp_a_owner_projection'&&++proofs===2) await gate.wait();
      return result;
    };
    const late=c.cloud.getTrip('one','A');
    const event=await Promise.race([gate.started.then(()=>true),late.then(()=>false,()=>false)]);
    assert.equal(event,true,'must exercise the exact pending read boundary');
    await retire(c,why);
    const count=c.server.calls.length;
    gate.resume();
    const result=await late.catch(err=>{assert.match(err.message,/AUTH_CONTEXT_CHANGED/);return null;});
    assert.equal(result?.budget,undefined);
    assert.equal(result?.expenses,undefined);
    assert.equal(c.server.calls.length,count,'retired read must not start a fresh private proof');
    assert.equal(c.disk().city,'Kyoto');
    assert.equal(c.disk().syncMutationId||c.disk().syncSaveAck?.mutationId,mutation);
    assert.equal(c.server.writes.length,hold==='conflict'?0:1);
  });
}
