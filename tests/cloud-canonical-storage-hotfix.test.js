'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
function boot(entries,client={}){
  let source=fs.readFileSync(path.join(root,'assets/cloud-sync.js'),'utf8');
  source=source.replace('  window.TravelMateCloud = {',"  window.__canonicalSyncTest={activateUserStorage,mergeActiveTripsWithBackup};\n  window.TravelMateCloud = {");
  const storage=new Map(entries);
  const localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),key:i=>Array.from(storage.keys())[i]||null,get length(){return storage.size;}};
  const window={crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'},__travelMateSupabaseClient:client,dispatchEvent(){},addEventListener(){}};
  const context={console,setTimeout,clearTimeout,AbortController,CustomEvent:function(type,init){this.type=type;this.detail=init&&init.detail;},localStorage,sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},window,document:{}};
  vm.runInNewContext(source,context);
  return {storage,window};
}
test('unacknowledged conflict recovery preserves both same-account copies', () => {
  const activeKey = 'travelmate-trips';
  const backupKey = 'travelmate-trips-user:user-1';
  const cloud = {id:'trip-1', ownerId:'user-1', city:'Cloud', country:'Test', cloudRevision:7, syncStatus:'synced'};
  const pending = {...cloud, city:'Stale local', cloudRevision:6, syncStatus:'conflict',
    syncMutationId:'11111111-1111-4111-8111-111111111111', syncConflict:{serverRevision:7}};
  const activeBytes = JSON.stringify([cloud]);
  const backupBytes = JSON.stringify([pending]);
  const {storage, window} = boot([['travelmate-active-user', 'user-1'], [activeKey, activeBytes], [backupKey, backupBytes]]);
  assert.throws(() => window.__canonicalSyncTest.activateUserStorage('user-1'), {code:'LEGACY_RECONCILIATION_REQUIRED'});
  assert.equal(storage.get(activeKey), activeBytes);
  assert.equal(storage.get(backupKey), backupBytes);
});

test('active-user snapshot remains a recovery backup for trips missing from active storage',()=>{
  const backup={id:'backup-only',ownerId:'user-1',city:'Recovered',country:'Test',cloudRevision:4,syncStatus:'synced'};
  const {storage,window}=boot([['travelmate-active-user','user-1'],['travelmate-trips','[]'],['travelmate-trips-user:user-1',JSON.stringify([backup])]]);
  window.__canonicalSyncTest.activateUserStorage('user-1');
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city,'Recovered');
});
test('authenticated authoritative refresh mirrors both copies from a consistent head', async t => {
  const {runtime, ledger, trip} = require('./tm22/runtime.cjs');
  const old = trip('canonical', 'A', {city:'Before'});
  const server = ledger([old]);
  const c = await runtime(t, server);
  await c.cloud.getTrip(old.id, 'A');
  assert.equal(c.disk(old.id).city, 'Before');
  assert.deepEqual(c.disk(old.id), c.backup(old.id));

  const revision = server.get(old.id).rev + 1;
  server.set({...old, city:'Cloud'}, revision);
  await c.cloud.syncLocalTrips();
  const active = c.disk(old.id);
  assert.equal(active.city, 'Cloud');
  assert.equal(active.ownerId, 'A');
  assert.equal(active.cloudRevision, revision);
  assert.equal(active.syncStatus, 'synced');
  assert.deepEqual(c.backup(old.id), active);
  assert.equal(server.writes.length, 0);
});
