(function () {
  'use strict';
  if (document.body.dataset.screenId !== '06') return;
  var active = null, profileRetired = false, pendingPlan = null;
  // The legacy avatar DOM has no account stamp. After any identity transition,
  // do not reuse that unbound portrait on reopen, including A -> B -> A.
  window.addEventListener('travelmate:account-context-changed', function () { profileRetired = true; });
  function node(tag, cls, text) {
    var value = document.createElement(tag);
    if (cls) value.className = cls;
    if (text != null) value.textContent = text;
    return value;
  }
  function icon(name) { var value = node('i', 'fa-solid ' + name); value.setAttribute('aria-hidden', 'true'); return value; }
  function button(cls, text, unavailable) {
    var value = node('button', cls, text); value.type = 'button';
    if (unavailable) { value.disabled = true; value.dataset.v121Unavailable = 'true'; value.title = 'המסך המאושר עדיין אינו זמין'; }
    return value;
  }
  function snapshot() { return window.TravelMateNext25Source && window.TravelMateNext25Source.snapshot(); }
  function close(restore) {
    if (!active) return;
    var view = active, failed = false, firstError;
    if (!view.closing) { view.closing = true; view.restoreFocus = restore !== false; }
    if (restore === false) view.restoreFocus = false;
    var done = view.cleaned || (view.cleaned = {});
    function step(name, action) {
      if (done[name]) return;
      try { action(); done[name] = true; }
      catch (error) { if (!failed) { failed = true; firstError = error; } }
    }
    step('timer', function () { window.clearInterval(view.minuteTimer); });
    step('listeners', function () { view.controller.abort(); });
    step('header', function () { view.releaseHeader?.(); });
    step('dock', function () {
      if (view.dock && view.parent) view.parent.insertBefore(view.dock, view.next && view.next.parentNode === view.parent ? view.next : null);
    });
    step('root', function () { view.root.remove(); });
    if (!done.root && view.root.isConnected) {
      // A failed DOM removal must not leave private trip content visible.
      try { view.root.hidden = true; view.root.inert = true; view.root.replaceChildren(); }
      catch (error) { if (!failed) { failed = true; firstError = error; } }
    }
    step('background', function () { view.background.forEach(function (element) { element.inert = false; }); });
    step('history', function () { if (window.TravelMateHistory) window.TravelMateHistory.closeOverlay('next25'); });
    step('focus', function () { if (view.restoreFocus && view.trigger.isConnected) view.trigger.focus(); });
    if (!failed) active = null;
    else throw firstError;
  }
  function retirePlan() { if (pendingPlan) pendingPlan(); }
  window.TravelMateScreen25 = Object.freeze({ invalidate: function () { retirePlan(); close(false); }, open:open });
  function matchesView(view, data) {
    return data && data.tripId === view.tripId && data.ownerId === view.ownerId &&
      data.userId === view.userId && data.epoch === view.epoch && window.TravelMateCloud === view.cloud &&
      view.cloud?.currentIdentityGeneration?.() === view.generation;
  }
  function shownActivity(focus) {
    if (focus?.kind !== 'activity' || focus.id == null || !String(focus.id).trim()) return null;
    return JSON.stringify([String(focus.id), focus.date, focus.time, focus.title, focus.duration]);
  }
  function admitted(view) {
    if (view !== active || view.closing || view.root.inert || !view.root.isConnected) return null;
    var data = snapshot();
    if (!matchesView(view, data)) { close(false); return null; }
    return data;
  }
  async function openPlanDestination(source, trigger, add) {
    var before = admitted(source);
    if (!before) return;
    // A refresh can overtake the visible button. Show the new choice before acting.
    if (source.day !== before.model.today || source.phase !== before.model.phase ||
        (!add && (!source.activity || shownActivity(before.focus) !== source.activity))) { refresh(); return; }
    var id = add ? null : before.focus.id;
    function sameTrip() {
      var current = snapshot();
      return matchesView(source, current) && current.model.today === source.day &&
        current.model.phase === source.phase && (add || shownActivity(current.focus) === source.activity);
    }
    function planContext() {
      if (active || document.body.dataset.tripView !== 'plan') return null;
      var current = window.TravelMatePlanner?.context();
      return current && String(current.trip.id) === before.tripId && String(current.trip.ownerId || '') === before.ownerId &&
        current.userId === before.userId && current.epoch === before.epoch ? current : null;
    }
    // Plan mounts only after the router enters its view. History may queue the
    // transition until the Today overlay entry has been consumed.
    var cancel;
    var enteredPlan = await new Promise(function (resolve) {
      var controller = new AbortController(), options = {signal:controller.signal};
      var timer = setTimeout(stop, 6000), entered = false;
      function stop() { if (pendingPlan === cancel) pendingPlan = null; finish(false); }
      function finish(ready) { clearTimeout(timer); controller.abort(); resolve(ready); }
      pendingPlan = cancel = stop;
      function check() {
        if (!entered || document.body.dataset.tripView !== 'plan') return;
        if (!sameTrip() || active) { stop(); return; }
        if (planContext()) finish(true);
      }
      window.addEventListener('travelmate:viewchange', function (event) {
        if (event.detail?.view === 'plan') { entered = true; check(); }
        else stop();
      }, options);
      document.addEventListener('travelmate:planner-ready', check, options);
      window.addEventListener('travelmate:account-context-changed', stop, options);
      window.addEventListener('pagehide', stop, options);
      try {
        close(false);
        if (pendingPlan !== cancel || active || !sameTrip()) { stop(); return; }
        window.TravelMateHistory.navigate('plan');
      } catch (error) { stop(); }
    });
    if (!enteredPlan || pendingPlan !== cancel) return;
    pendingPlan = null;
    if (!sameTrip()) return;
    var planner = planContext();
    if (!planner) return;
    if (id !== null) {
      var date = before.focus.date;
      function selectedOnDay(context) {
        var rows = context?.trip.activities?.filter(function (item) { return item && String(item.id) === String(id); });
        return rows?.length === 1 && rows[0].date === date;
      }
      if (!selectedOnDay(planner) || window.TravelMatePlanner.openDay(date) === false) return;
      // Selecting a day can synchronously redraw Plan and replace the activity.
      if (sameTrip() && selectedOnDay(planContext())) window.TravelMateActivityPresentation.open(id, trigger);
    } else {
      var today = before.model?.phase === 'ACTIVE' ? before.model.today : undefined;
      window.TravelMateActivityPresentation.edit(null, trigger, today);
    }
  }
  function refresh() {
    if (!active || active.closing) return;
    var data = snapshot();
    if (!matchesView(active, data)) { close(false); return; }
    var root = active.root, model = data.model, focus = data.focus;
    root.querySelector('[data-next25-trip]').textContent = data.title;
    root.querySelector('[data-next25-date]').textContent = 'היום — ' + model.today + ' · ' + data.timezone;
    root.querySelector('[data-next25-state]').textContent = data.upcoming ? 'הבא' : 'אין';
    root.querySelector('[data-next25-activity]').textContent = data.upcoming ? data.upcoming.title : model.phase === 'BEFORE' ? 'הטיול טרם התחיל' : model.phase === 'AFTER' ? 'הטיול הסתיים' : 'אין עוד פעילויות היום';
    root.querySelector('[data-next25-current]').textContent = data.current ? data.current.title + (data.endTime ? ' · עד ' + data.endTime : '') : 'אין פעילות שמתקיימת כעת';
    root.querySelector('[data-next25-count]').textContent = model.todayItems.length ? model.todayItems.length + ' פעילויות היום' : 'אין פעילויות מתוכננות להיום';
    var detail = root.querySelector('[data-next25-detail]');
    detail.replaceChildren(icon('fa-location-dot'));
    var text = node('span', '', focus ? focus.title + ' · ' : 'אין פעילויות להצגה');
    if (focus) {
      var time = node('bdi', '', (focus.time || 'ללא שעה') + (data.endTime ? '–' + data.endTime : ''));
      time.dir = 'ltr'; text.append(time);
    }
    detail.append(text);
    active.day = model.today;
    active.phase = model.phase;
    active.activity = shownActivity(focus);
    if (detail.tagName === 'BUTTON') detail.disabled = !active.activity;
  }
  function mountHeader(view, slot) {
    var mount = window.TravelMateAppShell?.mountTripHeader;
    if (!mount || profileRetired) return;
    var release = mount(slot), currentDialog = null;
    function syncDialog() {
      if (active !== view || view.closing) return;
      var next = document.querySelector("body > :is([data-security-dialog],.trip-notification-panel):not([hidden]):not([inert])");
      view.root.inert = Boolean(next);
      if (currentDialog && !next && !view.root.contains(document.activeElement)) {
        var selector = currentDialog.matches(".trip-notification-panel") ? ".trip-notification-mobile" : "[data-trip-profile-avatar]";
        slot.querySelector(selector)?.focus({preventScroll:true});
      }
      currentDialog = next;
    }
    var observer = new MutationObserver(syncDialog);
    observer.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:["hidden"]});
    view.releaseHeader = function () { observer.disconnect(); release(); };
  }
  function open(trigger) {
    if (active || !window.TravelMateHistory) return;
    var data = snapshot();
    if (!data) return;
    retirePlan();
    var root = node('section', 'v121-next25'); root.dataset.screenId = '25';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'next25-title');
    var page = node('div', 'next25-page'), hero = node('header', 'next25-hero');
    var actions = node('div', 'next25-actions'), back = button('next25-back', '');
    back.dataset.next25Back = ''; back.setAttribute('aria-label', 'חזרה לסקירה'); back.append(icon('fa-chevron-right'));
    var avatar = node('span', 'next25-avatar', ''); avatar.setAttribute('aria-hidden', 'true');
    var sourceAvatar = document.querySelector('[data-trip-profile-avatar]');
    var portrait = !profileRetired && sourceAvatar && !sourceAvatar.hidden && sourceAvatar.querySelector('[data-trip-profile-avatar-image]');
    avatar.textContent = portrait && portrait.textContent.trim() || '';
    if (portrait && portrait.style.backgroundImage) avatar.style.backgroundImage = portrait.style.backgroundImage;
    else if (!avatar.textContent) avatar.append(icon('fa-user'));
    var bell = button('next25-bell', '', true); bell.setAttribute('aria-label', 'התראות אינן זמינות'); bell.append(icon('fa-bell'));
    var headerSlot = node('div', 'next25-trip-controls');
    actions.append(back, avatar, bell, headerSlot);
    var copy = node('div', 'next25-copy'), trip = node('small'); trip.dataset.next25Trip = '';
    var title = node('h2', '', 'היום שלי — הפעילות הבאה'); title.id = 'next25-title';
    copy.append(trip, title, node('p', '', 'פרטים וכלים בהקשר שלך')); hero.append(actions, copy);
    var main = node('main', 'next25-main'), card = node('section', 'next25-card');
    var date = node('span', 'next25-date'); date.dataset.next25Date = '';
    card.append(node('h3', '', 'מה בתוכנית היום?'), date);
    function row(title, description, glyph, marker) {
      var row = node('div', 'next25-row'), symbol = node('span', 'next25-symbol'); symbol.append(icon(glyph));
      var text = node('div'), small = node('small', '', description);
      if (marker) small.setAttribute(marker, '');
      text.append(node('strong', '', title), small); row.append(symbol, text); card.append(row); return row;
    }
    var next = row('הפעילות הבאה', '', 'fa-clock', 'data-next25-activity');
    var state = node('span', 'next25-state'); state.dataset.next25State = ''; next.append(state);
    row('הפעילות הנוכחית', 'מוצגת רק אם הזמן מתאים', 'fa-calendar-days', 'data-next25-current');
    row('פעילויות היום', '', 'fa-calendar-check', 'data-next25-count');
    if(window.TravelMateActivityPresentation){var add=button('next25-add','הוספת פעילות');add.prepend(icon('fa-plus'));card.append(add);}
    var plan = button('next25-plan', 'פתח תוכנית מלאה', !window.TravelMateActivityPresentation);
    plan.prepend(icon('fa-calendar-days'));
    var note = node('p', 'next25-note', 'כרטיס היום מציג את התוכנית השמורה. פרטי הפעילות מתעדכנים לפי הזמן.'); note.prepend(icon('fa-circle-info'));
    main.append(card, plan, note);
    var detail = window.TravelMateActivityPresentation ? button('next25-detail','פרטי הפעילות') : node('section', 'next25-detail'); detail.dataset.next25Detail = ''; detail.setAttribute('aria-live', 'polite');
    page.append(hero, main, detail); root.append(page);
    var dock = document.querySelector('[data-v121-dock]');
    var view = active = {root:root, trigger:trigger, dock:dock, parent:dock && dock.parentNode, next:dock && dock.nextSibling,
      cloud:window.TravelMateCloud, generation:window.TravelMateCloud?.currentIdentityGeneration?.(),
      tripId:data.tripId, ownerId:data.ownerId, userId:data.userId, epoch:data.epoch, controller:new AbortController(), background:[]};
    if (dock) page.append(dock);
    var overview = document.querySelector('#overview');
    root.style.setProperty('--next25-hero', getComputedStyle(overview).getPropertyValue('--tm-destination-image') || 'none');
    document.body.append(root);
    active.background = Array.from(document.body.children).filter(function (element) {
      return element.matches('.workspace,.tm-skip-link') && !element.inert;
    });
    active.background.forEach(function (element) { element.inert = true; });
    mountHeader(active, headerSlot);
    var options = {signal:active.controller.signal};
    if (add) add.addEventListener('click', function () { openPlanDestination(view, add, true); }, options);
    if (!plan.disabled) plan.addEventListener('click', function () {
      if (!admitted(view)) return;
      close(false);
      if (!active && matchesView(view, snapshot())) window.TravelMateHistory.navigate('plan');
    }, options);
    if (detail.tagName === 'BUTTON') detail.addEventListener('click', function () { openPlanDestination(view, detail, false); }, options);
    back.addEventListener('click', function () { close(); }, options);
    root.addEventListener('click', function (event) {
      if (event.target.closest('[data-v121-view="overview"]')) close();
      else if (event.target.closest('.ai-orb,[data-mobile-menu]')) close(false);
    // Retire this presentation before the canonical lazy launcher stops propagation.
    }, {signal:active.controller.signal, capture:true});
    document.addEventListener('keydown', function (event) {
      if (!active || active.closing || event.defaultPrevented || root.inert || (active.releaseHeader && !root.contains(event.target)) || document.querySelector('.modal-backdrop.open,#travelmate-ai-panel.open')) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      var targets = [].slice.call(root.querySelectorAll('button:not([disabled]),a[href],[tabindex="0"]')).filter(function (item) { return item.getClientRects().length; });
      var first = targets[0], last = targets[targets.length - 1];
      if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    }, options);
    ['travelmate:planner-rendered','travelmate:places-updated','travelmate:activities-updated','travelmate:today-minute'].forEach(function (name) { document.addEventListener(name, refresh, options); });
    window.addEventListener('travelmate:local-trips-updated', refresh, options);
    window.addEventListener('focus', refresh, options);
    window.addEventListener('travelmate:account-context-changed', function () { close(false); }, options);
    window.addEventListener('pagehide', function () { close(false); }, options);
    // Refresh presentation from the same Today owner; no independent activity engine.
    active.minuteTimer = window.setInterval(refresh, 60000);
    window.TravelMateHistory.pushOverlay('next25', close);
    refresh(); back.focus();
  }
  document.addEventListener('click', function (event) { var trigger = event.target.closest('[data-next25-open]'); if (trigger) open(trigger); });
})();
