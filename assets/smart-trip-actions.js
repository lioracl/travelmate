(function(root,factory){
 'use strict';
 var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&!root.TravelMateSmartTripActions){root.TravelMateSmartTripActions=api;if(root.document)api.mount(root);}
})(typeof window==='undefined'?null:window,function(){
 'use strict';
 function controller(options){
  const engine=options.engine, admission=options.admission;
  let token=null, scope=null, inFlight=null, draft=null, applied=null;

  function fence(){
   const trip=options.read(), account=String(options.account()||''), id=String(options.tripId()||'');
   if(!trip || String(trip.id)!==id ||
      scope && (scope.account!==account || scope.id!==id || scope.owner!==String(trip.ownerId||'') ||
                scope.generation!==options.generation?.() || scope.route!==options.route?.()))
     throw Error('SMART_TRIP_CONTEXT_CHANGED');
   if(trip.ownerId && String(trip.ownerId)!==account) throw Error('SMART_TRIP_READ_ONLY');
   return trip;
  }

  function timing(entry) {
   return [entry.id,entry.date,entry.time,entry.duration,entry.done,entry.scheduleMode,entry.scheduleType,
    entry.timingMode,entry.flexibility,entry.timeWindowStart,entry.timeWindowEnd,
    entry.travelMode,entry.transportMode,entry.arrivalBufferMinutes,entry.travelMinutesBefore,
    entry.transitionMinutes,entry.travelMinutes,entry.savedPlaceId,entry.linkedHotelId,
    entry.linkedRentACarId,entry.locationName,entry.lat,entry.latitude,entry.lon,entry.lng,entry.longitude];
  }
  function movedActivity(trip,id){
   const found=trip.activities?.filter(item=>String(item.id)===id)||[];
   return found.length===1?found[0]:null;
  }
  function neighboringTiming(trip, target){
   const day=Date.parse(target.date);
   const nearby=rows=>rows.filter(item=>{
    const offset=(Date.parse(item.date)-day)/60000;
    const [hours,minutes]=String(item.time||'').split(':').map(Number);
    // Include commitments that can cross into this day, even if scheduled earlier.
    return Math.abs(offset)<=1440 || (offset<0 && offset+hours*60+minutes+Number(item.duration??60)>=0);
   }).map(timing).sort((left,right)=>String(left[0]).localeCompare(String(right[0])));
   return JSON.stringify([nearby(trip.activities.filter(item=>item.id!==target.id)),nearby(trip.savedPlaces||[])]);
  }

  function sameAppliedMove(trip, move) {
   if(!trip || !move)return false;
   if(!move.receipted){
    const identity=trip.syncMutationId || trip.syncSaveAck?.mutationId;
    return identity===move.mutationId && trip.updatedAt===move.stamp;
   }
   return trip.syncSmartUndo?.operationId===move.mutationId &&
    trip.syncSmartUndo.appliedAt===trip.updatedAt;
  }

  function scopedUndo(trip, move) {
   if(!move?.mutationId || token?.state!=='undoable' || !sameAppliedMove(trip,move))throw Error('SMART_TRIP_UNDO_UNAVAILABLE');
   const target=movedActivity(trip,token.activityId);
   if(!target || JSON.stringify(timing(target))!==move.target || neighboringTiming(trip,target)!==move.neighbors)
    throw Error('SMART_TRIP_UNDO_CONFLICT');
   return {state:'undone',trip:{...trip,activities:trip.activities.map(item=>item===target?{...item,time:token.oldTime}:item)}};
  }

  function perform(kind){
   if(inFlight){
    if(inFlight.kind===kind) return inFlight.completion;
    throw Error('SMART_TRIP_BUSY');
   }
   const before=fence(), captured=scope, stepToken=token;
   function current(){
    if(scope!==captured || token!==stepToken) return false;
    try {fence();return true;} catch {return false;}
   }
   if(!draft || draft.kind!==kind){
    if(draft) throw Error('SMART_TRIP_BUSY');
    const make=kind==='apply'?engine.applyMove:engine.undoMove;
    const result=kind==='undo'&&!admission&&options.scopedSave?scopedUndo(before,applied):make(before,token);
    draft={kind,result,request:admission?.request(kind,result.trip,scope.version,applied)};
   }
   const action=draft;
   function finish(saved, asynchronous){
    if(!saved) throw Error('SMART_TRIP_SAVE_FAILED');
    if(!current()) throw Error('SMART_TRIP_CONTEXT_CHANGED');
    if(!admission && options.scopedSave){
     const records=saved.activities?.filter(item=>String(item.id)===stepToken.activityId);
     const time=kind==='apply'?stepToken.newTime:stepToken.oldTime;
     if(String(saved.id)!==captured.id || String(saved.ownerId||'')!==captured.owner ||
        !saved.syncMutationId || saved.syncMutationId===before.syncMutationId || records?.length!==1 || records[0].time!==time)
      throw Error('SMART_TRIP_SAVE_FAILED');
     if(kind==='apply')applied={mutationId:saved.syncMutationId,stamp:saved.updatedAt,
      receipted:!!saved.syncSmartUndo,target:JSON.stringify(timing(records[0])),neighbors:neighboringTiming(saved,records[0])};
    }
    if(!admission && !options.scopedSave && asynchronous &&
       (String(saved.id)!==String(action.result.trip.id) ||
        String(saved.ownerId||'')!==String(action.result.trip.ownerId||'') ||
        JSON.stringify(saved.activities)!==JSON.stringify(action.result.trip.activities)))
      throw Error('SMART_TRIP_SAVE_FAILED');
    const previous=applied;
    token=kind==='apply'?action.result.undoToken:null;
    if(admission)applied=kind==='apply'?saved:null;
    else if(kind==='undo')applied=null;
    draft=null;
    if(!admission){
     if(kind==='undo') scope=null;
     return action.result;
    }
    // The local result authorizes the UI. Transport is a separate operation.
    return Object.freeze({...action.result,receipt:saved.receipt,remote:saved.remote,
     synchronize:()=>admission.synchronize(saved.receipt,previous?.receipt,()=>scope===captured)});
   }
   let saved;
   const target=options.scopedSave&&!admission?movedActivity(before,stepToken.activityId):null;
   const expected=target&&JSON.stringify(timing(target)), neighbors=target&&neighboringTiming(before,target);
   function stillCurrent(trip){
    if(!current())return false;
    if(!target)return true;
    if(kind==='undo' && !sameAppliedMove(trip,applied))return false;
    const latest=movedActivity(trip,stepToken.activityId);
    return !!latest&&JSON.stringify(timing(latest))===expected&&neighboringTiming(trip,latest)===neighbors;
   }
   try {saved=admission?admission.commit(action.request,current,kind):options.save(action.result.trip,before,stillCurrent);}
   catch(error){if(!admission)draft=null;throw error;}
   if(!saved || typeof saved.then!=='function'){
    try {return finish(saved,false);} finally {if(!admission) draft=null;}
   }
   const task={kind};
   task.completion=Promise.resolve(saved).then(value=>finish(value,true)).finally(()=>{
    if(inFlight===task){inFlight=null;if(!admission)draft=null;}
   });
   inFlight=task;
   return task.completion;
  }

  return Object.freeze({
   state:()=>token?token.state:'idle',
   reset(){token=null;scope=null;draft=null;applied=null;inFlight=null;},
   preview(id,time){
    if(inFlight || draft) throw Error('SMART_TRIP_BUSY');
    const trip=fence(), account=String(options.account()||'');
    const proposal=engine.previewMove(trip,id,time,{ownerId:account,context:options.context});
    scope={account,id:String(trip.id),owner:String(trip.ownerId||''),generation:options.generation?.(),
           route:options.route?.(),version:admission?.snapshot().version};
    applied=null;token=proposal;return token;
   },
   confirm(){fence();token=engine.confirmMove(token);return token;},
   apply:()=>perform('apply'),
   undo:()=>perform('undo')
  });
 }

 // Selected explicitly by the isolated, verified host, alongside a read-only
 // browser facade. The existing TripStore remains the only persistence owner.
 function openCandidate(win, store, sync){
  const reader=win.TravelMateTripStore, cloud=win.TravelMateCloud;
  function readOnly(value,keys){
   return value && [null,Object.prototype].includes(Object.getPrototypeOf(value)) &&
    Reflect.ownKeys(value).every(key=>keys.includes(key)) &&
    keys.every(key=>typeof Object.getOwnPropertyDescriptor(value,key)?.value==='function');
  }
  function exclusive(){
   return win.TravelMateTripStore===reader && win.TravelMateCloud===cloud &&
    readOnly(reader,['getTrip','getTrips']) && readOnly(cloud,['currentUserId','currentIdentityGeneration']);
  }
  if(!exclusive() || win.document.querySelector('[data-smart-check]')) throw Error('MIXED_WRITER_COHORT');
  const params=()=>new URL(win.location.href).searchParams;
  const tripId=()=>params().get('id');
  function verify(ctx,id,current){
   const route=params();
   if(!exclusive() || !current() || route.get('id')!==id ||
      (route.has('owner')&&route.get('owner')!==ctx.actor) || cloud.currentUserId()!==ctx.actor ||
      cloud.currentIdentityGeneration()!==ctx.generation) throw Error('SMART_TRIP_CONTEXT_CHANGED');
   store.verify(ctx);
  }
  function row(ctx,id,current){
   verify(ctx,id,current);
   const value=store.inspect(ctx).find(entry=>entry.id===id&&!entry.deleted);
   if(!value || value.trip.ownerId!==ctx.actor) throw Error('SMART_TRIP_READ_ONLY');
   return value;
  }
  function rawReceipt(ctx,id,entry){
   return Object.freeze({actor:ctx.actor,ownerId:ctx.actor,epoch:ctx.epoch,id,
    attemptId:entry.attemptId,mutationId:entry.mutationId,version:entry.version});
  }
  function matches(entry, ref){
   return entry?.version===ref.version && entry.attemptId===ref.attemptId && entry.mutationId===ref.mutationId;
  }
  return Object.freeze({
   read(id,user){
    const ctx=store.identity();
    if(ctx.actor!==user) throw Error('SMART_TRIP_READ_ONLY');
    return row(ctx,id,()=>true).trip;
   },
   controller(engine, context, id, user, active, canApply){
    const ctx=store.identity(), requests=new Map();
    if(ctx.actor!==user) throw Error('SMART_TRIP_READ_ONLY');
    const snapshot=()=>row(ctx,id,active);
    const guarded=current=>()=>{
     try {verify(ctx,id,()=>active()&&current());return true;}catch{return false;}
    };
    const admission={
     snapshot,
     request(kind,trip,version,applied){
      const latest=snapshot();
      if(latest.version!==(kind==='undo'?applied?.receipt.version:version)) throw Error('STALE_VERSION');
      if(kind==='undo'){
       const ref=applied.receipt;
       if(!matches(latest.pending.at(-1),ref) && !matches(latest.confirmed,ref)) throw Error('STALE_VERSION');
      }else if(latest.pending.length){
       // Smart cannot reconcile another consumer's outstanding write.
       throw Error('SMART_PREDECESSOR_PENDING');
      }
      return {kind:'save',id,ownerId:user,context:ctx,version:latest.version,revision:latest.revision,
       attemptId:win.crypto.randomUUID(),trip};
     },
     async commit(request,current,kind){
      const live=guarded(current), before=snapshot();
      if(!live()) throw Error('SMART_TRIP_CONTEXT_CHANGED');
      // A readback or projection failure can leave durable bytes at the original
      // attempt. Recover that row by identity, never rebuild the mutation.
      const recorded=[before.pending.at(-1),before.confirmed].find(entry=>
       entry?.attemptId===request.attemptId && entry.version===request.version+1 && entry.version===before.version);
      let ref, projection;
      if(recorded){
       if(JSON.stringify(before.trip)!==JSON.stringify(request.trip)) throw Error('ATTEMPT_CONFLICT');
       ref=rawReceipt(ctx,id,recorded);
       ({projection}=await store.recover());
      }else{
       if(before.version!==request.version) throw Error('STALE_VERSION');
       // Only a new move depends on the clock. Keep receipt recovery and Undo available.
       const admitted=kind==='apply' && canApply ? ()=>live() && canApply(before.trip) : live;
       if(!admitted())throw Error('SMART_TRIP_STALE_PREVIEW');
       const result=await store.admit({...request,revision:before.revision},admitted);
       ref=result.value;projection=result.projection;
      }
      if(!live()) throw Error('SMART_TRIP_CONTEXT_CHANGED');
      if(projection!=='CURRENT') throw Error('SMART_LOCAL_UNCERTAIN');
      const latest=snapshot();
      if(latest.version!==ref.version || ref.attemptId!==request.attemptId ||
         JSON.stringify(latest.trip)!==JSON.stringify(request.trip)) throw Error('STALE_VERSION');
      const remote=matches(latest.confirmed,ref)?'CONFIRMED':'PENDING';
      if(remote==='PENDING'&&!matches(latest.pending.at(-1),ref)) throw Error('SMART_LOCAL_UNCERTAIN');
      return {receipt:Object.freeze(ref),remote};
     },
     async synchronize(ref, predecessor, current){
      if(win.navigator.onLine===false) return 'PENDING';
      const live=guarded(current);
      const latest=()=>row(ctx,id,live);
      function send(target){
       if(!requests.has(target.mutationId)){
        const work=sync.retry(target,live).finally(()=>requests.delete(target.mutationId));
        requests.set(target.mutationId,work);
       }
       return requests.get(target.mutationId);
      }
      let entry=latest();
      if(entry.version!==ref.version) throw Error('STALE_VERSION');
      if(matches(entry.confirmed,ref)) return 'CONFIRMED';
      if(!matches(entry.pending.at(-1),ref)) throw Error('STALE_VERSION');
      if(!matches(entry.pending[0],ref)){
       if(!predecessor || !matches(entry.pending[0],predecessor)) return 'PENDING';
       await send(predecessor);
       entry=latest();
       if(entry.version!==ref.version || !matches(entry.pending[0],ref)) throw Error('STALE_VERSION');
      }
      await send(ref);
      entry=latest();
      if(entry.version!==ref.version || !matches(entry.confirmed,ref)) throw Error('STALE_VERSION');
      return 'CONFIRMED';
     }
    };
    return controller({engine,context,admission,read:()=>active()?snapshot().trip:null,account:()=>user,tripId});
   }
  });
 }

 function escape(value){return String(value||'').replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function selectLiveTransitions(snapshot,trip,now){
  if(!snapshot||!trip||String(snapshot.tripId||'')!==String(trip.id||''))return null;
  var updatedAt=Number(snapshot.updatedAt),current=Number(now);if(!Number.isFinite(current))current=Date.now();
  if(!Number.isFinite(updatedAt)||updatedAt<=0||current<updatedAt||current-updatedAt>120000)return null;
  return snapshot.transitions&&typeof snapshot.transitions==='object'?snapshot.transitions:null;
 }
 function buildWeatherByKey(trip,weatherContext){
  var result={};if(!trip||!weatherContext||typeof weatherContext.at!=='function')return result;
  function add(kind,record){if(!record||record.done===true||!record.id||!record.date||!record.time)return;var evidence=weatherContext.at(record.date,record.time);if(evidence&&evidence.ready===true)result[kind+':'+String(record.id)]=evidence;}
  (trip.activities||[]).forEach(function(record){add('activity',record);});(trip.savedPlaces||[]).forEach(function(record){add('place',record);});return result;
 }
 function mount(win){
  var plan=win.document.querySelector('#plan');if(!plan||plan.querySelector('[data-smart-check]'))return;
  var engine=win.TravelMateSmartTripDecisions,store=win.TravelMateTripStore;if(!engine||!store)return;
  function id(){return new URLSearchParams(win.location.search).get('id')||'';}
  function account(){return (win.TravelMateCloud && win.TravelMateCloud.currentUserId ? win.TravelMateCloud.currentUserId() : win.localStorage.getItem('travelmate-active-user'))||'';}
  function generation(){return win.TravelMateCloud?.currentIdentityGeneration?.();}
  function route(){return win.location.pathname+win.location.search;}
  function read(){
   var params=new URLSearchParams(win.location.search), actor=account();
   var owner=params.get('owner') ?? actor;
   if(owner!==actor || actor && !Number.isSafeInteger(generation()) || params.has('invite') ||
      params.getAll('id').length!==1 || params.getAll('owner').length>1) return null;
   var current=store.getRouteTrip?.(id(),owner);
   return current && !current.deletedAt && !current.deletePending ? current : null;
  }
  var flow=controller({engine:engine,read:read,account:account,generation:generation,route:route,tripId:id,
   context:win.TravelMateTripContext,scopedSave:true,save:function(trip,baseline,stillCurrent){
    var scope=store.captureEditScope?.(baseline);
    if(!scope || !scope.current(baseline) || !store.saveTripFields) throw Error('SMART_TRIP_CONTEXT_CHANGED');
    return store.saveTripFields(trip,baseline,['activities'],{...scope.options,itineraryCurrent:stillCurrent});
   }});
  var check=win.document.createElement('button');check.type='button';check.dataset.smartCheck='';check.className='secondary';check.textContent='בדיקת היום · Smart Trip';check.setAttribute('aria-expanded','false');plan.prepend(check);
  var active=false,message='',preview=null,alternativeByKey={};
  function paint(focus){
   if(!focus&&flow.state()!=='idle')return;
   var card=win.document.querySelector('[data-smart-trip-mode]');if(!card)return;if(!active){if(card.dataset.smartDecisionActive!==undefined)card.hidden=true;return;}
   if(check.nextSibling!==card)plan.insertBefore(card,check.nextSibling);card.dataset.smartDecisionActive='';card.hidden=false;
   var panel=card.querySelector('[data-smart-decisions]');if(!panel){panel=win.document.createElement('div');panel.dataset.smartDecisions='';panel.id='smart-trip-decisions-panel';card.appendChild(panel);}check.setAttribute('aria-controls',panel.id);
   var trip=read();if(!trip){panel.textContent='הטיול אינו זמין בחשבון הנוכחי.';return;}
   var context=win.TravelMateTripContext,now=new Date(),opening={};(trip.activities||[]).concat(trip.savedPlaces||[]).forEach(function(item){if(!win.TravelMateOpeningHours||!item.openingHours||!item.time)return;var moment=new Date(item.date+'T'+item.time+':00'),at=win.TravelMateOpeningHours.statusAt(item.openingHours,moment),end=win.TravelMateOpeningHours.statusAtMinutes(item.openingHours,moment,Number(item.duration||60));opening[item.id]={status:at.state==='closed'?'closed':at.state==='open'&&end.state==='closed'?'closing':'unknown',source:at.source};});var liveSnapshot=win.TravelMatePlanLiveRouting&&typeof win.TravelMatePlanLiveRouting.getSnapshot==='function'?win.TravelMatePlanLiveRouting.getSnapshot():null,transitionById=selectLiveTransitions(liveSnapshot,trip,now.getTime()),weatherContext=win.TravelMateWeatherContext||null,weatherByKey=buildWeatherByKey(trip,weatherContext);var result=engine.analyze({trip:trip,now:now,context:context,transitionById:transitionById,openingById:opening,offline:win.navigator.onLine===false,weatherByKey:weatherByKey,weather:weatherContext&&typeof weatherContext.snapshot==='function'?weatherContext.snapshot():null});
   var items=result.recommendations.map(function(item){return '<li><strong>'+escape(item.title)+'</strong><p>'+escape(item.reason)+'</p><small>'+escape(item.provenance)+' · '+escape({high:'ביטחון גבוה',medium:'הערכה',low:'לא מאומת'}[item.confidence])+'</small> <a href="'+escape(item.action.href)+'">פתיחה</a></li>';}).join('');alternativeByKey={};var alternativeHtml=(result.alternatives||[]).map(function(item){alternativeByKey[item.key]=item;return '<li><strong>'+escape(item.title)+'</strong><p>'+escape(item.oldTime)+' ← '+escape(item.newTime)+' · '+escape(item.reason)+'</p><small>'+escape(item.provenance)+' · '+escape({high:'ביטחון גבוה',medium:'הערכה',low:'לא מאומת'}[item.confidence]||'לא מאומת')+'</small><button type="button" data-smart-alternative="'+escape(item.key)+'">תצוגה מקדימה לחלופה</button></li>';}).join('');
   var moves=(trip.activities||[]).filter(function(item){return item&&item.date===result.date&&engine.allowsTimeMove?.(item,context.scheduleMode(item))&&/^\d{2}:\d{2}$/.test(item.time||'');});
   var state=flow.state(),content='';
   if(state==='preview'||state==='confirmed')content='<p>תצוגה מקדימה: '+escape(preview.oldTime)+' ← '+escape(preview.newTime)+'. יתר הפעילויות לא יוזזו; יש לבדוק את התאמת השעה.</p><button type="button" data-smart-step="'+(state==='preview'?'confirm':'apply')+'">'+(state==='preview'?'אישור השינוי':'החלת השינוי')+'</button><button type="button" data-smart-step="cancel">ביטול</button>';
   else if(state==='undoable')content='<p>השעה נשמרה.</p><button type="button" data-smart-step="undo">ביטול השינוי האחרון</button>';
   else if(moves.length&&(!trip.ownerId||String(trip.ownerId)===account()))content='<form data-smart-move><label>פעילות גמישה<select name="activity">'+moves.map(function(item){return '<option value="'+escape(item.id)+'">'+escape(item.title)+' · '+escape(item.time)+'</option>';}).join('')+'</select></label><label>שעה מוצעת<input name="time" type="time" required></label><button type="submit">תצוגה מקדימה</button></form>';if(state==='idle'&&alternativeHtml)content+='<section data-smart-alternatives><h4>חלופות אפשריות</h4><ul>'+alternativeHtml+'</ul></section>';
   panel.innerHTML='<h3>בדיקת היום</h3>'+(items?'<ul>'+items+'</ul>':'<p>לא נמצאה המלצה מבוססת כרגע. אפשר להמשיך בתוכנית.</p>')+content+'<p role="status" aria-live="polite" data-smart-status>'+escape(message)+'</p>';
   if(focus){var target=panel.querySelector(focus);if(target)target.focus();}
  }
  function fail(){flow.reset();preview=null;message='הפעולה לא נשמרה: החשבון, הטיול או הפעילות השתנו. יש לבדוק מחדש.';paint('[data-smart-move] select');}
  check.addEventListener('click',function(){active=!active;check.setAttribute('aria-expanded',String(active));if(active)paint('[data-smart-move] select');else{var card=win.document.querySelector('[data-smart-trip-mode]');if(card)card.hidden=true;}});
  plan.addEventListener('submit',function(event){if(!event.target.matches('[data-smart-move]'))return;event.preventDefault();try{preview=flow.preview(event.target.elements.activity.value,event.target.elements.time.value);message='התוכנית עדיין לא השתנתה.';paint('[data-smart-step="confirm"]');}catch(error){fail();}});
  plan.addEventListener('click',function(event){var button=event.target.closest('[data-smart-alternative]');if(!button)return;var alternative=alternativeByKey[button.dataset.smartAlternative];if(!alternative)return;try{preview=flow.preview(alternative.activityId,alternative.newTime);message='החלופה מוצגת בלבד; התוכנית עדיין לא השתנתה.';paint('[data-smart-step="confirm"]');}catch(error){fail();}});
  var pendingStep=null;
  plan.addEventListener('click',function(event){
   var button=event.target.closest('[data-smart-step]');if(!button)return;
   var step=button.dataset.smartStep, trip=id(), owner=account(), epoch=generation(), sourceRoute=route(), activityId=preview?.activityId;
   // A retired view may preview and cancel. Keep its pending write fenced in the same scope.
   if(pendingStep && pendingStep.current() && (!pendingStep.retired || step==='apply' || step==='undo'))return;
   function sameContext(){return id()===trip && account()===owner && generation()===epoch && route()===sourceRoute;}
   function advance(){
    if(!active || !sameContext())return;
    if(step==='apply'||step==='undo')win.TravelMateEvents.emit(win.TravelMateEvents.names.activitiesUpdated,{tripId:trip,activityId:activityId,
     action:step==='undo'?'undo':'updated',source:'smart-trip'});
    message=step==='apply'?'השינוי נשמר; אפשר לבטל אותו.':step==='undo'?'השעה המקורית שוחזרה.':step==='cancel'?'ההצעה בוטלה. התוכנית לא השתנתה.':'האישור התקבל; השמירה תתבצע רק בהחלה.';
    paint(step==='confirm'?'[data-smart-step="apply"]':step==='apply'?'[data-smart-step="undo"]':'[data-smart-move] select');
   }
   try{
    if(step==='cancel'){flow.reset();preview=null;advance();return;}
    var result=flow[step]();
    if(!result?.then){advance();return;}
    var task=pendingStep={current:sameContext,retired:false};button.setAttribute('aria-disabled','true');
    result.then(()=>{
     if(pendingStep===task && !task.retired)advance();
    },()=>{
     if(pendingStep===task && !task.retired && active && sameContext() && button.isConnected)fail();
    }).finally(()=>{
     if(pendingStep===task)pendingStep=null;
     button.removeAttribute('aria-disabled');
    });
   }catch(error){fail();}
  });
  win.document.addEventListener('travelmate:smart-trip-updated',function(){var panel=win.document.querySelector('[data-smart-decisions]'),form=panel&&panel.querySelector('[data-smart-move]');if(active&&(flow.state()!=='idle'||panel&&panel.contains(win.document.activeElement)||form&&form.elements.time.value))return;paint();});
  win.addEventListener('travelmate:plan-live-routing',function(event){if(!active||!event.detail||String(event.detail.tripId||'')!==id())return;var panel=win.document.querySelector('[data-smart-decisions]'),form=panel&&panel.querySelector('[data-smart-move]'),draftTime=form&&form.elements&&form.elements.time&&form.elements.time.value,editing=form&&form.contains(win.document.activeElement);if(editing||draftTime)return;paint();});
  ['travelmate:account-context-changed','travelmate:home-auth','travelmate:trip-write-forbidden'].forEach(function(name){win.addEventListener(name,function(){if(pendingStep){
    pendingStep.retired=true;
    if(!pendingStep.current())pendingStep=null;
   }
   flow.reset();
   preview=null;
   alternativeByKey={};
   message='';
   active=false;
   check.setAttribute('aria-expanded','false');
   check.removeAttribute('aria-controls');
   var card=win.document.querySelector('[data-smart-trip-mode]');
   if(card){
    card.hidden=true;
    card.querySelector('[data-smart-decisions]')?.remove();
   }
  });});
 }
 return Object.freeze({controller:controller,openCandidate:openCandidate,mount:mount,selectLiveTransitions:selectLiveTransitions,buildWeatherByKey:buildWeatherByKey});
});
