(function (root) {
  'use strict';

  const databaseName = 'travelmate-trip-state-v1';
  const lockName = 'travelmate:trip-state-v1';
  const tables = ['trips', 'intents', 'preparations'];
  const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
  const reserved = new Set([
    '__proto__', 'prototype', 'constructor', 'id', 'ownerId', 'cloudRevision',
    'cloudUpdatedAt', 'syncStatus', 'syncMutationId', 'syncConflict',
  ]);

  class TripStorageError extends Error {
    constructor(code, {cause, outcome = 'NOT_WRITTEN'} = {}) {
      super(code, {cause});
      this.name = 'TripStorageError';
      this.code = code;
      this.outcome = outcome;
    }
  }

  function requireCondition(condition, code) {
    if (!condition) throw new TripStorageError(code);
  }

  function identifier(value) {
    return typeof value === 'string' && value.length > 0 && value.trim() === value;
  }

  function version(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }

  function readScope(scope) {
    const {actorId, ownerId, tripId, generation} = scope || {};
    requireCondition([actorId, ownerId, tripId].every(identifier) && version(generation), 'INVALID_SCOPE');
    return {actorId, ownerId, tripId, generation, key: [actorId, ownerId, tripId]};
  }

  function uuid() {
    try {
      const value = root.crypto.randomUUID();
      requireCondition(typeof value === 'string' && uuidPattern.test(value), 'IDENTITY_ALLOCATION_FAILED');
      return value.toLowerCase();
    } catch (cause) {
      throw new TripStorageError('IDENTITY_ALLOCATION_FAILED', {cause});
    }
  }

  function record(value) {
    return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
  }

  function copyFields(fields) {
    requireCondition(record(fields) && Object.keys(fields).length > 0, 'INVALID_PATCH');
    requireCondition(Object.keys(fields).every(key => identifier(key) && !reserved.has(key)), 'INVALID_PATCH');
    try {
      const copied = JSON.parse(JSON.stringify(fields, (_, value) => {
        const scalar = value === null || typeof value === 'boolean' || typeof value === 'string' ||
          (typeof value === 'number' && Number.isFinite(value));
        requireCondition(scalar || Array.isArray(value) || record(value), 'INVALID_PATCH');
        return value;
      }));
      requireCondition(record(copied) && Object.keys(copied).every(key => !reserved.has(key)), 'INVALID_PATCH');
      return copied;
    } catch (cause) {
      throw new TripStorageError('INVALID_PATCH', {cause});
    }
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      let blocked = false;
      const request = root.indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore('trips');
        for (const table of ['intents', 'preparations']) {
          database.createObjectStore(table).createIndex('trip', 'tripKey');
        }
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new TripStorageError('STORAGE_UNAVAILABLE'));
      };
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
    });
  }

  function storageError(cause) {
    if (cause instanceof TripStorageError) return cause;
    if (cause?.name === 'QuotaExceededError') return new TripStorageError('STORAGE_QUOTA', {cause});
    if (cause?.name === 'AbortError') return new TripStorageError('STORAGE_ABORTED', {cause});
    return new TripStorageError('STORAGE_UNAVAILABLE', {cause});
  }

  async function digest(bytes) {
    if (bytes === null) return null;
    const result = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(bytes));
    return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function captureCopy(scope, origin, bytes) {
    requireCondition(bytes === null || typeof bytes === 'string', 'INVALID_LEGACY_COPY');
    if (bytes === null) return {origin, hash: null, disposition: 'ABSENT', rows: []};
    const hash = await digest(bytes);
    let rows;
    try { rows = JSON.parse(bytes); } catch {}
    const identifiable = Array.isArray(rows) && rows.every(row =>
      record(row) && row.ownerId === scope.ownerId && identifier(row.id));
    if (!identifiable) {
      // Keep only the digest when attribution cannot be established. Legacy retains its original bytes.
      return {origin, hash, disposition: 'QUARANTINED_UNVERIFIED', rows: []};
    }
    const duplicateTrip = new Set(rows.map(row => row.id)).size !== rows.length;
    return {origin, hash, bytes, disposition: duplicateTrip ? 'QUARANTINED_DUPLICATE_ROWS' : 'PRESERVED',
      rows: rows.filter(row => row.id === scope.tripId)};
  }

  function getPreparedIntents(copies) {
    const unique = new Map();
    for (const copy of copies) {
      for (const row of copy.rows) {
        if (row.syncStatus !== 'pending' && !row.syncMutationId) continue;
        const bytes = JSON.stringify(row);
        if (!unique.has(bytes)) {
          unique.set(bytes, {mutationId: uuidPattern.test(row.syncMutationId) ? row.syncMutationId.toLowerCase() : null,
            cloudRevision: version(row.cloudRevision) ? row.cloudRevision : null, bytes, origins: []});
        }
        const origins = unique.get(bytes).origins;
        if (!origins.includes(copy.origin)) origins.push(copy.origin);
      }
    }
    return Array.from(unique.values());
  }

  function createTripStorageNamespace({getAuthority, subscribeAuthority} = {}) {
    requireCondition(typeof getAuthority === 'function' && typeof subscribeAuthority === 'function',
      'AUTHORITY_UNAVAILABLE');

    // The integration owns this live authority and must advance the generation on any invalidation,
    // including account A -> B -> A. These values are never taken from legacy localStorage.
    function verify(scope, write) {
      let current;
      try { current = getAuthority(); } catch (cause) {
        throw new TripStorageError('AUTHORITY_UNAVAILABLE', {cause});
      }
      requireCondition(current?.storageAuthorized === true && current.actorId === scope.actorId &&
        current.generation === scope.generation && current.trip?.ownerId === scope.ownerId &&
        current.trip.id === scope.tripId, 'AUTHORITY_CHANGED');
      const role = current.trip.role;
      const owned = role === 'owner' && scope.ownerId === scope.actorId;
      const shared = scope.ownerId !== scope.actorId && (role === 'editor' || (!write && role === 'viewer'));
      requireCondition(owned || shared, 'TRIP_NOT_AUTHORIZED');
    }

    async function transact(scope, write, operation) {
      verify(scope, write);
      let database;
      let transaction;
      let finished;
      let unsubscribe;
      let committed = false;
      let invalidated = false;
      try {
        database = await openDatabase();
        database.onversionchange = () => database.close();
        verify(scope, write);
        transaction = write
          ? database.transaction(tables, 'readwrite', {durability: 'strict'})
          : database.transaction(tables, 'readonly');
        finished = new Promise((resolve, reject) => {
          transaction.oncomplete = () => { committed = true; resolve(); };
          transaction.onabort = () => reject(transaction.error || new DOMException('Aborted', 'AbortError'));
        });
        // An IDB request can reject before the abort event. Observe both paths.
        void finished.catch(() => {});
        const recheck = () => {
          requireCondition(!invalidated, 'AUTHORITY_CHANGED');
          verify(scope, write);
        };
        unsubscribe = subscribeAuthority(() => {
          // The subscription is scoped to the provided authority, including role and generation.
          invalidated = true;
          try { transaction.abort(); } catch {}
        });
        requireCondition(typeof unsubscribe === 'function', 'AUTHORITY_UNAVAILABLE');
        const stores = Object.fromEntries(tables.map(table => [table, transaction.objectStore(table)]));
        const result = await operation(stores, recheck);
        recheck();
        if (write) transaction.commit();
        await finished;
        recheck();
        return result;
      } catch (cause) {
        let transactionError;
        if (transaction && !committed) {
          try { transaction.abort(); } catch {}
          transactionError = await finished?.catch(error => error);
        }
        if (committed && write) {
          // The data can already be durable even though authority changed before the receipt.
          // Do not disclose earlier-account data or allow the caller to assume no write occurred.
          throw new TripStorageError('AUTHORITY_CHANGED', {cause, outcome: 'COMMITTED'});
        }
        if (invalidated) throw new TripStorageError('AUTHORITY_CHANGED', {cause});
        if (transactionError && ['InvalidStateError', 'TransactionInactiveError'].includes(cause?.name)) {
          throw storageError(transactionError);
        }
        throw storageError(cause);
      } finally {
        // An integration cleanup callback cannot change the outcome of an IDB transaction.
        database?.close();
        if (typeof unsubscribe === 'function') {
          try { unsubscribe(); } catch {}
        }
      }
    }

    async function write(scope, operation) {
      verify(scope, true);
      const locks = root.navigator?.locks;
      requireCondition(typeof locks?.request === 'function', 'LOCK_UNAVAILABLE');
      let entered = false;
      try {
        return await locks.request(lockName, {mode: 'exclusive'}, async lock => {
          requireCondition(lock?.name === lockName && lock.mode === 'exclusive', 'LOCK_UNAVAILABLE');
          entered = true;
          return transact(scope, true, operation);
        });
      } catch (cause) {
        if (entered || cause instanceof TripStorageError) throw cause;
        throw new TripStorageError('LOCK_UNAVAILABLE', {cause});
      }
    }

    async function read(ref) {
      const scope = readScope(ref);
      return transact(scope, false, async stores => {
        const trip = await requestResult(stores.trips.get(scope.key));
        const intents = await requestResult(stores.intents.index('trip').getAll(scope.key));
        return {trip: trip || null, intents: intents.sort((a, b) => a.localVersion - b.localVersion)};
      });
    }

    async function mutate(ref, {expectedVersion, fields} = {}, deleting = false) {
      const scope = readScope(ref);
      requireCondition(version(expectedVersion), 'INVALID_BASE_VERSION');
      if (deleting) requireCondition(scope.actorId === scope.ownerId, 'TRIP_NOT_AUTHORIZED');
      const patch = deleting ? {} : copyFields(fields);
      return write(scope, async (stores, recheck) => {
        const previous = await requestResult(stores.trips.get(scope.key));
        const base = previous?.localVersion ?? 0;
        requireCondition(!previous?.deleted, 'TRIP_DELETED');
        if (deleting) requireCondition(previous && expectedVersion === base, 'FIELD_CONFLICT');
        const fieldVersions = previous?.fieldVersions ?? {};
        requireCondition(expectedVersion <= base, 'INVALID_BASE_VERSION');
        requireCondition(Object.keys(patch).every(key => !Object.hasOwn(fieldVersions, key) ||
          fieldVersions[key] <= expectedVersion),
          'FIELD_CONFLICT');
        requireCondition(version(base + 1), 'VERSION_EXHAUSTED');
        const mutationId = uuid();
        const intentKey = [...scope.key, mutationId];
        const existing = await requestResult(stores.intents.getKey(intentKey));
        requireCondition(existing === undefined, 'IDENTITY_ALLOCATION_FAILED');
        const localVersion = base + 1;
        const baseRevision = previous?.cloudRevision ?? 0;
        const payload = {...previous?.payload, ...patch, id: scope.tripId, ownerId: scope.ownerId};
        const versions = {...fieldVersions};
        for (const key of Object.keys(patch)) versions[key] = localVersion;
        const trip = {payload, localVersion, cloudRevision: baseRevision, fieldVersions: versions};
        if (deleting) trip.deleted = true;
        const intent = {tripKey: scope.key, mutationId, baseRevision, localVersion, payload, fields:Object.keys(patch),
          kind:deleting ? 'delete' : 'save', state: 'pending', attempts: []};
        recheck();
        await requestResult(stores.trips.put(trip, scope.key));
        recheck();
        await requestResult(stores.intents.add(intent, intentKey));
        return {status: 'ACCEPTED', mutationId, localVersion};
      });
    }

    async function prepareAttempt(ref, mutationId, {retryAttemptId = null, verifyRetryBase = false, remote, includeDispatchPayload = false} = {}) {
      const scope = readScope(ref);
      const proof = verifyRetryBase ? structuredClone(remote) : null;
      requireCondition(typeof mutationId === 'string' && uuidPattern.test(mutationId), 'INVALID_MUTATION_ID');
      return write(scope, async (stores, recheck) => {
        const key = [...scope.key, mutationId];
        const intent = await requestResult(stores.intents.get(key));
        requireCondition(intent && ['pending','sending','uncertain'].includes(intent.state), 'INTENT_NOT_PENDING');
        const trip = await requestResult(stores.trips.get(scope.key));
        requireCondition(trip?.cloudRevision === intent.baseRevision, 'REBASE_REQUIRED');
        const peers = await requestResult(stores.intents.index('trip').getAll(scope.key));
        requireCondition(!peers.some(item => item.localVersion < intent.localVersion &&
          item.state !== 'confirmed' && item.state !== 'superseded'),
          'EARLIER_INTENT_PENDING');

        const previous = intent.attempts.at(-1);
        if (previous && retryAttemptId === null) {
          return {status: 'RECONCILE', mutationId, attemptId: previous.id, baseRevision: intent.baseRevision};
        }
        if (retryAttemptId !== null) {
          requireCondition(previous?.id === retryAttemptId &&
            (intent.state === 'uncertain' || previous.generation !== scope.generation), 'INVALID_RETRY');
          if (verifyRetryBase) {
            const base = peers.find(row => row.state === 'confirmed' && row.confirmedRevision === intent.baseRevision);
            requireCondition(base && base.kind !== 'delete', 'UNPROVEN_REMOTE');
            provenPayload(scope,base,proof,intent.baseRevision);
          }
        }
        const attemptId = uuid();
        requireCondition(!intent.attempts.some(attempt => attempt.id === attemptId), 'IDENTITY_ALLOCATION_FAILED');
        intent.attempts.push({id: attemptId, generation: scope.generation});
        intent.state = 'sending';
        recheck();
        await requestResult(stores.intents.put(intent, key));
        const ticket = {status: 'PREPARED', mutationId, attemptId, baseRevision: intent.baseRevision};
        return includeDispatchPayload ? {...ticket, kind:intent.kind || 'save', payload:intent.payload} : ticket;
      });
    }

    async function resolveAttempt(ref, {mutationId, attemptId, cloudRevision} = {}, confirm, conflictRevision) {
      const scope = readScope(ref);
      requireCondition([mutationId, attemptId].every(id => typeof id === 'string' && uuidPattern.test(id)),
        'INVALID_ATTEMPT_ID');
      if (confirm) requireCondition(version(cloudRevision), 'INVALID_REMOTE_REVISION');
      return write(scope, async (stores, recheck) => {
        const key = [...scope.key, mutationId];
        const intent = await requestResult(stores.intents.get(key));
        const attempt = intent?.attempts.at(-1);
        if (!attempt || attempt.id !== attemptId || attempt.generation !== scope.generation) return {status: 'STALE'};
        if (intent.state === 'confirmed') {
          return {status: confirm && intent.confirmedRevision === cloudRevision ? 'DUPLICATE' : 'STALE'};
        }
        if (intent.state === 'conflict') return {status: confirm ? 'STALE' : 'CONFLICT'};
        if (!confirm) {
          intent.state = conflictRevision === undefined ? 'uncertain' : 'conflict';
          if (conflictRevision !== undefined) {
            requireCondition(version(conflictRevision), 'INVALID_REMOTE_REVISION');
            intent.conflictRevision = conflictRevision;
          }
          recheck();
          await requestResult(stores.intents.put(intent, key));
          return {status: intent.state === 'conflict' ? 'CONFLICT' : 'UNCERTAIN'};
        }
        const trip = await requestResult(stores.trips.get(scope.key));
        if (trip?.cloudRevision !== intent.baseRevision || cloudRevision !== intent.baseRevision + 1) {
          return {status: 'STALE'};
        }
        intent.state = 'confirmed';
        intent.confirmedRevision = cloudRevision;
        trip.cloudRevision = cloudRevision;
        recheck();
        await requestResult(stores.intents.put(intent, key));
        recheck();
        await requestResult(stores.trips.put(trip, scope.key));
        return {status: 'CONFIRMED'};
      });
    }

    // Compare JSON structurally: the server may reorder JSONB keys and stamp cloudRevision.
    function sameJson(left, right) {
      if (left === right) return true;
      if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
          Array.isArray(left) !== Array.isArray(right)) return false;
      const keys = Object.keys(left);
      return keys.length === Object.keys(right).length &&
        keys.every(key => Object.hasOwn(right,key) && sameJson(left[key],right[key]));
    }

    function provenPayload(scope, intent, proof, revision) {
      requireCondition(proof?.ownerId === scope.ownerId && proof.tripId === scope.tripId &&
        proof.lastMutationBy === scope.actorId && proof.lastMutationId === intent.mutationId &&
        proof.revision === revision && proof.deleted === (intent.kind === 'delete'), 'UNPROVEN_REMOTE');
      if (proof.deleted) return;
      requireCondition(record(proof.payload), 'UNPROVEN_REMOTE');
      const {cloudRevision, ...payload} = proof.payload;
      requireCondition((cloudRevision === undefined || cloudRevision === revision) &&
        sameJson(payload,intent.payload), 'UNPROVEN_REMOTE');
      return payload;
    }

    async function rebase(ref, mutationId, confirmedId, remote) {
      const scope = readScope(ref);
      const proof = structuredClone(remote);
      return write(scope, async (stores, recheck) => {
        const key = [...scope.key,mutationId];
        const original = await requestResult(stores.intents.get(key));
        const predecessor = await requestResult(stores.intents.get([...scope.key,confirmedId]));
        const trip = await requestResult(stores.trips.get(scope.key));
        requireCondition(original?.state === 'pending' && original.attempts.length === 0 &&
          Array.isArray(original.fields) && predecessor?.state === 'confirmed' && predecessor.kind !== 'delete' &&
          trip.cloudRevision === predecessor.confirmedRevision &&
          original.baseRevision < trip.cloudRevision, 'REBASE_NOT_PROVEN');
        if (predecessor.localVersion + 1 !== original.localVersion) {
          const undone = original.undoes && await requestResult(stores.intents.get([...scope.key,original.undoes]));
          requireCondition(undone?.state === 'superseded' && undone.attempts.length === 0 &&
            undone.successorId === mutationId && undone.localVersion === predecessor.localVersion + 1 &&
            original.localVersion === undone.localVersion + 1, 'REBASE_NOT_PROVEN');
        }
        const payload = provenPayload(scope,predecessor,proof,trip.cloudRevision);
        for (const field of original.fields) {
          if (Object.hasOwn(original.payload,field)) payload[field] = original.payload[field];
          else delete payload[field];
        }
        requireCondition(sameJson(payload,original.payload), 'REBASE_CONFLICT');
        const successor = {...original, payload, baseRevision:trip.cloudRevision, mutationId:uuid(), predecessorId:mutationId};
        recheck();
        await requestResult(stores.intents.add(successor,[...scope.key,successor.mutationId]));
        original.state = 'superseded';
        original.successorId = successor.mutationId;
        await requestResult(stores.intents.put(original,key));
        return {status:'REBASED', mutationId:successor.mutationId, localVersion:successor.localVersion};
      });
    }

    async function undo(ref, mutationId, expectedVersion) {
      const scope = readScope(ref);
      return write(scope, async (stores,recheck) => {
        const trip = await requestResult(stores.trips.get(scope.key));
        const intents = await requestResult(stores.intents.index('trip').getAll(scope.key));
        const original = intents.find(row => row.mutationId === mutationId);
        const previous = intents.filter(row => row.localVersion === expectedVersion - 1 && row.state !== 'superseded');
        requireCondition(trip && !trip.deleted && trip.localVersion === expectedVersion &&
          original?.localVersion === expectedVersion && original.kind === 'save' && original.state !== 'superseded' &&
          Array.isArray(original.fields) && previous.length === 1 && version(expectedVersion + 1), 'UNDO_NOT_PROVEN');
        const payload = previous[0].payload;
        const localVersion = expectedVersion + 1;
        const next = {tripKey:scope.key, mutationId:uuid(), baseRevision:trip.cloudRevision, localVersion,
          payload, fields:original.fields, kind:'save', state:'pending', attempts:[], undoes:mutationId};
        recheck();
        await requestResult(stores.intents.add(next,[...scope.key,next.mutationId]));
        if (original.state === 'pending' && original.attempts.length === 0) {
          original.state = 'superseded';
          original.successorId = next.mutationId;
          await requestResult(stores.intents.put(original,[...scope.key,mutationId]));
        }
        for (const field of original.fields) trip.fieldVersions[field] = localVersion;
        trip.localVersion = localVersion;
        trip.payload = payload;
        await requestResult(stores.trips.put(trip,scope.key));
        return {status:'ACCEPTED',mutationId:next.mutationId,localVersion};
      });
    }

    async function reconcile(ref, mutationId, remote) {
      const scope = readScope(ref);
      const proof = structuredClone(remote);
      return write(scope, async (stores,recheck) => {
        const key = [...scope.key,mutationId];
        const intent = await requestResult(stores.intents.get(key));
        requireCondition(intent?.attempts.length > 0 && ['sending','uncertain','confirmed'].includes(intent.state),
          'UNPROVEN_REMOTE');
        provenPayload(scope,intent,proof,intent.baseRevision + 1);
        if (intent.state === 'confirmed') return {status:'DUPLICATE'};
        const trip = await requestResult(stores.trips.get(scope.key));
        requireCondition(trip.cloudRevision === intent.baseRevision, 'UNPROVEN_REMOTE');
        recheck();
        intent.state = 'confirmed';
        intent.confirmedRevision = proof.revision;
        trip.cloudRevision = proof.revision;
        await requestResult(stores.intents.put(intent,key));
        await requestResult(stores.trips.put(trip,scope.key));
        return {status:'CONFIRMED'};
      });
    }

    async function prepareLegacy(ref, {active, account} = {}) {
      const scope = readScope(ref);
      verify(scope, true);
      requireCondition(scope.actorId === scope.ownerId, 'TRIP_NOT_AUTHORIZED');
      const copies = await Promise.all([
        captureCopy(scope, 'active', active),
        captureCopy(scope, 'account', account),
      ]);
      const pending = getPreparedIntents(copies);
      const divergent = copies.every(copy => copy.hash !== null) && copies[0].hash !== copies[1].hash;
      const unresolved = copies.some(copy => copy.disposition.startsWith('QUARANTINED_')) ||
        divergent || pending.some(intent => intent.mutationId === null || intent.cloudRevision === null);
      const prepared = {tripKey: scope.key, copies, pending, state: unresolved ? 'QUARANTINED' : 'PREPARED'};
      return write(scope, async (stores, recheck) => {
        const key = [...scope.key, ...copies.map(copy => copy.hash ?? 'absent')];
        const previous = await requestResult(stores.preparations.get(key));
        if (previous) return previous;
        recheck();
        await requestResult(stores.preparations.add(prepared, key));
        return prepared;
      });
    }

    async function readPreparations(ref) {
      const scope = readScope(ref);
      requireCondition(scope.actorId === scope.ownerId, 'TRIP_NOT_AUTHORIZED');
      return transact(scope, false, stores => requestResult(stores.preparations.index('trip').getAll(scope.key)));
    }

    return Object.freeze({
      read, admit:(ref,input) => mutate(ref,input), remove:(ref,expectedVersion) => mutate(ref,{expectedVersion},true),
      rebase, reconcile, undo, prepareAttempt, prepareLegacy, readPreparations,
      acknowledge: (ref, receipt) => resolveAttempt(ref, receipt, true),
      markUncertain: (ref, receipt) => resolveAttempt(ref, receipt, false),
      markConflict: (ref, receipt, revision) => resolveAttempt(ref, receipt, false, revision),
    });
  }

  const api = Object.freeze({createTripStorageNamespace, databaseName, lockName});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TravelMateTripStorageNamespace = api;
})(globalThis);
