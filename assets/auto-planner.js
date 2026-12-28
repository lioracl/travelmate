(function(){
if (typeof module === 'object' && module.exports) {
  module.exports = {mountCandidate(store,sync) {
    if (window.TravelMatePlanner || document.querySelector('[data-generated-days]')?.dataset.enhanced)
      throw Error('MIXED_WRITER_COHORT');
    init({store,sync});
    if (!window.TravelMatePlanner?.candidateAdmission) throw Error('PLANNER_UNAVAILABLE');
  }};
  return;
}
// Explicitly mounted by the single-version test host. No global write API changes.
function mountCandidatePlanner(store, sync, buildActivity, buildMetadata) {
  const reader = window.TravelMateTripStore, cloud = window.TravelMateCloud;
  // The host provides read-only views for the existing screen owners.
  function readOnlyFacade(object, keys) {
    return object && [null,Object.prototype].includes(Object.getPrototypeOf(object)) &&
      Reflect.ownKeys(object).every(key => keys.includes(key)) &&
      keys.every(key => typeof Object.getOwnPropertyDescriptor(object,key)?.value==='function');
  }
  if (!readOnlyFacade(reader,['getTrip','getTrips']) ||
      !readOnlyFacade(cloud,['currentUserId','currentIdentityGeneration']) ||
      window.TravelMatePlanner) throw Error('MIXED_WRITER_COHORT');

  const owner = store.identity();
  store.verify(owner);
  const tripId = new URL(location.href).searchParams.get('id');
  const bindings = new WeakMap(), attempts = new WeakMap();
  // Only a receipt and the originating form intent survive a remount of the
  // editor. The payload and authoritative revision always come from TripStore.
  let recovery = null;
  let retired = false, terminated = false, generation = 0;
  function context() {
    try {
      if (retired || terminated || new URL(location.href).searchParams.get('id') !== tripId ||
          window.TravelMateTripStore!==reader || window.TravelMateCloud!==cloud ||
          !readOnlyFacade(reader,['getTrip','getTrips']) ||
          !readOnlyFacade(cloud,['currentUserId','currentIdentityGeneration']) ||
          cloud.currentUserId()!==owner.actor || cloud.currentIdentityGeneration()!==owner.generation) return null;
      store.verify(owner);
      const route = window.TravelMateNext25Source?.snapshot();
      if (!route || route.tripId !== tripId || route.userId !== owner.actor ||
          route.ownerId !== owner.actor || route.epoch == null) return null;
      const row = store.inspect(owner).find(item => item.id === tripId && !item.deleted);
      if (!row) return null;
      const scope = {trip:structuredClone(row.trip),userId:owner.actor,generation:owner.generation,epoch:route.epoch};
      bindings.set(scope,{row,generation});
      return scope;
    } catch { return null; }
  }
  function invalidate() { retired=true; generation++; }
  function terminate(){terminated=true;recovery=null;invalidate();}
  window.addEventListener('pagehide',event=>event.persisted?invalidate():terminate());
  window.addEventListener('travelmate:account-context-changed',terminate);
  window.addEventListener('popstate',()=>{generation++;});
  window.addEventListener('travelmate:viewchange',()=>{generation++;});
  function edit(scope,id,fields,view,metadata) {
    const binding=bindings.get(scope);
    if (!binding || !view?.key || typeof view.current!=='function') throw Error('ACTIVITY_CONTEXT_CHANGED');
    const token=generation;
    const current=()=>{
      const latest=context();
      return token===generation && binding.generation===token && latest?.epoch===scope.epoch &&
        latest.userId===scope.userId && view.current()===true;
    };
    if (!current()) throw Error('ACTIVITY_CONTEXT_CHANGED');
    const signature=JSON.stringify([scope.epoch,view.placeId??null,id,fields,metadata]);
    let attempt=attempts.get(view.key);
    if (attempt && (attempt.signature!==signature || attempt.generation!==token)) {
      if (attempt.running || attempt.receipt && !attempt.complete) throw Error('PENDING_DRAFT');
      attempt=null;
    }
    if (!attempt) {
      const row=binding.row;
      if (row.pending.some(i=>i.version===1 && i.attemptId===row.id)) throw Error('CREATION_PENDING');
      const pending=row.pending.at(-1);
      if(recovery?.signature===signature && row.version===recovery.receipt.version &&
          (pending?.mutationId===recovery.receipt.mutationId || row.confirmed?.mutationId===recovery.receipt.mutationId)){
        attempt={signature,generation:token,receipt:recovery.receipt,attemptId:recovery.receipt.attemptId,
          row:{version:recovery.receipt.version-1,revision:recovery.base},trip:row.trip,id:recovery.id,published:recovery.published};
      } else {
        const fresh=context(), original=structuredClone(row.trip);
        // After losing the form's identity (for example on reload), identical
        // fields alone are insufficient proof to create a second activity.
        const unresolvedAdd=id==null && pending?.payload.activities?.find(a=>a.id==='activity-'+pending.attemptId);
        if(unresolvedAdd && Object.entries(fields).every(([k,v])=>String(unresolvedAdd[k]??'')===String(v??'')))
          throw Error('PENDING_DRAFT');
        const attemptId=crypto.randomUUID();
        const result=metadata ? buildMetadata(original,id,fields,fresh) : buildActivity(original,id,fields,fresh);
        if(id==null){result.id='activity-'+attemptId;result.trip.activities.at(-1).id=result.id;}
        attempt={signature,generation:token,attemptId,row,trip:result.trip,id:result.id};
      }
      attempts.set(view.key,attempt);
    }
    if (attempt.running) return attempt.running;
    if (attempt.complete) {
      const row=store.inspect(owner).find(item=>item.id===tripId&&!item.deleted);
      if(!row || row.version!==attempt.receipt.version ||
        ![row.confirmed?.mutationId,row.pending.at(-1)?.mutationId].includes(attempt.receipt.mutationId))
        throw Error('SUPERSEDED_OR_BLOCKED');
      return Promise.resolve(attempt.complete);
    }
    function undoAcknowledgedActivity(ref, acknowledged) {
      let request, receipt, running, published=false;
      const read=()=>store.inspect(owner).find(row=>row.id===tripId&&!row.deleted);
      const matches=(ack, expected)=>ack?.version===expected.version &&
        ack.mutationId===expected.mutationId && ack.attemptId===expected.attemptId;
      const original=row=>row?.version===ref.version && !row.pending.length &&
        row.revision===acknowledged.revision && matches(row.confirmed,ref);
      return function undo(allowed) {
        if (running) return running;
        const current=()=>context()?.epoch===scope.epoch && allowed()===true;
        async function compensate() {
          if (!current()) throw Error('ACTIVITY_CONTEXT_CHANGED');
          if (navigator.onLine===false) throw Error('ACTIVITY_LOCAL_PENDING');
          if (!request) {
            const row=read();
            if (!original(row)) throw Error('SUPERSEDED_OR_BLOCKED');
            const trip=structuredClone(row.trip);
            const index=trip.activities.findIndex(activity=>activity.id===attempt.id);
            if (index<0) throw Error('ACTIVITY_CHANGED');
            trip.activities.splice(index,1);
            request={kind:'save',id:tripId,ownerId:owner.actor,context:owner,trip,
              version:ref.version,revision:acknowledged.revision,attemptId:crypto.randomUUID()};
          }
          if (!receipt) {
            const admitted=await store.admit(request,()=>{
              if (!current()) return false;
              const row=read();
              // Recover an uncertain local write only by replaying the same attempt.
              return original(row) || row?.version===ref.version+1 &&
                row.pending[0]?.attemptId===request.attemptId;
            });
            receipt=admitted.value;
            if (admitted.projection!=='CURRENT') throw Error('ACTIVITY_LOCAL_PENDING');
          }
          const isHead=()=>{
            if (!current()) return false;
            const row=read();
            return row?.version===receipt.version &&
              (matches(row.pending[0],receipt) || matches(row.confirmed,receipt));
          };
          if (!isHead()) throw Error('SUPERSEDED_OR_BLOCKED');
          const ack=await sync.retry(receipt,isHead);
          if (!current()) throw Error('ACTIVITY_CONTEXT_CHANGED');
          const row=read();
          if (ack.projection!=='CURRENT' || row?.version!==receipt.version ||
              !matches(row.confirmed,receipt)) throw Error('ACTIVITY_UNCONFIRMED');
          if (!published) {
            published=true;
            window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId,activityId:attempt.id,action:'undo'});
          }
        }
        running=compensate().finally(()=>{running=null;});
        return running;
      };
    }
    async function run() {
      view.status?.('ADMITTING');
      const row=attempt.row;
      const stored=store.inspect(owner).find(item=>item.id===tripId&&!item.deleted);
      if(!stored || stored.version<row.version) throw Error('STALE_VERSION');
      const alreadyConfirmed=attempt.receipt && stored.version===attempt.receipt.version &&
        stored.confirmed?.mutationId===attempt.receipt.mutationId && stored.confirmed.attemptId===attempt.attemptId;
      let admission;
      if(alreadyConfirmed){
        admission=await store.recover();
      } else {
        admission=await store.admit({kind:'save',id:tripId,ownerId:owner.actor,context:owner,
          version:row.version,revision:row.revision,attemptId:attempt.attemptId,trip:attempt.trip},current);
        attempt.receipt=admission.value;
      }
      if(!terminated && !attempt.published) {
        recovery={signature,receipt:attempt.receipt,base:row.revision,id:attempt.id,published:false};
      }
      if (!current()) throw Error('ACTIVITY_CONTEXT_CHANGED');
      if (admission.projection!=='CURRENT') throw Error('ACTIVITY_LOCAL_PENDING');
      let remote=alreadyConfirmed?'CONFIRMED':'PENDING';
      const ref=attempt.receipt;
      function verifiedResult(state){
        const latest=store.inspect(owner).find(r=>r.id===tripId&&!r.deleted);
        if (!latest || latest.version!==ref.version ||
            (state==='CONFIRMED' ? latest.confirmed?.mutationId : latest.pending.at(-1)?.mutationId)!==ref.mutationId)
          throw Error('SUPERSEDED_OR_BLOCKED');
        return {tripId,activityId:attempt.id,mutationId:ref.mutationId,version:ref.version,remote:state};
      }
      const local=verifiedResult(remote);
      recovery={signature,receipt:ref,base:row.revision,id:attempt.id,published:true};
      if(!attempt.published){
        attempt.published=true;
        window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId,activityId:local.activityId,action:id==null?'created':'updated'});
      }
      if (!current()) throw Error('ACTIVITY_CONTEXT_CHANGED');
      if (!alreadyConfirmed && navigator.onLine!==false) {
        view.status?.('SYNCING');
        try {
          const ack=await sync.retry(attempt.receipt,current);
          if (ack.projection!=='CURRENT') throw Error('ACTIVITY_LOCAL_PENDING');
        } catch (error) {
          if (error.message==='TRIP_CONFLICT') throw error;
          if (error.message==='SUPERSEDED_OR_BLOCKED') {
            const row=store.inspect(owner).find(item=>item.id===tripId&&!item.deleted);
            if(row?.pending.at(-1)?.mutationId!==attempt.receipt.mutationId) throw error;
          }
          throw Error('ACTIVITY_LOCAL_PENDING');
        }
        remote='CONFIRMED';
      }
      if (!current()) throw Error('ACTIVITY_CONTEXT_CHANGED');
      const result=verifiedResult(remote);
      if (remote==='CONFIRMED' && id==null && !metadata) {
        const row=store.inspect(owner).find(item=>item.id===tripId&&!item.deleted);
        result.undo=undoAcknowledgedActivity(ref,row.confirmed);
      }
      attempt.complete=result;
      if(remote==='CONFIRMED' && recovery?.receipt.mutationId===ref.mutationId) recovery=null;
      return result;
    }
    attempt.running=run().finally(()=>{attempt.running=null;});
    return attempt.running;
  }
  if (!context()) throw Error('ACTIVITY_CONTEXT_CHANGED');
  function activate(){
    if(terminated) return false;
    retired=false;
    if(context()) return true;
    invalidate();return false;
  }
  function openDay(day){
    if(!context() || document.body.dataset.tripView!=='plan') return false;
    const button=[...document.querySelectorAll('[data-wave-plan-date]')].find(node=>node.dataset.wavePlanDate===day);
    if(!button) return false;
    if(button.getAttribute('aria-pressed')!=='true') button.click();
    return true;
  }
  window.TravelMatePlanner=Object.freeze({candidateAdmission:true,context,invalidate,activate,openDay,
    loadArrivalBuffer,syncArrivalBuffer,
    commitActivity:(scope,id,fields,view)=>edit(scope,id,fields,view,false),
    setActivityDone:(scope,id,done,view)=>edit(scope,id,{done},view,true),
    setActivityNote:(scope,id,notes,view)=>edit(scope,id,{notes},view,true)});
  document.dispatchEvent(new Event('travelmate:planner-ready'));
}


function arrivalBufferValue(value){
  if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return 10;
  var minutes=Number(value);return Number.isFinite(minutes)&&minutes>=0?minutes:10
}
function setArrivalBuffer(record, mode, value) {
  if (mode === 'fixed') record.arrivalBufferMinutes = arrivalBufferValue(value);
  else delete record.arrivalBufferMinutes;
}
function applyActivityFields(draft,activityId,fields,now,validDate,defaultCategory){
  var allowed=['title','date','time','duration','category','description','locationName','scheduleMode',
    'arrivalBufferMinutes','timeWindowStart','timeWindowEnd'];
  var clock=/^([01]\d|2[0-3]):[0-5]\d$/;
  if(Object.keys(fields).some(function(k){return allowed.indexOf(k)<0}))throw Error('INVALID_ACTIVITY_FIELD');
  if(!String(fields.title||'').trim()||!validDate(fields.date)||!Number.isFinite(Number(fields.duration))||Number(fields.duration)<1||Number(fields.duration)>1440)throw Error('INVALID_ACTIVITY');
  var {scheduleMode,arrivalBufferMinutes,timeWindowStart,timeWindowEnd,...details}=fields;
  if(scheduleMode!==undefined&&!['fixed','flexible','window'].includes(scheduleMode))throw Error('INVALID_ACTIVITY_FIELD');
  draft.activities=draft.activities||[];
  var index=activityId!=null?draft.activities.findIndex(function(a){return String(a.id)===String(activityId)}):-1;
  if(activityId!=null&&(index<0||!(now.trip.activities||[]).some(function(a){return String(a.id)===String(activityId)})))throw Error('ACTIVITY_REMOVED');
  var existing=draft.activities[index];
  var mode=existing?(scheduleMode??window.TravelMateTripContext?.scheduleMode(existing)??existing.scheduleMode):scheduleMode??'flexible';
  var preservesUntimed=existing && !Object.hasOwn(fields,'time') &&
    (existing.time==null || existing.time==='') && mode!=='fixed' && mode!=='window';
  if(!clock.test(fields.time) && !preservesUntimed)throw Error('INVALID_ACTIVITY');
  var record=existing??makeActivity(fields.date,fields.time,fields.title,fields.category || defaultCategory,fields.duration,scheduleMode);
  var editWindow=mode==='window'&&(scheduleMode!==undefined||timeWindowStart!==undefined||timeWindowEnd!==undefined);
  if(editWindow){
    timeWindowStart=timeWindowStart??record.timeWindowStart;
    timeWindowEnd=timeWindowEnd??record.timeWindowEnd;
    if(!clock.test(timeWindowStart)||!clock.test(timeWindowEnd)||timeWindowEnd<=timeWindowStart)throw Error('INVALID_ACTIVITY_WINDOW');
  }
  Object.assign(record,details);
  record.duration=Number(record.duration);
  if(scheduleMode!==undefined)record.scheduleMode=scheduleMode;
  setArrivalBuffer(record,mode,arrivalBufferMinutes??record.arrivalBufferMinutes);
  if(editWindow){
    record.timeWindowStart=timeWindowStart;
    record.timeWindowEnd=timeWindowEnd;
  }else if(mode!=='window'&&scheduleMode!==undefined){
    record.timeWindowStart='';
    record.timeWindowEnd='';
  }
  if(index<0)draft.activities.push(record);
  return {trip:draft,id:record.id};
}

function syncArrivalBuffer(form){
  var fixed=form.elements.scheduleMode.value==='fixed'&&(!form.elements.kind||form.elements.kind.value==='activity');
  form.querySelector('[data-arrival-buffer]').hidden=!fixed;
  form.elements.arrivalBufferMinutes.disabled=!fixed
}
function loadArrivalBuffer(form,record){
  var value=arrivalBufferValue(record&&record.arrivalBufferMinutes),select=form.elements.arrivalBufferMinutes;
  Array.from(select.options).filter(function(option){return option.dataset.storedBuffer}).forEach(function(option){option.remove()});
  if(!Array.from(select.options).some(function(option){return Number(option.value)===value})){
    var option=document.createElement('option');option.value=String(value);option.textContent=value+' דקות';option.dataset.storedBuffer='true';select.appendChild(option)
  }
  select.value=String(value);syncArrivalBuffer(form)
}

function makeActivity(date,time,title,category,duration,mode,windowStart,windowEnd,travelMode,arrivalBufferMinutes){var record={id:'activity-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),date:date,time:time,title:title,category:category,duration:Number(duration),scheduleMode:mode||'flexible',timeWindowStart:windowStart||'',timeWindowEnd:windowEnd||'',done:false};if(travelMode&&travelMode!=='auto')record.travelMode=travelMode;setArrivalBuffer(record,record.scheduleMode,arrivalBufferMinutes);return record}

// Side-effect-free formatting stays outside the DOM-specific planner mount.
function escape(value){return String(value||'').replace(/[&<>"']/g,function(char){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]})}

// Placement uses the canonical trip mutation without activating the Plan DOM.
var placementAttempts = new WeakMap();
async function placeActivity(scope, fields, view) {
  var store = window.TravelMateTripStore, cloud = window.TravelMateCloud;
  var source = window.TravelMateNext25Source, expectedPlace = scope.trip.savedPlaces?.find(function (place) {
    return String(place.id) === view.placeId;
  });
  function authorized() {
    var route = new URLSearchParams(location.search), admitted = source?.snapshot();
    return window.TravelMateTripStore === store && window.TravelMateCloud === cloud &&
      window.TravelMateNext25Source === source && document.body.dataset.tripView === 'places' &&
      route.get('id') === scope.tripId && (!route.has('owner') || route.get('owner') === scope.ownerId) &&
      scope.userId === scope.ownerId && scope.userId === cloud?.currentUserId?.() &&
      scope.generation === cloud?.currentIdentityGeneration?.() && admitted && admitted.ownerId === scope.ownerId &&
      admitted.tripId === scope.tripId && admitted.userId === scope.userId && admitted.epoch === scope.epoch;
  }
  function options() { return { ownerId:scope.ownerId, userId:scope.userId, generation:scope.generation }; }
  function belongs(row) { return row && String(row.id) === scope.tripId && String(row.ownerId || '') === scope.ownerId; }
  if (!expectedPlace || !authorized() || !view.current() || !store?.updateTrip) throw Error('ACTIVITY_CONTEXT_CHANGED');
  var activityId = placementAttempts.get(view.key) || 'activity-' + crypto.randomUUID();
  placementAttempts.set(view.key, activityId);
  var proposed = false, recovered = false;
  function buildPlacement(draft, current) {
    if (!authorized() || !view.current() || !belongs(current) ||
        !current.savedPlaces?.some(function (place) { return JSON.stringify(place) === JSON.stringify(expectedPlace); }))
      throw Error('PLACE_OR_PLAN_UNAVAILABLE');
    var existing = draft.activities?.find(function (activity) { return activity.id === activityId; });
    if (existing) {
      if (Object.keys(fields).every(function (field) { return fields[field] === existing[field]; })) {
        recovered = true;
        return false;
      }
      throw Error('PENDING_DRAFT');
    }
    var start = new Date(draft.start + 'T12:00:00'), days = Number(draft.days);
    var result = applyActivityFields(draft, null, fields, {trip:current}, function (date) {
      if (!Number.isInteger(days) || days < 1 || days > 60) return false;
      for (var offset = 0; offset < days; offset++) {
        var day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset, 12);
        var key = [day.getFullYear(), String(day.getMonth()+1).padStart(2,'0'), String(day.getDate()).padStart(2,'0')].join('-');
        if (key === date) return true;
      }
      return false;
    });
    result.trip.activities.at(-1).id = activityId;
    proposed = true;
    return result.trip;
  }
  var saved;
  try { saved = await store.updateTrip(scope.tripId, buildPlacement, options()); }
  catch (error) {
    if (proposed && error?.localWriteOutcome !== 'NOT_WRITTEN') throw Error('ACTIVITY_UNCONFIRMED');
    throw error;
  }
  if (!authorized()) throw Error('ACTIVITY_CONTEXT_CHANGED');
  if (!belongs(saved) || saved.saved === false) throw Error(proposed || recovered ? 'ACTIVITY_UNCONFIRMED' : 'ACTIVITY_NOT_SAVED');
  var row = store.getTrip(scope.tripId, scope.ownerId), created = row?.activities?.find(function (activity) {
    return activity.id === activityId;
  });
  var accepted = saved.activities?.find(function (activity) { return activity.id === activityId; });
  if (!belongs(row) || !created || JSON.stringify(created) !== JSON.stringify(accepted))
    throw Error('ACTIVITY_UNCONFIRMED');
  var fingerprint = JSON.stringify(created);
  window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:scope.tripId,activityId,action:'created'});
  return { tripId:scope.tripId, activityId:activityId, recovered, async undo(isCurrent) {
    if (!authorized() || !isCurrent()) throw Error('ACTIVITY_CONTEXT_CHANGED');
    var result = await store.updateTrip(scope.tripId, function (draft, current) {
      if (!authorized() || !isCurrent() || !belongs(current)) throw Error('ACTIVITY_CONTEXT_CHANGED');
      var index = draft.activities?.findIndex(function (activity) { return activity.id === activityId; });
      if (index == null || index < 0 || JSON.stringify(draft.activities[index]) !== fingerprint)
        throw Error('ACTIVITY_CHANGED');
      draft.activities.splice(index, 1);
      return draft;
    }, options());
    var latest = store.getTrip(scope.tripId, scope.ownerId);
    if (!authorized() || !belongs(result) || result.saved === false || !belongs(latest) ||
        latest.activities?.some(function (activity) { return activity.id === activityId; }))
      throw Error('ACTIVITY_NOT_SAVED');
    window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:scope.tripId,activityId,action:'undo'});
  }};
}
window.TravelMatePlannerPlacement = Object.freeze({placeActivity});

function init(candidate, selectedTrip) {
   var container = document.querySelector('[data-generated-days]');
   if (!container || container.dataset.enhanced) return;
   var params = new URLSearchParams(location.search), id = params.get('id'), planRouteOwner = params.get('owner');
   var trip = candidate ? candidate.store.inspect(candidate.store.identity())
     .find(row => !row.deleted && row.trip.id === id)?.trip : selectedTrip;
   if (!trip) return;
   if (!candidate) container.dataset.enhanced = 'true';
   var planStore = window.TravelMateTripStore, planCloud = window.TravelMateCloud;
   trip=JSON.parse(JSON.stringify(trip));var planBaseline=JSON.parse(JSON.stringify(trip)),planUserId=String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user'))||'');var planRetired=false,planGeneration=window.TravelMateCloud&&window.TravelMateCloud.currentIdentityGeneration?window.TravelMateCloud.currentIdentityGeneration():null;trip.activities=trip.activities||[];trip.dayNotes=trip.dayNotes||{};trip.savedPlaces=trip.savedPlaces||[];var start=new Date(trip.start+'T12:00:00'),dateOptions=[],templates=[['09:30','סיור היכרות במרכז העיר','תרבות',120],['10:00','אטרקציה מרכזית מומלצת','אטרקציה',120],['12:30','ארוחה מקומית מומלצת','אוכל',75],['15:00','שכונה מיוחדת וזמן חופשי','סיור',120],['18:30','שקיעה, תצפית או בילוי ערב','ערב',90]];
for(var d=0;d<trip.days;d++){var date=new Date(start.getFullYear(),start.getMonth(),start.getDate()+d,12),value=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');dateOptions.push({value:value,label:'יום '+(d+1)+' · '+new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'long'}).format(date)})}
if (candidate) {
  mountCandidatePlanner(candidate.store,candidate.sync,buildActivity,buildMetadata);
  container.dataset.enhanced='true';
  return;
}
// Mount is read-only. Only explicit planning actions below may persist a plan.
var toolbar=document.createElement('div');toolbar.className='planner-toolbar';toolbar.innerHTML='<div class="planner-progress"><strong data-planner-progress-label>התקדמות הטיול</strong><div class="planner-progress-track"><i data-planner-progress-bar></i></div><small class="trip-calendar-hint"><i class="fa-solid fa-calendar-days"></i> יומן TravelMate פנימי ומסונכרן</small></div><div class="planner-toolbar-actions"><button class="planner-action primary" type="button" data-open-trip-calendar><i class="fa-solid fa-calendar-days"></i> היומן</button><button class="planner-action" type="button" data-new-activity><i class="fa-solid fa-plus"></i> פעילות חדשה</button><details class="planner-more"><summary><i class="fa-solid fa-ellipsis"></i> עוד פעולות</summary><div class="planner-more-menu"><button class="planner-action" type="button" data-smart-build><i class="fa-solid fa-wand-magic-sparkles"></i> השלמה חכמה</button><button class="planner-action" type="button" data-export-calendar><i class="fa-solid fa-file-export"></i> ייצוא יומן (.ics)</button><button class="planner-action planner-danger" type="button" data-clear-plan><i class="fa-solid fa-trash-can"></i> מחיקת כל הפעילויות</button></div></details></div>';container.parentNode.insertBefore(toolbar,container);
var composer=document.createElement('form');composer.className='planner-composer';composer.innerHTML='<select name="date" aria-label="יום"></select><input name="time" type="time" value="10:00" required aria-label="שעה משוערת"><input name="title" placeholder="מה עושים?" aria-label="שם הפעילות" required><button class="planner-details-toggle" type="button" data-planner-details-toggle aria-expanded="false"><i class="fa-solid fa-sliders" aria-hidden="true"></i><span>פרטים נוספים</span></button><span class="planner-composer-advanced" data-planner-details hidden><select name="category" aria-label="קטגוריה"><option>אטרקציה</option><option>אוכל</option><option>תרבות</option><option>סיור</option><option>קניות</option><option>תחבורה</option><option>מנוחה</option></select><select name="duration" aria-label="משך"><option value="30">30 דק׳</option><option value="60">שעה</option><option value="90">שעה וחצי</option><option value="120">שעתיים</option><option value="180">3 שעות</option></select><select name="scheduleMode" aria-label="אופי התזמון"><option value="flexible">גמיש</option><option value="window">חלון זמן</option><option value="fixed">שעה קבועה</option></select><label class="planner-arrival-buffer" data-arrival-buffer hidden>להגיע לפני<select name="arrivalBufferMinutes"><option value="0">0 דקות</option><option value="5">5 דקות</option><option value="10" selected>10 דקות</option><option value="15">15 דקות</option><option value="20">20 דקות</option><option value="30">30 דקות</option><option value="45">45 דקות</option></select></label><span class="planner-window-field" data-planner-window hidden><input name="windowStart" type="time" aria-label="תחילת חלון זמן"><input name="windowEnd" type="time" aria-label="סיום חלון זמן"></span><select name="travelMode" aria-label="\u05d0\u05d5\u05e4\u05df \u05d4\u05d2\u05e2\u05d4 \u05de\u05d4\u05e4\u05e2\u05d9\u05dc\u05d5\u05ea \u05d4\u05e7\u05d5\u05d3\u05de\u05ea"><option value="auto">\u05d0\u05d5\u05e4\u05df \u05d4\u05d2\u05e2\u05d4 · \u05d0\u05d5\u05d8\u05d5\u05de\u05d8\u05d9</option><option value="walk">\u05d4\u05dc\u05d9\u05db\u05d4</option><option value="bike">\u05d0\u05d5\u05e4\u05e0\u05d9\u05d9\u05dd</option><option value="drive">\u05e8\u05db\u05d1</option><option value="taxi">\u05de\u05d5\u05e0\u05d9\u05ea</option><option value="transit">\u05ea\u05d7\u05d1\u05d5\u05e8\u05d4 \u05e6\u05d9\u05d1\u05d5\u05e8\u05d9\u05ea</option><option value="metro">\u05de\u05d8\u05e8\u05d5</option><option value="rail">\u05e8\u05db\u05d1\u05ea</option></select></span><button class="planner-quick-save" type="submit"><i class="fa-solid fa-plus" aria-hidden="true"></i> הוספה</button>';dateOptions.forEach(function(date){var option=document.createElement('option');option.value=date.value;option.textContent=date.label;composer.elements.date.appendChild(option)});container.parentNode.insertBefore(composer,container);composer.elements.scheduleMode.addEventListener('change',function(){syncScheduleFields(composer)});composer.querySelector('[data-planner-details-toggle]').addEventListener('click',function(){setComposerDetails(composer.querySelector('[data-planner-details]').hidden)});syncScheduleFields(composer);var editingId=null,calendarModal=null,calendarDate=dateOptions[0]&&dateOptions[0].value,calendarEditing=null,collapsedDays={};
if(window.matchMedia&&window.matchMedia('(max-width:650px)').matches){dateOptions.forEach(function(date,index){var activityCount=trip.activities.filter(function(item){return item.date===date.value}).length,savedCount=(trip.savedPlaces||[]).filter(function(item){return item.date===date.value}).length,hasNote=Boolean(String(trip.dayNotes[date.value]||'').trim());if(index>0&&!activityCount&&!savedCount&&!hasNote)collapsedDays[date.value]=true})}
function buildActivity(draft,activityId,fields,now){
  return applyActivityFields(draft,activityId,fields,now,function(date){
    // The trip can be rescheduled while an editor stays open. The same check runs under the write lock.
    var store = window.TravelMateTripStore;
    if (store?.containsActivityDate && now?.trip?.start != null && now.trip.days != null) {
      if (!store.containsActivityDate(now.trip,date)) throw Error('ACTIVITY_DAY_UNAVAILABLE');
      return true;
    }
    return dateOptions.some(function(d){return d.value===date});
  },candidate ? 'פעילות' : undefined);
}
function buildMetadata(draft,activityId,fields,now){
if(Object.keys(fields).some(function(k){return k!=='done'&&k!=='notes';
})||('done' in fields&&typeof fields.done!=='boolean')||('notes' in fields&&(typeof fields.notes!=='string'||fields.notes.length>2000)))throw Error('INVALID_ACTIVITY_FIELD');
var record=(draft.activities||[]).find(function(a){return String(a.id)===String(activityId)});
if(!record||!(now.trip.activities||[]).some(function(a){return String(a.id)===String(activityId)}))throw Error('ACTIVITY_REMOVED');
Object.assign(record,fields);

return {trip:draft,id:record.id};
}
// Keep the submitting view bound while the projection lock is pending.
function commitActivityMetadata(context,activityId,fields,view){
  var now=window.TravelMatePlanner.context();
  if(!context||!now||context.userId!==now.userId||context.generation!==now.generation||context.epoch!==now.epoch||
    context.trip.id!==now.trip.id)throw Error('ACTIVITY_CONTEXT_CHANGED');
  var draft=buildMetadata(JSON.parse(JSON.stringify(context.trip)),activityId,fields,now).trip;
  return persistPlan(draft,context.trip,['activities'],function(changed){
    render();
    if(changed)window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:context.trip.id,activityId});
    return true;
  },view?.current);
}
function samePlanAuthority(){var route=new URLSearchParams(location.search),cloud=window.TravelMateCloud,user=String((cloud&&cloud.currentUserId?cloud.currentUserId():localStorage.getItem('travelmate-active-user'))||''),generation=cloud&&cloud.currentIdentityGeneration?cloud.currentIdentityGeneration():null;if(cloud!==planCloud||window.TravelMateTripStore!==planStore||user!==planUserId||generation!==planGeneration||route.get('id')!==String(id)||route.get('owner')!==planRouteOwner)return false;if(window.TravelMateNext25Source&&!window.TravelMateNext25Source.snapshot())return false;return true;}
function invalidatePlanner(){planRouteRevision++;planRetired=true;clearTimeout(noteSaveTimer);noteSaveTimer=0;noteDrafts.clear();noteFlushRequested=false;container.replaceChildren();composer.querySelectorAll('input,textarea').forEach(function(n){n.value='';});if(composer.elements.date)composer.elements.date.replaceChildren();composer.classList.remove('open');var label=toolbar.querySelector('[data-planner-progress-label]');if(label)label.textContent='';var bar=toolbar.querySelector('[data-planner-progress-bar]');if(bar)bar.style.width='0';if(calendarModal){closeCalendar(true);calendarModal.remove();calendarModal=null;}document.querySelector('.v121-plan-native')?.remove();trip.activities=[];trip.savedPlaces=[];trip.dayNotes={};}
function activatePlanner(){if(!samePlanAuthority())return false;var fresh=window.TravelMateTripStore.getTrip(id,trip.ownerId);if(!fresh||String(fresh.ownerId||'')!==String(trip.ownerId||''))return false;trip=JSON.parse(JSON.stringify(fresh));trip.activities=trip.activities||[];trip.savedPlaces=trip.savedPlaces||[];trip.dayNotes=trip.dayNotes||{};planBaseline=JSON.parse(JSON.stringify(fresh));dateOptions=[];var dateStart=new Date(trip.start+'T12:00:00');if(!Number.isFinite(dateStart.getTime())||Number(trip.days)<1||Number(trip.days)>60)return false;for(var n=0;n<Number(trip.days);n++){var day=new Date(dateStart.getFullYear(),dateStart.getMonth(),dateStart.getDate()+n,12),value=[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-');dateOptions.push({value:value,label:'יום '+(n+1)+' · '+new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'long'}).format(day)});}if(composer.elements.date){composer.elements.date.replaceChildren();dateOptions.forEach(function(d){var o=document.createElement('option');o.value=d.value;o.textContent=d.label;composer.elements.date.append(o);});}planRetired=false;render();return true;}
function currentPlanTrip(){return samePlanAuthority()?planStore.getRouteTrip(id,String(trip.ownerId||'')):null;}
function scheduleMode(record){var helper=window.TravelMateTripContext;return helper&&helper.scheduleMode?helper.scheduleMode(record):String(record&&record.scheduleMode||'planned')}
function scheduleModeLabel(mode){return mode==='fixed'?'שעה קבועה':mode==='window'?'חלון זמן':mode==='flexible'?'גמיש':'מתוכנן'}
function setComposerDetails(expanded){
  var details=composer.querySelector('[data-planner-details]'),toggle=composer.querySelector('[data-planner-details-toggle]');
  if(!details||!toggle)return;
  details.hidden=!expanded;toggle.setAttribute('aria-expanded',String(expanded));
  var label=toggle.querySelector('span');if(label)label.textContent=expanded?'פחות פרטים':'פרטים נוספים';
  var icon=toggle.querySelector('i');if(icon)icon.className=expanded?'fa-solid fa-chevron-up':'fa-solid fa-sliders'
}
function preferredComposerDate(){
  var today=window.TravelMateToday&&window.TravelMateToday.localDateKey?window.TravelMateToday.localDateKey(new Date()):'';
  return dateOptions.some(function(item){return item.value===today})?today:(dateOptions[0]&&dateOptions[0].value||'')
}
function syncScheduleFields(form){
  syncArrivalBuffer(form);
  var mode=form.elements.scheduleMode?form.elements.scheduleMode.value:'flexible',windowField=form.querySelector('[data-planner-window]'),time=form.elements.time,start=form.elements.windowStart,end=form.elements.windowEnd,windowMode=mode==='window';
  if(windowField)windowField.hidden=!windowMode;
  if(start)start.required=windowMode;
  if(end)end.required=windowMode;
  if(time)time.setAttribute('aria-label',mode==='fixed'?'שעה קבועה':windowMode?'שעת יעד בתוך החלון':'שעה משוערת לסידור היום')
}
function applyScheduleFields(record,form){
  var mode=form.elements.scheduleMode?form.elements.scheduleMode.value:'flexible';
  record.scheduleMode=mode;
  setArrivalBuffer(record,mode,form.elements.arrivalBufferMinutes?.value);
  record.timeWindowStart=mode==='window'?String(form.elements.windowStart&&form.elements.windowStart.value||''):'';
  record.timeWindowEnd=mode==='window'?String(form.elements.windowEnd&&form.elements.windowEnd.value||''):''
}
function applyTravelFields(record,form){var mode=String(form.elements.travelMode&&form.elements.travelMode.value||'auto');if(mode==='auto')delete record.travelMode;else record.travelMode=mode}
function sortChronologically(){trip.activities.sort(function(a,b){return String(a.date||'').localeCompare(String(b.date||''))||String(a.time||'').localeCompare(String(b.time||''))})}
 var planWritePending=false,planRouteRevision=0;
 ['pagehide','popstate','travelmate:viewchange'].forEach(function(event){
   window.addEventListener(event,function(){planRouteRevision++});
 });
 function planCopy(value){
   var copy=JSON.parse(JSON.stringify(value));
   copy.activities=copy.activities||[];
   copy.dayNotes=copy.dayNotes||{};
   copy.savedPlaces=copy.savedPlaces||[];
   return copy;
 }
 function persistPlan(draft,baseline,fields,onAccepted,formCurrent,selectedWindow,dayNoteDate){
   if(planWritePending)throw Error('ACTIVITY_SAVE_PENDING');
   var store=window.TravelMateTripStore,route=location.href,revision=planRouteRevision;
   var owner=String(baseline.ownerId||'');
   function current(){
     return !planRetired&&container.isConnected&&window.TravelMateTripStore===store&&
       route===location.href&&revision===planRouteRevision&&samePlanAuthority()&&(!formCurrent||formCurrent());
   }
   if(!current()||!owner||!planUserId||!store?.saveTripFields)throw Error('ACTIVITY_CONTEXT_CHANGED');
   function belongs(row){return row&&String(row.id)===String(id)&&String(row.ownerId||'')===owner;}
   function accept(saved){
     if(!current())throw Error('ACTIVITY_CONTEXT_CHANGED');
     var latest=store.getTrip(id,owner);
     if(!belongs(saved)||saved.saved===false||!belongs(latest))throw Error('ACTIVITY_NOT_SAVED');
     if(selectedWindow){
       var activityId=selectedWindow.activityId;
       var written=saved.activities?.find(item=>item.id===activityId);
       var visible=latest.activities?.find(item=>item.id===activityId);
       // General itinerary reads can project fields out of the admitted row.
       if(!saved.syncMutationId || latest.syncMutationId!==saved.syncMutationId || !written || !visible ||
          !['title','date','time','duration','scheduleMode'].every(key=>written[key]===visible[key]))
         throw Error('ACTIVITY_NOT_SAVED');
     } else if(dayNoteDate!==undefined){
       var text=draft.dayNotes[dayNoteDate];
       if(saved.dayNotes?.[dayNoteDate]!==text||latest.dayNotes?.[dayNoteDate]!==text)throw Error('ACTIVITY_NOT_SAVED');
     } else if(!fields.every(function(field){
       return JSON.stringify(saved[field])===JSON.stringify(latest[field]);
     }))throw Error('ACTIVITY_NOT_SAVED');
     trip=planCopy(latest);
     planBaseline=JSON.parse(JSON.stringify(latest));
     return onAccepted(changed);
   }
   var changed=true;
   var options={userId:planUserId,generation:planGeneration,itineraryCurrent:current};
   if(fields.length===1 && fields[0]==='activities')options.onActivitiesUnchanged=()=>{changed=false;};
   if(selectedWindow)options.selectedWindow=selectedWindow;
   if(dayNoteDate!==undefined)options.dayNoteDate=dayNoteDate;
   var admission=store.saveTripFields(draft,baseline,fields,options);
   if(!admission||typeof admission.then!=='function')return accept(admission);
   planWritePending=true;
   return Promise.resolve(admission).then(accept).finally(function(){
     planWritePending=false;
     if(!noteFlushActive && noteFlushRequested && noteDrafts.size)scheduleNoteSave();
   });
 }
 function save(onAccepted,onRejected){
   if(!arguments.length)return saveDayNotes();
   sortChronologically();
   var draft=planCopy(trip),revision=planRouteRevision,route=location.href;
   trip=planCopy(planBaseline);
   function rejected(){
     if(!planRetired&&samePlanAuthority()&&location.href===route&&planRouteRevision===revision){
       if(onRejected)onRejected();
       toast('השמירה לא הושלמה. אפשר לנסות שוב.');
     }
   }
   try{
     var result=persistPlan(draft,planBaseline,['activities','dayNotes','savedPlaces','planInitialized'],
       onAccepted||function(){});
     if(result&&typeof result.then==='function')result.catch(rejected);
   }catch(error){rejected();}
 }
var noteSaveTimer=0,noteDrafts=new Map(),noteFlushActive=false,noteFlushRequested=false;
function scheduleNoteSave(){clearTimeout(noteSaveTimer);noteSaveTimer=setTimeout(function(){noteSaveTimer=0;save()},450)}
function flushNoteSave(){clearTimeout(noteSaveTimer);noteSaveTimer=0;if(noteDrafts.size)save()}
function noteDraftCurrent(note){
  return !planRetired&&note.route===location.href&&note.revision===planRouteRevision&&samePlanAuthority();
}
function rememberDayNote(input){
  var date=input.dataset.noteDate,previous=noteDrafts.get(date);
  if(planRetired||!samePlanAuthority()||!dateOptions.some(day=>day.value===date))return;
  var baseline=previous&&noteDraftCurrent(previous)?previous.baseline:planBaseline;
  noteDrafts.set(date,{date:date,text:input.value,baseline:baseline,route:location.href,revision:planRouteRevision});
}
async function saveDayNotes(){
  if(noteFlushActive||planWritePending){noteFlushRequested=true;return;}
  noteFlushActive=true;noteFlushRequested=false;
  try{
    for(var [date,note] of Array.from(noteDrafts)){
      if(noteDrafts.get(date)!==note||!noteDraftCurrent(note))continue;
      var baseline=note.baseline,draft={...baseline,dayNotes:{...baseline.dayNotes,[date]:note.text}};
      try{
        await persistPlan(draft,baseline,['dayNotes'],function(){
          var newer=noteDrafts.get(date);
          if(newer===note)noteDrafts.delete(date);
          else if(newer&&noteDraftCurrent(newer)&&newer.baseline===baseline&&planBaseline.dayNotes?.[date]===note.text)
            newer.baseline=planBaseline;
        },()=>noteDraftCurrent(note),undefined,date);
      }catch(error){
        if(noteDraftCurrent(note))toast('ההערה לא נשמרה. הטיוטה נשארה זמינה לעריכה.');
      }
    }
  }finally{
    noteFlushActive=false;
    if(noteFlushRequested&&noteDrafts.size)scheduleNoteSave();
  }
}
document.addEventListener('travelmate:places-updated',function(){var latest=currentPlanTrip();if(!latest)return;trip.savedPlaces=latest.savedPlaces||[];render()})
function minutes(time){var parts=time.split(':').map(Number);return parts[0]*60+parts[1]}
function detectConflicts(items){var sorted=items.filter(function(item){var mode=scheduleMode(item);return mode!=='flexible'&&mode!=='window'&&typeof item.time==='string'&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(item.time)}).slice().sort(function(a,b){return String(a.time||'').localeCompare(String(b.time||''))}),conflicts={};for(var i=1;i<sorted.length;i++){if(minutes(sorted[i].time)<minutes(sorted[i-1].time)+Number(sorted[i-1].duration)){conflicts[sorted[i].id]=true;conflicts[sorted[i-1].id]=true}}return conflicts}
// This timeline can remain mounted behind the native Plan. Build its rows
// and counters from the same scoped read without replacing the edit baseline.
function timelineDisplay(){
  const scoped=trip.ownerId && planUserId ? planStore?.getRouteTrip?.(id,trip.ownerId,'schedule') : trip;
  const current=scoped && scoped.ownerId===trip.ownerId && String(scoped.id)===String(trip.id) &&
    scoped.cloudRevision===trip.cloudRevision && scoped.cloudUpdatedAt===trip.cloudUpdatedAt &&
    scoped.syncMutationId===trip.syncMutationId;
  function rows(name){
    if(!current || !Array.isArray(scoped[name]))return [];
    const seen=new Set(), repeated=new Set();
    for(const row of trip[name]||[]){
      if(row?.id==null)continue;
      const key=String(row.id).trim();
      if(seen.has(key))repeated.add(key);
      seen.add(key);
    }
    function matches(row,key,value){
      if(!Object.hasOwn(row,key))return true;
      const ref=row[key];
      return (typeof ref==='string'?!!ref.trim():Number.isSafeInteger(ref)) && String(ref)===String(value);
    }
    return scoped[name].filter((row,index)=>row && !row.deleted && !row.deletedAt && !row.deleted_at &&
      !row.deletePending && matches(row,'ownerId',trip.ownerId) && matches(row,'tripId',trip.id) &&
      trip[name]?.[index] && trip[name][index].id===row.id && trip[name][index].date===row.date &&
      (row.id==null || !repeated.has(String(row.id).trim())));
  }
  return {activities:rows('activities'),savedPlaces:rows('savedPlaces')};
}
// An update in a different tab may withdraw a row without a local render event.
// Only repaint changed row membership. Never rebase a retained draft here.
var renderedTimeline;
function timelineIdentity(display){
  return JSON.stringify([display.activities,display.savedPlaces].map(rows=>rows.map(row=>[row.id,row.date])));
}
window.addEventListener('storage',function(event){
  if(planRetired || !container.isConnected || !renderedTimeline ||
     event.key && event.key!=='travelmate-trips' && event.key!=='travelmate-trips-user:'+planUserId ||
     !samePlanAuthority())return;
  if(timelineIdentity(timelineDisplay())!==renderedTimeline)render();
});
function render(){if(planRetired||!samePlanAuthority())return;var display=timelineDisplay();
renderedTimeline=timelineIdentity(display);
var cards=container.querySelectorAll('.generated-day'),today=window.TravelMateToday?window.TravelMateToday.localDateKey(new Date()):'',activeTrip=Boolean(today&&window.TravelMateToday.phase(trip,today).name==='active');dateOptions.forEach(function(date,index){var card=cards[index];if(!card)return;var badge=card.querySelector('.badge'),content=card.querySelector('div'),heading=content.querySelector('.day-heading'),currentDay=activeTrip&&date.value===today;if(currentDay)collapsedDays[date.value]=false;card.dataset.dayDate=date.value;card.classList.toggle('day-collapsed',!!collapsedDays[date.value]);if(badge){badge.setAttribute('role','button');badge.setAttribute('tabindex','0');badge.setAttribute('aria-expanded',String(!collapsedDays[date.value]));badge.setAttribute('aria-label',(collapsedDays[date.value]?'פתיחת ':'סגירת ')+badge.textContent.trim());badge.dataset.toggleDay=date.value;if(!badge.querySelector('i'))badge.insertAdjacentHTML('beforeend','<i class="fa-solid fa-chevron-up" aria-hidden="true"></i>')}if(!heading){var original=content.querySelector('strong');heading=document.createElement('div');heading.className='day-heading';heading.innerHTML='<div><strong>'+escape(original.textContent)+'</strong><div class="day-summary"></div></div><button class="day-add" type="button" data-add-date="'+date.value+'" aria-label="הוספת פעילות ליום"><i class="fa-solid fa-plus"></i></button>';original.replaceWith(heading)}heading.dataset.toggleDay=date.value;heading.setAttribute('role','button');heading.setAttribute('tabindex','0');heading.setAttribute('aria-expanded',String(!collapsedDays[date.value]));var old=content.querySelector('.planned-activities');if(old)old.remove();var list=document.createElement('div');list.className='planned-activities day-timeline';var items=display.activities.filter(function(activity){return activity.date===date.value}).sort(function(a,b){return String(a.time||'').localeCompare(String(b.time||''))}),conflicts=detectConflicts(items);heading.querySelector('.day-summary').textContent=(items.length+display.savedPlaces.filter(function(place){return place.date===date.value}).length)+' פעילויות'+(Object.keys(conflicts).length?' · יש חפיפת שעות':'');items.forEach(function(activity){var row=document.createElement('article'),mode=scheduleMode(activity),windowText=mode==='window'&&activity.timeWindowStart&&activity.timeWindowEnd?activity.timeWindowStart+'–'+activity.timeWindowEnd:'',timeText=mode==='flexible'?'~'+String(activity.time||''):windowText||String(activity.time||''),hotelMap=activity.maps&&activity.linkedHotelId?'<a class="activity-hotel-link" href="'+escape(activity.maps)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-hotel"></i> '+escape(activity.locationName||'מלון')+' · פתיחה במפה</a>':'';row.className='planned-activity'+(activity.done?' done':'')+(conflicts[activity.id]?' conflict':'');row.dataset.activityId=activity.id;row.dataset.time=activity.time||'';row.innerHTML='<span class="activity-time">'+escape(timeText)+'</span><span class="activity-copy"><strong>'+escape(activity.title)+'</strong><small>'+escape(window.TravelMatePlaceLabels.category(activity.category,'פעילות'))+' · '+activity.duration+' דק׳'+(conflicts[activity.id]?' · חפיפה':'')+'</small><span class="activity-schedule-mode" data-schedule-mode="'+escape(mode)+'">'+escape(scheduleModeLabel(mode))+'</span>'+hotelMap+'</span><span class="activity-buttons"><button type="button" data-toggle-done title="סימון כהושלם"><i class="fa-solid fa-check"></i></button><button type="button" data-edit title="עריכה"><i class="fa-solid fa-pen"></i></button><button type="button" data-delete title="מחיקה"><i class="fa-solid fa-trash"></i></button></span>';list.appendChild(row)});content.appendChild(list);var note=content.querySelector('.day-note');if(!note){note=document.createElement('textarea');note.className='day-note';note.placeholder='הערות ליום הזה…';note.dataset.noteDate=date.value;content.appendChild(note)}var pendingNote=noteDrafts.get(date.value);note.value=pendingNote&&noteDraftCurrent(pendingNote)?pendingNote.text:trip.dayNotes[date.value]||''});var total=display.activities.length+display.savedPlaces.length,done=display.activities.filter(function(activity){return activity.done}).length+display.savedPlaces.filter(function(place){return place.done}).length,percent=total?Math.round(done/total*100):0;toolbar.querySelector('[data-planner-progress-label]').textContent='התקדמות: '+done+' מתוך '+total+' פעילויות';toolbar.querySelector('[data-planner-progress-bar]').style.width=percent+'%';document.dispatchEvent(new CustomEvent('travelmate:planner-rendered'));if(calendarModal&&!calendarModal.hidden)renderCalendar()}
function openComposer(date,activity){if(planWritePending)return;editingId=activity?activity.id:null;composer.classList.add('open');composer.elements.date.value=date||(activity&&activity.date)||preferredComposerDate();composer.elements.time.value=activity?activity.time:'10:00';composer.elements.title.value=activity?activity.title:'';composer.elements.category.value=activity?activity.category:'אטרקציה';composer.elements.duration.value=String(activity?activity.duration:60);composer.elements.scheduleMode.value=activity?(scheduleMode(activity)==='planned'?'fixed':scheduleMode(activity)):'flexible';composer.elements.travelMode.value=activity&&activity.travelMode||'auto';composer.elements.windowStart.value=activity&&activity.timeWindowStart||'';composer.elements.windowEnd.value=activity&&activity.timeWindowEnd||'';loadArrivalBuffer(composer,activity);syncScheduleFields(composer);setComposerDetails(Boolean(activity));composer.elements.title.focus()}
function toast(message){var node=document.createElement('div');node.className='planner-toast';node.textContent=message;document.body.appendChild(node);setTimeout(function(){node.remove()},2300)}
function calendarEvents(){return trip.activities.map(function(item){return{kind:'activity',id:item.id,date:item.date,time:item.time||'10:00',title:item.title,category:item.category||'פעילות',duration:Number(item.duration||60),scheduleMode:scheduleMode(item),done:!!item.done,source:item}}).concat((trip.savedPlaces||[]).map(function(item){return{kind:'place',id:item.id,date:item.date,time:item.time||'10:00',title:item.name,category:item.category||'מקום',duration:Number(item.duration||60),done:!!item.done,source:item}})).sort(function(a,b){return a.date.localeCompare(b.date)||a.time.localeCompare(b.time)})}
function ensureCalendar(){if(calendarModal)return;calendarModal=document.createElement('section');calendarModal.className='trip-calendar-backdrop';calendarModal.hidden=true;calendarModal.setAttribute('aria-label','יומן TravelMate');calendarModal.innerHTML='<div class="trip-calendar-dialog" role="dialog" aria-modal="true"><header><div><small>יומן פנימי · '+escape(trip.city)+'</small><h2>יומן TravelMate</h2><p>'+escape(trip.start)+' – '+escape(trip.end)+'</p></div><button type="button" data-calendar-close aria-label="סגירת היומן"><i class="fa-solid fa-xmark"></i></button></header><div class="trip-calendar-days" data-calendar-days></div><div class="trip-calendar-toolbar"><div><strong data-calendar-day-title></strong><span data-calendar-day-count></span></div><button type="button" data-calendar-add><i class="fa-solid fa-plus"></i> אירוע</button></div><div class="trip-calendar-agenda" data-calendar-agenda></div><form class="trip-calendar-editor" data-calendar-editor hidden><input type="hidden" name="kind"><input type="hidden" name="id"><label>תאריך<select name="date"></select></label><label>שעה<input name="time" type="time" required></label><label class="wide">שם האירוע<input name="title" required maxlength="160"></label><label>סוג<input name="category" maxlength="60"></label><label>משך<select name="duration"><option value="30">30 דקות</option><option value="60">שעה</option><option value="90">שעה וחצי</option><option value="120">שעתיים</option><option value="180">3 שעות</option></select></label><label>אופי תזמון<select name="scheduleMode"><option value="flexible">גמיש</option><option value="window">חלון זמן</option><option value="fixed">שעה קבועה</option></select></label><label class="planner-arrival-buffer" data-arrival-buffer hidden>להגיע לפני<select name="arrivalBufferMinutes"><option value="0">0 דקות</option><option value="5">5 דקות</option><option value="10" selected>10 דקות</option><option value="15">15 דקות</option><option value="20">20 דקות</option><option value="30">30 דקות</option><option value="45">45 דקות</option></select></label><label data-calendar-travel-mode>\u05d0\u05d5\u05e4\u05df \u05d4\u05d2\u05e2\u05d4<select name="travelMode"><option value="auto">\u05d0\u05d5\u05e4\u05df \u05d4\u05d2\u05e2\u05d4 · \u05d0\u05d5\u05d8\u05d5\u05de\u05d8\u05d9</option><option value="walk">\u05d4\u05dc\u05d9\u05db\u05d4</option><option value="bike">\u05d0\u05d5\u05e4\u05e0\u05d9\u05d9\u05dd</option><option value="drive">\u05e8\u05db\u05d1</option><option value="taxi">\u05de\u05d5\u05e0\u05d9\u05ea</option><option value="transit">\u05ea\u05d7\u05d1\u05d5\u05e8\u05d4 \u05e6\u05d9\u05d1\u05d5\u05e8\u05d9\u05ea</option><option value="metro">\u05de\u05d8\u05e8\u05d5</option><option value="rail">\u05e8\u05db\u05d1\u05ea</option></select></label><label data-calendar-window-start hidden>תחילת חלון<input name="windowStart" type="time"></label><label data-calendar-window-end hidden>סיום חלון<input name="windowEnd" type="time"></label><div class="wide trip-calendar-editor-actions"><button type="button" data-calendar-cancel>ביטול</button><button type="submit" class="primary">שמירה ביומן</button></div></form><footer><span><i class="fa-solid fa-cloud-arrow-up"></i> השינויים נשמרים ומסתנכרנים עם הטיול</span><button type="button" data-calendar-export><i class="fa-solid fa-file-export"></i> ייצוא לקובץ</button></footer></div>';document.body.appendChild(calendarModal);dateOptions.forEach(function(date){var option=document.createElement('option');option.value=date.value;option.textContent=date.label;calendarModal.querySelector('[data-calendar-editor] [name="date"]').appendChild(option)});calendarModal.querySelector('[data-calendar-close]').onclick=closeCalendar;calendarModal.querySelector('[data-calendar-cancel]').onclick=function(){calendarModal.querySelector('[data-calendar-editor]').hidden=true;calendarEditing=null};calendarModal.querySelector('[data-calendar-add]').onclick=function(){openCalendarEditor()};calendarModal.querySelector('[data-calendar-export]').onclick=function(){toolbar.querySelector('[data-export-calendar]').click()};calendarModal.querySelector('[data-calendar-days]').onclick=function(event){var button=event.target.closest('[data-calendar-date]');if(!button)return;calendarDate=button.dataset.calendarDate;calendarModal.querySelector('[data-calendar-editor]').hidden=true;renderCalendar()};calendarModal.querySelector('[data-calendar-agenda]').onclick=function(event){var row=event.target.closest('[data-calendar-event]');if(!row)return;var item=calendarEvents().find(function(entry){return entry.kind===row.dataset.kind&&entry.id===row.dataset.id});if(!item)return;if(event.target.closest('[data-calendar-done]')){if(planWritePending)return;var done=item.source.done=!item.source.done;save(function(){render();toast(done?'סומן כהושלם':'הוחזר למתוכנן')});return}if(event.target.closest('[data-calendar-edit]')){openCalendarEditor(item);return}if(event.target.closest('[data-calendar-delete]')&&!planWritePending&&confirm('למחוק את האירוע מהטיול?')){if(item.kind==='activity')trip.activities=trip.activities.filter(function(entry){return entry.id!==item.id});else trip.savedPlaces=(trip.savedPlaces||[]).filter(function(entry){return entry.id!==item.id});save(function(){render();toast('האירוע נמחק מהיומן')})}};calendarModal.querySelector('[data-calendar-editor] [name="scheduleMode"]').addEventListener('change',function(){var form=calendarModal.querySelector('[data-calendar-editor]'),windowMode=form.elements.scheduleMode.value==='window';syncArrivalBuffer(form);form.querySelector('[data-calendar-window-start]').hidden=!windowMode;form.querySelector('[data-calendar-window-end]').hidden=!windowMode;form.elements.windowStart.required=windowMode;form.elements.windowEnd.required=windowMode});calendarModal.querySelector('[data-calendar-editor]').onsubmit=function(event){event.preventDefault();if(planWritePending)return;var form=event.target,kind=form.elements.kind.value,id=form.elements.id.value,source;if(kind==='place')source=(trip.savedPlaces||[]).find(function(item){return item.id===id});else source=trip.activities.find(function(item){return item.id===id});if(!source){source=makeActivity(form.elements.date.value,form.elements.time.value,form.elements.title.value.trim(),form.elements.category.value.trim()||'פעילות',form.elements.duration.value,form.elements.scheduleMode.value,form.elements.windowStart.value,form.elements.windowEnd.value,form.elements.travelMode.value,form.elements.arrivalBufferMinutes.value);trip.activities.push(source)}else{source.date=form.elements.date.value;source.time=form.elements.time.value;if(kind==='place')source.name=form.elements.title.value.trim();else source.title=form.elements.title.value.trim();source.category=form.elements.category.value.trim()||source.category;source.duration=Number(form.elements.duration.value);if(kind==='activity'){applyScheduleFields(source,form);applyTravelFields(source,form)}}var savedDate=source.date;save(function(){calendarDate=savedDate;form.hidden=true;calendarEditing=null;render();toast('האירוע עודכן ביומן')});}}
function openCalendarEditor(item){ensureCalendar();var form=calendarModal.querySelector('[data-calendar-editor]');calendarEditing=item||null;form.elements.kind.value=item?item.kind:'activity';form.elements.id.value=item?item.id:'';form.elements.date.value=item?item.date:calendarDate;form.elements.time.value=item?item.time:'10:00';form.elements.title.value=item?item.title:'';form.elements.category.value=item?item.category:'פעילות';form.elements.duration.value=String(item?item.duration:60);var source=item&&item.source||null,isActivity=!item||item.kind==='activity',mode=source?(scheduleMode(source)==='planned'?'fixed':scheduleMode(source)):'flexible',modeLabel=form.elements.scheduleMode.closest('label');form.elements.scheduleMode.value=mode;if(modeLabel)modeLabel.hidden=!isActivity;loadArrivalBuffer(form,source);var travelLabel=form.querySelector('[data-calendar-travel-mode]');form.elements.travelMode.value=source&&source.travelMode||'auto';if(travelLabel)travelLabel.hidden=!isActivity;form.elements.windowStart.value=source&&source.timeWindowStart||'';form.elements.windowEnd.value=source&&source.timeWindowEnd||'';var windowMode=isActivity&&mode==='window';form.querySelector('[data-calendar-window-start]').hidden=!windowMode;form.querySelector('[data-calendar-window-end]').hidden=!windowMode;form.elements.windowStart.required=windowMode;form.elements.windowEnd.required=windowMode;form.hidden=false;form.elements.title.focus();form.scrollIntoView({behavior:'smooth',block:'nearest'})}
function renderCalendar(){if(!calendarModal)return;var events=calendarEvents(),daysHost=calendarModal.querySelector('[data-calendar-days]');daysHost.innerHTML=dateOptions.map(function(date){var parsed=new Date(date.value+'T12:00:00'),count=events.filter(function(item){return item.date===date.value}).length;return'<button type="button" data-calendar-date="'+date.value+'" class="'+(date.value===calendarDate?'active':'')+'"><small>'+new Intl.DateTimeFormat('he-IL',{weekday:'short'}).format(parsed)+'</small><strong>'+parsed.getDate()+'</strong><span>'+new Intl.DateTimeFormat('he-IL',{month:'short'}).format(parsed)+'</span><i>'+count+'</i></button>'}).join('');var selected=new Date(calendarDate+'T12:00:00'),dayEvents=events.filter(function(item){return item.date===calendarDate});calendarModal.querySelector('[data-calendar-day-title]').textContent=new Intl.DateTimeFormat('he-IL',{weekday:'long',day:'numeric',month:'long'}).format(selected);calendarModal.querySelector('[data-calendar-day-count]').textContent=dayEvents.length+' אירועים';calendarModal.querySelector('[data-calendar-agenda]').innerHTML=dayEvents.length?dayEvents.map(function(item){return'<article data-calendar-event data-kind="'+item.kind+'" data-id="'+escape(item.id)+'" class="'+(item.done?'done':'')+'"><time>'+escape(item.time)+'</time><div><span>'+escape(item.category)+(item.kind==='place'?' · מקום שמור':'')+'</span><strong>'+escape(item.title)+'</strong><small>'+item.duration+' דקות'+(item.kind==='activity'?' · '+escape(scheduleModeLabel(item.scheduleMode)):'')+'</small></div><div class="trip-calendar-event-actions"><button type="button" data-calendar-done title="השלמה"><i class="fa-solid fa-check"></i></button><button type="button" data-calendar-edit title="עריכה"><i class="fa-solid fa-pen"></i></button><button type="button" data-calendar-delete title="מחיקה"><i class="fa-solid fa-trash"></i></button></div></article>'}).join(''):'<div class="trip-calendar-empty"><i class="fa-regular fa-calendar-plus"></i><strong>אין אירועים ביום הזה</strong><button type="button" data-calendar-add-empty>הוספת אירוע</button></div>';var emptyAdd=calendarModal.querySelector('[data-calendar-add-empty]');if(emptyAdd)emptyAdd.onclick=function(){openCalendarEditor()}}
function openCalendar(){ensureCalendar();calendarModal.hidden=false;document.body.classList.add('trip-calendar-open');renderCalendar();if(window.TravelMateHistory)window.TravelMateHistory.pushOverlay('calendar',function(){closeCalendar(true)});else if(!(history.state&&history.state.travelMateOverlay==='calendar'))history.pushState(Object.assign({},history.state||{},{travelMateTrip:true,travelMateOverlay:'calendar'}),'',location.href)}
function closeCalendar(fromHistory){if(!calendarModal||calendarModal.hidden)return;calendarModal.hidden=true;document.body.classList.remove('trip-calendar-open');calendarEditing=null;if(!fromHistory&&window.TravelMateHistory)window.TravelMateHistory.closeOverlay('calendar');else if(!fromHistory&&history.state&&history.state.travelMateOverlay==='calendar')history.back()}
if(!window.TravelMateHistory)window.addEventListener('popstate',function(){if(calendarModal&&!calendarModal.hidden&&!(history.state&&history.state.travelMateOverlay==='calendar'))closeCalendar(true)});
toolbar.querySelector('[data-open-trip-calendar]').addEventListener('click',openCalendar);
toolbar.querySelector('[data-new-activity]').addEventListener('click',function(){openComposer(preferredComposerDate())});function toggleDay(date){collapsedDays[date]=!collapsedDays[date];render()}container.addEventListener('click',function(event){var add=event.target.closest('[data-add-date]');if(add){openComposer(add.dataset.addDate);return}var toggle=event.target.closest('[data-toggle-day]');if(toggle){toggleDay(toggle.dataset.toggleDay);return}var row=event.target.closest('[data-activity-id]');if(!row)return;var activity=trip.activities.find(function(item){return item.id===row.dataset.activityId});if(!activity)return;if(event.target.closest('[data-toggle-done]')&&!planWritePending){activity.done=!activity.done;save(render)}if(event.target.closest('[data-edit]'))openComposer(activity.date,activity);if(event.target.closest('[data-delete]')&&!planWritePending){trip.activities=trip.activities.filter(function(item){return item.id!==activity.id});save(function(){render();toast('הפעילות נמחקה')})}});container.addEventListener('keydown',function(event){var toggle=event.target.closest('[data-toggle-day]');if(toggle&&event.target===toggle&&(event.key==='Enter'||event.key===' ')){event.preventDefault();toggleDay(toggle.dataset.toggleDay)}});container.addEventListener('input',function(event){if(event.target.matches('[data-note-date]')){rememberDayNote(event.target);scheduleNoteSave()}});
container.addEventListener('focusout',function(event){if(event.target.matches('[data-note-date]'))flushNoteSave()});
window.addEventListener('pagehide',flushNoteSave);
composer.addEventListener('submit',function(event){event.preventDefault();if(planWritePending)return;if(composer.elements.scheduleMode.value==='window'&&composer.elements.windowStart.value&&composer.elements.windowEnd.value&&composer.elements.windowEnd.value<=composer.elements.windowStart.value){toast('סיום חלון הזמן חייב להיות אחרי תחילתו');composer.elements.windowEnd.focus();return}if(editingId){var activity=trip.activities.find(function(item){return item.id===editingId});activity.date=composer.elements.date.value;activity.time=composer.elements.time.value;activity.title=composer.elements.title.value.trim();activity.category=composer.elements.category.value;activity.duration=Number(composer.elements.duration.value);applyScheduleFields(activity,composer);applyTravelFields(activity,composer)}else{trip.activities.push(makeActivity(composer.elements.date.value,composer.elements.time.value,composer.elements.title.value.trim(),composer.elements.category.value,composer.elements.duration.value,composer.elements.scheduleMode.value,composer.elements.windowStart.value,composer.elements.windowEnd.value,composer.elements.travelMode.value,composer.elements.arrivalBufferMinutes.value))}save(function(){composer.reset();composer.elements.time.value='10:00';composer.elements.scheduleMode.value='flexible';composer.elements.travelMode.value='auto';syncScheduleFields(composer);setComposerDetails(false);composer.classList.remove('open');editingId=null;render();toast('הפעילות נוספה לתוכנית')});});
toolbar.querySelector('[data-clear-plan]').addEventListener('click',function(){if(planWritePending)return;var total=trip.activities.length+(trip.savedPlaces||[]).length;if(!total){toast('אין פעילויות למחיקה');return}if(!window.confirm('האם למחוק את כל הפעילויות והמקומות ששובצו בטיול? הפעולה אינה ניתנת לביטול.'))return;trip.activities=[];trip.savedPlaces=[];trip.dayNotes={};trip.planInitialized=true;save(function(){render();window.TravelMateEvents.emit(window.TravelMateEvents.names.placesUpdated,{tripId:trip.id,ownerId:trip.ownerId,cleared:true,action:'cleared',source:'planner'});toast('כל הפעילויות נמחקו. אפשר לבנות את הטיול מחדש')});});
toolbar.querySelector('[data-smart-build]').addEventListener('click',function(){if(planWritePending)return;var additions=0;dateOptions.forEach(function(date,index){var count=trip.activities.filter(function(item){return item.date===date.value}).length;for(var slot=count;slot<3;slot++){var template=templates[(index+slot)%templates.length];trip.activities.push(makeActivity(date.value,template[0],template[1],template[2],template[3]));additions++}});save(function(){render();toast(additions?'נוספו '+additions+' הצעות חכמות':'כל הימים כבר מלאים')});});toolbar.querySelector('[data-export-calendar]').addEventListener('click',async function(){
  var exporter=window.TravelMateCalendarExport,ui=window.TravelMateCalendarExportUI;if(!exporter||!ui)return;
  var exportAccount=String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user'))||''),exportTrip=JSON.parse(JSON.stringify(trip));
  var events=(await Promise.all((trip.activities||[]).concat(trip.savedPlaces||[]).map(function(record){return exporter.deriveEvent(exportTrip,record)}))).filter(Boolean);
  if(exportAccount!==String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user'))||''))return;
  if(!events.length){toast('אין פעילויות עם תאריך ושעה מדויקים לייצוא');return}
  if(!confirm(exporter.timeCopy+'\nמיוצאות רק פעילויות עם שעה מדויקת, ללא הערות ומסמכים.'))return;
  ui.download(events);toast('קובץ ICS מוכן. יש לבדוק את אזור הזמן ביומן לפני ייבוא')
});document.addEventListener('travelmate:activities-updated',function(){var fresh=currentPlanTrip();if(fresh){trip=planCopy(fresh);planBaseline=JSON.parse(JSON.stringify(fresh))}render()});window.addEventListener('travelmate:canonical-trip-replaced',function(event){var detail=event.detail||{},fresh=window.TravelMateTripStore.getTrip(trip.id,trip.ownerId);if(planUserId!==String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user'))||'')||detail.userId&&String(detail.userId)!==planUserId||!fresh||String(fresh.ownerId||'')!==String(trip.ownerId||''))return;trip=planCopy(fresh);planBaseline=JSON.parse(JSON.stringify(fresh));render()});window.TravelMatePlanner={openDay:function(date){
  if(planRetired||!samePlanAuthority())return false;
  if(!dateOptions.some(function(item){return item.value===date}))return false;
  var dayCard=container.querySelector('.generated-day[data-day-date="'+date+'"]');
  if(dayCard)dayCard.dataset.planExplicitOpen='true';
  if(collapsedDays[date]){collapsedDays[date]=false;render()}
  return true
},
invalidate:invalidatePlanner,activate:activatePlanner,loadArrivalBuffer,syncArrivalBuffer,
context:function(){if(planRetired||!samePlanAuthority())return null;var current=window.TravelMateTripStore.getTrip(trip.id,trip.ownerId),source=window.TravelMateNext25Source&&window.TravelMateNext25Source.snapshot();if(!current||String(current.ownerId||'')!==String(trip.ownerId||''))return null;return {trip:JSON.parse(JSON.stringify(current)),userId:planUserId,generation:planGeneration,epoch:source?source.epoch:null};},
setActivityDone:function(context,id,done,view){return commitActivityMetadata(context,id,{done:!!done},view);},
setActivityNote:function(context,id,note,view){return commitActivityMetadata(context,id,{notes:note},view);},
commitActivity:function(context,activityId,fields,view,selectedWindow,draftActivityId){
  var now=this.context();
  if(!context||!now||context.userId!==now.userId||context.generation!==now.generation||context.epoch!==now.epoch||context.trip.id!==now.trip.id)throw Error('ACTIVITY_CONTEXT_CHANGED');
  var result=buildActivity(JSON.parse(JSON.stringify(context.trip)),activityId,fields,now);
  if(selectedWindow){
    if(activityId!=null || !selectedWindow.activityId)throw Error('FREE_TIME_CHANGED');
    result.id=result.trip.activities.at(-1).id=selectedWindow.activityId;
  } else if(draftActivityId && activityId==null) {
    result.id=result.trip.activities.at(-1).id=draftActivityId;
  }
  return persistPlan(result.trip,context.trip,['activities'],function(changed){
    render();
    if(changed)window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:context.trip.id,activityId:result.id,action:activityId==null?'created':'updated'});
    return result.id;
  },view?.current,selectedWindow);
}
};sortChronologically();render();document.dispatchEvent(new CustomEvent('travelmate:planner-ready'))
}
var pendingActivation = null;
 function activePlan() {
   return (document.body.dataset.tripView || new URLSearchParams(location.search).get('view') || location.hash?.slice(1)) === 'plan';
 }
 function invalidateActivation() { pendingActivation = null; }
 function actor(service) {
   return String((service?.currentUserId ? service.currentUserId() : localStorage.getItem('travelmate-active-user')) || '');
 }
 function start() {
   if (!activePlan()) { invalidateActivation(); return; }
   var container = document.querySelector('[data-generated-days]');
   var store = window.TravelMateTripStore, service = window.TravelMateCloud;
   var route = location.href, params = new URLSearchParams(location.search);
   var id = params.get('id'), owner = params.get('owner');
   if (!container || container.dataset.enhanced || !id || owner === '' || !store?.getRouteTrip) return;
   var userId = actor(service), generation = service?.currentIdentityGeneration?.();
   var readiness = window.travelMateTripReady;
   if (pendingActivation && pendingActivation.route === route && pendingActivation.readiness === readiness &&
       pendingActivation.store === store && pendingActivation.service === service &&
       pendingActivation.userId === userId && pendingActivation.generation === generation &&
       pendingActivation.container === container) return;

   var initial = store.getRouteTrip(id, owner);
   var attempt = {route, readiness, store, service, userId, generation, container};
   pendingActivation = attempt;
   Promise.resolve(readiness).then(function () {
     if (pendingActivation !== attempt || !activePlan() || location.href !== route ||
         window.travelMateTripReady !== readiness || window.TravelMateTripStore !== store ||
         window.TravelMateCloud !== service || actor(service) !== userId ||
         service?.currentIdentityGeneration?.() !== generation ||
         document.querySelector('[data-generated-days]') !== container || container.dataset.enhanced) return;
     var fresh = store.getRouteTrip(id, owner);
     if (fresh && (!initial || String(fresh.ownerId || '') === String(initial.ownerId || ''))) init(null, fresh);
   }).catch(function (error) {
     if (pendingActivation === attempt) console.error('TravelMate planner startup failed', error);
   }).finally(function () {
     if (pendingActivation === attempt) invalidateActivation();
   });
 }
 window.addEventListener('travelmate:viewchange', start);
 window.addEventListener('travelmate:account-context-changed', invalidateActivation);
 window.addEventListener('storage', function (event) {
   if (!event.key || event.key === 'travelmate-active-user') invalidateActivation();
 });
 window.addEventListener('popstate', function () { invalidateActivation(); start(); });
 window.addEventListener('pagehide', invalidateActivation);
 window.addEventListener('pageshow', function (event) { if (event.persisted) start(); });
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();

(function installCalendarActivityDetails(){
  if(!/\/trip\//.test(location.pathname.replace(/\\/g,'/')))return;
  var openPastDays={};
  function tripData(){
    var params = new URLSearchParams(location.search);
    return window.TravelMateTripStore?.getRouteTrip?.(params.get('id'), params.get('owner')) || null;
  }
  function escapeHtml(value){return String(value||'').replace(/[&<>"']/g,function(char){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]})}
  function safeUrl(value){try{var url=new URL(String(value||''),location.href);return/^https?:$/.test(url.protocol)?url.href:''}catch(error){return''}}
  function eventRecord(row,trip){
    var list=row.dataset.kind==='place'?(trip.savedPlaces||[]):(trip.activities||[]);
    return list.find(function(item){return String(item.id)===String(row.dataset.id)})
  }
  function destination(record,trip){
    if(record&&Number.isFinite(Number(record.lat))&&Number.isFinite(Number(record.lon)))return Number(record.lat)+','+Number(record.lon);
    return[record&&(record.name||record.title),trip.city,trip.country].filter(Boolean).join(', ');
  }
  function enhanceCalendar(){
    var modal=document.querySelector('.trip-calendar-backdrop:not([hidden])'),trip=tripData();
    if(!modal||!trip)return;
    modal.querySelectorAll('[data-calendar-event]').forEach(function(row){
      if(row.dataset.fullDetails==='true')return;
      var record=eventRecord(row,trip);if(!record)return;
      row.dataset.fullDetails='true';
      var actions=row.querySelector('.trip-calendar-event-actions');
      var expand=document.createElement('button');expand.type='button';expand.dataset.calendarExpand='';expand.title='\u05db\u05dc \u05d4\u05e4\u05e8\u05d8\u05d9\u05dd';expand.innerHTML='<i class="fa-solid fa-chevron-down"></i>';
      actions.insertBefore(expand,actions.firstChild);
      var target=destination(record,trip),maps='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(target),shareText='\ud83d\udccd '+(record.name||record.title||'\u05de\u05e7\u05d5\u05dd')+'\n'+[record.address,trip.city,trip.country].filter(Boolean).join(', ')+'\n'+maps;
      var official=safeUrl(record.website||record.officialUrl),ratings=safeUrl(record.ratingsUrl||record.googleMapsUrl);
      var details=document.createElement('div');details.className='trip-calendar-event-details';
      details.innerHTML=(record.image?'<img src="'+escapeHtml(record.image)+'" alt="">':'')+'<div class="trip-calendar-event-info">'+
        (record.address?'<p><i class="fa-solid fa-location-dot"></i> '+escapeHtml(record.address)+'</p>':'')+
        (record.description||record.note?'<p>'+escapeHtml(record.description||record.note)+'</p>':'')+
        '<nav><a href="'+maps+'" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> \u05d0\u05d9\u05da \u05de\u05d2\u05d9\u05e2\u05d9\u05dd</a>'+
        '<a href="https://wa.me/?text='+encodeURIComponent(shareText)+'" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> \u05e9\u05d9\u05ea\u05d5\u05e3 \u05de\u05e7\u05d5\u05dd</a>'+
        (official?'<a href="'+escapeHtml(official)+'" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> \u05d0\u05ea\u05e8 \u05e8\u05e9\u05de\u05d9</a>':'')+
        (ratings?'<a href="'+escapeHtml(ratings)+'" target="_blank" rel="noopener"><i class="fa-solid fa-star"></i> \u05e6\u05d9\u05d5\u05e0\u05d9\u05dd</a>':'')+
        '<button type="button" data-calendar-edit-proxy><i class="fa-solid fa-pen"></i> \u05e2\u05e8\u05d9\u05db\u05d4 \u05de\u05dc\u05d0\u05d4</button></nav></div>';
      row.appendChild(details)
    })
  }
  function enhancePastDays(){
    var container=document.querySelector('[data-generated-days]'),trip=tripData();if(!container||!trip||!window.TravelMateToday)return;
    var today=window.TravelMateToday.localDateKey(new Date()),active=window.TravelMateToday.phase(trip,today).name==='active';
    var parts=String(trip.start||'').split('-').map(Number),cards=[].slice.call(container.querySelectorAll('.generated-day')),past=[];
    cards.forEach(function(card,index){
      var localDate=new Date(parts[0],parts[1]-1,parts[2]+index,12),value=window.TravelMateToday.localDateKey(localDate),current=active&&value===today,isPast=!current&&value<today;
      card.dataset.tripDate=value;card.classList.toggle('current-trip-day',current);if(current)card.setAttribute('aria-current','date');else card.removeAttribute('aria-current');
      card.classList.toggle('past-trip-day',isPast);card.classList.toggle('past-trip-day-open',isPast&&!!openPastDays[value]);if(isPast)past.push({date:value,index:index,card:card})
    });
    var strip=container.parentNode.querySelector('[data-past-days-strip]');
    if(!strip){strip=document.createElement('section');strip.className='past-days-strip';strip.dataset.pastDaysStrip='';container.parentNode.insertBefore(strip,container)}
    strip.hidden=!past.length;
    var nextStripHtml=past.length?'<span><i class="fa-solid fa-clock-rotate-left"></i> \u05d9\u05de\u05d9\u05dd \u05e9\u05e2\u05d1\u05e8\u05d5</span><div>'+past.map(function(day){return'<button type="button" data-open-past-day="'+day.date+'" class="'+(openPastDays[day.date]?'active':'')+'">\u05d9\u05d5\u05dd '+(day.index+1)+' <small>'+new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'short'}).format(new Date(day.date+'T12:00:00'))+'</small></button>'}).join('')+'</div>':'';
    var stripSignature=past.map(function(day){return day.date+':'+(openPastDays[day.date]?'1':'0')}).join('|');
    if(strip.dataset.renderSignature!==stripSignature){strip.innerHTML=nextStripHtml;strip.dataset.renderSignature=stripSignature}
    strip.onclick=function(event){var button=event.target.closest('[data-open-past-day]');if(!button)return;openPastDays[button.dataset.openPastDay]=!openPastDays[button.dataset.openPastDay];enhancePastDays();if(openPastDays[button.dataset.openPastDay]){var card=container.querySelector('[data-trip-date="'+button.dataset.openPastDay+'"]');card&&card.scrollIntoView({behavior:'smooth',block:'start'})}}
  }
  document.addEventListener('click',function(event){
    var expand=event.target.closest('[data-calendar-expand]');if(expand){var row=expand.closest('[data-calendar-event]');row.classList.toggle('expanded');expand.querySelector('i').className=row.classList.contains('expanded')?'fa-solid fa-chevron-up':'fa-solid fa-chevron-down';return}
    var proxy=event.target.closest('[data-calendar-edit-proxy]');if(proxy){var row=proxy.closest('[data-calendar-event]'),edit=row&&row.querySelector('[data-calendar-edit]');edit&&edit.click()}
  });
  var enhancementFrame=0,observedEnhancementRoots=[];
  function observeEnhancementRoot(root){if(!root||observedEnhancementRoots.indexOf(root)>=0)return;observer.observe(root,{childList:true,subtree:true});observedEnhancementRoots.push(root)}
  function observePlannerRoots(){observeEnhancementRoot(document.querySelector('#plan')||document.querySelector('[data-generated-days]'));observeEnhancementRoot(document.querySelector('.trip-calendar-backdrop'))}
  function scheduleEnhancements(){if(enhancementFrame)return;enhancementFrame=requestAnimationFrame(function(){enhancementFrame=0;observePlannerRoots();enhanceCalendar();enhancePastDays()})}
  var observer=new MutationObserver(scheduleEnhancements);
  var started = false;
  function start() {
    if (started || !document.querySelector('[data-generated-days]')?.dataset.enhanced) return;
    started = true;
    document.removeEventListener('travelmate:planner-ready', start);
    observePlannerRoots();enhanceCalendar();enhancePastDays();
    document.addEventListener('travelmate:planner-rendered',scheduleEnhancements);
    document.addEventListener('click',function(event){if(event.target.closest('[data-open-trip-calendar],.trip-calendar-backdrop'))scheduleEnhancements()});
  }
  document.addEventListener('travelmate:planner-ready', start);
  start();
})();
