'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {runtime,ledger,trip,pause}=require('./tm22/runtime.cjs');
const root=path.resolve(__dirname,'..');
const nav=fs.readFileSync(path.join(root,'assets/navigation-memory.js'),'utf8');
const custom=fs.readFileSync(path.join(root,'assets/custom-trip.js'),'utf8');

test('top back exits only from Overview and stays inside the trip elsewhere',()=>{
  assert.match(nav,/currentView\(\) === 'overview'/);
  assert.match(nav,/overview \? button\.dataset\.tripExitHref : overviewUrl\(\)/);
  assert.match(nav,/topBack && currentView\(\) !== 'overview'/);
  assert.match(nav,/travelMateHistory: tripKey/);
  assert.match(nav,/travelMateRoot: true/);
  assert.match(nav,/travelMateGuard: true/);
  assert.match(nav,/window\.addEventListener\('travelmate:viewchange', function \(\) \{ updateExitButtons\(\); syncDockSelection\(\); \}\)/);

  const start=nav.indexOf('  function updateExitButtons()');
  const end=nav.indexOf('  function addSectionBackButtons()',start);
  assert.ok(start>=0 && end>start);
  const attrs=new Map([['href','../../index.html']]);
  const button={
    dataset:{},
    classList:{contains:()=>true},
    getAttribute:name=>attrs.get(name),
    setAttribute:(name,value)=>attrs.set(name,value)
  };
  let view='plan';
  const context={
    currentView:()=>view,
    overviewUrl:()=>'?id=trip-1&view=overview',
    document:{querySelectorAll:()=>[button]}
  };
  vm.runInNewContext(nav.slice(start,end),context);
  context.updateExitButtons();
  assert.equal(attrs.get('href'),'?id=trip-1&view=overview');
  assert.equal(attrs.get('aria-label'),'חזרה לסקירת הטיול');
  view='overview';
  context.updateExitButtons();
  assert.equal(attrs.get('href'),'../../index.html');
  assert.equal(attrs.get('aria-label'),'חזרה לכל הטיולים');
});

test('successful conflict resolution reloads the chosen canonical trip state',()=>{
  const live = custom.match(/if \(epoch !== tripEpoch \|\| !currentTripContext\(\)\) return;\s*if \(result && result\.trip\) \{[\s\S]*?window\.location\.reload\(\);/);
  assert.ok(live);
  assert.match(live[0], /if \(!scope\.recovery\) \{\s*renderTrip\(result\.trip\);\s*renderSyncConflictBanner\(result\.trip\);\s*\}/);
});

test('stale save completion cannot recreate a resolved conflict',{timeout:3500},async t=>{
  const id='conflict-trip',doc=trip(id,'A',{city:'Base'});
  const c=await runtime(t,ledger([doc]));
  const base=await c.cloud.getTrip(id,'A');
  const gate=pause(),rpc=c.sdk.rpc;
  c.sdk.rpc=async (name,params)=>{
    if(name!=='wp_a_save_trip') return rpc(name,params);
    await gate.wait();
    return {data:[{result_status:'conflict',result_revision:5,result_updated_at:'2026-07-01T00:00:05.000Z'}]};
  };
  const old=c.cloud.saveTrip({...base,city:'Pending local'},'A');
  old.catch(()=>{});
  try {
    await gate.started;
    const pending=c.disk(id);
    assert.equal(pending.syncStatus,'pending');
    assert.ok(pending.syncMutationId);
    c.server.set({...doc,city:'Cloud'},5);
    // Another cooperating tab has already reported the conflict for these exact pending bytes.
    const conflict={...pending,syncStatus:'conflict',syncConflict:{serverRevision:5}};
    const serialized=JSON.stringify([conflict]);
    c.storage.set('travelmate-trips',serialized);
    c.storage.set('travelmate-trips-user:A',serialized);
    const resolution=await c.cloud.resolveTripConflict(id,'A','cloud');
    assert.equal(resolution.resolved,true);
    assert.equal(resolution.trip.city,'Cloud');
    gate.resume();
    const outcome=await old;
    assert.equal(outcome.saved,false);
    assert.equal(outcome.reason,'STALE_AFTER_CONFLICT_RESOLUTION');
    const stored=c.disk(id);
    assert.equal(stored.city,'Cloud');
    assert.equal(stored.syncStatus,'synced');
    assert.equal(stored.cloudRevision,5);
    assert.equal(stored.syncConflict,undefined);
    assert.equal(stored.syncMutationId,undefined);
    assert.deepEqual(c.backup(id),stored);
    assert.equal(c.server.writes.length,0);
  } finally {
    gate.resume();
  }
});
