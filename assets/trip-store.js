(function () {
  'use strict';

  // The isolated CommonJS host explicitly selects this protocol. Browser pages keep
  // their current API until every writer of the shared projection can participate.
  if (typeof window === 'undefined' && typeof module === 'object' && module.exports) {
    module.exports = { openStorageCandidate, openIsolatedTripStore };
    return;
  }

  // Explicit CommonJS factory for the isolated cohort. No browser bootstrap or storage projection.
  function openIsolatedTripStore(host, createNamespace) {
    const refuse = code => { throw Object.assign(new Error(code), {code}); };
    const initial = host.getAuthority();
    if (!initial?.storageAuthorized || !initial.actorId || !Number.isSafeInteger(initial.generation) ||
        !initial.trip?.id || !initial.trip.ownerId) refuse('UNVERIFIED_AUTHORITY');
    const ref = Object.freeze({actorId:initial.actorId, generation:initial.generation,
      ownerId:initial.trip.ownerId, tripId:initial.trip.id});
    const epoch = host.cohortEpoch();
    if (typeof epoch !== 'string' || !epoch) refuse('COHORT_UNVERIFIED');
    let retired = false;
    let projection;
    const retire = () => {retired = true; projection = undefined;};
    const unsubscribe = host.subscribeAuthority(retire);
    if (typeof unsubscribe !== 'function') refuse('UNVERIFIED_AUTHORITY');

    function authority() {
      const current = host.getAuthority();
      if (host.cohortEpoch() !== epoch) {
        retired = true;
        refuse('COHORT_UNVERIFIED');
      }
      if (retired || !current || current.storageAuthorized !== true || current.actorId !== ref.actorId ||
          current.generation !== ref.generation || current.trip?.ownerId !== ref.ownerId ||
          current.trip.id !== ref.tripId || current.trip.role !== initialRole) refuse('AUTHORITY_CHANGED');
      const owned = ref.actorId === ref.ownerId && current.trip.role === 'owner';
      const shared = ref.actorId !== ref.ownerId && ['viewer','editor'].includes(current.trip.role);
      if (!owned && !shared) refuse('TRIP_NOT_AUTHORIZED');
      return current;
    }

    function legacyCopies() {
      try {
        const copies = host.readLegacy(ref);
        if (!copies || ![copies.active,copies.account].every(bytes => bytes === null || typeof bytes === 'string')) {
          refuse('LEGACY_STORAGE_UNAVAILABLE');
        }
        return copies;
      } catch {return refuse('LEGACY_STORAGE_UNAVAILABLE');}
    }

    function readyAuthority() {
      const current = authority();
      if (!globalThis.navigator?.locks?.request) refuse('LOCK_UNAVAILABLE');
      // B2 admits only an empty or absent legacy partition. Reconciliation is a separate gate.
      for (const bytes of Object.values(legacyCopies())) {
        if (bytes === null) continue;
        let rows;
        try {rows = JSON.parse(bytes);} catch {refuse('LEGACY_STORAGE_UNAVAILABLE');}
        if (!Array.isArray(rows)) refuse('LEGACY_STORAGE_UNAVAILABLE');
        if (rows.length) refuse('LEGACY_RECONCILIATION_REQUIRED');
      }
      return current;
    }

    const initialRole = initial.trip.role;
    const subscribeAuthority = fn => host.subscribeAuthority(fn);
    const namespace = createNamespace({getAuthority:readyAuthority, subscribeAuthority});
    const preparation = createNamespace({getAuthority:authority, subscribeAuthority});
    globalThis.addEventListener?.('pagehide',retire);
    globalThis.navigator?.serviceWorker?.addEventListener('controllerchange',retire);
    function snapshot() {
      readyAuthority();
      if (!projection) return {status:'UNAVAILABLE'};
      return structuredClone(projection);
    }
    async function hydrate() {
      readyAuthority();
      const {trip} = await namespace.read(ref);
      readyAuthority();
      const localVersion = trip?.localVersion ?? 0, cloudRevision = trip?.cloudRevision ?? 0;
      if (!projection || localVersion > projection.localVersion ||
          (localVersion === projection.localVersion && cloudRevision >= projection.cloudRevision)) {
        projection = {status:'READY', localVersion, cloudRevision, trip:trip && !trip.deleted ? trip.payload : null};
      }
      return snapshot();
    }
    async function refreshCommitted(receipt) {
      try {await hydrate();} catch (cause) {
        throw Object.assign(new Error('COMMITTED_RECEIPT_UNAVAILABLE'), {cause, code:'COMMITTED_RECEIPT_UNAVAILABLE', outcome:'COMMITTED'});
      }
      return receipt;
    }
    async function publish(operation) {
      readyAuthority();
      if (!projection) refuse('HYDRATION_REQUIRED');
      const receipt = await refreshCommitted(await operation());
      return {...receipt, accepted:true, persisted:true};
    }
    async function prepare(mutationId, retryAttemptId = null) {
      readyAuthority();
      const remote = retryAttemptId === null ? null : await host.readVersionForSession(ref);
      readyAuthority();
      const ticket = await namespace.prepareAttempt(ref,mutationId,{retryAttemptId,
        verifyRetryBase:retryAttemptId !== null, remote, includeDispatchPayload:true});
      readyAuthority();
      return ticket;
    }
    return Object.freeze({
      ref, hydrate, snapshot, prepare, verify:() => {readyAuthority();},
      inspect:() => {readyAuthority(); return namespace.read(ref);},
      prepareLegacy:() => {authority();return preparation.prepareLegacy(ref,legacyCopies());},
      admit:(expectedVersion,fields) => publish(() => namespace.admit(ref,{expectedVersion,fields})),
      remove:expectedVersion => publish(() => namespace.remove(ref,expectedVersion)),
      undo:(mutationId,expectedVersion) => publish(() => namespace.undo(ref,mutationId,expectedVersion)),
      rebase:(mutationId,confirmedId) => publish(async () => {
        const proof = await host.readVersionForSession(ref);
        readyAuthority();
        return namespace.rebase(ref,mutationId,confirmedId,proof);
      }),
      reconcile:async mutationId => {
        readyAuthority();
        const proof = await host.readVersionForSession(ref);
        readyAuthority();
        const result = await namespace.reconcile(ref,mutationId,proof);
        return refreshCommitted(result);
      },
      uncertain:ticket => namespace.markUncertain(ref,ticket),
      conflict:(ticket,revision) => namespace.markConflict(ref,ticket,revision),
      acknowledge:async ticket => {
        const result = await namespace.acknowledge(ref,ticket);
        if (result.status === 'CONFIRMED' || result.status === 'DUPLICATE') return refreshCommitted(result);
        return result;
      },
      close:() => {
        retire();
        unsubscribe();
        globalThis.removeEventListener?.('pagehide',retire);
        globalThis.navigator?.serviceWorker?.removeEventListener('controllerchange',retire);
      }
    });
  }

  function openStorageCandidate(host) {
    const partitionPrefix = 'travelmate-trips-user:';
    const lockName = 'travelmate:trip-storage:r5';
    const format = 'trip-storage-r5-v1';
    const storage = host.storage;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const integer = value => Number.isSafeInteger(value) && value >= 0;
    const nonempty = value => typeof value === 'string' && value.trim() !== '';
    const check = (condition, code) => { if (!condition) throw new Error(code); };

    // The host owns SDK identity and the out-of-band single-version cohort proof.
    // No partition initialization, migration or authorization based on stored IDs.
    function identity() {
      const session = host.verifiedSession();
      check(session && session.verified === true && nonempty(session.actor) &&
        integer(session.generation) && nonempty(session.epoch) &&
        host.exclusiveCohort() === true, 'UNVERIFIED_CONTEXT');
      return { actor: session.actor, generation: session.generation, epoch: session.epoch };
    }

    function verify(context) {
      const now = identity();
      const active = JSON.parse(storage.getItem('travelmate-storage-context:r5'));
      check(now.actor === context.actor && now.generation === context.generation &&
        now.epoch === context.epoch && active && active.phase === 'READY' &&
        active.actor === context.actor && active.epoch === context.epoch &&
        storage.getItem('travelmate-active-user') === context.actor, 'CONTEXT_CHANGED');
    }

    function validTrip(trip, actor, id) {
      return trip && typeof trip === 'object' && !Array.isArray(trip) &&
        trip.id === id && trip.ownerId === actor;
    }

    function validate(partition, ctx) {
      check(partition && partition.format === format && partition.actor === ctx.actor &&
        partition.epoch === ctx.epoch && Array.isArray(partition.rows), 'UNVERIFIED_PARTITION');
      const ids = new Set(), mutations = new Set(), attempts = new Set();
      for (const row of partition.rows) {
        check(row && nonempty(row.id) && !ids.has(row.id) && integer(row.version) &&
          row.version > 0 && integer(row.revision) && typeof row.deleted === 'boolean' &&
          validTrip(row.trip, ctx.actor, row.id) && Array.isArray(row.pending) &&
          row.pending.length <= 2, 'INVALID_ROW');
        ids.add(row.id);
        if (row.confirmed !== undefined) {
          const ack = row.confirmed;
          check(ack && uuid.test(ack.mutationId) && uuid.test(ack.attemptId) &&
            !mutations.has(ack.mutationId) && !attempts.has(ack.attemptId) &&
            integer(ack.version) && ack.version > 0 && ack.version <= row.version &&
            ack.revision === row.revision, 'INVALID_ACK_RECORD');
          mutations.add(ack.mutationId);
          attempts.add(ack.attemptId);
        }
        for (const [i, intent] of row.pending.entries()) {
          check(intent && uuid.test(intent.mutationId) && uuid.test(intent.attemptId) &&
            !mutations.has(intent.mutationId) && !attempts.has(intent.attemptId) &&
            integer(intent.version) && intent.version === row.version - row.pending.length + i + 1 &&
            (intent.kind === 'save' || intent.kind === 'delete') &&
            typeof intent.sent === 'boolean' && validTrip(intent.payload, ctx.actor, row.id) &&
            (i === 0 ? intent.base === row.revision : intent.base === null && !intent.sent) &&
            (row.pending.length !== 2 || i !== 0 || intent.sent && intent.kind === 'save'), 'INVALID_INTENT');
          mutations.add(intent.mutationId);
          attempts.add(intent.attemptId);
        }
        if (row.creationAck !== undefined) {
          const ack=row.creationAck;
          check(ack && ack.version===1 && ack.revision===1 && ack.attemptId===row.id &&
            uuid.test(ack.attemptId) && uuid.test(ack.mutationId) && row.revision>=1 &&
            (!row.confirmed || row.confirmed.version!==1 || row.confirmed.mutationId===ack.mutationId),
            'INVALID_CREATION_ACK');
        }
        const last = row.pending.at(-1);
        if (last) check(row.deleted === (last.kind === 'delete') &&
          JSON.stringify(row.trip) === JSON.stringify(last.payload), 'INVALID_DESIRED_STATE');
      }
    }

    function project(partition) {
      const rows = partition.rows.filter(row => !row.deleted).map(row => {
        const tail = row.pending.at(-1);
        const trip = Object.assign({}, row.trip, { cloudRevision: row.revision,
          syncStatus: tail ? 'pending' : 'synced' });
        if (tail) trip.syncMutationId = tail.mutationId;
        return trip;
      });
      const bytes = JSON.stringify(rows);
      if (storage.getItem('travelmate-trips') !== bytes) storage.setItem('travelmate-trips', bytes);
      check(storage.getItem('travelmate-trips') === bytes, 'PROJECTION_READBACK_FAILED');
    }

    async function transaction(ctx, operation) {
      const locks = globalThis.navigator && globalThis.navigator.locks;
      check(locks && typeof locks.request === 'function', 'LOCK_UNAVAILABLE');
      return locks.request(lockName, { mode: 'exclusive' }, lock => {
        check(lock && lock.name === lockName && lock.mode === 'exclusive', 'LOCK_UNAVAILABLE');
        verify(ctx);
        const key = partitionPrefix + ctx.actor;
        const before = storage.getItem(key);
        const partition = JSON.parse(before);
        validate(partition, ctx);
        const result = operation(partition);
        if (result.write) {
          validate(partition, ctx);
          const bytes = JSON.stringify(partition);
          verify(ctx);
          try {
            storage.setItem(key, bytes);
          } catch (error) {
            let raw;
            try { raw = storage.getItem(key); } catch (_) {}
            if (raw === before) throw error;
            if (raw !== bytes) throw new Error('COMMIT_UNKNOWN');
          }
          let verified;
          try { verified = storage.getItem(key) === bytes; } catch (_) {}
          check(verified, 'COMMIT_UNKNOWN');
        }
        let projection = 'UNTOUCHED';
        if (result.write || result.repair) {
          verify(ctx);
          try { project(partition); projection = 'CURRENT'; }
          catch (_) { projection = 'PENDING'; }
        }
        return { value: result.value, projection };
      });
    }

    // A caller's base version is mandatory even when it is updating just one field.
    // Clone before waiting for the lock, and reject non-JSON input without writing.
    function snapshot(input) {
      const bytes = JSON.stringify(input, function (key, value) {
        check(value !== undefined && typeof value !== 'function' && typeof value !== 'symbol' &&
          (typeof value !== 'number' || Number.isFinite(value)), 'INVALID_TRIP_DATA');
        return value;
      });
      return JSON.parse(bytes);
    }

    async function admit(request, current) {
      const ctx = identity();
      const input = snapshot(request);
      check(input.context && input.context.actor === ctx.actor && input.context.epoch === ctx.epoch &&
        input.context.generation === ctx.generation, 'STALE_DRAFT_CONTEXT');
      check(input.ownerId === ctx.actor && nonempty(input.id) && uuid.test(input.attemptId) &&
        integer(input.version) && integer(input.revision) &&
        (input.kind === 'save' || input.kind === 'delete'), 'INVALID_REQUEST');
      return transaction(ctx, partition => {
        if (current && current() !== true) throw new Error('CREATION_STALE');
        let row = partition.rows.find(item => item.id === input.id);
        const deleting = input.kind === 'delete';
        const payload = deleting ? row && row.trip : input.trip;
        check(validTrip(payload, ctx.actor, input.id), 'INVALID_TRIP');
        check(!['syncStatus','syncMutationId','syncConflict','deletePending','deleteMutationId'].some(
          key => Object.hasOwn(payload,key)), 'TRANSIENT_TRIP_STATE');
        const prior = row && row.pending.find(intent => intent.attemptId === input.attemptId);
        if (prior) {
          check(prior.kind === input.kind && prior.version === input.version + 1 &&
            (prior.base === null || prior.base === input.revision) &&
            JSON.stringify(prior.payload) === JSON.stringify(payload), 'ATTEMPT_CONFLICT');
          return { value: receipt(ctx, row.id, prior), repair: true };
        }
        check(!row || !row.deleted, 'TRIP_DELETED');
        check((row ? row.version : 0) === input.version &&
          (row ? row.revision : 0) === input.revision, 'STALE_VERSION');
        if (!row) {
          row = { id: input.id, version: 0, revision: 0, pending: [] };
          partition.rows.push(row);
        }
        check(row.pending.length < 2, 'PREDECESSOR_PENDING');
        const mutationId = globalThis.crypto.randomUUID();
        check(uuid.test(mutationId) && !row.pending.some(intent => intent.mutationId === mutationId),
          'INVALID_MUTATION_ID');
        if (row.pending.length && !row.pending[0].sent) row.pending.pop();
        const intent = { kind: input.kind, version: row.version + 1, payload,
          attemptId: input.attemptId, mutationId,
          base: row.pending.length ? null : row.revision, sent: false };
        row.version = intent.version;
        row.trip = payload;
        row.deleted = deleting;
        row.pending.push(intent);
        return { value: receipt(ctx, row.id, intent), write: true };
      });
    }

    function receipt(ctx, id, intent) {
      return { actor: ctx.actor, ownerId: ctx.actor, id, epoch: ctx.epoch,
        version: intent.version, mutationId: intent.mutationId, attemptId: intent.attemptId };
    }

    function receiptRow(partition, ctx, ref) {
      check(ref.actor === ctx.actor && ref.ownerId === ctx.actor &&
        ref.epoch === ctx.epoch, 'SUPERSEDED_OR_BLOCKED');
      return partition.rows.find(item => item.id === ref.id);
    }

    function matchesReceipt(record, ref) {
      return record && ref.version === record.version &&
        ref.mutationId === record.mutationId && ref.attemptId === record.attemptId;
    }

    function pendingHead(row, ref) {
      const intent = row && row.pending[0];
      check(matchesReceipt(intent, ref), 'SUPERSEDED_OR_BLOCKED');
      return intent;
    }

    function confirmedResult(row, ref) {
      if (!row || !matchesReceipt(row.confirmed, ref)) return null;
      return { revision: row.confirmed.revision, pending: !!row.pending.length };
    }

    async function prepare(ctx, ref, current, canDispatch) {
      return transaction(ctx, partition => {
        if (current && current() !== true) throw new Error('CREATION_STALE');
        const row = receiptRow(partition, ctx, ref);
        const confirmed = confirmedResult(row, ref);
        if (confirmed) return { value: { confirmed }, repair: true };
        check(canDispatch, 'VERSIONED_RPC_UNAVAILABLE');
        const intent = pendingHead(row, ref);
        const write = !intent.sent;
        intent.sent = true;
        return { value: { intent }, write };
      });
    }

    async function acknowledge(ctx, ref, revision) {
      return transaction(ctx, partition => {
        const row = receiptRow(partition, ctx, ref);
        const confirmed = confirmedResult(row, ref);
        if (confirmed) {
          check(revision === confirmed.revision, 'UNPROVEN_ACK');
          return { value: confirmed, repair: true };
        }
        const intent = pendingHead(row, ref);
        check(intent.sent && integer(revision) && revision === intent.base + 1, 'UNPROVEN_ACK');
        row.pending.shift();
        row.revision = revision;
        row.confirmed = { mutationId: intent.mutationId, attemptId: intent.attemptId,
          version: intent.version, revision };
        if (intent.version===1 && intent.kind==='save' && intent.attemptId===row.id)
          row.creationAck=Object.assign({},row.confirmed);
        if (row.pending.length) row.pending[0].base = revision;
        return { value: { revision, pending: !!row.pending.length }, write: true };
      });
    }

    async function recover() {
      const ctx = identity();
      return transaction(ctx, partition => ({
        repair: true, value: partition.rows.flatMap(row => row.pending.map(intent => receipt(ctx, row.id, intent)))
      }));
    }

    // Synchronous display reads never repair or publish data.
    function inspect(ctx) {
      verify(ctx);
      const doc = JSON.parse(storage.getItem(partitionPrefix + ctx.actor));
      validate(doc, ctx);
      verify(ctx);
      return doc.rows;
    }

    function creationEvidence(ctx, id, attemptId) {
      return transaction(ctx, partition => {
        const row = partition.rows.find(item => item.id === id);
        if (!row) return { value:null };
        check(!row.deleted && id === attemptId, 'CREATION_IDENTITY_CHANGED');
        const pending = row.pending.find(item => item.attemptId === attemptId && item.version === 1);
        const ack = row.creationAck || row.confirmed;
        const confirmed = ack && ack.version === 1 && ack.attemptId === attemptId;
        check(confirmed || pending && pending.kind === 'save', 'CREATION_UNRESOLVED');
        return { repair:true, value:{confirmed:Boolean(confirmed),
          receipt:receipt(ctx,id,confirmed ? ack : pending)} };
      });
    }


    return Object.freeze({ admit, recover, identity, verify, prepare, acknowledge, inspect, creationEvidence });
  }



  if (window.TravelMateTripStore) return;

  var STORAGE_KEY = 'travelmate-trips';

  function cloud() {
    return window.TravelMateCloud || null;
  }

  function fallbackTrips() {
    if (window.TravelMateCloud && window.TravelMateCloud.isAuthV2 && window.TravelMateCloud.isAuthV2()) return window.TravelMateCloud.getCachedTrips();
    try {
      var value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (error) {
      return [];
    }
  }

  function trips(placesRoute, planRoute) {
    var service = cloud();
    if (service && typeof service.getLocalTrips === 'function') {
      try {
        var value = planRoute ? service.getLocalTrips({planRoute}) :
          placesRoute ? service.getLocalTrips({placesRoute}) : service.getLocalTrips();
        if (Array.isArray(value)) return value;
      } catch (error) {}
    }
    // A failed scoped display read must not fall through to an unscoped cache.
    return placesRoute || planRoute ? [] : fallbackTrips();
  }

  function sameTrip(left, rightId, rightOwnerId) {
    if (!left || String(left.id) !== String(rightId)) return false;
    return rightOwnerId == null || String(left.ownerId || '') === String(rightOwnerId);
  }

  function getTrip(id, ownerId, sourceRows) {
    if (id == null) return null;
    var matches = (sourceRows || trips()).filter(function (trip) {
      return sameTrip(trip, id, ownerId);
    });
    if (ownerId != null && matches.length !== 1) return null;
    return matches[0] || null;
  }

  function getRouteTrip(id, ownerId, view) {
    var placesRoute = view === 'places' ? {tripId:String(id),ownerId:ownerId} : null;
    var planRoute = view === 'plan' || view === 'schedule' ?
      {tripId:String(id),ownerId:ownerId,schedule:view === 'schedule'} : null;
    var matches = trips(placesRoute,planRoute).filter(function (row) {
      return sameTrip(row, id, ownerId);
    });
    if (matches.length !== 1) return null;
    if (ownerId == null && String(matches[0].ownerId || '') !== String(cloud()?.currentUserId?.() || '')) return null;
    return copy(matches[0]);
  }

  // Documents and MATE must agree on which answer a control is allowed to address.
  // Count before filtering. A malformed duplicate still makes a retained button ambiguous.
  function mateNotesForTrip(trip, includeUnkeyed) {
    if (!trip || !Array.isArray(trip.aiNotes) || trip.deleted || trip.deletedAt ||
        trip.deleted_at || trip.deletePending) return [];
    var counts = new Map();
    for (var row of trip.aiNotes) {
      if (typeof row?.id === 'string') {
        var key = row.id.trim();
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    return trip.aiNotes.filter(function (note) {
      if (!note || note.deleted || note.deletedAt || note.deleted_at || note.deletePending ||
          typeof note.question !== 'string' || !note.question.trim() ||
          typeof note.answer !== 'string' || !note.answer.trim() ||
          note.tripId != null && note.tripId !== String(trip.id) ||
          note.ownerId != null && note.ownerId !== String(trip.ownerId || '')) return false;
      if (note.id == null || note.id === '') return includeUnkeyed === true;
      return typeof note.id === 'string' && !!note.id.trim() && note.id === note.id.trim() && counts.get(note.id) === 1;
    });
  }

  function fallbackUpsert(trip) {
    var list = fallbackTrips();
    var index = list.findIndex(function (item) {
      return sameTrip(item, trip.id, String(trip.ownerId || ''));
    });
    if (index === -1) list.push(trip);
    else list[index] = trip;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: list }));
    return trip;
  }

  function saveActor(service) {
    return String((service && typeof service.currentUserId === 'function' ? service.currentUserId() :
      typeof localStorage !== 'undefined' ? localStorage.getItem('travelmate-active-user') : '') || '');
  }
  function captureSaveContext() {
    var service = cloud();
    return { service: service, actor: saveActor(service),
      generation: service && typeof service.currentIdentityGeneration === 'function' ? service.currentIdentityGeneration() : null };
  }
  function assertSaveContext(context, outcome, options) {
    var service = cloud(), generation = service && typeof service.currentIdentityGeneration === 'function' ? service.currentIdentityGeneration() : null;
    if (service !== context.service || saveActor(service) !== context.actor || generation !== context.generation ||
        options.userId !== undefined && String(options.userId) !== context.actor ||
        options.generation !== undefined && options.generation !== generation) {
      var error = new Error('AUTH_CONTEXT_CHANGED'); error.code = 'AUTH_CONTEXT_CHANGED';
      error.localWriteOutcome = outcome; throw error;
    }
  }
  function captureEditScope(trip) {
    var context = captureSaveContext(), id = String(trip.id), owner = String(trip.ownerId || '');
    var options = Object.freeze({userId:context.actor, ownerId:owner, generation:context.generation});
    function current(row) {
      var now = captureSaveContext();
      return now.service === context.service && now.actor === context.actor && now.generation === context.generation &&
        row != null && String(row.id) === id && String(row.ownerId || '') === owner;
    }
    function admitted(row) {
      if (!current(row) || row.saved === false || row.reason ||
          ['NOT_WRITTEN','PARTIAL','UNKNOWN','COMMITTED_UNCONFIRMED','REBASE_REQUIRED'].includes(row.state)) return false;
      var canonical = getTrip(id, owner);
      return current(canonical) && equal(canonical, row);
    }
    return Object.freeze({ options:options, current:current, admitted:admitted });
  }

  function financialDelta(service, before, after) {
    if (service?.financialFieldsChanged) return service.financialFieldsChanged(before,after);
    // A legacy adapter may have no field classifier. Compare financial leaves before admitting its local write.
    function leaves(value) {
      var result=[];
      function visit(obj,path) {
        if (!obj || typeof obj!=='object') return;
        Object.keys(obj).sort().forEach(function(key){
          var next=path.concat(key);
          if (/^(budget|expense|receipt)|^(currencyFee|secondaryCurrency)$/.test(key)) result.push([next,obj[key]]);
          else visit(obj[key],next);
        });
      }
      visit(value,[]);return result;
    }
    return !equal(leaves(before),leaves(after));
  }
  function persistTrip(trip, options, context) {
    var service = context.service;
    var localSave = service && service.upsertLocalTrip;
    assertSaveContext(context, 'NOT_WRITTEN', options);
    if (service?.editTripFields && ((trip.ownerId && !context.actor) || (context.actor && options.queue === false))) {
      var unavailable = new Error('DURABLE_ADMISSION_REQUIRED');
      unavailable.localWriteOutcome = 'NOT_WRITTEN';
      throw unavailable;
    }
    if (!service && (trip.ownerId || context.actor)) {
      var denied = new Error('TRIP_AUTHORITY_UNAVAILABLE');
      denied.localWriteOutcome = 'NOT_WRITTEN';
      throw denied;
    }
    if (context.actor && options.queue !== false && typeof service?.admitQueuedTrip === 'function') {
      var admitted = service.admitQueuedTrip(copy(trip), options.delay, context.actor, context.generation);
      function verify(saved) {
        assertSaveContext(context, 'UNKNOWN', options);
        return saved;
      }
      return admitted && typeof admitted.then === 'function' ? admitted.then(verify) : verify(admitted);
    }
    if (trip.ownerId && service) {
      var previous=getTrip(trip.id,trip.ownerId,service.getLocalTripsStrict?.());
      if (financialDelta(service,previous,trip)) {
        if (!service.assertFinancialMutation) throw new Error('BUDGET_AUTHORITY_UNAVAILABLE');
        var frozen=copy(trip), baseline=copy(previous);
        return Promise.resolve(service.assertFinancialMutation(context.actor,trip.ownerId,trip.id,context.generation)).then(function(){
          assertSaveContext(context,'NOT_WRITTEN',options);
          if (!equal(baseline,getTrip(frozen.id,frozen.ownerId,service.getLocalTripsStrict?.()))) throw new Error('TRIP_FIELD_CONFLICT');
          return writeLocal(frozen);
        });
      }
    }
    return writeLocal(trip);
    function writeLocal(value) {
      if (typeof localSave === 'function') localSave.call(service,value);
      else fallbackUpsert(value);
      assertSaveContext(context,'UNKNOWN',options);
      var queueSave=options.queue!==false && service && service.queueTripSave;
      assertSaveContext(context,'UNKNOWN',options);
      if (typeof queueSave==='function') queueSave.call(service,value,options.delay);
      assertSaveContext(context,'UNKNOWN',options);
      return value;
    }
  }
  function saveTrip(trip, options) {
    if (!trip || trip.id == null) return null;
    return persistTrip(trip, options || {}, captureSaveContext());
  }

  function updateTrip(id, updater, options) {
    options = options || {};
    var context = captureSaveContext();
    assertSaveContext(context, 'NOT_WRITTEN', options);
    function apply(current) {
      var draft = copy(current);
      var next = typeof updater === 'function' ? updater(draft, current) : draft;
      if (next === false || next == null) return next;
      if (typeof next !== 'object') next = draft;
      if (next.id == null) next.id = current.id;
      if (String(next.id) !== String(current.id) || String(next.ownerId || '') !== String(current.ownerId || ''))
        throw new Error('TRIP_IDENTITY_CHANGED');
      return next;
    }
    if (context.actor && context.service?.editTripFields && options.queue !== false) {
      var owner = options.ownerId;
      if (!owner) {
        var matches = context.service.getLocalTripsStrict().filter(function (trip) { return String(trip.id) === String(id); });
        if (matches.length !== 1) return null;
        owner = matches[0].ownerId;
      }
      return context.service.editTripFields(id, String(owner || ''), context.actor, context.generation, options.delay, apply, undefined, undefined, options.archiveLineage);
    }
    var current = options.ownerId == null && (context.service || context.actor)
      ? getRouteTrip(id)
      : getTrip(id, options.ownerId ?? '');
    if (!current) return null;
    var next = apply(current);
    if (next === false) return current;
    return next ? persistTrip(next, options, context) : null;
  }

  function copy(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  function equal(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
  // Apply only the user's delta; canonical changes to untouched fields survive.
  function mergeChanges(latest, before, after) {
    if (equal(before, after)) return copy(latest);
    if (equal(latest, before) || equal(latest, after)) return copy(after);
    if (latest == null || typeof latest !== 'object' || Array.isArray(latest) !== Array.isArray(after))
      throw new Error('TRIP_FIELD_CONFLICT');
    if (before == null && after && typeof after === 'object') before = Array.isArray(after) ? [] : {};
    if (Array.isArray(before) && Array.isArray(after) && before.concat(after).every(function (item) { return item && item.id != null; })) {
      var result = copy(Array.isArray(latest) ? latest : []);
      before.forEach(function (old) {
        var changed = after.find(function (item) { return String(item.id) === String(old.id); });
        var index = result.findIndex(function (item) { return String(item.id) === String(old.id); });
        if (!changed && index >= 0) {
          if (!equal(result[index], old)) throw new Error('TRIP_FIELD_CONFLICT');
          result.splice(index, 1);
        } else if (changed && !equal(old, changed)) {
          if (index < 0) throw new Error('TRIP_FIELD_CONFLICT');
          result[index] = mergeChanges(result[index], old, changed);
        }
      });
      after.forEach(function (item) {
        if (before.some(function (old) { return String(old.id) === String(item.id); })) return;
        var concurrent = result.find(function (current) { return String(current.id) === String(item.id); });
        if (!concurrent) result.push(copy(item));
        else if (!equal(item, concurrent)) throw new Error('TRIP_FIELD_CONFLICT');
      });
      return result;
    }
    if (before && after && !Array.isArray(before) && !Array.isArray(after) && typeof before === 'object' && typeof after === 'object') {
      var result = copy(latest && typeof latest === 'object' ? latest : {});
      Array.from(new Set(Object.keys(before).concat(Object.keys(after)))).forEach(function (key) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype' || equal(before[key], after[key])) return;
        if (!Object.prototype.hasOwnProperty.call(after, key)) {
          if (Object.prototype.hasOwnProperty.call(result,key) && !equal(result[key],before[key])) throw new Error('TRIP_FIELD_CONFLICT');
          delete result[key];
        }
        else result[key] = mergeChanges(result[key], before[key], after[key]);
      });
      return result;
    }
    throw new Error('TRIP_FIELD_CONFLICT');
  }
  function clockMinute(value) {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
    return Number(value.slice(0, 2))*60 + Number(value.slice(3));
  }

  function selectedWindowIntent(windowSelection, requested, baseline, fields) {
    var selection = Object.freeze({...windowSelection});
    var before = baseline.activities || [], after = requested.activities || [], activity = after.at(-1);
    if (fields.length !== 1 || fields[0] !== 'activities' || !selection.activityId ||
        activity?.id !== selection.activityId || after.length !== before.length + 1 ||
        !equal(after.slice(0,-1), before)) throw new Error('FREE_TIME_CHANGED');
    return {selection:selection, activity:activity};
  }

  function validateSelectedWindow(intent, latest, baseline, saveContext) {
    var {selection, activity} = intent;
    var lease = saveContext.service.currentSessionLease?.(), route = window.TravelMateNext25Source?.snapshot?.();
    if (!lease || !selection.lineage || lease.lineage !== selection.lineage || lease.actor !== selection.actor ||
        lease.generation !== selection.generation || !Number.isFinite(lease.expiresAt) || lease.expiresAt <= Date.now() ||
        saveContext.actor !== selection.actor || saveContext.generation !== selection.generation ||
        selection.signal?.aborted || typeof location === 'undefined' || location.href !== selection.route ||
        route?.tripId !== selection.tripId || route?.ownerId !== selection.ownerId ||
        route?.userId !== selection.actor || route?.epoch !== selection.epoch ||
        String(latest.id) !== selection.tripId || String(latest.ownerId || '') !== selection.ownerId)
      throw new Error('ACTIVITY_CONTEXT_CHANGED');
    var duplicates = (latest.activities || []).filter(function (row) { return row.id === activity.id; });
    if (duplicates.length) {
      if (duplicates.length === 1 && equal(duplicates[0], activity)) return false;
      throw new Error('PENDING_DRAFT');
    }
    if (activity.date !== selection.date || activity.date < latest.start || activity.date > latest.end ||
        (latest.cloudRevision ?? null) !== (baseline.cloudRevision ?? null) ||
        (latest.cloudUpdatedAt ?? null) !== (baseline.cloudUpdatedAt ?? null)) throw new Error('FREE_TIME_CHANGED');
    var start = clockMinute(activity.time), end = start + activity.duration;
    var reserve = activity.scheduleMode === 'fixed' ? activity.arrivalBufferMinutes ?? 10 : 0;
    var rangeStart = clockMinute(selection.startTime), rangeEnd = clockMinute(selection.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) ||
        !Number.isSafeInteger(activity.duration) || activity.duration < 1 ||
        !Number.isFinite(reserve) || reserve < 0 || start - reserve < rangeStart || end > rangeEnd)
      throw new Error('FREE_TIME_CHANGED');
    if (activity.scheduleMode === 'window') {
      var earliest = clockMinute(activity.timeWindowStart), latestEnd = clockMinute(activity.timeWindowEnd);
      if (!Number.isFinite(earliest) || !Number.isFinite(latestEnd) ||
          earliest < rangeStart || latestEnd > rangeEnd || start < earliest || end > latestEnd)
        throw new Error('FREE_TIME_CHANGED');
    }
    var windows = window.TravelMateTripContext?.freeTimeWindowsForDate(latest,selection.date,
      {startTime:'09:00',endTime:'22:00',minimumMinutes:45,bufferMinutes:10});
    if (!windows?.some(function (gap) {
      return gap.startTime === selection.startTime && gap.endTime === selection.endTime &&
        gap.beforeId === selection.beforeId && gap.afterId === selection.afterId;
    })) throw new Error('FREE_TIME_CHANGED');
    return true;
  }

  function dayNoteMap(notes) {
    if (notes === undefined) return {};
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw new Error('INVALID_DAY_NOTE_INTENT');
    return notes;
  }

  function noteEntry(notes, date) {
    return Object.hasOwn(notes,date) ? {present:true,value:notes[date]} : {present:false};
  }

  function dayNoteChange(trip, baseline, fields, explicitDate) {
    if (!fields.includes('dayNotes')) {
      if (explicitDate !== undefined) throw new Error('INVALID_DAY_NOTE_INTENT');
      return null;
    }
    var changed = fields.filter(field=>!equal(trip[field],baseline[field]));
    if (explicitDate === undefined && (changed.length !== 1 || changed[0] !== 'dayNotes')) return null;
    if (changed.some(field=>field!=='dayNotes') || trip.dayNotes === undefined)
      throw new Error('INVALID_DAY_NOTE_INTENT');
    var before = dayNoteMap(baseline.dayNotes), after = dayNoteMap(trip.dayNotes);
    var dates = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter(date=>!equal(noteEntry(before,date),noteEntry(after,date)));
    var date = explicitDate === undefined ? dates[0] : explicitDate;
    if (dates.length > 1 || (dates.length && date !== dates[0]) || typeof date !== 'string' || !date)
      throw new Error('INVALID_DAY_NOTE_INTENT');
    var civilDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
    if (explicitDate !== undefined && !civilDate) throw new Error('INVALID_DAY_NOTE_INTENT');
    if (civilDate) {
      var stamp = Date.parse(date+'T00:00:00Z');
      if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0,10) !== date) throw new Error('INVALID_DAY_NOTE_INTENT');
    }
    var from = noteEntry(before,date), to = noteEntry(after,date);
    if (from.present && typeof from.value !== 'string' || to.present && typeof to.value !== 'string')
      throw new Error('INVALID_DAY_NOTE_INTENT');
    return {date,civilDate,from,to};
  }

  function applyDayNoteChange(current, change) {
    // Undated legacy records can carry an opaque note key. Dated trips require a civil day.
    if ((!change.civilDate && (current.start || current.end)) ||
        (current.start && change.date < current.start) || (current.end && change.date > current.end))
      throw new Error('INVALID_DAY_NOTE_INTENT');
    var notes = dayNoteMap(current.dayNotes), live = noteEntry(notes,change.date);
    if (equal(live,change.to)) return false;
    if (!equal(live,change.from)) throw new Error('TRIP_FIELD_CONFLICT');
    var next = change.to.present ? {...notes,[change.date]:change.to.value} : {...notes};
    if (!change.to.present) delete next[change.date];
    return {...current,dayNotes:next};
  }

  function itineraryChanges(trip, baseline, fields, context, day, stillCurrent, note) {
    var activities = fields.includes('activities') && !equal(trip.activities, baseline.activities);
    var dayModes = fields.includes('dayModes') && !equal(trip.dayModes, baseline.dayModes);
    if (!activities && !dayModes && !note) return null;
    if (activities) {
      assertActivityIdentity(trip.activities);
      assertActivityIdentity(baseline.activities);
    }
    if (day !== undefined) {
      var before = baseline.dayModes || {}, after = trip.dayModes || {};
      var changes = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key=>!equal(before[key],after[key]));
      if (!dayModes || activities || fields.length !== 1 || changes.length !== 1 || changes[0] !== day ||
          !/^\d{4}-\d{2}-\d{2}$/.test(day) || (Object.hasOwn(after,day) && after[day] !== 'scheduled'))
        throw new Error('INVALID_DAY_MODE_INTENT');
    }
    return Object.freeze({actor:context.actor, owner:String(baseline.ownerId || ''), id:String(baseline.id),
      generation:context.generation, lineage:context.service?.currentSessionLease?.()?.lineage,
      cloudRevision:baseline.cloudRevision, cloudUpdatedAt:baseline.cloudUpdatedAt, activities, day, stillCurrent});
  }

  function assertActivityIdentity(rows) {
    if (rows === undefined) return;
    var seen = new Set();
    if (!Array.isArray(rows) || rows.some(row=>{
      if (!row || !['string','number'].includes(typeof row.id)) return true;
      var key = String(row.id).trim();
      if (!key || seen.has(key)) return true;
      seen.add(key);
      return false;
    })) throw new Error('ITINERARY_ACTIVITY_IDENTITY_AMBIGUOUS');
  }

  function admittedActivity(row, trip) {
    return !!row && !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending &&
      (row.ownerId == null || (['string','number'].includes(typeof row.ownerId) && String(row.ownerId) === String(trip.ownerId))) &&
      (row.tripId == null || (['string','number'].includes(typeof row.tripId) && String(row.tripId) === String(trip.id)));
  }

  // The UI may be waiting for the projection lock. Check each changed target again
  // against the actual row, before merging independent, non-conflicting fields.
  function containsActivityDate(trip, date) {
    // Day counts and explicit bounds can be updated independently. Enforce both at commit.
    if (trip.start==null && trip.end==null) return true;
    function day(value) {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
      var timestamp = Date.parse(value+'T00:00:00Z');
      return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === value ? timestamp : NaN;
    }
    var when = day(date), start = day(trip.start);
    if (!Number.isFinite(when) || (trip.start!=null && !(when>=start)) ||
        (trip.end!=null && !(when<=day(trip.end)))) return false;
    if (trip.start==null || trip.days==null) return true;
    if (!['number','string'].includes(typeof trip.days)) return false;
    var days = Number(trip.days);
    return Number.isSafeInteger(days) && days>0 && (when-start)/86400000 < days;
  }

  function assertActivityTargets(current, requested, baseline) {
    function index(trip) {
      assertActivityIdentity(trip.activities);
      return new Map((trip.activities || []).map(row => [String(row.id), row]));
    }
    var latest = index(current), before = index(baseline), after = index(requested);
    for (var id of new Set([...before.keys(), ...after.keys()])) {
      var old = before.get(id), patch = after.get(id), live = latest.get(id);
      if (equal(old, patch)) continue;
      if (patch && !containsActivityDate(current, patch.date)) throw new Error('ACTIVITY_DAY_UNAVAILABLE');
      if (!id.trim() || id !== id.trim() ||
          old && (!admittedActivity(old,baseline) || !admittedActivity(live,current) || live.date !== old.date) ||
          patch && !admittedActivity(patch,requested) ||
          !old && live && !equal(live,patch)) throw new Error('TRIP_FIELD_CONFLICT');
    }
  }

  function ordinaryActivity(trip, activityId) {
    if (activityId == null || !Array.isArray(trip?.activities)) return null;
    var id = String(activityId), matches = trip.activities.filter(item=>String(item?.id ?? '').trim()===id);
    var item = id && id===id.trim() && matches.length === 1 && ['string','number'].includes(typeof matches[0].id) && String(matches[0].id)===id && matches[0];
    if (!admittedActivity(item,trip) || [item.savedPlaceId,item.linkedHotelId,item.linkedRentACarId].some(link=>link!=null && link!=='') ||
        (trip.savedPlaces || []).some(place=>place?.linkedActivityId!=null && String(place.linkedActivityId)===id))
      return null;
    return item;
  }

  function removeOrdinaryActivity(baseline, id, options, stillCurrent) {
    var context = captureSaveContext(), original = copy(baseline);
    assertSaveContext(context,'NOT_WRITTEN',options);
    var item = ordinaryActivity(original,id);
    var owner = String(original?.ownerId || ''), lease = context.service?.currentSessionLease?.();
    if (!item || !context.actor || owner!==context.actor || lease?.actor!==context.actor ||
        lease.generation!==context.generation || !lease.lineage || !context.service?.editTripFields || !stillCurrent())
      throw new Error('ACTIVITY_REMOVE_UNAVAILABLE');
    var fields = ['activities'];
    var draft = {...original,activities:original.activities.filter(record=>record!==item)};
    var intent = itineraryChanges(draft,original,fields,context,undefined,stillCurrent);
    return context.service.editTripFields(original.id,owner,context.actor,context.generation,undefined,function (current) {
      assertActivityIdentity(current.activities);
      var currentItem = ordinaryActivity(current,id);
      if (!currentItem || !equal(currentItem,item) || current.updatedAt!==original.updatedAt ||
          current.syncMutationId!==original.syncMutationId)
        throw new Error('ACTIVITY_REMOVE_STALE');
      return {...current,activities:current.activities.filter(record=>record!==currentItem)};
    },undefined,intent);
  }

  function mateRemovable(trip,id) {
    if(!trip || trip.archived || trip.archivedAt || trip.isActive===false || trip.deleted ||
       trip.deletedAt || trip.deleted_at || trip.deletePending || trip.syncConflict)return null;
    const row=ordinaryActivity(trip,id);
    if(!row)return null;
    // Removal is stricter than display: a fixed alias vetoes even an explicit flexible mode.
    const modes=[row.scheduleMode,row.timingMode,row.flexibility].map(value=>String(value??'').trim().toLowerCase());
    if(modes.some(mode=>['fixed','booked','reservation'].includes(mode)))return null;
    if(row.scheduleMode!=='flexible' || row.done || row.completed || row.completedAt ||
       row.fixed || row.isFixed || row.locked || row.fixedTime || row.status && row.status!=='planned' ||
       !containsActivityDate(trip,row.date) || typeof row.title!=='string' || !row.title.trim() ||
       Object.keys(row).some(k=>/^(linked.*|.*(?:booking|reservation|flight|hotel|transport|document|expense|receipt|place)Id)$/i.test(k) && row[k]!=null && row[k]!==''))return null;
    return row;
  }

  // Keep the inverse in this proposal only. Both operations use the itinerary projection lock.
  function mateRemoval(baseline,id,current) {
    const before=copy(baseline), item=mateRemovable(before,id), index=before.activities.indexOf(item);
    const context=captureSaveContext(), scope=captureEditScope(before), owner=before.ownerId;
    const lease=context.service?.currentSessionLease?.();
    if(!item || index<0 || !owner || context.actor!==owner || lease?.actor!==owner || !lease.lineage ||
       lease.generation!==context.generation || !scope.admitted(before) || before.syncStatus!=='synced' ||
       before.syncMutationId || before.syncConflict || before.deletePending || before.deletedAt)throw Error('STALE_VERSION');
    assertActivityIdentity(before.activities);
    const remaining=before.activities.filter(row=>row!==item);
    let phase='review', removed;
    function active(){
      const now=context.service.currentSessionLease();
      return current() && now?.actor===owner && now.generation===lease.generation && now.lineage===lease.lineage;
    }
    function check(ok){if(!ok)throw Error('STALE_VERSION');}
    async function save(undo){
      check(phase===(undo?'undoable':'confirmed'));
      phase='saving';
      const base=undo?removed:before;
      function guard(row){
        if(phase!=='saving' || !active())return false;
        // The projection lock passes its live trip before building and again before committing.
        if(row && !undo && !mateRemovable(row,id))return false;
        return scope.admitted(base) && (!row || equal(row,base));
      }
      check(guard());
      let saved;
      if(!undo){
        saved=await removeOrdinaryActivity(before,id,scope.options,guard);
      }else{
        const intent=itineraryChanges({...base,activities:before.activities},base,['activities'],context,undefined,guard);
        saved=await context.service.editTripFields(base.id,owner,owner,context.generation,undefined,row=>{
          check(guard(row) && equal(row.activities,remaining) && !row.activities.some(a=>String(a.id)===String(id)));
          const activities=row.activities.slice();
          activities.splice(index,0,copy(item));
          check(mateRemovable({...row,activities},id));
          return {...row,activities};
        },undefined,intent);
      }
      check(phase==='saving' && active() && scope.admitted(saved) && equal(saved.activities,undo?before.activities:remaining));
      removed=undo?null:copy(saved);
      phase=undo?'undone':'undoable';
      window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:before.id,activityId:id,action:undo?'restored':'removed'});
    }
    return Object.freeze({
      state:()=>phase,reset(){phase='closed';removed=null;},
      confirm(){check(phase==='review' && active() && scope.admitted(before));phase='confirmed';},
      apply:()=>save(false),undo:()=>save(true)
    });
  }

  function smartMoveIntent(move, trip, baseline, itinerary, fields) {
    if (!itinerary?.activities || fields.length !== 1 || typeof move.activityId !== 'string' ||
        !/^[a-f0-9]{64}$/.test(move.leaseProof) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(move.oldTime) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(move.newTime) || move.oldTime === move.newTime)
      throw new Error('INVALID_SMART_TRIP_MOVE');
    var target = baseline.activities.find(activity => String(activity.id) === move.activityId);
    if (!target || target.done === true || target.time !== move.oldTime ||
        !equal(trip.activities, baseline.activities.map(activity =>
          activity === target ? {...activity,time:move.newTime} : activity)))
      throw new Error('INVALID_SMART_TRIP_MOVE');
    return Object.freeze({activityId:move.activityId,oldTime:move.oldTime,newTime:move.newTime,leaseProof:move.leaseProof});
  }

  function saveTripFields(trip, baseline, fields, options) {
    options = options || {};
    var allowed = ['activities', 'savedPlaces', 'dayNotes', 'dayModes', 'planInitialized', 'budget', 'budgetFx', 'budgetUnlimited', 'budgetSpecified', 'expenses', 'budgetCategories', 'memories', 'photoAlbumUrl', 'currencyFee', 'secondaryCurrency'];
    if (!Array.isArray(fields) || fields.some(function (field) { return allowed.indexOf(field) < 0; })) throw new Error('INVALID_TRIP_FIELD');
    if (fields.indexOf('budgetSpecified') !== -1 && trip && Object.prototype.hasOwnProperty.call(trip, 'budgetSpecified') && typeof trip.budgetSpecified !== 'boolean') throw new Error('INVALID_TRIP_FIELD');
    if (!trip || !baseline || String(trip.id) !== String(baseline.id) || String(trip.ownerId || '') !== String(baseline.ownerId || '')) return null;
    if (options.userId === undefined || String(options.userId) !== String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '')) return null;
    function assertBudgetWriteCurrent() {
      if (options.budgetWriteCurrent !== undefined && (typeof options.budgetWriteCurrent !== 'function' || options.budgetWriteCurrent() !== true)) {
        var error = new Error('BUDGET_QUOTE_RETIRED'); error.localWriteOutcome = 'NOT_WRITTEN'; throw error;
      }
    }
    assertBudgetWriteCurrent();
    var saveContext = captureSaveContext();
    assertSaveContext(saveContext, 'NOT_WRITTEN', options);
    var requestedTrip = copy(trip), originalTrip = copy(baseline), requestedFields = fields.slice();
    var note = dayNoteChange(requestedTrip, originalTrip, requestedFields, options.dayNoteDate);
    if (note && (!saveContext.actor || !saveContext.service?.editTripFields || options.queue === false))
      throw new Error('ITINERARY_AUTHORITY_UNAVAILABLE');
    var itinerary = itineraryChanges(requestedTrip, originalTrip, requestedFields, saveContext,
      options.itineraryDay, options.itineraryCurrent, note);
    var selectedWindow = options.selectedWindow == null ? null :
      selectedWindowIntent(options.selectedWindow, requestedTrip, originalTrip, requestedFields);
    if (selectedWindow && (!saveContext.actor || !saveContext.service?.editTripFields || options.queue === false))
      throw new Error('FREE_TIME_SAVE_UNAVAILABLE');
    if (options.smartTripMove) {
      if (!saveContext.actor || !saveContext.service?.editTripFields || options.queue === false)
        throw new Error('ITINERARY_AUTHORITY_UNAVAILABLE');
      var smartTripMove = smartMoveIntent(options.smartTripMove,requestedTrip,originalTrip,itinerary,requestedFields);
      itinerary = Object.freeze({...itinerary,smartTripMove});
    }
    if (itinerary?.activities && !selectedWindow && requestedFields.length === 1 &&
        Array.isArray(requestedTrip.activities)) {
      var previousActivities = originalTrip.activities || [];
      var added = requestedTrip.activities.at(-1);
      if (added && requestedTrip.activities.length === previousActivities.length + 1 &&
          previousActivities.every((item,index) => equal(item,requestedTrip.activities[index])) &&
          ordinaryActivity(requestedTrip,added.id))
        itinerary = Object.freeze({...itinerary,ordinaryAppend:true});
    }
    var financial = requestedFields.some(function (key) {
      if (equal(originalTrip[key],requestedTrip[key])) return false;
      return financialDelta(saveContext.service,{[key]:originalTrip[key]},{[key]:requestedTrip[key]});
    });
    if (financial && (trip.ownerId || saveContext.actor)) {
      if (!saveContext.service?.assertFinancialMutation) throw new Error('BUDGET_AUTHORITY_UNAVAILABLE');
      return Promise.resolve(saveContext.service.assertFinancialMutation(saveContext.actor,trip.ownerId,trip.id,saveContext.generation)).then(function(){
        assertSaveContext(saveContext,'NOT_WRITTEN',options);
        return saveFields();
      });
    }
    return saveFields();
    function saveFields() {
      assertBudgetWriteCurrent();
      if (saveContext.actor && saveContext.service?.editTripFields && options.queue !== false) {
        var refresh = itinerary?.ordinaryAppend ?
          saveContext.service.refreshAcknowledgedActivityAppend?.(originalTrip,itinerary) : null;
        if (refresh) return Promise.resolve(refresh).then(function(ready) {
          assertSaveContext(saveContext,'NOT_WRITTEN',options);
          if (!ready) throw new Error('ITINERARY_AUTHORITY_UNAVAILABLE');
          return applyFieldsUnderLock();
        });
        return applyFieldsUnderLock();
      }
      if (options.budgetWriteCurrent && saveContext.actor) { var denied = new Error('BUDGET_AUTHORITY_UNAVAILABLE'); denied.localWriteOutcome = 'NOT_WRITTEN'; throw denied; }
      if (itinerary && saveContext.actor && saveContext.service?.currentSessionLease)
        throw new Error('ITINERARY_AUTHORITY_UNAVAILABLE');
      var strictRows = saveContext.service?.getLocalTripsStrict?.();
      var current = getTrip(originalTrip.id, originalTrip.ownerId, strictRows);
      assertSaveContext(saveContext, 'NOT_WRITTEN', options);
      if (!current || String(current.ownerId || '') !== String(originalTrip.ownerId || '')) return null;
      var next = applyTripFields(current, requestedTrip, originalTrip, requestedFields);
      if (next !== false) return persistTrip(next, options, saveContext);
      if (requestedFields.length===1 && requestedFields[0]==='activities') options.onActivitiesUnchanged?.();
      return copy(current);
    }
    function applyFieldsUnderLock() {
        // Freeze the intended delta before permission and lock acquisition can suspend.
        // Only the merge under the lock knows if another tab already applied our intent.
        var unchanged=false;
        var result=saveContext.service.editTripFields(originalTrip.id, String(originalTrip.ownerId || ''), saveContext.actor,
          saveContext.generation, options.delay, function (current) {
            if (itinerary?.activities) assertActivityIdentity(current.activities);
            if (selectedWindow && !validateSelectedWindow(selectedWindow,current,originalTrip,saveContext)) {
              unchanged=true;
              return false;
            }
            if (note) return applyDayNoteChange(current,note);
            var next = applyTripFields(current, requestedTrip, originalTrip, requestedFields);
            unchanged=next===false || Boolean(itinerary && equal(next,current));
            return unchanged ? false : next;
          }, undefined, itinerary, undefined, options.budgetWriteCurrent);
        if (requestedFields.length!==1 || requestedFields[0]!=='activities' || !options.onActivitiesUnchanged) return result;
        function finish(saved) {
          if (unchanged) options.onActivitiesUnchanged();
          return saved;
        }
        return result?.then ? result.then(finish) : finish(result);
    }
  }

  function applyTripFields(current, trip, baseline, fields) {
    var next = copy(current), changed = false;
    fields.forEach(function (field) {
      if (equal(baseline[field], trip[field])) return;
      if (field === 'activities') assertActivityTargets(current,trip,baseline);
      changed = true;
      if (!Object.prototype.hasOwnProperty.call(trip, field)) {
        if (Object.prototype.hasOwnProperty.call(current, field) && !equal(current[field], baseline[field]))
          throw new Error('TRIP_FIELD_CONFLICT');
        delete next[field];
      } else next[field] = mergeChanges(current[field], baseline[field], trip[field]);
    });
    return changed ? next : false;
  }

  function saveOwnedBudgetSettings(baseline, changes, options, stillCurrent) {
    var context = captureSaveContext();
    assertSaveContext(context,'NOT_WRITTEN',options);
    if (!baseline || !context.actor || String(baseline.ownerId || '') !== context.actor ||
        !context.service?.editOwnedBudgetSettings || typeof stillCurrent !== 'function')
      throw new Error('BUDGET_AUTHORITY_UNAVAILABLE');
    return context.service.editOwnedBudgetSettings(baseline,changes,context.actor,context.generation,function () {
      assertSaveContext(context,'NOT_WRITTEN',options);
      return stillCurrent();
    });
  }

  function commitOwnedExpenses(trip, baseline, binding) {
    var service = cloud();
    if (!service || typeof service.commitOwnedExpenses !== 'function') throw new Error('EXPENSE_WRITE_UNAVAILABLE');
    if (!trip || !baseline || !binding || !Array.isArray(trip.expenses)) throw new Error('INVALID_EXPENSE_WRITE');
    return service.commitOwnedExpenses(trip, baseline, binding);
  }

  function removeTrip(id, ownerId) {
    var service = cloud();
    if (service && typeof service.removeLocalTrip === 'function') return service.removeLocalTrip(id, ownerId);
    var list = fallbackTrips().filter(function (trip) {
      return !sameTrip(trip, id, ownerId);
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: list }));
    return list;
  }

  function conflicts() {
    return trips().filter(function (trip) {
      return trip && String(trip.syncStatus || '') === 'conflict';
    });
  }

  function resolveConflict(id, strategy, ownerId) {
    var service = cloud();
    if (!service || typeof service.resolveTripConflict !== 'function') {
      return Promise.reject(new Error('SYNC_CONFLICT_RESOLUTION_UNAVAILABLE'));
    }
    return service.resolveTripConflict(id, ownerId, strategy);
  }

  window.TravelMateTripStore = Object.freeze({
    getTrips: trips,
    captureEditScope: captureEditScope,
    getTrip: getTrip,
    getRouteTrip: getRouteTrip,
    mateNotesForTrip: mateNotesForTrip,
    saveTrip: saveTrip,
    updateTrip: updateTrip,
    saveTripFields: saveTripFields,
    containsActivityDate: containsActivityDate,
    ordinaryActivity: ordinaryActivity,
    mateRemovable, mateRemoval,
    removeOrdinaryActivity: removeOrdinaryActivity,
    saveOwnedBudgetSettings: saveOwnedBudgetSettings,
    commitOwnedExpenses: commitOwnedExpenses,
    removeTrip: removeTrip,
    getConflicts: conflicts,
    resolveConflict: resolveConflict
  });
})();
