const {runtime, ledger, trip} = require('./tm22/runtime.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const migrationPath = path.join(root, 'supabase/migrations/20260914041455_trip_revision_and_tombstones.sql');

function revisionServer(initial) {
  let row = initial ? structuredClone(initial) : null;
  return {
    read: () => row && structuredClone(row),
    save({ expectedRevision, expectedUpdatedAt, mutationId, payload }) {
      if (!row) {
        if ((expectedRevision || 0) !== 0 || expectedUpdatedAt) return { status: 'conflict' };
        row = { revision: 1, updatedAt: 'server-1', deletedAt: null, lastMutationId: mutationId, payload: structuredClone(payload) };
        return { status: 'saved', revision: 1, updatedAt: row.updatedAt };
      }
      if (row.lastMutationId === mutationId) return { status: row.deletedAt ? 'deleted' : 'saved', revision: row.revision, updatedAt: row.updatedAt };
      if (row.deletedAt) return { status: 'deleted', revision: row.revision };
      const matches = expectedRevision != null ? expectedRevision === row.revision : expectedUpdatedAt === row.updatedAt;
      if (!matches) return { status: 'conflict', revision: row.revision, updatedAt: row.updatedAt };
      row.revision += 1;
      row.updatedAt = `server-${row.revision}`;
      row.lastMutationId = mutationId;
      row.payload = structuredClone(payload);
      return { status: 'saved', revision: row.revision, updatedAt: row.updatedAt };
    },
    delete({ expectedRevision, mutationId }) {
      if (!row) return { status: 'not_found' };
      if (row.lastMutationId === mutationId && row.deletedAt) return { status: 'deleted', revision: row.revision };
      if (row.deletedAt) return { status: 'deleted', revision: row.revision };
      if (expectedRevision !== row.revision) return { status: 'conflict', revision: row.revision };
      row.revision += 1;
      row.updatedAt = `server-${row.revision}`;
      row.deletedAt = row.updatedAt;
      row.lastMutationId = mutationId;
      return { status: 'deleted', revision: row.revision };
    }
  };
}

test('same-field concurrent edits reject the stale second writer', () => {
  const server = revisionServer({ revision: 10, updatedAt: 'server-10', deletedAt: null, payload: { city: 'Base' } });
  assert.equal(server.save({ expectedRevision: 10, mutationId: 'A', payload: { city: 'A' } }).status, 'saved');
  const stale = server.save({ expectedRevision: 10, mutationId: 'B', payload: { city: 'B' } });
  assert.equal(stale.status, 'conflict');
  assert.equal(server.read().payload.city, 'A');
  assert.equal(server.read().revision, 11);
});

test('unrelated-field concurrent edits surface a conflict instead of silently dropping a field', () => {
  const server = revisionServer({ revision: 10, updatedAt: 'server-10', deletedAt: null, payload: { city: 'Base', budget: 100 } });
  server.save({ expectedRevision: 10, mutationId: 'A', payload: { city: 'Changed', budget: 100 } });
  const stale = server.save({ expectedRevision: 10, mutationId: 'B', payload: { city: 'Base', budget: 200 } });
  assert.equal(stale.status, 'conflict');
  assert.deepEqual(server.read().payload, { city: 'Changed', budget: 100 });
});

test('an offline stale device cannot overwrite the newer server revision', () => {
  const server = revisionServer({ revision: 4, updatedAt: 'server-4', deletedAt: null, payload: { note: 'base' } });
  server.save({ expectedRevision: 4, mutationId: 'online-device', payload: { note: 'new online' } });
  const offline = server.save({ expectedRevision: 4, mutationId: 'offline-device', payload: { note: 'old offline' } });
  assert.equal(offline.status, 'conflict');
  assert.equal(server.read().payload.note, 'new online');
});

test('retrying an ambiguously acknowledged mutation is idempotent', () => {
  const server = revisionServer({ revision: 10, updatedAt: 'server-10', deletedAt: null, payload: { city: 'Base' } });
  const first = server.save({ expectedRevision: 10, mutationId: 'same-mutation', payload: { city: 'Accepted' } });
  const retry = server.save({ expectedRevision: 10, mutationId: 'same-mutation', payload: { city: 'Accepted' } });
  assert.equal(first.status, 'saved');
  assert.equal(retry.status, 'saved');
  assert.equal(retry.revision, 11);
  assert.equal(server.read().revision, 11);
});

test('retrying an old mutation after an intervening write reports conflict without reverting state', () => {
  const server = revisionServer({ revision: 10, updatedAt: 'server-10', deletedAt: null, payload: { city: 'Base' } });
  assert.equal(server.save({ expectedRevision: 10, mutationId: 'mutation-A', payload: { city: 'A' } }).status, 'saved');
  assert.equal(server.save({ expectedRevision: 11, mutationId: 'mutation-B', payload: { city: 'B' } }).status, 'saved');
  const retry = server.save({ expectedRevision: 10, mutationId: 'mutation-A', payload: { city: 'A' } });
  assert.equal(retry.status, 'conflict');
  assert.equal(server.read().revision, 12);
  assert.equal(server.read().payload.city, 'B');
});

test('a persistent deletion revision rejects a stale device save', () => {
  const server = revisionServer({ revision: 8, updatedAt: 'server-8', deletedAt: null, payload: { city: 'Delete me' } });
  assert.equal(server.delete({ expectedRevision: 8, mutationId: 'delete-1' }).status, 'deleted');
  const stale = server.save({ expectedRevision: 8, mutationId: 'stale-save', payload: { city: 'Resurrected' } });
  assert.equal(stale.status, 'deleted');
  assert.equal(server.read().deletedAt, 'server-9');
});

test('legacy records without revision metadata can use an exact server timestamp once', () => {
  const server = revisionServer({ revision: 1, updatedAt: 'legacy-server-time', deletedAt: null, payload: { city: 'Legacy' } });
  const saved = server.save({ expectedRevision: null, expectedUpdatedAt: 'legacy-server-time', mutationId: 'migration-save', payload: { city: 'Migrated' } });
  assert.equal(saved.status, 'saved');
  assert.equal(saved.revision, 2);
  assert.equal(server.read().payload.city, 'Migrated');
});

test('migration defines atomic revision, idempotency, tombstone, MFA and safe direct-write boundaries', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /revision bigint not null default 1/);
  assert.match(sql, /deleted_at timestamptz/);
  assert.match(sql, /last_mutation_id uuid/);
  assert.match(sql, /for update;/i);
  assert.match(sql, /p_expected_revision <> current_trip\.revision/);
  assert.match(sql, /current_trip\.last_mutation_id = p_mutation_id/);
  assert.match(sql, /public\.mfa_satisfied_if_enrolled\(\)/);
  assert.match(sql, /public\.can_edit_trip\(p_owner_id, p_trip_id\)/);
  assert.match(sql, /actor_id <> p_owner_id/);
  assert.match(sql, /deleted_at is null and public\.is_trip_member/);
  assert.match(sql, /revoke all on table public\.travel_trips from authenticated/);
  assert.match(sql, /function public\.list_travel_trip_tombstones\(\)/);
  assert.match(sql, /grant execute on function public\.list_travel_trip_tombstones\(\) to authenticated/);
  assert.match(sql, /revoke all on function public\.add_trip_owner_member\(\) from public, anon, authenticated/);
});

test('client timeout releases the queue and retries with the same mutation id', async t => {
  const c = await runtime(t,ledger([]),{writeTimeoutMs:30});
  const doc = trip('timeout-trip','A',{city:'Timeout',budget:0});
  const rpc = c.sdk.rpc;
  const ids = [];
  c.sdk.rpc = (name, params) => {
    if (name !== 'wp_a_save_trip') return rpc(name,params);
    ids.push(params.p_mutation_id);
    if (ids.length === 1) return new Promise(() => {});
    return rpc(name,params);
  };
  await assert.rejects(c.cloud.saveTrip(doc,'A'), e => e.code === 'TRIP_WRITE_TIMEOUT');
  const pending = c.disk(doc.id);
  assert.equal(pending.syncStatus,'unknown');
  assert.deepEqual(pending,c.backup(doc.id));
  assert.ok(ids[0]);
  await c.cloud.saveTrip(pending,'A',true);
  assert.deepEqual(ids,[ids[0],ids[0]]);
  assert.equal(c.disk(doc.id).syncStatus,'synced');
  assert.equal(c.disk(doc.id).cloudRevision,1);
  assert.equal(c.server.writes.length,1);
});

test('client sends the legacy cloud timestamp when a hydrated trip lacks a revision', async () => {
  const legacy = { id: 'legacy-trip', ownerId: 'user-1', country: 'Test', city: 'Legacy', start: '2026-01-01', end: '2026-01-02', days: 1, cloudUpdatedAt: '2026-09-12T10:00:00.000Z' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([legacy])]]);
  let rpcParams;
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    rpc(name, params) { rpcParams = params; return Promise.resolve({ error: null, data: [{ result_status: 'saved', result_revision: 2, result_updated_at: '2026-09-13T12:00:00.000Z' }] }); }
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { crypto: { randomUUID: () => '22222222-2222-4222-8222-222222222222' }, __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  await context.window.TravelMateCloud.saveTrip(legacy);
  assert.equal(rpcParams.p_expected_revision, null);
  assert.equal(rpcParams.p_expected_updated_at, legacy.cloudUpdatedAt);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].cloudRevision, 2);
});

test('client records a server revision conflict without marking the stale payload synced', async t => {
  const doc = trip('conflict-trip','A');
  const server = ledger([]);
  server.set(doc,10);
  const c = await runtime(t,server);
  const base = await c.cloud.getTrip(doc.id,'A');
  const remote = server.set({...doc,city:'Remote'},11);
  await assert.rejects(c.cloud.saveTrip({...base,city:'Stale'},'A'), e => e.code === 'TRIP_CONFLICT');
  const stored = c.disk(doc.id);
  assert.equal(stored.syncStatus,'conflict');
  assert.equal(stored.cloudRevision,10,'the local payload must keep its original base revision');
  assert.equal(stored.syncConflict.serverRevision,11);
  assert.equal(stored.syncConflict.serverUpdatedAt,remote.ts);
  assert.deepEqual(stored,c.backup(doc.id));
  assert.equal(server.get(doc.id).doc.city,'Remote');
});

test('an ambiguous delete survives restart and retries with the same mutation id', async t => {
  const doc = trip('retry-delete','A');
  const server = ledger([]);
  server.set(doc,5);
  const c = await runtime(t,server,{writeTimeoutMs:30});
  const before = await c.cloud.getTrip(doc.id,'A');
  const rpc = c.sdk.rpc;
  let mutation;
  c.sdk.rpc = (name,params) => {
    if (name !== 'delete_travel_trip') return rpc(name,params);
    mutation = params.p_mutation_id;
    return new Promise(() => {});
  };
  await assert.rejects(c.cloud.deleteTrip(before,'A'),e => e.code === 'TRIP_WRITE_TIMEOUT');
  const pending = c.disk(doc.id);
  assert.equal(pending.deletePending,true);
  assert.equal(pending.syncStatus,'unknown');
  assert.ok(mutation);
  assert.equal(pending.deleteMutationId,mutation);
  assert.deepEqual(pending,c.backup(doc.id));
  c.dispose();

  const restored = await runtime(t,server,{storage:c.storage});
  await restored.cloud.syncLocalTrips();
  assert.deepEqual(server.writes.map(row=>row.mutation),[mutation]);
  assert.equal(server.get(doc.id).deleted,true);
  assert.equal(restored.disk(doc.id),undefined);
  assert.equal(restored.backup(doc.id),undefined);
});

test('full sync removes a stale local trip when the server reports a persistent tombstone', async () => {
  const stale = { id: 'server-deleted', ownerId: 'user-1', country: 'Test', city: 'Stale', start: '2026-01-01', end: '2026-01-02', days: 1, cloudRevision: 8, syncStatus: 'failed', syncMutationId: '66666666-6666-4666-8666-666666666666' };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([stale])]]);
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from() { const query = { select() { return query; }, order: async () => ({ error: null, data: [] }) }; return query; },
    rpc: async () => ({ error: null, data: [{ result_status: 'deleted', result_revision: 9, result_updated_at: '2026-09-13T12:00:00.000Z', result_deleted_at: '2026-09-13T12:00:00.000Z' }] })
  };
  const context = { console, setTimeout, clearTimeout, CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; }, localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) }, window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  assert.equal((await context.window.TravelMateCloud.syncLocalTrips()).length, 0);
  assert.equal(JSON.parse(storage.get('travelmate-trips')).length, 0);
});

function clientContext(client, trips) {
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify(trips || [])]]);
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { crypto: { randomUUID: () => '77777777-7777-4777-8777-777777777777' }, __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);
  return { context, storage };
}

test('a missing save RPC fails closed and never falls back to direct table writes', async t => {
  const c = await runtime(t, ledger([]));
  const doc = trip('fallback-trip', 'A', {budget:0});
  let directWrites = 0, attempts = 0;
  const rpc = c.sdk.rpc;
  c.sdk.from = () => { directWrites++; throw Error('direct writes must not run'); };
  c.sdk.rpc = (name, params) => {
    if (name !== 'wp_a_save_trip') return rpc(name, params);
    attempts++;
    return Promise.resolve({error:{code:'PGRST202',message:'Could not find the function public.wp_a_save_trip'}});
  };
  await assert.rejects(c.cloud.saveTrip(doc, 'A'), e => e.code === 'TRIP_SYNC_RPC_UNAVAILABLE');
  assert.equal(attempts, 1);
  assert.equal(directWrites, 0);
  assert.equal(c.disk(doc.id).syncStatus, 'failed');
  assert.deepEqual(c.disk(doc.id), c.backup(doc.id));
  assert.equal(c.server.writes.length, 0);
});

test('a missing delete RPC fails closed and keeps the local trip retryable', async t => {
  const c = await runtime(t, ledger([trip('missing-delete-rpc', 'A')]));
  const doc = await c.cloud.getTrip('missing-delete-rpc', 'A');
  let directWrites = 0, mutation;
  const rpc = c.sdk.rpc;
  c.sdk.from = () => { directWrites++; throw Error('direct deletes must not run'); };
  c.sdk.rpc = (name, params) => {
    if (name !== 'delete_travel_trip') return rpc(name, params);
    mutation = params.p_mutation_id;
    return Promise.resolve({error:{code:'PGRST202',message:'Could not find the function public.delete_travel_trip'}});
  };
  await assert.rejects(c.cloud.deleteTrip(doc, 'A'), e => e.code === 'TRIP_SYNC_RPC_UNAVAILABLE');
  assert.equal(directWrites, 0);
  assert.equal(c.disk(doc.id).id, doc.id);
  assert.equal(c.disk(doc.id).syncStatus, 'failed');
  assert.equal(c.disk(doc.id).deletePending, true);
  assert.ok(mutation);
  assert.equal(c.disk(doc.id).deleteMutationId, mutation);
  assert.deepEqual(c.disk(doc.id), c.backup(doc.id));
  assert.equal(c.server.writes.length, 0);
});

test('RPC permission, network, malformed, server and unrelated PGRST202 errors never use legacy writes', async () => {
  const errors = [
    { code: '42501', message: 'permission denied' },
    { code: 'PGRST202', message: 'Could not find the function public.unrelated_function() in the schema cache' },
    { code: 'PGRST204', message: 'malformed arguments' },
    { code: '08006', message: 'network failure' },
    { code: 'XX000', message: 'internal server error' },
    { status: 503, message: 'service unavailable' }
  ];
  for (const rpcError of errors) {
    let directWrites = 0;
    const trip = { id: `blocked-${rpcError.code || rpcError.status}`, ownerId: 'user-1', country: 'Test', city: 'Blocked', start: '2026-01-01', end: '2026-01-02', days: 1 };
    const client = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
      rpc: async () => ({ error: rpcError }),
      from() { directWrites += 1; throw new Error('legacy path must not run'); }
    };
    const { context } = clientContext(client, []);
    await assert.rejects(context.window.TravelMateCloud.saveTrip(trip));
    assert.equal(directWrites, 0);
  }
});

test('full sync discovers a tombstone and removes stale local data without attempting a save', async t => {
  const doc = trip('deleted-without-write', 'A', {city:'Stale'});
  const c = await runtime(t, ledger([doc]));
  await c.cloud.syncLocalTrips();
  assert.equal(c.disk(doc.id).cloudRevision, 4);
  assert.ok(c.backup(doc.id));
  c.server.set(doc, 5, true);
  const start = c.server.calls.length;
  assert.equal((await c.cloud.syncLocalTrips()).length, 0);
  assert.equal(c.disk(doc.id), undefined);
  assert.equal(c.backup(doc.id), undefined);
  const calls = c.server.calls.slice(start).map(x => x.name);
  assert.ok(calls.includes('list_travel_trip_tombstones'));
  assert.ok(!calls.includes('wp_a_save_trip') && !calls.includes('delete_travel_trip'));
});

test('legacy transition sends the exact hydrated PostgreSQL timestamp without JavaScript normalization', async () => {
  const timestamp = '2026-09-13T12:34:56.123456+00:00';
  let sent;
  const trip = { id: 'microseconds', ownerId: 'user-1', country: 'Test', city: 'Legacy', start: '2026-01-01', end: '2026-01-02', days: 1, cloudUpdatedAt: timestamp };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    rpc: async (name, params) => { sent = params.p_expected_updated_at; return { error: null, data: [{ result_status: 'saved', result_revision: 2, result_updated_at: timestamp }] }; }
  };
  const { context } = clientContext(client, [trip]);
  await context.window.TravelMateCloud.saveTrip(trip);
  assert.equal(sent, timestamp);
});

test('historical direct-write client retains its local edit when migration revokes cloud mutation', async () => {
  const historicalSource = execFileSync('git', ['show', '594c17e:assets/cloud-sync.js'], { cwd: root, encoding: 'utf8' });
  const trip = { id: 'old-client', ownerId: 'user-1', country: 'Test', city: 'Local edit', start: '2026-01-01', end: '2026-01-02', days: 1 };
  const storage = new Map([['travelmate-active-user', 'user-1'], ['travelmate-trips', JSON.stringify([trip])]]);
  let writeCalls = 0;
  const query = {
    upsert: async () => { writeCalls += 1; return { error: { code: '42501', message: 'permission denied for table travel_trips' } }; }
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
    from: () => query
  };
  const context = {
    console, setTimeout, clearTimeout,
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { __travelMateSupabaseClient: client, dispatchEvent() {}, addEventListener() {} },
    document: {}
  };
  vm.runInNewContext(historicalSource, context);
  await assert.rejects(context.window.TravelMateCloud.saveTrip(trip), (error) => error && error.code === '42501');
  assert.equal(writeCalls, 1);
  assert.equal(JSON.parse(storage.get('travelmate-trips'))[0].city, 'Local edit');
});

test('a conflict cannot be silently rebased into a later overwrite', async t => {
  const doc = trip('conflict-retry','A');
  const server = ledger([]);
  server.set(doc,10);
  const c = await runtime(t,server);
  const base = await c.cloud.getTrip(doc.id,'A');
  server.set({...doc,city:'Cloud'},11);

  await assert.rejects(c.cloud.saveTrip({...base,city:'Local v1'},'A'), e => e.code === 'TRIP_CONFLICT');
  const conflicted = c.disk(doc.id);
  const before = server.calls.filter(x => x.name === 'wp_a_save_trip');
  assert.equal(before.length,1);
  assert.equal(before[0].args.p_expected_revision,10);
  assert.equal(before[0].args.p_trip.syncConflict,undefined);
  await assert.rejects(c.cloud.saveTrip({...conflicted,city:'Local v2'},'A'), e => e.code === 'REBASE_REQUIRED');
  assert.deepEqual(server.calls.filter(x => x.name === 'wp_a_save_trip'),before);
  assert.equal(server.get(doc.id).doc.city,'Cloud');
  assert.deepEqual(c.disk(doc.id),conflicted);
  assert.equal(c.events.filter(e => e.type === 'travelmate:sync-conflict').length,1);
});

test('explicit cloud conflict resolution replaces the local conflicted payload', async t => {
  const doc = trip('resolve-cloud','A');
  const server = ledger([]);
  server.set(doc,10);
  const c = await runtime(t,server);
  const base = await c.cloud.getTrip(doc.id,'A');
  server.set({...doc,city:'Cloud'},11);
  await assert.rejects(c.cloud.saveTrip({...base,city:'Local'},'A'), e => e.code === 'TRIP_CONFLICT');
  assert.equal(c.disk(doc.id).syncStatus,'conflict');
  const result = await c.cloud.resolveTripConflict(doc.id,'A','cloud');
  const stored = c.disk(doc.id);
  assert.equal(result.strategy,'cloud');
  assert.equal(stored.city,'Cloud');
  assert.equal(stored.cloudRevision,11);
  assert.equal(stored.syncStatus,'synced');
  assert.equal(stored.syncConflict,undefined);
  assert.equal(c.events.filter(event=>event.type==='travelmate:trip-conflict-resolved').length,1);
  assert.deepEqual(stored,c.backup(doc.id));
  assert.equal(server.writes.length,0);
});

test('explicit local conflict resolution rebases only after reading the current cloud revision', async t => {
  const doc = trip('resolve-local','A');
  const server = ledger([]);
  server.set(doc,10);
  const c = await runtime(t,server);
  const base = await c.cloud.getTrip(doc.id,'A');
  server.set({...doc,city:'Cloud'},11);
  await assert.rejects(c.cloud.saveTrip({...base,city:'Keep local'},'A'), e => e.code === 'TRIP_CONFLICT');

  const start = server.calls.length;
  const result = await c.cloud.resolveTripConflict(doc.id,'A','local');
  const calls = server.calls.slice(start);
  const writer = calls.findIndex(x => x.name === 'wp_a_save_trip');
  assert.ok(writer > 0 && calls.slice(0,writer).some(x => x.name === 'wp_a_owner_projection' || x.name === 'wp_a_trip_rows'));
  assert.equal(calls[writer].args.p_expected_revision,11);
  assert.equal(calls[writer].args.p_trip.syncConflict,undefined);
  assert.equal(server.get(doc.id).doc.city,'Keep local');
  const stored = c.disk(doc.id);
  assert.equal(stored.city,'Keep local');
  assert.equal(stored.cloudRevision,12);
  assert.equal(stored.syncStatus,'synced');
  assert.equal(stored.syncConflict,undefined);
  assert.equal(result.strategy,'local');
  assert.deepEqual(stored,c.backup(doc.id));
});

test('viewer write rejection restores the authoritative cloud trip locally', async () => {
  const local = {
    id: 'viewer-restore',
    ownerId: 'owner-1',
    country: 'Test',
    city: 'Local forbidden edit',
    start: '2026-01-01',
    end: '2026-01-02',
    days: 1,
    cloudRevision: 7,
    syncStatus: 'synced'
  };
  const cloudRow = {
    user_id: 'owner-1',
    id: local.id,
    country: 'Test',
    city: 'Cloud authoritative',
    start_date: '2026-01-01',
    end_date: '2026-01-02',
    budget: 0,
    trip_type: 'solo',
    days: 1,
    revision: 7,
    payload: { city: 'Cloud authoritative' },
    updated_at: '2026-09-27T22:00:00.000Z',
    deleted_at: null
  };
  const storage = new Map([
    ['travelmate-active-user', 'viewer-1'],
    ['travelmate-trips', JSON.stringify([local])]
  ]);
  const events = [];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'viewer-1' } } } })
    },
    rpc: async (name) => {
      assert.equal(name, 'save_travel_trip');
      return { error: { code: '42501', message: 'Trip edit forbidden' } };
    },
    from(table) {
      assert.equal(table, 'travel_trips');
      const query = {
        select() { return query; },
        eq() { return query; },
        maybeSingle: async () => ({ error: null, data: cloudRow })
      };
      return query;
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
    window: {
      crypto: { randomUUID: () => '88888888-8888-4888-8888-888888888888' },
      __travelMateSupabaseClient: client,
      dispatchEvent(event) { events.push(event); },
      addEventListener() {}
    },
    document: {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/cloud-sync.js'), 'utf8'), context);

  await assert.rejects(
    context.window.TravelMateCloud.saveTrip(local, 'viewer-1'),
    (error) => error && error.code === '42501'
  );

  const stored = JSON.parse(storage.get('travelmate-trips'))[0];
  assert.equal(stored.city, 'Cloud authoritative');
  assert.equal(stored.cloudRevision, 7);
  assert.equal(stored.syncStatus, 'synced');
  assert.equal(events.filter((event) => event.type === 'travelmate:trip-write-forbidden').length, 1);
});
