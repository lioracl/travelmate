(function(){
 'use strict';if(!document.body.classList.contains('home-page'))return;
 var host=document.createElement('main');host.className='v121-home';host.dataset.v121Home='';
 host.id='v121-home-content';host.tabIndex=-1;
 var dateEditStatus=document.createElement('div');
 dateEditStatus.setAttribute('role','status');
 dateEditStatus.dataset.homeDateEditCancelled='';
 host.append(dateEditStatus);
 document.body.appendChild(host);
 var skipLink=document.querySelector('.tm-skip-link[href="#main-content"]');
 if(skipLink){
  skipLink.href='#'+host.id;
  skipLink.addEventListener('click',function(event){
   if(host.inert || !host.getClientRects().length)return;
   event.preventDefault();
   host.focus({preventScroll:true});
  });
 }var state={screen:'19',tripId:''},query='',filter='active',generation=0,homeDock=null,editDraft=null;
 var returnHint = null, listGeneration, renderedListAccount, editReturn = null, tripListAnnouncer;
 var consultationReturn = null, archiveReturn = null, archiveBackPending = null, archiveSummaryPending = null, restorePending = null, archivePending = null, nearbyChooser=null;
 function nearbySession(actor,session) {
  try {
   var part=session?.access_token?.split('.')[1];
   var claims=part && JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')));
   var until=Math.min(Number(session?.expires_at || claims?.exp),Number(claims?.exp))*1000;
   return session?.user?.id===actor && claims?.sub===actor && typeof claims.session_id==='string' &&
     claims.session_id && until>Date.now() ? {id:claims.session_id,until:until} : null;
  } catch (_) { return null; }
 }
 function nearbyTrips(snapshot) {
  var actor=snapshot.user?.id;
  if (!snapshot.ready || !actor) return [];
  return snapshot.trips.filter(function(trip){
   return trip.ownerId===actor && trip.v121Active===true && !trip.deletePending && !trip.deletedAt && !trip.deleted_at &&
     snapshot.trips.filter(row=>row.ownerId===actor && String(row.id)===String(trip.id)).length===1;
  });
 }
 function homeNearbyOpener(fromDock) {
  return host.querySelector(fromDock ? '[data-home-action="nav:56"]' : '[data-home-nearby]');
 }
 function pickNearbyTrip(opener) {
  var sourceScreen=state.screen, fromDock=opener.dataset.homeAction==='nav:56';
  if(nearbyChooser || (!fromDock && sourceScreen!=='19') || !opener.isConnected)return;
  var initial=data(), actor=initial.user?.id, route=location.href, cloud=window.TravelMateCloud;
  var eligible=nearbyTrips(initial);
  if(!eligible.length){message('כדי לחפש מקומות בסביבה, בחרו טיול פעיל בחשבון שלכם.');return;}
  var dialog=el('dialog','v121-home-card'), form=el('form'), label=el('label','','בחרו טיול פעיל'), select=el('select');
  var title=el('h2','','מקומות בסביבה'), empty=el('option','','בחירת טיול'), status=el('p');
  title.id='home-nearby-trip-title';dialog.setAttribute('aria-labelledby',title.id);
  dialog.dataset.homeNearbyChooser='';status.role='status';empty.value='';empty.disabled=true;
  select.required=true;select.name='trip';select.append(empty);
  eligible.forEach(function(trip){var o=el('option','',trip.name || trip.country);o.value=String(trip.id);select.append(o);});
  select.value='';label.append(select);
  var cancel=button('ביטול',()=>dialog.close(),'v121-secondary');
  var next=el('button','v121-primary','המשך למקומות בסביבה');next.type='submit';
  form.append(label,status,next,cancel);dialog.append(title,form);document.body.append(dialog);
  nearbyChooser=dialog;
  function stillHere(){
   var current=data();
   return nearbyChooser===dialog && dialog.open && state.screen===sourceScreen && location.href===route &&
    window.TravelMateCloud===cloud && current.user?.id===actor && current.generation===initial.generation;
  }
  dialog.addEventListener('close',function(){
   if(nearbyChooser===dialog)nearbyChooser=null;
   dialog.remove();
   var live=data();
   if(state.screen===sourceScreen && location.href===route && live.user?.id===actor && live.generation===initial.generation)
    homeNearbyOpener(fromDock)?.focus({preventScroll:true});
  },{once:true});
  form.addEventListener('submit',async function(event){
   event.preventDefault();
   if(next.disabled || !stillHere() || !select.value)return;
   var chosen=select.value;next.disabled=true;
   try{
    var session=nearbySession(actor,await cloud?.getSession?.());
    if(!stillHere())return;
    if(!session || !nearbyTrips(data()).some(row=>String(row.id)===chosen) || chosen!==select.value)
     throw new Error('Nearby trip unavailable');
    var nonce=crypto.randomUUID(), expires=Math.min(Date.now()+60000,session.until);
    var source=window.navigation?.currentEntry;
    if(!source?.key)throw new Error('Origin history unavailable');
    var hint={owner:actor,trip:chosen,lineage:session.id,expires,nonce,source:source.key,route,screen:sourceScreen,fromDock};
    var target=new URL('trip/custom/index.html',route);
    target.search=new URLSearchParams({id:chosen,owner:actor,view:'places',homeNearby:nonce});
    sessionStorage.setItem('travelmate:home-nearby:'+nonce,JSON.stringify(hint));
    history.replaceState(Object.assign({},history.state,{travelMateHomeNearbyReturn:hint}),'',route);
    dialog.close();
    location.assign(target.href);
   }catch(_){
    if(stillHere())status.textContent='לא ניתן לאמת את הטיול כרגע. נסו שוב או בחרו טיול אחר.';
   }finally{next.disabled=false;}
  });
  dialog.showModal();select.focus();
 }
 async function focusNearbyReturn(){
  var hint=history.state?.travelMateHomeNearbyReturn, snapshot=data(), cloud=window.TravelMateCloud;
  var sourceScreen=hint?.screen || '19';
  if(!hint || !snapshot.ready || state.screen!==sourceScreen || snapshot.user?.id!==hint.owner ||
    location.href!==hint.route || window.navigation?.currentEntry?.key!==hint.source)return;
  try{
   var session=nearbySession(hint.owner,await cloud?.getSession?.()), latest=data();
   if(session?.id===hint.lineage && history.state?.travelMateHomeNearbyReturn?.nonce===hint.nonce &&
      state.screen===sourceScreen && location.href===hint.route && cloud===window.TravelMateCloud &&
      latest.generation===snapshot.generation && latest.user?.id===hint.owner &&
      nearbyTrips(latest).some(trip=>String(trip.id)===hint.trip) &&
      [document.body,host.querySelector('h1')].includes(document.activeElement))
     homeNearbyOpener(hint.fromDock===true)?.focus({preventScroll:true});
  }catch(_){}
 }
 function retireConsultation() {
  consultationReturn?.observer?.disconnect();
  consultationReturn=null;
 }
 function consultationCurrent(scope) {
  var latest=data();
  return scope.cloud===window.TravelMateCloud && state.screen==='19' && state.tripId===scope.tripId &&
    location.href===scope.route && latest.ready && latest.user?.id===scope.actor &&
    latest.generation===scope.generation;
 }
 function openConsultation(opener) {
  var orb=document.querySelector('.ai-orb'), opened=data();
  if (!orb) { unavailable('MATE'); return; }
  if (!opened.ready || state.screen!=='19' || !opener.isConnected) { orb.click(); return; }
  retireConsultation();
  var scope={actor:opened.user?.id, generation:opened.generation, route:location.href,
    tripId:state.tripId, cloud:window.TravelMateCloud, observer:null};
  consultationReturn=scope;
  function activate() {
   if (consultationReturn!==scope) return;
   if (!consultationCurrent(scope)) { retireConsultation(); return; }
   var panel=document.getElementById('travelmate-ai-panel');
   var trigger=document.querySelector('.ai-orb');
   if (!panel?.hidden || !trigger) { retireConsultation(); return; }
   scope.observer=new MutationObserver(function(){
    if (consultationReturn!==scope || !panel.hidden) return;
    retireConsultation();
    // The Home history owner may replace the row and focus its heading during dismissal.
    queueMicrotask(function(){
     var heading=host.querySelector('h1'), active=document.activeElement;
     if (consultationReturn || !panel.hidden || !consultationCurrent(scope) ||
         (active!==document.body && active!==heading)) return;
     var rows=Array.from(host.querySelectorAll('[data-home-mate-consultation]')).filter(function(row){
      return row.isConnected && !row.disabled && !row.closest('[inert],[hidden],[aria-hidden="true"]') &&
        row.getClientRects().length && getComputedStyle(row).visibility==='visible';
     });
     (rows.length===1?rows[0]:heading)?.focus({preventScroll:true});
    });
   });
   scope.observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
   trigger.click();
   if (panel.hidden) retireConsultation();
  }
  if (document.getElementById('travelmate-ai-panel')) activate();
  else if (window.TravelMateFeatures?.ensureAssistant) {
   window.TravelMateFeatures.ensureAssistant().then(activate, function(){
    if (consultationReturn===scope) retireConsultation();
   });
  } else {
   retireConsultation();
   orb.click();
  }
 }
 function editAction(trip, snapshot) {
  var actor=snapshot.user?.id, id=String(trip.id), epoch=snapshot.generation;
  var opener=row('עריכת פרטי טיול','','pen',function(){
   if (!opener.isConnected || state.screen!=='21' || state.tripId!==id || !matchesEditor(actor,id,epoch)) return;
   editReturn={actor:actor,id:id,epoch:epoch};go('22',id);
  });
  opener.dataset.homeEditTrip=id;return opener;
 }
 function matchesEditor(actor,id,epoch) {
  var latest=data();
  return !!actor && latest.ready && latest.user?.id===actor && latest.generation===epoch &&
   latest.trips.filter(t=>String(t.id)===id && t.ownerId===actor && !t.deletePending).length===1;
 }
 function focusEdit(hint) {
  queueMicrotask(function(){
   if (state.screen!=='21' || state.tripId!==hint.id || !matchesEditor(hint.actor,hint.id,hint.epoch)) return;
   var active=document.activeElement;
   if (active!==document.body && active!==host.querySelector('h1')) return;
   var opener=host.querySelector('[data-home-edit-trip]');
   if (opener?.dataset.homeEditTrip===hint.id && !opener.disabled && opener.getClientRects().length) opener.focus({preventScroll:true});
  });
 }
 try {
  var returnKey = 'travelmate:all-trips-return';
  var storedReturn = sessionStorage.getItem(returnKey);
  sessionStorage.removeItem(returnKey);
  if (storedReturn && new URLSearchParams(location.search).get('screen') === '01') {
   var parsedReturn = JSON.parse(storedReturn);
   if (parsedReturn && parsedReturn.expires >= Date.now()) returnHint = parsedReturn;
  }
 } catch (_) {}
 async function restoreTripReturnFocus(snapshot) {
  if (!returnHint || state.screen !== '01' || !snapshot.ready) return;
  var hint = returnHint, cloud = window.TravelMateCloud;
  var accountGeneration = snapshot.generation;
  returnHint = null;
  var lineage = null, session, timer;
  try {
   if (hint.user && hint.user === snapshot.user?.id && typeof cloud?.getSession === 'function') {
    session = await Promise.race([
     cloud.getSession(),
     new Promise(resolve => { timer = setTimeout(resolve, 400); })
    ]);
    var payload = session?.access_token?.split('.')[1];
    lineage = payload && JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).session_id;
   }
  } catch (_) { /* The heading is the safe fallback. */ }
  finally { clearTimeout(timer); }
  if (state.screen !== '01' || document.activeElement !== document.body) return;
  var latest = data(), target;
  if (cloud === window.TravelMateCloud && latest.ready && hint.expires >= Date.now() &&
      latest.generation === accountGeneration && lineage && lineage === hint.lineage &&
      latest.user?.id === hint.user && session?.user?.id === hint.user &&
      latest.trips.filter(t => String(t.id) === hint.trip && String(t.ownerId) === hint.user).length === 1) {
   var targets = Array.from(host.querySelectorAll('.v121-trip-card button[data-home-trip-owner]')).filter(
    button => button.dataset.homeAction === 'trip:' + hint.trip && button.dataset.homeTripOwner === hint.user &&
      !button.disabled && !button.closest('[inert]') && button.getClientRects().length &&
      getComputedStyle(button).visibility === 'visible'
   );
   if (targets.length === 1) target = targets[0];
  }
  (target || host.querySelector('h1'))?.focus();
 }

 function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
 function icon(name){var n=el('i','fa-solid fa-'+name);n.setAttribute('aria-hidden','true');return n;}
 function button(text,fn,cls){var b=el('button',cls||'',text);b.type='button';b.addEventListener('click',fn);if(text)b.dataset.homeAction=text;return b;}
 function preserveDock(){if(homeDock&&homeDock.parentNode===host){var orb=homeDock.querySelector('.ai-orb');if(orb)document.body.append(orb);homeDock.remove();}}
 function owner(){return window.TravelMateHomeOwner;}
 function data(listPresentation=false){
  const snapshot=owner()?.snapshot() || {trips:[],user:null};
  const rows=snapshot.trips, actor=snapshot.user?.id;
  // HomeOwner verifies the cached identity even when there is no network session.
  if(!Array.isArray(rows) || !snapshot.ready || snapshot.tripList?.showTrips!==true ||
     (!actor && snapshot.tripList.phase!=='offline'))return {...snapshot,trips:[],summary:null};
  // Distinct owners can have same-id cards in an admitted list. Only the owner opens a trip.
  const key=row=>JSON.stringify([String(row?.ownerId??'').trim(),String(row?.id??'').trim()]);
  const counts=new Map();
  for(const row of rows){
   const id=key(row);
   counts.set(id,1+(counts.get(id)||0));
  }
  const trips=rows.filter(row=>{
   const id=String(row?.id??'');
   return !!id && id===id.trim() && ['number','string'].includes(typeof row.id) && counts.get(key(row))===1 &&
    typeof row.ownerId==='string' && !!row.ownerId && row.ownerId===row.ownerId.trim() &&
    (!actor || listPresentation || row.ownerId===actor) && !row.deleted && !row.deletedAt && !row.deleted_at;
  });
  // Older cached HomeOwner versions did not exclude pending deletions when computing statistics.
  const filtered=snapshot.summaryOwner===actor && !!actor;
  const retained=filtered?rows.filter(row=>row && !row.deleted && !row.deletedAt && !row.deleted_at):rows;
  const complete=trips.length===retained.length && (filtered ||
    (!('summaryOwner' in snapshot) && !trips.some(t=>t.deletePending)));
  return {...snapshot,trips,summary:complete?snapshot.summary:null};
 }
 function go(id,trip){if(window.TravelMateHomeNavigation)window.TravelMateHomeNavigation.navigate(id,trip);}
 function clearDateEditStatus() {
  dateEditStatus.textContent='';
  dateEditStatus.classList.remove('v121-notice');
 }
 function announceDateEditRetirement() {
  queueMicrotask(()=>{
   if(state.screen!=='19' || dateEditStatus.textContent)return;
   dateEditStatus.classList.add('v121-notice');
   dateEditStatus.textContent='עריכת התאריכים בוטלה בעקבות שינוי בחשבון.';
  });
 }
 function message(text){var p=host.querySelector('p.v121-notice');if(!p){p=el('p','v121-notice');p.role='status';host.appendChild(p);}p.textContent=text;}
 function unavailable(text){var b=document.activeElement,id={'מקומות קרובים':'56','התראות':'49','פרופיל':'17','עוד':'48','מקומות':'12','סיכום הטיול':'47'}[text];if(id&&b&&b.tagName==='BUTTON'){b.dataset.v121Unavailable='true';b.dataset.v121TargetScreen=id;b.setAttribute('aria-disabled','true');b.click();}else message(text+' — המסך המאושר עדיין אינו זמין');}
 function wizard(){if(!data().ready){message('החשבון נטען; אפשר להמשיך בעוד רגע');return;}var trigger=document.querySelector('[data-modal="destination"]');if(trigger)trigger.click();else unavailable('טיול חדש');}
 function nearbyRow(){
  var opener=row('לגלות מקומות לידי','בחירת טיול פעיל','location-arrow',()=>pickNearbyTrip(opener));
  opener.dataset.homeNearby='';return opener;
 }
 function currentTripList(live, actor, epoch, ownerId) {
  if (!live.ready || !ownerId || live.generation!==epoch || (live.user?.id || null)!==actor ||
      live.tripList?.showTrips!==true) return false;
  // In offline mode HomeOwner may expose the verified owner's cached rows without a session.
  return actor ? ownerId===actor : live.tripList.phase==='offline';
 }
 function openTrip(trip,view,opened){
  var live=data();
  if(!opened || trip.deletePending || !currentTripList(live,opened.user?.id || null,opened.generation,trip.ownerId))return;
  var id=String(trip.id),ownerId=String(trip.ownerId||'');
  if(!live.trips.some(row=>String(row.id)===id && row.ownerId===ownerId && !row.deletePending))return;
  location.href='trip/custom/index.html?id='+encodeURIComponent(id)+'&owner='+encodeURIComponent(ownerId)+(['plan','places'].includes(view)?'&view='+view:'');
 }
 function archiveEntryBefore(entry) {
  var previous=entry && window.navigation.entries().find(item=>item.index===entry.index-1);
  if (!previous?.url) return null;
  var url=new URL(previous.url), home=new URL('./',location.href);
  return url.origin===home.origin &&
    (url.pathname===home.pathname || url.pathname===new URL('index.html',home).pathname) &&
    url.searchParams.get('screen')==='20' && !url.searchParams.has('trip') ? previous : null;
 }
 async function archiveSessionId(actor) {
  var timer;
  try {
   var session=await Promise.race([window.TravelMateCloud?.getSession?.(),
    new Promise(resolve=>{timer=setTimeout(resolve,400);})]);
   if (session?.user?.id!==actor) return null;
   var part=session.access_token?.split('.')[1];
   var id=part && JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/'))).session_id;
   return typeof id==='string' && id ? id : null;
  } catch (_) { return null; }
  finally { clearTimeout(timer); }
 }
 function exactArchiveTrip(snapshot,id,actor) {
  var rows=snapshot.trips.filter(row=>String(row.id)===id && row.ownerId===actor);
  return rows.length===1 && rows[0].v121Active===false ? rows[0] : null;
 }
 async function openArchiveSummary(trip,opener) {
  if (archiveSummaryPending) return;
  var snapshot=data(), id=String(trip.id), actor=snapshot.user?.id, route=location.href;
  var current=exactArchiveTrip(snapshot,id,actor);
  if (state.screen!=='61' || state.tripId!==id || !snapshot.ready || !actor || !current ||
      !opener.isConnected || opener.disabled) {
   message('סיכום הטיול בארכיון אינו זמין כעת.');return;
  }
  var entry=window.navigation?.currentEntry, previous=archiveEntryBefore(entry);
  var link=previous && history.state?.travelMateArchiveFrom && {from:previous.key,entry:entry.key,
    owner:actor,trip:id,expires:Date.now()+300000};
  var attempt={entry:entry?.key,route,id,actor,generation:snapshot.generation};
  archiveSummaryPending=attempt;
  opener.disabled=true;
  try {
   if (link) link.lineage=await archiveSessionId(actor);
   var latest=data();
   if (archiveSummaryPending!==attempt || route!==location.href || window.navigation?.currentEntry?.key!==entry?.key ||
       state.screen!=='61' || state.tripId!==id || !latest.ready ||
       latest.user?.id!==actor || latest.generation!==snapshot.generation || !exactArchiveTrip(latest,id,actor)) return;
   history.replaceState(Object.assign({},history.state,{travelMateArchiveSummaryFocus:{trip:id,owner:actor},
    travelMateArchiveReturn:link?.lineage ? link : undefined}),'',location.href);
  } finally {
   if (archiveSummaryPending===attempt) {
    archiveSummaryPending=null;
    var control=host.querySelector('[data-home-action="archive-summary"]');
    if (control && state.screen==='61' && state.tripId===id && route===location.href) control.disabled=false;
   }
  }
  var url=new URL('trip/custom/index.html',location.href);
  url.searchParams.set('id',current.id);url.searchParams.set('owner',current.ownerId);
  url.searchParams.set('archiveSummary','1');
  if (entry) {
   try {
    window.navigation.updateCurrentEntry({state:{...entry.getState(),travelMateArchiveSummary:{trip:id,owner:actor}}});
   } catch (_) {}
  }
  location.assign(url.href);
 }
 function restoreArchiveSummaryFocus(snapshot) {
  var receipt=history.state?.travelMateArchiveSummaryFocus;
  if (!receipt || state.screen!=='61' || !snapshot.ready) return;
  var control=host.querySelector('[data-home-action="archive-summary"]');
  if (!control && receipt.trip===state.tripId && receipt.owner===snapshot.user?.id) return;
  var next=Object.assign({},history.state);
  delete next.travelMateArchiveSummaryFocus;
  history.replaceState(next,'',location.href);
  if (receipt.trip!==state.tripId || receipt.owner!==snapshot.user?.id ||
      !snapshot.trips.some(row=>String(row.id)===receipt.trip && row.ownerId===receipt.owner && row.v121Active===false)) return;
  if (control && !document.activeElement?.closest('input,select,textarea')) control.focus({preventScroll:true});
 }
 async function qualifyArchiveReturn(snapshot) {
  var link=history.state?.travelMateArchiveReturn, entry=window.navigation?.currentEntry;
  if (!link || !entry || state.screen!=='61' || state.tripId!==link.trip || !snapshot.ready ||
      entry.key!==link.entry || archiveEntryBefore(entry)?.key!==link.from || link.expires<Date.now() ||
      snapshot.user?.id!==link.owner || !exactArchiveTrip(snapshot,link.trip,link.owner)) return false;
  if (archiveReturn?.entry===entry.key && archiveReturn.generation===snapshot.generation) return true;
  var cloud=window.TravelMateCloud, lineage=await archiveSessionId(link.owner), latest=data();
  if (lineage!==link.lineage || !lineage || cloud!==window.TravelMateCloud ||
      window.navigation?.currentEntry?.key!==link.entry || state.screen!=='61' || state.tripId!==link.trip ||
      latest.user?.id!==link.owner || latest.generation!==snapshot.generation ||
      !exactArchiveTrip(latest,link.trip,link.owner) || link.expires<Date.now()) return false;
  archiveReturn={...link,generation:latest.generation};
  return true;
 }
 function restoreArchiveListFocus(snapshot) {
  var hint=archiveReturn;
  if (state.screen!=='20' || !hint || window.navigation?.currentEntry?.key!==hint.from ||
      !snapshot.ready || snapshot.generation!==hint.generation || snapshot.user?.id!==hint.owner ||
      hint.expires<Date.now() || !exactArchiveTrip(snapshot,hint.trip,hint.owner)) return;
  queueMicrotask(function(){
   if (archiveReturn!==hint || state.screen!=='20' || window.navigation?.currentEntry?.key!==hint.from) return;
   var current=data(), focused=document.activeElement, heading=host.querySelector('h1');
   if (current.generation!==hint.generation || current.user?.id!==hint.owner ||
       !exactArchiveTrip(current,hint.trip,hint.owner) || (focused!==heading && focused!==document.body)) return;
   var controls=[...host.querySelectorAll('.v121-archive-row')].filter(button=>
     button.dataset.homeAction==='archive:'+hint.trip && !button.disabled && button.getClientRects().length);
   if (controls.length===1) controls[0].focus({preventScroll:true});
  });
 }
 async function returnToArchive() {
  if (archiveBackPending) return;
  var entry=window.navigation?.currentEntry?.key, attempt={entry};
  archiveBackPending=attempt;
  var qualified=await qualifyArchiveReturn(data());
  if (archiveBackPending!==attempt || state.screen!=='61' || window.navigation?.currentEntry?.key!==entry) return;
  if (qualified) history.back();
  else window.TravelMateHomeNavigation?.returnToArchive();
 }
 var pendingDeletions = new Set();
 function deleteTripAction(trip, snapshot) {
  var origin = state, actor = snapshot.user?.id, epoch = snapshot.generation;
  var id = String(trip.id), demo = owner().isDemonstration?.(['21']);
  var key = JSON.stringify([actor, epoch, id]);
  function sameTarget() {
   var live = data();
   return state.screen === '21' && String(state.tripId) === id && live.ready &&
    live.user?.id === actor && live.generation === epoch;
  }
  function current() { return state === origin && sameTarget(); }
  function busy() { return pendingDeletions.has(key); }
  var control = row('מחיקת טיול', demo ? 'הדגמה בלבד' : !actor ? 'יש להתחבר כדי למחוק' :
    trip.deletePending ? 'המחיקה ממתינה לאישור. אפשר לנסות שוב' : 'הפעולה דורשת אישור', 'trash', async function () {
   if (!control.isConnected || control.disabled || !current() || busy()) return;
   if (demo) {
    if (window.confirm('הדגמת אישור מחיקה. הטיול יישאר שמור.')) message('ההדגמה הסתיימה. הטיול נשמר ללא שינוי.');
    return;
   }
   if (!actor || trip.ownerId !== actor) return;
   pendingDeletions.add(key);
   control.disabled = true;
   try {
    var removed = await owner().remove(trip.id, {userId:actor, generation:epoch, isCurrent:current});
    if (removed && current()) go('01');
   } catch (error) {
    if (current()) message(error?.code === 'LOCK_UNAVAILABLE'
     ? 'לא ניתן לנעול את נתוני הטיול. הטיול נשמר ללא שינוי.'
     : 'המחיקה לא אושרה. בדקו את החיבור ונסו שוב.');
   } finally {
    pendingDeletions.delete(key);
    // A fresh visit can have rendered a disabled button for this same request.
    if (sameTarget()) {
     var live = host.querySelector('[data-home-action="מחיקת טיול"]');
     if (live && live.dataset.homeDeleteKey === key) live.disabled = false;
    }
   }
  });
  if (!demo && actor && trip.ownerId === actor) control.dataset.homeDeleteKey = key;
  control.disabled = !demo && (!actor || trip.ownerId !== actor || busy());
  return control;
 }
 function archiveTripAction(trip, snapshot) {
  var origin=state, id=String(trip.id), actor=snapshot.user?.id, epoch=snapshot.generation;
  var entry=window.navigation?.currentEntry?.key;
  function current() {
   var latest=data();
   return state===origin && state.screen==='21' && String(state.tripId)===id &&
    window.navigation?.currentEntry?.key===entry && latest.ready &&
    latest.user?.id===actor && latest.generation===epoch;
  }
  function busy() {
   return archivePending?.origin===origin && archivePending.actor===actor && archivePending.epoch===epoch;
  }
  var control=row('העברה לארכיון','','box-archive',async function () {
   if (!actor || String(trip.ownerId)!==actor || !control.isConnected || !current() || busy()) return;
   var attempt={origin,actor,epoch};
   archivePending=attempt;
   control.disabled=true;
   try {
    await owner().update(id,{isActive:false},{userId:actor,generation:epoch,values:{isActive:trip.isActive},isCurrent:current});
    if (current()) go('20');
   } catch (error) {
    if (!current()) return;
    message(error?.message==='HOME_SYNC_PENDING' ? 'הארכוב ממתין לאישור השמירה.' :
     navigator.onLine===false ? 'הארכוב לא הושלם. יש להתחבר ולנסות שוב.' :
     'הארכוב לא הושלם. בדקו שהטיול זמין ונסו שוב.');
   } finally {
    if (archivePending===attempt) archivePending=null;
    if (current()) {
     var live=host.querySelector('[data-home-action="העברה לארכיון"]');
     if (live) live.disabled=false;
    }
   }
  });
  control.disabled=!actor || String(trip.ownerId)!==actor || busy();
  return control;
 }
 function restoreArchiveAction(trip, snapshot) {
  var id=String(trip.id), actor=snapshot.user?.id, epoch=snapshot.generation;
  var control=row('שחזור הטיול','החזרת הטיול לרשימה הפעילה','rotate-left',async function(){
   function current() {
    var latest=data();
    return latest.ready && latest.user?.id===actor && latest.generation===epoch &&
      state.screen==='61' && state.tripId===id;
   }
   if (!actor || !control.isConnected || !current() || restorePending) return;
   var latest=data().trips.filter(item=>String(item.id)===id && item.ownerId===actor);
   if (latest.length!==1) return;
   var record=latest[0], recovering=record.isActive===true;
   if (recovering ? !record.syncMutationId : record.v121Active!==false) return;
   var pending={id,actor,epoch};restorePending=pending;control.disabled=true;
   try {
    await owner().update(id,recovering ? {} : {isActive:true},{userId:actor,generation:epoch,
      values:{isActive:record.isActive},mutationId:recovering ? record.syncMutationId : undefined,isCurrent:current});
    if (!current()) return;
    clearTripFilters();go('01');
   } catch (error) {
    if (current()) message(error.message==='HOME_SYNC_PENDING' ?
      'השחזור ממתין לאישור השמירה. אפשר לבדוק שוב בלי ליצור טיול נוסף.' : 'לא ניתן לאשר את שחזור הטיול.');
   } finally {
    if (restorePending===pending) restorePending=null;
    if (current()) {
     var button=host.querySelector('[data-home-action="archive-restore"]');
     if (button) button.disabled=false;
    }
   }
  });
  control.dataset.homeAction='archive-restore';
  control.disabled=!actor || Boolean(restorePending) || (trip.v121Active!==false && !(trip.isActive===true && trip.syncMutationId));
  return control;
 }
 function image(trip){
  var value=trip.image||trip.imageUrl||'';
  if(/^https:\/\//.test(value))return value;
  var local=/^\/?assets\/v121-media\/([a-z-]+)\.jpg$/.exec(value);
  // These screenshots include historic status text. Only the current card owns that label.
  if(local?.[1]==='italy')return 'assets/v121-media/italy-clean.jpg';
  if(local?.[1]==='newyork')return '';
  if(local && (!value.startsWith('/') || /^(?:italy-clean|japan|greece)$/.test(local[1])))return value;
  var country=trip.country||'';
  if(/יפן|japan/i.test(country))return 'assets/v121-media/japan.jpg';
  if(/איטליה|italy/i.test(country))return 'assets/v121-media/italy-clean.jpg';
  if(/יוון|greece/i.test(country))return 'assets/v121-media/greece.jpg';
  return '';
 }
 function greetingUser(){
  var snapshot=data();
  return snapshot.ready&&snapshot.tripList?.phase!=='signed-out'?snapshot.user:null;
 }
 function greetingProfile(user){
  var profile=user&&window.TravelMateUserProfile?.fromUser({user_metadata:user.user_metadata});
  var name=profile?.firstName;
  return {name:name&&!name.includes('@')?name:'',greeting:profile?.greeting||'שלום'};
 }
 function greetingText(profile){return profile.greeting+(profile.name?', '+profile.name:'');}
 function showHomeInitial(button,personalization){
  var letter=Array.from(personalization.name)[0]?.toUpperCase();
  if(letter)button.textContent=letter;
  else button.replaceChildren(icon('user'));
 }
 function showHomeAvatar(button,user,personalization){
  var avatar=user?.user_metadata?.avatar_url;
  if(!/^https:\/\//.test(avatar||'')){showHomeInitial(button,personalization);return;}
  var version=generation,img=el('img');
  img.alt='';
  img.addEventListener('error',()=>{
   if(version===generation && img.isConnected && img.parentNode===button)
    showHomeInitial(button,greetingProfile(greetingUser()));
  },{once:true});
  button.replaceChildren(img);
  img.src=avatar;
 }
 function heading(title,sub,trip){
  var showGreeting=state.screen==='01'||state.screen==='19';
  var user=greetingUser(),personalization=showGreeting?greetingProfile(user):null;
  var h=el('header','v121-home-header'+(state.screen==='19'?' is-photo':''));if(state.screen==='19')h.style.backgroundImage='linear-gradient(0deg,#092c48cc,#092c4811),url(assets/v121-media/italy-clean.jpg)';if(trip&&['22','61'].includes(state.screen)&&image(trip))h.style.backgroundImage='linear-gradient(0deg,#092c48cc,#092c4811),url("'+image(trip)+'")';var tools=el('div','v121-home-tools');tools.append(button('›',()=>window.TravelMateHomeNavigation.back({'61':'20','22':'21','21':'01','20':'01','24':'23'}[state.screen]||'19',state.tripId),'v121-round'),(()=>{var b=button('',()=>{
   if(state.screen==='19' && window.TravelMateTripChangeNotifications?.openAccount(b))return;
   unavailable('התראות');
  },'v121-round');b.append(icon('bell'));return b;})(),button(personalization?'':user?.user_metadata?.full_name?.slice(0,1)||'',()=>greetingUser()?unavailable('פרופיל'):go('23'),'v121-round v121-profile'));tools.children[0].setAttribute('aria-label','חזרה');tools.children[1].setAttribute('aria-label','התראות');tools.children[2].setAttribute('aria-label',data().user?'פרופיל':'כניסה לחשבון');var profile=tools.querySelector('.v121-profile');
  if(personalization)showHomeAvatar(profile,user,personalization);
  else {
   if(profile&&!profile.textContent)profile.append(icon('user'));
   var avatar=user?.user_metadata?.avatar_url;
   if(profile&&/^https:\/\//.test(avatar||'')){profile.textContent='';var im=el('img');im.src=avatar;im.alt='';profile.append(im);}
  }
  h.append(tools,el('small','',sub||'TravelMate — הטיול שלך'),el('h1','',title));if(state.screen==='21'||(state.screen==='22'&&!(trip&&image(trip))))h.append(icon('suitcase'));if(personalization)h.prepend(el('p','v121-home-greeting',greetingText(personalization)));if(state.screen==='20')h.append(icon('box-archive'));h.querySelector('h1').tabIndex=-1;return h;}
 function leaveEditor(button, trip, opened, view) {
  if (!button.isConnected || state.screen !== '22' || String(state.tripId) !== String(trip.id)) return;
  var snapshot = data(), actor = snapshot.user?.id;
  if (!actor || !snapshot.ready || opened.user?.id !== actor || opened.generation !== snapshot.generation ||
      String(trip.ownerId || '') !== String(actor) ||
      snapshot.trips.filter(t => String(t.id) === String(trip.id)).length !== 1 ||
      !snapshot.trips.some(t => String(t.id) === String(trip.id) && t.ownerId === actor)) return;
  var form = host.querySelector('form');
  if (!form || form.dataset.scopeUser !== String(actor) || form.dataset.scopeGeneration !== String(snapshot.generation)) return;
  if (form.dataset.dirty === 'true' || form.getAttribute('aria-busy') === 'true') {
   message(view==='places'?'שמרו או בטלו את העריכה לפני פתיחת המקומות בטיול.':'שמרו או בטלו את העריכה לפני היציאה מהטופס.');
   form.querySelector('[name="name"]')?.focus();
   return;
  }
  openTrip(trip, view, opened);
 }
 function dock(){
  var nav=homeDock||(homeDock=el('nav','v121-home-dock'));if(nav.dataset.mateLease==='true')return nav;var orb=document.querySelector('.ai-orb');if(orb)orb.removeAttribute('aria-current');if(orb&&nav.contains(orb))document.body.append(orb);nav.replaceChildren();nav.setAttribute('aria-label','ניווט ראשי');nav.className='v121-home-dock';delete nav.dataset.v121Dock;
  var opened=data(),trip=opened.trips.find(t=>String(t.id)===state.tripId && !t.deletePending),tripMode=state.screen==='22'&&trip;
  if(tripMode){nav.classList.add('is-trip');nav.dataset.v121Dock='';[['overview','house','סקירה'],['plan','calendar-days','תוכנית'],['mate','','MATE'],['places','location-dot','מקומות'],['more','ellipsis','עוד']].forEach(([id,glyph,label])=>{if(id==='mate'){var slot=el('div','v121-home-orb-host');if(orb)slot.append(orb);else slot.append(el('small','','MATE נטען'));slot.append(el('small','','MATE'));nav.append(slot);return;}var b=button('',()=>id==='more'?unavailable('עוד'):leaveEditor(b,trip,opened,id));b.dataset.homeAction='trip-nav:'+id;if(id==='overview')b.setAttribute('aria-current','page');b.append(icon(glyph),el('small','',label));nav.append(b);});return nav;}
  [['19','house','בית'],['56','location-dot','מקומות'],['02','plus','טיול חדש'],['01','suitcase','הטיולים שלי'],['more','ellipsis','עוד']].forEach(([id,glyph,label])=>{var b=button('',()=>id==='02'?wizard():id==='more'?unavailable('עוד'):id==='56'?pickNearbyTrip(b):go(id));b.dataset.homeAction='nav:'+id;b.append(icon(glyph),el('small','',label));if(id===state.screen||(id==='01'&&['20','21','61'].includes(state.screen)))b.setAttribute('aria-current','page');if(id==='02')b.classList.add('v121-home-new');nav.append(b);});return nav;
 }

 function row(title,detail,glyph,action){var b=button('',action,'v121-home-row');b.dataset.homeAction=title;b.append(icon(glyph),el('span','',title),el('small','',detail),el('b','','‹'));return b;}
 function appendTripDates(node,trip){
  var dates=[['מ־',trip.start],['עד ',trip.end]].filter(pair=>pair[1]);
  if(!dates.length){node.append(document.createTextNode('תאריכים לא הוגדרו'));return;}
  node.setAttribute('role','group');
  node.setAttribute('aria-label',dates.map(([prefix,date])=>prefix+date).join(' '));
  dates.forEach(([,date],index)=>{
   if(index)node.append(document.createTextNode(' — '));
   var endpoint=el('bdi'), time=el('time','',date);
   endpoint.dir='ltr';
   time.dateTime=date;
   endpoint.append(time);
   node.append(endpoint);
  });
 }
 function tripListRoute(trip) {
  var actor=renderedListAccount, epoch=listGeneration, origin=state.screen, archived=trip.v121Active===false;
  return function () {
   if (!this.isConnected || state.screen!==origin) return;
   var live=data();
   if (!currentTripList(live,actor || null,epoch,trip.ownerId)) return;
   var rows=live.trips.filter(t=>String(t.id)===String(trip.id));
   if (rows.length!==1 || rows[0].ownerId!==trip.ownerId || (rows[0].v121Active===false)!==archived) return;
   go(archived && !rows[0].deletePending?'61':'21',trip.id);
  };
 }
 function archiveRow(trip){var b=button('',tripListRoute(trip),'v121-archive-row');b.dataset.homeAction='archive:'+trip.id;b.dataset.homeTripOwner=String(trip.ownerId||'');var copy=el('span','v121-archive-copy');var dates=el('small');appendTripDates(dates,trip);copy.append(el('strong','',trip.name||trip.city||trip.country||'טיול'),dates);b.append(icon('suitcase'),copy,el('span','v121-archive-status','ארכיון'));return b;}
 function tripStatus(trip){
  if(trip.v121Active===false || trip.isActive===false)return ['archive','בארכיון'];
  var local=new Date();
  var today=[local.getFullYear(),String(local.getMonth()+1).padStart(2,'0'),String(local.getDate()).padStart(2,'0')].join('-');
  var iso=/^\d{4}-\d{2}-\d{2}$/;
  if(iso.test(trip.end) && trip.end<today)return ['past','הסתיים'];
  if(iso.test(trip.start) && trip.start>today){
   var days=(Date.parse(trip.start)-Date.parse(today))/86400000;
   return days<=7?['soon','בקרוב']:['planned','מתוכנן'];
  }
  if(iso.test(trip.start) && iso.test(trip.end))return ['current','בטיול'];
  return ['planned','פעיל'];
 }
 function tripDuration(trip) {
  if (trip.days != null && trip.days !== '') return Number(trip.days);
  function midnight(value) {
   if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
   var time = Date.parse(value + 'T00:00:00Z');
   return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? time : NaN;
  }
  return (midnight(trip.end) - midnight(trip.start)) / 86400000 + 1;
 }
 function tripCard(trip,opened){var card=el('article','v121-trip-card');var b=button('',trip.deletePending?tripListRoute(trip):()=>{if(b.isConnected)openTrip(trip,undefined,opened);});b.dataset.homeAction='trip:'+trip.id;b.dataset.homeTripOwner=String(trip.ownerId||'');var source=image(trip),status=tripStatus(trip);
  var textStatus=el('small','v121-trip-text-status',status[1]);
  var copy=el('span','v121-trip-copy');
  if(source){
   var im=el('img'),media=el('span','v121-trip-media'),badge=el('span','v121-trip-status');
   im.alt='';badge.dataset.status=status[0];badge.append(icon('plane'),el('span','',status[1]));
   im.addEventListener('error',()=>{
    if(!b.isConnected||media.parentNode!==b)return;
    media.remove();dates.after(textStatus);
   },{once:true});
   media.append(im,badge);b.append(media);im.src=source;
  }
  copy.append(el('strong','',trip.name||trip.country));
  var locationLabel=[trip.city,trip.country].map(value=>String(value??'').trim()).filter(Boolean).join(' · ');
  if(locationLabel)copy.append(el('span','',locationLabel));
  var dates=el('small','v121-trip-dates');dates.append(icon('calendar-days'));appendTripDates(dates,trip);copy.append(dates);if(!source)copy.append(textStatus);var metrics=el('small','v121-trip-indicators'),days=tripDuration(trip);
  if(Number.isFinite(days)&&days>0){
   var day=el('span');
   day.append(icon('sun'),document.createTextNode(days===1?'יום אחד':days+' ימים'));
   metrics.append(day);
  }
  if(Array.isArray(trip.savedPlaces)){
   var places=trip.savedPlaces.length,place=el('span');
   place.append(icon('location-dot'),document.createTextNode(places===1?'מקום אחד':places+' מקומות'));
   metrics.append(place);
  }
  if(metrics.children.length)copy.append(metrics);
  b.append(copy);var menu=button('⋮',tripListRoute(trip),'v121-trip-menu');menu.setAttribute('aria-label','פעולות הטיול'+(trip.name||trip.country?': '+(trip.name||trip.country):''));menu.dataset.homeAction='menu:'+trip.id;menu.dataset.homeTripOwner=b.dataset.homeTripOwner;card.append(b,menu);return card;}
 function clearTripFilters() { query = ''; filter = 'active'; }
 function normalizeTripSearch(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('he').trim().replace(/\s+/g, ' ');
 }
 function matchesTripSearch(trip, search) {
  if (!search) return true;
  var fields = [trip.name, trip.city, trip.country];
  if (Array.isArray(trip.savedPlaces)) fields.push(...trip.savedPlaces.map(place => place?.name));
  return fields.some(field => normalizeTripSearch(field).includes(search));
 }
 function consultationRow() {
  var opener=row('להתייעץ עם MATE','טיפים לתכנון שבוחרים להפעיל','comments',()=>openConsultation(opener));
  opener.dataset.homeMateConsultation='';
  return opener;
 }
 function announceTripList(message) {
  if (!tripListAnnouncer) {
   tripListAnnouncer = el('span','sr-only');
   tripListAnnouncer.setAttribute('role','status');
   host.append(tripListAnnouncer);
  }
  if (tripListAnnouncer.textContent !== message) tripListAnnouncer.textContent = message;
 }
 // Each asynchronous account opening belongs to one exact visit and identity.
 var accountVisit=null;
 async function showAccountForm(view){
  if(!view.current())return;
  try{
   const opened=await view.api.openAccount(view.mode,()=>view.current());
   if(opened===false || !view.current())return;
   const panel=document.querySelector('[data-cloud-account]');
   if(!panel)return;
   let guest=panel.querySelector('[data-native-guest]');
   if(!guest){
    guest=button('להמשיך כאורח',()=>{});
    guest.dataset.nativeGuest='';guest.dataset.v121Unavailable='true';guest.dataset.v121TargetScreen='80';
    guest.setAttribute('aria-disabled','true');panel.append(guest);
   }
   guest.hidden=view.mode!=='login';
  }catch(_){
   if(view.current())message('לא ניתן לפתוח את טופס החשבון כעת');
  }
 }
 const inspirationSource=document.querySelector('[data-v121-home-carousel-source]');
 const inspirationCovers=['japan.jpg','italy-clean.jpg','tower.jpg','park.jpg','greece.jpg'];
 const publicTripRoutes=new Set(['trip/japan-2027/index.html','trip/italy-2028/index.html']);
 const inspirationSlides=Array.from(inspirationSource?.querySelectorAll('[data-carousel-slide]')||[])
  .map((node,index)=>({
   title:node.querySelector('h2')?.textContent,
   description:node.querySelector('p')?.textContent,
   label:node.querySelector('a,button')?.textContent.trim(),
   href:node.querySelector('a')?.getAttribute('href'),
   cover:inspirationCovers[index],
   initial:node.classList.contains('active')
  })).filter(slide=>slide.title&&slide.cover);
 let inspirationIndex=Math.max(0,inspirationSlides.findIndex(slide=>slide.initial));
 let inspirationVisit=null;
 function publicInspiration(){
  const region=el('section','v121-home-card v121-home-inspiration');
  region.setAttribute('aria-label','רעיונות ליעד הבא');
  const card=el('article','v121-home-inspiration-card'),cover=el('img');
  cover.alt='';cover.decoding='async';
  const details=el('div','v121-home-inspiration-copy');
  card.append(cover,details);
  const controls=el('div','v121-home-inspiration-controls');
  const visit=inspirationVisit=new AbortController(), {signal}=visit;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer,paused=motion.matches;
  function paint(){
   const slide=inspirationSlides[inspirationIndex];
   cover.src='assets/v121-media/'+slide.cover;
   const action=publicTripRoutes.has(slide.href)?el('a','v121-home-inspiration-link',slide.label):button(slide.label,wizard);
   if(action instanceof HTMLAnchorElement)action.href=slide.href;
   details.replaceChildren(el('h2','',slide.title),el('p','',slide.description),action);
  }
  function schedule(){
   clearTimeout(timer);
   if(signal.aborted||paused||motion.matches||document.hidden||
      region.matches(':hover')||region.contains(document.activeElement))return;
   timer=setTimeout(()=>move(1),3800);
  }
  function move(step){
   if(signal.aborted||!region.isConnected)return;
   inspirationIndex=(inspirationIndex+step+inspirationSlides.length)%inspirationSlides.length;
   paint();
   schedule();
  }
  const pause=button('השהיית דפדוף',()=>{
   paused=!paused;
   pause.textContent=paused?'המשך דפדוף':'השהיית דפדוף';
   pause.setAttribute('aria-pressed',String(paused));
   schedule();
  });
  pause.textContent=paused?'המשך דפדוף':'השהיית דפדוף';
  pause.setAttribute('aria-pressed',String(paused));
  pause.hidden=motion.matches;
  controls.append(button('היעד הקודם',()=>move(-1)),pause,button('היעד הבא',()=>move(1)));
  for(const event of ['focusin','pointerenter','pointerleave'])region.addEventListener(event,schedule,{signal});
  region.addEventListener('focusout',()=>queueMicrotask(schedule),{signal});
  document.addEventListener('visibilitychange',schedule,{signal});
  motion.addEventListener('change',()=>{pause.hidden=motion.matches;schedule();},{signal});
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  region.append(card,controls);
  paint();schedule();
  return region;
 }
 function accountEntry(snapshot){
  const visit=state, api=owner(), actor=snapshot.user.id;
  function current(){
   if(state!==visit || owner()!==api)return false;
   const live=api.snapshot();
   return live.ready && live.user?.id===actor && live.generation===snapshot.generation;
  }
  const entry=row('החשבון שלי','שינוי סיסמה וניהול החשבון','lock',()=>{
   if(entry.isConnected && current())void api.openAccount(null,current);
  });
  entry.dataset.cloudAccountOpen='';
  entry.dataset.homeAccountEntry='';
  entry.setAttribute('aria-label','החשבון שלי');
  entry.setAttribute('aria-haspopup','dialog');
  return entry;
 }
 function render(refresh){
  if(!owner())return;
  if(window.TravelMateProfile40?.isOpen()&&window.TravelMateProfile40.refresh())return;
  var d = data(state.screen==='01' || state.screen==='20');
  // A trip list update on the same dashboard must not cancel a newer account dialog.
  const keepAccount=refresh===true && state.screen==='19' && d.ready && d.user?.id &&
    d.user.id===renderedListAccount && d.generation===listGeneration;
  var refocusSummary=state.screen==='61' && d.ready && d.generation===listGeneration &&
    d.user?.id===renderedListAccount && document.activeElement?.matches('[data-home-action="archive-summary"]') &&
    exactArchiveTrip(d,state.tripId,renderedListAccount);
  var openDateForm=host.querySelector('form[data-scope-generation]');
  if(openDateForm && (!d.ready || openDateForm.dataset.scopeUser!==String(d.user?.id||'') ||
     openDateForm.dataset.scopeGeneration!==String(d.generation))){
   openDateForm.remove();
   editDraft=null;
   announceDateEditRetirement();
  }
  // An owner refresh can run inside the account event, before Home navigation resets the route.
  if (!d.ready || listGeneration !== d.generation) clearTripFilters();
  listGeneration = d.generation;
  renderedListAccount = d.ready ? d.user?.id : null;
  var trip=d.trips.find(t=>String(t.id)===state.tripId && (state.screen==='21'||!t.deletePending)),dirty=host.querySelector('form[data-dirty=true]');
  const pendingForm=dirty || (openDateForm?.getAttribute('aria-busy')==='true'?openDateForm:null);
  if(state.screen==='22' && trip && pendingForm?.isConnected &&
     pendingForm.dataset.scopeUser===String(d.user?.id||'') &&
     pendingForm.dataset.scopeGeneration===String(d.generation) && pendingForm.dataset.scopeTrip===state.tripId)return;
  if(editDraft&&(editDraft.userId!==String(d.user?.id||'')||editDraft.generation!==d.generation))editDraft=null;if(dirty&&trip&&dirty.dataset.scopeUser===String(d.user?.id||'')&&dirty.dataset.scopeGeneration===String(d.generation)){editDraft={userId:dirty.dataset.scopeUser,generation:d.generation,tripId:dirty.dataset.scopeTrip,values:Object.fromEntries([...dirty.querySelectorAll('input[name],textarea[name],select[name]')].map(n=>[n.name,n.value])),baseline:JSON.parse(dirty.dataset.baseline)};}preserveDock();generation++;
  inspirationVisit?.abort();inspirationVisit=null;
  for(const child of Array.from(host.childNodes)) { if(child!==dateEditStatus && child!==tripListAnnouncer)child.remove(); }
  document.body.dataset.homeScreen=state.screen;host.dataset.screenId=state.screen;
  if (tripListAnnouncer && !['01','20'].includes(state.screen)) announceTripList('');
  if(state.screen==='19'){host.append(heading('בית אישי — דשבורד','השראה למסע · לא טיול פעיל'));var stats=el('div','v121-home-stats');fillDashboardStats(stats,d);var box=el('section','v121-home-card');box.append(el('h2','','מה נרצה לעשות?'),row('להמשיך לטיולים שלי','רשימת טיולים, מצב וארכיון','suitcase',()=>go('01')),nearbyRow(),consultationRow());
   if(d.ready && d.user?.id)box.append(accountEntry(d));
   host.append(stats,box);if(!d.user&&inspirationSlides.length)host.append(publicInspiration());}
  else if(['01','20'].includes(state.screen)){host.append(heading(state.screen==='01'?'הטיולים שלי':'ארכיון טיולים','כל הטיולים שלך, במקום אחד'));var search=el('input','v121-home-search');search.type='search';search.placeholder='חיפוש טיולים, יעדים או מקומות…';search.value=query;search.setAttribute('aria-label','חיפוש טיולים');var results=el('section','v121-home-results');
   var listRender = generation;
   var scope = d.tripList || {phase:d.ready?'confirmed':'initial',showTrips:d.ready};
   var available = scope.showTrips ? d.trips : [];
   var countKnown = d.user?.id && scope.showTrips &&
    (available.length > 0 || scope.phase === 'confirmed' || scope.phase === 'local');
   var activeTotal = countKnown ? available.filter(t=>t.v121Active===true).length : null;
   var pending = scope.phase === 'initial' || scope.phase === 'loading';
   search.disabled = !scope.showTrips;
   results.setAttribute('aria-busy', String(pending));
   results.setAttribute('data-home-trip-list-state', scope.phase);
   function list() {
    results.replaceChildren();
    var cached = available.length > 0;
    var messages = {
     initial: 'הטיולים נטענים…',
     loading: cached ? 'מסנכרנים את הטיולים. בינתיים מוצגים הטיולים השמורים במכשיר.' : 'הטיולים נטענים…',
     offline: cached ? 'אין חיבור לרשת. מוצגים הטיולים השמורים במכשיר.' : 'אין חיבור לרשת ואין מידע מקומי זמין על הטיולים.',
     failed: cached ? 'סנכרון הטיולים נכשל. הטיולים השמורים עדיין זמינים.' : 'לא הצלחנו לטעון את הטיולים. אפשר לנסות שוב.',
     unavailable: 'פרטי הטיולים אינם זמינים כרגע.',
     'signed-out': 'התחברו לחשבון כדי להציג טיולים.',
     local: cached ? '' : 'אין טיולים שמורים במסלול המקומי.',
     conflict: 'התנגשות בין גרסאות. השינויים במכשיר נשמרו לבדיקה ולא הוחלפו.',
     unconfirmed: cached ? 'מוצגים הטיולים השמורים במכשיר.' : 'מידע עדכני על הטיולים אינו זמין כרגע.'
    };
    var status = messages[scope.phase];
    if (status) {
     var notice = el('p','v121-home-empty',status);
     if (scope.phase === 'conflict') notice.setAttribute('role','alert');
     results.append(notice);
    }
    if (scope.retry || scope.retryPending) {
     var retry = button('נסו שוב',function(){
      if (scope.retry && retry.isConnected && listRender === generation) void owner().retryTripList(
       ()=>retry.isConnected && listRender === generation && document.visibilityState === 'visible');
     },'v121-secondary');
     retry.dataset.homeListRetry = '';
     retry.setAttribute('aria-disabled', String(Boolean(scope.retryPending)));
     results.append(retry);
    }
    var searchTerm = available.length || countKnown ? normalizeTripSearch(query) : '';
    var matches = available.filter(t=>(state.screen==='20'?t.v121Active===false:filter==='all'||
     (filter==='active'?t.v121Active===true:t.v121Active===false))&&
     matchesTripSearch(t, searchTerm));
    var resultText = '';
    if(searchTerm){
     resultText = state.screen==='20' ?
      (matches.length ? 'טיולים בארכיון התואמים לחיפוש: '+matches.length : 'לא נמצאו טיולים בארכיון התואמים לחיפוש.') :
      (matches.length ? 'תוצאות החיפוש: '+matches.length : 'לא נמצאו טיולים התואמים לחיפוש.');
     var resultCount = el('p','v121-home-empty',resultText);
     resultCount.dataset.homeFilteredCount = String(matches.length);
     results.append(resultCount);
    }
    matches.forEach(t=>results.append(state.screen==='20'?archiveRow(t):tripCard(t,d)));
    if (!resultText && !matches.length && (cached || scope.phase === 'confirmed')) {
     results.append(el('p','v121-home-empty',cached && scope.phase!=='confirmed'
      ? 'אין טיולים שמורים התואמים לסינון.' : 'אין טיולים בתצוגה זו'));
    }
    var countText = activeTotal===null ? '' : 'סך הטיולים הפעילים: '+activeTotal+'.';
    if (resultText || countText || d.tripList) {
     announceTripList([status,resultText||(scope.phase==='confirmed'?'רשימת הטיולים מעודכנת.':''),countText].filter(Boolean).join(' '));
    }
   }
   search.addEventListener('input',()=>{
    if (!scope.showTrips || !search.isConnected || listRender !== generation) return;
    query=search.value;
    list();
   });
   if(state.screen==='20') search.style.minBlockSize='44px';
   if(state.screen==='20') search.addEventListener('keydown',event=>{
    if(event.key!=='Escape' || event.isComposing || !search.value || !search.isConnected || listRender!==generation) return;
    event.preventDefault();
    search.value=query='';
    list();
   });
   var tabs=el('div','v121-home-tabs');[['active','פעילים'],['all','כל הטיולים'],['archive','ארכיון']].forEach(([id,label])=>{var tab=button(label,()=>{if(id==='archive'){go('20');return;}
    filter=id;
    if(state.screen!=='01'){go('01');return;}
    Array.from(tabs.children).forEach(control=>control.setAttribute('aria-pressed',String(control===tab)));
    list();});if(id==='active'&&activeTotal!==null){var total=el('span','',' ('+activeTotal+')');total.dataset.homeActiveCount='';tab.setAttribute('aria-label',label);tab.append(total);}tab.setAttribute('aria-pressed',String(state.screen==='20'?id==='archive':id===filter));tabs.append(tab);});if(state.screen==='20'){var archive=el('section','v121-home-card v121-archive-card');archive.append(el('h2','','טיולים בארכיון'),el('p','v121-archive-info','טיולים שהועברו לארכיון, לקריאה ולזיכרונות. הפרטים נשארים שמורים.'),results);var info=archive.querySelector('.v121-archive-info');info.prepend(icon('circle-info'));var archiveBack=button('חזרה לטיולים שלי',()=>go('01'),'v121-archive-back');archiveBack.prepend(icon('arrow-right'));var archiveSearch=el('div','v121-home-searchbar');archiveSearch.append(search);host.append(tabs,archiveSearch,archive,archiveBack);}else{var searchbar=el('div','v121-home-searchbar');searchbar.append(search,button('+ טיול חדש',wizard,'v121-primary'));host.append(searchbar,tabs,results);}list();}
  else if(['21','22','61'].includes(state.screen)&&trip){host.append(heading(state.screen==='22'?'עריכת פרטי טיול':state.screen==='61'?'ארכיון — פרטי טיול':'פעולות הטיול',trip.name||trip.country,trip));if(state.screen==='61'){var stats=el('div','v121-home-stats');[[trip.days||'—','ימים'],[Array.isArray(trip.memories)?trip.memories.length:'—','זיכרונות'],[Array.isArray(trip.expenses)?trip.expenses.length:'—','הוצאות']].forEach(pair=>{var cell=el('div');cell.append(el('strong','',String(pair[0])),el('small','',pair[1]));stats.append(cell);});host.append(stats);}var box=el('section','v121-home-card');if(state.screen==='22'){var form=el('form');[['name','שם הטיול','text'],['city','יעד','text'],['start','תאריך יציאה','date'],['end','תאריך חזרה','date'],['description','תיאור','text']].forEach(([key,label,type])=>{var l=el('label','',label),input=el('input');input.name=key;input.type=type;input.value=editDraft&&editDraft.tripId===String(trip.id)?editDraft.values[key]||'':trip[key]||'';input.disabled=!d.ready;if(key!=='description')input.required=true;l.append(input);form.append(l);});var status=el('p');status.role='alert';var save=el('button','v121-primary','שמירת שינויים');save.type='submit';save.prepend(icon('floppy-disk'));var cancel=button('ביטול',()=>{editDraft=null;form.dataset.dirty='false';go('21',trip.id);},'v121-edit-cancel');cancel.prepend(icon('xmark'));form.append(status,save,cancel);var scope={userId:String(trip.ownerId||''),generation:d.generation,mutationId:trip.syncMutationId,values:{}};['name','city','start','end','description'].forEach(k=>scope.values[k]=String(trip[k]??''));if(editDraft&&editDraft.tripId===String(trip.id)){scope.values=editDraft.baseline;form.dataset.dirty='true';}form.dataset.baseline=JSON.stringify(scope.values);form.dataset.scopeUser=scope.userId;form.dataset.scopeGeneration=String(scope.generation);form.dataset.scopeTrip=String(trip.id);form.addEventListener('input',()=>{form.dataset.dirty='true';});var version=generation,saving=false;
     var review=el('section','v121-range-review');
     review.hidden=true;
     review.tabIndex=-1;
     review.dataset.homeRangeReview='';
     function reviewDates(){
      review.hidden=true;
      review.replaceChildren();
      review.removeAttribute('role');
      if(version!==generation || !form.isConnected || !window.TravelMateCloud?.reviewOwnedHomeDates)return false;
      var start=form.elements.start.value,end=form.elements.end.value;
      if(!start || !end || start>end)return false;
      var items;
      try { items=window.TravelMateCloud.reviewOwnedHomeDates(trip.id,scope.userId,scope.generation,start,end); }
      catch (_) { return false; }
      if(!items.length)return false;
      var labels={activities:'פעילות',expenses:'הוצאה',savedPlaces:'מקום שמור',memories:'זיכרון',transport:'נסיעה',
       flights:'טיסה',hotels:'מלון',lodging:'לינה',accommodations:'לינה',bookings:'הזמנה',dayNotes:'הערה ליום',dayModes:'הגדרת יום'};
      var list=el('ul');
      items.forEach(item=>{
       var li=el('li');
       li.dataset.rangeKind=item.field;
       li.dataset.rangeItem=item.id;
       var label=labels[item.field]||'פריט בתוכנית';
       li.append(el('span','',item.name ? label+' · '+item.name : label),el('bdi','',item.date));
       list.append(li);
      });
      review.setAttribute('role','alert');
      review.append(el('strong','','פריטים שיישארו מחוץ לטווח הטיול'),list,
       el('span','','כדי לשמור, בחרו תאריכים שכוללים את הפריטים האלה או חזרו לטיול ועדכנו אותם. השינויים טרם נשמרו.'));
      if(!review.isConnected)form.insertBefore(review,status);
      review.hidden=false;
      return true;
     }
     form.addEventListener('input',event=>{
      if(event.target.name==='start'||event.target.name==='end'){
       status.textContent='';
       reviewDates();
      }
     });
     form.addEventListener('keydown',event=>{
      if (event.key==='Escape' && !event.isComposing && !saving && version===generation && form.isConnected) {
       event.preventDefault();
       cancel.click();
      }
     });
     form.addEventListener('submit',async e=>{
      e.preventDefault();
      if(version!==generation||saving||!form.isConnected)return;
      var fields={},route=location.href;
      new FormData(form).forEach((v,k)=>{if(String(v)!==scope.values[k])fields[k]=v;});
      var controls=[...form.querySelectorAll('input,button[type=submit]')],disabled=controls.map(n=>n.disabled);
      var opener=document.activeElement;
      var isCurrent=()=>version===generation&&form.isConnected&&location.href===route&&state.screen==='22'&&state.tripId===String(trip.id);
      saving=true;
      if(Object.keys(fields).length)form.dataset.dirty='true';
      controls.forEach(n=>n.disabled=true);
      form.setAttribute('aria-busy','true');
      status.textContent='';
      status.tabIndex=-1;
      status.setAttribute('aria-label','שמירת פרטי הטיול');
      if(controls.includes(opener))status.focus({preventScroll:true});
      try{
       await owner().update(trip.id,fields,{...scope,isCurrent});
       if(!isCurrent())return;
       editDraft=null;form.dataset.dirty='false';go('21',trip.id);
      }catch(error){
       if(isCurrent()){
        var datesChanged=Object.hasOwn(fields,'start')||Object.hasOwn(fields,'end');
        var stale=['TRIP_EDIT_CONFLICT','TRIP_FIELD_CONFLICT','REBASE_REQUIRED','ITINERARY_AUTHORITY_UNAVAILABLE'].includes(error.message);
        if(error.message==='TRIP_CONFLICT'){
         review.hidden=true;
         review.replaceChildren();
         status.textContent='קיימת התנגשות בין גרסאות הטיול. השינוי נשמר במכשיר בלבד. יש להשוות את הגרסאות לפני שמירה נוספת.';
        }else if(datesChanged && (error.message==='TRIP_DATE_RANGE_REVIEW'||stale)){
         if(reviewDates())review.focus();
         else status.textContent='לא ניתן לאמת את טווח הטיול. יש לפתוח מחדש את העריכה ולבדוק את התאריכים לפני השמירה.';
        }else if(error.message==='INVALID_TRIP_DATES')status.textContent='בחרו טווח תקין של יום אחד עד 60 ימים.';
        else status.textContent=error.message==='HOME_SYNC_PENDING'?'השמירה טרם אושרה. הטיוטה נשארה פתוחה.':'השמירה לא הושלמה: '+error.message;
       }
      }finally{
       saving=false;
       if(isCurrent()){
        form.removeAttribute('aria-busy');
        controls.forEach((n,i)=>n.disabled=disabled[i]);
        if(document.activeElement===status&&controls.includes(opener)&&!opener.disabled)opener.focus({preventScroll:true});
       }
      }
     });box.append(form);}else if(state.screen==='61'){
   var backToArchive=row('חזרה לארכיון','חזרה לרשימת הטיולים בארכיון','box-archive',returnToArchive);
   var returnGlyph=backToArchive.querySelector('b');
   returnGlyph.textContent='›';
   returnGlyph.setAttribute('aria-hidden','true');
   var summary=row('סיכום הטיול','הטיול והפרטים שנשמרו','chart-simple',()=>openArchiveSummary(trip,summary));
   summary.dataset.homeAction='archive-summary';
   summary.disabled=Boolean(archiveSummaryPending && archiveSummaryPending.id===String(trip.id) &&
    archiveSummaryPending.actor===d.user?.id && archiveSummaryPending.generation===d.generation &&
    archiveSummaryPending.route===location.href && archiveSummaryPending.entry===window.navigation?.currentEntry?.key);
   box.append(el('h2','',trip.name||trip.country),summary,restoreArchiveAction(trip,d),backToArchive,row('פעולות נוספות','עריכת פרטי הטיול','ellipsis',()=>go('21',trip.id)));
  }else{
   const open=row('פתיחת הטיול','','suitcase',()=>{
    if(open.isConnected && state.screen==='21' && state.tripId===String(trip.id))openTrip(trip,undefined,d);
   });
   const edit=editAction(trip,d),archive=archiveTripAction(trip,d);
   if(trip.deletePending)open.disabled=edit.disabled=archive.disabled=true;
   box.append(open,edit,archive,deleteTripAction(trip,d));
  }host.append(box);}
  else if(['23','24'].includes(state.screen)&&d.user){host.append(heading('החשבון כבר מחובר','TravelMate'),button('חזרה לבית',()=>go('19'),'v121-primary'));}
  else if(['23','24'].includes(state.screen)){
   const visit=state, api=owner(), login=visit.screen==='23';
   const mode=login?'login':visit.authMode==='recovery'?'recovery':'signup';
   const panel=el('section','v121-home-card');
   const initial=accountVisit?.route!==visit || accountVisit.api!==api || accountVisit.epoch!==d.generation;
   if(initial){
    accountVisit={api,route:visit,mode,epoch:d.generation,current(){
     if(accountVisit!==this || state!==visit || owner()!==api)return false;
     const live=data();
     return !live.user && live.generation===this.epoch;
    }};
   }
   const view=accountVisit;
   host.append(heading(login?'כניסה לחשבון':'הרשמה ושחזור גישה','TravelMate'));
   panel.append(el('h2','','החשבון שלי'),
    row(login?'התחברות':mode==='recovery'?'שחזור גישה':'הרשמה','פתיחת טופס החשבון המאובטח','lock',()=>{if(panel.isConnected)void showAccountForm(view);}),
    row(login?'הרשמה / שחזור':'חזרה להתחברות','ללא שליחת פרטים אוטומטית','key',()=>{
     if(panel.isConnected && view.current())go(login?'24':'23');
    }));
   host.append(panel);
   if(initial)void showAccountForm(view);
  }
  else {host.append(heading('הטיול אינו זמין','ההרשאה או בחירת הטיול השתנו'),button('חזרה לטיולים',()=>go('01'),'v121-primary'));}
  if(!['23','24'].includes(state.screen) || d.user){
   accountVisit=null;
   if(!keepAccount)owner().closeAccount();
  }
  var note=el('p','v121-home-foot','TravelMate');host.append(note);var bottom=dock();if(bottom.dataset.mateLease!=='true')host.append(bottom);
  void restoreTripReturnFocus(d);
  restoreArchiveSummaryFocus(d);
  if (refocusSummary) host.querySelector('[data-home-action="archive-summary"]')?.focus({preventScroll:true});
  if (state.screen==='61') void qualifyArchiveReturn(d);
  else restoreArchiveListFocus(d);
 }
 function bind(){if(window.TravelMateHomeNavigation){window.TravelMateHomeNavigation.bind(s=>{
  var hint=state.screen==='22' && s.screen==='21' && editReturn;
  var editing=state.screen==='21' && s.screen==='22' && editReturn;
  if(s.screen!=='22')editReturn=null;
  archiveBackPending=null;
  archiveSummaryPending=null;
  if(s.screen!=='19' || s.tripId!==state.tripId)retireConsultation();
  if(s.screen!==state.screen || s.tripId!==state.tripId)nearbyChooser?.close();
  if(s.screen!=='19')clearDateEditStatus();
  state=s;render();if(hint)focusEdit(hint);
  if(editing)queueMicrotask(function(){
   if(state.screen!=='22' || state.tripId!==editing.id || editReturn!==editing ||
      !matchesEditor(editing.actor,editing.id,editing.epoch))return;
   var focused=document.activeElement;
   if(focused!==document.body && focused!==host.querySelector('h1'))return;
   host.querySelector('form [name="start"]:enabled')?.focus({preventScroll:true});
  });
 });return;}setTimeout(bind,50);}bind();
 function fillDashboardStats(stats,source){
  for(const [key,label] of [['nextTrip','הטיול הקרוב'],['todayActivities','פעילויות היום']]){
   let value=stats.querySelector('.v121-home-'+key);
   if(!value){
    const item=el('div');
    value=el('strong','v121-home-'+key);
    value.dir='auto';item.append(value,el('small','',label));stats.append(item);
   }
   value.textContent=String(source.summary?.[key]??'—');
  }
 }
 function refreshDashboard(){
  if(state.screen!=='19' || document.hidden)return;
  const stats=host.querySelector('.v121-home-stats');
  if(!stats)return;
  const latest=data();
  const same=latest.generation===listGeneration && latest.user?.id===renderedListAccount;
  fillDashboardStats(stats,same?latest:{});
 }
 window.addEventListener('pageshow',refreshDashboard);
 window.addEventListener('focus',refreshDashboard);
 window.addEventListener('travelmate:user-profile-ready',refreshDashboard);
 window.addEventListener('visibilitychange',refreshDashboard,true);
 function updateGreeting(){
  var greeting=host.querySelector('.v121-home-greeting');
  if(!greeting)return;
  var personalization=greetingProfile(greetingUser());
  greeting.textContent=greetingText(personalization);
  var avatar=greeting.parentNode.querySelector('.v121-profile');
  if(avatar && !avatar.querySelector('img'))showHomeInitial(avatar,personalization);
 }
 window.addEventListener('focus',updateGreeting);
 window.addEventListener('travelmate:assistant-shell-ready',()=>{updateGreeting();if(homeDock&&homeDock.dataset.mateLease!=='true'&&homeDock.dataset.profileLease!=='true'){host.append(dock());}});window.addEventListener('travelmate:mate-dock-returned',()=>{if(homeDock&&homeDock.dataset.mateLease!=='true'&&homeDock.dataset.profileLease!=='true')host.append(dock());});window.addEventListener('beforeunload',event=>{if(state.screen==='22'&&host.querySelector('form[data-dirty=true]')){event.preventDefault();event.returnValue='';}});
 function refreshHome() {
  var focused = document.activeElement;
  var hadHeadingFocus = focused === host.querySelector('h1');
  const profileFocused=state.screen==='01' && host.contains(focused) && focused?.matches('.v121-home-header .v121-profile');
  const dashboardAction=state.screen==='19' && host.contains(focused) && focused?.dataset.homeAction;
  var edited = focused?.dataset.homeEditTrip;
  var listControl = state.screen === '01' ? '.v121-trip-card button[data-home-trip-owner]' :
   state.screen === '20' ? '.v121-archive-row[data-home-trip-owner]' : null;
  var focusedTrip = listControl && host.contains(focused) && focused.matches(listControl) ? focused : null;
  var account = renderedListAccount, accountGeneration = listGeneration, screen = state.screen;
  var searchFocused = host.contains(focused) && focused?.matches('.v121-home-search');
  var searchSelection = searchFocused ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
  var retryFocused = host.contains(focused) && focused?.hasAttribute('data-home-list-retry');
  render(true);
  if (document.activeElement !== document.body) return;
  if(profileFocused && account && state.screen===screen && renderedListAccount===account &&
     listGeneration===accountGeneration){
   const profile=host.querySelector('.v121-home-header .v121-profile:not(:disabled)');
   if(profile?.getClientRects().length && !profile.closest('[hidden],[inert],[aria-hidden="true"]'))
    profile.focus({preventScroll:true});
   return;
  }
  if(dashboardAction && account && state.screen===screen && renderedListAccount===account &&
     listGeneration===accountGeneration){
   const buttons=Array.from(host.querySelectorAll('button')).filter(b=>
    b.dataset.homeAction===dashboardAction && !b.disabled && !b.closest('[inert],[hidden],[aria-hidden="true"]') &&
    b.getClientRects().length && getComputedStyle(b).visibility==='visible');
   (buttons.length===1?buttons[0]:host.querySelector('h1'))?.focus({preventScroll:true});
   return;
  }
  if ((searchFocused || retryFocused) && account && state.screen === screen &&
      renderedListAccount === account && listGeneration === accountGeneration) {
   var target = (retryFocused && host.querySelector('[data-home-list-retry]')) ||
     host.querySelector('.v121-home-search:not(:disabled)') || host.querySelector('h1');
   target?.focus({preventScroll:true});
   if (searchSelection && target?.matches('.v121-home-search') && target.value === focused.value) {
    target.setSelectionRange(...searchSelection);
   }
   return;
  }
  if (edited && state.screen==='21') { focusEdit({actor:account,id:edited,epoch:accountGeneration}); return; }
  if (hadHeadingFocus) { host.querySelector('h1')?.focus({preventScroll:true}); return; }
  if (!focusedTrip || state.screen !== screen) return;

  var action = focusedTrip.dataset.homeAction, tripOwner = focusedTrip.dataset.homeTripOwner;
  var latest = data();
  if (!currentTripList(latest,account || null,accountGeneration,tripOwner)) return;
  var prefix = screen === '20' ? 'archive:' : action.startsWith('menu:') ? 'menu:' : 'trip:';
  var matches = latest.trips.filter(t => prefix + t.id === action && String(t.ownerId || '') === tripOwner);
  // A cache without a live session must still prove the previous owner.
  if (!account && matches.length !== 1) return;
  var targets = matches.length === 1 ? Array.from(host.querySelectorAll(listControl))
   .filter(b => b.dataset.homeAction === action && b.dataset.homeTripOwner === tripOwner &&
    !b.disabled && !b.closest('[inert]') && b.getClientRects().length && getComputedStyle(b).visibility === 'visible') : [];
  (targets.length === 1 ? targets[0] : host.querySelector('h1'))?.focus({preventScroll:true});
 }
 window.addEventListener('pagehide',()=>{
  archiveSummaryPending=null;
  clearDateEditStatus();
  retireConsultation();nearbyChooser?.close();
  if (state.screen !== '22') return;
  generation++;
  editDraft=null;
  host.querySelector('form')?.remove();
 });
 window.addEventListener('pageshow',event=>{
  if (event.persisted && state.screen==='22') render();
  restoreArchiveSummaryFocus(data());void focusNearbyReturn();
  if (state.screen==='61') void qualifyArchiveReturn(data());
 });
 window.addEventListener('travelmate:home-rendered',event=>{
  if(event?.detail?.localDayChanged){
   if(state.screen==='01'||state.screen==='20')refreshHome();
   else refreshDashboard();
   return;
  }
  refreshHome();void focusNearbyReturn();
 });
 window.addEventListener('travelmate:home-auth',()=>{refreshHome();void focusNearbyReturn();});
 window.addEventListener('travelmate:trip-finance-authority-changed',function(){
  var review=host.querySelector('[data-home-range-review]');
  if(review){
   review.hidden=true;
   review.replaceChildren();
   review.removeAttribute('role');
  }
 });
 window.addEventListener('travelmate:home-date-edit-retired',event=>{
  if(!host.getClientRects().length || host.inert)return;
  event.preventDefault();
  announceDateEditRetirement();
 });
 window.addEventListener('travelmate:account-context-changed',event=>{
  // Capture the open form before the Home route handler replaces it with Screen19.
  clearDateEditStatus();
  var form=state.screen==='22' && host.querySelector('form[data-scope-generation]');
  if(!form)return;
  var change=event.detail || {};
  if(change.storageReady!==false && form.dataset.scopeUser===String(change.userId||'') &&
     form.dataset.scopeGeneration===String(change.generation))return;
  form.remove();
  editDraft=null;
  announceDateEditRetirement();
 },true);
 window.addEventListener('travelmate:account-context-changed',function () {
  // Navigation has its own account subscriber that renders and focuses Home 19.
  retireConsultation();nearbyChooser?.close();
  generation++;
  returnHint = null;
  archiveReturn=null;
  archiveBackPending=null;
  archiveSummaryPending=null;
  restorePending=null;
  editDraft = null;
  clearTripFilters();
 });
})();
