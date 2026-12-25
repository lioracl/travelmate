'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {runtime,trip,ledger,epoch,copy} = require('./runtime.cjs');
const forged={
  syncStatus:'conflict',syncMutationId:'old-mutation',syncConflict:{serverRevision:9},
  syncSaveAck:{revision:99},syncSmartUndo:{appliedAt:'old'},syncExpenseRecovery:true,
  deletePending:true,deleteMutationId:'old-delete',deleted_at:epoch(2)
};
const fields=Object.keys(forged).filter(k=>k!=='syncStatus');
const clean=()=>trip('one','A',{budget:0,budgetSpecified:true,privateSettings:{nested:[true,0]},
  expenses:[{id:'legacy',amount:1,raw:{deletePending:true}}]});
test('H01 remote owner hydration strips local-only commands and leaves the financial document intact',async t=>{
  const original={...clean(),...forged};
  const c=await runtime(t,ledger([original]));
  const row=await c.cloud.getTrip('one','A');
  for(const observed of [row,c.disk(),c.backup()]){
    assert.equal(observed.syncStatus,'synced');
    assert.equal(observed.cloudRevision,4);
    for(const k of fields) assert.equal(Object.hasOwn(observed,k),false,k);
    assert.equal(observed.budget,0);
    assert.deepEqual(copy(observed.expenses),original.expenses);
    assert.deepEqual(copy(observed.privateSettings),original.privateSettings);
  }
  assert.deepEqual(c.server.get().doc,original);
  assert.equal(c.server.writes.length,0);
});
test('H02 a legacy owner envelope cannot schedule a deletion on the next explicit sync',async t=>{
  const c=await runtime(t,ledger([{...clean(),deletePending:true,deleteMutationId:'stale'}]));
  await c.cloud.syncLocalTrips();
  c.dispose();
  const fresh=await runtime(t,c.server,{storage:c.storage});
  await fresh.cloud.syncLocalTrips();
  assert.deepEqual(c.server.writes,[]);
  assert.equal(c.server.get().deleted,false);
  assert.equal(fresh.disk().id,'one');
  assert.equal(fresh.backup().deletePending,undefined);
});
test('H03 a stale sync mutation in an owner projection cannot dispatch an update after hydration',async t=>{
  const c=await runtime(t,ledger([{...clean(),syncMutationId:'stale'}]));
  await c.cloud.syncLocalTrips();
  await c.cloud.syncLocalTrips();
  assert.equal(c.server.calls.some(x=>x.name==='wp_a_save_trip'),false);
  assert.equal(c.disk().syncMutationId,undefined);
  assert.equal(c.disk().cloudRevision,4);
});
test('H04 exact complete owner snapshots remain JSON-identical for local signatures',async t=>{
  const exact={...clean(),syncStatus:'synced',cloudRevision:4,cloudUpdatedAt:epoch(4)};
  const c=await runtime(t,ledger([exact]));
  await c.cloud.getTrip('one','A');
  assert.equal(JSON.stringify(c.disk()),JSON.stringify(exact));
  assert.equal(c.disk().budget,0);
});
test('H05 canonical columns override an obsolete private field, no default public money can leak through a hold',async t=>{
  const c=await runtime(t,ledger([clean()]));
  let held=false;
  c.state.intercept=async (op,result)=>{
    if(op==='wp_a_trip_rows') result.data[0].budget=999;
    if(op==='wp_a_owner_projection'){
      if(held){result.data.state='held';result.data.document=null;}
      else Object.assign(result.data.document,{city:'Wrong',days:20,cloudRevision:2});
    }
    return result;
  };
  const from=await c.cloud.getTrip('one','A');
  assert.equal(from.city,'Tokyo');
  assert.equal(from.days,4);
  assert.equal(from.cloudRevision,4);
  assert.equal(from.budget,0);
  held=true;
  const limited=await c.cloud.getTrip('one','A');
  for(const row of [limited,c.cloud.getCachedTrips()[0],c.store.getTrip('one','A')]){
    for(const field of ['budget','expenses','privateSettings']) assert.equal(Object.hasOwn(row,field),false);
  }
  assert.equal(c.server.writes.length,0);
});
test('H06 real upload omits transient state without mutating caller, receipt, activity or nested content',async t=>{
  const c=await runtime(t,ledger([clean()]));
  const from=await c.cloud.getTrip('one','A');
  const draft=copy({...from,city:'Kyoto',syncSaveAck:{revision:99},syncSmartUndo:{appliedAt:'old'},deleteMutationId:'old'});
  const prior=copy(draft);
  const answer=await c.cloud.saveTrip(draft,'A');
  assert.equal(answer.saved,true);
  const submitted=c.server.get().doc;
  for (const field of Object.keys(forged)) assert.equal(Object.hasOwn(submitted,field),false,field);
  assert.deepEqual(submitted.expenses,draft.expenses);
  assert.deepEqual(submitted.activities,draft.activities);
  assert.deepEqual(submitted.privateSettings,draft.privateSettings);
  assert.deepEqual(draft,prior);
  assert.equal(c.server.writes.length,1);
});
test('H07 owner envelope never rebases a mismatched private identity into this account',async t=>{
  const c=await runtime(t);
  c.state.intercept=async(op,result)=>{
    if(op==='wp_a_owner_projection') result.data.document.ownerId='B';
    return result;
  };
  await assert.rejects(c.cloud.getTrip('one','A'),/FINANCIAL_PROJECTION_INVALID/);
  assert.equal(c.disk(),undefined);
  assert.equal(c.server.writes.length,0);
});
test('H08 the exact-snapshot path does not trust a local ACK carried alongside otherwise matching fields',async t=>{
  const exact={...clean(),syncStatus:'synced',cloudRevision:4,cloudUpdatedAt:epoch(4),syncSaveAck:{revision:99}};
  const c=await runtime(t,ledger([exact]));
  await c.cloud.getTrip('one','A');
  assert.equal(c.disk().syncSaveAck,undefined);
  assert.equal(c.disk().budget,0);
});
