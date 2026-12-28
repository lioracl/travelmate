/* Shared expense and private receipt operations. The caller owns route admission and presentation. */
(function (global) {
  'use strict';
  if (global.TravelMateExpenseService) return;
  var ownedWork = new Map(), recoveryReaders = new WeakSet();
  // Legacy clients replace their entire account array. They must never see a
  // new recovery intent as part of that array, even on their first write.
  var sharedJournal = global === globalThis || 'localStorage' in global || typeof Storage !== 'undefined';
  function legacyJournalKey(userId) { return 'travelmate-receipt-cleanup:' + encodeURIComponent(userId); }
  function receiptCleanupKey(userId) {
    return sharedJournal ? 'travelmate-receipt-cleanup-v2:' + encodeURIComponent(userId) : legacyJournalKey(userId);
  }
  // The v2 queue is shared by all trips of one actor. Validate the entire
  // queue before appending or replaying anything, including other trips.
  function verifiedJournal(items, actor) {
    var keys = new Set(), uploads = new Set(), successors = new Map();
    function reference(value) { return typeof value === 'string' && !!value.trim() && value.trim() === value; }
    function fields(record, names) {
      return record && typeof record === 'object' && !Array.isArray(record) &&
        Object.keys(record).every(function (key) { return names.includes(key); });
    }
    function valid(item) {
      if (!fields(item, ['userId','ownerId','tripId','expenseId','retireAfterRevision','path','localKey',
          'uploadForLocalKey','pendingSave','persistenceUncertain','retirement','firstSaveDigest']) ||
          item.userId !== actor || !reference(item.ownerId) || !reference(item.tripId) ||
          !reference(item.expenseId) || !/^[a-z0-9_-]{1,128}$/i.test(item.expenseId) ||
          !Number.isSafeInteger(item.retireAfterRevision) || item.retireAfterRevision < 0 ||
          typeof item.path !== 'string' || typeof item.localKey !== 'string' || !!item.path === !!item.localKey ||
          ('persistenceUncertain' in item && typeof item.persistenceUncertain !== 'boolean')) return false;
      var owner = item.ownerId, trip = item.tripId, id = item.expenseId, encoded = encodeURIComponent(trip);
      var sharedKey = actor + ':shared:' + encodeURIComponent(owner) + ':' + encoded + ':' + id + ':';
      var sharedPath = actor + '/receipts/trip-' + encoded + '/owner-' + encodeURIComponent(owner) + '/' + id + '-';
      var ownerKey = actor + ':' + trip + ':' + id;
      var ownerPath = actor + '/receipts/' + encoded.replace(/%/g,'_') + '/' + id + '-';
      function local(value) {
        if (!reference(value)) return false;
        var prefix = ownerKey;
        return (value.startsWith(sharedKey) && /^[a-f0-9]{32}$/.test(value.slice(sharedKey.length))) ||
          actor === owner && (value === prefix || value.startsWith(prefix + ':') && /^[a-f0-9]{32}$/.test(value.slice(prefix.length + 1)));
      }
      function remote(value) {
        if (!reference(value)) return false;
        var prefix = ownerPath;
        var suffix = /^[a-f0-9]{32}\.[a-z0-9]{1,8}$/;
        return value.startsWith(sharedPath) && suffix.test(value.slice(sharedPath.length)) ||
          actor === owner && value.startsWith(prefix) && (suffix.test(value.slice(prefix.length)) ||
          value.startsWith(prefix + id + '.') && /^[a-z0-9]{1,8}$/.test(value.slice(prefix.length + id.length + 1)));
      }
      function bound(key, path) {
        if (!local(key) || !remote(path)) return false;
        // Only the unversioned owner key has no file nonce. A reservation
        // for any versioned key must point to that exact file and namespace.
        if (key === ownerKey) return path.startsWith(ownerPath);
        var prefix = key.startsWith(sharedKey) ? sharedPath : ownerPath;
        return path.startsWith(prefix + key.slice(-32) + '.');
      }
      if (item.localKey ? !local(item.localKey) : !remote(item.path)) return false;
      if ('firstSaveDigest' in item && (owner !== actor || !item.localKey.startsWith(ownerKey + ':') ||
          typeof item.firstSaveDigest !== 'string' || !/^[a-f0-9]{64}$/.test(item.firstSaveDigest))) return false;
      if ('uploadForLocalKey' in item) {
        if (!bound(item.uploadForLocalKey, item.path) || uploads.has(item.uploadForLocalKey)) return false;
        uploads.add(item.uploadForLocalKey);
      }
      // A former uploader may be a collaborator. Verify the same trip,
      // owner and expense, without treating the path as our own resource.
      function previous(value) {
        if (value === '' || remote(value)) return true;
        var uploader = value.split('/')[0];
        if (!/^[a-z0-9_-]+$/i.test(uploader) || uploader === actor) return false;
        var prefix = uploader + sharedPath.slice(actor.length);
        return value.startsWith(prefix) && /^[a-f0-9]{32}\.[a-z0-9]{1,8}$/.test(value.slice(prefix.length));
      }
      var sharedSource = item.localKey ? item.localKey.startsWith(sharedKey) : item.path.startsWith(sharedPath);
      if ('pendingSave' in item) {
        var pending = item.pendingSave;
        if (!fields(pending, ['expenseId','inline','localKey','receiptPath','previousPath']) ||
            !(typeof pending.expenseId === 'string' || Number.isSafeInteger(pending.expenseId)) ||
            String(pending.expenseId) !== id || typeof pending.inline !== 'boolean' ||
            typeof pending.localKey !== 'string' || typeof pending.receiptPath !== 'string' ||
            typeof pending.previousPath !== 'string' || !previous(pending.previousPath) || !item.persistenceUncertain ||
            (pending.localKey ? !local(pending.localKey) || pending.inline || pending.receiptPath !== pending.previousPath ||
              pending.localKey.startsWith(sharedKey) !== sharedSource :
              !remote(pending.receiptPath)) || (pending.inline && pending.receiptPath !== item.path)) return false;
      }
      if ('retirement' in item) {
        var proof = item.retirement;
        var digest = function (value) { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); };
        if (!item.localKey || proof?.expenseId !== id) return false;
        if (proof.operation === 'deletion') {
          if (pending || !fields(proof, ['operation','expenseId'])) return false;
        } else if (proof.operation === 'promotion') {
          if (!fields(proof, ['operation','expenseId','contentDigest','path']) || !digest(proof.contentDigest) ||
              !bound(item.localKey, proof.path) || pending && (pending.inline || pending.localKey ||
                pending.receiptPath !== proof.path)) return false;
        } else if (proof.operation === 'supersession') {
          if (!fields(proof, ['operation','expenseId','contentDigest','previousDigest','replacementKey','path']) ||
              actor !== owner || !local(proof.replacementKey) || proof.replacementKey.startsWith(sharedKey) !== sharedSource ||
              !digest(proof.contentDigest) || !digest(proof.previousDigest) ||
              'path' in proof && !bound(proof.replacementKey, proof.path) ||
              pending && pending.localKey !== proof.replacementKey) return false;
          successors.set(item.localKey, proof.replacementKey);
        } else return false;
      }
      var key = item.localKey || item.path;
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    }
    if (!Array.isArray(items) || !items.every(valid)) throw new Error('RECEIPT_CLEANUP_INVALID');
    // Shared tails are legitimate after promotion, cycles are never written.
    var checked = new Set();
    for (var key of successors.keys()) {
      var path = new Set();
      while (successors.has(key) && !checked.has(key)) {
        if (path.has(key)) throw new Error('RECEIPT_CLEANUP_INVALID');
        path.add(key);
        key = successors.get(key);
      }
      path.forEach(function (seen) { checked.add(seen); });
    }
    return items;
  }
  function requireJournalEpoch(userId) {
    if (!sharedJournal) return;
    // Even an empty legacy key is evidence of a different writer. Never
    // migrate, overwrite or silently discard an incompatible queue here.
    if (!global.document?.head?.querySelector('meta[name="travelmate-receipt-journal-v2"][content="qualified"]') ||
        typeof userId !== 'string' || !userId.trim() || localStorage.getItem(legacyJournalKey(userId)) !== null)
      throw new Error('RECEIPT_JOURNAL_TRANSITION_PENDING');
    var bytes = localStorage.getItem(receiptCleanupKey(userId));
    return verifiedJournal(bytes === null ? [] : JSON.parse(bytes), userId);
  }
  function receiptCleanupItems(userId) {
    if (sharedJournal) return requireJournalEpoch(userId);
    var value = JSON.parse(localStorage.getItem(receiptCleanupKey(userId)) || '[]');
    if (!Array.isArray(value)) throw new Error('RECEIPT_CLEANUP_INVALID');
    return value;
  }
  function saveJournal(userId, items) {
    if (sharedJournal) {
      requireJournalEpoch(userId);
      verifiedJournal(items, userId);
    }
    var key = receiptCleanupKey(userId), bytes = JSON.stringify(items);
    localStorage.setItem(key, bytes);
    if (sharedJournal && localStorage.getItem(key) !== bytes) throw new Error('RECEIPT_JOURNAL_WRITE_UNCONFIRMED');
  }
  function receiptReferences(trip, item) {
    return Array.isArray(trip && trip.expenses) && trip.expenses.some(function (expense) { return item.path ? expense.receiptPath === item.path ||
      Boolean(item.uploadForLocalKey && expense.receiptPending && expense.receiptLocalKey === item.uploadForLocalKey) :
      expense.receiptLocalKey === item.localKey; });
  }
  function receiptReferencesKnown(trip) {
    return trip && typeof trip === 'object' && !Array.isArray(trip) && (trip.expenses === undefined || (Array.isArray(trip.expenses) && trip.expenses.every(function (expense) { return expense && typeof expense === 'object' && !Array.isArray(expense); })));
  }
  function receiptTrip(rows, id, ownerId) {
    if (!Array.isArray(rows) || !rows.every(receiptReferencesKnown)) return null;
    var matches = rows.filter(function (trip) { return String(trip.id) === id && trip.ownerId === ownerId; });
    return matches.length === 1 ? matches[0] : null;
  }
  function matchesReceiptAck(trip, item, ack) {
    return trip && ack && trip.syncStatus === 'synced' && !trip.syncMutationId && !trip.syncConflict && !trip.deleted && !trip.deletePending && !trip.deletedAt && !trip.deleted_at &&
      Number.isSafeInteger(item.retireAfterRevision) && item.retireAfterRevision >= 0 &&
      Number.isSafeInteger(ack.revision) && ack.revision > item.retireAfterRevision && trip.cloudRevision === ack.revision &&
      Number.isFinite(Date.parse(ack.timestamp)) && Date.parse(trip.cloudUpdatedAt) === Date.parse(ack.timestamp);
  }
  function create(deps) {
    var { state, cloud, owned: ownerOnly, shared, experienceContext, experienceIsCurrent, tripId, activeOwnerId,
      storageKey, saveTripData, adoptTrip, writeJson, renderExpenseList = function () {} } = deps;
    var owned = ownerOnly || shared;
    // Only a detached, realm-local storage adapter can run synchronously.
    // Window storage always needs a qualified writer epoch, even when locks are unavailable.
    function journalManager(actor) {
      if (!sharedJournal) return null;
      var locks;
      try { locks = global.navigator?.locks; } catch (error) {
        throw new Error('RECEIPT_JOURNAL_LOCK_UNAVAILABLE', { cause:error });
      }
      if (typeof locks?.request !== 'function') throw new Error('RECEIPT_JOURNAL_LOCK_UNAVAILABLE');
      requireJournalEpoch(actor);
      return locks;
    }
    function withJournal(context, update, acquire) {
      var locks = journalManager(context.userId);
      var actor = context.userId;
      function apply() {
        if (locks) journalManager(actor);
        assertExperienceCurrent(context);
        if (context.userId !== actor) throw new Error('AUTH_CONTEXT_CHANGED');
        return update();
      }
      if (!locks && !acquire) return apply();
      if (!locks) throw new Error('LOCK_UNAVAILABLE');
      var name='travelmate:receipt-journal:' + encodeURIComponent(actor);
      return acquire ? acquire(locks,name,apply) : locks.request(name, { mode:'exclusive' }, apply);
    }
    function assertExperienceCurrent(context) {
      if (!experienceIsCurrent(context)) throw new Error('AUTH_CONTEXT_CHANGED');
    }
    // The uploader's private bucket is separate from their right to edit the
    // shared trip. Verify the latter before opening bytes or journaling a write.
    function sharedReceipt(context) {
      return context.trip?.ownerId && String(context.trip.ownerId) !== context.userId;
    }
    async function verifySharedReceiptWriter(context) {
      assertExperienceCurrent(context);
      var generation = cloud?.currentIdentityGeneration?.();
      var verify = shared ? cloud?.assertSharedBudgetAuthority : cloud?.assertTripWriteAuthority;
      if (!Number.isSafeInteger(generation) || typeof verify !== 'function') throw new Error('RECEIPT_WRITE_AUTHORITY_UNAVAILABLE');
      await verify(context.userId, String(context.trip.ownerId), context.trip.id, generation);
      assertExperienceCurrent(context);
      if (cloud.currentIdentityGeneration() !== generation) throw new Error('AUTH_CONTEXT_CHANGED');
    }
    function localReceiptExpenses(expenses, previous) {
      var mirrored = [];
      try { mirrored = JSON.parse(localStorage.getItem(storageKey('expenses')) || '[]'); } catch (error) {}
      if (!Array.isArray(mirrored)) mirrored = [];
      var local = (previous || []).concat(mirrored);
      var intents = [];
      // A read-only projection may still need the earlier inline receipt.
      // Never admit a legacy entry to a v2 write, replay or retirement.
      var actor = experienceContext().userId;
      for (var keyName of new Set([legacyJournalKey(actor), receiptCleanupKey(actor)])) {
        try {
          var rows = JSON.parse(localStorage.getItem(keyName) || '[]');
          if (Array.isArray(rows)) intents = intents.concat(rows);
        } catch (error) {}
      }
      var context = experienceContext();
      return expenses.map(function (expense) {
        var original = local.find(function (item) { return item && String(item.id) === String(expense.id) && item.receiptData; });
        if (!original) return expense;
        // Financial/note edits do not replace the local receipt. A changed
        // receipt identity does; never overlay bytes onto its new metadata.
        var same = !expense.receiptPath && ['receiptPath', 'receiptLocalKey', 'receiptPending', 'receiptName', 'receiptType', 'receiptSize'].every(function (key) { return original[key] === expense[key]; });
        var pending = intents.some(function (item) { return validReceiptCleanup(item, context) && item.pendingSave && item.pendingSave.inline && String(item.pendingSave.expenseId) === String(expense.id) && item.pendingSave.receiptPath === expense.receiptPath; });
        return same || pending ? Object.assign({}, expense, { receiptData: original.receiptData }) : expense;
      });
    }
    var key = owned ? JSON.stringify([experienceContext().binding, activeOwnerId(), tripId()]) : null;
    var work = key && ownedWork.get(key) || { count: 0, cleaning: false, syncing: false };
    function holdWork() { if (key) ownedWork.set(key, work); }
    function releaseWork() {
      if (key && !work.count && !work.cleaning && !work.syncing && ownedWork.get(key) === work) ownedWork.delete(key);
    }
    function receiptNonce() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), function (value) { return value.toString(16).padStart(2, '0'); }).join(''); }
    function sharedLocalPrefix(userId, ownerId, id) {
      return userId + ':shared:' + encodeURIComponent(ownerId) + ':' + encodeURIComponent(id) + ':';
    }
    function sharedDirectory(userId, ownerId, id) {
      return userId + '/receipts/trip-' + encodeURIComponent(id) + '/owner-' + encodeURIComponent(ownerId) + '/';
    }
    function receiptDirectory(userId) {
      return shared ? sharedDirectory(userId, activeOwnerId(), tripId()) :
        userId + '/receipts/' + encodeURIComponent(tripId()).replace(/%/g, '_') + '/';
    }
    function validReceiptCleanup(item, context) {
      if (!item || item.userId !== context.userId || item.ownerId !== String(context.trip.ownerId || '') || item.tripId !== String(context.trip.id)) return false;
      if (shared) {
        var prefix = item.path ? sharedDirectory(item.userId, item.ownerId, item.tripId) : sharedLocalPrefix(item.userId, item.ownerId, item.tripId);
        var value = item.path || item.localKey;
        var suffix = item.path ? /^[a-z0-9_-]{1,128}-[a-f0-9]{32}\.[a-z0-9]{1,8}$/i : /^[a-z0-9_-]{1,128}:[a-f0-9]{32}$/i;
        return typeof value === 'string' && value.startsWith(prefix) && suffix.test(value.slice(prefix.length));
      }
      if (item.path) return !!context.userId && item.path.indexOf(context.userId + '/receipts/' + encodeURIComponent(item.tripId).replace(/%/g, '_') + '/') === 0 && !/[\\]/.test(item.path) && item.path.split('/').every(function (part) { return part && part !== '.' && part !== '..'; });
      return typeof item.localKey === 'string' && item.localKey.indexOf((item.ownerId || context.userId || 'guest') + ':' + item.tripId + ':') === 0;
    }
    function queueReceiptCleanup(context, resource, uploadForLocalKey, captureNewItem) {
      return withJournal(context, function () {
        return queueUnderLock(context, resource, uploadForLocalKey, captureNewItem);
      });
    }
    function queueUnderLock(context, resource, uploadForLocalKey, captureNewItem) {
      var item = { userId: context.userId, ownerId: String(context.trip.ownerId || ''), tripId: String(context.trip.id), path: resource.receiptPath || '', localKey: resource.receiptLocalKey || '' };
      if (!validReceiptCleanup(item, context)) return;
      var items = receiptCleanupItems(context.userId);
      var store = window.TravelMateTripStore;
      var canonical = store && store.getTrip && store.getTrip(context.trip.id, context.trip.ownerId);
      item.retireAfterRevision = Number(canonical && canonical.cloudRevision || 0);
      var existing = items.find(function (old) { return old.userId === item.userId && old.ownerId === item.ownerId && old.tripId === item.tripId && old.path === item.path && old.localKey === item.localKey; });
      if (!existing) items.push(item);
      var tracked = existing || item;
      var expenseId = resource.expenseId == null ? '' : String(resource.expenseId);
      if (expenseId && tracked.expenseId && tracked.expenseId !== expenseId) throw new Error('RECEIPT_EXPENSE_CHANGED');
      if (uploadForLocalKey && tracked.uploadForLocalKey && tracked.uploadForLocalKey !== uploadForLocalKey) throw new Error('RECEIPT_UPLOAD_IDENTITY_MISMATCH');
      if (!existing || (uploadForLocalKey && !tracked.uploadForLocalKey) || (expenseId && !tracked.expenseId)) {
        if (expenseId) tracked.expenseId = expenseId;
        if (!existing && resource.firstSaveDigest) tracked.firstSaveDigest = resource.firstSaveDigest;
        if (uploadForLocalKey) tracked.uploadForLocalKey = uploadForLocalKey;
        saveJournal(context.userId, items);
        if (!existing && captureNewItem) captureNewItem(item);
      }
    }
    function sameCleanupResource(item, path, localKey) {
      return path ? item.path === path : !!localKey && !item.path && item.localKey === localKey;
    }
    function receiptCleanupForExpense(context, items, expenseId, path, localKey) {
      var matches = items.filter(function (item) {
        return validReceiptCleanup(item, context) && sameCleanupResource(item, path, localKey);
      });
      if (matches.length !== 1) return null;
      var item = matches[0];
      if ((item.expenseId != null && String(item.expenseId) !== String(expenseId)) ||
          (item.pendingSave && String(item.pendingSave.expenseId) !== String(expenseId))) return null;
      if (item.expenseId == null) {
        var field = path ? 'receiptPath' : 'receiptLocalKey';
        var localOwner = owned ? context.userId : String(context.trip.ownerId || context.userId);
        if (!ownsReceipt(context, { id:expenseId, [field]:path || localKey }, field, localOwner)) return null;
      }
      return item;
    }
    function protectReceiptCleanup(context, expense, protectedValue, captureCompletion) {
      return withJournal(context, function () {
        return protectUnderLock(context, expense, protectedValue, captureCompletion);
      });
    }
    function protectUnderLock(context, expense, protectedValue, captureCompletion) {
      var items = receiptCleanupItems(context.userId);
      var matches = [
        receiptCleanupForExpense(context, items, expense.id, expense.receiptPath, ''),
        receiptCleanupForExpense(context, items, expense.id, '', expense.receiptLocalKey)
      ].filter(function (item) { return item && !item.pendingSave && item.persistenceUncertain !== protectedValue; });
      // Keep the original witness if marking protection fails before the commit.
      var completion = captureCompletion && captureCompletion(items);
      if (!matches.length) return completion;
      var updated = items.map(function (item) {
        return matches.includes(item) ? Object.assign({}, item, { persistenceUncertain:protectedValue }) : item;
      });
      saveJournal(context.userId, updated);
      if (captureCompletion) return captureCompletion(updated);
    }
    function recoveryProtectsReceipt(item) {
      return cloud?.isConflictRecoveryReceiptProtected?.(item.userId, item.ownerId, item.tripId, item.path, item.localKey || item.uploadForLocalKey) === true;
    }
    function receiptCleanupUnreferenced(context, item) {
      if (recoveryProtectsReceipt(item)) return false;
      var store = window.TravelMateTripStore;
      var current;
      if (!new URLSearchParams(location.search).get('id') && item.localKey) {
        // Built-in trips have no canonical row; their existing local mirror is
        // authoritative for local bytes only. Missing/malformed is not absence.
        var raw = localStorage.getItem(storageKey('expenses'));
        if (raw === null) return false;
        var expenses = JSON.parse(raw);
        if (!Array.isArray(expenses)) return false;
        current = { ownerId: item.ownerId, expenses: expenses };
      } else {
        if (!store || !store.getTrip) return false;
        current = store.getTrip(item.tripId, item.ownerId);
      }
      // A queued metadata edit can still be rejected. Keep its local receipt
      // bytes available until the canonical trip has an acknowledged successor.
      if (current && (current.deleted || current.deletePending || current.deletedAt || current.deleted_at)) return false;
      if (item.localKey && current && (current.syncMutationId || current.syncConflict ||
          ['pending', 'failed', 'unknown', 'conflict'].includes(current.syncStatus))) return false;
      // Absence may mean deletion or lost access. Keep intent rather than guess.
      if (!receiptReferencesKnown(current) || String(current.ownerId || '') !== item.ownerId || receiptReferences(current, item)) return false;
      var trips = owned ? cloud.getLocalTripsStrict() : cloud && cloud.getLocalTrips ? cloud.getLocalTrips() : [current];
      return Array.isArray(trips) && !trips.readFailure && trips.every(receiptReferencesKnown) && !trips.some(function (trip) { return receiptReferences(trip, item); });
    }
    async function receiptRetirementAttestation(access, item, current, expenseId, replacementPath, digest) {
      var session = access.session, revision = current?.cloudRevision;
      if (typeof access.client?.rpc !== 'function' || session?.user?.id !== item.userId ||
          !(Number(session.expires_at) * 1000 > Date.now()) || !expenseId ||
          !replacementPath || replacementPath === item.path || !/^[a-f0-9]{64}$/.test(digest) ||
          !matchesReceiptAck(current, item, {revision:revision,timestamp:current?.cloudUpdatedAt})) return null;
      var resource = item.path || item.localKey;
      var result = await access.client.rpc('wp_a_receipt_attestation', {
        p_owner_id:item.ownerId, p_trip_id:item.tripId, p_expense_id:expenseId, p_revision:revision,
        p_resource:resource, p_replacement:replacementPath, p_digest:digest
      });
      var proof = result?.data;
      if (result?.error || !proof || proof.unreferenced !== true || proof.actor_id !== item.userId ||
          proof.user_id !== item.ownerId || proof.id !== item.tripId || proof.expense_id !== expenseId ||
          proof.resource !== resource || proof.replacement !== replacementPath || proof.digest !== digest ||
          proof.revision !== revision || Date.parse(proof.updated_at) !== Date.parse(current.cloudUpdatedAt)) return null;
      return { revision:revision, timestamp:proof.updated_at };
    }
    function localReceiptRetirementProjection(item) {
      if (recoveryProtectsReceipt(item)) return null;
      var rows = cloud.getLocalTripsStrict();
      var current = receiptTrip(rows, item.tripId, item.ownerId);
      var ack = { revision: current?.cloudRevision, timestamp: current?.cloudUpdatedAt };
      if (!matchesReceiptAck(current, item, ack) || rows.some(function (trip) { return receiptReferences(trip, item); })) return null;
      // The active projection can be ahead of a failed owner backup write.
      var backup = JSON.parse(localStorage.getItem('travelmate-trips-user:' + item.userId));
      var mirrored = receiptTrip(backup, item.tripId, item.ownerId);
      if (!matchesReceiptAck(mirrored, item, ack) || backup.some(function (trip) { return receiptReferences(trip, item); }) ||
          JSON.stringify(mirrored.expenses || []) !== JSON.stringify(current.expenses || [])) return null;
      if (!shared && item.userId !== item.ownerId) {
        var ownerBackup = JSON.parse(localStorage.getItem('travelmate-trips-user:' + item.ownerId) || '[]');
        if (!Array.isArray(ownerBackup) || !ownerBackup.every(receiptReferencesKnown) ||
            ownerBackup.some(function (trip) { return receiptReferences(trip, item); })) return null;
      }
      return current;
    }
    async function receiptContentDigest(blob) {
      var digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      return Array.from(new Uint8Array(digest), function (value) { return value.toString(16).padStart(2, '0'); }).join('');
    }
    // A pending file may be bound by the local record, the expense, or both.
    // Never replace a known digest with one computed from contradictory bytes.
    function hasOwnerReceiptDigest(expense, local) {
      return owned && !shared && ('contentDigest' in local || 'receiptContentDigest' in expense);
    }
    async function verifiedOwnerReceiptDigest(context, expense, local) {
      var digest = await receiptContentDigest(local.blob);
      assertExperienceCurrent(context);
      if (('contentDigest' in local && local.contentDigest !== digest) ||
          ('receiptContentDigest' in expense && expense.receiptContentDigest !== digest))
        throw new Error('RECEIPT_ACCESS_UNVERIFIED');
      return digest;
    }
    async function retireCloudLocalReceipt(context, item) {
      var retirement = item.retirement;
      var promotion = retirement?.operation === 'promotion';
      var replacement = retirement?.operation === 'supersession';
      if ((!promotion && !replacement) || typeof retirement.expenseId !== 'string' ||
          !ownsReceipt(context, { id: retirement.expenseId, receiptLocalKey: item.localKey }, 'receiptLocalKey')) return false;
      if (replacement && (!owned || item.userId !== item.ownerId || retirement.replacementKey === item.localKey ||
          !/^[a-f0-9]{64}$/.test(retirement.previousDigest) ||
          !ownsReceipt(context, { id: retirement.expenseId, receiptLocalKey: retirement.replacementKey }, 'receiptLocalKey'))) return false;
      if ((promotion || replacement) && (!/^[a-f0-9]{64}$/.test(retirement.contentDigest) ||
          !ownsReceipt(context, { id: retirement.expenseId, receiptPath: retirement.path }, 'receiptPath'))) return false;
      var generation = cloud?.currentIdentityGeneration?.(), expiry;
      function scopeCurrent() {
        return experienceIsCurrent(context) && !work.count && global.navigator?.onLine !== false && item.userId && item.ownerId &&
          Number.isSafeInteger(generation) && cloud.currentIdentityGeneration() === generation && cloud.currentUserId() === item.userId &&
          (expiry === undefined || expiry > Date.now());
      }
      function eligibleJournal() {
        if (!scopeCurrent()) return null;
        var entries = receiptCleanupItems(item.userId);
        var matches = entries.filter(function (queued) {
          return queued?.localKey === item.localKey && !queued.path && validReceiptCleanup(queued, context);
        });
        if (matches.length !== 1 || matches[0].persistenceUncertain || matches[0].pendingSave ||
            JSON.stringify(matches[0]) !== JSON.stringify(item) ||
            anotherPendingSaveReferences(context, entries, matches[0])) return null;
        return { entries:entries, confirmed:matches[0] };
      }
      function confirmsExpense(trip) {
        var expenses = (trip?.expenses || []).filter(function (expense) { return String(expense.id) === retirement.expenseId; });
        return promotion || replacement ? expenses.length === 1 && expenses[0].receiptPath === retirement.path &&
          !expenses[0].receiptPending && !expenses[0].receiptLocalKey &&
          (!('receiptContentDigest' in expenses[0]) || expenses[0].receiptContentDigest === retirement.contentDigest) : expenses.length === 0;
      }
      if (!eligibleJournal()) return false;
      var current = localReceiptRetirementProjection(item);
      if (!current || !confirmsExpense(current)) return false;
      var currentExpenses = JSON.stringify(current.expenses);
      var expected = { revision:current.cloudRevision, timestamp:current.cloudUpdatedAt };
      var access = await privateStorageAccess();
      expiry = Number(access.session?.expires_at) * 1000;
      // Attestation can register a retirement. Recheck after the session read.
      if (!Number.isFinite(expiry) || !acknowledgedJournal(expected)) return false;
      var ack = await receiptRetirementAttestation(access,item,current,retirement.expenseId,retirement.path,retirement.contentDigest);
      if (!ack || !acknowledgedJournal(ack)) return false;
      var oldDigest = replacement ? retirement.previousDigest : retirement.contentDigest;
      var local;
      if (promotion || replacement) {
        local = await getLocalReceipt(item.localKey);
        if (!scopeCurrent() || (local && (!local.blob || local.contentDigest !== oldDigest ||
            await receiptContentDigest(local.blob) !== oldDigest)) || !scopeCurrent()) return false;
        var bucket = access.client.storage.from((window.TRAVELMATE_SUPABASE || {}).documentBucket || 'travel-documents');
        var remote = await bucket.download(retirement.path);
        if (!scopeCurrent() || remote.error || !remote.data) return false;
        // A committed deletion can leave the journal behind. Verify the durable
        // terminal content against its recorded digest when the old blob is gone.
        var replacementVerified = replacement || !local
          ? await receiptContentDigest(remote.data) === retirement.contentDigest
          : await sameBytes(local.blob, remote.data);
        if (!replacementVerified || !scopeCurrent()) return false;
        if (shared) await verifySharedReceiptWriter(context);
      }
      function acknowledgedJournal(ack) {
        if (!scopeCurrent()) return null;
        var latest = localReceiptRetirementProjection(item);
        if (!matchesReceiptAck(latest, item, ack) || !confirmsExpense(latest) ||
            JSON.stringify(latest.expenses) !== currentExpenses) return null;
        // Projection verification can observe a later journal update. Read the
        // journal last, including after the independent IndexedDB commit.
        return eligibleJournal();
      }
      return withJournal(context, async function () {
        if (!acknowledgedJournal(ack)) return false;
        await deleteLocalReceipt(item.localKey, context, function (stored) {
          var sameLocalRecord = local ? stored?.contentDigest === oldDigest : stored === undefined;
          return sameLocalRecord && !!acknowledgedJournal(ack);
        });
        // IndexedDB completion and the localStorage journal are separate.
        // Keep the intent if recovery state or the acknowledged trip changed.
        var journal = acknowledgedJournal(ack);
        if (!journal) return false;
        journal.entries.splice(journal.entries.indexOf(journal.confirmed), 1);
        saveJournal(item.userId, journal.entries);
        return true;
      });
    }
    async function retireRemoteReceipt(context, item) {
      var bucketId = (window.TRAVELMATE_SUPABASE || {}).documentBucket || 'travel-documents';
      // The private attestation binds the successor in this bucket.
      if (bucketId !== 'travel-documents' || !item.expenseId || !receiptCleanupUnreferenced(context, item)) return;
      var current = localReceiptRetirementProjection(item);
      var successors = (current?.expenses || []).filter(function (row) { return String(row.id) === item.expenseId; });
      if (successors.length !== 1) return;
      var successor = successors[0];
      if (successor.receiptPending || successor.receiptLocalKey || !ownsReceipt(context, successor, 'receiptPath') ||
          successor.receiptPath === item.path || !/^[a-f0-9]{64}$/.test(successor.receiptContentDigest)) return;
      var expenses = JSON.stringify(current.expenses);
      var generation = cloud?.currentIdentityGeneration?.();
      if (!Number.isSafeInteger(generation)) return;
      var access = await privateStorageAccess();
      function scopeCurrent() {
        return experienceIsCurrent(context) && !work.count && cloud.currentIdentityGeneration() === generation &&
          cloud.currentUserId() === item.userId && access.session?.user?.id === item.userId &&
          Number(access.session.expires_at) * 1000 > Date.now();
      }
      // An earlier journal snapshot cannot authorize registering retirement.
      var expected = { revision:current.cloudRevision, timestamp:current.cloudUpdatedAt };
      if (!eligibleJournal(expected)) return;
      var ack = await receiptRetirementAttestation(access, item, current, item.expenseId, successor.receiptPath, successor.receiptContentDigest);
      if (!ack || !eligibleJournal(ack)) return;
      var bucket = access.client.storage.from(bucketId);
      var durable = await bucket.download(successor.receiptPath);
      if (durable.error || !durable.data || await receiptContentDigest(durable.data) !== successor.receiptContentDigest) return;

      function eligibleJournal(ack) {
        if (!scopeCurrent() || !receiptCleanupUnreferenced(context, item)) return null;
        var latest = localReceiptRetirementProjection(item);
        if (!matchesReceiptAck(latest, item, ack) || JSON.stringify(latest.expenses) !== expenses) return null;
        var journal = receiptCleanupItems(item.userId);
        var matches = journal.filter(function (entry) { return entry?.path === item.path && validReceiptCleanup(entry, context); });
        if (matches.length !== 1 || matches[0].pendingSave || matches[0].persistenceUncertain ||
            JSON.stringify(matches[0]) !== JSON.stringify(item) ||
            anotherPendingSaveReferences(context, journal, matches[0])) return null;
        return { entries: journal, confirmed: matches[0] };
      }
      if (!eligibleJournal(ack)) return;
      // An empty retry can also mean the caller cannot see the old object.
      var result = await bucket.remove([item.path]);
      if (!result || result.error || !Array.isArray(result.data) || result.data.length !== 1) return;
      var deleted = result.data[0];
      if (deleted?.name !== item.path || ('bucket_id' in deleted && deleted.bucket_id !== bucketId)) return;
      await withJournal(context, function () {
        var journal = eligibleJournal(ack);
        if (journal) {
          journal.entries.splice(journal.entries.indexOf(journal.confirmed), 1);
          saveJournal(item.userId, journal.entries);
        }
      });
    }
    async function flushReceiptCleanup() {
      var context = experienceContext();
      if (work.count || work.cleaning || !experienceIsCurrent(context)) { releaseWork(); return; }
      holdWork();
      work.cleaning = true;
      try {
        var items = await withJournal(context, function () { return receiptCleanupItems(context.userId); });
        for (var index = 0; index < items.length; index += 1) {
          var item = items[index];
          if (!experienceIsCurrent(context) || work.count) return;
          if (!validReceiptCleanup(item, context) || item.persistenceUncertain) continue;
          try {
            if (shared) await verifySharedReceiptWriter(context);
            if (item.path) {
              await retireRemoteReceipt(context, item);
              continue;
            }
            // A missing local reference alone does not prove another durable copy.
            await retireCloudLocalReceipt(context, item);
          } catch (error) { /* Keep intent after auth, storage, quota or reference failure. */ }
        }
      } catch (error) { /* A malformed/unavailable queue never authorizes deletion. */ }
      finally { work.cleaning = false; releaseWork(); }
    }
    function restoreReceiptState(context, previous) {
      if (!experienceIsCurrent(context)) return;
      var store = window.TravelMateTripStore;
      var current = store && store.getTrip && store.getTrip(context.trip.id, context.trip.ownerId);
      if (current && String(current.ownerId || '') === String(context.trip.ownerId || '')) {
        state.trip = JSON.parse(JSON.stringify(current));
        adoptTrip(current);
        state.expenses = localReceiptExpenses(state.trip.expenses || [], previous);
      } else state.expenses = previous;
    }
    async function persistReceiptExpense(context, expense, previousExpense, captureCompletion, firstStage) {
      assertExperienceCurrent(context);
      var receiptChanged = (expense.receiptPath || '') !== (previousExpense?.receiptPath || '') ||
        (expense.receiptLocalKey || '') !== (previousExpense?.receiptLocalKey || '');
      if (owned) {
        if (receiptChanged) {
          var completion = await protectReceiptCleanup(context, expense, true, captureCompletion);
          assertExperienceCurrent(context);
        }
        else if (captureCompletion) captureCompletion();
        return commitOwned(context, expense, previousExpense, false, firstStage, completion);
      }
      var customTrip = !!new URLSearchParams(location.search).get('id');
      var store = window.TravelMateTripStore;
      if (customTrip) {
        var canonical = store && store.getTrip && store.getTrip(context.trip.id, context.trip.ownerId);
        if (!canonical) {
          // The display projection also returns no trip when the owner cache cannot be read.
          if (!cloud?.getLocalTripsStrict || cloud.currentUserId?.() !== context.userId) throw new Error('RECEIPT_TRIP_UNAVAILABLE');
          var rows = cloud.getLocalTripsStrict();
          var missing = Array.isArray(rows) && rows.every(function (row) {
            return row && row.id != null && row.ownerId != null && String(row.id) !== String(context.trip.id);
          });
          throw new Error(missing && String(context.trip.ownerId || '') === context.userId ? 'RECEIPT_TRIP_REMOVED' : 'RECEIPT_TRIP_UNAVAILABLE');
        }
        if (String(canonical.ownerId || '') !== String(context.trip.ownerId || '')) throw new Error('RECEIPT_TRIP_UNAVAILABLE');
        var canonicalExpense = (canonical.expenses || []).find(function (item) { return String(item.id) === String(expense.id); });
        if (previousExpense && !canonicalExpense) throw new Error('RECEIPT_EXPENSE_REMOVED');
        if (previousExpense && ['receiptPath', 'receiptLocalKey', 'receiptPending'].some(function (key) { return canonicalExpense[key] !== previousExpense[key]; })) throw new Error('RECEIPT_EXPENSE_CHANGED');
      }
      var previous = state.expenses, snapshot = JSON.stringify(previous);
      var next = previous.slice();
      var index = next.findIndex(function (item) { return String(item.id) === String(expense.id); });
      if (previousExpense && index < 0) throw new Error('RECEIPT_EXPENSE_REMOVED');
      if (previousExpense && JSON.stringify(next[index]) !== JSON.stringify(previousExpense)) throw new Error('RECEIPT_EXPENSE_CHANGED');
      if (index >= 0) next[index] = expense; else next.push(expense);
      try {
        // A thrown save can have queued remote work. Preserve its uploads until
        // acceptance is known; an uncertain result never authorizes removal.
        if (receiptChanged) {
          await protectReceiptCleanup(context, expense, true, captureCompletion);
          assertExperienceCurrent(context);
        }
        else if (captureCompletion) captureCompletion();
        if (receiptChanged && customTrip) {
          var latest = store.getTrip(context.trip.id, context.trip.ownerId);
          if (!latest || latest.ownerId !== canonical.ownerId ||
              JSON.stringify(latest.expenses) !== JSON.stringify(canonical.expenses)) throw new Error('RECEIPT_EXPENSE_CHANGED');
        }
        if (state.expenses !== previous || JSON.stringify(previous) !== snapshot) throw new Error('RECEIPT_EXPENSE_CHANGED');
        if (hasReceipt(expense) || hasReceipt(previousExpense)) requireJournalEpoch(context.userId);
        state.expenses = next;
        var saved = await saveTripData();
        assertExperienceCurrent(context);
        // An absent acknowledgement cannot release protection for an earlier uncertain attempt.
        if (!customTrip) localStorage.setItem(storageKey('expenses'), JSON.stringify(state.expenses));
        var persisted = customTrip ? store.getTrip(context.trip.id, context.trip.ownerId) : { expenses: JSON.parse(localStorage.getItem(storageKey('expenses')) || '[]') };
        var accepted = saved && persisted && (persisted.expenses || []).find(function (item) { return String(item.id) === String(expense.id); });
        if (!accepted || (customTrip && String(persisted.ownerId || '') !== String(context.trip.ownerId || '')) || ['receiptPath', 'receiptLocalKey', 'receiptPending', 'amount', 'currency', 'category', 'date', 'note'].some(function (key) { return accepted[key] !== expense[key]; })) throw new Error('RECEIPT_CANONICAL_SAVE_FAILED');
        assertExperienceCurrent(context);
        writeJson(storageKey('expenses'), state.expenses);
        return accepted;
      } catch (error) {
        if (state.expenses === next) restoreReceiptState(context, previous);
        throw error;
      }
    }
    function persistReceiptRemoval(context, expense) {
      assertExperienceCurrent(context);
      if (sharedReceipt(context)) {
        return verifySharedReceiptWriter(context).then(function () { return removeAdmittedReceipt(context, expense); });
      }
      return removeAdmittedReceipt(context, expense);
    }
    function validateReceiptRemoval(context, expense) {
      assertExperienceCurrent(context);
      var previous = state.expenses;
      var customTrip = !!new URLSearchParams(location.search).get('id');
      var matchesExpense = function (item) { return String(item.id) === String(expense.id); };
      if (previous.filter(matchesExpense).length !== 1) throw new Error('RECEIPT_EXPENSE_CHANGED');
      if (customTrip) {
        var current = window.TravelMateTripStore && window.TravelMateTripStore.getTrip(context.trip.id, context.trip.ownerId);
        var matches = receiptReferencesKnown(current) ? (current.expenses || []).filter(matchesExpense) : [];
        if (matches.length !== 1 || String(current.ownerId || '') !== String(context.trip.ownerId || '') ||
            JSON.stringify(matches[0]) !== JSON.stringify(expense)) throw new Error('RECEIPT_EXPENSE_CHANGED');
      }
      if (owned) assertManagedReceiptReferences(context, expense);
      return customTrip;
    }
    function removeAdmittedReceipt(context, expense) {
      if (owned && (work.syncing || work.count)) throw new Error('EXPENSE_SAVE_IN_PROGRESS');
      var customTrip = validateReceiptRemoval(context, expense);
      var previous = state.expenses, snapshot = JSON.stringify(previous), draft;
      function stillCurrent() {
        validateReceiptRemoval(context, expense);
        if (state.expenses !== previous || JSON.stringify(previous) !== snapshot) throw new Error('RECEIPT_EXPENSE_CHANGED');
      }
      var needsJournal = !!(expense.receiptLocalKey || expense.receiptPath);
      if (needsJournal || expense.receiptData) requireJournalEpoch(context.userId);
      holdWork();
      work.count += 1;
      function stage() {
        stillCurrent();
        retireUnderLock(context, expense);
        if (customTrip && expense.receiptLocalKey) {
          var intents = receiptCleanupItems(context.userId);
          var removal = intents.find(function (item) { return item.localKey === expense.receiptLocalKey && validReceiptCleanup(item, context); });
          if (removal) {
            removal.retirement = { operation: 'deletion', expenseId: String(expense.id) };
            saveJournal(context.userId, intents);
          }
        }
        // Owned receipts stay protected by canonical references and sync state.
        // An uncertain commit must not block cleanup after its acknowledgement.
        if (!owned) protectUnderLock(context, expense, true);
      }
      function commit() {
        stillCurrent();
        if (!owned) {
          if (hasReceipt(expense)) requireJournalEpoch(context.userId);
          draft = previous.filter(function (item) { return String(item.id) !== String(expense.id); });
          state.expenses = draft;
        }
        var saved = owned ? commitOwned(context, expense, expense, true) : saveTripData();
        return saved && typeof saved.then === 'function' ? Promise.resolve(saved).then(finish) : finish(saved);
      }
      try {
        var staging = needsJournal && withJournal(context, stage);
        var admission = staging ? staging.then(commit) : commit();
        if (admission && typeof admission.then === 'function') return admission.catch(failed).finally(release);
      } catch (error) {
        try { return failed(error); } finally { release(); }
      }
      release();

      function finish(saved) {
        assertExperienceCurrent(context);
        if (!owned) {
          if (!saved) throw new Error('RECEIPT_CANONICAL_SAVE_FAILED');
          if (!customTrip) localStorage.setItem(storageKey('expenses'), JSON.stringify(state.expenses));
          var persisted = customTrip ? window.TravelMateTripStore.getTrip(context.trip.id, context.trip.ownerId) : { expenses: JSON.parse(localStorage.getItem(storageKey('expenses')) || '[]') };
          if (!persisted || (customTrip && String(persisted.ownerId || '') !== String(context.trip.ownerId || '')) || (persisted.expenses || []).some(function (item) { return String(item.id) === String(expense.id); })) throw new Error('RECEIPT_CANONICAL_SAVE_FAILED');
          assertExperienceCurrent(context);
          writeJson(storageKey('expenses'), state.expenses);
        }
        if (needsJournal) {
          // Failure to prune leaves the protective entry available for a later flush.
          try {
            var cleanup = protectReceiptCleanup(context, expense, false);
            if (cleanup) return cleanup.catch(function () { return false; });
          } catch (error) { return false; }
        }
      }
      function failed(error) {
        if (!owned && draft && state.expenses === draft) restoreReceiptState(context, previous);
        throw error;
      }
      function release() { work.count -= 1; flushReceiptCleanup(); }
    }

    function receiptPath(expenseId, fileName, userId, nonce) {
      var extension = String(fileName || '').split('.').pop().replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 8) || 'bin';
      return receiptDirectory(userId) + String(expenseId) + '-' + (nonce || receiptNonce()) + '.' + extension;
    }
    async function pendingUploadPath(context, expenseId, fileName, pendingKey) {
      var expense = { id: expenseId, receiptLocalKey: pendingKey };
      // The legacy shared editor keys its local bytes by trip owner. Remote
      // objects and the upload journal always remain scoped to the signed-in actor.
      var localOwner = owned ? context.userId : String(context.trip.ownerId || context.userId);
      var legacyKey = shared ? receiptLocalKey(expenseId) : localOwner + ':' + tripId() + ':' + expenseId;
      if (!localOwner || !ownsReceipt(context, expense, 'receiptLocalKey', localOwner)) throw new Error('RECEIPT_OWNER_MISMATCH');

      var items = receiptCleanupItems(context.userId);
      var tracked = items.find(function (item) { return item.path && item.uploadForLocalKey === pendingKey && validReceiptCleanup(item, context); });
      if (tracked) {
        expense.receiptPath = tracked.path;
        if (!ownsReceipt(context, expense, 'receiptPath')) throw new Error('RECEIPT_UPLOAD_IDENTITY_MISMATCH');
        return tracked.path;
      }
      if (pendingKey !== legacyKey) return receiptPath(expenseId, fileName, context.userId, pendingKey.slice(legacyKey.length + 1));
      // Resume an upload journaled by the previous build at its original path.
      var previous = items.find(function (item) {
        return item.path && validReceiptCleanup(item, context) && legacyReceiptPath(context, { id: expenseId, receiptPath: item.path });
      });
      if (previous) return previous.path;
      // Legacy local keys have no nonce. Derive one that survives reload and concurrent retries.
      var digest = await crypto.subtle.digest('SHA-256', await new Blob([pendingKey]).arrayBuffer());
      var nonce = Array.from(new Uint8Array(digest, 0, 16), function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
      return receiptPath(expenseId, fileName, context.userId, nonce);
    }
    async function receiptFileNonce(context, expenseId, file) {
      // The original inline record is the durable input when
      // an upload response is lost before a receipt path has been admitted.
      var scope = JSON.stringify([context.userId, context.trip.ownerId, context.trip.id, String(expenseId), file.name, file.type]);
      var data = await new Blob([scope, '\n', file]).arrayBuffer();
      var digest = await crypto.subtle.digest('SHA-256', data);
      assertExperienceCurrent(context);
      return Array.from(new Uint8Array(digest, 0, 16), function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    }
    function receiptDatabase(existingOnly) { return new Promise(function (resolve, reject) { var request = indexedDB.open('travelmate-private-receipts', 1); request.onupgradeneeded = function () { if (existingOnly) { request.transaction.abort(); return; } if (!request.result.objectStoreNames.contains('files')) request.result.createObjectStore('files'); }; request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { reject(request.error); }; }); }
    function receiptLocalKey(expenseId) {
      return (shared ? sharedLocalPrefix(experienceContext().userId, activeOwnerId(), tripId()) :
        (activeOwnerId() || 'guest') + ':' + tripId() + ':') + String(expenseId);
    }
    async function newExpenseProof(context, input, file, digest, selected) {
      // Keep only an opaque tab identifier in session storage. A matching
      // explicit selection in this tab can recover a pre-commit interruption.
      var key = 'travelmate-receipt-tab-v2';
      var tab = sessionStorage.getItem(key);
      if (tab === null) {
        tab = receiptNonce();
        sessionStorage.setItem(key, tab);
      }
      if (!/^[a-f0-9]{32}$/.test(tab) || sessionStorage.getItem(key) !== tab)
        throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
      var trip = ownedTrip(context);
      var scope = [tab,context.userId,trip.ownerId,String(trip.id),trip.cloudRevision,trip.cloudUpdatedAt,
        input.date,input.currency,input.amount,input.category,input.note,file.name,file.type,file.size,digest];
      // A file staged for an edit belongs to this exact original row.
      if (selected) scope.push('edit', selected);
      return function (id, localKey) {
        return receiptContentDigest(new Blob([JSON.stringify(scope.concat([String(id),localKey]))]));
      };
    }
    async function resumeExpenseStage(context, proof, file, digest, selected) {
      var items = receiptCleanupItems(context.userId);
      var matches = [];
      for (var entry of items) {
        if (!entry.firstSaveDigest || !validReceiptCleanup(entry, context)) continue;
        if (selected && (entry.expenseId !== String(selected.id) ||
            entry.localKey === selected.receiptLocalKey || entry.retirement)) continue;
        if (entry.firstSaveDigest === await proof(entry.expenseId, entry.localKey)) matches.push(entry);
        else if (selected) throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
      }
      assertExperienceCurrent(context);
      if (!matches.length) return null;
      if (matches.length !== 1) throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
      var item = matches[0];
      function unchanged(trip) {
        return trip && trip.syncStatus === 'synced' && !trip.syncMutationId && !trip.syncConflict &&
          !trip.deleted && !trip.deletedAt && !trip.deleted_at && !trip.deletePending && !trip.syncExpenseRecovery &&
          trip.cloudRevision === item.retireAfterRevision && !receiptReferences(trip, item) &&
          (selected || !(trip.expenses || []).some(function (row) { return String(row.id) === item.expenseId; }));
      }
      function check() {
        var current = ownedTrip(context);
        var backup = receiptTrip(JSON.parse(localStorage.getItem('travelmate-trips-user:' + context.userId)), item.tripId, item.ownerId);
        assertExpenseSelection(context, selected);
        if (!unchanged(current) || !unchanged(backup) || JSON.stringify(current.expenses) !== JSON.stringify(backup.expenses) ||
            item.pendingSave || item.retirement || recoveryProtectsReceipt(item) ||
            items.some(function (other) { return other !== item && validReceiptCleanup(other, context) &&
              (other.uploadForLocalKey === item.localKey || other.pendingSave?.localKey === item.localKey ||
               other.retirement?.replacementKey === item.localKey ||
               (other.expenseId === item.expenseId && !(selected && !other.pendingSave &&
                 (other.retirement || receiptReferences(current, other))))); }) ||
            JSON.stringify(receiptCleanupItems(context.userId)) !== JSON.stringify(items))
          throw new Error('RECEIPT_EXPENSE_CHANGED');
      }
      check();
      var local = await getLocalReceipt(item.localKey);
      if (local && (!local.blob || local.name !== file.name || local.type !== file.type ||
          local.size !== file.size || local.contentDigest !== digest || await receiptContentDigest(local.blob) !== digest))
        throw new Error('RECEIPT_ACCESS_UNVERIFIED');
      check();
      if (!local) await writeLocalReceipt(context, item.localKey, file, item.expenseId, digest, null, true, selected);
      check();
      return item;
    }
    // The first attachment to an existing expense is also an edit. A second
    // tab may reorder the list, change the selected record, or remove it.
    function assertExpenseSelection(context, selected) {
      if (!selected || !sharedJournal || !ownerOnly || shared) return;
      var active = ownedTrip(context);
      var backup = receiptTrip(JSON.parse(localStorage.getItem('travelmate-trips-user:' + context.userId)),
        String(context.trip.id), context.userId);
      function unchanged(trip) {
        var rows = trip?.expenses?.filter(function (item) { return String(item?.id) === String(selected.id); });
        return rows?.length === 1 && JSON.stringify(rows[0]) === JSON.stringify(selected);
      }
      if (!unchanged(active) || !unchanged(backup)) throw new Error('EXPENSE_SELECTION_CHANGED');
    }
    async function putLocalReceipt(file, expenseId, uploadNonce, captureNewItem, creating, selectedDigest, selected) {
      var context = experienceContext(); assertExperienceCurrent(context);
      var key = receiptLocalKey(expenseId) + ':' + (uploadNonce || receiptNonce());
      if (!sharedJournal || !owned || uploadNonce) {
        await queueReceiptCleanup(context, { expenseId:expenseId, receiptLocalKey:key }, null, captureNewItem);
        assertExperienceCurrent(context);
        return writeLocalReceipt(context, key, file, expenseId, await receiptContentDigest(file));
      }
      var digest = selectedDigest || await receiptContentDigest(file);
      var proof = creating && ownerOnly && !shared && await newExpenseProof(context, creating, file, digest, selected);
      return withJournal(context, async function () {
        if (proof) {
          var previous = await resumeExpenseStage(context, proof, file, digest, selected);
          if (previous) {
            captureNewItem(previous);
            return previous.localKey;
          }
        }
        var staged, committed = false;
        var firstSaveDigest = proof && await proof(expenseId, key);
        assertExperienceCurrent(context);
        assertExpenseSelection(context, selected);
        queueUnderLock(context, { expenseId:expenseId, receiptLocalKey:key, firstSaveDigest:firstSaveDigest }, null, function (item) {
          staged = item;
          if (captureNewItem) captureNewItem(item);
        });
        if (!staged) throw new Error('RECEIPT_EXPENSE_CHANGED');
        try {
          return await writeLocalReceipt(context, key, file, expenseId, digest, function () { committed = true; }, false, selected);
        } catch (error) {
          // A failed open or aborted transaction never stored bytes. Only
          // release our exact, unchanged reservation under the same lock.
          if (!committed && experienceIsCurrent(context)) {
            var items = receiptCleanupItems(context.userId);
            var index = items.findIndex(entry => JSON.stringify(entry) === JSON.stringify(staged));
            if (index !== -1 && !anotherPendingSaveReferences(context, items, items[index])) {
              items.splice(index, 1);
              saveJournal(context.userId, items);
              if (captureNewItem) captureNewItem(null);
            }
          }
          throw error;
        }
      });
    }
    async function writeLocalReceipt(context, key, file, expenseId, contentDigest, didStore, insertOnly, selected) {
      assertExperienceCurrent(context);
      var database = await receiptDatabase();
      try {
        assertExperienceCurrent(context);
        assertExpenseSelection(context, selected);
        await new Promise(function (resolve, reject) {
          var transaction = database.transaction('files', 'readwrite');
          requireJournalEpoch(context.userId);
          var files = transaction.objectStore('files');
          var row = { blob: file, name: file.name || ('receipt-' + expenseId), type: file.type || 'application/octet-stream', size: file.size || 0, savedAt: Date.now(), contentDigest: contentDigest };
          if (insertOnly) files.add(row, key);
          else files.put(row, key);
          transaction.oncomplete = resolve;
          transaction.onabort = function () { reject(transaction.error || new Error('RECEIPT_LOCAL_SAVE_FAILED')); };
        });
        if (didStore) didStore();
        assertExperienceCurrent(context); return key;
      } finally { database.close(); }
    }
    async function getLocalReceipt(key, existingOnly) {
      if (!key) return null;
      var database = await receiptDatabase(existingOnly);
      try {
        return await new Promise(function (resolve, reject) {
          var request = database.transaction('files').objectStore('files').get(key);
          request.onsuccess = function () { resolve(request.result || null); };
          request.onerror = function () { reject(request.error); };
        });
      } finally { database.close(); }
    }
    async function deleteLocalReceipt(key, context, canDelete) {
      if (!key) return;
      context = context || experienceContext();
      var database = await receiptDatabase();
      try {
        assertExperienceCurrent(context);
        await new Promise(function (resolve, reject) {
          var transaction = database.transaction('files', 'readwrite', { durability: 'strict' });
          var files = transaction.objectStore('files');
          // A previous transaction may have committed before its journal write.
          // Check existence in the same transaction so retries do not delete twice.
          var existing = files.get(key);
          transaction.oncomplete = resolve;
          transaction.onabort = function () { reject(transaction.error || new Error('RECEIPT_LOCAL_DELETE_FAILED')); };
          existing.onsuccess = function () {
            try {
              assertExperienceCurrent(context);
              if (canDelete && !canDelete(existing.result)) throw new Error('RECEIPT_REFERENCE_CHANGED');
              if (existing.result !== undefined) files.delete(key);
            } catch (error) { transaction.abort(); reject(error); }
          };
        });
      } finally { database.close(); }
    }
    function waitReceiptRetry(delay) { return new Promise(function (resolve) { setTimeout(resolve, delay); }); }
    async function privateStorageAccess() {
      var context = experienceContext(); assertExperienceCurrent(context);
      if (!cloud) throw new Error('STORAGE_CLOUD_UNAVAILABLE');
      if (cloud.getPrivateStorageSession) {
        var access = await cloud.getPrivateStorageSession();
        assertExperienceCurrent(context);
        if (owned && String(access.session?.user?.id || '') !== context.userId) throw new Error('AUTH_CONTEXT_CHANGED');
        return access;
      }
      if (owned) throw new Error('STORAGE_CLOUD_UNAVAILABLE');
      var client = await cloud.getClient();
      var session = await cloud.getSession();
      assertExperienceCurrent(context);
      if (!session || !session.user) throw new Error('STORAGE_SIGN_IN_REQUIRED');
      return { client: client, session: session };
    }
    // Only an acknowledged upload followed by a durable promotion intent can
    // resume the association. A path reservation alone is not evidence of success.
    function confirmedPromotion(context, expense, path, digest) {
      var items = receiptCleanupItems(context.userId);
      var source = receiptCleanupForExpense(context, items, expense.id, '', expense.receiptLocalKey);
      var destination = receiptCleanupForExpense(context, items, expense.id, path, '');
      var save = source?.pendingSave, proof = source?.retirement;
      return !!digest && source?.persistenceUncertain === true &&
        save?.expenseId === expense.id && save.inline === false && save.receiptPath === path &&
        save.localKey === '' && save.previousPath === (expense.receiptPath || '') &&
        proof?.operation === 'promotion' && proof.expenseId === String(expense.id) &&
        proof.path === path && proof.contentDigest === digest &&
        destination?.uploadForLocalKey === expense.receiptLocalKey && !destination.pendingSave &&
        ownsReceipt(context, { id:expense.id, receiptPath:path }, 'receiptPath') &&
        !!matchingPendingReceiptSave(context, items, source);
    }
    async function storePrivateReceipt(file, expenseId, context, pendingKey, attemptNonce, fallbackLocalKey, binding, promotion) {
      context = context || experienceContext(); assertExperienceCurrent(context);
      if (!file) throw new Error('RECEIPT_FILE_REQUIRED');
      if (sharedReceipt(context)) await verifySharedReceiptWriter(context);
      var access = await privateStorageAccess();
      assertExperienceCurrent(context);
      if (context.userId !== String(access.session.user.id)) throw new Error('AUTH_CONTEXT_CHANGED');
      var path = pendingKey ? await pendingUploadPath(context, expenseId, file.name, pendingKey) : receiptPath(expenseId, file.name, access.session.user.id, attemptNonce);
      assertExperienceCurrent(context);
      if (pendingKey) assertCanonicalReceipt(context, { id: expenseId, receiptLocalKey: pendingKey }, 'receiptLocalKey', binding);
      if (promotion) {
        var reserved = await withJournal(context, function () {
          if (confirmedPromotion(context, promotion.expense, path, promotion.digest)) return false;
          var fresh = false;
          queueUnderLock(context, { expenseId:expenseId, receiptPath:path }, pendingKey, function () { fresh = true; });
          if (!fresh) throw new Error('RECEIPT_UPLOAD_UNCONFIRMED');
          return true;
        });
        assertExperienceCurrent(context);
        if (!reserved) return path;
      } else await queueReceiptCleanup(context, { expenseId:expenseId, receiptPath:path }, pendingKey || fallbackLocalKey);
      if (sharedReceipt(context)) await verifySharedReceiptWriter(context);
      assertExperienceCurrent(context);
      if (pendingKey) assertCanonicalReceipt(context, { id:expenseId, receiptLocalKey:pendingKey }, 'receiptLocalKey', binding);
      if (access.session.expires_at && Number(access.session.expires_at) * 1000 <= Date.now()) throw new Error('STORAGE_SIGN_IN_REQUIRED');
      var bucket = access.client.storage.from((window.TRAVELMATE_SUPABASE || {}).documentBucket || 'travel-documents');
      requireJournalEpoch(context.userId);
      var result = await bucket.upload(path, file, { cacheControl: '3600', upsert: false, contentType: 'application/octet-stream' });
      if (promotion && !result.error && !experienceIsCurrent(context)) await deps.waitForReceiptProjection?.();
      assertExperienceCurrent(context);
      if (result.error) {
        if (!(pendingKey || attemptNonce) || String(result.error.statusCode || result.error.status) !== '409') throw result.error;
        var existing = await bucket.download(path);
        assertExperienceCurrent(context);
        if (existing.error || !existing.data || !await sameBytes(existing.data, file)) throw result.error;
        assertExperienceCurrent(context);
      }
      return path;
    }
    async function storePrivateReceiptWithRetry(file, expenseId, pendingKey, submission) {
      var context = experienceContext();
      var nonce;
      if (!pendingKey) {
        if (submission) {
          // Retry one form submission at its original path. A separate edit
          // keeps a separate identity even when the file bytes are identical.
          if (!submission.receiptUploadNonce) submission.receiptUploadNonce = receiptNonce();
          nonce = submission.receiptUploadNonce;
        } else {
          // An inline migration survives reload through its immutable input.
          nonce = await receiptFileNonce(context, expenseId, file);
        }
      }
      for (var attempt = 0; ; attempt += 1) {
        assertExperienceCurrent(context);
        try { return await storePrivateReceipt(file, expenseId, context, pendingKey, nonce, submission && receiptLocalKey(expenseId) + ':' + nonce); }
        catch (error) {
          if (attempt === 2 || /RECEIPT_JOURNAL_|TRIP_EDIT_FORBIDDEN|RECEIPT_WRITE_AUTHORITY_UNAVAILABLE|AUTH_CONTEXT_CHANGED|SIGN_IN_REQUIRED|MFA_REQUIRED|CLOUD_UNAVAILABLE|RECEIPT_OWNER_MISMATCH|RECEIPT_UPLOAD_IDENTITY_MISMATCH/.test(String(error && (error.code || error.message) || ''))) throw error;
          await waitReceiptRetry(350 * (attempt + 1));
        }
      }
    }
    async function sameBytes(left, right) {
      if (left.size !== right.size) return false;
      var buffers = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]);
      var a = new Uint8Array(buffers[0]), b = new Uint8Array(buffers[1]);
      return a.every(function (value, index) { return value === b[index]; });
    }
    // A key may stay the same while the owner projection changes its byte commitment.
    function ownerDigestBinding(expense) {
      return owned && !shared ? { present:'receiptContentDigest' in expense, value:expense.receiptContentDigest } : null;
    }
    function assertCanonicalReceipt(context, expense, field, binding) {
      if (!owned) return;
      var matches = (ownedTrip(context).expenses || []).filter(function (row) { return String(row.id) === String(expense.id); });
      if (matches.length !== 1 || matches[0][field] !== expense[field]) throw new Error('RECEIPT_OWNER_MISMATCH');
      if (binding && (binding.present !== ('receiptContentDigest' in matches[0]) ||
          binding.value !== matches[0].receiptContentDigest)) throw new Error('RECEIPT_ACCESS_UNVERIFIED');
    }
    async function authorizeCachedReceipt(context) {
      if (!context.userId || !cloud?.getPrivateStorageSession) throw new Error('RECEIPT_ACCESS_UNVERIFIED');
      var access = await privateStorageAccess();
      assertExperienceCurrent(context);
      if (String(access.session?.user?.id || '') !== context.userId) throw new Error('AUTH_CONTEXT_CHANGED');
    }
    async function readConflictReceipt(expense, scope) {
      var context=experienceContext();
      assertExperienceCurrent(context);
      if (context.userId!==scope.actor || String(context.trip.id)!==scope.tripId ||
          !owned || shared || !expense?.receiptPending || expense.receiptPath || expense.receiptData ||
          !ownsReceipt(context,expense,'receiptLocalKey'))
        throw new Error('RECEIPT_ACCESS_UNVERIFIED');
      var record=await getLocalReceipt(expense.receiptLocalKey,true);
      assertExperienceCurrent(context);
      if (!record?.blob || !/^[a-f0-9]{64}$/.test(record.contentDigest || '') ||
          record.name!==expense.receiptName || record.blob.size!==expense.receiptSize ||
          record.blob.type!==expense.receiptType)
        throw new Error('RECEIPT_ACCESS_UNVERIFIED');
      var digest=await receiptContentDigest(record.blob);
      assertExperienceCurrent(context);
      if (digest!==record.contentDigest ||
          expense.receiptContentDigest!=null && digest!==expense.receiptContentDigest) throw new Error('RECEIPT_ACCESS_UNVERIFIED');
      return Object.freeze({name:record.name || 'קבלה מקומית',digest:digest});
    }


    // Only the exact interrupted A -> B supersession can be inspected. Neither
    // choosing a version nor publishing its local mirrors is a cleanup ACK.
    readConflictReceipt.withPair = function (scope, frame, expected, consume, acquire) {
      var context=experienceContext(), user=scope.actor;
      return withJournal(context,async function () {
        function check() {
          assertExperienceCurrent(context);
          if (!sharedJournal || context.userId!==user || context.trip.ownerId!==user ||
              context.trip.id!==scope.tripId) throw new Error('AUTH_CONTEXT_CHANGED');
          requireJournalEpoch(user);
          return localStorage.getItem(receiptCleanupKey(user));
        }
        var bytes=check(), items=receiptCleanupItems(user), id=frame.expenseId;
        var keys=frame.versions.map(function (expense) { return expense.receiptLocalKey; });
        var relevant=items.filter(function (item) {
          if (!item || item.userId!==user) throw new Error('RECEIPT_CLEANUP_INVALID');
          return item.tripId===scope.tripId && [item.expenseId,item.pendingSave?.expenseId,item.retirement?.expenseId].includes(id) ||
            [item.localKey,item.pendingSave?.localKey,item.retirement?.replacementKey,item.uploadForLocalKey].some(function(k){return keys.includes(k);});
        });
        function fail() { throw new Error('RECEIPT_RECOVERY_INTENT_CHANGED'); }
        if (expected!=null && expected!==bytes) fail();
        if (frame.confirmed) {
          // Only a replacement that the existing owned form could write.
          var fields=['id','amount','currency','category','date','note','receiptName','receiptType',
            'receiptSize','receiptPath','receiptPending','receiptLocalKey','receiptContentDigest'];
          frame.versions.forEach(function(e){
            if (e.id!==id || !/^[a-z0-9_-]{1,128}$/i.test(id) || e.receiptPending!==true ||
                e.receiptPath!=='' || typeof e.receiptName!=='string' || !e.receiptName ||
                typeof e.currency!=='string' || typeof e.date!=='string' ||
                Object.keys(e).some(function(k){return !fields.includes(k);})) fail();
            validateOwnedExpense(e,{size:e.receiptSize,type:e.receiptType});
          });
        }
        // After an acknowledged save the old local PDF can also have one
        // unfulfilled upload reservation. It is not a third version or an ACK.
        if (frame.confirmed && relevant.length===3) {
          var prior=frame.versions[1], prefix=receiptLocalKey(id)+':';
          if (typeof keys[1]!=='string' || !keys[1].startsWith(prefix)) fail();
          var nonce=keys[1].slice(prefix.length);
          if (!/^[a-f0-9]{32}$/.test(nonce)) fail();
          var reservation=relevant.find(function(item){return item.uploadForLocalKey===keys[1];});
          if (!validReceiptCleanup(reservation,context) || reservation.expenseId!==id ||
              reservation.retireAfterRevision!==frame.base.cloudRevision || reservation.localKey!=='' ||
              reservation.path!==receiptPath(id,prior.receiptName,user,nonce) ||
              Object.keys(reservation).some(function(k){
                return !['userId','ownerId','tripId','expenseId','retireAfterRevision','localKey','path','uploadForLocalKey'].includes(k);
              })) fail();
          // Exclude only from pair classification. Retain and compare the full
          // journal bytes under lock, including the reserved upload.
          relevant=relevant.filter(function(item){return item!==reservation;});
        }
        if (relevant.length!==2 ||
            !relevant.every(function(item) {
              return validReceiptCleanup(item,context) && item.expenseId===id && item.path==='' && !item.uploadForLocalKey &&
                item.persistenceUncertain===true && item.retireAfterRevision===frame.base.cloudRevision;
            })) fail();
        var before=relevant.find(function (x){return x.localKey===keys[1];});
        var after=relevant.find(function (x){return x.localKey===keys[0];});
        var pending=before?.pendingSave, link=before?.retirement;
        if (!after || after.pendingSave || after.retirement || pending?.expenseId!==id ||
            pending.localKey!==keys[0] || pending.receiptPath!=='' || pending.previousPath!=='' || pending.inline!==false ||
            link?.operation!=='supersession' || link.expenseId!==id || link.replacementKey!==keys[0] || link.path) fail();
        var timer,receipts;
        try {
          receipts=await Promise.race([
            Promise.all(frame.versions.map(function(row){return readConflictReceipt(row,scope);})),
            new Promise(function(_,reject){timer=setTimeout(function(){reject(new Error('RECEIPT_READ_TIMEOUT'));},10000);})
          ]);
        } finally { clearTimeout(timer); }
        if (check()!==bytes || link.previousDigest!==receipts[1].digest || link.contentDigest!==receipts[0].digest) fail();
        // Synchronous publication only. Never acquire a projection lock or call
        // an RPC under this journal lock. The receipt service owns all cleanup.
        return consume(receipts,bytes);
      },acquire);
    };
    Object.freeze(readConflictReceipt);

    async function receiptBlob(expense) {
      var context = experienceContext(); assertExperienceCurrent(context);
      if (shared) await verifySharedReceiptWriter(context);
      if (expense && expense.receiptLocalKey) {
        if (owned && !ownsReceipt(context, expense, 'receiptLocalKey')) throw new Error('RECEIPT_OWNER_MISMATCH');
        var binding = ownerDigestBinding(expense);
        assertCanonicalReceipt(context, expense, 'receiptLocalKey', binding);
        await authorizeCachedReceipt(context);
        assertCanonicalReceipt(context, expense, 'receiptLocalKey', binding);
        var local = await getLocalReceipt(expense.receiptLocalKey);
        assertExperienceCurrent(context);
        if (local && local.blob) {
          if (hasOwnerReceiptDigest(expense, local)) await verifiedOwnerReceiptDigest(context, expense, local);
          await authorizeCachedReceipt(context);
          if (shared) await verifySharedReceiptWriter(context);
          assertCanonicalReceipt(context, expense, 'receiptLocalKey', binding);
          return local.blob;
        }
      }
      // A pending replacement retains the old remote path for recovery only.
      if (expense && expense.receiptPath && !expense.receiptPending && cloud) {
        if (owned && !ownsReceipt(context, expense, 'receiptPath')) throw new Error('RECEIPT_OWNER_MISMATCH');
        assertCanonicalReceipt(context, expense, 'receiptPath');
        var access = await privateStorageAccess();
        assertExperienceCurrent(context);
        assertCanonicalReceipt(context, expense, 'receiptPath');
        var result = await access.client.storage.from((window.TRAVELMATE_SUPABASE || {}).documentBucket || 'travel-documents').download(expense.receiptPath);
        assertExperienceCurrent(context);
        assertCanonicalReceipt(context, expense, 'receiptPath');
        if (result.error) throw result.error;
        // Authorization can change while the storage response is pending.
        await privateStorageAccess();
        if (shared) await verifySharedReceiptWriter(context);
        assertExperienceCurrent(context);
        assertCanonicalReceipt(context, expense, 'receiptPath');
        return result.data;
      }
      if (!owned && expense && /^data:/i.test(expense.receiptData || '')) {
        await authorizeCachedReceipt(context);
        var inline = await fetch(expense.receiptData).then(function (response) { return response.blob(); });
        await authorizeCachedReceipt(context);
        return inline;
      }
      return null;
    }
    async function localReplacementProof(context, expense, nextKey) {
      if (!owned || context.userId !== context.trip.ownerId || !nextKey || nextKey === expense.receiptLocalKey ||
          !ownsReceipt(context, expense, 'receiptLocalKey') ||
          !ownsReceipt(context, { id: expense.id, receiptLocalKey: nextKey }, 'receiptLocalKey')) return null;
      try {
        var previous = await getLocalReceipt(expense.receiptLocalKey);
        var next = await getLocalReceipt(nextKey);
        if (!previous?.blob || !next?.blob || !previous.contentDigest || !next.contentDigest ||
            await receiptContentDigest(previous.blob) !== previous.contentDigest ||
            await receiptContentDigest(next.blob) !== next.contentDigest) return null;
        return { operation: 'supersession', expenseId: String(expense.id), previousDigest: previous.contentDigest,
          replacementKey: nextKey, contentDigest: next.contentDigest };
      } catch (error) {
        // Saving a replacement is still possible; retain the earlier local copy.
        return null;
      } finally { assertExperienceCurrent(context); }
    }
    function pendingReceiptSave(context, expense, path, inline, localKey, promotionDigest, replacement) {
      return withJournal(context, function () {
        return pendingUnderLock(context, expense, path, inline, localKey, promotionDigest, replacement);
      });
    }
    function pendingUnderLock(context, expense, path, inline, localKey, promotionDigest, replacement) {
      var items = receiptCleanupItems(context.userId);
      var intent = receiptCleanupForExpense(context, items, expense.id,
        inline ? path : expense.receiptLocalKey ? '' : expense.receiptPath, expense.receiptLocalKey);
      // A shared receipt may belong to another uploader. Track acceptance on
      // our replacement intent; never grant cleanup rights over that old path.
      if (!intent && !inline) intent = receiptCleanupForExpense(context, items, expense.id, localKey ? '' : path, localKey);
      if (!intent) throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
      var nextIntent = { expenseId: expense.id, receiptPath: path, localKey: localKey || '', previousPath: expense.receiptPath || '', inline: !!inline };
      if (intent.pendingSave && JSON.stringify(intent.pendingSave) !== JSON.stringify(nextIntent))
        throw new Error('RECEIPT_EXPENSE_CHANGED');
      if (promotionDigest) {
        if (!expense.receiptLocalKey || intent.localKey !== expense.receiptLocalKey ||
            !ownsReceipt(context, { id: expense.id, receiptPath: path }, 'receiptPath'))
          throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
        intent.retirement = { operation: 'promotion', expenseId: String(expense.id), path: path, contentDigest: promotionDigest };
        if (owned && !shared && context.userId === context.trip.ownerId) {
          var chain = [], visited = new Set([intent.localKey]), key = intent.localKey, digest = promotionDigest;
          var revision = intent.retireAfterRevision;
          while (Number.isSafeInteger(revision) && revision >= 0) {
            var links = items.filter(function (prior) {
              return validReceiptCleanup(prior,context) && prior.retirement?.operation === 'supersession' &&
                prior.retirement.expenseId === String(expense.id) && prior.retirement.replacementKey === key;
            });
            if (links.length !== 1) break;
            var prior = links[0], proof = prior.retirement;
            if (visited.has(prior.localKey)) { chain = []; break; }
            if (prior.pendingSave || prior.persistenceUncertain || prior.path || proof.path || proof.contentDigest !== digest ||
                !ownsReceipt(context,{id:expense.id,receiptLocalKey:prior.localKey},'receiptLocalKey') ||
                !/^[a-f0-9]{64}$/.test(proof.previousDigest) || !Number.isSafeInteger(prior.retireAfterRevision) ||
                prior.retireAfterRevision < 0) break;
            visited.add(prior.localKey);chain.push(prior);
            key = prior.localKey;digest = proof.previousDigest;revision = Math.max(revision,prior.retireAfterRevision);
          }
          // The normal retirement path still verifies the terminal bytes, ACK and both local projections.
          chain.forEach(function (prior) {
            prior.retireAfterRevision = revision;
            Object.assign(prior.retirement,{replacementKey:intent.localKey,contentDigest:promotionDigest,path:path});
          });
        }
      }
      if (replacement && intent.localKey === expense.receiptLocalKey) intent.retirement = replacement;
      intent.persistenceUncertain = true;
      intent.pendingSave = nextIntent;
      var previous = receiptCleanupForExpense(context, items, expense.id, expense.receiptPath, '');
      if (previous && !previous.pendingSave) previous.persistenceUncertain = true;
      saveJournal(context.userId, items);
      return intent;
    }
    function anotherPendingSaveReferences(context, items, record) {
      return items.some(function (item) {
        var pending = item.pendingSave;
        return item !== record && pending && validReceiptCleanup(item, context) &&
          (record.path ? pending.receiptPath === record.path || pending.previousPath === record.path :
            pending.localKey === record.localKey);
      });
    }
    function matchingPendingReceiptSave(context, items, expected) {
      var save = expected.pendingSave;
      var source = receiptCleanupForExpense(context, items, save.expenseId, expected.path, expected.localKey);
      var field = expected.path ? 'receiptPath' : 'receiptLocalKey';
      var localOwner = owned ? context.userId : String(context.trip.ownerId || context.userId);
      if (!source || !ownsReceipt(context, { id:save.expenseId, [field]:expected.path || expected.localKey }, field, localOwner) ||
          anotherPendingSaveReferences(context, items, source)) return null;
      var matches = items.filter(function (item) {
        if (!validReceiptCleanup(item, context)) return false;
        var pending = item.pendingSave;
        return sameCleanupResource(item, expected.path, expected.localKey) ||
          pending && String(pending.expenseId) === String(save.expenseId) &&
          pending.receiptPath === save.receiptPath && (pending.localKey || '') === (save.localKey || '');
      });
      return matches.length === 1 && JSON.stringify(matches[0]) === JSON.stringify(expected) ? matches[0] : null;
    }
    function receiptSaveCompletion(context, expense, expected, items) {
      items = items || receiptCleanupItems(context.userId);
      if (expected && !matchingPendingReceiptSave(context, items, expected)) return null;
      var path = expense.receiptLocalKey ? '' : expense.receiptPath;
      return {
        intent:expected,
        expenseId:expense.id,
        path:path,
        localKey:expense.receiptLocalKey,
        previous:expected && receiptCleanupForExpense(context, items, expense.id, expected.pendingSave.previousPath, ''),
        destination:receiptCleanupForExpense(context, items, expense.id, path, expense.receiptLocalKey)
      };
    }
    function completePendingReceiptSave(context, completion) {
      if (!completion) return false;
      return withJournal(context, function () { return completeUnderLock(context, completion); });
    }
    function completeUnderLock(context, completion) {
      if (!completion || !experienceIsCurrent(context)) return false;
      var items = receiptCleanupItems(context.userId);
      var intent = completion.intent && matchingPendingReceiptSave(context, items, completion.intent);
      if (completion.intent && !intent) return false;
      var previous = matchingCleanup(completion.previous);
      var destination = matchingCleanup(completion.destination);
      if (intent) {
        delete intent.pendingSave;
        intent.persistenceUncertain = false;
        if (!intent.retirement && sameCleanupResource(intent, completion.path, completion.localKey)) destination = intent;
      }
      if (previous && anotherPendingSaveReferences(context, items, previous)) previous = null;
      if (destination && anotherPendingSaveReferences(context, items, destination)) destination = null;
      if (previous) previous.persistenceUncertain = false;
      if (destination) items.splice(items.indexOf(destination), 1);
      if (intent || previous || destination) saveJournal(context.userId, items);
      return true;

      function matchingCleanup(expected) {
        if (!expected || expected.pendingSave || expected.retirement) return null;
        var record = receiptCleanupForExpense(context, items, completion.expenseId, expected.path, expected.localKey);
        return record && JSON.stringify(record) === JSON.stringify(expected) ? record : null;
      }
    }
    // The journal lock has been released before admission or retry. Revalidate the
    // same source, destination and file under the projection lock without
    // nesting locks. A changed record cannot authorize a write or cleanup.
    function pendingReceiptGuard(context, expense, completion) {
      if (!sharedJournal || !ownerOnly || shared) return null;
      var snapshot = JSON.stringify(completion);
      var source = completion.intent, target = completion.destination;
      var localKey = expense.receiptPending ? expense.receiptLocalKey : source.localKey;
      var proof = source.retirement;
      function verifyIntent() {
        assertExperienceCurrent(context);
        var items = requireJournalEpoch(context.userId);
        if (JSON.stringify(receiptSaveCompletion(context, expense, source, items)) !== snapshot)
          throw new Error('RECEIPT_EXPENSE_CHANGED');
      }
      return async function () {
        verifyIntent();
        // The prior receipt may belong to another uploader. In that case
        // the exact reserved destination also carries our own pending intent.
        var combined = expense.receiptPending && target?.localKey === source.localKey &&
          JSON.stringify(target) === JSON.stringify(source);
        if (!target?.persistenceUncertain || target.pendingSave && !combined || target.retirement ||
            !ownsReceipt(context, { id:expense.id, receiptLocalKey:localKey }, 'receiptLocalKey') ||
            typeof expense.receiptContentDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expense.receiptContentDigest))
          throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
        if (expense.receiptPending) {
          if (target.localKey !== localKey || proof && (proof.operation !== 'supersession' ||
              proof.replacementKey !== localKey || proof.contentDigest !== expense.receiptContentDigest))
            throw new Error('RECEIPT_EXPENSE_CHANGED');
        } else if (proof?.operation !== 'promotion' || proof.path !== expense.receiptPath ||
            proof.contentDigest !== expense.receiptContentDigest || target.uploadForLocalKey !== localKey ||
            !ownsReceipt(context, expense, 'receiptPath')) throw new Error('RECEIPT_ACCESS_UNVERIFIED');
        var local = await getLocalReceipt(localKey, true);
        if (!local?.blob || local.name !== expense.receiptName || local.size !== expense.receiptSize ||
            local.type !== expense.receiptType || local.blob.size !== local.size ||
            expense.receiptPending && local.contentDigest !== expense.receiptContentDigest)
          throw new Error('RECEIPT_ACCESS_UNVERIFIED');
        await verifiedOwnerReceiptDigest(context, expense, local);
        verifyIntent();
      };
    }
    async function retryPendingReceiptSaves(context) {
      if (!experienceIsCurrent(context)) return;
      var items, store = window.TravelMateTripStore;
      try {
        items = await withJournal(context, function () { return receiptCleanupItems(context.userId); });
      } catch (error) { return; }
      var customTrip = !!new URLSearchParams(location.search).get('id');
      for (var item of items) {
        if (!validReceiptCleanup(item, context) || !item.pendingSave) continue;
        try {
          assertExperienceCurrent(context);
          if (sharedReceipt(context)) await verifySharedReceiptWriter(context);
          var current = owned ? ownedTrip(context) : customTrip ? store && store.getTrip(context.trip.id, context.trip.ownerId) : { ownerId: context.trip.ownerId, expenses: JSON.parse(localStorage.getItem(storageKey('expenses')) || 'null') };
          if (!receiptReferencesKnown(current) || String(current.ownerId || '') !== String(context.trip.ownerId || '')) continue;
          // A local recovery selection has its own canonical ACK and retry.
          if (current.syncExpenseRecovery===true) continue;
          var matches = (current.expenses || []).filter(function (entry) { return String(entry.id) === String(item.pendingSave.expenseId); });
          var expense = matches[0];
          if (matches.length !== 1 || expense.receiptPath !== item.pendingSave.receiptPath || (!item.pendingSave.inline && (Boolean(expense.receiptPending) !== Boolean(item.pendingSave.localKey) || String(expense.receiptLocalKey || '') !== String(item.pendingSave.localKey || '')))) continue;
          var destination = expense.receiptLocalKey || expense.receiptPath;
          if (destination && current.expenses.some(function (entry) {
            return entry !== expense && (expense.receiptLocalKey ? entry.receiptLocalKey === destination : entry.receiptPath === destination);
          })) continue;
          var completion = receiptSaveCompletion(context, expense, item);
          if (!completion) continue;
          // saveTripFields may no-op after a partial write. Re-submit the exact
          // current canonical trip through its existing save API to retry both
          // local backup and queue acceptance, without replaying a stale delta.
          if (owned) {
            if (item.pendingSave.inline) continue;
            requireJournalEpoch(context.userId);
            var accepted = await commitExpenseProjection(context, current, current, pendingReceiptGuard(context, expense, completion));
            assertExperienceCurrent(context);
            var ownedPersisted = ownedTrip(context);
            if (!accepted || accepted.syncMutationId !== current.syncMutationId ||
                ownedPersisted.syncMutationId !== accepted.syncMutationId ||
                JSON.stringify(ownedPersisted.expenses) !== JSON.stringify(current.expenses)) continue;
            await completePendingReceiptSave(context, completion);
            continue;
          }
          if (customTrip) {
            if (!store.saveTrip) continue;
            requireJournalEpoch(context.userId);
            var saved = await store.saveTrip(current);
            assertExperienceCurrent(context);
            if (!saved || saved.saved === false || saved.reason) continue;
            var persisted = store.getTrip(context.trip.id, context.trip.ownerId);
            if (!persisted || JSON.stringify(persisted.expenses) !== JSON.stringify(current.expenses)) continue;
            assertExperienceCurrent(context);
            restoreReceiptState(context, state.expenses);
          }
          if (item.pendingSave.inline) {
            if (!matchingPendingReceiptSave(context, receiptCleanupItems(context.userId), item)) continue;
            state.expenses = state.expenses.map(function (entry) { if (String(entry.id) !== String(expense.id) || entry.receiptPath !== expense.receiptPath) return entry; var copy = Object.assign({}, entry); delete copy.receiptData; return copy; });
            localStorage.setItem(storageKey('expenses'), JSON.stringify(state.expenses));
          }
          await completePendingReceiptSave(context, completion);
        } catch (error) { /* Keep original bytes and retry intent on any uncertainty. */ }
      }
    }
    async function migrateInlineReceipts() {
      var context = experienceContext(); if (!experienceIsCurrent(context)) return;
      try { requireJournalEpoch(context.userId); } catch (error) { return; }
      work.count += 1;
      try {
        await retryPendingReceiptSaves(context);
        assertExperienceCurrent(context);
        var expenses = JSON.parse(JSON.stringify(owned ? ownedTrip(context).expenses || [] : state.expenses));
        for (var index = 0; index < expenses.length; index += 1) {
          var expense = expenses[index];
          if (!expense.receiptData || expense.receiptPath) continue;
          try {
            if (sharedReceipt(context)) await verifySharedReceiptWriter(context);
            var blob = await fetch(expense.receiptData).then(function (response) { return response.blob(); });
            assertExperienceCurrent(context);
            var file = new File([blob], expense.receiptName || ('receipt-' + expense.id), { type: expense.receiptType || blob.type || 'application/octet-stream' });
            var path = await storePrivateReceiptWithRetry(file, expense.id);
            requireJournalEpoch(context.userId);
            // Preserve every not-yet-accepted inline byte before canonical
            // sanitization can remove it from state, including partial saves.
            localStorage.setItem(storageKey('expenses'), JSON.stringify(state.expenses));
            var pending = await pendingReceiptSave(context, expense, path, true), completion;
            var next = Object.assign({}, expense, { receiptPath:path, receiptContentDigest:await receiptContentDigest(file) }); delete next.receiptData;
            assertExperienceCurrent(context);
            await persistReceiptExpense(context, next, expense, function (items) {
              completion = receiptSaveCompletion(context, next, pending, items);
            });
            assertExperienceCurrent(context);
            if (!completion || !matchingPendingReceiptSave(context, receiptCleanupItems(context.userId), pending)) continue;
            state.expenses = state.expenses.map(function (entry) { if (String(entry.id) !== String(expense.id)) return entry; var copy = Object.assign({}, entry); delete copy.receiptData; return copy; });
            localStorage.setItem(storageKey('expenses'), JSON.stringify(state.expenses));
            await completePendingReceiptSave(context, completion);
            renderExpenseList();
            if (owned) break;
          } catch (error) { if (!experienceIsCurrent(context)) return; console.warn('TravelMate receipt migration deferred', error); }
        }
      } finally { work.count -= 1; flushReceiptCleanup(); }
    }
    async function syncPendingReceipts() {
      if (work.syncing || owned && work.count) return;
      var context = experienceContext(); if (!experienceIsCurrent(context)) { releaseWork(); return; }
      try { requireJournalEpoch(context.userId); } catch (error) { releaseWork(); return; }
      holdWork();
      work.syncing = true;
      work.count += 1;
      try {
        await retryPendingReceiptSaves(context);
        assertExperienceCurrent(context);
        var expenses = JSON.parse(JSON.stringify(owned ? ownedTrip(context).expenses || [] : state.expenses));
        for (var index = 0; index < expenses.length; index += 1) {
          var expense = expenses[index];
          if (!expense.receiptPending || !expense.receiptLocalKey) continue;
          try {
            if (sharedReceipt(context)) await verifySharedReceiptWriter(context);
            if (owned && !ownsReceipt(context, expense, 'receiptLocalKey')) continue;
            if (owned && !shared && deps.replacingReceipt?.(expense)) continue;
            if (owned && ownedTrip(context).syncStatus !== 'synced') break;
            // Selecting backup A does not authorize replacing its unresolved
            // A -> B journal entry with a new upload. Defer before staging
            // anything; both archived bytes and the exact intent stay protected.
            if (owned && !shared && cloud?.isConflictRecoveryReceiptProtected?.(
                context.userId,context.trip.ownerId,String(context.trip.id),'',expense.receiptLocalKey)) {
              var deferred=await withJournal(context,function(){
                return receiptCleanupItems(context.userId).some(function(item){
                  return item.localKey===expense.receiptLocalKey && item.pendingSave &&
                    item.pendingSave.localKey && item.pendingSave.localKey!==expense.receiptLocalKey;
                });
              });
              if (deferred) continue;
            }
            if (owned) {
              await authorizeCachedReceipt(context);
              assertCanonicalReceipt(context, expense, 'receiptLocalKey');
            }
            var local = await getLocalReceipt(expense.receiptLocalKey); if (!local || !local.blob) continue;
            assertExperienceCurrent(context);
            var contentDigest = hasOwnerReceiptDigest(expense, local) ?
              await verifiedOwnerReceiptDigest(context, expense, local) : null;
            if (owned) {
              var latest = ownedTrip(context);
              if (latest.syncStatus !== 'synced' || !latest.expenses.some(function (row) { return JSON.stringify(row) === JSON.stringify(expense); })) continue;
            }
            await queueReceiptCleanup(context, { expenseId:expense.id, receiptLocalKey:expense.receiptLocalKey });
            if (expense.receiptPath && (!owned || ownsReceipt(context, expense, 'receiptPath'))) await queueReceiptCleanup(context, { expenseId:expense.id, receiptPath:expense.receiptPath });
            var file = new File([local.blob], local.name || expense.receiptName || ('receipt-' + expense.id), { type: local.type || expense.receiptType || 'application/octet-stream' });
            var promotion = owned && !shared;
            if (promotion && !contentDigest) contentDigest = await receiptContentDigest(local.blob);
            var path = owned ? await storePrivateReceipt(file, expense.id, context, expense.receiptLocalKey, null, null,
              ownerDigestBinding(expense), promotion && { expense:expense, digest:contentDigest }) :
              await storePrivateReceiptWithRetry(file, expense.id, expense.receiptLocalKey);
            if (contentDigest === null) contentDigest = await receiptContentDigest(local.blob);
            assertExperienceCurrent(context);
            if (promotion) assertCanonicalReceipt(context, expense, 'receiptLocalKey', ownerDigestBinding(expense));
            var pending = await pendingReceiptSave(context, expense, path, false, '', contentDigest), completion;
            if (promotion) {
              // If a trip write won the race, leave the confirmed promotion in
              // the journal until its ACK. Rebase only receipt fields on the current expense.
              var head = ownedTrip(context);
              if (head.syncStatus !== 'synced') break;
              assertCanonicalReceipt(context, expense, 'receiptLocalKey', ownerDigestBinding(expense));
              var live = head.expenses.find(function (row) { return row.id === expense.id; });
              if (!live?.receiptPending || ['receiptPath','receiptName','receiptType','receiptSize'].some(function (field) {
                return live[field] !== expense[field];
              })) throw new Error('RECEIPT_EXPENSE_CHANGED');
              expense = live;
            }
            var next = Object.assign({}, expense, { receiptPath:path, receiptPending:false, receiptContentDigest:contentDigest }); delete next.receiptLocalKey;
            await persistReceiptExpense(context, next, expense, function (items) {
              completion = receiptSaveCompletion(context, next, pending, items);
              if (promotion && !completion) throw new Error('RECEIPT_EXPENSE_CHANGED');
              return completion;
            });
            assertExperienceCurrent(context);
            await completePendingReceiptSave(context, completion);
            renderExpenseList();
            if (owned) break;
          } catch (error) { if (!experienceIsCurrent(context)) return; console.warn('TravelMate receipt sync deferred', error && error.message || error); }
        }
      } finally { work.syncing = false; work.count -= 1; flushReceiptCleanup(); }
    }

    function ownedTrip(context) {
      assertExperienceCurrent(context);
      var owner = shared ? String(context.trip.ownerId) : context.userId;
      var rows = cloud.getLocalTripsStrict().filter(function (trip) {
        return String(trip.id) === String(context.trip.id) && String(trip.ownerId || '') === owner;
      });
      if (rows.length !== 1 || String(rows[0].ownerId || '') !== owner || rows[0].deleted || rows[0].deletePending ||
          rows[0].deletedAt || rows[0].deleted_at || rows[0].syncConflict ||
          rows[0].expenses !== undefined && !Array.isArray(rows[0].expenses)) throw new Error('EXPENSE_TRIP_UNAVAILABLE');
      return rows[0];
    }
    function ownsReceipt(context, expense, field, localKeyOwner) {
      var id = String(expense.id), trip = String(context.trip.id), user = context.userId;
      var value = expense[field];
      if (typeof value !== 'string' || !id || /[\/\\]/.test(id)) return false;
      if (field === 'receiptLocalKey') {
        if (shared) {
          var scoped = receiptLocalKey(id) + ':';
          return value.startsWith(scoped) && /^[a-f0-9]{32}$/.test(value.slice(scoped.length));
        }
        var prefix = (localKeyOwner || user) + ':' + trip + ':' + id;
        return value === prefix || value.startsWith(prefix + ':') && /^[a-f0-9]{32}$/.test(value.slice(prefix.length + 1));
      }
      var prefix = receiptDirectory(user) + id + '-';
      return (value.startsWith(prefix) && /^[a-f0-9]{32}\.[a-z0-9]{1,8}$/.test(value.slice(prefix.length))) ||
        !shared && legacyReceiptPath(context, expense);
    }
    function legacyReceiptPath(context, expense) {
      var id = String(expense.id);
      if (!/^[a-z0-9_-]{1,128}$/i.test(id) || typeof expense.receiptPath !== 'string') return false;
      var stem = context.userId + '/receipts/' + encodeURIComponent(String(context.trip.id)).replace(/%/g, '_') + '/' + id + '-' + id + '.';
      return expense.receiptPath.startsWith(stem) && /^[a-z0-9]{1,8}$/.test(expense.receiptPath.slice(stem.length));
    }
    function collaboratorReceipt(context, expense, field) {
      var value = expense[field];
      if (typeof value !== 'string') return false;
      var uploader = value.split(field === 'receiptPath' ? '/' : ':')[0];
      if (!uploader || uploader === context.userId) return false;
      var owner = String(context.trip.ownerId), id = String(context.trip.id);
      if (field === 'receiptPath') {
        var directory = sharedDirectory(uploader, owner, id) + expense.id + '-';
        return value.startsWith(directory) && /^[a-f0-9]{32}\.[a-z0-9]{1,8}$/.test(value.slice(directory.length));
      }
      var key = sharedLocalPrefix(uploader, owner, id) + expense.id + ':';
      return value.startsWith(key) && /^[a-f0-9]{32}$/.test(value.slice(key.length));
    }
    function assertManagedReceiptReferences(context, expense) {
      ['receiptPath', 'receiptLocalKey'].forEach(function (field) {
        if (!expense[field]) return;
        assertCanonicalReceipt(context, expense, field);
        if (!shared && !collaboratorReceipt(context, expense, field) && !ownsReceipt(context, expense, field))
          throw new Error('RECEIPT_OWNER_MISMATCH');
      });
    }
    function retireUnderLock(context, expense) {
      ['receiptPath', 'receiptLocalKey'].forEach(function (field) {
        if (expense[field] && (!owned || ownsReceipt(context, expense, field))) {
          queueUnderLock(context, { expenseId:expense.id, [field]:expense[field] });
        }
      });
    }
    function hasPendingReceiptWork() {
      var context = experienceContext();
      try { requireJournalEpoch(context.userId); } catch (error) { return false; }
      var current = ownedTrip(context);
      return (current.expenses || []).some(function (expense) { return expense.receiptPending && ownsReceipt(context, expense, 'receiptLocalKey'); }) ||
        receiptCleanupItems(context.userId).some(function (item) {
          return validReceiptCleanup(item, context) &&
            (item.pendingSave ? !item.pendingSave.inline : !item.persistenceUncertain && !receiptReferences(current, item));
        });
    }
    function receiptWriteGuard(context, expense, previous, remove, firstStage) {
      if (!sharedJournal || !ownerOnly || shared || !(hasReceipt(expense) || hasReceipt(previous))) return null;
      var incoming = !remove && expense.receiptPending && expense.receiptLocalKey &&
        expense.receiptLocalKey !== previous?.receiptLocalKey;
      var selected = { ...expense };
      return async function () {
        assertExperienceCurrent(context);
        var items = requireJournalEpoch(context.userId);
        if (!incoming) return;
        var entry = receiptCleanupForExpense(context, items, selected.id, '', selected.receiptLocalKey);
        if (!entry || entry.persistenceUncertain !== true || entry.retirement ||
            !firstStage || JSON.stringify(entry) !== firstStage || !previous && !entry.firstSaveDigest ||
            !ownsReceipt(context, selected, 'receiptLocalKey') ||
            typeof selected.receiptContentDigest !== 'string' || !/^[a-f0-9]{64}$/.test(selected.receiptContentDigest))
          throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
        var local = await getLocalReceipt(selected.receiptLocalKey, true);
        if (!local?.blob || local.name !== selected.receiptName || local.size !== selected.receiptSize ||
            local.type !== selected.receiptType || local.blob.size !== local.size ||
            local.contentDigest !== selected.receiptContentDigest ||
            await receiptContentDigest(local.blob) !== selected.receiptContentDigest)
          throw new Error('RECEIPT_ACCESS_UNVERIFIED');
        assertExperienceCurrent(context);
        var current = receiptCleanupForExpense(context, receiptCleanupItems(context.userId), selected.id, '', selected.receiptLocalKey);
        if (JSON.stringify(current) !== JSON.stringify(entry)) throw new Error('RECEIPT_EXPENSE_CHANGED');
      };
    }
    function commitExpenseProjection(context, draft, baseline, guard) {
      return shared ? cloud.commitSharedExpenses(draft, baseline, context.binding) :
        window.TravelMateTripStore.commitOwnedExpenses(draft, baseline,
          guard ? { ...context.binding, verifyExpenseReceipt:guard } : context.binding);
    }
    function hasReceipt(row) {
      return !!(row && (row.receiptPath || row.receiptLocalKey || row.receiptData));
    }
    function commitOwned(context, expense, previous, remove, firstStage, completion) {
      // The lock request, upload or previous admission may have yielded to an older client.
      if (hasReceipt(expense) || hasReceipt(previous)) requireJournalEpoch(context.userId);
      var current = ownedTrip(context);
      var rows = current.expenses || [];
      if (rows.some(function (row) { return !row || row.id == null || row.receiptData; })) throw new Error('EXPENSE_MIGRATION_REQUIRED');
      var matches = rows.filter(function (row) { return String(row.id) === String(expense.id); });
      if (matches.length > 1) throw new Error('RECEIPT_EXPENSE_CHANGED');
      var found = matches[0];
      var equal = function (left, right) { return JSON.stringify(left) === JSON.stringify(right); };
      var guard = completion?.intent ? pendingReceiptGuard(context, expense, completion) :
        receiptWriteGuard(context, expense, previous, remove, firstStage);
      if (!remove && equal(found, expense) || remove && !found) {
        return commitExpenseProjection(context, current, current, guard);
      }
      if (previous ? !equal(found, previous) : !!found) throw new Error('RECEIPT_EXPENSE_CHANGED');
      var next = remove ? rows.filter(function (row) { return row !== found; }) :
        found ? rows.map(function (row) { return row === found ? expense : row; }) : rows.concat(expense);
      var admission = commitExpenseProjection(context, Object.assign({}, current, { expenses: next }), current, guard);
      return admission && typeof admission.then === 'function' ? admission.then(adopt) : adopt(admission);

      function adopt(saved) {
        assertExperienceCurrent(context);
        var persisted = ownedTrip(context);
        if (!saved || saved.ownerId !== current.ownerId || String(saved.id) !== String(current.id) ||
            JSON.stringify(persisted.expenses || []) !== JSON.stringify(next) ||
            JSON.stringify(saved.expenses || []) !== JSON.stringify(next) ||
            saved.syncMutationId !== persisted.syncMutationId) throw new Error('RECEIPT_CANONICAL_SAVE_UNCONFIRMED');
        state.trip = persisted; state.expenses = persisted.expenses || [];
        return saved;
      }
    }
    function validateOwnedExpense(input, file) {
      if (typeof input.date !== 'string' || typeof input.currency !== 'string') throw new Error('INVALID_EXPENSE');
      var day = new Date(input.date + 'T00:00:00Z');
      if (!Number.isFinite(input.amount) || input.amount <= 0 || !/^[A-Z]{3}$/.test(input.currency) ||
          typeof input.category !== 'string' || !input.category.trim() || input.category.length > 500 ||
          typeof input.note !== 'string' || input.note.length > 500 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== input.date)
        throw new Error('INVALID_EXPENSE');
      if (file && (!Number.isFinite(file.size) || file.size <= 0 || file.size > 5 * 1024 * 1024 ||
          !/^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/.test(file.type))) throw new Error('INVALID_RECEIPT_FILE');
    }
    async function finishExpense(context, attempt) {
      assertExperienceCurrent(context);
      // Canonical references still protect a committed file if journal pruning fails.
      try { await completePendingReceiptSave(context, attempt.receiptCompletion); }
      catch (error) { if (!owned && attempt.replacesReceipt) throw error; }
    }
    // A crash can leave the two local files and a staged intent, but no expense change.
    // Only an explicit retry with the same file on the unchanged owner row may reuse it.
    async function resumeLocalReplacement(context, editing, input, file, digest, items, source) {
      var id = editing.id, save = source.pendingSave, proof = source.retirement;
      if (shared || !ownerOnly || !sharedJournal || editing.receiptPath || !editing.receiptPending ||
          context.userId !== context.trip.ownerId || editing.receiptLocalKey !== source.localKey ||
          source.expenseId !== id || source.path !== '' || source.persistenceUncertain !== true || !matchingPendingReceiptSave(context, items, source) ||
          save.expenseId !== id || save.inline !== false || save.receiptPath !== '' || save.previousPath !== '' ||
          proof?.operation !== 'supersession' || proof.expenseId !== id || proof.path ||
          proof.contentDigest !== digest || proof.replacementKey !== save.localKey) return null;
      var target = receiptCleanupForExpense(context, items, id, '', save.localKey);
      if (!target || target.path !== '' || !target.localKey || target === source || target.expenseId !== id || target.pendingSave || target.retirement ||
          target.retireAfterRevision < 0 || !Number.isSafeInteger(target.retireAfterRevision) || source.retireAfterRevision !== target.retireAfterRevision ||
          items.some(function (item) { return item !== source && item.pendingSave?.localKey === save.localKey; })) return null;
      // After a durable pendingSave the original row is still unchanged.
      // Bind the retry to the requested edit, including its new amount.
      if (target.firstSaveDigest) {
        var witness = await newExpenseProof(context, input, file, digest, editing);
        if (target.firstSaveDigest !== await witness(id, target.localKey)) return null;
      } else if (['amount','currency','note','date','category'].some(function (k) { return input[k] !== editing[k]; })) return null;
      var observed = await localReplacementProof(context, editing, save.localKey);
      if (!observed || observed.previousDigest !== proof.previousDigest || observed.contentDigest !== digest ||
          ('receiptContentDigest' in editing && editing.receiptContentDigest !== observed.previousDigest)) return null;
      var staged = await getLocalReceipt(save.localKey, true);
      assertExperienceCurrent(context);
      if (!staged || staged.name !== file.name || staged.type !== file.type || staged.size !== file.size ||
          staged.contentDigest !== digest || JSON.stringify(receiptCleanupItems(context.userId)) !== JSON.stringify(items)) return null;
      var current = ownedTrip(context);
      var backup = receiptTrip(JSON.parse(localStorage.getItem('travelmate-trips-user:' + context.userId)), source.tripId, source.ownerId);
      function unchanged(trip) {
        if (!trip || trip.syncStatus !== 'synced' || trip.syncMutationId || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
            trip.syncConflict || trip.syncExpenseRecovery || trip.cloudRevision !== target.retireAfterRevision ||
            !Array.isArray(trip.expenses) || receiptReferences(trip, target)) return false;
        var rows = trip.expenses.filter(function (row) { return row.id === id || row.receiptLocalKey === source.localKey; });
        return rows.length === 1 && JSON.stringify(rows[0]) === JSON.stringify(editing);
      }
      return unchanged(current) && unchanged(backup) && JSON.stringify(current.expenses) === JSON.stringify(backup.expenses) ? target : null;
    }
    // Keep the destination chosen by this form. A failed save must not
    // convert a different reservation into a valid witness on the next click.
    function captureFileSave(context, attempt, expense, pending, items) {
      var completion = receiptSaveCompletion(context, expense, pending, items);
      if (sharedJournal && ownerOnly && !shared && expense.receiptPending && expense.receiptLocalKey) {
        if (!attempt.stagedReceipt || !completion?.destination) throw new Error('RECEIPT_RECOVERY_INTENT_REQUIRED');
        var target = { ...attempt.stagedReceipt, persistenceUncertain:true };
        if (pending?.localKey === expense.receiptLocalKey) target.pendingSave = pending.pendingSave;
        if (JSON.stringify({ ...completion.destination, persistenceUncertain:true }) !== JSON.stringify(target) ||
            attempt.protectedReceipt && JSON.stringify(completion) !== attempt.protectedReceipt)
          throw new Error('RECEIPT_EXPENSE_CHANGED');
        if (completion.destination.persistenceUncertain === true) attempt.protectedReceipt = JSON.stringify(completion);
      }
      attempt.receiptCompletion = completion;
      return completion;
    }
    async function saveExpense(context, attempt, expenseInput, editing, file) {
      assertExperienceCurrent(context);
      // Capture the submitted values before deferred journal and authorization work.
      var expenseId = attempt.id;
      expenseInput = { ...expenseInput };
      if (editing) editing = { ...editing };
      var retry = attempt.candidate && { ...attempt.candidate };
      if (owned && (typeof expenseId !== 'string' && !Number.isSafeInteger(expenseId) || !/^[a-z0-9_-]{1,128}$/i.test(String(expenseId))))
        throw new Error('INVALID_EXPENSE_ID');
      if (owned && (retry && retry.id !== expenseId || editing && String(editing.id) !== String(expenseId)))
        throw new Error('RECEIPT_EXPENSE_CHANGED');
      var needsReceipt = file || attempt.localKey || attempt.stagedReceipt || hasReceipt(attempt.candidate) || hasReceipt(editing);
      if (needsReceipt) requireJournalEpoch(context.userId);
      if (owned && (attempt.running || work.syncing || work.count)) throw new Error('EXPENSE_SAVE_IN_PROGRESS');
      attempt.running = true;
      holdWork();
      work.count += 1;
      try {
        await retryPendingReceiptSaves(context);
        assertExperienceCurrent(context);
        if (sharedReceipt(context)) await verifySharedReceiptWriter(context);
        if (needsReceipt) requireJournalEpoch(context.userId);
        if (!owned && attempt.candidate) {
          var candidate = attempt.candidate;
          var store = window.TravelMateTripStore;
          var canonical = store && store.getTrip(context.trip.id, context.trip.ownerId);
          var entry = canonical && (canonical.expenses || []).find(function (row) { return String(row.id) === String(candidate.id); });
          if (new URLSearchParams(location.search).get('id') && entry && JSON.stringify(entry) === JSON.stringify(candidate)) {
            // A partial mirror or lost acknowledgement may already contain these exact bytes.
            // Admit the existing mutation before completing the cleanup intent.
            if (hasReceipt(candidate) || hasReceipt(attempt.originalExpense)) requireJournalEpoch(context.userId);
            var ack = await store.saveTrip(canonical);
            assertExperienceCurrent(context);
            var confirmed = store.getTrip(context.trip.id, context.trip.ownerId);
            if (!ack || ack.saved === false || ack.reason || !confirmed ||
                String(confirmed.ownerId || '') !== String(context.trip.ownerId || '') ||
                JSON.stringify(confirmed.expenses) !== JSON.stringify(canonical.expenses) ||
                canonical.syncMutationId && confirmed.syncMutationId !== canonical.syncMutationId) {
              throw new Error('RECEIPT_CANONICAL_SAVE_UNCONFIRMED');
            }
            restoreReceiptState(context, state.expenses);
          } else {
            await persistReceiptExpense(context, candidate, attempt.originalExpense);
          }
          await finishExpense(context, attempt);
          return candidate;
        }
        if (owned && (expenseId !== attempt.id || JSON.stringify(retry) !== JSON.stringify(attempt.candidate)))
          throw new Error('RECEIPT_EXPENSE_CHANGED');
        if (owned && retry) {
          validateOwnedExpense(retry, file);
          if (sharedJournal && ownerOnly && !shared && file && retry.receiptPending && retry.receiptLocalKey) {
            if (await receiptContentDigest(file) !== retry.receiptContentDigest) throw new Error('RECEIPT_ACCESS_UNVERIFIED');
            var expected = attempt.receiptIntent || attempt.receiptCompletion?.intent;
            await protectReceiptCleanup(context, retry, true, function (items) {
              captureFileSave(context, attempt, retry, expected, items);
            });
          }
          await commitOwned(context, retry, editing, false, attempt.firstStage, attempt.receiptCompletion);
          await finishExpense(context, attempt);
          return retry;
        }
        if (owned) {
          ownedTrip(context);
          validateOwnedExpense(expenseInput, file);
        }
        var selectedDigest = sharedJournal && ownerOnly && !shared && file ? await receiptContentDigest(file) : null;
        if (owned && editing && file) assertManagedReceiptReferences(context, editing);
        var pending;
        if (editing && (!owned || file) && (editing.receiptPath || editing.receiptLocalKey)) {
          // Detached stores must use their configured put adapter. Native IDB
          // staging is specific to the shared browser journal.
          if (owned && !shared && file && editing.receiptPending) {
            var head = ownedTrip(context);
            if (head.syncMutationId && head.syncDispatch === 'attempted')
              throw new Error('RECEIPT_WAIT_FOR_TRIP');
          }
          var stageReplacement = sharedJournal && owned && file && !attempt.localKey;
          var replacementDigest = stageReplacement ? selectedDigest || await receiptContentDigest(file) : null;
          await withJournal(context, async function () {
            // A different form must not stage more bytes against a contested source.
            // Same-attempt retries above still use their original candidate and key.
            var items = receiptCleanupItems(context.userId);
            var contested = items.filter(function (entry) {
              return entry?.pendingSave && validReceiptCleanup(entry, context) &&
                ((editing.receiptLocalKey && entry.localKey === editing.receiptLocalKey) ||
                 (editing.receiptPath && entry.path === editing.receiptPath));
            });
            if (file && contested.length) {
              var staged = stageReplacement && expenseId === editing.id && contested.length === 1 &&
                await resumeLocalReplacement(context, editing, expenseInput, file, replacementDigest, items, contested[0]);
              if (!staged) throw new Error('RECEIPT_EXPENSE_CHANGED');
              pending = contested[0];
              attempt.localKey = staged.localKey;
              attempt.stagedReceipt = staged;
              return;
            }
            if (stageReplacement) {
              var matches = (ownedTrip(context).expenses || []).filter(function (row) { return String(row.id) === String(expenseId); });
              if (matches.length !== 1 || JSON.stringify(matches[0]) !== JSON.stringify(editing)) throw new Error('RECEIPT_EXPENSE_CHANGED');
            }
            retireUnderLock(context, editing);
            if (!stageReplacement) return;
            // Keep the source check, local write and intent publication together.
            // Neither the trip commit nor a network call belongs inside this lock.
            var witness = ownerOnly && !shared && await newExpenseProof(context, expenseInput, file, replacementDigest, editing);
            var reserved = witness && await resumeExpenseStage(context, witness, file, replacementDigest, editing);
            var key = reserved ? reserved.localKey : receiptLocalKey(expenseId) + ':' + receiptNonce();
            if (reserved) attempt.stagedReceipt = reserved;
            else {
              var firstSaveDigest = witness && await witness(expenseId, key);
              assertExperienceCurrent(context);
              assertExpenseSelection(context, editing);
              queueUnderLock(context, { expenseId:expenseId, receiptLocalKey:key, firstSaveDigest:firstSaveDigest }, null, function (item) {
                attempt.stagedReceipt = item;
              });
              await writeLocalReceipt(context, key, file, expenseId, replacementDigest, null, false, editing);
            }
            attempt.localKey = key;
            var proof = await localReplacementProof(context, editing, key);
            assertExperienceCurrent(context);
            pending = pendingUnderLock(context, editing, editing.receiptPath || '', false, key, null, proof);
          });
          assertExperienceCurrent(context);
        }
        var receiptPathValue = editing && editing.receiptPath || '';
        var receiptLocalKeyValue = editing && editing.receiptLocalKey || '';
        var receiptPendingValue = Boolean(editing && editing.receiptPending);
        var legacyReceiptData = editing && editing.receiptData || '';
        if (file && owned) {
          receiptLocalKeyValue = attempt.localKey || await putLocalReceipt(file, expenseId, null, function (item) {
            attempt.stagedReceipt = item;
            // Capture the original row before any authorization or retry.
            // Only its protection bit is expected to change before publishing.
            attempt.firstStage = item && JSON.stringify({ ...item, persistenceUncertain:true });
          }, expenseInput, selectedDigest, editing);
          if (!editing && attempt.stagedReceipt?.firstSaveDigest)
            attempt.id = expenseId = attempt.stagedReceipt.expenseId;
          attempt.localKey = receiptLocalKeyValue;
          receiptPendingValue = true;
          legacyReceiptData = '';
        } else if (file) {
          try {
            receiptPathValue = await storePrivateReceiptWithRetry(file, expenseId, null, attempt);
            receiptLocalKeyValue = ''; receiptPendingValue = false;
            legacyReceiptData = '';
          } catch (receiptError) {
            assertExperienceCurrent(context);
            if (/^RECEIPT_JOURNAL_/.test(receiptError.message)) throw receiptError;
            if (sharedReceipt(context) && /TRIP_EDIT_FORBIDDEN|AUTH_CONTEXT_CHANGED|RECEIPT_WRITE_AUTHORITY_UNAVAILABLE|MFA_REQUIRED|SIGN_IN_REQUIRED/.test(String(receiptError.code || receiptError.message))) throw receiptError;
            try {
              receiptLocalKeyValue = await putLocalReceipt(file, expenseId, attempt.receiptUploadNonce); receiptPendingValue = true; legacyReceiptData = '';
            } catch (localError) {
              throw new Error('RECEIPT_FILE_SAVE_FAILED', { cause: localError });
            }
          }
        }
        assertExperienceCurrent(context);
        var saved = { id: expenseId, amount: expenseInput.amount, currency: expenseInput.currency, category: expenseInput.category, date: expenseInput.date, note: expenseInput.note, receiptName: file ? file.name : editing && editing.receiptName || '', receiptType: file ? file.type : editing && editing.receiptType || '', receiptSize: file ? file.size : editing && editing.receiptSize || 0, receiptPath: receiptPathValue, receiptPending: receiptPendingValue };
        if (selectedDigest && receiptPendingValue) saved.receiptContentDigest = selectedDigest;
        else if (file && receiptPathValue && !receiptPendingValue) {
          saved.receiptContentDigest = await receiptContentDigest(file);
          assertExperienceCurrent(context);
        } else if (!file && editing?.receiptContentDigest) saved.receiptContentDigest = editing.receiptContentDigest;
        if (receiptLocalKeyValue) saved.receiptLocalKey = receiptLocalKeyValue;
        if (legacyReceiptData && !receiptPathValue) saved.receiptData = legacyReceiptData;
        var replacesReceipt = editing && (editing.receiptLocalKey || editing.receiptPath) && (String(editing.receiptLocalKey || '') !== String(saved.receiptLocalKey || '') || String(editing.receiptPath || '') !== String(saved.receiptPath || ''));
        if (replacesReceipt && !pending) {
          var proof = await localReplacementProof(context, editing, saved.receiptLocalKey);
          assertExperienceCurrent(context);
          pending = await pendingReceiptSave(context, editing, saved.receiptPath, false, saved.receiptLocalKey, null, proof);
        }
        // A journal read can fail after staging the bytes but before commit preparation.
        // Only the exact newly created destination is eligible on a same-form retry.
        if (!pending && attempt.stagedReceipt && attempt.stagedReceipt.localKey === saved.receiptLocalKey) {
          attempt.receiptCompletion = receiptSaveCompletion(context, saved, null, [attempt.stagedReceipt]);
        }
        attempt.originalExpense = editing;
        attempt.replacesReceipt = replacesReceipt;
        if (pending) attempt.receiptIntent = pending;
        attempt.candidate = saved;
        await persistReceiptExpense(context, saved, editing, file || pending ? function (items) {
          return captureFileSave(context, attempt, saved, pending, items);
        } : null, attempt.firstStage);
        await finishExpense(context, attempt);
        return saved;
      } finally { attempt.running = false; work.count -= 1; void flushReceiptCleanup(); }
    }
    recoveryReaders.add(readConflictReceipt);
    return { saveExpense, persistReceiptRemoval, receiptBlob, readConflictReceipt, privateStorageAccess, ownedTrip,
      flushReceiptCleanup, syncPendingReceipts, hasPendingReceiptWork, migrateInlineReceipts, localReceiptExpenses,
      queueReceiptCleanup, restoreReceiptState,
      setAdapters: function (fns) {
        if (fns.put) putLocalReceipt = fns.put;
        if (fns.get) getLocalReceipt = fns.get;
        if (fns.remove) deleteLocalReceipt = fns.remove;
        if (fns.upload) storePrivateReceiptWithRetry = fns.upload;
      }
    };
  }
  global.TravelMateExpenseService = Object.freeze({ create: create, isConflictReceiptReader:function (read) { return recoveryReaders.has(read); } });
})(window);
