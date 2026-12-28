(function () {
  'use strict';
  if (!document.body || document.body.dataset.screenId !== '06' || window.TravelMatePlaces40) return;
  // Presentation only. History owns routing; Next25Source owns admission and the
  // TripStore owns savedPlaces. Only explicit placement delegates a write to Plan.
  var root = null, identity = null, screen = '08', selectedId = null, invoker = null, hubScrollTop = 0;
  var disposed = false, accountRetired = false, renderVersion = 0, overlay = false, lastEntry = null, query = '', category = 'all', savedMode = 'all', sortOrder = 'original', radius = 250;
  var lastSavedPin = null;
  var mapZoom = 1, mapLabels = true, mapSelection = null, mapCategories = new Set(), mapResults = false, mapFilterOrigin = false;
  var placementOrigin = '11', placementOpenerKey = null, placementAdmission = null, savedDetailOpener = null, providerDetail = null, releaseHeader = null;
  var calendarView=null, calendarRows=null, refreshSavedMap=null;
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
  let providerFilter='';
  function searchKind(){
    if(screen!=='56'||!providerFilter)return category;
    if(providerFilter==='map')return mapCategories.size?'map:'+Array.from(mapCategories).join(','):'all';
    return providerFilter;
  }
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
      var trip = store.getRouteTrip ? store.getRouteTrip(admitted.tripId, admitted.ownerId, 'places') :
        JSON.parse(JSON.stringify(store.getTrip(admitted.tripId, admitted.ownerId)));
      if (!trip || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
          String(trip.id) !== String(admitted.tripId) || String(trip.ownerId) !== String(admitted.ownerId)) return null;
      const scope = {trip:trip, tripId:String(admitted.tripId), userId:String(admitted.userId), ownerId:String(admitted.ownerId), epoch:admitted.epoch, generation:window.TravelMateCloud?.currentIdentityGeneration?.()};
      // The scoped read filters a reduced itinerary before presentation.
      // Its link state remains unknown until the owner projection returns.
      const remote=trip.cloudRevision!=null || trip.cloudUpdatedAt || trip.syncStatus==='synced';
      scope.reduced=!!remote && cloud?.budgetProjectionState?.(scope.tripId,scope.userId,trip.cloudRevision)!=='available';
      return scope;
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
  function displayable(trip,p) {
    // A missing legacy key inherits the enclosing trip. An explicit null does not.
    return inTrip(trip,p) && (!Object.hasOwn(p,'tripId') || p.tripId!=null) &&
      (!Object.hasOwn(p,'ownerId') || p.ownerId!=null) && typeof p.name === 'string' && p.name.trim();
  }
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
  function leaveDraftPicker() {
    if (!draftPicker || draftPicker.leaving) return;
    draftPicker.leaving=true;
    history.back();
  }
  const savedParents=['10','12','13','52','54','55','56'];
  function back() {
    if (draftPicker) leaveDraftPicker();
    else if (providerDetail && screen==='64') leaveResultFilters(providerDetail);
    else if (providerDetail) history.back();
    else if (screen==='64' && (mapFilterOrigin || chooserFilterOrigin)) {
      open(mapFilterOrigin?'10':'13');
      root?.querySelector('[data-p40-key="screen-64"]')?.focus();
    }
    else if (screen === '65') returnFromPlacement();
    else if (screen === '53' && uniquePlace(context(),selectedId)) {
      open('11',null,selectedId);
      root?.querySelector('[data-p40-directions]')?.focus();
    }
    else if (planFreeTime && screen==='60') {
      open('55');
      (placementControl('screen-60') || root?.querySelector('.p40-hero-back'))?.focus();
    }
    else if (planFreeTime && !savedDetailOpener && ['11','53'].includes(screen)) open('55');
    else if (screen === '54') { open('52'); root?.querySelector('[data-p40-key="screen-54"]')?.focus(); }
    else if (['09','11','53','64'].includes(screen) && savedDetailOpener) {
      var entry = savedDetailOpener;
      if (entry.mapOrigin) {
        mapResults=entry.mapOrigin.results;
        selectedId=entry.mapOrigin.target;
      }
      open(entry.screen);
      if(root && screen===entry.screen){
        var target=placementControl(entry.key);
        if (!target && entry.mapOrigin && !mapResults)
          target=root.querySelector('.p40-saved-map .p40-button');
        if (target) target.focus();
        else if (['10','13','55','56'].includes(screen)) root.querySelector('.p40-hero-back')?.focus();
      }
    }
    else if (screen==='56' && homeNearby?.destination===window.navigation?.currentEntry?.key) history.back();
    else if (screen !== '08') closeSub(true);
    else if (window.TravelMateHistory) { window.TravelMateHistory.returnToOverview(); if (lastEntry && lastEntry.isConnected) lastEntry.focus(); }
    else announce('הניווט עדיין אינו זמין.');
  }
  function closeSub(restore, fromHistory, windowSelection) {
    lastSavedPin=null;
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
      restorePlaceFocus(opener,scrollTop);
    }
  }
  function placeFocusBottom(resultBox) {
    const dock=document.querySelector('[data-v121-dock]'), bounds=dock?.getBoundingClientRect();
    let edge=Math.min(window.innerHeight,bounds?.height ? bounds.top : window.innerHeight);
    const orb=resultBox && dock?.querySelector('.ai-orb')?.getBoundingClientRect();
    if (orb?.height && resultBox.left<orb.right && resultBox.right>orb.left) edge=Math.min(edge,orb.top);
    return edge;
  }
  function revealProviderKey(control) {
    // Wait for the result layout and keep any newer focus choice intact.
    requestAnimationFrame(()=>{
      if (!control.isConnected || control!==document.activeElement || !control.matches(':focus-visible')) return;
      const box=control.getBoundingClientRect(), edge=placeFocusBottom(box);
      const shift=box.top<4 ? Math.floor(box.top-4) : Math.max(0,Math.ceil(box.bottom+6-edge));
      if (shift) document.scrollingElement?.scrollBy({top:shift,behavior:'instant'});
    });
  }
  function restorePlaceFocus(opener,scrollTop) {
    const providerDetails = opener?.dataset?.p40ProviderDetails !== undefined;
    var scroller = document.scrollingElement;
    if (scroller && opener) {
      scroller.scrollTo({top:scrollTop,behavior:'instant'});
      var box = opener.getBoundingClientRect();
      var bottom = placeFocusBottom(providerDetails ? box : null);
      // Keep the saved position whenever the restored control clears the dock.
      var delta = box.top < 0 ? Math.floor(box.top) : Math.max(0,Math.ceil(box.bottom + 6 - bottom));
      if (delta) scroller.scrollTo({top:scroller.scrollTop + delta,behavior:'instant'});
    }
    opener?.focus({preventScroll:true});
    // History can shift the viewport after focus even when the row height is unchanged.
    if (providerDetails) revealProviderKey(opener);
  }
  function dismissSavedView() {
    var entry=window.history?.state;
    var nested=screen==='65' || screen==='53' ||
      (screen==='64' && (mapFilterOrigin || chooserFilterOrigin)) ||
      (['09','11','64'].includes(screen) && savedParents.includes(savedDetailOpener?.screen)) ||
      (screen==='60' && planFreeTime) ||
      (screen==='54' && invoker?.dataset.p40Key==='screen-52');
    // Route changes still hold their overlay marker. Only an actual Back
    // inside Places should take one step up through the saved-place path.
    if (!nested || draftPicker || providerDetail || !entry?.travelMateTrip ||
        entry.travelMateView!=='places' || entry.travelMateOverlay) {
      closeSub(true,true);
      return;
    }
    if (!same(identity,context())) { dispose(); return; }
    var mounted=root;
    back();
    // Dismissal clears the shared overlay registry. Re-arm exactly the
    // still-visible parent without placing private details in history.
    queueMicrotask(function(){
      if (disposed || !overlay || !root || root!==mounted || !root.isConnected ||
          document.body.dataset.tripView!=='places' || window.history.state?.travelMateOverlay) return;
      if (!same(identity,context())) { dispose(); return; }
      window.TravelMateHistory.pushOverlay('places40',dismissSavedView);
    });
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
  // Same civil-day bounds as Plan's planDates, including a shorter day count
  // while a changed range is being synchronized. No device-zone conversion.
  function admittedPlanDay(trip, day) {
    function civil(value) {
      if(typeof value!=='string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
      const stamp=Date.parse(value+'T12:00:00Z');
      return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10)===value ? stamp : NaN;
    }
    if(!trip || !['number','string'].includes(typeof trip.days) || !/^\d+$/.test(String(trip.days)))return false;
    const days=Number(trip.days), date=civil(day), index=(date-civil(trip.start))/86400000;
    return Number.isSafeInteger(days) && index>=0 && index<Math.min(days,60) &&
      (trip.end==null || date<=civil(trip.end));
  }
  // Choosing a local idea through 55 → 60 → 13 has the same day origin
  // as choosing it directly in 55. A standalone search has no Plan visit.
  function fromFreeDay(){
    return !!planFreeTime && ['55','13'].includes(savedDetailOpener?.screen);
  }
  async function openPlacement(scope, placeId, trigger, from) {
    const cloud=window.TravelMateCloud, route=location.href, lease=cloud?.currentSessionLease?.();
    const currentView=itemGuard(scope), key=trigger?.dataset.p40Key;
    const place=uniquePlace(scope,placeId), listState=JSON.stringify([query,category,savedMode,sortOrder]);
    const intent={version:placeViewVersion,trigger};
    const current=()=>placementAdmission===intent && currentView() &&
      listState===JSON.stringify([query,category,savedMode,sortOrder]) && !!placementControl(key) &&
      location.href===route && cloud===window.TravelMateCloud && cloud?.currentSessionLease?.()?.lineage===lease?.lineage;
    if(!place || !key || placementAdmission?.version===intent.version || placementControl(key)!==trigger)return;
    function moved(event){
      if(placementAdmission===intent && event.target!==placementControl(key)){
        placementAdmission=null;
        trigger.removeAttribute('aria-busy');
      }
    }
    placementAdmission=intent;
    document.addEventListener('focusin',moved,true);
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
          !Object.keys(place).every(field=>sameRecord(place[field],refreshed[field]))){
        announce('המקום או הטיול השתנו. בחרו שוב את המקום מהרשימה.');
        return;
      }
      if (from==='11' && fromFreeDay() &&
          !relationship(latest.trip,refreshed).scheduled &&
          (!same(planFreeTime.scope,latest) || !admittedPlanDay(latest.trip,planFreeTime.day))) {
        announce('התאריכים השתנו. חזרו לתוכנית ובחרו יום זמין.');return;
      }
      placementOrigin=from;
      placementOpenerKey=key;
      open('65',placementControl(key),placeId);
    }catch(error){if(current())announce('לא ניתן לאמת את השיבוץ. בדקו שהטיול זמין ונסו שוב.');}
    finally{
      document.removeEventListener('focusin',moved,true);
      if(placementAdmission===intent)placementAdmission=null;
      if(placementAdmission?.trigger!==trigger)trigger.removeAttribute('aria-busy');
    }
  }
  // A projected itinerary omits both link IDs. Do not interpret it as an unplaced visit.
  var savedRead=null, savedLinkStatus=null, pendingPlacementRead=null;
  const savedReadWarning='לא ניתן לאמת את השיבוצים כרגע. ייתכן שחלק מהמידע חסר.';
  // Local placement can return to 11/12 before its save finishes. The new
  // revision drops the old projection. A sync event can request a fresh read,
  // never prove which place and activity are linked.
  function followPlacementSync(scope,placeId,activityId){
    const pending=context(), trip=pending?.trip, cloud=window.TravelMateCloud;
    if(!same(scope,pending) || !['11','12'].includes(screen) || !activityId ||
       trip.syncStatus!=='pending' || !trip.syncMutationId || !cloud?.refreshOwnedItineraryProjection)return;
    const place=uniquePlace(pending,placeId), lineage=cloud.currentSessionLease?.()?.lineage;
    if(!place || relationship(trip,place).activity?.id!==activityId || !lineage)return;
    const guard=itemGuard(pending), route=location.href;
    pendingPlacementRead={version:placeViewVersion,check(){
      const latest=context(), row=latest?.trip;
      if(!same(pending,latest) || !guard() || route!==location.href || cloud!==window.TravelMateCloud ||
         cloud.currentSessionLease?.()?.lineage!==lineage){pendingPlacementRead=null;return;}
      if(row.syncStatus==='pending' && row.syncMutationId===trip.syncMutationId)return;
      pendingPlacementRead=null;
      if(row.syncStatus==='synced' && !row.syncMutationId && row.updatedAt===trip.updatedAt &&
         row.cloudRevision===(trip.cloudRevision||0)+1 && latest.reduced &&
         cloud.budgetProjectionState?.(latest.tripId,latest.userId,row.cloudRevision)==='unavailable')
        void refreshSavedLinks(latest,cloud);
    }};
  }
  // A direct return from a detail has no trigger to hold while the owner projection reloads.
  async function refreshSavedLinks(scope,cloud) {
    const guard=itemGuard(scope), route=location.href, lineage=cloud.currentSessionLease?.()?.lineage;
    const view=screen;
    const current=()=>guard() && screen===view && location.href===route && cloud===window.TravelMateCloud &&
      cloud.currentSessionLease?.()?.lineage===lineage;
    let confirmed=false;
    try {
      confirmed=!!lineage && current() && await cloud.refreshOwnedItineraryProjection(scope.trip,current,true);
    } catch (_) { /* An unavailable link is not an unscheduled place. */ }
    if(!current())return;
    const latest=context()?.trip;
    const verified=confirmed && latest && latest.cloudRevision===scope.trip.cloudRevision &&
      latest.cloudUpdatedAt===scope.trip.cloudUpdatedAt && latest.updatedAt===scope.trip.updatedAt &&
      latest.syncMutationId===scope.trip.syncMutationId &&
      cloud.budgetProjectionState(scope.tripId,scope.userId,latest.cloudRevision)==='available';
    // A successful read need not emit a second trip-change event.
    if(view==='11'){
      if(verified)refreshSavedSelection(root);
      return;
    }
    savedLinkStatus=verified ? null : 'unavailable';
    const key=root.contains(document.activeElement) && document.activeElement.dataset.p40Key;
    renderResults();
    if(key)placementControl(key)?.focus({preventScroll:true});
  }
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
      if(!confirmed && root && !disposed && (id!=='12' || savedLinkStatus))announce(savedReadWarning);
    }finally{
      if(savedRead===request){
        savedRead=null;
        request.refreshRows?.();
      }
      trigger.removeAttribute('aria-busy');
    }
  }
  function open(id, trigger, placeId, linksChecked) {
    if (disposed || !root || !titles[id]) return;
    if (!window.TravelMateHistory) { announce('הניווט עדיין נטען. נסו שוב בעוד רגע.'); return; }
    var c = context();
    if (identity && !same(identity,c)) { dispose(); return; }
    if (screen==='65' && root.querySelector('.p40-placement-form[aria-busy="true"]')) {
      announce('שמירת השיבוץ בתהליך. המתינו לסיום הפעולה לפני החזרה.');
      return;
    }
    if (id === '08') { closeSub(true); return; }
    if (['11','53','65'].includes(id) && !uniquePlace(c,placeId)) { announce('המקום אינו זמין בהקשר הטיול הנוכחי.'); return; }
    const cloud=window.TravelMateCloud;
    const needsLinks=!draftPicker && (id==='11'||id==='12') && c?.trip.cloudRevision!=null &&
      cloud?.refreshOwnedItineraryProjection && cloud.budgetProjectionState &&
      cloud.budgetProjectionState(c.tripId,c.userId,c.trip.cloudRevision)!=='available';
    if(!linksChecked && trigger?.isConnected && needsLinks) {
      void openWithLinks(c,id,trigger,placeId,cloud);return;
    }
    const sameResult=screen==='65' && placementOrigin==='11' && selectedId===String(placeId) &&
      ((savedDetailOpener?.screen==='55' && savedDetailOpener.key==='free-place-'+selectedId) ||
       (['10','13','56'].includes(savedDetailOpener?.screen) && savedDetailOpener.key==='place-'+selectedId));
    const returnHomeNearby=id==='56' && savedDetailOpener?.home;
    if (trigger && ((id==='11' && !sameResult) || (screen==='56' && ['09','64'].includes(id)))) {
      savedDetailOpener=savedParents.includes(screen) && trigger.dataset.p40Key ? {
        screen:screen,key:trigger.dataset.p40Key,
        // Back restores the original set. The separate map action on 11
        // still targets the chosen place, even when it came from this map.
        mapOrigin:screen==='10' && (mapResults || !reviewMap()) ? {target:selectedId,results:mapResults} : null,
        home:screen==='56' && !overlay && !!homeNearby && homeNearby.destination===window.navigation?.currentEntry?.key
      } : null;
    }
    else if (!['11','53','65'].includes(id)) savedDetailOpener = null;
    // Only commit navigation state once the selection and any pending read have settled.
    if(screen==='10' && id==='13' && mapFiltersChosen)providerFilter='map';
    var keepMapTarget=id==='10' && (screen==='11' || screen==='53' || (screen==='64' && mapFilterOrigin));
    mapFilterOrigin=id==='64' && screen==='10';
    chooserFilterOrigin=id==='64' && screen==='13';
    if(id!=='10' && !mapFilterOrigin)mapResults=false;
    else if(id==='10' && !mapFiltersChosen && category!=='all')mapCategories.add(category);
    if (!overlay) {
      invoker = trigger || document.activeElement;
      hubScrollTop = document.scrollingElement?.scrollTop || 0;
    }
    if(id!=='65'){placementOrigin='11';placementOpenerKey=null;}
    placeViewVersion++;
    if(!['10','11','53','64'].includes(id))lastSavedPin=null;
    screen = id;
    if (!keepMapTarget && !mapFilterOrigin) selectedId = ['11','53','65'].includes(id) ? String(placeId) : null;
    if(returnHomeNearby && overlay){
      // The direct Home route already owns 56. Only its child needs an overlay.
      overlay=false;
      invoker=null;
      window.TravelMateHistory.closeOverlay('places40');
    } else if (!overlay && window.TravelMateHistory) {
      overlay = true;
      window.TravelMateHistory.pushOverlay('places40',dismissSavedView);
    }
    savedLinkStatus=id==='12' && needsLinks && c.trip.syncStatus==='synced' ?
      (linksChecked?'unavailable':'pending') : null;
    render();
    document.scrollingElement?.scrollTo({top:0,behavior:'instant'});
    root.querySelector('h1')?.focus({preventScroll:true});
    if(savedLinkStatus==='pending')void refreshSavedLinks(c,cloud);
  }
  function openProviderDetails(scope, place, results, trigger) {
    var navigator = window.TravelMateHistory, owner = root;
    const origin=screen;
    if(!['08','56'].includes(origin))return;
    var detail = {place:place,locationSearch:results.locationSearch===true,results,scope,origin,
      center:publicMapCenter(scope.trip),lineage:window.TravelMateCloud?.currentSessionLease?.()?.lineage}, opener = trigger, scrollTop;
    var term = query.trim().toLocaleLowerCase(), kind = searchKind(), distance = radius;
    function current() {
      return !disposed && root === owner && owner.isConnected && !owner.inert &&
        document.body.dataset.tripView === 'places' && same(scope,context()) &&
        window.TravelMateCloud?.currentUserId?.() === scope.userId;
    }
    function dismiss() { overlay=false; display(false); }
    function display(show) {
      if (!current()) return false;
      // A browser Back from the result filter cancels just that edit. Reuse
      // the existing Places entry without putting results or queries in history.
      if (providerDetail===detail && screen==='64' && !show &&
          history.state?.travelMateTrip && history.state.travelMateView==='places') {
        leaveResultFilters(detail);
        queueMicrotask(()=>{
          if(!current() || providerDetail!==detail || screen!=='10')return;
          if(overlay)navigator.pushOverlayDetail('places40',display);
          else {overlay=true;navigator.pushOverlay('places40',dismiss);}
        });
        return true;
      }
      if (show) {
        if(providerDetail===detail && screen==='10')return true;
        if (screen !== origin || query.trim().toLocaleLowerCase() !== term || searchKind() !== kind || radius !== distance ||
            !owner.contains(opener) || !opener.getClientRects().length) return false;
        scrollTop = document.scrollingElement?.scrollTop || 0;
        detail.place=place;
        providerDetail = detail;
        screen = place ? '11' : '10';
        placeViewVersion++;
        render();
        document.scrollingElement?.scrollTo({top:0,behavior:'instant'});
        root.querySelector('h1')?.focus({preventScroll:true});
      } else {
        if (providerDetail !== detail) return screen === origin;
        providerDetail = null;
        screen = origin;
        placeViewVersion++;
        render(detail.locationExpired || !providerCurrent(detail.results.version,context()) ||
          (detail.locationSearch && window.navigator?.onLine===false) ? null : detail.results);
        var row = Array.from(root.querySelectorAll('[data-p40-provider-id]'))
          .find(node => node.dataset.p40ProviderId === detail.place?.sourceId);
        opener = row?.querySelector('[data-p40-provider-details]') || root.querySelector('[data-p40-full-results]');
        restorePlaceFocus(opener || root.querySelector('h1'),opener ? scrollTop : 0);
      }
      return true;
    }
    if (!navigator || !current()) return;
    if (overlay) {
      navigator.pushOverlayDetail('places40',display);
    } else if (display(true)) {
      overlay = true;
      navigator.pushOverlay('places40',dismiss);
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
    if(screen==='64' && (mapFilterOrigin||chooserFilterOrigin))labels['64']=mapFilterOrigin?'חזרה למפת המקומות':'חזרה לקטגוריה ולאזור';
    if(planFreeTime){labels['13']=labels['55']='חזרה לתוכנית';labels['60']='חזרה לזמן הפנוי';}
    if (providerDetail && ['10','11'].includes(screen)) labels[screen] = providerDetail.origin==='08'?'חזרה לתוצאות במקומות':'חזרה למקומות בסביבה';
    if(screen==='53' && !draftPicker && !uniquePlace(context(),selectedId))
      labels['53']=planFreeTime ? 'חזרה לזמן הפנוי' : null;
    if ((['09','11','64'].includes(screen) || (screen==='53' && !labels['53'])) && savedDetailOpener) labels[screen] = {
      '10':'חזרה למפת המקומות','12':'חזרה למקומות השמורים','13':'חזרה לקטגוריה ולאזור','52':'חזרה למידע על היעד','54':'חזרה לטיולי יום ואטרקציות','55':'חזרה לזמן הפנוי','56':'חזרה למקומות בסביבה'
    }[savedDetailOpener.screen];
    if(screen==='64' && providerDetail)labels['64']='חזרה למפת התוצאות';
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
  var mapFiltersChosen=false, chooserFilterOrigin=false;
  function chooseLocalCategory(key) {
    // A new explicit hub choice supersedes the map's previous multi-selection.
    category=key;providerFilter='';
    const provider=root?.querySelector('[data-p40-search-category]');if(provider)provider.value='';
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
  function matchesCategory(p,selected) {
    if(!selected)selected=screen==='10'?[...mapCategories]:category==='all'?[]:[category];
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
        references.length!==1 || linked[0]!==references[0] ||
        (linked[0].linkedHotelId!=null && String(linked[0].linkedHotelId)!==''))) ||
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
      const created=changes.find(row=>row.field==='activities' && row.before===null && row.after?.savedPlaceId!=null);
      let exactAck=null;
      if(created && undoBaseline?.syncStatus==='synced' && result?.syncMutationId){
        const snapshot=undoBaseline, route=location.href;
        const here=()=>stillCurrent() && route===location.href && cloud===window.TravelMateCloud &&
          cloud.currentSessionLease?.()?.lineage===placeLineage;
        const place=oneRecord(result,'savedPlaces',created.after.savedPlaceId);
        if(!place || !here() || snapshot.updatedAt!==result.updatedAt ||
           snapshot.cloudRevision!==(result.cloudRevision||0)+1 ||
           !await cloud.refreshOwnedItineraryProjection?.(snapshot,here,true) || !here())
          throw Error('PLACE_RELATION_UNAVAILABLE');
        exactAck=trip=>trip && trip.cloudUpdatedAt===snapshot.cloudUpdatedAt &&
          matchingPlacementAck(scope,result,trip,place,created.after);
        undoBaseline=context()?.trip;
        if(!exactAck(undoBaseline))throw Error('PLACE_CHANGED');
      }
      await savePlaceChanges(scope,stillCurrent,function(before){
        if(!matches(before) || (exactAck && !exactAck(before)))throw Error('PLACE_CHANGED');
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
    function verifyClaims(before,undo){
      const claimed=(before.savedPlaces||[]).some(row=>row?.linkedActivityId!=null &&
        String(row.linkedActivityId).trim()===activityId && (!undo || String(row.id)!==String(place.id)));
      const conflicts=(before.activities||[]).some(row=>row && (
        (String(row.id).trim()===activityId && (!undo || row.id!==activityId)) ||
        (undo && row.id!==activityId && [row.savedPlaceId,row.linkedHotelId].some(id=>id!=null && String(id).trim()===String(place.id).trim()))));
      if(claimed || conflicts)throw Error('PLACE_CHANGED');
    }
    return savePlaceChanges(scope,guard,function(before){
      verifyClaims(before,false);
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
    },lineage,before=>verifyClaims(before,true)).then(receipt=>({...receipt,activityId:uniquePlace(context(),place.id)?.linkedActivityId}));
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
        // Empty means the visit was deliberately disconnected. An absent
        // reference still belongs to legacy records with no unlink history.
        if (remove) activity.savedPlaceId='';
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
      if(!same(c,latest) || latest.reduced)return null;
      const row=uniquePlace(latest,p.id);
      if(!row)return null;
      const current=relationship(latest.trip,row);
      if(current.protected || !current.scheduled)return null;
      const api=window.TravelMateActivityPresentation;
      return api?.calendarRecord(current.activity?'activity':'place',latest.trip.id,current.scheduled);
    };
    var api=window.TravelMateActivityPresentation;
    if(!c.reduced && state.scheduled && !state.protected && api?.calendarRecord && api.singleCalendarControl){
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
  function linkReadStatus(c) {
    const initial=screen==='12' ? savedLinkStatus : null;
    const trip=c?.trip;
    if (!trip || (trip.cloudRevision==null && !trip.cloudUpdatedAt && trip.syncStatus!=='synced')) return initial;
    // Link IDs may be absent from a restricted view even when both records exist.
    const proof=window.TravelMateCloud?.budgetProjectionState?.(c.tripId,c.userId,trip.cloudRevision);
    // Never infer a link from the event itself. Only a current owner proof supersedes the initial denial.
    if (proof==='available') return null;
    return proof==='verifying' ? 'pending' : initial || 'unavailable';
  }
  function rowsFor(c,linkStatus) {
    return places(c).filter(function(p){
      if(screen!=='12' && !matchesCategory(p))return false;
      if(query.trim() && ![p.name,p.address,p.description,label(p)].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))return false;
      if(screen!=='12' || savedMode==='all')return true;
      if(linkStatus || !uniquePlace(c,p.id))return false;
      const link=relationship(c.trip,p);
      return !link.protected && (savedMode==='scheduled')===Boolean(link.scheduled);
    });
  }
  function sharedNames(items) {
    const seen=new Set(), shared=new Set();
    for (const item of items) {
      if (seen.has(item.name)) shared.add(item.name);
      seen.add(item.name);
    }
    return shared;
  }
  function row(p,c,signal,unverified,description) {
    var state=relationship(c.trip,p), scheduled=state.scheduled, ambiguous=!uniquePlace(c,p.id);
    var article = el('article','p40-place'); article.dataset.p40PlaceId = String(p.id);
    var rendered = JSON.stringify(p);
    var b = button('',function(n){
      var live=context(), latest=uniquePlace(live,p.id);
      if (!same(c,live) || !latest || JSON.stringify(latest)!==rendered) {
        announce('המקום השתנה. בחרו אותו שוב מהרשימה.');return;
      }
      if (draftPicker) {
        if (!draftPicker.leaving && draftPicker.select(latest)) leaveDraftPicker();
      } else open('11',n,p.id);
    },'p40-place-open'); b.dataset.p40Key = 'place-'+p.id;
    b.disabled=ambiguous;
    b.setAttribute('aria-label',(draftPicker?'בחירת ':'פרטי ')+p.name);
    var copy = el('span','p40-place-copy'); copy.append(el('strong','',p.name),el('small','',label(p)),el('small','',p.address || 'כתובת לא נשמרה'));
    if (description) {
      copy.lastChild.id=description;
      b.setAttribute('aria-describedby',description);
    }
    var rating = p.rating != null && p.rating !== '' ? 'דירוג שמור: '+String(p.rating)+(p.source ? ' · '+p.source : '') : 'אין דירוג מאומת';
    if(!unverified && (ambiguous || state.protected))unverified='unavailable';
    const badge=unverified ? (unverified==='pending'?'בודקים את השיבוץ…':'לא ניתן לאמת את השיבוץ') :
      scheduled ? 'בתוכנית · '+scheduled.date : 'שמור בלבד';
    copy.append(el('small','p40-rating',rating),el('span','p40-badge',badge));
    b.append(media(ambiguous ? null : p),copy);
    article.append(b);
    if (draftPicker || (screen==='12' && unverified)) return article;
    var saved = button('',function(control){changeSavedRow(c,p,true,control);},'p40-heart','heart');
    saved.disabled=ambiguous || state.protected || !window.TravelMateTripStore?.updateTrip;
    saved.dataset.p40Key='remove:'+p.id;
    if (description) saved.setAttribute('aria-describedby',description);
    saved.setAttribute('aria-label',p.name+' — הסרה מהמקומות השמורים'); saved.setAttribute('aria-pressed','true'); article.append(saved);
    if(screen==='12'){
      var placementLabel=state.activity?'עדכון שעת השיבוץ':scheduled?'שיבוץ כפעילות חדשה':'שיבוץ בתוכנית';
      var placementButton=button(placementLabel,function(node){
        void openPlacement(c,p.id,node,'12');
      },'p40-button p40-saved-placement','calendar-plus');
      placementButton.dataset.p40SavedPlacement=String(p.id);
      placementButton.dataset.p40Key='schedule:'+p.id;
      if (description) placementButton.setAttribute('aria-describedby',description);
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
    root.querySelector('.p40-saved-map')?.dispatchEvent(new Event('places-filter-change'));
    renderSavedRows(c);
  }
  function renderSavedRows(c) {
    var list = root.querySelector('[data-p40-results]');
    if (!list) return;
    calendarRows?.abort();
    calendarRows=new AbortController();
    const previous=document.activeElement;
    const key=list.contains(previous) && previous.dataset.p40Key;
    list.replaceChildren();
    const linkStatus=linkReadStatus(c);
    if(screen==='12' && savedLinkStatus && !linkStatus){
      savedLinkStatus=null;
      if(root.querySelector('[data-p40-status]')?.textContent===savedReadWarning)announce('');
    }
    // In a reduced itinerary even a retired or foreign row can look like a
    // selectable place. Keep the editor and search open until proof returns.
    if (screen==='12' && draftPicker && linkStatus) {
      var waiting=el('p','p40-note','המקומות ממתינים לאימות. אפשר לחזור לטיוטה בלי לשנות את המיקום.');
      waiting.setAttribute('role','status');
      list.append(waiting);
      if (key && !root.inert) root.querySelector('h1')?.focus({preventScroll:true});
      return;
    }
    if ((c?.reduced || linkStatus) && !savedRows(c).length) {
      const count=root.querySelector('[data-p40-count]');
      if(count)count.textContent='';
      const waiting=el('p','p40-note',linkStatus==='pending' ?
        'בודקים את המקומות השמורים…' : 'המקומות השמורים יופיעו לאחר אימות הטיול.');
      waiting.setAttribute('role','status');
      list.append(waiting);
      if(key && !root.inert)root.querySelector('h1')?.focus({preventScroll:true});
      return;
    }
    var items = rowsFor(c,linkStatus); if(sortOrder==='name')items.sort(function(a,b){return a.name.localeCompare(b.name,'he');});
    var targeted=screen==='10' && !mapResults && selectedId!=null && !reviewMap();
    if (targeted) {
      var target=uniquePlace(c,selectedId);
      items=target ? items.filter(function(item){return String(item.id)===String(target.id);}) : [];
    } else if(screen==='10'&&!mapResults)items=items.slice(0,1);
    const duplicates=sharedNames(items);
    items.forEach(function(p,index){
      const address=p.address && duplicates.has(p.name) ? 'p40-saved-address-'+index : null;
      list.append(row(p,c,calendarRows.signal,linkStatus,address));
    });
    if (key && !previous.isConnected && !root.inert &&
        (document.activeElement===document.body || document.activeElement===root)) {
      const candidates=Array.from(list.querySelectorAll('[data-p40-key]')).filter(control=>
        control.dataset.p40Key===key && !control.disabled && control.getClientRects().length &&
        !control.closest('[hidden],[inert],[aria-hidden="true"]'));
      (candidates.length===1 ? candidates[0] : root.querySelector('h1'))?.focus({preventScroll:true});
    }
    if (!items.length && screen==='12' && linkStatus && savedMode!=='all') {
      list.append(el('p','p40-note',linkStatus==='pending'?'בודקים את השיבוצים…':'לא ניתן לאמת את השיבוצים כרגע.'));
      return;
    }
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
  // A result belongs to the search's original trip revision. Only the exact
  // pending save made from this batch may carry its own place across the reply.
  function providerCurrent(version,c) {
    if(!version || !same(version.scope,c) ||
       version.lineage!==window.TravelMateCloud?.currentSessionLease?.()?.lineage)return false;
    const trip=c.trip, saved=version.added && uniquePlace(c,version.added.id);
    // Refresh can temporarily reduce the same pending row before its ACK.
    // Only an already bound save may use the public projection for continuity.
    function matchesAdded(){
      if(!saved)return false;
      if(!c.reduced)return sameRecord(saved,version.added);
      return ['id','name','lat','lon','address','category','description'].every(key=>
        saved[key]===version.added[key]);
    }
    if(trip.cloudRevision===version.revision){
      if(version.pending)return version.pending.id===trip.syncMutationId &&
        version.pending.time===trip.updatedAt && trip.syncStatus==='pending' && matchesAdded();
      if(!c.reduced && saved && trip.syncStatus==='pending' && trip.syncMutationId && trip.updatedAt && sameRecord(saved,version.added))
        version.pending={id:trip.syncMutationId,time:trip.updatedAt};
      return true;
    }
    // A displayed destination search does not depend on the trip's display name.
    // Never extend an in-flight search, reduced projection, or unconfirmed write.
    const previous=version.scope.trip;
    if(version.displayed && !version.added && !version.pending && !c.reduced && !version.scope.reduced &&
       Number.isSafeInteger(version.revision) && previous.cloudRevision===version.revision &&
       trip.cloudRevision===version.revision+1 && trip.syncStatus==='synced' &&
       previous.syncStatus==='synced' && ((previous.name!==trip.name && typeof trip.name==='string') ||
       (previous.name===trip.name && previous.updatedAt!==trip.updatedAt)) &&
       previous.city && previous.country && Object.keys({...previous,...trip}).every(key=>
         ['name','cloudRevision','cloudUpdatedAt','updatedAt'].includes(key) || sameRecord(previous[key],trip[key]))) {
      version.scope=c;
      version.revision=trip.cloudRevision;
      return true;
    }
    if(!version.pending || trip.updatedAt!==version.pending.time || trip.syncStatus!=='synced' ||
       trip.cloudRevision!==version.revision+1 || !matchesAdded())return false;
    version.revision=trip.cloudRevision;
    version.added=version.pending=null;
    return true;
  }
  async function saveProviderPlace(scope,place,guard,authorized,version) {
    var live=context();
    if(!same(scope,live))throw Error('PLACE_CONTEXT_CHANGED');
    var proof=authorized || await authorizeProviderWrite(live,guard);
    return savePlaceChanges(proof.scope,proof.current,function(before){
      var peers=matchingProviderPlaces(before,place);
      if (peers.length>1 || (peers.length && !uniquePlace({trip:before},peers[0].id))) throw Error('PLACE_CHANGED');
      if (peers.length) return [];
      var record={...place,providerIds:[...place.providerIds],id:place.sourceId};
      if (oneRecord(before,'savedPlaces',record.id)) throw Error('PLACE_CHANGED');
      if(version){ version.added=record; version.pending=null; }
      return [recordChange('savedPlaces',null,record)];
    },proof.lineage);
  }
  function providerBusy(control, busy) {
    // Keep the key target while checking the local save. The handlers also reject repeats.
    if (busy) {
      control.setAttribute('aria-busy','true');
      control.setAttribute('aria-disabled','true');
    } else {
      control.removeAttribute('aria-busy');
      control.removeAttribute('aria-disabled');
    }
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
    function renderProvider(place, resultCurrent, batch, description) {
      var row=el('article','p40-place'), save=button('שמירת '+place.name,async function(control) {
        var ownsItem=itemGuard(scope);
        var guard=()=>ownsItem() && resultCurrent();
        if (control.disabled || control.hasAttribute('aria-busy') || !guard()) return;
        providerBusy(control,true);
        try {
          await saveProviderPlace(scope,place,guard,null,batch.version);
          if (!guard()) return;
          control.textContent='נשמר';
          renderResults();
          if (document.activeElement===control && detailsButton?.isConnected) {
            detailsButton.focus({preventScroll:true});
            revealProviderKey(detailsButton);
          }
          control.disabled=true;
          announce('המקום זמין במקומות שמורים.');
        } catch (error) {
          if (guard() && control.isConnected) announce('לא ניתן לאמת את השמירה.');
        } finally {
          providerBusy(control,false);
        }
      });
      save.addEventListener('focus',()=>revealProviderKey(save));
      row.dataset.p40ProviderId=place.sourceId;
      var current=context(), peers=current && !current.reduced ? matchingProviderPlaces(current.trip,place) : [];
      if (peers.length) {
        save.disabled=true;
        save.textContent=peers.length===1 && uniquePlace(current,peers[0].id) ? 'נשמר' : 'לא ניתן לאמת שמירה';
      }
      if (screen === '56' || screen === '08') {
        var detailsButton = button('',function(control){
          if (resultCurrent()) openProviderDetails(scope,place,batch,control);
        },'p40-button');
        detailsButton.dataset.p40ProviderDetails = '';
        detailsButton.setAttribute('aria-label','פרטי '+place.name);
        var copy = el('span','p40-place-copy');
        copy.append(el('strong','',place.name),el('small','',place.address || place.source));
        if (description) {
          copy.lastChild.id=description;
          detailsButton.setAttribute('aria-describedby',description);
          save.setAttribute('aria-describedby',description);
        }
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
      const duplicates=sharedNames(batch.places);
      var cards=batch.places.map((place,index) => renderProvider(place,current,batch,
        place.address && duplicates.has(place.name) ? 'p40-result-address-'+index : null));
      currentBatch={batch,current};
      results.replaceChildren(...cards);
      if(batch.resultFilter){
        const reset=button('ניקוי סינון המפה',()=>{
          if(!current() || currentBatch?.batch!==batch)return;
          hideResultMap();
          onlineStatus.textContent='';
          showProviderRows(filteredBatch(batch,null),current);
          results.querySelector('[data-p40-full-results]')?.focus();
        });
        results.prepend(reset);
        if(!cards.length)results.append(el('p','p40-note','אין תוצאות מתאימות לסינון.'));
      }
      if(['08','56'].includes(screen) && publicMapCenter(scope.trip) && (cards.length || batch.resultFilter) && window.TravelMateCloud?.currentSessionLease?.()?.lineage){
        const full=button('מפת תוצאות מלאה',control=>{
          if(current() && currentBatch?.batch===batch && navigator.onLine!==false)
            openProviderDetails(scope,null,batch,control);
        },'p40-button','map');
        full.dataset.p40FullResults='';
        results.prepend(full);
      }
      mapToggle.hidden=!cards.length;
      void addTimeGuidance(batch,cards,current).catch(function(){});
    }
    function filterUnchanged(term,kind,distance) {
      return query.trim().toLocaleLowerCase() === term && searchKind() === kind && radius === distance;
    }
    function restoreSearchFocus(control) {
      if(control===gps)restorePlaceFocus(control,document.scrollingElement?.scrollTop || 0);
      else control.focus({preventScroll:true});
    }
    function startResultScope(control,liveOnly=false,restoredVersion) {
      cancelProviderSearch?.();
      const latest=context();
      if(same(scope,latest))scope=latest;
      const version=restoredVersion || {scope,revision:scope.trip.cloudRevision,lineage:window.TravelMateCloud?.currentSessionLease?.()?.lineage};
      var guard=itemGuard(scope), term=query.trim().toLocaleLowerCase(), kind=searchKind(), distance=radius;
      var request=new AbortController();
      function resultCurrent() {
        return !request.signal.aborted && guard() && section.isConnected && filterUnchanged(term,kind,distance) &&
          providerCurrent(version,context());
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
        if(restoreFocus && control?.isConnected)restoreSearchFocus(control);
      }
      cancelProviderSearch=retireResults;
      watchSavedData(()=>{if(!providerCurrent(version,context()))retireResults();},request.signal);
      if(liveOnly)window.addEventListener('offline',function(){
        retireResults('אין חיבור לרשת. אפשר לבחור אזור ידנית.');
      },{once:true,signal:request.signal});
      return {request,resultCurrent,version,term,kind:kind.startsWith('map:')?kind.slice(4).split(','):kind,distance};
    }
    async function searchProvider(control,useLocation,selectedPoint) {
      if (control.disabled) return;
      if (useLocation && navigator.onLine===false){
        onlineStatus.textContent='אין חיבור לרשת. אפשר לבחור אזור ידנית.';
        return;
      }
      if (useLocation && !window.isSecureContext) {
        onlineStatus.textContent='כדי להשתמש במיקום יש לפתוח את האפליקציה מאתר מאובטח. אפשר לחפש באזור היעד.';
        return;
      }
      var {request,resultCurrent,version,term,kind,distance}=startResultScope(control,useLocation);
      load.disabled=gps.disabled=true;
      cancel.hidden=false;
      results.replaceChildren();
      onlineStatus.textContent=selectedPoint?'מחפש סביב הנקודה שנבחרה…':useLocation?'נדרש אישור חד־פעמי לשימוש במיקום.':'מחפש מקומות באזור היעד…';
      try {
        var batch=useLocation ?
          await interactive(request.signal,resultCurrent,async function(service,admitted){
            var response=selectedPoint
              ? await service.lookupSelectedArea(selectedPoint,kind,distance,request.signal,admitted)
              : await service.lookupCurrentArea(section,onlineStatus,kind,distance,request.signal,admitted);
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
        showProviderRows({...batch,places:visible,version},resultCurrent);
        version.displayed=!useLocation && visible.length>0;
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
          if (document.activeElement===cancel || document.activeElement===document.body)restoreSearchFocus(control);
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
        const showingBatch=()=>mapRequest===request && currentBatch?.batch===batch && current();
        const mounted=await interactive(request.signal,showingBatch,function(service,admitted){
          return service.mountResultMap(mapPanel,batch.places,request.signal,admitted,function(place,marker){
            if(admitted() && batch.places.includes(place))openProviderDetails(scope,place,batch,marker);
          });
        });
        if(request.signal.aborted || !showingBatch())return;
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
      if(!event.isTrusted||!interactive)return;
      if(navigator.onLine===false){
        onlineStatus.textContent='אין חיבור לרשת. בחירת נקודה במפה דורשת חיבור.';
        return;
      }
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
        const around=button('חיפוש סביב הנקודה',(_,event)=>{
          if(!event.isTrusted||!guard()||!form.isConnected||save.disabled||navigator.onLine===false||!window.isSecureContext)return;
          void searchProvider(manualToggle,true,{lat:point.lat,lon:point.lon});
        },'p40-button','magnifying-glass');
        around.type='button';
        around.dataset.p40SearchPoint='';
        form.append(label,coords,status,save,el('small','p40-note','בחיפוש יישלחו הנקודה, הקטגוריה והרדיוס לספק המקומות. ללא GPS או שמירה.'),around,cancelPoint);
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
      var {resultCurrent,version}=startResultScope(undefined,restoredResults.locationSearch===true,restoredResults.version);
      showProviderRows({...restoredResults,version},resultCurrent);
    }
  }
  function hub(body,c,restoredResults) {
    body.append(header('מקומות','גלו את המקומות שנשמרו בטיול שלכם','japan.jpg'));
    var tools = el('div','p40-tools'); tools.append(routeButton([c && c.trip.city,c && c.trip.country].filter(Boolean).join(', ') || 'בחירת אזור','09','location-arrow'),routeButton('שמורים','12','bookmark')); body.append(tools,search('חיפוש מקומות, מסעדות ואטרקציות…'),categoryBar(),map(false));
    var count = el('small','p40-count'); count.dataset.p40Count = '';
    count.setAttribute('aria-live','polite');count.setAttribute('aria-atomic','true');body.append(count); resultList(body); providerShelf(body,c,restoredResults);
    var actions = el('div','p40-actions'); actions.append(routeButton('כל הקטגוריות, רדיוס ומיון','13','sliders','p40-wide'),routeButton('סינון ומיון','64','sliders'),routeButton('מידע על היעד','52','circle-info'),routeButton('חיפוש לפי אזור','56','magnifying-glass'),routeButton('העדפות רגעיות','60','wand-magic-sparkles')); body.append(actions);
  }
  function permission(body) {
    body.append(header('מקומות','כדי להציג מקומות קרובים נבקש גישה למיקום שלכם','japan.jpg'),map(false));
    var card = el('section','p40-card p40-benefits'); [['location-dot','המלצות בקרבתכם','גלו מסעדות, אטרקציות, חנויות ועוד בסביבת המיקום הנוכחי שלכם'],['car','זמני הליכה ונסיעה','מרחקים וזמני הגעה דורשים מיקום וספק מסלולים פעיל'],['calendar-days','התאמה לתוכנית שלכם','מקומות ותאריכים מתוך תוכנית הטיול שלכם']].forEach(function(pair){var r = el('div'); r.append(icon(pair[0]),el('strong','',pair[1]),el('p','',pair[2])); card.append(r);});
    var allow=button('המשך לבחירת חיפוש לפי מיקום',function(n){
      open('56',n);
      const search=root?.querySelector('[data-p40-gps-search]');
      if (search) {
        search.focus({preventScroll:true});
        search.scrollIntoView({block:'center',behavior:'instant'});
      }
    },'p40-primary','location-arrow');
    allow.dataset.p40Permission='';allow.setAttribute('aria-describedby','p40-status');
    body.append(card,allow,routeButton('בחירה ידנית של יעד','13','map','p40-wide'),el('p','p40-note','המיקום אינו נדרש לעיון במקומות שנשמרו. אין מעקב ברקע.'));
  }
  // Only fixed public city views. Never infer a viewport from saved rows, GPS or cached coordinates.
  function publicMapCenter(trip) {
    const city=String(trip?.city||'').trim().toLowerCase(),country=String(trip?.country||'').trim().toLowerCase();
    if(['prague','praha','פראג'].includes(city)&&['czechia','czech republic','cz','צ׳כיה',"צ'כיה"].includes(country))
      return {lat:50.09,lon:14.42};
    if(['tel aviv','tel aviv-yafo','תל אביב','תל אביב-יפו'].includes(city)&&['israel','ישראל','il'].includes(country))
      return {lat:32.08,lon:34.78};
    return null;
  }
  function mapPins(c) {
    return rowsFor(c).filter(p=>uniquePlace(c,p.id) && (selectedId==null || String(p.id)===String(selectedId)) &&
      Number.isFinite(p.lat)&&Math.abs(p.lat)<=85 && Number.isFinite(p.lon)&&Math.abs(p.lon)<=180)
      .map(p=>({sourceId:String(p.id),name:p.name,lat:p.lat,lon:p.lon}));
  }
  function resultMapCurrent(detail,c){
    return detail && providerDetail===detail && detail.center && !detail.locationExpired &&
      navigator.onLine!==false && same(detail.scope,c) && detail.lineage &&
      detail.lineage===window.TravelMateCloud?.currentSessionLease?.()?.lineage &&
      providerCurrent(detail.results.version,c) && sameRecord(detail.center,publicMapCenter(c.trip));
  }
  // A filter belongs only to the returned batch. Keep the original order and
  // object references for reopening, reset and exact marker selection.
  function filteredBatch(batch,filter){
    const original=batch.originalPlaces || batch.places;
    if(!filter || (!filter.term && filter.kind==='all' && filter.order==='original'))
      return {...batch,places:original,originalPlaces:null,resultFilter:null};
    const term=filter.term.toLocaleLowerCase(), kinds=filter.kind==='all'?[]:[filter.kind];
    const matches=p=>kinds.length && p.resultCategory ? p.resultCategory===filter.kind : matchesCategory(p,kinds);
    const places=original.filter(p=>matches(p) && (!term ||
      [p.name,p.address,p.description,label(p)].some(v=>String(v||'').toLocaleLowerCase().includes(term))));
    if(filter.order==='name')places.sort((a,b)=>a.name.localeCompare(b.name,'he'));
    return {...batch,places,originalPlaces:original,resultFilter:filter};
  }
  function leaveResultFilters(detail,selection){
    if(providerDetail!==detail || screen!=='64' || !root || disposed)return;
    if(!resultMapCurrent(detail,context()))detail.locationExpired=true;
    else if(selection)detail.results=filteredBatch(detail.results,selection);
    screen='10';placeViewVersion++;render();
    (root?.querySelector('[data-p40-key="screen-64"]') || root?.querySelector('.p40-hero-back'))?.focus();
  }
  function showResultMap(body,c,detail){
    body.classList.add('p40-result-map');
    body.append(header('מפת תוצאות','מהחיפוש במקומות בסביבה'));
    const current=()=>resultMapCurrent(detail,context()) && screen==='10' && body.isConnected;
    const lifetime=new AbortController();
    calendarView.signal.addEventListener('abort',()=>lifetime.abort(),{once:true});
    const places=detail.results.places.filter(p=>!detail.place || p===detail.place);
    const original=detail.results.originalPlaces || detail.results.places;
    const actions=el('div','p40-tools');
    const pins=places.filter(p=>p.sourceId && Number.isFinite(p.lat)&&Math.abs(p.lat)<=85 &&
      Number.isFinite(p.lon)&&Math.abs(p.lon)<=180 && original.filter(row=>row.sourceId===p.sourceId).length===1);
    function retire(){
      const panel=body.querySelector('.p40-saved-map');
      const restore=panel?.contains(document.activeElement)||list.contains(document.activeElement)||actions.contains(document.activeElement);
      detail.locationExpired=true;
      lifetime.abort();
      panel?.remove();
      actions.remove();
      list.replaceChildren();
      message.textContent='התוצאות אינן זמינות. חזרו לחיפוש מעודכן.';
      if(restore && body.isConnected && !root?.inert && screen==='10' && detail===providerDetail &&
         same(detail.scope,context()) && detail.lineage && detail.lineage===window.TravelMateCloud?.currentSessionLease?.()?.lineage)
        body.querySelector('.p40-hero-back')?.focus();
    }
    const message=el('p','p40-note',''), list=el('div','p40-results');
    message.setAttribute('role','status');body.append(message);
    if(!current() || (!pins.length && !detail.results.resultFilter)){retire();return;}
    if(!detail.place){
      const edit=button('סינון ומיון',()=>{
        if(!current()){retire();return;}
        screen='64';placeViewVersion++;render();
        root?.querySelector('h1')?.focus();
      },'p40-button','sliders');
      edit.dataset.p40Key='screen-64';
      const showList=button('רשימת תוצאות',()=>{
        if(!current()){retire();return;}
        back();
      },'p40-button','list');
      showList.dataset.p40Key='screen-'+detail.origin;
      actions.append(showList,edit);
      body.insertBefore(actions,message);
      if(detail.results.resultFilter)message.textContent=pins.length ?
        'תוצאות לאחר סינון: '+pins.length : 'לא נמצאו תוצאות מתאימות. אפשר לשנות את הסינון.';
    }
    const select=place=>{
      if(!current()||!pins.includes(place)){retire();return;}
      detail.place=place;screen='11';placeViewVersion++;render();
      root?.querySelector('h1')?.focus();
    };
    if(pins.length)savedMap(body,c,detail.center,lifetime.signal,{current,pins,select});
    const duplicates=sharedNames(pins);
    pins.forEach(place=>{
      const caption=place.address && duplicates.has(place.name) ? place.name+' · '+place.address : place.name;
      const choice=button(caption,()=>select(place),'p40-button','location-dot');
      choice.addEventListener('focus',()=>revealProviderKey(choice));
      list.append(choice);
    });
    body.append(list);
    watchSavedData(()=>{if(!current())retire();},calendarView.signal);
    window.addEventListener('offline',retire,{once:true,signal:calendarView.signal});
  }
  function savedMap(body,c,center,signal,batch) {
    const panel=el('section','p40-saved-map'),canvas=el('div','p40-saved-canvas');
    const status=el('small','','טעינה תשתף עם ספק המפה את אזור העיר. ללא GPS.');
    status.setAttribute('role','status');
    panel.setAttribute('aria-label',batch?'מפת תוצאות החיפוש':'מפת מקומות שמורים');
    let request;
    function stop(message){
      const restore=canvas.contains(document.activeElement) || document.activeElement===load;
      request?.abort();request=null;
      canvas.replaceChildren();canvas.hidden=true;
      load.hidden=false;status.textContent=message;
      if(restore && panel.isConnected)load.focus({preventScroll:true});
    }
    const load=button('טעינת מפת העיר',async (node,event)=>{
      if(!event.isTrusted || request || signal.aborted)return;
      if(navigator.onLine===false){stop('אין חיבור. הרשימה זמינה.');return;}
      const op=request=new AbortController(),cloud=window.TravelMateCloud;
      const lineage=cloud?.currentSessionLease?.()?.lineage;
      let pins;
      function admitted(){
        if((batch && !batch.current()) || request!==op || signal.aborted || !panel.isConnected || screen!=='10' ||
          !lineage || window.TravelMateCloud!==cloud || cloud.currentSessionLease?.()?.lineage!==lineage)return false;
        const next=context();
        return same(c,next) && next.trip.cloudRevision===c.trip.cloudRevision && sameRecord(center,publicMapCenter(next.trip));
      }
      function proven(){
        return admitted() && cloud.budgetProjectionState?.(c.tripId,c.userId,c.trip.cloudRevision)==='available';
      }
      function current(){return proven() && (batch ? batch.current() : sameRecord(pins,mapPins(context())));}
      function failed(){if(request===op)stop('המפה לא נטענה. הרשימה זמינה.');}
      if(!admitted()){failed();return;}
      load.hidden=true;canvas.hidden=false;canvas.focus({preventScroll:true});status.textContent='טוען מפה…';
      window.addEventListener('offline',failed,{signal:op.signal});
      window.addEventListener('pagehide',failed,{signal:op.signal});
      try {
        // The restricted projection omits nested owner and trip fields. Never derive pins from it.
        if(!proven())await cloud.refreshOwnedItineraryProjection(c.trip,admitted,true);
        if(!proven()){failed();return;}
        pins=batch?batch.pins:mapPins(context());
        if(!batch)panel.addEventListener('places-data-change',()=>{
          if(request===op && !current())stop('התוצאות השתנו. אפשר לטעון שוב את המפה.');
        },{signal:op.signal});
        const ready=await window.TravelMateFeatures.savedPlacesMap(canvas,pins,op.signal,current,(place,marker)=>{
          if(!current())return;
          if(batch){batch.select(place);return;}
          const {tripId,userId,ownerId,epoch,generation}=c;
          lastSavedPin={pin:place,scope:{tripId,userId,ownerId,epoch,generation},lineage};
          marker.dataset.p40Key='place-'+place.sourceId;
          open('11',marker,place.sourceId);
        },{...center,onFailure:failed});
        if(!ready || !current()){failed();return;}
        // A map is reopened only on request. Re-select by stable ID and exact pin data.
        if(!batch && lastSavedPin){
          const prior=lastSavedPin;
          const match=prior.lineage===lineage && same(prior.scope,context()) &&
            pins.find(pin=>sameRecord(pin,prior.pin));
          if(match){
            const active=Array.from(canvas.querySelectorAll('[data-marker-place-id]'))
              .find(node=>node.dataset.markerPlaceId===match.sourceId);
            active?.setAttribute('aria-current','true');
          }else lastSavedPin=null;
        }
        status.textContent=batch?'תוצאות במפה: '+pins.length:pins.length?'מקומות שמורים במפה: '+pins.length:'אין מקומות מתאימים להצגה במפה';
        if(document.activeElement===document.body)canvas.focus({preventScroll:true});
      }catch(_){failed();}
    },'p40-button','map');
    signal.addEventListener('abort',()=>request?.abort(),{once:true});
    panel.addEventListener('places-filter-change',()=>{if(request)stop('התוצאות השתנו. אפשר לטעון שוב את המפה.');});
    canvas.hidden=true;canvas.tabIndex=-1;panel.append(load,status,canvas);body.append(panel);
  }
  function fullMap(body,c) {
    if(providerDetail)return showResultMap(body,c,providerDetail);
    const center=!reviewMap() && c && publicMapCenter(c.trip);
    body.append(header('מפת מקומות',reviewMap()?'מפה סינתטית בלבד':center?'מפה לפי בקשה':'המפה אינה זמינה כעת'),search(reviewMap()?'חיפוש במקומות לדוגמה ובשמורים':'חיפוש במקומות השמורים'),mapCategoryBar());
    var tools = el('div','p40-tools');
    var display=button(mapResults?'חזרה למפה':'רשימת תוצאות',function(){
      mapResults=!mapResults;render();root.querySelector('[data-p40-map-results-toggle]')?.focus();
    },'p40-button',mapResults?'map':'list');
    display.dataset.p40MapResultsToggle='';tools.append(display,routeButton('סינון','64','sliders'),routeButton('קטגוריה ואזור','13','magnifying-glass'));
    if(!reviewMap())tools.append(routeButton('למקומות','08','list'));
    body.append(tools);
    if(mapResults){resultList(body);return;}
    if(center)savedMap(body,c,center,calendarView.signal);else body.append(map(true));
    var peek = el('section','p40-map-peek'),selection=el('p','p40-map-selection');selection.dataset.p40MapSelection='';selection.setAttribute('role','status');
    peek.append(selection,el('h2','',reviewMap()?'שמורים בטיול · אינם ממוקמים במפת הדוגמה':center?'שמורים בטיול':'שמורים בטיול · מיקום במפה אינו זמין')); resultList(peek); body.append(peek);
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
    function guard(){return providerDetail===detail && isCurrent() && control.isConnected && providerCurrent(detail.results.version,context());}
    var control=button('',async function(){
      if (!guard() || control.disabled || control.hasAttribute('aria-busy')) return;
      providerBusy(control,true);
      try {
        var proof=await authorizeProviderWrite(context(),guard);
        var live=proof.scope, peers=matchingProviderPlaces(live.trip,place);
        if (peers.length>1 || (peers.length===1)!==(control.getAttribute('aria-pressed')==='true'))return;
        if (peers.length===1) {
          await changeSavedRow(live,peers[0],true,control,paint);
          return;
        }
        await saveProviderPlace(live,place,guard,proof,detail.results.version);
        if (guard()) announce('המקום זמין במקומות שמורים.');
      } catch (_) {
        if (guard()) announce('לא ניתן לאמת את השמירה.');
      } finally {
        providerBusy(control,false);
        if (guard()) paint();
      }
    },'p40-button','heart');
    function paint(){
      var current=context(), trip=current?.trip;
      var peers=trip && !current.reduced ? matchingProviderPlaces(trip,place) : [];
      var unresolved=peers.length>1 || (peers.length===1 && !uniquePlace(current,peers[0].id));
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
    if(fromProvider){
      const detail=providerDetail;
      if(detail.locationExpired || !providerCurrent(detail.results.version,c)){
        detail.locationExpired=true;
        body.append(header('התוצאה אינה עדכנית','חזרו לחיפוש מעודכן'));
        return;
      }
      watchSavedData(()=>{
        if(providerCurrent(detail.results.version,context()))return;
        detail.locationExpired=true;
        render();
        root?.querySelector('.p40-hero-back')?.focus();
      },signal);
    }
    var p = fromProvider ? providerDetail.place : uniquePlace(c,selectedId);
    if (!p) { body.append(header('המקום אינו זמין','ייתכן שהמקום הוסר מהטיול')); return; }
    var hero = header(p.name,[c.trip.city,label(p)].filter(Boolean).join(' · ')); hero.classList.add('p40-detail-hero'); hero.prepend(media(p)); body.append(hero);
    var badges = el('div','p40-tools'); badges.append(el('span','p40-badge',label(p)),el('span','p40-badge',p.source || 'מקור לא נשמר')); body.append(badges);
    if (fromProvider) {
      var providerActions=el('div','p40-tools');
      providerActions.append(providerDetailSave(c,p));
      const detail=providerDetail;
      if(resultMapCurrent(detail,c))providerActions.append(button('מפת המקום',()=>{
        if(!resultMapCurrent(detail,context())){announce('יש לחזור לחיפוש מעודכן.');return;}
        screen='10';placeViewVersion++;render();root?.querySelector('h1')?.focus();
      },'p40-button','map'));
      body.append(providerActions);
    } else {
      var actions = el('div','p40-tools'); var link=relationship(c.trip,p); var save = button('הסרה מהמקומות השמורים',function(control){changeSavedRow(c,p,true,control);},'p40-button','heart'); save.disabled=link.protected || !window.TravelMateTripStore?.updateTrip; save.setAttribute('aria-pressed','true'); var placementButton=button(linkReadStatus(c)?'בדיקת שיבוץ בתוכנית':link.activity?'עדכון שעת השיבוץ':'הוספה לתוכנית',function(node){void openPlacement(c,p.id,node,'11');},'p40-button','calendar-plus'); placementButton.dataset.p40PlacePlacement=''; placementButton.dataset.p40Key='place-placement:'+p.id; var directionsButton=button('ניווט',function(node){open('53',node,p.id);},'p40-button','route');directionsButton.dataset.p40Directions=''; directionsButton.dataset.p40Key='directions:'+p.id; placementButton.disabled=link.protected; actions.append(save,directionsButton,placementButton); itemTools(actions,c,p,signal); body.append(actions);
    }
    var about = el('section','p40-card'); about.append(el('h2','','על המקום'),el('p','',p.description || (fromProvider ? 'המקור לא מסר תיאור למקום.' : 'לא נשמר תיאור למקום.')),el('p','p40-address',p.address || (fromProvider ? 'המקור לא מסר כתובת.' : 'כתובת לא נשמרה'))); body.append(about);
    var sources = el('section','p40-card');
    var sourceHeading=el('h2','','שעות, דירוג ומקורות'); sourceHeading.id='p40-place-source-heading'; sourceHeading.tabIndex=-1;
    var sourceShortcut=button('הצגת פרטי המקורות',function(){
      if(!sourceHeading.isConnected || !same(c,context()))return;
      sourceHeading.focus({preventScroll:true});sourceHeading.scrollIntoView({block:'center',behavior:'instant'});
    },'p40-button','circle-info');
    if(!fromProvider)sourceShortcut.dataset.p40Key='place-sources:'+p.id;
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
  var calendarReturn=null;
  function watchSavedData(refresh,signal) {
    function onChange(event) {
      if(event.type==='storage' && (event.storageArea!==localStorage ||
         (event.key!==null && window.TravelMateCloud?.cacheChangeType?.(event.key)!=='trips')))return;
      if(draftPicker || providerDetail || (screen!=='11' && screen!=='12')){refresh();return;}
      const active=document.activeElement;
      if(calendarReturn && (calendarReturn.anchor!==active || calendarReturn.view!==placeViewVersion ||
         calendarReturn.root!==root))calendarReturn=null;
      const key=active?.dataset?.p40Key;
      if(event.type==='travelmate:trip-finance-authority-changed' && event.detail?.checking &&
         key?.startsWith('ics:') && root?.contains(active)){
        const scope=context(), lease=window.TravelMateCloud?.currentSessionLease?.()?.lineage;
        if(scope?.reduced && lease && same(identity,scope))calendarReturn={
          root,view:placeViewVersion,key,lease,revision:scope.trip.cloudRevision,
          updated:scope.trip.cloudUpdatedAt,mutation:scope.trip.syncMutationId
        };
      }
      refresh();
      const pending=calendarReturn;
      if(!pending)return;
      const latest=context();
      if(disposed || !root?.isConnected || root.inert || root!==pending.root || placeViewVersion!==pending.view ||
         !same(identity,latest) || latest.trip.cloudRevision!==pending.revision ||
         latest.trip.cloudUpdatedAt!==pending.updated || latest.trip.syncMutationId!==pending.mutation ||
         window.TravelMateCloud?.currentSessionLease?.()?.lineage!==pending.lease){
        calendarReturn=null;return;
      }
      if(latest.reduced){
        // Keep keyboard focus in this view while the original row is unavailable.
        pending.anchor=root.querySelector('h1');
        pending.anchor?.focus({preventScroll:true});
        return;
      }
      calendarReturn=null;
      placementControl(pending.key)?.focus({preventScroll:true});
    }
    for(const name of ['travelmate:local-trips-updated','travelmate:trip-finance-authority-changed','storage']){
      window.addEventListener(name,onChange,{signal});
    }
  }
  function watchResultRows(body,c,signal) {
    const mapView=screen==='10' && !mapResults && !reviewMap();
    const center=mapView && publicMapCenter(c.trip);
    const revision=c.trip.cloudRevision;
    function snapshot(scope) {
      const trip=scope.trip;
      return JSON.stringify([savedRows(scope),trip.activities,linkReadStatus(scope),
        trip.cloudRevision,trip.cloudUpdatedAt,trip.syncMutationId,trip.updatedAt]);
    }
    let rendered=snapshot(c);
    function refresh() {
      if(disposed || signal.aborted || !body.isConnected)return;
      const latest=context();
      if(!same(c,latest)){dispose();return;}
      if(mapView){
        // A map is authorized for one public center and projection revision.
        // Rebuild its offer on a change, never load a replacement automatically.
        if(revision!==latest.trip.cloudRevision || !sameRecord(center,publicMapCenter(latest.trip))){
          const active=document.activeElement,restore=body.contains(active) && !root.inert;
          const inPanel=active?.closest('.p40-saved-map');
          const search=active?.matches('[data-p40-search]');
          render();
          if(restore && root && !root.inert && screen==='10'){
            const control=inPanel ? root.querySelector('.p40-saved-map .p40-button') :
              search ? root.querySelector('[data-p40-search]') : placementControl(active.dataset.p40Key);
            (control || root.querySelector('h1'))?.focus({preventScroll:true});
          }
          return;
        }
        body.querySelector('.p40-saved-map')?.dispatchEvent(new Event('places-data-change'));
      }
      // The row is the live trigger until its link check completes.
      if(savedRead?.current()){savedRead.refreshRows=refresh;return;}
      const next=snapshot(latest);
      if(next===rendered)return;
      rendered=next;
      renderSavedRows(latest);
    }
    if(mapView){
      refreshSavedMap=refresh;
      signal.addEventListener('abort',()=>{if(refreshSavedMap===refresh)refreshSavedMap=null;},{once:true});
    }
    watchSavedData(refresh,signal);
  }
  function watchSavedSelection(body,c,signal) {
    const id=selectedId, view=screen;
    function snapshot(scope){
      if(!scope)return null;
      const trip=scope.trip;
      // A scheduling control carries a revision even when its place did not change.
      const version=[trip.cloudRevision,trip.cloudUpdatedAt,trip.syncMutationId,trip.updatedAt];
      if(view==='54')return [version,savedRows(scope)];
      if(view==='55')return [trip.start,trip.end,trip.days,trip.activities,savedRows(scope)];
      const p=uniquePlace(scope,id);
      if(!p)return null;
      return view==='53' ? [p.name,p.address] : [version,p,trip.city,relationship(trip,p),linkReadStatus(scope)];
    }
    const before=snapshot(c);
    watchSavedData(function(){
      if(disposed || !body.isConnected || screen!==view || selectedId!==id)return;
      const latest=context();
      if(!same(c,latest)){dispose();return;}
      if(sameRecord(before,snapshot(latest)))return;
      refreshSavedSelection(body);
    },signal);
  }
  function refreshSavedSelection(container){
    const focus=document.activeElement, restore=container.contains(focus), key=focus?.dataset?.p40Key;
    render();
    if(restore && root && !root.inert && !focus.isConnected){
      (placementControl(key) || root.querySelector('.p40-hero-back'))?.focus({preventScroll:true});
    }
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
    // An open saved list can outlive the projection that supplied its link badges.
    function refreshSavedRows(){
      if(disposed || !body.isConnected || screen!=='12')return;
      const focused=document.activeElement, card=focused?.closest?.('[data-p40-place-id]');
      const key=card && body.contains(card) && focused.dataset.p40Key;
      renderResults();
      if(key && body.isConnected && !focused.isConnected && !root.inert){
        const fallback=placementControl('place-'+card.dataset.p40PlaceId) || tabs.querySelector('[aria-pressed="true"]');
        (placementControl(key) || fallback)?.focus({preventScroll:true});
      }
    }
    watchSavedData(refreshSavedRows,calendarView.signal);
    if (!draftPicker) body.append(el('p','p40-note','פרטי המקום נפתחים מתוך הכרטיס. אפשר לעדכן שיבוץ קיים מתוך הרשימה.'));
  }
  function chooser(body,c,restoredResults) {
    body.append(header('מקומות בסביבה','בחירת אזור וקטגוריה · חיפוש מקומי במקומות השמורים','tower.jpg'));
    var version=renderVersion;function currentChooser(){if(disposed||!root||version!==renderVersion||!form.isConnected)return false;if(identity&&!same(identity,context())){dispose();return false;}return true;}
    var form = el('section','p40-card p40-chooser'); form.append(search('שם מקום, עיר או עניין…'));
    var destination = el('label','p40-field','אזור הטיול'), region = el('select'); region.setAttribute('aria-label','אזור הטיול'); var option = el('option','',c ? [c.trip.city,c.trip.country].filter(Boolean).join(' · ') || 'יעד הטיול' : 'יעד אינו זמין'); region.append(option); destination.append(region); form.append(destination);
    var catLabel = el('label','p40-field','קטגוריה'), select = el('select'); select.setAttribute('aria-label','קטגוריה'); categories.forEach(function(pair){var o = el('option','',pair[1]); o.value = pair[0]; select.append(o);}); select.value = category; select.addEventListener('change',function(){if(!currentChooser())return;cancelProviderSearch?.();chooseLocalCategory(select.value); renderResults();}); catLabel.append(select); form.append(catLabel);
    var rLabel = el('label','p40-radius','מרחק מהנקודה שנבחרה'), output = el('output','',radius+' מ׳'), slider = el('input'); slider.type = 'range'; slider.min = '5'; slider.max = '5000'; slider.step = '5'; slider.value = radius; slider.setAttribute('aria-label','רדיוס חיפוש במטרים'); slider.setAttribute('aria-valuetext',radius+' מטרים'); rLabel.append(output,slider); form.append(rLabel);
    var limits = el('div','p40-radius-limits'); limits.setAttribute('aria-hidden','true');
    limits.append(el('span','',slider.min+' מ׳'),el('span','',Number(slider.max)/1000+' ק״מ')); form.append(limits);
    var presets = el('div','p40-presets'); function setRadius(value){if(radius!==Number(value))cancelProviderSearch?.();radius = Number(value); slider.value = radius; output.textContent = radius+' מ׳'; slider.setAttribute('aria-valuetext',radius+' מטרים'); presets.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(Number(b.dataset.radius) === radius));});}
    [5,50,100,250,500,1000,5000].forEach(function(value){var b = button(value >= 1000 ? value/1000+' ק״מ' : value+' מ׳',function(){setRadius(value);},'p40-chip'); b.dataset.radius = value; presets.append(b);}); slider.addEventListener('input',function(){if(currentChooser())setRadius(slider.value);}); setRadius(radius);
    form.append(el('small','p40-note','הרדיוס חל על החיפוש אצל ספק המקומות. הוא אינו מדד לדיוק המיקום.'));
    const catalog=window.TravelMateFeatures?.nearbyCategoryOptions;
    if(c && !draftPicker && catalog){
      const field=el('label','p40-field','קטגוריה לחיפוש אצל הספק');
      const options=el('select');
      options.dataset.p40SearchCategory='';
      options.setAttribute('aria-label','קטגוריה לחיפוש אצל הספק');
      const follow=el('option','','לפי הקטגוריה שנבחרה למעלה');
      follow.value='';options.append(follow);
      if(mapFiltersChosen){
        const names=categories.filter(([key])=>mapCategories.has(key)).map(pair=>pair[1]);
        const fromMap=el('option','','לפי המפה: '+(names.join(', ')||'הכול'));
        fromMap.value='map';options.append(fromMap);
        if(providerFilter==='map')options.value='map';
      }
      options.disabled=true;
      field.append(options);form.append(field);
      options.addEventListener('change',()=>{
        if(!currentChooser()||options.disabled)return;
        cancelProviderSearch?.();
        providerFilter=options.value;
      });
      void catalog().then(rows=>{
        if(!currentChooser())return;
        for(const {key,he} of rows){
          const option=el('option','',he);option.value=key;options.append(option);
        }
        options.value=providerFilter;
        options.disabled=!rows.length;
        if(!rows.length)follow.textContent='רשימת הספק אינה זמינה';
      }).catch(()=>{if(currentChooser())follow.textContent='רשימת הספק אינה זמינה';});
    }
    form.append(presets,routeButton('מיון ומסננים נוספים','64','sliders'),button('הצגת מקומות שמורים',function(){renderResults(); announce('בוצע סינון מקומי. הרדיוס לא הוחל: לא נבחרה נקודת GPS ולא בוצע חיפוש ברשת.');},'p40-primary','magnifying-glass'),el('p','p40-note','חיפוש ליד המיקום שלכם דורש פעולה ואישור נפרדים.'));
    if(screen==='13' && !draftPicker && c && window.TravelMateFeatures?.nearbyInteractive){
      form.append(routeButton('בחירת נקודה לחיפוש במפה','56','map'));
    }
    body.append(form,el('h2','p40-results-title','מקומות מהטיול')); resultList(body); if(screen==='56')providerShelf(body,c,restoredResults); var tools = el('div','p40-tools'); tools.append(routeButton(screen==='56'?'מפת המקומות השמורים':'מפה ורשימה','10','map'),routeButton('מקומות שמורים','12','bookmark')); if(screen==='56')tools.append(routeButton('קטגוריות ורדיוס','13','sliders'),routeButton('בחירת מיקום','09','location-arrow')); body.append(tools);
  }

  function filters(body,c) {
    const result=providerDetail, selected=result?.results.resultFilter;
    body.append(header('סינון מקומות',result?'סינון התוצאות שהתקבלו בחיפוש הנוכחי':'סינון מקומי של מקומות שנשמרו בטיול','tower.jpg'));
    var form = el('form','p40-card p40-filters');
    var term = el('input');
    term.type='search'; term.value=result ? selected?.term || '' : query; term.maxLength=120;
    term.setAttribute('aria-label','שם מקום, עיר או עניין');
    term.placeholder='שם מקום, עיר או עניין…';
    var searchField=el('div','p40-filter-search');searchField.append(icon('magnifying-glass'),term);
    var categoryField = el('label','p40-field','קטגוריה'), categorySelect = el('select');
    categories.forEach(function(pair) {
      var option = el('option','',pair[1]);
      option.value=pair[0]; categorySelect.append(option);
    });
    var initialCategory=result ? selected?.kind || 'all' : category;
    if(!result && mapFilterOrigin) {
      initialCategory=mapCategories.values().next().value || 'all';
      if(mapCategories.size>1) {
        var names=categories.filter(([key])=>mapCategories.has(key)).map(pair=>pair[1]);
        var keep=el('option','',names.join(', '));
        keep.value='';
        initialCategory=keep.value;
        categorySelect.prepend(keep);
      }
    }
    categorySelect.value=initialCategory; categoryField.append(categorySelect);
    var sortField = el('label','p40-field','מיון'), sort = el('select');
    [['original',result?'סדר התוצאות המקורי':'סדר שמירה'],['name','שם המקום']].forEach(function(pair) {
      var option=el('option','',pair[1]); option.value=pair[0]; sort.append(option);
    });
    sort.value=result ? selected?.order || 'original' : sortOrder; sortField.append(sort);
    var destination = result ? 'סינון מקומי בלבד, ללא חיפוש נוסף' :
      c ? [c.trip.city,c.trip.country].filter(Boolean).join(' · ') : 'היעד אינו זמין';
    var apply=el('button','p40-primary','החלת מסננים');
    apply.type='submit'; apply.disabled=!c; apply.prepend(icon('magnifying-glass'));
    var cancel=button('ביטול שינוי מסננים',function(){if(result || mapFilterOrigin || chooserFilterOrigin || savedDetailOpener?.screen==='56') back(); else closeSub(true);});
    form.append(searchField,el('p','p40-note',destination),categoryField,sortField,
      el('p','p40-note','מיון לפי מרחק, פתוח עכשיו ו־GPS אינם זמינים בסינון המקומי.'),apply,cancel);
    var version=renderVersion;
    if(result){
      const signal=calendarView.signal;
      function retire(){
        if(signal.aborted || providerDetail!==result || screen!=='64')return;
        result.locationExpired=true;leaveResultFilters(result);
      }
      watchSavedData(()=>{if(!resultMapCurrent(result,context()))retire();},signal);
      window.addEventListener('offline',retire,{once:true,signal});
    }
    form.addEventListener('submit',function(event) {
      event.preventDefault();
      if (disposed || screen!=='64' || version!==renderVersion || !form.isConnected) return;
      if (!same(c,context())) { dispose(); return; }
      if(result){
        leaveResultFilters(result,{term:term.value.trim(),kind:categorySelect.value,order:sort.value});
        return;
      }
      query=term.value.trim(); sortOrder=sort.value;
      if(!mapFilterOrigin) chooseLocalCategory(categorySelect.value);
      else if(categorySelect.value!==initialCategory) {
        mapFiltersChosen=true;
        mapCategories.clear();
        if(categorySelect.value!=='all') mapCategories.add(categorySelect.value);
        mapSelection=null;
      }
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
    // Suggest the inspected Plan day only for a new, unscheduled idea.
    // The owner still chooses the time and explicitly confirms the form.
    var suggestedDay=fromFreeDay() &&
      same(planFreeTime.scope,c) ? planFreeTime.day : null;
    if(link.protected){body.append(el('p','p40-note','השיבוץ הקיים מנוהל בתוכנית או בפרטי הלינה.'));return;}
    var fields=[
      ['title','שם הפעילות','text',link.activity?.title || place.name],
      ['place','מיקום','text',link.activity?.locationName || place.address || place.name],
      ['date','תאריך','date',timing.date || suggestedDay || c.trip.start],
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
    const fromSaved=placementOrigin==='12' || placementOrigin==='11';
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
        form.removeAttribute('aria-busy');
        returnFromPlacement();
        if(fromSaved && (!editing || receipt.changed))followPlacementSync(c,placeId,receipt.activityId);
        if((editing ? receipt.changed : !planner?.candidateAdmission) && same(c,context()))
          window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:c.tripId,
          activityId:receipt.activityId,source:'places',action:editing?'updated':'created'});
        announce(editing && !receipt.changed ? 'השעה לא השתנתה.' : receipt.recovered ? 'לא התקבל אישור תשובה. השיבוץ אומת בנתוני הטיול המקומיים.'
          : receipt.remote==='CONFIRMED' ? 'השיבוץ נשמר וסונכרן.' : 'השיבוץ נשמר בתוכנית המקומית.');
        if (receipt.undo) offerPlacementUndo(receipt,c,link.activity?'ביטול עדכון השיבוץ':'ביטול ההוספה',null,editing ? fromSaved : !planner?.candidateAdmission);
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
  function offerPlacementUndo(receipt, scope, label, focusKey, retain) {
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
        if(retain && screen==='11')render();else renderResults();
        var replacement=Array.from(root.querySelectorAll('[data-p40-key]')).find(node=>node.dataset.p40Key===key);
        var nextFocus=!focusKey && opener?.isConnected && root.contains(opener) ? opener : replacement || root.querySelector('h1');
        nextFocus?.focus();
        announce('השינוי בוטל.');
        const local=context()?.trip;
        const mutation=local?.syncMutationId;
        const notice=root?.querySelector('[data-p40-status]');
        if(retain && screen==='11' && mutation && notice){
          notice.undoMutation=mutation;
          notice.undoRevision=local.cloudRevision;
          notice.textContent='השינוי בוטל במכשיר.';
          notice.undoView=placeViewVersion;
        }
      } catch (error) {
        if (!current()) return;
        if(renderVersion!==undoVersion && undo.restorePlacement){
          undo.remove();
          undo.restorePlacement()?.focus();
        }else undo.disabled = false;
        announce(focusKey?'לא ניתן לבטל את השינוי. לא נשמר ביטול.':'לא ניתן לבטל את ההוספה. בדקו את הפעילות בתוכנית.');
      }
    });
    const undoVersion=renderVersion;
    if(retain){
      undo.dataset.p40UndoView=String(placeViewVersion);
      // Buttons are bound to a render generation. Recreate only inside this guarded view.
      undo.restorePlacement=()=>guard() && offerPlacementUndo(receipt,scope,label,key,true);
    }
    status.after(undo);
    return undo;
  }
  function returnFromPlacement() {
    if (!root || screen!=='65') return;
    var c=context();
    if (identity && !same(identity,c)) { dispose(); return; }
    const id=selectedId, origin=placementOrigin, key=placementOpenerKey;
    if (origin==='11' && !uniquePlace(c,id)) {
      var parent=savedDetailOpener?.screen;
      open(savedParents.includes(parent) ? parent : '12');
      if (screen!=='65') {
        root?.querySelector('.p40-hero-back')?.focus({preventScroll:true});
        announce('המקום כבר אינו זמין. בחרו מקום אחר.');
      }
      return;
    }
    open(origin,null,id);
    if (screen===origin) placementControl(key)?.focus({preventScroll:true});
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
    if (planFreeTime && !admittedPlanDay(c?.trip,plannedDay)) {
      // A Plan visit is tied to the selected day, never to a substitute day.
      var changed=el('p','p40-note','התאריכים השתנו. חזרו לתוכנית ובחרו יום זמין.');
      changed.setAttribute('role','status');
      body.append(changed,button('חזרה לתוכנית',function(){closeSub(true);},'p40-primary','calendar-days'));
      return;
    }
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
        gapTime.dataset.p40Key='free-window-'+day+'-'+times;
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
    var local=[];
    for (var row of places(c)) {
      if (uniquePlace(c,row.id)) local.push(row);
      if (local.length===3) break;
    }
    local.forEach(function(place) {
      var item=button('',function(node){open('11',node,place.id);},'p40-free-place');
      item.dataset.p40Key='free-place-'+place.id;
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
  function forecastRow(card,c,signal,displayDestination) {
    var copy=el('span','p40-info-copy'), hint=el('small'), panel=el('div','p40-note');
    var control=button('',function(){refresh(panel.hidden);},'p40-info-row','sun');
    copy.append(el('strong','','מזג אוויר'),hint);
    control.append(copy,icon('chevron-left'));
    control.dataset.p40Key='destination-weather';
    panel.id='p40-destination-weather';panel.hidden=true;
    control.setAttribute('aria-controls',panel.id);
    card.append(control,panel);
    var timer;
    function refresh(expand) {
      clearTimeout(timer);
      var current=context(), trip=current?.trip;
      var admitted=same(c,current);
      if (admitted && (c.trip.city!==trip.city || c.trip.country!==trip.country ||
          c.trip.start!==trip.start || c.trip.end!==trip.end)) {
        // Same owner and trip, new destination or dates. Never reopen the previous disclosure.
        expand=false;
        c=current;
      }
      displayDestination(admitted ? trip : null);
      var forecast=admitted && window.TravelMateWeatherWidget?.tripForecast?.(
        current.ownerId,trip.city,trip.country,trip.start,trip.end);
      var show=!!forecast && expand;
      panel.replaceChildren();panel.hidden=!show;
      control.disabled=!forecast;
      control.setAttribute('aria-expanded',String(show));
      if (!forecast) {
        hint.textContent='אין תחזית ליעד במסך זה';
        control.setAttribute('aria-label','מזג אוויר — לא זמין');
        return;
      }
      control.removeAttribute('aria-label');
      hint.textContent='תחזית לתאריכי הטיול הזמינים';
      timer=setTimeout(sync,Math.max(1,forecast.expiresAt-Date.now()));
      if (!show) return;
      forecast.days.forEach(function(day){
        var row=el('p'), date=el('bdi','',day.date.split('-').reverse().join('/'));
        row.append(date,' · מינימום ',el('bdi','',day.low+'°'),' · מקסימום ',el('bdi','',day.high+'°'));
        panel.append(row);
      });
      panel.append(el('small','','Open-Meteo · '+forecast.label));
    }
    function sync(){if (!signal.aborted) refresh(!panel.hidden);}
    ['travelmate:weather-context-change','travelmate:local-trips-updated','online','offline','focus'].forEach(function(name){
      window.addEventListener(name,sync,{signal:signal});
    });
    signal.addEventListener('abort',function(){clearTimeout(timer);},{once:true});
    sync();
  }
  function destinationInfo(body,c,signal) {
    var hero=header('מידע יעד וסקירת העיר','','temple.jpg'), subtitle=hero.querySelector('h1 + p');
    var description=el('p');
    function displayDestination(trip) {
      var label=trip && [trip.city,trip.country].filter(Boolean).join(' · ');
      subtitle.textContent=label || 'היעד אינו זמין';
      description.textContent=label ? 'יעד הטיול: '+label : 'אין פרטי יעד בהקשר הנוכחי.';
    }
    body.append(hero);
    var card = el('section','p40-card p40-destination');
    body.append(el('h2','p40-destination-heading','כדאי לדעת'));
    var general = el('details');
    var generalHeading=el('summary','p40-info-row');
    var generalCopy=el('span','p40-info-copy');generalCopy.append(el('strong','','מידע כללי'),el('small','','פרטי היעד שנשמרו בטיול'));
    generalHeading.append(icon('circle-info'),generalCopy,icon('chevron-left'));
    general.append(generalHeading,
      description,
      el('p','p40-note','מידע עדכני על תחבורה, מנהגים ושעות פתיחה אינו זמין.'));
    card.append(general);
    forecastRow(card,c,signal,displayDestination);
    var transport=el('button','p40-info-row'), copy=el('span','p40-info-copy');
    transport.type='button'; transport.disabled=true; transport.title='שירות התחבורה החיה אינו זמין';
    transport.setAttribute('aria-label','תחבורה מקומית — לא זמין');
    copy.append(el('strong','','תחבורה מקומית'),el('small','',transport.title));
    transport.append(icon('bus'),copy,icon('chevron-left'));card.append(transport);
    body.append(card);
    var saved = el('section','p40-destination-saved');
    var savedHeading = el('h2','','מקומות שנשמרו ליעד');
    savedHeading.id = 'p40-destination-saved-heading';
    saved.setAttribute('aria-labelledby',savedHeading.id);
    // The destination facts and weather can be expanded. Update only the
    // saved tiles, without rebuilding either disclosure on a trip refresh.
    var displayed;
    function displaySaved(scope) {
      var local=[];
      for (var row of places(scope)) {
        if (uniquePlace(scope,row.id)) local.push(row);
        if (local.length===3) break;
      }
      if (sameRecord(displayed,local)) return;
      displayed=local;
      var focused=document.activeElement, restore=saved.contains(focused);
      saved.replaceChildren(savedHeading);
      if (local.length) {
        var grid = el('div','p40-destination-grid');
        local.forEach(function(place) {
          var item = button('',function(node){
            var current=uniquePlace(context(),place.id);
            if (!current || !sameRecord(current,place)) {
              refreshSaved();
              announce('רשימת המקומות השתנתה. בחרו שוב מקום.');
              return;
            }
            open('11',node,place.id);
          },'p40-destination-place');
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
      if (restore && root && !root.inert && !focused.isConnected)
        (placementControl(focused.dataset.p40Key) || root.querySelector('.p40-hero-back'))?.focus({preventScroll:true});
    }
    function refreshSaved() {
      if (disposed || signal.aborted || !saved.isConnected || screen!=='52') return;
      var latest=context();
      if (!same(c,latest)) { dispose(); return; }
      displaySaved(latest);
    }
    displaySaved(c);
    if (c) {
      watchSavedData(refreshSaved,signal);
      document.addEventListener('travelmate:places-updated',refreshSaved,{signal});
    }
    var actions=el('div','p40-destination-actions');
    actions.append(button('מקומות ביעד',function(){closeSub(true);},'p40-button','location-dot'),routeButton('טיולי יום','54','mountain-sun'));
    body.append(saved,actions);
  }
  function directions(body,c) {
    const picker=draftPicker, id=selectedId;
    function currentPlace(scope){
      if(picker){
        if(picker!==draftPicker || !same(identity,scope))return null;
        const live=picker.readId?.();
        if(live==null || String(live)!==id)return null;
      }
      return uniquePlace(scope,id);
    }
    var place=currentPlace(c);
    var top=header('מסלול והגעה למקום','המידע שנשמר על היעד','tower.jpg');
    if (draftPicker) top.querySelector('.p40-hero-back').setAttribute('aria-label','חזרה לפרטי הפעילות');
    body.append(top);
    if (!place) {body.append(el('p','p40-note','המקום אינו זמין בטיול הנוכחי.'));return;}
    var info=el('section','p40-card p40-directions');
    const name=el('h2','',place.name),address=el('p','',place.address||'כתובת לא נשמרה');
    info.append(name,address);
    if(picker)picker.trigger.addEventListener('travelmate:activity-destination-changed',function(){
      if(!info.isConnected || draftPicker!==picker)return;
      const live=currentPlace(context());
      if(!live){
        const notice=el('p','p40-note','המקום אינו זמין בטיול הנוכחי.');
        notice.setAttribute('role','status');
        info.replaceWith(notice);
        mapCard.remove();options.remove();unavailable.remove();
        return;
      }
      name.textContent=live.name;
      address.textContent=live.address||'כתובת לא נשמרה';
    },{signal:calendarView.signal});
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
    // Match uniquePlace across the full collection, including retired rows.
    // Index once because the outing list (unlike the destination preview) is unbounded.
    const ids=new Map();
    for(const row of savedRows(c)){
      if(row?.id==null)continue;
      const key=String(row.id);
      ids.set(key,(ids.get(key)||0)+1);
    }
    const saved=places(c), outings=saved.filter(place=>ids.get(String(place.id))===1);
    outings.forEach(function(place) {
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
    if (!saved.length) card.append(el('p','','אין מקומות שמורים לשיבוץ.'));
    else if (outings.length!==saved.length)
      card.append(el('p','p40-note','מקומות ללא זיהוי חד־משמעי אינם מוצגים לשיבוץ.'));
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
    function synced(){pendingPlacementRead?.check();}
    function stop(){
      pendingPlacementRead=null;
      window.removeEventListener('travelmate:trip-sync-state',synced);
      releaseAccount=null;
      clearTimeout(timer); unsubscribe?.(); window.removeEventListener('storage',peer);
    }
    const unsubscribe=cloud.onSessionLeaseChange?.(check);
    releaseAccount=stop;
    window.addEventListener('travelmate:trip-sync-state',synced);
    window.addEventListener('storage',peer);
    check();
  }
  function render(restoredResults) {
    if (!root || disposed) return;
    var c = context(); if (identity && !same(identity,c)) { dispose(); return; }
    if (!identity && c) identity = c;
    watchPlacesOwner(); if(disposed)return;
    if(pendingPlacementRead?.version!==placeViewVersion)pendingPlacementRead=null;
    if(releaseHeader){releaseHeader();releaseHeader=null;}
    cancelProviderSearch?.();
    calendarView?.abort();
    calendarRows?.abort();
    calendarView=new AbortController();
    const priorNotice=screen==='11' && !providerDetail && uniquePlace(c,selectedId) && root.querySelector('[data-p40-status]');
    const mutation=priorNotice?.undoView===placeViewVersion && priorNotice.undoMutation;
    const retainedUndo=screen==='11' && !providerDetail && uniquePlace(c,selectedId)
      ? root.querySelector('[data-p40-undo-view="'+placeViewVersion+'"]') : null;
    const restoreUndo=retainedUndo && document.activeElement===retainedUndo;
    renderVersion += 1; root.replaceChildren(); root.dataset.waveScreen = screen; document.body.dataset.places40Screen=screen;
    var body = el('div','p40-body'); if(screen==='10'&&(mapResults||providerDetail)){root.dataset.p40MapResults='';document.body.dataset.places40MapResults='';}
    else{delete root.dataset.p40MapResults;delete document.body.dataset.places40MapResults;}
    root.append(body);
    if (screen === '08') hub(body,c,restoredResults); else if (screen === '09') permission(body); else if (screen === '10') fullMap(body,c); else if (screen === '11') details(body,c,calendarView.signal); else if (screen === '12') saved(body); else if (screen === '64') filters(body,c); else if (screen === '65') placement(body,c); else if (screen === '60') momentary(body,c); else if (screen === '52') destinationInfo(body,c,calendarView.signal); else if (screen === '53') directions(body,c); else if (screen === '54') dayTrips(body,c); else if (screen === '55') freeTime(body,c); else chooser(body,c,restoredResults);
    if(c && !draftPicker && !providerDetail && (screen==='11' || screen==='53' || screen==='54' || screen==='55'))
      watchSavedSelection(body,c,calendarView.signal);
    if(c && !draftPicker && !providerDetail && ['08','10','13','56'].includes(screen))
      watchResultRows(body,c,calendarView.signal);
    var headerSlot=root.querySelector('[data-v121-profile-tools]');
    if (headerSlot && !draftPicker) {
      releaseHeader = mountHeader(headerSlot);
      if (!providerDetail && !['08','09','10','11','12','13','56'].includes(screen)) {
        var savedShortcut = routeButton('מקומות שמורים','12','bookmark','p40-button p40-saved-shortcut');
        savedShortcut.dataset.p40Key = 'profile-header-saved';
        body.append(savedShortcut);
      }
    }
    var status = el('p','p40-status'); status.id = 'p40-status'; status.dataset.p40Status = ''; status.setAttribute('role','status'); status.setAttribute('aria-live','polite'); status.setAttribute('aria-atomic','true'); var sourceSection=body.querySelector('[data-p40-source-section]'); if(sourceSection) {status.classList.add('p40-source-notice');sourceSection.append(status);} else root.append(status); renderResults();
    // The restricted projection has no ACK. Carry only the prior local outcome,
    // never link state or a claim that the server accepted the mutation.
    if(mutation && priorNotice.textContent==='השינוי בוטל במכשיר.' &&
       (c.trip.syncMutationId===mutation || (c.trip.syncStatus==='synced' &&
        !c.trip.syncMutationId && c.trip.cloudRevision===priorNotice.undoRevision+1))){
      if(c.trip.syncMutationId===mutation){
        status.undoMutation=mutation;
        status.undoView=placeViewVersion;
        status.undoRevision=priorNotice.undoRevision;
      }
      status.textContent=priorNotice.textContent;
    }
    if(retainedUndo && status.isConnected){
      if(retainedUndo.disabled)status.after(retainedUndo);
      else{
        const fresh=retainedUndo.restorePlacement?.();
        if(restoreUndo && fresh && !root.inert)fresh.focus({preventScroll:true});
      }
    }
  }
  function restoreOrb() {
    var orb = document.querySelector('.ai-orb'), host = document.querySelector('[data-v121-orb-host]');
    if (!orb || !host || orb.parentNode === host || document.body.dataset.tripView !== 'places') return;
    var label = host.querySelector('#screen06-mate-label');
    host.insertBefore(orb, label && label.parentNode === host ? label : null);
  }
  window.addEventListener('offline',function(){
    if(providerDetail?.locationSearch)providerDetail.locationExpired=true;
  });
  function mount() {
    if (disposed || document.body.dataset.tripView !== 'places') return;
    var owner = document.getElementById('places'); if (!owner) return;
    owner.querySelector('.p40-retired')?.remove();
    if (!root) { identity = context(); root = el('section','p40'); root.dir = 'rtl'; root.setAttribute('aria-label','מקומות בטיול'); owner.prepend(root); document.body.dataset.places40 = 'active'; render(); if (lastEntry && root) root.querySelector('h1')?.focus(); }
    const more=document.querySelector('[data-v121-dock] [data-mobile-menu][aria-expanded="false"]');
    if(more?.getAttribute?.('aria-label')==='פתיחת תפריט' && more.textContent.trim()==='עוד')
      more.setAttribute('aria-label','עוד, פתיחת תפריט');
    restoreOrb();void consumeHomeNearby();
  }
  function reset() { lastSavedPin=null; providerFilter=''; savedLinkStatus=null; homeNearby=null;planFreeTime=null; screen = '08'; selectedId = null; invoker = null; hubScrollTop = 0; savedDetailOpener = null; providerDetail = null; identity = null; query = ''; category = 'all'; savedMode = 'all'; sortOrder = 'original'; radius = 250; mapZoom=1;mapLabels=true;mapSelection=null; mapCategories.clear(); mapFiltersChosen=false; mapResults=false; }
  function unmount(restore) {
    calendarReturn=null;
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
    // A readiness event can arrive between activation and the owner read.
    // Keep that trigger live. Actual view changes, edits and new choices still cancel it.
    if (savedRead?.current()) return;
    // Disabling the search button can leave focus on body while nearby.js loads.
    // Keep the live request and its controls through a feature-ready refresh.
    if (cancelProviderSearch && (screen==='08' || screen==='56')) { renderResults(); return; }
    // Feature readiness does not imply a changed filter or a new map request.
    if(screen==='10' && refreshSavedMap){refreshSavedMap();return;}
    if (screen==='65' &&
        root.querySelector('.p40-placement-form') && places(c).some(p=>String(p.id)===selectedId)) return;
    var focused = document.activeElement, key = focused && focused.dataset.p40Key;
    const heading=focused===root.querySelector('h1');
    const backOrigin = savedDetailOpener;
    const backId = screen==='11' && !providerDetail &&
      focused===root.querySelector('.p40-hero-back') ? selectedId : null;
    // Input edits are retained while owner events update just the result list.
    if (screen === '11' || (!focused || !root.contains(focused))) render(); else renderResults();
    if (key) Array.from(root?.querySelectorAll('[data-p40-key]') || []).find(function(n){return n.dataset.p40Key === key;})?.focus();
    else if (backId && screen==='11' && selectedId===backId && !providerDetail && savedDetailOpener===backOrigin &&
        !focused.isConnected && document.activeElement===document.body && uniquePlace(context(),backId))
      root?.querySelector('.p40-hero-back')?.focus({preventScroll:true});
    else if (heading && !focused.isConnected && document.activeElement===document.body)
      root?.querySelector('h1')?.focus({preventScroll:true});
  }
  function openActivityPlace(trigger, signal, select, placeId, destination) {
    var owner=context(), navigation=window.TravelMateHistory;
    if (disposed || root || !owner || !trigger?.isConnected || signal.aborted || !navigation?.pushOverlayDetail) return false;
    function dismiss(restore) {
      if (!draftPicker || draftPicker.trigger!==trigger) return;
      var dialog=root;
      dialog.close(); unmount(false);
      if (restore && !signal.aborted && trigger.isConnected && same(owner,context())) {
        // Silent proof loss can leave the parent enabled during history traversal.
        destination?.refresh();
        const focus=trigger.disabled ? trigger.closest('.v121-activity-page')?.querySelector('.v121-activity-header > button.v121-round') : trigger;
        focus?.focus();
      }
    }
    function display(open) {
      if (!open) { dismiss(true); return !signal.aborted; }
      if (disposed || root || signal.aborted || !trigger.isConnected || !same(owner,context())) return false;
      var editor=trigger.closest('.v121-activity-page');
      if (!editor) return false;
      draftPicker={trigger:trigger,select:select,editor:editor,inert:editor.inert,readId:destination?.readId};
      editor.inert=true;
      identity=owner;screen=placeId?'53':'12';selectedId=placeId||null;
      root=el('dialog','p40');root.dir='rtl';
      root.setAttribute('aria-label',placeId?'דרכי הגעה לפעילות':'בחירת מקום שמור לפעילות');
      root.style.cssText='width:min(100%,42rem);max-height:90dvh;overflow:auto;border:0;padding:0';
      root.addEventListener('cancel',function(event){event.preventDefault();leaveDraftPicker();});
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
    return openActivityPlace(trigger,signal,function(place) {
      var live=context();
      if (!live || linkReadStatus(live)) { renderResults(); return false; }
      return select(place);
    },null);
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
  function openActivityDirections(trigger, placeId, signal, destination) {
    return typeof destination?.readId==='function' && typeof destination.refresh==='function' &&
      typeof placeId==='string' && placeId.length>0 && !!uniquePlace(context(),placeId) &&
      openActivityPlace(trigger,signal,null,placeId,destination);
  }
  document.addEventListener('click',function(e){if (disposed) return; var n = e.target.closest('[data-v121-view="places"],.sidebar [data-view="places"],[data-overview-attention-link][href="#places"]'); if (n) lastEntry = n;},true);
  document.addEventListener('keydown',function(e){if (e.isComposing || e.keyCode===229 || e.defaultPrevented || root?.inert || e.target?.closest?.('[data-security-dialog],.trip-notification-panel,#travelmate-ai-panel')) return; if (e.key === 'Escape' && root && screen !== '08') { e.preventDefault(); back(); }});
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
