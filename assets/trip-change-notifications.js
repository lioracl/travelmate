(function (root) {
  'use strict';

  function numericId(value) {
    var number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function targetView(event) {
    var type = String(event && event.entity_type || 'trip');
    if (type === 'activity' || type === 'plan') return 'plan';
    if (type === 'place' || type === 'places') return 'places';
    if (type === 'budget') return 'budget';
    if (type === 'transport') return 'transport';
    if (type === 'lodging') return 'places';
    return 'overview';
  }

  function actionLabel(event) {
    var action = String(event && event.action || 'updated');
    var type = String(event && event.entity_type || 'trip');
    if (type === 'activity') return action === 'added' ? 'נוספה פעילות לתוכנית' : action === 'removed' ? 'פעילות הוסרה מהתוכנית' : 'פעילות בתוכנית עודכנה';
    if (type === 'place') return action === 'added' ? 'נוסף מקום לטיול' : action === 'removed' ? 'מקום הוסר מהטיול' : 'מקום בטיול עודכן';
    if (type === 'plan') return 'התוכנית היומית עודכנה';
    if (type === 'places') return 'המקומות השמורים עודכנו';
    if (type === 'budget') return 'התקציב או ההוצאות עודכנו';
    if (type === 'transport') return 'פרטי התחבורה עודכנו';
    if (type === 'lodging') return 'פרטי הלינה עודכנו';
    var summary = event && event.summary || {};
    var labels = [];
    if (summary.plan_changed) labels.push('התוכנית');
    if (summary.places_changed) labels.push('המקומות');
    if (summary.budget_changed) labels.push('התקציב');
    if (summary.transport_changed) labels.push('התחבורה');
    if (summary.lodging_changed) labels.push('הלינה');
    if (summary.trip_details_changed) labels.push('פרטי הטיול');
    return labels.length > 1 ? 'עודכנו ' + labels.join(', ') : 'פרטי הטיול עודכנו';
  }

  function externalEvents(events, userId) {
    return (events || []).filter(function (event) {
      return String(event.actor_user_id || '') !== String(userId || '');
    });
  }

  function unreadCount(events, userId, lastReadId) {
    var floor = numericId(lastReadId);
    return externalEvents(events, userId).filter(function (event) { return numericId(event.id) > floor; }).length;
  }

  var helpers = { targetView: targetView, actionLabel: actionLabel, externalEvents: externalEvents, unreadCount: unreadCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  root.TravelMateTripChangeNotifications = helpers;
  if (typeof document === 'undefined') return;
  var settingsHash='#travelmate-notification-settings', settingsReceiptKey='travelmate:notification-settings-return';
  function sessionLineage(session) {
    try {
      var claims=session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      var id=JSON.parse(root.atob(claims)).session_id;
      return typeof id==='string' && id ? id : null;
    } catch (error) { return null; }
  }

  if (document.body.classList.contains('home-page')) {
    var restoringSettings=false;
    async function restoreSettings() {
      if (restoringSettings || root.location.hash!==settingsHash) return;
      var owner=root.TravelMateHomeOwner, profile=root.TravelMateProfile40, account=owner?.snapshot();
      if (!account?.ready || !profile || !root.TravelMateUserProfile ||
          !document.querySelector('[data-v121-home] .v121-home-dock')) return;
      restoringSettings=true;
      var receipt;
      try {
        receipt=JSON.parse(root.sessionStorage.getItem(settingsReceiptKey)||'null');
        root.sessionStorage.removeItem(settingsReceiptKey);
        var currentURL=new URL(root.location.href);currentURL.hash='';
        root.history.replaceState(root.history.state,'',currentURL);
        var source=new URL(document.referrer), expected=new URL('trip/custom/index.html',currentURL);
        var entry=root.navigation?.currentEntry;
        if (source.origin!==expected.origin || source.pathname!==expected.pathname ||
            !receipt || receipt.expires<Date.now() || receipt.actor!==account.user?.id) return;
        var session=await root.TravelMateCloud?.getSession?.();
        var latest=owner.snapshot();
        if (root.location.href===currentURL.href && (!entry || root.navigation.currentEntry===entry) &&
            receipt.expires>=Date.now() && !profile.isOpen() && !document.querySelector('dialog[open]') &&
            latest.ready && latest.generation===account.generation && latest.user?.id===receipt.actor &&
            session?.user?.id===receipt.actor && Number(session.expires_at)*1000>Date.now() &&
            sessionLineage(session)===receipt.lineage) {
          profile.open('18',document.querySelector('[data-v121-home] h1'));
        }
      } catch (error) { /* A missing or retired receipt leaves normal Home active. */ }
    }
    root.addEventListener('travelmate:home-rendered',restoreSettings);
    root.addEventListener('travelmate:home-auth',restoreSettings);
    root.addEventListener('travelmate:assistant-shell-ready',restoreSettings);
    queueMicrotask(restoreSettings);
    helpers.openAccount = function (opener) {
      var owner = root.TravelMateHomeOwner, navigation = root.TravelMateHomeNavigation;
      var account = owner?.snapshot();
      if (!account?.ready || !account.user?.id || !navigation ||
          document.querySelector('.trip-notification-panel:not([hidden])')) return false;
      var panel = document.createElement('dialog');
      panel.className = 'trip-notification-panel';
      panel.dataset.waveScreen = '49';
      panel.innerHTML = '<header><h2 id="account-notifications-title">מרכז התראות ועדכונים</h2><button type="button" aria-label="סגירת ההתראות">‹</button></header>' +
        '<div class="trip-notification-status">עדכוני טיול מוצגים מתוך טיול משותף שנבחר. לא נבחר טיול במסך זה.</div>' +
        '<footer><button type="button" data-trip-notification-settings>הגדרות התראות</button></footer>';
      panel.setAttribute('aria-labelledby', 'account-notifications-title');
      var listeners = new AbortController();
      function close(fromHistory, restoreFocus) {
        if (!panel.isConnected) return;
        listeners.abort();
        panel.close(); panel.remove();
        if (!fromHistory) navigation.closeOverlay('notifications49');
        if (restoreFocus && opener?.isConnected) opener.focus();
      }
      var options = { signal: listeners.signal };
      panel.querySelector('button').addEventListener('click', function () { close(false, true); }, options);
      panel.querySelector('[data-trip-notification-settings]').addEventListener('click',function () {
        var profile=root.TravelMateProfile40, current=owner.snapshot();
        if (!profile || !current?.ready || current.user?.id!==account.user.id || current.generation!==account.generation) return;
        close(true,false);
        if (!profile.open('18',opener) && opener?.isConnected) opener.focus();
        navigation.closeOverlay('notifications49');
      },options);
      panel.addEventListener('cancel', function (event) { event.preventDefault(); close(false, true); }, options);
      root.addEventListener('travelmate:account-context-changed', function () { close(false, false); }, options);
      root.addEventListener('travelmate:home-auth', function () {
        var current=owner.snapshot();
        if (!current?.ready || current.user?.id!==account.user.id || current.generation!==account.generation) close(false, false);
      }, options);
      root.addEventListener('pagehide', function () { close(false, false); }, options);
      document.body.append(panel);
      panel.showModal();
      navigation.pushOverlay('notifications49', function () { close(true, true); });
      return true;
    };
    return;
  }

  var cloud = root.TravelMateCloud;
  if (!cloud) return;
  var tripReady = root.travelMateTripReady || Promise.resolve(root.TravelMateTripStore && root.TravelMateTripStore.getTrip ? root.TravelMateTripStore.getTrip(document.body.dataset.tripId || '') : null);

  var state = {
    trip: null, session: null, members: [], events: [], lastReadId: 0, failedReadId: 0,
    unsubscribe: null, authSubscription: null, open: false, panelSequence: 0, activated: false,
    refreshPromise: null, refreshIdentity: '', lastRefreshAt: 0, opener: null, accountToken: 0,
    lease: null, leaseTimer: null, leaseSubscription: null, feedPromise: null, pendingSignIn: null,
    frozen: false, pendingMarks: new WeakMap(),
    startToken: 0, tripEpoch: 0, unloaded: false, suspended: false, registrationEpoch: 0,
    routeIdentity: routeIdentity(), suspendedIdentity: null, retirementReason: null, identityGeneration: null
  };
  var ui = {};
  var offlineNotice;
  function syncOfflineNotice() {
    if (navigator.onLine !== false) {
      if (offlineNotice) offlineNotice.remove();
      return;
    }
    if (!offlineNotice) {
      offlineNotice = document.createElement('p');
      offlineNotice.dataset.tripPublicOfflineNotice = '';
      offlineNotice.setAttribute('role', 'status');
    }
    if (!offlineNotice.isConnected) document.body.appendChild(offlineNotice);
    offlineNotice.textContent = 'לא מקוון. חלק מהפעולות אינן זמינות כעת.';
  }

  function routeIdentity() {
    // Non-browser contract harnesses have no Location; browsers always do.
    if (!root.location) return null;
    var query = new URLSearchParams(root.location.search);
    return JSON.stringify([root.location.pathname, query.get('id'), query.get('owner'), query.get('invite')]);
  }
  function matchingRoute() { return routeIdentity() === state.routeIdentity; }
  function accountIdentity() {
    return JSON.stringify([typeof cloud.currentUserId === 'function' ? cloud.currentUserId() : currentUserId(),
      typeof cloud.currentIdentityGeneration === 'function' ? cloud.currentIdentityGeneration() : null]);
  }
  function admittedMembership() {
    return leaseCurrent() && Boolean(state.unsubscribe) && verifiesMembership(state.members);
  }
  function verifiesMembership(members) {
    if (!Array.isArray(members) || members.length < 2) return false;
    var matches = members.filter(function (member) { return member?.user_id === currentUserId(); });
    return matches.length === 1 && (currentUserId() === ownerId() ? matches[0].role === 'owner' :
      ['editor', 'viewer'].includes(matches[0].role));
  }
  function currentLease() {
    if (state.unloaded || state.frozen || document.visibilityState === 'hidden' || !matchingRoute() ||
        !state.trip || !currentUserId() || navigator.onLine === false) return null;
    var lease = cloud.currentSessionLease?.();
    return lease && lease.lineage && lease.actor === currentUserId() &&
      lease.generation === state.identityGeneration && lease.expiresAt > Date.now() ? lease : null;
  }
  function leaseCurrent() {
    return state.lease !== null && currentLease() === state.lease;
  }
  function retirePresentation() {
    state.accountToken += 1;
    state.refreshPromise = null; state.refreshIdentity = ''; state.lastRefreshAt = 0;
    stopRealtime();
    clearNotificationData();
  }
  function reconcileLease() {
    var lease = currentLease(), previous = state.lease;
    // Only the canonical authority can extend the lineage already admitted for this page.
    if (!lease || previous && lease.lineage !== previous.lineage) {
      clearTimeout(state.leaseTimer);
      state.leaseTimer = null;
      if (state.unsubscribe || state.feedPromise || state.refreshPromise || state.members.length || state.open) retirePresentation();
      return false;
    }
    if (lease !== previous) {
      retirePresentation();
      state.lease = lease;
      clearTimeout(state.leaseTimer);
      state.leaseTimer = null;
    }
    if (state.leaseTimer === null) {
      state.leaseTimer = setTimeout(function () {
        state.leaseTimer = null;
        if (state.lease === lease) refreshAndSubscribe(false);
      }, Math.min(2147483647, Math.max(0, lease.expiresAt - Date.now())));
    }
    return true;
  }
  function clearNotificationData() {
    state.events = []; state.members = []; state.lastReadId = 0;
    closePanel(false); setLaunchersVisible(false);
    state.opener = null;
    if (ui.list) ui.list.textContent = '';
    if (ui.status) ui.status.textContent = '';
    if (ui.readAll) ui.readAll.disabled = true;
    [ui.desktopButton, ui.mobileButton].forEach(function (button) {
      if (!button) return;
      var badge = button.querySelector('[data-trip-notification-badge]'); if (badge) badge.remove();
      setLauncherLabel(button);
      button.setAttribute('aria-expanded', 'false');
    });
    publishContext(0);
  }
  // Retire private DOM synchronously, before asynchronous unsubscribe settles.
  function retireNotifications(suspended, reason) {
    var resumable = suspended === true && (!state.unloaded || state.suspended || state.retirementReason === 'beforeunload');
    if (!state.suspended) state.suspendedIdentity = resumable ? accountIdentity() : null;
    state.unloaded = true; state.suspended = resumable; state.activated = false;
    state.retirementReason = reason || 'context'; state.registrationEpoch += 1;
    state.tripEpoch += 1; state.session = null; state.lease = null; state.pendingSignIn = null;
    clearTimeout(state.leaseTimer); state.leaseTimer = null;
    retirePresentation();
    if (state.leaseSubscription) { state.leaseSubscription(); state.leaseSubscription = null; }
    if (state.authSubscription) { state.authSubscription(); state.authSubscription = null; }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function currentUserId() {
    return state.session && state.session.user ? String(state.session.user.id) : '';
  }

  function ownerId() {
    return state.trip ? String(state.trip.ownerId || currentUserId()) : '';
  }
  function contextIdentity() {
    return JSON.stringify([state.accountToken, state.tripEpoch, accountIdentity(), routeIdentity(), currentUserId(), ownerId(),
      state.trip && String(state.trip.id || ''), state.trip && String(state.trip.version || ''),
      state.trip && String(state.trip.updatedAt || '')]);
  }

  function memberName(userId) {
    var member = state.members.find(function (item) { return String(item.user_id) === String(userId); });
    return member && member.display_name ? String(member.display_name) : 'חבר בטיול';
  }

  function eventTime(value) {
    try {
      return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
    } catch (error) { return ''; }
  }

  function setLauncherLabel(button, count) {
    var english = document.documentElement.lang === 'en';
    var label = english ? 'Open trip updates' : 'פתיחת עדכוני הטיול';
    var caption = button.querySelector('.trip-notification-label');
    if (caption) caption.textContent = english ? 'Updates' : 'עדכונים';
    if (count != null) label += ' · ' + (english ? (count ? count + ' unread' : 'No unread updates') :
      (count ? count + ' לא נקראו' : 'אין עדכונים שלא נקראו'));
    button.setAttribute('aria-label', label);
  }

  root.addEventListener('travelmate:language-change', function () {
    var count = admittedMembership() ? unreadCount(state.events, currentUserId(), state.lastReadId) : null;
    [ui.desktopButton, ui.mobileButton].forEach(function (button) { if (button) setLauncherLabel(button, count); });
  });

  function createLauncher(className, label) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    // The live counter owns its translation. Reattaching a header must not restore a cached count.
    button.dataset.noTranslate = '';
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', label);
    button.hidden = true;
    button.innerHTML = '<i class="fa-regular fa-bell" aria-hidden="true"></i><span class="trip-notification-label">עדכונים</span>';
    button.addEventListener('click', function () { if (state.open) closePanel(); else openPanel(button); });
    return button;
  }

  function createUi() {
    var sidebar = document.querySelector('.sidebar');
    var settings = sidebar && sidebar.querySelector('[data-security-open]');
    ui.desktopButton = createLauncher('trip-notification-launcher', 'פתיחת עדכוני הטיול');
    if (sidebar) {
      if (settings) settings.insertAdjacentElement('beforebegin', ui.desktopButton);
      else sidebar.appendChild(ui.desktopButton);
    }

    var mobileStrong = document.querySelector('.mobile-header>strong');
    ui.mobileButton = createLauncher('trip-notification-launcher trip-notification-mobile', 'פתיחת עדכוני הטיול');
    ui.mobileButton.querySelector('.trip-notification-label').hidden = true;
    if (mobileStrong) {
      var share = mobileStrong.querySelector('[data-trip-share-whatsapp]');
      if (share) share.insertAdjacentElement('beforebegin', ui.mobileButton);
      else mobileStrong.appendChild(ui.mobileButton);
    }

    ui.panel = document.createElement('section');
    ui.panel.className = 'trip-notification-panel';
    ui.panel.hidden = true;
    ui.panel.setAttribute('role', 'dialog');
    ui.panel.setAttribute('aria-modal', 'false');
    ui.panel.setAttribute('aria-labelledby', 'trip-notification-title');
    ui.panel.innerHTML = '<header><div><span>הטיול המשותף</span><h2 id="trip-notification-title">מה השתנה?</h2></div><button type="button" data-trip-notification-close aria-label="סגירת העדכונים"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header>' +
      '<div class="trip-notification-status" data-trip-notification-status role="status" aria-live="polite"></div>' +
      '<div class="trip-notification-list" data-trip-notification-list></div>' +
      '<footer><button type="button" data-trip-notification-read-all><i class="fa-solid fa-check-double" aria-hidden="true"></i> סמן הכול כנקרא</button><small>העדכונים נשמרים בענן ומושלמים אחרי חזרה מחיבור לא מקוון.</small></footer>';
    if (document.body.dataset.screenId === '06') {
      ui.panel.dataset.waveScreen = '49';
      ui.panel.querySelector('#trip-notification-title').textContent = 'מרכז התראות ועדכונים';
      ui.panel.querySelector('[data-trip-notification-close] i').className = 'fa-solid fa-chevron-right';
      var settings=document.createElement('button');
      settings.type='button';settings.dataset.tripNotificationSettings='';settings.textContent='הגדרות התראות';
      settings.addEventListener('click',function () {
        if (!state.open || !reconcileLease() || !admittedMembership()) return;
        var lineage=sessionLineage(state.session), actor=currentUserId();
        if (!lineage) return;
        try {
          root.sessionStorage.setItem(settingsReceiptKey,JSON.stringify({actor:actor,lineage:lineage,expires:Date.now()+15000}));
          root.location.assign(new URL('../../index.html'+settingsHash,root.location.href));
        } catch (error) { ui.status.textContent='הגדרות החשבון אינן זמינות כעת.'; }
      });
      ui.panel.querySelector('footer')?.append(settings);
    }
    document.body.appendChild(ui.panel);
    ui.list = ui.panel.querySelector('[data-trip-notification-list]');
    ui.status = ui.panel.querySelector('[data-trip-notification-status]');
    ui.readAll = ui.panel.querySelector('[data-trip-notification-read-all]');
    ui.close = ui.panel.querySelector('[data-trip-notification-close]');
    ui.close.addEventListener('click', closePanel);
    ui.readAll.addEventListener('click', markAllRead);
    ui.list.addEventListener('click', function (event) {
      var button = event.target.closest('[data-trip-change-id]');
      if (!button) return;
      var item = state.events.find(function (record) { return String(record.id) === String(button.dataset.tripChangeId); });
      if (item) openEvent(item);
    });
    ui.panel.addEventListener('keydown', function (event) { if (event.key === 'Escape') { event.preventDefault(); closePanel(); } });
    if (ui.panel.dataset.waveScreen === '49') {
      document.addEventListener('click', function (event) {
        if (state.open && event.target.closest('[data-v121-dock] :is(.ai-orb,[data-mobile-menu])')) closePanel(false);
      }, true);
    }
  }

  function setLaunchersVisible(visible) {
    [ui.desktopButton, ui.mobileButton].forEach(function (button) { if (button) button.hidden = !visible; });
    if (!visible) closePanel(false);
  }

  root.TravelMateTripChangeContext = Object.freeze({ snapshot: function () {
    var ready = admittedMembership();
    return Object.freeze({ ready: ready, unreadCount: ready ? unreadCount(state.events, currentUserId(), state.lastReadId) : 0 });
  }});

  function publishContext(count) {
    root.dispatchEvent(new CustomEvent('travelmate:trip-change-context', { detail: { ready: admittedMembership(), unreadCount: admittedMembership() ? Number(count || 0) : 0 } }));
  }

  function updateBadges() {
    var count = unreadCount(state.events, currentUserId(), state.lastReadId);
    [ui.desktopButton, ui.mobileButton].forEach(function (button) {
      if (!button) return;
      var badge = button.querySelector('[data-trip-notification-badge]');
      if (!count) { if (badge) badge.remove(); }
      else {
        if (!badge) { badge = document.createElement('b'); badge.dataset.tripNotificationBadge = ''; badge.setAttribute('aria-hidden', 'true'); button.appendChild(badge); }
        badge.hidden = false;
        badge.textContent = String(count);
      }
      setLauncherLabel(button, count);
    });
    ui.readAll.disabled = count === 0;
    publishContext(count);
  }

  function render() {
    if (!admittedMembership()) return;
    updateBadges();
    var mine = currentUserId();
    var items = externalEvents(state.events, mine).slice().sort(function (a, b) { return numericId(b.id) - numericId(a.id); }).slice(0, 40);
    var focused = state.open && ui.list.contains(document.activeElement) && document.activeElement.dataset.tripChangeId;
    function restoreRow() {
      if (!focused || !state.open || ui.panel.hidden || document.activeElement !== document.body) return;
      var next = Array.from(ui.list.querySelectorAll('[data-trip-change-id]')).find(function (button) {
        return button.dataset.tripChangeId === focused;
      });
      (next || ui.close).focus({ preventScroll: true });
    }
    if (!items.length) {
      ui.list.innerHTML = '<div class="trip-notification-empty"><i class="fa-regular fa-bell-slash" aria-hidden="true"></i><strong>אין עדיין עדכונים מחברי הטיול</strong><span>שינויים משותפים יופיעו כאן.</span></div>';
      restoreRow();
      return;
    }
    var snapshot = items.some(function (item) { return item.entity_type === 'activity'; }) ? localSnapshot() : null;
    ui.list.innerHTML = items.map(function (item) {
      var unread = numericId(item.id) > numericId(state.lastReadId);
      var canOpenExact = Boolean(item.entity_id && item.action !== 'removed' &&
        (item.entity_type === 'activity' ? findLocalRecord(item, snapshot) : item.entity_type === 'place'));
      return '<button type="button" class="trip-notification-item' + (unread ? ' is-unread' : '') + '" data-trip-change-id="' + escapeHtml(item.id) + '">' +
        '<span class="trip-notification-dot" aria-hidden="true"></span><span class="trip-notification-copy"><strong>' + escapeHtml(actionLabel(item)) + '</strong>' +
        '<small>' + escapeHtml(memberName(item.actor_user_id)) + ' · ' + escapeHtml(eventTime(item.created_at)) + '</small></span>' +
        '<span class="trip-notification-open">' + (canOpenExact ? 'לפריט' : 'למסך') + ' <i class="fa-solid fa-chevron-left" aria-hidden="true"></i></span></button>';
    }).join('');
    restoreRow();
  }

  var syncMessage = 'מסנכרן עדכונים…';
  var readFailure = 'סימון הקריאה לא נשמר כרגע. אפשר לנסות שוב.';

  function clearReadFailure() {
    state.failedReadId = 0;
    if (ui.status && ui.status.textContent === readFailure) ui.status.textContent = '';
  }

  function acceptReadThrough(id) {
    state.lastReadId = Math.max(state.lastReadId, numericId(id));
    // A feed response can be older than a denied mark. Only a covering read clears it.
    if (state.failedReadId && state.lastReadId >= state.failedReadId) clearReadFailure();
  }

  async function refresh(force) {
    if (!reconcileLease() || !state.unsubscribe) return;
    var identity = contextIdentity();
    if (state.refreshPromise && state.refreshIdentity === identity) return state.refreshPromise;
    if (!force && Date.now() - state.lastRefreshAt < 5000) return;
    var token = state.accountToken;
    state.refreshIdentity = identity;
    var requestOwner = ownerId(), requestTrip = String(state.trip.id);
    state.refreshPromise = (async function () {
      try {
        if (!state.failedReadId) ui.status.textContent = syncMessage;
        var values = await Promise.all([
          cloud.listTripChangeEvents(requestOwner, requestTrip, 100),
          cloud.getTripChangeReadState(requestOwner, requestTrip),
          cloud.listTripMembers(requestOwner, requestTrip)
        ]);
        if (token !== state.accountToken || identity !== contextIdentity()) return;
        if (!leaseCurrent()) { reconcileLease(); return; }
        if (!verifiesMembership(values[2])) { retirePresentation(); return; }
        state.events = values[0] || [];
        // A refresh can have read the old watermark before the mark-through RPC settled.
        acceptReadThrough(values[1] && values[1].last_read_event_id);
        state.members = values[2];
        setLaunchersVisible(true);
        state.lastRefreshAt = Date.now();
        if (ui.status.textContent === syncMessage) ui.status.textContent = '';
        render();
      } catch (error) {
        if (token !== state.accountToken || identity !== contextIdentity()) return;
        console.error('TravelMate trip change refresh failed', error);
        retirePresentation();
      } finally {
        if (token === state.accountToken && identity === state.refreshIdentity) state.refreshPromise = null;
      }
    })();
    return state.refreshPromise;
  }

  function stopRealtime() {
    state.startToken += 1;
    state.feedPromise = null;
    if (!state.unsubscribe) return;
    var unsubscribe = state.unsubscribe;
    state.unsubscribe = null;
    try { unsubscribe(); } catch (error) {}
  }

  function startRealtime() {
    if (state.feedPromise) return state.feedPromise;
    var startToken = ++state.startToken, identity = contextIdentity();
    function current() {
      return startToken === state.startToken && identity === contextIdentity() && leaseCurrent();
    }
    var followupAfter = null;
    function refreshFromSignal() {
      // A read already in flight can predate this signal. Read again once it settles.
      if (!current() || !state.unsubscribe) return;
      var pending = state.refreshIdentity === identity && state.refreshPromise;
      if (!pending) { refresh(true); return; }
      if (followupAfter === pending) return;
      followupAfter = pending;
      function followUp() {
        if (followupAfter !== pending) return;
        followupAfter = null;
        if (current() && state.unsubscribe) refresh(true);
      }
      pending.then(followUp, followUp);
    }
    state.feedPromise = Promise.resolve().then(function () {
      if (!current()) return;
      return cloud.subscribeToTripChangeEvents(ownerId(), String(state.trip.id), refreshFromSignal, function (status) {
        if (!current()) return;
        retirePresentation();
        if (status.eventType === 'MEMBERSHIP_CHANGED') refreshAndSubscribe(true);
      });
    }).then(function (unsubscribe) {
      if (!current()) { if (typeof unsubscribe === 'function') unsubscribe(); return; }
      if (typeof unsubscribe !== 'function') { retirePresentation(); return; }
      state.unsubscribe = unsubscribe;
    }).catch(function (error) {
      if (current()) {
        console.error('TravelMate trip change realtime failed', error);
        retirePresentation();
      }
    }).finally(function () {
      if (startToken === state.startToken) state.feedPromise = null;
    });
    return state.feedPromise;
  }

  async function markThrough(eventId, panelSequence) {
    var value = numericId(eventId);
    if (!value || !reconcileLease() || !admittedMembership() ||
        value <= state.lastReadId) return;
    // The panel retires on suspension, but an already dispatched read is
    // still pending for that exact lease and trip until its promise settles.
    var grant = state.lease, epoch = state.tripEpoch, owner = ownerId();
    var pending = state.pendingMarks.get(grant);
    if (!pending) state.pendingMarks.set(grant, pending = new Map());
    if (pending.get(value) === epoch) return;
    var token = state.accountToken, tripId = String(state.trip.id), userId = currentUserId(), identity = contextIdentity();
    function current() {
      return admittedMembership() && token === state.accountToken && identity === contextIdentity() && state.trip &&
        String(state.trip.id) === tripId && currentUserId() === userId;
    }
    pending.set(value, epoch);
    try {
      var saved = await cloud.markTripChangesRead(owner, tripId, value);
      if (!current()) {
        // Never apply the retired reply. A resumed feed may have read the old
        // watermark already. Obtain a fresh read under its current membership.
        function resumed() {
          return grant === state.lease && epoch === state.tripEpoch && leaseCurrent() &&
            currentUserId() === userId && ownerId() === owner && String(state.trip.id) === tripId;
        }
        if (numericId(saved) >= value && resumed()) {
          if (state.refreshPromise) await state.refreshPromise;
          if (resumed() && admittedMembership() && state.lastReadId < value) await refresh(true);
        }
        return;
      }
      var restoreFocus = panelSequence === state.panelSequence && state.open && document.activeElement === ui.readAll;
      acceptReadThrough(saved);
      render();
      if (restoreFocus && panelSequence === state.panelSequence && state.open && current() &&
          !ui.panel.hidden && ui.readAll.disabled && ui.close.isConnected &&
          (document.activeElement === ui.readAll || document.activeElement === document.body)) {
        ui.close.focus({preventScroll:true});
      }
    } catch (error) {
      if (!current()) return;
      console.error('TravelMate mark trip changes read failed', error);
      if (state.open && panelSequence === state.panelSequence && state.lastReadId < value) {
        state.failedReadId = Math.max(state.failedReadId, value);
        ui.status.textContent = readFailure;
      }
    } finally {
      if (pending.get(value) === epoch) pending.delete(value);
    }
  }

  async function markAllRead() {
    if (!state.events.length) return;
    var latest = state.events.reduce(function (max, event) { return Math.max(max, numericId(event.id)); }, 0);
    if (latest) await markThrough(latest, state.panelSequence);
  }

  function openPanel(opener) {
    if (!reconcileLease() || !admittedMembership() || (opener && opener.hidden)) return;
    state.opener = opener || document.activeElement;
    state.panelSequence += 1;
    state.open = true;
    ui.panel.hidden = false;
    document.body.classList.add('trip-notifications-open');
    if (ui.panel.dataset.waveScreen === '49' && root.TravelMateHistory) {
      document.dispatchEvent(new Event('travelmate:request-close-mobile-menu'));
      root.TravelMateHistory.pushOverlay('notifications49', function () { closePanel(true, true); });
    }
    [ui.desktopButton, ui.mobileButton].forEach(function (button) { if (button) button.setAttribute('aria-expanded', 'true'); });
    render();
    refresh(true);
    ui.close.focus();
  }

  function closePanel(restoreFocus, fromHistory) {
    clearReadFailure();
    if (!ui.panel || ui.panel.hidden) return;
    state.open = false;
    ui.panel.hidden = true;
    document.body.classList.remove('trip-notifications-open');
    if (!fromHistory && ui.panel.dataset.waveScreen === '49') root.TravelMateHistory?.closeOverlay('notifications49');
    [ui.desktopButton, ui.mobileButton].forEach(function (button) { if (button) button.setAttribute('aria-expanded', 'false'); });
    var target = state.opener;
    state.opener = null;
    if (restoreFocus !== false && target?.isConnected && typeof target.focus === 'function' && !target.hidden) {
      if (ui.panel.dataset.waveScreen === '49' && target.closest('.sidebar') && !document.body.classList.contains('mobile-menu-open')) {
        target = document.querySelector('[data-v121-dock] [data-mobile-menu]') || target;
      }
      target.focus();
    }
  }

  function localSnapshot() {
    var store = root.TravelMateTripStore;
    return store && store.getTrip ? store.getTrip(state.trip.id, ownerId()) : state.trip;
  }

  function findLocalRecord(event, trip = localSnapshot()) {
    if (!trip || !event.entity_id) return null;
    if (event.entity_type === 'place') return (trip.savedPlaces || []).find(function (item) {
      return String(item.id) === String(event.entity_id);
    }) || null;
    if (event.entity_type !== 'activity' || !Array.isArray(trip.activities) ||
        String(trip.id) !== String(state.trip.id) || String(trip.ownerId) !== ownerId()) return null;
    var matches = trip.activities.filter(function (item) {
      return item && String(item.id) === String(event.entity_id);
    });
    var item = matches.length === 1 && matches[0];
    function id(value) { return typeof value === 'string' ? value && value.trim() === value : Number.isSafeInteger(value); }
    if (!item || !id(event.entity_id) || !id(item.id) || item.deleted || item.deletedAt || item.deleted_at || item.deletePending ||
        (Object.hasOwn(item,'ownerId') && (!id(item.ownerId) || String(item.ownerId) !== ownerId())) ||
        (Object.hasOwn(item,'tripId') && (!id(item.tripId) || String(item.tripId) !== String(trip.id)))) return null;
    return item;
  }

  function openActivityFromNotification(event, identity) {
    var controller = new AbortController(), timer, deadline = Date.now() + 3500, remaining = 47;
    var options = { capture: true, signal: controller.signal };
    function cancel() { clearTimeout(timer); controller.abort(); }
    // A later user action, route or account owns the presentation and focus.
    document.addEventListener('pointerdown', cancel, options);
    document.addEventListener('keydown', cancel, options);
    document.addEventListener('click', function (e) { if (e.isTrusted) cancel(); }, options);
    root.addEventListener('pagehide', cancel, options);
    root.addEventListener('travelmate:viewchange', function (e) {
      if (e.detail && e.detail.view !== 'plan') cancel();
    }, options);
    function retry() {
      if (Date.now() >= deadline || --remaining <= 0) cancel();
      else timer = setTimeout(openWhenReady, 75);
    }
    function openWhenReady() {
      if (controller.signal.aborted || !admittedMembership() || identity !== contextIdentity()) { cancel(); return; }
      var activity = findLocalRecord(event);
      if (!activity) { cancel(); return; }
      var plan = document.querySelector('.v121-plan-native');
      // The router may still be releasing the notification overlay.
      if (root.history?.state?.travelMateOverlay === 'notifications49' ||
          document.body.dataset.tripView !== 'plan' || !plan || !plan.getClientRects().length) { retry(); return; }
      if (plan.closest('[hidden],[inert]') || document.querySelector('.v121-activity-page')) { cancel(); return; }
      var row = Array.from(plan.querySelectorAll('[data-wave-activity-id]')).find(function (node) {
        return node.dataset.waveActivityId === String(activity.id);
      });
      var button = row && row.querySelector('[data-wave-activity-open]');
      if (button && !button.disabled && button.getClientRects().length) {
        cancel();
        root.TravelMateActivityPresentation.open(activity.id, button);
        return;
      }
      var day = Array.from(plan.querySelectorAll('[data-wave-plan-date]')).find(function (node) {
        return node.dataset.wavePlanDate === String(activity.date);
      });
      if (day && day.getAttribute('aria-pressed') !== 'true') { day.click(); retry(); return; }
      cancel();
    }
    openWhenReady();
  }

  function focusExactEvent(event, admittedIdentity) {
    if (!admittedMembership() || admittedIdentity !== contextIdentity()) return;
    if (!event.entity_id || event.action === 'removed') return;
    var identity = contextIdentity();
    var deadline = Date.now() + 3500;
    var record = findLocalRecord(event);
    if (event.entity_type === 'activity' && !record) return;
    if (event.entity_type === 'activity' && record && typeof root.TravelMateActivityPresentation?.open === 'function') {
      openActivityFromNotification(event, admittedIdentity);
      return;
    }
    function attempt() {
      if (!admittedMembership() || identity !== contextIdentity()) return;
      if (event.entity_type === 'activity' && record && record.date && root.TravelMatePlanner && typeof root.TravelMatePlanner.openDay === 'function') root.TravelMatePlanner.openDay(record.date);
      var nodes = event.entity_type === 'activity' ? document.querySelectorAll('[data-activity-id]') : document.querySelectorAll('[data-saved-shelf-id]');
      var target = [].find.call(nodes, function (node) {
        return String(event.entity_type === 'activity' ? node.dataset.activityId : node.dataset.savedShelfId) === String(event.entity_id);
      });
      if (target) {
        if (event.entity_type === 'place') {
          var toggle = document.querySelector('[data-saved-places-toggle]');
          if (toggle && toggle.getAttribute('aria-expanded') === 'false') toggle.click();
        }
        target.setAttribute('tabindex', '-1');
        target.classList.add('is-trip-notification-target');
        var reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        target.focus({ preventScroll: true });
        setTimeout(function () { target.classList.remove('is-trip-notification-target'); }, 1800);
        return;
      }
      if (Date.now() < deadline) setTimeout(attempt, 100);
    }
    attempt();
  }

  async function openEvent(event) {
    if (!reconcileLease() || !admittedMembership()) return;
    var admittedIdentity = contextIdentity();
    closePanel(false);
    markThrough(event.id);
    var view = targetView(event);
    if (root.TravelMateNavigation && typeof root.TravelMateNavigation.open === 'function') root.TravelMateNavigation.open(view);
    else {
      var link = document.querySelector('[data-view="' + view + '"]');
      if (link) link.click();
    }
    if (event.entity_id && event.action !== 'removed' && (event.entity_type === 'activity' || event.entity_type === 'place')) {
      Promise.resolve().then(function () { focusExactEvent(event, admittedIdentity); });
    }
  }

  async function resetForSession(session) {
    state.pendingSignIn = null;
    clearTimeout(state.leaseTimer); state.leaseTimer = null; state.lease = null;
    state.session = session || null;
    state.identityGeneration = typeof cloud.currentIdentityGeneration === 'function' ? cloud.currentIdentityGeneration() : null;
    retirePresentation();
    if (state.unloaded || !state.session || !state.trip) return;
    state.trip.ownerId = state.trip.ownerId || state.session.user.id;
    await refreshAndSubscribe();
  }

  function finishPendingSignIn() {
    var pending = state.pendingSignIn, lease = currentLease();
    if (!pending || pending.verifying || !lease || lease.generation !== pending.generation ||
        lease.lineage === pending.previousLineage) return;
    pending.verifying = true;
    // Canonical lease publication and the SDK callback can arrive in either order.
    cloud.getSession().then(function (verified) {
      if (state.pendingSignIn !== pending) return;
      var live = currentLease();
      if (live && verified?.user?.id === live.actor && live.generation === pending.generation &&
          live.lineage !== pending.previousLineage && sessionLineage(verified) === pending.sessionId) {
        return resetForSession(verified);
      }
    }).catch(function () {}).finally(function () {
      if (state.pendingSignIn !== pending) return;
      pending.verifying = false;
      if (currentLease()?.lineage !== lease.lineage) finishPendingSignIn();
    });
  }

  async function initialize() {
    var admission = state.accountToken;
    var requestedReady = root.travelMateTripReady || tripReady;
    var trip = await requestedReady;
    if (!trip || state.unloaded || admission !== state.accountToken || requestedReady !== (root.travelMateTripReady || tripReady) || !matchingRoute()) return;
    state.trip = trip;
    if (!ui.panel) createUi();
    syncOfflineNotice();
    var session = await cloud.getSession();
    if (state.unloaded || admission !== state.accountToken) return;
    if (typeof cloud.onSessionLeaseChange === 'function') {
      state.leaseSubscription = cloud.onSessionLeaseChange(function () {
        refreshAndSubscribe(true);
        finishPendingSignIn();
      });
    }
    var initialRefresh = resetForSession(session);
    if (state.unloaded) return;
    state.activated = true;
    var registrationEpoch = state.registrationEpoch, disposed = false;
    var authHandle = await cloud.onAuthChange(function (event, nextSession) {
      if (state.unloaded || disposed || registrationEpoch !== state.registrationEpoch) return;
      var nextId = nextSession && nextSession.user ? String(nextSession.user.id) : '';
      if (nextId === currentUserId() && event !== 'SIGNED_OUT') {
        var sessionId = sessionLineage(nextSession);
        if (event !== 'SIGNED_IN' || !sessionId || sessionId === sessionLineage(state.session)) return;
        if (state.pendingSignIn?.sessionId !== sessionId) {
          state.pendingSignIn = {sessionId:sessionId, generation:state.identityGeneration,
            previousLineage:state.lease?.lineage, verifying:false};
          retirePresentation();
        }
        finishPendingSignIn();
        return;
      }
      resetForSession(nextSession).catch(function (error) { console.error('TravelMate notification auth reset failed', error); });
    });
    var subscription = authHandle && authHandle.data && authHandle.data.subscription;
    if (!subscription && authHandle && typeof authHandle.unsubscribe === 'function') subscription = authHandle;
    var disposeAuth = function () {
      if (disposed) return;
      disposed = true;
      if (subscription && typeof subscription.unsubscribe === 'function') {
        try { subscription.unsubscribe(); } catch (error) {}
      }
    };
    if (state.unloaded || registrationEpoch !== state.registrationEpoch) disposeAuth(); else state.authSubscription = disposeAuth;
    await initialRefresh;
  }

  async function refreshAndSubscribe(force) {
    if (!reconcileLease()) return;
    var identity = contextIdentity();
    if (!state.unsubscribe) await startRealtime();
    if (identity === contextIdentity() && leaseCurrent()) return refresh(force);
  }

  root.addEventListener('travelmate:canonical-trip-replaced', function (event) {
    if (state.unloaded || !state.session || !state.trip) return;
    var detail = event.detail || {}, id = String(state.trip.id), owner = ownerId();
    if (String(detail.userId || '') !== currentUserId() || String(detail.tripId || '') !== id ||
        !detail.trip || String(detail.trip.id) !== id || String(detail.trip.ownerId || '') !== owner) return;
    var store = root.TravelMateTripStore;
    var latest = store && typeof store.getTrip === 'function' && store.getTrip(id, owner);
    if (!latest || String(latest.id) !== id || String(latest.ownerId || '') !== owner) return;
    state.trip = latest;
    state.tripEpoch += 1;
    retirePresentation();
    refreshAndSubscribe(true);
  });

  root.addEventListener('online', function () {
    if (!state.activated || !state.session) return;
    refreshAndSubscribe(true);
  });
  root.addEventListener('offline', function () { if (state.session) reconcileLease(); });
  root.addEventListener('online', syncOfflineNotice);
  root.addEventListener('offline', syncOfflineNotice);
  root.addEventListener('focus', function () { if (state.session) refreshAndSubscribe(true); });
  root.addEventListener('travelmate:sync-restored', function () { if (state.session) refreshAndSubscribe(true); });
  document.addEventListener('visibilitychange', function () {
    if (!state.session) return;
    if (document.visibilityState === 'hidden') reconcileLease();
    else { refreshAndSubscribe(true); finishPendingSignIn(); }
  });
  document.addEventListener('freeze', function () {
    state.frozen = true;
    if (state.session) reconcileLease();
  });
  document.addEventListener('resume', function () {
    state.frozen = false;
    if (state.session) { refreshAndSubscribe(true); finishPendingSignIn(); }
  });
  root.addEventListener('travelmate:account-context-changed', function () { retireNotifications(false, 'account'); });
  root.addEventListener('popstate', function () { if (state.trip && !matchingRoute()) retireNotifications(false, 'route'); });
  root.addEventListener('pagehide', function (event) { retireNotifications(event.persisted, 'pagehide'); });
  root.addEventListener('pageshow', function (event) {
    if (!event.persisted || !state.suspended) return;
    var suspendedEpoch = state.registrationEpoch;
    // The canonical trip owner replaces its readiness promise during pageshow.
    Promise.resolve().then(function () {
      if (!state.suspended || suspendedEpoch !== state.registrationEpoch || !matchingRoute() || state.suspendedIdentity !== accountIdentity()) return;
      state.suspended = false; state.unloaded = false;
      initialize().catch(function (error) { console.error('TravelMate notification resume failed', error); });
    });
  });
  root.addEventListener('beforeunload', function () { retireNotifications(false, 'beforeunload'); });

  initialize().catch(function (error) { console.error('TravelMate trip change notifications failed', error); });
})(typeof window !== 'undefined' ? window : globalThis);
