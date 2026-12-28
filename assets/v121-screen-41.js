(function () {
  'use strict';
  if (!document.body || document.body.dataset.screenId !== '06') return;
  var active = null, headerRetired = false;
  window.addEventListener('travelmate:account-context-changed', function () { headerRetired = true; });
  function node(tag, cls, value) {
    var element = document.createElement(tag);
    if (cls) element.className = cls;
    if (value != null) element.textContent = value;
    return element;
  }
  function icon(name) {
    var element = node('i', 'fa-solid ' + name);
    element.setAttribute('aria-hidden', 'true');
    return element;
  }
  function button(cls, label, disabled) {
    var element = node('button', cls);
    element.type = 'button'; element.setAttribute('aria-label', label);
    if (disabled) { element.disabled = true; element.title = label; }
    return element;
  }
  // A reduced owner itinerary can omit row ownership, retirement and hotel
  // links. It is not a list of confirmed stays (nor evidence of an empty list).
  function pendingLodging(data) {
    if (!data?.ownerId) return false;
    try {
      var route = window.TravelMateNext25Source?.snapshot();
      if (route) {
        if (route.tripId !== String(data.tripId) || route.epoch !== data.epoch || route.userId !== data.ownerId) return true;
        if (route.ownerId !== route.userId) return false; // Keep the admitted shared view.
      }
      var trip = window.TravelMateTripStore?.getTrip(data.tripId, data.ownerId);
      return !trip || ((trip.cloudRevision != null || trip.cloudUpdatedAt || trip.syncStatus === 'synced') &&
        window.TravelMateCloud?.budgetProjectionState?.(data.tripId, data.ownerId, trip.cloudRevision) !== 'available');
    } catch (_) { return true; }
  }
  function snapshot() {
    var data = window.TravelMateLodging41Source?.snapshot();
    return pendingLodging(data) ? Object.assign({}, data, {places:[], pending:true}) : data;
  }
  // The existing Overview renderer rewrites this title on every refresh.
  // Mask the accompanying details before paint. Only that renderer may
  // populate the tile again, from a fresh snapshot, never from saved DOM.
  var tile = document.querySelector?.('[data-overview-lodging-title]');
  if (tile && typeof MutationObserver === 'function') {
    new MutationObserver(function () {
      if (!pendingLodging(window.TravelMateLodging41Source?.snapshot())) return;
      if (tile.textContent !== 'ממתינים לאימות הלינה') tile.textContent = 'ממתינים לאימות הלינה';
      var meta = document.querySelector('[data-overview-lodging-meta]');
      if (meta) meta.textContent = '';
      var image = document.querySelector('[data-v121-lodging-image]');
      if (image) { image.hidden = true; image.removeAttribute('src'); }
    }).observe(tile, {childList:true});
  }
  function isolateBackground(root) {
    return [].slice.call(document.body.children).filter(function (element) {
      return element !== root && element.matches('.workspace,.tm-skip-link');
    }).map(function (element) {
      var previous = element.getAttribute('inert');
      if (previous === null) element.inert = true;
      return {element:element, previous:previous};
    });
  }
  function restoreBackground(entries) {
    var failed = false, firstError;
    entries.forEach(function (entry) {
      if (entry.restored) return;
      try {
        if (entry.previous === null) entry.element.removeAttribute('inert');
        else entry.element.setAttribute('inert', entry.previous);
        entry.restored = true;
      } catch (error) {
        if (entry.previous === null) {
          try { entry.element.inert = false; entry.restored = !entry.element.inert; } catch (ignored) {}
        }
        if (!failed) { failed = true; firstError = error; }
      }
    });
    if (failed) throw firstError;
  }
  function close(restore, keepHistory) {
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
    step('listeners', function () { view.controller.abort(); });
    step('header', function () { view.releaseHeader?.(); });
    step('related', function () { view.detail?.release(); });
    step('dock', function () {
      if (view.dock && view.parent) view.parent.insertBefore(view.dock, view.next && view.next.parentNode === view.parent ? view.next : null);
    });
    step('root', function () { view.root.remove(); });
    if (!done.root && view.root.isConnected) {
      // Keep a failed remove from exposing lodging details to the next context.
      try { view.root.hidden = true; view.root.inert = true; view.root.replaceChildren(); }
      catch (error) { if (!failed) { failed = true; firstError = error; } }
    }
    step('background', function () { restoreBackground(view.background); });
    step('history', function () { if (!keepHistory) window.TravelMateHistory?.closeOverlay('lodging41'); });
    step('focus', function () { if (view.restoreFocus && view.trigger.isConnected) view.trigger.focus(); });
    if (!failed) active = null;
    else throw firstError;
  }
  function sameLodging(view) {
    var current=snapshot(), identity=view.identity;
    return current && current.ownerId===identity.ownerId && current.tripId===identity.tripId && current.epoch===identity.epoch ? current : null;
  }
  function savedDestination(data, source) {
    if (!source?.id) return null;
    var matches=data.places.filter(function (row) { return row.kind===source.kind && row.id===source.id; });
    if (matches.length!==1) return null;
    var row=matches[0], id=row.kind==='savedPlace' ? row.id : row.linkedHotelId;
    if (!id) return null;
    var trip=window.TravelMateTripStore?.getTrip(data.tripId,data.ownerId);
    if (!trip || String(trip.ownerId)!==String(data.ownerId) || String(trip.id)!==String(data.tripId)) return null;
    var destination=window.TravelMateToday?.admittedRows?.(trip,trip.savedPlaces)?.find(function (place) {
      return String(place.id)===id;
    });
    if (typeof destination?.name!=='string' || !destination.name.trim()) return null;
    return {id:id, signature:JSON.stringify([row,destination])};
  }
  function lodgingLabel(place,places) {
    var matches=places.filter(row=>row.name===place.name);
    if (matches.length<2) return place.name;
    var index=1+matches.findIndex(row=>row.id===place.id && row.kind===place.kind);
    return [place.name,'מקום '+index,place.date,place.address].filter(Boolean).join(' · ');
  }
  function expenseMessage(place,places) {
    return 'ההוצאה נשמרה במכשיר עבור '+lodgingLabel(place,places)+'. ניתן לבדוק את הסנכרון בתקציב.';
  }
  function openExpense(view,source) {
    var navigation=window.TravelMateHistory, opened=sameLodging(view);
    var completed=false;
    function current(latest=sameLodging(view)) {
      var rows=latest?.places.filter(row=>row.kind===source.kind && row.id===source.id);
      return active===view && view.root.isConnected && Boolean(source.id) && rows?.length===1 &&
        JSON.stringify(rows[0])===JSON.stringify(source);
    }
    function back() {
      if (active===view && history.state?.travelMateOverlay==='lodging41' && history.state.travelMateOverlayDetail)
        history.back();
      else if (active===view && localBack && view.detail) showLodging();
    }
    if (!opened || !current() || !navigation?.pushOverlayDetail || view.detail) return;
    view.expenseNotice.textContent='';
    view.expenseNotice.hidden=true;
    view.expenseSource=null;view.expenseResult=null;
    // Back from a nested receipt or an in-flight expense must stay in this
    // exact draft. The shared history owner only has the lodging detail entry.
    var rearming=false, localBack=false;
    function retainExpense(detail) {
      if (!detail || completed || !current() || history.state?.travelMateOverlay!=='lodging41' ||
          history.state.travelMateOverlayDetail) return false;
      var slot=detail.slot;
      var action=slot.querySelector('[data-b40-key="cancel-receipt"]') ||
        (slot.querySelector('form[aria-busy="true"]') && slot.querySelector('[data-b40-key="back"]'));
      if (!action || action.disabled) return false;
      action.click();
      if (view.detail!==detail || !slot.querySelector('form') || !current()) return false;
      // The parent is still dismissing in popstate. Reuse the existing
      // detail registration after it finishes, without recreating the form.
      queueMicrotask(function(){
        if (active!==view || view.detail!==detail) return;
        if (completed || !current() || !slot.querySelector('form')) { showLodging(); return; }
        rearming=true;
        try { localBack=!navigation.pushOverlayDetail('lodging41',renderExpense); }
        finally { rearming=false; }
      });
      return true;
    }
    function showLodging(){
      view.detail?.release();view.detail?.slot.remove();view.detail=null;
      view.page.hidden=false;view.page.inert=false;
      var latest=sameLodging(view);
      if (current(latest)) {
        if (completed && view.expenseResult?.()==='available') {
          view.expenseSource=source;
          view.expenseNotice.hidden=false;
          view.expenseNotice.textContent=expenseMessage(source,latest.places);
          view.expenseNotice.scrollIntoView({block:'nearest'});
        }
        var control=[...view.page.querySelectorAll('[data-screen41-expense]')].find(node=>
          node.dataset.screen41SourceKind===source.kind && node.dataset.screen41Expense===source.id);
        control?.focus({preventScroll:true});
      } else if (latest && active===view && !view.closing) {
        // The originating place can be deleted while the draft is open.
        refresh();
        if (active===view) view.page.querySelector('.s41-back')?.focus({preventScroll:true});
      }
      return true;
    }
    function renderExpense(show){
      if (rearming) return show && current() && !!view.detail;
      if (!show) return retainExpense(view.detail) || showLodging();
      if (completed || !current() || view.detail) return false;
      var slot=node('section','s41-page');view.root.append(slot);
      view.page.hidden=true;view.page.inert=true;
      var release=window.TravelMateBudget40?.openLodgingDraft(slot,{
        ownerId:opened.ownerId,tripId:opened.tripId,kind:source.kind,itemId:source.id,
        label:source.name,sourceLabel:lodgingLabel(source,opened.places),date:source.date,current,back,
        finish:function(result){completed=true;view.expenseResult=result;}
      });
      if (!release) {
        slot.remove();view.page.hidden=false;view.page.inert=false;
        return false;
      }
      view.detail={release,slot};
      return true;
    }
    navigation.pushOverlayDetail('lodging41',renderExpense);
  }
  function openDocuments(view,source) {
    var opened=sameLodging(view), navigation=window.TravelMateHistory;
    function current(){
      var data=sameLodging(view), rows=data?.places.filter(row=>row.kind===source.kind && row.id===source.id);
      return active===view && view.root.isConnected && rows?.length===1 && JSON.stringify(rows[0])===JSON.stringify(source);
    }
    function back(){
      if(active===view && history.state?.travelMateOverlay==='lodging41' && history.state.travelMateOverlayDetail)history.back();
    }
    if(!opened || !current() || !navigation?.pushOverlayDetail || view.detail)return;
    navigation.pushOverlayDetail('lodging41',function(show){
      if(!show){
        view.detail?.release();view.detail?.slot.remove();view.detail=null;
        view.page.hidden=false;view.page.inert=false;
        if(current()){
          var control=[...view.page.querySelectorAll('[data-screen41-document]')].find(n=>
            n.dataset.screen41Document===source.id && n.dataset.screen41SourceKind===source.kind);
          control?.focus({preventScroll:true});
        }
        return true;
      }
      if(!current())return false;
      var slot=node('section','s41-page');view.root.append(slot);
      view.page.hidden=true;view.page.inert=true;
      var release=window.TravelMateVault40?.mountRelatedDocument(slot,{
        ownerId:opened.ownerId,tripId:opened.tripId,kind:source.kind,itemId:source.id,current,back
      });
      if(!release){slot.remove();view.page.hidden=false;view.page.inert=false;return false;}
      view.detail={release,slot};
      return true;
    });
  }

  function handoff(view, source, rendered) {
    var data=sameLodging(view), navigation=window.TravelMateHistory;
    if (!data || active!==view || !navigation) return;
    if (savedDestination(data,source)?.signature!==rendered.signature) { refresh(); return; }
    var placeId=rendered.id;
    close(false,true);
    navigation.retireOverlay('lodging41');
    var route='places';
    var lifetime=new AbortController(), timer, entered=false;
    function stop() { clearTimeout(timer); lifetime.abort(); }
    function tryOpen() {
      if (lifetime.signal.aborted) return;
      var current=sameLodging(view);
      if (!current) { stop(); return; }
      if (document.body.dataset.tripView!==route) {
        if (entered) stop();
        return;
      }
      entered=true;
      if (document.body.dataset.places40==='active') {
        stop();
        if (savedDestination(current,source)?.signature===rendered.signature) window.TravelMatePlaces40.open('53',null,placeId);
      }
    }
    var options={signal:lifetime.signal};
    ['travelmate:feature-ready','travelmate:viewchange'].forEach(function (name) {
      window.addEventListener(name,function () { queueMicrotask(tryOpen); },options);
    });
    document.addEventListener('travelmate:wave20-ready',tryOpen,options);
    window.addEventListener('travelmate:account-context-changed',stop,options);
    window.addEventListener('pagehide',stop,options);
    timer=setTimeout(stop,4000);
    navigation.navigate(route);
    tryOpen();
  }
  window.TravelMateScreen41 = Object.freeze({ invalidate: function () { close(false); } });
  var rowActions=new WeakMap();
  function refresh() {
    if (!active || active.closing) return;
    var data = snapshot();
    if (!data || data.ownerId !== active.identity.ownerId || data.tripId !== active.identity.tripId || data.epoch !== active.identity.epoch) { close(false); return; }
    var list = active.root.querySelector('[data-screen41-list]');
    var focused=rowActions.get(document.activeElement), restore=null;
    var source=active.expenseSource;
    if (source) {
      var notice=active.expenseNotice, key=JSON.stringify([source.kind,source.id,'expense']);
      var rows=data.places.filter(place=>place.kind===source.kind && place.id===source.id);
      var status=active.expenseResult();
      if (status==='verifying' && data.pending) {
        notice.textContent='ממתינים לאימות התקציב.';
        if (focused===key) {
          notice.tabIndex=-1;
          notice.focus({preventScroll:true});
          focused=null;
        }
      } else if (status==='available' && rows.length===1 && JSON.stringify(rows[0])===JSON.stringify(source)) {
        if (document.activeElement===notice) focused=key;
        var message=expenseMessage(source,data.places);
        if (notice.textContent!==message) notice.textContent=message;
      } else {
        if (document.activeElement===notice) active.page.querySelector('.s41-back')?.focus({preventScroll:true});
        notice.textContent='';
        notice.hidden=true;
        active.expenseSource=null;active.expenseResult=null;
      }
    }
    function remember(control, place, action) {
      var key=JSON.stringify([place.kind,place.id,action]);
      rowActions.set(control,key);
      if (key===focused) restore=control;
    }
    list.replaceChildren();
    data.places.forEach(function (place) {
      var actionLabel=lodgingLabel(place,data.places);
      var row = node('article', 's41-row'), symbol = node('span', 's41-symbol'), copy = node('div', 's41-row-copy');
      symbol.append(icon('fa-bed'));
      copy.append(node('strong', '', place.name));
      copy.append(node('small', '', place.address || 'אין כתובת שמורה'));
      if (place.date) copy.append(node('small', 's41-date', 'תאריך בתוכנית: ' + place.date));
      var detail = button('s41-row-detail', 'פרטי הזמנה אינם זמינים', true);
      detail.append(icon('fa-chevron-left'));
      row.append(symbol, copy, detail);
      var destination=savedDestination(data,place);
      if (destination) {
        var view=active, direction=button('s41-row-detail','דרכי הגעה אל '+actionLabel);
        direction.dataset.screen41Directions=destination.id;
        remember(direction,place,'directions');
        direction.append(icon('fa-route'));
        direction.addEventListener('click',function () { if(direction.isConnected)handoff(view,place,destination); });
        row.append(direction);
      }
      if (place.id && ['activity','savedPlace'].includes(place.kind)) {
        var expense=button('s41-row-detail','הוצאה עבור '+actionLabel);
        expense.dataset.screen41Expense=place.id;
        expense.dataset.screen41SourceKind=place.kind;
        expense.append(icon('fa-receipt'));
        expense.addEventListener('click',function(){if(active)openExpense(active,place);});
        var related=button('s41-row-detail','מסמכי ההזמנה עבור '+actionLabel);
        related.dataset.screen41Document=place.id;related.dataset.screen41SourceKind=place.kind;
        related.append(icon('fa-folder-open'));
        related.addEventListener('click',function(){if(active)openDocuments(active,place);});
        remember(expense,place,'expense');
        remember(related,place,'document');
        row.append(expense,related);
      }
      list.append(row);
    });
    if (data.pending) {
      var waiting = node('p', 's41-empty', 'מקומות הלינה ממתינים לאימות. נדרש חיבור לסנכרון הטיול.');
      waiting.setAttribute('role','status');
      list.append(waiting);
    } else if (!data.places.length) list.append(node('p', 's41-empty', 'עדיין לא נשמר מקום לינה לטיול הזה.'));
    active.root.querySelector('[data-screen41-trip]').textContent = data.title;
    if (focused && !active.detail && !active.root.inert) (restore || active.page.querySelector('.s41-back'))?.focus({preventScroll:true});
  }
  function mountHeader(view, slot) {
    var mount = window.TravelMateAppShell?.mountTripHeader;
    if (!mount || headerRetired) return;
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
    var root = node('section', 'v121-screen41'); root.dataset.screenId = '41'; root.dir = 'rtl';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 's41-title');
    var page = node('div', 's41-page'), hero = node('header', 's41-hero'), tools = node('div', 's41-tools');
    var back = button('s41-back', 'חזרה לסקירה'); back.append(icon('fa-chevron-right'));
    var bell = button('s41-bell', 'התראות לינה אינן זמינות', true); bell.append(icon('fa-bell'));
    var headerSlot = node('div', 's41-trip-controls');
    headerSlot.append(bell);tools.append(headerSlot, back);
    var subtitle = node('small', 's41-trip'); subtitle.dataset.screen41Trip = '';
    var heading = node('h1', '', 'לינה ופרטי הזמנה'); heading.id = 's41-title';
    hero.append(tools, subtitle, heading, node('p', '', 'מקומות הלינה שנשמרו בטיול'));
    var main = node('main', 's41-main'), card = node('section', 's41-card');
    card.append(node('h2', '', 'מקומות לינה'));
    var notice=node('p','s41-note');notice.setAttribute('role','status');notice.hidden=true;
    var list = node('div', 's41-list'); list.dataset.screen41List = ''; card.append(notice,list);
    var optionsPanel = node('div', 's41-options');
    [['checkin','צ׳ק־אין / צ׳ק־אאוט','פרטי הזמנה אינם שמורים כאן','fa-calendar-days'],
      ['photo','הוסף תמונה','הוספת תמונה ללינה אינה זמינה','fa-camera']].forEach(function (entry) {
      var option = button('s41-option', entry[1]+' — '+entry[2], true);
      option.dataset.screen41Unavailable = entry[0];
      var symbol = node('span','s41-symbol'), copy = node('span','s41-row-copy');
      symbol.append(icon(entry[3]));copy.append(node('strong','',entry[1]),node('small','',entry[2]));
      option.append(symbol,copy,icon('fa-chevron-left'));optionsPanel.append(option);
    });
    card.append(optionsPanel);
    var add = button('s41-add', 'הוספת מקום לינה אינה זמינה במסך הזה', true);
    add.append(icon('fa-plus'), node('span', '', 'הוסף מקום לינה'));
    var note = node('p', 's41-note', 'דרכי הגעה זמינות לצד יעד שמור. פרטי הזמנה, צ׳ק־אין ומחירים אינם שמורים כאן.');
    main.append(card, add, note); page.append(hero, main); root.append(page);
    var dock = document.querySelector('[data-v121-dock]');
    active = {root:root, page:page, expenseNotice:notice, trigger:trigger, controller:new AbortController(), identity:{ownerId:data.ownerId,tripId:data.tripId,epoch:data.epoch}, dock:dock, parent:dock && dock.parentNode, next:dock && dock.nextSibling};
    if (dock) page.append(dock);
    var overview = document.querySelector('#overview');
    if (overview) root.style.setProperty('--s41-hero', getComputedStyle(overview).getPropertyValue('--tm-destination-image') || 'none');
    document.body.append(root);
    active.background = isolateBackground(root);
    mountHeader(active, headerSlot);
    var options = {signal:active.controller.signal};
    back.addEventListener('click', function () { close(); }, options);
    root.addEventListener('click', function (event) {
      if (event.target.closest('[data-v121-view="overview"]')) close();
      else if (event.target.closest('.ai-orb,[data-mobile-menu]')) close(false);
    }, options);
    document.addEventListener('keydown', function (event) {
      if (!active || active.closing || event.defaultPrevented || root.inert || (active.releaseHeader && !root.contains(event.target)) || document.querySelector('.modal-backdrop.open,#travelmate-ai-panel.open')) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      var targets = [].slice.call(root.querySelectorAll('button:not([disabled]),a[href],[tabindex="0"]')).filter(function (item) { return item.getClientRects().length; });
      var first = targets[0], last = targets[targets.length - 1];
      if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    }, options);
    ['travelmate:planner-rendered','travelmate:places-updated','travelmate:activities-updated'].forEach(function (name) { document.addEventListener(name, refresh, options); });
    window.addEventListener('travelmate:local-trips-updated', refresh, options);
    window.addEventListener('travelmate:trip-synced', refresh, options);
    window.addEventListener('travelmate:trip-finance-authority-changed', refresh, options);
    window.addEventListener('travelmate:trip-cloud-refreshed', function () { if (active?.expenseSource) refresh(); }, options);
    window.addEventListener('storage', function (event) {
      if (active?.expenseSource && (!event.key || event.key==='travelmate-trips' || event.key==='travelmate-trips-user:'+active.identity.ownerId)) refresh();
    }, options);
    window.addEventListener('travelmate:account-context-changed', function () { close(false); }, options);
    window.addEventListener('pagehide', function () { close(false); }, options);
    window.TravelMateHistory.pushOverlay('lodging41', close);
    refresh(); back.focus();
  }
  document.addEventListener('click', function (event) {
    var trigger = event.target.closest('[data-screen41-open]');
    if (trigger && !trigger.disabled) open(trigger);
  });
})();
