(function (root, factory) {
  var helpers = factory();
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (root) root.TravelMateToday = Object.freeze(helpers);
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';

  var DAY_MS = 86400000;

  function localDateKey(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    var date = value instanceof Date ? value : new Date(value == null ? Date.now() : value);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }

  function dayStamp(value) {
    var parts = String(value || '').split('-').map(Number);
    return parts.length === 3 && parts.every(Number.isFinite) ? Date.UTC(parts[0], parts[1] - 1, parts[2]) : NaN;
  }

  function dayDistance(from, to) {
    return Math.round((dayStamp(to) - dayStamp(from)) / DAY_MS);
  }

  function phase(trip, today) {
    var date = localDateKey(today);
    var start = String(trip && trip.start || '');
    var end = String(trip && trip.end || start);
    if (date < start) return { name: 'before', today: date, daysUntil: dayDistance(date, start), dayIndex: 0 };
    if (date > end) return { name: 'after', today: date, daysUntil: 0, dayIndex: 0 };
    return { name: 'active', today: date, daysUntil: 0, dayIndex: dayDistance(start, date) + 1 };
  }

  function normalizedTime(value) {
    var match = String(value || '').match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
    return match ? match[1].padStart(2, '0') + ':' + match[2] : '';
  }

  // An untimed row sorts last, but never acquires a time in the model.
  function scheduleOrder(left, right) {
    return (left.date + (normalizedTime(left.time) || '24:00'))
      .localeCompare(right.date + (normalizedTime(right.time) || '24:00'));
  }

  function timingMode(item) {
    var raw = String(item && (item.scheduleMode || item.timingMode || item.flexibility) || '').toLowerCase();
    if (raw === 'fixed' || raw === 'booked' || raw === 'reservation') return 'fixed';
    if (raw === 'window' || raw === 'time-window' || raw === 'time_window') return 'window';
    if (raw === 'flexible' || raw === 'free') return 'flexible';
    return 'planned';
  }

  // Nested records inherit their trip only when no explicit conflicting identity exists.
  function admittedRows(trip, rows) {
    if (!trip || !Array.isArray(rows)) return [];
    function validId(value) { return typeof value === 'string' ? value.trim() !== '' : Number.isSafeInteger(value); }
    var counts = new Map();
    rows.forEach(function (row) {
      if (row && row.id != null) { var key = String(row.id); counts.set(key, (counts.get(key) || 0) + 1); }
    });
    return rows.filter(function (row) {
      return row && validId(row.id) && !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending &&
        (row.ownerId == null || (validId(row.ownerId) && String(row.ownerId) === String(trip.ownerId))) &&
        (row.tripId == null || (validId(row.tripId) && String(row.tripId) === String(trip.id))) &&
        counts.get(String(row.id)) === 1;
    });
  }

  // Use a second, read-only projection for display. Apply uniqueness to the
  // original collection first so a masked twin cannot validate its sibling.
  function forDisplay(trip, runtime, includeLinkedPlaces = false) {
    var cloud = runtime.TravelMateCloud, actor = cloud?.currentUserId?.();
    var remote = trip.cloudRevision != null || trip.cloudUpdatedAt || trip.syncStatus === 'synced';
    var reduced = trip.ownerId && (actor && actor !== trip.ownerId || actor === trip.ownerId &&
      remote && cloud.budgetProjectionState?.(trip.id, trip.ownerId, trip.cloudRevision) !== 'available');
    var read = reduced ? runtime.TravelMateTripStore?.getRouteTrip?.(trip.id, trip.ownerId, includeLinkedPlaces ? 'plan' : 'schedule') : trip;
    var current = read && read.ownerId === trip.ownerId && String(read.id) === String(trip.id) &&
      read.cloudRevision === trip.cloudRevision && read.cloudUpdatedAt === trip.cloudUpdatedAt &&
      read.syncMutationId === trip.syncMutationId;
    function rows(name) {
      var source = trip[name];
      if (!current || !Array.isArray(source) || read[name]?.length !== source.length) return [];
      var eligible = new Set(admittedRows(trip, source));
      return source.filter(function (row, index) {
        return eligible.has(row) && !(Object.hasOwn(row, 'ownerId') && row.ownerId == null) &&
          !(Object.hasOwn(row, 'tripId') && row.tripId == null) &&
          (!reduced || read[name][index] && JSON.stringify(row) === JSON.stringify(read[name][index]));
      });
    }
    var display = { ...trip, activities: rows('activities'), savedPlaces: rows('savedPlaces') };
    if (!includeLinkedPlaces && !reduced) {
      var refs = activityPlaceRefs(display);
      display.savedPlaces = display.savedPlaces.filter(place =>
        (place.linkedActivityId == null || place.linkedActivityId === '') && !refs.has(String(place.id)));
    }
    return display;
  }

  // Mirror the existing one-hour calendar and planning fallback only for
  // timed historical rows with no duration. Do not create a second linked visit.
  function activityPlaceRefs(trip) {
    var refs = new Set();
    admittedRows(trip, trip && trip.activities).forEach(function (activity) {
      [activity.savedPlaceId, activity.linkedHotelId].forEach(function (id) {
        if (typeof id === 'string' ? id.trim() !== '' : Number.isSafeInteger(id)) refs.add(String(id));
      });
    });
    return refs;
  }

  function displayMinutes(item, kind, refs) {
    if (item.duration != null) return Math.max(0, Number(item.duration));
    if (!normalizedTime(item.time) || !['fixed', 'planned'].includes(timingMode(item))) return 0;
    if (kind === 'place') {
      if (item.linkedActivityId != null && item.linkedActivityId !== '') return 0;
      if (refs.has(String(item.id))) return 0;
    }
    return 60;
  }

  function agenda(trip, date) {
    var refs = activityPlaceRefs(trip);
    var items = [];
    admittedRows(trip, trip && trip.activities).forEach(function (item) {
      if (!item || item.date !== date) return;
      items.push({ kind: 'activity', id: item.id, title: item.title || 'פעילות', date: item.date, time: normalizedTime(item.time), duration: displayMinutes(item, 'activity', refs), category: item.category || 'פעילות', scheduleMode: timingMode(item), done: item.done === true });
    });
    admittedRows(trip, trip && trip.savedPlaces).forEach(function (item) {
      if (!item || item.date !== date) return;
      items.push({ kind: 'place', id: item.id, title: item.name || 'מקום שמור', date: item.date, time: normalizedTime(item.time), duration: displayMinutes(item, 'place', refs), category: item.category || 'מקום שמור', scheduleMode: timingMode(item), done: item.done === true });
    });
    return items.sort(function (left, right) { return scheduleOrder(left, right) || left.title.localeCompare(right.title, 'he'); });
  }

  function minutes(value) {
    var match = normalizedTime(value).match(/^(\d{2}):(\d{2})$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }

  function relativeStart(item, today) {
    var start = minutes(item.time);
    if (start === null) return null;
    if (!today) return start;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))) return null;
    var offset = dayDistance(today, item.date);
    return Number.isFinite(offset) ? start + offset * 1440 : null;
  }

  function currentOrNext(items, nowMinutes, today) {
    if (typeof nowMinutes === 'string') nowMinutes = minutes(nowMinutes);
    else if (nowMinutes instanceof Date) nowMinutes = nowMinutes.getHours() * 60 + nowMinutes.getMinutes();
    var remaining = (items || []).filter(function (item) { return !item.done && item.scheduleMode !== 'flexible' && item.scheduleMode !== 'window'; });
    var current = remaining.find(function (item) {
      var start = relativeStart(item, today);
      return start !== null && Number.isFinite(item.duration) && item.duration > 0 && start <= nowMinutes && nowMinutes < start + item.duration;
    });
    if (current) return Object.assign({ state: 'current', item: current }, current);
    var next = remaining.find(function (item) { var start = relativeStart(item, today); return start !== null && start >= nowMinutes; });
    return next ? Object.assign({ state: 'next', item: next }, next) : null;
  }

  function allItems(trip) {
    return admittedRows(trip, trip && trip.activities).concat(admittedRows(trip, trip && trip.savedPlaces)).filter(function (item) { return item && item.date; });
  }

  function summary(trip) {
    var items = allItems(trip);
    return { total: items.length, completed: items.filter(function (item) { return item.done === true; }).length };
  }

  function firstScheduled(trip) {
    var dates = allItems(trip).map(function (item) {
      return { title: item.title || item.name || 'פריט בתוכנית', date: item.date, time: normalizedTime(item.time) };
    }).sort(scheduleOrder);
    return dates[0] || null;
  }

  function model(trip, now) {
    var date = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
    var phaseState = phase(trip, date);
    var items = allItems(trip).sort(scheduleOrder);
    var todayItems = agenda(trip, phaseState.today);
    var priorDates = [...new Set(items.filter(function (item) {
      var start = relativeStart(item, phaseState.today), duration = item.duration == null ? 60 : Number(item.duration);
      return item.date < phaseState.today && start !== null && Number.isFinite(duration) &&
        start + duration > date.getHours() * 60 + date.getMinutes();
    }).map(function (item) { return item.date; }))];
    var carry = priorDates.flatMap(function (day) { return agenda(trip, day); }).filter(function (item) {
      var start = relativeStart(item, phaseState.today);
      return start !== null && Number.isFinite(item.duration) && start + item.duration > date.getHours() * 60 + date.getMinutes();
    });
    return {
      phase: phaseState.name.toUpperCase(), today: phaseState.today,
      dayIndex: phaseState.name === 'active' ? phaseState.dayIndex : null,
      tripDays: Number(trip && trip.days || dayDistance(trip.start, trip.end) + 1),
      daysUntilStart: phaseState.daysUntil,
      items: items, todayItems: todayItems,
      completedToday: todayItems.filter(function (item) { return item.done; }).length,
      remainingToday: todayItems.filter(function (item) { return !item.done; }).length,
      currentOrNext: currentOrNext(carry.concat(todayItems), date, phaseState.today),
      firstScheduled: firstScheduled(trip),
      completedTotal: items.filter(function (item) { return item.done === true; }).length
    };
  }

  return {
    localDateKey: localDateKey, localDateValue: localDateKey,
    dayDistance: dayDistance, daysBetween: dayDistance,
    phase: phase, tripPhase: function (trip, now) { return phase(trip, now).name.toUpperCase(); },
    forDisplay: forDisplay,
    normalizedTime: normalizedTime, displayMinutes: displayMinutes, activityPlaceRefs: activityPlaceRefs, admittedRows: admittedRows, agenda: agenda, agendaForDate: agenda,
    relativeStart: relativeStart, currentOrNext: currentOrNext, summary: summary, firstScheduled: firstScheduled, model: model
  };
});

(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var tripId = new URLSearchParams(location.search).get('id');
  var cloud = window.TravelMateCloud;
  var store = window.TravelMateTripStore;
  var tripPath = location.pathname;
  var routeOwner = new URLSearchParams(location.search).get('owner') || '';
  var tripOwner = routeOwner;
  var routeInvite = new URLSearchParams(location.search).get('invite') || '';
  var expenseRecoveryScopes = new WeakSet();
  var tripPhase = 'INITIALIZING', tripRequest = 0, tripEpoch = 0, renderedTripSignature = '';
  var renderedDayLayoutKey = null;
  var initialAccountEstablished = false, initialNavigationGeneration = null;
  var tripGeneration = cloud && cloud.currentIdentityGeneration ? cloud.currentIdentityGeneration() : null;
  var tripUser = cloud && cloud.currentUserId ? cloud.currentUserId() : null;
  var tripAuthSubscription = null, tripSubscriptionRequest = 0, tripAuthPending = null, observedLineage = null;
  var inviteAttempted = false, conflictAction = null;
  var budgetSessionUntil=0, budgetExpiryTimer, budgetSessionVersion=0;
  function admitBudgetSession(session) {
    clearTimeout(budgetExpiryTimer);
    var previous = budgetSessionUntil, version = ++budgetSessionVersion;
    var until=Number(session?.expires_at)*1000;
    budgetSessionUntil=session?.user?.id===tripUser && Number.isFinite(until) && until>Date.now() ? until : 0;
    if(budgetSessionUntil)budgetExpiryTimer=setTimeout(function expire(){
      if(version !== budgetSessionVersion)return;
      if(Date.now()<until){
        budgetExpiryTimer=setTimeout(expire, Math.min(until-Date.now(),2147483647));
        return;
      }
      admitBudgetSession(null);
      window.TravelMateBudget40?.refresh();
      if(currentTripContext())refreshOverviewFromStore();
    }, Math.min(until-Date.now(),2147483647));
    if(previous !== budgetSessionUntil)window.dispatchEvent(new Event('travelmate:trip-finance-authority-changed'));
  }
  function ownerBudgetCurrent() {
    return budgetSessionUntil>Date.now() && !!tripUser && (tripOwner||tripUser)===tripUser && currentTripContext();
  }
  function matchingTripRoute() {
    var route = new URLSearchParams(location.search);
    return location.pathname === tripPath && route.get('id') === tripId && (route.get('owner') || '') === routeOwner && (route.get('invite') || '') === routeInvite;
  }
  function terminalTripPhase() { return /^(DEPARTED|INVALIDATED|TERMINATED)$/.test(tripPhase); }
  function stopTripAuth() {
    tripSubscriptionRequest += 1;
    var subscription = tripAuthSubscription;
    tripAuthSubscription = null;
    if (subscription) subscription.unsubscribe();
  }
  function finishTripTeardown(steps) {
    var failed = false, firstError;
    steps.forEach(function (step) {
      try { step(); }
      catch (error) { if (!failed) { failed = true; firstError = error; } }
    });
    if (failed) throw firstError;
  }
  function invalidateScreen41() {
    if (window.TravelMateScreen41) window.TravelMateScreen41.invalidate();
  }
  function invalidateScreen25() {
    if (window.TravelMateScreen25) window.TravelMateScreen25.invalidate();
  }
  function invalidateOverview() {
    cancelOverviewBoundary();
    if (window.TravelMateOverview06) window.TravelMateOverview06.invalidate();
  }
  function invalidatePlanner() { if(window.TravelMatePlanner&&window.TravelMatePlanner.invalidate)window.TravelMatePlanner.invalidate(); }
  function invalidateActivityPresentation() { if(window.TravelMateActivityPresentation)window.TravelMateActivityPresentation.retire(tripPhase); }
  function invalidateSmartPresentation() { if(window.TravelMateSmart28)window.TravelMateSmart28.close(false); }
  function retireTrip(next) {
    tripPhase = next; tripEpoch += 1; tripRequest += 1;
    admitBudgetSession(null);
    renderSyncConflictBanner(null);
    renderedTripSignature = '';
    finishTripTeardown([
      function () { retireWriteNotice(next === 'SUSPENDED'); },
      stopTripAuth, invalidateScreen41, invalidateScreen25, invalidateOverview, invalidateActivityPresentation, invalidateSmartPresentation, invalidatePlanner
    ]);
  }
  function ownsTripRoute() {
    if (terminalTripPhase()) return false;
    if (!matchingTripRoute()) { retireTrip('DEPARTED'); return false; }
    return true;
  }
  function matchingPageContext() {
    return ownsTripRoute() &&
      (!cloud || !cloud.currentIdentityGeneration || cloud.currentIdentityGeneration() === tripGeneration) &&
      (!cloud || !cloud.currentUserId || cloud.currentUserId() === tripUser);
  }
  function currentTripContext() { return tripPhase !== 'SUSPENDED' && matchingPageContext(); }
  function remoteTripContext() { return tripPhase === 'ACTIVE' && currentTripContext() && navigator.onLine !== false; }
  function invalidateTripContext() {
    retireTrip('INVALIDATED');
  }
  function suspendTripStorage() {
    if (tripPhase === 'STORAGE_UNAVAILABLE') return;
    tripPhase = 'STORAGE_UNAVAILABLE'; tripEpoch += 1; tripRequest += 1;
    admitBudgetSession(null);
    finishTripTeardown([
      function () { retireWriteNotice(false); },
      stopTripAuth,
      function () { tripAuthPending = null; },
      invalidateScreen41, invalidateScreen25, invalidateOverview, invalidateActivityPresentation, invalidateSmartPresentation, invalidatePlanner,
      function () { renderedTripSignature = ''; }
    ]);
    renderSyncConflictBanner(null);
  }
  function rejectTripAuthority() {
    var navigate = tripPhase === 'RESTORING' && ownsTripRoute();
    try { invalidateTripContext(); }
    finally { if (navigate && matchingTripRoute()) location.replace('../../index.html'); }
  }
  // The global coordinator owns account-event navigation; only this bounded
  // initial establishment may defer it while the first trip is acquired.
  // The account event can precede the deferred app.js listener. Retain only
  // a navigation decision, never the retired account's trip payload.
  var earlyNavigation = null;
  window.TravelMateTripLifecycle = Object.freeze({
    takeEarlyNavigation: function () {
      var pending = earlyNavigation;
      earlyNavigation = null;
      if (!pending || !matchingTripRoute()) return null;
      if (pending.user !== cloud?.currentUserId?.() || pending.generation !== cloud?.currentIdentityGeneration?.()) return 'home';
      return pending.target;
    },
    deferInitialNavigation: function () {
      return /^(INITIALIZING|RESTORING)$/.test(tripPhase) && initialAccountEstablished &&
        initialNavigationGeneration === tripGeneration && currentTripContext();
    }
  });
  window.addEventListener('travelmate:account-context-changed', function (event) {
    if (!ownsTripRoute() || tripPhase === 'SUSPENDED') return;
    var change = event.detail || {};
    var user = cloud && cloud.currentUserId ? cloud.currentUserId() : null;
    if (/^(INITIALIZING|RESTORING)$/.test(tripPhase) && !tripUser && user && !initialAccountEstablished) {
      initialAccountEstablished = true; tripUser = user; observedLineage = null;
      tripGeneration = cloud.currentIdentityGeneration ? cloud.currentIdentityGeneration() : null;
      initialNavigationGeneration = tripGeneration;
      if (change.storageReady !== false) return;
    }
    if (change.storageReady === false && user && user === tripUser &&
        (!cloud || !cloud.currentIdentityGeneration || cloud.currentIdentityGeneration() === tripGeneration)) {
      suspendTripStorage(); return;
    }
    if (!window.TravelMateFeatures && tripUser && user !== tripUser) {
      var available = Array.isArray(change.trips) && change.trips.some(function (trip) {
        return trip && String(trip.id) === String(tripId) && (!routeOwner || trip.ownerId === routeOwner);
      });
      earlyNavigation = { user:user, generation:cloud?.currentIdentityGeneration?.(), target:user && (available || change.storageReady===false && change.reopenExpenseRoute===true && routeOwner===user && !routeInvite) ? 'reload' : 'home' };
    }
    invalidateTripContext();
  });
  function resumeTripStorage() {
    if (tripPhase !== 'STORAGE_UNAVAILABLE' || !ownsTripRoute() ||
        conflictAction?.recovery && !conflictAction.settled) return;
    var status = cloud && cloud.localStorageStatus ? cloud.localStorageStatus() : null;
    if (!matchingPageContext()) { invalidateTripContext(); return; }
    if (!status || status.state !== 'READY' || String(status.userId || '') !== String(tripUser || '')) return;
    tripPhase = 'RESTORING'; tripEpoch += 1;
    activateTripPage();
  }
  window.addEventListener('travelmate:local-storage-ready', function (event) {
    if (event.detail && event.detail.userId && String(event.detail.userId) !== String(tripUser || '')) return;
    resumeTripStorage();
  });
  window.addEventListener('pagehide', function (event) {
    if (terminalTripPhase()) return;
    if (!event.persisted) { retireTrip('TERMINATED'); return; }
    if (tripPhase !== 'SUSPENDED') retireTrip('SUSPENDED');
  });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted || tripPhase !== 'SUSPENDED' || !ownsTripRoute()) return;
    tripPhase = 'RESTORING'; tripEpoch += 1;
    if (!matchingPageContext()) { rejectTripAuthority(); return; }
    if (cloud && cloud.localStorageStatus && cloud.localStorageStatus().state === 'UNAVAILABLE') {
      suspendTripStorage(); return;
    }
    activateTripPage();
  });
  function activateTripPage() {
    // Local presentation is eligible before remote admission or subscription registration.
    if (currentTripContext()) {
      refreshOverviewFromStore();
      var notice = document.querySelector('[data-sync-write-notice]');
      if (notice && !notice.hidden) armWriteNotice(notice);
    }
    window.travelMateTripReady = startTripPage();
    observeConflictAction();
  }
  function sessionLineage(session) {
    try {
      var payload = String(session && session.access_token || '').split('.')[1];
      var claims = JSON.parse(window.atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
      return claims.session_id ? String(session.user.id) + ':' + String(claims.session_id) : '';
    } catch (error) { return ''; }
  }
  function revokedTripSession(event, lineage) {
    return event === 'SIGNED_OUT' || observedLineage !== null && lineage !== observedLineage ||
      event === 'SIGNED_IN' && !lineage;
  }
  function subscribeTripAuth(epoch) {
    if (!cloud || !cloud.onAuthChange || cloud.isAuthV2 && cloud.isAuthV2()) return;
    var request = ++tripSubscriptionRequest;
    tripAuthPending = Promise.resolve(cloud.onAuthChange(function (event, session) {
      if (request !== tripSubscriptionRequest || epoch !== tripEpoch || !currentTripContext()) return;
      if (event === 'INITIAL_SESSION' && !session && navigator.onLine === false) {
        admitBudgetSession(null); refreshOverviewFromStore();
        tripPhase = 'LOCAL_ONLY'; tripRequest += 1; return;
      }
      var lineage = sessionLineage(session);
      if (revokedTripSession(event, lineage)) rejectTripAuthority();
      else { observedLineage = lineage; admitBudgetSession(session); refreshOverviewFromStore(); }
    }, function (event, session, generation) {
      if (request !== tripSubscriptionRequest || epoch !== tripEpoch ||
          generation !== tripGeneration || !currentTripContext()) return false;
      if (event !== 'INITIAL_SESSION' && revokedTripSession(event, sessionLineage(session))) {
        rejectTripAuthority();
      } else {
        // Observe a withdrawal or shorter deadline before the SDK defers normal delivery.
        var until = Number(session?.expires_at) * 1000;
        if (session?.user?.id !== tripUser || !Number.isFinite(until) || until <= Date.now() || until < budgetSessionUntil)
          admitBudgetSession(session);
      }
      return true;
    })).then(function (result) {
      var subscription = result && result.data && result.data.subscription;
      if (request !== tripSubscriptionRequest || epoch !== tripEpoch || !currentTripContext()) {
        if (subscription) subscription.unsubscribe();
      } else tripAuthSubscription = subscription;
    }).catch(function () {
      if (epoch === tripEpoch && currentTripContext()) { tripPhase = 'LOCAL_ONLY'; tripRequest += 1; }
    });
    return tripAuthPending;
  }
  window.addEventListener('popstate', function () {
    if (!ownsTripRoute()) return;
    if (!matchingPageContext()) invalidateTripContext();
  });
  function matchingTrip(trip) {
    return trip && !trip.deletedAt && !trip.deletePending && String(trip.id) === String(tripId) &&
      String(trip.ownerId || '') === String(tripOwner || tripUser || '');
  }
  function localTrip() {
    if (routeInvite || tripPhase === 'STORAGE_UNAVAILABLE' || !currentTripContext() || (tripOwner && !tripUser)) return null;
    var trip = store?.getTrip?.(tripId, String(tripOwner || tripUser || ''));
    return matchingTrip(trip) ? trip : null;
  }

  // Screen25 consumes the existing admission and Today owners; no independent store.
  if (document.body && document.body.dataset && document.body.dataset.screenId === '06') window.TravelMateNext25Source = Object.freeze({
    ownerBudgetCurrent:ownerBudgetCurrent,
    expenseRecoveryScope:expenseRecoveryScope,
    ownsExpenseRecoveryScope:function(scope){return expenseRecoveryScopes.has(scope)&&scope.current();},
    snapshot: function () {
      var trip = localTrip();
      if (!trip) return null;
      var now = new Date();
      var model = window.TravelMateToday.model(window.TravelMateToday.forDisplay(trip, window), now);
      var focus = model.phase === 'ACTIVE' ? model.currentOrNext : null;
      var current = focus && focus.state === 'current' ? focus : null;
      var upcoming = current ? window.TravelMateToday.currentOrNext(model.todayItems.filter(function (item) {
        var start = window.TravelMateToday.relativeStart(item, model.today);
        return start !== null && start > now.getHours() * 60 + now.getMinutes();
      }), now, model.today) : focus;
      var start = focus && overviewTimeMinutes(focus.time);
      return { tripId: String(trip.id), ownerId: String(trip.ownerId || ''), userId: tripUser, epoch: tripEpoch,
        title: trip.name || trip.city, model: model, focus: focus, current: current, upcoming: upcoming,
        endTime: focus && focus.duration > 0 && start !== null ? overviewClockValue(start + focus.duration) : '',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    }
  });

  function signature(trip) {
    try { return JSON.stringify(trip); } catch (error) { return ''; }
  }

  function presentationSignature(trip) {
    if(ownerBudgetCurrent())return signature(trip);
    var visible={};
    Object.keys(trip||{}).forEach(function(key){
      if(!/^(budget|expenses|receipt|secondaryCurrency)/i.test(key))visible[key]=trip[key];
    });
    return signature(visible);
  }

  function localDateValue(date) {
    return window.TravelMateToday.localDateKey(date || new Date());
  }

  function normalizedTime(value) {
    return window.TravelMateToday.normalizedTime(value);
  }

  function overviewTimingMode(item) {
    var helper = window.TravelMateTripContext;
    if (helper && helper.scheduleMode) return helper.scheduleMode(item);
    var raw = String(item && (item.scheduleMode || item.timingMode || item.flexibility) || '').toLowerCase();
    if (raw === 'fixed' || raw === 'booked' || raw === 'reservation') return 'fixed';
    if (raw === 'window' || raw === 'time-window' || raw === 'time_window') return 'window';
    if (raw === 'flexible' || raw === 'free') return 'flexible';
    return 'planned';
  }

  function overviewItems(trip, includeDone) {
    var refs = window.TravelMateToday.activityPlaceRefs(trip);
    var items = [];
    admittedOverviewRows(trip, trip.activities).forEach(function (activity) {
      if (!activity || !activity.date || (!includeDone && activity.done)) return;
      items.push({
        kind: 'activity',
        title: activity.title || 'פעילות',
        date: activity.date,
        time: normalizedTime(activity.time),
        duration: window.TravelMateToday.displayMinutes(activity, 'activity', refs),
        explicitMinutes: activity.duration,
        image: activity.image || '',
        category: activity.category || '',
        location: activity.locationName || activity.address || '',
        scheduleMode: overviewTimingMode(activity)
      });
    });
    admittedOverviewRows(trip, trip.savedPlaces).forEach(function (place) {
      if (!place || !place.date || (!includeDone && place.done)) return;
      items.push({
        kind: 'place',
        title: place.name || 'מקום שמור',
        date: place.date,
        time: normalizedTime(place.time),
        duration: window.TravelMateToday.displayMinutes(place, 'place', refs),
        explicitMinutes: place.duration,
        image: place.image || '',
        category: place.category || '',
        location: place.address || place.description || '',
        scheduleMode: overviewTimingMode(place)
      });
    });
    return items.sort(function (a, b) {
      return String(a.date + 'T' + a.time).localeCompare(String(b.date + 'T' + b.time)) ||
        String(a.title).localeCompare(String(b.title), 'he');
    });
  }

  function overviewTimeMinutes(value) {
    var match = String(value || '').match(/^(\d{2}):(\d{2})$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }

  function overviewClockValue(minutes) {
    if (!Number.isFinite(minutes)) return '';
    var value = ((minutes % 1440) + 1440) % 1440;
    return String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
  }

  function nextOverviewItem(trip, now) {
    var items = overviewItems(trip).filter(function (item) {
      return item.time && item.scheduleMode !== 'flexible' && item.scheduleMode !== 'window';
    });
    if (!items.length) return null;
    now = now || new Date();
    var today = localDateValue(now);
    var currentMinutes = now.getHours() * 60 + now.getMinutes();
    var current = items.find(function (item) {
      var startMinutes = window.TravelMateToday.relativeStart(item, today);
      return startMinutes !== null && Number.isFinite(item.duration) && item.duration > 0 && startMinutes <= currentMinutes && currentMinutes < startMinutes + item.duration;
    });
    if (current) {
      var currentStart = overviewTimeMinutes(current.time);
      return Object.assign({}, current, { isNow: true, endTime: overviewClockValue(currentStart + current.duration) });
    }
    var currentTime = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    return items.find(function (item) {
      return item.date > today || (item.date === today && item.time >= currentTime);
    }) || null;
  }

  function isLodgingRecord(item) {
    if (!item) return false;
    if (item.isTripBase === true) return true;
    var category = String(item.category || item.categoryKey || '').trim();
    return /^(?:מלון(?: ולינה)?|מלונות|לינה|אכסניות|בתי הארחה|דירות אירוח|אתרי קמפינג|hotel|hotels|hostel|hostels|guest_houses|apartment|apartments|campgrounds|accommodation|lodging)$/i.test(category);
  }

  function admittedOverviewRows(trip, rows) {
    return window.TravelMateToday.admittedRows(trip, rows);
  }

  function admittedLodgingRows(trip, rows) {
    return admittedOverviewRows(trip, rows).filter(isLodgingRecord);
  }

  function overviewLodging(trip) {
    return admittedLodgingRows(trip, trip.savedPlaces)[0] ||
      admittedLodgingRows(trip, trip.activities)[0] || null;
  }

  // Screen41 reads the same admitted trip as Overview. Saved places are locations,
  // not booking confirmations; dates here are recorded place dates only.
  if (document.body && document.body.dataset.screenId === '06') window.TravelMateLodging41Source = Object.freeze({
    isLodgingRecord: isLodgingRecord,
    snapshot: function () {
      var trip = localTrip();
      if (!trip) return null;
      trip = window.TravelMateToday.forDisplay(trip, window, true);
      var lodgingPlaces = admittedLodgingRows(trip, trip.savedPlaces);
      return {
        ownerId: tripUser, tripId: tripId, epoch: tripEpoch,
        title: trip.name || trip.city || 'הטיול',
        places: lodgingPlaces.map(function (place) {
          return { kind:'savedPlace', id: String(place.id ?? ''), name: String(place.name || 'מקום לינה'), address: String(place.address || place.description || ''), date: /^\d{4}-\d{2}-\d{2}$/.test(String(place.date || '')) ? place.date : '' };
        }).concat(admittedLodgingRows(trip, trip.activities).filter(function (activity) {
          return !lodgingPlaces.some(function (place) { return activity.linkedHotelId && String(place.id || '') === String(activity.linkedHotelId); });
        }).map(function (activity) {
          return { kind:'activity', id: String(activity.id ?? ''), linkedHotelId:String(activity.linkedHotelId ?? ''), name: String(activity.title || 'מקום לינה'), address: String(activity.address || activity.locationName || ''), date: /^\d{4}-\d{2}-\d{2}$/.test(String(activity.date || '')) ? activity.date : '' };
        }))
      };
    }
  });

  function formatOverviewDate(date, time) {
    if (!date) return '';
    var value = new Date(date + 'T12:00:00');
    var today = localDateValue(new Date());
    var label = date === today ? 'היום' : new Intl.DateTimeFormat('he-IL', { weekday: 'short', day: 'numeric', month: 'short' }).format(value);
    return label + (time ? ' · ' + time : '');
  }

  function escapeToday(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function todayDateLabel(date) {
    return new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(date + 'T12:00:00'));
  }

  function todayAgendaRows(items, focus) {
    var start = 0;
    if (items.length > 3 && focus) {
      var focusIndex = items.findIndex(function (item) { return item.kind === focus.kind && String(item.id) === String(focus.id); });
      if (focusIndex > 0) start = Math.min(focusIndex - 1, items.length - 3);
    }
    return items.slice(start, start + 3).map(function (item) {
      var time = item.time || 'ללא שעה';
      return '<li class="trip-today-row' + (item.done ? ' is-complete' : '') + '">' +
        '<time datetime="' + escapeToday(item.date + (item.time ? 'T' + item.time : '')) + '">' + escapeToday(time) + '</time>' +
        '<span><strong>' + escapeToday(item.title) + '</strong><small>' + escapeToday(item.category) + (item.kind === 'place' ? ' · מקום שמור' : '') + '</small></span>' +
        (item.done ? '<i class="fa-solid fa-check" aria-label="הושלם"></i>' : '') + '</li>';
    }).join('');
  }

  function todayActions(includeAll, afterTrip) {
    var actions = afterTrip
      ? '<a class="primary" href="#plan"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i>תוכנית הטיול</a><a href="#overview"><i class="fa-solid fa-house" aria-hidden="true"></i>סקירה</a>'
      : '<a class="primary" href="#plan"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i>תוכנית</a>';
    if (includeAll) actions += '<a href="#places"><i class="fa-solid fa-location-dot" aria-hidden="true"></i>מקומות</a><a href="#budget"><i class="fa-solid fa-wallet" aria-hidden="true"></i>תקציב</a><button type="button" data-today-weather><i class="fa-solid fa-cloud-sun" aria-hidden="true"></i>מזג אוויר</button>';
    return '<nav class="trip-today-actions" aria-label="פעולות מהירות">' + actions + '</nav>';
  }

  function renderTripToday(trip, now) {
    var root = document.querySelector('[data-trip-today]');
    if (!root || !trip || !trip.start || !trip.end) return;
    now = now || new Date();
    trip = window.TravelMateToday.forDisplay(trip, window);
    var state = window.TravelMateToday.phase(trip, now);
    var heading = '<header><div><small>מצב טיול · היום</small><h2 id="trip-today-title">';
    var closingHeading = '</h2></div>';

    if (state.name === 'before') {
      var first = window.TravelMateToday.firstScheduled(trip);
      var countdown = state.daysUntil === 1 ? 'מחר יוצאים לדרך' : 'עוד ' + state.daysUntil + ' ימים יוצאים לדרך';
      root.innerHTML = heading + escapeToday(countdown) + closingHeading + '<i class="fa-solid fa-suitcase-rolling" aria-hidden="true"></i></header>' +
        '<div class="trip-today-before"><p>הטיול מתחיל ב־<strong>' + escapeToday(todayDateLabel(trip.start)) + '</strong>.</p>' +
        (first ? '<span>הפריט הראשון: <strong>' + escapeToday(first.title) + '</strong> · ' + escapeToday(formatOverviewDate(first.date, first.time)) + '</span>' : '<span>התוכנית עדיין פתוחה — אפשר להתחיל בקצב שלך.</span>') + '</div>' + todayActions(false, false);
    } else if (state.name === 'after') {
      var tripSummary = window.TravelMateToday.summary(trip);
      root.innerHTML = heading + 'הטיול הסתיים' + closingHeading + '<i class="fa-solid fa-flag-checkered" aria-hidden="true"></i></header>' +
        '<div class="trip-today-before"><p><strong>' + tripSummary.completed + '</strong> מתוך <strong>' + tripSummary.total + '</strong> פריטים סומנו כהושלמו.</p><span>המסלול נשאר כאן לעיון, ואפשר לשמור את הרגעים שאספתם.</span></div>' + todayActions(false, true);
    } else {
      var items = window.TravelMateToday.agenda(trip, state.today);
      var completed = items.filter(function (item) { return item.done; }).length;
      var remaining = items.length - completed;
      var nowMinutes = now.getHours() * 60 + now.getMinutes();
      var focus = window.TravelMateToday.currentOrNext(items, nowMinutes);
      var tripDays = Number(trip.days || window.TravelMateToday.dayDistance(trip.start, trip.end) + 1);
      var focusHtml = focus
        ? '<div class="trip-today-focus"><small>' + (focus.state === 'current' ? 'עכשיו' : 'הבא היום') + '</small><strong>' + escapeToday(focus.title) + '</strong><span>' + escapeToday(focus.time || 'ללא שעה') + (focus.category ? ' · ' + escapeToday(focus.category) : '') + '</span></div>'
        : '';
      var agendaHtml = items.length
        ? '<ol class="trip-today-agenda" aria-label="סדר היום">' + todayAgendaRows(items, focus) + '</ol>'
        : '<div class="trip-today-empty"><i class="fa-regular fa-calendar-plus" aria-hidden="true"></i><div><strong>היום נשאר פתוח</strong><span>אפשר לנוח או להוסיף משהו קטן לתוכנית.</span></div><a href="#plan">לתכנון היום</a></div>';
      root.innerHTML = heading + 'היום הוא יום ' + state.dayIndex + ' מתוך ' + tripDays + closingHeading + '<time datetime="' + state.today + '">' + escapeToday(todayDateLabel(state.today)) + '</time></header>' +
        '<div class="trip-today-progress" aria-label="התקדמות היום"><span><strong>' + completed + '</strong> הושלמו</span><i aria-hidden="true"></i><span><strong>' + remaining + '</strong> נשארו</span></div>' + focusHtml + agendaHtml + todayActions(true, false);
    }
    root.hidden = false;
    if (root.dataset.weatherBound !== 'true') {
      root.dataset.weatherBound = 'true';
      root.addEventListener('click', function (event) {
        if (!currentTripContext() || !event.target.closest('[data-today-weather]')) return;
        var weather = document.querySelector('[data-weather-top-widget]');
        if (weather) weather.click();
      });
    }
  }

  function renderOverviewBudget(root,trip) {
    var reader=window.TravelMateBudgetRead;
    var model=trip && ownerBudgetCurrent() && reader?.snapshot();
    if(!model || model.ownerId!==trip.ownerId || model.tripId!==String(trip.id))model=null;
    var title=root.querySelector('[data-overview-budget-title]'),meta=root.querySelector('[data-overview-budget-meta]');
    var meter=root.querySelector('[data-v121-budget-progress]'),percent=root.querySelector('[data-v121-budget-percent]');
    var pendingFx=model?.expensesReady && model.fxPending && model.expenses.some(function(expense){
      return expense.amount>0 && expense.currency && expense.currency!==model.currency &&
        reader.convert(1,expense.currency,model.currency,model.quote)==null;
    });
    var budgetTitle='התקציב אינו זמין';
    if(pendingFx)budgetTitle=Number.isFinite(model.limit) ? 'יתרה ממתינה לשער' : 'ממתין לשער';
    else if(model?.expensesReady)budgetTitle=Number.isFinite(model.spent) ?
      reader.money(model.spent,model.currency) : 'סך ההוצאות אינו זמין';
    title.textContent=budgetTitle;
    meta.textContent=!model ? '' : model.mode==='unlimited' ? 'ללא הגבלה' : model.mode==='unset' ? 'לא הוגדרה מסגרת' :
      Number.isFinite(model.limit) ? 'מתוך '+reader.money(model.limit,model.currency) : 'מסגרת התקציב אינה זמינה';
    if(pendingFx)meta.append(document.createTextNode(' · יתעדכן לאחר טעינת שער מאומת'));
    if(Number.isFinite(model?.secondarySpent)){
      var converted=document.createElement('bdi');converted.dataset.overviewSecondarySpent='';
      converted.textContent=reader.money(model.secondarySpent,model.secondaryCurrency);
      meta.append(document.createTextNode(' · המרה: '),converted);
    }
    var wrapper=title.closest('[data-overview-budget]'),shortcut=wrapper?.querySelector('[data-overview-converter-open]');
    if(wrapper&&!shortcut){
      shortcut=document.createElement('a');
      shortcut.href='#budget';
      shortcut.dataset.budgetConverterOpen='';
      shortcut.dataset.overviewConverterOpen='';
      shortcut.textContent='ממיר מטבעות';
      shortcut.addEventListener('click',function(event){
        if(!ownerBudgetCurrent()||!window.TravelMateBudget40?.prepareOverviewConverter(shortcut)){
          event.preventDefault();
        }
      });
      title.parentElement.append(shortcut);
    }
    if(shortcut)shortcut.hidden=!model||!window.TravelMateBudget40?.isAvailable();
    var ratio=model && Number.isFinite(model.percent) ? Math.round(model.percent) : null;
    if(meter){
      meter.hidden=ratio===null;
      if(ratio===null)meter.removeAttribute('value');else meter.value=Math.max(0,Math.min(100,ratio));
    }
    if(percent)percent.textContent=ratio!==null ? ratio+'%' : model?.mode==='zero' && model.spent>0 ? 'חריגה מאפס' : '';
    title.closest('.budget-card')?.classList.toggle('is-over-budget',!!model && model.remaining!==null && model.remaining<0);
    document.querySelectorAll('[data-budget]').forEach(function(node){
      node.textContent=model && Number.isFinite(model.limit) ? reader.money(model.limit,model.currency) : '';
    });
    return model;
  }
  // The V12.1 Overview does not mount the legacy Today ticker. Only wake
  // when this card can change, without retaining a trip in the callback.
  var overviewBoundary;
  function cancelOverviewBoundary() {
    if (overviewBoundary != null) clearTimeout(overviewBoundary);
    overviewBoundary = null;
  }
  function overviewVisible() {
    var state = document.body?.dataset;
    return state?.screenId === '06' && (!state.tripView || state.tripView === 'overview') &&
      document.visibilityState === 'visible';
  }
  // A local hour can repeat or disappear before the next visible change.
  // Locate that transition in memory instead of waking once per minute.
  function firstOverviewBoundary(now, due) {
    var offset = now.getTimezoneOffset();
    if (new Date(due).getTimezoneOffset() === offset) return due;
    var low = Math.floor(now.getTime() / 60000), high = Math.ceil(due / 60000);
    while (high - low > 1) {
      var middle = Math.floor((low + high) / 2);
      if (new Date(middle * 60000).getTimezoneOffset() === offset) low = middle;
      else high = middle;
    }
    return high * 60000;
  }
  function armOverviewBoundary(next, end) {
    cancelOverviewBoundary();
    if (!overviewVisible()) return;
    var now = new Date(), day = localDateValue(now);
    if (!next && end && end < day) return;
    var due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    if (next && (next.date === day || next.isNow)) {
      var minute = window.TravelMateToday.relativeStart(next, day);
      if (next.isNow) minute += Math.ceil(next.duration);
      // Count from the observed occurrence of this hour, including after a fallback.
      var distance = Math.max(1, minute - (now.getHours() * 60 + now.getMinutes()));
      due = Math.min(due, (Math.floor(now.getTime() / 60000) + distance) * 60000);
    }
    due = firstOverviewBoundary(now, due);
    var ticket = overviewBoundary = setTimeout(function () {
      if (overviewBoundary !== ticket) return;
      overviewBoundary = null;
      refreshVisibleOverview(day);
    }, Math.max(1, due - Date.now() + 25));
  }
  function retireMissingOverview() {
    cancelOverviewBoundary();
    var shown = renderedTripSignature;
    renderedTripSignature = '';
    if (shown && document.body?.dataset.screenId === '06') {
      finishTripTeardown([invalidateScreen25, invalidateOverview]);
    }
  }
  function refreshVisibleOverview(previousDay) {
    cancelOverviewBoundary();
    if (!overviewVisible() || !currentTripContext()) return;
    var trip = localTrip();
    if (!trip) { retireMissingOverview(); return; }
    var root = document.querySelector('[data-overview-control-center]');
    if (!root || root.inert || !renderedTripSignature) return;
    if (previousDay === localDateValue(new Date())) renderOverviewNext(root, window.TravelMateToday.forDisplay(trip, window));
    else renderOverviewControlCenter(trip);
    document.dispatchEvent(new CustomEvent('travelmate:overview-clock'));
  }
  function overviewPhoto(root, selector, item) {
    var img = root.querySelector(selector), url = item && item.image || '';
    // An actual record image only; never substitute a destination for a hotel.
    if (!/^https:\/\//i.test(url)) url = '';
    img.hidden = !url;
    if (url) { img.src = url; img.onerror = function () { img.hidden = true; img.removeAttribute('src'); }; }
    else img.removeAttribute('src');
  }
  function overviewNextTime(item) {
    var start = overviewTimeMinutes(item.time), minutes = item.explicitMinutes;
    if (start === null || !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 1440)
      return formatOverviewDate(item.date,item.time);
    var end = start + minutes;
    var interval = '\u2066' + item.time + '–' + overviewClockValue(end) + '\u2069';
    return formatOverviewDate(item.date,interval + (end >= 1440 ? ' (למחרת)' : ''));
  }

  function renderOverviewNext(root, trip) {
    var next = nextOverviewItem(trip);
    var nextLabel = root.querySelector('[data-overview-next-label]');
    var nextTitle = root.querySelector('[data-overview-next-title]');
    var nextMeta = root.querySelector('[data-overview-next-meta]');
    if (next) {
      nextLabel.textContent = next.isNow ? 'עכשיו' : 'הבא בתוכנית';
      nextTitle.textContent = next.title;
      nextMeta.textContent = [
        next.isNow ? 'עד ' + next.endTime : overviewNextTime(next),
        next.location || next.category
      ].filter(Boolean).join(' · ');
    } else {
      var planned = window.TravelMateToday.summary(trip).total > 0;
      nextLabel.textContent = 'הבא בתוכנית';
      nextTitle.textContent = planned ? 'אין פעילות קרובה להצגה' : 'עדיין אין פעילות מתוכננת';
      nextMeta.textContent = planned ? 'התוכנית המלאה זמינה בכרטיסיית תוכנית' : 'אפשר להתחיל מכרטיסיית תוכנית';
    }

    if (document.body.dataset.screenId === '06') overviewPhoto(root, '[data-v121-next-image]', next);
    armOverviewBoundary(next, trip.end);
    return next;
  }
  function renderOverviewControlCenter(trip) {
    var root = document.querySelector('[data-overview-control-center]');
    if (!root || !trip) return;

    var admitted = window.TravelMateToday.forDisplay(trip, window);
    var next = renderOverviewNext(root, admitted);
    var budgetModel=renderOverviewBudget(root,trip);
    var lodging = overviewLodging(window.TravelMateToday.forDisplay(trip, window, true));
    if (document.body.dataset.screenId === '06') overviewPhoto(root, '[data-v121-lodging-image]', lodging);
    var lodgingTitle = root.querySelector('[data-overview-lodging-title]');
    var lodgingMeta = root.querySelector('[data-overview-lodging-meta]');
    var lodgingOpen = root.querySelector('[data-screen41-open]');
    if (lodgingOpen) lodgingOpen.disabled = false;
    if (lodging) {
      lodgingTitle.textContent = lodging.name || lodging.locationName || lodging.title || 'מקום הלינה';
      lodgingMeta.textContent = lodging.address || lodging.description || lodging.locationName || 'נשמר בטיול';
    } else {
      lodgingTitle.textContent = 'לא הוגדר עדיין';
      lodgingMeta.textContent = 'אפשר לקבע מלון דרך מקומות';
    }

    renderOverviewAttention(root,trip,admitted,lodging,next,budgetModel);
  }

  function renderOverviewAttention(root,trip,admitted,lodging,next,budgetModel) {
    var attentionTitle = root.querySelector('[data-overview-attention-title]');
    var attentionMeta = root.querySelector('[data-overview-attention-meta]');
    var attentionLink = root.querySelector('[data-overview-attention-link]');
    var hasPlan = overviewItems(admitted, true).length > 0;
    var today = localDateValue(new Date());
    var beforeTrip = trip.start && today < trip.start;
    var duringTrip = trip.start && trip.end && today >= trip.start && today <= trip.end;
    var needsAttention = false;
    if (!hasPlan) {
      needsAttention = true;
      attentionTitle.textContent = 'התוכנית עדיין ריקה';
      attentionMeta.textContent = 'הוסף לפחות פעילות אחת כדי שהסקירה תוכל להוביל אותך במהלך היום';
      attentionLink.setAttribute('href', '#plan');
    } else if (!lodging && (beforeTrip || duringTrip)) {
      needsAttention = true;
      attentionTitle.textContent = 'לא הוגדר מקום לינה';
      attentionMeta.textContent = 'שמירת המלון תעזור לניווט ולתכנון היומי';
      attentionLink.setAttribute('href', '#places');
    } else if (budgetModel?.mode==='unset') {
      needsAttention = true;
      attentionTitle.textContent = 'לא הוגדר מצב תקציב';
      attentionMeta.textContent = 'אפשר לבחור תקציב מוגדר או ללא הגבלה';
      attentionLink.setAttribute('href', '#budget');
    } else {
      attentionTitle.textContent = duringTrip ? 'הטיול פעיל והבסיס מסודר' : 'הבסיס לטיול מסודר';
      attentionMeta.textContent = next ? 'הפעילות הבאה כבר מופיעה כאן למעלה' : 'אין כרגע פעולה דחופה';
      attentionLink.setAttribute('href', '#plan');
    }
    if (document.body.dataset.screenId === '06') {
      var attentionHeading = root.querySelector('[data-overview-attention-heading]');
      if (attentionHeading) attentionHeading.textContent = needsAttention ? 'דורש תשומת לב' : 'מצב הטיול';
      if (attentionLink) attentionLink.setAttribute('aria-label', needsAttention ? 'פתיחת הפריט שדורש תשומת לב' : 'פתיחת תוכנית הטיול');
      var attentionIcon = root.querySelector('[data-overview-attention] .overview-status-icon i');
      if (attentionIcon) {
        attentionIcon.classList.toggle('fa-triangle-exclamation', needsAttention);
        attentionIcon.classList.toggle('fa-circle-check', !needsAttention);
      }
    }
  }

  async function resolveCloudTrip(seedTrip, token, opening) {
    if (!remoteTripContext()) return null;
    var request = ++tripRequest;
    var before = signature(localTrip());
    function current() { return remoteTripContext() && request === tripRequest; }
    if (!cloud || !tripId) return localTrip() || (matchingTrip(seedTrip) ? seedTrip : null);
    try {
      if (token) {
        if (inviteAttempted) return null;
        inviteAttempted = true;
        var invitation = await cloud.acceptTripInvite(token);
        if (!current()) return null;
        if (!invitation?.accepted) {
          if (invitation?.reason === 'SIGNED_OUT') sessionStorage.setItem('travelmate-pending-invite', location.href);
          return null;
        }
        var invitedOwner = String(invitation.trip?.owner_id || '');
        if (!invitedOwner || String(invitation.trip?.trip_id || '') !== tripId ||
            (routeOwner && invitedOwner !== routeOwner)) return null;

        // Keep the invite route ineligible for local presentation until its scoped fetch succeeds.
        var invitedTrip = await cloud.getTrip(tripId, invitedOwner);
        if (!current() || !invitedTrip || String(invitedTrip.id) !== tripId ||
            String(invitedTrip.ownerId || '') !== invitedOwner) return null;
        var cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete('invite');
        cleanUrl.searchParams.set('owner', invitedOwner);
        history.replaceState({}, '', cleanUrl.href);
        tripOwner = routeOwner = invitedOwner;
        routeInvite = '';
        window.dispatchEvent(new CustomEvent('travelmate:invite-accepted'));
        return current() ? invitedTrip : null;
      }
      if (!current() || !tripUser) return null;
      var cloudTrip = await cloud.getTrip(tripId, String(tripOwner || tripUser), opening);
      if (!current()) return null;
      var latest = localTrip();
      // Cloud may already have updated Store; another local edit may be newer than this response.
      if (latest && signature(latest) !== before) return latest;
      if (matchingTrip(cloudTrip)) {
        if (!tripOwner) tripOwner = String(cloudTrip.ownerId || '');
        return cloudTrip;
      }
      return latest || null;
    } catch (error) {
      if (!current()) return null;
      if (/AUTH_CONTEXT_CHANGED|AUTH_REQUIRED/.test(String(error && (error.code || error.message)))) { rejectTripAuthority(); return null; }
      if (/MFA_REQUIRED/.test(String(error && (error.code || error.message)))) { tripPhase = 'LOCAL_ONLY'; return null; }
      console.error('TravelMate cloud trip load failed', error);
      if (token) return null;
      return localTrip() || (matchingTrip(seedTrip) ? seedTrip : null);
    }
  }

  function scheduleCloudRefresh(seedTrip) {
    if (!cloud || !tripId || !seedTrip || !remoteTripContext()) return;
    var epoch = tripEpoch;
    var openingMutation = seedTrip.syncMutationId;
    var run = function () {
      if (epoch !== tripEpoch || !currentTripContext()) return;
      // An opening read can recover a pending save, but must not replay a later failed edit.
      var latest = localTrip();
      if (latest && String(latest.ownerId) === tripUser && latest.syncStatus === 'failed' &&
          latest.syncMutationId && latest.syncMutationId !== openingMutation) return;
      resolveCloudTrip(seedTrip, null, {mutation:openingMutation}).then(function (cloudTrip) {
        if (epoch !== tripEpoch || !currentTripContext() || !cloudTrip) return;
        if (presentationSignature(cloudTrip) !== renderedTripSignature) renderTrip(cloudTrip);
        window.dispatchEvent(new CustomEvent('travelmate:trip-cloud-refreshed', { detail: { id: tripId, ownerId: cloudTrip.ownerId } }));
      }).catch(function () {});
    };
    setTimeout(function () {
      if (epoch !== tripEpoch || !currentTripContext()) return;
      if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2000 });
      else run();
    }, 2800);
  }

  async function startTripPage() {
    var epoch = tripEpoch;
    try {
      if (tripAuthPending) await tripAuthPending;
      if (epoch !== tripEpoch || !currentTripContext()) return null;
      var financeVersion = budgetSessionVersion;
      var registration = subscribeTripAuth(epoch);
      var session = cloud && cloud.getSession ? await cloud.getSession() : null;
      if (epoch !== tripEpoch || !currentTripContext()) return null;
      if (registration) await registration;
      if (epoch !== tripEpoch || !currentTripContext()) return null;
      var user = session && session.user ? String(session.user.id) : '';
      var lineage = sessionLineage(session);
      if (!session && !tripUser && !inviteAttempted && new URLSearchParams(location.search).get('invite')) {
        sessionStorage.setItem('travelmate-pending-invite', location.href);
        if (currentTripContext()) {
          try { retireTrip('DEPARTED'); }
          finally { location.replace('../../index.html'); }
        }
        return null;
      }
      // Offline absence does not revoke the retained local partition.
      if (!session && navigator.onLine === false) { admitBudgetSession(null); refreshOverviewFromStore(); tripPhase = 'LOCAL_ONLY'; return localTrip(); }
      if (cloud && cloud.getSession && user !== String(tripUser || '') ||
          observedLineage !== null && lineage !== observedLineage ||
          session && !lineage) {
        rejectTripAuthority(); return null;
      }
      observedLineage = lineage;
      // An auth callback can retire financial authority while the initial read is in flight.
      if(financeVersion === budgetSessionVersion)admitBudgetSession(session);
      if (tripPhase !== 'LOCAL_ONLY') tripPhase = session && navigator.onLine !== false ? 'ACTIVE' : 'LOCAL_ONLY';
      reconcileConflictAction();
      var immediateTrip = localTrip();
      var inviteToken = new URLSearchParams(location.search).get('invite');
      if (!tripOwner && immediateTrip && !inviteToken) tripOwner = String(immediateTrip.ownerId || '');
      if (immediateTrip && presentationSignature(immediateTrip) !== renderedTripSignature) renderTrip(immediateTrip);
      if (!remoteTripContext()) return immediateTrip;
      if (immediateTrip && !inviteToken) { scheduleCloudRefresh(immediateTrip); return immediateTrip; }
      if (inviteToken && inviteAttempted) return immediateTrip;
      var trip = await resolveCloudTrip(immediateTrip, inviteToken);
      if (epoch !== tripEpoch || !currentTripContext()) return null;
      if (!trip) { if (tripPhase === 'ACTIVE' && ownsTripRoute()) location.replace('../../index.html'); return null; }
      if (presentationSignature(trip) !== renderedTripSignature) renderTrip(trip);
      return trip;
    } catch (error) {
      if (epoch !== tripEpoch || !currentTripContext()) return null;
      if (/AUTH_CONTEXT_CHANGED|AUTH_REQUIRED|SIGNED_OUT/.test(String(error && (error.code || error.message)))) {
        rejectTripAuthority(); return null;
      }
      admitBudgetSession(null);
      tripPhase = 'LOCAL_ONLY'; tripRequest += 1;
      var cached = localTrip();
      if (cached && presentationSignature(cached) !== renderedTripSignature) renderTrip(cached);
      return cached;
    }
  }
  var immediateTrip = localTrip();
  var inviteToken = new URLSearchParams(location.search).get('invite');
  if (immediateTrip && !inviteToken) {
    renderTrip(immediateTrip);
    window.travelMateTripReady = Promise.resolve(immediateTrip);
    startTripPage(false);
  } else window.travelMateTripReady = startTripPage(false);
  function renderTrip(trip) {
    if (routeInvite || !currentTripContext() || !matchingTrip(trip)) return;
    if (window.TravelMateOverview06) window.TravelMateOverview06.activate();
    renderedTripSignature = presentationSignature(trip);
    function text(selector, value) { document.querySelectorAll(selector).forEach(function (node) { node.textContent = value; }); }
    function format(value) { return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value + 'T12:00:00')); }
    document.title = trip.city + ', ' + trip.country + ' - TravelMate';
    if (window.TravelMateDestinationImages) window.TravelMateDestinationImages.apply(document.querySelector('.custom-hero'), trip.city, trip.country);
    // The owner-approved V12.1 package supplies this bounded local photo catalog.
    // Unknown destinations retain the canonical owner's unavailable state.
    if (document.body?.dataset.screenId === '06') {
      var approvedPhoto = {'יפן':'japan','איטליה':'italy-clean','יוון':'greece'}[trip.country];
      var approvedHero = document.querySelector('.custom-hero');
      if (approvedPhoto && approvedHero) { approvedHero.style.setProperty('--tm-destination-image', 'url("../../assets/v121-media/' + approvedPhoto + '.jpg")'); approvedHero.dataset.destinationImage='approved-local'; }
    }
    text('[data-city]', trip.city);
    text('[data-v121-title]', trip.name || trip.title || [trip.city, trip.country].filter(Boolean).join(' · '));
    text('[data-country]', trip.country);
    text('[data-country-flag]', window.TravelMateDestinationImages ? window.TravelMateDestinationImages.flag(trip.country) : '🌍');
    if (document.body?.dataset.screenId !== '06' && window.TravelMateDestinationImages && window.TravelMateDestinationImages.flagCode) {
      var countryCode = window.TravelMateDestinationImages.flagCode(trip.country);
      if (countryCode) document.querySelectorAll('[data-country-flag]').forEach(function (node) {
        node.innerHTML = '<img class="country-flag-svg" src="https://flagcdn.com/' + countryCode.toLowerCase() + '.svg" alt="" width="28" height="20">';
      });
    }
    text('[data-days]', trip.days);
    text('[data-type]', trip.type);
    text('[data-dates]', format(trip.start) + ' – ' + format(trip.end));
    renderTripToday(trip);
    renderOverviewControlCenter(trip);
    var query = encodeURIComponent(trip.city + ', ' + trip.country);
    document.querySelectorAll('[data-maps]').forEach(function (link) { link.href = 'https://www.google.com/maps/search/?api=1&query=' + query; });
    document.querySelector('[data-wiki]').href = 'https://he.wikipedia.org/wiki/Special:Search?search=' + query;
    document.querySelector('[data-tourism]').href = 'https://www.google.com/search?q=' + encodeURIComponent('official tourism ' + trip.city + ' ' + trip.country);
    document.querySelectorAll('[data-search]').forEach(function (link) { link.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(link.dataset.search + ' ' + trip.city + ' ' + trip.country); });
    var themes = ['היכרות עם מרכז העיר והסביבה', 'אתרי החובה והתרבות המקומית', 'שכונות, אוכל ושווקים', 'טבע, פארקים ונקודות תצפית', 'יום גמיש להמלצות שהתגלו בדרך'];
    var start = new Date(trip.start + 'T12:00:00');
    var days = document.querySelector('[data-generated-days]');
    var dayLayoutKey = JSON.stringify([trip.id, trip.ownerId, tripUser, tripGeneration, trip.start, trip.end, trip.days]);
    // The planner owns these controls once it enhances the day cards.
    if (window.TravelMatePlanner && days.dataset.enhanced === 'true' &&
        renderedDayLayoutKey === dayLayoutKey && days.children.length === Number(trip.days) &&
        Array.prototype.every.call(days.children, function (card, index) {
          var date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index, 12);
          return card.classList.contains('generated-day') &&
            card.dataset.dayDate === window.TravelMateToday.localDateKey(date);
        })) { if(window.TravelMatePlanner&&window.TravelMatePlanner.activate)window.TravelMatePlanner.activate(); return; }
    days.innerHTML = '';
    for (var index = 0; index < trip.days; index += 1) {
      var date = new Date(start.getTime() + index * 86400000);
      var article = document.createElement('article');
      article.className = 'generated-day';
      article.innerHTML = '<span class="badge">יום ' + (index + 1) + '</span><div><strong>' + new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(date) + '</strong><p>' + (index === 0 ? 'הגעה, התמקמות וסיור קל ליד מקום הלינה' : index === trip.days - 1 ? 'בוקר חופשי, השלמות ויציאה לשדה התעופה' : themes[(index - 1) % themes.length]) + '</p></div>';
      days.appendChild(article);
    }
    renderedDayLayoutKey = dayLayoutKey;
    if(window.TravelMatePlanner&&window.TravelMatePlanner.activate)window.TravelMatePlanner.activate();
  }

  // An owner read withdraws financial authority before it resolves. The
  // overview remains mounted behind other views and may receive no store event.
  window.addEventListener('travelmate:trip-finance-authority-changed',function(){
    var root=document.querySelector('[data-overview-control-center]');
    if (!root?.querySelector('[data-overview-budget-title]')) return;
    var route=window.TravelMateBudgetRead?.context?.();
    var budget=renderOverviewBudget(root,route?.authority==='available' ? route.trip : null);
    // A second card can disclose an unset budget. Recompute from permitted
    // plan and lodging rows without reloading images or changing the route.
    if (!renderedTripSignature || !root.querySelector('[data-overview-attention-link]')) return;
    var trip=localTrip();
    if (!trip) return;
    var admitted=window.TravelMateToday.forDisplay(trip,window);
    var lodging=overviewLodging(window.TravelMateToday.forDisplay(trip,window,true));
    renderOverviewAttention(root,trip,admitted,lodging,nextOverviewItem(admitted),budget);
  });
  window.addEventListener('travelmate:financial-context-retired',function(){
    expenseRecoveryScopes=new WeakSet();
    admitBudgetSession(null);
    var root=document.querySelector('[data-overview-control-center]');
    if (root?.querySelector('[data-overview-budget-title]')) renderOverviewBudget(root,null);
    else document.querySelectorAll('[data-budget]').forEach(function(node){node.textContent='';});
  });

  function expenseRecoveryScope() {
    var scopes=expenseRecoveryScopes;
    var actor=tripUser, epoch=tripEpoch, generation=tripGeneration, route=location.href;
    var params=new URLSearchParams(location.search);
    if (params.getAll('id').length!==1 || params.getAll('owner').length>1 ||
        (params.has('owner') && params.get('owner')!==actor) || params.has('invite')) return null;
    function current() {
      return Boolean(actor && (tripOwner||actor)===actor && !routeInvite && navigator.onLine!==false &&
        /^(ACTIVE|LOCAL_ONLY|STORAGE_UNAVAILABLE)$/.test(tripPhase) &&
        scopes===expenseRecoveryScopes && location.href===route && epoch===tripEpoch && generation===tripGeneration &&
        tripUser===actor && currentTripContext());
    }
    if (!current()) return null;
    var scope=Object.freeze({actor:actor,tripId:String(tripId),generation:generation,current:current});
    expenseRecoveryScopes.add(scope);
    return scope;
  }


  function legacyConflictOwner(strategy) {
    if (tripPhase !== 'STORAGE_UNAVAILABLE' || !tripId || !tripUser || routeInvite ||
        navigator.onLine === false || !currentTripContext()) return '';
    var owner = tripOwner || tripUser;
    return cloud?.canResolveLegacyTripConflict?.(tripId, owner, tripUser, tripGeneration, strategy) ? owner : '';
  }

  function conflictChoiceScope(strategy) {
    var owner = legacyConflictOwner(strategy);
    if (owner) return { id: tripId, ownerId: owner, recovery: true };
    if (!remoteTripContext()) return null;
    var trip = localTrip();
    return trip && { id: trip.id, ownerId: trip.ownerId, recovery: false, trip: trip };
  }

  function renderSyncConflictBanner(trip) {
    var banner = document.querySelector('[data-sync-conflict]');
    if (!banner) return;
    var recoveryOwner = legacyConflictOwner();
    var resolvingRecovery = tripPhase === 'STORAGE_UNAVAILABLE' && conflictAction?.recovery &&
      !conflictAction.settled && currentTripContext();
    // Selecting the local version moves the trip out of conflict before
    // the server answers. Keep the decision and its result visible.
    var localChoice = trip && conflictAction?.localEpoch===tripEpoch && currentTripContext() &&
      (!conflictAction.settled || conflictAction.state==='UNCERTAIN_WRITE' && trip.syncStatus!=='synced');
    var visible = Boolean(recoveryOwner || resolvingRecovery || localChoice || trip && String(trip.syncStatus || '') === 'conflict');
    var revealed = visible && banner.dataset.syncConflictVisible !== 'true';
    banner.dataset.syncConflictVisible = String(visible);
    var localButton = banner.querySelector('[data-sync-keep-local]');
    if (localButton) localButton.hidden = Boolean(recoveryOwner && !legacyConflictOwner('local'));
    if (revealed && recoveryOwner && document.activeElement === document.body) {
      var title = banner.querySelector('strong');
      title?.setAttribute('tabindex', '-1');
      title?.focus();
    }
  }

  function refreshOverviewFromStore() {
    if (!currentTripContext()) return;
    var trip = localTrip();
    if (trip) {
      if (presentationSignature(trip) !== renderedTripSignature) renderTrip(trip);
      renderTripToday(trip);
      renderOverviewControlCenter(trip);
    } else {
      retireMissingOverview();
      var root=document.querySelector('[data-overview-control-center]');
      if(root)renderOverviewBudget(root,null);
      var lodgingOpen = document.querySelector('[data-screen41-open]');
      if (lodgingOpen) lodgingOpen.disabled = true;
    }
    renderSyncConflictBanner(trip);
  }

  function conflictBlocksAction() {
    return conflictAction && (!conflictAction.settled || conflictAction.state === 'DISPATCHED_PENDING' || conflictAction.state === 'UNCERTAIN_WRITE');
  }
  function reconcileConflictAction() {
    if (!currentTripContext() || !conflictAction) return;
    var banner = document.querySelector('[data-sync-conflict]');
    if (!banner) return;
    var trip = localTrip();
    renderSyncConflictBanner(trip);
    var blocked = conflictBlocksAction();
    Array.prototype.forEach.call(banner.querySelectorAll('button'), function (button) { button.disabled = Boolean(blocked); });
    var message = banner.querySelector('.trip-sync-conflict-copy p');
    if (message && conflictAction.state !== 'DISPATCHED_PENDING') message.textContent = conflictAction.state === 'UNCERTAIN_WRITE'
      ? 'תוצאת הסנכרון עדיין אינה ידועה. השינויים המקומיים נשמרו; הפעולה לא תישלח שוב.'
      : (conflictAction.state === 'SAFE_FAILURE' || conflictAction.state === 'NOT_DISPATCHED') ? 'לא הצלחנו לפתור את ההתנגשות כרגע. השינויים המקומיים נשמרו ולא נדרסו.' : '';
  }
  function observeConflictAction() {
    var action = conflictAction, epoch = tripEpoch;
    if (!action) return;
    reconcileConflictAction();
    action.done.then(function () {
      if (epoch === tripEpoch && currentTripContext() && action === conflictAction) reconcileConflictAction();
    });
  }
  async function resolveVisibleConflict(strategy) {
    var scope = conflictChoiceScope(strategy);
    var banner = document.querySelector('[data-sync-conflict]');
    if (!scope || !banner || !store || typeof store.resolveConflict !== 'function' || conflictBlocksAction()) return;
    var trigger = document.activeElement;
    var buttons = Array.prototype.slice.call(banner.querySelectorAll('button'));
    var message = banner.querySelector('.trip-sync-conflict-copy p');
    buttons.forEach(function (button) { button.disabled = true; });
    if (message) message.textContent = 'מסנכרן את הגרסה שבחרת…';
    var epoch = tripEpoch;
    try {
      var action = { state: 'NOT_DISPATCHED', settled: false, done: null, recovery: scope.recovery };
      if (!scope.recovery && strategy==='local') action.localEpoch=epoch;
      conflictAction = action;
      action.done = Promise.resolve().then(function () {
        var current = conflictChoiceScope(strategy);
        if (epoch !== tripEpoch || !current || current.recovery !== scope.recovery ||
            current.id !== scope.id || current.ownerId !== scope.ownerId) throw new Error('AUTH_CONTEXT_CHANGED');
        action.state = 'DISPATCHED_PENDING';
        if (scope.recovery) return store.resolveConflict(scope.id, strategy, scope.ownerId);
        var trip = current.trip;
        return store.resolveConflict(trip.id, strategy, trip.ownerId);
      }).then(function (result) {
        action.settled = true;
        action.state = result && result.resolved === true ? 'SUCCEEDED' : 'UNCERTAIN_WRITE';
        return { result: result };
      }, function (error) {
        // Cloud-choice resolution reads remote data but never writes it. A local-choice transport failure may follow a write.
        action.settled = true;
        if (action.state !== 'NOT_DISPATCHED') action.state = strategy === 'cloud' || /^(SYNC_CONFLICT_RESOLUTION_UNAVAILABLE|INVALID_CONFLICT_STRATEGY|TRIP_CONFLICT_NOT_FOUND|TRIP_CONFLICT_REMOTE_UNAVAILABLE|TRIP_EDIT_FORBIDDEN)$/.test(String(error && (error.code || error.message))) ? 'SAFE_FAILURE' : 'UNCERTAIN_WRITE';
        return { error: error };
      });
      var outcome = await action.done;
      if (outcome.error) throw outcome.error;
      var result = outcome.result;
      if (epoch !== tripEpoch || !currentTripContext()) return;
      if (result && result.trip) {
        if (!scope.recovery) {
          renderTrip(result.trip);
          renderSyncConflictBanner(result.trip);
        }
        window.location.reload();
        return;
      }
      refreshOverviewFromStore();
    } catch (error) {
      if (epoch !== tripEpoch || !currentTripContext()) return;
      console.error('TravelMate conflict resolution failed', error);
      if (message) message.textContent = 'לא הצלחנו לפתור את ההתנגשות כרגע. השינויים המקומיים נשמרו ולא נדרסו.';
      renderSyncConflictBanner(localTrip());
    } finally {
      if (epoch === tripEpoch && currentTripContext()) {
        reconcileConflictAction();
        if (scope.recovery && action?.state !== 'SUCCEEDED') {
          resumeTripStorage();
          if (banner.dataset.syncConflictVisible === 'true' && banner.contains(trigger) &&
              !trigger.disabled && document.activeElement === document.body) trigger.focus();
        }
      }
    }
  }

  var useCloudButton = document.querySelector('[data-sync-use-cloud]');
  var keepLocalButton = document.querySelector('[data-sync-keep-local]');
  if (useCloudButton) useCloudButton.addEventListener('click', function () { resolveVisibleConflict('cloud'); });
  if (keepLocalButton) keepLocalButton.addEventListener('click', function () { resolveVisibleConflict('local'); });

  renderSyncConflictBanner(null);

  ['travelmate:planner-rendered', 'travelmate:places-updated', 'travelmate:activities-updated'].forEach(function (eventName) {
    document.addEventListener(eventName, refreshOverviewFromStore);
  });
  window.addEventListener('travelmate:local-trips-updated', refreshOverviewFromStore);
  window.addEventListener('travelmate:trip-synced', refreshOverviewFromStore);
  function resumeLocalTrip() {
    refreshOverviewFromStore();
    if (tripPhase !== 'LOCAL_ONLY' || !currentTripContext() || navigator.onLine === false) return;
    var budget = window.TravelMateBudget40;
    var budgetSlot = document.body.dataset.tripView === 'budget' &&
      window.TravelMateBudgetRead?.snapshot()?.mode === 'unavailable' &&
      document.querySelector('#budget[data-v121-budget-route]');
    stopTripAuth(); tripEpoch += 1; tripPhase = 'RESTORING';
    if (budgetSlot && budget?.unmount && budget.mount) {
      // Rebind the masked route to this epoch before the new owner projection arrives.
      budget.unmount();
      budget.mount(budgetSlot);
    }
    activateTripPage();
  }
  window.addEventListener('focus', resumeLocalTrip);
  window.addEventListener('online', resumeLocalTrip);
  window.addEventListener('offline', refreshOverviewFromStore);
  window.addEventListener('travelmate:viewchange', function () { refreshVisibleOverview(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      refreshOverviewFromStore();
      if (overviewVisible()) document.dispatchEvent(new CustomEvent('travelmate:overview-clock'));
    } else cancelOverviewBoundary();
  });

  var writeForbiddenNoticeTimer = null, cancelNoticeExpiry = null;
  function retireWriteNotice(preserve) {
    clearTimeout(writeForbiddenNoticeTimer);
    if (preserve) return;
    if (cancelNoticeExpiry) cancelNoticeExpiry();
    var notice = document.querySelector('[data-sync-write-notice]');
    if (notice) notice.hidden = true;
  }
  function armWriteNotice(notice) {
    clearTimeout(writeForbiddenNoticeTimer);
    if (cancelNoticeExpiry) cancelNoticeExpiry();
    var noticeEpoch = tripEpoch;
    cancelNoticeExpiry = function () { noticeEpoch = -1; };
    writeForbiddenNoticeTimer = setTimeout(function () { if (noticeEpoch === tripEpoch && currentTripContext()) notice.hidden = true; }, 6500);
  }
  window.addEventListener('travelmate:trip-write-forbidden', function (event) {
    var trip = localTrip();
    if (!trip || !event.detail || String(event.detail.id) !== String(trip.id)) return;
    var eventOwner = event.detail.ownerId;
    if (eventOwner != null && String(eventOwner) !== '' && String(eventOwner) !== String(trip.ownerId == null ? tripOwner : trip.ownerId)) return;
    refreshOverviewFromStore();
    var notice = document.querySelector('[data-sync-write-notice]');
    if (!notice) return;
    notice.hidden = false;
    armWriteNotice(notice);
  });
})();
