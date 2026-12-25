(function () {
  'use strict';

  // Home screens share this navigation owner; trip navigation below is unchanged.
  if (document.body.classList.contains('home-page')) {
    var homeViews = ['19','01','20','21','22','23','24','61'];
    var homeListeners = [], homeTrigger = null, homeOverlays = new Map(), homeDismissing = false, homeClosing = false, homeQueued = null;
    // A native MATE push identifies both entries. Only its inverse traversal can
    // preserve the Wizard's Home opener during the ensuing popstate.
    var wizardReturn = null, wizardHistory = null, wizardSerial = 0;

    function wizardStepState(run) {
      return Object.assign({}, history.state, {travelMateWizardStep:{key:run.key, index:run.index}});
    }

    function wizardEntry(run, state) {
      var mark = state?.travelMateWizardStep;
      return mark?.key === run.key && Number.isInteger(mark.index) && run.steps[mark.index] ? mark.index : -1;
    }

    function newWizardHistory(step, controller) {
      wizardHistory = {key:++wizardSerial, steps:[step], index:0, controller:controller, pending:false, dismissed:false};
      history.replaceState(wizardStepState(wizardHistory), '', location.href);
      return wizardHistory;
    }

    function startWizardStep(step, controller) {
      if (homeClosing || homeOverlays.size || !controller.current()) return;
      var run = newWizardHistory('home', controller);
      run.steps.push(step);
      run.index = 1;
      history.pushState(wizardStepState(run), '', location.href);
    }

    function pushWizardStep(from, to, controller) {
      if (homeClosing || homeOverlays.size || !controller.current()) return;
      var run = wizardHistory;
      if (!run || !run.controller.current() || wizardEntry(run, history.state) !== run.index ||
          run.steps[run.index] !== from) run = newWizardHistory(from, controller);
      run.steps.splice(run.index + 1, run.steps.length, to);
      run.index += 1;
      history.pushState(wizardStepState(run), '', location.href);
    }

    function leaveWizardStep(target) {
      var run = wizardHistory;
      if (!run || !run.controller.current() || wizardEntry(run, history.state) !== run.index) return false;
      var previous = run.steps.lastIndexOf(target, run.index - 1);
      if (!run.index || previous < 0) return false;
      if (!run.pending) {
        run.pending = true;
        run.dismissed = target === 'home';
        history.go(previous - run.index);
      }
      return true;
    }

    function restoreWizardStep(event) {
      var run = wizardHistory;
      if (!run || !event.isTrusted) return false;
      if (!run.controller.current()) {
        wizardHistory = null;
        return false;
      }
      var index = wizardEntry(run, event.state);
      if (index < 0) {
        wizardHistory = null;
        run.controller.dismiss();
        return false;
      }
      var returning = index < run.index, from = run.steps[run.index], target = run.steps[index];
      run.pending = false;
      run.index = index;
      if (target === 'home') {
        if (run.dismissed) wizardHistory = null;
        run.controller.dismiss();
      } else {
        if (!run.controller.visible() && (from !== 'home' || !run.controller.reopen())) {
          wizardHistory = null;
          return false;
        }
        run.steps[index] = run.controller.show(target, returning);
      }
      return true;
    }
    // Archive focus receipts expire when the document or account context changes.
    var archiveFocusScope = window.crypto?.randomUUID?.();
    function reserveWizardReturn(push, handoffId) {
      var navigation = window.navigation, marker = history.state;
      if (typeof window.NavigationCurrentEntryChangeEvent !== 'function' ||
          !(push instanceof window.NavigationCurrentEntryChangeEvent) || !push.isTrusted ||
          push.currentTarget !== navigation || push.navigationType !== 'push' ||
          !Number.isSafeInteger(handoffId) || marker?.travelMateHandoff !== handoffId ||
          marker.travelMateOverlay !== 'ai' || marker.travelMateTrip !== true) return null;
      var source = push.from, panel = navigation.currentEntry;
      if (!source?.sameDocument || !panel?.sameDocument || panel.index !== source.index + 1 ||
          panel.url !== source.url) return null;
      var used = false;
      return function (back, stillCurrent) {
        if (used) return;
        used = true;
        if (back instanceof window.NavigationCurrentEntryChangeEvent && back.isTrusted &&
            typeof stillCurrent === 'function' && back.currentTarget === navigation && back.navigationType === 'traverse' &&
            back.from === panel && navigation.currentEntry === source) {
          wizardReturn = { source:source, stillCurrent:stillCurrent };
        }
      };
    }
    function homeSnapshot() { var p = new URLSearchParams(location.search); return {screen:homeViews.indexOf(p.get('screen')) >= 0 ? p.get('screen') : '19', tripId:p.get('trip') || '',authMode:p.get('auth')==='recovery'?'recovery':'signup'}; }
    function announceHome() { wizardReturn = null; var state=homeSnapshot(); homeListeners.forEach(function (fn) { fn(state); }); }
    function dismissHomeOverlays(){homeDismissing=true;try{Array.from(homeOverlays.values()).reverse().forEach(function(close){close();});}finally{homeOverlays.clear();homeDismissing=false;}}
    function navigateHome(screen,id,options){
      if(homeViews.indexOf(String(screen))<0)return;
      if(homeOverlays.size){dismissHomeOverlays();if(history.state?.travelMateHomeOverlay){homeClosing=true;homeQueued=[screen,id,options];history.back();return;}}
      if(homeClosing){homeQueued=[screen,id,options];return;}
      homeTrigger=document.activeElement;var focusKey=homeTrigger?.dataset.homeAction||homeTrigger?.textContent||'';history.replaceState(Object.assign({},history.state,{travelMateHomeFocus:focusKey,travelMateArchiveFocusScope:focusKey.startsWith('archive:') ? archiveFocusScope : undefined}),'',location.href);var u=new URL(location.href);u.searchParams.set('screen',screen);if(id)u.searchParams.set('trip',id);else u.searchParams.delete('trip');if(screen==='24'&&options?.authMode==='recovery')u.searchParams.set('auth','recovery');else u.searchParams.delete('auth');var next={travelMateHome:true};if(screen==='61'&&homeSnapshot().screen==='20'&&archiveFocusScope)next.travelMateArchiveFrom=archiveFocusScope;history.pushState(next,'',u);announceHome();document.querySelector('.v121-home h1')?.focus();
    }
    window.TravelMateHomeNavigation = Object.freeze({
      reserveWizardReturn:reserveWizardReturn,
      startWizardStep:startWizardStep,
      pushWizardStep:pushWizardStep,
      leaveWizardStep:leaveWizardStep,
      snapshot:homeSnapshot,
      bind:function (fn) { homeListeners.push(fn); fn(homeSnapshot()); },
      navigate:navigateHome,
      returnToArchive:function () {
        if (homeSnapshot().screen==='61' && archiveFocusScope && history.state?.travelMateArchiveFrom===archiveFocusScope) history.back();
        else navigateHome('20');
      },
      pushOverlay:function(name,close){homeOverlays.set(name,close);if(!history.state?.travelMateHomeOverlay)history.pushState(Object.assign({},history.state,{travelMateHome:true,travelMateHomeOverlay:name}),'',location.href);},
      closeOverlay:function(name){homeOverlays.delete(name);if(!homeOverlays.size&&!homeDismissing&&!homeClosing&&history.state?.travelMateHomeOverlay){homeClosing=true;history.back();}},
      back:function (fallback,id) { if(history.state?.travelMateHome)history.back();else this.navigate(fallback||'19',id); }
    });
    window.addEventListener('travelmate:account-context-changed',function(){dismissHomeOverlays();wizardHistory=null;homeQueued=null;archiveFocusScope=window.crypto?.randomUUID?.();var u=new URL(location.href);u.searchParams.set('screen','19');u.searchParams.delete('trip');u.searchParams.delete('auth');history.replaceState({travelMateHome:true},'',u);announceHome();document.querySelector('.v121-home h1')?.focus();});
    window.addEventListener('popstate', function (event) {
      var receipt = wizardReturn;
      wizardReturn = null;
      if (homeClosing) {
        homeClosing = false;
        if (homeQueued) { var next = homeQueued; homeQueued = null; navigateHome(...next); }
        return;
      }
      if (homeOverlays.size) { dismissHomeOverlays(); return; }
      if (receipt && event.isTrusted && window.navigation.currentEntry === receipt.source && receipt.stillCurrent()) return;
      if (restoreWizardStep(event)) return;
      announceHome();
      var key = history.state?.travelMateHomeFocus;
      if (key?.startsWith('archive:') && (!archiveFocusScope || history.state.travelMateArchiveFocusScope !== archiveFocusScope)) key = null;
      var target = key && [...document.querySelectorAll('.v121-home button')].find(n =>
        n.getClientRects().length && (n.dataset.homeAction === key || n.textContent === key));
      if (target) target.focus(); else document.querySelector('.v121-home h1')?.focus();
    });
    return;
  }

  var workspace = document.querySelector('.workspace');
  var content = document.querySelector('main.content');
  if (!workspace || !content) return;

  try { history.scrollRestoration = 'manual'; } catch (error) {}

  var currentUrl = new URL(location.href);
  currentUrl.hash = '';
  currentUrl.searchParams.delete('invite');
  try { sessionStorage.setItem('travelmate-last-trip-url', currentUrl.href); } catch (error) {}

  // The Home archive's direct summary occupies the sole cross-document entry.
  var archiveSummaryEntry = false;
  if (currentUrl.searchParams.get('archiveSummary') === '1') {
    var archiveTrip = currentUrl.searchParams.get('id');
    if (document.referrer) {
      var from = new URL(document.referrer);
      var homeDirectory = new URL('../../', location.href);
      var homeDocument = new URL('index.html', homeDirectory);
      archiveSummaryEntry = from.origin === location.origin &&
        (from.pathname === homeDirectory.pathname || from.pathname === homeDocument.pathname) &&
        from.searchParams.get('screen') === '61' && from.searchParams.get('trip') === archiveTrip;
    } else {
      // Referrer privacy can hide the previous URL while preserving app-owned navigation state.
      var entry = window.navigation?.currentEntry;
      var previous = entry && window.navigation.entries().find(item => item.index === entry.index - 1);
      var receipt = previous?.getState()?.travelMateArchiveSummary;
      archiveSummaryEntry = Boolean(archiveTrip && receipt?.trip === archiveTrip && receipt.owner &&
        receipt.owner === currentUrl.searchParams.get('owner'));
    }
  }
  var activeView = viewFromLocation();
  var tripKey = location.pathname + '?id=' + (new URLSearchParams(location.search).get('id') || '');
  var overlays = new Map();
  var overlayDetail = null;
  var nextOverlayDetailId = 0;
  var notificationLayer = null;
  var nextNotificationLayerId = 0;
  var closingEntry = false;
  var dismissing = false;
  var queuedView = null;
  var renderView = null;
  var lastOutsideFocus = document.activeElement;
  function currentView() {
    var rendered = document.body && document.body.dataset.tripView;
    if (rendered === 'car-rental') rendered = 'transport';
    return rendered || activeView;
  }

  function viewFromLocation() {
    var view = new URLSearchParams(location.search).get('view') || location.hash.slice(1) || 'overview';
    return view === 'car-rental' ? 'transport' : view;
  }

  function viewUrl(view) {
    var url = new URL(location.href);
    url.hash = '';
    url.searchParams.set('view', view || 'overview');
    return url.href;
  }

  function overviewUrl() {
    return viewUrl('overview');
  }

  function tripState(view, extra) {
    var state = Object.assign({}, history.state || {}, {
      travelMateTrip: true,
      travelMateHistory: tripKey,
      travelMateView: view || 'overview'
    }, extra || {});
    delete state.travelMateOverlay;
    delete state.travelMateOverlayDetail;
    delete state.travelMateNotificationLayer;
    return state;
  }

  function rootState() {
    return tripState('overview', { travelMateRoot: true, travelMateGuard: false });
  }

  function guardState() {
    return tripState('overview', { travelMateRoot: false, travelMateGuard: true });
  }

  function sectionState(view) {
    return tripState(view, { travelMateRoot: false, travelMateGuard: false });
  }

  function armOverviewGuard() {
    history.pushState(guardState(), '', overviewUrl());
  }

  function primeTripHistory() {
    if (history.state && history.state.travelMateHistory === tripKey && !history.state.travelMateRoot) {
      history.replaceState(sectionState(activeView), '', viewUrl(activeView));
      return;
    }
    var initialView = viewFromLocation();
    var initialUrl = viewUrl(initialView);
    history.replaceState(rootState(), '', overviewUrl());
    if (initialView === 'overview') {
      if (!archiveSummaryEntry) armOverviewGuard();
    } else history.pushState(sectionState(initialView), '', initialUrl);
  }

  function syncDockSelection() {
    var view = currentView();
    if (view === 'transport' || view === 'getaways' || view === 'destination-info') view = 'places';
    else if (view === 'group') view = 'more';
    var selected = overlays.has('ai') ? 'mate' : overlays.has('tools51') ? 'more' : overlays.has('next25') || overlays.has('wave-activity') || overlays.has('smart28') ? 'plan' : view;
    document.querySelectorAll('[data-v121-dock] button').forEach(function (button) {
      var current = selected === 'more' ? button.hasAttribute('data-mobile-menu') :
        button.classList.contains('ai-orb') ? selected === 'mate' : button.dataset.v121View === selected;
      if (current) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
  }
  function toolsScope() {
    var source = window.TravelMateNext25Source?.snapshot?.();
    var cloud = window.TravelMateCloud;
    var generation = cloud?.currentIdentityGeneration?.();
    if (!source?.userId || source.userId !== cloud?.currentUserId?.() || !source.ownerId ||
        source.tripId == null || source.epoch == null || generation == null) return null;
    return JSON.stringify([source.userId, source.ownerId, String(source.tripId), source.epoch, generation]);
  }
  function notificationEntry(entry) {
    return entry?.travelMateHistory === tripKey && entry.travelMateView === activeView &&
      entry.travelMateOverlay === 'notifications49' && entry.travelMateNotificationLayer;
  }
  function ownsToolsParent(layer, entry) {
    return layer && entry?.travelMateHistory === tripKey && entry.travelMateView === activeView &&
      entry.travelMateOverlay === 'tools51' && entry.travelMateNotificationLayer === layer.id &&
      overlays.get('tools51') === layer.parent && layer.scope === toolsScope() &&
      Boolean(document.querySelector('.v121-tools51'));
  }
  function dismissNotificationChild() {
    var child = overlays.get('notifications49');
    if (!child) return;
    overlays.delete('notifications49');
    dismissing = true;
    try { child.close(); }
    finally { dismissing = false; }
  }
  function registerNotificationChild(close) {
    if (notificationLayer?.closing) {
      // openPanel completes synchronously. Retire this obsolete opening after
      // its render, without letting it claim the Tools history entry.
      queueMicrotask(close);
      return true;
    }
    var entry = history.state;
    var scope = toolsScope();
    var parent = overlays.get('tools51');
    if (dismissing || closingEntry || !parent || overlays.size !== 1 || !scope ||
        entry?.travelMateOverlay !== 'tools51' || entry.travelMateHistory !== tripKey ||
        entry.travelMateView !== activeView || !document.querySelector('.v121-tools51') ||
        !window.TravelMateTripChangeContext?.snapshot?.().ready) return false;
    var layer = { id: ++nextNotificationLayerId, parent: parent, scope: scope, closing: false };
    var marked = Object.assign({}, entry, { travelMateNotificationLayer: layer.id });
    try {
      history.replaceState(marked, '', location.href);
      history.pushState(Object.assign({}, marked, { travelMateOverlay: 'notifications49' }), '', location.href);
    } catch (error) {
      if (history.state?.travelMateNotificationLayer === layer.id) history.replaceState(entry, '', location.href);
      queueMicrotask(close);
      return true;
    }
    notificationLayer = layer;
    overlays.set('notifications49', { close: close });
    syncDockSelection();
    return true;
  }
  function reconcileNotificationEntry() {
    var entry = history.state;
    if (!notificationEntry(entry)) return false;
    var layer = notificationLayer;
    if (layer?.id !== entry.travelMateNotificationLayer) return false;
    if (layer.closing) return true;
    if (overlays.get('tools51') === layer.parent && toolsScope() === layer.scope) {
      if (overlays.has('notifications49')) return true;
      layer.closing = true;
      history.back();
      return true;
    }
    if (!overlays.size) {
      notificationLayer = null;
      closingEntry = true;
      history.go(-2);
      return true;
    }
    return false;
  }
  function restoreNotificationLayer(entry) {
    var layer = notificationLayer;
    if (ownsToolsParent(layer, entry)) {
      if (!layer.closing && !overlays.has('notifications49')) return false;
      layer.closing = false;
      dismissNotificationChild();
      syncDockSelection();
      if (queuedView !== null) { var next = queuedView; queuedView = null; navigate(next); }
      return true;
    }
    if (!notificationEntry(entry)) {
      if (layer) {
        notificationLayer = null;
        // A concurrent parent retirement can consume the child Back. Remove
        // the obsolete parent marker rather than restoring either dialog.
        if (layer.closing && entry?.travelMateNotificationLayer === layer.id) {
          dismissOverlays();
          history.replaceState(sectionState(activeView), '', viewUrl(activeView));
          if (queuedView !== null) { var queued = queuedView; queuedView = null; navigate(queued); }
          return true;
        }
      }
      return false;
    }
    if (layer?.id === entry.travelMateNotificationLayer &&
        overlays.get('tools51') === layer.parent && layer.scope === toolsScope() &&
        document.querySelector('.v121-tools51')) {
      dismissNotificationChild();
      layer.closing = true;
      history.back();
      return true;
    }
    // Forward has no authority to mount a retired dialog.
    history.replaceState(sectionState(activeView), '', viewUrl(activeView));
    return false;
  }
  function syncEntry(replaceArchiveEntry) {
    syncDockSelection();
    if (dismissing || closingEntry || reconcileNotificationEntry()) return;
    if (ownsToolsParent(notificationLayer, history.state) && overlays.size === 1) return;
    var reuseArchiveEntry = replaceArchiveEntry && archiveSummaryEntry;
    if (overlays.size) {
      var state = sectionState(activeView);
      state.travelMateOverlay = Array.from(overlays.keys()).map(function (id) { return typeof id === 'string' ? id : 'dialog'; }).pop();
      if (overlayDetail && overlays.has(overlayDetail.name) && history.state?.travelMateOverlayDetail === overlayDetail.id) {
        state.travelMateOverlayDetail = overlayDetail.id;
      }
      if (history.state?.travelMateOverlay || reuseArchiveEntry) history.replaceState(state, '', viewUrl(activeView));
      else history.pushState(state, '', viewUrl(activeView));
    } else if (history.state && history.state.travelMateOverlay) {
      if (reuseArchiveEntry) {
        // Leaving the summary for another trip view consumes the direct-open marker.
        var url = new URL(viewUrl(activeView));
        url.searchParams.delete('archiveSummary');
        history.replaceState(sectionState(activeView), '', url);
        archiveSummaryEntry = false;
      } else {
        var detailOpen = overlayDetail && history.state.travelMateOverlayDetail === overlayDetail.id;
        overlayDetail = null;
        closingEntry = true;
        if (detailOpen) history.go(-2);
        else history.back();
      }
    }
  }
  function pushOverlay(name, close, replaceArchiveEntry) {
    // A renderer can replace another renderer under the same overlay name.
    // Keep its current close callback without adding a second history entry.
    if (name === 'notifications49' && registerNotificationChild(close)) return;
    overlays.set(name, { close: close });
    syncEntry(replaceArchiveEntry);
  }
  // A detail can be revisited only while the same parent overlay remains admitted.
  function pushOverlayDetail(name, render) {
    if (closingEntry || dismissing || overlays.size !== 1 || !overlays.has(name) ||
        history.state?.travelMateOverlay !== name || history.state.travelMateOverlayDetail) return false;
    var detail = { name: name, id: ++nextOverlayDetailId, render: render };
    if (!render(true)) return false;
    try {
      history.pushState(Object.assign({}, history.state, { travelMateOverlayDetail: detail.id }), '', location.href);
    } catch (error) {
      render(false);
      return false;
    }
    overlayDetail = detail;
    return true;
  }
  function restoreOverlayDetail() {
    var entry = history.state;
    if (!overlayDetail || !overlays.has(overlayDetail.name) || entry?.travelMateHistory !== tripKey ||
        entry.travelMateView !== activeView || entry.travelMateOverlay !== overlayDetail.name ||
        entry.travelMateOverlayDetail && entry.travelMateOverlayDetail !== overlayDetail.id) return false;
    var detail = overlayDetail;
    dismissing = true;
    try {
      Array.from(overlays.entries()).reverse().forEach(function (pair) {
        if (pair[0] !== detail.name) {
          pair[1].close();
          overlays.delete(pair[0]);
        }
      });
      if (detail.render(entry.travelMateOverlayDetail === detail.id)) return true;
    } finally { dismissing = false; }
    overlayDetail = null;
    syncEntry();
    return true;
  }
  function closeOverlay(name, replaceArchiveEntry) { overlays.delete(name); syncEntry(replaceArchiveEntry); }
  function retireOverlay(name) {
    overlays.delete(name);
    if (overlayDetail?.name === name) overlayDetail = null;
    // Account and document teardown already own navigation.
    if (!overlays.size && history.state?.travelMateOverlay) {
      history.replaceState(sectionState(activeView), '', viewUrl(activeView));
      syncDockSelection();
    } else syncEntry();
  }
  function dismissOverlays() {
    dismissing = true;
    try { Array.from(overlays.values()).reverse().forEach(function (overlay) { overlay.close(); }); }
    finally { overlays.clear(); dismissing = false; }
  }
  var planScroll = null;
  var cancelPlanReturn = null;

  function planScrollScope() {
    var day = document.querySelector('#plan .v121-plan-native [data-wave-plan-date][aria-pressed="true"]');
    if (!day?.getClientRects().length) return null;
    var source = window.TravelMateNext25Source?.snapshot?.();
    var cloud = window.TravelMateCloud, route = new URL(location.href);
    var generation = cloud?.currentIdentityGeneration?.();
    if (!source?.userId || source.userId !== cloud?.currentUserId?.() || generation == null ||
        source.tripId !== route.searchParams.get('id') || source.epoch == null) return null;
    return JSON.stringify([route.pathname, route.searchParams.get('owner'), source.ownerId,
      source.tripId, source.userId, generation, source.epoch, day.dataset.wavePlanDate]);
  }

  function restorePlanScroll(saved) {
    if (!saved || saved.top <= 0) return;
    var guard = new AbortController(), frame, settle, observer, observed;
    function cancel() {
      guard.abort();
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      observer?.disconnect();
      if (cancelPlanReturn === cancel) cancelPlanReturn = null;
    }
    cancelPlanReturn = cancel;
    function apply(clamp) {
      if (guard.signal.aborted || activeView !== 'plan') { cancel(); return; }
      if (currentView() !== 'plan') return;
      var scope = planScrollScope(), scroller = document.scrollingElement;
      if (!scope || !scroller) return;
      if (scope !== saved.scope || scroller.scrollTop > 1) { cancel(); return; }
      var extent = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (extent < saved.top && !clamp) {
        var panel = document.querySelector('#plan .v121-plan-native');
        if (panel && panel !== observed && typeof ResizeObserver === 'function') {
          observer?.disconnect();
          observed = panel;
          observer = new ResizeObserver(schedule);
          observer.observe(panel);
        }
        if (!settle) settle = setTimeout(function () { apply(true); }, 350);
        return;
      }
      cancel();
      window.scrollTo({ top: Math.min(saved.top, extent), behavior: 'instant' });
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(function () { apply(false); });
    }
    var options = { signal:guard.signal, capture:true, passive:true };
    ['wheel','touchstart','pointerdown','keydown'].forEach(function (event) {
      document.addEventListener(event, function (input) { if (input.isTrusted) cancel(); }, options);
    });
    ['travelmate:planner-rendered','travelmate:planner-ready'].forEach(function (event) {
      document.addEventListener(event, schedule, options);
    });
    ['travelmate:viewchange','travelmate:feature-ready'].forEach(function (event) {
      window.addEventListener(event, schedule, options);
    });
    schedule();
  }
  function clearPlanScroll() { planScroll = null; cancelPlanReturn?.(); }
  window.addEventListener('travelmate:account-context-changed', clearPlanScroll);
  window.addEventListener('pagehide', clearPlanScroll);

  function showView(view) {
    var previous = currentView();
    cancelPlanReturn?.();
    if (previous === 'plan' && view !== 'plan') {
      var scope = planScrollScope();
      planScroll = scope ? {scope:scope, top:document.scrollingElement?.scrollTop || 0} : null;
    }
    activeView = view === 'car-rental' ? 'transport' : (view || 'overview');
    if (renderView) renderView(activeView);
    if (activeView === 'plan' && previous !== 'plan') restorePlanScroll(planScroll);
    updateExitButtons();
    syncDockSelection();
  }
  function navigate(view) {
    view = view === 'car-rental' ? 'transport' : (view || 'overview');
    collectOverlays();
    if (overlays.size) { dismissOverlays(); syncEntry(); }
    if (closingEntry || notificationLayer?.closing) { queuedView = view; return; }
    history.replaceState(view === 'overview' ? guardState() : sectionState(view), '', viewUrl(view));
    showView(view);
  }

  // Adapters call each existing owner's close control, preserving cleanup and focus.
  // Most overlays share one temporary entry. Calendar details and Notifications
  // opened from Tools retain their parent for the first Back.
  var adapters = [
    ['.modal-backdrop:not(#modal-weather-live):not(#modal-smart-hub)', '[data-close]', 'open'],
    ['#modal-smart-hub', '[data-smart-close]', 'open'],
    ['[data-about-modal]', '[data-about-close]', 'open'],
    ['[data-security-dialog]', '[data-security-close]'],
    ['.profile-wizard-backdrop', '[data-profile-wizard-close]'],
    ['[data-admin-dialog]', '[data-admin-close]'],
    ['.auto-place-backdrop', '[data-auto-place-close]'],
    ['.place-directions-backdrop', '[data-directions-close]', 'open'],
    ['.place-share-backdrop', '[data-place-share-close]', 'open'],
    ['[data-vault-preview]', '[data-vault-preview-close]', 'open'],
    ['[data-receipt-modal]', '[data-receipt-preview-close]'],
    ['.navo-intelligence-backdrop', '[data-navo-close]'],
    ['.trip-map-dialog', '[data-trip-map-close]'],
    ['.floating-logout-dialog', '[data-floating-logout-cancel]']
  ];
  function collectOverlays() {
    var found = new Set();
    adapters.forEach(function (adapter) {
      document.querySelectorAll(adapter[0]).forEach(function (element) {
        var open = adapter[2] ? element.classList.contains(adapter[2]) : !element.hidden;
        if (!open || !element.isConnected) return;
        found.add(element);
        if (overlays.has(element)) return;
        var returnFocus = lastOutsideFocus;
        overlays.set(element, { dom: true, close: function () {
          var button = element.querySelector(adapter[1]);
          if (button) button.click();
          if (returnFocus && returnFocus.isConnected && (!document.activeElement || document.activeElement === document.body || element.contains(document.activeElement))) returnFocus.focus();
        } });
      });
    });
    if (document.body.classList.contains('mobile-menu-open')) {
      found.add(document.body);
      if (!overlays.has(document.body)) overlays.set(document.body, { dom: true, close: function () {
        window.closeMobileMenu();
        var button = document.querySelector('[data-mobile-menu]'); if (button) button.focus();
      } });
    }
    overlays.forEach(function (overlay, id) { if (overlay.dom && !found.has(id)) overlays.delete(id); });
    syncEntry();
  }
  document.addEventListener('focusin', function (event) {
    if (!event.target.closest('[role="dialog"],.modal-backdrop,.sidebar')) lastOutsideFocus = event.target;
  });
  new MutationObserver(function () { if (!dismissing) collectOverlays(); }).observe(document.body, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden']
  });

  function updateExitButtons() {
    var overview = currentView() === 'overview';
    document.querySelectorAll('.mobile-back,.mobile-trip-back,.hero-back').forEach(function (button) {
      if (!button.dataset.tripExitHref) button.dataset.tripExitHref = button.getAttribute('href') || '../../index.html';
      button.setAttribute('href', overview ? button.dataset.tripExitHref : overviewUrl());
      button.setAttribute('aria-label', overview ? 'חזרה לכל הטיולים' : 'חזרה לסקירת הטיול');
      if (button.classList.contains('hero-back')) {
        button.innerHTML = overview
          ? '<i class="fa-solid fa-arrow-right"></i> כל הטיולים'
          : '<i class="fa-solid fa-arrow-right"></i> חזרה לסקירה';
      }
    });
  }

  function addSectionBackButtons() {
    content.querySelectorAll('.section[id]:not(#overview)').forEach(function (section) {
      var head = section.querySelector(':scope > .section-head');
      if (!head || head.querySelector('.trip-action-back')) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'trip-action-back';
      button.innerHTML = '<i class="fa-solid fa-arrow-right"></i><span>חזרה לסקירה</span>';
      button.setAttribute('aria-label', 'חזרה לסקירת הטיול');
      head.appendChild(button);
    });
  }

  function returnToOverview() { navigate('overview'); }
  function handlePopState() {
    // Finish consuming a manual close before applying an immediate open/navigation.
    if (closingEntry) {
      closingEntry = false;
      history.replaceState(sectionState(activeView), '', viewUrl(activeView));
      if (queuedView !== null) { var next = queuedView; queuedView = null; navigate(next); }
      else collectOverlays();
      return;
    }
    if (restoreNotificationLayer(history.state) || restoreOverlayDetail()) return;
    overlayDetail = null;
    if (overlays.size) {
      dismissOverlays();
      if (history.state && history.state.travelMateRoot) history.pushState(sectionState(activeView), '', viewUrl(activeView));
      else history.replaceState(sectionState(activeView), '', viewUrl(activeView));
      return;
    }
    activeView = 'overview';
    if (history.state && history.state.travelMateHistory === tripKey && history.state.travelMateRoot) armOverviewGuard();
    else history.replaceState(guardState(), '', overviewUrl());
    showView('overview');
  }
  window.TravelMateHistory = Object.freeze({
    navigate: navigate, pushOverlay: pushOverlay, pushOverlayDetail: pushOverlayDetail,
    closeOverlay: closeOverlay, retireOverlay: retireOverlay,
    returnToOverview: returnToOverview, overviewUrl: overviewUrl,
    currentView: currentView,
    get archiveSummaryEntry() { return archiveSummaryEntry; },
    bindView: function (callback) { renderView = callback; callback(activeView); }
  });

  primeTripHistory();

  document.addEventListener('click', function (event) {
    var topBack = event.target.closest('.mobile-back,.mobile-trip-back,.hero-back');
    if (topBack && currentView() !== 'overview') {
      event.preventDefault();
      returnToOverview();
      return;
    }
    if (event.target.closest('.trip-action-back')) {
      event.preventDefault();
      returnToOverview();
    }
  }, true);

  window.addEventListener('popstate', handlePopState);
  window.addEventListener('travelmate:viewchange', function () { updateExitButtons(); syncDockSelection(); });
  window.addEventListener('travelmate:feature-ready', function () {
    addSectionBackButtons();
    updateExitButtons();
  });

  addSectionBackButtons();
  updateExitButtons();
  collectOverlays();
})();
