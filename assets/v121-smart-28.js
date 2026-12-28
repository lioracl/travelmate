(function mountSmart28(candidate){
 'use strict';
 if(typeof module==='object' && module.exports && !candidate){
  module.exports={mountCandidate(store,sync){
   if(window.TravelMateSmart28)throw Error('MIXED_WRITER_COHORT');
   mountSmart28(window.TravelMateSmartTripActions.openCandidate(window,store,sync));
  }};
  return;
 }
 if(document.body.dataset.screenId!=='06')return;var active=null,request=0,pendingAdmission=null;
 function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
 function icon(name){var n=el('i','fa-solid fa-'+name);n.setAttribute('aria-hidden','true');return n;}
 function button(text,fn){var b=el('button','',text);b.type='button';var token=request;b.addEventListener('click',e=>{if(token===request&&active&&active.root.contains(b)&&b.isConnected)fn(e);});return b;}
 function identity(){var c=window.TravelMateCloud,p=new URLSearchParams(location.search);return JSON.stringify([p.get('id'),p.get('owner'),c?.currentUserId?.(),c?.currentIdentityGeneration?.()]);}
 function localDay(now) {
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
 }
 function samePlanDay(origin){
  if(!origin)return true;
  if(location.href!==origin.route || document.body.dataset.tripView!=='plan')return false;
  const plan=document.querySelector('#plan .v121-plan-native');
  return plan?.querySelector('[data-wave-plan-date][aria-pressed="true"]')?.dataset.wavePlanDate===origin.day;
 }
 function currentMateProposal(){
  var session=active, cloud=window.TravelMateCloud, admitted=window.TravelMateNext25Source?.snapshot();
  if(!session?.root.isConnected || session.key!==identity() || !samePlanDay(session.planOrigin) || session.proposals.size!==1 ||
     !admitted?.userId || admitted.userId!==admitted.ownerId || admitted.tripId!==session.id)return null;
  var item=session.proposals.values().next().value, latest;
  try{latest=candidate?candidate.read(session.id,admitted.userId):window.TravelMateTripStore?.getTrip(session.id,admitted.userId);}
  catch(_){return null;}
  if(!latest || latest.ownerId!==admitted.userId || session.proposalRevision!==proposalRevision(latest))return null;
  return {session,item,admitted,cloud};
 }
 function proposalRevision(trip){
  return JSON.stringify([trip.syncRevision??trip.revision??null,trip.syncMutationId??null,trip.start,trip.end,trip.days,trip.activities||[],trip.savedPlaces||[],trip.dayModes]);
 }
 async function openMateProposal(trigger,panel,openingCurrent){
  var selected=currentMateProposal();
  if(!selected || !trigger.isConnected || panel.hidden || panel.dataset.waveScreen!=='14')return false;
  var {session,item,admitted,cloud}=selected, account=admitted.userId, route=location.href;
  function current(){
   var live=window.TravelMateNext25Source?.snapshot();
   return trigger.isConnected && panel.isConnected && !panel.hidden && panel.dataset.waveScreen==='14' &&
    session===active && samePlanDay(session.planOrigin) && session.root.isConnected && session.key===identity() && route===location.href &&
    cloud===window.TravelMateCloud && live?.epoch===admitted.epoch && live.tripId===admitted.tripId &&
    live.ownerId===account && live.userId===account && checked.until>Date.now();
  }
  var checked;
  function verifiedSession(access){
   var part=access?.access_token?.split('.')[1];
   var claims=part && JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')));
   var until=Math.min(Number(access?.expires_at || claims?.exp),Number(claims?.exp))*1000;
   return access?.user?.id===account && claims?.sub===account &&
    typeof claims.session_id==='string' && claims.session_id && until>Date.now() ? {until,lineage:claims.session_id} : null;
  }
  async function authorize(){
   if(!current())return false;
   try{
    var latest=verifiedSession(await cloud.getSession());
    if(current() && latest?.lineage===checked.lineage)return true;
   }catch(_){}
   checked.until=0;
   return false;
  }
  try{
   checked=verifiedSession(await cloud.getSession());
   if(!checked || (openingCurrent && !openingCurrent()))return false;
   var again=currentMateProposal();
   if(!current() || again?.session!==session || again?.item!==item)return false;
   return reviewMove(trigger,item,admitted.tripId,account,current,{parent:panel,expiresAt:checked.until,authorize});
  }catch(_){return false;}
 }
 function savedSmartMove(trip, proof, day){
  const receipt=trip?.syncSmartUndo;
  if(!proof || receipt?.leaseProof!==proof || !receipt.operationId || receipt.appliedAt!==trip.updatedAt ||
     trip.syncConflict || trip.deletePending || trip.deletedAt || trip.deleted_at || trip.archived || trip.isActive===false ||
     typeof receipt.activityId!=='string' || !receipt.activityId ||
     ![receipt.oldTime,receipt.newTime].every(time=>typeof time==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
     receipt.oldTime===receipt.newTime)return null;
  const matches=trip.activities?.filter(activity=>String(activity.id)===receipt.activityId)||[];
  return matches.length===1 && (!day || matches[0].date===day) && matches[0].done!==true && matches[0].time===receipt.newTime ? receipt : null;
 }

 function reviewMove(trigger,item,id,user,current,options){
  var store=window.TravelMateTripStore, actions=window.TravelMateSmartTripActions;
  if(!current() || !actions || (!candidate && !store?.saveTripFields))return false;
  var latest, flow, draft;
  const proposed=active?.proposalRevision;
  function matchesPreview(trip){return !!trip && proposed===proposalRevision(trip);}
  const recordOf=trip=>trip?.activities?.find(record=>String(record.id)===String(item.activityId));
  // A preview can stay open across midnight or while waiting for the trip write lock.
  function canApply(trip){
   if(!matchesPreview(trip))return false;
   const selected=recordOf(trip),now=new Date(),today=localDay(now);
   if(!selected?.date || selected.date<today || (active?.planOrigin && active.planOrigin.day!==selected.date))return false;
   if(selected.date>today)return true;
   const current=now.getHours()*60+now.getMinutes();
   return [selected.time,item.newTime].every(time=>{
    const [h,m]=time.split(':').map(Number);
    return h*60+m>=current;
   });
  }
  function publish(name){
   if(current()) window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:id,activityId:item.activityId,
    action:name==='undo'?'undo':'updated',source:'smart-trip'});
  }
  try {
   if(candidate){
    latest=candidate.read(id,user);
    let retired=false;
    const alive=()=>!retired&&current(), published=new Set();
    flow=candidate.controller(window.TravelMateSmartTripDecisions,window.TravelMateTripContext,id,user,alive,canApply);
    const original=flow;
    function announced(name){
     return Promise.resolve(original[name]()).then(result=>{
      if(!alive() || result.receipt?.id!==id || result.receipt.ownerId!==user || !result.receipt.mutationId)
       throw Error('SMART_TRIP_CONTEXT_CHANGED');
      if(!published.has(result.receipt.mutationId)){
       published.add(result.receipt.mutationId);publish(name);
      }
      return result;
     });
    }
    flow=Object.freeze({...flow,reset(){retired=true;original.reset();},apply:()=>announced('apply'),undo:()=>announced('undo')});
   } else {
    const cloud=window.TravelMateCloud, lease=cloud?.currentSessionLease?.(), route=location.href;
    let appliedRecord, leaseProof;
    function liveOwnerLease(){
     const live=cloud?.currentSessionLease?.();
     return current() && cloud===window.TravelMateCloud && route===location.href &&
       lease?.actor===user && !!lease.lineage && live?.actor===user &&
       live.lineage===lease.lineage && live.generation===lease.generation;
    }
    function actionable(trip){
     return trip?.ownerId===user && String(trip.id)===String(id) && !trip.archived && trip.isActive!==false &&
       !trip.deletedAt && !trip.deleted_at && !trip.deletePending && !trip.syncConflict;
    }
    const matchesApplied=trip=>Boolean(appliedRecord && JSON.stringify(recordOf(trip))===appliedRecord);
    flow=actions.controller({
     engine:window.TravelMateSmartTripDecisions,account:()=>user,tripId:()=>id,context:window.TravelMateTripContext,scopedSave:true,
     generation:()=>window.TravelMateCloud?.currentIdentityGeneration?.(),route:()=>location.href,
     read(){
      latest=current()?store.getTrip(id,user):null;
      return actionable(latest)?latest:null;
     },
     save(trip,baseline,stillCurrent){
      if(!liveOwnerLease())return false;
      const undoing=Boolean(appliedRecord);
      if(undoing ? !matchesApplied(baseline) : !canApply(baseline)) return false;
      const smartTripMove=!undoing && leaseProof ? {activityId:String(item.activityId),
        oldTime:item.oldTime,newTime:item.newTime,leaseProof} : undefined;
      const result=store.saveTripFields(trip,baseline,['activities'],{userId:user,smartTripMove,
        itineraryCurrent:row=>liveOwnerLease() && actionable(row) && stillCurrent(row) &&
          (undoing ? matchesApplied(row) : canApply(row))});
      const capture=saved=>{
       if(!undoing && saved?.syncMutationId && recordOf(saved)?.time===item.newTime)
        appliedRecord=JSON.stringify(recordOf(saved));
       return saved;
      };
      return result?.then?result.then(capture):capture(result);
     }
    });
    const original=flow;
    function announced(name){
     const result=original[name]();
     const after=value=>{publish(name);return value;};
     return result?.then?result.then(after):after(result);
    }
    let undoing;
    function undo(){
     if(undoing)return undoing;
     undoing=(async ()=>{
      const baseline=store.getTrip(id,user);
      if(!liveOwnerLease() || !appliedRecord || baseline?.ownerId!==user ||
         !await cloud.refreshOwnedItineraryProjection?.(baseline,liveOwnerLease) ||
         !liveOwnerLease() || !matchesApplied(store.getTrip(id,user)))
       throw Error('SMART_TRIP_UNDO_UNAVAILABLE');
      return announced('undo');
     })().finally(()=>{undoing=null;});
     return undoing;
    }
    let applying;
    function apply(){
     if(applying)return applying;
     applying=(async ()=>{
      const baseline=store.getTrip(id,user);
      if(!liveOwnerLease() || !actionable(baseline))throw Error('SMART_TRIP_CONTEXT_CHANGED');
      if(!canApply(baseline))throw Error('SMART_TRIP_STALE_PREVIEW');
      if(baseline.cloudRevision!=null &&
         (!await cloud.refreshOwnedItineraryProjection?.(baseline,liveOwnerLease,true) || !liveOwnerLease()))
       throw Error('ITINERARY_AUTHORITY_UNAVAILABLE');
      leaseProof=await cloud?.smartTripUndoProof?.(lease,id);
      if(!liveOwnerLease())throw Error('SMART_TRIP_CONTEXT_CHANGED');
      return announced('apply');
     })().finally(()=>{applying=null;});
     return applying;
    }
    flow=Object.freeze({...flow,apply,undo});
   }
   draft=flow.preview(item.activityId,item.newTime);
  } catch (_) {return false;}
  if(draft.oldTime!==item.oldTime || !matchesPreview(latest))return false;
  var record=latest.activities.find(activity=>String(activity.id)===draft.activityId);
  return !!record && window.TravelMateMate30.openProposal(trigger,item,{draft,record,flow,current,finish:()=>close(),...options});
 }

 function visibleFocusTarget(node){
  return node?.isConnected && !node.disabled && !node.closest('[inert],[hidden]') &&
    (node.checkVisibility ? node.checkVisibility({visibilityProperty:true}) : node.getClientRects().length > 0);
 }
 function restoreOpener(session){
  if(session.key!==identity() || session.foregroundDialog())return;
  var target=session.trigger, origin=session.planOrigin;
  if(origin){
   if(document.body.dataset.tripView!=='plan' || location.href!==origin.route)return;
   var plan=document.querySelector('#plan .v121-plan-native');
   if(plan?.querySelector('[data-wave-plan-date][aria-pressed="true"]')?.dataset.wavePlanDate!==origin.day)return;
   if(!target?.isConnected || !plan.contains(target))target=plan.querySelector('[data-wave-plan-smart]');
   if(!visibleFocusTarget(target))target=plan.querySelector('.v121-plan-menu > summary');
  }
  if(visibleFocusTarget(target))target.focus();
 }
 var loadFailure=null;
 function close(restore){
  request++;
  if(pendingAdmission){pendingAdmission.abort();pendingAdmission=null;}
  if(loadFailure){
   const failed=loadFailure;loadFailure=null;
   failed.root.remove();
   if(restore!==false)restoreOpener(failed);
  }
  if(!active)return;
  var a=active;active=null;
  window.TravelMateMate30?.closeProposal(false);
  a.releaseHeader?.();
  if(a.dock&&a.parent)a.parent.insertBefore(a.dock,a.next?.isConnected?a.next:null);
  a.root.remove();a.controller.abort();
  a.background.forEach(entry=>{entry.node.inert=entry.inert;});
  window.TravelMateHistory?.closeOverlay('smart28');
  if(restore!==false)restoreOpener(a);
 }
 async function open(trigger){
  close(!!loadFailure && loadFailure.trigger===trigger);
  var plan=trigger?.matches?.('[data-wave-plan-smart]') ? trigger.closest('#plan .v121-plan-native') : null;
  var day=plan?.querySelector('[data-wave-plan-date][aria-pressed="true"]')?.dataset.wavePlanDate;
  if(trigger?.matches?.('[data-wave-plan-smart]') && !day)return;
  var planOrigin=day ? {route:location.href,day} : null;
  var token=++request,key=identity(),id=new URLSearchParams(location.search).get('id');
  var admission=new AbortController();
  pendingAdmission=admission;
  if(trigger?.hasAttribute?.('aria-busy')===false){
   trigger.setAttribute('aria-busy','true');
   admission.signal.addEventListener('abort',()=>trigger.removeAttribute('aria-busy'),{once:true});
  }
  document.addEventListener('click',function(event){
   if(token!==request)return;
   var action=plan && event.target.closest('#plan .v121-plan-native button:not(:disabled):not([aria-disabled="true"])');
   // Choosing a day or opening another Plan screen supersedes the pending preview. Scrolling dates does not.
   if(event.target.closest('.ai-orb,[data-weather-top-widget]') ||
      action?.matches('[data-wave-plan-date],[data-wave-plan-add],[data-wave-activity-open],[data-wave-plan-calendar],[data-wave-plan-export]'))close(false);
  },{capture:true,signal:admission.signal});
  document.addEventListener('keydown',function(event){
   if(event.key!=='Escape'||event.defaultPrevented||event.target!==trigger||!openingCurrent()||nestedDialog())return;
   event.preventDefault();
   close(false);
  },{signal:admission.signal});
  var cloud=window.TravelMateCloud,user=cloud?.currentUserId?.(),store=window.TravelMateTripStore,trip;
  var undoLease, undoProof, openingLease;
  function contextCurrent(){
   return token===request && key===identity() && samePlanDay(planOrigin) &&
    cloud===window.TravelMateCloud && !document.querySelector('#travelmate-ai-panel:not([hidden])');
  }
  function openingCurrent(){return !admission.signal.aborted && contextCurrent();}
  function recoveryCurrent(requireLease){
   try {
    if(!contextCurrent() || nestedDialog() || trigger?.isConnected===false || !user || !id ||
       store!==window.TravelMateTripStore)return false;
    const routeOwner=new URLSearchParams(location.search).get('owner');
    if(routeOwner!==null && routeOwner!==String(user))return false;
    if(openingLease && typeof cloud?.currentSessionLease!=='function')return false;
    if(typeof cloud?.currentSessionLease==='function'){
     const lease=cloud.currentSessionLease();
     // Offline loading can start and end without a lease. Only a generic
     // dependency failure may be reported in that case, never a trip read failure.
     if(!openingLease && !lease)return !requireLease;
     if(!openingLease || !lease || !openingLease.lineage || lease.lineage!==openingLease.lineage ||
        lease.actor!==user || openingLease.actor!==user || lease.expiresAt<=Date.now() ||
        openingLease.expiresAt<=Date.now())return false;
    }
    return true;
   } catch {return false;}
  }
  function showLoadFailure(reopenOnly){
   if(!recoveryCurrent())return;
   const dialog=el('dialog'), retry=el('button','','ניסיון חוזר'), dismiss=el('button','','סגירה');
   dialog.dir='rtl';dialog.dataset.smartLoadError='';
   dialog.setAttribute('aria-label','טיול חכם אינו זמין כעת');
   retry.type=dismiss.type='button';
   dialog.append(el('p','',reopenOnly ?
    'רכיב ההמלצות של טיול חכם אינו זמין. יש לפתוח את האפליקציה מחדש.' :
    'לא הצלחנו לטעון את טיול חכם. אם הבעיה נמשכת, יש לפתוח את האפליקציה מחדש.'));
   if(!reopenOnly)dialog.append(retry);
   dialog.append(dismiss);
   const current=()=>loadFailure?.root===dialog && token===request;
   const cancel=()=>{if(current())close();};
   dismiss.addEventListener('click',cancel);
   dialog.addEventListener('cancel',event=>{event.preventDefault();cancel();});
   if(!reopenOnly)retry.addEventListener('click',()=>{
    if(!current())return;
    if(!recoveryCurrent()){close(false);return;}
    open(trigger);
   });
   loadFailure={root:dialog,key,trigger,planOrigin,foregroundDialog:nestedDialog};
   document.body.append(dialog);
   if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
   (reopenOnly?dismiss:retry).focus();
  }
  try {
   try {
    const lease=cloud?.currentSessionLease?.();
    openingLease=lease && {actor:lease.actor,lineage:lease.lineage,expiresAt:lease.expiresAt};
   } catch {openingLease=null;}
   let loaded;
   try {loaded=await window.TravelMateFeatures?.load('plan');}
   catch {return showLoadFailure();}
   if(!openingCurrent())return;
   if(loaded===false)return showLoadFailure();
   // A successful load is cached. Retrying it cannot recreate an absent export.
   if(typeof window.TravelMateSmartTripDecisions?.analyze!=='function')return showLoadFailure(true);
   trip=candidate?candidate.read(id,user):store?.getTrip(id,user);
   if(!candidate && user && trip?.ownerId===user && trip.cloudRevision!=null){
    const proven=await Promise.resolve(cloud.refreshOwnedItineraryProjection?.(trip,openingCurrent,true)).catch(()=>false);
    if(!openingCurrent())return;
    if(proven)trip=store.getTrip(id,user);
   }
   // The pre-refresh projection may omit opening hours. Join only the
   // already requested local Plan parser, after resolving the actual records.
   if(trip?.ownerId===user && !window.TravelMatePlanOpeningHours &&
      [trip.activities,trip.savedPlaces].some(rows=>Array.isArray(rows) && rows.some(r=>r?.openingHours||r?.opening_hours))){
    const beforeHours=JSON.stringify(trip), lease=cloud?.currentSessionLease?.();
    await window.TravelMateFeatures?.ensurePlanHours?.();
    if(!openingCurrent() || lease && (lease.expiresAt<=Date.now() ||
        lease.lineage!==cloud.currentSessionLease?.()?.lineage))return;
    trip=candidate?candidate.read(id,user):store?.getTrip(id,user);
    if(JSON.stringify(trip)!==beforeHours)return;
   }
   if(!candidate && trip?.syncSmartUndo){
    undoLease=cloud?.currentSessionLease?.();
    if(undoLease?.actor===user)undoProof=await cloud.smartTripUndoProof?.(undoLease,id);
    if(!openingCurrent())return;
    trip=store.getTrip(id,user);
   }
  } catch (error) {
   if(admission.signal.aborted || error?.name==='AbortError' ||
      ['ABORT_ERR','AUTH_CONTEXT_CHANGED','CONTEXT_CHANGED'].includes(error?.code) ||
      !recoveryCurrent(true) || !trip || String(trip.id)!==id || trip.ownerId!==user)return;
   // A dependency may have failed after the trip disappeared or was replaced.
   try {
    const latest=candidate?candidate.read(id,user):store?.getTrip(id,user);
    if(!latest || latest.ownerId!==user || String(latest.id)!==id ||
       latest.deleted || latest.deletedAt || latest.deleted_at || latest.deletePending ||
       proposalRevision(latest)!==proposalRevision(trip))return;
   } catch {return;}
   return showLoadFailure();
  } finally {
   admission.abort();if(pendingAdmission===admission)pendingAdmission=null;
  }
  if(!trip||String(trip.ownerId||'')!==String(user||''))return;
  var root=el('section','v121-smart-page');root.dataset.waveScreen='28';root.role='dialog';root.setAttribute('aria-modal','true');root.setAttribute('aria-label','טיול חכם — הצעה לפני ואחרי');root.dir='rtl';var header=el('header');var back=button('',()=>close());back.append(icon('chevron-right'));var tools=el('div','v121-smart-trip-controls');header.append(back,tools,el('small','',trip.name||trip.city),el('h1','','טיול חכם — הצעה לפני ואחרי'));var overview=document.querySelector('#overview'),hero=overview&&getComputedStyle(overview).getPropertyValue('--tm-destination-image').trim();if(hero&&hero!=='none')header.style.backgroundImage='linear-gradient(0deg,#17335bc9,#17335b19),'+hero;var card=el('article');card.append(el('h2','','שינוי מוצע בלבד'),el('p','','ההצעה מייעצת בלבד. התוכנית השמורה אינה משתנה.'));
  const now=new Date(), advisory=window.TravelMateSmartTripActions, weather=window.TravelMateWeatherContext;
  const today=localDay(now);
  if(day) {
   const date=el('bdi','',day.split('-').reverse().join('.'));date.dir='ltr';
   card.append(date);
   if(day<today)card.append(el('p','v121-smart-note','היום שנבחר כבר הסתיים. לא יוצעו בו שינויים.'));
  }
  let result;
  try {
   const routing=window.TravelMatePlanLiveRouting?.getSnapshot?.();
   const transitions=routing?.ownerId===trip.ownerId ? advisory?.selectLiveTransitions(routing,trip,now.getTime()) : null;
   // Reuse Plan's local assessment, including the last occupied minute.
   // The published PR160 model used bare IDs, which can collide across kinds.
   // Evaluate the booked start, not an earlier arrival that may be in
   // a different opening interval. Keep routing buffers on the real records.
   const atStart=rows=>(rows||[]).map(row=>row && {...row,arrivalBufferMinutes:0});
   const openingByKey=window.TravelMatePlanOpeningHours?.buildStatuses?.({
    activities:atStart(trip.activities), savedPlaces:atStart(trip.savedPlaces)
   },now);
   result=window.TravelMateSmartTripDecisions.analyze({
    trip,now,date:day,context:window.TravelMateTripContext,offline:navigator.onLine===false,
    openingByKey,transitionById:transitions,weatherByKey:advisory?.buildWeatherByKey(trip,weather),weather:weather?.snapshot?.()
   });
   if(!Array.isArray(result?.recommendations) || !Array.isArray(result?.alternatives))return showLoadFailure();
  } catch {return showLoadFailure();}
  if(!contextCurrent())return;
  const items=result.recommendations,alternatives=result.alternatives,weatherRows=[];
  if(!items.length&&!alternatives.length)card.append(el('p','v121-smart-empty','לא נמצאה כרגע המלצה מבוססת על הנתונים השמורים.'));items.forEach(item=>{
   var row=el('section');
   if(item.key?.startsWith('weather:'))weatherRows.push(row);
   row.append(el('strong','',item.title),el('p','',item.reason));
   var view=item.action?.type==='open-plan'?'plan':item.action?.type==='open-places'?'places':null;
   if(view)row.append(button(view==='plan'?'מעבר לתוכנית':'מעבר למקומות',()=>{
    if(key!==identity() || active?.root!==root)return;
    window.TravelMateHistory?.navigate(view);
   }));
   card.append(row);
  });
  const durableMove=savedSmartMove(trip,undoProof,day);
  if(durableMove){
   const route=location.href;
   let undoPending=false;
   const undo=button('ביטול השינוי האחרון',async ()=>{
    const live=()=>{
     const currentLease=cloud?.currentSessionLease?.();
     return token===request && key===identity() && samePlanDay(planOrigin) && active?.root===root && undo.isConnected &&
      route===location.href && cloud===window.TravelMateCloud &&
      currentLease?.actor===user && currentLease?.lineage===undoLease.lineage &&
      currentLease?.generation===undoLease.generation;
    };
    const matches=row=>{
     const receipt=savedSmartMove(row,undoProof,day);
     return row?.ownerId===user && String(row.id)===id && receipt &&
      receipt.operationId===durableMove.operationId && receipt.activityId===durableMove.activityId &&
      receipt.oldTime===durableMove.oldTime && receipt.newTime===durableMove.newTime;
    };
    if(undoPending || !live())return;
    undoPending=true;undo.disabled=true;
    try {
     const baseline=store.getTrip(id,user);
     if(!matches(baseline) || !await cloud.refreshOwnedItineraryProjection?.(baseline,live,true) || !live())
      throw Error('SMART_TRIP_UNDO_UNAVAILABLE');
     const draft={...baseline,activities:baseline.activities.map(activity=>
      String(activity.id)===durableMove.activityId ? {...activity,time:durableMove.oldTime} : activity)};
     const saved=await store.saveTripFields(draft,baseline,['activities'],{userId:user,
      itineraryCurrent:row=>live() && matches(row)});
     if(!live())return;
     if(!saved?.syncMutationId || saved.syncMutationId===baseline.syncMutationId ||
        saved.activities?.find(activity=>String(activity.id)===durableMove.activityId)?.time!==durableMove.oldTime)
      throw Error('SMART_TRIP_SAVE_FAILED');
     window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:id,activityId:durableMove.activityId,action:'undo',source:'smart-trip'});
     status.textContent='השעה המקורית שוחזרה בתוכנית המקומית.';
     undo.remove();back.focus();
    } catch (_) {
     if(live())status.textContent='לא ניתן לבטל את השינוי האחרון. יש לבדוק את התוכנית המעודכנת.';
    } finally {
     undoPending=false;
     if(live())undo.disabled=false;
    }
   });
   undo.dataset.v121SmartUndo='';
   card.append(undo);
  }
  var proposals=new Map();
  alternatives.forEach(item=>{var activity=(trip.activities||[]).find(a=>String(a.id)===String(item.activityId));if(!activity||item.kind!=='move-activity'||item.oldTime!==activity.time)return;var proposal=el('section','v121-smart-proposal'),title=el('h3','',activity.title);title.prepend(icon('calendar-days'));var comparison=el('div','v121-smart-comparison');[['לפני',item.oldTime],['אחרי',item.newTime]].forEach(pair=>{var cell=el('div'),time=el('bdi','',pair[1]);time.dir='ltr';cell.append(el('strong','',pair[0]),el('small','',activity.title),time);comparison.append(cell);});proposal.append(title,el('small','','הצעה בלבד · טרם הוחלה'),comparison,el('p','',item.reason),el('small','',[activity.locationName,activity.duration?activity.duration+' דקות':''].filter(Boolean).join(' · ')));if(user && window.TravelMateSmartTripActions && window.TravelMateMate30?.openProposal){
    if(item.key && !proposals.has(item.key))proposals.set(item.key,Object.freeze({...item}));
    var review=button('בדיקת השינוי לפני החלה',function(){
      var opened=reviewMove(review,item,id,user,()=>token===request && key===identity() && samePlanDay(planOrigin) && active?.root===root && root.isConnected && review.isConnected);
      if(!opened)status.textContent='ההצעה כבר אינה בתוקף. יש לפתוח מחדש את בדיקת התוכנית.';
    });
    review.dataset.v121OpenReview30='';review.prepend(icon('check'));proposal.append(review);
  }
  card.append(proposal);});
  card.append(button('חזרה לתוכנית ללא שינוי',()=>{close(false);window.TravelMateHistory?.navigate('plan');}));var status=el('p','v121-smart-note','לא בוצע שינוי אוטומטי. אפשר לבדוק שינוי מוצע לפני החלה.');status.setAttribute('role','status');root.append(header,card,status);var dock=document.querySelector('[data-v121-dock]');active={root,trigger,planOrigin,foregroundDialog:nestedDialog,controller:new AbortController(),key,id,proposals,proposalRevision:proposalRevision(trip),dock,parent:dock?.parentNode,next:dock?.nextSibling,background:[]};if(dock)root.append(dock);document.body.append(root);active.background=[...document.querySelectorAll('#main-content,.sidebar,.mobile-header')].map(node=>({node,inert:node.inert}));active.background.forEach(entry=>{entry.node.inert=true;});window.TravelMateHistory?.pushOverlay('smart28',()=>{if(token===request&&active?.root===root)close();});back.setAttribute('aria-label','חזרה ללא שינוי');back.focus();var session=active;
  if(weatherRows.length)window.addEventListener('travelmate:weather-context-change',function(){
    if(active!==session || !weatherRows.length || weather?.snapshot?.()?.ready===true)return;
    const restore=weatherRows.some(row=>row.contains(document.activeElement));
    const note=el('p','v121-smart-note','התחזית כבר אינה עדכנית. כדאי לבדוק שוב את מזג האוויר.');
    note.setAttribute('role','status');
    weatherRows[0].before(note);
    weatherRows.splice(0).forEach(row=>row.remove());
    if(restore && !nestedDialog())back.focus();
  },{signal:session.controller.signal});
  var mountHeader=window.TravelMateAppShell?.mountTripHeader;
  if(mountHeader){
    session.releaseHeader=mountHeader(tools);
    window.addEventListener('travelmate:mate-dock-returned',function(){
      if(active!==session || key!==identity() || tools.querySelector('[data-trip-profile-avatar]'))return;
      session.releaseHeader?.();session.releaseHeader=mountHeader(tools);
    },{signal:session.controller.signal});
  }
  function nestedDialog(){return document.querySelector('#travelmate-ai-panel:not([hidden]),.modal-backdrop.open,[data-feature-status]:not([hidden]),[data-security-dialog]:not([hidden]),.trip-notification-panel:not([hidden])');}document.addEventListener('focusin',()=>{if(active===session&&!nestedDialog()&&!root.contains(document.activeElement))back.focus();},{signal:session.controller.signal});document.addEventListener('keydown',e=>{if(active!==session||e.defaultPrevented||nestedDialog()||e.target?.closest?.('#travelmate-ai-panel,.modal-backdrop,[data-feature-status],[data-security-dialog],.trip-notification-panel'))return;if(e.key==='Escape'){e.preventDefault();close();return;}if(e.key==='Tab'){var nodes=[...root.querySelectorAll('button,a[href],input,textarea,[tabindex="0"]')].filter(n=>!n.disabled&&n.getClientRects().length),first=nodes[0],last=nodes[nodes.length-1];if(!root.contains(document.activeElement)){e.preventDefault();(e.shiftKey?last:first)?.focus();}else if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}},{signal:active.controller.signal});
 }
 window.TravelMateSmart28=Object.freeze({open,close,hasMateProposal:()=>!!currentMateProposal(),openMateProposal});document.dispatchEvent(new Event('travelmate:wave20-ready'));
 document.addEventListener('click',e=>{if(e.target.closest('[data-v121-smart]')){e.preventDefault();open(e.target.closest('[data-v121-smart]'));}});
 window.addEventListener('travelmate:canonical-trip-replaced',()=>close(false));
 window.addEventListener('travelmate:account-context-changed',()=>close(false));window.addEventListener('pagehide',()=>close(false));window.addEventListener('travelmate:viewchange',()=>close(false));
})();
