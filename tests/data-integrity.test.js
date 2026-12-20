const {runtime, ledger, trip, pause} = require('./tm22/runtime.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function sourceSlice(file, start, end) {
  const source = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.notEqual(from, -1, `Missing start marker in ${file}`);
  assert.notEqual(to, -1, `Missing end marker in ${file}`);
  return source.slice(from, to);
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function itineraryFeed(c, doc, onTripUpdate) {
  const handlers = new Map();
  let removed = 0;
  const channel = {
    on(_event, filter, handler) { handlers.set(filter.table,handler); return this; },
    subscribe(status) { queueMicrotask(() => status('SUBSCRIBED')); return this; }
  };
  c.sdk.channel = () => channel;
  c.sdk.removeChannel = async () => { removed++; };
  const close = await c.cloud.subscribeToSharedTrip(doc.ownerId,doc.id,{onTripUpdate});
  const signal = handlers.get('wp_a_itinerary_signals');
  assert.equal(typeof signal,'function');
  return {close, removed:()=>removed, signal:()=>signal({new:{owner_id:doc.ownerId,trip_id:doc.id}})};
}

test('Navo duplicate prevention uses response identity without collapsing distinct responses', () => {
  const context = {};
  vm.runInNewContext(sourceSlice('assets/ai-assistant.js', '  function appendAiNote', '\n\n  function persistTripWithNote'), context);
  const trip = { id: 'synthetic-trip', aiNotes: [] };
  assert.equal(context.appendAiNote(trip, 'Same title', 'Same answer', { responseId: 'response-1', tripId: trip.id }), true);
  assert.equal(context.appendAiNote(trip, 'Same title', 'Same answer', { responseId: 'response-1', tripId: trip.id }), false);
  assert.equal(context.appendAiNote(trip, 'Same title', 'Same answer', { responseId: 'response-2', tripId: trip.id }), true);
  assert.equal(trip.aiNotes.length, 2);
  assert.ok(trip.aiNotes.every((note) => note.tripId === trip.id));
});

test('Navo save metadata binds response identity to its trip and survives JSON hydration', () => {
  const context = {};
  vm.runInNewContext(sourceSlice('assets/trip-intelligence.js', '  function noteMetadata', '\n  function saveResponse'), context);
  const metadata = context.noteMetadata({ tripId: 'trip-A', destination: 'Prague', country: 'Czechia' }, { title: 'Recommendation', subtitle: 'Solo', type: 'navo-recommendation', generatedAt: '2026-09-13T10:00:00.000Z' }, 'response-A');
  const hydrated = JSON.parse(JSON.stringify(metadata));
  assert.equal(hydrated.tripId, 'trip-A');
  assert.equal(hydrated.responseId, 'response-A');
  assert.equal(hydrated.title, 'Recommendation');
});

test('a delayed Trip Intelligence response stays with its originating state', async () => {
  const pending = deferred();
  const first = { key: 'EXISTING_TRIP:first', context: { tripId: 'first' }, requestId: 0, busy: false };
  const second = { key: 'EXISTING_TRIP:second', context: { tripId: 'second' }, requestId: 0, busy: false };
  const context = {
    state: first,
    ui: { stale: {}, content: {}, save: {} },
    window: { TravelMateNavo: { request: () => pending.promise, friendlyError: String } },
    fingerprint: (value) => JSON.stringify(value),
    promptFor: (value) => `prompt:${value.tripId}`,
    recommendationFor: (value, answer) => ({ title: value.tripId, body: answer }),
    newResponseId: () => 'response-first',
    renderState() { context.rendered = true; },
    updateBannerState() {},
    escapeHtml: String
  };
  vm.runInNewContext(sourceSlice('assets/trip-intelligence.js', '  async function generate()', '\n  async function continueAnswer'), context);
  const request = context.generate();
  context.state = second;
  pending.resolve({ answer: 'first response', data: {} });
  await request;
  assert.equal(first.recommendation.body, 'first response');
  assert.equal(first.recommendation.title, 'first');
  assert.equal(second.recommendation, undefined);
  assert.equal(context.rendered, undefined);
});

test('a delayed Trip Intelligence response is discarded when its own trip context changes', {timeout:3000}, async () => {
  const pending=deferred(), reachedProvider=deferred(), requests=[];
  const elements=Object.fromEntries(Object.entries({
    city:'Tokyo',country:'JP',start:'2028-02-28',end:'2028-03-02',budget:'100',type:'סולו'
  }).map(([name,value])=>[name,{value}]));
  const form={elements}, ask={}, bannerTitle={}, bannerDescription={};
  const ui={stale:{},content:{},save:{},backdrop:{querySelector:()=>ask},
    banner:{querySelector:selector=>selector==='strong'?bannerTitle:bannerDescription}};
  const draft={active:true,ownerId:'A',generation:1,revision:1};
  const context={
    state:null, states:Object.create(null), ui,
    MODE:{NEW_TRIP:'NEW_TRIP'}, legacyContexts:new WeakMap(), newTripSessionId:1,responseSequence:0,declaredPreferences:{},
    document:{querySelector:selector=>selector==='[data-destination-form]'?form:null},
    window:{TravelMateWizardDraft:{current:()=>draft},TravelMateNavo:{
      request(_messages,submitted){
        requests.push(submitted.destination);
        reachedProvider.resolve(submitted.destination);
        return requests.length===1?pending.promise:Promise.resolve({answer:'CURRENT_OSAKA_RESPONSE',data:{}});
      },
      responseIncomplete:()=>false,friendlyError:String
    }},
    normalizeContext:(input,contextMode)=>({...input,contextMode,learnedPreferences:[]}),
    intelligenceAuthorityCurrent:submitted=>submitted.draftOwnerId===draft.ownerId,
    promptFor:submitted=>'prompt:'+submitted.destination,
    recommendationFor:(_submitted,answer)=>({body:answer}),
    renderAnswer:String,updateBannerState(){},escapeHtml:String
  };
  const file='assets/trip-intelligence.js';
  for(const [start,end] of [
    ['  function emptyState(', '  var state = emptyState('],
    ['  function contextKey(', '  function clean('],
    ['  function fingerprint(', '  function monthLabel('],
    ['  function formContext(', '  function enhanceTripType('],
    ['  function renderState(', '  async function continueAnswer(']
  ]) vm.runInNewContext(sourceSlice(file,start,end),context);
  context.syncNewTrip(form);
  const request=context.generate();
  try {
    assert.equal(await reachedProvider.promise,'Tokyo');
    assert.equal(ui.save.disabled,true);
    elements.city.value='Osaka';
    context.syncNewTrip(form);
    assert.equal(context.state.context.destination,'Osaka');
  } finally { pending.resolve({answer:'STALE_TOKYO_RESPONSE',data:{}}); }
  await request;
  assert.equal(context.state.recommendation,null);
  assert.equal(context.state.pendingSave,false);
  assert.equal(ui.stale.hidden,false);
  assert.match(ui.content.innerHTML,/navo-intelligence-empty/);
  assert.doesNotMatch(ui.content.innerHTML,/STALE_TOKYO_RESPONSE/);
  assert.equal(ui.save.disabled,true);
  assert.equal(ask.disabled,true);
  assert.equal(context.state.busy,false);

  await context.generate();
  assert.deepEqual(requests,['Tokyo','Osaka']);
  assert.match(ui.content.innerHTML,/CURRENT_OSAKA_RESPONSE/);
  assert.equal(ui.save.disabled,false);
});

test('trip cloud writes are serialized and an older completion cannot replace newer local data', async () => {
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', '[]']]);
  const writes = [];
  const events = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from(table) {
      assert.equal(table, 'travel_trips');
      return { upsert(row) { const gate = deferred(); writes.push({ row, gate }); return gate.promise; } };
    }
  };
  const context = {
    console,
    setTimeout,
    clearTimeout,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent: (event) => events.push(event), addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const firstTrip = { id: 'synthetic-trip', ownerId: 'user-1', country: 'Test', city: 'old', start: '2026-01-01', end: '2026-01-02', days: 1 };
  const firstSave = context.window.TravelMateCloud.saveTrip(firstTrip);
  const secondTrip = Object.assign({}, firstTrip, { city: 'new' });
  const secondSave = context.window.TravelMateCloud.saveTrip(secondTrip);
  await new Promise(setImmediate);
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'new');
  writes[0].gate.resolve({ error: null });
  await new Promise(setImmediate);
  assert.equal(writes.length, 2);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'new');
  writes[1].gate.resolve({ error: null });
  await Promise.all([firstSave, secondSave]);
  const stored = JSON.parse(storage.get('travelmate-trips'))[0];
  assert.equal(stored.city, 'new');
  assert.equal(stored.syncStatus, 'synced');
  assert.ok(events.some((event) => event.type === 'travelmate:trip-sync-state' && event.detail.status === 'pending'));
  assert.ok(events.some((event) => event.type === 'travelmate:trip-sync-state' && event.detail.status === 'synced'));
});

test('a failed cloud write keeps the synthetic local trip and marks it retryable', async t => {
  const c = await runtime(t, ledger([]));
  const doc = trip('offline-trip','A',{city:'Offline',budget:0});
  const rpc = c.sdk.rpc;
  let attempts = 0;
  c.sdk.rpc = (name, params) => {
    if (name !== 'wp_a_save_trip') return rpc(name, params);
    attempts++;
    return Promise.resolve({error:Error('offline')});
  };
  await assert.rejects(c.cloud.saveTrip(doc,'A'), {message:'offline'});
  const stored = c.disk(doc.id);
  assert.equal(attempts,1);
  assert.equal(stored.city,'Offline');
  assert.equal(stored.syncStatus,'failed');
  assert.equal(stored.cloudUpdatedAt,undefined);
  assert.ok(stored.syncMutationId);
  assert.deepEqual(stored,c.backup(doc.id));
  assert.equal(c.server.writes.length,0);
});

test('hydration does not overwrite a newer offline edit that has an older cloud timestamp', async t => {
  const id='offline-edit',doc=trip(id,'A',{city:'old cloud city'});
  const c=await runtime(t,ledger([doc]));
  const original=await c.cloud.getTrip(id,'A');
  c.nav.onLine=false;
  await assert.rejects(c.cloud.saveTrip({...original,city:'new local city'},'A'),{code:'OFFLINE'});
  const failed=c.disk(id);
  const oldCloud=c.server.get(id);
  assert.equal(failed.syncStatus,'failed');
  assert.ok(failed.syncMutationId);
  assert.equal(failed.cloudUpdatedAt,original.cloudUpdatedAt);
  oldCloud.ts=new Date(Date.parse(original.cloudUpdatedAt)+1).toISOString();
  assert.ok(Date.parse(failed.cloudUpdatedAt)<Date.parse(oldCloud.ts));
  assert.ok(Date.parse(oldCloud.ts)<Date.parse(failed.updatedAt));
  assert.equal(oldCloud.doc.city,'old cloud city');

  c.nav.onLine=true;
  const hydrated=await c.cloud.getTrip(id,'A');
  assert.equal(hydrated.city,'new local city');
  assert.equal(c.server.get(id).doc.city,'new local city');
  assert.equal(c.disk(id).city,'new local city');
  assert.deepEqual(c.backup(id),c.disk(id));
  assert.equal(c.server.writes.length,1);
  assert.equal(c.server.writes[0].mutation,failed.syncMutationId);
});

test('Trip Intelligence response IDs remain distinct even when the clock does not advance', () => {
  const context = { responseSequence: 0, Date: { now: () => 1234 }, window: { crypto: null } };
  vm.runInNewContext(sourceSlice('assets/trip-intelligence.js', '  function newResponseId()', '\n  function bindContext'), context);
  const first = context.newResponseId();
  const second = context.newResponseId();
  assert.notEqual(first, second);
});

test('a debounced queue snapshots nested trip data before later live-trip mutations', {timeout:3000}, async t => {
  const c = await runtime(t, ledger([]));
  const draft = trip('snapshot-trip','A',{city:'Before',budget:0,activities:[{id:'one',title:'Before'}]});
  const writeSeen = deferred();
  const rpc = c.sdk.rpc;
  c.sdk.rpc = async (name, params) => {
    const result = await rpc(name, params);
    if (name === 'wp_a_save_trip') writeSeen.resolve();
    return result;
  };
  const admission = c.cloud.queueTripSave(draft, 0);
  draft.city = 'After';
  draft.activities[0].title = 'After';
  draft.activities.push({id:'two',title:'After'});
  await admission;
  await writeSeen.promise;
  const persisted = c.server.get(draft.id,'A').doc;
  assert.equal(persisted.city, 'Before');
  assert.equal(persisted.activities.length, 1);
  assert.equal(persisted.activities[0].title, 'Before');
});

test('different trips save concurrently and a failure does not block the next same-trip save', {timeout:3500}, async t => {
  const c = await runtime(t, ledger([]), {observeSyncQueues:true});
  const firstRpc = pause();
  const secondAAdmitted = deferred();
  const writes = [];
  const rpc = c.sdk.rpc;
  c.sdk.rpc = async (name, params) => {
    if (name !== 'wp_a_save_trip') return rpc(name, params);
    const {city} = params.p_trip;
    writes.push(city);
    if (city === 'A1') {
      await firstRpc.wait();
      return {error: Error('first A failed')};
    }
    return rpc(name, params);
  };
  c.win.addEventListener('travelmate:trip-sync-state', event => {
    if (event.detail.id === 'first-trip' && event.detail.status === 'pending' &&
        c.disk('first-trip')?.city === 'A2') secondAAdmitted.resolve();
  });

  const first = c.cloud.saveTrip(trip('first-trip','A',{city:'A1',budget:0}),'A');
  first.catch(() => {});
  try {
    await firstRpc.started;
    const next = c.cloud.saveTrip({...c.disk('first-trip'),city:'A2'},'A');
    next.catch(() => {});
    await secondAAdmitted.promise;
    const other = await c.cloud.saveTrip(trip('second-trip','A',{city:'B1',budget:0}),'A');
    assert.equal(other.saved,true);
    assert.deepEqual(writes,['A1','B1']);
    assert.equal(c.disk('first-trip').city,'A2');
    firstRpc.resume();
    await assert.rejects(first,{message:'first A failed'});
    assert.equal((await next).saved,true);
    assert.deepEqual(writes,['A1','B1','A2']);
    assert.equal(c.server.get('first-trip').doc.city,'A2');
    assert.equal(c.server.get('second-trip').doc.city,'B1');
    const after = await c.cloud.saveTrip({...c.disk('first-trip'),city:'A3'},'A');
    assert.equal(after.saved,true);
    assert.deepEqual(writes,['A1','B1','A2','A3']);
    assert.equal(c.server.get('first-trip').doc.city,'A3');
    assert.equal(c.win.readSyncQueueCounts().saves,0);
  } finally {
    firstRpc.resume();
  }
});

test('offline edit survives a fresh runtime and synchronizes once on reconnect', {timeout:3500}, async t => {
  const doc = trip('restart-trip','A');
  const c = await runtime(t,ledger([doc]));
  const row = await c.cloud.getTrip(doc.id,'A');
  c.nav.onLine = false;
  const changed = structuredClone(row);
  changed.activities[0].note = 'Offline edit';
  await assert.rejects(c.cloud.saveTrip(changed,'A'), {code:'OFFLINE'});
  const pending = c.disk(doc.id);
  assert.equal(pending.syncStatus,'failed');
  assert.equal(c.server.calls.filter(call=>call.name==='wp_a_save_trip').length,1);
  assert.ok(pending.syncMutationId);
  assert.equal(c.server.writes.length,0);
  assert.deepEqual(c.disk(doc.id),c.backup(doc.id));
  c.dispose();

  const fresh = await runtime(t,c.server,{storage:c.storage,online:false});
  assert.equal(fresh.disk(doc.id).syncMutationId,pending.syncMutationId);
  const gate = pause();
  fresh.state.intercept = async (name,result) => {
    if (name === 'wp_a_save_trip') { fresh.state.intercept = null; await gate.wait(); }
    return result;
  };
  const restored = Promise.withResolvers();
  restored.promise.catch(() => {});
  fresh.win.addEventListener('travelmate:sync-restored', restored.resolve);
  fresh.win.addEventListener('travelmate:sync-error', event=>restored.reject(event.detail));
  fresh.nav.onLine = true;
  fresh.win.dispatchEvent({type:'online'});
  const synced = restored.promise.then(()=>'completed');
  try {
    assert.equal(await Promise.race([gate.started.then(()=>'at write'),synced]),'at write');
    assert.equal(fresh.disk(doc.id).syncStatus,'pending');
    assert.deepEqual(c.server.writes.map(x=>x.mutation),[pending.syncMutationId]);
  } finally { gate.resume(); }
  await restored.promise;
  assert.equal(fresh.disk(doc.id).activities[0].note,'Offline edit');
  assert.equal(fresh.disk(doc.id).syncStatus,'synced');
  assert.deepEqual(fresh.disk(doc.id),fresh.backup(doc.id));
  assert.equal(c.server.writes.length,1);
});

test('an older Realtime update cannot overwrite a newer local revision', async t => {
  const doc = trip('shared-trip','B',{city:'Old remote'});
  const server = ledger([]);
  server.set({...doc,city:'New local'},7);
  server.share(doc.id,'B','A','viewer');
  const c = await runtime(t,server);
  await c.cloud.syncLocalTrips();
  const local = c.disk(doc.id,'B');
  const updates = [];
  const feed = await itineraryFeed(c,doc,row=>updates.push(row));
  server.set(doc,6);
  const callStart = server.calls.length;
  try { await feed.signal(); } finally { feed.close(); }
  assert.ok(server.calls.slice(callStart).some(call=>call.name==='wp_a_trip_rows'));
  assert.deepEqual(updates,[]);
  assert.equal(local.cloudRevision,7);
  assert.deepEqual(c.disk(doc.id,'B'),local);
  assert.deepEqual(c.backup(doc.id,'B','A'),local);
  assert.equal(server.calls.filter(x=>x.name==='wp_a_owner_projection'&&x.args.p_owner_id==='B').length,0);
});

test('full sync is coalesced, saves separate trips in parallel, and preserves an edit made during sync', {timeout:3500}, async t => {
  const c=await runtime(t,ledger([trip('A','A'),trip('B','A')]),{observeSyncQueues:true});
  await c.cloud.syncLocalTrips();
  c.nav.onLine=false;
  for(const id of ['A','B']){
    const doc=c.disk(id);
    await assert.rejects(c.cloud.saveTrip({...doc,city:id+' offline'},'A'),{code:'OFFLINE'});
    assert.equal(c.disk(id).syncStatus,'failed');
  }
  const gates={A:pause(), B:pause()};
  c.state.intercept=async (name,result,args)=>{
    if(name==='wp_a_save_trip') await gates[args.p_trip_id].wait();
    return result;
  };
  const acknowledgedA=deferred();
  c.win.addEventListener('travelmate:trip-sync-state',event=>{
    if(event.detail.id==='A' && event.detail.status==='synced') acknowledgedA.resolve();
  });

  c.nav.onLine=true;
  const sync=c.cloud.syncLocalTrips(),coalesced=c.cloud.syncLocalTrips();
  const combined=Promise.all([sync,coalesced]);
  combined.catch(()=>{});
  try {
    await Promise.all([gates.A.started,gates.B.started]);
    assert.equal(c.win.readSyncQueueCounts().full,1);
    assert.deepEqual(c.server.writes.map(row=>row.id).sort(),['A','B']);
    gates.A.resume();
    await acknowledgedA.promise;
    const later=await c.cloud.queueTripSave({...c.disk('A'),city:'A edited during sync'},90000);
    assert.equal(later.syncStatus,'pending');
    gates.B.resume();
    const results=await combined;
    assert.deepEqual(results[0],results[1]);
    assert.equal(c.disk('A').city,'A edited during sync');
    assert.equal(c.disk('A').syncMutationId,later.syncMutationId);
    assert.deepEqual(c.backup('A'),c.disk('A'));
    assert.deepEqual(c.server.writes.map(row=>row.id).sort(),['A','B']);
    assert.equal(c.win.readSyncQueueCounts().full,0);
  } finally {
    gates.A.resume();
    gates.B.resume();
  }
});

test('getTrip rechecks local state after a delayed cloud read', {timeout:3500}, async t => {
  const id='read-race',doc=trip(id,'A',{city:'cloud during query'});
  const c=await runtime(t,ledger([doc]));
  const before=await c.cloud.getTrip(id,'A');
  const gate=pause();
  c.state.intercept=async (name,result)=>{
    if(name==='wp_a_trip_rows'){
      c.state.intercept=null;
      await gate.wait();
    }
    return result;
  };
  const loading=c.cloud.getTrip(id,'A');
  loading.catch(()=>{});
  try {
    await gate.started;
    const queued=await c.cloud.queueTripSave({...before,city:'local after query'},90000);
    assert.equal(queued.syncStatus,'pending');
    assert.equal(c.disk(id).city,'local after query');
    gate.resume();
    const result=await loading;
    assert.equal(result.city,'local after query');
    assert.equal(c.server.get(id).doc.city,'local after query');
    assert.equal(c.server.writes.length,1);
    assert.equal(c.server.writes[0].mutation,queued.syncMutationId);
    assert.deepEqual(c.backup(id),c.disk(id));
  } finally {
    gate.resume();
  }
});

test('deleting a trip cancels its pending save so it cannot be recreated', async () => {
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', '[]']]);
  let upserts = 0;
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() {
      const query = {
        upsert: async () => { upserts += 1; return { error: null }; },
        delete() { return query; }, eq() { return query; }, select() { return query; }, maybeSingle: async () => ({ error: null, data: { id: 'delete-trip' } })
      };
      return query;
    }
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const trip = { id: 'delete-trip', ownerId: 'user-1', country: 'Test', city: 'Delete', start: '2026-01-01', end: '2026-01-02', days: 1 };
  context.window.TravelMateCloud.queueTripSave(trip, 20);
  await context.window.TravelMateCloud.deleteTrip(trip);
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(upserts, 0);
  assert.equal(context.window.TravelMateCloud.getLocalTrips().some((item) => item.id === trip.id), false);
});

test('an ownerless first save and its post-session successor share one serialization chain', async () => {
  const storage = new Map([['travelmate-trips', '[]']]);
  const writes = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() { return { upsert(row) { const gate = deferred(); writes.push({ row, gate }); return gate.promise; } }; }
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const first = context.window.TravelMateCloud.saveTrip({ id: 'ownerless', country: 'Test', city: 'First', start: '2026-01-01', end: '2026-01-02', days: 1 });
  await new Promise(setImmediate);
  const second = context.window.TravelMateCloud.saveTrip({ id: 'ownerless', ownerId: 'user-1', country: 'Test', city: 'Second', start: '2026-01-01', end: '2026-01-02', days: 1 });
  await new Promise(setImmediate);
  assert.equal(writes.length, 1);
  writes[0].gate.resolve({ error: null });
  await new Promise(setImmediate);
  assert.equal(writes.length, 2);
  writes[1].gate.resolve({ error: null });
  await Promise.all([first, second]);
  const stored = JSON.parse(storage.get('travelmate-trips'))[0];
  assert.equal(stored.ownerId, 'user-1');
  assert.equal(stored.city, 'Second');
  assert.equal(stored.syncStatus, 'synced');
});

test('a single ownerless save adopts the authenticated owner and reaches synced state', async t => {
  const c = await runtime(t,ledger([]));
  const {ownerId, ...doc} = trip('single-ownerless','A',{city:'Owner assigned',budget:0});
  assert.equal(Object.hasOwn(doc,'ownerId'),false);
  await c.cloud.saveTrip(doc);
  const stored = c.disk(doc.id);
  assert.equal(stored.ownerId,'A');
  assert.equal(stored.syncStatus,'synced');
  assert.deepEqual(stored,c.backup(doc.id));
  assert.equal(c.server.get(doc.id).doc.ownerId,'A');
  assert.equal(c.server.writes.length,1);
});

test('full sync is isolated by active account and cannot merge user A data into user B storage', async t => {
  const a = trip('A-trip','A',{city:'A'});
  const c = await runtime(t,ledger([a]));
  await c.cloud.syncLocalTrips();
  const gate = pause();
  c.state.intercept = async (name,result) => {
    if (name === 'wp_a_trip_rows') {
      c.state.intercept = null;
      await gate.wait();
    }
    return result;
  };
  const syncA = c.cloud.syncLocalTrips();
  const rejectA = assert.rejects(syncA, {message:'AUTH_CONTEXT_CHANGED'});
  await gate.started;
  try {
    await c.switchTo('B');
    const syncB = c.cloud.syncLocalTrips();
    assert.notEqual(syncA,syncB);
    assert.equal((await syncB).length,0);
  } finally { gate.resume(); }
  await rejectA;
  assert.deepEqual(JSON.parse(c.storage.get('travelmate-trips')),[]);
  assert.equal(c.storage.get('travelmate-active-user'),'B');
  assert.equal(c.backup(a.id,'A').city,'A');
  assert.equal(c.backup(a.id,'A','B'),undefined);
});

test('getTrip discards a delayed user A response after switching to user B', async t => {
  const a = trip('account-read','A',{city:'A local'});
  const b = trip('B-trip','B',{city:'B local'});
  const c = await runtime(t, ledger([a,b]));
  await c.cloud.getTrip(a.id,'A');
  c.server.set({...a,city:'A cloud'},5);
  const gate = pause();
  c.state.intercept = async (name, result) => {
    if (name === 'wp_a_owner_projection') {
      c.state.intercept = null;
      await gate.wait();
    }
    return result;
  };
  const response = c.cloud.getTrip(a.id,'A');
  const rejected = assert.rejects(response, {message:'AUTH_CONTEXT_CHANGED'});
  await gate.started;
  try {
    await c.switchTo('B');
    await c.cloud.getTrip(b.id,'B');
  } finally { gate.resume(); }
  await rejected;
  assert.deepEqual(JSON.parse(c.storage.get('travelmate-trips')).map(row => row.id), [b.id]);
  assert.equal(c.disk(b.id,'B').city,'B local');
  assert.equal(c.backup(a.id,'A').city,'A local');
});

test('a user A save acknowledgement cannot mutate user B local storage after an account switch', async t => {
  const a = trip('account-save','A'), b = trip('B-trip','B',{city:'B local'});
  const c = await runtime(t,ledger([a,b]));
  const base = await c.cloud.getTrip(a.id,'A');
  const gate = pause();
  c.state.intercept = async (name,result) => {
    if (name === 'wp_a_save_trip') { c.state.intercept = null; await gate.wait(); }
    return result;
  };
  const saving = c.cloud.saveTrip({...base,city:'A edit'},'A');
  const rejected = assert.rejects(saving,/AUTH_CONTEXT_CHANGED/);
  await gate.started;
  let beforeB;
  try {
    await c.switchTo('B');
    await c.cloud.getTrip(b.id,'B');
    beforeB = c.disk(b.id,'B');
  } finally { gate.resume(); }
  await rejected;
  assert.deepEqual(JSON.parse(c.storage.get('travelmate-trips')).map(row=>row.id),[b.id]);
  assert.deepEqual(c.disk(b.id,'B'),beforeB);
  assert.equal(c.backup(a.id,'A','B'),undefined);
  assert.equal(c.events.filter(e=>e.type==='travelmate:trip-synced').length,0);
  assert.equal(c.server.get(a.id,'A').doc.city,'A edit');
});

test('a delayed getTrip response cannot resurrect a trip deleted while the read was pending', async t => {
  const doc = trip('deleted-read','A');
  const c = await runtime(t, ledger([doc]));
  const current = await c.cloud.getTrip(doc.id,'A');
  const gate = pause();
  c.state.intercept = async (name, result) => {
    if (name === 'wp_a_owner_projection') {
      c.state.intercept = null;
      await gate.wait();
    }
    return result;
  };
  const response = c.cloud.getTrip(doc.id,'A');
  await gate.started;
  try { assert.equal((await c.cloud.deleteTrip(current,'A')).deleted,true); }
  finally { gate.resume(); }
  assert.equal(await response,null);
  assert.equal(c.disk(doc.id),undefined);
  assert.equal(c.backup(doc.id),undefined);
  assert.equal(c.server.get(doc.id).deleted,true);
});

test('a delayed full-sync response cannot resurrect a trip deleted while sync was pending', async t => {
  const doc = trip('deleted-sync','A');
  const shared = trip(doc.id,'B',{city:'Shared twin'});
  const other = trip('z-unrelated','A');
  const server = ledger([doc,shared,other]);
  server.share(shared.id,'B','A','viewer');
  const c = await runtime(t,server);
  const base = await c.cloud.getTrip(doc.id,'A');
  const gate = pause();
  c.state.intercept = async (name,result) => {
    if (name === 'wp_a_trip_rows') {
      c.state.intercept = null;
      await gate.wait();
    }
    return result;
  };
  const syncing = c.cloud.syncLocalTrips();
  try {
    await gate.started;
    assert.equal((await c.cloud.deleteTrip(base,'A')).deleted,true);
  } finally { gate.resume(); }
  const visible = await syncing;
  assert.deepEqual(Array.from(visible,row => [row.ownerId,row.id]).sort(), [['A',other.id],['B',shared.id]]);
  assert.equal(c.disk(doc.id),undefined);
  assert.equal(c.disk(shared.id,'B').city,'Shared twin');
  assert.equal(c.disk(other.id).id,other.id);
  assert.equal(c.backup(doc.id),undefined);
  assert.equal(c.server.get(doc.id).deleted,true);
});
test('full sync propagates a private projection denial for a trip without a confirmed deletion', async t => {
  const doc = trip('projection-denied','A');
  const c = await runtime(t,ledger([doc]));
  await c.cloud.getTrip(doc.id,'A');
  const before = c.disk(doc.id);
  const rpc = c.sdk.rpc;
  let denied = 0;
  c.sdk.rpc = (name, args) => {
    if (name !== 'wp_a_owner_projection' || args.p_trip_id !== doc.id) return rpc(name,args);
    denied++;
    return Promise.resolve({error:Object.assign(Error('DENIED'),{code:'DENIED'})});
  };
  await assert.rejects(c.cloud.syncLocalTrips(),e => e.code === 'DENIED');
  assert.equal(denied,1);
  assert.deepEqual(c.disk(doc.id),before);
  assert.deepEqual(c.backup(doc.id),before);
  assert.equal(c.server.writes.length,0);
});



test('full sync can finish when a confirmed deletion retires an in-flight private projection', async t => {
  const doc = trip('deleted-during-projection','A');
  const other = trip('unrelated','A');
  const c = await runtime(t,ledger([doc,other]));
  const base = await c.cloud.getTrip(doc.id,'A');
  const gate = pause(), rpc = c.sdk.rpc;
  let queued = false;
  c.sdk.rpc = async (name,args) => {
    if (!queued && name === 'wp_a_owner_projection' && args.p_trip_id === doc.id) {
      queued = true;
      await gate.wait();
    }
    return rpc(name,args);
  };
  const syncing = c.cloud.syncLocalTrips();
  await gate.started;
  try { assert.equal((await c.cloud.deleteTrip(base,'A')).deleted,true); }
  finally { gate.resume(); }
  const visible = await syncing;
  assert.deepEqual(Array.from(visible,row=>row.id),[other.id]);
  assert.equal(c.disk(doc.id),undefined);
  assert.equal(c.backup(doc.id),undefined);
});

test('full sync retains both recovery copies when a deletion acknowledgement is still pending', async t => {
  const doc = trip('pending-delete-projection','A');
  const c = await runtime(t,ledger([doc]));
  const base = await c.cloud.getTrip(doc.id,'A');
  const page = pause(), acknowledgement = pause();
  c.state.intercept = async (name,result) => {
    if (name === 'wp_a_trip_rows') await page.wait();
    if (name === 'delete_travel_trip') await acknowledgement.wait();
    return result;
  };
  const syncing = c.cloud.syncLocalTrips();
  const rejection = assert.rejects(syncing,e => e.code === 'DENIED');
  await page.started;
  const deleting = c.cloud.deleteTrip(base,'A');
  try {
    await acknowledgement.started;
    page.resume();
    await rejection;
    assert.equal(c.disk(doc.id).deletePending,true);
    assert.deepEqual(c.disk(doc.id),c.backup(doc.id));
  } finally {
    page.resume();
    acknowledgement.resume();
    assert.equal((await deleting).deleted,true);
  }
  assert.equal(c.disk(doc.id),undefined);
  assert.equal(c.backup(doc.id),undefined);
});

test('full sync fails closed when the server rejects a cursor retired during paging', async t => {
  const doc = trip('cursor-deleted','A');
  const earlier = trip('a-first','A');
  const later = trip('z-last','A');
  const c = await runtime(t,ledger([earlier,doc,later]));
  await c.cloud.syncLocalTrips();
  const current = c.disk(doc.id);
  const page = pause();
  c.state.intercept = async (name,result) => {
    if (name === 'wp_a_trip_rows') {
      c.state.intercept = null;
      await page.wait();
    }
    return result;
  };
  const syncing = c.cloud.syncLocalTrips();
  const rejected = assert.rejects(syncing,e => e.code === 'BAD_CURSOR');
  await page.started;
  try { assert.equal((await c.cloud.deleteTrip(current,'A')).deleted,true); }
  finally { page.resume(); }
  await rejected;
  assert.equal(c.disk(doc.id),undefined);
  assert.equal(c.backup(doc.id),undefined);
  assert.equal(c.disk(earlier.id).id,earlier.id);
  assert.equal(c.disk(later.id).id,later.id);
  assert.deepEqual(c.server.writes.map(x=>x.name),['delete_travel_trip']);
});
test('Realtime callbacks from user A are ignored after switching to user B', async t => {
  const shared = trip('shared-trip','owner',{city:'A remote'});
  const other = trip('B-trip','B',{city:'B local'});
  const server = ledger([shared,other]);
  server.share(shared.id,'owner','A','viewer');
  const c = await runtime(t,server);
  await c.cloud.syncLocalTrips();
  assert.equal(c.disk(shared.id,'owner').city,'A remote');
  let delivered = 0;
  const feed = await itineraryFeed(c,shared,() => delivered++);
  try {
    await c.switchTo('B');
    await c.cloud.syncLocalTrips();
    const reads = server.calls.length;
    await feed.signal();
    assert.equal(delivered,0);
    assert.equal(server.calls.length,reads);
    assert.equal(feed.removed(),1);
    assert.deepEqual(JSON.parse(c.storage.get('travelmate-trips')).map(row => row.id),[other.id]);
  } finally { feed.close(); }
});

test('a delayed Realtime update cannot resurrect a deleted trip', async t => {
  const doc = trip('deleted-realtime','A');
  const c = await runtime(t,ledger([doc]));
  const base = await c.cloud.getTrip(doc.id,'A');
  let delivered = 0;
  const feed = await itineraryFeed(c,doc,() => delivered++);
  const gate = pause();
  c.state.intercept = async (name,result) => {
    if (name === 'wp_a_trip_rows') {
      c.state.intercept = null;
      await gate.wait();
    }
    return result;
  };
  const delayedSignal = feed.signal();
  try {
    try {
      await gate.started;
      assert.equal((await c.cloud.deleteTrip(base,'A')).deleted,true);
    } finally { gate.resume(); }
    await delayedSignal;
  } finally { feed.close(); }
  assert.equal(delivered,0);
  assert.equal(c.disk(doc.id),undefined);
  assert.equal(c.backup(doc.id),undefined);
  assert.equal(c.server.get(doc.id).deleted,true);
});

test('signed-out reconnect does not claim that a pending trip was synchronized', async () => {
  const pending = { id: 'local-only', country: 'Test', city: 'Local', start: '2026-01-01', end: '2026-01-02', days: 1, updatedAt: '2026-01-02T00:00:00.000Z', syncStatus: 'pending' };
  const storage = new Map([['travelmate-trips', JSON.stringify([pending])]]);
  const events = [];
  let onlineHandler;
  const client = { auth: { getSession: async () => ({ data: { session: null } }) } };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { __travelMateSupabaseClient: client, dispatchEvent(event) { events.push(event); }, addEventListener(type, handler) { if (type === 'online') onlineHandler = handler; } }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  onlineHandler();
  for (let index = 0; index < 3; index += 1) await new Promise(setImmediate);
  assert.equal(events.some((event) => event.type === 'travelmate:sync-restored'), false);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].syncStatus, 'pending');
});


test('sign out preserves unsynced trips in the signed-in user snapshot before clearing the active view', async t => {
  const doc = trip('pending-signout','A');
  const c = await runtime(t,ledger([doc]));
  const row = await c.cloud.getTrip(doc.id,'A');
  const edit = structuredClone(row);
  edit.activities[0].note = 'Unsynced edit';
  c.nav.onLine = false;
  await c.store.saveTripFields(edit,row,['activities'],{
    userId:'A',generation:c.cloud.currentIdentityGeneration(),delay:90000
  });
  const before = c.disk(doc.id);
  let scope = '';
  c.sdk.auth.signOut = async options => { scope = options.scope; c.state.session = null; return {error:null}; };
  await c.cloud.signOut('local');
  assert.equal(scope,'local');
  assert.equal(c.storage.has('travelmate-active-user'),false);
  assert.deepEqual(JSON.parse(c.storage.get('travelmate-trips')),[]);
  const snapshot = JSON.parse(c.storage.get('travelmate-trips-user:A'));
  assert.deepEqual(snapshot,[before]);
  assert.equal(snapshot[0].syncStatus,'pending');
  assert.equal(snapshot[0].activities[0].note,'Unsynced edit');
  assert.equal(c.server.writes.length,0);
});

test('clear device data removes TravelMate local state and TravelMate caches but preserves unrelated cache entries', async () => {
  const storage = new Map([
    ['travelmate-active-user', 'user-1'],
    ['travelmate-trips', '[]'],
    ['travelmate-theme', 'dark'],
    ['unrelated-key', 'keep']
  ]);
  const removedSessionKeys = [];
  const deletedCaches = [];
  const localStorageMock = {
    get length() { return storage.size; },
    key(index) { return Array.from(storage.keys())[index] || null; },
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, value); },
    removeItem(key) { storage.delete(key); }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    localStorage: localStorageMock,
    sessionStorage: { removeItem(key) { removedSessionKeys.push(key); } },
    caches: {
      keys: async () => ['travelmate-smart-v145', 'travelmate-smart-v266-20260929-47', 'travelmate-smart-v266-20260929-46', 'other-app-cache'],
      delete: async (name) => { deletedCaches.push(name); return true; }
    },
    window: { dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const removed = await context.window.TravelMateCloud.clearDeviceData();
  assert.equal(removed, 3);
  assert.equal(storage.get('unrelated-key'), 'keep');
  assert.equal(Array.from(storage.keys()).some((key) => key.startsWith('travelmate-')), false);
  assert.deepEqual(removedSessionKeys, ['travelmate-pending-invite']);
  assert.deepEqual(deletedCaches.sort(), ['travelmate-smart-v145', 'travelmate-smart-v266-20260929-46', 'travelmate-smart-v266-20260929-47']);
});


test('full sync removes a shared trip after membership access is revoked', async t => {
  const doc = trip('revoked-shared','B',{city:'Cached'});
  const server = ledger([doc]);
  server.share(doc.id,'B','A','viewer');
  const c = await runtime(t,server);
  await c.cloud.syncLocalTrips();
  assert.equal(c.disk(doc.id,'B').city,'Cached');
  server.share(doc.id,'B','A',null);
  const synced = await c.cloud.syncLocalTrips();
  assert.equal(synced.length,0);
  assert.equal(c.disk(doc.id,'B'),undefined);
  assert.equal(c.backup(doc.id,'B','A'),undefined);
  assert.equal(server.writes.length,0);
});

test('viewer downgrade discards a newer unauthorized local edit and restores the cloud trip', async () => {
  const local = { id: 'viewer-trip', ownerId: 'owner-2', country: 'Test', city: 'Unauthorized local edit', start: '2026-01-01', end: '2026-01-02', days: 1, updatedAt: '2026-09-21T14:00:00.000Z', cloudUpdatedAt: '2026-09-21T12:00:00.000Z', cloudRevision: 4, syncStatus: 'failed' };
  const cloudRow = { user_id: 'owner-2', id: 'viewer-trip', country: 'Test', city: 'Authoritative cloud', start_date: '2026-01-01', end_date: '2026-01-02', budget: 0, trip_type: 'solo', days: 1, payload: { city: 'Authoritative cloud', updatedAt: '2026-09-21T13:00:00.000Z' }, updated_at: '2026-09-21T13:00:00.000Z', revision: 5 };
  const storage = new Map([
    ['travelmate-active-user', 'user-1'],
    ['travelmate-trips', JSON.stringify([local])]
  ]);
  let saveCalls = 0;
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from(table) {
      assert.equal(table, 'travel_trips');
      const query = { select() { return query; }, order: async () => ({ error: null, data: [cloudRow] }) };
      return query;
    },
    rpc: async (name) => {
      if (name === 'list_travel_trip_tombstones') return { error: null, data: [] };
      if (name === 'can_edit_trip') return { error: null, data: false };
      if (name === 'save_travel_trip') { saveCalls += 1; return { error: null, data: [] }; }
      throw new Error('Unexpected RPC: ' + name);
    }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    localStorage: {
      getItem: (key) => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key)
    },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const synced = await context.window.TravelMateCloud.syncLocalTrips();
  assert.equal(saveCalls, 0);
  assert.equal(synced.length, 1);
  assert.equal(synced[0].city, 'Authoritative cloud');
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'Authoritative cloud');
});

test('pending MFA blocks full sync before a missing cloud row can be mistaken for revoked access', async () => {
  const shared = { id: 'mfa-shared', ownerId: 'owner-2', country: 'Test', city: 'Keep me', start: '2026-01-01', end: '2026-01-02', days: 1, syncStatus: 'synced' };
  const storage = new Map([
    ['travelmate-active-user', 'user-1'],
    ['travelmate-trips', JSON.stringify([shared])]
  ]);
  let tableReads = 0;
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ error: null, data: { currentLevel: 'aal1', nextLevel: 'aal2' } })
      }
    },
    from() { tableReads += 1; throw new Error('personal data should not be read before MFA'); }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    localStorage: {
      getItem: (key) => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key)
    },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  await assert.rejects(context.window.TravelMateCloud.syncLocalTrips(), (error) => error && error.code === 'MFA_REQUIRED');
  assert.equal(tableReads, 0);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'Keep me');
});

test('getTrip purges a cached shared trip once the server no longer exposes it', async t => {
  const doc = trip('revoked-read','B',{city:'Cached'});
  const server = ledger([doc]);
  server.share(doc.id,'B','A','viewer');
  const c = await runtime(t,server);
  await c.cloud.syncLocalTrips();
  assert.equal(c.disk(doc.id,'B').city,'Cached');
  server.share(doc.id,'B','A',null);
  assert.equal(await c.cloud.getTrip(doc.id,'B'),null);
  assert.equal(c.disk(doc.id,'B'),undefined);
  assert.equal(c.backup(doc.id,'B','A'),undefined);
  assert.equal(c.server.writes.length,0);
});

test('full sync preserves a slow-clock offline edit when the server revision advanced',async t=>{
  const id='slow-clock-conflict', doc=trip(id,'A',{city:'Shared starting point'});
  const server=ledger([]);
  server.set(doc,5);
  const c=await runtime(t,server);
  const prior=await c.cloud.getTrip(id,'A');
  c.nav.onLine=false;
  await assert.rejects(c.cloud.saveTrip({...prior,city:'Local offline edit'},'A'),{code:'OFFLINE'});
  const pending=c.disk(id);
  assert.equal(pending.syncStatus,'failed');
  assert.equal(pending.cloudRevision,5);
  const remoteTime=new Date(Date.parse(pending.updatedAt)+1000).toISOString();
  const remote=server.set({...doc,city:'Cloud edit',updatedAt:remoteTime},6);
  remote.ts=remoteTime;
  assert.ok(Date.parse(pending.updatedAt)<Date.parse(remoteTime));

  c.nav.onLine=true;
  const start=server.calls.length;
  const synced=await c.cloud.syncLocalTrips();
  const retries=server.calls.slice(start).filter(call=>call.name==='wp_a_save_trip');
  assert.equal(retries.length,1);
  assert.equal(retries[0].args.p_expected_revision,5);
  assert.equal(retries[0].args.p_mutation_id,pending.syncMutationId);
  assert.equal(retries[0].args.p_trip.city,'Local offline edit');
  const stored=c.disk(id);
  assert.equal(stored.city,'Local offline edit');
  assert.equal(stored.syncStatus,'conflict');
  assert.equal(stored.cloudRevision,5);
  assert.equal(stored.syncConflict.serverRevision,6);
  assert.equal(stored.syncConflict.serverUpdatedAt,remoteTime);
  assert.equal(synced.find(row=>row.id===id).city,'Local offline edit');
  assert.deepEqual(c.backup(id),stored);
  assert.equal(server.writes.length,0);
  assert.equal(server.get(id).doc.city,'Cloud edit');
});
