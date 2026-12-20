(function () {
  'use strict';
  if (window.TravelMateAppShell) return;
  var root = document.documentElement;
  var header = document.querySelector('body.home-page .home-sidebar, body:not(.home-page) .mobile-header');
  function measureHeader() {
    var height = header && header.getBoundingClientRect().height;
    if (height > 0) root.style.setProperty('--tm-shell-header-height', Math.ceil(height) + 'px');
  }
  if (header && window.ResizeObserver) new ResizeObserver(measureHeader).observe(header);
  measureHeader();
  var capacitor = window.Capacitor;
  var bars = null;
  if (capacitor && capacitor.isNativePlatform && capacitor.isNativePlatform()) {
    root.dataset.nativeShell = capacitor.getPlatform();
    bars = capacitor.Plugins && capacitor.Plugins.SystemBars;
    if (!bars && capacitor.registerPlugin) bars = capacitor.registerPlugin('SystemBars');
  }
  function syncBarContrast() {
    if (bars && bars.setStyle) bars.setStyle({style:root.dataset.theme === 'dark' ? 'DARK' : 'LIGHT'}).catch(function () {});
  }
  syncBarContrast();
  window.addEventListener('travelmate:theme-change', syncBarContrast);
  window.addEventListener('pageshow', measureHeader);

  // The trip Hero owns the profile affordance. Keep the existing profile button and
  // its account/security behavior; only move its visual ownership out of the header.
  // A presentation lease moves the canonical controls, never clones their identity or handlers.
  var tripHeaderLease = null;
  function ownsTripHeader(node) { return !!(tripHeaderLease && tripHeaderLease.slot.isConnected && tripHeaderLease.slot.contains(node)); }
  function mountTripHeader(slot) {
    if (!slot || !slot.isConnected) return function () {};
    var focusBeforeRelease = document.activeElement;
    if (tripHeaderLease) tripHeaderLease.release();
    var entries = new Map(), retired = false, observer;
    var lease = {slot:slot,release:release};
    tripHeaderLease = lease;
    function attach(focused) {
      if (retired) return;
      if (!slot.isConnected) { release(); return; }
      ['[data-trip-profile-avatar]','.trip-notification-mobile'].forEach(function (selector, index) {
        var node = document.querySelector(selector);
        if (!node || entries.has(node)) return;
        entries.set(node,{parent:node.parentNode,next:node.nextSibling});
        // Insert a late avatar before the leased bell without moving the bell.
        var before = index === 0 ? slot.querySelector(':scope > .trip-notification-mobile') : null;
        slot.insertBefore(node, before);
      });
      if (entries.has(focused) && focused.parentNode === slot && document.activeElement === document.body) {
        focused.focus({preventScroll:true});
      }
    }
    function release() {
      if (retired) return; retired = true;
      if (observer) observer.disconnect();
      if (tripHeaderLease === lease) tripHeaderLease = null;
      entries.forEach(function (origin,node) {
        if (node.parentNode === slot && origin.parent) origin.parent.insertBefore(node,origin.next && origin.next.parentNode === origin.parent ? origin.next : null);
      });
      entries.clear();
    }
    observer = new MutationObserver(function () { attach(document.activeElement); });
    observer.observe(document.body,{subtree:true,childList:true});
    attach(focusBeforeRelease);
    return release;
  }
  ['pagehide','travelmate:account-context-changed'].forEach(function(name){window.addEventListener(name,function(){if(tripHeaderLease)tripHeaderLease.release();});});
  function syncTripProfileHero() {
    if (document.body.classList.contains('home-page')) return false;
    var hero = document.querySelector('#overview.hero');
    var avatar = document.querySelector('[data-trip-profile-avatar]');
    if (!hero || !avatar) return false;
    if (avatar.closest('[data-chat58-tools]') || ownsTripHeader(avatar)) return true;
    if (avatar.parentElement !== hero) hero.appendChild(avatar);
    avatar.classList.add('trip-profile-avatar--hero');
    avatar.setAttribute('data-profile-placement', 'hero');
    return true;
  }

  function scheduleTripProfileHero() {
    syncTripProfileHero();
    window.setTimeout(syncTripProfileHero, 0);
    window.setTimeout(syncTripProfileHero, 250);
  }

  function currentTrip() {
    var store = window.TravelMateTripStore;
    var id = new URLSearchParams(location.search).get('id');
    return store && store.getTrip ? store.getTrip(id) : null;
  }

  function setStatus(panel, message, warning) {
    var status = panel && panel.querySelector('[data-nearby-status]');
    if (!status) return;
    status.classList.remove('is-error', 'is-warning');
    if (warning) status.classList.add('is-warning');
    status.textContent = message;
  }

  function activeNearbyMood(contextual) {
    var active = contextual && contextual.querySelector('[data-contextual-mood][aria-pressed="true"]');
    return active ? String(active.dataset.contextualMood || '') : '';
  }

  function waitForNearbyReady(panel, callback) {
    if (window.TravelMateNearby) { callback(); return; }
    var settled = false;
    function finish() {
      if (settled) return;
      settled = true;
      window.removeEventListener('travelmate:nearby-ready', onReady);
      callback();
    }
    function onReady() { finish(); }
    window.addEventListener('travelmate:nearby-ready', onReady);
    window.setTimeout(function () { if (window.TravelMateNearby) finish(); }, 120);
    window.setTimeout(function () {
      if (settled) return;
      settled = true;
      window.removeEventListener('travelmate:nearby-ready', onReady);
      setStatus(panel, 'חיפוש המקומות עדיין נטען. נסה שוב בעוד רגע.', true);
    }, 5000);
  }

  function applyMoodCategory(panel, contextual) {
    var mood = activeNearbyMood(contextual);
    if (!mood) return;
    var helper = window.TravelMateTripContext;
    var preset = helper && helper.nearbyPreferencePreset ? helper.nearbyPreferencePreset(mood) : null;
    var key = preset && Array.isArray(preset.categories) && preset.categories[0];
    if (key) panel.dispatchEvent(new CustomEvent('travelmate:smart-category', {detail:{category:key}}));
  }

  function runFreeNearbySearch(panel, contextual) {
    setStatus(panel, 'מחפש מקומות קרובים לפי המיקום הנוכחי…');
    waitForNearbyReady(panel, function () {
      applyMoodCategory(panel, contextual);
      var gpsMode = panel.querySelector('[data-nearby-mode="gps"]');
      if (gpsMode && gpsMode.getAttribute('aria-pressed') !== 'true') gpsMode.click();
      window.setTimeout(function () {
        var execute = panel.querySelector('[data-nearby-execute-search]') || panel.querySelector('[data-nearby-search]');
        if (execute) execute.click();
        else setStatus(panel, 'לא הצלחנו להפעיל את החיפוש כרגע. נסה שוב.', true);
      }, 0);
    });
  }

  function runTimeFitNearbySearch(panel, contextual) {
    var trip = currentTrip();
    var helper = window.TravelMateTripContext;
    var input = contextual.querySelector('[data-contextual-window]');
    var available = Math.max(30, Math.min(360, Number(input && input.value) || 90));
    var mood = activeNearbyMood(contextual);
    var preset = helper && helper.nearbyPreferencePreset ? helper.nearbyPreferencePreset(mood) : null;
    if (!trip || !helper || !helper.buildNearbyRequest) {
      setStatus(panel, 'מצב התאמה לזמן עדיין נטען. נסה שוב בעוד רגע.', true);
      return;
    }
    setStatus(panel, 'מחפש מקומות ומוסיף הכוונה לחלון הזמן שבחרת…');
    waitForNearbyReady(panel, function () {
      panel.dispatchEvent(new CustomEvent('travelmate:contextual-nearby', {detail:{
        trip:trip,
        now:new Date(),
        availableMinutes:available,
        bufferMinutes:30,
        mood:preset ? preset.key : '',
        categories:preset ? preset.categories : [],
        miniRoute:contextual.querySelector('[data-contextual-mini-route]') && contextual.querySelector('[data-contextual-mini-route]').getAttribute('aria-pressed') === 'true',
        routeStops:3
      }}));
    });
  }

  // The visible Nearby card now has one clear default: free GPS search. Time-fit is
  // an explicit secondary mode and never controls the primary search button.
  function enhanceNearbyFreeSearch() {
    var panel = document.querySelector('[data-nearby-places]');
    if (!panel) return false;
    var contextual = panel.querySelector('[data-contextual-nearby]');
    if (!contextual) return false;

    var heading = contextual.querySelector(':scope > div strong');
    var copy = contextual.querySelector(':scope > div small');
    if (heading) heading.textContent = 'מה יש קרוב אליי?';
    if (copy) copy.textContent = 'חיפוש לפי GPS. הזמן הוא הכוונה בלבד; כל המקומות זמינים לבחירה.';

    var windowLabel = contextual.querySelector('[data-contextual-window-label]');
    if (windowLabel) {
      var labelText = Array.prototype.find.call(windowLabel.childNodes, function (node) { return node.nodeType === 3; });
      if (labelText) labelText.textContent = 'זמן פנוי מרבי (דקות)';
      if (!contextual.classList.contains('is-time-fit-open')) windowLabel.hidden = true;
    }

    var primary = contextual.querySelector('[data-contextual-nearby-open]');
    if (primary && primary.dataset.freeNearbyBound !== 'true') {
      primary.dataset.freeNearbyBound = 'true';
      primary.classList.add('tm-nearby-free-primary');
      primary.innerHTML = '<i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i><span>מצא לי משהו קרוב</span>';
      primary.setAttribute('aria-label', 'חיפוש חופשי של מקומות קרובים לפי GPS');
      primary.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopImmediatePropagation();
        runFreeNearbySearch(panel, contextual);
      }, true);
    }

    var timeFit = contextual.querySelector('[data-nearby-time-fit]');
    if (!timeFit && primary) {
      timeFit = document.createElement('button');
      timeFit.type = 'button';
      timeFit.className = 'tm-nearby-time-fit-action';
      timeFit.dataset.nearbyTimeFit = '';
      timeFit.setAttribute('aria-expanded', 'false');
      timeFit.innerHTML = '<i class="fa-regular fa-clock" aria-hidden="true"></i><span>הכוונה לזמן פנוי</span>';
      primary.insertAdjacentElement('afterend', timeFit);
      timeFit.addEventListener('click', function () {
        var open = !contextual.classList.contains('is-time-fit-open');
        contextual.classList.toggle('is-time-fit-open', open);
        timeFit.setAttribute('aria-expanded', String(open));
        if (windowLabel) windowLabel.hidden = !open;
        if (open && windowLabel) {
          var input = windowLabel.querySelector('input');
          if (input) input.focus({preventScroll:true});
        }
      });
    }

    var runTimeFit = contextual.querySelector('[data-nearby-time-fit-run]');
    if (!runTimeFit) {
      runTimeFit = document.createElement('button');
      runTimeFit.type = 'button';
      runTimeFit.className = 'tm-nearby-time-fit-run';
      runTimeFit.dataset.nearbyTimeFitRun = '';
      runTimeFit.innerHTML = '<i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span>חפש עם הכוונת זמן</span>';
      var route = contextual.querySelector('[data-contextual-mini-route]');
      if (route) route.insertAdjacentElement('afterend', runTimeFit);
      else contextual.appendChild(runTimeFit);
      runTimeFit.addEventListener('click', function () { runTimeFitNearbySearch(panel, contextual); });
    }

    var form = panel.querySelector('[data-nearby-free-form]');
    if (form) {
      var input = form.querySelector('[data-nearby-place-name-input]');
      var label = input && input.closest('label');
      var labelText = label && label.querySelector('span');
      if (labelText) labelText.textContent = 'מה תרצה למצוא קרוב אליך?';
      if (input) input.placeholder = 'לדוגמה: קפה, מסעדה, מוזיאון או בית מרקחת';
      if (!form.querySelector('[data-nearby-free-note]')) {
        var note = document.createElement('small');
        note.className = 'tm-nearby-free-note';
        note.dataset.nearbyFreeNote = '';
        note.textContent = 'חיפוש לפי המיקום הנוכחי. זמן ושעות פתיחה מוצגים כהכוונה בלבד ואינם מסתירים מקומות.';
        form.appendChild(note);
      }
    }

    panel.dataset.nearbyFreeDefault = 'true';
    return true;
  }

  function scheduleNearbyEnhancement() {
    var attempts = 0;
    (function retry() {
      attempts += 1;
      if (enhanceNearbyFreeSearch() || attempts >= 30) return;
      window.setTimeout(retry, 120);
    })();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      scheduleTripProfileHero();
      scheduleNearbyEnhancement();
    }, {once:true});
  } else {
    scheduleTripProfileHero();
    scheduleNearbyEnhancement();
  }

  window.addEventListener('travelmate:home-auth', scheduleTripProfileHero);
  window.addEventListener('travelmate:profile-change', scheduleTripProfileHero);
  window.addEventListener('travelmate:nearby-ready', scheduleNearbyEnhancement);
  window.addEventListener('travelmate:viewchange', function (event) {
    if (event.detail && event.detail.view === 'places') scheduleNearbyEnhancement();
  });
  document.addEventListener('travelmate:places-updated', scheduleNearbyEnhancement);

  // app.js creates the trip avatar after this shell script; observe only until the
  // first successful move, then rely on lifecycle events above.
  if (!document.body.classList.contains('home-page') && window.MutationObserver) {
    var avatarObserver = new MutationObserver(function () {
      if (syncTripProfileHero()) avatarObserver.disconnect();
    });
    avatarObserver.observe(document.body, {childList:true,subtree:true});
  }

  // Feature feedback is a presentation surface; the existing History owner
  // retains Back handling. It has no router, modal stack or persistent state.
  var featureStatus = null, featureTrigger = null, featureStyles = new WeakMap();
  function featureHistory(){return window.TravelMateHistory || window.TravelMateHomeNavigation;}
  function closeFeatureStatus(restore) {
    if (!featureStatus) return;
    var panel = featureStatus, trigger = featureTrigger;
    var focused = document.activeElement;
    // Back can close a foreground overlay first and restore its own opener.
    var ownsFocus = !focused || focused === document.body || focused === trigger || panel.contains(focused);
    featureStatus = null; featureTrigger = null; panel.remove();
    if (featureHistory()) featureHistory().closeOverlay('feature-status');
    if (restore !== false && ownsFocus && trigger && trigger.isConnected) trigger.focus();
  }
  function showFeatureStatus(trigger) {
    if (!trigger || !trigger.isConnected) return;
    if (featureStatus) closeFeatureStatus(false);
    var panel = document.createElement('aside'), text = document.createElement('p'), close = document.createElement('button');
    panel.dataset.featureStatus = ''; panel.setAttribute('role', 'status'); panel.setAttribute('dir', 'rtl');
    var label = trigger.getAttribute('aria-label') || trigger.textContent.trim();
    text.textContent = (label ? label + ': ' : '') + (trigger.title || 'היכולת המבוקשת עדיין אינה זמינה');
    close.type = 'button'; close.dataset.featureStatusClose = ''; close.textContent = 'סגירה';
    close.addEventListener('click', function () { closeFeatureStatus(); });
    panel.append(text, close);
    // Stay within the current owner's focus boundary (e.g. Screen25/Weather).
    (trigger.closest('[role="dialog"],.modal-backdrop') || document.body).append(panel);
    featureStatus = panel; featureTrigger = trigger;
    if (featureHistory()) featureHistory().pushOverlay('feature-status', closeFeatureStatus);
    close.focus();
  }
  function enableFeatureFeedback() {
    document.querySelectorAll('[data-v121-unavailable="true"]').forEach(function (control) {
      if (control.dataset.featureFeedbackReady) return;
      control.dataset.featureFeedbackReady = 'true'; control.setAttribute('aria-disabled', 'true');
      // Match the existing disabled rendering before enabling real activation.
      // Inline computed values are scoped to this specific approved control.
      if (control.disabled) { featureStyles.set(control, control.getAttribute('style')); preserveFeatureAppearance(control); }
      if (!/^(BUTTON|A)$/.test(control.tagName)) { control.tabIndex = 0; control.setAttribute('role', 'button'); }
    });
    if (featureStatus && (!featureTrigger || !featureTrigger.isConnected)) closeFeatureStatus(false);
  }
  function preserveFeatureAppearance(control) {
    var original = featureStyles.get(control);
    if (original === undefined) return;
    if (original === null) control.removeAttribute('style'); else control.setAttribute('style', original);
    control.disabled = true;
    var appearance = getComputedStyle(control), values = {};
    ['color','background-color','border-top-color','border-right-color','border-bottom-color','border-left-color','opacity','cursor'].forEach(function (name) { values[name] = appearance.getPropertyValue(name); });
    Object.keys(values).forEach(function (name) { control.style.setProperty(name, values[name]); });
    control.disabled = false;
  }
  window.addEventListener('click', function (event) {
    var trigger = event.target.closest && event.target.closest('[data-v121-unavailable="true"]');
    if (!trigger) return;
    event.preventDefault(); event.stopImmediatePropagation(); showFeatureStatus(trigger);
  }, true);
  window.addEventListener('keydown', function (event) {
    if (featureStatus && event.key === 'Escape') {
      var calendar = event.target.closest?.('.v121-activity-page[data-wave-screen="44"][aria-modal="true"]');
      if (calendar && !calendar.closest('[hidden],[inert]') &&
          calendar.contains(document.activeElement) && !calendar.contains(featureStatus)) {
        closeFeatureStatus(false);
        return;
      }
      event.preventDefault(); event.stopImmediatePropagation(); closeFeatureStatus(); return;
    }
    var trigger = event.target.closest && event.target.closest('[data-v121-unavailable="true"]');
    if (!trigger || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault(); event.stopImmediatePropagation(); showFeatureStatus(trigger);
  }, true);
  // Only the admitted trip surfaces create unavailable controls in Phase 0.
  // Keep the independent home/pilot owner's observer lifecycle unchanged.
  var featureObserver = document.body.dataset.screenId === '06' ? new MutationObserver(enableFeatureFeedback) : null;
  function observeFeatureControls() {
    if (featureObserver) featureObserver.observe(document.body, {childList:true,subtree:true,attributes:true,attributeFilter:['data-v121-unavailable']});
    enableFeatureFeedback();
  }
  window.addEventListener('travelmate:theme-change', function () {
    document.querySelectorAll('[data-feature-feedback-ready]').forEach(preserveFeatureAppearance);
  });
  observeFeatureControls();
  window.addEventListener('pageshow', observeFeatureControls);
  window.addEventListener('pagehide', function () { if (featureObserver) featureObserver.disconnect(); closeFeatureStatus(false); });
  window.addEventListener('travelmate:account-context-changed', function () { closeFeatureStatus(false); });

  // Read-only diagnostics: no second source of inset values or persisted state.
  window.TravelMateAppShell = {snapshot:function () {
    var style = getComputedStyle(root);
    return {top:style.getPropertyValue('--tm-safe-top').trim(),bottom:style.getPropertyValue('--tm-safe-bottom').trim(),headerHeight:style.getPropertyValue('--tm-shell-header-height').trim(),viewportHeight:window.visualViewport ? window.visualViewport.height : innerHeight};
  }, syncTripProfileHero:syncTripProfileHero, enhanceNearbyFreeSearch:enhanceNearbyFreeSearch, mountTripHeader:mountTripHeader, ownsTripHeader:ownsTripHeader};
})();

/* V12.1 opt-in presentation pilot. Existing controllers retain all data/actions. */
(function installProfileSettingsPilot() {
  'use strict';
  var choices = new URLSearchParams(location.search).getAll('v12pilot');
  var requested = choices.length === 1 ? choices[0] : null;
  var accountPilot = /^(profile|settings)$/.test(requested || '');
  var destinationRoot = document.getElementById('modal-destination');
  if ((!accountPilot && !destinationRoot) ||
      !document.body.classList.contains('home-page') || !window.TravelMateAppShell) return;
  if (window.TravelMateAppShell.pilot) return;
  var active = null, epoch = 0, stopped = false, observer = null, queued = false, observedChild = null;
  var closeSelectors = {profile:'[data-cloud-account-close]', settings:'[data-security-close]', destination:'[data-close]'};
  var roots = {profile:'[data-cloud-account-backdrop]', settings:'[data-security-dialog]'};
  var pending = false, dismissal = null, restoring = false, discard = null;
  function destinationBinding() {
    try {
      var provider = window.TravelMateCloud, api = window.TravelMateWizardDraft;
      if (!provider || !api || typeof api.current !== 'function') return null;
      var draft = api.current(), proof = typeof api.continuity === 'function' ? api.continuity() : null;
      if (!draft || draft.active !== true || provider !== window.TravelMateCloud || api !== window.TravelMateWizardDraft) return null;
      return {provider:provider, api:api, owner:draft.ownerId, generation:draft.generation,
        revision:draft.revision, path:location.pathname, known:!!(proof && proof.known === true),
        continuity:proof && proof.revision};
    } catch (error) { return null; }
  }
  function sameDestination(a, b, allowRevision) {
    return !!(a && b && a.provider === b.provider && a.api === b.api && a.owner === b.owner &&
      a.generation === b.generation && (allowRevision || a.revision === b.revision) && a.path === b.path &&
      a.known === b.known && a.continuity === b.continuity);
  }
  function closeDismissalResources(record) {
    if (!record) return;
    if (record.channel) { record.channel.port1.close(); record.channel.port2.close(); record.channel = null; }
    if (record.frame !== undefined && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(record.frame);
    if (record.lease) { record.lease.release(); record.lease = null; }
  }
  function clearDismissal(record) {
    if (dismissal !== record) return;
    dismissal = null;
    closeDismissalResources(record);
  }
  function beginDismissal(view, event) {
    if (dismissal) clearDismissal(dismissal);
    var handoff = window.TravelMateModalHandoff, lease = null;
    try { if (handoff && typeof handoff.captureFocusLease === 'function') lease = handoff.captureFocusLease(view.backdrop, null); } catch (error) {}
    var binding = destinationBinding();
    if (stopped || active !== view) { if (lease) lease.release(); return; }
    var record = {view:view, event:event, epoch:epoch, path:location.pathname,
      binding:binding, lease:lease, leaseRequired:!!(handoff && typeof handoff.captureFocusLease === 'function'), channel:null};
    dismissal = record;
    function settle() {
      if (dismissal !== record) { closeDismissalResources(record); return; }
      if (record.event && record.event.eventPhase !== 0) { closeDismissalResources(record); return; }
      var open = view.backdrop.isConnected && view.backdrop.classList.contains('open');
      var current = !stopped && !active && epoch === record.epoch && location.pathname === record.path &&
        sameDestination(record.binding, destinationBinding()) && record.lease && record.lease.current();
      var focused = document.activeElement;
      var focusOwned = focused === document.body || focused === document.documentElement || view.panel.contains(focused);
      closeDismissalResources(record);
      record.event = null;
      if (!open) { clearDismissal(record); return; }
      // A canceled dismissal may reacquire only its own unchanged presentation.
      // A newer modal/focus owner remains fenced until canonical visibility changes.
      if (current && focusOwned) { clearDismissal(record); sync(); }
    }
    if (typeof window.MessageChannel === 'function') {
      record.channel = new window.MessageChannel();
      record.channel.port1.onmessage = settle;
      record.channel.port2.postMessage(null);
    } else if (typeof window.requestAnimationFrame === 'function') {
      record.frame = window.requestAnimationFrame(settle);
    } // Without a task boundary, canonical visibility/fresh activation owns settlement.
  }
  function destinationOwner() {
    return active && active.mode === 'destination' ? active : dismissal && dismissal.view;
  }
  function destinationContinuityChanged() {
    var view = destinationOwner();
    if (!view) return;
    var binding = destinationBinding();
    if (destinationOwner() !== view) return; // A getter may synchronously retire this view.
    if (!view.binding || !view.binding.known || !binding || !binding.known || !sameDestination(view.binding, binding)) invalidate();
  }
  function refreshPilotTrips() {
    if (active?.mode === 'profile') active.refreshTrips?.(false);
  }
  function homeAuthChanged(event) {
    if (!destinationOwner()) { invalidate(); return; }
    if (!event.detail || event.detail.authenticated !== true) { invalidate(); return; }
    destinationContinuityChanged();
  }
  function captureDiscard(event) {
    discard = null;
    if (!active || active.mode !== 'destination' || !active.panel.contains(event.target) ||
        !event.target.closest('[data-wizard-cancel]')) return;
    discard = {view:active, event:event, binding:destinationBinding()};
  }
  function draftChanged() {
    var view = destinationOwner();
    if (!view) return;
    var binding = destinationBinding(), marker = discard;
    if (destinationOwner() !== view) return;
    if (marker && marker.view === view && marker.event.eventPhase !== 0 && marker.binding &&
        sameDestination(view.binding, marker.binding) && sameDestination(marker.binding, binding, true) &&
        binding.revision === marker.binding.revision + 1) {
      view.binding = binding; discard = null; return;
    }
    if (!sameDestination(view.binding, binding)) invalidate();
  }
  function guardDestinationAction(event) {
    var view = destinationOwner(), target = event.target;
    if (!view || !target || !view.panel.contains(target)) return;
    if (event.type === 'keydown' && (event.key === 'Escape' || event.key === 'Tab')) return;
    if (target.closest && (target.closest('[data-close]') || target.closest('[data-navo-close]'))) return;
    var before = view.binding, current = destinationBinding(), allowed = false;
    try {
      var provider = before && before.provider;
      var storage = provider && typeof provider.localStorageStatus === 'function' && provider.localStorageStatus();
      allowed = !dismissal && sameDestination(before, current) && (!before.owner || before.known) &&
        provider === window.TravelMateCloud && typeof provider.currentUserId === 'function' &&
        typeof provider.currentIdentityGeneration === 'function' &&
        String(provider.currentUserId() || '') === String(before.owner || '') &&
        provider.currentIdentityGeneration() === before.generation && storage && storage.state === 'READY' &&
        String(storage.userId || '') === String(before.owner || '') &&
        (storage.generation === undefined || storage.generation === before.generation) &&
        sameDestination(current, destinationBinding());
    } catch (error) { allowed = false; }
    if (allowed && destinationOwner() === view) return;
    // A proof getter may already have retired this view. Cancel this original
    // action too, without invalidating a newer owner created by that teardown.
    event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    else event.stopPropagation();
    if (destinationOwner() === view) invalidate();
  }
  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    var node = element('i', 'fa-solid fa-' + name);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }
  function button(label, action, glyph) {
    var node = element('button', 'tm121-action');
    node.type = 'button';
    node.dataset.pilotAction = action;
    if (glyph) node.appendChild(icon(glyph));
    node.appendChild(element('span', '', label));
    return node;
  }
  function add(view, parent, node) {
    parent.appendChild(node);
    view.added.push(node);
    return node;
  }
  // Move actual controls with their listeners, identity and value; never clone them.
  function eligibleFocus(view, node) {
    if (!node || !node.isConnected || !view.panel.contains(node) ||
        !node.getClientRects().length || getComputedStyle(node).visibility !== 'visible') return false;
    for (var parent = node; parent; parent = parent.parentElement) {
      if (parent.hidden || parent.inert) return false;
    }
    return true;
  }
  function retainFocus(view, node, ticket, owner) {
    // Removal can reset focus to body. Never override a newer owner or focus target.
    if (stopped || ticket !== epoch || active !== owner || !eligibleFocus(view, node)) return;
    if (document.activeElement === document.body || document.activeElement === document.documentElement) {
      node.focus({preventScroll:true});
    }
  }
  function move(view, node, parent) {
    if (!node || !node.parentNode) return;
    var focused = document.activeElement, ticket = epoch;
    var retain = node.contains(focused) && eligibleFocus(view, focused);
    var marker = document.createComment('v12-pilot-return');
    node.parentNode.insertBefore(marker, node);
    view.moves.push({node:node, marker:marker});
    parent.appendChild(node);
    if (retain) retainFocus(view, focused, ticket, view);
  }
  function card(view, parent, title, glyph, tone) {
    var node = add(view, parent, element('section', 'tm121-card ' + (tone || '')));
    var heading = element('h3', 'tm121-card-title');
    heading.append(icon(glyph), element('span', '', title));
    node.appendChild(heading);
    return node;
  }
  function gap(view, parent, label, key) {
    var node = add(view, parent, element('p', 'tm121-gap', label));
    node.dataset.pilotGap = key;
    return node;
  }
  function makeDock(view) {
    var dock = add(view, view.panel, element('nav', 'tm121-dock'));
    dock.setAttribute('aria-label', 'ניווט');
    dock.dataset.pilotDock = '';
    if (view.mode === 'destination') {
      [['בית','home','house'],['מקומות','places','location-dot'],['טיול חדש','new-trip','compass'],
        ['הטיולים שלי','trips','suitcase'],['עוד','more','bars']].forEach(function (entry) {
        var control = button(entry[0], entry[1], entry[2]);
        if (entry[1] === 'new-trip') { control.setAttribute('aria-current','page'); control.disabled = true; }
        if (entry[1] === 'places' || entry[1] === 'more' && !actionTarget('more')) control.disabled = true;
        dock.appendChild(control);
      });
      view.dock = dock;
      syncDestinationDock(view);
      return;
    }
    [['בית','home','house'],['מקומות','places','location-dot'],['טיול חדש','new-trip','plus'],
      ['הטיולים שלי','trips','suitcase'],[view.mode === 'profile' ? 'פרופיל' : 'הגדרות','current',view.mode === 'profile' ? 'user' : 'gear']]
      .forEach(function (entry) {
        var control = button(entry[0], entry[1], entry[2]);
        if (entry[1] === 'current') { control.setAttribute('aria-current','page'); control.disabled = true; }
        if (entry[1] === 'places') {
          control.disabled = true;
          control.title = 'חיפוש מקומות מחוץ לטיול אינו מחובר בגרסת הבסיס';
          control.setAttribute('aria-describedby','tm121-navigation-gap');
        }
        dock.appendChild(control);
      });
    var note = gap(view, view.panel, 'תצוגת ניסיון: יעד הניווט החמישי ממתין להכרעה; מקומות מחוץ לטיול טרם מחובר.', 'external-dock');
    note.id = 'tm121-navigation-gap';
  }
  var datesHelpHistory = 'wizard-dates-guidance';
  function datesGuidance(stage) {
    var start = stage.querySelector('[data-wizard-dates-departure]');
    var end = stage.querySelector('[data-wizard-dates-return]');
    var duration = stage.querySelector('[data-wizard-dates-duration]');
    var next = stage.querySelector('[data-wizard-dates-continue]');
    if (!start || !end || !duration || !next) return 'פרטי התאריכים אינם זמינים כרגע.';
    if (start.validity.badInput || end.validity.badInput) return 'בדקו ששני התאריכים תקינים.';
    if (!start.value && !end.value) return 'בחרו תאריך יציאה ותאריך חזרה ביומן.';
    if (!start.value) return 'בחרו תאריך יציאה.';
    if (!end.value) return 'בחרו תאריך חזרה.';
    if (end.value < start.value) return 'תאריך החזרה קודם לתאריך היציאה. בחרו טווח לפי הסדר.';
    var validation=stage.querySelector('[data-wizard-dates-status]')?.textContent.trim();
    if(validation)return validation;
    if (!start.validity.valid || !end.validity.valid || next.disabled || !duration.textContent.trim() ||
        duration.textContent.trim() === '—') return 'בדקו את טווח התאריכים בהודעות של שלב התאריכים.';
    return 'משך הטיול לפי התאריכים שנבחרו: ' + duration.textContent.trim() + '.';
  }
  function closeDatesGuidance(view, restoreFocus, closeHistory) {
    var help = view.datesGuidance;
    if (!help) return;
    var focused=document.activeElement;
    var ownsFocus=help.root.contains(focused)||focused===document.body||focused===document.documentElement;
    view.datesGuidance = null;
    help.root.remove();
    help.inert.forEach(function (entry) { if (entry[0].isConnected) entry[0].inert = entry[1]; });
    if (closeHistory && history.state?.travelMateHomeOverlay === datesHelpHistory) help.navigation.closeOverlay(datesHelpHistory);
    if (restoreFocus && ownsFocus && active === view && view.backdrop.dataset.wizardStage === 'dates' &&
        sameDestination(view.binding, destinationBinding())) {
      var opener = help.opener.getAttribute('data-wizard-dates-help') !== null && eligibleFocus(view, help.opener)
        ? help.opener : Array.from(view.panel.querySelectorAll('[data-wizard-dates-help]')).find(function (node) { return eligibleFocus(view,node); });
      opener?.focus({preventScroll:true});
    }
  }
  function openDatesGuidance(view, opener) {
    var stage = view.panel.querySelector('[data-wizard-dates-step]:not([hidden])');
    var navigation = window.TravelMateHomeNavigation;
    if (!stage || !navigation?.pushOverlay || !navigation.closeOverlay || history.state?.travelMateHomeOverlay ||
        active !== view || view.datesGuidance || !sameDestination(view.binding, destinationBinding())) return;
    var root = element('section', 'tm121-card');
    root.dataset.wizardDatesGuidance = '';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'tm121-dates-guidance-title');
    var heading = element('h3','tm121-card-title','עזרה בבחירת תאריכים');
    heading.id = 'tm121-dates-guidance-title';
    heading.tabIndex = -1;
    root.append(heading, element('p','',datesGuidance(stage)));
    if (stage.querySelector('[data-wizard-dates-flexible]')?.checked) {
      root.append(element('p','','סימנתם שהתאריכים גמישים.'));
    }
    var close = element('button','tm121-action','חזרה לתאריכים');
    close.type = 'button';
    close.dataset.wizardDatesGuidanceClose = '';
    close.style.minHeight = '44px';
    root.append(close);
    close.addEventListener('click', function () { closeDatesGuidance(view,true,true); });
    root.addEventListener('keydown', function (event) {
      if (event.key === 'Tab') { event.preventDefault(); close.focus(); }
    });
    var inert = Array.from(view.panel.children).map(function (node) {
      return [node, node.inert];
    });
    inert.forEach(function (entry) { entry[0].inert = true; });
    view.panel.prepend(root);
    view.datesGuidance = {root:root,opener:opener,inert:inert,navigation:navigation};
    navigation.pushOverlay(datesHelpHistory, function () { closeDatesGuidance(view,true,false); });
    heading.focus();
  }

  // Dates has a lazy Home orb. Load only on an explicit request, then use
  // the same guarded modal handoff as an already initialized assistant.
  function datesMateLoader(view) {
    try {
      var api = window.TravelMateFeatures, nav = window.navigation;
      if (window.TravelMateMateHandoff || !view.binding?.owner || !view.binding.known ||
          !nav?.currentEntry?.key || typeof nav.traverseTo !== 'function' ||
          typeof api?.ensureAssistant !== 'function' || !window.TravelMateModalHandoff?.destinationToMate ||
          !document.querySelector('.ai-orb[data-ai-shell]:not(:disabled)')) return null;
      return api;
    } catch (_) { return null; }
  }
  async function requestDatesMate(view, control) {
    var loader = view.datesLoader, binding = destinationBinding(), route = location.href;
    if (!loader || loader !== datesMateLoader(view) || !sameDestination(view.binding, binding)) return;
    var stage = view.presentationRevision, entry = window.navigation.currentEntry;
    view.datesOpening = true;
    view.datesLoadFailed = false;
    control.setAttribute('aria-busy', 'true');
    try {
      var ready = await loader.ensureAssistant();
      if (ready !== true) { view.datesLoadFailed = true; return; }
      if (loader !== window.TravelMateFeatures || stopped || active !== view ||
          dismissal || view.presentationRevision !== stage || view.backdrop.dataset.wizardStage !== 'dates' ||
          !view.backdrop.classList.contains('open') || route !== location.href ||
          entry !== window.navigation.currentEntry || !sameDestination(binding, destinationBinding()) ||
          !eligibleFocus(view, control) || (document.activeElement !== control && document.activeElement !== document.body) ||
          !actionTarget('mate')) return;
      // Re-enter through the real dock so its capture-phase ownership and
      // storage checks also cover the time spent loading.
      syncDestinationDock(view);
      if (active === view && !view.datesLoader && !control.disabled) {
        view.datesOpening = false;
        control.click();
      }
    } catch (_) {
      view.datesLoadFailed = true;
    } finally {
      view.datesOpening = false;
      control.removeAttribute('aria-busy');
      if (active === view) syncDestinationDock(view);
    }
  }
  function syncDestinationDock(view) {
    if (!view || view.mode !== 'destination' || !view.dock ||
        !view.backdrop.classList.contains('open')) return;
    var center = view.dock.querySelector('[data-pilot-action="new-trip"]') ||
      view.dock.querySelector('[data-pilot-action="mate"]');
    if (!center) return;
    var dates = view.backdrop.dataset.wizardStage === 'dates';
    var preferences = view.backdrop.dataset.wizardStage === 'preferences';
    var draft = preferences && window.TravelMateWizardDraft;
    var scoped = draft && typeof draft.tripPreferences === 'function' && draft.tripPreferences();
    if (!dates && view.datesGuidance) closeDatesGuidance(view,false,true);
    var datesPanel = dates && view.panel.querySelector('[data-wizard-dates-step]');
    if (datesPanel && !view.datesGuidanceLauncher) {
      view.datesGuidanceLauncher = add(view, datesPanel,
        button('עזרה בבחירת תאריכים','dates-help','circle-question'));
      view.datesGuidanceLauncher.dataset.wizardDatesHelp = '';
      view.datesGuidanceLauncher.style.minHeight = '44px';
    }
    var available = preferences ? scoped && scoped.selection && scoped.selection.budgetValid === true : actionTarget('mate');
    view.datesLoader = dates && !available ? datesMateLoader(view) : null;
    if (view.datesLoader) available = true;
    if (!dates) view.datesLoadFailed = false;
    var unavailable = dates && (!available || (view.datesLoader && view.datesLoadFailed));
    var availabilityNote = view.panel.querySelector('[data-mate-availability]');
    if (unavailable && !availabilityNote) {
      availabilityNote = add(view, view.panel, element('p', 'tm121-gap', 'לא ניתן לעבור ל־MATE בדפדפן זה כרגע. המסך והטיוטה נשמרו; אפשר להמשיך בבחירת התאריכים.'));
      availabilityNote.dataset.mateAvailability = '';
      availabilityNote.id = 'tm121-mate-availability';
      availabilityNote.setAttribute('role', 'status');
      availabilityNote.setAttribute('aria-live', 'polite');
    }
    if (availabilityNote) availabilityNote.hidden = !unavailable;
    if (unavailable) center.setAttribute('aria-describedby', 'tm121-mate-availability');
    else center.removeAttribute('aria-describedby');
    var symbol = center.querySelector('i'), label = center.querySelector('span');
    center.dataset.pilotAction = dates || preferences ? 'mate' : 'new-trip';
    if (label) label.textContent = dates || preferences ? 'MATE' : 'טיול חדש';
    if (symbol) symbol.className = dates || preferences ? 'tm121-mate-orb' : 'fa-solid fa-compass';
    if (dates || preferences) {
      center.removeAttribute('aria-current');
      center.disabled = !available;
      center.setAttribute('aria-label', center.disabled ? 'MATE אינו זמין כעת' : 'פתיחת MATE');
      center.title = center.disabled ? 'MATE אינו זמין כעת' : '';
    } else {
      center.setAttribute('aria-current', 'page');
      center.removeAttribute('aria-label');
      center.title = '';
      center.disabled = true;
    }
  }
  function decorateProfile(view) {
    var host = view.panel.querySelector('[data-smart-profile]');
    if (!host) return false;
    var head = host.querySelector('.cloud-smart-profile-head');
    var hero = add(view, host, element('header','tm121-profile-cover'));
    host.insertBefore(hero, host.firstChild);
    hero.appendChild(element('h2','','פרופיל'));
    gap(view, hero, 'תמונת שער אישית לא הוגדרה', 'profile-cover-source');
    hero.appendChild(button('הגדרות','settings','gear'));
    move(view, head, hero);
    var stats = card(view, host, 'הטיולים שלך', 'suitcase');
    stats.classList.add('tm121-metrics');
    // No fabricated rating/photo/place counts from the approved example.
    var count;
    ['מקומות שביקרתי','טיולים','תמונות','דירוג'].forEach(function (label, index) {
      var cell = element('div','tm121-metric');
      cell.append(element('strong','','—'), element('span','',label));
      if (index === 1) count = cell.querySelector('strong');
      stats.appendChild(cell);
    });
    gap(view, stats, 'ספירת מקומות, תמונות ודירוג אינה מחוברת לתצוגה זו.', 'profile-metrics');
    var trips = card(view, host, 'טיולים אחרונים', 'suitcase');
    var tripList = element('div','tm121-recent-trips');
    trips.appendChild(tripList);
    var empty = gap(view, trips, '', 'profile-trips-empty'), ownerId, generation;
    view.refreshTrips = function (initial) {
      tripList.replaceChildren();
      count.textContent = '—';
      var cachedTrips = [], tripsReadable = false;
      try {
        var data = window.TravelMateHomeOwner?.snapshot(), actor = data?.user?.id;
        if (initial) { ownerId = actor; generation = data?.generation; }
        if (actor && actor === ownerId && data.generation === generation && data.ready && data.tripList?.showTrips === true && Array.isArray(data.trips)) {
          // Use the admitted Home list. The raw cache may also contain shared rows.
          var byId = new Map();
          data.trips.forEach(function (t) {
            if (t?.ownerId !== actor || typeof t.id !== 'string' || !t.id.trim() || t.id !== t.id.trim()) return;
            byId.set(t.id, byId.has(t.id) || t.deleted || t.deletedAt || t.deleted_at || t.deletePending ? null : t);
          });
          cachedTrips = Array.from(byId.values()).filter(Boolean);
          tripsReadable = true;
        }
      } catch (error) { cachedTrips = []; }
      if (tripsReadable) count.textContent = String(cachedTrips.length);
      empty.hidden = cachedTrips.length !== 0;
      empty.textContent = tripsReadable ? 'אין טיולים שמורים להצגה.' : 'לא ניתן לקרוא את רשימת הטיולים כעת.';
      cachedTrips.sort(function (a,b) {
        return String(b.start || '').localeCompare(String(a.start || ''));
      }).slice(0,3).forEach(function (trip) {
        var item = element('article','tm121-recent-trip');
        var images = window.TravelMateDestinationImages;
        try {
          var source = images?.cached?.(trip.city,trip.country);
          if (source) {
            var url = new URL(source,location.href);
            if (url.origin === location.origin && /^\/assets\/v121-media\/[a-z0-9-]+\.jpg$/.test(url.pathname) && !url.search && !url.hash) {
              var photo = element('img'); photo.src = url.href; photo.alt = ''; photo.loading = 'lazy'; item.appendChild(photo);
            }
          }
        } catch (error) {}
        item.append(element('strong','',String(trip.city || trip.country || 'טיול')),
          element('small','',String(trip.start || '') + ' – ' + String(trip.end || '')));
        tripList.appendChild(item);
      });
    };
    view.refreshTrips(true);
    trips.appendChild(button('הצג הכל','trips','chevron-left'));
    var prefs = host.querySelector('.cloud-declared-preferences');
    move(view, prefs, host);
    if (prefs) { prefs.classList.add('tm121-preferences'); view.classes.push([prefs,'tm121-preferences']); }
    var interests = card(view, host, 'תחומי עניין','heart');
    gap(view, interests, 'בחירת תחומי העניין נשארת בעורך הפרופיל הקיים.', 'profile-interest-cards');
    var learned = host.querySelector('[data-learned-profile-host]');
    move(view, learned, host);
    if (learned) { learned.classList.add('tm121-learned'); view.classes.push([learned,'tm121-learned']); }
    move(view, host.querySelector('.cloud-profile-privacy'), host);
    move(view, host.querySelector('.cloud-avatar-actions'), host);
    move(view, host.querySelector('[data-cloud-avatar-status]'), host);
    return true;
  }
  function decorateSettings(view) {
    var header = view.panel.querySelector(':scope > header');
    if (!header) return false;
    header.classList.add('tm121-settings-header'); view.classes.push([header,'tm121-settings-header']);
    var brand = add(view, header, element('span','tm121-brand-mark'));
    brand.appendChild(icon('gear'));
    var body = add(view, view.panel, element('div','tm121-settings-cards'));
    var voice = card(view, body, 'קול ו-MATE','microphone','tm121-blue');
    move(view, view.panel.querySelector('[data-settings-voice]'), voice);
    var appearance = card(view, body, 'מראה','palette','tm121-yellow');
    move(view, view.panel.querySelector('.security-preferences'), appearance);
    var notifications = card(view, body, 'התראות','bell','tm121-red');
    gap(view, notifications, 'העדפות המלצות, טיסות ומבצעים אינן מחוברות בבסיס הנבחר.', 'notification-preferences');
    var privacy = card(view, body, 'פרטיות','shield-halved','tm121-green');
    var details = element('details','tm121-existing-security');
    details.appendChild(element('summary','','ניהול החשבון, הפרטיות והאבטחה הקיימים'));
    privacy.appendChild(details);
    ['[data-security-profile]','.settings-section-title','[data-security-status]','[data-security-mfa]','.security-actions'].forEach(function (selector) {
      move(view, view.panel.querySelector(selector), details);
    });
    var offline = card(view, body, 'מצב לא מקוון','cloud-arrow-down','tm121-purple');
    gap(view, offline, 'שמירת המידע הקיימת נשמרת. הורדת מפות וניהולן אינם מחוברים כאן.', 'offline-maps');
    var about = card(view, body, 'אודות','circle-info','tm121-blue');
    about.appendChild(button('גרסה, עזרה ומשוב','about','circle-info'));
    move(view, view.panel.querySelector('footer'), body);
    return true;
  }
  function restore(beforeChild) {
    var view = active;
    if (!view) return;
    var focused = document.activeElement, ticket = epoch;
    var retain = eligibleFocus(view, focused) && !(dismissal && dismissal.view === view);
    // Detach before any child callback can synchronously dispose or replace us.
    active = null;
    restoring = true;
    try {
      closeDatesGuidance(view,false,true);
      view.panel.removeEventListener('click', onAction);
      view.moves.slice().reverse().forEach(function (item) {
        if (item.marker.parentNode) item.marker.parentNode.replaceChild(item.node, item.marker);
      });
      view.classes.forEach(function (item) { item[0].classList.remove(item[1]); });
      view.added.slice().reverse().forEach(function (node) { node.remove(); });
      view.panel.removeAttribute('data-v12-pilot');
      view.backdrop.removeAttribute('data-v12-pilot-backdrop');
      view.inert.forEach(function (item) {
        if (item[0].isConnected) item[0].inert = item[1];
      });
      if (retain) retainFocus(view, focused, ticket, null);
      if (beforeChild) beforeChild();
      if (view.mode === 'destination') {
        var intelligence = window.TravelMateTripIntelligence;
        if (intelligence && typeof intelligence.closeCurrentDraftSheet === 'function') intelligence.closeCurrentDraftSheet();
      }
    } finally { restoring = false; }
  }
  function closeCurrent() {
    var view = active || dismissal && dismissal.view;
    if (!view) return;
    var close = view.backdrop.querySelector(closeSelectors[view.mode]);
    if (view.mode !== 'destination') {
      restore();
      if (close) close.click();
      return;
    }
    if (!dismissal) beginDismissal(view, null);
    var record = dismissal, ticket = epoch, pathname = location.pathname;
    var provider = window.TravelMateCloud, api = window.TravelMateWizardDraft;
    function continuity() {
      try {
        var proof = api && typeof api.continuity === 'function' ? api.continuity() : null;
        return proof ? {known:proof.known, revision:proof.revision} : null;
      } catch (error) { return null; }
    }
    var proof = continuity();
    if (!record || record.view !== view || destinationOwner() !== view || dismissal !== record || epoch !== ticket) return;
    function delegateClose() {
      var current = continuity();
      if (stopped || dismissal !== record || epoch !== ticket || location.pathname !== pathname ||
          window.TravelMateCloud !== provider || window.TravelMateWizardDraft !== api ||
          active && active !== view || !view.backdrop.isConnected || !view.backdrop.classList.contains('open') ||
          !!proof !== !!current || proof && (proof.known !== current.known || proof.revision !== current.revision) ||
          record.leaseRequired && !record.lease || record.lease && !record.lease.current()) return;
      if (close) close.click(); // Existing canonical owner, while the dismissal barrier still owns this view.
    }
    // Finish canonical close before external child teardown can introduce a newer owner.
    // Forced close may retire an unknown proof; reacquisition has stricter independent guards.
    if (active === view) restore(delegateClose);
    else delegateClose();
  }
  function actionTarget(action) {
    if (action === 'mate') {
      try {
        var mate = window.TravelMateMateHandoff;
        if (!mate || typeof mate.availability !== 'function' || !mate.availability().available) return null;
      } catch (error) { return null; }
      var orb = document.querySelector('.ai-orb');
      return orb && orb.isConnected && !orb.disabled ? orb : null;
    }
    if (action === 'profile') {
      var launcher = document.querySelector(document.body.classList.contains('is-authenticated') ? '.home-profile-launcher' : '.landing-login');
      if (launcher) return launcher;
    }
    var selectors = {profile:'[data-cloud-account-open]', settings:'[data-security-open]',
      'new-trip':'.home-sidebar [data-modal="destination"]', trips:'.home-sidebar a[href="#active-trips"]',
      more:'[data-home-more-toggle]',
      about:'[data-about-open]'};
    return document.querySelector(selectors[action] || '[data-never-pilot-target]');
  }
  function onAction(event) {
    var control = event.target.closest('[data-pilot-action]');
    if (!control || control.disabled) return;
    var action = control.dataset.pilotAction;
    if (action === 'current' || action === 'places') return;
    event.preventDefault(); event.stopPropagation();
    if (active?.mode === 'destination' && active.backdrop.dataset.wizardStage === 'dates' &&
        control.getAttribute('data-wizard-dates-help') !== null) {
      openDatesGuidance(active, control);
      return;
    }
    if (action === 'mate') {
      if (active && active.mode === 'destination' && active.backdrop.dataset.wizardStage === 'preferences') {
        var view = active;
        var draftApi = window.TravelMateWizardDraft;
        var before = draftApi && typeof draftApi.current === 'function' && draftApi.current();
        var selected = draftApi && typeof draftApi.tripPreferences === 'function' && draftApi.tripPreferences();
        if (!before || before.active !== true || !selected || !selected.selection || selected.selection.budgetValid !== true ||
            before.ownerId !== selected.ownerId || before.generation !== selected.generation || before.revision !== selected.revision ||
            view.mateOpening || (window.TravelMateTripIntelligence && window.TravelMateTripIntelligence.isOpen && window.TravelMateTripIntelligence.isOpen())) return;
        var selectionRevision = selected.selectionRevision;
        var presentationRevision = view.presentationRevision || 0;
        var features = window.TravelMateFeatures;
        if (!features || typeof features.load !== 'function') return;
        view.mateOpening = true;
        var loading;
        try {
          var assistant = typeof features.ensureAssistant === 'function' ? features.ensureAssistant() : true;
          loading = Promise.all([assistant, features.load('intelligence')]);
        } catch (error) { view.mateOpening = false; return; }
        loading.then(function (ready) {
          if (ready.includes(false) || active !== view || !view.backdrop.classList.contains('open') ||
              view.backdrop.dataset.wizardStage !== 'preferences' ||
              (view.presentationRevision || 0) !== presentationRevision) return;
          var now = draftApi.current();
          var choice = draftApi.tripPreferences();
          if (!now || now.active !== true || !choice || !choice.selection || choice.selection.budgetValid !== true ||
              now.ownerId !== before.ownerId || now.generation !== before.generation || now.revision !== before.revision ||
              choice.ownerId !== selected.ownerId || choice.generation !== selected.generation || choice.revision !== selected.revision ||
              choice.selectionRevision !== selectionRevision) return;
          var intelligence = window.TravelMateTripIntelligence;
          if (intelligence && typeof intelligence.openForCurrentDraft === 'function') intelligence.openForCurrentDraft(view.panel);
        }).catch(function () {}).then(function () { view.mateOpening = false; });
        return;
      }
      if (active?.mode === 'destination' && active.backdrop.dataset.wizardStage === 'dates') {
        if (active.datesOpening) return;
        if (active.datesLoader) { requestDatesMate(active, control); return; }
      }
      var handoff = window.TravelMateModalHandoff;
      if (!handoff || typeof handoff.destinationToMate !== 'function') { syncDestinationDock(active); return; }
      handoff.destinationToMate();
      if (active) syncDestinationDock(active);
      return;
    }
    closeCurrent();
    if (action === 'home') {
      var main = document.getElementById('main-content');
      if (main) main.focus();
      return;
    }
    var target = actionTarget(action);
    if (target) target.click(); // Existing canonical route/command and guards.
  }
  function currentPilot() {
    var current = new URLSearchParams(location.search).getAll('v12pilot');
    return accountPilot && current.length === 1 && current[0] === requested;
  }
  function sync() {
    if (stopped || restoring) return;
    if (dismissal && (!dismissal.view.backdrop.isConnected || !dismissal.view.backdrop.classList.contains('open'))) clearDismissal(dismissal);
    var child = document.querySelector('.profile-wizard-backdrop');
    if (observer && child && child !== observedChild) {
      observer.observe(child, {attributes:true,attributeFilter:['hidden']}); observedChild = child;
    }
    if (child && !child.hidden) { restore(); return; }
    var mode = null, backdrop = null;
    if (destinationRoot && destinationRoot.classList.contains('open')) {
      if (dismissal) return;
      mode = 'destination'; backdrop = destinationRoot;
    } else if (currentPilot()) {
      var shown = ['profile','settings'].filter(function (candidate) {
        var node = document.querySelector(roots[candidate]);
        return node && !node.hidden;
      });
      if (shown.length === 1) { mode = shown[0]; backdrop = document.querySelector(roots[mode]); }
    }
    // Auth UI remains owned by Home. Never style a signed-out/recovery form as Profile.
    if (mode === 'profile' && (!document.body.classList.contains('is-authenticated') ||
        !backdrop.querySelector('[data-cloud-session]') || backdrop.querySelector('[data-cloud-session]').hidden)) mode = null;
    if (active && (active.mode !== mode || active.backdrop !== backdrop)) restore();
    if (active && mode === 'destination' && active.backdrop === backdrop) syncDestinationDock(active);
    if (!mode || active) return;
    var panel = backdrop.querySelector(mode === 'profile' ? '[data-cloud-account]' :
      mode === 'settings' ? '.security-center' : '.destination-modal');
    if (!panel) return;
    var view = {mode:mode, panel:panel, backdrop:backdrop, moves:[], added:[], classes:[], inert:[]};
    if (mode === 'destination') view.binding = destinationBinding();
    if (stopped) return;
    active = view;
    try {
       if (mode !== 'destination' && !(mode === 'profile' ? decorateProfile(view) : decorateSettings(view))) { restore(); return; }
      makeDock(view);
      panel.dataset.v12Pilot = mode;
      backdrop.dataset.v12PilotBackdrop = mode;
      Array.prototype.forEach.call(document.body.children, function (node) {
        if (node === backdrop || /^(SCRIPT|LINK|STYLE)$/.test(node.tagName) || node.hidden) return;
        view.inert.push([node, node.inert]); node.inert = true;
      });
      panel.addEventListener('click', onAction);
    } catch (error) {
      restore();
      console.error('TravelMate presentation pilot failed', error);
    }
  }
  function schedule() {
    if (queued || stopped) return;
    queued = true;
    Promise.resolve().then(function () { queued = false; sync(); });
  }
  function destinationChanged(event) {
    if (event && event.type === 'travelmate:destination-visibility' && dismissal) clearDismissal(dismissal);
    if (active && active.mode === 'destination') active.presentationRevision = (active.presentationRevision || 0) + 1;
    schedule();
  }
  function invalidate() {
    epoch += 1;
    closeCurrent(); // Presentation only; no upload cancellation or data write.
  }
  function releaseForChild(event) {
    if (!active || !active.panel.contains(event.target)) return;
    if (event.target.closest('[data-profile-wizard-open],[data-profile-interests-open]')) {
      epoch += 1;
      // Keep the canonical parent visible for the child's existing return-focus contract.
      // Release our inert state before that owner snapshots and isolates its siblings.
      restore();
    }
  }
  function releaseForOwnerClose(event) {
    if (!active) return;
    if (event.type === 'keydown' && event.key === 'Escape' && active.datesGuidance) {
      if (!active.datesGuidance.root.contains(event.target) && document.activeElement !== document.body) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeDatesGuidance(active,true,true);
      return;
    }
    if ((event.type === 'keydown' && event.key === 'Escape') ||
        (event.type === 'click' && (event.target === active.backdrop ||
          (active.panel.contains(event.target) && event.target.closest(closeSelectors[active.mode]))))) {
      // Hold ownership through native capture/root/bubble microtask checkpoints.
      var view = active;
      if (view.mode === 'destination') beginDismissal(view, event);
      if (active === view) restore();
    }
  }
  function observeDialogs() {
    if (stopped || observer) return;
    observer = new MutationObserver(schedule);
    observer.observe(document.body, {childList:true}); // Existing child dialog is created lazily once.
    ['profile','settings'].forEach(function (mode) {
      var node = document.querySelector(roots[mode]);
      if (node) observer.observe(node,{subtree:true,attributes:true,attributeFilter:['hidden']});
    });
    schedule();
  }
  function featureReady(event) {
    if (event.detail && event.detail.view === 'account') observeDialogs();
  }
  function pageHide(event) {
    if (event.persisted) { invalidate(); return; }
    dispose();
  }
  function start() {
    if (stopped || pending) return;
    pending = true;
    var ticket = epoch, entry = location.href;
    var owner = window.TravelMateHomeOwner, startSnapshot = owner?.snapshot();
    var loader = window.TravelMateFeatures;
    Promise.resolve(loader && loader.ensureAccount ? loader.ensureAccount() : false).then(function (ready) {
      pending = false;
      if (stopped || ready === false) return;
      observeDialogs();
      if (ticket !== epoch || !currentPilot() || entry !== location.href || loader !== window.TravelMateFeatures) return;
      if (owner) {
        var latest = owner.snapshot();
        if (owner !== window.TravelMateHomeOwner || !startSnapshot?.ready || !latest?.ready ||
            latest.generation !== startSnapshot.generation || latest.user?.id !== startSnapshot.user?.id) return;
      }
      if (Object.values(roots).some(function (sel) {
        var dialog = document.querySelector(sel);
        return dialog && !dialog.hidden;
      })) return;
      var target = actionTarget(requested);
      var focused = document.activeElement;
      if (focused && focused !== document.body && focused !== document.documentElement && focused !== target) return;
      if (document.body.classList.contains('about-open') || Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')).some(function (n) {
        return !n.closest('[hidden],[inert],[aria-hidden="true"]') && n.getClientRects().length && getComputedStyle(n).visibility === 'visible';
      })) return;
      if (target?.isConnected && !target.disabled && !target.closest('[hidden],[inert]') &&
          target.getClientRects().length && !document.querySelector('.profile-wizard-backdrop:not([hidden])') &&
          !destinationRoot?.classList.contains('open') && ticket === epoch) target.click();
    }, function () { pending = false; });
  }
  function dispose() {
    if (stopped) return;
    stopped = true; epoch += 1;
    if (dismissal) clearDismissal(dismissal);
    discard = null;
    restore();
    if (observer) observer.disconnect();
    window.removeEventListener('travelmate:home-auth', homeAuthChanged);
    window.removeEventListener('travelmate:home-rendered', refreshPilotTrips);
    window.removeEventListener('travelmate:wizard-continuity-changed', destinationContinuityChanged);
    window.removeEventListener('travelmate:wizard-draft-changed', draftChanged);
    ['click','keydown','beforeinput','input','change','submit'].forEach(function (type) { document.removeEventListener(type, guardDestinationAction, true); });
    document.removeEventListener('click', captureDiscard, true);
    window.removeEventListener('travelmate:account-context-changed', invalidate);
    window.removeEventListener('pagehide', pageHide);
    window.removeEventListener('travelmate:feature-ready', featureReady);
    window.removeEventListener('travelmate:navo-ready', schedule);
    if (destinationRoot) destinationRoot.removeEventListener('travelmate:destination-visibility', destinationChanged);
    if (destinationRoot) destinationRoot.removeEventListener('travelmate:wizard-stage-changed', destinationChanged);
    if (destinationRoot) destinationRoot.removeEventListener('input', schedule);
    if (destinationRoot) destinationRoot.removeEventListener('change', schedule);
    if (destinationRoot) destinationRoot.removeEventListener('click', schedule);
    document.removeEventListener('click', releaseForChild, true);
    document.removeEventListener('click', releaseForOwnerClose, true);
    document.removeEventListener('keydown', releaseForOwnerClose, true);
    document.removeEventListener('DOMContentLoaded', start);
  }
  window.addEventListener('travelmate:home-auth', homeAuthChanged);
  window.addEventListener('travelmate:home-rendered', refreshPilotTrips);
  window.addEventListener('travelmate:wizard-continuity-changed', destinationContinuityChanged);
  window.addEventListener('travelmate:wizard-draft-changed', draftChanged);
  ['click','keydown','beforeinput','input','change','submit'].forEach(function (type) { document.addEventListener(type, guardDestinationAction, true); });
  document.addEventListener('click', captureDiscard, true);
  window.addEventListener('travelmate:account-context-changed', invalidate);
  window.addEventListener('pagehide', pageHide);
  window.addEventListener('travelmate:feature-ready', featureReady);
  window.addEventListener('travelmate:navo-ready', schedule);
  if (destinationRoot) destinationRoot.addEventListener('travelmate:destination-visibility', destinationChanged);
  if (destinationRoot) destinationRoot.addEventListener('travelmate:wizard-stage-changed', destinationChanged);
  if (destinationRoot) destinationRoot.addEventListener('input', schedule);
  if (destinationRoot) destinationRoot.addEventListener('change', schedule);
  if (destinationRoot) destinationRoot.addEventListener('click', schedule);
  document.addEventListener('click', releaseForChild, true);
  document.addEventListener('click', releaseForOwnerClose, true);
  document.addEventListener('keydown', releaseForOwnerClose, true);
  window.TravelMateAppShell.pilot = Object.freeze({sync:sync, dispose:dispose,
    snapshot:function () { return {enabled:!stopped, active:active && active.mode, epoch:epoch, pending:pending}; }});
  // Deferred shell runs at interactive before the following app.js installs its loader.
  if (!accountPilot) return;
  if (document.readyState === 'loading' ||
      (document.readyState === 'interactive' && !window.TravelMateFeatures)) {
    document.addEventListener('DOMContentLoaded', start, {once:true});
  }
  else start();
})();
