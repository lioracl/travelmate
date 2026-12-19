'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {runtime, ledger, trip, pause, read} = require('../tm22/runtime.cjs');

// Exercise the actual owner boundary with the current cloud and both projection copies.
function deletionOwner(c, card, {signedIn = true, confirm = () => true} = {}) {
  const source = read('assets/home.js');
  const part = (from, to) => {
    const a = source.indexOf(from), b = source.indexOf(to, a + 1);
    assert.ok(a >= 0 && b > a, from);
    return source.slice(a, b);
  };
  const actor = c.cloud.currentUserId();
  const env = {
    window: {confirm, location: {search: ''}}, cloud: c.cloud, URLSearchParams, sessionGeneration: 1,
    currentSession: signedIn ? {user: {id: actor}} : null,
    closeAccountModal() { assert.fail('unrelated account operation'); },
    storageUnavailable: false, location: {href: 'https://fixture.invalid/index.html'},
    homeEditRouteVersion: 1, renderTrips() {}, renderedTrips: new Map([[JSON.stringify([card.id, actor]),card]])
  };
  vm.runInNewContext(part('  function homeTripKey(', '  function tripFromHomeCard(') +
    part('  function isHomeDemonstration(', '  function stopDemoAuthentication(') +
    part('  window.TravelMateHomeOwner = Object.freeze({', "  window.addEventListener('travelmate:profile-change'"),
    env, {filename: 'assets/home.js'});
  return env.window.TravelMateHomeOwner;
}
const scope = c => ({userId: c.cloud.currentUserId(), generation: c.cloud.currentIdentityGeneration(),
  isCurrent: () => true});

test('248 | authenticated missing RPC retains both copies and only the original mutation is retried', async t => {
  const c = await runtime(t);
  const card = await c.cloud.getTrip('one','A');
  let requested, directWrites = 0;
  const call = c.sdk.rpc;
  c.sdk.from = () => { directWrites++; throw Error('unexpected direct write'); };
  c.sdk.rpc = (op,args) => {
    if (op !== 'delete_travel_trip') return call(op,args);
    requested = args.p_mutation_id;
    return Promise.resolve({error:{code:'PGRST202',message:'Could not find the function public.delete_travel_trip'}});
  };
  await assert.rejects(deletionOwner(c, card).remove('one', scope(c)), e => e.code === 'TRIP_SYNC_RPC_UNAVAILABLE');
  assert.equal(directWrites,0);
  assert.ok(requested);
  assert.equal(c.server.writes.length,0);
  assert.equal(c.disk().id,card.id);
  assert.equal(c.disk().syncStatus,'failed');
  assert.equal(c.disk().deletePending,true);
  assert.equal(c.disk().deleteMutationId,requested);
  assert.deepEqual(c.disk(),c.backup());
  c.dispose();
  const again = await runtime(t,c.server,{storage:c.storage});
  const restored = again.disk();
  assert.equal(await deletionOwner(again,restored).remove('one',scope(again)), true);
  assert.deepEqual(again.server.writes.map(x => x.mutation),[requested]);
  assert.equal(again.disk(),undefined);
  assert.equal(again.backup(),undefined);
});

test('248 | no lock, no destructive fallback or lost local copy', async t => {
  const c = await runtime(t,ledger(),{noLocks:true});
  const card = await c.cloud.getTrip('one','A'), before = c.disk();
  await assert.rejects(deletionOwner(c,card).remove('one',scope(c)),e => e.code === 'LOCK_UNAVAILABLE');
  assert.equal(c.server.writes.length,0);
  assert.deepEqual(c.disk(),before);
  assert.deepEqual(c.backup(),before);
});

test('21 | cached owner without a current Home session keeps both local copies', async t => {
  const c = await runtime(t);
  const card = await c.cloud.getTrip('one','A'), before = c.disk();
  let prompts = 0;
  const owner = deletionOwner(c,card,{signedIn:false,confirm:()=>{prompts++;return true;}});
  const result = await Promise.allSettled([owner.remove(card.id,scope(c))]);
  assert.deepEqual(c.disk(),before);
  assert.deepEqual(c.backup(),before);
  assert.equal(c.server.writes.length,0);
  assert.equal(prompts,0);
  assert.equal(result[0].status,'rejected');
});

for (const mode of ['B','ABA','left screen']) {
  test('21 | stale action cannot target a different session with the same trip id: '+mode, async t => {
    const c = await runtime(t,ledger([trip(),trip('one','B')]));
    const initial = scope(c);
    if (mode==='left screen') initial.isCurrent = () => false;
    else {
      await c.switchTo('B');
      if (mode==='ABA') await c.switchTo('A');
    }
    const user = c.cloud.currentUserId(), card = await c.cloud.getTrip('one',user);
    const before = c.disk('one',user);
    let prompts = 0;
    const owner = deletionOwner(c,card,{confirm:()=>{prompts++;return true;}});
    const result = await Promise.allSettled([owner.remove('one',initial)]);
    assert.deepEqual(c.disk('one',user),before);
    assert.equal(c.server.writes.length,0);
    assert.equal(prompts,0);
    assert.equal(result[0].status,'rejected');
  });
}

test('21 | cancelled or retired confirmation does not submit a deletion', async t => {
  const c = await runtime(t), card = await c.cloud.getTrip('one','A'), before = c.disk();
  const admission = scope(c);
  assert.equal(await deletionOwner(c,card,{confirm:()=>false}).remove('one',admission),false);
  let alive = true;
  admission.isCurrent = () => alive;
  const owner = deletionOwner(c,card,{confirm:()=>{alive=false;return true;}});
  await assert.rejects(owner.remove('one',admission),/TRIP_OWNER_CHANGED/);
  assert.equal(c.server.writes.length,0);
  assert.deepEqual(c.disk(),before);
});

test('21 | leaving Home while waiting behind another tab cancels a not-yet-admitted delete', async t => {
  const c = await runtime(t), card = await c.cloud.getTrip('one','A'), before = c.disk();
  const gate = pause(), original = c.nav.locks.request;
  c.nav.locks.request = async (...args) => {await gate.wait(); return original(...args);};
  let visible = true;
  const removing = deletionOwner(c,card).remove('one',{...scope(c),isCurrent:()=>visible});
  await gate.started;
  visible = false;
  gate.resume();
  const result = await Promise.allSettled([removing]);
  assert.deepEqual(c.disk(),before);
  assert.equal(c.server.writes.length,0);
  assert.equal(result[0].status,'rejected');
});

for (const retired of [false,true]) {
  test('Home card | deletion failure is reported only to the initiating route, retired='+retired, async () => {
    const src = read('assets/home.js');
    const start = src.lastIndexOf("  document.addEventListener('click'",src.indexOf('var deleteButton ='));
    const end = src.indexOf('    var editDates =',start);
    assert.ok(start>=0 && end>start);
    const gate = Promise.withResolvers(), alerts = [], btn = {isConnected:true,closest:()=>({})};
    const env = {
      window:{TravelMateHomeOwner:{remove:()=>gate.promise},alert:x=>alerts.push(x)},
      document:{addEventListener:(_,fn)=>{env.click=fn;}},
      location:{href:'https://fixture.invalid/home'},homeEditRouteVersion:1,sessionGeneration:5,
      tripFromHomeCard:()=>({id:'one',ownerId:'A'}),
      cloud:{currentUserId:()=> 'A',currentIdentityGeneration:()=>1}
    };
    vm.runInNewContext(src.slice(start,end)+'});',env);
    const click = env.click({target:{closest:()=>btn},preventDefault(){},stopPropagation(){}});
    assert.equal(btn.disabled,true);
    if (retired) env.homeEditRouteVersion++;
    btn.isConnected=false; // a changed local sync state also re-renders the same route
    gate.reject(new Error('TRIP_SYNC_RPC_UNAVAILABLE'));
    await click;
    assert.equal(alerts.length,retired?0:1);
  });
}
