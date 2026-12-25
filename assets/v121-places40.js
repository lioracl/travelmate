(function () {
  'use strict';
  if (!document.body || document.body.dataset.screenId !== '06' || window.TravelMatePlaces40) return;
  // Presentation only. History owns routing; Next25Source owns admission and the
  // TripStore owns savedPlaces. Only explicit placement delegates a write to Plan.
  var root = null, identity = null, screen = '08', selectedId = null, invoker = null, hubScrollTop = 0;
  var disposed = false, accountRetired = false, renderVersion = 0, overlay = false, lastEntry = null, query = '', category = 'all', savedMode = 'all', sortOrder = 'original', radius = 250;
  var mapZoom = 1, mapLabels = true, mapSelection = null, mapCategories = new Set(), mapResults = false, mapFilterOrigin = false;
  var placementOrigin = '11', placementOpenerKey = null, placementAdmission = null, savedDetailOpener = null, providerDetail = null, releaseHeader = null;
  var calendarView=null, calendarRows=null;
  var draftPicker = null, placeViewVersion=0, planFreeTime=null, cancelProviderSearch=null, homeNearby=null, homeNearbyChecking=false;
  function matchesHomeNearbyOrigin(previous, hint) {
    if (!previous || !hint || previous.key !== hint.source) return false;
    if (previous.url !== null) return previous.url === hint.route;
    try {
      // The browser can withhold a prior document's URL while retaining its entry key.
      // The stored route must still point to this application's Home document.
      var route = new URL(hint.route), home = new URL('../../index.html', location.href);
      return route.origin === home.origin &&
        (route.pathname === home.pathname || route.pathname === new URL('.', home).pathname);
    } catch (_) { return false; }
  }
  function primeHomeNearby(){
    var params=new URLSearchParams(location.search), nonce=params.get('homeNearby'), entry=window.navigation?.currentEntry;
    if (!nonce || !/^[0-9a-f-]{36}$/.test(nonce) || !entry || params.get('view')!=='places')return;
    try{
      var hint=JSON.parse(sessionStorage.getItem('travelmate:home-nearby:'+nonce));
      var previous=window.navigation.entries().find(item=>item.index===entry.index-1);
      if(!hint || hint.nonce!==nonce || !Number.isFinite(hint.expires) || hint.expires<Date.now() || !matchesHomeNearbyOrigin(previous, hint) ||
        hint.owner!==params.get('owner') || hint.trip!==params.get('id'))return;
      // Use the canonical section history shape so this cross-document arrival keeps one entry.
      history.replaceState(Object.assign({},history.state,{travelMateTrip:true,travelMateHistory:location.pathname+'?id='+hint.trip,
        travelMateRoot:false,travelMateGuard:false,travelMateView:'places'}),'',location.href);
    } catch(_) {}
  }
  primeHomeNearby();
  async function consumeHomeNearby(){
    if(!root || !identity || screen!=='08' || disposed || homeNearbyChecking || homeNearby || !window.TravelMateHistory)return;
    var url=new URL(location.href), nonce=url.searchParams.get('homeNearby'), entry=window.navigation?.currentEntry;
    var entryIndex=entry?.index, entryKey=entry?.key;
    var hint, stored=history.state?.travelMateHomeNearby;
    if(!nonce && !stored)return;
    try{
      if(nonce && /^[0-9a-f-]{36}$/.test(nonce)){
        var key='travelmate:home-nearby:'+nonce;
        var raw=sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        if(raw)hint=JSON.parse(raw);
      }else if(!nonce && stored?.destination===entryKey)hint=stored;
      if(nonce){
        url.searchParams.delete('homeNearby');
        history.replaceState(history.state,'',url.href);
      }
    }catch(_){return;}
    var c=identity, route=location.href, mounted=root, cloud=window.TravelMateCloud;
    var previous=entryKey && window.navigation.entries().find(item=>item.index===entryIndex-1);
    if(!matchesHomeNearbyOrigin(previous, hint) ||
       (nonce && hint.nonce!==nonce) || !Number.isFinite(hint.expires) || hint.expires<Date.now() || !hint.lineage || c.trip.v121Active===false ||
       c.trip.deleted_at || c.trip.deletedAt || hint.owner!==c.ownerId || hint.trip!==c.tripId)return;
    homeNearbyChecking=true;
    try{
      var session=await cloud?.getSession?.(), part=session?.access_token?.split('.')[1];
      var claims=part && JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')));
      if(root!==mounted || disposed || screen!=='08' || !same(c,context()) || location.href!==route ||
        window.navigation.currentEntry?.key!==entryKey || cloud!==window.TravelMateCloud ||
        session?.user?.id!==c.ownerId || claims?.sub!==c.ownerId || claims?.session_id!==hint.lineage ||
        !(Math.min(Number(claims.exp),Number(session.expires_at || claims.exp))*1000>Date.now()) || hint.expires<Date.now())return;
      homeNearby=Object.assign({},hint,{destination:entryKey});
      history.replaceState(Object.assign({},history.state,{travelMateHomeNearby:homeNearby}),'',location.href);
      screen='56';placeViewVersion++;render();root.querySelector('h1')?.focus({preventScroll:true});
    }catch(_){}finally{homeNearbyChecking=false;}
  }
  // Normalized illustration positions, NOT latitude/longitude. These fixtures
  // never enter TripStore, saved-place details, routing or provider requests.
  var demoPlaces = Object.freeze([
    Object.freeze({id:'demo-park',name:'פארק לדוגמה',category:'parks',glyph:'tree',x:72,y:68}),
    Object.freeze({id:'demo-food',name:'מסעדה לדוגמה',category:'restaurants',glyph:'utensils',x:29,y:54}),
    Object.freeze({id:'demo-camera',name:'אתר תרבות לדוגמה',category:'attractions',glyph:'camera',x:54,y:33}),
    Object.freeze({id:'demo-shop',name:'חנות לדוגמה',category:'shopping',glyph:'bag-shopping',x:23,y:29}),
    Object.freeze({id:'demo-cafe',name:'בית קפה לדוגמה',category:'cafes',glyph:'mug-saucer',x:43,y:76})
  ]);
  var titles = {'08':'מקומות','09':'מקומות','10':'מפת מקומות','11':'פרטי המקום','12':'מקומות שמורים','13':'מקומות בסביבה','64':'סינון מקומות','65':'הוספה לתוכנית','52':'מידע יעד וסקירת העיר','53':'מסלול והגעה למקום','54':'טיולי יום ואטרקציות','55':'זמן פנוי','56':'מקומות בסביבה','60':'המלצות והעדפות רגעיות'};
  var categories = [['all','הכול','border-all'],['restaurants','מסעדות','utensils'],['attractions','אטרקציות','camera'],['shopping','קניות','bag-shopping'],['cafes','בתי קפה','mug-saucer'],['parks','פארקים','tree']];
  var script = document.currentScript;
  var assetBase = script && script.src ? new URL('.', script.src).href : new URL('../../assets/', location.href).href;
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function icon(name) { var n = el('i','fa-solid fa-'+name); n.setAttribute('aria-hidden','true'); return n; }
  function button(text, action, cls, glyph) {
    var n = el('button', cls || 'p40-button', text); n.type = 'button';
    if (glyph) n.prepend(icon(glyph));
    var version = renderVersion;
    n.addEventListener('click', function (event) {
      if (disposed || !root || version !== renderVersion || !n.isConnected) return;
      if (identity && !same(identity,context())) { dispose(); return; }
      action(n,event);
    }); return n;
  }
  function context() {
    try {
      var source = window.TravelMateNext25Source, store = window.TravelMateTripStore;
      var admitted = source && source.snapshot(), route = new URLSearchParams(location.search);
      if (!admitted || !store || !admitted.userId || admitted.epoch == null || String(admitted.ownerId) !== String(admitted.userId) ||
          !route.get('id') || route.getAll('id').length !== 1 || route.getAll('owner').length > 1 || route.has('invite') ||
          (route.has('owner') && route.get('owner') !== String(admitted.ownerId)) || String(admitted.tripId) !== route.get('id')) return null;
      var cloud = window.TravelMateCloud;
      if (cloud?.currentUserId && cloud.currentUserId() !== admitted.userId) return null;
      // Selection and export must stay pinned even if the store later mutates a returned row in place.
      var trip = store.getRouteTrip ? store.getRouteTrip(admitted.tripId, admitted.ownerId) :
        JSON.parse(JSON.stringify(store.getTrip(admitted.tripId, admitted.ownerId)));
      if (!trip || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
          String(trip.id) !== String(admitted.tripId) || String(trip.ownerId) !== String(admitted.ownerId)) return null;
      return {trip:trip, tripId:String(admitted.tripId), userId:String(admitted.userId), ownerId:String(admitted.ownerId), epoch:admitted.epoch, generation:window.TravelMateCloud?.currentIdentityGeneration?.()};
    } catch (error) { return null; }
  }
  function same(a,b) { return !!a && !!b && a.tripId === b.tripId && a.userId === b.userId && a.ownerId === b.ownerId && a.epoch === b.epoch && a.generation===b.generation; }
  function savedRows(c) { return c && Array.isArray(c.trip.savedPlaces) ? c.trip.savedPlaces : []; }
  function recordId(value) {
    return typeof value === 'string' ? value.trim() !== '' : Number.isSafeInteger(value);
  }
  // Older saved rows inherit the enclosing trip. An explicit conflicting owner or trip never does.
  function inTrip(trip, row) {
    return row && recordId(row.id) && !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending &&
      (row.ownerId == null || (recordId(row.ownerId) && String(row.ownerId) === String(trip.ownerId))) &&
      (row.tripId == null || (recordId(row.tripId) && String(row.tripId) === String(trip.id)));
  }
  function displayable(trip,p) { return inTrip(trip,p) && typeof p.name === 'string' && p.name.trim(); }
  function places(c) { return savedRows(c).filter(p=>displayable(c.trip,p)); }
  function uniquePlace(c,id) {
    if (!recordId(id)) return null;
    // Count all collisions, even with an invalid, retired or foreign row.
    var rows=savedRows(c).filter(item=>item && item.id != null && String(item.id)===String(id));
    return rows.length===1 && displayable(c.trip,rows[0]) ? rows[0] : null;
  }
  function label(p) { return window.TravelMatePlaceLabels ? window.TravelMatePlaceLabels.category(p.category,'מקום') : String(p.category || 'מקום'); }
  function localPhoto(value) {
    if (!value || typeof value !== 'string') return '';
    try { var u = new URL(value,location.href), base = new URL(assetBase); return u.origin === base.origin && u.pathname.startsWith(base.pathname) && /\.(?:webp|png|jpe?g|avif)$/i.test(u.pathname) && !u.search && !u.hash ? u.href : ''; }
    catch (error) { return ''; }
  }
  function media(p) {
    var box = el('span','p40-photo'), photo = localPhoto(p && p.image);
    if (photo) { var img = el('img'); img.alt = 'תמונה שמורה של '+p.name; img.src = photo; img.loading = 'lazy'; img.addEventListener('error',function(){img.remove();box.append(icon('image'),el('small','','התמונה אינה זמינה'));},{once:true}); box.append(img); }
    else box.append(icon('location-dot'),el('small','','אין תמונה מקומית זמינה'));
    return box;
  }
  function announce(text) { var status = root && root.querySelector('[data-p40-status]'); if (status) { status.textContent = ''; status.textContent = text; } }
  function unavailable(id, text) { announce(text || 'מסך '+id+' עדיין אינו זמין בגרסה זו.'); }
  function gap(text,id,glyph) { var b = button(text,function(){unavailable(id,'הפעולה „'+text+'” עדיין אינה זמינה בגרסה זו.');},'p40-button',glyph); b.dataset.p40Unavailable = id; b.setAttribute('aria-describedby','p40-status'); return b; }
  function back() {
    if (draftPicker) history.back();
    else if (providerDetail) history.back();
    else if (screen==='64' && mapFilterOrigin) {
      open('10');
      root?.querySelector('[data-p40-key="screen-64"]')?.focus();
    }
    else if (screen === '65') returnFromPlacement();
    else if (screen === '53') { open('11',null,selectedId);root?.querySelector('[data-p40-directions]')?.focus(); }
    else if (planFreeTime && ['11','60'].includes(screen)) open('55');
    else if (screen === '54') { open('52'); root?.querySelector('[data-p40-key="screen-54"]')?.focus(); }
    else if (screen === '11' && savedDetailOpener) {
      var entry = savedDetailOpener;
      open(entry.screen);
      Array.from(root?.querySelectorAll('[data-p40-key]') || [])
        .find(function(node){return node.dataset.p40Key === entry.key;})?.focus();
    }
    else if (screen==='56' && homeNearby?.destination===window.navigation?.currentEntry?.key) history.back();
    else if (screen !== '08') closeSub(true);
    else if (window.TravelMateHistory) { window.TravelMateHistory.returnToOverview(); if (lastEntry && lastEntry.isConnected) lastEntry.focus(); }
    else announce('הניווט עדיין אינו זמין.');
  }
  function closeSub(restore, fromHistory, windowSelection) {
    var target = invoker, scrollTop = hubScrollTop, tripVisit=planFreeTime;
    planFreeTime=null;
    placeViewVersion++;
    invoker = null; hubScrollTop = 0; savedDetailOpener = null; providerDetail = null; mapResults = false; screen = '08'; selectedId = null;
    if (overlay) { overlay = false; if (!fromHistory && window.TravelMateHistory) window.TravelMateHistory.closeOverlay('places40'); }
    if (root) render();
    // A real Back has already removed the overlay entry. Other section changes keep that entry while dismissing it.
    if(tripVisit && restore && (!fromHistory || !history.state?.travelMateOverlay)){
      queueMicrotask(()=>{if(same(tripVisit.scope,context()))tripVisit.returnToPlan(windowSelection);});
      return;
    }
    if (restore && root) {
      var key = target && target.dataset.p40Key;
      var replacement = key && Array.from(root.querySelectorAll('[data-p40-key]')).find(function(n){return n.dataset.p40Key === key;});
      var opener = target && root.contains(target) ? target : replacement || root.querySelector('h1');
      revealCategory();
      var scroller = document.scrollingElement;
      if (scroller && opener) {
        scroller.scrollTo({top:scrollTop,behavior:'instant'});
        var box = opener.getBoundingClientRect();
        var dock = document.querySelector('[data-v121-dock]')?.getBoundingClientRect();
        var bottom = Math.min(window.innerHeight,dock && dock.height ? dock.top : window.innerHeight);
        // Keep the saved position whenever the restored control clears the dock.
        var delta = box.top < 0 ? Math.floor(box.top) : Math.max(0,Math.ceil(box.bottom + 6 - bottom));
        if (delta) scroller.scrollTo({top:scroller.scrollTop + delta,behavior:'instant'});
      }
      opener?.focus({preventScroll:true});
    }
  }
  function placementControl(key) {
    if (!root || !key) return null;
    const candidates=Array.from(root.querySelectorAll('[data-p40-key]')).filter(node=>
      node.dataset.p40Key===key && !node.disabled && node.getClientRects().length &&
      !node.closest('[hidden],[inert],[aria-hidden="true"]'));
    return candidates.length===1 ? candidates[0] : null;
  }
  function matchingPlacementAck(scope,pending,trip,place,activity) {
    const ack=trip?.syncSaveAck;
    if (!pending.syncMutationId || pending.syncStatus!=='pending' || trip?.syncStatus!=='synced' ||
        trip.syncMutationId || trip.updatedAt!==pending.updatedAt || !activity ||
        ack?.mutationId!==pending.syncMutationId || ack.actorId!==scope.userId ||
        ack.ownerId!==scope.ownerId || ack.tripId!==scope.tripId ||
        ack.baseRevision!==(pending.cloudRevision||0) || ack.baseUpdatedAt!==(pending.cloudUpdatedAt||null) ||
        ack.revision!==trip.cloudRevision || ack.revision!==ack.baseRevision+1 ||
        !ack.timestamp || ack.timestamp!==trip.cloudUpdatedAt) return false;
    return [pending,trip].every(row=>{
      const linked=oneRecord(row,'savedPlaces',place.id);
      return sameRecord(linked,place) && sameRecord(relationship(row,linked).activity,activity) &&
        row.savedPlaces.filter(p=>p && p.linkedActivityId!=null && String(p.linkedActivityId)===String(activity.id)).length===1;
    });
  }
  async function openPlacement(scope, placeId, trigger, from) {
    const cloud=window.TravelMateCloud, route=location.href, lease=cloud?.currentSessionLease?.();
    const currentView=itemGuard(scope), key=trigger?.dataset.p40Key;
    const place=uniquePlace(scope,placeId), listState=JSON.stringify([query,category,savedMode,sortOrder]);
    const intent={version:placeViewVersion};
    const current=()=>placementAdmission===intent && currentView() &&
      listState===JSON.stringify([query,category,savedMode,sortOrder]) && !!placementControl(key) &&
      location.href===route && cloud===window.TravelMateCloud && cloud?.currentSessionLease?.()?.lineage===lease?.lineage;
    if(!place || !key || placementAdmission?.version===intent.version || placementControl(key)!==trigger)return;
    placementAdmission=intent;
    trigger.setAttribute('aria-busy','true');
    try {
      if(!current())return;
      // A visible row can still describe the pending edit after its ACK.
      const pending=scope.trip, live=context()?.trip;
      const recheck=from==='12' && pending.syncStatus==='pending' && pending.syncMutationId &&
        live?.syncStatus==='synced' && live.updatedAt===pending.updatedAt &&
        live.cloudRevision===(pending.cloudRevision||0)+1;
      const baseline=recheck?live:pending;
      if ((recheck || (baseline.cloudRevision!=null && cloud?.refreshOwnedItineraryProjection)) &&
          (!lease?.lineage || !await cloud?.refreshOwnedItineraryProjection?.(baseline,current,true))){
        if(current())announce('לא ניתן לאמת את השיבוץ. בדקו שהטיול זמין ונסו שוב.');
        return;
      }
      if(!current())return;
      const latest=context();
      const refreshed=uniquePlace(latest,placeId);
      if(recheck && !matchingPlacementAck(scope,pending,latest?.trip,place,relationship(pending,place).activity))
        throw Error('PLACE_CHANGED');
      if(!refreshed || latest.trip.cloudRevision!==baseline.cloudRevision ||
          latest.trip.cloudUpdatedAt!==baseline.cloudUpdatedAt ||
          !Object.keys(place).every(field=>sameRecord(place[field],refreshed[field])))return;
      placementOrigin=from;
      placementOpenerKey=key;
      open('65',placementControl(key),placeId);
    }catch(error){if(current())announce('לא ניתן לאמת את השיבוץ. בדקו שהטיול זמין ונסו שוב.');}
    finally{
      if(placementAdmission===intent)placementAdmission=null;
      trigger.removeAttribute('aria-busy');
    }
  }
  // A projected itinerary omits both link IDs. Do not interpret it as an unplaced visit.
  var savedRead=null;
  async function openWithLinks(scope,id,trigger,placeId,cloud) {
    if(savedRead?.trigger===trigger && savedRead.current())return;
    const original=id==='11' ? uniquePlace(scope,placeId) : null;
    const guard=itemGuard(scope), route=location.href, lineage=cloud.currentSessionLease?.()?.lineage;
    const request={trigger,current:()=>savedRead===request && guard() && location.href===route &&
      trigger.isConnected && window.TravelMateCloud===cloud && cloud.currentSessionLease?.()?.lineage===lineage};
    savedRead=request;
    trigger.setAttribute('aria-busy','true');
    try {
      let confirmed=false;
      try {
        confirmed=!!lineage && request.current() &&
          await cloud.refreshOwnedItineraryProjection(scope.trip,request.current,true);
      } catch (_) { /* Keep only the existing restricted read view on unavailability. */ }
      if(!request.current())return;
      const latest=context();
      if(!same(scope,latest) || latest.trip.cloudRevision!==scope.trip.cloudRevision ||
          latest.trip.cloudUpdatedAt!==scope.trip.cloudUpdatedAt || latest.trip.updatedAt!==scope.trip.updatedAt ||
          latest.trip.syncMutationId!==scope.trip.syncMutationId) {
        announce('הטיול השתנה. פתחו שוב את המקומות.');return;
      }
      if (id==='11') {
        const refreshed=uniquePlace(latest,placeId);
        if (!original || !refreshed || !Object.keys(original).every(k=>sameRecord(original[k],refreshed[k]))) {
          announce('המקום השתנה. בחרו אותו שוב מהרשימה.');return;
        }
      }
      open(id,trigger,placeId,true);
      if(!confirmed && root && !disposed)announce('לא ניתן לאמת את השיבוצים כרגע. ייתכן שחלק מהמידע חסר.');
    }finally{
      if(savedRead===request)savedRead=null;
      trigger.removeAttribute('aria-busy');
    }
  }
  function open(id, trigger, placeId, linksChecked) {
    if (disposed || !root || !titles[id]) return;
    if (!window.TravelMateHistory) { announce('הניווט עדיין נטען. נסו שוב בעוד רגע.'); return; }
    var c = context();
    if (identity && !same(identity,c)) { dispose(); return; }
    if (id === '08') { closeSub(true); return; }
    var keepMapTarget=id==='10' && (screen==='11' || screen==='53' || (screen==='64' && mapFilterOrigin));
    mapFilterOrigin=id==='64' && screen==='10';
    if(id!=='10' && !mapFilterOrigin)mapResults=false;
    else if(id==='10' && !mapFiltersChosen && category!=='all')mapCategories.add(category);
    if (['11','53','65'].includes(id) && !uniquePlace(c,placeId)) { announce('המקום אינו זמין בהקשר הטיול הנוכחי.'); return; }
    const cloud=window.TravelMateCloud;
    if(!linksChecked && trigger?.isConnected && !draftPicker && (id==='11'||id==='12') &&
        c?.trip.cloudRevision!=null && cloud?.refreshOwnedItineraryProjection && cloud.budgetProjectionState &&
        cloud.budgetProjectionState(c.tripId,c.userId,c.trip.cloudRevision)!=='available') {
      void openWithLinks(c,id,trigger,placeId,cloud);return;
    }
    if (id === '11' && trigger) savedDetailOpener = ['12','52','54'].includes(screen) && trigger.dataset.p40Key
      ? {screen:screen,key:trigger.dataset.p40Key} : null;
    else if (!['11','53','65'].includes(id)) savedDetailOpener = null;
    if (!overlay) {
      invoker = trigger || document.activeElement;
      hubScrollTop = document.scrollingElement?.scrollTop || 0;
    }
    if(id!=='65'){placementOrigin='11';placementOpenerKey=null;}
    placeViewVersion++;
    screen = id;
    if (!keepMapTarget && !mapFilterOrigin) selectedId = ['11','53','65'].includes(id) ? String(placeId) : null;
    if (!overlay && window.TravelMateHistory) {
      overlay = true;
      window.TravelMateHistory.pushOverlay('places40',function(){closeSub(true,true);});
    }
    render();
    document.scrollingElement?.scrollTo({top:0,behavior:'instant'});
    root.querySelector('h1')?.focus({preventScroll:true});
  }
  function openProviderDetails(scope, place, results, trigger) {
    var navigator = window.TravelMateHistory, owner = root;
    var detail = {place:place,locationSearch:results.locationSearch===true}, opener = trigger, scrollTop;
    var term = query.trim().toLocaleLowerCase(), kind = category, distance = radius;
    function current() {
      return !disposed && root === owner && owner.isConnected && !owner.inert &&
        document.body.dataset.tripView === 'places' && same(scope,context()) &&
        window.TravelMateCloud?.currentUserId?.() === scope.userId;
    }
    function display(show) {
      if (!current()) return false;
      if (show) {
        if (screen !== '56' || query.trim().toLocaleLowerCase() !== term || category !== kind || radius !== distance ||
            !owner.contains(opener) || !opener.getClientRects().length) return false;
        scrollTop = document.scrollingElement?.scrollTop || 0;
        providerDetail = detail;
        screen = '11';
        placeViewVersion++;
        render();
        document.scrollingElement?.scrollTo({top:0,behavior:'instant'});
        root.querySelector('h1')?.focus({preventScroll:true});
      } else {
        if (providerDetail !== detail) return screen === '56';
        providerDetail = null;
        screen = '56';
        placeViewVersion++;
        render(detail.locationSearch && (detail.locationExpired || window.navigator?.onLine===false) ? null : results);
        var row = Array.from(root.querySelectorAll('[data-p40-provider-id]'))
          .find(node => node.dataset.p40ProviderId === place.sourceId);
        opener = row?.querySelector('[data-p40-provider-details]');
        document.scrollingElement?.scrollTo({top:scrollTop,behavior:'instant'});
        (opener || root.querySelector('h1'))?.focus();
      }
      return true;
    }
    if (!navigator || !current()) return;
    if (overlay) {
      navigator.pushOverlayDetail('places40',display);
    } else if (display(true)) {
      overlay = true;
      navigator.pushOverlay('places40',function(){
        overlay = false;
        display(false);
      });
    }
  }
  function routeButton(text,id,glyph,cls) { var b = button(text,function(n){open(id,n);},cls,glyph); b.dataset.p40Key = 'screen-'+id; return b; }
  function header(title, subtitle, illustration) {
    var h = el('header','p40-header'+(illustration ? ' p40-illustrated' : ''));
    if (illustration) { var img = el('img','p40-illustration'); img.src = assetBase+'v121-media/'+illustration; img.alt = ''; h.append(img,el('small','p40-caption','איור להמחשה בלבד · אינו מיקום נוכחי')); }
    var bar = el('div','p40-header-bar'), actions = el('div','p40-header-actions');
    var saved = routeButton('שמורים','12','bookmark','p40-round p40-saved');
    saved.dataset.p40Key='header-screen-12';saved.setAttribute('aria-label','שמורים');saved.title='מקומות שמורים';saved.replaceChildren(icon('bookmark'));
    var backButton = button('',back,'p40-round p40-hero-back','chevron-right');
    var labels = {'08':'חזרה לסקירה','53':'חזרה לפרטי המקום','54':'חזרה למידע על היעד',
      '65':{'11':'חזרה לפרטי המקום','12':'חזרה למקומות השמורים','54':'חזרה לטיולי יום ואטרקציות'}[placementOrigin]};
    if(screen==='56' && homeNearby)labels['56']='חזרה לבית האישי';
    if (screen === '11' && providerDetail) labels['11'] = 'חזרה למקומות בסביבה';
    if (screen === '11' && savedDetailOpener) labels['11'] = {
      '12':'חזרה למקומות השמורים','52':'חזרה למידע על היעד','54':'חזרה לטיולי יום ואטרקציות'
    }[savedDetailOpener.screen];
    backButton.setAttribute('aria-label', labels[screen] || 'חזרה לרשימת המקומות');
    actions.append(backButton);
    if (['08','09','10','11'].includes(screen) && !providerDetail) actions.append(saved);
    var tools = el('div','p40-profile-tools');
    tools.dataset.v121ProfileTools = '';
    bar.append(actions,tools);
    if (screen === '13') h.prepend(bar); else h.append(bar);
    var titleNode = el('h1','',title); titleNode.tabIndex = -1; h.append(titleNode,el('p','',subtitle || '')); return h;
  }
  function search(placeholder) {
    var form = el('form','p40-search'), input = el('input'); input.type = 'search'; input.value = query; input.maxLength = 120; input.placeholder = placeholder; input.setAttribute('aria-label',placeholder); input.dataset.p40Search = '';
    var submit = el('button'); submit.type = 'submit'; submit.setAttribute('aria-label','חיפוש במקומות השמורים'); submit.append(icon('magnifying-glass'));
    var version=renderVersion;
    function currentSearch(){if(disposed || !root || version!==renderVersion || !input.isConnected)return false;if(identity && !same(identity,context())){dispose();return false;}return true;}
    form.append(input,submit); form.addEventListener('submit',function(e){e.preventDefault();if(!currentSearch())return;cancelProviderSearch?.();query = input.value.trim(); renderResults(); announce(screen==='10'&&reviewMap()?'בוצע חיפוש מקומי בדוגמה ובמקומות השמורים. לא בוצע חיפוש ברשת.':'מוצגים מקומות שמורים התואמים לחיפוש המקומי. לא בוצע חיפוש ברשת.');});
    input.addEventListener('input',function(){if(!currentSearch())return;cancelProviderSearch?.();query = input.value; renderResults();}); return form;
  }
  function categoryBar() {
    var nav = el('nav','p40-categories');
    nav.setAttribute('aria-label','קטגוריות מקומות');
    categories.forEach(function(pair){
      var chip = button(pair[1],function(){
        cancelProviderSearch?.();
        chooseLocalCategory(pair[0]);
        nav.querySelectorAll('[data-p40-category]').forEach(function(n){
          n.setAttribute('aria-pressed',String(n.dataset.p40Category === category));
        });
        revealCategory();
        renderResults();
      },'p40-chip',pair[2]);
      chip.dataset.p40Category = pair[0];
      chip.setAttribute('aria-pressed',String(category === pair[0]));
      nav.append(chip);
    });
    return nav;
  }
  var mapFiltersChosen=false;
  function chooseLocalCategory(key) {
    // A new explicit hub choice supersedes the map's previous multi-selection.
    category=key;
    mapFiltersChosen=false;
    mapCategories.clear();
    mapSelection=null;
  }
  function revealCategory() {
    var selected=root?.querySelector('[data-p40-category][aria-pressed="true"]');
    var strip=selected?.parentElement;
    if(!strip?.scrollBy || !selected.getBoundingClientRect || !strip.getBoundingClientRect)return;
    var chip=selected.getBoundingClientRect(), bounds=strip.getBoundingClientRect();
    var offset=Math.min(0,chip.left-bounds.left)+Math.max(0,chip.right-bounds.right);
    if(offset)strip.scrollBy({left:offset,behavior:'instant'});
  }

  function mapCategoryBar(){
    var nav=el('nav','p40-categories');nav.setAttribute('aria-label','קטגוריות פופולריות במפה');
    var extra=el('div','p40-map-category-options');extra.id='p40-map-category-options';extra.hidden=true;
    var caption=el('span');
    var more=button('',function(){
      extra.hidden=!extra.hidden;
      more.setAttribute('aria-expanded',String(!extra.hidden));
    },'p40-chip','ellipsis');
    more.setAttribute('aria-expanded','false');more.setAttribute('aria-controls',extra.id);
    extra.addEventListener('keydown',function(event){
      if(event.key==='Escape'){event.stopPropagation();extra.hidden=true;more.setAttribute('aria-expanded','false');more.focus();}
    });
    var popular=['restaurants','attractions','parks'];
    more.append(caption);
    function describeMore(){
      var names=categories.filter(([key])=>!popular.includes(key)&&mapCategories.has(key)).map(pair=>pair[1]);
      caption.textContent=names.length===1?names[0]:names.length?'עוד ('+names.length+')':'עוד קטגוריות';
      more.setAttribute('aria-label',names.length>1?caption.textContent+' · בחירה פעילה: '+names.join(', '):
        names.length?names[0]+' · קטגוריה פעילה, עוד קטגוריות':caption.textContent);
    }
    describeMore();
    categories.forEach(function(pair){
      var key=pair[0],control=button(pair[1],function(){
        mapFiltersChosen=true;
        if(key==='all')mapCategories.clear();
        else if(mapCategories.has(key))mapCategories.delete(key);
        else mapCategories.add(key);
        nav.querySelectorAll('[data-p40-category]').forEach(function(node){
          var categoryKey=node.dataset.p40Category;
          node.setAttribute('aria-pressed',String(categoryKey==='all'?!mapCategories.size:mapCategories.has(categoryKey)));
        });
        describeMore();
        renderResults();
      },'p40-chip',pair[2]);
      control.dataset.p40Category=key;
      control.setAttribute('aria-pressed',String(key==='all'?!mapCategories.size:mapCategories.has(key)));
      (popular.includes(key)?nav:extra).append(control);
    });
    nav.append(more,extra);return nav;
  }
  function reviewMap(){var f=window.TravelMateOwnerReview;return f&&f.synthetic===true&&f.isolated===true&&f.purpose==='WAVE40_OWNER_REVIEW';}
  function map(full) {
    if ((screen === '09' || screen === '10') && reviewMap()) return demoMap(full);
    var box = el('section','p40-map'+(full ? ' p40-map-full' : '')); box.setAttribute('aria-label','מפה אינה זמינה');
    var text = el('div','p40-map-message'); text.append(icon('map'),el('strong','','המפה אינה זמינה כעת'),el('small','','לא נטענה מפה חיה ולא התקבל מיקום GPS.')); box.append(text);
    if (!full) box.append(routeButton('הצג מפה מלאה','10','expand','p40-map-open'));
    else { var controls = el('div','p40-map-controls'); [['location-crosshairs','מרכוז לפי GPS'],['plus','הגדלת המפה'],['minus','הקטנת המפה'],['layer-group','שכבות המפה']].forEach(function(pair){var b = button('',function(){},'p40-round',pair[0]); b.disabled = true; b.setAttribute('aria-label',pair[1]+' אינה זמינה'); b.title = 'אין ספק מפה פעיל בתצוגה זו'; controls.append(b);}); box.append(controls); }
    return box;
  }
  function demoMap(full) {
    var box = el('section','p40-map p40-demo-map'+(full ? ' p40-map-full' : ''));
    box.dataset.p40DemoMap = ''; box.setAttribute('aria-label','מפה סינתטית — ללא מיקום אמיתי');
    var scene = el('div','p40-map-scene'); scene.dataset.p40MapScene = ''; scene.setAttribute('aria-hidden','true');
    scene.append(el('span','p40-map-river'),el('span','p40-map-park p40-map-park-a'),el('span','p40-map-park p40-map-park-b'));
    [22,48,78].forEach(function(pos){var road=el('span','p40-map-road');road.style.left=pos+'%';scene.append(road);});
    var pins = el('div','p40-map-pins'); pins.dataset.p40MapPins = '';
    var caption = el('small','p40-map-disclosure','מפה סינתטית · מקומות לדוגמה · ללא GPS');
    box.append(scene,pins,caption);
    if (!full) box.append(routeButton('הצג מפה מלאה','10','expand','p40-map-open'));
    else {
      var controls=el('div','p40-map-controls');
      [['locate','location-crosshairs','מיקום אינו זמין — אפשרויות הרשאה'],['zoom-in','plus','הגדלת מפת הדוגמה'],['zoom-out','minus','הקטנת מפת הדוגמה'],['layers','layer-group','תוויות במפת הדוגמה']].forEach(function(pair){
        var b=button('',function(n){
          if(pair[0]==='locate'){open('09',n);announce('המיקום אינו זמין. לא נשלחה בקשת הרשאה; אפשר לבחור אזור ידנית.');return;}
          if(pair[0]==='layers')mapLabels=!mapLabels;
          else mapZoom=Math.max(1,Math.min(1.6,Math.round((mapZoom+(pair[0]==='zoom-in'?.2:-.2))*10)/10));
          updateDemoMap(false);
          announce(pair[0]==='layers'?(mapLabels?'תוויות הדוגמה מוצגות':'תוויות הדוגמה הוסתרו'):'קנה מידה להמחשה '+Math.round(mapZoom*100)+'%');
        },'p40-round',pair[1]); b.dataset.p40MapControl=pair[0];b.setAttribute('aria-label',pair[2]);controls.append(b);
      });box.append(controls);
    }
    return box;
  }
  function updateDemoMap(rebuild) {
    var map = root && root.querySelector('[data-p40-demo-map]'); if (!map) return;
    var items=demoPlaces.filter(function(p){return (screen==='09' || matchesCategory(p)) && (screen==='09' || !query.trim() || p.name.includes(query.trim()));});
    if(!items.some(function(p){return p.id===mapSelection;}))mapSelection=null;
    var pins=map.querySelector('[data-p40-map-pins]');
    if(rebuild!==false){
      pins.replaceChildren();
      items.forEach(function(p){
        var b=button('',function(){mapSelection=p.id;updateDemoMap(false);announce(p.name+' — נתון סינתטי, ללא כתובת או מרחק אמיתיים.');},'p40-pin',p.glyph);
        b.dataset.p40DemoPin=p.id;b.dataset.category=p.category;b.setAttribute('aria-label',p.name+' — נתון סינתטי');
        var mini={shopping:[18,35],attractions:[50,35],parks:[82,35],restaurants:[30,70],cafes:[70,70]};
        var position=screen==='09'?mini[p.category]:null;
        b.style.left=(position?position[0]:p.x)+'%';b.style.top=(position?position[1]:p.y)+'%';b.append(el('span','p40-pin-label',p.name));pins.append(b);
      });
    }
    map.dataset.zoom=String(mapZoom);map.dataset.labels=String(mapLabels);
    map.querySelector('[data-p40-map-scene]').style.transform='scale('+mapZoom+')';
    pins.style.transform='scale('+mapZoom+')';
    pins.querySelectorAll('[data-p40-demo-pin]').forEach(function(n){n.setAttribute('aria-pressed',String(n.dataset.p40DemoPin===mapSelection));});
    var layers=map.querySelector('[data-p40-map-control="layers"]');if(layers)layers.setAttribute('aria-pressed',String(mapLabels));
    ['zoom-in','zoom-out'].forEach(function(key){var n=map.querySelector('[data-p40-map-control="'+key+'"]');if(n)n.disabled=key==='zoom-in'?mapZoom>=1.6:mapZoom<=1;});
    var selection=root.querySelector('[data-p40-map-selection]');
    if(selection){var p=items.find(function(item){return item.id===mapSelection;});selection.textContent=p?p.name+' · מיקום סינתטי בלבד':items.length?'בחרו סמן במפת הדוגמה · אין נתוני מיקום אמיתיים':'לא נמצאו מקומות לדוגמה התואמים לסינון';}
  }
  function matchesCategory(p) {
    var selected=screen==='10'?[...mapCategories]:category==='all'?[]:[category];
    if(!selected.length)return true;
    var raw = String(p.category || '').toLowerCase();
    var aliases = {restaurants:/restaurant|מסעד|food|אוכל/,attractions:/attraction|אטרק|museum|מוזיא|תרבות/,shopping:/shopping|קניות|שוק/,cafes:/cafe|קפה/,parks:/park|פארק|nature|טבע/};
    return selected.some(function(key){return aliases[key]?.test(raw);});
  }
  function relationship(trip, place) {
    var id=String(place.id), link=place.linkedActivityId;
    if (!inTrip(trip,place) || (trip.activities != null && !Array.isArray(trip.activities)))
      return {protected:true,scheduled:null};
    var activities=(trip.activities || []).filter(Boolean);
    var references=activities.filter(item=>item.savedPlaceId!=null && String(item.savedPlaceId)===id);
    var hasLink=link!=null && link!=='';
    var linked=hasLink ? activities.filter(item=>String(item.id)===String(link)) : [];
    var shared=hasLink && (trip.savedPlaces||[]).some(item=>item && String(item.id)!==id &&
      item.linkedActivityId!=null && String(item.linkedActivityId)===String(link));
    if (shared || (hasLink && (!recordId(link) || linked.length!==1 || !inTrip(trip,linked[0]) ||
        references.length!==1 || linked[0]!==references[0])) ||
        (references.length && !hasLink) || activities.some(item=>item.linkedHotelId!=null && String(item.linkedHotelId)===id)) {
      return {protected:true, scheduled:place.date?place:null};
    }
    return {activity:linked[0],scheduled:linked[0] || (place.date?place:null)};
  }
  function itemGuard(scope) {
    var owner=root, version=placeViewVersion;
    return function() {
      return !disposed && !draftPicker && root===owner && owner?.isConnected && !owner.inert &&
        version===placeViewVersion && document.body.dataset.tripView==='places' && same(scope,context()) &&
        window.TravelMateCloud?.currentUserId?.()===scope.userId;
    };
  }
  function oneRecord(trip, field, id) {
    var found=(trip[field]||[]).filter(item=>item && String(item.id)===String(id));
    if(!recordId(id) || found.length>1 || (found.length && !inTrip(trip,found[0])))throw Error('PLACE_CHANGED');
    return found[0] || null;
  }
  function sameRecord(a,b){return JSON.stringify(a)===JSON.stringify(b);}
  async function savePlaceChanges(scope, guard, build, placeLineage, verifyUndo) {
    var store=window.TravelMateTripStore, cloud=window.TravelMateCloud, changes, result, failure;
    if(!guard() || !store?.updateTrip)throw Error('PLACE_CONTEXT_CHANGED');
    function apply(draft,before) {
      if(!guard() || store!==window.TravelMateTripStore || String(before.id)!==scope.tripId || String(before.ownerId)!==scope.ownerId)
        throw Error('PLACE_CONTEXT_CHANGED');
      changes=build(before);
      if(!changes.length)return false;
      for(var change of changes){
        var rows=draft[change.field] || (draft[change.field]=[]);
        var index=rows.findIndex(item=>item && String(item.id)===String(change.id));
        if (change.after===null && index<0) throw Error('PLACE_CHANGED');
        if(change.index===undefined)change.index=index;
        if(change.after===null)rows.splice(index,1);
        else if(index<0)rows.splice(change.index<0?rows.length:change.index,0,change.after);
        else rows[index]=change.after;
      }
      return draft;
    }
    try {
      if (placeLineage !== undefined) {
        if (cloud?.currentSessionLease?.()?.lineage !== placeLineage || !cloud.editTripFields)
          throw Error('PLACE_RELATION_UNAVAILABLE');
        result=await cloud.editTripFields(scope.tripId,scope.ownerId,scope.userId,scope.generation,undefined,
          before=>apply(JSON.parse(JSON.stringify(before)),before),placeLineage);
      } else result=await store.updateTrip(scope.tripId,apply,{ownerId:scope.ownerId,userId:scope.userId,generation:scope.generation});
    } catch(error){failure=error;}
    if(!guard() || store!==window.TravelMateTripStore)throw Error('PLACE_CONTEXT_CHANGED');
    if(failure && (failure.localWriteOutcome==='NOT_WRITTEN' || !changes?.length))throw failure;
    var latest=context()?.trip;
    function matches(trip){
      return trip && String(trip.id)===scope.tripId && String(trip.ownerId)===scope.ownerId &&
        changes.every(change=>sameRecord(oneRecord(trip,change.field,change.id),change.after));
    }
    if(!changes || !matches(latest) || (!failure && (result?.saved===false || !matches(result))))
      throw Error('ACTIVITY_UNCONFIRMED');
    return {tripId:scope.tripId,recovered:Boolean(failure),undo:changes.length ? async function(stillCurrent) {
      var undoBaseline=context()?.trip;
      await savePlaceChanges(scope,stillCurrent,function(before){
        if(!matches(before))throw Error('PLACE_CHANGED');
        if(verifyUndo)verifyUndo(before,undoBaseline);
        return changes.map(change=>({...change,before:change.after,after:change.before}));
      },placeLineage);
      if(!stillCurrent() || store!==window.TravelMateTripStore || (placeLineage!==undefined &&
        (cloud!==window.TravelMateCloud || cloud.currentSessionLease?.()?.lineage!==placeLineage)))return;
      window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:scope.tripId,
        activityId:changes.find(change=>change.field==='activities')?.id,source:'places',action:'undo'});
    }:null};
  }
  function recordChange(field,before,after) { return {field,id:(before || after).id,before,after}; }
  function requirePlace(snapshot, id, expected) {
    var place=oneRecord(snapshot,'savedPlaces',id);
    if(!place || !sameRecord(place,expected))throw Error('PLACE_CHANGED');
    return place;
  }
  async function editPlaceTime(scope, place, activity, time, guard, lineage, fromSaved) {
    var cloud=window.TravelMateCloud;
    function binding(trip, target, newTime) {
      return Object.freeze({actor:scope.userId,owner:scope.ownerId,tripId:scope.tripId,generation:scope.generation,
        lineage,placeId:String(place.id),activityId:String(target.id),revision:trip.cloudRevision,updatedAt:trip.updatedAt,
        cloudUpdatedAt:trip.cloudUpdatedAt,mutationId:trip.syncMutationId,placeRecord:JSON.stringify(place),
        activityRecord:JSON.stringify(target),time:newTime});
    }
    function owns(check) { return check() && cloud===window.TravelMateCloud && cloud.currentSessionLease?.()?.lineage===lineage; }
    if (!lineage || !cloud?.editOwnedSavedPlaceTime || !owns(guard)) throw Error('PLACE_RELATION_UNAVAILABLE');
    var result=await cloud.editOwnedSavedPlaceTime(binding(scope.trip,activity,time),()=>owns(guard));
    if (!owns(guard)) throw Error('PLACE_CONTEXT_CHANGED');
    var updated=result && oneRecord(result,'activities',activity.id);
    if (!updated || !sameRecord(updated,{...activity,time}) || !sameRecord(oneRecord(result,'savedPlaces',place.id),place))
      throw Error('ACTIVITY_UNCONFIRMED');
    return {tripId:scope.tripId,activityId:updated.id,changed:activity.time!==time,undo:activity.time===time || !activity.time ? null : async function(check) {
      var current=context()?.trip;
      if (!owns(check) || !current) throw Error('PLACE_CONTEXT_CHANGED');
      var admitted=()=>owns(check);
      if (fromSaved && current.syncStatus==='synced' && result.syncMutationId) {
        // An ACK retires the old projection. Re-admit only the revision of this edit.
        const saved=current, route=location.href;
        const here=()=>route===location.href && owns(check);
        if (saved.updatedAt!==result.updatedAt || saved.cloudRevision!==(result.cloudRevision||0)+1 ||
            !await cloud.refreshOwnedItineraryProjection?.(saved,here,true) || !here())
          throw Error('PLACE_RELATION_UNAVAILABLE');
        const exact=trip=>trip?.cloudRevision===saved.cloudRevision && trip.cloudUpdatedAt===saved.cloudUpdatedAt &&
          matchingPlacementAck(scope,result,trip,place,updated);
        current=context()?.trip;
        if (!exact(current)) throw Error('PLACE_CHANGED');
        admitted=()=>here() && exact(context()?.trip);
      } else {
        var ack=current.syncSaveAck;
        if (ack?.mutationId!==result.syncMutationId || ack?.revision!==current.cloudRevision || !result.syncMutationId) current=result;
      }
      var restored=await cloud.editOwnedSavedPlaceTime(binding(current,updated,activity.time),admitted);
      if (!owns(check)) return;
      if (!restored || !sameRecord(oneRecord(restored,'activities',activity.id),activity)) throw Error('ACTIVITY_UNCONFIRMED');
      window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:scope.tripId,activityId:activity.id,source:'places',action:'undo'});
    }};
  }
  function createPlaceSchedule(scope, place, fields, guard, lineage) {
    if (!lineage) throw Error('PLACE_RELATION_UNAVAILABLE');
    var validDay=Date.parse(fields.date+'T00:00:00Z');
    if(!Number.isFinite(validDay) || new Date(validDay).toISOString().slice(0,10)!==fields.date ||
       !/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.time) ||
       !Number.isInteger(fields.duration) || fields.duration<1 || fields.duration>1440)
      throw Error('INVALID_ACTIVITY');
    var activityId='activity-place-'+crypto.randomUUID();
    return savePlaceChanges(scope,guard,function(before){
      var start=Date.parse(before.start+'T00:00:00Z'), days=Number(before.days);
      if(!Number.isFinite(start) || !Number.isSafeInteger(days) || days<1 || days>60 ||
         validDay<start || validDay>=start+days*86400000 || (before.end && fields.date>before.end))
        throw Error('INVALID_ACTIVITY');
      var currentPlace=oneRecord(before,'savedPlaces',place.id);
      if(!currentPlace)throw Error('PLACE_CHANGED');
      var link=relationship(before,currentPlace);
      if(link.protected || link.activity)throw Error('PLACE_CHANGED');
      requirePlace(before,place.id,place);
      var activity={id:activityId,category:place.category||'פעילות',scheduleMode:'fixed',done:false,savedPlaceId:place.id,...fields};
      var saved={...place,linkedActivityId:activityId};
      // Plan owns the timing of a linked activity. A second dated record would duplicate it in Today.
      delete saved.date;
      delete saved.time;
      return [recordChange('savedPlaces',place,saved),recordChange('activities',null,activity)];
    },lineage).then(receipt=>({...receipt,activityId:uniquePlace(context(),place.id)?.linkedActivityId}));
  }
  function changeSavedRow(scope, place, remove, control, onChange) {
    var guard=itemGuard(scope), link=relationship(scope.trip,place);
    var cloud=window.TravelMateCloud, lineage=cloud?.currentSessionLease?.()?.lineage;
    var intent=remove?'REMOVE_SAVED_PLACE':'UNSCHEDULE_EXISTING_ACTIVITY';
    var focusKey=control.dataset.p40Key || 'place-'+place.id;
    var question=remove ? 'להסיר את המקום מהשמורים? פעילות מקושרת תישאר בתוכנית.' : 'לבטל את שיבוץ המקום בתוכנית?';
    if(control.disabled || !guard() || !window.confirm(question))return;
    if(!lineage || cloud!==window.TravelMateCloud || cloud.currentSessionLease?.()?.lineage!==lineage) {
      announce('לא ניתן לאמת הרשאה לשינוי. לא נשמר שינוי.');
      return;
    }
    function verifyRevision(before, expected) {
      if(!expected || before.cloudRevision!==expected.cloudRevision || before.cloudUpdatedAt!==expected.cloudUpdatedAt)
        throw Error('REBASE_REQUIRED');
    }
    function verifySingleForwardLink(before) {
      var activityId=link.activity?.id;
      if(activityId!=null && (before.savedPlaces||[]).some(row=>row && String(row.id)!==String(place.id) &&
          String(row.linkedActivityId)===String(activityId)))throw Error('PLACE_CHANGED');
    }
    control.disabled=true;
    return savePlaceChanges(scope,guard,function(before){
      verifyRevision(before,scope.trip);
      var currentPlace=requirePlace(before,place.id,place);
      var live=relationship(before,currentPlace);
      if(live.protected || !sameRecord(live.activity,link.activity) ||
          (intent==='UNSCHEDULE_EXISTING_ACTIVITY' && !live.scheduled))throw Error('PLACE_CHANGED');
      verifySingleForwardLink(before);
      var next={...place};
      delete next.linkedActivityId;
      delete next.date;
      var changes=[recordChange('savedPlaces',place,remove?null:next)];
      if(live.activity) {
        if(!remove && (!String(live.activity.id).startsWith('activity-place-') || live.activity.done ||
           Object.keys(live.activity).some(key=>!['id','category','scheduleMode','done','savedPlaceId','title','date','time','duration','locationName'].includes(key))))
          throw Error('ACTIVITY_CHANGED');
        var activity={...live.activity};
        delete activity.savedPlaceId;
        changes.push(recordChange('activities',live.activity,remove?activity:null));
      }
      return changes;
    },lineage,function verifyUndo(before,baseline){
      verifyRevision(before,baseline);
      verifySingleForwardLink(before);
      var afterPlace=oneRecord(before,'savedPlaces',place.id) || {id:place.id};
      var currentLink=relationship(before,afterPlace);
      if(currentLink.activity || currentLink.protected)throw Error('PLACE_CHANGED');
    }).then(receipt=>{
      if(!guard())return;
      if(onChange)onChange();
      else if(remove && screen==='11')open('12'); else if(screen==='11')render(); else renderResults();
      window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:scope.tripId,activityId:link.activity?.id,
        source:'places',action:remove?'unlinked':'unscheduled'});
      announce(remove?'המקום הוסר מהמקומות השמורים.':'השיבוץ הוסר מהמקום השמור.');
      offerPlacementUndo(receipt,scope,remove?'ביטול הסרת המקום':'החזרת השיבוץ',focusKey)?.focus();
    }).catch(error=>{
      if(guard())announce(error.message==='ACTIVITY_CHANGED'?'הפעילות כוללת פרטים נוספים. ניתן לערוך אותה בתוכנית.':
        error.message==='PLACE_RELATION_UNAVAILABLE'?'לא ניתן לאמת את הנתונים המלאים של המקום. לא נשמר שינוי.':
        ['PLACE_CHANGED','REBASE_REQUIRED'].includes(error.message)?'השיבוץ או גרסת הטיול השתנו. לא נשמר שינוי.':
        'לא ניתן לאמת את השינוי. בדקו את המקום ונסו שוב.');
    }).finally(()=>{if(control.isConnected)control.disabled=false;});
  }
  // The saved-list row can outlive its pending write. After ACK a restricted
  // snapshot omits both link IDs. Re-admit only the same visit before loading Plan.
  async function admitVisit(scope,place,activity,trigger,cloud) {
    const guard=itemGuard(scope), route=location.href, key=trigger.dataset.p40Key;
    const lineage=cloud.currentSessionLease?.()?.lineage;
    const request={version:placeViewVersion}, state=JSON.stringify([query,category,savedMode,sortOrder]);
    const current=()=>placementAdmission===request && guard() && route===location.href &&
      state===JSON.stringify([query,category,savedMode,sortOrder]) && !!placementControl(key) &&
      cloud===window.TravelMateCloud && cloud.currentSessionLease?.()?.lineage===lineage;
    if(!lineage || placementControl(key)!==trigger || placementAdmission?.version===request.version)return null;
    // Plan loads lazily and can rebuild the list. Keep focus restoration to
    // the same logical button, but a move to another control supersedes us.
    function moved(e){
      if(placementAdmission===request && e.target!==placementControl(key))placementAdmission=null;
    }
    placementAdmission=request;
    document.addEventListener('focusin',moved,true);
    trigger.setAttribute('aria-busy','true');
    try {
      const original=scope.trip, live=context()?.trip;
      const ack=original.syncStatus==='pending' && original.syncMutationId && live?.syncStatus==='synced';
      const expected=ack?live:original;
      if(!current() || !await cloud.refreshOwnedItineraryProjection(expected,current,true) || !current())
        throw Error('PLACE_RELATION_UNAVAILABLE');
      const matches=()=>{
        if(!current())return false;
        const now=context(), item=uniquePlace(now,place.id), trip=now?.trip;
        return !!item && trip.cloudRevision===expected.cloudRevision && trip.cloudUpdatedAt===expected.cloudUpdatedAt &&
          trip.updatedAt===expected.updatedAt && trip.syncMutationId===expected.syncMutationId &&
          (ack ? matchingPlacementAck(scope,original,trip,place,activity) :
            sameRecord(item,place) && sameRecord(relationship(trip,item).activity,activity));
      };
      if(!matches())throw Error('PLACE_CHANGED');
      return await window.TravelMateFeatures?.load('plan')!==false && matches();
    }catch(_){if(current())announce('לא ניתן לאמת את השיבוץ. בדקו שהטיול זמין ונסו שוב.');return null;}
    finally{
      document.removeEventListener('focusin',moved,true);
      if(placementAdmission===request)placementAdmission=null;
      trigger.removeAttribute('aria-busy');
    }
  }
  function itemTools(container, c, p, signal) {
    if(!c || draftPicker || !uniquePlace(c,p.id))return;
    var state=relationship(c.trip,p), activityId=state.activity?.id;
    var getPlace=()=>{
      const latest=context();
      if(!same(c,latest))return null;
      const row=uniquePlace(latest,p.id);
      if(!row)return null;
      const current=relationship(latest.trip,row);
      if(current.protected || !current.scheduled)return null;
      const api=window.TravelMateActivityPresentation;
      return api?.calendarRecord(current.activity?'activity':'place',latest.trip.id,current.scheduled);
    };
    var api=window.TravelMateActivityPresentation;
    if(state.scheduled && !state.protected && api?.calendarRecord && api.singleCalendarControl){
      const displayed=api.calendarRecord(state.activity?'activity':'place',c.trip.id,state.scheduled);
      var exportControl=api.singleCalendarControl(container,getPlace,itemGuard(c),displayed,signal);
      if(exportControl)exportControl.dataset.p40Key='ics:'+p.id;
    }
    var isLegacy=Boolean(api?.legacyScheduledPlace?.(c.trip,p.id));
    if(activityId!=null || isLegacy) {
      var visit=button('פתיחה בתוכנית',async function(trigger){
        var guard=itemGuard(c), origin={screen,query,savedMode,sortOrder};
        const cloud=window.TravelMateCloud;
        if(!isLegacy && c.trip.cloudRevision!=null && cloud?.refreshOwnedItineraryProjection) {
          if(!await admitVisit(c,p,state.activity,trigger,cloud) || !guard())return;
        } else if(await window.TravelMateFeatures?.load('plan')===false || !guard())return;
        var latest=context(), place=uniquePlace(latest,p.id);
        if(!place || (isLegacy ? !api?.legacyScheduledPlace?.(latest.trip,p.id) : relationship(latest.trip,place).activity?.id!==activityId))return;
        var navigator=window.TravelMateHistory;
        if(!navigator)return;
        var controller=new AbortController();
        var timer=setTimeout(cancel,2500);
        function cancel(){clearTimeout(timer);controller.abort();}
        function focusActivity(){
          if(controller.signal.aborted || document.body.dataset.tripView!=='plan')return;
          cancel();
          queueMicrotask(()=>{
            var presentation=window.TravelMateActivityPresentation;
            if(isLegacy)presentation?.openLegacySavedPlace?.(c,String(p.id),()=>returnFromPlan(c,p.id,origin));
            else presentation?.openSavedActivity(c,String(activityId),String(p.id));
          });
        }
        window.addEventListener('travelmate:viewchange',focusActivity,{signal:controller.signal});
        window.addEventListener('travelmate:account-context-changed',cancel,{signal:controller.signal,once:true});
        window.addEventListener('pagehide',cancel,{signal:controller.signal,once:true});
        navigator.navigate('plan');
        focusActivity();
      },'p40-button','calendar');
      visit.dataset.p40Key='plan:'+p.id;container.append(visit);
    }
    if(!state.protected && (state.activity || p.date) && window.TravelMateTripStore?.updateTrip) {
      var cancel=button('ביטול שיבוץ',function(control){changeSavedRow(c,p,false,control);},'p40-button','calendar-xmark');
      cancel.dataset.p40Key='unschedule:'+p.id;container.append(cancel);
    }
  }
  function returnFromPlan(scope,placeId,origin) {
    var navigator=window.TravelMateHistory;
    if(!navigator || !same(scope,context()))return false;
    var controller=new AbortController(), timer=setTimeout(finish,2500);
    function finish(){clearTimeout(timer);controller.abort();}
    function restore() {
      if(controller.signal.aborted || document.body.dataset.tripView!=='places' || !root)return;
      finish();
      if(!same(scope,context()))return;
      open('12');
      query=origin.query;savedMode=origin.savedMode;sortOrder=origin.sortOrder;
      render();
      var row=[...root.querySelectorAll('[data-p40-place-id]')].find(node=>node.dataset.p40PlaceId===String(placeId));
      var opener=row?.querySelector('.p40-place-open');
      if(origin.screen==='11' && opener && !opener.disabled)open('11',opener,placeId);
      var target=[...root.querySelectorAll('[data-p40-key]')].find(node=>node.dataset.p40Key==='plan:'+placeId);
      (target || (opener?.isConnected && !opener.disabled ? opener : root.querySelector('h1')))?.focus();
    }
    window.addEventListener('travelmate:viewchange',restore,{signal:controller.signal});
    window.addEventListener('travelmate:account-context-changed',finish,{signal:controller.signal,once:true});
    window.addEventListener('pagehide',finish,{signal:controller.signal,once:true});
    navigator.navigate('places');
    restore();
    return true;
  }
  function rowsFor(c) { return places(c).filter(function(p){return (screen === '12' || matchesCategory(p)) && (!query.trim() || [p.name,p.address,p.description,label(p)].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) && (screen !== '12' || savedMode === 'all' || (savedMode === 'scheduled')===Boolean(relationship(c.trip,p).scheduled));}); }
  function row(p,c,signal) {
    var state=relationship(c.trip,p), scheduled=state.scheduled, ambiguous=!uniquePlace(c,p.id);
    var article = el('article','p40-place'); article.dataset.p40PlaceId = String(p.id);
    var rendered = JSON.stringify(p);
    var b = button('',function(n){
      var live=context(), latest=uniquePlace(live,p.id);
      if (!same(c,live) || !latest || JSON.stringify(latest)!==rendered) {
        announce('המקום השתנה. בחרו אותו שוב מהרשימה.');return;
      }
      if (draftPicker) {
        if (draftPicker.select(latest)) history.back();
      } else open('11',n,p.id);
    },'p40-place-open'); b.dataset.p40Key = 'place-'+p.id;
    b.disabled=ambiguous;
    b.setAttribute('aria-label',(draftPicker?'בחירת ':'פרטי ')+p.name);
    var copy = el('span','p40-place-copy'); copy.append(el('strong','',p.name),el('small','',label(p)),el('small','',p.address || 'כתובת לא נשמרה'));
    var rating = p.rating != null && p.rating !== '' ? 'דירוג שמור: '+String(p.rating)+(p.source ? ' · '+p.source : '') : 'אין דירוג מאומת';
    copy.append(el('small','p40-rating',rating),el('span','p40-badge',scheduled ? 'בתוכנית · '+scheduled.date : 'שמור בלבד'));
    b.append(media(p),copy);
    article.append(b);
    if (draftPicker) return article;
    var saved = button('',function(control){changeSavedRow(c,p,true,control);},'p40-heart','heart');
    saved.disabled=ambiguous || state.protected || !window.TravelMateTripStore?.updateTrip;
    saved.dataset.p40Key='remove:'+p.id;
    saved.setAttribute('aria-label',p.name+' — הסרה מהמקומות השמורים'); saved.setAttribute('aria-pressed','true'); article.append(saved);
    if(screen==='12'){
      var placementLabel=state.activity?'עדכון שעת השיבוץ':scheduled?'שיבוץ כפעילות חדשה':'שיבוץ בתוכנית';
      var placementButton=button(placementLabel,function(node){
        void openPlacement(c,p.id,node,'12');
      },'p40-button p40-saved-placement','calendar-plus');
      placementButton.dataset.p40SavedPlacement=String(p.id);
      placementButton.dataset.p40Key='schedule:'+p.id;
      placementButton.disabled=ambiguous || state.protected;
      placementButton.setAttribute('aria-label',placementLabel+': '+p.name);
      article.append(placementButton);
      itemTools(article,c,p,signal);
    }
    return article;
  }
  function renderResults() {
    if (!root) return;
    var c = context(); if (identity && !same(identity,c)) { dispose(); return; }
    updateDemoMap();
    var list = root.querySelector('[data-p40-results]');
    if (!list) return;
    calendarRows?.abort();
    calendarRows=new AbortController();
    list.replaceChildren();
    var items = rowsFor(c); if(sortOrder==='name')items.sort(function(a,b){return a.name.localeCompare(b.name,'he');});
    var targeted=screen==='10' && !mapResults && selectedId!=null && !reviewMap();
    if (targeted) {
      var target=uniquePlace(c,selectedId);
      items=target ? items.filter(function(item){return String(item.id)===String(target.id);}) : [];
    } else if(screen==='10'&&!mapResults)items=items.slice(0,1);
    items.forEach(function(p){list.append(row(p,c,calendarRows.signal));});
    if (!items.length) { var empty = el('div','p40-empty'); empty.append(icon('location-dot'),el('h2','',targeted ? 'המקום שנבחר אינו זמין בתצוגה זו' : places(c).length ? 'לא נמצאו מקומות מתאימים' : 'עדיין אין מקומות להצגה'),el('p','',c ? 'מוצגים רק מקומות שנשמרו בטיול. חיפוש חדש ברשת אינו זמין בתצוגה זו.' : 'נתוני הטיול אינם זמינים כעת. לא מוצגים נתונים לדוגמה.')); list.append(empty); }
    var count = root.querySelector('[data-p40-count]'); if (count) count.textContent = items.length+' מקומות שמורים';
  }
  function resultList(body) { var list = el('section','p40-results'); list.dataset.p40Results = ''; list.setAttribute('aria-label','מקומות שמורים בטיול'); body.append(list); }
  function matchingProviderPlaces(trip,place) {
    return (trip.savedPlaces||[]).filter(item=>item && (
      place.providerIds.some(id=>item.sourceId===id || item.id===id ||
        (Array.isArray(item.providerIds) && item.providerIds.includes(id))) ||
      Boolean(place.wikidata && (item.wikidata===place.wikidata ||
        item.sourceId==='wikidata:'+place.wikidata || item.id==='wikidata:'+place.wikidata))));
  }
  async function authorizeProviderWrite(scope,guard) {
    var cloud=window.TravelMateCloud, lease=cloud?.currentSessionLease?.(), route=location.href;
    function current(){
      var live=cloud?.currentSessionLease?.();
      return guard() && location.href===route && cloud===window.TravelMateCloud &&
        lease?.actor===scope.userId && scope.userId===scope.ownerId && !!lease.lineage &&
        live?.actor===lease.actor && live.lineage===lease.lineage && live.generation===scope.generation;
    }
    if(!current() || !await cloud.refreshOwnedItineraryProjection?.(scope.trip,current,true) || !current())
      throw Error('PLACE_RELATION_UNAVAILABLE');
    return {scope:context(),current,lineage:lease.lineage};
  }
  async function saveProviderPlace(scope,place,guard,authorized) {
    var live=context();
    if(!same(scope,live))throw Error('PLACE_CONTEXT_CHANGED');
    var proof=authorized || await authorizeProviderWrite(live,guard);
    return savePlaceChanges(proof.scope,proof.current,function(before){
      var peers=matchingProviderPlaces(before,place);
      if (peers.length>1 || (peers.length && !uniquePlace({trip:before},peers[0].id))) throw Error('PLACE_CHANGED');
      if (peers.length) return [];
      var record={...place,providerIds:[...place.providerIds],id:place.sourceId};
      if (oneRecord(before,'savedPlaces',record.id)) throw Error('PLACE_CHANGED');
      return [recordChange('savedPlaces',null,record)];
    },proof.lineage);
  }
  function providerShelf(body,scope,restoredResults) {
    var read=window.TravelMateFeatures?.lookupNearbyResults;
    if (!scope || typeof read!=='function' || !window.TravelMateTripStore?.updateTrip) return;
    var section=el('section','p40-card'), results=el('div','p40-results');
    section.dataset.p40ProviderResults='';
    section.setAttribute('aria-label','תוצאות חיפוש מקומות');
    var interactive=window.TravelMateFeatures?.nearbyInteractive;
    var onlineStatus=el('p','p40-note');
    onlineStatus.setAttribute('role','status');
    var currentBatch=null, mapRequest=null;
    var mapPanel=el('div','p40-provider-map');
    mapPanel.hidden=true;
    mapPanel.tabIndex=-1;
    mapPanel.setAttribute('role','region');
    mapPanel.setAttribute('aria-label','מפת המקומות');
    var manualForm=el('div','p40-card');
    manualForm.hidden=true;
    function hideResultMap(){
      var restoreFocus=results.hidden && mapPanel.contains(document.activeElement);
      mapRequest?.abort();
      mapRequest=null;
      mapPanel.replaceChildren();
      mapPanel.hidden=true;
      manualForm.hidden=true;
      manualForm.replaceChildren();
      manualToggle.textContent='בחירת נקודה במפה';
      results.hidden=false;
      mapToggle.textContent='הצגת התוצאות על המפה';
      if (restoreFocus && mapToggle.isConnected && !mapToggle.hidden) mapToggle.focus();
    }
    function renderProvider(place, resultCurrent, batch) {
      var row=el('article','p40-place'), save=button('שמירת '+place.name,async function(control) {
        var ownsItem=itemGuard(scope);
        var guard=()=>ownsItem() && resultCurrent();
        if (control.disabled || !guard()) return;
        control.disabled=true;
        try {
          await saveProviderPlace(scope,place,guard);
          if (!guard()) return;
          control.textContent='נשמר';
          renderResults();
          announce('המקום זמין במקומות שמורים.');
        } catch (error) {
          if (guard() && control.isConnected) {
            control.disabled=false;
            announce('לא ניתן לאמת את השמירה.');
          }
        }
      });
      row.dataset.p40ProviderId=place.sourceId;
      var current=context(), peers=matchingProviderPlaces(current.trip,place);
      if (peers.length) {
        save.disabled=true;
        save.textContent=peers.length===1 && uniquePlace(current,peers[0].id) ? 'נשמר' : 'לא ניתן לאמת שמירה';
      }
      if (screen === '56') {
        var detailsButton = button('',function(control){
          if (resultCurrent()) openProviderDetails(scope,place,batch,control);
        },'p40-button');
        detailsButton.dataset.p40ProviderDetails = '';
        detailsButton.setAttribute('aria-label','פרטי '+place.name);
        var copy = el('span','p40-place-copy');
        copy.append(el('strong','',place.name),el('small','',place.address || place.source));
        detailsButton.append(copy);
        row.append(detailsButton,save);
      } else row.append(el('strong','',place.name),el('small','',place.address || place.source),save);
      return row;
    }
    async function addTimeGuidance(batch, cards, current) {
      if (screen !== '56' || !cards.length) return;
      await batch.loadGuidance();
      if (!current()) return;
      var planner=window.TravelMateTripContext, trip=context()?.trip, now=new Date();
      if (!planner || !trip) return;
      var next=planner.nextFixedActivity(trip,now);
      var available=planner.availableMinutesForNearby?.(trip,now);
      if (!next || available == null) return;
      var opening=window.TravelMateOpeningHours;
      // A saved duration for the itinerary's previous leg says nothing about this place.
      var destination=planner.coordinates(next.record);
      batch.places.forEach(function(place,index){
        var outbound=planner.estimateTravelMinutes(batch.point,place);
        var onward=destination && planner.estimateTravelMinutes(place,destination);
        // Without a verified destination time zone, only timezone-independent hours are usable.
        var alwaysOpen=opening?.parse(place.openingHours)?.always === true;
        var fit=planner.classifyNearbyTimeFit({availableMinutes:available,outboundMinutes:outbound?.minutes,
          onwardMinutes:onward?.minutes,travelKnown:Boolean(outbound && onward),openingState:alwaysOpen ? 'open' : 'unknown'});
        var label=!fit.travelKnown ? 'זמן הדרך אינו ידוע' :
          fit.status==='red' ? 'ייתכן שאין די זמן לפני הפעילות הבאה' :
          fit.status==='yellow' ? 'התאמת הזמן אינה ודאית' : 'ייתכן שיש זמן לפני הפעילות הבאה';
        if (!alwaysOpen) label+=' · שעות הפתיחה לא אומתו';
        var hint=el('small','',label+' · הערכה מאזור החיפוש לפי שעות התוכנית');
        hint.dataset.p40TimeFit=fit.status;
        cards[index].append(hint);
      });
    }
    function showProviderRows(batch, current) {
      var cards=batch.places.map(place => renderProvider(place,current,batch));
      currentBatch={batch,current};
      results.replaceChildren(...cards);
      mapToggle.hidden=!cards.length;
      void addTimeGuidance(batch,cards,current).catch(function(){});
    }
    function filterUnchanged(term,kind,distance) {
      return query.trim().toLocaleLowerCase() === term && category === kind && radius === distance;
    }
    function startResultScope(control,liveOnly=false) {
      cancelProviderSearch?.();
      var guard=itemGuard(scope), term=query.trim().toLocaleLowerCase(), kind=category, distance=radius;
      var request=new AbortController();
      function resultCurrent() {
        return !request.signal.aborted && guard() && section.isConnected && filterUnchanged(term,kind,distance);
      }
      function retireResults(message) {
        var restoreFocus=document.activeElement===cancel || section.contains(document.activeElement);
        request.abort();
        if (cancelProviderSearch===retireResults) cancelProviderSearch=null;
        currentBatch=null;
        hideResultMap();
        if (!load.isConnected) return;
        load.disabled=gps.disabled=false;
        cancel.hidden=true;
        mapToggle.hidden=true;
        onlineStatus.textContent='';
        results.replaceChildren(el('p','',message || 'התוצאות אינן עדכניות. אפשר לחפש שוב.'));
        if(restoreFocus && control?.isConnected)control.focus({preventScroll:true});
      }
      cancelProviderSearch=retireResults;
      if(liveOnly)window.addEventListener('offline',function(){
        retireResults('אין חיבור לרשת. אפשר לבחור אזור ידנית.');
      },{once:true,signal:request.signal});
      return {request,resultCurrent,term,kind,distance};
    }
    async function searchProvider(control,useLocation) {
      if (control.disabled) return;
      if (useLocation && navigator.onLine===false){
        onlineStatus.textContent='אין חיבור לרשת. אפשר לבחור אזור ידנית.';
        return;
      }
      if (useLocation && !window.isSecureContext) {
        onlineStatus.textContent='כדי להשתמש במיקום יש לפתוח את האפליקציה מאתר מאובטח. אפשר לחפש באזור היעד.';
        return;
      }
      var {request,resultCurrent,term,kind,distance}=startResultScope(control,useLocation);
      load.disabled=gps.disabled=true;
      cancel.hidden=false;
      results.replaceChildren();
      onlineStatus.textContent=useLocation?'נדרש אישור חד־פעמי לשימוש במיקום.':'מחפש מקומות באזור היעד…';
      try {
        var batch=useLocation ?
          await interactive(request.signal,resultCurrent,async function(service,admitted){
            var response=await service.lookupCurrentArea(section,onlineStatus,kind,distance,request.signal,admitted);
            return response && {...response,locationSearch:true,loadGuidance:()=>window.TravelMateFeatures.ensurePlanHours()};
          },true) :
          await read(scope.trip,kind,distance,request.signal,resultCurrent);
        if (!resultCurrent()) return;
        if (batch===null) {
          results.replaceChildren(el('p','',useLocation?'לא התקבל אישור למיקום. אפשר לבחור אזור ידנית.':'אין נקודת יעד מאומתת לחיפוש באזור הזה.'));
          return;
        }
        var visible=term ? batch.places.filter(place=>[place.name,place.address].some(value=>
          String(value || '').toLocaleLowerCase().includes(term))) : batch.places;
        showProviderRows({...batch,places:visible},resultCurrent);
        if (!visible.length) results.append(el('p','',navigator.onLine===false ?
          'אין תוצאות שמורות לחיפוש הזה במצב לא מקוון.' : useLocation ?
          'לא נמצאו מקומות מתאימים באזור הנוכחי.' : 'לא נמצאו מקומות מתאימים באזור היעד.'));
      } catch (error) {
        if (resultCurrent()) results.replaceChildren(el('p','',useLocation ?
          'המיקום או שירות המקומות אינם זמינים כעת. אפשר לבחור אזור ידנית.' :
          'שירות המקומות אינו זמין כעת. אפשר לנסות שוב.'));
      } finally {
        if (!request.signal.aborted && control.isConnected) {
          load.disabled=gps.disabled=false;
          if (document.activeElement===cancel || document.activeElement===document.body)control.focus({preventScroll:true});
          cancel.hidden=true;
          onlineStatus.textContent='';
        }
      }
    }
    var load=button('חיפוש מקומות באזור היעד',control=>searchProvider(control,false),'p40-button','magnifying-glass');
    var gps=button('חיפוש ליד המיקום שלי',function(control,event){
      if(event.isTrusted)void searchProvider(control,true);
    },'p40-button','location-arrow');
    gps.dataset.p40GpsSearch='';
    var cancel=button('ביטול חיפוש מקומות',function(){cancelProviderSearch?.('החיפוש בוטל.');});
    var mapToggle=button('הצגת התוצאות על המפה',async function(control,event){
      if(!event.isTrusted || !currentBatch || !interactive || !currentBatch.current())return;
      if(mapRequest){hideResultMap();onlineStatus.textContent='';return;}
      if(navigator.onLine===false){
        onlineStatus.textContent='אין חיבור לרשת. התוצאות זמינות ברשימה.';
        return;
      }
      const {batch,current}=currentBatch;
      const request=new AbortController();
      mapRequest=request;
      mapPanel.hidden=false;
      control.textContent='חזרה לרשימת התוצאות';
      onlineStatus.textContent='טוען מפה משירות OpenFreeMap…';
      window.addEventListener('offline',function(){
        hideResultMap();
        onlineStatus.textContent='אין חיבור לרשת. התוצאות זמינות ברשימה.';
      },{once:true,signal:request.signal});
      try{
        const mounted=await interactive(request.signal,current,function(service,admitted){
          return service.mountResultMap(mapPanel,batch.places,request.signal,admitted,function(place,marker){
            openProviderDetails(scope,place,batch,marker);
          });
        });
        if(request.signal.aborted)return;
        if(!mounted)throw Error('MAP_UNAVAILABLE');
        results.hidden=true;
        onlineStatus.textContent='';
        if (document.activeElement===control || document.activeElement===document.body) {
          mapPanel.scrollIntoView({block:'center',behavior:'instant'});
          mapPanel.focus({preventScroll:true});
        }
      }catch(error){
        if(request.signal.aborted)return;
        hideResultMap();
        onlineStatus.textContent='לא ניתן להציג מפה. התוצאות זמינות ברשימה.';
      }
    },'p40-button','map');
    var manualToggle=button('בחירת נקודה במפה',async function(control,event){
      if(!event.isTrusted||!interactive||navigator.onLine===false)return;
      if(mapRequest){cancelProviderSearch?.('בחירת הנקודה בוטלה.');return;}
      let point=currentBatch?.batch.places[0];
      if(!point){
        try{
          const trip=context()?.trip;
          const key='travelmate-destination-coords:'+String(trip?.city+'|'+trip?.country).toLowerCase();
          point=JSON.parse(localStorage.getItem(key));
          const age=Date.now()-point?.savedAt;
          if(!Number.isFinite(age)||age<0||age>=2592000000)point=null;
        }catch(_){point=null;}
      }
      if(!Number.isFinite(point?.lat)||!Number.isFinite(point.lon)||Math.abs(point.lat)>90||Math.abs(point.lon)>180){
        onlineStatus.textContent='יש לבחור קודם יעד מאומת או לבצע חיפוש מקומות.';
        return;
      }
      const {request,resultCurrent}=startResultScope(control,true);
      mapRequest=request;
      mapPanel.hidden=false;
      control.textContent='ביטול בחירת נקודה';
      let selection;
      function choose(point,service){
        if(!resultCurrent())return;
        selection?.abort();
        const operation=selection=new AbortController();
        request.signal.addEventListener('abort',()=>operation.abort(),{once:true,signal:operation.signal});
        const guard=()=>resultCurrent()&&!operation.signal.aborted&&selection===operation;
        const form=el('form','p40-manual-point');
        const label=el('label','','שם המקום'), input=el('input');
        input.required=true;input.maxLength=160;input.dir='auto';
        label.append(input);
        const status=el('p','','הנקודה נבחרה. אפשר לתת לה שם ולשמור.');
        status.setAttribute('role','status');
        const save=el('button','p40-primary','שמירת הנקודה');save.type='submit';
        const cancelPoint=button('ביטול בחירת נקודה',()=>cancelProviderSearch?.('בחירת הנקודה בוטלה.'));
        const coords=el('bdi','',point.lat.toFixed(6)+', '+point.lon.toFixed(6));coords.dir='ltr';
        let address='';
        form.append(label,coords,status,save,cancelPoint);
        manualForm.replaceChildren(form);manualForm.hidden=false;input.focus();
        void service.reverseGeocode(point.lat,point.lon,operation.signal).then(result=>{
          if(!guard()||!form.isConnected)return;
          address=typeof result?.display_name==='string'?result.display_name.slice(0,240):'';
          if(address)status.textContent=address;
          else status.textContent='לא נמצאה כתובת. עדיין אפשר לשמור את הנקודה.';
        },()=>{
          if(guard()&&form.isConnected)status.textContent='לא נמצאה כתובת. עדיין אפשר לשמור את הנקודה.';
        });
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          const name=input.value.trim();
          if(!event.isTrusted||!guard()||!form.isConnected||save.disabled||!name)return;
          save.disabled=true;
          const id='manual:'+point.lat.toFixed(6)+','+point.lon.toFixed(6);
          try{
            await saveProviderPlace(scope,{...point,name,address,category:'manual',sourceId:id,providerIds:[id]},guard);
            if(!guard()||!form.isConnected)return;
            cancelProviderSearch?.('הנקודה נשמרה במקומות השמורים.');
          }catch(_){
            if(guard()&&form.isConnected)status.textContent='לא ניתן לאמת את השמירה.';
          }finally{if(guard()&&form.isConnected)save.disabled=false;}
        },{signal:operation.signal});
      }
      try{
        const center={lat:point.lat,lon:point.lon};
        const mounted=await interactive(request.signal,resultCurrent,(service,admitted)=>
          service.mountResultMap(mapPanel,[],request.signal,admitted,null,{point:center,choose:point=>choose(point,service)}));
        if(request.signal.aborted)return;
        if(!mounted)throw Error('MAP_UNAVAILABLE');
        onlineStatus.textContent='בחרו נקודה או את מרכז המפה.';
      }catch(_){
        if(!request.signal.aborted)cancelProviderSearch?.('לא ניתן להציג את המפה.');
      }
    },'p40-button','location-dot');
    manualToggle.dataset.p40ManualMap='';
    mapToggle.dataset.p40ProviderMapToggle='';
    mapToggle.hidden=true;
    cancel.dataset.p40ProviderCancel='';
    cancel.hidden=true;
    load.dataset.p40ProviderSearch='';
    results.setAttribute('aria-live','polite');
    section.append(load);
    if(screen==='56' && interactive)section.append(gps,mapToggle,manualToggle,mapPanel,manualForm);
    section.append(cancel,onlineStatus,results);
    body.append(section);
    if (restoredResults) {
      var {resultCurrent}=startResultScope(undefined,restoredResults.locationSearch===true);
      showProviderRows(restoredResults,resultCurrent);
    }
  }
  function hub(body,c) {
    body.append(header('מקומות','גלו את המקומות שנשמרו בטיול שלכם','japan.jpg'));
    var tools = el('div','p40-tools'); tools.append(routeButton([c && c.trip.city,c && c.trip.country].filter(Boolean).join(', ') || 'בחירת אזור','09','location-arrow'),routeButton('שמורים','12','bookmark')); body.append(tools,search('חיפוש מקומות, מסעדות ואטרקציות…'),categoryBar(),map(false));
    var count = el('small','p40-count'); count.dataset.p40Count = '';
    count.setAttribute('aria-live','polite');count.setAttribute('aria-atomic','true');body.append(count); resultList(body); providerShelf(body,c);
    var actions = el('div','p40-actions'); actions.append(routeButton('כל הקטגוריות, רדיוס ומיון','13','sliders','p40-wide'),routeButton('סינון ומיון','64','sliders'),routeButton('מידע על היעד','52','circle-info'),routeButton('חיפוש לפי אזור','56','magnifying-glass'),routeButton('העדפות רגעיות','60','wand-magic-sparkles')); body.append(actions);
  }
  function permission(body) {
    body.append(header('מקומות','כדי להציג מקומות קרובים נבקש גישה למיקום שלכם','japan.jpg'),map(false));
    var card = el('section','p40-card p40-benefits'); [['location-dot','המלצות בקרבתכם','גלו מסעדות, אטרקציות, חנויות ועוד בסביבת המיקום הנוכחי שלכם'],['car','זמני הליכה ונסיעה','מרחקים וזמני הגעה דורשים מיקום וספק מסלולים פעיל'],['calendar-days','התאמה לתוכנית שלכם','מקומות ותאריכים מתוך תוכנית הטיול שלכם']].forEach(function(pair){var r = el('div'); r.append(icon(pair[0]),el('strong','',pair[1]),el('p','',pair[2])); card.append(r);});
    var allow=button('המשך לבחירת חיפוש לפי מיקום',function(n){
      open('56',n);
      root?.querySelector('[data-p40-gps-search]')?.focus({preventScroll:true});
    },'p40-primary','location-arrow');
    allow.dataset.p40Permission='';allow.setAttribute('aria-describedby','p40-status');
    body.append(card,allow,routeButton('בחירה ידנית של יעד','13','map','p40-wide'),el('p','p40-note','המיקום אינו נדרש לעיון במקומות שנשמרו. אין מעקב ברקע.'));
  }
  function fullMap(body,c) {
    body.append(header('מפת מקומות',reviewMap()?'מפה סינתטית בלבד':'המפה אינה זמינה כעת'),search(reviewMap()?'חיפוש במקומות לדוגמה ובשמורים':'חיפוש במקומות השמורים'),mapCategoryBar());
    var tools = el('div','p40-tools');
    var display=button(mapResults?'חזרה למפה':'רשימת תוצאות',function(){
      mapResults=!mapResults;render();root.querySelector('[data-p40-map-results-toggle]')?.focus();
    },'p40-button',mapResults?'map':'list');
    display.dataset.p40MapResultsToggle='';tools.append(display,routeButton('סינון','64','sliders'),routeButton('קטגוריה ואזור','13','magnifying-glass'));
    body.append(tools);
    if(mapResults){resultList(body);return;}
    body.append(map(true));
    var peek = el('section','p40-map-peek'),selection=el('p','p40-map-selection');selection.dataset.p40MapSelection='';selection.setAttribute('role','status');
    peek.append(selection,el('h2','',reviewMap()?'שמורים בטיול · אינם ממוקמים במפת הדוגמה':'שמורים בטיול · מיקום במפה אינו זמין')); resultList(peek); body.append(peek);
  }
  function sourceRow(title,value,glyph) { var r = el('div','p40-source'); r.append(icon(glyph),el('strong','',title),el('small','',value || 'לא נשמר מידע מאומת')); return r; }
  function savedSourceDetails(place, owner) {
    var group = el('div','p40-saved-sources');
    group.id = 'p40-saved-sources';
    group.hidden = true;
    function appendLink(label, value, remoteImage, currentLink) {
      if (typeof value !== 'string' || !value.trim()) return;
      var url;
      try { url = new URL(value); } catch (error) { return; }
      if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
          (remoteImage && url.origin === location.origin)) return;
      var link = el('a','p40-button',label);
      link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      function checkOwner(event) {
        if (group.hidden || !root || root.inert || !root.contains(link) || !same(owner,context()) ||
           (currentLink && !currentLink())) event.preventDefault();
      }
      link.addEventListener('click',checkOwner);
      link.addEventListener('auxclick',checkOwner);
      link.addEventListener('contextmenu',checkOwner);
      group.append(link);
    }
    appendLink('ביקורות באתר המקור',place.ratingsUrl);
    const liveResult=providerDetail?.place===place?providerDetail:null;
    if(liveResult && !place.ratingsUrl && /^osm:(node|way|relation):[1-9]\d*$/.test(place.sourceId||'') &&
       place.sourceUrl==='https://www.openstreetmap.org/'+place.sourceId.slice(4).replace(':','/') &&
       typeof place.name==='string'&&place.name.trim()&&Number.isFinite(place.lat)&&Number.isFinite(place.lon)&&
       Math.abs(place.lat)<=90&&Math.abs(place.lon)<=180){
      const maps=new URL('https://www.google.com/maps/search/');
      maps.search=new URLSearchParams({api:'1',query:place.lat+','+place.lon});
      appendLink('פתיחה ב־Google Maps',maps.href,false,()=>
        providerDetail===liveResult && !liveResult.locationExpired && navigator.onLine!==false);
    }
    appendLink('אתר המקום',place.officialUrl);
    appendLink('רשומת המקום במקור',place.sourceUrl);
    appendLink('פתיחת התמונה במקור',place.image,true);
    var credit = [place.imageSource,place.imageAttribution].filter(function(value,index,all){
      return typeof value === 'string' && value.trim() && all.indexOf(value) === index;
    });
    if (place.image && credit.length) group.append(el('small','','מקור התמונה: '+credit.join(' · ')));
    return group.children.length ? group : null;
  }
  function offerPublicPlaceShare(scope, place, trigger) {
    var cloud = window.TravelMateCloud, source = window.TravelMateNext25Source;
    var version = placeViewVersion, id = String(place.id), generation = scope.generation;
    function publicRecord(row) {
      if (!row || !Array.isArray(row.providerIds) || !row.providerIds.includes(row.sourceId)) return null;
      return {sourceId:row.sourceId, source:row.source, sourceUrl:row.sourceUrl, name:row.name, address:row.address};
    }
    function readPlace() {
      var current = context();
      if (disposed || screen !== '11' || selectedId !== id || version !== placeViewVersion ||
          document.body.dataset.tripView !== 'places' || cloud !== window.TravelMateCloud ||
          source !== window.TravelMateNext25Source || !same(scope, current)) return null;
      var live=publicRecord(uniquePlace(current, id));
      return sameRecord(live,publicPlace) ? live : null;
    }
    function restoreFocus() {
      if (readPlace()) root?.querySelector('[data-p40-public-place-share]')?.focus();
    }
    var publicPlace = publicRecord(place);
    if (!publicPlace || !readPlace()) { announce('המקום אינו זמין לשיתוף ממקור ציבורי מאומת.'); return; }
    if (!Number.isSafeInteger(generation) || !window.TravelMateFeatures?.load) return;
    trigger.disabled = true;
    return (async function () {
      try {
        var [loaded, session] = await Promise.all([window.TravelMateFeatures.load('group'), cloud.getSession()]);
        if (!readPlace()) return;
        var expires = Number(session?.expires_at) * 1000, receiver = window.TravelMateCollaboration;
        if (!loaded || session?.user?.id !== scope.userId || !Number.isFinite(expires) || expires <= Date.now() ||
            !receiver?.openPublicPlaceShare({
              kind: 'PUBLIC_PLACE', place: publicPlace, readPlace: readPlace, restoreFocus: restoreFocus,
              actor: scope.userId, generation: generation, expires: expires
            })) announce('שיתוף זמין רק למקום ציבורי עם כתובת ומקור מאומתים.');
      } catch (error) {
        if (readPlace()) announce('השיתוף אינו זמין כרגע.');
      } finally { trigger.disabled = false; }
    })();
  }

  function providerDetailSave(scope,place) {
    var detail=providerDetail, isCurrent=itemGuard(scope);
    function guard(){return providerDetail===detail && isCurrent() && control.isConnected;}
    var control=button('',async function(){
      if (!guard() || control.disabled) return;
      control.disabled=true;
      try {
        var proof=await authorizeProviderWrite(context(),guard);
        var live=proof.scope, peers=matchingProviderPlaces(live.trip,place);
        if (peers.length>1 || (peers.length===1)!==(control.getAttribute('aria-pressed')==='true'))return;
        if (peers.length===1) {
          control.disabled=false;
          await changeSavedRow(live,peers[0],true,control,paint);
          return;
        }
        await saveProviderPlace(live,place,guard,proof);
        if (guard()) announce('המקום זמין במקומות שמורים.');
      } catch (_) {
        if (guard()) announce('לא ניתן לאמת את השמירה.');
      } finally {
        if (guard()) paint();
      }
    },'p40-button','heart');
    function paint(){
      var trip=context()?.trip;
      var peers=trip ? matchingProviderPlaces(trip,place) : [];
      var unresolved=peers.length>1 || (peers.length===1 && !uniquePlace({trip},peers[0].id));
      control.disabled=!trip || !window.TravelMateTripStore?.updateTrip || unresolved ||
        (peers.length===1 && relationship(trip,peers[0]).protected);
      control.setAttribute('aria-pressed',String(!unresolved && peers.length===1));
      control.textContent=unresolved?'לא ניתן לאמת שמירה':peers.length===1?'הסרה מהמקומות השמורים':'שמירת המקום';
      control.prepend(icon('heart'));
    }
    control.dataset.p40ProviderSave='';
    control.dataset.p40Key='provider-detail-save';
    paint();
    return control;
  }

  function details(body,c,signal) {
    var fromProvider = Boolean(providerDetail);
    var p = fromProvider ? providerDetail.place : uniquePlace(c,selectedId);
    if (!p) { body.append(header('המקום אינו זמין','ייתכן שהמקום הוסר מהטיול')); return; }
    var hero = header(p.name,[c.trip.city,label(p)].filter(Boolean).join(' · ')); hero.classList.add('p40-detail-hero'); hero.prepend(media(p)); body.append(hero);
    var badges = el('div','p40-tools'); badges.append(el('span','p40-badge',label(p)),el('span','p40-badge',p.source || 'מקור לא נשמר')); body.append(badges);
    if (fromProvider) {
      var providerActions=el('div','p40-tools');
      providerActions.append(providerDetailSave(c,p));body.append(providerActions);
    } else {
      var actions = el('div','p40-tools'); var link=relationship(c.trip,p); var save = button('הסרה מהמקומות השמורים',function(control){changeSavedRow(c,p,true,control);},'p40-button','heart'); save.disabled=link.protected || !window.TravelMateTripStore?.updateTrip; save.setAttribute('aria-pressed','true'); var placementButton=button(link.activity?'עדכון שעת השיבוץ':'הוספה לתוכנית',function(node){void openPlacement(c,p.id,node,'11');},'p40-button','calendar-plus'); placementButton.dataset.p40PlacePlacement=''; placementButton.dataset.p40Key='place-placement:'+p.id; var directionsButton=button('ניווט',function(node){open('53',node,p.id);},'p40-button','route');directionsButton.dataset.p40Directions=''; placementButton.disabled=link.protected; actions.append(save,directionsButton,placementButton); itemTools(actions,c,p,signal); body.append(actions);
    }
    var about = el('section','p40-card'); about.append(el('h2','','על המקום'),el('p','',p.description || (fromProvider ? 'המקור לא מסר תיאור למקום.' : 'לא נשמר תיאור למקום.')),el('p','p40-address',p.address || (fromProvider ? 'המקור לא מסר כתובת.' : 'כתובת לא נשמרה'))); body.append(about);
    var sources = el('section','p40-card');
    var sourceHeading=el('h2','','שעות, דירוג ומקורות'); sourceHeading.id='p40-place-source-heading'; sourceHeading.tabIndex=-1;
    var sourceShortcut=button('הצגת פרטי המקורות',function(){
      if(!sourceHeading.isConnected || !same(c,context()))return;
      sourceHeading.focus({preventScroll:true});sourceHeading.scrollIntoView({block:'center',behavior:'instant'});
    },'p40-button','circle-info');
    sourceShortcut.setAttribute('aria-controls',sourceHeading.id); badges.append(sourceShortcut);
    sources.append(sourceHeading,sourceRow('שעות פתיחה',p.openingHours,'clock'),sourceRow('דירוגים וביקורות',p.rating != null && p.rating !== '' ? 'דירוג שמור: '+p.rating : '', 'star'),sourceRow('אתר ומידע נוסף',p.source || '', 'globe'));
    sources.dataset.p40SourceSection='';
    var extra = savedSourceDetails(p,c);
    var reviews = button('ביקורות ומקומות נוספים',function(node){
      if (extra) {
        extra.hidden = !extra.hidden;
        node.setAttribute('aria-expanded',String(!extra.hidden));
        if (extra.hidden) { announce(''); return; }
      }
      announce(fromProvider ? 'לא נטענו ביקורות. הנתונים המוצגים התקבלו בתוצאת החיפוש.' : 'לא נטענו ביקורות ממקור חיצוני. השעות, הדירוג והמקור המוצגים כאן מגיעים מפרטי המקום השמור.');
    },'p40-wide','circle-info');
    sources.append(reviews);
    if (extra) {
      reviews.setAttribute('aria-controls',extra.id);
      reviews.setAttribute('aria-expanded','false');
      sources.append(extra);
    }
    if (fromProvider) { body.append(sources); return; }
    sources.append(routeButton('עיון במקומות הטיול','13','location-dot'));
    var share = button('שיתוף המקום',function (node) { return offerPublicPlaceShare(c,p,node); },'p40-button','share-nodes');
    share.dataset.p40PublicPlaceShare = '';
    share.dataset.p40Key = 'public-place-share';
    var more = el('div','p40-tools');
    more.append(routeButton('מפה','10','map'),routeButton('מקומות שמורים','12','bookmark'),share);
    body.append(sources,more);
  }
  function saved(body) {
    var top=header('מקומות שמורים',draftPicker?'בחרו מקום לטיוטת הפעילות':'רעיונות לטיול · לא כולם בתוכנית','park.jpg');
    if (draftPicker) {
      top.querySelector('.p40-hero-back').setAttribute('aria-label','חזרה לטיוטת הפעילות');
    }
    body.append(top,search('חיפוש במקומות השמורים…'));
    var tabs = el('nav','p40-categories'); tabs.setAttribute('aria-label','מצב המקומות השמורים'); [['all','הכול','bookmark'],['only','שמור בלבד','heart'],['scheduled','בתוכנית','calendar-days']].forEach(function(pair){var b = button(pair[1],function(){savedMode = pair[0]; tabs.querySelectorAll('button').forEach(function(n){n.setAttribute('aria-pressed',String(n === b));}); renderResults();},'p40-chip',pair[2]); b.setAttribute('aria-pressed',String(savedMode === pair[0])); tabs.append(b);});
    body.append(tabs,el('p','p40-card p40-note',draftPicker?'בחירת מקום מעדכנת את הטיוטה בלבד.':'שמירה אינה מוסיפה פעילות ללוח הזמנים. מוצג המצב שנשמר בטיול.'));
    resultList(body);
    if (!draftPicker) body.append(el('p','p40-note','פרטי המקום נפתחים מתוך הכרטיס. אפשר לעדכן שיבוץ קיים מתוך הרשימה.'));
  }
  function chooser(body,c,restoredResults) {
    body.append(header('מקומות בסביבה','בחירת אזור וקטגוריה · חיפוש מקומי במקומות השמורים','tower.jpg'));
    var version=renderVersion;function currentChooser(){if(disposed||!root||version!==renderVersion||!form.isConnected)return false;if(identity&&!same(identity,context())){dispose();return false;}return true;}
    var form = el('section','p40-card p40-chooser'); form.append(search('שם מקום, עיר או עניין…'));
    var destination = el('label','p40-field','אזור הטיול'), region = el('select'); region.setAttribute('aria-label','אזור הטיול'); var option = el('option','',c ? [c.trip.city,c.trip.country].filter(Boolean).join(' · ') || 'יעד הטיול' : 'יעד אינו זמין'); region.append(option); destination.append(region); form.append(destination);
    var catLabel = el('label','p40-field','קטגוריה'), select = el('select'); select.setAttribute('aria-label','קטגוריה'); categories.forEach(function(pair){var o = el('option','',pair[1]); o.value = pair[0]; select.append(o);}); select.value = category; select.addEventListener('change',function(){if(!currentChooser())return;cancelProviderSearch?.();chooseLocalCategory(select.value); renderResults();}); catLabel.append(select); form.append(catLabel);
    var rLabel = el('label','p40-radius','מרחק מהנקודה שנבחרה'), output = el('output','',radius+' מ׳'), slider = el('input'); slider.type = 'range'; slider.min = '50'; slider.max = '5000'; slider.step = '50'; slider.value = radius; slider.setAttribute('aria-label','רדיוס חיפוש במטרים'); slider.setAttribute('aria-valuetext',radius+' מטרים'); rLabel.append(output,slider); form.append(rLabel);
    var limits = el('div','p40-radius-limits'); limits.setAttribute('aria-hidden','true');
    limits.append(el('span','',slider.min+' מ׳'),el('span','',Number(slider.max)/1000+' ק״מ')); form.append(limits);
    var presets = el('div','p40-presets'); function setRadius(value){if(radius!==Number(value))cancelProviderSearch?.();radius = Number(value); slider.value = radius; output.textContent = radius+' מ׳'; slider.setAttribute('aria-valuetext',radius+' מטרים'); presets.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(Number(b.dataset.radius) === radius));});}
    [50,100,250,500,1000,5000].forEach(function(value){var b = button(value >= 1000 ? value/1000+' ק״מ' : value+' מ׳',function(){setRadius(value);},'p40-chip'); b.dataset.radius = value; presets.append(b);}); slider.addEventListener('input',function(){if(currentChooser())setRadius(slider.value);}); setRadius(radius);
    form.append(presets,routeButton('מיון ומסננים נוספים','64','sliders'),button('הצגת מקומות שמורים',function(){renderResults(); announce('בוצע סינון מקומי. הרדיוס לא הוחל: לא נבחרה נקודת GPS ולא בוצע חיפוש ברשת.');},'p40-primary','magnifying-glass'),el('p','p40-note','חיפוש ליד המיקום שלכם דורש פעולה ואישור נפרדים.'));
    body.append(form,el('h2','p40-results-title','מקומות מהטיול')); resultList(body); if(screen==='56')providerShelf(body,c,restoredResults); var tools = el('div','p40-tools'); tools.append(routeButton('מפה ורשימה','10','map'),routeButton('מקומות שמורים','12','bookmark')); if(screen==='56')tools.append(routeButton('קטגוריות ורדיוס','13','sliders'),routeButton('בחירת מיקום','09','location-arrow')); body.append(tools);
  }

  function filters(body,c) {
    body.append(header('סינון מקומות','סינון מקומי של מקומות שנשמרו בטיול','tower.jpg'));
    var form = el('form','p40-card p40-filters');
    var term = el('input');
    term.type='search'; term.value=query; term.maxLength=120;
    term.setAttribute('aria-label','שם מקום, עיר או עניין');
    term.placeholder='שם מקום, עיר או עניין…';
    var searchField=el('div','p40-filter-search');searchField.append(icon('magnifying-glass'),term);
    var categoryField = el('label','p40-field','קטגוריה'), categorySelect = el('select');
    categories.forEach(function(pair) {
      var option = el('option','',pair[1]);
      option.value=pair[0]; categorySelect.append(option);
    });
    categorySelect.value=category; categoryField.append(categorySelect);
    var sortField = el('label','p40-field','מיון'), sort = el('select');
    [['original','סדר שמירה'],['name','שם המקום']].forEach(function(pair) {
      var option=el('option','',pair[1]); option.value=pair[0]; sort.append(option);
    });
    sort.value=sortOrder; sortField.append(sort);
    var destination = c ? [c.trip.city,c.trip.country].filter(Boolean).join(' · ') : 'היעד אינו זמין';
    var apply=el('button','p40-primary','החלת מסננים');
    apply.type='submit'; apply.disabled=!c; apply.prepend(icon('magnifying-glass'));
    var cancel=button('ביטול שינוי מסננים',function(){if(mapFilterOrigin) back(); else closeSub(true);});
    form.append(searchField,el('p','p40-note',destination),categoryField,sortField,
      el('p','p40-note','מיון לפי מרחק, פתוח עכשיו ו־GPS אינם זמינים בסינון המקומי.'),apply,cancel);
    var version=renderVersion;
    form.addEventListener('submit',function(event) {
      event.preventDefault();
      if (disposed || screen!=='64' || version!==renderVersion || !form.isConnected) return;
      if (!same(c,context())) { dispose(); return; }
      query=term.value.trim(); chooseLocalCategory(categorySelect.value); sortOrder=sort.value;
      if(mapFilterOrigin) back(); else closeSub(true);
      announce('המסננים הוחלו על המקומות השמורים.');
    });
    body.append(form);
  }

  function placement(body,c) {
    var place=uniquePlace(c,selectedId);
    var link=place && relationship(c.trip,place), editing=Boolean(link?.activity);
    body.append(header(editing?'עדכון שעת השיבוץ':'הוספה לתוכנית','מקום שמור בטיול','tower.jpg'));
    if (!place) {
      body.append(el('p','p40-note','המקום אינו זמין בטיול הנוכחי.'));
      return;
    }
    var summary=el('article','p40-card p40-placement-summary');
    summary.append(media(place),el('strong','',place.name),el('small','',place.address || 'כתובת לא נשמרה'));
    body.append(summary);
    var detailsButton=button('פרטי המקום',function(node){open('11',node,place.id);});
    body.append(detailsButton);
    var form=el('form','p40-card p40-placement-form'), status=el('p','p40-note');
    status.setAttribute('role','alert');
    var timing=link.scheduled || place;
    if(link.protected){body.append(el('p','p40-note','השיבוץ הקיים מנוהל בתוכנית או בפרטי הלינה.'));return;}
    var fields=[
      ['title','שם הפעילות','text',link.activity?.title || place.name],
      ['place','מיקום','text',link.activity?.locationName || place.address || place.name],
      ['date','תאריך','date',timing.date || c.trip.start],
      ['time','שעת התחלה','time',timing.time || '10:00'],
      ['duration','משך הפעילות בדקות','number',timing.duration || 60],
      ['notes','הערה','text','']
    ];
    fields.forEach(function(spec) {
      var field=el('label','p40-placement-field',spec[1]), input=el('input');
      input.name=spec[0]; input.type=spec[2]; input.value=spec[3];
      input.required=spec[0]!=='notes';
      if (editing && spec[0]!=='time') input.readOnly=true;
      if (input.type==='text') input.maxLength=200;
      if (spec[0]==='date') { input.min=c.trip.start; input.max=c.trip.end; }
      if (spec[0]==='duration') { input.min=1; input.max=1440; }
      field.append(input); form.append(field);
    });
    var notes=form.elements.notes;
    notes.disabled=true; notes.placeholder='שמירת הערה מכאן אינה זמינה';
    var add=el('button','p40-primary',editing?'עדכון השעה':'הוספה לתוכנית'); add.type='submit';
    form.append(status,add,button('ביטול ללא שינוי',returnFromPlacement));
    var lineage=window.TravelMateCloud?.currentSessionLease?.()?.lineage;
    const fromSaved=placementOrigin==='12';
    var version=renderVersion, saving=false, editScope=window.TravelMatePlanner?.candidateAdmission ? window.TravelMatePlanner.context() : null;
    function stillEditing() { return !disposed && screen==='65' && version===renderVersion && form.isConnected; }
    form.addEventListener('submit',async function(event) {
      event.preventDefault();
      if (!stillEditing() || saving) return;
      if (!same(c,context())) {
        var readOwner=window.TravelMateNext25Source?.snapshot();
        if (!context() && readOwner && window.TravelMatePlanner?.candidateAdmission &&
            readOwner.userId===c.userId && readOwner.ownerId===c.ownerId && readOwner.tripId===c.tripId &&
            readOwner.epoch===c.epoch && window.TravelMateCloud?.currentUserId?.()===c.userId &&
            window.TravelMateCloud?.currentIdentityGeneration?.()===c.generation &&
            new URLSearchParams(location.search).get('id')===c.tripId) {
          status.textContent='לא ניתן לאמת הרשאת כתיבה. הטיוטה נשמרת בטופס.'; return;
        }
        dispose();return;
      }
      var draft=Object.fromEntries(new FormData(form)), title=draft.title.trim();
      if (!title) { status.textContent='יש להזין שם פעילות'; return; }
      var lockedFields=[...form.querySelectorAll('input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')];
      lockedFields.forEach(node=>{node.disabled=true;});
      saving=true; add.setAttribute('aria-disabled','true'); form.setAttribute('aria-busy','true');
      try {
        if (!stillEditing()) return;
        var current=context();
        if (!same(c,current)) { dispose(); return; }
        var planner=window.TravelMatePlanner, placeId=String(place.id);
        var fields={title,date:draft.date,time:draft.time,duration:Number(draft.duration),locationName:draft.place.trim()};
        var guard=itemGuard(c);
        var view={key:form,placeId,current:()=>{
          var latest=context();
          return stillEditing() && guard() && places(latest).some(item=>String(item.id)===placeId);
        },
          status:state=>{status.textContent=state==='SYNCING'?'נשמר מקומית. ממתין לסנכרון.':'שומר את הפעילות…';}};
        if (!view.current()) throw Error('PLACE_OR_PLAN_UNAVAILABLE');
        var receipt, writeScope=c, writePlace=place, writeLink=link;
        var cloud=window.TravelMateCloud;
        if ((editing || !planner?.candidateAdmission) && c.trip.cloudRevision!=null && cloud?.refreshOwnedItineraryProjection) {
          var route=location.href;
          var ownerCurrent=()=>view.current() && route===location.href && cloud===window.TravelMateCloud &&
            cloud.currentSessionLease?.()?.lineage===lineage;
          if (!lineage || !ownerCurrent() ||
              !await cloud.refreshOwnedItineraryProjection(c.trip,ownerCurrent,true) || !ownerCurrent())
            throw Error('PLACE_RELATION_UNAVAILABLE');
          writeScope=context();
          writePlace=uniquePlace(writeScope,placeId);
          if (!writePlace || writeScope.trip.cloudRevision!==c.trip.cloudRevision ||
              writeScope.trip.cloudUpdatedAt!==c.trip.cloudUpdatedAt ||
              !Object.keys(place).every(key=>sameRecord(place[key],writePlace[key])))throw Error('PLACE_CHANGED');
          writeLink=relationship(writeScope.trip,writePlace);
          if (writeLink.protected || Boolean(writeLink.activity)!==editing ||
              (editing && !Object.keys(link.activity).every(key=>sameRecord(link.activity[key],writeLink.activity[key]))))
            throw Error('PLACE_CHANGED');
        }
        if (editing) {
          receipt=await editPlaceTime(writeScope,writePlace,writeLink.activity,fields.time,view.current,lineage,fromSaved);
        } else if (planner?.candidateAdmission) {
          var scope=planner.context();
          if (!scope || String(scope.trip.id)!==c.tripId || String(scope.trip.ownerId)!==c.ownerId ||
              scope.userId!==c.userId || scope.generation!==c.generation || scope.epoch!==c.epoch)
            throw Error('PLACE_OR_PLAN_UNAVAILABLE');
          if (!editScope) editScope=scope;
          receipt=await planner.commitActivity(editScope,null,fields,view);
        } else {
          receipt=await createPlaceSchedule(writeScope,writePlace,fields,view.current,lineage);
        }
        if (!view.current()) return;
        if (!receipt || receipt.tripId!==c.tripId || !receipt.activityId || (!editing && planner?.candidateAdmission && !receipt.mutationId))
          throw Error('ACTIVITY_UNCONFIRMED');
        returnFromPlacement();
        if((editing ? receipt.changed : !planner?.candidateAdmission) && same(c,context()))
          window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:c.tripId,
          activityId:receipt.activityId,source:'places',action:editing?'updated':'created'});
        announce(editing && !receipt.changed ? 'השעה לא השתנתה.' : receipt.recovered ? 'לא התקבל אישור תשובה. השיבוץ אומת בנתוני הטיול המקומיים.'
          : receipt.remote==='CONFIRMED' ? 'השיבוץ נשמר וסונכרן.' : 'השיבוץ נשמר בתוכנית המקומית.');
        if (receipt.undo) offerPlacementUndo(receipt,c,link.activity?'ביטול עדכון השיבוץ':'ביטול ההוספה');
      } catch (error) {
        if (stillEditing() && same(c,context())) status.textContent=
          ['TRIP_CONFLICT','STALE_VERSION','SUPERSEDED_OR_BLOCKED','REBASE_REQUIRED','PLACE_CHANGED'].includes(error.message)
          ? 'התנגשות בנתוני הטיול או השיבוץ. השינוי לא נשמר והטיוטה נשארה בטופס.'
          : error.message==='PLACE_RELATION_UNAVAILABLE' ? 'לא ניתן לאמת את השיבוץ הקיים. לא נוצרה פעילות והטיוטה נשארה בטופס.'
          : error.message==='PENDING_DRAFT' ? 'קיימת פעילות דומה שממתינה לסנכרון. הטיוטה נשמרת בטופס.'
          : error.message==='ACTIVITY_LOCAL_PENDING' ? 'נשמר מקומית. הסנכרון טרם אושר; אפשר לנסות שוב.'
          : error.message==='ACTIVITY_UNCONFIRMED' ? 'לא ניתן לאמת אם הפעילות נשמרה. הטיוטה נשמרה בטופס.'
          : 'הפעילות לא נשמרה. בדקו את הפרטים ונסו שוב.';
      } finally {
        lockedFields.forEach(node=>{node.disabled=false;});
        if (stillEditing()) { saving=false; add.removeAttribute('aria-disabled'); form.removeAttribute('aria-busy'); }
      }
    });
    body.append(form,el('p','p40-note','אופן הגעה והערה זמינים רק בכלים התומכים בשמירתם.'));
  }
  function offerPlacementUndo(receipt, scope, label, focusKey) {
    var status = root?.querySelector('[data-p40-status]');
    if (!status) return;
    var opener = document.activeElement, key=focusKey || opener?.dataset.p40Key;
    var guard=itemGuard(scope);
    var undo = button(label, async function () {
      function current() { return guard() && undo.isConnected; }
      if (undo.disabled || !current()) return;
      undo.disabled = true;
      try {
        await receipt.undo(current);
        if (!guard()) return;
        undo.remove();
        renderResults();
        var replacement=Array.from(root.querySelectorAll('[data-p40-key]')).find(node=>node.dataset.p40Key===key);
        var nextFocus=!focusKey && opener?.isConnected && root.contains(opener) ? opener : replacement || root.querySelector('h1');
        nextFocus?.focus();
        announce('השינוי בוטל.');
      } catch (error) {
        if (!current()) return;
        undo.disabled = false;
        announce(focusKey?'לא ניתן לבטל את השינוי. לא נשמר ביטול.':'לא ניתן לבטל את ההוספה. בדקו את הפעילות בתוכנית.');
      }
    });
    status.after(undo);
    return undo;
  }
  function returnFromPlacement() {
    if (!root || screen!=='65') return;
    var c=context();
    if (identity && !same(identity,c)) { dispose(); return; }
    const id=selectedId, origin=placementOrigin, key=placementOpenerKey;
    open(origin,null,id);
    placementControl(key)?.focus({preventScroll:true});
  }

  function momentary(body,c) {
    body.append(header('המלצות והעדפות רגעיות','בחירה לפעם הזו בלבד','tower.jpg'));
    var card=el('section','p40-card'), choices=el('div','p40-categories'), mood='all';
    card.append(el('h2','','מה מתאים לך עכשיו?'));
    choices.setAttribute('role','group'); choices.setAttribute('aria-label','סוג הצעה');
    [['all','רגוע'],['attractions','תרבות'],['parks','טבע'],['restaurants','אוכל']].forEach(function(pair) {
      var choice=button(pair[1],function(){
        mood=pair[0];
        Array.from(choices.children).forEach(node=>node.setAttribute('aria-pressed',String(node===choice)));
      },'p40-chip');
      choice.setAttribute('aria-pressed',String(mood===pair[0])); choices.append(choice);
    });
    card.append(choices,el('p','p40-note','הבחירה משפיעה על תוצאות מקומיות בלבד ואינה נשמרת כהעדפה.'));
    var options=el('section','p40-card');
    options.append(el('h2','','אפשרויות'),routeButton('זמן פנוי','55','clock'),
      el('p','p40-note','זמני נסיעה ומזג אוויר בזמן אמת אינם חלק מהחיפוש המקומי.'));
    var apply=button('הצג הצעות',function(){
      if (!c || !same(c,context())) return;
      chooseLocalCategory(mood); query='';
      open('13');
      announce('מוצגים מקומות שמורים לפי הבחירה.');
    },'p40-primary','wand-magic-sparkles');
    apply.disabled=!c;
    body.append(card,options,apply);
  }
  function freeTime(body,c) {
    body.append(header('זמן פנוי / הצעת פעילות','לפי הפעילויות השמורות בטיול','tower.jpg'));
    body.addEventListener('focusin', function (event) {
      if (!event.target.matches('button:focus-visible') || event.target.closest('.p40-header')) return;
      var dock = document.querySelector('[data-v121-dock]');
      if (!dock?.getClientRects().length) return;
      var bottom = dock.getBoundingClientRect().top, orb = dock.querySelector('.ai-orb');
      if (orb?.getClientRects().length) bottom = Math.min(bottom, orb.getBoundingClientRect().top);
      var overlap = event.target.getBoundingClientRect().bottom + 6 - bottom;
      if (overlap > 0) document.scrollingElement?.scrollBy({top:Math.ceil(overlap),behavior:'instant'});
    });
    var plannedDay=planFreeTime && same(planFreeTime.scope,c) ? planFreeTime.day : null;
    var day = plannedDay || window.TravelMateToday?.localDateKey(new Date());
    if (!day || c && (day<c.trip.start || day>c.trip.end)) day=c?.trip.start;
    var plan=window.TravelMateActivityPresentation;
    var gaps=c&&day?plan?.freeTimeWindows(c.trip,day):[];
    var card=el('section','p40-card');
    card.append(el('h2','','חלון פנוי בתוכנית'));
    if (gaps?.length) {
      gaps.forEach(function(gap){
        var times=gap.startTime+'–'+gap.endTime;
        var gapTime=button(times,function(control){
          if(screen!=='55'||!control.isConnected||!same(c,context()))return;
          if(!planFreeTime)planFreeTime={scope:c,day:day,returnToPlan:function(selection){
            if(selection)plan.returnToFreeTimeDraft(c,selection);
          }};
          closeSub(true,false,gap);
        },'p40-button p40-free-time');
        gapTime.dataset.p40FreeWindow='';
        gapTime.setAttribute('aria-label','פתיחת טיוטת פעילות בחלון '+times);
        gapTime.dir='ltr';
        card.append(gapTime);
      });
      var dateLabel = el('p',''), date = new Date(day+'T00:00:00Z');
      if (Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day) {
        var time = el('time','',new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date));
        time.dateTime = day; dateLabel.append(time);
      } else dateLabel.textContent = day;
      card.append(dateLabel);
    } else card.append(el('p','','אין חלון פנוי מאומת להצגה כרגע.'));
    body.append(card);
    var ideas=el('section','p40-free-ideas');
    ideas.append(el('h2','','מקומות מהטיול'));
    var local=places(c).slice(0,3);
    local.forEach(function(place) {
      var item=button('',function(node){open('11',node,place.id);},'p40-free-place');
      var copy=el('span','p40-free-copy');copy.append(el('strong','',place.name),el('small','',label(place)),el('span','p40-free-detail','פרטי המקום'));
      item.append(media(place),copy);ideas.append(item);
    });
    if (!local.length) ideas.append(el('p','','אין מקומות שמורים להצעה.'));
    body.append(ideas,button('בדוק בתוכנית',function(){
      if(planFreeTime)closeSub(true);
      else window.TravelMateHistory.navigate('plan');
    },'p40-primary','calendar-days'),
      routeButton('העדפות רגעיות','60','wand-magic-sparkles'),
      el('p','p40-note','הצעות אינן מבטיחות שעות פתיחה או זמני הגעה. לא נוספה פעילות.'));
  }
  function destinationInfo(body,c) {
    var destination = c ? [c.trip.city,c.trip.country].filter(Boolean).join(' · ') : '';
    body.append(header('מידע יעד וסקירת העיר',destination || 'היעד אינו זמין','temple.jpg'));
    var card = el('section','p40-card p40-destination');
    body.append(el('h2','p40-destination-heading','כדאי לדעת'));
    var general = el('details');
    var generalHeading=el('summary','p40-info-row');
    var generalCopy=el('span','p40-info-copy');generalCopy.append(el('strong','','מידע כללי'),el('small','','פרטי היעד שנשמרו בטיול'));
    generalHeading.append(icon('circle-info'),generalCopy,icon('chevron-left'));
    general.append(generalHeading,
      el('p','',destination ? 'יעד הטיול: '+destination : 'אין פרטי יעד בהקשר הנוכחי.'),
      el('p','p40-note','מידע עדכני על תחבורה, מנהגים ושעות פתיחה אינו זמין.'));
    card.append(general);
    [['מזג אוויר','אין תחזית ליעד במסך זה','sun'],['תחבורה מקומית','שירות התחבורה החיה אינו זמין','bus']].forEach(function(pair) {
      var control = el('button','p40-info-row');
      control.type='button'; control.disabled=true; control.title=pair[1];control.setAttribute('aria-label',pair[0]+' — לא זמין');
      var copy=el('span','p40-info-copy');copy.append(el('strong','',pair[0]),el('small','',pair[1]));
      control.append(icon(pair[2]),copy,icon('chevron-left'));card.append(control);
    });
    body.append(card);
    var saved = el('section','p40-destination-saved');
    var savedHeading = el('h2','','מקומות שנשמרו ליעד');
    savedHeading.id = 'p40-destination-saved-heading';
    saved.setAttribute('aria-labelledby',savedHeading.id);
    saved.append(savedHeading);
    var local = places(c).slice(0,3);
    if (local.length) {
      var grid = el('div','p40-destination-grid');
      local.forEach(function(place) {
        var item = button('',function(node){open('11',node,place.id);},'p40-destination-place');
        item.dataset.p40Key = 'destination-detail:'+place.id;
        var photo = media(place);
        photo.setAttribute('aria-hidden','true');
        item.append(photo,el('span','p40-destination-place-name',place.name));
        grid.append(item);
      });
      saved.append(grid);
    } else {
      saved.append(el('p','p40-note','אין מקומות שמורים להצגה.'));
    }
    var actions=el('div','p40-destination-actions');
    actions.append(button('מקומות ביעד',function(){closeSub(true);},'p40-button','location-dot'),routeButton('טיולי יום','54','mountain-sun'));
    body.append(saved,actions);
  }
  function directions(body,c) {
    var place=uniquePlace(c,selectedId);
    var top=header('מסלול והגעה למקום','המידע שנשמר על היעד','tower.jpg');
    if (draftPicker) top.querySelector('.p40-hero-back').setAttribute('aria-label','חזרה לפרטי הפעילות');
    body.append(top);
    if (!place) {body.append(el('p','p40-note','המקום אינו זמין בטיול הנוכחי.'));return;}
    var info=el('section','p40-card p40-directions');
    info.append(el('h2','',place.name),el('p','',place.address||'כתובת לא נשמרה'));
    var mapCard=el('section','p40-card p40-map-message');
    mapCard.append(icon('map'),el('h2','','מפת היעד'),el('p','',draftPicker?'לא התקבלו נתוני מיקום או מסלול חי.':'לא התקבלו נתוני מיקום או מסלול חי. אפשר לפתוח את מסך המפה של הטיול.'));
    if (!draftPicker) mapCard.append(routeButton('מפה מלאה','10','map'));
    var options=el('section','p40-card p40-directions');
    options.append(el('h2','','אפשרויות הגעה'));
    [['הליכה','person-walking'],['תחבורה ציבורית','bus'],['מונית או רכב','car']].forEach(function(pair){
      options.append(sourceRow(pair[0],'זמן הגעה אינו זמין',pair[1]));
    });
    var unavailable=el('button','p40-button','ניווט חי — לא זמין');unavailable.type='button';unavailable.disabled=true;
    body.append(info,mapCard,options,unavailable);
  }
  function dayTrips(body,c) {
    body.append(header('טיולי יום ואטרקציות','רעיונות מתוך מקומות שנשמרו לטיול','temple.jpg'));
    var card = el('section','p40-card p40-destination');
    card.append(el('h2','','רעיונות לסביבה'));
    places(c).forEach(function(place) {
      var row = el('article','p40-outing');
      var copy=el('div','p40-outing-copy'), actions=el('div','p40-outing-actions');
      copy.append(el('h3','',place.name),el('p','',label(place)));
      var details=button('פרטים',function(node){open('11',node,place.id);},'p40-button','circle-info');
      details.dataset.p40Key='outing-detail:'+place.id;
      details.setAttribute('aria-label','פרטים על '+place.name);
      var schedule=button('שיבוץ בתוכנית',function(node){void openPlacement(c,place.id,node,'54');},'p40-button','calendar-plus');
      schedule.dataset.p40Key='outing-schedule:'+place.id;
      schedule.setAttribute('aria-label','שבץ את '+place.name);
      actions.append(details,schedule);row.append(media(place),copy,actions);
      card.append(row);
    });
    if (!places(c).length) card.append(el('p','','אין מקומות שמורים לשיבוץ.'));
    body.append(card,el('p','p40-note','אין מידע מאומת על זמני נסיעה, מחירים או זמינות. אפשר לשבץ מקום שמור בתוכנית.'));
  }
  function mountHeader(slot) {
    var ownedRoot = root, version = renderVersion, admitted = identity;
    var mount = window.TravelMateAppShell?.mountTripHeader;
    if (!mount) return function () {};
    var release = function () {};
    if (!document.querySelector('#travelmate-ai-panel:not([hidden])')) release = mount(slot);
    var visibleDialog = null, retired = false, previousInert = ownedRoot.inert;
    function currentHeader() {
      return !retired && !disposed && root === ownedRoot && version === renderVersion &&
        slot.isConnected && (!admitted || same(admitted, context()));
    }
    function syncDialog() {
      if (!currentHeader()) return;
      var profile = slot.querySelector('[data-trip-profile-avatar]'), bell = slot.querySelector('.trip-notification-mobile');
      // The leased controls can arrive separately. Keep DOM order aligned with the RTL row.
      if (profile && bell && profile.nextElementSibling === bell) slot.insertBefore(bell,profile);
      var next = document.querySelector('body > :is(.trip-notification-panel,[data-security-dialog],.pf40,#travelmate-ai-panel):not([hidden]):not([inert])');
      ownedRoot.inert = previousInert || Boolean(next);
      if (visibleDialog && !next && !ownedRoot.contains(document.activeElement)) {
        var selector = visibleDialog.matches('.trip-notification-panel') ? '.trip-notification-mobile' : '[data-trip-profile-avatar]';
        var opener = visibleDialog.id === 'travelmate-ai-panel' ? (ownedRoot.querySelector('.ai-orb') || document.querySelector('[data-v121-dock] .ai-orb')) : slot.querySelector(selector);
        if (opener && !opener.hidden) opener.focus({preventScroll:true});
      }
      visibleDialog = next;
    }
    function restoreHeader() {
      if (currentHeader() && !slot.querySelector('[data-trip-profile-avatar]')) { release(); release=mount(slot); }
    }
    window.addEventListener('travelmate:mate-dock-returned',restoreHeader);
    var observer = new MutationObserver(syncDialog);
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
    syncDialog();
    return function () {
      if (retired) return;
      retired = true; observer.disconnect(); window.removeEventListener('travelmate:mate-dock-returned',restoreHeader); ownedRoot.inert = previousInert; release();
    };
  }
  // Unmounting Places does not make a previously authenticated document a
  // cold start. Keep only the first opaque lineage across visits, never a grant.
  var releaseAccount=null, firstLineage=window.TravelMateCloud?.currentSessionLease?.()?.lineage;
  if(!firstLineage){
    var stopFirst=window.TravelMateCloud?.onSessionLeaseChange?.(function(){
      firstLineage=window.TravelMateCloud?.currentSessionLease?.()?.lineage;
      if(firstLineage)stopFirst?.();
    });
  }
  function retireAccount() { accountRetired=true; dispose(); }
  function watchPlacesOwner() {
    if(releaseAccount || !identity || !root || disposed)return;
    const cloud=window.TravelMateCloud, actor=identity.userId, generation=identity.generation;
    if(!cloud)return;
    let timer;
    // A tab can lose its active partition without a local SDK notification.
    // A storage event can retire a view, never authorize one.
    function peer(e) {
      if(!e.isTrusted || releaseAccount!==stop)return;
      try{
        if(e.storageArea===localStorage && (e.key===null ||
           cloud.cacheChangeType?.(e.key)==='account' &&
           (e.newValue!==actor || cloud.currentUserId?.()!==actor)))retireAccount();
      }catch(_){retireAccount();}
    }
    function check(){
      if(releaseAccount!==stop)return;
      clearTimeout(timer);
      const lease=cloud.currentSessionLease?.();
      if(!firstLineage && !lease)return; // Cached itinerary before first SDK bootstrap.
      if(!firstLineage)firstLineage=lease.lineage;
      if(window.TravelMateCloud!==cloud || !lease?.lineage || lease.lineage!==firstLineage ||
         lease.actor!==actor || lease.generation!==generation || !(lease.expiresAt>Date.now()))return retireAccount();
      timer=setTimeout(check,Math.min(lease.expiresAt-Date.now(),2147483647));
    }
    function stop(){
      releaseAccount=null;
      clearTimeout(timer); unsubscribe?.(); window.removeEventListener('storage',peer);
    }
    const unsubscribe=cloud.onSessionLeaseChange?.(check);
    releaseAccount=stop;
    window.addEventListener('storage',peer);
    check();
  }
  function render(restoredResults) {
    if (!root || disposed) return;
    var c = context(); if (identity && !same(identity,c)) { dispose(); return; }
    if (!identity && c) identity = c;
    watchPlacesOwner(); if(disposed)return;
    if(releaseHeader){releaseHeader();releaseHeader=null;}
    cancelProviderSearch?.();
    calendarView?.abort();
    calendarRows?.abort();
    calendarView=new AbortController();
    renderVersion += 1; root.replaceChildren(); root.dataset.waveScreen = screen; document.body.dataset.places40Screen=screen;
    var body = el('div','p40-body'); if(screen==='10'&&mapResults){root.dataset.p40MapResults='';document.body.dataset.places40MapResults='';}
    else{delete root.dataset.p40MapResults;delete document.body.dataset.places40MapResults;}
    root.append(body);
    if (screen === '08') hub(body,c); else if (screen === '09') permission(body); else if (screen === '10') fullMap(body,c); else if (screen === '11') details(body,c,calendarView.signal); else if (screen === '12') saved(body); else if (screen === '64') filters(body,c); else if (screen === '65') placement(body,c); else if (screen === '60') momentary(body,c); else if (screen === '52') destinationInfo(body,c); else if (screen === '53') directions(body,c); else if (screen === '54') dayTrips(body,c); else if (screen === '55') freeTime(body,c); else chooser(body,c,restoredResults);
    var headerSlot=root.querySelector('[data-v121-profile-tools]');
    if (headerSlot && !draftPicker) {
      releaseHeader = mountHeader(headerSlot);
      if (!['08','09','10','11','12','13','56'].includes(screen)) {
        var savedShortcut = routeButton('מקומות שמורים','12','bookmark','p40-button p40-saved-shortcut');
        savedShortcut.dataset.p40Key = 'profile-header-saved';
        body.append(savedShortcut);
      }
    }
    var status = el('p','p40-status'); status.id = 'p40-status'; status.dataset.p40Status = ''; status.setAttribute('role','status'); status.setAttribute('aria-live','polite'); status.setAttribute('aria-atomic','true'); var sourceSection=body.querySelector('[data-p40-source-section]'); if(sourceSection) {status.classList.add('p40-source-notice');sourceSection.append(status);} else root.append(status); renderResults();
  }
  function restoreOrb() { var orb = document.querySelector('.ai-orb'), host = document.querySelector('[data-v121-orb-host]'); if (orb && host && document.body.dataset.tripView === 'places') host.appendChild(orb); }
  window.addEventListener('offline',function(){
    if(providerDetail?.locationSearch)providerDetail.locationExpired=true;
  });
  function mount() {
    if (disposed || document.body.dataset.tripView !== 'places') return;
    var owner = document.getElementById('places'); if (!owner) return;
    owner.querySelector('.p40-retired')?.remove();
    if (!root) { identity = context(); root = el('section','p40'); root.dir = 'rtl'; root.setAttribute('aria-label','מקומות בטיול'); owner.prepend(root); document.body.dataset.places40 = 'active'; render(); if (lastEntry && root) root.querySelector('h1')?.focus(); }
    restoreOrb();void consumeHomeNearby();
  }
  function reset() { homeNearby=null;planFreeTime=null; screen = '08'; selectedId = null; invoker = null; hubScrollTop = 0; savedDetailOpener = null; providerDetail = null; identity = null; query = ''; category = 'all'; savedMode = 'all'; sortOrder = 'original'; radius = 250; mapZoom=1;mapLabels=true;mapSelection=null; mapCategories.clear(); mapFiltersChosen=false; mapResults=false; }
  function unmount(restore) {
    releaseAccount?.();
    cancelProviderSearch?.();
    calendarView?.abort(); calendarView=null;
    calendarRows?.abort(); calendarRows=null;
    if (draftPicker && draftPicker.editor) draftPicker.editor.inert=draftPicker.inert;
    draftPicker = null;
    var hadOverlay = overlay; overlay = false;
    if(releaseHeader){releaseHeader();releaseHeader=null;}
    if (root) { root.replaceChildren(); root.remove(); root = null; }
    delete document.body.dataset.places40; delete document.body.dataset.places40Screen; delete document.body.dataset.places40MapResults; reset();
    if (hadOverlay && window.TravelMateHistory) window.TravelMateHistory.closeOverlay('places40');
    if (restore && lastEntry && lastEntry.isConnected) lastEntry.focus();
  }
  function dispose() {
    disposed = true; unmount(false); lastEntry = null;
    // Keep the canonical legacy children concealed even during identity teardown.
    var owner = document.getElementById('places');
    if (owner && !owner.querySelector('.p40-retired')) { var notice = el('p','p40-retired','הקשר הטיול השתנה. המקומות אינם זמינים כעת.'); notice.setAttribute('role','status'); owner.prepend(notice); }
    document.body.dataset.places40 = 'retired';
  }
  function update() {
    if (disposed) return;
    if (draftPicker) {
      if (!same(identity,context())) dispose(); else renderResults();
      return;
    }
    if (document.body.dataset.tripView !== 'places') { if (root) unmount(false); return; }
    if (!root) { mount(); return; }
    var c = context(); if (identity && !same(identity,c)) { dispose(); return; }
    if (!identity && c) identity = c;
    watchPlacesOwner(); if(disposed)return;
    void consumeHomeNearby();
    if (screen==='65' &&
        root.querySelector('.p40-placement-form') && places(c).some(p=>String(p.id)===selectedId)) return;
    var focused = document.activeElement, key = focused && focused.dataset.p40Key;
    // Input edits are retained while owner events update just the result list.
    if (screen === '11' || (!focused || !root.contains(focused))) render(); else renderResults();
    if (key) Array.from(root?.querySelectorAll('[data-p40-key]') || []).find(function(n){return n.dataset.p40Key === key;})?.focus();
  }
  function openActivityPlace(trigger, signal, select, placeId) {
    var owner=context(), navigation=window.TravelMateHistory;
    if (disposed || root || !owner || !trigger?.isConnected || signal.aborted || !navigation?.pushOverlayDetail) return false;
    function dismiss(restore) {
      if (!draftPicker || draftPicker.trigger!==trigger) return;
      var dialog=root;
      dialog.close(); unmount(false);
      if (restore && !signal.aborted && trigger.isConnected && same(owner,context())) trigger.focus();
    }
    function display(open) {
      if (!open) { dismiss(true); return !signal.aborted; }
      if (disposed || root || signal.aborted || !trigger.isConnected || !same(owner,context())) return false;
      if (placeId && !uniquePlace(context(),placeId)) return false;
      var editor=trigger.closest('.v121-activity-page');
      if (!editor) return false;
      draftPicker={trigger:trigger,select:select,editor:editor,inert:editor.inert};
      editor.inert=true;
      identity=owner;screen=placeId?'53':'12';selectedId=placeId||null;
      root=el('dialog','p40');root.dir='rtl';
      root.setAttribute('aria-label',placeId?'דרכי הגעה לפעילות':'בחירת מקום שמור לפעילות');
      root.style.cssText='width:min(100%,42rem);max-height:90dvh;overflow:auto;border:0;padding:0';
      root.addEventListener('cancel',function(event){event.preventDefault();history.back();});
      document.body.append(root);render();if(disposed || !root)return false;root.showModal();
      root.querySelector('h1').focus();
      return true;
    }
    var opened=navigation.pushOverlayDetail('wave-activity',display);
    if (opened) signal.addEventListener('abort',function(){dismiss(false);},{once:true});
    return opened;
  }
  function openSavedPicker(trigger, select, signal) {
    if (typeof select!=='function') return false;
    return openActivityPlace(trigger,signal,select,null);
  }
  function freeTimePlanOwner(scope, day) {
    var owner=context();
    if(!owner || disposed || !window.TravelMateHistory || document.body.dataset.tripView!=='plan' ||
       !scope?.trip || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day<owner.trip.start || day>owner.trip.end ||
       String(scope.trip.id)!==owner.tripId || String(scope.trip.ownerId)!==owner.ownerId ||
       scope.userId!==owner.userId || scope.generation!==owner.generation || scope.epoch!==owner.epoch)return null;
    return owner;
  }
  function openFreeTimeFromPlan(scope, day, trigger, returnToPlan) {
    var owner=freeTimePlanOwner(scope,day), navigation=window.TravelMateHistory;
    if(!owner || root || !trigger?.isConnected || typeof returnToPlan!=='function')return;
    var controller=new AbortController(), timer=setTimeout(finish,2500);
    function finish(){clearTimeout(timer);controller.abort();}
    function show(){
      if(controller.signal.aborted || document.body.dataset.tripView!=='places' || !root)return;
      finish();
      if(!same(owner,context()))return;
      planFreeTime={scope:owner,day,returnToPlan};
      open('55');
    }
    window.addEventListener('travelmate:viewchange',show,{signal:controller.signal});
    window.addEventListener('travelmate:account-context-changed',finish,{once:true,signal:controller.signal});
    window.addEventListener('pagehide',finish,{once:true,signal:controller.signal});
    navigation.navigate('places');
    show();
  }
  function openActivityDirections(trigger, placeId, signal) {
    return typeof placeId==='string' && placeId.length>0 && openActivityPlace(trigger,signal,null,placeId);
  }
  document.addEventListener('click',function(e){if (disposed) return; var n = e.target.closest('[data-v121-view="places"],.sidebar [data-view="places"],[data-overview-attention-link][href="#places"]'); if (n) lastEntry = n;},true);
  document.addEventListener('keydown',function(e){if (e.defaultPrevented || root?.inert || e.target?.closest?.('[data-security-dialog],.trip-notification-panel,#travelmate-ai-panel')) return; if (e.key === 'Escape' && root && screen !== '08') { e.preventDefault(); back(); }});
  window.addEventListener('travelmate:viewchange',update);
  window.addEventListener('travelmate:feature-ready',update);
  ['travelmate:planner-ready','travelmate:planner-rendered','travelmate:places-updated'].forEach(function(name){document.addEventListener(name,update);});
  window.addEventListener('travelmate:canonical-trip-replaced',function(){if (!disposed && root) {unmount(false); mount();}});
  window.addEventListener('travelmate:account-context-changed',retireAccount);
  window.addEventListener('pagehide',dispose);
  window.addEventListener('pageshow',function(e){if (e.persisted && !accountRetired) {disposed = false; reset(); mount();}});
  window.TravelMatePlaces40 = Object.freeze({mount:mount, update:update, dispose:dispose, open:open, canOpenFreeTimeFromPlan:function(scope,day){return Boolean(freeTimePlanOwner(scope,day));}, openFreeTimeFromPlan:openFreeTimeFromPlan, openSavedPicker:openSavedPicker, openActivityDirections:openActivityDirections, isAvailable:function(){return !disposed;}});
  document.dispatchEvent(new Event('travelmate:wave20-ready'));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true}); else mount();
})();
