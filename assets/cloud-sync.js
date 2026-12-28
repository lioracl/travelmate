(function () {
  'use strict';

  if (typeof window === 'undefined' && typeof module === 'object' && module.exports) {
    module.exports = { openSyncCandidate, openIsolatedTripSync, projectSharedItinerary, decodeFinancialRow, readFinancialTripRows, createProjectionGuard, projectCachedTrip };
    return;
  }

  function projectSharedItinerary(trip) {
    function scalars(record, fields) {
      var copy = {};
      for (var key of fields.split(' ')) {
        var value = record?.[key];
        if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) copy[key] = value;
      }
      return copy;
    }
    var view = scalars(trip,'id ownerId name title city country destination start end days type description travelers travelerCount adults children pace interests travelStyle tripStyle activityDensity transportPreference isActive archived archivedAt createdAt updatedAt image imageUrl heroImage heroImageUrl timezone coverImage color scheduleMode');
    for (var name of 'activities savedPlaces memories transport flights lodging hotels accommodations bookings itinerary'.split(' ')) {
      if (Array.isArray(trip[name])) view[name] = trip[name].map(item => scalars(item,'id name title description note date localDate startDate endDate time endTime done duration category address locationName lat lon lng latitude longitude image imageUrl type kind city country order dayIndex scheduleMode travelMode transportMode travelMinutesBefore transitionMinutes travelMinutes arrivalBufferMinutes status location'));
    }
    if (trip.dayNotes && typeof trip.dayNotes === 'object') {
      view.dayNotes = Object.fromEntries(Object.entries(trip.dayNotes).filter(([key,value]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'string'));
    }
    return view;
  }

  function decodeFinancialRow(row, personal) {
    // A legacy owner document is business data, not a local write or deletion ticket.
    // Preserve key order on a no-op refresh and never mutate the response.
    if (personal) {
      personal = stripTransientSyncState({...personal}, true);
      delete personal.deleted_at;
    }
    // The general transport never supplies money, even when an older row has a numeric default.
    var trip = { ...projectSharedItinerary(row.payload || {}), ...(personal || {}),
      id:String(row.id), ownerId:String(row.user_id), country:row.country, city:row.city,
      start:row.start_date, end:row.end_date, days:row.days, type:row.trip_type,
      cloudUpdatedAt:row.updated_at, cloudRevision:row.revision, deletedAt:null, syncStatus:'synced'
    };
    // Keep a complete owner snapshot byte-stable on a no-op refresh. Adding
    // deletedAt:null or reordering keys would invalidate local signatures.
    if (personal && !Object.hasOwn(personal,'deletedAt') && !personal.deleted_at &&
        !personal.deletePending && !personal.syncMutationId && !personal.syncConflict &&
        Object.keys(trip).every(key => key === 'deletedAt' ||
          Object.hasOwn(personal,key) && Object.is(personal[key],trip[key]))) return {...personal};
    return trip;
  }

  async function readFinancialTripRows(client, actor, current, owner, id, observe, retired) {
    var result = [], after = null, seen = new Set();
    function check() { if (!actor || !current()) throw new Error('AUTH_CONTEXT_CHANGED'); }
    do {
      check();
      var args = {p_owner_id:owner || null, p_trip_id:id == null ? null : String(id)};
      if (after) { args.p_after_owner = after.user_id; args.p_after_trip = after.id; }
      var page = await client.rpc('wp_a_trip_rows',args);
      check();
      if (page.error) throw page.error;
      if (!Array.isArray(page.data) || (id != null && page.data.length > 1)) throw new Error('TRIP_PROJECTION_INVALID');
      if (!page.data.length) break;
      for (var row of page.data) {
        if (!row?.id || !row.user_id || row.deleted_at || !Number.isSafeInteger(row.revision) || row.revision < 1 ||
            !Number.isFinite(Date.parse(row.updated_at)) || !row.payload || Array.isArray(row.payload) ||
            typeof row.payload !== 'object' || owner && owner !== row.user_id || id != null && String(id) !== row.id ||
            seen.has(JSON.stringify([row.user_id,row.id]))) throw new Error('TRIP_PROJECTION_INVALID');
        seen.add(JSON.stringify([row.user_id,row.id]));
        after = row;
        if (retired?.(row)) continue;
        var personal = null;
        if (row.user_id === actor) {
          var money = await client.rpc('wp_a_owner_projection',{p_owner_id:actor,p_trip_id:row.id});
          check();
          if (retired?.(row)) continue;
          if (money.error) throw money.error;
          if (money.data?.revision !== row.revision) throw new Error('FINANCIAL_REVISION_CHANGED');
          var proof = money.data;
          if (proof.owner_id !== actor || proof.trip_id !== row.id ||
              !['available','held'].includes(proof.state)) throw new Error('FINANCIAL_PROJECTION_INVALID');
          if (proof.state === 'available') {
            if (!proof.document || Array.isArray(proof.document) || typeof proof.document !== 'object' ||
                Object.hasOwn(proof.document,'ownerId') && proof.document.ownerId !== actor ||
                Object.hasOwn(proof.document,'id') && proof.document.id !== row.id)
              throw new Error('FINANCIAL_PROJECTION_INVALID');
            personal = proof.document;
          } else if (proof.document !== null) throw new Error('FINANCIAL_PROJECTION_INVALID');
          if (observe) observe(row,proof.state,personal);
        } else if (observe) observe(row,'member');
        result.push(decodeFinancialRow(row,personal));
      }
    } while (id == null);
    return result;
  }

  // The caller supplies only a session-bound versioned transport in a disposable cohort.
  function openIsolatedTripSync(store, rpcForSession) {
    async function dispatch(mutationId, retryAttemptId = null) {
      store.verify();
      const rpc = rpcForSession(store.ref);
      if (typeof rpc !== 'function') throw new Error('VERSIONED_RPC_UNAVAILABLE');
      const ticket = await store.prepare(mutationId,retryAttemptId);
      store.verify();
      if (ticket.status !== 'PREPARED') return ticket;
      const deleting = ticket.kind === 'delete';
      const args = {p_owner_id:store.ref.ownerId, p_trip_id:store.ref.tripId,
        p_expected_revision:ticket.baseRevision, p_expected_updated_at:null, p_mutation_id:ticket.mutationId};
      if (!deleting) args.p_trip = ticket.payload;
      let response;
      try {
        response = await rpc(deleting ? 'delete_travel_trip' : 'save_travel_trip',args);
      } catch {
        await store.uncertain(ticket);
        throw new Error('RPC_UNCONFIRMED');
      }
      store.verify();
      const rows = Array.isArray(response?.data) ? response.data : [response?.data];
      const proof = rows[0];
      if (!response?.error && rows.length === 1 && proof?.result_status === 'conflict' &&
          Number.isSafeInteger(proof.result_revision) && proof.result_revision >= 0) {
        await store.conflict(ticket,proof.result_revision);
        throw new Error('TRIP_CONFLICT');
      }
      if (response?.error || rows.length !== 1 || proof?.result_status !== (deleting ? 'deleted' : 'saved') ||
          proof.result_revision !== ticket.baseRevision + 1) {
        await store.uncertain(ticket);
        throw new Error(proof?.result_status === 'conflict' ? 'TRIP_CONFLICT' : 'RPC_UNCONFIRMED');
      }
      return store.acknowledge({...ticket,cloudRevision:proof.result_revision});
    }
    return Object.freeze({dispatch:mutationId => dispatch(mutationId), retry:(mutationId,attemptId) => {
      if (typeof attemptId !== 'string' || !attemptId) throw new Error('INVALID_RETRY');
      return dispatch(mutationId,attemptId);
    }});
  }

  // rpcForSession must return a transport bound to this exact SDK session.
  // No implicit client lookup, table fallback, UI event or scheduled network work.
  function openSyncCandidate(store, rpcForSession) {
    async function retry(receipt, current) {
      const context = store.identity();
      const ref = Object.freeze(Object.assign({}, receipt));
      const rpc = rpcForSession && rpcForSession(context);
      const prepared = await store.prepare(context, ref, current, typeof rpc === 'function');
      if (current && current() !== true) throw new Error('CREATION_STALE');
      store.verify(context);
      const { confirmed, intent } = prepared.value;
      if (confirmed) return { value: confirmed, projection: prepared.projection };
      const deleting = intent.kind === 'delete';
      const args = { p_owner_id: ref.ownerId, p_trip_id: ref.id,
        p_expected_revision: intent.base, p_expected_updated_at: null, p_mutation_id: ref.mutationId };
      if (!deleting) args.p_trip = intent.payload;
      const result = await rpc(deleting ? 'delete_travel_trip' : 'save_travel_trip', args);
      store.verify(context);
      if (!result || result.error) throw new Error('RPC_UNCONFIRMED');
      const rows = Array.isArray(result.data) ? result.data : [result.data];
      const reply = rows[0];
      if (rows.length !== 1 || !reply || reply.result_status !== (deleting ? 'deleted' : 'saved'))
        throw new Error(reply && reply.result_status === 'conflict' ? 'TRIP_CONFLICT' : 'RPC_UNCONFIRMED');
      return store.acknowledge(context, ref, reply.result_revision);
    }
    return Object.freeze({ retry });
  }



  var STORAGE_KEY = 'travelmate-trips';
  var ACTIVE_USER_KEY = 'travelmate-active-user';
  var USER_STORAGE_PREFIX = 'travelmate-trips-user:';
  var DESTINATION_FAVORITES_PREFIX = 'travelmate-destination-favorites:v1:';
  var DESTINATION_FAVORITES_IDS = ['tokyo', 'santorini', 'rome', 'paris', 'phuket', 'new-york'];
  var SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.110.7/dist/umd/supabase.min.js';
  var SUPABASE_SRI = 'sha384-BmlQlKlDvXvKoxkn5OQuUo/aJQCTXeB+Kls6EccBmG4Kf8AXvp89RtO9MtPxP/r5';
  var WRITE_TIMEOUT_MS = Number(window.TRAVELMATE_CLOUD_WRITE_TIMEOUT_MS) || 15000;
  var saveTimers = new Map();
  var saveChains = new Map();
  var activeSaves = new Map();
  // In-memory provenance for edits this document admitted. It does not confer account or trip access.
  var admittedHeads = new Map();
  var activityAppendAcks = new Map();
  var witnessChannel = null;
  var syncGenerations = new Map();
  var lastSaveTime = 0;
  var fullSyncPromises = new Map();
  var ownerProjectionGuard = createProjectionGuard(function (checking) {
    // No identity or grant in the signal. Consumers must re-read scoped proof.
    window.dispatchEvent(new CustomEvent('travelmate:trip-finance-authority-changed', {detail:{checking:checking===true}}));
  });
  var itineraryReads = new Map();
  var budgetAckReads = new Map();
  var publishingBudget = null;
  var deletedTripIds = new Set();

  var authGeneration = 0;
  // V1 SDK identity and the local trip projection are separate facts. A failed
  // partition switch must never make the previous account's active copy readable.
  var sdkIdentityKnown = false, sdkUserId = '', sdkPreviousUserId = '', storageReady = false;
  var unavailableAnnouncedGeneration = -1;
  // Internal harness opt-in only. Production pages do not load or enable V2.
  var authV2Enabled = window.__TRAVELMATE_AUTH_V2_TEST_ONLY__ === true;
  var authV2Promise = null, authV2User = '', authV2Generation = -1;
  var authV2Callbacks = new Set();
  var leaseObservers = new Set(), observedLease = null, publishedLease = null;
  var leaseObservation = 0, brokerLeaseRevision = -1;

  function readLeaseClaims(session) {
    try {
      var payload = String(session?.access_token || '').split('.')[1];
      var claims = JSON.parse(window.atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
      var actor = session?.user?.id, until = Math.min(claims.exp, session.expires_at) * 1000;
      if (typeof actor !== 'string' || !actor || claims.sub !== actor ||
          typeof claims.session_id !== 'string' || !claims.session_id ||
          !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
          !Number.isFinite(until) || claims.exp <= claims.iat) return null;
      return {actor:actor, id:claims.session_id, issued:claims.iat, until:until};
    } catch (_) { return null; }
  }

  function currentSessionLease() {
    try {
      return publishedLease && publishedLease.expiresAt > Date.now() &&
        publishedLease.generation === authGeneration && publishedLease.actor === activeUserId() &&
        (authV2Enabled || storageReady && sdkUserId === publishedLease.actor) ? publishedLease : null;
    } catch (_) { return null; }
  }

  function publishLease(lease) {
    if (publishedLease === lease) return;
    publishedLease = lease;
    leaseObservers.forEach(function (observer) { try { observer(); } catch (_) {} });
  }

  // The projected account can lag a trusted SDK notification while the
  // active trip lock is busy. Revoke presentation synchronously, without
  // publishing identity, session identifiers or storage from either account.
  var expenseLease=null;
  function retireFinancialContext(){
    expenseLease=null;
    expenseChoices=new WeakMap();
    window.dispatchEvent(new CustomEvent('travelmate:financial-context-retired'));
  }

  // A peer can switch the local account partition without a local SDK callback.
  // A native storage change can only retire financial UI, never admit an identity.
  if (!authV2Enabled) window.addEventListener?.('storage', function (event) {
    if (!event.isTrusted || (event.key !== ACTIVE_USER_KEY && event.key !== null)) return;
    try {
      if (event.storageArea !== localStorage) return;
      if (event.key !== null && sdkIdentityKnown && sdkUserId &&
          event.newValue === sdkUserId && projectedUserId() === sdkUserId) return;
    } catch (_) { /* An unreadable account marker cannot keep an old view active. */ }
    retireFinancialContext();
  });

  function checkFinancialTransition(event,session){
    var next=readLeaseClaims(session);
    function changed(previous){
      return previous && (!next || next.until<=Date.now() ||
        next.actor!==previous.actor || next.id!==previous.id);
    }
    if (event==='SIGNED_OUT' || changed(expenseLease) || changed(observedLease))
      retireFinancialContext();
  }

  function observeSessionLease(event, session) {
    var next = event === 'SIGNED_OUT' ? null : readLeaseClaims(session);
    var previous = observedLease, same = next && previous && previous.actor === next.actor &&
      previous.id === next.id && previous.generation === authGeneration;
    if (same && next.issued < previous.issued) return 0;
    var ticket = ++leaseObservation;
    if (!next || next.until <= Date.now() || event === 'TOKEN_REFRESHED' && !same) {
      observedLease = null;
      publishLease(null);
      return ticket;
    }
    // Consumers receive an in-memory identity, never the JWT or session ID.
    var lineage = same ? previous.publicLease.lineage : Object.freeze({});
    var expiry = same && next.issued === previous.issued ?
      Math.min(next.until, previous.publicLease.expiresAt) : next.until;
    if (same && expiry === previous.publicLease.expiresAt) next.publicLease = previous.publicLease;
    else next.publicLease = Object.freeze({actor:next.actor, generation:authGeneration, lineage:lineage, expiresAt:expiry});
    next.generation = authGeneration;
    observedLease = next;
    if (!same) publishLease(null);
    else if (publishedLease && expiry < publishedLease.expiresAt) publishLease(next.publicLease);
    return ticket;
  }

  function finishSessionLease(ticket) {
    var lease = observedLease?.publicLease;
    if (!ticket || ticket !== leaseObservation || !lease || authGeneration !== lease.generation) return;
    try {
      if (activeUserId() === lease.actor && (authV2Enabled || storageReady) && Date.now() < lease.expiresAt) {
        publishLease(lease);
        return;
      }
    } catch (_) {}
    publishLease(null);
  }
  function projectV2(event, session, metadata) {
    var user = String(session && session.user && session.user.id || '');
    var generation = metadata.identityGeneration;
    if (generation !== authV2Generation) {
      var previous = authV2User;
      authV2User = user; authV2Generation = generation; authGeneration += 1;
      if (previous || expenseLease) retireFinancialContext();
      saveTimers.forEach(function (timer) { clearTimeout(timer); });
      saveTimers.clear(); saveChains.clear(); clearPendingHeads(); fullSyncPromises.clear(); ownerProjectionGuard.reset();
      window.dispatchEvent(new CustomEvent('travelmate:account-context-changed', {
        detail: { previousUserId: previous || null, userId: user || null, generation: authGeneration, trips: visibleTrips(getLocalTrips()) }
      }));
    }
    if (Number.isSafeInteger(metadata.revision) && metadata.revision > brokerLeaseRevision) {
      brokerLeaseRevision = metadata.revision;
      checkFinancialTransition(event,session);
      finishSessionLease(observeSessionLease(event, session));
    }
    authV2Callbacks.forEach(function (callback) { try { callback(event, session); } catch (_) {} });
  }
  function getBroker() {
    if (!authV2Enabled) return Promise.reject(new Error('AUTH_V2_DISABLED'));
    if (!authV2Promise) authV2Promise = Promise.resolve().then(async function () {
      if (!window.TravelMateAuthV2 || !window.TravelMateAuthV2Store) throw new Error('AUTH_V2_UNAVAILABLE');
      var library = await loadLibrary(), config = window.TRAVELMATE_SUPABASE;
      if (!config || !config.url || !config.publishableKey) throw new Error('SUPABASE_NOT_CONFIGURED');
      var broker = window.TravelMateAuthV2.create({
        store: window.TravelMateAuthV2Store.create({ indexedDB: window.indexedDB }),
        createClient: library.createClient, url: config.url, key: config.publishableKey,
        BroadcastChannel: window.BroadcastChannel, allowInitialize: true
      });
      broker.subscribe(projectV2);
      var record = await broker.ready();
      projectV2('INITIAL_SESSION', record.status === 'CURRENT' ? record.session : null, { identityGeneration: record.generation, revision: record.revision });
      window.addEventListener('focus', function () { broker.reconcile().catch(function () {}); });
      return broker;
    });
    return authV2Promise;
  }
  async function getProfileClient(owner) {
    if (!authV2Enabled) return getClient();
    var broker = await getBroker(), session = await broker.getSession();
    if (!session || !session.user || owner && String(owner) !== String(session.user.id)) throw authContextError();
    return broker.getOwnerClient(session.user.id, session);
  }
  function loadLibrary() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    if (window.travelMateSupabaseLoader) return window.travelMateSupabaseLoader;
    window.travelMateSupabaseLoader = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = SUPABASE_CDN;
      script.integrity = SUPABASE_SRI;
      script.crossOrigin = 'anonymous';
      script.onload = function () { resolve(window.supabase); };
      script.onerror = function () { script.remove(); reject(new Error('SUPABASE_LIBRARY_FAILED')); };
      document.head.appendChild(script);
    }).catch(function (error) {
      window.travelMateSupabaseLoader = null;
      throw error;
    });
    return window.travelMateSupabaseLoader;
  }

  function getClient() {
    if (authV2Enabled) return getBroker().then(function (broker) { return broker.getDataClient(); });
    if (window.__travelMateSupabaseClient) return Promise.resolve(window.__travelMateSupabaseClient);
    return loadLibrary().then(function (library) {
      if (window.__travelMateSupabaseClient) return window.__travelMateSupabaseClient;
      var config = window.TRAVELMATE_SUPABASE;
      if (!config || !config.url || !config.publishableKey) throw new Error('SUPABASE_NOT_CONFIGURED');
      window.__travelMateSupabaseClient = library.createClient(config.url, config.publishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      return window.__travelMateSupabaseClient;
    });
  }

  function localStorageFailure(error, code, outcome) {
    var failure = new Error(code);
    failure.code = code;
    failure.cause = error;
    if (outcome) failure.localWriteOutcome = outcome;
    return failure;
  }

  function readTripListStrict(key) {
    var raw;
    try { raw = localStorage.getItem(key); }
    catch (error) { throw localStorageFailure(error, 'LOCAL_CACHE_UNAVAILABLE'); }
    if (raw == null) return [];
    var value;
    try { value = JSON.parse(raw); }
    catch (error) { throw localStorageFailure(error, 'LOCAL_CACHE_INVALID'); }
    if (!Array.isArray(value)) throw localStorageFailure(null, 'LOCAL_CACHE_INVALID');
    return value;
  }

  function isDepartedOwnerCopy(trip, actor) {
    if (!trip || !trip.ownerId || String(trip.ownerId) === actor) return false;
    // Shared trips may have a different owner. A failed account switch is
    // identified by the departing account's own retained copy, not ownerId alone.
    var id = tripIdentity(trip, actor);
    var currentBackup = actor ? readTripListStrict(USER_STORAGE_PREFIX + actor) : [];
    if (currentBackup.some(function (item) { return tripIdentity(item, actor) === id; })) return false;
    return readTripListStrict(USER_STORAGE_PREFIX + String(trip.ownerId)).some(function (item) {
      return tripIdentity(item, trip.ownerId) === id;
    });
  }

  function getLocalTripsStrict() {
    if (authV2Enabled) return authV2User ? readTripListStrict(USER_STORAGE_PREFIX + authV2User) : [];
    if (sdkIdentityKnown && (!storageReady || projectedUserId() !== sdkUserId))
      throw localStorageFailure(null, 'LOCAL_CACHE_UNAVAILABLE');
    var trips = readTripListStrict(STORAGE_KEY);
    var projected = projectedUserId();
    if (hasLegacyCloudIntent(projected)) throw legacyCloudResolutionPending();
    if (projected && trips.some(function (trip) { return isDepartedOwnerCopy(trip, projected); }))
      throw localStorageFailure(null, 'LOCAL_CACHE_INVALID');
    if (sdkIdentityKnown && projected) {
      // A legacy tab may replace one pending copy after this session was admitted.
      mergeActiveTripsWithBackup(trips, readTripListStrict(USER_STORAGE_PREFIX + projected), projected);
    }
    return trips;
  }

  function getLocalTrips() {
    try { return getLocalTripsStrict(); }
    catch (error) {
      // Keep the display API array-shaped while allowing mutation consumers to fail closed.
      var unavailable = [];
      Object.defineProperty(unavailable, 'readFailure', { value: error });
      return unavailable;
    }
  }

  function setLocalTrips(trips) {
    if (authV2Enabled) {
      if (authV2User) localStorage.setItem(USER_STORAGE_PREFIX + authV2User, JSON.stringify(trips));
      window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(trips) }));
      return;
    }
    if (sdkIdentityKnown && (!storageReady || projectedUserId() !== sdkUserId))
      throw localStorageFailure(null, 'LOCAL_CACHE_UNAVAILABLE');
    var projected = projectedUserId();
    getLocalTripsStrict();
    if (projected && trips.some(function (trip) { return isDepartedOwnerCopy(trip, projected); }))
      throw localStorageFailure(null, 'LOCAL_CACHE_INVALID');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
    var activeUser = localStorage.getItem(ACTIVE_USER_KEY) || '';
    if (activeUser) localStorage.setItem(USER_STORAGE_PREFIX + activeUser, JSON.stringify(trips));
    window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(trips) }));
  }

  // Callers that derive a mutation from local state stage their reads first, then
  // publish only after both required copies can be read back for the same account.
  function commitLocalCopies(activeTrips, backupTrips, expectedOwner, deferUpdateEvent) {
    if (activeUserId() !== expectedOwner) throw authContextError();
    if (authV2Enabled) {
      if (!expectedOwner) throw authContextError();
      var v2Key = USER_STORAGE_PREFIX + expectedOwner;
      var v2Payload = JSON.stringify(backupTrips);
      if (localStorage.getItem(v2Key) !== v2Payload) localStorage.setItem(v2Key, v2Payload);
      if (localStorage.getItem(v2Key) !== v2Payload || activeUserId() !== expectedOwner)
        throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
      if (!deferUpdateEvent) window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(backupTrips) }));
      return backupTrips;
    }
    var activePayload = JSON.stringify(activeTrips);
    var backupKey = expectedOwner ? USER_STORAGE_PREFIX + expectedOwner : '';
    var backupPayload = backupKey ? JSON.stringify(backupTrips) : '';
    var priorActive = localStorage.getItem(STORAGE_KEY);
    var priorBackup = backupKey ? localStorage.getItem(backupKey) : '';
    if (priorActive !== activePayload) localStorage.setItem(STORAGE_KEY, activePayload);
    if (activeUserId() !== expectedOwner) throw authContextError();
    if (backupKey && priorBackup !== backupPayload) localStorage.setItem(backupKey, backupPayload);
    if (localStorage.getItem(STORAGE_KEY) !== activePayload ||
        backupKey && localStorage.getItem(backupKey) !== backupPayload ||
        activeUserId() !== expectedOwner) throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
    if (!deferUpdateEvent) window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(activeTrips) }));
    return activeTrips;
  }

  function readTripList(key) {
    try {
      var value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (error) {
      return [];
    }
  }

  function tripIdentity(trip, fallbackOwnerId) {
    var ownerId = String(trip && trip.ownerId || fallbackOwnerId || '');
    return ownerId + ':' + String(trip && trip.id || '');
  }

  function saveIdentity(trip) {
    return String(trip && trip.id || '');
  }

  function currentSyncGeneration(trip, fallbackOwnerId) {
    return Number(syncGenerations.get(tripIdentity(trip, fallbackOwnerId)) || 0);
  }

  function stampSyncGeneration(snapshot, fallbackOwnerId) {
    Object.defineProperty(snapshot, '__syncGeneration', {
      value: currentSyncGeneration(snapshot, fallbackOwnerId),
      enumerable: false,
      configurable: true
    });
    return snapshot;
  }

  function isStaleSyncSnapshot(snapshot, fallbackOwnerId) {
    return Boolean(snapshot && typeof snapshot.__syncGeneration === 'number'
      && snapshot.__syncGeneration !== currentSyncGeneration(snapshot, fallbackOwnerId));
  }

  function invalidatePendingTripSync(trip, fallbackOwnerId) {
    var key = tripIdentity(trip, fallbackOwnerId);
    syncGenerations.set(key, currentSyncGeneration(trip, fallbackOwnerId) + 1);
    clearTimeout(saveTimers.get(key));
    saveTimers.delete(key);
    saveChains.delete(key);
  }

  function deletionIdentity(trip, fallbackOwnerId) {
    var ownerId = typeof trip === 'object' && trip ? trip.ownerId : fallbackOwnerId;
    var tripId = typeof trip === 'object' && trip ? trip.id : trip;
    return String(ownerId || fallbackOwnerId || activeUserId() || '') + ':' + String(tripId || '');
  }

  function projectedUserId() {
    return String(localStorage.getItem(ACTIVE_USER_KEY) || '');
  }

  function activeUserId() {
    if (authV2Enabled) return authV2User;
    if (!sdkIdentityKnown) return projectedUserId();
    // The marker is not Auth authority, but a disagreement retires work that
    // captured the old account while a new partition is being established.
    if (storageReady) {
      try { if (projectedUserId() !== sdkUserId) return ''; }
      catch (error) { return ''; }
    }
    return sdkUserId;
  }

  function localStorageStatus() {
    if (authV2Enabled) return { state: 'READY', userId: authV2User };
    return { state: !sdkIdentityKnown || storageReady && activeUserId() === sdkUserId ? 'READY' : 'UNAVAILABLE', userId: sdkIdentityKnown ? sdkUserId : activeUserId(), generation: authGeneration };
  }
  // A destination preference is neither a trip nor authentication authority.
  // The SDK identity, ready partition and generation must all still match.
  function assertFavoriteOwner(owner, generation) {
    owner = String(owner || '');
    if (!owner || !sdkIdentityKnown || sdkUserId !== owner ||
        activeUserId() !== owner || generation !== authGeneration ||
        localStorageStatus().state !== 'READY') throw authContextError();
    return owner;
  }
  function destinationFavoritesKey(owner) {
    return DESTINATION_FAVORITES_PREFIX + encodeURIComponent(owner);
  }
  function getDestinationFavorites(owner, generation) {
    owner = assertFavoriteOwner(owner, generation);
    var raw;
    try { raw = localStorage.getItem(destinationFavoritesKey(owner)); }
    catch (error) { throw localStorageFailure(error, 'LOCAL_CACHE_UNAVAILABLE'); }
    assertFavoriteOwner(owner, generation);
    if (raw == null) return { ownerId: owner, generation: generation, ids: [] };
    var record;
    try { record = JSON.parse(raw); }
    catch (error) { throw localStorageFailure(error, 'LOCAL_CACHE_INVALID'); }
    if (!record || record.version !== 1 || record.ownerId !== owner ||
        !Array.isArray(record.ids) || record.ids.length > DESTINATION_FAVORITES_IDS.length ||
        new Set(record.ids).size !== record.ids.length ||
        record.ids.some(function (id) { return DESTINATION_FAVORITES_IDS.indexOf(id) === -1; }))
      throw localStorageFailure(null, 'LOCAL_CACHE_INVALID');
    return { ownerId: owner, generation: generation, ids: record.ids.slice() };
  }
  function setDestinationFavorite(id, liked, owner, generation) {
    if (DESTINATION_FAVORITES_IDS.indexOf(id) === -1 || typeof liked !== 'boolean')
      throw localStorageFailure(null, 'LOCAL_CACHE_INVALID');
    var current = getDestinationFavorites(owner, generation);
    var ids = current.ids.filter(function (item) { return item !== id; });
    if (liked) ids.push(id);
    var key = destinationFavoritesKey(current.ownerId);
    var payload = JSON.stringify({ version: 1, ownerId: current.ownerId, ids: ids });
    assertFavoriteOwner(current.ownerId, generation);
    try { localStorage.setItem(key, payload); }
    catch (error) { throw localStorageFailure(error, 'LOCAL_WRITE_UNCONFIRMED', 'UNKNOWN'); }
    var stored;
    try { stored = localStorage.getItem(key); }
    catch (error) { throw localStorageFailure(error, 'LOCAL_WRITE_UNCONFIRMED', 'UNKNOWN'); }
    if (stored !== payload) throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED', 'UNKNOWN');
    assertFavoriteOwner(current.ownerId, generation);
    return { ownerId: current.ownerId, generation: generation, ids: ids };
  }

  function observeSdkIdentity(userId) {
    userId = String(userId || '');
    if (sdkIdentityKnown && sdkUserId === userId) {
      if (storageReady) sdkPreviousUserId = userId;
      return;
    }
    try { sdkPreviousUserId = sdkIdentityKnown ? sdkUserId : projectedUserId(); }
    catch (error) { sdkPreviousUserId = ''; }
    var changedOwner = sdkPreviousUserId !== userId;
    sdkIdentityKnown = true;
    sdkUserId = userId;
    storageReady = false;
    if (changedOwner) {
      authGeneration += 1;
      if (sdkPreviousUserId || expenseLease) retireFinancialContext();
      saveTimers.forEach(function (timer) { clearTimeout(timer); });
      saveTimers.clear(); saveChains.clear(); clearPendingHeads(); fullSyncPromises.clear(); ownerProjectionGuard.reset();
    }
  }

  // Internal recovery calls already hold the projection lock.
  function projectSdkStorage(userId) {
    observeSdkIdentity(userId);
    return finishSdkStorageProjection(userId, authGeneration);
  }

  function projectSdkStorageForAuth(userId) {
    var marker;
    try { marker = projectedUserId(); } catch (_) { marker = null; }
    observeSdkIdentity(userId);
    var actor = String(userId || ''), generation = authGeneration;
    function project() {
      if (sdkUserId !== actor || authGeneration !== generation) return authContextError();
      if (marker !== null) {
        var current = projectedUserId();
        if (current !== marker && current !== actor) return authContextError();
      }
      return finishSdkStorageProjection(userId, generation);
    }
    try {
      // A browser without Web Locks cannot publish a conflict-resolution choice.
      if (typeof window.navigator?.locks?.request !== 'function') return project();
      return Promise.resolve(requestProjectionLock(project)).catch(function (error) { return error; });
    } catch (error) { return error; }
  }

  function finishSdkStorageProjection(userId, projectedGeneration) {
    var projectedId = String(userId || '');
    try {
      var activation = activateUserStorage(userId);
      if (sdkUserId !== projectedId || authGeneration !== projectedGeneration) throw authContextError();
      var recovered = !storageReady;
      storageReady = true;
      // A successful publication consumes the prior identity before notifying
      // listeners. A second queued observation of this owner is not a switch.
      sdkPreviousUserId = projectedId;
      unavailableAnnouncedGeneration = -1;
      if (activation && activation.accountChanged) {
        window.dispatchEvent(new CustomEvent('travelmate:account-context-changed', { detail: {
          previousUserId: activation.previousUserId || null, userId: projectedId || null,
          generation: projectedGeneration, trips: visibleTrips(activation.trips)
        } }));
      }
      if (sdkUserId !== projectedId || authGeneration !== projectedGeneration) return authContextError();
      if (activation && activation.localUpdated)
        window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(activation.trips) }));
      if (sdkUserId !== projectedId || authGeneration !== projectedGeneration) return authContextError();
      if (recovered) window.dispatchEvent(new CustomEvent('travelmate:local-storage-ready', {
        detail: { userId: projectedId || null, generation: projectedGeneration }
      }));
      return null;
    } catch (error) {
      if (sdkUserId !== projectedId || authGeneration !== projectedGeneration) return authContextError();
      storageReady = false;
      observeSessionLease('SIGNED_OUT', null);
      if (unavailableAnnouncedGeneration !== authGeneration) {
        unavailableAnnouncedGeneration = authGeneration;
        window.dispatchEvent(new CustomEvent('travelmate:account-context-changed', {
          detail: { previousUserId: sdkPreviousUserId || null, userId: sdkUserId || null,
            generation: authGeneration, storageReady: false, trips: [], reopenExpenseRoute: error?.reopenExpenseRoute===true }
        }));
      }
      return error;
    }
  }

  function authContextError() {
    var error = new Error('AUTH_CONTEXT_CHANGED');
    error.code = 'AUTH_CONTEXT_CHANGED';
    return error;
  }

  function assertActiveUser(userId, generation) {
    if (activeUserId() !== String(userId || '') || generation != null && generation !== authGeneration) throw authContextError();
  }

  function isTripDeleted(trip, fallbackOwnerId) {
    return deletedTripIds.has(deletionIdentity(trip, fallbackOwnerId));
  }

  function acceptRemoteDeletion(trip, error, expectedUserId) {
    if (!error || error.code !== 'TRIP_DELETED') return false;
    if (expectedUserId && activeUserId() !== String(expectedUserId)) return false;
    retainPendingCopies(expectedUserId,trip);
    deletedTripIds.add(deletionIdentity(trip, expectedUserId));
    removeLocalTrip(trip.id, trip.ownerId);
    return true;
  }

  function isTripEditForbidden(error) {
    var code = String(error && error.code || '');
    var message = String(error && error.message || '');
    return code === 'TRIP_EDIT_FORBIDDEN'
      || message === 'TRIP_EDIT_FORBIDDEN'
      || (code === '42501' && /trip edit forbidden/i.test(message));
  }

  function mutationId() {
    var crypto = window.crypto;
    if (typeof crypto?.randomUUID === 'function') {
      var uuid = crypto.randomUUID();
      if (typeof uuid === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid)) return uuid;
    } else if (typeof crypto?.getRandomValues === 'function') {
      var bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      var hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    }
    throw localStorageFailure(null, 'MUTATION_ID_UNAVAILABLE', 'NOT_WRITTEN');
  }

  function cloudError(code, response) {
    var error = new Error(code);
    error.code = code;
    error.cloud = response || null;
    return error;
  }

  function isMissingRpc(error, functionName) {
    if (!error || error.code !== 'PGRST202' || !functionName) return false;
    var diagnostic = [error.message, error.details, error.hint].filter(Boolean).join(' ');
    return diagnostic.indexOf(functionName) !== -1
      && /could not find the function|schema cache/i.test(diagnostic);
  }

  function runBoundedWrite(request) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller && request && typeof request.abortSignal === 'function') request = request.abortSignal(controller.signal);
    var timer;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (controller) controller.abort();
        reject(cloudError('TRIP_WRITE_TIMEOUT'));
      }, WRITE_TIMEOUT_MS);
    });
    return Promise.race([Promise.resolve(request), timeout]).finally(function () { clearTimeout(timer); });
  }

  function tripTimestamp(trip) {
    return Math.max(
      Date.parse(trip && trip.updatedAt || 0) || 0,
      Date.parse(trip && trip.cloudUpdatedAt || 0) || 0
    );
  }

  function tripRevision(trip) {
    var revision = Number(trip && trip.cloudRevision || 0);
    return Number.isFinite(revision) && revision > 0 ? revision : 0;
  }

  function hasUnsyncedChanges(trip) {
    if (!trip) return false;
    var status = String(trip.syncStatus || '');
    return Boolean(trip.syncMutationId)
      || status === 'pending'
      || status === 'failed'
      || status === 'unknown'
      || status === 'conflict';
  }

  function newestTrip(left, right) {
    var leftUnsynced = hasUnsyncedChanges(left);
    var rightUnsynced = hasUnsyncedChanges(right);
    if (leftUnsynced !== rightUnsynced) return rightUnsynced ? right : left;

    var leftRevision = tripRevision(left);
    var rightRevision = tripRevision(right);
    if (leftRevision !== rightRevision) return rightRevision > leftRevision ? right : left;

    var leftTime = tripTimestamp(left);
    var rightTime = tripTimestamp(right);
    return rightTime > leftTime ? right : left;
  }

  function shouldUseCloudTrip(local, cloud) {
    if (!local) return true;
    if (hasUnsyncedChanges(local)) return false;

    var localRevision = tripRevision(local);
    var cloudRevision = tripRevision(cloud);
    if (localRevision !== cloudRevision && (localRevision || cloudRevision)) {
      return cloudRevision > localRevision;
    }

    return tripTimestamp(cloud) >= tripTimestamp(local);
  }

  function mergeTripLists(lists, fallbackOwnerId) {
    var merged = new Map();
    (lists || []).forEach(function (list) {
      (Array.isArray(list) ? list : []).forEach(function (trip) {
        if (!trip || trip.id == null) return;
        var key = tripIdentity(trip, fallbackOwnerId);
        merged.set(key, merged.has(key) ? newestTrip(merged.get(key), trip) : trip);
      });
    });
    return Array.from(merged.values());
  }

  function isAcknowledgedBackupWrite(active, pending, actor) {
    var ack = active.syncSaveAck;
    var baseRevision = Number(pending.cloudRevision || 0);
    var baseUpdatedAt = pending.cloudUpdatedAt || null;
    if (!actor || !ack || !pending.ownerId || !pending.syncMutationId ||
        pending.deletePending || pending.syncConflict || active.deletePending || active.syncConflict ||
        active.syncStatus !== 'synced' || ack.actorId !== actor ||
        ack.ownerId !== String(pending.ownerId) || ack.ownerId !== String(active.ownerId) ||
        ack.tripId !== String(pending.id) || ack.tripId !== String(active.id) ||
        ack.mutationId !== pending.syncMutationId || ack.baseRevision !== baseRevision ||
        ack.baseUpdatedAt !== baseUpdatedAt || !Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
        !Number.isSafeInteger(ack.revision) || ack.revision < 1 || ack.revision !== active.cloudRevision ||
        ((baseRevision > 0 || !baseUpdatedAt) && ack.revision !== baseRevision + 1) ||
        typeof ack.timestamp !== 'string' || !Number.isFinite(Date.parse(ack.timestamp)) ||
        ack.timestamp !== active.cloudUpdatedAt) return false;
    var pendingPayload = tripForCloud(pending);
    if (typeof ack.submittedPayload !== 'string' ||
        ack.submittedPayload !== canonicalSavePayload(pendingPayload)) return false;
    var acceptedPayload = tripForCloud(active);
    // Restore the submitted cloud fields for comparison with the acknowledged request.
    acceptedPayload.cloudRevision = pendingPayload.cloudRevision;
    acceptedPayload.cloudUpdatedAt = pendingPayload.cloudUpdatedAt;
    return ack.submittedPayload === canonicalSavePayload(acceptedPayload);
  }

  // A torn local receipt replacement is not an instruction to overwrite the
  // confirmed mirror. Detect it before either background sync or account exit.
  function splitReceiptReplacement(left, right, actor) {
    return Boolean(actor && left?.ownerId === actor && right?.ownerId === actor &&
      left.syncMutationId && !left.deletePending && !right.syncMutationId && right.syncStatus === 'synced' &&
      Array.isArray(left.expenses) && Array.isArray(right.expenses) && left.expenses.some(function (expense) {
        return expense?.receiptLocalKey && right.expenses.some(function (prior) {
          return prior?.receiptLocalKey && String(prior.id) === String(expense.id) &&
            prior.receiptLocalKey !== expense.receiptLocalKey;
        });
      }));
  }

  function localReceiptBound(expense, actor, trip) {
    if (!expense?.id || typeof expense.receiptLocalKey!=='string') return false;
    var base=actor+':'+trip+':'+expense.id, key=expense.receiptLocalKey;
    return key===base || key.startsWith(base+':') && /^[a-f0-9]{32}$/.test(key.slice(base.length+1));
  }

  // Merge admission is more conservative than recovery admission. A
  // damaged pending reference does not prove that the confirmed PDF was
  // removed. Keep the originals; it cannot qualify as a selectable pair.
  function ambiguousReceiptReplacement(left, right, actor) {
    if (!actor || left?.ownerId!==actor || right?.ownerId!==actor || right.syncStatus!=='synced' ||
        right.syncMutationId || left.deletePending || !Array.isArray(right.expenses) ||
        !hasUnsyncedChanges(left) && left.cloudRevision!==right.cloudRevision) return false;
    if (!right.expenses.some(function(prior){return prior?.receiptLocalKey;})) return false;
    if (!Array.isArray(left.expenses)) return true;
    if (JSON.stringify(left.expenses)===JSON.stringify(right.expenses)) return false;
    if (left.expenses.some(function(expense){
      return (expense?.receiptPending || expense?.receiptLocalKey) &&
        !localReceiptBound(expense,actor,left.id);
    })) return true;
    // Do not infer a deliberate deletion from one side of a torn write.
    return right.expenses.some(function(prior){
      if (!prior?.receiptLocalKey) return false;
      var matches=left.expenses.filter(function(e){return e && String(e.id)===String(prior.id);});
      return matches.length!==1 || matches[0].receiptLocalKey!==prior.receiptLocalKey;
    });
  }

  function mergeActiveTripsWithBackup(activeTrips, backupTrips, fallbackOwnerId) {
    var merged = new Map();
    (Array.isArray(backupTrips) ? backupTrips : []).forEach(function (trip) {
      if (trip && trip.id != null) merged.set(tripIdentity(trip, fallbackOwnerId), trip);
    });
    (Array.isArray(activeTrips) ? activeTrips : []).forEach(function (trip) {
      if (!trip || trip.id == null) return;
      var key = tripIdentity(trip, fallbackOwnerId);
      var backup = merged.get(key);
      var pendingId = trip.deletePending ? trip.deleteMutationId : trip.syncMutationId;
      var backupId = backup && (backup.deletePending ? backup.deleteMutationId : backup.syncMutationId);
      // A stale document can replace the active copy before its backup write
      // fails. Keep both copies unless the active copy reflects that pending save's ACK.
      if (splitReceiptReplacement(trip, backup, fallbackOwnerId) ||
          ambiguousReceiptReplacement(trip, backup, fallbackOwnerId) ||
          backupId && !pendingId && !isAcknowledgedBackupWrite(trip, backup, fallbackOwnerId)) {
        throw localStorageFailure(null, 'LEGACY_RECONCILIATION_REQUIRED', 'NOT_WRITTEN');
      }
      if (pendingId && backupId && (pendingId !== backupId ||
          Boolean(trip.deletePending) !== Boolean(backup.deletePending) ||
          JSON.stringify(tripForCloud(trip)) !== JSON.stringify(tripForCloud(backup)))) {
        throw localStorageFailure(null, 'LEGACY_RECONCILIATION_REQUIRED', 'NOT_WRITTEN');
      }
      merged.set(key, trip);
    });
    return Array.from(merged.values());
  }

  // Version 3 at the existing owner-scoped intent key means "unselected".
  // Never resume it as a save. A V1/V2 choice still requires its original path.
  function expenseHandoff(actor) {
    if (!actor) return null;
    var bytes=localStorage.getItem(legacyCloudIntentKey(actor));
    if (bytes===null) return null;
    var pair=JSON.parse(bytes);
    if (pair?.version===2) {
      // An interrupted explicit choice already has an owner-specific archive
      // and a durable intent. Preserve both byte-for-byte, including the
      // original mutation id. Never turn a choice into a new unselected pair.
      var saved=readLegacyCloudIntent(actor);
      if (saved?.bytes!==bytes) throw legacyCloudResolutionPending();
      return {bytes:bytes,pair:saved.record};
    }
    if (pair?.version!==3 || pair.ownerId!==actor || typeof pair.tripId!=='string' ||
        !pair.tripId || pair.selected!==undefined || pair.choice!==undefined)
      throw legacyCloudResolutionPending();
    var frame=expenseConflictFrame({actor:actor,tripId:pair.tripId},pair);
    if (pair.expenseId!==frame.expenseId || !frame.versions.every(function(expense) {
      return expense.receiptPending===true && expense.receiptLocalKey && !expense.receiptPath && !expense.receiptData;
    })) throw legacyCloudResolutionPending();
    return {bytes:bytes,pair:pair};
  }

  function checkExpenseHandoff(actor, parked, current) {
    var pair=parked.pair;
    var backup=readLegacyConflictCopy(USER_STORAGE_PREFIX+actor,pair.tripId,actor);
    if (pair.version===2) {
      if (localStorage.getItem(legacyCloudIntentKey(actor))!==parked.bytes)
        throw legacyCloudResolutionPending();
      var scope={actor:actor,tripId:pair.tripId};
      if (current?.length) {
        // The actual source must still be one of the two recorded states.
        var copies=expenseConflictCopies(scope);
        if (copies.saved?.bytes!==parked.bytes || JSON.stringify(copies.active.rows)!==JSON.stringify(current))
          throw legacyCloudResolutionPending();
        return current;
      }
      var entry=readLegacyConflictArchive(legacyConflictArchiveKey(actor,pair.tripId),actor,pair.tripId)[pair.archiveIndex];
      if (!entry) throw legacyCloudResolutionPending();
      // Restore only a quarantined input, never publish the saved choice.
      // Validate the same copy/intent/archive relationship as on inspection.
      var primary=backup.rows.map(function(row){return row===backup.trip ? entry.active : row;});
      var proof=checkedExpenseCopies(scope,{rows:primary,trip:entry.active},backup);
      if (proof.saved?.bytes!==parked.bytes) throw legacyCloudResolutionPending();
      return primary;
    }
    if (JSON.stringify(backup.trip)!==JSON.stringify(pair.backup) ||
        localStorage.getItem(legacyCloudIntentKey(actor))!==parked.bytes)
      throw legacyCloudResolutionPending();
    var original=backup.rows.filter(function(row){return row!==backup.trip;});
    if (!Number.isSafeInteger(pair.index) || pair.index<0 || pair.index>original.length)
      throw legacyCloudResolutionPending();
    original.splice(pair.index,0,pair.active);
    if (current?.length && JSON.stringify(current)!==JSON.stringify(original))
      throw legacyCloudResolutionPending();
    return original;
  }

  function onlyDifferentOwnerTrip(actor, active, backup) {
    // A sorted active list need not put the conflicted owner trip at the
    // backup index. Bind by owner and id and require every other row intact.
    var known=new Set(backup.map(function(row){return JSON.stringify(row);}));
    var differences=active.filter(function(row){return !known.has(JSON.stringify(row));});
    if (differences.length!==1 || differences[0]?.ownerId!==actor) throw legacyCloudResolutionPending();
    return differences[0];
  }

  function retainUnselectedExpense(actor, active, backup) {
    if (!actor || !sdkIdentityKnown || typeof window.navigator?.locks?.request!=='function' ||
        !active.length || active.length!==backup.length || hasLegacyCloudIntent(actor))
      throw legacyCloudResolutionPending();
    var left=onlyDifferentOwnerTrip(actor,active,backup), id=String(left.id);
    var copies=expenseConflictCopies({actor:actor,tripId:id});
    var before=copies.active, mirror=copies.backup, frame=copies.frame, right=mirror.trip;
    if (copies.saved || !frame.versions.every(function(row){
      return row.receiptPending===true && row.receiptLocalKey && !row.receiptPath && !row.receiptData;
    })) throw legacyCloudResolutionPending();
    if (projectedUserId()!==actor || JSON.stringify(before.rows)!==JSON.stringify(active) ||
        JSON.stringify(mirror.rows)!==JSON.stringify(backup)) throw legacyCloudResolutionPending();
    var bytes=JSON.stringify({version:3,ownerId:actor,tripId:id,expenseId:frame.expenseId,index:active.indexOf(left),active:left,backup:right});
    localStorage.setItem(legacyCloudIntentKey(actor),bytes);
    var parked=expenseHandoff(actor);
    if (parked?.bytes!==bytes || localStorage.getItem(STORAGE_KEY)!==before.bytes ||
        localStorage.getItem(USER_STORAGE_PREFIX+actor)!==mirror.bytes) throw legacyCloudResolutionPending();
    return parked;
  }

  function reopenExpenseHandoff(actor, parked) {
    // Restore both original inputs, still unavailable to ordinary sync. Only
    // the existing expense form can obtain a fresh proof and publish a choice.
    var active=readTripListStrict(STORAGE_KEY);
    var original=checkExpenseHandoff(actor,parked,active);
    if (projectedUserId()!==actor || sdkUserId!==actor) throw authContextError();
    var bytes=JSON.stringify(original);
    if (!active.length) localStorage.setItem(STORAGE_KEY,bytes);
    if (localStorage.getItem(STORAGE_KEY)!==bytes || projectedUserId()!==actor ||
        JSON.stringify(checkExpenseHandoff(actor,parked,readTripListStrict(STORAGE_KEY)))!==bytes)
      throw legacyCloudResolutionPending();
    var selected=parked.pair.version===2;
    if (!selected) {
      localStorage.removeItem(legacyCloudIntentKey(actor));
      if (hasLegacyCloudIntent(actor)) throw legacyCloudResolutionPending();
    }
    var pending=selected ? legacyCloudResolutionPending() :
      localStorageFailure(null,'LEGACY_RECONCILIATION_REQUIRED','NOT_WRITTEN');
    // Only a fresh direct owner Budget navigation may reopen here. Do not
    // expose a trip or mark either the SDK partition or the Budget as ready.
    if (sdkPreviousUserId && sdkPreviousUserId!==actor && navigator.onLine!==false &&
        /\/trip\/custom\/(?:index\.html)?$/.test(location.pathname)) {
      var params=new URLSearchParams(location.search);
      pending.reopenExpenseRoute=params.getAll('id').length===1 && params.get('id')===parked.pair.tripId &&
        params.getAll('owner').length===1 && params.get('owner')===actor && !params.has('invite') &&
        params.getAll('view').length===1 && params.get('view')==='budget';
    }
    throw pending;
  }

  function activateUserStorage(userId) {
    if (authV2Enabled) return; // Only committed broker notifications may project V2 identity.
    userId = userId ? String(userId) : '';
    var activeUser = projectedUserId();
    var accountChanged = sdkIdentityKnown && sdkPreviousUserId !== userId;
    // A torn Keep Cloud selection must not be mirrored back from the older copy.
    var leaving=expenseHandoff(activeUser);
    var returning=userId===activeUser ? leaving : expenseHandoff(userId);
    if ((leaving || returning) && (!sdkIdentityKnown || typeof window.navigator?.locks?.request!=='function'))
      throw legacyCloudResolutionPending();
    if (activeUser===userId && returning) return reopenExpenseHandoff(userId,returning);
    if (activeUser === userId) {
      if (userId) {
        var activeSnapshotKey = USER_STORAGE_PREFIX + userId;
        var currentActiveTrips = readTripListStrict(STORAGE_KEY).filter(function (trip) {
          return !sdkIdentityKnown || !isDepartedOwnerCopy(trip, userId);
        });
        var currentBackupTrips = readTripListStrict(activeSnapshotKey);
        if (JSON.stringify(currentActiveTrips) === JSON.stringify(currentBackupTrips)) {
          return {accountChanged: accountChanged, previousUserId: sdkPreviousUserId,
            trips: currentActiveTrips, localUpdated: false};
        }
        // A same-account auth refresh must preserve a split owner record for recovery.
        var activeOwners = new Map(), backupOwners = new Set();
        function unresolvedOwnerCopy() {
          throw localStorageFailure(null, 'LEGACY_RECONCILIATION_REQUIRED', 'NOT_WRITTEN');
        }
        for (var activeTrip of currentActiveTrips) {
          if (activeTrip?.ownerId !== userId || activeTrip.id == null) continue;
          var activeId = String(activeTrip.id);
          if (activeOwners.has(activeId)) unresolvedOwnerCopy();
          activeOwners.set(activeId, activeTrip);
        }
        for (var backupTrip of currentBackupTrips) {
          if (backupTrip?.ownerId !== userId || backupTrip.id == null) continue;
          var backupId = String(backupTrip.id), counterpart = activeOwners.get(backupId);
          if (backupOwners.has(backupId) || (counterpart &&
              canonicalSavePayload(counterpart) !== canonicalSavePayload(backupTrip) &&
              !isAcknowledgedBackupWrite(counterpart, backupTrip, userId))) unresolvedOwnerCopy();
          backupOwners.add(backupId);
        }
        var recoveredActiveTrips = mergeActiveTripsWithBackup(currentActiveTrips, currentBackupTrips, userId);
        var localUpdated = JSON.stringify(recoveredActiveTrips) !== JSON.stringify(currentActiveTrips);
        if (localUpdated)
          commitLocalCopies(recoveredActiveTrips, recoveredActiveTrips, userId, true);
        else {
          var recoveredPayload = JSON.stringify(recoveredActiveTrips);
          if (localStorage.getItem(activeSnapshotKey) !== recoveredPayload) localStorage.setItem(activeSnapshotKey, recoveredPayload);
          if (localStorage.getItem(activeSnapshotKey) !== recoveredPayload || projectedUserId() !== userId)
            throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
        }
        return { accountChanged: accountChanged, previousUserId: sdkPreviousUserId, trips: recoveredActiveTrips, localUpdated: localUpdated };
      }
      return { accountChanged: accountChanged, previousUserId: sdkPreviousUserId, trips: [], localUpdated: false };
    }

    if (!sdkIdentityKnown) {
      authGeneration += 1;
      saveTimers.forEach(function (timer) { clearTimeout(timer); });
      saveTimers.clear(); saveChains.clear(); clearPendingHeads(); fullSyncPromises.clear(); ownerProjectionGuard.reset();
    }

    var currentTrips = readTripListStrict(STORAGE_KEY);
    var previousBackup = activeUser ? readTripListStrict(USER_STORAGE_PREFIX + activeUser) : [];
    var userStorageKey = userId ? USER_STORAGE_PREFIX + userId : '';
    var snapshotTrips = userStorageKey ? readTripListStrict(userStorageKey) : [];
    var recoverableTrips = activeUser ? [] : currentTrips.filter(function (trip) {
      return !trip.ownerId || String(trip.ownerId) === userId;
    });
    var userTrips = userId ? mergeTripLists([snapshotTrips, recoverableTrips], userId) : [];
    var departing;
    if (activeUser && !leaving) {
      try { departing=mergeActiveTripsWithBackup(currentTrips,previousBackup,activeUser); }
      catch (error) {
        if (error.code!=='LEGACY_RECONCILIATION_REQUIRED') throw error;
        leaving=retainUnselectedExpense(activeUser,currentTrips,previousBackup);
      }
    }
    if (leaving || returning) {
      // All three writes are within the original projection lock. An empty
      // intermediate projection is recoverable even if the actor switch tears.
      if (sdkUserId!==userId || projectedUserId()!==activeUser || !activeUser && currentTrips.length)
        throw authContextError();
      if (returning) checkExpenseHandoff(userId,returning);
      if (leaving) checkExpenseHandoff(activeUser,leaving,currentTrips);
      else if (activeUser) {
        var bytes=JSON.stringify(departing), key=USER_STORAGE_PREFIX+activeUser;
        if (localStorage.getItem(key)!==bytes) localStorage.setItem(key,bytes);
        if (localStorage.getItem(key)!==bytes) throw legacyCloudResolutionPending();
      }
      if (projectedUserId()!==activeUser || JSON.stringify(readTripListStrict(STORAGE_KEY))!==JSON.stringify(currentTrips))
        throw legacyCloudResolutionPending();
      localStorage.setItem(STORAGE_KEY,'[]');
      if (localStorage.getItem(STORAGE_KEY)!=='[]' || projectedUserId()!==activeUser) throw legacyCloudResolutionPending();
      if (userId) localStorage.setItem(ACTIVE_USER_KEY,userId);
      else localStorage.removeItem(ACTIVE_USER_KEY);
      if (projectedUserId()!==userId) throw authContextError();
      if (returning) return reopenExpenseHandoff(userId,returning);
      // B reads only B's original partition. No merge, write to B's backup
      // or event containing A's rows.
      if (userId && JSON.stringify(readTripListStrict(userStorageKey))!==JSON.stringify(snapshotTrips))
        throw legacyCloudResolutionPending();
      var incoming=JSON.stringify(snapshotTrips);
      if (userId) localStorage.setItem(STORAGE_KEY,incoming);
      if (localStorage.getItem(STORAGE_KEY)!==incoming || projectedUserId()!==userId)
        throw legacyCloudResolutionPending();
      return {accountChanged:accountChanged, previousUserId:sdkPreviousUserId,trips:snapshotTrips,localUpdated:true};
    }
    if (activeUser) localStorage.setItem(USER_STORAGE_PREFIX + activeUser,JSON.stringify(departing));

    if (!userId) {
      localStorage.removeItem(ACTIVE_USER_KEY);
      commitLocalCopies([], [], '', true);
      return { accountChanged: accountChanged, previousUserId: sdkPreviousUserId, trips: [], localUpdated: true };
    }

    localStorage.setItem(userStorageKey, JSON.stringify(userTrips));
    localStorage.setItem(ACTIVE_USER_KEY, userId);
    commitLocalCopies(userTrips, userTrips, userId, true);
    return { accountChanged: accountChanged, previousUserId: sdkPreviousUserId, trips: userTrips, localUpdated: true };
  }

  function upsertTripInList(trips, trip) {
    var next = trips.slice();
    var index = next.findIndex(function (item) {
      if (String(item.id) !== String(trip.id)) return false;
      if (!item.ownerId || !trip.ownerId) return true;
      return String(item.ownerId) === String(trip.ownerId);
    });
    if (index === -1) next.push(trip);
    else next[index] = trip;
    return next;
  }

  function upsertLocalTrip(trip, expectedActor) {
    return writeLocalTrip(trip, expectedActor, expectedActor);
  }

  // Only internal callers with a current edit grant may select a different trip owner.
  // The projection and its backup always belong to the signed-in actor.
  function writeLocalTrip(trip, expectedActor, tripOwner, backupFirst, expenseGeneration) {
    var writeAttempted = false, activeKey = STORAGE_KEY, backupKey = '', activePayload = '', backupPayload = '';
    try {
      var trips = getLocalTripsStrict();
      if (authV2Enabled) {
        var v2User = authV2User;
        if (!v2User || expectedActor != null && String(expectedActor) !== v2User ||
            expectedActor != null && String(trip.ownerId || '') !== String(tripOwner)) throw authContextError();
        var v2Key = USER_STORAGE_PREFIX + v2User;
        var v2Payload = JSON.stringify(upsertTripInList(trips, trip));
        if (localStorage.getItem(v2Key) !== v2Payload) {
          writeAttempted = true;
          localStorage.setItem(v2Key, v2Payload);
        }
        if (authV2User !== v2User) throw authContextError();
        if (localStorage.getItem(v2Key) !== v2Payload) throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
        window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(upsertTripInList(trips, trip)) }));
        return trip;
      }
      var owner = activeUserId();
      if (expectedActor != null && String(expectedActor) !== owner) throw authContextError();
      if (expectedActor != null && String(trip.ownerId || '') !== String(tripOwner)) throw authContextError();
      if (expectedActor != null && !trips.some(function (item) {
        return String(item.id) === String(trip.id) && String(item.ownerId || '') === String(tripOwner);
      }) && trips.some(function (item) {
        return String(item.id) === String(trip.id) && item.ownerId && String(item.ownerId) !== String(tripOwner);
      })) throw localStorageFailure(null, 'TRIP_EDIT_FORBIDDEN');
      backupKey = owner ? USER_STORAGE_PREFIX + owner : '';
      var backup = backupKey ? readTripListStrict(backupKey) : [];
      var next = upsertTripInList(trips, trip);
      var nextBackup = backupKey ? upsertTripInList(backup, trip) : [];
      activePayload = JSON.stringify(next);
      backupPayload = backupKey ? JSON.stringify(nextBackup) : '';
      var priorActive = localStorage.getItem(activeKey);
      var priorBackup = backupKey ? localStorage.getItem(backupKey) : '';
      var backupChanged = backupKey && priorBackup !== backupPayload;
      if (backupFirst && backupChanged) {
        writeAttempted = true;
        localStorage.setItem(backupKey, backupPayload);
        if (activeUserId() !== owner) throw authContextError();
        if (localStorage.getItem(backupKey) !== backupPayload)
          throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
      }
      if (priorActive !== activePayload) {
        writeAttempted = true;
        localStorage.setItem(activeKey, activePayload);
      }
      if (activeUserId() !== owner) throw authContextError();
      if (!backupFirst && backupChanged) {
        if (expenseGeneration !== undefined && (expenseGeneration !== authGeneration ||
            localStorage.getItem(activeKey) !== activePayload || localStorage.getItem(backupKey) !== priorBackup))
          throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
        // The active row must retain the save receipt before clearing pending backup intent.
        if (trip.syncSaveAck && localStorage.getItem(activeKey) !== activePayload)
          throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
        writeAttempted = true;
        localStorage.setItem(backupKey, backupPayload);
      }
      if (localStorage.getItem(activeKey) !== activePayload ||
          backupKey && localStorage.getItem(backupKey) !== backupPayload ||
          activeUserId() !== owner) throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED');
      window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(next) }));
    } catch (error) {
      if (authV2Enabled) throw localStorageFailure(error,
        error && error.code === 'AUTH_CONTEXT_CHANGED' ? 'AUTH_CONTEXT_CHANGED' : 'LOCAL_WRITE_UNCONFIRMED',
        writeAttempted ? 'UNKNOWN' : 'NOT_WRITTEN');
      var outcome = 'NOT_WRITTEN';
      if (writeAttempted) {
        // Inside the expense projection lock, undo only this tentative first
        // write when the second copy is byte-for-byte unchanged. Never roll
        // back an acknowledged backup, a different writer or a new session.
        if (expenseGeneration !== undefined && !backupFirst && backupChanged && priorActive &&
            priorActive !== activePayload && expectedActor === owner && owner === tripOwner) {
          try {
            if (expenseGeneration === authGeneration && activeUserId() === owner &&
                localStorage.getItem(backupKey) === priorBackup && localStorage.getItem(activeKey) === activePayload)
              localStorage.setItem(activeKey, priorActive);
          } catch (_) { /* Unconfirmed copies remain protected below. */ }
        }
        var activeConfirmed = false, backupConfirmed = false;
        try { activeConfirmed = localStorage.getItem(activeKey) === activePayload; } catch (readError) {}
        if (backupKey) try { backupConfirmed = localStorage.getItem(backupKey) === backupPayload; } catch (readError) {}
        outcome = activeConfirmed || backupConfirmed ? 'PARTIAL' : 'UNKNOWN';
      }
      var code = error && error.code === 'AUTH_CONTEXT_CHANGED' ? 'AUTH_CONTEXT_CHANGED' :
        error && error.code === 'TRIP_EDIT_FORBIDDEN' ? 'TRIP_EDIT_FORBIDDEN' : 'LOCAL_WRITE_UNCONFIRMED';
      throw localStorageFailure(error, code, outcome);
    }
    return trip;
  }

  function projectLocalTrip(trip, expectedActor) {
    var actor, generation = authGeneration;
    try {
      actor = activeUserId();
      if (!actor && !trip.ownerId && !expectedActor) return upsertLocalTrip(trip);
      assertWriteActor(actor, generation);
      if (expectedActor != null && String(expectedActor) !== actor || trip.ownerId && String(trip.ownerId) !== actor)
        throw authContextError();
    } catch (error) {
      if (error.localWriteOutcome) throw error;
      throw localStorageFailure(error, error.code || 'LOCAL_CACHE_UNAVAILABLE', 'NOT_WRITTEN');
    }
    var draft = cloneTrip(trip), owner = String(draft.ownerId || actor);
    draft.ownerId = owner;
    return withProjectionLock(actor, generation, function () {
      var current = storedTrip(draft.id, owner);
      // The local-only creation interface cannot replace a different trip or pending edit.
      if (current && JSON.stringify(current) !== JSON.stringify(draft)) throw localStorageFailure(null,'REBASE_REQUIRED','NOT_WRITTEN');
      return writeLocalTrip(draft, actor, owner);
    });
  }

  function upsertLocalTripWithOutcome(trip, expectedOwner) {
    var local = projectLocalTrip(trip, expectedOwner);
    function confirmed(saved) { return {state:'CONFIRMED_SUCCESS', trip:saved}; }
    return local && typeof local.then === 'function' ? local.then(confirmed) : confirmed(local);
  }

  function removeLocalTrip(tripId, ownerId) {
    var id = String(tripId);
    var owner = ownerId == null ? '' : String(ownerId);
    var actor = activeUserId();
    var current = getLocalTripsStrict();
    var backup = actor ? readTripListStrict(USER_STORAGE_PREFIX + actor) : [];
    var keep = function (trip) {
      if (String(trip.id) !== id) return true;
      return owner && String(trip.ownerId || '') !== owner;
    };
    var trips = current.filter(keep);
    var backupTrips = backup.filter(keep);
    commitLocalCopies(trips, backupTrips, actor);
    return trips;
  }

  function toRow(trip, userId, timestamp) {
    var payload = Object.assign({}, trip, { cloudUpdatedAt: timestamp, syncStatus: 'synced' });
    delete payload.syncConflict;
    return {
      user_id: String(trip.ownerId || userId),
      id: String(trip.id),
      country: String(trip.country || ''),
      city: String(trip.city || ''),
      start_date: trip.start,
      end_date: trip.end,
      ...(typeof trip.budget === 'number' && Number.isFinite(trip.budget) ? {budget:trip.budget} : {}),
      trip_type: String(trip.type || 'סולו'),
      days: Number(trip.days || 1),
      payload: payload,
      updated_at: timestamp,
      updated_by: userId
    };
  }

  // Permissions never survive a page restart. Keep local mutation bytes separate from
  // what a renderer may see, including when quarantine leaves the revision unchanged.
  function createProjectionGuard(onFinanceChange) {
    var entries = new Map(), requests = new Map(), all = new Map(), sequence = 0;
    function key(actor,owner,id) { return JSON.stringify([actor,owner,String(id)]); }
    // The member projection drops child scope and retirement fields. Keep
    // only the eligible keys for the picker, never a copy of the document.
    function pickerKeys(rows,owner,id,activities) {
      function valid(value) {
        return typeof value === 'string' ? Boolean(value.trim()) : Number.isSafeInteger(value);
      }
      function matches(row,name,parent) {
        return !Object.hasOwn(row,name) || valid(row[name]) && String(row[name]) === String(parent);
      }
      function local(row) {
        return row && !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending &&
          matches(row,'ownerId',owner) && matches(row,'tripId',id);
      }
      var eligible = new Set(), seen = new Map(), legacy = 0;
      var visits = new Set(), claimed = new Set();
      if (!Array.isArray(rows)) return {keys:eligible,legacy,visits};
      // A shared display row does not carry relationships. Remember only the
      // keys still eligible as individual visits, never a source relationship.
      if (Array.isArray(activities)) for (const activity of activities) {
        if (!local(activity)) continue;
        for (const ref of [activity.savedPlaceId,activity.linkedHotelId])
          if (valid(ref)) claimed.add(String(ref));
      }
      for (var row of rows) {
        var admitted = local(row);
        // Legacy events without IDs can be exported only if the entire
        // unkeyed group is accounted for. They never become picker targets.
        if (row?.id == null || row.id === '') {
          legacy = admitted && legacy >= 0 ? legacy + 1 : -1;
          continue;
        }
        if (!valid(row.id)) legacy = -1;
        var value;
        try { value = String(row.id).trim(); } catch (_) { return {keys:new Set(),legacy:-1,visits:new Set()}; }
        // Count before filtering. A retired twin still makes a key ambiguous.
        if (seen.has(value)) {
          eligible.delete(seen.get(value));
          visits.delete(seen.get(value));
          continue;
        }
        seen.set(value,row.id);
        if (!valid(row.id) || !admitted) continue;
        eligible.add(row.id);
        if (activities !== undefined && (row.linkedActivityId == null || row.linkedActivityId === '') &&
            !claimed.has(String(row.id))) visits.add(row.id);
      }
      return {keys:eligible,legacy,visits};
    }
    return {
      separateVisits(trip) {
        return pickerKeys(trip.savedPlaces,trip.ownerId,trip.id,trip.activities || []).visits;
      },
      begin(actor,id,generation,expiresAt,owner=actor) {
        var ticket = ++sequence, withdrawn = false;
        function invalidate(k,entry) {
          if (!entry || entry.state === 'held') return;
          if (entry.state === 'available') withdrawn = true;
          entries.delete(k);
        }
        if (id == null) {
          all.set(actor,ticket);
          for (var [k,entry] of entries) if (entry.actor === actor) invalidate(k,entry);
        } else {
          var requested = key(actor,owner,id);
          requests.set(requested,ticket);
          invalidate(requested,entries.get(requested));
        }
        // A second read may supersede this one. Retire the presentation when proof
        // is lost, even if neither request ever provides a usable document.
        if (withdrawn) onFinanceChange?.(true);
        return function (row,state,ownsLease) {
          var k = key(actor,row.user_id,row.id);
          if (id != null && (owner !== row.user_id || String(id) !== String(row.id)) || (requests.get(k) || 0) > ticket ||
              (all.get(actor) || 0) > ticket) throw new Error('FINANCIAL_READ_SUPERSEDED');
          requests.set(k,ticket);
          var entry = {actor,generation,expiresAt:typeof expiresAt === 'function' ? expiresAt() : expiresAt,revision:row.revision,state,ownsLease};
          if (state === 'member') {
            entry.picker = {updatedAt:row.updated_at};
            for (var name of ['activities','savedPlaces'])
              entry.picker[name] = pickerKeys(row.payload?.[name],row.user_id,row.id,
                name === 'savedPlaces' ? row.payload?.activities || [] : undefined);
          }
          entries.set(k,entry);
          if (state === 'held' || state === 'available') onFinanceChange?.();
        };
      },
      available(actor,trip,generation,now) {
        var entry = entries.get(key(actor,actor,trip.id));
        return Boolean(entry && entry.state === 'available' && entry.generation === generation &&
          entry.expiresAt > now && entry.revision === trip.cloudRevision && (!entry.ownsLease || entry.ownsLease()));
      },
      held(actor,id,generation) {
        var owner = actor;
        var entry = entries.get(key(actor,owner,id));
        return Boolean(entry && entry.generation === generation && entry.state === 'held');
      },
      member(actor,trip,generation,now) {
        var entry = entries.get(key(actor,trip.ownerId,trip.id));
        return Boolean(entry && entry.state === 'member' && entry.generation === generation &&
          entry.expiresAt > now && (!entry.ownsLease || entry.ownsLease()));
      },
      memberPicker(actor,trip,generation,now,view,plan = false,schedule = false) {
        var entry = entries.get(key(actor,trip.ownerId,trip.id));
        if (!this.member(actor,trip,generation,now) || !entry?.picker ||
            entry.revision !== trip.cloudRevision || entry.picker.updatedAt !== trip.cloudUpdatedAt) return null;
        var selected = {...view};
        for (var name of ['activities','savedPlaces']) {
          if (!Array.isArray(view[name])) continue;
          const appointments = plan && schedule && name === 'savedPlaces';
          var local = pickerKeys(trip[name],trip.ownerId,trip.id,appointments ? trip.activities || [] : undefined);
          const proof = entry.picker[name];
          const legacy = plan && name === 'activities' && local.legacy > 0 && local.legacy === proof.legacy;
          const allowed = row => row.id == null || row.id === '' ? legacy :
            local.keys.has(row.id) && proof.keys.has(row.id) &&
              (!appointments || local.visits.has(row.id) && proof.visits.has(row.id));
          selected[name] = plan ? view[name].map(row => allowed(row) ? row : null) : view[name].filter(allowed);
        }
        return selected;
      },
      reset() { entries.clear(); requests.clear(); all.clear(); }
    };
  }
  function projectCachedTrip(trip,actor,allowPrivate) {
    if (!trip) return trip;
    // A device-only draft has no server row. A server-linked trip needs an owner proof.
    var remote = trip.cloudRevision != null || Boolean(trip.cloudUpdatedAt) || trip.syncStatus === 'synced';
    if (trip.ownerId === actor && actor && (!remote || allowPrivate) || !actor && !trip.ownerId && !remote)
      return trip;
    var view = projectSharedItinerary(trip);
    for (var key of ['cloudRevision','cloudUpdatedAt','syncStatus','syncMutationId','deletedAt','deletePending']) {
      if (['string','number','boolean'].includes(typeof trip[key])) view[key] = trip[key];
    }
    return view;
  }
  function sharedCacheView(trip,actor) {
    if (trip?.ownerId && trip.ownerId !== actor && !ownerProjectionGuard.member(actor,trip,authGeneration,Date.now()))
      return null;
    return projectCachedTrip(trip,actor,trip && ownerProjectionGuard.available(actor,trip,authGeneration,Date.now()));
  }
  function visibleTrips(trips, placesRoute, planRoute) {
    var actor = activeUserId();
    if (trips.readFailure) return trips;
    return trips.map(function (trip) {
      var view = sharedCacheView(trip,actor);
      if (planRoute) {
        if (!view || !actor || !trip.ownerId || planRoute.ownerId !== trip.ownerId ||
            planRoute.tripId !== String(trip.id) || trip.deleted || trip.deletedAt ||
            trip.deleted_at || trip.deletePending) return null;
        if (actor !== trip.ownerId) return hasUnsyncedChanges(trip) ? null :
          ownerProjectionGuard.memberPicker(actor,trip,authGeneration,Date.now(),view,true,planRoute.schedule);
        if (planRoute.schedule && Array.isArray(view.savedPlaces)) {
          const separate = ownerProjectionGuard.separateVisits(trip);
          const savedPlaces = view.savedPlaces.map(place => place && separate.has(place.id) ? place : null);
          if (view === trip) return {...view,savedPlaces};
          view.savedPlaces = savedPlaces;
        }
        if (view === trip) return view;
        var current = currentSessionLease();
        if (current?.actor !== actor || current.generation !== authGeneration ||
            !(current.expiresAt > Date.now())) return null;
        // The reduced projection omits child scope and retirement flags. Mask
        // invalid positions without changing the editor's copy or array order.
        for (var name of ['activities','savedPlaces']) {
          if (!Array.isArray(view[name])) continue;
          view[name] = view[name].map(function (item,index) {
            var row = trip[name][index];
            if (!row || row.deleted || row.deletedAt || row.deleted_at || row.deletePending ||
                row.id != null && row.id !== '' && !valid(row.id) ||
                Object.hasOwn(row,'ownerId') && (!valid(row.ownerId) || String(row.ownerId) !== actor) ||
                Object.hasOwn(row,'tripId') && (!valid(row.tripId) || String(row.tripId) !== planRoute.tripId))
              return null;
            return item;
          });
        }
        return view;
      }
      // A member's chat picker is a read-only consumer. Never narrow the
      // editor's normal projection, storage or mutation base.
      if (view && actor && trip.ownerId && actor !== trip.ownerId &&
          placesRoute?.ownerId === trip.ownerId && placesRoute.tripId === String(trip.id)) {
        if (hasUnsyncedChanges(trip) || trip.deleted || trip.deletedAt ||
            trip.deleted_at || trip.deletePending) return null;
        return ownerProjectionGuard.memberPicker(actor,trip,authGeneration,Date.now(),view);
      }
      // Only the selected owner's reduced Places read.
      if (!placesRoute || !actor || !view || view === trip || actor !== trip.ownerId ||
          placesRoute.ownerId !== actor || placesRoute.tripId !== String(trip.id) ||
          !Array.isArray(view.savedPlaces)) return view;
      var lease = currentSessionLease(), ids = new Set();
      function valid(key) { return typeof key === 'string' ? !!key.trim() : Number.isSafeInteger(key); }
      // Check the source before relying on scalars that omit identity and retirement.
      // Withhold a mixed list as a whole so filtering cannot make a duplicate unique.
      var complete = lease?.actor === actor && lease.generation === authGeneration &&
        lease.expiresAt > Date.now() && !ownerProjectionGuard.held(actor,trip.id,authGeneration) &&
        trip.savedPlaces.every(function (row) {
          if (!row || !valid(row.id) || ids.has(String(row.id)) || row.deleted || row.deletedAt ||
              row.deleted_at || row.deletePending ||
              Object.hasOwn(row,'ownerId') && (!valid(row.ownerId) || String(row.ownerId) !== actor) ||
              Object.hasOwn(row,'tripId') && (!valid(row.tripId) || String(row.tripId) !== placesRoute.tripId)) return false;
          ids.add(String(row.id));
          return true;
        });
      if (!complete) view.savedPlaces = [];
      else for (var row of view.savedPlaces) {
        delete row.image;
        delete row.imageUrl;
      }
      return view;
    }).filter(Boolean);
  }
  function pendingRecovery(row) {
    return row && (hasUnsyncedChanges(row) || row.syncConflict || row.deletePending);
  }
  function retainPendingCopies(actor,trip) {
    if (!trip?.ownerId || !actor) return;
    var backup = readTripListStrict(USER_STORAGE_PREFIX + actor).find(row => tripIdentity(row,actor) === tripIdentity(trip,actor));
    if (pendingRecovery(trip) || pendingRecovery(backup)) throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
  }
  async function readBoundFinancialRows(client,actor,current,owner,id,expected,onProof) {
    var generation = authGeneration;
    if (!actor || !current()) throw authContextError();
    var expiresAt = 0, openingLease = currentSessionLease();
    var observe = ownerProjectionGuard.begin(actor,id,generation,() => expiresAt,owner || actor);
    var session;
    if (authV2Enabled) session = await (await getBroker()).getSession();
    else {
      var result = await client.auth.getSession();
      if (result.error) throw result.error;
      session = result.data?.session;
    }
    // A refresh can shorten (or retire) a grant without changing the account generation.
    var bound = Boolean(expected || openingLease || session?.access_token);
    var claims = bound ? readLeaseClaims(session) : null;
    if (bound && (!openingLease || !claims)) throw authContextError();
    expiresAt = bound ? Math.min(claims.until, openingLease.expiresAt) : Number(session?.expires_at) * 1000;
    function authorized() {
      return current() && authGeneration === generation && session?.user?.id === actor && Date.now() < expiresAt &&
        (!bound || claims?.id === observedLease?.id && currentSessionLease()?.lineage === openingLease.lineage &&
          (!expected || expected.lineage === openingLease.lineage));
    }
    if (!authorized()) throw authContextError();
    // A full-sync page can predate a confirmed deletion in the same account.
    // Pending deletions still have a recovery copy and must retain projection errors.
    function retired(row) {
      return row.user_id === actor && isTripDeleted(row.id,actor) && !storedTrip(row.id,actor) &&
        !readTripListStrict(USER_STORAGE_PREFIX + actor).some(trip => trip.ownerId === actor && String(trip.id) === row.id);
    }
    return readFinancialTripRows(client,actor,authorized,owner,id,function (row,state,personal) {
      if (expected && (row.revision !== expected.cloudRevision ||
          Date.parse(row.updated_at) !== Date.parse(expected.cloudUpdatedAt)))
        throw cloudError('REBASE_REQUIRED');
      if (state === 'available' && expected?.matchesOwnerDocument && !expected.matchesOwnerDocument(personal))
        throw cloudError('REBASE_REQUIRED');
      observe(row,state,projectionLeaseCheck(openingLease?.lineage, expected?.ownsLease));
      onProof?.(row,state);
    },owner == null && id == null ? retired : undefined);
  }

  // Read the canonical account snapshot without activating another account or Auth.
  // Keep only the public lineage token in the cache, never the session or the document.
  function projectionLeaseCheck(lineage, extra) {
    if (!lineage) return extra;
    return () => currentSessionLease()?.lineage === lineage && (!extra || extra());
  }

  function getCachedTrips() {
    if (localStorageStatus().state !== 'READY') return [];
    var owner = activeUserId();
    if (!owner) return [];
    var backup = readTripList(USER_STORAGE_PREFIX + owner);
    var authorized = new Set(backup.map(function (trip) { return tripIdentity(trip, owner); }));
    var local = getLocalTrips();
    if (local.readFailure) {
      // A stale projection from a different owner cannot supply display
      // data. Before SDK bootstrap keep only this marker owner's visible
      // backup, never a shared row, an active row or a pending choice.
      if (!sdkIdentityKnown && local.readFailure.code==='LOCAL_CACHE_INVALID' && !hasLegacyCloudIntent(owner))
        return visibleTrips(backup.filter(function(row){return row?.ownerId===owner;}));
      return local;
    }
    var active = local.filter(function (trip) {
      return String(trip.ownerId || '') === owner || authorized.has(tripIdentity(trip, owner));
    });
    try { return visibleTrips(mergeActiveTripsWithBackup(active, backup, owner)); }
    catch (error) {
      if (error.code !== 'LEGACY_RECONCILIATION_REQUIRED') throw error;
      var unavailable = [];
      Object.defineProperty(unavailable, 'readFailure', {value:error});
      return unavailable;
    }
  }

  async function getSession() {
    if (authV2Enabled) return (await getBroker()).getSession();
    var generation = authGeneration, initialLeaseObservation = leaseObservation;
    var projectedAtStart = projectedUserId();
    var client = await getClient();
    if (generation !== authGeneration) throw authContextError();
    var result = await client.auth.getSession();
    if (generation !== authGeneration) throw authContextError();
    if (result.error) throw result.error;
    var session = result.data.session;
    if (initialLeaseObservation===leaseObservation &&
        (session || typeof navigator==='undefined' || navigator.onLine!==false))
      checkFinancialTransition('INITIAL_SESSION',session);
    var sessionOwner = session && session.user ? String(session.user.id) : '';
    if (projectedAtStart !== projectedUserId() &&
        (!sessionOwner || projectedUserId() !== sessionOwner)) throw authContextError();
    // A changed session can recover a missed SDK notification only when the
    // local partition already names the same owner. Neither the marker nor a
    // stale read alone can replace a newer SDK identity. In particular, a
    // failed B projection leaves B unavailable rather than readopting A.
    if (sdkIdentityKnown && sessionOwner !== sdkUserId &&
        (!storageReady || projectedUserId() !== sessionOwner) &&
        !(sdkUserId === '' && projectedUserId() === '' && sessionOwner)) throw authContextError();
    if (sdkIdentityKnown && storageReady && projectedUserId() !== sdkUserId &&
        projectedUserId() !== sessionOwner) throw authContextError();
    if (session || typeof navigator === 'undefined' || navigator.onLine !== false) {
      var storageError = await projectSdkStorageForAuth(sessionOwner);
      if (storageError?.code === 'LEGACY_CLOUD_RESOLUTION_PENDING' && sessionOwner &&
          projectedUserId() === sessionOwner && hasLegacyCloudIntent(sessionOwner)) {
        if (readLegacyCloudIntent(sessionOwner)?.record.version===2) throw storageError;
        await resumeLegacyCloudChoice(sessionOwner, authGeneration);
      } else if (storageError) throw storageError;
    }
    if (generation !== authGeneration && sessionOwner !== sdkUserId) throw authContextError();
    if (initialLeaseObservation === leaseObservation) finishSessionLease(observeSessionLease('INITIAL_SESSION', session));
    return session;
  }

  async function assertMfaReadyForPersonalData() {
    if (authV2Enabled) { await (await getBroker()).getPrivateSession(); return; }
    var client = await getClient();
    if (!client.auth || !client.auth.mfa || typeof client.auth.mfa.getAuthenticatorAssuranceLevel !== 'function') return;
    var assuranceResult = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceResult.error) throw assuranceResult.error;
    var assurance = assuranceResult.data || {};
    if (assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
      var mfaError = new Error('MFA_REQUIRED');
      mfaError.code = 'MFA_REQUIRED';
      throw mfaError;
    }
  }

  async function getPrivateStorageSession() {
    if (authV2Enabled) return (await getBroker()).getPrivateSession();
    var generation = authGeneration;
    var client = await getClient();
    if (generation !== authGeneration) throw authContextError();
    var sessionResult = await client.auth.getSession();
    if (generation !== authGeneration) throw authContextError();
    if (sessionResult.error) throw sessionResult.error;
    var session = sessionResult.data.session;
    checkFinancialTransition('INITIAL_SESSION',session);
    if (sdkIdentityKnown && String(session && session.user && session.user.id || '') !== sdkUserId)
      throw authContextError();
    if (!session || !session.user) {
      var signedOutError = new Error('STORAGE_SIGN_IN_REQUIRED');
      signedOutError.code = 'STORAGE_SIGN_IN_REQUIRED';
      throw signedOutError;
    }
    var assuranceResult = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (generation !== authGeneration) throw authContextError();
    if (assuranceResult.error) throw assuranceResult.error;
    var assurance = assuranceResult.data || {};
    if (assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
      var mfaError = new Error('MFA_REQUIRED');
      mfaError.code = 'MFA_REQUIRED';
      throw mfaError;
    }
    var storageError = await projectSdkStorageForAuth(session.user.id);
    if (storageError) throw storageError;
    return { client: client, session: session, assurance: assurance };
  }

  async function listCloudTrips() {
    var actor = activeUserId(), generation = authGeneration;
    var client = await getClient();
    return readBoundFinancialRows(client,actor,() => actor === activeUserId() && generation === authGeneration);
  }

  function cloneTrip(trip) {
    return JSON.parse(JSON.stringify(trip));
  }

  function stripTransientSyncState(payload, preserveSynced) {
    ['syncStatus', 'syncMutationId', 'syncDispatch', 'syncConflict', 'syncSaveAck', 'syncSmartUndo', 'syncExpenseRecovery', 'deletePending', 'deleteMutationId'].forEach(function (key) {
      if (key === 'syncStatus' && preserveSynced === true && payload.syncStatus === 'synced') return;
      delete payload[key];
    });
    return payload;
  }

  function tripForCloud(trip) {
    return stripTransientSyncState(cloneTrip(trip));
  }

  function canonicalSavePayload(payload) {
    return JSON.stringify(payload, function (key, value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(Object.keys(value).sort().map(function (name) { return [name, value[name]]; }));
    });
  }

  function validDeletion(revision, deletedAt, base) {
    return Number.isSafeInteger(base) && base >= 0 && Number.isSafeInteger(revision) && revision > base &&
      typeof deletedAt === 'string' && Number.isFinite(Date.parse(deletedAt));
  }

  function assertDeletionAck(response, base) {
    // A status alone is insufficient, including on a last-mutation collision.
    if (response.result_status !== 'deleted' ||
        !validDeletion(response.result_revision, response.result_deleted_at, base) ||
        typeof response.result_updated_at !== 'string' || !Number.isFinite(Date.parse(response.result_updated_at)))
      throw cloudError('TRIP_WRITE_UNCONFIRMED');
  }

  async function listCloudTripTombstones() {
    var client = await getClient();
    if (typeof client.rpc !== 'function') return [];
    var result = await client.rpc('list_travel_trip_tombstones');
    if (result.error) {
      if (isMissingRpc(result.error, 'list_travel_trip_tombstones')) return [];
      throw result.error;
    }
    if (!Array.isArray(result.data)) throw cloudError('TRIP_PROJECTION_INVALID');
    return result.data.map(function (row) {
      if (typeof row?.owner_id !== 'string' || !row.owner_id.trim() ||
          typeof row.trip_id !== 'string' || !row.trip_id.trim() ||
          !validDeletion(row.revision, row.deleted_at, 0))
        throw cloudError('TRIP_PROJECTION_INVALID');
      return {ownerId: row.owner_id, id: row.trip_id, cloudRevision: row.revision, deletedAt: row.deleted_at};
    });
  }

  function nextSaveTimestamp(trip) {
    lastSaveTime = Math.max(Date.now(), lastSaveTime + 1, tripTimestamp(trip) + 1);
    return new Date(lastSaveTime).toISOString();
  }

  function localTripFor(snapshot) {
    return snapshot ? findLocalTrip(snapshot.id, String(snapshot.ownerId || '')) : null;
  }

  function findLocalTrip(id, ownerId) {
    var matches = getLocalTrips().filter(function (trip) {
      return String(trip.id) === String(id) && String(trip.ownerId || '') === ownerId;
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function assertWriteActor(actor, generation,financialTripId) {
    if (financialTripId != null && ownerProjectionGuard.held(actor,financialTripId,generation))
      throw cloudError('BUDGET_ACCESS_FORBIDDEN');
    if (!actor || (authV2Enabled ? authV2User !== actor :
        !sdkIdentityKnown || sdkUserId !== actor || !storageReady)) throw authContextError();
    assertActiveUser(actor, generation);
  }

  function withProjectionLock(actor, generation, operation, assertActor, acquire) {
    assertActor = assertActor || assertWriteActor;
    assertActor(actor, generation);
    return requestProjectionLock(function () {
      assertActor(actor, generation);
      return operation();
    }, acquire);
  }

  function requestProjectionLock(operation, acquire) {
    var locks = window.navigator?.locks;
    if (!locks || typeof locks.request !== 'function')
      throw localStorageFailure(null, 'LOCK_UNAVAILABLE', 'NOT_WRITTEN');
    // All trips share one active projection. Per-trip keys cannot serialize these array writes.
    var name = 'travelmate:trip-projection:v1';
    function run(lock) {
      if (lock?.name !== name || lock.mode !== 'exclusive') throw localStorageFailure(null, 'LOCK_UNAVAILABLE', 'NOT_WRITTEN');
      return operation();
    }
    return acquire ? acquire(locks,name,run) : locks.request(name, {mode: 'exclusive'}, run);
  }

  async function verifyTripWriter(actor, owner, id, generation) {
    assertWriteActor(actor, generation);
    if (owner === actor) return;
    if (!owner || !id || window.navigator?.onLine === false) throw cloudError('TRIP_EDIT_FORBIDDEN');
    await assertMfaReadyForPersonalData();
    var allowed = await canEditSharedTrip(owner, id);
    assertWriteActor(actor, generation);
    if (!allowed) throw cloudError('TRIP_EDIT_FORBIDDEN');
  }

  function storedTrip(id, owner) {
    var matches = getLocalTripsStrict().filter(function (row) {
      return String(row.id) === String(id) && String(row.ownerId || '') === owner;
    });
    if (matches.length > 1) throw localStorageFailure(null, 'TRIP_IDENTITY_AMBIGUOUS', 'NOT_WRITTEN');
    return matches[0] || null;
  }

  function pendingIdentity(row, actor) {
    return JSON.stringify([actor, row.ownerId, row.id, row.syncMutationId, tripForCloud(row)]);
  }

  function clearPendingHeads() {
    activeSaves.clear();
    admittedHeads.clear();
    activityAppendAcks.clear();
    if (witnessChannel) witnessChannel.close();
    witnessChannel = null;
  }

  async function identityDigest(identity) {
    if (!window.crypto?.subtle || typeof TextEncoder !== 'function') return null;
    var digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
    return Array.from(new Uint8Array(digest), function (n) { return n.toString(16).padStart(2,'0'); }).join('');
  }

  async function smartTripUndoProof(lease, tripId) {
    var observed = observedLease;
    if (!tripId || !observed || !lease || currentSessionLease() !== lease) return null;
    try {
      var proof = await identityDigest(JSON.stringify(['smart-trip-undo',lease.actor,tripId,observed.id]));
      return currentSessionLease()?.lineage === lease.lineage && observedLease?.id === observed.id ? proof : null;
    } catch (_) { return null; }
  }

  function rememberPending(row, actor, generation) {
    var identity = pendingIdentity(row, actor);
    var evidence = {identity:identity, actor:actor, generation:generation, mutation:row.syncMutationId};
    admittedHeads.set(tripIdentity(row, actor), evidence);
    if (typeof BroadcastChannel !== 'function' || !window.crypto?.subtle) return;
    try {
      if (!witnessChannel) {
        witnessChannel = new BroadcastChannel('travelmate:pending-writer:v1');
        witnessChannel.onmessage = async function (event) {
          var ask = event.data;
          if (ask?.kind !== 'query' || typeof ask.challenge !== 'string' || typeof ask.digest !== 'string') return;
          var key = Array.from(admittedHeads.keys()).find(function (id) { return admittedHeads.get(id).mutation === ask.mutation; });
          var head = key && admittedHeads.get(key);
          if (!head) return;
          try {
            if (await identityDigest(head.identity) !== ask.digest || admittedHeads.get(key) !== head) return;
            assertWriteActor(head.actor, head.generation);
            witnessChannel?.postMessage({kind:'witness', challenge:ask.challenge, digest:ask.digest});
          } catch (_) { /* A retired or unavailable document supplies no witness. */ }
        };
      }
    } catch (_) { /* Local provenance remains valid in this document alone. */ }
  }

  async function guardPendingHead(row, actor, generation) {
    if (!row || !row.syncMutationId && !['pending','failed','unknown'].includes(row.syncStatus)) return;
    var identity = pendingIdentity(row, actor), head = admittedHeads.get(tripIdentity(row, actor));
    if (head?.identity === identity && head.generation === generation) return;
    var digest = row.syncMutationId && typeof BroadcastChannel === 'function' && await identityDigest(identity);
    if (digest && window.crypto?.getRandomValues) {
      var channel = new BroadcastChannel('travelmate:pending-writer:v1');
      try {
        var challenge = Array.from(window.crypto.getRandomValues(new Uint32Array(4))).join('.');
        var witnessed = await new Promise(function (resolve) {
          var timer = setTimeout(function () { resolve(false); }, 700);
          channel.onmessage = function (event) {
            if (event.data?.kind === 'witness' && event.data.challenge === challenge && event.data.digest === digest) {
              clearTimeout(timer); resolve(true);
            }
          };
          channel.postMessage({kind:'query', challenge:challenge, mutation:row.syncMutationId, digest:digest});
        });
        assertWriteActor(actor, generation);
        if (witnessed) return;
      } finally { channel.close(); }
    }
    // A live cooperating document can attest to the exact edit. After restart only exact retry is allowed.
    throw localStorageFailure(null, 'PENDING_WRITER_UNVERIFIED', 'NOT_WRITTEN');
  }

  function ownedTripEditScope(baseline, actor, generation, stillCurrent) {
    var id = String(baseline?.id || ''), owner = String(baseline?.ownerId || '');
    var lease = currentSessionLease();
    if (!id || !owner || owner !== actor || lease?.actor !== actor ||
        lease.generation !== generation || !lease.lineage || typeof stillCurrent !== 'function')
      throw authContextError();
    return {actor, id, owner, generation, lineage:lease.lineage, cloudRevision:baseline.cloudRevision,
      cloudUpdatedAt:baseline.cloudUpdatedAt, stillCurrent};
  }

  function applyOwnedTripDelta(current, baseline, changes) {
    var keys = Object.keys(changes);
    var matches = (trip,key) => JSON.stringify(trip[key]) === JSON.stringify(changes[key]);
    if (keys.every(key => matches(current,key))) return false;
    if (keys.some(key => !matches(current,key) && JSON.stringify(current[key]) !== JSON.stringify(baseline[key])))
      throw cloudError('TRIP_FIELD_CONFLICT');
    return {...current,...changes};
  }

  // Only dates that the new range would remove need review. Do not turn an
  // existing out-of-range record into a veto on an unrelated field edit.
  function displacedHomeItems(trip, start, end) {
    var issues = [];
    if (!(start > trip.start || end < trip.end) || !(start <= end)) return issues;
    function removed(date) {
      return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        date >= trip.start && date <= trip.end && (date < start || date > end);
    }
    function valid(value) {
      return typeof value === 'string' ? !!value.trim() : Number.isSafeInteger(value);
    }
    function inScope(item) {
      return item && !item.deleted && !item.deletedAt && !item.deleted_at && !item.deletePending &&
        (!Object.hasOwn(item,'ownerId') || valid(item.ownerId) && String(item.ownerId) === String(trip.ownerId)) &&
        (!Object.hasOwn(item,'tripId') || valid(item.tripId) && String(item.tripId) === String(trip.id));
    }
    for (var field of ['activities','expenses','savedPlaces','memories','transport','flights','hotels','lodging','accommodations','bookings','itinerary']) {
      if (!Array.isArray(trip[field])) continue;
      trip[field].forEach(function (item,index) {
        if (!inScope(item)) return;
        var date = [item.date,item.localDate,item.startDate,item.endDate].find(removed);
        if (!date) return;
        if (!valid(item.id)) {
          issues.push({field:'itinerary',id:'',date:''});
          return;
        }
        var name = field === 'expenses' ? item.category : item.title || item.name;
        issues.push({field, index, date, id:item.id == null ? '' : String(item.id),
          name:typeof name === 'string' ? name : ''});
      });
    }
    for (var field of ['dayNotes','dayModes']) {
      Object.keys(trip[field] || {}).forEach(function (date) {
        if (removed(date) && trip[field][date]) issues.push({field,date,id:date});
      });
    }
    return issues;
  }

  function reviewOwnedHomeDates(id, actor, generation, start, end) {
    if (!actor || actor !== activeUserId() || generation !== authGeneration) return [];
    var row = storedTrip(id,actor);
    if (!row || row.ownerId !== actor || row.deletePending || isTripDeleted(row,actor) ||
        sharedCacheView(row,actor) !== row) return [];
    return displacedHomeItems(row,start,end);
  }

  function homeEditDelta(baseline, changes) {
    var keys = Object.keys(changes);
    if (!keys.length || keys.some(key => key === 'isActive' ? typeof changes[key] !== 'boolean' :
        !['name','city','start','end','description'].includes(key) || typeof changes[key] !== 'string'))
      throw cloudError('INVALID_HOME_FIELD');
    var delta = {...changes};
    if (keys.includes('start') || keys.includes('end')) {
      delta.start = Object.hasOwn(changes,'start') ? changes.start : baseline.start;
      delta.end = Object.hasOwn(changes,'end') ? changes.end : baseline.end;
      function civilTime(date) {
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
        var time = Date.parse(date+'T00:00:00Z');
        return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === date ? time : NaN;
      }
      delta.days = (civilTime(delta.end) - civilTime(delta.start)) / 86400000 + 1;
      if (!(delta.days >= 1 && delta.days <= 60)) throw cloudError('INVALID_TRIP_DATES');
    }
    return delta;
  }

  async function refreshOwnedItineraryProjection(baseline, stillCurrent, bindProofToLease) {
    var actor = activeUserId(), generation = authGeneration;
    var scope = ownedTripEditScope(baseline,actor,generation,stillCurrent);
    function admitted() {
      return actor === activeUserId() && generation === authGeneration &&
        currentSessionLease()?.lineage === scope.lineage && stillCurrent();
    }
    if (bindProofToLease)
      scope.ownsLease = () => currentSessionLease()?.lineage === scope.lineage && authGeneration === generation;
    function currentRow() {
      if (!admitted()) throw authContextError();
      var row = storedTrip(scope.id,scope.owner);
      if (!row || row.deletePending || row.deletedAt || row.syncConflict ||
          row.cloudRevision !== scope.cloudRevision || row.cloudUpdatedAt !== scope.cloudUpdatedAt ||
          row.syncMutationId !== baseline.syncMutationId || row.updatedAt !== baseline.updatedAt)
        throw cloudError('REBASE_REQUIRED');
      return row;
    }
    var row = currentRow();
    if (sharedCacheView(row,actor) === row) return true;
    if (row.syncStatus !== 'synced' || pendingRecovery(row) ||
        !Number.isSafeInteger(scope.cloudRevision) || scope.cloudRevision < 1 ||
        window.navigator?.onLine === false || ownerProjectionGuard.held(actor,scope.id,generation))
      return false;
    // Refresh proof for this exact snapshot. The write path still checks it under the projection lock.
    var reading = true;
    try {
      var request = runBoundedWrite(fetchCloudTripVersion(scope.id,scope.owner,actor,true,scope,
        () => reading && admitted()));
      if (bindProofToLease) {
        var flight = {done:() => request.then(Boolean,() => false), scope, admitted, snapshot:JSON.stringify(row)};
        itineraryReads.set(scope.id,flight);
      }
      var remote = await request;
      row = currentRow();
      return Boolean(remote && sharedCacheView(row,actor) === row);
    } finally {
      reading = false;
      if (flight && itineraryReads.get(scope.id) === flight) itineraryReads.delete(scope.id);
    }
  }

  function isAcknowledgedSmartMove(pending, active) {
    var actor = activeUserId(), move = pending?.syncSmartUndo;
    return Boolean(actor && pending?.ownerId === actor && active?.ownerId === actor &&
      move?.operationId && pending.syncMutationId &&
      move.operationId === active.syncSmartUndo?.operationId &&
      move.appliedAt === pending.updatedAt && move.appliedAt === active.updatedAt &&
      isAcknowledgedBackupWrite(active,pending,actor));
  }

  function refreshAcknowledgedActivityAppend(baseline, itinerary) {
    if (!itinerary?.ordinaryAppend || typeof itinerary.stillCurrent !== 'function') return null;
    var {actor, owner, id, generation, lineage} = itinerary;
    if (!actor || actor !== owner || actor !== activeUserId() || generation !== authGeneration ||
        !lineage || currentSessionLease()?.lineage !== lineage) return null;
    var key = tripIdentity(baseline,actor), ack = activityAppendAcks.get(key);
    if (!ack || ack.lineage !== lineage || ack.generation !== generation ||
        ack.revision !== baseline.cloudRevision || ack.timestamp !== baseline.cloudUpdatedAt) return null;
    function stillCurrent() {
      if (activityAppendAcks.get(key) !== ack || !itinerary.stillCurrent()) return false;
      var row = storedTrip(id,owner);
      if (!row || row.syncStatus !== 'synced' || pendingRecovery(row) ||
          (!authV2Enabled && row.syncSaveAck?.mutationId !== ack.mutationId) ||
          canonicalSavePayload(tripForCloud(row)) !== ack.bytes) return false;
      if (authV2Enabled) return true;
      var copies = readTripListStrict(USER_STORAGE_PREFIX + actor)
        .filter(copy => String(copy.id) === id && copy.ownerId === owner);
      return copies.length === 1 && JSON.stringify(copies[0]) === JSON.stringify(row);
    }
    return refreshOwnedItineraryProjection(baseline,stillCurrent,true);
  }

  async function editOwnedHomeFields(baseline, changes, actor, generation, stillCurrent, waitForAck) {
    var before = cloneTrip(baseline);
    var scope = ownedTripEditScope(before,actor,generation,stillCurrent);
    var delta = homeEditDelta(before,changes);
    var row = storedTrip(scope.id,scope.owner);
    if (row?.syncStatus === 'synced' && !pendingRecovery(row) &&
        Number.isSafeInteger(scope.cloudRevision) && scope.cloudRevision > 0 &&
        row.cloudRevision === scope.cloudRevision && row.cloudUpdatedAt === scope.cloudUpdatedAt &&
        window.navigator?.onLine !== false &&
        !ownerProjectionGuard.held(actor,scope.id,generation) &&
        !ownerProjectionGuard.available(actor,row,generation,Date.now())) {
      // A save ACK is version metadata, not owner projection authority.
      var reading = true;
      var readCurrent = () => reading && currentSessionLease()?.lineage === scope.lineage && stillCurrent();
      if (!readCurrent()) throw authContextError();
      try {
        var remote = await runBoundedWrite(fetchCloudTripVersion(scope.id,scope.owner,actor,true,scope,readCurrent));
        if (!readCurrent()) throw authContextError();
        if (!remote) throw cloudError('ITINERARY_AUTHORITY_UNAVAILABLE');
      } finally {
        reading = false;
      }
    }
    var changed = false;
    var snapshot = await editTripFieldsUnderLock(scope.id,scope.owner,actor,generation,undefined,function (current) {
      var next = applyOwnedTripDelta(current,before,delta);
      if (next && delta.days && displacedHomeItems(current,next.start,next.end).length)
        throw cloudError('TRIP_DATE_RANGE_REVIEW');
      changed = Boolean(next);
      return next;
    },undefined,scope,!waitForAck);
    if (!snapshot) return {saved:false};
    assertWriteActor(actor,generation);
    if (!waitForAck) return {saved:true};
    if (!changed) return {saved:!pendingRecovery(snapshot)};
    return enqueueTripSave(snapshot,actor);
  }

  async function appendOwnedMateAnswer(baseline, answer, actor, generation, lineage, stillCurrent) {
    var before = cloneTrip(baseline), note = cloneTrip(answer);
    var scope = ownedTripEditScope(before, actor, generation, stillCurrent);
    if (scope.lineage !== lineage) throw authContextError();
    if (typeof note?.id !== 'string' || !note.id || typeof note.question !== 'string' ||
        !note.question.trim() || typeof note.answer !== 'string' || !note.answer.trim() ||
        note.deleted || note.deletedAt || note.deleted_at || note.deletePending ||
        (note.tripId != null && note.tripId !== scope.id) ||
        (note.ownerId != null && note.ownerId !== scope.owner)) throw cloudError('INVALID_MATE_ANSWER');

    var changed = false;
    var snapshot = await editTripFields(scope.id, scope.owner, actor, generation, undefined, function (current) {
      if (current.updatedAt !== before.updatedAt || current.syncMutationId !== before.syncMutationId ||
          JSON.stringify(current.aiNotes) !== JSON.stringify(before.aiNotes)) throw cloudError('REBASE_REQUIRED');
      if (current.aiNotes != null && !Array.isArray(current.aiNotes)) throw cloudError('INVALID_MATE_ARCHIVE');
      var notes = current.aiNotes || [];
      var responseId = note.responseId ? String(note.responseId) : '';
      if (notes.some(item => item && (responseId ? String(item.responseId || '') === responseId :
          item.question === note.question && item.answer === note.answer))) return false;
      note.id = 'navo-note-' + mutationId();
      changed = true;
      return {...current, aiNotes:[note, ...notes]};
    }, undefined, scope);
    if (!snapshot || !stillCurrent() || currentSessionLease()?.lineage !== lineage ||
        (changed && JSON.stringify(snapshot.aiNotes?.[0]) !== JSON.stringify(note)))
      throw cloudError('TRIP_SAVE_UNCONFIRMED');
    return changed;
  }

  async function editTripFields(id, owner, actor, generation, delay, build, placeLineage, itinerary, archiveLineage, budgetWriteCurrent) {
    return editTripFieldsUnderLock(id,owner,actor,generation,delay,build,placeLineage,itinerary,true,archiveLineage,undefined,budgetWriteCurrent);
  }

  async function editTripFieldsUnderLock(id, owner, actor, generation, delay, build, placeLineage, itinerary, deferSave, archiveLineage, pendingBudget, budgetWriteCurrent) {
    return withProjectionLock(actor, generation, async function () {
      function selectCurrent() {
        if (itinerary && !authV2Enabled && owner === actor) {
          // Compare the target rows as stored before consulting the display projection.
          // An ACK can explain a torn mirror, but only for the exact submitted payload.
          var matches = row => row && String(row.ownerId || '') === owner && String(row.id) === String(id);
          var activeRows = readTripListStrict(STORAGE_KEY).filter(matches);
          var backupRows = readTripListStrict(USER_STORAGE_PREFIX + actor).filter(matches);
          if ((activeRows.length || backupRows.length) &&
              (activeRows.length !== 1 || backupRows.length !== 1 ||
               JSON.stringify(activeRows[0]) !== JSON.stringify(backupRows[0]) &&
               !isAcknowledgedBackupWrite(activeRows[0], backupRows[0], actor)))
            throw localStorageFailure(null, 'LEGACY_RECONCILIATION_REQUIRED', 'NOT_WRITTEN');
        }
        return storedTrip(id, owner);
      }
      // Capture the owner's legacy pair on lock entry, before the first async yield.
      var inspectOnEntry = itinerary && !authV2Enabled && owner === actor;
      var opening = inspectOnEntry ? selectCurrent() : null;
      await verifyTripWriter(actor, owner, id, generation);
      assertWriteActor(actor, generation);
      var current = selectCurrent();
      if (inspectOnEntry && JSON.stringify(current) !== JSON.stringify(opening)) throw cloudError('REBASE_REQUIRED');
      if (!current || current.deletePending || isTripDeleted(current, actor)) return null;
      if (current.syncConflict) throw cloudError('REBASE_REQUIRED');
      function assertCurrent() {
        if (JSON.stringify(selectCurrent()) !== JSON.stringify(current)) throw cloudError('REBASE_REQUIRED');
      }
      await guardPendingHead(current, actor, generation);
      if (archiveLineage !== undefined) {
        // The archive confirmation may have waited behind a different session.
        // Read the SDK directly: getSession() would re-enter the projection lock.
        var session;
        if (authV2Enabled) session = await runBoundedWrite((await getBroker()).getSession());
        else {
          var result = await runBoundedWrite((await getClient()).auth.getSession());
          if (result.error) throw result.error;
          session = result.data?.session;
        }
        var claims = readLeaseClaims(session);
        if (!archiveLineage || owner !== actor || currentSessionLease()?.lineage !== archiveLineage ||
            !claims || claims.actor !== actor || claims.id !== observedLease?.id || claims.until <= Date.now())
          throw authContextError();
      }
      assertWriteActor(actor, generation);
      assertCurrent();
      var visible = sharedCacheView(current,actor);
      if (!visible) throw cloudError('TRIP_EDIT_FORBIDDEN');
      function assertPlaceAuthority() {
        if (placeLineage !== undefined && (owner !== actor || visible !== current ||
            currentSessionLease()?.lineage !== placeLineage))
          throw cloudError('PLACE_RELATION_UNAVAILABLE');
      }
      function assertItineraryAuthority() {
        if (!itinerary) return;
        // The read projection can hide fields even for the owner of a server-linked trip.
        if (actor !== owner || itinerary.actor !== actor || itinerary.owner !== owner ||
            itinerary.id !== String(id) || itinerary.generation !== generation ||
            !itinerary.lineage || currentSessionLease()?.lineage !== itinerary.lineage ||
            sharedCacheView(current, actor) !== current)
          throw cloudError('ITINERARY_AUTHORITY_UNAVAILABLE');
        if (itinerary.stillCurrent && !itinerary.stillCurrent(current)) throw authContextError();
        // An edit in a second tab cannot build on the pre-ACK revision of a dispatched move.
        if (itinerary.activities && current.syncMutationId && current.syncDispatch === 'attempted' &&
            current.syncSmartUndo?.operationId && current.syncSmartUndo.appliedAt === current.updatedAt)
          throw cloudError('SMART_MOVE_WAITING');
        if (current.cloudRevision !== itinerary.cloudRevision || current.cloudUpdatedAt !== itinerary.cloudUpdatedAt) {
          // A budget form can span its own acknowledgement. No other revision can advance it.
          if (!pendingBudget || current.syncMutationId || current.syncExpenseRecovery ||
              current.deletedAt || current.deleted_at || current.deleteMutationId ||
              !isAcknowledgedBackupWrite(current, pendingBudget, actor))
            throw cloudError('REBASE_REQUIRED');
        }
      }
      assertPlaceAuthority();
      assertItineraryAuthority();
      if (visible !== current && pendingRecovery(current)) throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
      var next = build(cloneTrip(visible));
      if (next == null) return null;
      if (next === false) return cloneTrip(visible);
      if (String(next.ownerId || '') !== owner || String(next.id) !== String(id)) throw authContextError();
      if (financialFieldsChanged(visible,next)) await assertFinancialMutation(actor,owner,id,generation,true);
      assertWriteActor(actor, generation);
      assertPlaceAuthority();
      assertItineraryAuthority();
      assertCurrent();
      if (budgetWriteCurrent !== undefined && (typeof budgetWriteCurrent !== 'function' || budgetWriteCurrent() !== true)) {
        var retired = cloudError('BUDGET_QUOTE_RETIRED'); retired.localWriteOutcome = 'NOT_WRITTEN'; throw retired;
      }
      var move = itinerary?.smartTripMove;
      if (!move && itinerary?.activities) move = smartMoveAfterOtherNote(current,next);
      var snapshot = prepareTripSave(cloneTrip(next), false, actor, generation, owner, undefined, move);
      if (itinerary?.refreshBudgetAfterAck)
        admittedHeads.get(tripIdentity(snapshot,actor)).budgetLineage = itinerary.lineage;
      if (itinerary?.ordinaryAppend)
        admittedHeads.get(tripIdentity(snapshot,actor)).activityAppendLineage = itinerary.lineage;
      if (deferSave) scheduleTripSave(snapshot, actor, generation, delay, true);
      return cloneTrip(snapshot);
    });
  }

  async function editOwnedBudgetSettings(baseline, changes, actor, generation, stillCurrent) {
    var before = cloneTrip(baseline), delta = cloneTrip(changes);
    var scope = ownedTripEditScope(before,actor,generation,stillCurrent);
    var keys = ['budget','budgetSpecified','budgetUnlimited','budgetFx'];
    if (!delta || Object.keys(delta).some(key => !keys.includes(key)) || typeof delta.budgetSpecified !== 'boolean' ||
        typeof delta.budgetUnlimited !== 'boolean' || delta.budgetSpecified && delta.budgetUnlimited)
      throw cloudError('INVALID_BUDGET_SETTINGS');
    if (delta.budgetSpecified) {
      var fx = delta.budgetFx, rate = fx?.eurToEnteredCurrencyRate, identity = fx?.enteredCurrency === 'EUR';
      if (!Number.isFinite(delta.budget) || delta.budget < 0 || !fx || fx.storedCurrency !== 'EUR' ||
          typeof fx.enteredCurrency !== 'string' || !/^[A-Z]{3}$/.test(fx.enteredCurrency) ||
          !Number.isFinite(fx.enteredAmount) || fx.enteredAmount < 0 || fx.stale !== false ||
          (identity ? rate !== 1 || fx.source !== 'identity' || delta.budget !== fx.enteredAmount :
            fx.enteredAmount === 0 ? rate !== null || fx.source !== 'zero-amount' || delta.budget !== 0 :
              !Number.isFinite(rate) || rate <= 0 || delta.budget !== fx.enteredAmount / rate ||
              typeof fx.rateDate !== 'string' || !fx.rateDate || typeof fx.source !== 'string' || !fx.source.trim()))
        throw cloudError('INVALID_BUDGET_SETTINGS');
    } else if (Object.hasOwn(delta,'budget') || Object.hasOwn(delta,'budgetFx')) {
      throw cloudError('INVALID_BUDGET_SETTINGS');
    }
    scope.refreshBudgetAfterAck = true;
    // Keep the exception private to this settings write, outside the public edit options.
    var pending = !authV2Enabled && before.syncStatus === 'pending' && typeof before.syncMutationId === 'string' && before.syncMutationId &&
      Number.isSafeInteger(before.cloudRevision) && before.cloudRevision > 0 &&
      !before.syncExpenseRecovery && !before.deletedAt && !before.deleted_at && !before.deleteMutationId;
    return editTripFieldsUnderLock(scope.id,scope.owner,actor,generation,undefined,
      current => applyOwnedTripDelta(current,before,delta),undefined,scope,true,undefined,pending ? before : null);
  }

  function editOwnedSavedPlaceTime(intent, stillCurrent) {
    var {actor, owner, tripId, generation, lineage, placeId, activityId, revision, updatedAt,
      cloudUpdatedAt, mutationId:expectedMutation, placeRecord, activityRecord, time} = intent;
    if (!actor || actor !== owner || !tripId || !lineage || !placeId || !activityId ||
        typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
      throw cloudError('PLACE_RELATION_UNAVAILABLE');
    return editTripFields(tripId, owner, actor, generation, undefined, function (trip) {
      if (!stillCurrent() || trip.cloudRevision !== revision || trip.updatedAt !== updatedAt ||
          trip.cloudUpdatedAt !== cloudUpdatedAt || trip.syncMutationId !== expectedMutation)
        throw cloudError('REBASE_REQUIRED');
      var places = (trip.savedPlaces || []).filter(place => String(place.id) === placeId);
      var activities = trip.activities || [];
      var targets = activities.filter(activity => String(activity.id) === activityId);
      var references = activities.filter(activity => activity.savedPlaceId != null && String(activity.savedPlaceId) === placeId);
      if (places.length !== 1 || targets.length !== 1 || references.length !== 1 || targets[0] !== references[0] ||
          String(places[0].linkedActivityId) !== activityId ||
          activities.some(activity => activity.linkedHotelId != null && String(activity.linkedHotelId) === placeId) ||
          JSON.stringify(places[0]) !== placeRecord || JSON.stringify(targets[0]) !== activityRecord)
        throw cloudError('PLACE_CHANGED');
      if (targets[0].time === time) return false;
      targets[0].time = time;
      return trip;
    }, lineage);
  }

  function prepareTripSave(trip, reuseMutation, expectedActor, expectedGeneration, verifiedTripOwner, publish, smartTripMove) {
    var snapshot = cloneTrip(trip);
    delete snapshot.syncSaveAck;
    snapshot.ownerId = String(snapshot.ownerId || activeUserId() || '');
    snapshot.updatedAt = nextSaveTimestamp(snapshot);
    if (!reuseMutation) delete snapshot.syncSmartUndo;
    snapshot.syncStatus = 'pending';
    snapshot.syncDispatch = 'queued';
    snapshot.syncMutationId = reuseMutation && snapshot.syncMutationId ? snapshot.syncMutationId : mutationId();
    if (smartTripMove) snapshot.syncSmartUndo = {...smartTripMove,
      operationId:smartTripMove.operationId || snapshot.syncMutationId,appliedAt:snapshot.updatedAt};
    if (!reuseMutation && snapshot.syncMutationId === trip.syncMutationId)
      throw localStorageFailure(null, 'MUTATION_ID_REUSED', 'NOT_WRITTEN');
    stampSyncGeneration(snapshot, snapshot.ownerId);
    if (snapshot.ownerId) trip.ownerId = snapshot.ownerId;
    trip.updatedAt = snapshot.updatedAt;
    trip.syncStatus = snapshot.syncStatus;
    if (expectedActor !== undefined) assertActiveUser(expectedActor, expectedGeneration);
    if (publish) publish(snapshot);
    else writeLocalTrip(snapshot, expectedActor, verifiedTripOwner || expectedActor);
    if (expectedActor && expectedGeneration === authGeneration) {
      rememberPending(snapshot, expectedActor, expectedGeneration);
      // A non-financial edit can be first in line while the owner has a
      // pending receipt. Reprove the new revision before waking that worker.
      if (snapshot.ownerId === expectedActor && Array.isArray(snapshot.expenses) &&
          snapshot.expenses.some(row => row?.receiptPending && row.receiptLocalKey) &&
          sharedCacheView(snapshot,expectedActor) === snapshot) {
        var lease = currentSessionLease();
        var witness = admittedHeads.get(tripIdentity(snapshot,expectedActor));
        if (lease?.actor === expectedActor && lease.generation === expectedGeneration &&
            witness?.identity === pendingIdentity(snapshot,expectedActor)) {
          witness.budgetLineage = lease.lineage;
          witness.verifyExpenses = true;
        }
      }
    }
    if (expectedActor !== undefined) assertActiveUser(expectedActor, expectedGeneration);
    window.dispatchEvent(new CustomEvent('travelmate:trip-sync-state', { detail: { id: snapshot.id, status: 'pending', timestamp: snapshot.updatedAt } }));
    return snapshot;
  }

  function updateLocalSyncState(snapshot, status, cloudTimestamp, expectedUserId, cloudRevision, saveAck, offline) {
    if (expectedUserId && activeUserId() !== String(expectedUserId)) return;
    if (isStaleSyncSnapshot(snapshot, expectedUserId)) return;
    var current = storedTrip(snapshot.id, String(snapshot.ownerId || expectedUserId || ''));
    if (!current || tripTimestamp(current) > tripTimestamp(snapshot)) return false;
    if (snapshot.syncMutationId && (current.syncMutationId !== snapshot.syncMutationId ||
        JSON.stringify(tripForCloud(current)) !== JSON.stringify(tripForCloud(snapshot)))) return false;
    if (saveAck && saveAck.submittedPayload !== canonicalSavePayload(tripForCloud(current))) return false;
    if (snapshot.ownerId) current.ownerId = snapshot.ownerId;
    current.syncStatus = status;
    if (offline && current.syncDispatch === 'queued') current.syncDispatch = 'offline';
    if (status === 'synced') delete current.syncDispatch;
    var serverRevision = Number(cloudRevision || 0);
    if (status === 'conflict') {
      current.syncConflict = {
        serverRevision: Number.isFinite(serverRevision) && serverRevision > 0 ? serverRevision : null,
        serverUpdatedAt: cloudTimestamp || null,
        detectedAt: new Date().toISOString()
      };
    } else {
      if (cloudTimestamp) current.cloudUpdatedAt = cloudTimestamp;
      if (Number.isFinite(serverRevision) && serverRevision > 0) current.cloudRevision = serverRevision;
      if (status === 'synced') {
        delete current.syncMutationId;
        delete current.syncConflict;
        delete current.syncExpenseRecovery;
        // Persist the receipt atomically with the active synced trip, before mirroring it.
        if (saveAck) current.syncSaveAck = saveAck;
      }
    }
    writeLocalTrip(current, expectedUserId, current.ownerId);
    if (status === 'synced') admittedHeads.delete(tripIdentity(current, expectedUserId));
    var detail = { id: snapshot.id, ownerId: current.ownerId || snapshot.ownerId || null, status: status, timestamp: cloudTimestamp || snapshot.updatedAt };
    if (status === 'conflict') {
      detail.serverRevision = current.syncConflict.serverRevision;
      detail.serverUpdatedAt = current.syncConflict.serverUpdatedAt;
      window.dispatchEvent(new CustomEvent('travelmate:sync-conflict', { detail: detail }));
    }
    window.dispatchEvent(new CustomEvent('travelmate:trip-sync-state', { detail: detail }));
    return true;
  }

  // Carry only the original local operation through an unrelated note edit.
  // A change to the moved activity retires it even if later edits restore the same values.
  function smartMoveAfterOtherNote(current, next) {
    var receipt = current.syncSmartUndo;
    if (!receipt?.operationId || receipt.appliedAt !== current.updatedAt ||
        !Array.isArray(current.activities) || !Array.isArray(next.activities) ||
        current.activities.length !== next.activities.length) return;
    var changed = false;
    for (var i = 0; i < current.activities.length; i++) {
      var before = current.activities[i], after = next.activities[i];
      if (canonicalSavePayload(before) === canonicalSavePayload(after)) continue;
      if (!before || !after || String(before.id) === receipt.activityId ||
          canonicalSavePayload({...before,notes:after.notes}) !== canonicalSavePayload(after)) return;
      changed = true;
    }
    if (changed && canonicalSavePayload({...current,activities:next.activities}) === canonicalSavePayload(next))
      return receipt;
  }

  function retainSmartUndo(local, incoming, actor) {
    var receipt = local?.syncSmartUndo;
    // An equal cloud head can replace the projection during normal refresh.
    if (receipt?.operationId && actor && local.ownerId === actor && incoming.ownerId === actor &&
        local.id === incoming.id && local.cloudRevision === incoming.cloudRevision &&
        local.cloudUpdatedAt === incoming.cloudUpdatedAt &&
        receipt.appliedAt === local.updatedAt && receipt.appliedAt === incoming.updatedAt &&
        canonicalSavePayload(local.activities) === canonicalSavePayload(incoming.activities) &&
        canonicalSavePayload(local.savedPlaces) === canonicalSavePayload(incoming.savedPlaces)) {
      var kept = {...incoming,syncSmartUndo:receipt};
      var ack = local.syncSaveAck;
      // A waiting editor still needs the local ACK. Verify both full payloads
      // against its original revision and mutation before carrying it forward.
      if (ack && incoming.syncStatus === 'synced' && !incoming.syncMutationId &&
          isAcknowledgedBackupWrite(local, {...incoming,syncMutationId:ack.mutationId,
            cloudRevision:ack.baseRevision,cloudUpdatedAt:ack.baseUpdatedAt}, actor))
        kept.syncSaveAck = ack;
      return kept;
    }
    return incoming;
  }

  function acceptCloudTrip(incoming) {
    if (isTripDeleted(incoming)) return false;
    var current = localTripFor(incoming);
    if (current && !shouldUseCloudTrip(current, incoming)) return false;
    incoming = retainSmartUndo(current,incoming,activeUserId());
    upsertLocalTrip(incoming);
    window.dispatchEvent(new CustomEvent('travelmate:canonical-trip-replaced', { detail: { userId: activeUserId(), tripId: incoming.id, trip: incoming, generation: authGeneration, source: 'realtime' } }));
    return true;
  }

  // Legacy explicit retries reuse the stored mutation; retrying does not admit an edit.
  function pendingRetrySnapshot(ticket, actor) {
    assertWriteActor(actor, authGeneration);
    var row = storedTrip(ticket.id, String(ticket.ownerId || ''));
    if (!row || !ticket.ownerId || row.ownerId !== ticket.ownerId ||
        row.syncMutationId !== ticket.syncMutationId || row.deletePending ||
        ['pending', 'failed', 'unknown'].indexOf(row.syncStatus) < 0 ||
        Number(row.cloudRevision || 0) !== Number(ticket.cloudRevision || 0)) {
      throw cloudError('TRIP_RETRY_SUPERSEDED');
    }
    return cloneTrip(row);
  }

  function budgetProjectionState(id, actor, revision) {
    try {
      if (!actor || actor !== activeUserId()) return 'unavailable';
      var row = storedTrip(id,actor);
      if (!row || row.cloudRevision !== revision) return 'unavailable';
      if (sharedCacheView(row,actor) === row) return 'available';
      var key = tripIdentity(row,actor);
      if (publishingBudget?.key === key && publishingBudget.generation === authGeneration &&
          publishingBudget.lineage === currentSessionLease()?.lineage &&
          publishingBudget.revision === revision && row.syncStatus === 'synced') return 'verifying';
      var pending = budgetAckReads.get(key);
      return pending?.cloudRevision === revision && pending?.current() ? 'verifying' : 'unavailable';
    } catch (_) { return 'unavailable'; }
  }

  async function refreshBudgetAfterAck(trip, actor, generation, lineage, detail, verifyExpenses) {
    var {id, ownerId, revision, timestamp, mutationId} = detail;
    var key = tripIdentity(trip,actor);
    var expectedTrip = {...trip,cloudRevision:revision,cloudUpdatedAt:timestamp};
    var expectedBytes = canonicalSavePayload(tripForCloud(expectedTrip));
    function ownsLease() {
      return currentSessionLease()?.lineage === lineage && generation === authGeneration;
    }
    function current() {
      if (budgetAckReads.get(key) !== read || !ownsLease() || activeUserId() !== actor) return false;
      try {
        var row = storedTrip(id,ownerId);
        if (!row || row.syncStatus !== 'synced' || row.syncMutationId || row.syncConflict || row.deletePending ||
            !authV2Enabled && row.syncSaveAck?.mutationId !== mutationId ||
            canonicalSavePayload(tripForCloud(row)) !== expectedBytes) return false;
        if (authV2Enabled) return true;
        var copies = readTripListStrict(USER_STORAGE_PREFIX + actor)
          .filter(copy => String(copy.id) === String(id) && copy.ownerId === ownerId);
        return copies.length === 1 && JSON.stringify(copies[0]) === JSON.stringify(row);
      } catch (_) { return false; }
    }
    var budgetFields = ['budget','budgetSpecified','budgetUnlimited','budgetFx'];
    if (verifyExpenses) budgetFields.push('expenses');
    var read = {
      cloudRevision:revision, cloudUpdatedAt:timestamp, lineage, current, ownsLease,
      matchesOwnerDocument:document => budgetFields.every(field =>
        canonicalSavePayload(document[field]) === canonicalSavePayload(expectedTrip[field]))
    };
    budgetAckReads.set(key,read);
    try {
      if (current()) await runBoundedWrite(fetchCloudTripVersion(id,ownerId,actor,true,read,current));
    } catch (_) {
      // A read failure cannot change the acknowledged write outcome or restore older amounts.
    } finally {
      if (budgetAckReads.get(key) === read) {
        budgetAckReads.delete(key);
        if (ownsLease()) window.dispatchEvent(new CustomEvent('travelmate:trip-cloud-refreshed',{detail:{id,ownerId}}));
      }
    }
  }

  function submitRecoveredExpense(trip,actor,generation,client,submit,onlyUnsent) {
    return withProjectionLock(actor,generation,async function () {
      var lease=currentSessionLease(), id=String(trip.id);
      function currentLease(){
        return currentSessionLease()?.lineage===lease?.lineage && activeUserId()===actor &&
          authGeneration===generation;
      }
      if (!lease?.lineage || lease.actor!==actor || trip.ownerId!==actor) throw authContextError();
      await runBoundedWrite(assertFinancialMutation(actor,actor,id,generation,true));
      var financial=false;
      var rows=await runBoundedWrite(readFinancialTripRows(client,actor,currentLease,actor,id,function(row,state){
        financial=state==='available';
      }));
      if (!financial || rows.length!==1 || !currentLease() || ownerProjectionGuard.held(actor,id,generation)) throw cloudError('BUDGET_ACCESS_FORBIDDEN');
      var active=readLegacyConflictCopy(STORAGE_KEY,id,actor).trip;
      var backup=readLegacyConflictCopy(USER_STORAGE_PREFIX+actor,id,actor).trip;
      // The authority read may have outlived the pending state. Cloud bytes
      // intentionally exclude conflict and deletion flags, so recheck the ticket.
      pendingRetrySnapshot(trip,actor);
      if (active.syncConflict || active.deletedAt || active.deleted_at || active.deletePending ||
          active.syncExpenseRecovery!==true || active.syncMutationId!==trip.syncMutationId ||
          canonicalSavePayload(tripForCloud(active))!==canonicalSavePayload(tripForCloud(trip)) ||
          canonicalSavePayload(active)!==canonicalSavePayload(backup))
        throw cloudError('TRIP_RETRY_SUPERSEDED');
      var key=tripIdentity(active,actor);
      if (admittedHeads.get(key)?.identity!==pendingIdentity(active,actor) ||
          admittedHeads.get(key)?.generation!==generation)
        rememberPending(active,actor,generation);
      var witness=admittedHeads.get(key);
      if (!witness || !currentLease()) throw authContextError();
      witness.budgetLineage=lease.lineage;
      witness.verifyExpenses=true;
      // Only the verified recovery lock may advance both selected copies.
      // A lost reply must not make this already-dispatched mutation eligible again.
      if (onlyUnsent && !unsentTrip(active)) throw cloudError('TRIP_RETRY_SUPERSEDED');
      if (window.navigator?.onLine === false) throw cloudError('OFFLINE');
      active.syncDispatch='attempted';
      active.syncStatus='pending';
      writeLocalTrip(active,actor,actor);
      if (!currentLease() || ownerProjectionGuard.held(actor,id,generation) ||
          canonicalSavePayload(readLegacyConflictCopy(STORAGE_KEY,id,actor).trip)!==canonicalSavePayload(active) ||
          canonicalSavePayload(readLegacyConflictCopy(USER_STORAGE_PREFIX+actor,id,actor).trip)!==canonicalSavePayload(active))
        throw cloudError('TRIP_RETRY_SUPERSEDED');
      return submit();
    });
  }

  function unsentTrip(row) {
    return row.syncStatus === 'pending' && row.syncDispatch === 'queued' ||
      row.syncStatus === 'failed' && row.syncDispatch === 'offline';
  }

  async function performTripSave(trip, expectedUserId, generation, retryTicket, onlyUnsent) {
    if (generation !== authGeneration) throw authContextError();
    if (expectedUserId) assertActiveUser(expectedUserId, generation);
    var client = await getClient();
    var session = await getSession();
    if (expectedUserId) assertActiveUser(expectedUserId, generation);
    if (expectedUserId && (!session || !session.user || String(session.user.id) !== String(expectedUserId))) throw authContextError();
    if (!session || !session.user) {
      updateLocalSyncState(trip, 'local', null, expectedUserId);
      return { saved: false, reason: 'SIGNED_OUT' };
    }
    await verifyTripWriter(expectedUserId, String(trip.ownerId || expectedUserId), trip.id, generation);
    if (expectedUserId && trip.syncMutationId) {
      var admitted = await withProjectionLock(expectedUserId, generation, function () {
        var pending = pendingRetrySnapshot(trip, expectedUserId);
        if (JSON.stringify(tripForCloud(pending)) !== JSON.stringify(tripForCloud(trip)))
          throw cloudError('TRIP_RETRY_SUPERSEDED');
        if (onlyUnsent && !unsentTrip(pending)) return false;
        if (window.navigator?.onLine === false) throw cloudError('OFFLINE');
        // Retain the uncertainty across a reload, without changing the RPC bytes.
        // The dedicated expense recovery flow owns its immutable copy and lock.
        if (pending.syncExpenseRecovery !== true) {
          pending.syncStatus = 'pending';
          pending.syncDispatch = 'attempted';
          writeLocalTrip(pending, expectedUserId, pending.ownerId);
        }
        return true;
      });
      if (!admitted) return {saved:false, reason:'TRIP_RETRY_SUPERSEDED'};
    }
    assertWriteActor(expectedUserId, generation);
    var timestamp = trip.updatedAt || new Date().toISOString();
    trip.ownerId = String(trip.ownerId || session.user.id);
    var row = toRow(trip, session.user.id, timestamp);
    var baseRevision = Number(trip.cloudRevision || 0);
    var baseUpdatedAt = trip.cloudUpdatedAt || null;
    var submittedMutation = trip.syncMutationId;
    var submittedPayload;
    var result;
    var response;
    if (typeof client.rpc === 'function') {
      var payload = tripForCloud(trip);
      // Capture exactly what this RPC is submitting before the response can arrive.
      if (!authV2Enabled) submittedPayload = canonicalSavePayload(payload);
      function submit() {
        return runBoundedWrite(client.rpc('wp_a_save_trip', {
          p_owner_id: row.user_id,
          p_trip_id: row.id,
          p_expected_revision: baseRevision || null,
          p_expected_updated_at: trip.cloudRevision ? null : baseUpdatedAt,
          p_mutation_id: submittedMutation,
          p_trip: payload
        }));
      }
      result = (trip.syncExpenseRecovery===true || findLocalTrip(trip.id,trip.ownerId)?.syncExpenseRecovery===true) ?
        await submitRecoveredExpense(trip,expectedUserId,generation,client,submit,onlyUnsent) : await submit();
      if (result.error) {
        if (isMissingRpc(result.error, 'wp_a_save_trip')) throw cloudError('TRIP_SYNC_RPC_UNAVAILABLE', result.error);
        throw result.error;
      }
      response = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!response || Array.isArray(result.data) && result.data.length !== 1) throw cloudError('TRIP_WRITE_UNCONFIRMED');
      if (String(response.result_status).toUpperCase() === 'REBASE_REQUIRED') throw cloudError('REBASE_REQUIRED', response);
      if (response.result_status === 'conflict') throw cloudError('TRIP_CONFLICT', response);
      if (response.result_status === 'deleted') {
        assertDeletionAck(response, baseRevision);
        throw cloudError('TRIP_DELETED', response);
      }
    }
    if (!response) throw cloudError('TRIP_SYNC_RPC_UNAVAILABLE');
    if (response.result_status !== 'saved' || !Number.isSafeInteger(response.result_revision) || response.result_revision < 1)
      throw cloudError('TRIP_WRITE_UNCONFIRMED');
    if (baseRevision > 0 && response.result_revision !== baseRevision + 1)
      throw cloudError('TRIP_WRITE_UNCONFIRMED');
    if (expectedUserId) assertActiveUser(expectedUserId, generation);
    if (isStaleSyncSnapshot(trip, expectedUserId)) return { saved: false, reason: 'STALE_AFTER_CONFLICT_RESOLUTION' };
    var saveAck = null;
    if (!authV2Enabled) {
      if (!expectedUserId || !row.user_id || !row.id || !submittedMutation || !submittedPayload ||
          response.result_deleted_at != null ||
          !Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
          (!baseRevision && !baseUpdatedAt && response.result_revision !== 1) ||
          typeof response.result_updated_at !== 'string' || !Number.isFinite(Date.parse(response.result_updated_at)))
        throw cloudError('TRIP_WRITE_UNCONFIRMED');
      saveAck = { actorId: expectedUserId, ownerId: row.user_id, tripId: row.id,
        mutationId: submittedMutation, baseRevision: baseRevision, baseUpdatedAt: baseUpdatedAt,
        revision: response.result_revision, timestamp: response.result_updated_at, submittedPayload: submittedPayload };
    }
    timestamp = response.result_updated_at || timestamp;
    var saved = await withProjectionLock(expectedUserId, generation, function () {
      var key = tripIdentity(trip,expectedUserId);
      var admitted = admittedHeads.get(key);
      var detail = { id: trip.id, ownerId: trip.ownerId, mutationId: trip.syncMutationId,
        timestamp: timestamp, revision: response.result_revision };
      var matches = admitted && admitted.identity === pendingIdentity(trip,expectedUserId) &&
        detail.ownerId === expectedUserId && typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp));
      var lineage = matches && currentSessionLease()?.lineage;
      var verify = lineage && lineage === admitted.budgetLineage;
      // Publishing dispatches synchronous cache events before the new read
      // starts. Announce verification during this handoff, never availability.
      if (verify) publishingBudget = {key, generation, lineage, revision:detail.revision};
      try {
        if (!updateLocalSyncState(trip, 'synced', timestamp, expectedUserId, response.result_revision, saveAck))
          return { saved: false, reason: 'TRIP_RETRY_SUPERSEDED', acknowledgedMutationId: trip.syncMutationId };
      } finally { publishingBudget = null; }
      activityAppendAcks.delete(key);
      if (lineage && lineage === currentSessionLease()?.lineage) {
        if (verify) {
          void refreshBudgetAfterAck(trip,expectedUserId,generation,lineage,detail,admitted.verifyExpenses);
          window.dispatchEvent(new CustomEvent('travelmate:trip-finance-authority-changed'));
        }
        if (lineage === admitted.activityAppendLineage)
          activityAppendAcks.set(key,{...detail,generation,lineage,bytes:canonicalSavePayload(tripForCloud({
            ...trip,cloudRevision:detail.revision,cloudUpdatedAt:timestamp
          }))});
      }
      window.dispatchEvent(new CustomEvent('travelmate:trip-synced', { detail: detail }));
      return { saved: true, timestamp: timestamp, revision: response.result_revision };
    });
    return saved;
  }

  function enqueueTripSave(snapshot, expectedUserId, retryTicket, requireCurrentMutation, onlyUnsent) {
    var generation = authGeneration;
    var id = tripIdentity(snapshot, expectedUserId);
    if (isTripDeleted(snapshot, expectedUserId)) return Promise.resolve({ saved: false, reason: 'DELETED' });
    var key = JSON.stringify([generation, currentSyncGeneration(snapshot, expectedUserId), pendingIdentity(snapshot, expectedUserId)]);
    if (activeSaves.has(key)) return activeSaves.get(key);
    var previous = saveChains.get(id) || Promise.resolve();
    var current = previous.catch(function () {}).then(function () {
      // A readback can acknowledge this exact mutation while its timer waits in the queue.
      if (requireCurrentMutation) {
        assertActiveUser(expectedUserId, generation);
        if (localTripFor(snapshot)?.syncMutationId !== snapshot.syncMutationId)
          return { saved: false, reason: 'TRIP_RETRY_SUPERSEDED' };
      }
      return performTripSave(snapshot, expectedUserId, generation, retryTicket, onlyUnsent);
    }).catch(async function (error) {
      if (generation !== authGeneration) throw authContextError();
      if (isStaleSyncSnapshot(snapshot, expectedUserId)) return { saved: false, reason: 'STALE_AFTER_CONFLICT_RESOLUTION' };
      if (error && (error.code === 'TRIP_RETRY_SUPERSEDED' ||
          retryTicket && error.code === 'AUTH_CONTEXT_CHANGED')) throw error;
      if (error?.code === 'TRIP_DELETED') {
        await withProjectionLock(expectedUserId, generation, function () {
          var current = storedTrip(snapshot.id, snapshot.ownerId);
          if (current?.syncMutationId === snapshot.syncMutationId)
            acceptRemoteDeletion(snapshot, error, expectedUserId);
        });
        throw error;
      }
      if (isTripEditForbidden(error)) {
        // Financial or itinerary denials cannot acknowledge the queued mutation.
        // Preserve its original bytes and mutation ID for explicit owner recovery.
        await withProjectionLock(expectedUserId,generation,function () {
          updateLocalSyncState(snapshot,'failed',null,expectedUserId);
        });
        window.dispatchEvent(new CustomEvent('travelmate:trip-write-forbidden',{
          detail:{id:snapshot.id,ownerId:snapshot.ownerId || null}
        }));
        throw error;
      }
      var status = error && (error.code === 'TRIP_CONFLICT' || error.code === 'TRIP_DELETED' || error.code === 'REBASE_REQUIRED') ? 'conflict'
        : error && (error.code === 'TRIP_WRITE_TIMEOUT' || error.code === 'TRIP_WRITE_UNCONFIRMED') ? 'unknown' : 'failed';
      await withProjectionLock(expectedUserId, generation, function () {
        updateLocalSyncState(snapshot, status, error && error.cloud && error.cloud.result_updated_at,
          expectedUserId, error && error.cloud && error.cloud.result_revision, null,
          error?.code === 'OFFLINE');
      });
      throw error;
    });
    saveChains.set(id, current);
    activeSaves.set(key, current);
    function finished() {
      if (saveChains.get(id) === current) saveChains.delete(id);
      if (activeSaves.get(key) === current) activeSaves.delete(key);
    }
    current.then(finished, finished);
    return current;
  }

  // These APIs replace the whole document. A display projection with omitted
  // private fields is not a request to delete the owner's stored data.
  function assertCompleteReplacement(current, draft, actor) {
    if (!current || current.ownerId !== actor) return;
    if (Object.keys(current).some(key => /^(budget|expense|receipt)|^(currencyFee|secondaryCurrency)$/.test(key) &&
        !Object.hasOwn(draft, key))) throw cloudError('REBASE_REQUIRED');
  }

  async function saveTrip(trip, expectedUserId, reuseMutation, onlyUnsent) {
    var draft = cloneTrip(trip);
    var actor = String(expectedUserId || activeUserId() || '');
    var generation = authGeneration;
    if (!sdkIdentityKnown && !authV2Enabled || !actor) {
      var session = await getSession();
      var signedIn = String(session?.user?.id || '');
      if (!signedIn || actor && signedIn !== actor) throw authContextError();
      actor = signedIn;
      generation = authGeneration;
    }
    var owner = String(draft.ownerId || actor);
    var observed = storedTrip(draft.id, owner);
    var retry = Boolean(reuseMutation && draft.syncMutationId);
    var snapshot = await withProjectionLock(actor, generation, async function () {
      await verifyTripWriter(actor, owner, draft.id, generation);
      assertWriteActor(actor, generation);
      var current = storedTrip(draft.id, owner);
      if (isTripDeleted(draft, actor) || current?.deletePending) return null;
      if (retry) {
        var ticket = pendingRetrySnapshot(draft, actor);
        if (JSON.stringify(tripForCloud(ticket)) !== JSON.stringify(tripForCloud(draft)))
          throw cloudError('TRIP_RETRY_SUPERSEDED');
        return stampSyncGeneration(ticket, actor);
      }
      if ((!current && owner !== actor) || current?.syncConflict || current?.syncStatus === 'conflict' ||
          JSON.stringify(observed) !== JSON.stringify(current) ||
          current && (Number(current.cloudRevision || 0) !== Number(draft.cloudRevision || 0) ||
          current.syncMutationId && current.syncMutationId !== draft.syncMutationId))
        throw cloudError('REBASE_REQUIRED');
      await guardPendingHead(current, actor, generation);
      assertCompleteReplacement(current, draft, actor);
      if (financialFieldsChanged(current,draft)) await assertFinancialMutation(actor,owner,draft.id,generation,true);
      assertWriteActor(actor, generation);
      if (JSON.stringify(current) !== JSON.stringify(storedTrip(draft.id, owner))) throw cloudError('REBASE_REQUIRED');
      return prepareTripSave(draft, false, actor, generation, owner);
    });
    assertWriteActor(actor, generation);
    if (!snapshot) return { saved: false, reason: 'DELETED' };
    return enqueueTripSave(snapshot, actor, retry, false, onlyUnsent && retry);
  }

  function pairedOwnerHead(actor, id, requireBackup) {
    var local = storedTrip(id, actor);
    var backup = readTripListStrict(USER_STORAGE_PREFIX + actor).filter(row =>
      row.ownerId === actor && String(row.id) === String(id));
    if (!local || backup.length > 1 || (requireBackup && !backup.length) ||
        (backup.length && canonicalSavePayload(backup[0]) !== canonicalSavePayload(local)))
      throw cloudError('REBASE_REQUIRED');
    return local;
  }

  async function deleteTrip(trip, expectedUserId, admissionCurrent) {
    var generation = authGeneration;
    expectedUserId = expectedUserId || activeUserId();
    if (!expectedUserId || !trip?.id || trip.ownerId !== expectedUserId) throw cloudError('TRIP_DELETE_FORBIDDEN');
    var id = tripIdentity(trip, expectedUserId), deletionKey = deletionIdentity(trip, expectedUserId);
    var lease = currentSessionLease(), competing;
    trip = cloneTrip(trip);
    function checkAuthority() {
      assertWriteActor(expectedUserId, generation);
      if (!lease || currentSessionLease()?.lineage !== lease.lineage) throw authContextError();
    }
    function checkDeleteIntent() {
      checkAuthority();
      if (canonicalSavePayload(pairedOwnerHead(expectedUserId, trip.id, true)) !== canonicalSavePayload(trip))
        throw cloudError('REBASE_REQUIRED');
    }
    // A different tab may be preparing a write. Never hold this lock over an RPC.
    await requestProjectionLock(function () {
      checkAuthority();
      // Only the initial admission depends on the originating screen. After a
      // durable intent, completion and reconciliation belong to that mutation.
      if (admissionCurrent && !admissionCurrent()) throw cloudError('TRIP_OWNER_CHANGED');
      if (deletedTripIds.has(deletionKey)) throw cloudError('TRIP_DELETE_PENDING');
      var local = pairedOwnerHead(expectedUserId, trip.id, false);
      if (tripRevision(local) !== tripRevision(trip) || local.cloudUpdatedAt !== trip.cloudUpdatedAt ||
          local.syncMutationId !== trip.syncMutationId || local.deleteMutationId !== trip.deleteMutationId)
        throw cloudError('REBASE_REQUIRED');
      competing = local.syncMutationId || local.syncConflict || local.syncExpenseRecovery ||
        (!local.deletePending && hasUnsyncedChanges(local));
      if (competing && (window.navigator?.onLine !== false || canonicalSavePayload(local) !== canonicalSavePayload(trip)))
        throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
      // The card can be a reduced projection or be reused while waiting for the ACK.
      // Freeze the canonical copy, never replace it with the visible card.
      trip = cloneTrip(local);
      trip.deletePending = true;
      trip.deleteMutationId = trip.deleteMutationId || mutationId();
      trip.syncStatus = 'pending';
      upsertLocalTrip(cloneTrip(trip), expectedUserId);
      deletedTripIds.add(deletionKey);
      clearTimeout(saveTimers.get(id));
      saveTimers.delete(id);
    });
    var previous = saveChains.get(id) || Promise.resolve();
    var current = previous.catch(function () {}).then(async function () {
      checkAuthority();
      var client = await getClient();
      var session = await getSession();
      var ownerId = trip.ownerId;
      if (session?.user?.id !== ownerId || !(Number(session.expires_at) * 1000 > Date.now()))
        throw authContextError();
      checkDeleteIntent();
      if (window.navigator?.onLine === false) throw cloudError('OFFLINE');
      if (competing) throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
      var result;
      var response;
      if (typeof client.rpc === 'function') {
        result = await runBoundedWrite(client.rpc('delete_travel_trip', {
          p_owner_id: ownerId,
          p_trip_id: String(trip.id),
          p_expected_revision: Number(trip.cloudRevision || 0) || null,
          p_expected_updated_at: trip.cloudRevision ? null : (trip.cloudUpdatedAt || null),
          p_mutation_id: trip.deleteMutationId
        }));
        if (result.error) {
          if (isMissingRpc(result.error, 'delete_travel_trip')) throw cloudError('TRIP_SYNC_RPC_UNAVAILABLE', result.error);
          throw result.error;
        }
        response = Array.isArray(result.data) ? result.data[0] : result.data;
        if (!response || Array.isArray(result.data) && result.data.length !== 1) throw cloudError('TRIP_WRITE_UNCONFIRMED');
        if (response && response.result_status === 'conflict') throw cloudError('TRIP_CONFLICT', response);
      }
      if (!response) throw cloudError('TRIP_SYNC_RPC_UNAVAILABLE');
      assertDeletionAck(response, Number(trip.cloudRevision || 0));
      return requestProjectionLock(function () {
        checkDeleteIntent();
        removeLocalTrip(trip.id, ownerId);
        window.dispatchEvent(new CustomEvent('travelmate:trip-deleted', { detail: { id: trip.id, ownerId: ownerId } }));
        return { deleted: true };
      });
    });
    saveChains.set(id, current);
    try { return await current; }
    catch (error) {
      deletedTripIds.delete(deletionKey);
      if (generation !== authGeneration) throw authContextError();
      await requestProjectionLock(function () {
        try { checkDeleteIntent(); } catch (_) { return; }
        var status = error?.code === 'TRIP_CONFLICT' ? 'conflict' :
          error?.code === 'TRIP_WRITE_TIMEOUT' || error?.code === 'TRIP_WRITE_UNCONFIRMED' ? 'unknown' : 'failed';
        updateLocalSyncState(trip, status, error?.cloud?.result_updated_at, expectedUserId, error?.cloud?.result_revision);
      });
      throw error;
    } finally {
      if (saveChains.get(id) === current) saveChains.delete(id);
    }
  }

  function commitOwnedExpenses(trip, baseline, binding) {
    return commitTripExpenses(trip, baseline, binding, String(binding?.userId || ''));
  }

  function commitSharedExpenses(trip, baseline, binding) {
    var owner = String(binding?.ownerId || '');
    if (!owner || owner === String(binding?.userId || '') || typeof binding.isCurrent !== 'function')
      return Promise.reject(authContextError());
    return commitTripExpenses(trip, baseline, binding, owner);
  }

  async function assertSharedBudgetAuthority(actor, owner, id, generation) {
    if (!actor || !owner || !id || actor === owner || !Number.isSafeInteger(generation)) throw authContextError();
    // No managed member Budget grant exists. Trip editing does not confer financial access.
    throw cloudError('BUDGET_ACCESS_FORBIDDEN');
  }

  function financialFieldsChanged(before, after) {
    var keys = new Set(Object.keys(before || {}).concat(Object.keys(after || {})));
    for (var key of keys) {
      var a = before?.[key], b = after?.[key];
      if (a === b) continue;
      if (/^(budget|expense|receipt)|^(currencyFee|secondaryCurrency)$/.test(key)) {
        if (JSON.stringify(a) !== JSON.stringify(b)) return true;
      } else if ((a && typeof a === 'object' || b && typeof b === 'object') &&
                 financialFieldsChanged(typeof a === 'object' ? a : null, typeof b === 'object' ? b : null)) return true;
    }
    return false;
  }
  async function assertFinancialMutation(actor, owner, id, generation, projectionLocked) {
    if (!actor || !owner) throw authContextError();
    if (owner !== actor) return assertSharedBudgetAuthority(actor,owner,id,generation);
    var session;
    if (projectionLocked && !authV2Enabled) {
      // The public session getter projects identity and would request this same lock.
      var client = await getClient();
      var result = await client.auth.getSession();
      if (result.error) throw result.error;
      session = result.data?.session;
    } else session = await getSession();
    assertWriteActor(actor,generation,id);
    if (session?.user?.id !== actor || !(Number(session.expires_at)*1000 > Date.now())) throw authContextError();
  }

  async function commitTripExpenses(trip, baseline, binding, owner) {
    var actor = String(binding?.userId || ''), generation = binding?.generation;
    if (owner !== actor) await assertSharedBudgetAuthority(actor, owner, trip?.id, generation);
    var draft = cloneTrip(trip), before = cloneTrip(baseline);
    if (!draft || !before || String(draft.ownerId || '') !== owner ||
        String(before.ownerId || '') !== owner || String(draft.id || '') !== String(before.id || ''))
      throw authContextError();
    return withProjectionLock(actor, generation, async function () {
      var observed = storedTrip(draft.id, owner);
      // An older client can start without a backup. Once present, neither
      // its disappearance nor a competing revision may be overwritten.
      var requireBackup = owner === actor && (Boolean(binding.verifyExpenseReceipt) ||
        readTripListStrict(USER_STORAGE_PREFIX + actor).some(row =>
          row?.ownerId === actor && String(row.id) === String(draft.id)));
      if (observed && JSON.stringify(observed.expenses || []) !== JSON.stringify(draft.expenses)) {
        await guardPendingHead(observed, actor, generation);
      }
      await assertFinancialMutation(actor, owner, draft.id, generation, true);
      assertWriteActor(actor, generation);
      // Authorization can yield to storage or account changes. Verify the
      // exact staged receipt inside this lock before publishing either copy.
      if (actor === owner && binding.verifyExpenseReceipt) {
        await binding.verifyExpenseReceipt();
        assertWriteActor(actor, generation);
      }
      // This also covers plain expenses and explicit draft-file removal.
      if (owner === actor) pairedOwnerHead(actor, draft.id, requireBackup);
      else if (!binding.isCurrent()) throw authContextError();
      if (JSON.stringify(observed) !== JSON.stringify(storedTrip(draft.id, owner))) throw cloudError('REBASE_REQUIRED');
      return commitExpensesUnderLock(draft, before, {userId:actor,generation:generation}, owner);
    });
  }

  function commitExpensesUnderLock(trip, baseline, binding, owner) {
    var actor = String(binding && binding.userId || '');
    if (!actor || !trip || !baseline || !Array.isArray(trip.expenses) ||
        !Number.isInteger(binding.generation) ||
        String(trip.ownerId || '') !== owner || String(baseline.ownerId || '') !== owner ||
        String(trip.id) !== String(baseline.id)) throw authContextError();
    assertWriteActor(actor, binding.generation);
    if (!window.navigator?.locks?.request) throw localStorageFailure(null, 'LOCK_UNAVAILABLE', 'NOT_WRITTEN');
    var current = storedTrip(trip.id, owner);
    if (!current || current.deletePending || current.syncConflict ||
        current.expenses !== undefined && !Array.isArray(current.expenses) || isTripDeleted(current, actor))
      throw cloudError('EXPENSE_TRIP_UNAVAILABLE');
    var currentExpenses = JSON.stringify(current.expenses || []);
    var requestedExpenses = JSON.stringify(trip.expenses);
    var snapshot;
    if (currentExpenses === requestedExpenses) {
      if (current.syncStatus === 'synced' && !current.syncMutationId) return current;
      if (!current.syncMutationId || !['pending', 'failed', 'unknown'].includes(current.syncStatus))
        throw cloudError('EXPENSE_SAVE_UNCONFIRMED');
      // Repair the actor's backup after an interrupted legacy two-copy write.
      writeLocalTrip(current, actor, owner);
      snapshot = current;
    } else {
      if (currentExpenses !== JSON.stringify(baseline.expenses || []))
        throw cloudError('RECEIPT_EXPENSE_CHANGED');
      // Journal protection yielded before this lock. Do not displace a trip
      // writer that now owns the revision, even when expenses are unchanged.
      if (owner === actor && current.syncStatus !== 'synced' && current.expenses?.some(function (prior) {
        return prior?.receiptPending && prior.receiptLocalKey && trip.expenses.some(function (row) {
          return row?.id === prior.id && (
            !row.receiptPending && !row.receiptLocalKey && row.receiptPath ||
            current.syncDispatch === 'attempted' && row.receiptLocalKey && row.receiptLocalKey !== prior.receiptLocalKey
          );
        });
      })) throw cloudError('RECEIPT_WAIT_FOR_TRIP');
      // Commit both the expense and its recoverable sync state in the first write.
      snapshot = prepareTripSave(Object.assign({}, current, { expenses: trip.expenses }), false, actor, binding.generation, owner,
        function (change) { writeLocalTrip(change, actor, owner, false, binding.generation); });
      var lease = currentSessionLease();
      var admitted = admittedHeads.get(tripIdentity(snapshot,actor));
      if (owner === actor && lease?.actor === actor && lease.generation === binding.generation &&
          admitted?.identity === pendingIdentity(snapshot,actor)) {
        admitted.budgetLineage = lease.lineage;
        admitted.verifyExpenses = true;
      }
    }
    assertActiveUser(actor, binding.generation);
    try { scheduleTripSave(stampSyncGeneration(snapshot, actor), actor, binding.generation, undefined, true); }
    catch (error) {
      // The accepted local snapshot already carries the mutation. Reconnect or
      // a later reload can schedule it using the existing sync machinery.
      assertActiveUser(actor, binding.generation);
      var persisted = getLocalTripsStrict().find(function (row) { return tripIdentity(row) === tripIdentity(snapshot); });
      if (!persisted || persisted.syncMutationId !== snapshot.syncMutationId ||
          JSON.stringify(persisted.expenses) !== requestedExpenses) throw error;
    }
    // Keep caller edits separate from the queued mutation payload.
    return cloneTrip(snapshot);
  }

  // Publish the edit and its pending mutation together, using the existing queue.
  async function admitQueuedTrip(trip, delay, actor, generation) {
    var draft = cloneTrip(trip), owner = String(draft.ownerId || actor);
    var observed = storedTrip(draft.id, owner);
    return withProjectionLock(actor, generation, async function () {
      await verifyTripWriter(actor, owner, draft.id, generation);
      var current = storedTrip(draft.id, owner);
      if (isTripDeleted(draft, actor) || current?.deletePending) throw cloudError('TRIP_DELETED');
      if (current?.syncConflict || JSON.stringify(observed) !== JSON.stringify(current) ||
          !current && owner !== actor || current && (Number(current.cloudRevision || 0) !== Number(draft.cloudRevision || 0) ||
          String(current.syncMutationId || '') !== String(draft.syncMutationId || ''))) throw cloudError('REBASE_REQUIRED');
      var exactRetry = current?.syncMutationId && JSON.stringify(current) === JSON.stringify(draft);
      if (!exactRetry) await guardPendingHead(current, actor, generation);
      assertCompleteReplacement(current, draft, actor);
      if (financialFieldsChanged(current,draft)) await assertFinancialMutation(actor,owner,draft.id,generation,true);
      assertWriteActor(actor, generation);
      if (JSON.stringify(current) !== JSON.stringify(storedTrip(draft.id, owner))) throw cloudError('REBASE_REQUIRED');
      var snapshot = exactRetry ? cloneTrip(current) : prepareTripSave(draft, false, actor, generation, owner);
      if (exactRetry) writeLocalTrip(snapshot, actor, owner);
      scheduleTripSave(snapshot, actor, generation, delay, true);
      return cloneTrip(snapshot);
    });
  }

  function queueTripSave(trip, delay) {
    var expectedUserId = activeUserId();
    if (isTripDeleted(trip, expectedUserId)) return;
    var generation = authGeneration;
    if (expectedUserId || trip.ownerId)
      return admitQueuedTrip(trip, delay, expectedUserId, generation);
    var snapshot = prepareTripSave(trip);
    scheduleTripSave(snapshot, expectedUserId, generation, delay);
  }

  function scheduleTripSave(snapshot, expectedUserId, generation, delay, requireCurrentMutation) {
    var id = tripIdentity(snapshot, expectedUserId);
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, setTimeout(function () {
      saveTimers.delete(id);
      if (generation !== authGeneration || activeUserId() !== expectedUserId) return;
      if (requireCurrentMutation && localTripFor(snapshot)?.syncMutationId !== snapshot.syncMutationId) return;
      enqueueTripSave(snapshot, expectedUserId, false, requireCurrentMutation,
        requireCurrentMutation && snapshot.syncStatus === 'pending').catch(function (error) {
        console.error('TravelMate cloud save failed', error);
        window.dispatchEvent(new CustomEvent('travelmate:sync-error', { detail: error }));
      });
    }, typeof delay === 'number' ? delay : 650));
  }

  function creationNeedsReview(row, actor) {
    // The local append may have taken effect before its journal confirmation.
    // Only the original wizard may initiate the first write until it settles.
    if (!row || !actor || row.ownerId !== actor || row.cloudRevision || row.cloudUpdatedAt ||
        row.syncMutationId || authV2Enabled) return false;
    try {
      var raw = localStorage.getItem('travelmate-creation-journal:v1:' + encodeURIComponent(actor));
      if (raw == null) return false;
      var journal = JSON.parse(raw);
      if (journal.ownerId !== actor || journal.version !== 1 || !Array.isArray(journal.records)) return true;
      var matches = journal.records.filter(r => r.tripId === row.id || r.attemptId === row.id);
      if (!matches.length) return false;
      var record = matches[0];
      return matches.length !== 1 || record.tripId !== record.attemptId ||
        record.local !== 'CONFIRMED' || record.remote !== 'NONE' ||
        record.disposition !== 'ACKNOWLEDGED' || journal.activeAttemptId === row.id;
    } catch (_) { return true; }
  }

  // A refresh can flush an unsent edit. An ambiguous attempt, a refusal or
  // an edit newer than the opening screen needs its own recovery decision.
  function canRefreshTrip(row, opening) {
    if (row.syncConflict || row.syncStatus === 'conflict') return false;
    if (opening && opening.mutation !== row.syncMutationId) return false;
    return !hasUnsyncedChanges(row) || unsentTrip(row);
  }

  async function getTrip(id, expectedOwnerId, opening) {
    var session = await getSession();
    var generation = authGeneration;
    if (!session?.user?.id) return expectedOwnerId ? null : findLocalTrip(id, '');
    var requestUserId = String(session.user.id);
    var requestLease = currentSessionLease();
    function assertReadbackContext() {
      assertActiveUser(requestUserId, generation);
      if (requestLease && currentSessionLease()?.lineage !== requestLease.lineage) throw authContextError();
    }
    var ownerId = expectedOwnerId == null ? requestUserId : String(expectedOwnerId);
    if (!ownerId || isTripDeleted(id, ownerId)) return null;
    await assertMfaReadyForPersonalData();
    assertActiveUser(requestUserId, generation);
    var client = await getClient();
    assertActiveUser(requestUserId, generation);
    // A background read must not supersede the edit's proof for the same snapshot.
    // Probe the public version independently. Never reuse a private response or extend its lease.
    var flight = itineraryReads.get(String(id));
    var claims = flight && readLeaseClaims(session);
    if (flight && ownerId === requestUserId && flight.scope.owner === ownerId &&
        flight.scope.generation === generation && flight.admitted() &&
        claims && claims.until > Date.now() && claims.id === observedLease?.id &&
        storedTrip(id,ownerId)?.cloudRevision === flight.scope.cloudRevision) {
      var page = await client.rpc('wp_a_trip_rows',{p_owner_id:ownerId,p_trip_id:String(id)});
      assertActiveUser(requestUserId,generation);
      if (page.error) throw page.error;
      if (currentSessionLease()?.lineage !== flight.scope.lineage || claims.id !== observedLease?.id ||
          claims.until <= Date.now()) throw authContextError();
      var head = Array.isArray(page.data) && page.data.length === 1 && page.data[0];
      if (head && head.user_id === ownerId && head.id === String(id) && !head.deleted_at &&
          head.revision === flight.scope.cloudRevision && head.updated_at === flight.scope.cloudUpdatedAt &&
          head.payload && typeof head.payload === 'object' && !Array.isArray(head.payload)) {
        var completed = await flight.done();
        assertActiveUser(requestUserId,generation);
        if (currentSessionLease()?.lineage !== flight.scope.lineage || claims.id !== observedLease?.id ||
            claims.until <= Date.now()) throw authContextError();
        var exact = storedTrip(id,ownerId);
        if (isTripDeleted(id,ownerId) || exact?.deletePending || exact?.deletedAt) return null;
        // A peer may have staged its own edit while the read was pending. Do not submit it here.
        if (exact?.syncStatus === 'pending' && exact.syncMutationId && exact.cloudRevision === head.revision &&
            exact.cloudUpdatedAt === head.updated_at) return projectCachedTrip(exact,requestUserId,false);
        if (completed && exact && flight.admitted() && JSON.stringify(exact) === flight.snapshot &&
            sharedCacheView(exact,requestUserId) === exact) return exact;
      }
    }
    var rows = await readBoundFinancialRows(client,requestUserId,
      () => activeUserId() === requestUserId && authGeneration === generation,ownerId,id);
    assertActiveUser(requestUserId, generation);
    if (isTripDeleted(id, ownerId)) return null;
    var local = findLocalTrip(id, ownerId);
    var cloud = rows[0];
    if (local?.deletePending || local?.deletedAt) return null;
    if (creationNeedsReview(local, requestUserId)) return local;
    if (cloud && ownerId === requestUserId && ownerProjectionGuard.held(requestUserId,id,generation)) {
      // Never retry or overwrite a financial draft on the strength of a redacted read.
      // Leave both stored copies untouched. The presentation receives only the safe row.
      return cloud;
    }
    if (!cloud) {
      if (local && local.ownerId && String(local.ownerId) !== String(session.user.id)) {
        retainPendingCopies(requestUserId,local);
        removeLocalTrip(local.id, local.ownerId);
        return null;
      }
      if (local) {
        if (!canRefreshTrip(local, opening)) return local;
        try { await saveTrip(local, requestUserId, true, true); }
        catch (error) { if (acceptRemoteDeletion(local, error, requestUserId)) return null; throw error; }
      }
      if (isTripDeleted(id, ownerId)) return null;
      return local || null;
    }
    if (isTripDeleted(cloud, requestUserId)) return null;
    if (!local || shouldUseCloudTrip(local, cloud)) {
      cloud = retainSmartUndo(local,cloud,requestUserId);
      upsertLocalTrip(cloud);
      return cloud;
    }
    var localConflict = String(local.syncStatus || '') === 'conflict';
    var legacyLocalAhead = !tripRevision(local) && !tripRevision(cloud)
      && tripTimestamp(local) > tripTimestamp(cloud);
    var localNeedsSave = (hasUnsyncedChanges(local) && !localConflict) || legacyLocalAhead;
    if (local.ownerId && String(local.ownerId) !== requestUserId && (localConflict || localNeedsSave)) {
      var editable = await canEditSharedTrip(local.ownerId, local.id);
      assertActiveUser(requestUserId, generation);
      if (!editable) {
        retainPendingCopies(requestUserId,local);
        upsertLocalTrip(cloud);
        return cloud;
      }
    }
    if (localConflict) return local;
    if (localNeedsSave) {
      var ack;
      if (!canRefreshTrip(local, opening)) return local;
      try { ack = await saveTrip(local, requestUserId, true, true); }
      catch (error) {
        assertReadbackContext();
        if (acceptRemoteDeletion(local, error, requestUserId)) return null;
        if (error && error.code === 'TRIP_CONFLICT') return localTripFor(local) || local;
        throw error;
      }
      // A late write ACK may settle its own mutation but cannot borrow a newer session's grant.
      assertReadbackContext();
      if (isTripDeleted(id, ownerId)) return null;
      var saved = localTripFor(local);
      if (ownerId === requestUserId && local.syncMutationId && ack?.saved && saved &&
          saved.cloudRevision === ack.revision && saved.cloudUpdatedAt === ack.timestamp &&
          sharedCacheView(saved,requestUserId) !== saved) {
        // The owner read that preceded this durable retry proves the older revision.
        try {
          await refreshOwnedItineraryProjection(saved,
            () => requestUserId === activeUserId() && generation === authGeneration &&
              (!requestLease || currentSessionLease()?.lineage === requestLease.lineage), true);
        } catch (_) {
          assertReadbackContext();
        }
      }
      assertReadbackContext();
      return localTripFor(local) || local;
    }
    return ownerId === requestUserId ? local : sharedCacheView(local,requestUserId);
  }

  async function acceptTripInvite(token) {
    var client = await getClient();
    var session = await getSession();
    if (!session || !session.user) return { accepted: false, reason: 'SIGNED_OUT' };
    var result = await client.rpc('accept_trip_invite', { p_token: token });
    if (result.error) throw result.error;
    return { accepted: true, trip: result.data };
  }

  async function createTripInvite(ownerId, tripId, role) {
    var client = await getClient();
    var result = await client.rpc('create_trip_invite', {
      p_trip_owner_id: ownerId,
      p_trip_id: String(tripId),
      p_role: role === 'viewer' ? 'viewer' : 'editor'
    });
    if (result.error) throw result.error;
    return result.data;
  }

  async function listTripMembers(ownerId, tripId) {
    var client = await getClient();
    var result = await client.from('trip_members').select('user_id,display_name,role,joined_at')
      .eq('trip_owner_id', ownerId).eq('trip_id', String(tripId)).order('joined_at', { ascending: true });
    if (result.error) throw result.error;
    return result.data || [];
  }

  async function updateTripMember(ownerId, tripId, userId, role) {
    var client = await getClient();
    var result = await client.rpc('update_trip_member_role', {
      p_trip_owner_id: ownerId,
      p_trip_id: String(tripId),
      p_user_id: userId,
      p_role: role === 'viewer' ? 'viewer' : 'editor'
    });
    if (result.error) throw result.error;
    return result.data;
  }

  async function removeTripMember(ownerId, tripId, userId) {
    var client = await getClient();
    var result = await client.rpc('remove_trip_member', {
      p_trip_owner_id: ownerId,
      p_trip_id: String(tripId),
      p_user_id: userId
    });
    if (result.error) throw result.error;
    return result.data === true;
  }

  async function listTripMessages(ownerId, tripId) {
    var client = await getClient();
    var result = await client.from('trip_messages').select('id,sender_user_id,body,created_at')
      .eq('trip_owner_id', ownerId).eq('trip_id', String(tripId))
      .order('created_at', { ascending: false }).limit(100);
    if (result.error) throw result.error;
    return (result.data || []).reverse();
  }

  async function sendTripMessage(ownerId, tripId, body) {
    var client = await getClient();
    var session = await getSession();
    if (!session || !session.user) throw new Error('SIGNED_OUT');
    var result = await client.from('trip_messages').insert({
      trip_owner_id: ownerId,
      trip_id: String(tripId),
      sender_user_id: session.user.id,
      body: String(body || '').trim()
    }).select('id,sender_user_id,body,created_at').single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function listTripChangeEvents(ownerId, tripId, limit) {
    var client = await getClient();
    var boundedLimit = Math.min(100, Math.max(1, Number(limit || 100)));
    var result = await client.from('trip_change_events')
      .select('id,actor_user_id,revision,entity_type,entity_id,action,summary,severity,created_at')
      .eq('trip_owner_id', ownerId).eq('trip_id', String(tripId))
      .order('id', { ascending: false }).limit(boundedLimit);
    if (result.error) throw result.error;
    return (result.data || []).slice().reverse();
  }

  async function getTripChangeReadState(ownerId, tripId) {
    var client = await getClient();
    var session = await getSession();
    if (!session || !session.user) return null;
    var result = await client.from('trip_change_read_state')
      .select('last_read_event_id,updated_at')
      .eq('trip_owner_id', ownerId).eq('trip_id', String(tripId))
      .eq('user_id', session.user.id).maybeSingle();
    if (result.error) throw result.error;
    return result.data || null;
  }

  async function markTripChangesRead(ownerId, tripId, eventId) {
    var client = await getClient();
    var numericEventId = Number(eventId);
    if (!Number.isFinite(numericEventId) || numericEventId <= 0) throw cloudError('INVALID_EVENT_ID');
    var result = await client.rpc('mark_trip_changes_read', {
      p_owner: ownerId,
      p_trip_id: String(tripId),
      p_event_id: numericEventId
    });
    if (result.error) throw result.error;
    return Number(result.data || 0);
  }

  // Both feeds belong to the grant which requested them, even if a later
  // login has the same user ID. A renewal may shorten but never extend a feed.
  function realtimeGrant(opening, session, lose) {
    var claims = readLeaseClaims(session), live = currentSessionLease();
    if (!opening || !live || opening.lineage !== live.lineage ||
        claims?.actor !== opening.actor || claims.id !== observedLease?.id) throw authContextError();
    var deadline = Math.min(claims.until, opening.expiresAt, live.expiresAt);
    var limit = Date.now() + 10000, timer;
    function valid() {
      var lease = currentSessionLease();
      return lease?.lineage === opening.lineage && claims.id === observedLease?.id && Date.now() < deadline;
    }
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(lose, Math.min(2147483647, Math.min(deadline, limit) - Date.now()));
    }
    function observe() {
      var lease = currentSessionLease();
      if (!lease || !valid()) { lose(); return; }
      if (lease.expiresAt < deadline) { deadline = lease.expiresAt; arm(); }
    }
    return {
      valid: valid,
      start: function () { leaseObservers.add(observe); arm(); },
      connected: function () { limit = Infinity; arm(); },
      stop: function () { leaseObservers.delete(observe); clearTimeout(timer); }
    };
  }

  async function subscribeToTripChangeEvents(ownerId,tripId,callback,onLifecycle) {
    var opening = currentSessionLease();
    var client = await getClient(), session = await getSession();
    if (!session?.user?.id) throw cloudError('SIGNED_OUT');
    var actor = session.user.id, id = String(tripId), generation = authGeneration;
    var grant = realtimeGrant(opening, session, lose), closed = false, ready = false;
    var queued = false, running = false, lastId = null, rejectStart;
    var channel = client.channel('travelmate-trip-change-events:'+ownerId+':'+id+':'+actor);
    function current() {
      return !closed && actor === activeUserId() && authGeneration === generation && grant.valid();
    }
    function close() {
      if (closed) return;
      closed = true;
      grant.stop();
      window.removeEventListener('travelmate:account-context-changed',lose);
      try { Promise.resolve(client.removeChannel(channel)).catch(function () {}); } catch (_) {}
      if (!ready && rejectStart) rejectStart(authContextError());
    }
    function notifyLifecycle(eventType) {
      if (typeof onLifecycle !== 'function') return;
      try { onLifecycle({eventType:eventType}); } catch (_) {}
    }
    function lose() {
      if (closed) return;
      close();
      if (ready) notifyLifecycle('CHANNEL_LOST');
    }
    // The wire only announces a general itinerary change. RLS on the authenticated
    // read decides which events are visible before each callback, including catch-up.
    async function catchUp() {
      queued = true;
      if (running || !ready || !current()) return;
      running = true;
      try {
        while (queued && current()) {
          queued = false;
          var page = client.from('trip_change_events')
            .select('id,trip_owner_id,trip_id,actor_user_id,revision,entity_type,entity_id,action,summary,severity,created_at')
            .eq('trip_owner_id',ownerId).eq('trip_id',id);
          var initial = lastId == null;
          page = initial ? page.order('id',{ascending:false}) : page.gt('id',lastId).order('id',{ascending:true});
          var result = await page.limit(100);
          if (!current() || result.error || !Array.isArray(result.data)) { lose(); return; }
          var rows = initial ? result.data.slice().reverse() : result.data;
          if (initial) lastId = 0;
          for (var row of rows) {
            if (!current()) { lose(); return; }
            if (row.trip_owner_id !== ownerId || row.trip_id !== id || !Number.isSafeInteger(row.id) || row.id <= lastId) {
              lose(); return;
            }
            lastId = row.id;
            if (typeof callback === 'function') callback(row);
          }
          if (!initial && rows.length === 100) queued = true;
        }
      } catch (_) { lose(); }
      finally { running = false; }
    }
    try {
      if (!current()) throw authContextError();
      await new Promise(function (resolve,reject) {
        rejectStart = reject;
        window.addEventListener('travelmate:account-context-changed',lose);
        grant.start();
        channel.on('postgres_changes',{event:'*',schema:'public',table:'wp_a_itinerary_signals',filter:'trip_id=eq.' + id},function (payload) {
          if (!current()) { lose(); return; }
          if (payload.new?.owner_id === ownerId && payload.new.trip_id === id) catchUp();
        });
        if (typeof onLifecycle === 'function') channel.on('postgres_changes', {
          event:'*',schema:'public',table:'trip_members',filter:'trip_id=eq.' + id
        }, function (payload) {
          if (!current()) { lose(); return; }
          var deleted = payload.eventType === 'DELETE', row = deleted ? payload.old : payload.new;
          // A DELETE may carry only a primary key. Reverify membership without forwarding the row.
          if ((deleted && !row?.trip_owner_id) || (String(row?.trip_owner_id) === String(ownerId) &&
              (row.trip_id == null || String(row.trip_id) === id))) notifyLifecycle('MEMBERSHIP_CHANGED');
        });
        channel.subscribe(function (status) {
          if (!current() || ['TIMED_OUT','CLOSED','CHANNEL_ERROR'].includes(status)) { lose(); return; }
          if (status !== 'SUBSCRIBED') return;
          if (!ready) {
            ready = true;
            grant.connected();
            resolve();
          }
          catchUp();
        });
      });
      if (!current()) throw authContextError();
      return close;
    } catch (error) { close(); throw error; }
  }

  function invalidateSharedProjection(actor, ownerId, tripId, generation) {
    ownerProjectionGuard.begin(actor,tripId,generation,0,ownerId);
    window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated',{detail:visibleTrips(getLocalTrips())}));
  }
  async function subscribeToSharedTrip(ownerId, tripId, callbacks, invalidateProjection) {
    var opening = currentSessionLease();
    var subscriberGeneration = authGeneration, subscriberUserId = activeUserId();
    var client = await getClient();
    var session = await getSession();
    callbacks = callbacks || {};
    var grant = realtimeGrant(opening, session, lost);
    var closed = false, ready = false, rejectOpening;
    function current() {
      return !closed && subscriberUserId && activeUserId() === subscriberUserId && authGeneration === subscriberGeneration &&
        session?.user?.id === subscriberUserId && grant.valid();
    }
    if (!current()) throw authContextError();
    function close() {
      if (closed) return;
      closed = true;
      grant.stop();
      window.removeEventListener('travelmate:account-context-changed', lost);
      try { Promise.resolve(client.removeChannel(channel)).catch(function () {}); } catch (_) {}
    }
    function invalidateShared() {
      if (subscriberUserId === ownerId || subscriberGeneration !== authGeneration || activeUserId() !== subscriberUserId) return;
      invalidateProjection?.(subscriberUserId,ownerId,tripId,subscriberGeneration);
    }
    function lost() {
      if (closed) return;
      close();
      try { invalidateShared(); } catch (_) { /* The retired feed must still notify its caller. */ }
      if (!ready) rejectOpening(authContextError());
      else if (callbacks.onMembersChange) callbacks.onMembersChange({eventType:'CHANNEL_LOST'});
    }
    function deliver() {
      if (!current()) { lost(); return false; }
      return ready;
    }
    var sequence = 0;
    var channel = client.channel('travelmate-trip:' + ownerId + ':' + tripId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wp_a_itinerary_signals', filter: 'trip_id=eq.' + String(tripId) }, async function (payload) {
        if (callbacks.membershipOnly) return;
        if (!deliver()) return;
        if (payload.new?.owner_id !== ownerId || payload.new.trip_id !== String(tripId)) return;
        var request = ++sequence;
        try {
          var rows = await readBoundFinancialRows(client,subscriberUserId,current,ownerId,tripId);
          if (!deliver() || request !== sequence || !rows.length) return;
          if (acceptCloudTrip(rows[0])) callbacks.onTripUpdate?.(rows[0]);
        } catch (_) { if (current() && request === sequence) lost(); }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members', filter: 'trip_id=eq.' + String(tripId) }, function (payload) {
        sequence++;
        if (!deliver()) return;
        var deleted = payload.eventType === 'DELETE';
        var row = deleted ? payload.old : payload.new;
        // A DELETE can contain only its primary key. Invalidate and re-read membership.
        if (deleted && !row?.trip_owner_id || row && String(row.trip_owner_id) === String(ownerId) &&
            (row.trip_id == null || String(row.trip_id) === String(tripId))) {
          invalidateShared();
          callbacks.onMembersChange?.(payload);
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'trip_messages', filter: 'trip_id=eq.' + String(tripId) }, function (payload) {
        if (callbacks.membershipOnly) return;
        if (!deliver()) return;
        if (payload.new?.trip_owner_id != null && String(payload.new.trip_owner_id) === String(ownerId) &&
          payload.new.trip_id === String(tripId) && callbacks.onMessage) callbacks.onMessage(payload.new);
      });
    try {
      await new Promise(function (resolve, reject) {
        rejectOpening = reject;
        window.addEventListener('travelmate:account-context-changed', lost);
        grant.start();
        channel.subscribe(function (status) {
          if (closed) return;
          if (!current() || ['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)) { lost(); return; }
          if (status === 'SUBSCRIBED' && !ready) {
            ready = true;
            grant.connected();
            resolve();
          }
        });
      });
      if (!current()) throw authContextError();
      return close;
    } catch (error) { close(); throw error; }
  }

  async function canEditSharedTrip(ownerId, tripId) {
    var client = await getClient();
    if (typeof client.rpc !== 'function') return false;
    var result = await runBoundedWrite(client.rpc('can_edit_trip', {
      p_owner: ownerId,
      p_trip_id: String(tripId)
    }));
    if (result.error) throw result.error;
    return result.data === true;
  }

  async function fetchCloudTripVersion(tripId, ownerId, expectedUserId, requireVerifiedRow, expected, stillCurrent) {
    var generation = authGeneration;
    if (expectedUserId) assertActiveUser(expectedUserId, generation);
    await assertMfaReadyForPersonalData();
    var client = await getClient();
    var actor = expectedUserId || activeUserId();
    var rows = await readBoundFinancialRows(client,actor,() => actor === activeUserId() &&
      generation === authGeneration && (!stillCurrent || stillCurrent()),ownerId,tripId,expected);
    if (expectedUserId) assertActiveUser(expectedUserId, generation);
    return rows[0] || null;
  }

  function assertLegacyRecoveryActor(actor, generation) {
    if (authV2Enabled || !actor || !sdkIdentityKnown || sdkUserId !== actor || projectedUserId() !== actor)
      throw authContextError();
    assertActiveUser(actor, generation);
  }

  function readLegacyConflictCopy(key, tripId, owner) {
    var bytes = localStorage.getItem(key);
    var rows = JSON.parse(bytes);
    if (!Array.isArray(rows)) throw cloudError('TRIP_CONFLICT_NOT_FOUND');
    var matches = rows.filter(function (trip) {
      return trip && String(trip.id) === tripId && (!trip.ownerId || String(trip.ownerId) === owner);
    });
    if (matches.length !== 1 || String(matches[0].ownerId) !== owner)
      throw cloudError('TRIP_CONFLICT_NOT_FOUND');
    return { bytes: bytes, rows: rows, trip: matches[0] };
  }

  function legacyConflictArchiveKey(owner, tripId) {
    return 'travelmate-legacy-conflict:v1:' + encodeURIComponent(JSON.stringify([owner, tripId]));
  }

  function validLegacyConflictTrip(trip, owner, tripId) {
    return trip && trip.ownerId === owner && String(trip.id) === tripId &&
      (trip.expenses === undefined || (Array.isArray(trip.expenses) && trip.expenses.every(function (expense) {
        return expense && typeof expense === 'object' && !Array.isArray(expense);
      })));
  }

  function readLegacyConflictArchive(key, owner, tripId) {
    var bytes = localStorage.getItem(key);
    if (bytes === null) return [];
    var copies = JSON.parse(bytes);
    if (!Array.isArray(copies) || !copies.every(function (pair) {
      return validLegacyConflictTrip(pair?.active, owner, tripId) && validLegacyConflictTrip(pair?.backup, owner, tripId);
    })) throw localStorageFailure(null, 'LOCAL_CACHE_INVALID', 'NOT_WRITTEN');
    return copies;
  }

  function isConflictRecoveryReceiptProtected(actor, owner, tripId, path, localKey) {
    assertActiveUser(actor);
    if (!actor || owner !== actor || authV2Enabled) return false;
    var key = legacyConflictArchiveKey(owner, tripId);
    return readLegacyConflictArchive(key, owner, tripId).some(function (pair) {
      return [pair.active, pair.backup].some(function (trip) {
        return (trip.expenses || []).some(function (expense) {
          return Boolean(path && expense.receiptPath === path || localKey && expense.receiptLocalKey === localKey);
        });
      });
    });
  }

  function legacyConflictCopies(tripId, owner, actor) {
    // Only the unambiguous owner split can choose a single pending local version.
    if (owner !== actor || !tripId) throw cloudError('TRIP_CONFLICT_NOT_FOUND');
    var backupKey = USER_STORAGE_PREFIX + actor;
    var active = readLegacyConflictCopy(STORAGE_KEY, tripId, owner);
    var backup = readLegacyConflictCopy(backupKey, tripId, owner);
    if (!validLegacyConflictTrip(active.trip, owner, tripId) || !validLegacyConflictTrip(backup.trip, owner, tripId) ||
        active.trip.syncStatus !== 'synced' || active.trip.syncMutationId || active.trip.syncConflict ||
        !['pending', 'failed', 'unknown', 'conflict'].includes(backup.trip.syncStatus) ||
        typeof backup.trip.syncMutationId !== 'string' || !backup.trip.syncMutationId ||
        active.trip.deletePending || active.trip.deletedAt || backup.trip.deletePending || backup.trip.deletedAt ||
        isTripDeleted(active.trip, actor) || !Number.isSafeInteger(active.trip.cloudRevision) ||
        active.trip.cloudRevision < 1 || !Number.isFinite(Date.parse(active.trip.cloudUpdatedAt)) ||
        !Number.isSafeInteger(backup.trip.cloudRevision) || backup.trip.cloudRevision < 0)
      throw cloudError('TRIP_CONFLICT_NOT_FOUND');
    // Resolve only this split. Leave unrelated unresolved data blocked.
    var otherTrips = active.rows.filter(function (trip) { return trip !== active.trip; });
    if (JSON.stringify(otherTrips) !== JSON.stringify(backup.rows.filter(function (trip) { return trip !== backup.trip; })))
      throw cloudError('TRIP_CONFLICT_NOT_FOUND');

    return {active:active, backup:backup, backupKey:backupKey};
  }

  // Prepared choices are capabilities for one presentation and one SDK session.
  var expenseChoices = new WeakMap();

  function expenseConflictMetadata(row) {
    var payload = tripForCloud(row);
    delete payload.updatedAt;
    delete payload.expenses;
    return canonicalSavePayload(payload);
  }

  function expenseConflictFrame(scope, pair) {
    var left = pair.active, right = pair.backup;
    var owner = scope.actor, id = scope.tripId;
    function pending(row) {
      return ['pending','failed','unknown'].includes(row.syncStatus) &&
        typeof row.syncMutationId === 'string' && row.syncMutationId && !row.syncSaveAck;
    }
    if (![left,right].every(function (row) {
      return validLegacyConflictTrip(row,owner,id) && Array.isArray(row.expenses) &&
        !row.syncConflict && !row.deletePending && !row.deletedAt && !row.deleted_at &&
        !isTripDeleted(row,owner);
    }) || !pending(left) || left.syncMutationId === right.syncMutationId ||
        expenseConflictMetadata(left) !== expenseConflictMetadata(right))
      throw cloudError('EXPENSE_CONFLICT_UNAVAILABLE');
    var mixed = splitReceiptReplacement(left,right,owner);
    if (mixed) {
      var ack = right.syncSaveAck;
      if (!Number.isSafeInteger(right.cloudRevision) || right.cloudRevision < 1 ||
          !Number.isFinite(Date.parse(right.cloudUpdatedAt)) || right.syncExpenseRecovery ||
          left.syncExpenseRecovery || right.deleteMutationId || left.deleteMutationId ||
          (ack != null && (!ack.mutationId || ack.mutationId === left.syncMutationId ||
            !isAcknowledgedBackupWrite(right, {...right, syncMutationId:ack.mutationId,
              cloudRevision:ack.baseRevision, cloudUpdatedAt:ack.baseUpdatedAt}, owner))))
        throw cloudError('EXPENSE_CONFLICT_UNAVAILABLE');
    } else if (!pending(right)) throw cloudError('EXPENSE_CONFLICT_UNAVAILABLE');
    function index(row) {
      var map = new Map();
      row.expenses.forEach(function (expense) {
        var key = expense.id == null ? '' : String(expense.id);
        if (!key || map.has(key)) throw cloudError('EXPENSE_CONFLICT_UNAVAILABLE');
        map.set(key,expense);
      });
      return map;
    }
    var a = index(left), b = index(right);
    var differing = Array.from(a.keys()).filter(function (key) {
      return canonicalSavePayload(a.get(key)) !== canonicalSavePayload(b.get(key));
    });
    if (a.size !== b.size || differing.length !== 1 || !b.has(differing[0]) ||
        left.expenses.some(function (expense, i) { return expense.id !== right.expenses[i].id; }))
      throw cloudError('EXPENSE_CONFLICT_UNAVAILABLE');
    var expenseId = differing[0], versions = [a.get(expenseId),b.get(expenseId)];
    if (!versions.every(function(e){return localReceiptBound(e,owner,id);}) ||
        versions[0].receiptLocalKey === versions[1].receiptLocalKey ||
        mixed && [left,right].some(function(row){
          return row.expenses.some(function(expense){
            return String(expense.id)!==expenseId && versions.some(function(version){
              return version.receiptLocalKey===expense.receiptLocalKey;
            });
          });
        }))
      throw cloudError('EXPENSE_CONFLICT_UNAVAILABLE');
    return {expenseId:expenseId, versions:versions, base:left, confirmed:mixed ? right : null,
      mutations:[left.syncMutationId,right.syncMutationId]};
  }

  function expenseConflictCopies(scope) {
    var actor=scope.actor, id=scope.tripId;
    return checkedExpenseCopies(scope,readLegacyConflictCopy(STORAGE_KEY,id,actor),
      readLegacyConflictCopy(USER_STORAGE_PREFIX+actor,id,actor));
  }

  function checkedExpenseCopies(scope, active, backup) {
    var actor=scope.actor, id=scope.tripId, backupKey=USER_STORAGE_PREFIX+actor;
    var other=function(copy){return JSON.stringify(copy.rows.filter(function(row){return row!==copy.trip;}));};
    if (other(active)!==other(backup)) throw cloudError('REBASE_REQUIRED');
    var saved = readLegacyCloudIntent(actor);
    var originals = {active:active.trip,backup:backup.trip};
    if (saved) {
      var record=saved.record;
      if (record.version!==2 || record.tripId!==id) throw legacyCloudResolutionPending();
      originals=readLegacyConflictArchive(legacyConflictArchiveKey(actor,id),actor,id)[record.archiveIndex];
      if (!originals) throw cloudError('REBASE_REQUIRED');
      var chosen=canonicalSavePayload(record.selected);
      if (canonicalSavePayload(active.trip)!==canonicalSavePayload(originals.active) &&
          canonicalSavePayload(active.trip)!==chosen ||
          canonicalSavePayload(backup.trip)!==canonicalSavePayload(originals.backup) &&
          canonicalSavePayload(backup.trip)!==chosen)
        throw cloudError('REBASE_REQUIRED');
    }
    var frame=expenseConflictFrame(scope, originals);
    if (saved && (saved.record.expenseId!==frame.expenseId ||
        expenseConflictMetadata(saved.record.selected)!==expenseConflictMetadata(frame.base) ||
        frame.mutations.includes(saved.record.selected.syncMutationId) ||
        !Number.isFinite(Date.parse(saved.record.selected.updatedAt)) ||
        canonicalSavePayload(saved.record.selected.expenses) !== canonicalSavePayload(
          frame.base.expenses.map(function (row) {
            return String(row.id)===frame.expenseId ? frame.versions[saved.record.choice] : row;
          })))) throw cloudError('REBASE_REQUIRED');
    return {active:active,backup:backup,backupKey:backupKey,frame:frame,saved:saved};
  }

  function assertExpenseConflictScope(scope) {
    if (!scope?.actor || scope.signal?.aborted || !scope.tripId || typeof scope.current!=='function' || !scope.current() ||
        !window.TravelMateNext25Source?.ownsExpenseRecoveryScope(scope.route) ||
        scope.actor!==scope.route.actor || scope.tripId!==scope.route.tripId ||
        scope.generation!==scope.route.generation)
      throw authContextError();
    assertLegacyRecoveryActor(scope.actor,scope.generation);
    if (ownerProjectionGuard.held(scope.actor,scope.tripId,scope.generation) ||
        window.navigator?.onLine===false) throw cloudError('BUDGET_ACCESS_FORBIDDEN');
  }

  function expenseConflictAuthority(scope, frame, sessionId) {
    return readExpenseAuthority(scope,frame,sessionId,function(){assertExpenseConflictScope(scope);});
  }

  // Shared read proof. Only the existing Budget form has route authority
  // to offer a decision, acquire its locks or publish an expense.
  async function readExpenseAuthority(scope, frame, sessionId, assertCurrent) {
    assertCurrent();
    await assertMfaReadyForPersonalData();
    assertCurrent();
    var client=await getClient();
    var proof=await client.auth.getSession();
    if (proof.error) throw proof.error;
    assertCurrent();
    checkFinancialTransition('INITIAL_SESSION',proof.data?.session);
    var lease=readLeaseClaims(proof.data?.session);
    function current(){
      assertCurrent();
      return Boolean(lease && lease.actor===scope.actor && lease.until>Date.now() &&
        (!sessionId || lease.id===sessionId));
    }
    if (!current()) throw authContextError();
    var financial=false;
    var rows=await readFinancialTripRows(client,scope.actor,current,scope.actor,scope.tripId,function(row,state){
      financial=state==='available' && row.revision===frame.base.cloudRevision &&
        Date.parse(row.updated_at)===Date.parse(frame.base.cloudUpdatedAt);
    });
    if (!financial || rows.length!==1 || !current()) throw cloudError('EXPENSE_CONFLICT_AUTHORITY_UNVERIFIED');
    if (frame.confirmed) {
      // A revision alone cannot establish the financial bytes of the old
      // version. Only normalize the transport's absent vs null tombstone.
      var confirmed=tripForCloud(frame.confirmed), currentRow=tripForCloud(rows[0]);
      if (currentRow.deletedAt===null && !Object.hasOwn(confirmed,'deletedAt')) delete currentRow.deletedAt;
      if (canonicalSavePayload(confirmed)!==canonicalSavePayload(currentRow))
        throw cloudError('EXPENSE_CONFLICT_AUTHORITY_UNVERIFIED');
    }
    var latest=await client.auth.getSession();
    if (latest.error) throw latest.error;
    assertCurrent();
    checkFinancialTransition('INITIAL_SESSION',latest.data?.session);
    var claims=readLeaseClaims(latest.data?.session);
    if (!current() || claims?.actor!==scope.actor || claims.id!==lease.id || claims.until<=Date.now())
      throw authContextError();
    // A quarantined owner may not have a published Budget lease. The
    // SDK's private observation still invalidates a claim on session rotation.
    return {id:lease.id,expiresAt:Math.min(lease.until,claims.until),observation:leaseObservation};
  }

  // A password recovery event takes priority even if projection fails
  // before Home can enter its password form. Refresh is not a new sign-in.
  var passwordRecoveryActor = '';
  function pendingOwnerExpense() {
    var actor=sdkUserId, generation=authGeneration;
    assertLegacyRecoveryActor(actor,generation);
    if (storageReady || actor===passwordRecoveryActor || navigator.onLine===false || !navigator.locks?.request)
      throw authContextError();
    var saved=readLegacyCloudIntent(actor);
    var id=saved ? saved.record.tripId : onlyDifferentOwnerTrip(actor,readTripListStrict(STORAGE_KEY),
      readTripListStrict(USER_STORAGE_PREFIX+actor)).id;
    var scope={actor:actor,tripId:String(id),generation:generation};
    if (ownerProjectionGuard.held(actor,scope.tripId,generation)) throw authContextError();
    return {scope:scope,pair:expenseConflictCopies(scope)};
  }

  function canRetryOwnerExpense() {
    try { return Boolean(pendingOwnerExpense()); } catch (_) { return false; }
  }

  // The unavailable trip list remains empty. A fresh, explicit retry may
  // navigate to the existing owner route, never mark storage ready or sync.
  async function retryOwnerExpense(current) {
    var before=pendingOwnerExpense(), ticket=leaseObservation, live=true;
    var snapshot=JSON.stringify(before);
    function assertCurrent(){
      if (!live || !current() || ticket!==leaseObservation ||
          JSON.stringify(pendingOwnerExpense())!==snapshot) throw authContextError();
    }
    try {
      var proof=await runBoundedWrite(readExpenseAuthority(before.scope,before.pair.frame,
        observedLease?.id,assertCurrent));
      assertCurrent();
      if (proof.expiresAt<=Date.now() || observedLease && observedLease.until<=Date.now())
        throw authContextError();
      return {ownerId:before.scope.actor,id:before.scope.tripId};
    } finally { live=false; }
  }

  // Expense recovery only. Bound each queued acquisition, never the work
  // inside an acquired lock. A timed-out waiter cannot later enter its callback.
  async function waitExpenseLock(scope,locks,name,run) {
    assertExpenseConflictScope(scope);
    var controller=new AbortController(), granted=false, expired=false, waitMs=8000;
    var deadline=performance.now()+waitMs;
    function cancel(){controller.abort();}
    var timer=setTimeout(function(){expired=true;cancel();},waitMs);
    function disarm(){
      clearTimeout(timer);
      scope.signal?.removeEventListener('abort',cancel);
    }
    scope.signal?.addEventListener('abort',cancel,{once:true});
    try {
      return await locks.request(name,{mode:'exclusive',signal:controller.signal},function(lock){
        if (expired || performance.now()>=deadline) throw cloudError('EXPENSE_RECOVERY_LOCK_TIMEOUT');
        if (controller.signal.aborted) throw authContextError();
        assertExpenseConflictScope(scope);
        if (lock?.name!==name || lock.mode!=='exclusive') throw cloudError('LOCK_UNAVAILABLE');
        granted=true;
        disarm();
        return run(lock);
      });
    } catch (error) {
      if (!granted && expired) throw cloudError('EXPENSE_RECOVERY_LOCK_TIMEOUT');
      if (!granted && scope.signal?.aborted) throw authContextError();
      throw error;
    } finally { disarm(); }
  }

  async function proveExpenseConflict(scope, readReceipt, expected, publish) {
    assertExpenseConflictScope(scope);
    var pair=expenseConflictCopies(scope), frame=pair.frame;
    var lease=await runBoundedWrite(expenseConflictAuthority(scope,frame,expected?.lease));
    assertExpenseConflictScope(scope);
    expenseLease={actor:scope.actor,id:lease.id};
    // Lock ordering: projection (confirmation only), then the V2 journal.
    // Validate the exact IDB pair again after both the proof and any lock wait.
    var inspect=function(receipts,journal) {
      assertExpenseConflictScope(scope);
      if (lease.expiresAt<=Date.now() || lease.observation!==leaseObservation ||
          observedLease && (observedLease.actor!==scope.actor || observedLease.id!==lease.id ||
            observedLease.publicLease.expiresAt<=Date.now())) throw authContextError();
      if (localStorage.getItem(STORAGE_KEY)!==pair.active.bytes ||
          localStorage.getItem(pair.backupKey)!==pair.backup.bytes ||
          localStorage.getItem(legacyCloudIntentKey(scope.actor))!==(pair.saved?.bytes??null))
        throw cloudError('REBASE_REQUIRED');
      // A torn save also depends on its archived pair, not just the mirrors.
      if (pair.saved && JSON.stringify(expenseConflictCopies(scope).frame)!==JSON.stringify(frame))
        throw cloudError('REBASE_REQUIRED');
      var identity=canonicalSavePayload({expense:frame.expenseId,base:frame.base.cloudRevision,
        time:frame.base.cloudUpdatedAt,versions:frame.versions,mutations:frame.mutations,receipts:receipts,
        originals:[pair.active.bytes,pair.backup.bytes],confirmed:frame.confirmed,
        saved:pair.saved?.record.selected.syncMutationId??null});
      if (expected && expected.identity!==identity) throw cloudError('REBASE_REQUIRED');
      return {pair:pair,identity:identity,lease:lease.id,expiresAt:lease.expiresAt,receipts:receipts,journal:journal};
    };
    function acquire(locks,name,apply) {
      return waitExpenseLock(scope,locks,name,apply);
    }
    async function acquireJournal(locks,name,apply) {
      var busy={};
      function attempt(){
        assertExpenseConflictScope(scope);
        return locks.request(name,{mode:'exclusive',ifAvailable:true},function(lock){
          if (!lock) return busy;
          if (lock.name!==name || lock.mode!=='exclusive') throw cloudError('LOCK_UNAVAILABLE');
          assertExpenseConflictScope(scope);
          return apply();
        });
      }
      var value=await attempt();
      if (value!==busy) return value;
      // A delayed grant is a barrier only. Release it before the fresh RPC.
      // Reacquire without waiting or fail closed. Never hold J across RPC or T.
      await acquire(locks,name,function(){});
      lease=await runBoundedWrite(expenseConflictAuthority(scope,frame,lease.id));
      value=await attempt();
      if (value===busy) throw cloudError('EXPENSE_RECOVERY_LOCK_BUSY');
      return value;
    }
    var result=await readReceipt.withPair(scope,frame,expected?.journal,inspect,acquireJournal);
    if (!expected) return result;
    return withProjectionLock(scope.actor,scope.generation,async function () {
      // Never wait for an unbounded transport while owning the shared writer.
      // Only the read probe can outlive the deadline, never publication.
      lease=await runBoundedWrite(expenseConflictAuthority(scope,frame,lease.id));
      return readReceipt.withPair(scope,frame,result.journal,function(receipts,bytes){
        return publish(inspect(receipts,bytes));
      },acquireJournal);
    },assertLegacyRecoveryActor,acquire);
  }

  function canInspectExpenseConflict(scope) {
    try { assertExpenseConflictScope({...scope,route:scope}); expenseConflictCopies(scope); return true; }
    catch (_) { return false; }
  }

  async function inspectExpenseConflict(scope, readReceipt) {
    if (!window.TravelMateExpenseService?.isConflictReceiptReader(readReceipt)) throw authContextError();
    var result=await proveExpenseConflict(scope,readReceipt);
    assertExpenseConflictScope(scope);
    var view=Object.freeze({versions:result.pair.frame.versions.map(function(row,i){
      return Object.freeze({amount:row.amount,currency:row.currency,date:row.date,note:row.note,
        category:row.category,receipt:result.receipts[i]});
    }),expiresAt:result.expiresAt,retryChoice:result.pair.saved?.record.choice??null});
    expenseChoices.set(view,{scope:scope,identity:result.identity,lease:result.lease,journal:result.journal,readReceipt:readReceipt});
    return view;
  }

  async function resolveExpenseConflict(view, choice) {
    var claim=expenseChoices.get(view);
    if (!claim || ![0,1].includes(choice)) throw cloudError('REBASE_REQUIRED');
    var scope=claim.scope, owner=scope.actor;
    expenseChoices.delete(view);
    return proveExpenseConflict(scope,claim.readReceipt,claim,function (proven) {
      var pair=proven.pair, frame=pair.frame, saved=pair.saved;
      assertExpenseConflictScope(scope);
      function publish(row,bytes) {
        publishLegacyConflictProjection(row,pair.active,pair.backup,pair.backupKey,owner,scope.generation,bytes);
      }
      var selected;
      if (saved) {
        if (saved.record.choice!==choice) throw cloudError('REBASE_REQUIRED');
        selected=saved.record.selected;
        publish(selected,saved.bytes);
        rememberPending(selected,owner,scope.generation);
      } else {
        var archiveIndex=archiveLegacyConflictCopies(owner,scope.tripId,pair.active,pair.backup,scope.generation);
        var next=cloneTrip(frame.base);
        next.syncExpenseRecovery=true;
        next.expenses=next.expenses.map(function (row) {
          return String(row.id)===frame.expenseId ? frame.versions[choice] : row;
        });
        selected=prepareTripSave(next,false,owner,scope.generation,owner,function (row) {
          assertExpenseConflictScope(scope);
          var key=legacyCloudIntentKey(owner);
          var intent=JSON.stringify({version:2,ownerId:owner,tripId:scope.tripId,archiveIndex:archiveIndex,
            expenseId:frame.expenseId,choice:choice,selected:row});
          if (localStorage.getItem(key)!==null) throw cloudError('REBASE_REQUIRED');
          localStorage.setItem(key,intent);
          if (localStorage.getItem(key)!==intent) throw localStorageFailure(null,'LOCAL_WRITE_UNCONFIRMED','UNKNOWN');
          publish(row,intent);
        });
      }
      var stored=storedTrip(scope.tripId,owner);
      if (!stored || stored.syncMutationId!==selected.syncMutationId ||
          canonicalSavePayload(stored.expenses)!==canonicalSavePayload(selected.expenses))
        throw localStorageFailure(null,'LOCAL_WRITE_UNCONFIRMED','PARTIAL');
      // Reuse the normal, mutation-bound retry after a local selection.
      // In a warm tab no storage-ready event may fire. A timer can submit
      // only this still-pending mutation, under a current financial lease.
      if (frame.confirmed && currentSessionLease()?.actor===owner)
        scheduleTripSave(stampSyncGeneration(selected,owner),owner,scope.generation,undefined,true);
      // Remote acknowledgement is a separate step under the normal financial lifecycle.
      // In particular a quarantined SDK session is not a canonical Budget lease.
      return {savedLocally:true};
    });
  }


  function legacyCloudIntentKey(actor) {
    return 'travelmate-legacy-cloud-intent:v1:' + encodeURIComponent(actor);
  }

  function hasLegacyCloudIntent(actor) {
    return Boolean(actor && localStorage.getItem(legacyCloudIntentKey(actor)) !== null);
  }

  function legacyCloudResolutionPending() {
    return localStorageFailure(null, 'LEGACY_CLOUD_RESOLUTION_PENDING', 'NOT_WRITTEN');
  }

  function readLegacyCloudIntent(actor) {
    if (!actor) return null;
    var bytes = localStorage.getItem(legacyCloudIntentKey(actor));
    if (bytes === null) return null;
    var record = JSON.parse(bytes);
    if (!record || ![1,2].includes(record.version) || record.ownerId !== actor || typeof record.tripId !== 'string' ||
        !record.tripId || !Number.isSafeInteger(record.archiveIndex) || record.archiveIndex < 0 ||
        !validLegacyConflictTrip(record.selected, actor, record.tripId) ||
        (record.version === 1 ? record.selected.syncStatus !== 'synced' :
          record.selected.syncStatus !== 'pending' || record.selected.syncExpenseRecovery !== true || !record.selected.syncMutationId ||
          record.selected.syncConflict || record.selected.deletePending || record.selected.syncSaveAck ||
          typeof record.expenseId !== 'string' || ![0,1].includes(record.choice)) ||
        !Number.isSafeInteger(record.selected.cloudRevision) || record.selected.cloudRevision < 1 ||
        !Number.isFinite(Date.parse(record.selected.cloudUpdatedAt)) || record.selected.deletedAt)
      throw localStorageFailure(null, 'LOCAL_CACHE_INVALID', 'NOT_WRITTEN');
    return {bytes:bytes,record:record};
  }

  function publishLegacyConflictProjection(snapshot, active, backup, backupKey, actor, generation, intentBytes) {
    assertLegacyRecoveryActor(actor, generation);
    var intentKey = legacyCloudIntentKey(actor);
    if ((intentBytes && localStorage.getItem(intentKey) !== intentBytes) ||
        localStorage.getItem(STORAGE_KEY) !== active.bytes || localStorage.getItem(backupKey) !== backup.bytes)
      throw cloudError('REBASE_REQUIRED');
    var next = upsertTripInList(active.rows, snapshot);
    var payload = JSON.stringify(next);
    if (backup.bytes !== payload) localStorage.setItem(backupKey, payload);
    assertLegacyRecoveryActor(actor, generation);
    if (localStorage.getItem(backupKey) !== payload || localStorage.getItem(STORAGE_KEY) !== active.bytes)
      throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED', 'UNKNOWN');
    if (active.bytes !== payload) localStorage.setItem(STORAGE_KEY, payload);
    assertLegacyRecoveryActor(actor, generation);
    if (localStorage.getItem(STORAGE_KEY) !== payload || localStorage.getItem(backupKey) !== payload)
      throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED', 'PARTIAL');
    if (intentBytes) {
      if (localStorage.getItem(intentKey) !== intentBytes) throw cloudError('REBASE_REQUIRED');
      localStorage.removeItem(intentKey);
      if (localStorage.getItem(intentKey) !== null)
        throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED', 'PARTIAL');
    }
    invalidatePendingTripSync(snapshot, snapshot.ownerId);
    var projectionError = projectSdkStorage(actor);
    if (projectionError) throw projectionError;
    assertWriteActor(actor, generation);
    if (active.bytes !== payload || backup.bytes !== payload)
      window.dispatchEvent(new CustomEvent('travelmate:local-trips-updated', { detail: visibleTrips(next) }));
    assertWriteActor(actor, generation);
  }

  function archiveLegacyConflictCopies(owner, tripId, active, backup, generation) {
    var key = legacyConflictArchiveKey(owner, tripId);
    var copies = readLegacyConflictArchive(key, owner, tripId);
    var originals = {active:active.trip, backup:backup.trip};
    var serialized = JSON.stringify(originals);
    var index = copies.findIndex(function (pair) { return JSON.stringify(pair) === serialized; });
    if (index < 0) {
      index = copies.length;
      copies.push(originals);
    }
    var bytes = JSON.stringify(copies);
    localStorage.setItem(key, bytes);
    assertLegacyRecoveryActor(owner, generation);
    if (localStorage.getItem(key) !== bytes)
      throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED', 'NOT_WRITTEN');
    return index;
  }

  function persistLegacyCloudIntent(actor, tripId, selected, archiveIndex, generation) {
    var key = legacyCloudIntentKey(actor);
    var bytes = JSON.stringify({version:1,ownerId:actor,tripId:tripId,archiveIndex:archiveIndex,selected:selected});
    localStorage.setItem(key, bytes);
    assertLegacyRecoveryActor(actor, generation);
    if (localStorage.getItem(key) !== bytes)
      throw localStorageFailure(null, 'LOCAL_WRITE_UNCONFIRMED', 'NOT_WRITTEN');
    return bytes;
  }

  async function resumeLegacyCloudChoice(actor, generation, explicitTripId) {
    return withProjectionLock(actor, generation, async function () {
      var intent = readLegacyCloudIntent(actor);
      if (!intent) {
        var projectionError = projectSdkStorage(actor);
        if (projectionError) throw projectionError;
        return;
      }
      var record = intent.record, tripId = record.tripId;
      if (record.version===2) throw legacyCloudResolutionPending();
      if (explicitTripId && explicitTripId !== tripId) throw legacyCloudResolutionPending();
      var archiveKey = legacyConflictArchiveKey(actor, tripId);
      var pair = readLegacyConflictArchive(archiveKey, actor, tripId)[record.archiveIndex];
      if (!pair) throw cloudError('REBASE_REQUIRED');
      var backupKey = USER_STORAGE_PREFIX + actor;
      var active = readLegacyConflictCopy(STORAGE_KEY, tripId, actor);
      var backup = readLegacyConflictCopy(backupKey, tripId, actor);
      var selected = canonicalSavePayload(cloneTrip(record.selected));
      var activeBytes = canonicalSavePayload(active.trip), backupBytes = canonicalSavePayload(backup.trip);
      var originalActive = canonicalSavePayload(pair.active);
      var legacyMirror = activeBytes === originalActive && backupBytes === originalActive;
      if ((activeBytes !== originalActive && activeBytes !== selected) ||
          (backupBytes !== canonicalSavePayload(pair.backup) && backupBytes !== selected && !legacyMirror) ||
          (activeBytes === selected && backupBytes !== selected) ||
          JSON.stringify(active.rows.filter(function (trip) { return trip !== active.trip; })) !==
          JSON.stringify(backup.rows.filter(function (trip) { return trip !== backup.trip; })))
        throw cloudError('REBASE_REQUIRED');
      var remote = await fetchCloudTripVersion(tripId, actor, actor, true);
      assertLegacyRecoveryActor(actor, generation);
      var client = await getClient();
      assertLegacyRecoveryActor(actor, generation);
      var proof = await client.auth.getSession();
      assertLegacyRecoveryActor(actor, generation);
      if (proof.error) throw proof.error;
      if (String(proof.data?.session?.user?.id || '') !== actor) throw authContextError();
      if (ownerProjectionGuard.held(actor,tripId,generation)) throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
      if (!validLegacyConflictTrip(remote, actor, tripId)) throw cloudError('TRIP_CONFLICT_REMOTE_UNAVAILABLE');
      var latest = readLegacyConflictArchive(archiveKey, actor, tripId)[record.archiveIndex];
      if (JSON.stringify(latest) !== JSON.stringify(pair)) throw cloudError('REBASE_REQUIRED');
      var selectedTrip = record.selected, intentBytes = intent.bytes;
      if (canonicalSavePayload(cloneTrip(remote)) !== selected) {
        // A restart cannot choose a different version. An owner's new explicit
        // cloud choice can replace the intent after verifying the newer row.
        if (!explicitTripId || remote.cloudRevision <= selectedTrip.cloudRevision)
          throw cloudError('TRIP_CONFLICT_REMOTE_UNAVAILABLE');
        if (localStorage.getItem(legacyCloudIntentKey(actor)) !== intentBytes ||
            localStorage.getItem(STORAGE_KEY) !== active.bytes || localStorage.getItem(backupKey) !== backup.bytes)
          throw cloudError('REBASE_REQUIRED');
        var nextArchive = archiveLegacyConflictCopies(actor, tripId, active, backup, generation);
        selectedTrip = remote;
        intentBytes = persistLegacyCloudIntent(actor, tripId, selectedTrip, nextArchive, generation);
      }
      publishLegacyConflictProjection(selectedTrip, active, backup, backupKey, actor, generation, intentBytes);
      return selectedTrip;
    }, assertLegacyRecoveryActor);
  }

  function canResolveLegacyTripConflict(tripId, owner, actor, generation, strategy) {
    if (storageReady) return false;
    try {
      assertLegacyRecoveryActor(actor, generation);
      var intent = readLegacyCloudIntent(actor);
      if (intent) return intent.record.version===1 && strategy !== 'local' && owner === actor && intent.record.tripId === String(tripId);
      legacyConflictCopies(String(tripId), owner, actor);
      return true;
    } catch (error) { return false; }
  }

  async function resolveLegacyTripConflict(tripId, owner, actor, generation, strategy) {
    assertLegacyRecoveryActor(actor, generation);
    var copiesAtStart = legacyConflictCopies(tripId, owner, actor);
    var active = copiesAtStart.active, backup = copiesAtStart.backup, backupKey = copiesAtStart.backupKey;
    var remote = await fetchCloudTripVersion(tripId, owner, actor, true);
    assertLegacyRecoveryActor(actor, generation);
    if (ownerProjectionGuard.held(actor,tripId,generation)) throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
    var latestKnownRevision = Math.max(active.trip.cloudRevision, backup.trip.cloudRevision,
      Number(backup.trip.syncConflict?.serverRevision || 0));
    if (!validLegacyConflictTrip(remote, owner, tripId) || !Number.isSafeInteger(latestKnownRevision) || remote.cloudRevision < latestKnownRevision ||
        [active.trip, backup.trip].some(function (trip) {
          return trip.cloudRevision === remote.cloudRevision && Date.parse(trip.cloudUpdatedAt) !== Date.parse(remote.cloudUpdatedAt);
        }) || (backup.trip.syncConflict?.serverRevision === remote.cloudRevision && backup.trip.syncConflict?.serverUpdatedAt &&
          Date.parse(backup.trip.syncConflict.serverUpdatedAt) !== Date.parse(remote.cloudUpdatedAt)))
      throw cloudError('TRIP_CONFLICT_REMOTE_UNAVAILABLE');

    var candidate = await withProjectionLock(actor, generation, async function () {
      var client = await getClient();
      assertLegacyRecoveryActor(actor, generation);
      var confirmation = await client.auth.getSession();
      assertLegacyRecoveryActor(actor, generation);
      if (confirmation.error) throw confirmation.error;
      var currentSession = confirmation.data?.session;
      if (String(currentSession?.user?.id || '') !== actor) throw authContextError();
      if (strategy === 'local' && financialFieldsChanged(remote, backup.trip) &&
          (actor !== owner || !(Number(currentSession.expires_at) * 1000 > Date.now())))
        throw authContextError();
      if (localStorage.getItem(STORAGE_KEY) !== active.bytes || localStorage.getItem(backupKey) !== backup.bytes)
        throw cloudError('REBASE_REQUIRED');

      // Read back both originals before a choice can change a projection.
      var archiveIndex = archiveLegacyConflictCopies(owner, tripId, active, backup, generation);

      function publish(snapshot) {
        publishLegacyConflictProjection(snapshot, active, backup, backupKey, actor, generation);
      }
      if (strategy === 'cloud') {
        if (hasLegacyCloudIntent(actor)) throw legacyCloudResolutionPending();
        var intentBytes = persistLegacyCloudIntent(actor, tripId, remote, archiveIndex, generation);
        publishLegacyConflictProjection(remote, active, backup, backupKey, actor, generation, intentBytes);
        return remote;
      }
      var next = Object.assign({}, backup.trip, { cloudRevision: remote.cloudRevision, cloudUpdatedAt: remote.cloudUpdatedAt });
      delete next.syncConflict;
      return stampSyncGeneration(prepareTripSave(next, false, actor, generation, owner, publish), owner);
    }, assertLegacyRecoveryActor);
    return completeTripConflictResolution(tripId, owner, actor, generation, strategy, candidate);
  }

  async function resolveTripConflict(tripId, ownerId, strategy) {
    var generation = authGeneration;
    strategy = String(strategy || '').toLowerCase();
    if (strategy !== 'local' && strategy !== 'cloud') throw cloudError('INVALID_CONFLICT_STRATEGY');

    var projected = authV2Enabled ? '' : projectedUserId();
    var intent = readLegacyCloudIntent(projected);
    if (intent && (intent.record.version===2 || strategy !== 'cloud' || intent.record.tripId !== String(tripId) ||
        intent.record.ownerId !== String(ownerId || projected))) throw legacyCloudResolutionPending();
    var session;
    try { session = await getSession(); }
    catch (error) {
      if (intent && error.code === 'TRIP_CONFLICT_REMOTE_UNAVAILABLE') {
        var selected = await resumeLegacyCloudChoice(projected, generation, String(tripId));
        if (!selected) throw cloudError('TRIP_WRITE_UNCONFIRMED');
        return completeTripConflictResolution(tripId, projected, projected, generation, strategy, selected);
      }
      if (error.code !== 'LEGACY_RECONCILIATION_REQUIRED' || !projected) throw error;
      return resolveLegacyTripConflict(String(tripId), String(ownerId || projected), projected, generation, strategy);
    }
    if (!session || !session.user) throw cloudError('SIGNED_OUT');
    var requestUserId = String(session.user.id);
    assertActiveUser(requestUserId, generation);

    var resolvedOwnerId = String(ownerId || requestUserId);
    if (intent) {
      if (requestUserId !== projected) throw authContextError();
      var resumed = storedTrip(tripId, resolvedOwnerId);
      if (!resumed || canonicalSavePayload(resumed) !== canonicalSavePayload(intent.record.selected))
        throw cloudError('TRIP_WRITE_UNCONFIRMED');
      return {resolved:true,strategy:'cloud',trip:resumed};
    }
    var local = storedTrip(tripId, resolvedOwnerId);
    if (!local || local.syncStatus !== 'conflict') throw cloudError('TRIP_CONFLICT_NOT_FOUND');
    var remote = await fetchCloudTripVersion(tripId, resolvedOwnerId, requestUserId);
    var revision = remote?.cloudRevision;
    if (!remote || String(remote.ownerId) !== resolvedOwnerId || String(remote.id) !== String(tripId) ||
        !Number.isSafeInteger(revision) || revision < 1 || revision < Number(local.syncConflict?.serverRevision || 0))
      throw cloudError('TRIP_CONFLICT_REMOTE_UNAVAILABLE');

    var candidate = await withProjectionLock(requestUserId, generation, async function () {
      if (strategy === 'local') {
        await verifyTripWriter(requestUserId, resolvedOwnerId, tripId, generation);
        if (financialFieldsChanged(remote, local))
          await assertFinancialMutation(requestUserId, resolvedOwnerId, tripId, generation, true);
      }
      assertWriteActor(requestUserId, generation);
      if (JSON.stringify(storedTrip(tripId, resolvedOwnerId)) !== JSON.stringify(local))
        throw cloudError('REBASE_REQUIRED');
      if (ownerProjectionGuard.held(requestUserId,tripId,generation))
        throw cloudError('UPGRADE_REQUIRED_PENDING_EDIT_RETAINED');
      if (strategy === 'cloud') {
        // A cloud read is not a save ACK. Keep the active pending copy until its backup is confirmed.
        writeLocalTrip(remote, requestUserId, resolvedOwnerId, true);
        invalidatePendingTripSync(local, resolvedOwnerId);
        return remote;
      }
      // Only this explicit resolution uses a base read from the authorized remote row.
      var next = Object.assign({}, local, {cloudRevision:revision, cloudUpdatedAt:remote.cloudUpdatedAt});
      delete next.syncConflict;
      var snapshot = prepareTripSave(next, false, requestUserId, generation, resolvedOwnerId);
      invalidatePendingTripSync(local, resolvedOwnerId);
      return stampSyncGeneration(snapshot, resolvedOwnerId);
    });
    return completeTripConflictResolution(tripId, resolvedOwnerId, requestUserId, generation, strategy, candidate);
  }

  async function completeTripConflictResolution(tripId, resolvedOwnerId, requestUserId, generation, strategy, candidate) {
    var expectedRevision = candidate.cloudRevision;
    var expectedTimestamp = candidate.cloudUpdatedAt;
    if (strategy === 'local') {
      var ack = await enqueueTripSave(candidate, requestUserId);
      if (!ack?.saved) throw cloudError('TRIP_WRITE_UNCONFIRMED');
      expectedRevision = ack.revision;
      expectedTimestamp = ack.timestamp;
    }
    return withProjectionLock(requestUserId, generation, function () {
      var resolved = storedTrip(tripId, resolvedOwnerId);
      if (!resolved || resolved.syncStatus !== 'synced' ||
          !Number.isSafeInteger(expectedRevision) || expectedRevision < 1 ||
          resolved.cloudRevision !== expectedRevision || resolved.cloudUpdatedAt !== expectedTimestamp ||
          (strategy === 'cloud' && canonicalSavePayload(tripForCloud(resolved)) !== canonicalSavePayload(tripForCloud(candidate))))
        throw cloudError('TRIP_WRITE_UNCONFIRMED');
      window.dispatchEvent(new CustomEvent('travelmate:trip-conflict-resolved', {
        detail: { id: resolved.id, ownerId: resolved.ownerId, strategy: strategy, revision: expectedRevision }
      }));
      return { resolved: true, strategy: strategy, trip: resolved };
    });
  }

  async function performLocalTripSync(session, syncUserId, automatic) {
    var generation = authGeneration;
    assertActiveUser(syncUserId, generation);
    await assertMfaReadyForPersonalData();
    assertActiveUser(syncUserId, generation);
    var localTrips = getLocalTripsStrict().filter(function (trip) { return !isTripDeleted(trip); });
    var readLease = currentSessionLease();
    var cloudState = await Promise.all([listCloudTrips(), listCloudTripTombstones()]);
    var cloudTrips = cloudState[0];
    var tombstones = cloudState[1];
    assertActiveUser(syncUserId, generation);
    if ((tombstones.length || readLease) &&
        (!readLease || readLease.lineage !== currentSessionLease()?.lineage)) throw authContextError();
    var tombstoneIds = new Set(tombstones.map(function (trip) { return tripIdentity(trip, syncUserId); }));
    // Validate every tombstone before changing any local copy.
    if (tombstones.length) await withProjectionLock(syncUserId, generation, function () {
      if (!readLease || currentSessionLease()?.lineage !== readLease.lineage) throw authContextError();
      // Validate the whole batch against both current copies before removing a single row.
      tombstones.forEach(function (trip) {
        var local = storedTrip(trip.id, trip.ownerId);
        var backups = readTripListStrict(USER_STORAGE_PREFIX + syncUserId).filter(row =>
          row.ownerId === trip.ownerId && String(row.id) === trip.id);
        if (backups.length > 1 || [local, backups[0]].some(row => row &&
            !validDeletion(trip.cloudRevision, trip.deletedAt, Number(row.cloudRevision || 0))))
          throw cloudError('TRIP_PROJECTION_INVALID');
        // After a lost delete ACK, a newer tombstone settles an identical delete-only intent.
        // A pending edit, conflict or divergent backup still requires reconciliation.
        if (trip.ownerId === syncUserId && local?.deletePending === true &&
            typeof local.deleteMutationId === 'string' && local.deleteMutationId &&
            !local.syncMutationId && !local.syncConflict && !local.syncExpenseRecovery &&
            ['pending','failed','unknown'].includes(local.syncStatus) &&
            JSON.stringify(local) === JSON.stringify(backups[0])) return;
        retainPendingCopies(syncUserId,local || trip);
      });
      tombstones.forEach(function (trip) {
        deletedTripIds.add(deletionIdentity(trip, syncUserId));
        removeLocalTrip(trip.id, trip.ownerId);
      });
    });
    localTrips = localTrips.filter(function (trip) { return !tombstoneIds.has(tripIdentity(trip, syncUserId)); });
    cloudTrips = cloudTrips.filter(function (trip) { return !isTripDeleted(trip); });
    localTrips = mergeTripLists([localTrips], syncUserId);
    cloudTrips = mergeTripLists([cloudTrips], syncUserId);
    var accessibleCloudIds = new Set(cloudTrips.map(function (trip) { return tripIdentity(trip, syncUserId); }));
    var cloudById = new Map(cloudTrips.map(function (trip) { return [tripIdentity(trip, syncUserId), trip]; }));
    var readOnlySharedIds = new Set();
    var merged = await Promise.all(localTrips.map(async function (local) {
      assertActiveUser(syncUserId, generation);
      if (isTripDeleted(local)) return null;
      if (local.deletePending) {
        await deleteTrip(local, syncUserId);
        assertActiveUser(syncUserId, generation);
        return null;
      }
      var identity = tripIdentity(local, syncUserId);
      var cloud = cloudById.get(identity);
      cloudById.delete(identity);
      if (creationNeedsReview(local, syncUserId)) return local;
      if (!cloud) {
        if (local.ownerId && String(local.ownerId) !== syncUserId) {
          retainPendingCopies(syncUserId,local);
          removeLocalTrip(local.id, local.ownerId);
          return null;
        }
        if (automatic && !canRefreshTrip(local)) return localTripFor(local) || local;
        try { await saveTrip(local, syncUserId, true, automatic); }
        catch (error) { if (acceptRemoteDeletion(local, error, syncUserId)) return null; throw error; }
        assertActiveUser(syncUserId, generation);
        if (isTripDeleted(local)) return null;
        return localTripFor(local) || local;
      }
      if (local.ownerId === syncUserId && ownerProjectionGuard.held(syncUserId,local.id,generation)) {
        if (pendingRecovery(local)) return local;
        return cloud;
      }
      if (shouldUseCloudTrip(local, cloud)) return retainSmartUndo(local,cloud,syncUserId);
      var localConflict = String(local.syncStatus || '') === 'conflict';
      var legacyLocalAhead = !tripRevision(local) && !tripRevision(cloud)
        && tripTimestamp(local) > tripTimestamp(cloud);
      var localNeedsSave = (hasUnsyncedChanges(local) && !localConflict) || legacyLocalAhead;
      if (local.ownerId && String(local.ownerId) !== syncUserId && (localConflict || localNeedsSave)) {
        var editable = await canEditSharedTrip(local.ownerId, local.id);
        assertActiveUser(syncUserId, generation);
        if (!editable) {
          retainPendingCopies(syncUserId,local);
          readOnlySharedIds.add(identity);
          removeLocalTrip(local.id, local.ownerId);
          upsertLocalTrip(cloud);
          return cloud;
        }
      }
      if (localConflict) return local;
      if (localNeedsSave) {
        if (automatic && !canRefreshTrip(local)) return localTripFor(local) || local;
        try { await saveTrip(local, syncUserId, true, automatic); }
        catch (error) {
          if (acceptRemoteDeletion(local, error, syncUserId)) return null;
          if (error && error.code === 'TRIP_CONFLICT') return localTripFor(local) || local;
          throw error;
        }
        assertActiveUser(syncUserId, generation);
        if (isTripDeleted(local)) return null;
        return localTripFor(local) || local;
      }
      return local;
    }));
    merged = merged.filter(Boolean);
    cloudById.forEach(function (trip) { if (!isTripDeleted(trip)) merged.push(trip); });
    assertActiveUser(syncUserId, generation);
    var latestLocalTrips = getLocalTripsStrict().filter(function (trip) {
      if (isTripDeleted(trip)) return false;
      if (!trip.ownerId || String(trip.ownerId) === syncUserId) return true;
      var identity = tripIdentity(trip, syncUserId);
      return accessibleCloudIds.has(identity) && !readOnlySharedIds.has(identity);
    });
    merged = mergeTripLists([merged, latestLocalTrips], syncUserId)
      .filter(function (trip) { return !isTripDeleted(trip); });
    merged.sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
    assertActiveUser(syncUserId, generation);
    var backup = readTripListStrict(USER_STORAGE_PREFIX + syncUserId).filter(function (trip) {
      if (isTripDeleted(trip) || trip.deletePending) return false;
      var identity = tripIdentity(trip, syncUserId);
      if (tombstoneIds.has(identity)) return false;
      return !trip.ownerId || String(trip.ownerId) === syncUserId ||
        accessibleCloudIds.has(identity) && !readOnlySharedIds.has(identity);
    });
    var nextBackup = mergeActiveTripsWithBackup(merged, backup, syncUserId);
    assertActiveUser(syncUserId, generation);
    commitLocalCopies(merged, nextBackup, syncUserId);
    // Report the unresolved result without manufacturing a mutation on disk.
    return merged.map(row => creationNeedsReview(row, syncUserId) ? {...row,syncStatus:'unknown'} : row);
  }

  function syncLocalTrips(automatic = true) {
    var requestedUserId = activeUserId();
    var requestedGeneration = authGeneration;
    var syncKey = requestedUserId || '__session__';
    if (fullSyncPromises.has(syncKey)) return fullSyncPromises.get(syncKey);
    var syncPromise = getSession().then(function (session) {
      if (requestedUserId && requestedGeneration !== authGeneration) throw authContextError();
      if (!session || !session.user) return getLocalTrips();
      var syncUserId = String(session.user.id);
      if (requestedUserId && requestedUserId !== syncUserId) throw authContextError();
      var existing = fullSyncPromises.get(syncUserId);
      if (existing && existing !== syncPromise) return existing;
      fullSyncPromises.set(syncUserId, syncPromise);
      return performLocalTripSync(session, syncUserId, automatic);
    });
    fullSyncPromises.set(syncKey, syncPromise);
    syncPromise.then(function () {
      if (fullSyncPromises.get(syncKey) === syncPromise) fullSyncPromises.delete(syncKey);
      fullSyncPromises.forEach(function (value, key) { if (value === syncPromise) fullSyncPromises.delete(key); });
    }, function () {
      if (fullSyncPromises.get(syncKey) === syncPromise) fullSyncPromises.delete(syncKey);
      fullSyncPromises.forEach(function (value, key) { if (value === syncPromise) fullSyncPromises.delete(key); });
    });
    return syncPromise;
  }

  function retryPendingTrips() {
    if (!getLocalTrips().some(isPendingSync)) return Promise.resolve([]);
    return syncWithRecoveryNotice(syncLocalTrips());
  }

  var recoveryNotices = new WeakMap();
  function isPendingSync(trip) {
    return trip && (trip.syncStatus === 'pending' || trip.syncStatus === 'failed' || trip.syncStatus === 'unknown');
  }

  function syncWithRecoveryNotice(pending) {
    var actor = activeUserId();
    var generation = authGeneration;
    if (recoveryNotices.has(pending)) return recoveryNotices.get(pending);
    function current() {
      return !!actor && actor === activeUserId() && generation === authGeneration && navigator.onLine !== false;
    }
    var notice = pending.then(function (trips) {
      if (current() && !getLocalTrips().some(row => hasUnsyncedChanges(row) || creationNeedsReview(row, actor)))
        window.dispatchEvent(new CustomEvent('travelmate:sync-restored', { detail: { trips: visibleTrips(trips) } }));
      return trips;
    }, function (error) {
      if (current()) window.dispatchEvent(new CustomEvent('travelmate:sync-error', { detail: error }));
      throw error;
    });
    recoveryNotices.set(pending, notice);
    return notice;
  }

  function captchaToken() {
    return window.TravelMateSecurity && typeof window.TravelMateSecurity.getCaptchaToken === 'function'
      ? window.TravelMateSecurity.getCaptchaToken() : undefined;
  }

  function resetCaptcha() {
    if (window.TravelMateSecurity && typeof window.TravelMateSecurity.resetCaptcha === 'function') {
      window.TravelMateSecurity.resetCaptcha();
    }
  }

  function requiredCaptchaToken() {
    var config = window.TRAVELMATE_SUPABASE || {};
    var token = captchaToken();
    if (config.turnstileSiteKey && !token) {
      var error = new Error('CAPTCHA_REQUIRED');
      error.code = 'CAPTCHA_REQUIRED';
      throw error;
    }
    return token;
  }

  var captchaActionPending = false;
  async function withCaptcha(action) {
    if (captchaActionPending) {
      var error = new Error('CAPTCHA_REQUIRED');
      error.code = 'CAPTCHA_REQUIRED';
      throw error;
    }
    var token = requiredCaptchaToken();
    captchaActionPending = true;
    try { return await action(token); }
    finally { captchaActionPending = false; resetCaptcha(); }
  }

  async function signIn(email, password, context) {
    if (authV2Enabled) return withCaptcha(async function (token) {
      var broker = await getBroker(), credentials = { email: email, password: password };
      if (token) credentials.options = { captchaToken: token };
      return broker.signIn(credentials, context);
    });
    var generation = authGeneration;
    var client = await getClient();
    var result = await withCaptcha(function (token) {
      var credentials = { email: email, password: password };
      if (token) credentials.options = { captchaToken: token };
      return client.auth.signInWithPassword(credentials);
    });
    if (result.data && result.data.session && result.data.session.user) {
      if (generation !== authGeneration && sdkIdentityKnown &&
          sdkUserId !== String(result.data.session.user.id)) throw authContextError();
      checkFinancialTransition('SIGNED_IN',result.data.session);
      var storageError = await projectSdkStorageForAuth(result.data.session.user.id);
      if (storageError) throw storageError;
    }
    return result;
  }

  async function signUp(email, password, redirectTo, context) {
    if (authV2Enabled) return withCaptcha(async function (token) {
      var broker = await getBroker(), options = { emailRedirectTo: redirectTo };
      if (token) options.captchaToken = token;
      return broker.signUp({ email: email, password: password, options: options }, context);
    });
    var generation = authGeneration;
    var client = await getClient();
    var result = await withCaptcha(function (token) {
      var options = { emailRedirectTo: redirectTo };
      if (token) options.captchaToken = token;
      return client.auth.signUp({ email: email, password: password, options: options });
    });
    if (result.data && result.data.session && result.data.session.user) {
      if (generation !== authGeneration && sdkIdentityKnown &&
          sdkUserId !== String(result.data.session.user.id)) throw authContextError();
      checkFinancialTransition('SIGNED_IN',result.data.session);
      var storageError = await projectSdkStorageForAuth(result.data.session.user.id);
      if (storageError) throw storageError;
    }
    return result;
  }

  async function resendSignup(email, redirectTo) {
    if (authV2Enabled) return withCaptcha(async function (token) {
      return (await getBroker()).credentialOperation(function (client) {
        return client.auth.resend({ type: 'signup', email: email, options: { emailRedirectTo: redirectTo, captchaToken: token } });
      });
    });
    var client = await getClient();
    return withCaptcha(function (token) {
      var options = { emailRedirectTo: redirectTo };
      if (token) options.captchaToken = token;
      return client.auth.resend({ type: 'signup', email: email, options: options });
    });
  }

  async function resetPassword(email, redirectTo) {
    if (authV2Enabled) return withCaptcha(async function (token) {
      var prepared = await (await getBroker()).prepareFlow('recovery', function (client, flowId) {
        var url = new URL(redirectTo); url.searchParams.set('authV2Flow', flowId);
        return client.auth.resetPasswordForEmail(email, { redirectTo: url.href, captchaToken: token });
      });
      return prepared.result;
    });
    var client = await getClient();
    return withCaptcha(function (token) {
      var options = { redirectTo: redirectTo };
      if (token) options.captchaToken = token;
      return client.auth.resetPasswordForEmail(email, options);
    });
  }

  async function updatePassword(password) {
    if (authV2Enabled) return (await getBroker()).sessionOperation('password', function (client) { return client.auth.updateUser({ password: password }); });
    var client = await getClient();
    return client.auth.updateUser({ password: password });
  }

  var AVATAR_BUCKET = 'profile-avatars';
  var AVATAR_SOURCE_MAX_BYTES = 20 * 1024 * 1024;
  var AVATAR_STORED_MAX_BYTES = 2 * 1024 * 1024;
  var AVATAR_TYPES = Object.freeze({ 'image/jpeg': ['jpg','jpeg'], 'image/png': ['png'], 'image/webp': ['webp'] });
  var avatarOperationChains = new Map();

  function validateAvatarFile(file) {
    if (!file) return { ok: false, error: 'יש לבחור תמונה.' };
    var mime = String(file.type || '').toLowerCase();
    var name = String(file.name || '');
    var ext = (name.split('.').pop() || '').toLowerCase();
    if (!AVATAR_TYPES[mime] || AVATAR_TYPES[mime].indexOf(ext) < 0) return { ok: false, error: 'אפשר להעלות JPG, PNG או WebP בלבד.' };
    if (!Number(file.size) || Number(file.size) > AVATAR_SOURCE_MAX_BYTES) return { ok: false, error: 'גודל תמונת המקור חייב להיות עד 20MB.' };
    return { ok: true, mime: mime, ext: mime === 'image/jpeg' ? 'jpg' : ext };
  }
  async function validateAvatarSignature(file, mime) {
    if (!file || typeof file.arrayBuffer !== 'function') return false;
    var bytes = new Uint8Array(await file.arrayBuffer());
    if (mime === 'image/jpeg' && !(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return false;
    if (mime === 'image/png' && !(bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every(function(value,index){ return bytes[index] === value; }))) return false;
    if (mime === 'image/webp' && !(bytes.length >= 12 && String.fromCharCode.apply(null,bytes.slice(0,4)) === 'RIFF' && String.fromCharCode.apply(null,bytes.slice(8,12)) === 'WEBP')) return false;
    if (typeof window.__travelMateAvatarDecode === 'function') { try { return Boolean(await window.__travelMateAvatarDecode(file)); } catch(error) { return false; } }
    if (typeof window.createImageBitmap === 'function') {
      try { var bitmap = await window.createImageBitmap(file); var valid = Boolean(bitmap && bitmap.width > 0 && bitmap.height > 0); if (bitmap && typeof bitmap.close === 'function') bitmap.close(); if (valid) return true; } catch(error) {}
    }
    if (typeof window.Image === 'function' && window.URL && typeof window.URL.createObjectURL === 'function') {
      try { return await new Promise(function(resolve){ var url=window.URL.createObjectURL(file),image=new window.Image(); image.onload=function(){window.URL.revokeObjectURL(url);resolve(Boolean(image.naturalWidth&&image.naturalHeight))}; image.onerror=function(){window.URL.revokeObjectURL(url);resolve(false)}; image.src=url; }); } catch(error) { return false; }
    }
    return false;
  }
  function ownedAvatarPath(value, userId) {
    var candidate = String(value || ''), owner = String(userId || '');
    if (!candidate || !owner || candidate.indexOf('..') !== -1) return '';
    var parts = candidate.split('/');
    return parts.length === 2 && parts[0] === owner && /^[A-Za-z0-9._-]+$/.test(parts[1]) ? candidate : '';
  }
  function avatarObjectName(ext) { var token = window.crypto && typeof window.crypto.randomUUID === 'function' ? window.crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2); return token + '.' + ext; }
  function avatarSnapshot(user) { var metadata=user&&user.user_metadata||{}; return {avatarUrl:metadata.avatar_url||null,avatarPath:metadata.avatar_path||null,avatarRemoved:metadata.avatar_removed===true}; }
  function avatarMutationMatches(user, expectedUrl, expectedPath, expectedRemoved) { var metadata=user&&user.user_metadata||{}; return String(metadata.avatar_url||'')===String(expectedUrl||'')&&String(metadata.avatar_path||'')===String(expectedPath||'')&&Boolean(metadata.avatar_removed===true)===Boolean(expectedRemoved); }
  function queueAvatarOperation(owner, task) {
    function locked(){ if(typeof navigator!=='undefined'&&navigator.locks&&typeof navigator.locks.request==='function')return navigator.locks.request('travelmate-avatar:'+owner,{mode:'exclusive'},task); return task(); }
    var prior=avatarOperationChains.get(owner)||Promise.resolve();
    var current=prior.catch(function(){}).then(locked);
    avatarOperationChains.set(owner,current);
    current.finally(function(){if(avatarOperationChains.get(owner)===current)avatarOperationChains.delete(owner)}).catch(function(){});
    return current;
  }
  async function requireAvatarSession(client, owner, fresh) { var result=await client.auth.getSession(); if(result.error)throw result.error; var session=result.data&&result.data.session; var user=session&&session.user; if(!user)throw new Error('AUTH_REQUIRED'); if(fresh&&client.auth.getUser){var current=await client.auth.getUser();if(current.error)throw current.error;if(current.data&&current.data.user){if(String(current.data.user.id)!==String(user.id))throw authContextError();user=current.data.user;}session=Object.assign({},session,{user:user});} if(owner&&String(user.id)!==String(owner))throw authContextError(); return session; }
  async function createAvatarScopedClient(session) {
    if (!session || !session.user) throw new Error('AUTH_REQUIRED');
    if (authV2Enabled) return (await getBroker()).getOwnerClient(session.user.id, session);
    if (typeof window.__travelMateAvatarClientFactory === 'function') return window.__travelMateAvatarClientFactory(session);
    var config=window.TRAVELMATE_SUPABASE;
    if(!config||!config.url||!config.publishableKey||!session.access_token||!session.refresh_token)throw new Error('AVATAR_SESSION_UNAVAILABLE');
    var library=await loadLibrary();
    var scoped=library.createClient(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    var setResult=await scoped.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
    if(setResult.error)throw setResult.error;
    var scopedUser=setResult.data&&setResult.data.session&&setResult.data.session.user;
    if(!scopedUser||String(scopedUser.id)!==String(session.user.id))throw authContextError();
    return scoped;
  }
  async function removeAvatarObject(client, objectPath) { var first=await client.storage.from(AVATAR_BUCKET).remove([objectPath]); if(!first.error)return null; var retry=await client.storage.from(AVATAR_BUCKET).remove([objectPath]); return retry.error||null; }
  async function scopedAvatarUser(client) {
    var result=client.auth.getUser?await client.auth.getUser():await client.auth.getSession();
    if(result.error)throw result.error;
    return result.data&&((result.data.user)||(result.data.session&&result.data.session.user));
  }
  function avatarPathReferenced(user, path) {
    if(!path)return false;var metadata=user&&user.user_metadata||{};
    if(String(metadata.avatar_path||'')===String(path))return true;
    var url=String(metadata.avatar_url||'').split('?')[0];
    return Boolean(url&&url.endsWith('/profile-avatars/'+path));
  }
  async function cleanupSupersededAvatarPaths(client, owner, paths, currentUser) {
    var user=currentUser||await scopedAvatarUser(client);if(!user||String(user.id)!==String(owner))return authContextError();
    var firstError=null,seen={};for(var index=0;index<paths.length;index+=1){var path=ownedAvatarPath(paths[index],owner);if(!path||seen[path]||avatarPathReferenced(user,path))continue;seen[path]=true;var error=await removeAvatarObject(client,path);if(error&&!firstError)firstError=error;}
    return firstError;
  }
  function avatarConflictError(){var error=new Error('AVATAR_CONFLICT');error.code='AVATAR_CONFLICT';return error;}
  async function compareAndSetAvatar(client, expected, next) {
    if(!client||typeof client.rpc!=='function')return {changed:false,error:new Error('AVATAR_CAS_UNAVAILABLE')};
    var result=await client.rpc('travelmate_compare_and_set_avatar',{
      p_expected_avatar_url:expected.avatarUrl,
      p_expected_avatar_path:expected.avatarPath,
      p_expected_avatar_removed:Boolean(expected.avatarRemoved),
      p_new_avatar_url:next.avatarUrl,
      p_new_avatar_path:next.avatarPath,
      p_new_avatar_removed:Boolean(next.avatarRemoved)
    });
    if(result.error)return {changed:false,error:result.error};
    return {changed:result.data===true,error:null};
  }
  async function compensateAvatarMutation(client, owner, expected, previous) {
    try {
      var changed=await compareAndSetAvatar(client,expected,previous);
      if(changed.error)return {restored:false,safeToDelete:false,error:changed.error};
      if(changed.changed)return {restored:true,safeToDelete:true,error:null};
      var current=await scopedAvatarUser(client);if(!current||String(current.id)!==String(owner))return {restored:false,safeToDelete:false,error:authContextError()};
      return {restored:false,safeToDelete:false,error:null};
    } catch(error){return {restored:false,safeToDelete:false,error:error};}
  }
  async function resolveAvatarCasError(client, owner, previous, next, error) {
    try {
      var current=await scopedAvatarUser(client);
      if(!current||String(current.id)!==String(owner))return {state:'unknown',user:current||null,error:error};
      if(avatarMutationMatches(current,next.avatarUrl,next.avatarPath,next.avatarRemoved))return {state:'committed',user:current,error:error};
      if(avatarMutationMatches(current,previous.avatarUrl,previous.avatarPath,previous.avatarRemoved))return {state:'not_committed',user:current,error:error};
      return {state:'superseded',user:current,error:error};
    } catch(readError){return {state:'unknown',user:null,error:error,readError:readError};}
  }
  // Sends only the local normalized photo to the authenticated image function.
  // Captured bearer session belongs to owner; never use a mutable shared client for this request.
  async function generateAvatarForOwner(owner, style, photo, signal) {
    if(!owner)throw new Error('AUTH_REQUIRED');
    if(signal&&signal.aborted)throw new DOMException('Cancelled','AbortError');
    if(navigator.onLine===false)throw new Error('AVATAR_GENERATION_OFFLINE');
    if(!['classic','tokyo-neon','japanese-calm','beach-journey','manga-action','cinematic'].includes(style))throw new Error('UNKNOWN_STYLE');
    if(!photo||!['image/jpeg','image/png','image/webp'].includes(photo.type)||!photo.size||photo.size>2*1024*1024)throw new Error('INVALID_IMAGE');
    var client=await getProfileClient(owner),session=await requireAvatarSession(client,String(owner),true),config=window.TRAVELMATE_SUPABASE;
    if(!config||!config.url||!config.publishableKey||!session.access_token)throw new Error('AVATAR_GENERATION_NOT_CONFIGURED');
    var bytes=new Uint8Array(await photo.arrayBuffer()),pieces=[];
    for(var offset=0;offset<bytes.length;offset+=8192)pieces.push(String.fromCharCode.apply(null,bytes.subarray(offset,offset+8192)));
    var imageData=btoa(pieces.join(''));pieces=[];bytes=null;
    session=await requireAvatarSession(client,String(owner),true);
    var controller=new AbortController(),abort=function(){controller.abort()},timer=setTimeout(abort,105000);
    if(signal){if(signal.aborted)controller.abort();else signal.addEventListener('abort',abort,{once:true})}
    try {
      var response=await fetch(config.url.replace(/\/$/,'')+'/functions/v1/avatar-generator',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({style:style,mimeType:photo.type,imageData:imageData}),signal:controller.signal,cache:'no-store'});
      imageData=null;
      if(!response.ok){
        var errorCode='';
        try{var errorPayload=await response.json();errorCode=String(errorPayload&&errorPayload.error||'')}catch(error){if(response.body)await response.body.cancel().catch(function(){})}
        var mappedError=errorCode==='GENERATION_DAILY_LIMIT'?'AVATAR_GENERATION_DAILY_LIMIT':errorCode==='GENERATION_BUSY'?'AVATAR_GENERATION_BUSY':errorCode==='PROVIDER_LIMIT'?'AVATAR_PROVIDER_LIMIT':errorCode==='GENERATION_NOT_CONFIGURED'?'AVATAR_GENERATION_NOT_CONFIGURED':'';
        var failure=new Error(mappedError||(response.status===429?'AVATAR_GENERATION_LIMIT':response.status===401?'AUTH_REQUIRED':response.status===503?'AVATAR_GENERATION_NOT_CONFIGURED':'AVATAR_GENERATION_FAILED'));failure.status=response.status;throw failure;
      }
      var reader=response.body.getReader(),chunks=[],size=0;
      try{while(true){var part=await reader.read();if(part.done)break;size+=part.value.length;if(size>4*1024*1024+65536)throw new Error('INVALID_GENERATED_IMAGE');chunks.push(part.value)}}
      catch(error){await reader.cancel().catch(function(){});throw error}finally{reader.releaseLock()}
      var bodyBytes=new Uint8Array(size),position=0;chunks.forEach(function(chunk){bodyBytes.set(chunk,position);position+=chunk.length});
      var result=JSON.parse(new TextDecoder().decode(bodyBytes));chunks=[];bodyBytes=null;
      await requireAvatarSession(client,String(owner),true);if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');
      if(!['image/jpeg','image/png','image/webp'].includes(result.mimeType)||typeof result.imageData!=='string'||result.imageData.length>4*1024*1024||result.imageData.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(result.imageData))throw new Error('INVALID_GENERATED_IMAGE');
      var raw=atob(result.imageData),imageBytes=Uint8Array.from(raw,function(c){return c.charCodeAt(0)});
      if(!imageBytes.length||imageBytes.length>3*1024*1024)throw new Error('INVALID_GENERATED_IMAGE');
      return new Blob([imageBytes],{type:result.mimeType});
    } finally {clearTimeout(timer);imageData=null;if(signal)signal.removeEventListener('abort',abort)}
  }

  async function uploadAvatar(file, avatarOptions) {
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return {data:null,error:new Error('AVATAR_OFFLINE')};
    var check=validateAvatarFile(file);if(!check.ok)return {data:null,error:new Error(check.error)};
    if(Number(file.size)>AVATAR_STORED_MAX_BYTES)return {data:null,error:new Error('AVATAR_NORMALIZED_TOO_LARGE')};
    if(!(await validateAvatarSignature(file,check.mime)))return {data:null,error:new Error('AVATAR_CONTENT_INVALID')};
    var mainClient=await getProfileClient(avatarOptions&&avatarOptions.ownerId),initial;try{initial=await requireAvatarSession(mainClient,avatarOptions&&avatarOptions.ownerId,true)}catch(error){return {data:null,error:error}}
    var owner=String(initial.user.id);
    return queueAvatarOperation(owner,async function(){
      var liveSession;try{liveSession=await requireAvatarSession(mainClient,owner,true)}catch(error){return {data:null,error:error}}
      var previous=avatarSnapshot(liveSession.user),scoped;try{scoped=await createAvatarScopedClient(liveSession)}catch(error){return {data:null,error:error}}
      var style=String(avatarOptions&&avatarOptions.style||'').replace(/[^a-z0-9-]/g,'').slice(0,24);
      var oldPath=ownedAvatarPath(previous.avatarPath,owner),objectPath=owner+'/'+(style?style+'-':'')+avatarObjectName(check.ext);
      var uploadOptions={cacheControl:'31536000',contentType:check.mime,upsert:false};
      if(style)uploadOptions.metadata={travelmateAvatarStyle:style};
      var uploaded=await scoped.storage.from(AVATAR_BUCKET).upload(objectPath,file,uploadOptions);
      if(uploaded.error)return {data:null,error:uploaded.error};
      var publicResult=scoped.storage.from(AVATAR_BUCKET).getPublicUrl(objectPath),publicUrl=publicResult&&publicResult.data&&publicResult.data.publicUrl;
      if(!publicUrl){var urlRollback=await removeAvatarObject(scoped,objectPath);return {data:null,error:new Error('AVATAR_URL_FAILED'),rollbackError:urlRollback}}
      try{await requireAvatarSession(mainClient,owner,true)}catch(error){var staleRollback=await removeAvatarObject(scoped,objectPath);return {data:null,error:error,rollbackError:staleRollback}}
      var next={avatarUrl:publicUrl,avatarPath:objectPath,avatarRemoved:false};
      var cas=await compareAndSetAvatar(scoped,previous,next);
      if(cas.error){
        var resolution=await resolveAvatarCasError(scoped,owner,previous,next,cas.error);
        if(resolution.state==='committed'){cas={changed:true,error:null};}
        else if(resolution.state==='not_committed'){var casRollback=await removeAvatarObject(scoped,objectPath);return {data:{user:resolution.user},error:cas.error,rollbackError:casRollback};}
        else if(resolution.state==='superseded'){var predecessorCleanup=await cleanupSupersededAvatarPaths(scoped,owner,[oldPath],resolution.user);return {data:{user:resolution.user},error:avatarConflictError(),rollbackError:predecessorCleanup,superseded:true};}
        else return {data:null,error:cas.error,rollbackError:resolution.readError||null,uncertain:true};
      }
      if(!cas.changed){var conflictRollback=await removeAvatarObject(scoped,objectPath),conflictUser=await scopedAvatarUser(scoped);return {data:{user:conflictUser},error:avatarConflictError(),rollbackError:conflictRollback,superseded:true}}
      try{await requireAvatarSession(mainClient,owner,true)}catch(error){
        var compensation=await compensateAvatarMutation(scoped,owner,next,previous);
        var staleCleanup=compensation.safeToDelete?await removeAvatarObject(scoped,objectPath):null;
        return {data:null,error:error,rollbackError:compensation.error||staleCleanup,stale:true};
      }
      var authoritative=await scopedAvatarUser(scoped);
      if(!authoritative||String(authoritative.id)!==owner)return {data:null,error:authContextError()};
      if(!avatarMutationMatches(authoritative,publicUrl,objectPath,false)){
        var supersededCleanup=await cleanupSupersededAvatarPaths(scoped,owner,[oldPath],authoritative);
        return {data:{user:authoritative},error:avatarConflictError(),rollbackError:supersededCleanup,superseded:true};
      }
      var cleanupError=oldPath&&oldPath!==objectPath?await removeAvatarObject(scoped,oldPath):null;
      return {data:{user:authoritative},error:null,cleanupError:cleanupError};
    });
  }

  async function removeAvatar() {
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return {data:null,error:new Error('AVATAR_OFFLINE')};
    var mainClient=await getProfileClient(),initial;try{initial=await requireAvatarSession(mainClient)}catch(error){return {data:null,error:error}}
    var owner=String(initial.user.id);
    return queueAvatarOperation(owner,async function(){
      var liveSession;try{liveSession=await requireAvatarSession(mainClient,owner,true)}catch(error){return {data:null,error:error}}
      var previous=avatarSnapshot(liveSession.user),scoped;try{scoped=await createAvatarScopedClient(liveSession)}catch(error){return {data:null,error:error}}
      var oldPath=ownedAvatarPath(previous.avatarPath,owner),next={avatarUrl:null,avatarPath:null,avatarRemoved:true};
      var cas=await compareAndSetAvatar(scoped,previous,next);
      if(cas.error)return {data:null,error:cas.error};
      if(!cas.changed){var conflictUser=await scopedAvatarUser(scoped);return {data:{user:conflictUser},error:avatarConflictError(),superseded:true};}
      try{await requireAvatarSession(mainClient,owner,true)}catch(error){
        var compensation=await compensateAvatarMutation(scoped,owner,next,previous);
        return {data:null,error:error,rollbackError:compensation.error,stale:true};
      }
      var authoritative=await scopedAvatarUser(scoped);
      if(!authoritative||String(authoritative.id)!==owner)return {data:null,error:authContextError()};
      if(!avatarMutationMatches(authoritative,null,null,true)){var supersededCleanup=await cleanupSupersededAvatarPaths(scoped,owner,[oldPath],authoritative);return {data:{user:authoritative},error:avatarConflictError(),rollbackError:supersededCleanup,superseded:true};}
      var cleanupError=oldPath?await removeAvatarObject(scoped,oldPath):null;
      return {data:{user:authoritative},error:null,cleanupError:cleanupError};
    });
  }

  async function updateProfile(displayName, preferences) {
    var client = await getProfileClient();
    var normalizedName = String(displayName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    var hasPreferencesArgument = preferences && typeof preferences === 'object';
    var input = hasPreferencesArgument ? preferences : {};
    var allowed = {
      pace: ['relaxed', 'balanced', 'active', 'intensive'],
      activityDensity: ['light', 'balanced', 'dense'],
      transport: ['walking', 'transit', 'mixed', 'car'],
      tripStyle: ['city', 'culture', 'nature', 'food', 'relaxation', 'mixed'],
      interests: window.TravelMateUserProfile&&window.TravelMateUserProfile.preferenceOptions?window.TravelMateUserProfile.preferenceOptions.interests:['culture', 'food', 'nature', 'history', 'shopping', 'nightlife', 'photography', 'relaxation']
    };
    function one(key) {
      return allowed[key].indexOf(String(input[key] || '')) >= 0 ? String(input[key]) : '';
    }
    var interests = Array.isArray(input.interests) ? input.interests.filter(function (item, index, list) {
      return allowed.interests.indexOf(String(item)) >= 0 && list.indexOf(item) === index;
    }).slice(0, allowed.interests.length) : [];
    var normalizedPreferences = {
      pace: one('pace'),
      activityDensity: one('activityDensity'),
      transport: one('transport'),
      tripStyle: one('tripStyle'),
      interests: interests,
      learningEnabled: input.learningEnabled === true
    };
    var hasPreference = normalizedPreferences.pace || normalizedPreferences.activityDensity ||
      normalizedPreferences.transport || normalizedPreferences.tripStyle || interests.length || typeof input.learningEnabled === 'boolean';
    if(hasPreferencesArgument&&Object.prototype.hasOwnProperty.call(input,'profile2')&&window.TravelMateUserProfile&&window.TravelMateUserProfile.normalizeTraveler)normalizedPreferences.profile2=window.TravelMateUserProfile.normalizeTraveler(input.profile2);
    hasPreference = hasPreference || normalizedPreferences.profile2;
    var metadataPatch = { display_name: normalizedName };
    if (hasPreferencesArgument) metadataPatch.travelmate_preferences = hasPreference ? normalizedPreferences : null;
    return client.auth.updateUser({ data: metadataPatch });
  }

  async function updateProfileForOwner(owner, displayName, preferences, onboarding) {
    if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new Error('PROFILE_OFFLINE');
    var mainClient=await getProfileClient(owner),session=await requireAvatarSession(mainClient,String(owner||''),true);
    var scoped=await createAvatarScopedClient(session);
    if(!scoped.auth||typeof scoped.auth.updateUser!=='function')throw new Error('PROFILE_SESSION_UNAVAILABLE');
    var normalizedName=String(displayName||'').trim().replace(/\s+/g,' ').slice(0,80);
    if(!window.TravelMateUserProfile||typeof window.TravelMateUserProfile.normalizePreferences!=='function')throw new Error('PROFILE_CONTRACT_UNAVAILABLE');
    var patch={display_name:normalizedName};
    if(onboarding&&Object.prototype.hasOwnProperty.call(onboarding,'avatarStyle')){if(['classic','tokyo-neon','japanese-calm','beach-journey','manga-action','cinematic'].indexOf(onboarding.avatarStyle)>=0)patch.travelmate_avatar_style=onboarding.avatarStyle;else if(onboarding.avatarStyle===null||onboarding.avatarStyle==='')patch.travelmate_avatar_style=null;}
    if(preferences&&typeof preferences==='object')patch.travelmate_preferences=window.TravelMateUserProfile.normalizePreferences(preferences);
    var result=await scoped.auth.updateUser({data:patch});
    if(result.error)return result;
    var user=result.data&&result.data.user;
    if(!user||String(user.id)!==String(owner))throw authContextError();
    await requireAvatarSession(mainClient,String(owner),true);
    return result;
  }

  async function scopedClientForOwner(owner) {
    var expectedOwner=String(owner||'');
    var mainClient=await getProfileClient(expectedOwner),session=await requireAvatarSession(mainClient,expectedOwner,true);
    var scoped=await createAvatarScopedClient(session);
    await requireAvatarSession(mainClient,expectedOwner,true);
    return {client:scoped,session:session,ownerId:expectedOwner};
  }

  async function updatePreferencesForOwner(owner, preferences) {
    if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new Error('PROFILE_OFFLINE');
    var expectedOwner=String(owner||'');
    var mainClient=await getProfileClient(expectedOwner),session=await requireAvatarSession(mainClient,expectedOwner,true);
    var scoped=await createAvatarScopedClient(session);
    if(!scoped.auth||typeof scoped.auth.updateUser!=='function')throw new Error('PROFILE_SESSION_UNAVAILABLE');
    if(!window.TravelMateUserProfile||typeof window.TravelMateUserProfile.normalizePreferences!=='function')throw new Error('PROFILE_CONTRACT_UNAVAILABLE');
    var normalized=window.TravelMateUserProfile.normalizePreferences(preferences&&typeof preferences==='object'?preferences:{});
    var result=await scoped.auth.updateUser({data:{travelmate_preferences:normalized}});
    if(result.error)return result;
    var user=result.data&&result.data.user;
    if(!user||String(user.id)!==expectedOwner)throw authContextError();
    await requireAvatarSession(mainClient,expectedOwner,true);
    return result;
  }

  function authRedirectUrl(hash) {
    var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    var base = local ? new URL(location.pathname.replace(/^\//, ''), 'https://lioracl.github.io/travelmate/') : new URL(location.pathname, location.origin);
    base.search = location.search;
    base.hash = hash || '';
    return base.href;
  }

  async function signOut(scope) {
    if (authV2Enabled) return (await getBroker()).signOut(scope === 'global' ? 'global' : 'local');
    var generation = authGeneration;
    var client = await getClient();
    saveTimers.forEach(function (timer) { clearTimeout(timer); });
    saveTimers.clear();
    var result = await client.auth.signOut({ scope: scope === 'global' ? 'global' : 'local' });
    if (!result.error) {
      if (generation !== authGeneration && sdkIdentityKnown && sdkUserId) throw authContextError();
      var storageError = await projectSdkStorageForAuth(null);
      if (storageError) throw storageError;
    }
    return result;
  }

  async function listMfaFactors() {
    if (authV2Enabled) return (await getBroker()).sessionOperation('mfa-list', function (client) { return client.auth.mfa.listFactors(); });
    var client = await getClient();
    return client.auth.mfa.listFactors();
  }

  async function enrollTotp() {
    if (authV2Enabled) return (await getBroker()).sessionOperation('mfa-enroll', function (client) { return client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'TravelMate' }); });
    var client = await getClient();
    return client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'TravelMate' });
  }

  async function challengeAndVerifyTotp(factorId, code) {
    if (authV2Enabled) return (await getBroker()).sessionOperation('mfa-verify', function (client) { return client.auth.mfa.challengeAndVerify({ factorId: factorId, code: String(code || '').replace(/\D/g, '') }); });
    var client = await getClient();
    return client.auth.mfa.challengeAndVerify({ factorId: factorId, code: String(code || '').replace(/\D/g, '') });
  }

  async function unenrollMfa(factorId) {
    if (authV2Enabled) return (await getBroker()).sessionOperation('mfa-unenroll', function (client) { return client.auth.mfa.unenroll({ factorId: factorId }); });
    var client = await getClient();
    return client.auth.mfa.unenroll({ factorId: factorId });
  }

  async function getAssuranceLevel() {
    if (authV2Enabled) return (await getBroker()).getAssuranceLevel();
    var client = await getClient();
    return client.auth.mfa.getAuthenticatorAssuranceLevel();
  }

  async function clearDeviceData() {
    var actor = activeUserId(), generation = authGeneration;
    var retainedKeys = 0, retainedDatabases = 0, removedCaches = 0;
    function current() { return actor === activeUserId() && generation === authGeneration; }
    function result(status) { return { status, retainedKeys, retainedDatabases, removedCaches }; }
    function hasRecords(name) {
      return new Promise(function (resolve, reject) {
        var request = indexedDB.open(name), blocked = false;
        request.onerror = reject;
        request.onblocked = function () { blocked = true; reject(); };
        // A database removed concurrently must not be recreated by inspection.
        request.onupgradeneeded = function () { request.transaction.abort(); reject(); };
        request.onsuccess = function () {
          var db = request.result, stores = Array.from(db.objectStoreNames), found = false;
          if (blocked) { db.close(); return; }
          if (!stores.length) { db.close(); resolve(false); return; }
          try {
            var read = db.transaction(stores, 'readonly');
            read.onabort = read.onerror = function () { db.close(); reject(); };
            read.oncomplete = function () { db.close(); resolve(found); };
            stores.forEach(function (store) {
              var count = read.objectStore(store).count();
              count.onsuccess = function () { if (count.result > 0) found = true; };
            });
          } catch (error) { db.close(); reject(error); }
        };
      });
    }
    try {
      // Account backups, receipt journals and private stores can hold the only
      // durable copy. This action can remove shared build caches, never those bytes.
      for (var index = 0; index < localStorage.length; index += 1) {
        var key = localStorage.key(index);
        if (key?.startsWith('travelmate-') && key !== 'travelmate-active-user') retainedKeys++;
      }
      if (sessionStorage.getItem('travelmate-pending-invite') !== null) retainedKeys++;
      var databases = await indexedDB.databases();
      if (!current()) return result('blocked');
      for (var database of databases) {
        if (!database.name?.startsWith('travelmate-')) continue;
        if (await hasRecords(database.name)) retainedDatabases++;
        if (!current()) return result('blocked');
      }
      var cacheNames = await caches.keys();
      if (!current()) return result('blocked');
    } catch (error) { return result('blocked'); }
    for (var name of cacheNames) {
      if (!/^travelmate-smart-v\d+(?:-(?:20\d{6}-\d+|[a-f0-9]{40}|snapshot-[a-f0-9]{64}))?$/.test(name)) continue;
      if (!current()) return result('incomplete');
      try {
        if (await caches.delete(name)) removedCaches++;
        else if ((await caches.keys()).includes(name)) return result('incomplete');
      } catch (error) { return result('incomplete'); }
    }
    if (!current()) return result('incomplete');
    return result(retainedKeys || retainedDatabases ? 'retained' : 'complete');
  }

  async function onAuthChange(callback, onTripAuthObserved) {
    if (authV2Enabled) {
      await getBroker();
      authV2Callbacks.add(callback); var initialGeneration = authGeneration;
      var session = await getSession();
      if (initialGeneration === authGeneration && authV2Callbacks.has(callback)) callback('INITIAL_SESSION', session);
      return { data: { subscription: { unsubscribe: function () { authV2Callbacks.delete(callback); } } } };
    }
    var client = await getClient();
    var sequence = 0;
    // Only the trip lifecycle opts into this immediate observation. Its own
    // request/epoch/generation guard rejects stale trip subscriptions before
    // they can project an old SDK notification into a newer trip context.
    return client.auth.onAuthStateChange(function (event, session) {
      if (event === 'PASSWORD_RECOVERY') passwordRecoveryActor = String(session?.user?.id || sdkUserId);
      if (event === 'SIGNED_OUT') passwordRecoveryActor = '';
      var delivery = ++sequence;
      if (onTripAuthObserved) {
        try { if (onTripAuthObserved(event, session, authGeneration) === false) return; }
        catch (_) {} // Keep the existing projection/delivery path available for teardown.
      }
      checkFinancialTransition(event,session);
      var shouldActivate = Boolean(session) || event === 'SIGNED_OUT' || typeof navigator === 'undefined' || navigator.onLine !== false;
      var projection = shouldActivate ? projectSdkStorageForAuth(session && session.user ? session.user.id : null) : null;
      var generation = authGeneration, leaseTicket = observeSessionLease(event, session);
      // The SDK callback returns immediately instead of holding its auth lock.
      setTimeout(async function () {
        var storageError = await projection;
        if (delivery !== sequence || generation !== authGeneration) return;
        if (!storageError) finishSessionLease(leaseTicket);
        callback(event, session, { storageReady: !storageError && localStorageStatus().state === 'READY', storageError: storageError });
      }, 0);
    });
  }

  window.addEventListener('online', function () {
    syncWithRecoveryNotice(syncLocalTrips()).catch(function () {});
  });

  window.TravelMateCloud = {
    isAuthV2: function () { return authV2Enabled; },
    currentUserId: activeUserId,
    currentIdentityGeneration: function () { return authGeneration; },
    currentSessionLease: currentSessionLease,
    smartTripUndoProof: smartTripUndoProof,
    budgetProjectionState: budgetProjectionState,
    // Completion signal only. Never start a read, return rows, or replace
    // the normal authority check. A held trip cannot extend a pending view.
    pendingBudgetRefresh: function (id, actor, generation) {
      if (!actor || actor!==activeUserId() || generation!==authGeneration ||
          ownerProjectionGuard.held(actor,id,generation)) return null;
      var pending=fullSyncPromises.get(actor);
      return pending ? pending.then(function(){},function(){}) : null;
    },
    onSessionLeaseChange: function (observer) {
      leaseObservers.add(observer);
      return function () { leaseObservers.delete(observer); };
    },
    localStorageStatus: localStorageStatus,
    getDestinationFavorites: getDestinationFavorites,
    setDestinationFavorite: setDestinationFavorite,
    completeAuthV2Flow: async function (flowId, code, context) { return (await getBroker()).completeFlow(flowId, code, context); },
    getClient: getClient,
    getSession: getSession,
    getPrivateStorageSession: getPrivateStorageSession,
    assertTripWriteAuthority: verifyTripWriter,
    assertSharedBudgetAuthority: assertSharedBudgetAuthority,
    financialFieldsChanged: financialFieldsChanged,
    assertFinancialMutation: assertFinancialMutation,
    getLocalTrips: options => visibleTrips(getLocalTrips(),options?.placesRoute,options?.planRoute),
    getLocalTripsStrict: () => visibleTrips(getLocalTripsStrict()),
    getCachedTrips: getCachedTrips,
    cacheChangeType: function (key) {
      if (authV2Enabled) return authV2User && key === USER_STORAGE_PREFIX + authV2User ? 'trips' : '';
      if (key === ACTIVE_USER_KEY) return 'account';
      if (key === STORAGE_KEY || key === USER_STORAGE_PREFIX + activeUserId()) return 'trips';
      return '';
    },
    setLocalTrips: setLocalTrips,
    upsertLocalTrip: projectLocalTrip,
    upsertLocalTripWithOutcome: upsertLocalTripWithOutcome,
    removeLocalTrip: removeLocalTrip,
    getTrip: async (id,owner,opening) => sharedCacheView(await getTrip(id,owner,opening),activeUserId()),
    acceptTripInvite: acceptTripInvite,
    createTripInvite: createTripInvite,
    listTripMembers: listTripMembers,
    updateTripMember: updateTripMember,
    removeTripMember: removeTripMember,
    listTripMessages: listTripMessages,
    sendTripMessage: sendTripMessage,
    listTripChangeEvents: listTripChangeEvents,
    getTripChangeReadState: getTripChangeReadState,
    markTripChangesRead: markTripChangesRead,
    subscribeToTripChangeEvents: subscribeToTripChangeEvents,
    subscribeToSharedTrip: (owner,trip,callbacks) => subscribeToSharedTrip(owner,trip,callbacks,invalidateSharedProjection),
    saveTrip: saveTrip,
    deleteTrip: deleteTrip,
    queueTripSave: queueTripSave,
    admitQueuedTrip: admitQueuedTrip,
    editTripFields: editTripFields,
    editOwnedHomeFields: editOwnedHomeFields,
    reviewOwnedHomeDates: reviewOwnedHomeDates,
    refreshOwnedItineraryProjection: refreshOwnedItineraryProjection,
    isAcknowledgedSmartMove: isAcknowledgedSmartMove,
    refreshAcknowledgedActivityAppend: refreshAcknowledgedActivityAppend,
    appendOwnedMateAnswer: appendOwnedMateAnswer,
    editOwnedBudgetSettings: editOwnedBudgetSettings,
    editOwnedSavedPlaceTime: editOwnedSavedPlaceTime,
    commitOwnedExpenses: commitOwnedExpenses,
    commitSharedExpenses: commitSharedExpenses,
    // Public callers can deliberately retry. Background listeners default to reconciliation only.
    syncLocalTrips: async options => visibleTrips(await syncLocalTrips(options?.automatic === true)),
    resolveTripConflict: async function (id,owner,strategy) {
      var result = await resolveTripConflict(id,owner,strategy);
      return result?.trip ? {...result,trip:sharedCacheView(result.trip,activeUserId())} : result;
    },
    canResolveLegacyTripConflict: canResolveLegacyTripConflict,
    canRetryOwnerExpense: canRetryOwnerExpense,
    retryOwnerExpense: retryOwnerExpense,
    canInspectExpenseConflict: canInspectExpenseConflict,
    inspectExpenseConflict: inspectExpenseConflict,
    resolveExpenseConflict: resolveExpenseConflict,
    isConflictRecoveryReceiptProtected: isConflictRecoveryReceiptProtected,
    signIn: signIn,
    signUp: signUp,
    resendSignup: resendSignup,
    resetPassword: resetPassword,
    updatePassword: updatePassword,
    updateProfile: updateProfile,
    updateProfileForOwner: updateProfileForOwner,
    updatePreferencesForOwner: updatePreferencesForOwner,
    scopedClientForOwner: scopedClientForOwner,
    validateAvatarFile: validateAvatarFile,
    generateAvatarForOwner: generateAvatarForOwner,
    uploadAvatar: uploadAvatar,
    removeAvatar: removeAvatar,
    authRedirectUrl: authRedirectUrl,
    signOut: signOut,
    listMfaFactors: listMfaFactors,
    enrollTotp: enrollTotp,
    challengeAndVerifyTotp: challengeAndVerifyTotp,
    unenrollMfa: unenrollMfa,
    getAssuranceLevel: getAssuranceLevel,
    clearDeviceData: clearDeviceData,
    onAuthChange: onAuthChange
  };
})();
