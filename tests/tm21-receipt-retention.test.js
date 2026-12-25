'use strict';
// Selective PR 185/187 integration. Check the existing local retention predicates only.
// No real uploads, receipts, cloud client, account data or journal mutation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname,'../assets/budget-expense-service.js'),'utf8');
function section(start, delimiter) {
  const a = source.indexOf(start), b = source.indexOf(delimiter, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const predicates = section('function receiptReferences(', 'function create(') +
  section('function recoveryProtectsReceipt(', 'async function receiptContentDigest(') +
  section('function ownedTrip(', 'function ownsReceipt(');
const time = '2026-12-18T10:00:00.000Z';
const oldFile = 'A/receipts/trip/old.pdf';
const nextFile = 'A/receipts/trip/new.pdf';
const digest = 'a'.repeat(64);
const original = {id:'trip', ownerId:'A', syncStatus:'synced', cloudRevision:7, cloudUpdatedAt:time,
  expenses:[{id:'e1',receiptPath:nextFile, receiptContentDigest:digest}]};
const item = {ownerId:'A',userId:'A',tripId:'trip',expenseId:'e1',path:oldFile,retireAfterRevision:6};
const context = {trip:{id:'trip',ownerId:'A'},userId:'A'};
function run(active = {}, copy = {}, {other=[], protect = false, reject = false} = {}) {
  const trip = {...structuredClone(original),...active}, backup = {...structuredClone(original),...copy};
  const env = {
    cloud:{getLocalTripsStrict:()=>[trip,...other], isConflictRecoveryReceiptProtected:()=>protect},
    localStorage:{getItem:key => {assert.equal(key,'travelmate-trips-user:A');return JSON.stringify([backup]);}},
    assertExperienceCurrent:()=>{}, owned:true, shared:false, URLSearchParams,location:{search:'?id=trip'},
    window:{TravelMateTripStore:{getTrip:()=>trip}}
  };
  vm.runInNewContext(predicates,env);
  let calls = 0;
  const access = {session:{user:{id:'A'},expires_at:Date.now()/1000+60},
    client:{rpc:async (name, args) => {
      calls++;
      assert.equal(name,'wp_a_receipt_attestation');
      assert.equal(args.p_owner_id,'A');
      assert.equal(args.p_revision,7);
      return {data:{unreferenced:!reject,actor_id:'A',user_id:'A',id:'trip',expense_id:'e1',
        resource:oldFile,replacement:nextFile,digest,revision:7,updated_at:time}};
    }}};
  return {unreferenced:()=>env.receiptCleanupUnreferenced(context,item),
    projection:()=>env.localReceiptRetirementProjection(item),
    owned:()=>env.ownedTrip(context),
    attest:()=>env.receiptRetirementAttestation(access,item,trip,'e1',nextFile,digest),
    calls:()=>calls};
}
for (const key of ['deleted','deleted_at','deletedAt','deletePending']) {
  const flags = {[key]:(key === 'deletePending' || key === 'deleted') ? true : time};
  test('retain old bytes for an inactive primary projection: ' + key, () => {
    const p = run(flags);
    assert.equal(p.projection(),null);
    assert.equal(p.unreferenced(),false);
  });
  test('retain old bytes if only the backup carries ' + key, () => {
    assert.equal(run({},flags).projection(),null);
  });
  test('a removed record is ineligible for retirement verification: ' + key, async () => {
    const p = run(flags);
    assert.equal(await p.attest(),null);
    assert.equal(p.calls(),0);
  });
  test('an inactive row cannot be considered editable: ' + key, () => {
    assert.throws(()=>run(flags).owned(),/EXPENSE_TRIP_UNAVAILABLE/);
  });
}
test('positive control: one unreferenced old file, matching backups and newer confirmed revision',async () => {
  const p = run();
  assert.equal(p.owned().id,'trip');
  assert.equal(p.unreferenced(),true);
  assert.deepEqual(p.projection(),original);
  assert.equal((await p.attest()).revision,7);
  assert.equal(p.calls(),1);
});
test('current reference, recovery protection, duplicated trip or ambiguous successor keep old bytes', () => {
  const retained = {expenses:[{id:'e1',receiptPath:oldFile}]};
  assert.equal(run(retained,retained).projection(),null);
  assert.equal(run({}, {}, {protect:true}).projection(),null);
  assert.equal(run({}, {}, {other:[structuredClone(original)]}).projection(),null);
  assert.equal(run({}, {ownerId:'B'}).projection(),null);
  assert.equal(run({}, {expenses:[]}).projection(),null);
});
test('pending writer, old revision or divergent mirror never confirms retirement', () => {
  for (const change of [{syncStatus:'pending'},{syncMutationId:'m'},{syncConflict:true},
    {cloudRevision:6},{cloudUpdatedAt:'missing'}]) {
    assert.equal(run(change,change).projection(), null);
  }
  assert.equal(run({}, {cloudRevision:8}).projection(),null);
});
test('private server rejection remains decisive even for a matching local projection', async () => {
  const p = run({}, {}, {reject:true});
  assert.equal(await p.attest(),null);
  assert.equal(p.calls(),1);
});
