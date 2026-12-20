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

test('a delayed Trip Intelligence response is discarded when its own trip context changes', async () => {
  const pending = deferred();
  const active = { key: 'NEW_TRIP:synthetic', context: { tripId: 'draft', city: 'A' }, requestId: 0, busy: false };
  const context = {
    state: active,
    ui: { stale: {}, content: {}, save: {} },
    window: { TravelMateNavo: { request: () => pending.promise, friendlyError: String } },
    fingerprint: (value) => JSON.stringify(value),
    promptFor: (value) => `prompt:${value.city}`,
    recommendationFor: (value, answer) => ({ title: value.city, body: answer }),
    newResponseId: () => 'response-stale',
    renderState() { context.rendered = true; },
    updateBannerState() {},
    escapeHtml: String
  };
  vm.runInNewContext(sourceSlice('assets/trip-intelligence.js', '  async function generate()', '\n  async function continueAnswer'), context);
  const request = context.generate();
  active.context = { tripId: 'draft', city: 'B' };
  pending.resolve({ answer: 'stale response', data: {} });
  await request;
  assert.equal(active.recommendation, null);
  assert.equal(context.rendered, true);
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

test('hydration does not overwrite a newer offline edit that has an older cloud timestamp', async () => {
  const localTrip = { id: 'offline-edit', ownerId: 'user-1', country: 'Test', city: 'new local city', start: '2026-01-01', end: '2026-01-02', days: 1, updatedAt: '2026-01-03T00:00:00.000Z', cloudUpdatedAt: '2026-01-01T00:00:00.000Z', syncStatus: 'failed' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([localTrip])]]);
  const cloudRow = { user_id: 'user-1', id: 'offline-edit', country: 'Test', city: 'old cloud city', start_date: '2026-01-01', end_date: '2026-01-02', budget: 0, trip_type: 'סולו', days: 1, payload: { city: 'old cloud city', updatedAt: '2026-01-02T00:00:00.000Z' }, updated_at: '2026-01-02T00:00:00.000Z' };
  let uploaded;
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() {
      const query = {
        select() { return query; },
        eq() { return query; },
        order() { return query; },
        limit: async () => ({ error: null, data: [cloudRow] }),
        upsert: async (row) => { uploaded = row; return { error: null }; }
      };
      return query;
    }
  };
  const context = {
    console,
    setTimeout,
    clearTimeout,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const hydrated = await context.window.TravelMateCloud.getTrip('offline-edit', 'user-1');
  assert.equal(hydrated.city, 'new local city');
  assert.equal(uploaded.city, 'new local city');
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'new local city');
});

test('Trip Intelligence response IDs remain distinct even when the clock does not advance', () => {
  const context = { responseSequence: 0, Date: { now: () => 1234 }, window: { crypto: null } };
  vm.runInNewContext(sourceSlice('assets/trip-intelligence.js', '  function newResponseId()', '\n  function bindContext'), context);
  const first = context.newResponseId();
  const second = context.newResponseId();
  assert.notEqual(first, second);
});

test('a debounced queue snapshots nested trip data before later live-trip mutations', async () => {
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', '[]']]);
  const writes = [];
  const writeSeen = deferred();
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() { return { upsert: async (row) => { writes.push(row); writeSeen.resolve(); return { error: null }; } }; }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const trip = { id: 'snapshot-trip', ownerId: 'user-1', country: 'Test', city: 'Before', start: '2026-01-01', end: '2026-01-02', days: 1, activities: [{ id: 'one', title: 'Before' }] };
  context.window.TravelMateCloud.queueTripSave(trip, 0);
  trip.city = 'After';
  trip.activities[0].title = 'After';
  trip.activities.push({ id: 'two', title: 'After' });
  await writeSeen.promise;
  assert.equal(writes[0].city, 'Before');
  assert.equal(writes[0].payload.activities.length, 1);
  assert.equal(writes[0].payload.activities[0].title, 'Before');
});

test('different trips save concurrently and a failure does not block the next same-trip save', async () => {
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', '[]']]);
  const writes = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() { return { upsert(row) { const gate = deferred(); writes.push({ row, gate }); return gate.promise; } }; }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {}
  };
  const source = fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8').replace('  window.TravelMateCloud = {', '  window.__phase15SaveChains = saveChains;\n  window.TravelMateCloud = {');
  vm.runInNewContext(source, context);
  const base = { ownerId: 'user-1', country: 'Test', start: '2026-01-01', end: '2026-01-02', days: 1 };
  const firstA = context.window.TravelMateCloud.saveTrip(Object.assign({ id: 'A', city: 'A1' }, base));
  const firstB = context.window.TravelMateCloud.saveTrip(Object.assign({ id: 'B', city: 'B1' }, base));
  const secondA = context.window.TravelMateCloud.saveTrip(Object.assign({ id: 'A', city: 'A2' }, base));
  await new Promise(setImmediate);
  assert.equal(writes.length, 2);
  const a1 = writes.find((write) => write.row.city === 'A1');
  const b1 = writes.find((write) => write.row.city === 'B1');
  a1.gate.resolve({ error: new Error('first A failed') });
  b1.gate.resolve({ error: null });
  await assert.rejects(firstA);
  await firstB;
  await new Promise(setImmediate);
  assert.equal(writes.length, 3);
  assert.equal(writes[2].row.city, 'A2');
  writes[2].gate.resolve({ error: null });
  await secondA;
  await new Promise(setImmediate);
  assert.equal(context.window.__phase15SaveChains.size, 0);
});

test('offline edit survives a fresh runtime and synchronizes once on reconnect', async () => {
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', '[]']]);
  function localStorageMock() {
    return { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
  }
  const offlineClient = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() { return { upsert: async () => ({ error: new Error('offline') }) }; }
  };
  const firstRuntime = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: localStorageMock(), window: { __travelMateSupabaseClient: offlineClient, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), firstRuntime);
  await assert.rejects(firstRuntime.window.TravelMateCloud.saveTrip({ id: 'restart-trip', ownerId: 'user-1', country: 'Test', city: 'Offline edit', start: '2026-01-01', end: '2026-01-02', days: 1 }));
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].syncStatus, 'failed');

  let onlineHandler;
  let uploadCount = 0;
  const uploadGate = deferred();
  const onlineClient = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() {
      const query = {
        select() { return query; },
        order: async () => ({ error: null, data: [] }),
        upsert: (row) => { uploadCount += 1; assert.equal(row.city, 'Offline edit'); return uploadGate.promise; }
      };
      return query;
    }
  };
  const secondRuntime = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: localStorageMock(), window: { __travelMateSupabaseClient: onlineClient, dispatchEvent() {}, addEventListener(type, handler) { if (type === 'online') onlineHandler = handler; } }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), secondRuntime);
  assert.equal(typeof onlineHandler, 'function');
  onlineHandler();
  for (let index = 0; index < 3; index += 1) await new Promise(setImmediate);
  assert.equal(uploadCount, 1);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].syncStatus, 'pending');
  uploadGate.resolve({ error: null });
  for (let index = 0; index < 3; index += 1) await new Promise(setImmediate);
  const stored = JSON.parse(storage.get('travelmate-trips'))[0];
  assert.equal(uploadCount, 1);
  assert.equal(stored.city, 'Offline edit');
  assert.equal(stored.syncStatus, 'synced');
});

test('an older Realtime update cannot overwrite a newer local revision', async () => {
  const localTrip = { id: 'shared-trip', ownerId: 'owner-1', country: 'Test', city: 'new local', start: '2026-01-01', end: '2026-01-02', days: 1, updatedAt: '2026-01-03T00:00:00.000Z', cloudUpdatedAt: '2026-01-01T00:00:00.000Z', syncStatus: 'pending' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([localTrip])]]);
  let tripUpdateHandler;
  const channel = {
    on(event, filter, handler) { if (filter.table === 'travel_trips') tripUpdateHandler = handler; return channel; },
    subscribe: async () => {}
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    channel: () => channel,
    removeChannel() {}
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  let callbackCount = 0;
  await context.window.TravelMateCloud.subscribeToSharedTrip('owner-1', 'shared-trip', { onTripUpdate() { callbackCount += 1; } });
  tripUpdateHandler({ new: { user_id: 'owner-1', id: 'shared-trip', country: 'Test', city: 'old remote', start_date: '2026-01-01', end_date: '2026-01-02', budget: 0, trip_type: 'סולו', days: 1, payload: { city: 'old remote', updatedAt: '2026-01-02T00:00:00.000Z' }, updated_at: '2026-01-02T00:00:00.000Z', updated_by: 'other-user' } });
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'new local');
  assert.equal(callbackCount, 0);
});

test('full sync is coalesced, saves separate trips in parallel, and preserves an edit made during sync', async () => {
  const base = { ownerId: 'user-1', country: 'Test', start: '2026-01-01', end: '2026-01-02', days: 1, updatedAt: '2026-01-01T00:00:00.000Z', syncStatus: 'failed' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([Object.assign({ id: 'A', city: 'A old' }, base), Object.assign({ id: 'B', city: 'B old' }, base)])]]);
  const writes = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() {
      const query = {
        select() { return query; },
        order: async () => ({ error: null, data: [] }),
        upsert(row) { const gate = deferred(); writes.push({ row, gate }); return gate.promise; }
      };
      return query;
    }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {}
  };
  const source = fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8').replace('  window.TravelMateCloud = {', '  window.__phase15FullSyncPromises = fullSyncPromises;\n  window.TravelMateCloud = {');
  vm.runInNewContext(source, context);
  const firstSync = context.window.TravelMateCloud.syncLocalTrips();
  const coalescedSync = context.window.TravelMateCloud.syncLocalTrips();
  assert.equal(firstSync, coalescedSync);
  await new Promise(setImmediate);
  assert.equal(writes.length, 2, 'A and B should write concurrently and only once each');
  const writeA = writes.find((write) => write.row.id === 'A');
  const writeB = writes.find((write) => write.row.id === 'B');
  writeA.gate.resolve({ error: null });
  await new Promise(setImmediate);
  context.window.TravelMateCloud.upsertLocalTrip(Object.assign({}, base, { id: 'A', city: 'A edited during sync', updatedAt: '2099-01-01T00:00:00.000Z', syncStatus: 'pending' }));
  writeB.gate.resolve({ error: null });
  await firstSync;
  const storedA = JSON.parse(storage.get('travelmate-trips')).find((trip) => trip.id === 'A');
  assert.equal(storedA.city, 'A edited during sync');
  assert.equal(writes.length, 2);
  await new Promise(setImmediate);
  assert.equal(context.window.__phase15FullSyncPromises.size, 0);
});

test('getTrip rechecks local state after a delayed cloud read', async () => {
  const oldLocal = { id: 'read-race', ownerId: 'user-1', country: 'Test', city: 'local before query', start: '2026-01-01', end: '2026-01-02', days: 1, updatedAt: '2026-01-01T00:00:00.000Z', cloudUpdatedAt: '2026-01-01T00:00:00.000Z' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([oldLocal])]]);
  const readGate = deferred();
  let uploaded;
  const cloudRow = { user_id: 'user-1', id: 'read-race', country: 'Test', city: 'cloud middle', start_date: '2026-01-01', end_date: '2026-01-02', budget: 0, trip_type: 'סולו', days: 1, payload: { city: 'cloud middle', updatedAt: '2026-01-02T00:00:00.000Z' }, updated_at: '2026-01-02T00:00:00.000Z' };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() {
      const query = { select() { return query; }, eq() { return query; }, order() { return query; }, limit: () => readGate.promise, upsert: async (row) => { uploaded = row; return { error: null }; } };
      return query;
    }
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const loading = context.window.TravelMateCloud.getTrip('read-race', 'user-1');
  await new Promise(setImmediate);
  context.window.TravelMateCloud.upsertLocalTrip(Object.assign({}, oldLocal, { city: 'local after query', updatedAt: '2026-01-03T00:00:00.000Z', syncStatus: 'pending' }));
  readGate.resolve({ error: null, data: [cloudRow] });
  const result = await loading;
  assert.equal(result.city, 'local after query');
  assert.equal(uploaded.city, 'local after query');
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

test('a user A save acknowledgement cannot mutate user B local storage after an account switch', async () => {
  const tripA = { id: 'account-save', ownerId: 'user-A', country: 'Test', city: 'A edit', start: '2026-01-01', end: '2026-01-02', days: 1 };
  const tripB = { id: 'B-trip', ownerId: 'user-B', country: 'Test', city: 'B local', start: '2026-02-01', end: '2026-02-02', days: 1 };
  const storage = new Map([['travelmate-active-user', 'user-A'], ['travelmate-trips', '[]']]);
  let currentUser = 'user-A';
  const writeGate = deferred();
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: currentUser } } } }) },
    from() { return { upsert: () => writeGate.promise }; }
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const saving = context.window.TravelMateCloud.saveTrip(tripA);
  await new Promise(setImmediate);
  storage.set('travelmate-trips-user:user-A', storage.get('travelmate-trips'));
  currentUser = 'user-B';
  storage.set('travelmate-active-user', 'user-B');
  storage.set('travelmate-trips-user:user-B', JSON.stringify([tripB]));
  storage.set('travelmate-trips', JSON.stringify([tripB]));
  writeGate.resolve({ error: null });
  await assert.rejects(saving, (error) => error && error.code === 'AUTH_CONTEXT_CHANGED');
  const current = JSON.parse(storage.get('travelmate-trips'));
  assert.deepEqual(current.map((trip) => trip.id), ['B-trip']);
  assert.equal(current[0].city, 'B local');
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


test('sign out preserves unsynced trips in the signed-in user snapshot before clearing the active view', async () => {
  const trip = { id: 'pending-signout', ownerId: 'user-1', country: 'Test', city: 'Pending', start: '2026-01-01', end: '2026-01-02', days: 1, syncStatus: 'pending' };
  const storage = new Map([
    ['travelmate-active-user', 'user-1'],
    ['travelmate-trips', JSON.stringify([trip])]
  ]);
  const localStorageMock = {
    get length() { return storage.size; },
    key(index) { return Array.from(storage.keys())[index] || null; },
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, value); },
    removeItem(key) { storage.delete(key); }
  };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }),
      signOut: async () => ({ error: null })
    }
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    localStorage: localStorageMock,
    sessionStorage: { removeItem() {} },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  await context.window.TravelMateCloud.signOut('local');
  assert.equal(storage.has('travelmate-active-user'), false);
  assert.deepEqual(JSON.parse(storage.get('travelmate-trips')), []);
  const snapshot = JSON.parse(storage.get('travelmate-trips-user:user-1'));
  assert.equal(snapshot.length, 1);
  assert.equal(snapshot[0].id, trip.id);
  assert.equal(snapshot[0].syncStatus, 'pending');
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

test('full sync preserves a slow-clock offline edit when the server revision advanced', async () => {
  const localTrip = { id: 'slow-clock-conflict', ownerId: 'user-1', country: 'Test', city: 'Local offline edit', start: '2026-01-01', end: '2026-01-02', days: 1, cloudRevision: 5, syncStatus: 'failed', syncMutationId: '88888888-8888-4888-8888-888888888888', updatedAt: '2026-09-13T09:00:00.000Z' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([localTrip])]]);
  const cloudRow = { user_id: 'user-1', id: localTrip.id, country: 'Test', city: 'Cloud edit', start_date: '2026-01-01', end_date: '2026-01-02', budget: 0, trip_type: 'solo', days: 1, revision: 6, payload: { city: 'Cloud edit', updatedAt: '2026-09-13T11:00:00.000Z' }, updated_at: '2026-09-13T11:00:00.000Z' };
  let saveAttempts = 0;
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() { const query = { select() { return query; }, order: async () => ({ error: null, data: [cloudRow] }) }; return query; },
    rpc(name, params) {
      if (name === 'list_travel_trip_tombstones') return Promise.resolve({ error: null, data: [] });
      assert.equal(name, 'save_travel_trip');
      saveAttempts += 1;
      assert.equal(params.p_expected_revision, 5);
      return Promise.resolve({ error: null, data: [{ result_status: 'conflict', result_revision: 6, result_updated_at: cloudRow.updated_at }] });
    }
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { crypto: { randomUUID: () => '99999999-9999-4999-8999-999999999999' }, __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  const synced = await context.window.TravelMateCloud.syncLocalTrips();
  const stored = JSON.parse(storage.get('travelmate-trips'))[0];
  assert.equal(saveAttempts, 1);
  assert.equal(stored.city, 'Local offline edit');
  assert.equal(stored.syncStatus, 'conflict');
  assert.equal(stored.cloudRevision, 5);
  assert.equal(stored.syncConflict.serverRevision, 6);
  assert.equal(stored.syncConflict.serverUpdatedAt, cloudRow.updated_at);
  assert.equal(synced[0].city, 'Local offline edit');
});
