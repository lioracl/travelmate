(function(){
 'use strict';if(document.body.dataset.screenId!=='06')return;
 var active=null,planHeaderRelease=null,planHeaderSync=null;
 function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
 function attached(a,n){return active===a&&!a.controller.signal.aborted&&a.root.isConnected&&n.isConnected;}
 function live(a,n){return attached(a,n)&&current(a.context);}
 function listen(a,n,type,fn,capture){n.addEventListener(type,e=>{if(live(a,n))fn(e);},{signal:a.controller.signal,capture:!!capture});}
 function btn(text,fn,cls,a){var n=el('button',cls||'',text);n.type='button';if(a)listen(a,n,'click',fn);else n.addEventListener('click',fn);return n;}
 function icon(name){var n=el('i','fa-solid fa-'+name);n.setAttribute('aria-hidden','true');return n;}
 function routeInfo(trip,item,visible){
  var owner=window.TravelMateTripContext,mode=owner?.normalizeTravelMode(item.travelMode||item.transportMode),label=mode?owner.travelModeLabel(mode):'אופן הגעה לא נבחר';
  var entries=owner?.recordsForDate(trip,item.date)||[],ordered=entries.filter(e=>/^([01]\d|2[0-3]):[0-5]\d$/.test(e.record.time||'')).sort((a,b)=>a.record.time.localeCompare(b.record.time)),index=ordered.findIndex(e=>e.kind==='activity'&&String(e.record.id)===String(item.id));
  // Do not bridge over a malformed or contested route endpoint or disclose its label.
  function admitted(entry){
   if(!entry || (typeof entry.record.id!=='string' && !Number.isSafeInteger(entry.record.id)))return false;
   var rows=entry.kind==='activity'?trip.activities:trip.savedPlaces;
   var record=uniquePlanRecord(rows,entry.record.id);
   return record===entry.record && belongsToPlan(record,trip) && (!visible || visible.has(record));
  }
  var preceding=index>0?ordered[index-1]:null;
  var previous=admitted(ordered[index])&&admitted(preceding)?preceding.record:null,
   estimate=previous&&owner?.estimateTravelMinutes(previous,item);
  return {mode:label,from:previous&&(previous.title||previous.name),duration:estimate?estimate.minutes+' דק׳ · '+(estimate.source==='manual'?'זמן דרך שהוזן':'אומדן דרך, לא מסלול חי'):'זמן הדרך לא זמין'};
 }
 function photo(value){try{var u=new URL(value,location.href);return u.protocol==='https:'?'url('+JSON.stringify(u.href)+')':'';}catch(error){return '';}}
 function context(){return window.TravelMatePlanner&&window.TravelMatePlanner.context();}
 function sameProjection(c,now){return now&&now.trip.id===c.trip.id&&now.userId===c.userId&&now.generation===c.generation&&now.epoch===c.epoch;}
 function current(c){return sameProjection(c,context());}
 async function refreshActivityOwner(scope,stillCurrent){
  const cloud=window.TravelMateCloud, baseline=scope.trip;
  if(!cloud?.refreshOwnedItineraryProjection || baseline.cloudRevision==null || baseline.ownerId!==scope.userId)return scope;
  const lease=cloud.currentSessionLease?.(), route=location.href;
  function admitted(){
   const latest=cloud.currentSessionLease?.();
   return Boolean(lease?.lineage && lease.actor===scope.userId && lease.generation===scope.generation &&
     latest?.actor===lease.actor && latest.generation===lease.generation && latest.lineage===lease.lineage &&
     window.TravelMateCloud===cloud && route===location.href && current(scope) && stillCurrent());
  }
  if(!admitted())throw Error('ACTIVITY_CONTEXT_CHANGED');
  const head=context()?.trip;
  // A pending move can be acknowledged while the editor is open. Only that exact
  // acknowledgment permits the retained draft to advance on an explicit retry.
  const acknowledged=baseline.syncMutationId && baseline.syncSmartUndo?.operationId &&
   head?.ownerId===scope.userId && head.cloudRevision===baseline.cloudRevision+1;
  if(!await cloud.refreshOwnedItineraryProjection(acknowledged?head:baseline,admitted,true) || !admitted())throw Error('ITINERARY_AUTHORITY_UNAVAILABLE');
  const latest=context();
  if(acknowledged && cloud.isAcknowledgedSmartMove?.(baseline,latest.trip))return latest;
  if(latest.trip.ownerId!==baseline.ownerId || latest.trip.cloudRevision!==baseline.cloudRevision ||
     latest.trip.cloudUpdatedAt!==baseline.cloudUpdatedAt)throw Error('REBASE_REQUIRED');
  return latest;
 }
 function retire(restore,keepHistory){if(!active)return;var a=active;active=null;if(a.releaseDiscard)a.releaseDiscard();a.releaseHeader?.();a.controller.abort();a.root.remove();if(a.dock&&a.parent)a.parent.insertBefore(a.dock,a.next&&a.next.isConnected?a.next:null);if(!keepHistory&&window.TravelMateHistory)window.TravelMateHistory.closeOverlay('wave-activity');planHeaderSync?.();if(restore!==false){var target=a.trigger?.isConnected?a.trigger:a.trigger?.hasAttribute('data-wave-plan-calendar')?document.querySelector('[data-wave-plan-calendar]'):[...document.querySelectorAll('.v121-plan-row')].find(n=>n.dataset.waveActivityId===String(a.returnActivityId))?.querySelector('[data-wave-activity-open]');if(!target && a.trigger?.hasAttribute('data-wave-plan-export'))target=document.querySelector('[data-wave-plan-export]');
   if(a.trigger?.hasAttribute('data-plan-day-activity') && !a.trigger.isConnected){
    const summary=document.querySelector('[data-plan-day-summary]');
    const match=summary?.querySelector('[data-plan-summary-focus="'+CSS.escape(a.trigger.dataset.planSummaryFocus)+'"]');
    target=match || summary?.querySelector('summary') || target;
   }
   if(!target && a.trigger?.hasAttribute('data-wave-plan-free-time')){
    target=document.querySelector('[data-wave-plan-free-time]');
    if(target)target.closest('details').open=true;
   }
   if(!target && a.trigger?.matches?.('.v121-plan-menu summary'))target=document.querySelector('.v121-plan-menu summary');
   if(!target && a.trigger?.matches?.('.next25-add') && document.body.dataset.tripView==='plan'){
    target=document.querySelector('.v121-plan-actions [data-wave-plan-add]');
   }
   if(a.activityWithdrawn && document.body.dataset.tripView==='plan' && !target?.getClientRects().length)
     target=document.querySelector('#plan [data-wave-plan-date][aria-pressed="true"]') ||
       document.querySelector('#plan [data-wave-plan-add]');
   if(target)target.focus();}}
 function rearmActivity(a) {
   // Browser Back consumes the shared overlay entry before this callback.
   queueMicrotask(()=>{
     if(!live(a,a.root) || history.state?.travelMateOverlay || !history.state?.travelMateTrip ||
        history.state.travelMateView!==document.body.dataset.tripView)return;
     window.TravelMateHistory?.pushOverlay('wave-activity',()=>{if(live(a,a.root))requestClose();});
   });
 }
 function savingEditor(a){
  if(a?.form?.getAttribute('aria-busy')!=='true')return false;
  // A submitted edit can already have crossed the write boundary. Only
  // offer to discard an editable draft, never an outstanding write.
  const status=a.form.querySelector('p[role=alert]');
  if(status && !status.textContent)status.textContent='השמירה עדיין מתבצעת. המתינו לסיום הפעולה.';
  rearmActivity(a);
  return true;
 }
 function requestClose(){if(!active || savingEditor(active))return;if(active.back){active.back();return;}if(active.holdDetailExit?.())return;if(active.dirty){confirmDiscard();return;}finishEditorClose(active);}
 function finishEditorClose(view){if(view.returnToCalendar)view.returnToCalendar();else retire();}
 function confirmDiscard(){var a=active;if(!a)return;if(a.root.querySelector('[data-discard-confirm]'))return;var box=el('section','v121-discard');box.dataset.discardConfirm='';box.setAttribute('role','alertdialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','שינויים שלא נשמרו');box.append(el('h2','','לשמור את השינויים?'),btn('שמירה',()=>{a.releaseDiscard();a.form.requestSubmit();},'',a),btn('יציאה ללא שמירה',()=>finishEditorClose(a),'',a),btn('המשך עריכה',()=>{a.releaseDiscard();a.form.querySelector('input').focus();},'',a));var siblings=[...a.root.children].map(n=>({node:n,inert:n.inert}));siblings.forEach(entry=>{entry.node.inert=true;});a.releaseDiscard=function(){siblings.forEach(entry=>{entry.node.inert=entry.inert;});box.remove();a.releaseDiscard=null;};a.root.append(box);box.querySelector('button').focus();queueMicrotask(()=>{if(active===a&&a.root.isConnected&&a.dirty&&window.TravelMateHistory)window.TravelMateHistory.pushOverlay('wave-activity',()=>{if(live(a,a.root))requestClose();});});}
 function mountActivityHeader(a,header) {
  var mount=window.TravelMateAppShell?.mountTripHeader;
  if(!mount)return;
  var slot=el("div","v121-activity-trip-controls");
  header.prepend(slot);
  var release=mount(slot), visibleDialog=null;
  function syncDialog(){
   if(!live(a,header))return;
   var nextDialog=document.querySelector("body > :is(.trip-notification-panel,[data-security-dialog],.pf40):not([hidden]):not([inert])");
   // The Places dialog is a native modal owned by this editor, not a profile panel.
   a.root.inert=Boolean(nextDialog || document.querySelector('body > dialog.p40[open]'));
   if(visibleDialog&&!nextDialog&&!a.root.contains(document.activeElement)){
    var opener=visibleDialog.matches(".trip-notification-panel")?".trip-notification-mobile":"[data-trip-profile-avatar]";
    slot.querySelector(opener)?.focus({preventScroll:true});
   }
   visibleDialog=nextDialog;
  }
  var observer=new MutationObserver(syncDialog);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden"]});
  window.addEventListener("travelmate:mate-dock-returned",()=>{
   if(live(a,header)&&!slot.querySelector("[data-trip-profile-avatar]")){release();release=mount(slot);}
  },{signal:a.controller.signal});
  a.releaseHeader=()=>{observer.disconnect();release();};
 }
 function shell(id,title,trip,trigger){retire(false,true);var root=el('section','v121-activity-page');root.dataset.waveScreen=id;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',title);root.dir='rtl';var header=el('header','v121-activity-header');var back=el('button','v121-round');back.append(icon('chevron-right'));back.type='button';back.setAttribute('aria-label','חזרה לתוכנית');header.append(back,el('small','',trip.name||trip.country||''),el('h1','',title));var overview=document.querySelector('#overview'),hero=overview&&getComputedStyle(overview).getPropertyValue('--tm-destination-image').trim();if(id!=='45'&&hero&&hero!=='none')header.style.backgroundImage='linear-gradient(0deg,#17335bc9,#17335b19),'+hero;var body=el('main','v121-activity-body');root.append(header,body);var dock=document.querySelector('[data-v121-dock]');active={root,body,context:context(),trigger,controller:new AbortController(),dock,parent:dock?.parentNode,next:dock?.nextSibling,dirty:false};var a=active;listen(a,back,'click',requestClose);if(dock)root.append(dock);document.body.append(root);if(["26","27","44","45","66"].includes(id))mountActivityHeader(a,header);listen(a,root,'click',function(e){if(e.target.closest('[data-v121-view]')&&(savingEditor(a)||a.dirty)){e.preventDefault();e.stopImmediatePropagation();if(a.dirty&&a.form?.getAttribute('aria-busy')!=='true')confirmDiscard();}},true);window.TravelMateHistory?.pushOverlay('wave-activity',()=>{if(live(a,a.root))requestClose();});back.focus();document.addEventListener('focusin',()=>{if(!live(a,root))return;var box=root.querySelector('[data-discard-confirm]');if(box&&!box.contains(document.activeElement))box.querySelector('button').focus();},{signal:a.controller.signal});document.addEventListener('keydown',e=>{if(e.defaultPrevented||root.inert||(a.releaseHeader&&!root.contains(e.target))||!live(a,root)||document.querySelector('#travelmate-ai-panel:not([hidden])')||e.target?.closest?.('#travelmate-ai-panel'))return;if(e.key==='Escape'){e.preventDefault();requestClose();}if(e.key==='Tab'){var focusRoot=root.querySelector('[data-discard-confirm]')||root;var nodes=[...focusRoot.querySelectorAll('button,input,select,textarea,a[href]')].filter(n=>!n.disabled&&n.getClientRects().length),first=nodes[0],last=nodes[nodes.length-1];if(focusRoot!==root&&!focusRoot.contains(document.activeElement)){e.preventDefault();(e.shiftKey?last:first)?.focus();}else if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}},{signal:active.controller.signal});return body;}
 function savedPlacePicker(a, field) {
  var wrap=el('div','v121-activity-saved-place'), note=el('small','','בטיול הזה אין מקומות שמורים');
  note.setAttribute('role','status');
  var pick=btn('בחירה ממקומות שמורים',function(){
   if(pick.disabled || field.disabled || a.form.getAttribute('aria-busy')==='true')return;
   var opened=window.TravelMatePlaces40?.openSavedPicker(pick,function(place){
    if(!live(a,field) || field.disabled || a.form.getAttribute('aria-busy')==='true')return false;
    field.value=place.name;
    a.dirty=true;
    return true;
   },a.controller.signal);
   if(!opened){note.textContent='רשימת המקומות אינה זמינה כרגע.';note.hidden=false;}
  },'',a);
  var bookmark=el('span','fa-solid fa-bookmark');bookmark.setAttribute('aria-hidden','true');
  pick.prepend(bookmark);
  pick.setAttribute('aria-haspopup','dialog');
  pick.disabled=!(a.context.trip.savedPlaces||[]).some(p=>p?.id!=null&&typeof p.name==='string'&&p.name.trim());
  note.hidden=!pick.disabled;
  wrap.append(pick,note);
  return wrap;
 }
 // Scope both the UI and the pending attempt to the initiating control.
 async function submitActivityControl(control,status,current,perform,complete,localOnly=false,onFailure) {
  if (control.getAttribute('aria-busy')==='true' || !current()) return;
  control.setAttribute('aria-busy','true');
  const fields=control.matches('form')
    ? [...control.querySelectorAll('input,select,textarea,button[aria-pressed],button[type=submit],.v121-activity-saved-place button')].filter(node=>!node.disabled)
    : [control].filter(node=>!node.disabled);
  fields.forEach(node=>{node.disabled=true;});
  const view={key:control,current,status(state){
   if(current()) status.textContent=state==='SYNCING'?'נשמר מקומית. ממתין לסנכרון.':'שומר את הפעילות…';
  }};
  try {
   const receipt=await perform(view);
   if (!current()) return;
   if(!receipt?.tripId || !['string','number'].includes(typeof receipt.activityId) || !String(receipt.activityId).trim() || (!localOnly && !receipt.mutationId)) throw Error('ACTIVITY_UNCONFIRMED');
   status.textContent=receipt.remote==='CONFIRMED'?'השינוי נשמר וסונכרן.':'השינוי נשמר מקומית וממתין לסנכרון.';
   complete(receipt);
   // A form may have just closed. Keep the outcome accessible in the plan.
   if(!status.isConnected && document.body.dataset.tripView==='plan'){
    const root=document.querySelector('.v121-plan-native');
    if(root){const message=el('small','',status.textContent);message.setAttribute('role','status');root.append(message);}
   }
  } catch(error) {
   if(current()) status.textContent=error.message==='FREE_TIME_CHANGED'
    ? 'החלון שנבחר כבר אינו זמין לפרטי הפעילות. הטיוטה נשמרה בטופס.'
    : error.message==='ACTIVITY_DAY_UNAVAILABLE'?'היום כבר אינו בטווח הטיול. בדקו את התאריכים לפני שמירה נוספת.'
    : error.message==='FREE_TIME_SAVE_UNAVAILABLE'?'שמירה מתוך חלון זמן פנוי אינה זמינה במסלול זה. הטיוטה נשמרה בטופס.'
    : ['STALE_VERSION','TRIP_CONFLICT','TRIP_FIELD_CONFLICT','SUPERSEDED_OR_BLOCKED'].includes(error.message)
    ? 'התנגשות גרסאות. יש לבדוק את השינוי לפני ניסיון נוסף.'
    : error.message==='PENDING_DRAFT'?'קיימת כתיבה שממתינה לסנכרון. הטיוטה נשמרת בטופס.'
    : error.message==='ACTIVITY_LOCAL_PENDING'?'נשמר מקומית. הסנכרון טרם אושר; אפשר לנסות שוב.':'השמירה לא הושלמה. העריכה נשמרת בטופס.';
   if(current() && onFailure) onFailure(error);
  } finally {
   fields.forEach(node=>{node.disabled=false;});
   control.removeAttribute('aria-busy');
  }
 }


 // One fresh snapshot per synchronous check. Never retain it across an event or await.
 function mountedProjection(a,control,scope) {
  if(!attached(a,control))return null;
  const latest=context();
  return sameProjection(a.context,latest)&&sameProjection(scope,latest)&&
   latest.trip.ownerId===scope.trip.ownerId ? latest : null;
 }
 function mountedActivity(a,control,scope) {
  return !!mountedProjection(a,control,scope);
 }
 async function existingActivityReceipt(result,scope,id,localOnly,confirmed) {
  var receipt=await result;
  if(localOnly){
   if(!confirmed(receipt))throw Error('ACTIVITY_UNCONFIRMED');
   return {tripId:scope.trip.id,activityId:id,remote:'PENDING'};
  }
  if(String(receipt?.tripId)!==String(scope.trip.id)||String(receipt?.activityId)!==String(id))throw Error('ACTIVITY_UNCONFIRMED');
  return receipt;
 }

 // A fast save can expose a different Plan control beneath the same double-click.
 function guardPlanReturn(point,scope,day){
  const plan=document.getElementById('plan');
  if(!plan || !point || document.body.dataset.tripView!=='plan')return;
  const route=location.href, guard=new AbortController();
  const finish=()=>guard.abort();
  const timeout=setTimeout(finish,1200);
  guard.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true});
  function check(event){
   const repeat=event.isTrusted && event.button===0 && event.detail>1 &&
    Math.abs(event.clientX-point.x)<=3 && Math.abs(event.clientY-point.y)<=3 &&
    !active && location.href===route && selectedDate===day && document.body.dataset.tripView==='plan' &&
    current(scope) && context()?.trip.ownerId===scope.trip.ownerId;
   if(repeat){event.preventDefault();event.stopImmediatePropagation();}
   if(!repeat || event.type==='click')finish();
  }
  const options={capture:true,signal:guard.signal};
  plan.addEventListener('mousedown',check,options);
  plan.addEventListener('click',check,options);
  plan.addEventListener('keydown',finish,options);
 }
 function withdrawActivity(a){
  if(a.activityWithdrawn)return;
  a.dirty=false;
  a.form=null;
  a.activityWithdrawn=true;
  a.releaseDiscard?.();
  const header=a.root.querySelector('.v121-activity-header');
  const title='הפעילות אינה זמינה';
  a.root.setAttribute('aria-label',title);
  header.querySelector('h1').textContent=title;
  header.style.backgroundImage='';
  const message=el('p','','חזרו לתוכנית ובחרו פעילות זמינה.');
  message.setAttribute('role','status');
  a.body.replaceChildren(message);
  if(!a.root.inert)header.querySelector('button.v121-round')?.focus({preventScroll:true});
 }
 function watchActivityEditor(a,form,c,id){
  // A projected row can retain its ID while Plan masks the original record.
  // Recheck the same display admission on each update, including other tabs.
  function editorCurrent(){
   const latest=mountedProjection(a,form,c);
   if(!latest || a.activityWithdrawn)return false;
   if(id==null)return true;
   const row=uniquePlanRecord(latest.trip.activities,id);
   if(row && planDisplayRows(latest.trip).has(row))return true;
   withdrawActivity(a);
   return false;
  }
  if(id!=null){
   const options={signal:a.controller.signal};
   window.addEventListener('storage',editorCurrent,options);
   window.addEventListener('travelmate:local-trips-updated',editorCurrent,options);
   document.addEventListener('travelmate:planner-rendered',editorCurrent,options);
  }
  return editorCurrent;
 }
 function editor(id,trigger,preferredDate,freeWindow,calendarReturn){
  var c=context();
  if(!c)return;
  var item=id==null?null:uniquePlanRecord(c.trip.activities,id);
  if(id!=null&&(!item||!planDisplayRows(c.trip).has(item)))return;
  var planner=window.TravelMatePlanner;
  var body=shell('27','הוספת פעילות / עריכה',c.trip,trigger);
  var form=el('form','v121-activity-form'),a=active;
  a.form=form;a.returnActivityId=id;
   if(calendarReturn){
    a.returnToCalendar=()=>calendarReturn.current()?calendarReturn.restore():retire(false);
   }
   if(calendarReturn)a.root.querySelector('.v121-activity-header > .v121-round')
    .setAttribute('aria-label',id==null?'חזרה ליומן':'חזרה לעריכת האירוע');
  // Calendar and commitActivity distinguish an untimed item from a new one.
  const untimed=!!item && (item.time==null || item.time==='') &&
    !['fixed','window'].includes(window.TravelMateTripContext?.scheduleMode(item)||item.scheduleMode);
  const draftActivityId=id==null ? 'activity-'+crypto.randomUUID() : null;
  var heading=el('h2','v121-activity-form-heading','פעילות');
  form.style.rowGap='4px';
  heading.id='v121-activity-form-heading';
  form.setAttribute('aria-labelledby',heading.id);
  form.append(heading);
  var fields=[['title','שם הפעילות','text'],['date','יום','date'],['time','שעת התחלה','time'],
   ['duration','משך זמן בדקות','number'],['locationName','מקום משויך','text']];
  const clockMinutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
  const initialMinutes=freeWindow ? Math.min(60,clockMinutes(freeWindow.endTime)-clockMinutes(freeWindow.startTime)) : 60;
  fields.forEach(([key,label,type])=>{
   var l=el('label','v121-activity-field',label),input=el('input');
   l.dataset.field=key;
   l.prepend(icon({title:'pen',date:'calendar-days',time:'clock',duration:'hourglass-half',locationName:'location-dot'}[key]));
   input.type=type;input.name=key;
   input.value=item?.[key]??({date:preferredDate||c.trip.start,time:untimed?'':freeWindow?.startTime||'09:30',duration:initialMinutes}[key]||'');
   if(['title','date','time','duration'].includes(key))input.required=true;
   if(key==='duration'){input.min=1;input.max=1440;}
   if(key==='date'){input.min=c.trip.start;input.max=c.trip.end;}
   l.append(input);form.append(l);
  });
   const categories=['אטרקציה','אוכל','תרבות','סיור','קניות','תחבורה','מנוחה'];
   const previousCategory=typeof item?.category==='string' ? item.category : '';
   const categoryLabel=el('label','v121-activity-field','קטגוריה'),category=el('select');
   categoryLabel.dataset.field='category';
   categoryLabel.style.gridColumn='1 / -1';
   categoryLabel.prepend(icon('tag'));
   category.name='category';
   category.setAttribute('aria-label','קטגוריה');
   category.required=!item || Boolean(previousCategory);
   category.style.gridColumn='1 / -1';
   category.style.minWidth='0';
   category.style.minHeight='44px';
   const unselectedCategory=el('option','','בחירת קטגוריה');
   unselectedCategory.value='';
   unselectedCategory.disabled=category.required;
   category.append(unselectedCategory);
   if(previousCategory && !categories.includes(previousCategory)) categories.push(previousCategory);
   for(const value of categories){
    const option=el('option','',value);
    option.value=value;
    category.append(option);
   }
   category.value=previousCategory;
   categoryLabel.append(category);
   form.append(categoryLabel);
   var schedule=el('input');
  schedule.type='hidden';schedule.name='scheduleMode';
  schedule.value=item ? (window.TravelMateTripContext?.scheduleMode(item)||item.scheduleMode||'planned') : 'flexible';
  var modeTouched=!item,modes=el('div','v121-schedule-modes');
  var arrival=el('div'),arrivalLabel=el('label','v121-activity-field','להגיע לפני'),arrivalInput=el('select');
  arrival.dataset.arrivalBuffer='';
  arrivalInput.name='arrivalBufferMinutes';
  [0,5,10,15,20,30,45].forEach(minutes=>{
   var option=el('option','',minutes+' דקות');option.value=String(minutes);arrivalInput.append(option);
  });
  arrivalLabel.append(arrivalInput);arrival.append(arrivalLabel);
  var windowFields=el('div');
  for(const [name,label] of [['timeWindowStart','תחילת חלון זמן'],['timeWindowEnd','סיום חלון זמן']]){
   var fieldLabel=el('label','v121-activity-field',label),field=el('input');
   field.name=name;field.type='time';field.value=item?.[name]||'';
   fieldLabel.append(field);windowFields.append(fieldLabel);
  }
  function syncTiming(){
   var inWindow=schedule.value==='window';
   form.elements.time.required=!untimed || inWindow || schedule.value==='fixed';
   planner.syncArrivalBuffer(form);
   windowFields.hidden=!inWindow;
   for(const field of windowFields.querySelectorAll('input')){
    field.disabled=!inWindow;
    field.required=inWindow;
   }
  }
  [['flexible','גמיש'],['fixed','שעה קבועה'],['window','חלון זמן']].forEach(function([mode,label]){
   var button=btn(label,()=>{
    schedule.value=mode;modeTouched=true;a.dirty=true;
    for(const choice of modes.children)choice.setAttribute('aria-pressed',String(choice===button));
    syncTiming();
   },'',a);
   button.setAttribute('aria-pressed',String(schedule.value===mode));modes.append(button);
  });
   const advanced=el('details'),advancedToggle=el('summary','','פרטי תזמון נוספים');
   advanced.dataset.activityAdvanced='';
   advanced.style.gridColumn='1 / -1';
   advancedToggle.style.minHeight='44px';
   advancedToggle.style.cursor='pointer';
   advancedToggle.prepend(icon('sliders'));
   advanced.open=Boolean(item);
   advanced.append(advancedToggle,schedule,modes,arrival,windowFields);
   form.append(advanced);
   listen(a,advanced,'invalid',()=>{advanced.open=true;},true);
  planner.loadArrivalBuffer(form,item);
  syncTiming();
  var status=el('p');status.role='alert';
  var save=el('button','v121-primary','שמירת הפעילות');
  save.type='submit';save.prepend(icon('check'));
  var picker=savedPlacePicker(a,form.elements.locationName);
  var cancel=btn('ביטול',requestClose,'v121-activity-cancel',a);cancel.prepend(icon('xmark'));
   form.append(picker,status,save,cancel);
   let alternatives;
   function offerFreshWindows(){
    alternatives?.remove();
    const latest=mountedProjection(a,form,c);
    if(!freeWindow || !latest || latest.trip.activities?.some(row=>row?.id===draftActivityId))return;
    const day=form.elements.date.value;
    if(!planDates(latest.trip).includes(day))return;
    const panel=el('div');
    panel.style.gridColumn='1 / -1';
    panel.setAttribute('role','group');
    panel.setAttribute('aria-label','בחירת חלון חלופי ביום הנבחר');
    function availableStart(slot){
     const duration=Number(form.elements.duration.value);
     if(!Number.isSafeInteger(duration)||duration<1)return null;
     let start=clockMinutes(slot.startTime),end=clockMinutes(slot.endTime);
     if(schedule.value==='fixed')start+=Number(arrivalInput.value);
     if(schedule.value==='window'){
      const from=form.elements.timeWindowStart.value,to=form.elements.timeWindowEnd.value;
      if(!from||!to||clockMinutes(from)<start||clockMinutes(to)>end)return null;
      start=clockMinutes(from);end=clockMinutes(to);
     }
     if(start+duration>end)return null;
     return String(Math.floor(start/60)).padStart(2,'0')+':'+String(start%60).padStart(2,'0');
    }
    const windows=freeTimeWindows(latest.trip,day).filter(availableStart);
    panel.append(el('p','',windows.length?'בחרו שעת התחלה אחרת. משך הפעילות יישמר.':'אין חלון מתאים. אפשר לשנות את משך הפעילות, השעות או התאריך.'));
    for(const slot of windows){
     const start=availableStart(slot);
     const choice=btn(start+'–'+(schedule.value==='window'?form.elements.timeWindowEnd.value:slot.endTime),()=>{
      if(form.getAttribute('aria-busy')==='true')return;
      const currentTrip=mountedProjection(a,choice,c);
      if(!currentTrip)return;
      if(form.elements.date.value!==day || availableStart(slot)!==start || !sameFreeWindow(currentTrip.trip,slot) ||
         currentTrip.trip.activities?.some(row=>row?.id===draftActivityId)){
       status.textContent='הזמנים השתנו. בדקו שוב את החלונות הפנויים.';
       offerFreshWindows();
       form.elements.time.focus();
       return;
      }
      freeWindow=slot;
      form.elements.time.value=start;
      a.dirty=true;
      panel.remove();
      status.textContent='שעת ההתחלה עודכנה בטיוטה. בדקו את משך הפעילות לפני השמירה.';
      form.elements.time.focus();
     },'v121-round',a);
     choice.dataset.activityRepick=start;
     choice.dir='ltr';
     choice.style.cssText='width:auto;min-height:44px;padding:8px 12px;border-radius:12px';
     panel.append(choice);
    }
    alternatives=panel;
    form.insertBefore(panel,save);
   }
   listen(a,category,'invalid',()=>{status.textContent='יש לבחור קטגוריה לפעילות';});
  listen(a,form,'input',()=>{a.dirty=true;});
  const editorCurrent=watchActivityEditor(a,form,c,id);
  let savePoint=null;
  listen(a,save,'click',e=>{
   savePoint=e.isTrusted && e.detail===1 && e.button===0?{x:e.clientX,y:e.clientY}:null;
  });
  listen(a,form,'submit',e=>{
   e.preventDefault();
   const point=e.submitter===save?savePoint:null;
   savePoint=null;
   if(!current(c)){status.textContent='ההרשאה או הטיול השתנו; השינויים לא נשמרו';return;}
    if((category.required || category.value) && !categories.includes(category.value)){
     status.textContent='יש לבחור קטגוריה לפעילות';category.focus();return;
    }
   if(schedule.value==='window'&&form.elements.timeWindowEnd.value<=form.elements.timeWindowStart.value){
     advanced.open=true;
     status.textContent='סיום חלון הזמן חייב להיות אחרי תחילתו';form.elements.timeWindowEnd.focus();return;
   }
   const data=Object.fromEntries(new FormData(form));
   if(untimed && !form.elements.time.required && data.time==='')delete data.time;
    if(!data.category)delete data.category;
   if(!modeTouched)delete data.scheduleMode;
   const localOnly=!planner.candidateAdmission;
   const returnDay=selectedDate,returnRoute=location.href;
   const submittedFrom=form.contains(document.activeElement) ? document.activeElement : null;
   // The shell can normalize a changed URL back to its original text before the save settles.
   let routeChanged=false;
   const trackRoute=()=>{if(location.href!==returnRoute)routeChanged=true;};
   const navigation=window.navigation;
   navigation?.addEventListener('currententrychange',trackRoute,{signal:a.controller.signal});
   submitActivityControl(form,status,()=>editorCurrent()&&(!calendarReturn||calendarReturn.current()),async view=>{
    let writeScope=c, selectedWindow;
    if(freeWindow){
     if(!view.current())throw Error('ACTIVITY_CONTEXT_CHANGED');
     writeScope=context();
     const retry=localOnly && writeScope?.trip.activities?.some(activity=>activity.id===draftActivityId);
     if(!retry && !windowFitsDraft(writeScope,freeWindow,data))throw Error('FREE_TIME_CHANGED');
     if(localOnly){
      const lease=window.TravelMateCloud?.currentSessionLease?.();
      if(!lease || lease.actor!==c.userId || lease.generation!==c.generation)
       throw Error('ACTIVITY_CONTEXT_CHANGED');
      selectedWindow=Object.freeze({...freeWindow,activityId:draftActivityId,
       actor:c.userId,generation:c.generation,lineage:lease.lineage,epoch:c.epoch,
       tripId:String(c.trip.id),ownerId:String(c.trip.ownerId||''),route:location.href,
       signal:a.controller.signal});
     }
    }
    if(localOnly && !freeWindow)writeScope=await refreshActivityOwner(c,view.current);
    // Owner projection refresh can reveal an existing place link at the same revision.
    if(calendarReturn?.unchanged && !calendarReturn.unchanged(writeScope.trip))throw Error('CALENDAR_ACTIVITY_CHANGED');
    const result=planner.commitActivity(writeScope,id,data,view,selectedWindow,localOnly?draftActivityId:null);
    return localOnly ? Promise.resolve(result).then(activityId=>({tripId:c.trip.id,activityId,remote:'PENDING'})) : result;
   },receipt=>{
    a.dirty=false;
    const quickAdd=id==null && a.trigger?.matches('[data-wave-plan-add], .next25-add, [data-wave-plan-free-time]');
    const returning=!routeChanged && returnDay===selectedDate && returnRoute===location.href &&
     document.body.dataset.tripView==='plan' && current(c) && context()?.trip.ownerId===c.trip.ownerId &&
     (document.activeElement===document.body || a.root.contains(document.activeElement));
    if(calendarReturn){
     if(returning && calendarReturn.current())calendarReturn.restore(receipt);else retire(false);
     return;
    }
    const restore=quickAdd && returning;
    const editRow=id!=null && a.trigger?.matches('[data-wave-activity-open]');
    const fromMenu=restore && a.trigger.closest('.v121-plan-menu');
    const day=selectedDate;
    if(freeWindow){
     retire(restore);
     const opener=document.activeElement;
     if(restore && current(c) && context()?.trip.ownerId===c.trip.ownerId &&
        day===selectedDate && document.body.dataset.tripView==='plan' &&
        opener?.matches('#plan .v121-plan-native [data-wave-plan-free-time]'))
      planActionFocus={element:opener,scope:c,day,route:location.href};
     enhance();
     return;
    }
    if(point && returning && (editRow || quickAdd))guardPlanReturn(point,c,day);
    retire((editRow || quickAdd) ? returning : undefined);
    // Rebind the returned row to the same activity before the next Plan render.
    const returned=document.activeElement;
    if(editRow && returning && returnRoute===location.href && current(c) && context()?.trip.ownerId===c.trip.ownerId &&
       document.body.dataset.tripView==='plan' && day===selectedDate &&
       returned?.matches('#plan .v121-plan-row [data-wave-activity-open]') &&
       returned.closest('.v121-plan-row').dataset.waveActivityId===String(id))
     savedActivityFocus={id:String(id),element:returned,scope:c,isPlace:false,day,route:location.href};
    enhance();
    // A date change removes the opener. Stay on the chosen day and return
    // to its date control only if this is still the same completed edit.
    if(editRow && returning && !active && !routeChanged && day===selectedDate && data.date!==day &&
       returnRoute===location.href && document.body.dataset.tripView==='plan' && document.activeElement===document.body){
     const latest=context(), moved=uniquePlanRecord(latest?.trip.activities,id);
     if(sameProjection(c,latest) && latest.trip.ownerId===c.trip.ownerId && moved && belongsToPlan(moved,latest.trip) &&
        moved.date===data.date && String(receipt.activityId)===String(id)){
      const selected=document.querySelector('#plan .v121-plan-dates [aria-pressed="true"]');
      if(selected?.dataset.wavePlanDate===day && selected.getClientRects().length &&
         !selected.closest('[hidden],[inert]'))selected.focus();
     }
    }
    if(!restore || active || returnRoute!==location.href || !current(c) || context()?.trip.ownerId!==c.trip.ownerId || day!==selectedDate ||
       document.body.dataset.tripView!=='plan' || document.activeElement!==document.body) return;
    const root=document.querySelector('#plan .v121-plan-native');
    const target=(fromMenu&&root?.querySelector('.v121-plan-menu[open] [data-wave-plan-add]')) ||
      root?.querySelector('.v121-plan-actions [data-wave-plan-add]');
    if(target?.getClientRects().length && !target.closest('[hidden],[inert]')){
     target.focus({preventScroll:true});
     if(document.activeElement===target)planActionFocus={element:target,scope:c,day,route:location.href};
    }
   },localOnly,error=>{
    if(error.message==='SMART_MOVE_WAITING'){
     status.textContent='שינוי השעה הקודם ממתין לאישור הסנכרון. הטיוטה נשארה בטופס. נסו לשמור שוב אחרי האישור.';
     return;
    }
    if(error.message==='CALENDAR_ACTIVITY_CHANGED'){
     status.textContent='הפעילות השתנתה. חזרו לעריכת האירוע ובדקו את העדכון לפני שמירה.';
     return;
    }
    if(error.message==='ITINERARY_AUTHORITY_UNAVAILABLE'){
     status.textContent='לא ניתן לאמת את התוכנית. הטיוטה נשארה בטופס. בדקו את החיבור ונסו לשמור שוב.';
     return;
    }
    if(freeWindow && error.message==='FREE_TIME_CHANGED'){offerFreshWindows();return;}
    if(error.message!=='ACTIVITY_DAY_UNAVAILABLE')return;
    const latest=mountedProjection(a,form,c);
    if(!latest)return;
    const input=form.elements.date, dates=planDates(latest.trip);
    input.min=latest.trip.start;
    input.max=dates.length && dates.at(-1)<latest.trip.end?dates.at(-1):latest.trip.end;
    // Let submitActivityControl restore field interactivity before focusing.
    queueMicrotask(()=>{
     if(live(a,input) && !input.disabled && !input.closest('[hidden],[inert]') &&
        (document.activeElement===document.body || a.root.contains(document.activeElement)))input.focus();
    });
   }).finally(()=>{
    navigation?.removeEventListener('currententrychange',trackRoute);
    // A rejected write leaves the draft open. Disabling the submitter
    // during the attempt may have left keyboard focus on the document.
    if(submittedFrom && !routeChanged && returnRoute===location.href && document.activeElement===document.body &&
       !a.releaseDiscard && mountedActivity(a,submittedFrom,c) && !submittedFrom.disabled &&
       submittedFrom.getClientRects().length && !submittedFrom.closest('[hidden],[inert]'))submittedFrom.focus();
   });
  });
  body.append(form);
  if(freeWindow)form.elements.title.focus({preventScroll:true});
  else if(item){
   const title=form.elements.title, back=a.root.querySelector('.v121-activity-header > .v121-round');
   const day=selectedDate;
   requestAnimationFrame(()=>{
    if(day===selectedDate && document.activeElement===back && mountedActivity(a,title,c) &&
       title.getClientRects().length && getComputedStyle(title).visibility==='visible' &&
       !title.closest('[hidden],[inert]')){
     title.focus({preventScroll:true});
    }
   });
  }
 }
 function uniquePlanRecord(records,id) {
  const key=String(id??'');
  if(!key || key!==key.trim() || !Array.isArray(records))return null;
  const matches=records.filter(row=>row?.id!=null && String(row.id).trim()===key);
  return matches.length===1 && ['string','number'].includes(typeof matches[0].id) &&
    String(matches[0].id)===key ? matches[0] : null;
 }
 function planPhotoUrl(value) {
  if(typeof value!=='string' || !value) return '';
  try {
   const assets=new URL('../../assets/',location.href);
   const url=new URL(value.startsWith('assets/')?'../../'+value:value,location.href);
   return url.origin===assets.origin && !url.username && !url.password && !url.search && !url.hash &&
    url.pathname.startsWith(assets.pathname) && /\.(?:avif|jpe?g|png|webp)$/i.test(url.pathname) ? url.href : '';
  } catch (error) {return '';}
 }
 function belongsToPlan(record,trip) {
  return !!record && !record.deleted && !record.deletedAt && !record.deleted_at && !record.deletePending &&
    (record.ownerId==null || (['string','number'].includes(typeof record.ownerId) && String(record.ownerId)===String(trip.ownerId))) &&
    (record.tripId==null || (['string','number'].includes(typeof record.tripId) && String(record.tripId)===String(trip.id)));
 }
 function planReferenceId(value) {
  return typeof value==='string'?!!value.trim():Number.isSafeInteger(value);
 }
 function scopedPlanReference(row) {
  // Legacy rows inherit missing scope keys. Explicit null and coerced references are ambiguous.
  return planReferenceId(row.id) && ['ownerId','tripId'].every(key=>
    !Object.hasOwn(row,key) || planReferenceId(row[key]));
 }
 // Read-only positions relate a reduced row to the original owner document.
 // The original trip and row objects must remain the sole edit baseline.
 function planDisplayRows(trip,schedule=false) {
  const cloud=window.TravelMateCloud;
  const actor=cloud?.currentUserId?.();
  const reduced=trip.ownerId && (actor && actor!==trip.ownerId || actor===trip.ownerId &&
   (trip.cloudRevision!=null || trip.cloudUpdatedAt || trip.syncStatus==='synced') &&
   cloud.budgetProjectionState?.(trip.id,trip.ownerId,trip.cloudRevision)!=='available');
  const read=reduced ? window.TravelMateTripStore?.getRouteTrip?.(trip.id,trip.ownerId,schedule?'schedule':'plan') : trip;
  const same=read && read.ownerId===trip.ownerId && String(read.id)===String(trip.id) &&
   read.cloudRevision===trip.cloudRevision && read.cloudUpdatedAt===trip.cloudUpdatedAt &&
   read.syncMutationId===trip.syncMutationId;
  const visible=new Set();
  if(!same)return visible;
  for(const field of ['activities','savedPlaces']){
   const rows=trip[field];
   if(!Array.isArray(rows) || rows.length!==read[field]?.length)continue;
   rows.forEach((row,index)=>{
    if(!belongsToPlan(row,trip) || Object.hasOwn(row,'ownerId') && row.ownerId==null ||
       Object.hasOwn(row,'tripId') && row.tripId==null ||
       row.id!=null && row.id!=='' && !planReferenceId(row.id))return;
    if(reduced && (!read[field][index] || JSON.stringify(read[field][index])!==JSON.stringify(row)))return;
    visible.add(row);
   });
  }
  return visible;
 }
 function linkedPlanPlace(trip,activity,allowOneWay=false,target=activity.savedPlaceId) {
  if(!scopedPlanReference(activity) || !planReferenceId(target) ||
     uniquePlanRecord(trip.activities,activity.id)!==activity) return null;
  const id=String(target), activityId=String(activity.id);
  const place=uniquePlanRecord(trip.savedPlaces,id);
  if(!place || !belongsToPlan(place,trip) || !scopedPlanReference(place) ||
     typeof place.name!=='string' || !place.name.trim() ||
     ((place.linkedActivityId==null || place.linkedActivityId==='') ? !allowOneWay :
       !planReferenceId(place.linkedActivityId) || String(place.linkedActivityId)!==activityId) ||
     (activity.linkedHotelId!=null && activity.linkedHotelId!=='' &&
       (!planReferenceId(activity.linkedHotelId) || String(activity.linkedHotelId)!==id))) return null;
  const contested=(trip.activities||[]).some(row=>row && row!==activity &&
    [row.savedPlaceId,row.linkedHotelId].some(ref=>ref!=null && String(ref)===id)) ||
    (trip.savedPlaces||[]).some(row=>row && row!==place &&
      row.linkedActivityId!=null && String(row.linkedActivityId)===activityId);
  return contested?null:place;
 }
 function appendPlanPhoto(container,scope,url,label,linkedFallback) {
  function missing() {
   const marker=el('span');
   marker.setAttribute('role','img');
   marker.setAttribute('aria-label','אין תמונה זמינה עבור '+label);
   marker.append(icon('image'));
   return marker;
  }
  if(!url){container.append(missing());return;}
  const image=el('img');
  image.alt='תמונה של '+label;
  image.loading='lazy';
  image.addEventListener('load',()=>{
   if(image.isConnected && !contactTrip(scope))image.remove();
  },{once:true});
  image.addEventListener('error',function recover(){
   if(!image.isConnected)return;
   const latest=contactTrip(scope);
   if(!latest){image.remove();return;}
   const fallback=linkedFallback?.(latest);
   linkedFallback=null;
   if(fallback && fallback!==image.src){image.src=fallback;return;}
   image.replaceWith(missing());
  });
  image.src=url;
  container.append(image);
 }
 function contactTrip(scope) {
  const latest=context();
  if(!latest || !current(scope) || latest.trip.ownerId!==scope.trip.ownerId)return null;
  if(scope.userId){
   const lease=window.TravelMateCloud?.currentSessionLease?.();
   if(lease?.actor!==scope.userId || lease.generation!==scope.generation || !(lease.expiresAt>Date.now()))return null;
  }
  return latest.trip;
 }
 function planSyncMessage(scope){
  if(!scope.userId || scope.userId!==scope.trip.ownerId)return '';
  const status=contactTrip(scope)?.syncStatus;
  if(status==='conflict')return 'יש התנגשות בין גרסאות הטיול. השינויים נשמרו במכשיר. עברו לסקירה ובחרו איזו גרסה לשמור.';
  return status==='failed'?'הסנכרון לא הושלם. השינויים בטיול שמורים במכשיר.':'';
 }
 function watchContactExpiry(scope, drop) {
  if(!scope.userId)return ()=>{};
  const cloud=window.TravelMateCloud, opened=cloud?.currentSessionLease?.();
  let timer;
  function check(){
   const lease=cloud?.currentSessionLease?.();
   if(!lease || lease.lineage!==opened?.lineage || cloud!==window.TravelMateCloud || !contactTrip(scope)){drop();return;}
   timer=setTimeout(check,Math.min(lease.expiresAt-Date.now(),2147483647));
  }
  check();
  return ()=>clearTimeout(timer);
 }
 function activityCategory(value,fallback) {
  return window.TravelMatePlaceLabels?.category(value,fallback) || value || fallback;
 }
 function contactField(pair,...keys) {
  for(const record of [pair?.record,pair?.place]){
   for(const key of keys){
    const value=record?.[key];
    if(typeof value==='number'&&Number.isFinite(value))return String(value);
    if(typeof value==='string'&&value.trim())return value.trim();
   }
  }
  return '';
 }
 function planContactUrl(value) {
  if(!value || /[\u0000-\u001f\u007f]/.test(value))return '';
  try{
   const url=new URL(value);
   return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';
  }catch(error){return '';}
 }
 function planPhone(value) {
  if(!/^\+?[\d(][\d ().-]*$/.test(value))return '';
  const digits=value.replace(/[^\d]/g,'');
  return digits.length>=3&&digits.length<=15?'tel:'+(value.startsWith('+')?'+':'')+digits:'';
 }
 function appendPlanFact(facts,glyph,label,value) {
  const term=el('dt','',label),desc=el('dd');
  term.prepend(icon(glyph));
  if(typeof value==='string')desc.textContent=value;
  else desc.append(value);
  facts.append(term,desc);
 }
 function contactAction(label,key,href,read,resolve) {
  const link=el('a','',label);
  link.href=href;link.dataset.planContactLink=key;
  if(key==='phone')link.dir='ltr';
  else{link.target='_blank';link.rel='noopener noreferrer';}
  link.style.minHeight='44px';
  link.style.display='inline-flex';
  link.style.alignItems='center';
  function revalidate(event){
   if(!link.isConnected || link.closest('[hidden],[inert]') || resolve(read())!==href) event.preventDefault();
  }
  ['click','auxclick','contextmenu'].forEach(type=>link.addEventListener(type,revalidate));
  return link;
 }
 function reviewRecord(pair) {
  for(const record of [pair?.record,pair?.place]){
   if(contactField({record},'rating','googleRating','reviewCount','ratingsCount','ratingsUrl'))return {record};
  }
  return {record:pair?.record};
 }
 function appendContactFacts(facts,pair,read) {
  const hours=contactField(pair,'openingHours','opening_hours');
  appendPlanFact(facts,'clock','שעות פתיחה',hours||'לא נשמר מידע מאומת');
  const phoneValue=p=>contactField(p,'phone','telephone');
  const tel=p=>planPhone(phoneValue(p));
  const phone=tel(pair);
  appendPlanFact(facts,'phone','טלפון',phone?contactAction(phoneValue(pair),'phone',phone,read,tel):'לא נשמר מספר תקין');
  const site=p=>planContactUrl(contactField(p,'website','officialUrl'));
  const website=site(pair);
  appendPlanFact(facts,'globe','אתר המקום',website?contactAction('אתר רשמי','website',website,read,site):'לא נשמר קישור תקין');
  const review=reviewRecord(pair);
  const rating=contactField(review,'rating','googleRating');
  const reviews=contactField(review,'reviewCount','ratingsCount');
  const source=contactField(review,'source');
  const info=el('span','',(rating?'דירוג שמור: '+rating:'לא נשמר דירוג')+
   (/^\d+$/.test(reviews)?' · '+reviews+' ביקורות':'')+(source?' · מקור: '+source:''));
  const ratings=p=>planContactUrl(contactField(reviewRecord(p),'ratingsUrl'));
  const ratingUrl=ratings(pair);
  if(ratingUrl){info.append(el('br'),contactAction('ציונים וביקורות','rating',ratingUrl,read,ratings));}
  appendPlanFact(facts,'star','דירוג ומקור',info);
 }
 const planContactStops = [];
 function stopPlanContactExpiry() {
  planContactStops.splice(0).forEach(stop=>stop());
 }
 const savedContactScopes=new WeakMap();
 function addSavedPlaceContacts(copy,scope,id,root,previous) {
  const disclosure=el('details'),summary=el('summary','','פרטי המקום השמור');
  summary.style.minHeight='44px';
  summary.style.alignContent='center';
  const facts=el('dl','v121-activity-facts');
  const admitted=contactTrip(scope);
  const record=admitted&&legacyScheduledPlace(admitted,id);
  if(!record)return;
  const pair={record:record};
  const description=contactField(pair,'description','note');
  if(description)appendPlanFact(facts,'note-sticky','תיאור',description);
  const address=contactField(pair,'address');
  if(address)appendPlanFact(facts,'location-dot','כתובת',address);
  appendContactFacts(facts,pair,()=>{
   if(!root.isConnected||active||!disclosure.open||document.body.dataset.tripView!=='plan')return null;
   const latest=contactTrip(scope), currentPlace=latest&&legacyScheduledPlace(latest,id);
   return currentPlace?.date===selectedDate?{record:currentPlace}:null;
  });
  const prior=savedContactScopes.get(previous);
  if(prior && prior.day===selectedDate && prior.route===location.href && current(prior.scope) &&
     prior.scope.trip.ownerId===scope.trip.ownerId && !active){
   disclosure.open=previous.open;
   if(previous.querySelector('summary')===document.activeElement){
    queueMicrotask(()=>{
     if(disclosure.isConnected && current(scope) && !active && !root.closest('[inert],[hidden]') &&
        document.activeElement===document.body)summary.focus({preventScroll:true});
    });
   }
  }
  savedContactScopes.set(disclosure,{scope,day:selectedDate,route:location.href});
  disclosure.append(summary,facts);
  copy.append(disclosure);
  planContactStops.push(watchContactExpiry(scope,()=>{disclosure.remove();}));
 }

 function removeActivityControl(a,id,scope,busy,detailCurrent){
  const store=window.TravelMateTripStore, cloud=window.TravelMateCloud;
  if(document.body.dataset.tripView!=='plan' || !scope.userId || scope.trip.ownerId!==scope.userId ||
     !store?.removeOrdinaryActivity || !store.ordinaryActivity(scope.trip,id))return null;
  let opening=false;
  const trigger=btn('מחיקת הפעילות',async ()=>{
   const route=location.href, day=selectedDate, lease=cloud?.currentSessionLease?.();
   if(opening || busy() || !lease?.lineage || lease.actor!==scope.userId || lease.generation!==scope.generation)return;
   function admitted(surface=trigger){
    const latest=cloud.currentSessionLease?.(), liveScope=context();
    return live(a,surface) && !busy() && window.TravelMateCloud===cloud && window.TravelMateTripStore===store &&
     document.body.dataset.tripView==='plan' && route===location.href && day===selectedDate &&
     liveScope?.trip.ownerId===scope.userId && latest?.actor===lease.actor &&
     latest.lineage===lease.lineage && latest.generation===lease.generation;
   }
   opening=true;
   try{
    const baseline=context()?.trip;
    // Back can open a draft confirmation while the owner read is in flight.
    // A delayed result must not replace it, even after editing resumes.
    const intent=a.noteExitVersion;
    const currentTarget=()=>intent===a.noteExitVersion && !a.releaseDiscard && admitted() && detailCurrent(trigger);
    if(!currentTarget() || !await cloud.refreshOwnedItineraryProjection?.(baseline,currentTarget) || !currentTarget())return;
    const verified=context().trip, editScope=store.captureEditScope(verified);
    const item=store.ordinaryActivity(verified,id);
    if(!item)return;
    const box=el('section','v121-discard');
    box.dataset.discardConfirm='';
    box.setAttribute('role','alertdialog');
    box.setAttribute('aria-modal','true');
    box.setAttribute('aria-label','מחיקת הפעילות');
    const status=el('p');status.setAttribute('role','status');
    const siblings=Array.from(a.root.children,node=>({node,inert:node.inert}));
    function cancel(){
     a.releaseDiscard?.();
     if(!admitted())return;
     trigger.focus({preventScroll:true});
     // Browser Back can consume the parent overlay while dismissing confirmation.
     queueMicrotask(()=>{
      if(admitted() && !a.back)
       window.TravelMateHistory?.pushOverlay('wave-activity',()=>{if(live(a,a.root))requestClose();});
     });
    }
    function confirming(){return admitted() && box.isConnected && a.releaseDiscard!=null;}
    const confirm=btn('מחיקה',async ()=>{
     if(!confirming() || confirm.disabled)return;
     const eligible=()=>confirming() && detailCurrent(confirm);
     if(!eligible()){
      status.textContent='הפעילות השתנתה. חזרו לתוכנית ופתחו את הפרטים מחדש.';
      confirm.disabled=true;return;
     }
     confirm.disabled=true;
     try{
      const saved=await store.removeOrdinaryActivity(verified,id,editScope.options,eligible);
      // Our own successful local removal can withdraw the detail and its
      // confirmation before the promise resolves. Only finish that same view.
      if(!confirming() && !(a.activityWithdrawn && admitted(a.root)))return;
      if(!editScope.admitted(saved) || saved.activities?.some(item=>String(item.id)===String(id)))
       throw Error('ACTIVITY_REMOVE_UNCONFIRMED');
      retire(false);
      window.TravelMateEvents?.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:verified.id,activityId:id,action:'removed'});
      enhance();
      const next=document.querySelector('#plan .v121-plan-native [data-wave-activity-open]');
      const nextId=next?.closest('[data-wave-activity-id]')?.dataset.waveActivityId;
      if(nextId)focusSavedPlanTarget(nextId,scope);
      else document.querySelector('#plan .v121-plan-actions [data-wave-plan-add]')?.focus({preventScroll:true});
     }catch(error){
      if(confirming())status.textContent='הפעילות לא נמחקה. חזרו לתוכנית ופתחו את הפרטים מחדש.';
     }finally{if(box.isConnected)confirm.disabled=false;}
    },'',a);
    const keep=btn('ביטול',cancel,'',a);
    box.append(el('h2','','למחוק את הפעילות?'),el('p','',item.title||'פעילות'),status,confirm,keep);
    siblings.forEach(({node})=>{node.inert=true;});
    a.back=cancel;
    a.releaseDiscard=function(){
     siblings.forEach(({node,inert})=>{node.inert=inert;});
     box.remove();a.releaseDiscard=null;a.back=null;
    };
    a.root.append(box);
    keep.focus({preventScroll:true});
   }catch(error){
    if(admitted()){
     let feedback=trigger.parentElement.querySelector('[data-activity-remove-feedback]');
     if(!feedback){feedback=el('p');feedback.dataset.activityRemoveFeedback='';feedback.setAttribute('role','status');trigger.after(feedback);}
     feedback.textContent='לא ניתן לאמת את הפעילות למחיקה. חזרו לתוכנית ונסו שוב.';
    }
   }finally{opening=false;}
  },'',a);
  return trigger;
 }
 // Both controls of a Plan row belong to the same trip, selected day and visit.
 function selectedPlanRecord(control,scope,id){
  const row=rowFocusScopes.get(control);
  if(!row || id==null || !row.id || active || !control.isConnected || control.closest('[hidden],[inert]') ||
     document.body.dataset.tripView!=='plan' || location.href!==row.route ||
     !sameProjection(row.scope,scope) || row.scope.trip.ownerId!==scope.trip.ownerId ||
     row.id!==String(id) || row.day!==selectedDate)return null;
  const original=uniquePlanRecord(row.scope.trip.activities,id);
  if(!original || original.date!==row.day || !belongsToPlan(original,row.scope.trip))return null;
  const live=uniquePlanRecord(scope.trip.activities,id);
  return live && live.date===row.day && planDates(scope.trip).includes(row.day) && planDisplayRows(scope.trip).has(live) ? live : null;
 }
 function details(id,trigger){
  var c=context();if(!c)return;
  var item=rowFocusScopes.get(trigger)?.open ? selectedPlanRecord(trigger,c,id) : uniquePlanRecord(c.trip.activities,id);
  if(!item||!planDisplayRows(c.trip).has(item))return;
  const fromDay = rowFocusScopes.get(trigger)?.day, openedDate = item.date;
  var body=shell('26',item.title,c.trip,trigger),hero=photo(item.image),a=active;if(hero)active.root.querySelector('header').style.backgroundImage='linear-gradient(0deg,#17335bc9,#17335b19),'+hero;var meta=el('div','v121-activity-meta');[['calendar-days',item.date||'מועד לא הוזן'],['clock',item.time||'שעה לא הוזנה'],['location-dot',item.locationName||'מיקום לא הוזן']].forEach(pair=>{var n=el('span','',pair[1]);n.prepend(icon(pair[0]));meta.append(n);});body.append(meta);active.returnActivityId=id;var card=el('article','v121-activity-card');card.append(el('h2','','על הפעילות'),el('p','',item.description||'לא נוסף תיאור לפעילות זו'),el('small','',activityCategory(item.category,'')+' · '+(item.date||'')));var tools=el('div','v121-activity-tools');var status=el('p');status.setAttribute('role','status');status.hidden=true;
  const contactCloud=window.TravelMateCloud, contactLineage=contactCloud?.currentSessionLease?.()?.lineage;
  let contactsClosed=false,selectedRoute=null,displayedRoute=null;
  function routeIdentity(place) {
   return place ? JSON.stringify([place.id,place.name,place.address,place.lat,place.lon,place.lng,place.latitude,place.longitude]) : null;
  }
  function detailContacts() {
   if(contactsClosed || (c.userId && (!contactLineage || contactCloud!==window.TravelMateCloud ||
      contactCloud.currentSessionLease?.()?.lineage!==contactLineage)))return null;
   const trip=contactTrip(c),record=uniquePlanRecord(trip?.activities,id);
   if(!belongsToPlan(record,trip) || record.date!==openedDate)return null;
   // The restricted owner projection keeps names but omits the link IDs.
   // A matching name cannot establish a destination until the full row is available.
   const remote=trip.cloudRevision!=null || trip.cloudUpdatedAt || trip.syncStatus==='synced';
   if(remote && trip.ownerId===c.userId &&
      contactCloud?.budgetProjectionState?.(trip.id,c.userId,trip.cloudRevision)!=='available')return null;
   const visible=planDisplayRows(trip);
   if(!visible.has(record))return null;
   const place=linkedPlanPlace(trip,record);
   // Older activities may specify a destination without a reciprocal link. That grants no contact fallback.
   let destination=place;
   if(!destination && record.savedPlaceId!=null)destination=linkedPlanPlace(trip,record,true);
   // A member projection omits link fields, including an intentional unlink.
   if((!trip.ownerId || trip.ownerId===c.userId) && record.savedPlaceId==null && typeof record.locationName==='string'){
    // A legacy name may locate a candidate, never override a conflicting link.
    const name=record.locationName.trim();
    const matches=name && (trip.savedPlaces||[]).filter(p=>String(p?.name||'').trim()===name);
    if(matches.length===1 && typeof matches[0].name==='string' && planReferenceId(matches[0].id))
     destination=linkedPlanPlace(trip,record,true,matches[0].id);
   }
   const choices=record.savedPlaceId==='' ? (trip.savedPlaces||[]).filter(candidate=>
    visible.has(candidate) && candidate && linkedPlanPlace(trip,record,true,candidate.id)===candidate) : [];
   if(record.savedPlaceId==='')destination=choices.find(candidate=>routeIdentity(candidate)===selectedRoute);
   return {record,place:visible.has(place)?place:null,destination:visible.has(destination)?destination:null,choices};
  }
  var directions=btn('דרכי הגעה',function(){
   const shown=displayedRoute;
   const readId=()=>{
    const candidate=detailContacts()?.destination;
    return candidate && routeIdentity(candidate)===shown ? candidate.id : null;
   };
   const placeId=readId();
   if(placeId==null){
    refreshContacts();
    if(!routeField.hidden)routeSelect.focus();
    status.textContent='היעד השתנה. בדקו את הכתובת ובחרו שוב לפני פתיחת דרכי ההגעה.';
    status.hidden=false;
    return;
   }
   if(placeId==null||placeId===''||!window.TravelMatePlaces40?.openActivityDirections(directions,String(placeId),a.controller.signal,{readId,refresh:refreshContacts})){status.textContent='אין יעד שמור ומאומת לפעילות זו.';status.hidden=false;}
  },'',a);
  directions.dataset.v121TargetScreen='53';
  const routeField=el('label','v121-activity-destination'),routeSelect=el('select');
  routeSelect.setAttribute('aria-label','בחירת יעד להגעה');
  routeField.append(el('span','','בחירת יעד להגעה'),routeSelect,
   el('small','','הבחירה משמשת להגעה בלבד ולא משנה את הפעילות.'));
  const chosenMessage='היעד נבחר לפתיחה הנוכחית.';
  let choicesShown=[];
  listen(a,routeSelect,'change',function(){
   if(!live(a,routeSelect) || a.root.inert)return;
   const chosen=choicesShown.find(entry=>entry.id===routeSelect.value);
   selectedRoute=chosen?.identity || null;
   refreshContacts();
   status.textContent=selectedRoute?chosenMessage:chosen?'היעד השתנה. בחרו שוב.':'בחרו יעד להגעה.';
   status.hidden=false;
  });
  function canShareSelection(){
   if(!live(a,share) || a.releaseDiscard || !detailCurrent(note) || holdDetailExit())return false;
   const latest=mountedProjection(a,note,detailScope);
   const row=uniquePlanRecord(latest?.trip.activities,id);
   if(!row || !belongsToPlan(row,latest.trip) ||
      !['title','date','time','locationName'].every(key=>row[key]===item[key])){
    status.textContent='פרטי הפעילות השתנו. יש לפתוח אותה מחדש לפני השיתוף.';
    status.hidden=false;
    return false;
   }
   return true;
  }
  var share=btn('שיתוף הפעילות',async function(){
   if(share.disabled || !canShareSelection())return;
   share.disabled=true;
   try{
    var ready=await window.TravelMateFeatures?.load?.('group');
    if(!canShareSelection())return;
    if(ready===false){status.textContent='לא ניתן לפתוח את השיתוף.';status.hidden=false;return;}
    if(!window.TravelMateCollaboration?.openActivityShare(c,id)){status.textContent='שיתוף הפעילות אינו זמין בהקשר הנוכחי.';status.hidden=false;}
   }catch(error){
    if(live(a,share)){status.textContent='לא ניתן לפתוח את השיתוף.';status.hidden=false;}
   }finally{if(live(a,share) && !retiredDetails)share.disabled=false;}
  },'',a);
  share.dataset.v121TargetScreen='58';
  tools.append(directions,share);
  singleCalendarControl(tools,()=>{
   if(!current(c))return null;
   const latest=context().trip;
   if(String(latest.ownerId||'')!==String(c.trip.ownerId||''))return null;
   const row=uniquePlanRecord(latest.activities,id);
   return row && planDisplayRows(latest).has(row) && planDates(latest).includes(row.date)
    ? calendarRecord('activity',latest.id,row) : null;
  },()=>live(a,tools),calendarRecord('activity',c.trip.id,item),a.controller.signal);
  const facts=el('dl','v121-activity-facts'), route=routeInfo(c.trip,item,planDisplayRows(c.trip));
  appendPlanFact(facts,'tag','סוג הפעילות',activityCategory(item.category,'לא הוזן'));
  appendPlanFact(facts,'hourglass-half','משך מתוכנן',item.duration?item.duration+' דקות':'לא הוזן');
  appendPlanFact(facts,'route','אופן הגעה',route.mode+' · '+route.duration+(route.from?' · מ־'+route.from:''));
  const contactStart=facts.childElementCount;
  function refreshContacts(){
   const pair=detailContacts(),pending=el('dl');
   const focused=document.activeElement,wasDirection=directions===focused;
   displayedRoute=routeIdentity(pair?.destination);
   if(selectedRoute && selectedRoute!==displayedRoute){
    selectedRoute=null;
    if(status.textContent===chosenMessage)status.textContent='היעד השתנה. בחרו שוב.';
   }
   const choices=(pair?.choices||[]).map(place=>({id:String(place.id),identity:routeIdentity(place),
    label:place.name+' · '+(place.address||'כתובת לא נשמרה')}));
   if(JSON.stringify(choices)!==JSON.stringify(choicesShown)){
    choicesShown=choices;
    const empty=el('option','','בחרו מקום שמור');empty.value='';
    routeSelect.replaceChildren(empty);
    choices.forEach(entry=>{
     const option=el('option','',entry.label);option.value=entry.id;routeSelect.append(option);
    });
   }
   routeField.hidden=!choices.length;
   if(!choices.length)routeSelect.replaceChildren();
   routeSelect.disabled=routeField.hidden;
   routeSelect.value=selectedRoute?String(pair.destination.id):'';
   directions.disabled=!pair?.destination;
   if(a.root.inert)directions.dispatchEvent(new Event('travelmate:activity-destination-changed'));
   if(directions.disabled)directions.title='נדרש יעד שמור לפעילות';
   else directions.removeAttribute('title');
   appendPlanFact(pending,'location-dot','כתובת',pair?.record.address||pair?.destination?.address||'לא נשמרה כתובת');
   if(pair?.record.address && pair.destination?.address && pair.record.address!==pair.destination.address)
    appendPlanFact(pending,'map-pin','כתובת היעד',pair.destination.address);
   if(pair){
    const description=!item.description&&contactField({record:pair.place},'description');
    if(description)appendPlanFact(pending,'note-sticky','תיאור המקום השמור',description);
    // The saved photo may be different from the activity cover. Use the verified pair only.
    const saved=pair.record.linkedHotelId==null || pair.record.linkedHotelId==='' ? pair.place : null;
    if(saved){
     const source=typeof saved.source==='string' && saved.source.trim();
     if(source)appendPlanFact(pending,'map-pin','מקור המקום',el('bdi','',source));
     if(typeof saved.image==='string' && saved.image.trim()){
      const credit=[saved.imageSource,saved.imageAttribution]
       .filter(value=>typeof value==='string' && value.trim()).map(value=>value.trim());
      if(credit.length){
       const text=el('span');
       [...new Set(credit)].forEach((part,index)=>{
        if(index)text.append(el('br'));
        text.append(el('bdi','',part));
       });
       appendPlanFact(pending,'image','תמונת המקום השמור',text);
      }
     }
    }
    appendContactFacts(pending,pair,()=>{
     if(!live(a,facts)||a.root.inert||facts.closest('[inert],[hidden]'))return null;
     return detailContacts();
    });
   }else appendPlanFact(pending,'lock','פרטי קשר','פרטי הקשר אינם זמינים בחיבור הנוכחי');
   const previous=Array.from(facts.children).slice(contactStart);
   const restore=previous.some(node=>node.contains(focused));
   if(previous.length!==pending.childElementCount || previous.some((node,i)=>!node.isEqualNode?.(pending.children[i]))){
    previous.forEach(node=>node.remove());
    facts.append(...pending.children);
   }
   if((wasDirection && directions.disabled || restore && !focused.isConnected) && live(a,facts) && !a.root.inert)
    a.root.querySelector('.v121-activity-header > button.v121-round')?.focus({preventScroll:true});
  }
  function retireContacts(){
   if(contactsClosed)return;
   contactsClosed=true;
   refreshContacts();
  }
  refreshContacts();
  window.addEventListener('travelmate:trip-finance-authority-changed',refreshContacts,{signal:a.controller.signal});
  const cancelContactExpiry=watchContactExpiry(c,retireContacts);
  a.controller.signal.addEventListener('abort',cancelContactExpiry,{once:true});
  card.append(facts);
  var personal=el('section','v121-activity-card'),complete=el('input'),doneLabel=el('label');complete.type='checkbox';complete.checked=!!item.done;doneLabel.append(complete,document.createTextNode(' סימון הפעילות כהושלמה'));var note=el('input');note.type='text';note.maxLength=2000;note.placeholder='למשל: נקודת מפגש';note.setAttribute('aria-label','הערה לפעילות');note.value=item.notes||'';var feedback=el('p');feedback.role='status';let detailScope=c;
var planner=window.TravelMatePlanner, localOnly=!planner.candidateAdmission;
var retryNote=btn('נסה שוב לשמור את ההערה',()=>saveDetail(note), '', a);
retryNote.hidden=true;
var detailSaving=false, noteConflict=false;
const conflictMessage='ההערה השתנתה במקום אחר. הטיוטה נשמרה כאן בלבד. יש להעתיק אותה ולפתוח מחדש את הפעילות.';
const remoteOwner=localOnly&&c.userId&&c.trip.ownerId===c.userId&&c.trip.cloudRevision!=null;
const detailCloud=window.TravelMateCloud, openedLease=remoteOwner&&detailCloud?.currentSessionLease?.();
let retiredDetails=false, mapLink;
function forgetMap(){
  if(!mapLink)return;
  mapLink.removeAttribute('href');mapLink.remove();mapLink=null;
}
function activityMap(){
  if(!detailCurrent(note))return '';
  const trip=contactTrip(detailScope), row=uniquePlanRecord(trip?.activities,id);
  if(!row||!belongsToPlan(row,trip))return '';
  const raw=row.maps;
  if(typeof raw!=='string'||!/^https?:\/\//.test(raw)||/[\u0000-\u001f\u007f]/.test(raw))return '';
  try{
    const url=new URL(raw);
    return !url.username && !url.password ? url.href : '';
  }catch{return '';}
}
function presentMap(){
  const href=activityMap();
  if(!href || mapLink)return;
  mapLink=contactAction('פתיחה במפה','map',href,()=>{
    const latest=activityMap();
    if(latest!==href)forgetMap();
    return latest;
  },value=>value);
  tools.prepend(mapLink);
  a.controller.signal.addEventListener('abort',forgetMap,{once:true});
}
function retireDetails(){
  retiredDetails=true;
  retireContacts();
  forgetMap();
  note.value='';
  complete.disabled=note.disabled=retryNote.disabled=share.disabled=true;
  if(remove)remove.disabled=true;
  retryNote.hidden=true;
  feedback.textContent='לא ניתן לאמת את פרטי הפעילות. יש לפתוח אותה מחדש לאחר החיבור.';
}
function detailCurrent(control){
  if(a.activityWithdrawn)return false;
  const projection=mountedProjection(a,control,detailScope);
  if(!projection||window.TravelMatePlanner!==planner){
    if(active===a&&note.isConnected)retireDetails();
    return false;
  }
  const trip=projection.trip, row=uniquePlanRecord(trip?.activities,id);
  // Apply the same assignment boundary as Plan to an already-open detail.
  // Legacy absent fields may inherit scope. Explicit null values never can.
  if(!row||!scopedPlanReference(row)||!planDisplayRows(trip).has(row)){
    retireDetails();withdrawActivity(a);return false;
  }
  if(retiredDetails)return false;
  if(row.date!==openedDate||
     (fromDay!=null&&(selectedDate!==fromDay||row.date!==fromDay||!planDates(trip).includes(fromDay)))){
    retireDetails();return false;
  }
  if(remoteOwner){
    const lease=detailCloud?.currentSessionLease?.();
    if(!detailCloud?.refreshOwnedItineraryProjection||window.TravelMateCloud!==detailCloud||
       !openedLease?.lineage||lease?.lineage!==openedLease.lineage||lease.actor!==c.userId||
       lease.generation!==c.generation||!(lease.expiresAt>Date.now())||!(openedLease.expiresAt>Date.now())){
      retireDetails();return false;
    }
  }
  return true;
}
async function saveDetail(control) {
  if(detailSaving||control.disabled||!detailCurrent(control))return;
  if(control===note&&noteConflict){ feedback.textContent=conflictMessage;return; }
  var key=control===complete?'done':'notes';
  var value=control===complete?complete.checked:note.value;
  var other=control===complete?note:complete;
  var restoreCompletionFocus=control===complete&&document.activeElement===complete;
  function trackCompletionFocus(event) {
    if(event.target!==complete)restoreCompletionFocus=false;
  }
  if(restoreCompletionFocus)document.addEventListener('focusin',trackCompletionFocus,{signal:a.controller.signal});
  detailSaving=true;other.disabled=true;retryNote.disabled=true;
  try {
    await submitActivityControl(control,feedback,()=>detailCurrent(control),async view=>{
      var writeScope=detailScope;
      if(localOnly){
        // A previous save in this dialog can have received its exact ACK since local readback.
        const base=detailScope.trip, now=context();
        const advanced=remoteOwner && base.syncMutationId && now?.trip.cloudRevision===base.cloudRevision+1;
        writeScope=await refreshActivityOwner(advanced?now:detailScope,view.current);
        if(advanced){
          const ack=writeScope.trip.syncSaveAck;
          if(!ack || ack.mutationId!==base.syncMutationId || ack.actorId!==c.userId ||
             ack.ownerId!==base.ownerId || ack.tripId!==base.id || ack.baseRevision!==base.cloudRevision ||
             ack.revision!==writeScope.trip.cloudRevision || ack.timestamp!==writeScope.trip.cloudUpdatedAt)
            throw Error('REBASE_REQUIRED');
        }
        const before=uniquePlanRecord(detailScope.trip.activities,id);
        const latest=uniquePlanRecord(writeScope.trip.activities,id);
        if(!view.current() || window.TravelMatePlanner!==planner || !before || !latest ||
           before[key]!==latest[key])throw Error('ACTIVITY_CONTEXT_CHANGED');
      }
      var result=key==='done'?planner.setActivityDone(writeScope,id,value,view):planner.setActivityNote(writeScope,id,value,view);
      return existingActivityReceipt(result,writeScope,id,localOnly,response=>{
        var saved=context()?.trip.activities?.find(activity=>String(activity.id)===String(id));
        return response===true&&saved&&(key==='done'?Boolean(saved.done)===value:String(saved.notes??'')===value);
      });
    },()=>{
      const before=uniquePlanRecord(detailScope.trip.activities,id);
      const latest=mountedProjection(a,control,detailScope);
      const saved=uniquePlanRecord(latest?.trip.activities,id);
      // The owner refresh can confirm a row with no note yet. A disappearing value is different.
      const lostNote=remoteOwner&&saved?.notes===undefined&&(before?.notes!==undefined||control===note);
      if(!before||!saved||!belongsToPlan(saved,latest.trip)||lostNote){
        retireDetails();return;
      }
      // A successful field merge can also bring back a newer value for the other control.
      // Never advance the draft's write baseline past an unseen note.
      const previousText=String(before.notes??''), savedText=String(saved.notes??'');
      if(control===note || (!noteConflict && retryNote.hidden && note.value===previousText)){
        if(note.value!==savedText)note.value=savedText;
        retryNote.hidden=true;
      }else if(noteConflict || previousText!==savedText){
        noteConflict=true;
        feedback.textContent=conflictMessage;
      }
      complete.checked=!!saved.done;
      detailScope=latest;
      enhance();
    },localOnly,error=>{
      if(control===complete){
        var canonical=context()?.trip.activities?.find(activity=>String(activity.id)===String(id));
        complete.checked=Boolean(canonical?.done);
        if(error.message!=='ACTIVITY_LOCAL_PENDING') feedback.textContent='הסימון לא נשמר. מוצג המצב השמור.';
      }else{
        retryNote.hidden=false;
        if(error.message!=='ACTIVITY_LOCAL_PENDING') feedback.textContent='תוכן ההערה לא נשמר. הטיוטה נשארה פתוחה.';
      }
    });
  } finally {
    document.removeEventListener('focusin',trackCompletionFocus);
    detailSaving=false;other.disabled=false;retryNote.disabled=false;
    if(retiredDetails)retireDetails();
    if(restoreCompletionFocus&&document.activeElement===document.body&&
       mountedActivity(a,complete,detailScope)&&!complete.disabled&&
       complete.getClientRects().length&&!complete.closest('[hidden],[inert]')){
      complete.focus({preventScroll:true});
    }
  }
}
listen(a,complete,'change',()=>saveDetail(complete));
function noteChanged() {
  const record=uniquePlanRecord(detailScope.trip.activities,id);
  return !!record && (noteConflict || note.value!==String(record.notes??''));
}
function holdDetailExit() {
  if(!detailCurrent(note))return false;
  if(detailSaving){
    feedback.textContent='השמירה עדיין מתבצעת. המתינו לסיום ונסו שוב.';
    rearmActivity(a);
    return true;
  }
  if(!noteChanged())return false;
  if(a.releaseDiscard)return true;
  // Esc can precede change/blur. Moving focus into this confirmation must
  // neither submit the field nor retry a previously rejected write.
  const box=el('section','v121-discard');
  box.dataset.discardConfirm='';
  box.setAttribute('role','alertdialog');box.setAttribute('aria-modal','true');
  box.setAttribute('aria-label','הערה שלא נשמרה');
  const siblings=Array.from(a.root.children,node=>({node,inert:node.inert}));
  function keep(){
    a.releaseDiscard?.();
    if(detailCurrent(note))note.focus();
    else a.root.querySelector('.v121-activity-header > button')?.focus();
    rearmActivity(a);
  }
  a.noteExitVersion=(a.noteExitVersion||0)+1;
  const keepButton=btn('המשך עריכה',keep,'',a);
  box.append(el('h2','','ההערה לא נשמרה'),keepButton,
    btn('יציאה ללא שמירה',()=>retire(),'',a));
  a.back=keep;
  a.releaseDiscard=()=>{
    siblings.forEach(({node,inert})=>{node.inert=inert;});
    box.remove();a.releaseDiscard=null;a.back=null;
  };
  siblings.forEach(({node})=>{node.inert=true;});
  a.root.append(box);keepButton.focus();rearmActivity(a);
  return true;
}
a.holdDetailExit=holdDetailExit;
listen(a,a.root,'click',event=>{
  if(event.target.closest('[data-v121-view]') && holdDetailExit()){
    event.preventDefault();event.stopImmediatePropagation();
  }
},true);
listen(a,note,'change',()=>{if(!a.releaseDiscard)saveDetail(note);});
personal.append(el('h2','','הפעילות שלך'),doneLabel,note,retryNote,feedback);
body.append(routeField,tools,status,card,personal,btn('עריכת הפעילות',()=>{if(detailCurrent(note)&&!holdDetailExit())editor(id,trigger);},'v121-primary',a));
var remove=removeActivityControl(a,id,c,()=>detailSaving,detailCurrent);
if(remove)body.append(remove);
// A local change can retire this row while the detail is still visible.
function recheckDetail() {
  if(!attached(a,note) || !detailCurrent(note))return;
  refreshContacts();
  if(detailSaving || note.disabled || remoteOwner)return;
  // Local notifications may arrive mid-edit. Never acknowledge a draft or rebase an unseen edit.
  const latest=mountedProjection(a,note,detailScope);
  const row=uniquePlanRecord(latest?.trip.activities,id);
  const before=uniquePlanRecord(detailScope.trip.activities,id);
  if(!before || !row || !belongsToPlan(row,latest.trip) || row.date!==openedDate){
    retireDetails();return;
  }
  const previousText=String(before.notes??''), incoming=String(row.notes??'');
  if(!noteConflict && retryNote.hidden && note.value===previousText){
    if(note.value!==incoming)note.value=incoming;
  }else if(previousText!==incoming){
    noteConflict=true;
    feedback.textContent=conflictMessage;
    retryNote.hidden=true;
  }
  complete.checked=!!row.done;
  detailScope=latest;
}
window.addEventListener('travelmate:local-trips-updated',recheckDetail,{signal:a.controller.signal});
window.addEventListener('storage',recheckDetail,{signal:a.controller.signal});
document.addEventListener('travelmate:planner-rendered',recheckDetail,{signal:a.controller.signal});
// A projected itinerary may omit the owner's existing note. Never edit a blank substitute.
if(!remoteOwner)presentMap();
else if(detailCurrent(note)){
  let deadline=openedLease.expiresAt,timer;
  function watchNoteLease(){
    clearTimeout(timer);
    if(!detailCurrent(note))return;
    deadline=Math.min(deadline,detailCloud.currentSessionLease()?.expiresAt||0);
    if(deadline<=Date.now())return retireDetails();
    timer=setTimeout(watchNoteLease,Math.min(deadline-Date.now(),2147483647));
  }
  const unsubscribe=detailCloud.onSessionLeaseChange?.(watchNoteLease);
  a.controller.signal.addEventListener('abort',()=>{
    clearTimeout(timer);unsubscribe?.();note.value='';
  },{once:true});
  watchNoteLease();
  if(retiredDetails)return;
  window.addEventListener('focus',()=>detailCurrent(note),{signal:a.controller.signal});
  document.addEventListener('visibilitychange',()=>detailCurrent(note),{signal:a.controller.signal});
  if(item.notes!==undefined){presentMap();return;}
  const here=()=>detailCurrent(note);
  complete.disabled=note.disabled=true;
  feedback.textContent='טוען את פרטי הפעילות…';
  refreshActivityOwner(c,here).then(scope=>{
    if(!here())return;
    const row=uniquePlanRecord(scope.trip.activities,id);
    if(!row||!belongsToPlan(row,scope.trip))throw Error('ACTIVITY_CONTEXT_CHANGED');
    detailScope=scope;
    // The initial owner projection can omit the note, map and saved-place relationship.
    refreshContacts();
    presentMap();
    if(!here())return;
    note.value=row.notes??'';
    complete.checked=!!row.done;
    feedback.textContent='';
    complete.disabled=note.disabled=false;
  }).catch(()=>{
    if(here())retireDetails();
  });
}
}

 function deriveCalendarItem(api,item) {
  const {kind,tripId,record}=item;
  // Existing string activity IDs keep their calendar UID across the bulk and selected views.
  const id=record.id==null ? '' : String(record.id);
  return api.deriveEvent({id:String(tripId)}, {...record,
   id:kind==='place' && id ? JSON.stringify(['place',id]) : id});
 }
 // The export contract carries floating local times. Show those exact fields
 // without interpreting them as UTC or converting to the device's time zone.
 function showCalendarPreview(box,event) {
  function stamp(label,value){
   const field=el('span','v121-event-boundary');
   const date=value.slice(6,8)+'.'+value.slice(4,6)+'.'+value.slice(0,4);
   const time=value.slice(9,11)+':'+value.slice(11,13);
   const clock=el('bdi','',date+' · '+time);
   clock.dir='ltr';
   field.append(el('span','',label),clock);
   return field;
  }
  const name=el('strong','',event.title);
  name.dir='auto';
  box.dataset.localEventPreview='';
  box.replaceChildren(name,stamp('התחלה',event.start),stamp('סיום',event.end));
  if(event.location){
   const place=el('bdi','',event.location);
   place.dir='auto';
   box.append(place);
  }
 }
 function singleCalendarControl(container, read, isCurrent, original=read(), signal) {
  let busy = false, prepared = null, googleVersion = 0;
  const feedback=el('small');
  feedback.setAttribute('role','status');
  const expected=JSON.stringify(original);
  function googleOnline(){return window.navigator?.onLine===true;}
  function currentItem(){
   if(!isCurrent())return false;
   if(JSON.stringify(read())===expected)return true;
   resetGoogle();
   feedback.textContent='פרטי האירוע השתנו. יש לפתוח אותו מחדש לפני הייצוא.';
   return false;
  }
  async function exportItem(button, consume) {
   if(!original || button.disabled || busy || !currentItem())return;
   busy=true;
   button.setAttribute('aria-busy','true');
   try {
    if(!window.TravelMateCalendarExportUI?.download){
     const features=window.TravelMateFeatures;
     // Loading Plan can rebuild Places and detach the control that requested export.
     if(features?.ensureCalendarExport)await features.ensureCalendarExport();
     else await features?.load('plan');
    }
    if(!currentItem())return;
    const api=window.TravelMateCalendarExport, exporter=window.TravelMateCalendarExportUI;
    if(!exporter?.download || !api?.eligible(original.record)){
     feedback.textContent='נדרשים תאריך תקין ושעת התחלה מדויקת.';
     return;
    }
    const event=await deriveCalendarItem(api,original);
    if(event && currentItem())consume(event,api,exporter);
   }catch(error){
    if(isCurrent())feedback.textContent='לא ניתן להכין את הייצוא. אפשר לנסות שוב.';
   }finally{
    busy=false;
    if(button.isConnected)button.removeAttribute('aria-busy');
   }
  }
  const control=btn('הורדת ICS לפריט הזה',()=>exportItem(control,(event,api,exporter)=>{
   exporter.download(event);
   feedback.textContent='נוצר קובץ ICS עם האירוע שנבחר בלבד.';
  }));
  const preview=el('p','v121-activity-share-preview');
  const openGoogle=btn('פתיחה מפורשת ב-Google Calendar',()=>{
   if(!prepared || !googleOnline() || !currentItem() || !openGoogle.isConnected)return;
   window.open(window.TravelMateCalendarExport.googleUrl(prepared),'_blank','noopener,noreferrer');
  });
  function resetGoogle(){
   googleVersion++;
   prepared=null;
   if((document.activeElement===openGoogle || (document.activeElement===google && !googleOnline())) &&
      control.isConnected && !control.disabled && isCurrent())control.focus();
   if(preview.parentNode)preview.remove();
   if(openGoogle.parentNode)openGoogle.remove();
  }
  const google=btn('תצוגה מקדימה ב-Google Calendar',()=>{
   if(!googleOnline()){
    resetGoogle();
    feedback.textContent='Google Calendar אינו זמין ללא רשת.';
    return;
   }
   const revision=googleVersion;
   void exportItem(google,event=>{
    if(revision!==googleVersion || !googleOnline())return;
    prepared=event;
    showCalendarPreview(preview,event);
    google.after(preview,openGoogle);
    feedback.textContent='פתיחה ב-Google תעביר את פרטי האירוע המוצגים בלבד.';
   });
  });
  openGoogle.dataset.calendarConfirm='';
  control.dataset.waveSingleIcs='';
  google.dataset.waveSingleGoogle='';
  const initial=original?.record;
  const api=window.TravelMateCalendarExport;
  control.disabled=!(initial && (api?.eligible(initial) ?? Boolean(initial.date && initial.time &&
    !['flexible','free','window','time-window','time_window'].includes(initial.scheduleMode))));
  function syncGoogleAvailability(){
   resetGoogle();
   google.disabled=control.disabled || !googleOnline();
   if(control.disabled)feedback.textContent='נדרשים תאריך תקין ושעת התחלה מדויקת.';
   else if(google.disabled)feedback.textContent='Google Calendar אינו זמין ללא רשת.';
   else feedback.textContent='';
  }
  if(signal){
   for(const name of ['offline','online'])window.addEventListener(name,syncGoogleAvailability,{signal});
  }
  syncGoogleAvailability();
  container.append(control,google,el('small','','השעה מיוצאת כשעה מקומית. יש לבדוק את אזור הזמן ביומן לפני ייבוא.'),feedback);
  return control;
 }
 function calendarRecord(kind,tripId,item,allowMissingId=false) {
  if(!item || (!allowMissingId && (item.id==null || String(item.id)==='')))return null;
  return {kind,tripId,record:{id:item.id,title:item.title,name:item.name,date:item.date,time:item.time,duration:item.duration,
   scheduleMode:item.scheduleMode,timingMode:item.timingMode,flexibility:item.flexibility,locationName:item.locationName,address:item.address}};
 }
 function calendarRows(trip,day){
  const dates=planDates(trip);
  const visible=planDisplayRows(trip,true);
  // Only an in-scope activity can claim a scheduled place. Count potential
  // identity collisions separately, before excluding any rows.
  const source=Array.isArray(trip.activities)?trip.activities:[];
  const schedule={id:trip.id,ownerId:trip.ownerId,activities:source.filter(item=>visible.has(item)),
   savedPlaces:pendingSavedVisits(trip,day)?[]:trip.savedPlaces||[]};
  const onDate=item=>!day || item.date===day;
  const blocked=new Set(),seen=new Map();
  for(const row of source){
   if(row?.id==null || row.id==='')continue; // keep legacy no-ID calendar events
   const id=String(row.id).trim();
   if(!visible.has(row) || String(row.id)!==id || seen.has(id) && seen.get(id)!==row.date)blocked.add(id);
   seen.set(id,row.date);
  }
  // Same-day duplicates remain visible to the existing duplicate-UID stop.
  const activities=schedule.activities.filter(item=>onDate(item) &&
   (item.id==null || item.id==='' || !blocked.has(String(item.id).trim()))).map(record=>({kind:'activity',record}));
  const places=schedule.savedPlaces.filter(item=>visible.has(item) && onDate(item) && legacyScheduledPlace(schedule,item.id,dates)===item)
   .map(record=>({kind:'place',record}));
  return activities.concat(places).sort((left,right)=>String(left.record.time||'').localeCompare(String(right.record.time||'')));
 }
 // A limited cached view omits ownership, deletion and link fields. Its dates
 // alone cannot prove that a separate saved visit belongs on the schedule.
 function pendingSavedVisits(trip,day) {
  const cloud=window.TravelMateCloud;
  if(!trip.ownerId || trip.ownerId!==cloud?.currentUserId?.() ||
     (trip.cloudRevision==null && !trip.cloudUpdatedAt && trip.syncStatus!=='synced'))return false;
  return trip.savedPlaces?.some(row=>row?.date && (!day || row.date===day)) &&
    cloud.budgetProjectionState?.(trip.id,trip.ownerId,trip.cloudRevision)!=='available';
 }
 // Losing a display-bound read (for example, leaving details) must not
 // require a reload. Only the current owner can explicitly re-read this day.
 function savedVisitRecovery(scope,day,here,refresh,signal){
  const box=el('div','v121-visit-recovery');
  const waiting='שיבוצי המקומות השמורים ממתינים לאימות.';
  const checking='בודקים את שיבוצי המקומות השמורים…';
  const note=el('p','',waiting);
  note.setAttribute('role','status');
  box.append(note);
  const baseline=scope.trip, cloud=window.TravelMateCloud;
  if(!cloud?.refreshOwnedItineraryProjection || scope.userId!==baseline.ownerId ||
     !Number.isSafeInteger(baseline.cloudRevision) || baseline.cloudRevision<1 ||
     baseline.syncStatus!=='synced' || !planDates(baseline).includes(day))return box;
  const route=location.href;
  function hereNow(){
   if(!box.isConnected || box.closest('[inert],[hidden]') || !here() || route!==location.href ||
      document.body.dataset.tripView!=='plan' || window.TravelMateCloud!==cloud)return false;
   const latest=contactTrip(scope);
   return latest && latest.cloudRevision===baseline.cloudRevision &&
    latest.cloudUpdatedAt===baseline.cloudUpdatedAt && latest.syncMutationId===baseline.syncMutationId &&
    planDates(latest).includes(day);
  }
  const offline='אין חיבור לרשת. אחרי החיבור אפשר לנסות שוב.';
  function connected(){
   if(box.isConnected && note.textContent===offline)note.textContent=waiting;
  }
  function unavailable(){
   note.textContent=offline;
   window.addEventListener('online',connected,{once:true,signal});
  }
  const retry=btn('אימות מחדש של השיבוצים',async()=>{
   if(retry.hasAttribute('aria-busy') || !hereNow())return;
   if(navigator.onLine===false){
    unavailable();
    return;
   }
   retry.setAttribute('aria-busy','true');
   retry.setAttribute('aria-disabled','true');
   note.textContent=checking;
   try{
    const latest=await refreshActivityOwner(scope,hereNow);
    if(!hereNow())return;
    if(pendingSavedVisits(latest.trip,day))throw Error('SAVED_VISITS_UNAVAILABLE');
    refresh();
   }catch(_){
    if(hereNow()){
     if(navigator.onLine===false)unavailable();
     else note.textContent='האימות לא הושלם. אפשר לנסות שוב.';
    }
   }finally{
    // Plan can remain mounted underneath a calendar or detail dialog.
    if(note.isConnected && note.textContent===checking)note.textContent=waiting;
    retry.removeAttribute('aria-busy');
    retry.removeAttribute('aria-disabled');
   }
  });
  retry.dataset.verifySavedVisits=day;
  box.append(retry);
  return box;
 }
 function calendarDayItems(trip,day) {
  return calendarRows(trip,day).map(({kind,record})=>calendarRecord(kind,trip.id,record,kind==='activity'));
 }
 var savedActivityFocus=null, planActionFocus=null, legacyPlaceVisit=null;
 function planDates(trip) {
  const days=[];
  const civil=value=>typeof value==='string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value+'T12:00:00Z')) && new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
  if(!civil(trip.start) || (trip.end!=null && (!civil(trip.end) || trip.end<trip.start)) ||
     !['number','string'].includes(typeof trip.days) || !/^\d+$/.test(String(trip.days)) ||
     !Number.isSafeInteger(Number(trip.days)))return days;
  const date=new Date(trip.start+'T12:00:00Z');
  for(let index=0;index<Math.min(60,Number(trip.days));index++){
   const day=date.toISOString().slice(0,10);
   if(date.getUTCFullYear()>9999 || (trip.end!=null && day>trip.end))break;
   days.push(day);
   date.setUTCDate(date.getUTCDate()+1);
  }
  return days;
 }
 function legacyScheduledPlace(trip,id,dates=planDates(trip)) {
  const place=uniquePlanRecord(trip.savedPlaces,id);
  if(!belongsToPlan(place,trip) || !scopedPlanReference(place))return null;
  if(typeof place.name!=='string' || !place.name.trim() || !dates.includes(place.date) ||
     !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(place.time||'') ||
     (place.linkedActivityId!=null && place.linkedActivityId!==''))return null;
  const mode=window.TravelMateTripContext?.scheduleMode(place);
  if(mode!=='fixed' && mode!=='planned')return null;
  if((trip.activities||[]).some(item=>belongsToPlan(item,trip) &&
     (!Object.hasOwn(item,'ownerId') || item.ownerId!=null) && (!Object.hasOwn(item,'tripId') || item.tripId!=null) &&
     [item.savedPlaceId,item.linkedHotelId].some(ref=>planReferenceId(ref) && String(ref)===String(id))))return null;
  return place;
 }
 function savedPlacePlanContext(scope) {
  const c=context();
  return c && document.body.dataset.tripView==='plan' && String(c.trip.id)===scope.tripId &&
     String(c.trip.ownerId)===scope.ownerId && c.userId===scope.userId && c.epoch===scope.epoch &&
     c.generation===scope.generation ? c : null;
 }
 function savedPlanTarget(root,id,isPlace) {
  const rows=[...root.querySelectorAll(isPlace?'[data-wave-saved-place-id]':'.v121-plan-row')];
  const row=rows.find(node=>node.dataset[isPlace?'waveSavedPlaceId':'waveActivityId']===id);
  return isPlace?row:row?.querySelector('[data-wave-activity-open]');
 }
 function focusSavedPlanTarget(id,scope,isPlace=false) {
  const target=savedPlanTarget(document,id,isPlace);
  if(!target)return false;
  target.focus();
  if(document.activeElement===target)savedActivityFocus={id,element:target,scope,isPlace};
  return true;
 }
 function openLegacySavedPlace(scope,id,returnToPlace) {
  const c=savedPlacePlanContext(scope);
  const place=c && legacyScheduledPlace(c.trip,id);
  if(!place || typeof returnToPlace!=='function')return false;
  legacyPlaceVisit={scope:c,returnToPlace};
  selectedDate=place.date;
  collapsedDays.delete(selectedDate);
  enhance();
  return focusSavedPlanTarget(id,c,true);
 }
 function returnFromPlan() {
  const visit=legacyPlaceVisit;
  legacyPlaceVisit=null;
  if(visit && current(visit.scope) && visit.returnToPlace())return;
  window.TravelMateHistory.returnToOverview();
 }
 function freeTimeWindows(trip,day){
  return window.TravelMateTripContext?.freeTimeWindowsForDate(trip,day,{startTime:'09:00',endTime:'22:00',minimumMinutes:45,bufferMinutes:10})||[];
 }
 function sameFreeWindow(trip,slot){
  return freeTimeWindows(trip,slot.date).some(gap=>['startTime','endTime','beforeId','afterId'].every(key=>gap[key]===slot[key]));
 }
 function windowFitsDraft(scope,slot,fields){
  const time=/^([01]\d|2[0-3]):[0-5]\d$/;
  const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
  const duration=Number(fields.duration);
  return scope&&fields.date===slot.date&&time.test(fields.time)&&Number.isInteger(duration)&&duration>0&&
   fields.time>=slot.startTime&&minutes(fields.time)+duration<=minutes(slot.endTime)&&
   (fields.scheduleMode!=='window'||(fields.timeWindowStart>=slot.startTime&&fields.timeWindowEnd<=slot.endTime))&&sameFreeWindow(scope.trip,slot);
 }
 function openFreeTime(scope, day, trigger) {
  if(!current(scope) || document.body.dataset.tripView!=='plan' || !trigger.isConnected ||
     !planDates(scope.trip).includes(day))return;
  const previousVisit=legacyPlaceVisit;
  window.TravelMatePlaces40?.openFreeTimeFromPlan?.(scope,day,trigger,slot=>returnFromFreeTime(scope,day,previousVisit,slot));
 }
 function returnFromFreeTime(scope,day,previousVisit,slot){
   if(!current(scope)||context()?.trip.ownerId!==scope.trip.ownerId)return;
   const controller=new AbortController(), timer=setTimeout(finish,2500);
   function finish(){clearTimeout(timer);controller.abort();}
   function restore(){
    if(controller.signal.aborted || document.body.dataset.tripView!=='plan')return;
    finish();
    const latest=context();
    if(!current(scope) || !planDates(latest.trip).includes(day))return;
    legacyPlaceVisit=previousVisit;
    selectedDate=day;
    enhance();
    const control=document.querySelector('[data-wave-plan-free-time]');
    if(control){
     control.closest('details').open=true;control.focus({preventScroll:true});
     if(slot?.date===day&&sameFreeWindow(latest.trip,slot))editor(null,control,day,slot);
     else if(slot){
      const notice=el('p','','החלון שנבחר כבר אינו זמין.');
      notice.setAttribute('role','status');document.querySelector('.v121-plan-native')?.append(notice);
     }
    }
   }
   window.addEventListener('travelmate:viewchange',restore,{signal:controller.signal});
   window.addEventListener('travelmate:account-context-changed',finish,{once:true,signal:controller.signal});
   window.addEventListener('pagehide',finish,{once:true,signal:controller.signal});
   window.TravelMateHistory.navigate('plan');
   restore();
 }
 function openSavedActivity(scope,id,placeId) {
  const c=savedPlacePlanContext(scope);
  if(!c)return false;
  const items=(c.trip.activities||[]).filter(entry=>String(entry.id)===id);
  const places=(c.trip.savedPlaces||[]).filter(entry=>String(entry.id)===placeId);
  if(items.length!==1 || places.length!==1 || String(items[0].savedPlaceId)!==placeId ||
     String(places[0].linkedActivityId)!==id)return false;
  selectedDate=items[0].date;
  collapsedDays.delete(selectedDate);
  enhance();
  return focusSavedPlanTarget(id,c);
 }
 function openTripCalendar(trigger, directExport) {
  var scope = context();
  if (!scope) return;
  var selected = selectedDate || planDates(scope.trip)[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selected || '')) return;
  var month = new Date(selected + 'T12:00:00Z');
  month.setUTCDate(1);
  var formatter = new Intl.DateTimeFormat('he-IL', { month:'long', year:'numeric', timeZone:'UTC' });
  var dateLabel = new Intl.DateTimeFormat('he-IL', { day:'numeric', month:'long', year:'numeric', timeZone:'UTC' });
  function formatDay(key) { return dateLabel.format(new Date(key + 'T12:00:00Z')); }
  function makeUnavailable(text, target, parent) {
   var control = el('button', '', text + ' — לא זמין');
   control.type = 'button';
   control.disabled = true;
   control.dataset.v121TargetScreen = target;
   parent.append(control);
  }
  function setBack(label, action) {
   var back = active.root.querySelector('.v121-activity-header > .v121-round');
   back.setAttribute('aria-label', label);
   listen(active, back, 'click', function (event) {
    event.stopImmediatePropagation();
    action();
   }, true);
  }
  function agendaTime(record) {
   const label=el('small','',record.time || 'ללא שעה');
   // Only show a range for a real, precisely timed duration. Wall times are trip-local.
   const clock=window.TravelMateTripContext?.clockTime;
   if (!clock || !record.duration || !window.TravelMateCalendarExport?.eligible(record)) return label;
   const [hour,minute]=record.time.split(':').map(Number);
   const end=hour*60+minute+Number(record.duration);
   const range=el('bdi','',record.time+'–'+clock(end));
   range.dir='ltr';
   label.replaceChildren(range);
   const days=Math.floor(end/1440);
   if (days) label.append(days===1?' למחרת':' בעוד '+days+' ימים');
   return label;
  }
  // Both calendar entry points must return to the same live trip and session.
  function launchCalendarEditor(origin,editScope,id,control,status,unchanged) {
    const route=location.href, cloud=window.TravelMateCloud, lease=cloud?.currentSessionLease?.();
    let departed=false;
    function currentReturn(){
     const visit=context(), live=cloud?.currentSessionLease?.();
     return !departed&&location.href===route&&document.body.dataset.tripView==='plan' &&
      window.TravelMateCloud===cloud&&lease?.actor===editScope.userId&&!!lease.lineage &&
      live?.actor===lease.actor&&live.generation===editScope.generation&&live.lineage===lease.lineage &&
      live.expiresAt>Date.now()&&sameProjection(editScope,visit)&&visit.trip.ownerId===editScope.trip.ownerId;
    }
    if(!currentReturn()){
     if(!status.isConnected)control.before(status);
     status.textContent='לא ניתן לאמת את הטיול. יש לחזור לתוכנית ולפתוח את היומן מחדש.';
     return;
    }
    editor(id,control,selected,null,{
     current:currentReturn,unchanged,
     restore(saved){
      if(!currentReturn()){retire(false);return;}
      if(id==null){
       if(!saved){renderCalendar({add:true});return;}
       const trip=context().trip, row=uniquePlanRecord(trip.activities,saved.activityId);
       if(!row || !belongsToPlan(row,trip) || String(saved.tripId)!==String(trip.id) ||
          !planDates(trip).includes(row.date)){renderCalendar('day');return;}
       selected=row.date;month=new Date(selected+'T12:00:00Z');month.setUTCDate(1);
       renderCalendar({saved});
       return;
      }
      const item=uniquePlanRecord(context().trip.activities,id);
      if(saved&&item&&item.date!==selected){
       selected=item.date;month=new Date(selected+'T12:00:00Z');month.setUTCDate(1);
      }
      if(item){renderEvent(item);active?.root.querySelector('[data-calendar-full-editor]')?.focus();}
      else renderCalendar('day');
     }
    });
    if(!active||active===origin)return;
    const options={signal:active.controller.signal};
    function trackRoute(){if(location.href!==route||document.body.dataset.tripView!=='plan')departed=true;}
    window.navigation?.addEventListener('currententrychange',trackRoute,options);
    window.addEventListener('popstate',trackRoute,options);
    window.addEventListener('travelmate:viewchange',trackRoute,options);
  }
  function renderCalendar(focus,currentBody) {
   const latest = context();
   if (!sameProjection(scope,latest) || latest.trip.ownerId!==scope.trip.ownerId || document.body.dataset.tripView !== 'plan') return;
   var trip = latest.trip;
   var eligibleDays = new Set(planDates(trip));
   var body = currentBody || shell('44', 'לוח השנה של הטיול', trip, trigger);
   var a = active;
   var header = el('div', 'v121-calendar-month');
   var monthTitle = el('h2', '', formatter.format(month));
   var move = function (offset) {
    month.setUTCMonth(month.getUTCMonth() + offset);
    selected = month.toISOString().slice(0,10);
    renderCalendar(offset < 0 ? 'previous' : 'next');
   };
   var previous = btn('חודש קודם', () => move(-1), '', a);
   var next = btn('חודש הבא', () => move(1), '', a);
   [[previous,'חודש קודם','chevron-right'],[next,'חודש הבא','chevron-left']].forEach(([control,label,glyph])=>{control.setAttribute('aria-label',label);control.title=label;control.classList.add('v121-calendar-nav');control.replaceChildren(icon(glyph));});
   header.append(previous, monthTitle, next);
   var grid = el('div', 'v121-calendar-grid');
   grid.setAttribute('role', 'group');
   grid.setAttribute('aria-label', 'בחירת יום ביומן');
   ['א','ב','ג','ד','ה','ו','ש'].forEach(day => grid.append(el('span','',day)));
   for (var space = 0; space < month.getUTCDay(); space++) grid.append(el('span'));
   var count = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth()+1, 0)).getUTCDate();
   var selectedButton;
   const limited=Boolean(pendingSavedVisits(trip));
   var rows = calendarRows(trip), occupied = new Set(rows.map(item=>item.record.date));
   for (let day = 1; day <= count; day++) {
    let key = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), day)).toISOString().slice(0,10);
    let button = btn(String(day), () => { selected = key; renderCalendar('day'); }, '', a);
    button.setAttribute('aria-label', formatDay(key));
    button.setAttribute('aria-pressed', String(selected === key));
    if (occupied.has(key)) button.dataset.hasActivities = '';
    if (selected === key) selectedButton = button;
    grid.append(button);
   }
   var agenda = el('section', 'v121-activity-card v121-calendar-agenda');
   var daily = rows.filter(item=>item.record.date===selected);
   const weekday=new Intl.DateTimeFormat('he-IL',{weekday:'long',timeZone:'UTC'}).format(new Date(selected+'T12:00:00Z'));
   const heading=el('div','v121-agenda-heading');
   heading.append(el('h2','',weekday+', '+formatDay(selected)));
   if (daily.length) {
    const mixed=daily.some(item=>item.kind==='place');
    const count=daily.length===1 ? (mixed?'אירוע אחד':'פעילות אחת') : daily.length+(mixed?' אירועים':' פעילויות');
    heading.append(el('small','',count));
   }
   agenda.append(heading);
   if (limited && pendingSavedVisits(trip,selected)) {
    const day=selected;
    agenda.append(savedVisitRecovery(latest,day,()=>live(a,body) && selected===day,
      ()=>renderCalendar('day',body),a.controller.signal));
   } else if (!daily.length) {
    var empty = el('p', '', 'אין פעילויות שמורות ביום הזה');
    empty.setAttribute('role','status');
    agenda.append(empty);
   }
   daily.forEach(({kind,record:activity}) => {
    if(kind==='place'){
     // A saved place can be exported, but does not belong in the activity editor.
     const place=el('article','v121-calendar-place'), time=el('bdi','',activity.time);
     time.dir='ltr';
     place.append(icon('location-dot'),el('strong','',activity.name),el('small','','מקום שמור'),time);
     agenda.append(place);
     return;
    }
    var item = btn('', () => renderEvent(activity), '', a);
    item.dataset.calendarActivity = String(activity.id);
    if (!calendarTarget(trip,activity)) {
     item.disabled=true;
     item.title='אי אפשר לזהות את הפעילות הזו באופן חד־משמעי.';
    }
    item.append(icon('calendar-days'),el('strong','',activity.title || 'פעילות'), agendaTime(activity),icon('chevron-left'));
    agenda.append(item);
   });
   var notice=el('p');
   notice.setAttribute('role','status');
   notice.textContent=planSyncMessage(latest);
   if(!notice.textContent && focus?.saved)notice.textContent=focus.saved.remote==='CONFIRMED'
    ? 'הפעילות נשמרה וסונכרנה.' : 'הפעילות נשמרה במכשיר וממתינה לסנכרון.';
   if(notice.textContent)agenda.append(notice);
   var add = btn('הוסף פעילות', () => launchCalendarEditor(a,latest,null,add,notice), 'v121-primary', a);
   add.prepend(icon('plus'));
   add.disabled = !eligibleDays.has(selected);
   if (add.disabled) {
    add.title = 'אפשר להוסיף פעילות רק בימי התוכנית';
    agenda.append(el('p','','היום מחוץ לימי התוכנית. אפשר לעיין בו ביומן.'));
   }
   body.classList.add('v121-calendar-body');
   body.replaceChildren(header, grid, agenda, add);
   var exportButton = btn('ייצוא ליומן', () => renderExport(false), '', a);
   var exportApi = window.TravelMateCalendarExport;
   exportButton.disabled = !exportApi || !eligibleDays.has(selected) || !daily.some(item=>exportApi.eligible(item.record));
   body.append(exportButton);
   // A sync can change time, eligibility or day without changing the saved
   // place proof. Refresh the agenda, not the overlay, its dock or header.
   function calendarState(source,items) {
    return JSON.stringify([source.start,source.end,source.days,planSyncMessage(latest),Boolean(pendingSavedVisits(source,selected)),
     items.map(({kind,record})=>record.date!==selected ? record.date :
      [calendarRecord(kind,source.id,record,true),kind==='activity' && Boolean(calendarTarget(source,record))])]);
   }
   const shown=calendarState(trip,rows);
   a.refreshCalendar=function(){
    if(!live(a,body))return;
    const now=context()?.trip;
    if(!now || now.ownerId!==trip.ownerId || shown===calendarState(now,calendarRows(now)))return;
    const button=document.activeElement;
    const focus=button===exportButton?'export':button===add?{add:true}:button===previous?'previous':
     button===next?'next':grid.contains(button)?{day:button.textContent}:
     agenda.contains(button)?{event:button.dataset.calendarActivity}:null;
    renderCalendar(focus,body);
   };
   if(!currentBody){
    const refresh=()=>a.refreshCalendar();
    const options={signal:a.controller.signal};
    window.addEventListener('travelmate:trip-finance-authority-changed',refresh,options);
    window.addEventListener('travelmate:local-trips-updated',refresh,options);
    document.addEventListener('travelmate:planner-rendered',refresh,options);
    setBack('חזרה לתוכנית', () => retire());
    a.back = () => retire();
   }
   if (focus === 'verify') (agenda.querySelector('[data-verify-saved-visits]') || selectedButton || previous).focus();
   else if (focus === 'previous') previous.focus();
   else if (focus === 'next') next.focus();
   else if (focus === 'day') selectedButton?.focus();
   else if (focus?.day) [...grid.querySelectorAll('button')].find(button=>button.textContent===focus.day)?.focus();
   else if (focus === 'export') (exportButton.disabled ? selectedButton || previous : exportButton).focus();
   else if (focus?.add) (add.disabled ? selectedButton || previous : add).focus();
   else if (focus) {
    const target=focus.saved ? String(focus.saved.activityId) : focus.event ?? focus;
    var item = [...agenda.querySelectorAll('[data-calendar-activity]')].find(
     node => !node.disabled && node.dataset.calendarActivity === target);
    (item || selectedButton || previous).focus();
   }
  }
  function renderExport(fromPlan) {
   const visit=context();
   if (!sameProjection(scope,visit) || visit.trip.ownerId!==scope.trip.ownerId || document.body.dataset.tripView!=='plan') return;
   var api = window.TravelMateCalendarExport, exporter = window.TravelMateCalendarExportUI;
   if (!api || !exporter) return;
   const {trip}=visit, entries=calendarDayItems(trip,selected);
   const snapshot=JSON.stringify(entries), planDay=selectedDate;
   var body = shell('45', 'ייצוא ליומן', trip, trigger);
   var a = active;
   var card = el('section','v121-activity-card'), actions = el('section','v121-activity-card');
   var status = el('p','','מכין את פרטי האירועים…');
   status.setAttribute('role','status');
   var photoCard = el('header','v121-calendar-export-cover');
   photoCard.append(el('small','','ייצוא מידע מאושר בלבד'),el('h2','','שתף את היום ביומן'));
   card.append(el('h2','','מה יוצא?'));
   if(pendingSavedVisits(trip,selected)){
    // Return to the same day. An export snapshot is never amended in place.
    card.append(el('p','','שיבוצי מקומות שטרם אומתו לא נכללים בייצוא.'));
    if(Number.isSafeInteger(trip.cloudRevision) && trip.cloudRevision>0 && trip.syncStatus==='synced' &&
       window.TravelMateCloud?.refreshOwnedItineraryProjection && planDates(trip).includes(selected)){
     const verify=btn('לאימות השיבוצים ביומן',()=>{
      if(stillCurrent())renderCalendar('verify');
     },'',a);
     verify.dataset.calendarVerify='';
     card.append(verify);
    }
   }
   entries.forEach(({record}) => {
    var row = el('article','v121-calendar-export-row');
    row.append(el('strong','',record.title || record.name || 'פעילות'),el('small','',api.eligible(record) ? 'כלול · '+record.time : 'לא ייוצא'));
    card.append(row);
   });
   let invalidated=false, checking=null;
   const originLease=window.TravelMateCloud?.currentSessionLease?.()?.lineage;
   function stillCurrent(signal){
    if(invalidated || !attached(a,body))return false;
    const latest=current(a.context) && context()?.trip;
    const sameDay=document.body.dataset.tripView==='plan' && selectedDate===planDay &&
      latest?.ownerId===trip.ownerId && latest?.id===trip.id && planDates(latest).includes(selected);
    const sameRead=sameDay && originLease && originLease===window.TravelMateCloud?.currentSessionLease?.()?.lineage &&
      visit.userId===trip.ownerId && latest.cloudRevision===trip.cloudRevision &&
      latest.cloudUpdatedAt===trip.cloudUpdatedAt && latest.syncMutationId===trip.syncMutationId;
    const proven=!checking || sameRead &&
      window.TravelMateCloud?.budgetProjectionState?.(trip.id,trip.ownerId,trip.cloudRevision)==='available';
    if(sameDay && proven && JSON.stringify(calendarDayItems(latest,selected))===snapshot){
     if(checking){
      const prior=checking;
      checking=null;
      card.replaceChildren(...prior.rows);
      choice.replaceChildren(...prior.options);
      choice.value=prior.value;
      choice.disabled=download.disabled=false;
      syncGoogle();
      if(document.activeElement===status)(prior.focus?.disabled ? download : prior.focus)?.focus();
     }
     return true;
    }
    // A fresh owner read briefly removes saved visits. Keep no rows, choices
    // or preview in the page until this exact day has been proven again.
    const authority=signal?.type==='travelmate:trip-finance-authority-changed';
    // A list refresh also signals other trips. Their responses can neither
    // grant nor cancel this selection while its own proof is missing.
    if(sameRead && (checking || authority && signal.detail?.checking===true) &&
       (checking || !choice.disabled && !download.disabled) && entries.some(item=>item.kind==='place') && pendingSavedVisits(latest,selected)){
     if(!checking){
      const focus=document.activeElement;
      checking={rows:[...card.childNodes],options:[...choice.childNodes],value:choice.value,
        focus:focus===choice || focus===google ? focus : download};
      status.textContent='פרטי היום אינם מאומתים כרגע. אפשר לחזור ליומן ולנסות שוב.';
      clearTemplate();
      download.disabled=google.disabled=choice.disabled=true;
      choice.replaceChildren();
      card.replaceChildren();
      if([choice,download,google,url,openGoogle].includes(focus)){status.tabIndex=-1;status.focus();}
     }
     return false;
    }
    checking=null;
    invalidated=true;
    download.disabled=true;
    google.disabled=true;
    choice.disabled=true;
    clearTemplate();
    choice.replaceChildren();
    card.replaceChildren();
    status.textContent='התוכנית השתנתה. יש לפתוח מחדש את הייצוא.';
    return false;
   }
   var download = btn('הורדת קובץ ICS', () => {
    if(stillCurrent())exporter.download(events);
   }, 'v121-primary',a);
   download.disabled = true;
   download.prepend(icon('cloud-arrow-down'));
   const choice=el('select'), choiceLabel=el('label','v121-calendar-template-field','אירוע לתבנית');
   choice.dataset.waveGoogleEvent='';choice.disabled=true;
   const placeholder=el('option','','בחרו אירוע');placeholder.value='';choice.append(placeholder);
   choiceLabel.append(choice);
   const preview=el('p','v121-calendar-preview');
   const url=el('input'), urlLabel=el('label','v121-calendar-template-field','כתובת תבנית לדוגמה');
   url.type='text';url.readOnly=true;url.dir='ltr';url.dataset.waveGooglePreview='';urlLabel.hidden=true;urlLabel.append(url);
   var openGoogle = btn('פתיחה מפורשת ב-Google Calendar', () => {
    if(!stillCurrent() || navigator.onLine===false || !openGoogle.isConnected || choice.disabled || choice.value==='')return;
    const event=events[Number(choice.value)];
    if(!event)return;
    const target=api.googleUrl(event);
    if(url.value===target)window.open(target,'_blank','noopener,noreferrer');
   },'',a);
   openGoogle.dataset.calendarConfirm='';
   function clearTemplate(){
    if(preview.parentNode)preview.remove();
    url.value='';
    urlLabel.hidden=true;
    openGoogle.remove();
   }
   var google = btn('Google Calendar', () => {
    if(!stillCurrent() || choice.disabled || choice.value==='')return;
    if(navigator.onLine===false){syncGoogle();return;}
    const event=events[Number(choice.value)];
    if(!event)return;
    url.value=api.googleUrl(event);
    showCalendarPreview(preview,event);
    urlLabel.before(preview);
    urlLabel.hidden=false;
    urlLabel.after(openGoogle);
    status.textContent='התבנית מוצגת במכשיר בלבד. פתיחה ב-Google תעביר את פרטי האירוע המוצגים.';
   },'',a);
   google.disabled=true;
   function syncGoogle(){
    const offline=navigator.onLine===false;
    const unavailable=offline || choice.value==='';
    const focused=document.activeElement;
    if((focused===url || focused===openGoogle || (focused===google && unavailable)) &&
       live(a,download) && !download.disabled)download.focus();
    clearTemplate();
    if(!stillCurrent() || choice.disabled){google.disabled=true;return;}
    google.disabled=unavailable;
    status.textContent=offline ?
     'אין חיבור לרשת. אפשר להוריד קובץ ICS במכשיר.' :
     'מוכן לייצוא מקומי. הערות וקבצים מצורפים לא נכללים.';
   }
   listen(a,choice,'change',syncGoogle);
   // Retire network listeners with this export dialog, including on back.
   for(const name of ['offline','online'])window.addEventListener(name,syncGoogle,{signal:a.controller.signal});
   google.prepend(icon('calendar-plus'));
   actions.classList.add('v121-calendar-export-actions');
   actions.append(el('h2','','בחר דרך ייצוא'),choiceLabel,google,download,urlLabel);
   body.classList.add('v121-calendar-body','v121-calendar-export-body');
   body.append(photoCard,card,actions,status,el('p','',api.timeCopy));
   const options={signal:a.controller.signal};
   window.addEventListener('travelmate:trip-finance-authority-changed',stillCurrent,options);
   window.addEventListener('travelmate:local-trips-updated',stillCurrent,options);
   document.addEventListener('travelmate:planner-rendered',stillCurrent,options);
   var events = [];
   Promise.all(entries.filter(({record})=>api.eligible(record)).map(item=>deriveCalendarItem(api,item))).then(result=>{
    if(!stillCurrent())return;
    events = result.filter(Boolean);
    // An untimed twin is still ambiguous, even if only one event serializes.
    // Keep the final UID check for historical and cross-kind collisions.
    const keys=entries.filter(({kind,record})=>kind==='activity' && record.id!=null && record.id!=='')
      .map(({record})=>String(record.id));
    if (new Set(keys).size!==keys.length || new Set(events.map(event=>event.uid)).size!==events.length) {
     status.textContent='נמצאו אירועים עם מזהה כפול. הייצוא נעצר כדי למנוע החלפת אירוע ביומן.';
     return;
    }
    events.forEach((event,index)=>{
     const time=event.start.slice(9,11)+':'+event.start.slice(11,13);
     const option=el('option','',time+' · '+event.title);option.value=String(index);choice.append(option);
    });
    choice.disabled = download.disabled = !events.length;
    if(events.length)syncGoogle();
    else status.textContent='אין אירועים שמורים עם תזמון מדויק לייצוא.';
   }).catch(()=>{
    if (live(a,body)) status.textContent='הכנת הייצוא נכשלה. אפשר לחזור ליומן ולנסות שוב.';
   });
   // Returning to 44 starts a new visit even if the first export opened directly from Plan.
   a.back = fromPlan ? () => retire() : () => renderCalendar('export');
   setBack('חזרה ליומן',() => renderCalendar('export'));
  }
  function calendarTarget(trip,original) {
   const row=uniquePlanRecord(trip.activities,original.id);
   return row && row.id===original.id && row.date===selected && planDisplayRows(trip).has(row) ? row : null;
  }
  // A new booking or a changed place link needs a fresh decision in the editor.
  // Compare the selected occurrence, not the order of the day's rows.
  function calendarBinding(trip,row) {
   const reverse=(trip.savedPlaces||[]).filter(place=>place && place.linkedActivityId!=null &&
    String(place.linkedActivityId)===String(row.id) && belongsToPlan(place,trip))
    .map(place=>String(place.id)).sort();
   return JSON.stringify([row.scheduleMode,row.timingMode,row.flexibility,row.timeWindowStart,
    row.timeWindowEnd,row.arrivalBufferMinutes,row.done,row.savedPlaceId,row.linkedHotelId,reverse]);
  }
  function renderEvent(original) {
   // A sync can replace the agenda while its controls still refer to the old rows.
   // Always derive the editor and its baseline from the same admitted snapshot.
   const editScope=context();
   if (!sameProjection(scope,editScope) || editScope.trip.ownerId!==scope.trip.ownerId ||
       document.body.dataset.tripView!=='plan') return;
   const activity=calendarTarget(editScope.trip,original);
   if (!activity || !planDates(editScope.trip).includes(selected)) { renderCalendar('day'); return; }
   var body = shell('66', 'עריכת אירוע', editScope.trip, trigger);
   var a = active, form = el('form', 'v121-activity-form');
   var id = String(activity.id);
   const editorCurrent=watchActivityEditor(a,form,editScope,id);
   var originalMode = window.TravelMateTripContext?.scheduleMode(activity) ?? activity.scheduleMode;
   const binding=calendarBinding(editScope.trip,activity);
   function unchangedTarget(trip){
    const target=calendarTarget(trip,activity);
    return target && calendarBinding(trip,target)===binding ? target : null;
   }
   var eligibleDays = planDates(editScope.trip);
   var intro = el('section', 'v121-activity-card');
   intro.append(el('strong', '', activity.title), el('p', '', 'השינויים נשמרים בפעילות הקיימת בתוכנית הטיול.'));
   var savedPhoto = photo(activity.image);
   if (savedPhoto) intro.style.backgroundImage = 'linear-gradient(90deg,transparent,#132f53aa),' + savedPhoto;
   var fields = [
    ['title','שם הפעילות','text'],['locationName','מיקום','text'],
    ['date','תאריך','date'],['time','שעת התחלה','time'],
    ['duration','משך הפעילות בדקות','number'],['notes','הערה','text']
   ];
   fields.forEach(([name,label,type]) => {
    var row = el('label','v121-activity-field',label), input = el('input');
    row.dataset.field=name;
    input.type = type; input.name = name; input.value = activity[name] ?? '';
    input.required = ['title','date','duration'].includes(name) ||
      (name === 'time' && (Boolean(activity.time) || ['fixed','window'].includes(originalMode)));
    if (name === 'duration') { input.min = 1; input.max = 1440; }
    if (name === 'notes') { input.disabled = true; input.placeholder = 'עריכת הערה מכאן אינה זמינה'; }
    if (name === 'date') { input.min = eligibleDays[0] || ''; input.max = eligibleDays.at(-1) || ''; }
    row.append(input); form.append(row);
   });
   var save = el('button','v121-primary','שמירת האירוע');
   save.type = 'submit';
   save.disabled = !eligibleDays.length;
   a.form=form;
   var cancel = () => {
    if(savingEditor(a))return;
    renderCalendar(id);
    // Browser Back has consumed the editor entry. Keep the restored day
    // reachable until the next Back closes the calendar and returns to Plan.
    if(active?.root.dataset.waveScreen==='44')rearmActivity(active);
   };
   var status = el('p');
   status.setAttribute('role','alert');
   var fullEditor=btn('עריכה מלאה של הפעילות',()=>{
    const latest=context();
    if(!sameProjection(editScope,latest)||latest.trip.ownerId!==editScope.trip.ownerId)return;
    if(!unchangedTarget(latest.trip)){
     status.textContent='הפעילות השתנתה. חזרו ליומן ופתחו אותה מחדש.';
     return;
    }
    if(form.getAttribute('aria-busy')==='true' ||
       [...new FormData(form)].some(([key,value])=>String(activity[key]??'')!==value)){
     status.textContent='יש לשמור או לבטל את השינויים לפני פתיחת העורך המלא.';
     return;
    }
    launchCalendarEditor(a,editScope,id,fullEditor,status,trip=>{
     const row=unchangedTarget(trip);
     return row && ['title','time','duration','locationName','category'].every(key=>row[key]===activity[key]);
    });
   },'v121-activity-cancel',a);
   fullEditor.dataset.calendarFullEditor='';
   form.append(fullEditor,status,save,btn('ביטול ללא שינוי',cancel,'v121-activity-cancel',a));
   listen(a,form,'submit',event => {
    event.preventDefault();
    if(form.getAttribute('aria-busy')==='true')return;
    var planner=window.TravelMatePlanner, latest=planner.context();
    if (!sameProjection(editScope,latest) || latest.trip.ownerId!==editScope.trip.ownerId) return;
    var saved=unchangedTarget(latest.trip);
    if (!saved) { status.textContent='הפעילות השתנתה. חזרו ליומן ופתחו אותה מחדש.'; return; }
    var values=Object.fromEntries(new FormData(form));
    values.title=values.title.trim();
    if (!planDates(latest.trip).includes(values.date)) {
     form.elements.date.setCustomValidity('יש לבחור יום מתוך ימי התוכנית');
     form.elements.date.reportValidity();
     return;
    }
    if (!values.title) {
     form.elements.title.setCustomValidity('יש להזין שם פעילות');
     form.elements.title.reportValidity();
     return;
    }
    var changed=Object.keys(values).filter(key=>String(activity[key]??'')!==values[key]);
    if (!planner.candidateAdmission && changed.some(key=>String(saved[key]??'')!==String(activity[key]??''))) {
     status.textContent='הפעילות השתנתה. חזרו ליומן ופתחו אותה מחדש.';
     return;
    }
    if(!changed.length){renderCalendar(id);return;}
    var fields=Object.fromEntries(changed.map(key=>[key,values[key]]));
    var localOnly=!planner.candidateAdmission, savedDate=values.date;
    // Disabling Save drops keyboard focus. Give it back only for the same
    // failed attempt, unless the user has already moved on.
    const returnRoute=location.href;
    const restore=event.submitter===save && document.activeElement===save && save.matches(':focus-visible')
      ? new AbortController() : null;
    const yieldFocus=()=>restore.abort();
    if(restore){
     const options={capture:true,signal:restore.signal};
     for(const type of ['focusin','pointerdown','keydown','visibilitychange'])document.addEventListener(type,yieldFocus,options);
     window.addEventListener('blur',yieldFocus,{signal:restore.signal});
     // The shell refreshes the current history state while saving.
     window.navigation?.addEventListener('currententrychange',change=>{
      if(change.navigationType!=='replace' || location.href!==returnRoute)yieldFocus();
     },options);
     a.controller.signal.addEventListener('abort',yieldFocus,{once:true,signal:restore.signal});
    }
    submitActivityControl(form,status,editorCurrent,async view=>{
      var writeScope=localOnly?await refreshActivityOwner(latest,view.current):editScope;
      var base=localOnly?unchangedTarget(writeScope.trip):activity;
      if (!base || (localOnly && changed.some(key=>String(base[key]??'')!==String(activity[key]??''))))
       throw Error('ACTIVITY_CONTEXT_CHANGED');
      var writeFields={...fields,title:fields.title??base.title,date:fields.date??base.date,
        duration:fields.duration??base.duration};
      if (base.time) writeFields.time=fields.time??base.time;
      savedDate=writeFields.date;
      return existingActivityReceipt(planner.commitActivity(writeScope,id,writeFields,view),
        editScope,id,localOnly,result=>String(result)===id);
    },()=>{
      selected=savedDate;month=new Date(selected+'T12:00:00Z');month.setUTCDate(1);renderCalendar(id);
    },localOnly,error=>{
     if(error.message==='ITINERARY_AUTHORITY_UNAVAILABLE')status.textContent='לא ניתן לאמת את התוכנית. הטיוטה נשארה בטופס. בדקו את החיבור ונסו לשמור שוב.';
     else if(error.message==='ACTIVITY_CONTEXT_CHANGED')status.textContent='הפעילות השתנתה. חזרו ליומן ופתחו אותה מחדש.';
     else if(error.message!=='ACTIVITY_LOCAL_PENDING')status.textContent='האירוע לא נשמר. הטיוטה נשארה פתוחה.';
     if(restore && !restore.signal.aborted && error.message!=='ACTIVITY_LOCAL_PENDING')queueMicrotask(()=>{
      if(restore.signal.aborted || location.href!==returnRoute || !document.hasFocus())return;
      const latest=mountedProjection(a,save,editScope);
      if(latest && unchangedTarget(latest.trip) &&
         document.activeElement===document.body && !a.releaseDiscard && !a.activityWithdrawn &&
         !save.disabled && save.getClientRects().length &&
         !save.closest('[inert],[hidden]'))save.focus();
     });
    }).finally(()=>restore?.abort());
   });
   listen(a,form.elements.title,'input',event => event.target.setCustomValidity(''));
   listen(a,form.elements.date,'input',event => event.target.setCustomValidity(''));
   a.back = cancel;
   setBack('חזרה ליומן', cancel);
   body.classList.add('v121-calendar-body');
   body.append(intro);
   makeUnavailable('פרטי המקום ומפה','11',body);
   body.append(form);
  }
  if (directExport) {
   if (document.body.dataset.tripView !== 'plan' || !window.TravelMateCalendarExport || !window.TravelMateCalendarExportUI) return;
   renderExport(true);
  } else renderCalendar();
 }
 var selectedDate=null,planDateResize=null,dayModeWrite=null,dayModeAck=null;
 var selectedScope=null,summaryOpen=false,daySummaryController=null,retiredFinance=null,planClockController=null;
 var pinnedNext=null;

 var collapsedDays=new Set();
 function retirePresentation(reason){
  daySummaryController?.abort();planClockController?.abort();
  if(reason?.type==='travelmate:account-context-changed'){
   selectedScope=null;summaryOpen=false;retiredFinance=null;
   if(history.state?.travelMatePlanDay) {
    const state={...history.state};delete state.travelMatePlanDay;
    history.replaceState(state,'');
   }
  }
  pinnedNext=null;stopPlanContactExpiry();dayModeWrite=null;dayModeAck=null;collapsedDays.clear();legacyPlaceVisit=null;savedActivityFocus=null;planActionFocus=null;releasePlanHeader();planDateResize?.disconnect();planDateResize=null;retire(false);if(reason!=='SUSPENDED')selectedDate=null;document.querySelector('.v121-plan-native')?.remove();}
 function releasePlanHeader(rebuilding){var release=planHeaderRelease;planHeaderRelease=null;planHeaderSync=null;return release?.(rebuilding);}
 function attachPlanHeader(root,c,slot,restore){
  var mount=window.TravelMateAppShell?.mountTripHeader;
  if(!mount||!slot||document.body.dataset.tripView!=='plan')return;
  var release=function(){},retired=false,visibleDialog=null,previousInert=root.inert;
  const day=selectedDate,route=location.href;
  function admitted(){return !retired&&root.isConnected&&slot.isConnected&&document.body.dataset.tripView==='plan'&&!active&&current(c);}
  function acquire(){if(admitted()&&!document.querySelector('#travelmate-ai-panel:not([hidden])')&&!slot.querySelector('[data-trip-profile-avatar]')){release();release=mount(slot);}}
  function sync(){
   if(!admitted())return;
   var next=document.querySelector('body > :is(.trip-notification-panel,[data-security-dialog],.pf40,#travelmate-ai-panel):not([hidden]):not([inert])');
   root.inert=previousInert||Boolean(next);acquire();
   if(visibleDialog&&!next&&!root.contains(document.activeElement)){
    var opener=visibleDialog.id==='travelmate-ai-panel'?document.querySelector('[data-v121-dock] .ai-orb'):slot.querySelector(visibleDialog.matches('.trip-notification-panel')?'.trip-notification-mobile':'[data-trip-profile-avatar]');
    if(opener&&!opener.hidden)opener.focus({preventScroll:true});
   }
   visibleDialog=next;
  }
  var observer=new MutationObserver(sync);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
  window.addEventListener('travelmate:mate-dock-returned',sync);
  planHeaderRelease=function(rebuilding){
   if(retired)return;
   // Reparenting the same control loses focus. A rebuild can also retire the
   // observer between hiding Close and releasing the inert Plan.
   const focused=document.activeElement,bell=slot.querySelector('.trip-notification-mobile');
   const closing=visibleDialog?.matches('.trip-notification-panel[hidden]') &&
     visibleDialog.contains(focused) && focused.matches('[data-trip-notification-close]');
   const keep=rebuilding && bell && (focused===bell || closing) && day===selectedDate && route===location.href && admitted();
   retired=true;observer.disconnect();window.removeEventListener('travelmate:mate-dock-returned',sync);root.inert=previousInert;release();
   return keep ? {bell,focused} : null;
  };
  planHeaderSync=sync;sync();
  if(restore && admitted() && !visibleDialog && slot.contains(restore.bell) &&
    !restore.bell.closest('[hidden],[inert]') && restore.bell.getClientRects().length &&
    (document.activeElement===document.body || document.activeElement===restore.focused)){
   restore.bell.focus({preventScroll:true});
  }
 }

 function planningMode(scope,day){
  const group=el('div','v121-plan-day-mode'),label=el('label','','אופי היום'),select=el('select');
  const status=el('small');status.setAttribute('role','status');
  select.dataset.wavePlanDayMode='';
  const model=window.TravelMateTripContext,store=window.TravelMateTripStore;
  const mode=model?.explicitDayMode(scope.trip,day)||'auto';
  const effectiveMode=model?.dayMode(scope.trip,day);
  const effectiveLabel={flexible:'יום גמיש',balanced:'יום מאוזן',scheduled:'יום מתוזמן'}[effectiveMode];
  const choices=[['auto','אוטומטי'],['scheduled','מתוזמן']];
  if(!choices.some(([key])=>key===mode))choices.push([mode,mode==='flexible'?'גמיש (נשמר בעבר)':'מאוזן (נשמר בעבר)']);
  for(const [key,text] of choices){
   const option=el('option','',text);option.value=key;
   option.disabled=key!=='auto'&&key!=='scheduled';select.append(option);
  }
  select.value=mode;
  select.disabled=!day||!store?.captureEditScope||!store?.saveTripFields||Boolean(dayModeWrite);
  if(!store?.saveTripFields)status.textContent='בחירת אופי היום אינה זמינה במסלול זה.';
  function sameDay(){
   return current(scope)&&context()?.trip.ownerId===scope.trip.ownerId&&selectedDate===day&&document.body.dataset.tripView==='plan';
  }
  select.addEventListener('change',async()=>{
   const value=select.value;
   if(dayModeWrite||!select.isConnected||!sameDay()||value===mode||!['auto','scheduled'].includes(value))return;
   const write={};dayModeWrite=write;dayModeAck=null;
   const focused=document.activeElement===select;
   select.disabled=true;
   let message='הבחירה לא נשמרה. אפשר לנסות שוב.';
   try{
    const cloud=window.TravelMateCloud, route=location.href;
    if(!scope.userId || scope.trip.ownerId!==scope.userId) return;
    const session=await cloud?.getSession?.(), lease=cloud?.currentSessionLease?.();
    if(session?.user?.id!==scope.userId || !(Number(session.expires_at)*1000>Date.now()) ||
       !lease?.lineage || lease.actor!==scope.userId || lease.generation!==scope.generation)return;
    function admitted(){
     const latest=cloud.currentSessionLease?.();
     return cloud===window.TravelMateCloud && route===location.href && sameDay() &&
       latest?.actor===lease.actor && latest.lineage===lease.lineage && latest.generation===lease.generation;
    }
    function writing(){return dayModeWrite===write && select.isConnected && admitted();}
    if(!writing())return;
    const baseline=scope.trip, editScope=store.captureEditScope(baseline);
    const draft={...baseline,dayModes:{...baseline.dayModes}};
    if(value==='auto')delete draft.dayModes[day];
    else draft.dayModes[day]=value;
    const saved=await store.saveTripFields(draft,baseline,['dayModes'],{
     ...editScope.options,itineraryDay:day,itineraryCurrent:row=>writing()&&editScope.current(row)
    });
    if(editScope.admitted(saved)){
     message='אופי היום נשמר במכשיר.';
     if(saved.syncMutationId)dayModeAck={admitted,cloud,day,value,owner:saved.ownerId,id:saved.id,
      mutationId:saved.syncMutationId,baseRevision:saved.cloudRevision||0};
    }
   }catch(error){
    // The existing TripStore boundary owns conflicts, permission and recovery.
   }finally{
    if(dayModeWrite===write){
     dayModeWrite=null;
     if(current(scope)&&context()?.trip.ownerId===scope.trip.ownerId&&document.body.dataset.tripView==='plan'){
      const restore=focused&&sameDay()&&[document.body,select].includes(document.activeElement);
      enhance();
      if(sameDay()){
       const currentSelect=document.querySelector('[data-wave-plan-day-mode]');
       if(currentSelect){
        currentSelect.closest('.v121-plan-day-mode').querySelector('[role="status"]').textContent=message;
        if(restore)currentSelect.focus({preventScroll:true});
       }
      }
     }
    }
   }
  });
  label.append(select);
  group.append(label);
  if(effectiveLabel)group.append(el('small','',effectiveLabel));
  group.append(status);return group;
 }
 async function refreshDayModeAfterAck(event){
  const binding=dayModeAck, ack=event.detail;
  if(!binding || ack?.id!==binding.id || ack.ownerId!==binding.owner ||
     ack.mutationId!==binding.mutationId)return;
  const admitted=()=>dayModeAck===binding && binding.admitted();
  try{
   if(!admitted() || ack.revision!==binding.baseRevision+1)return;
   const baseline=context()?.trip;
   if(baseline?.cloudRevision!==ack.revision || baseline.cloudUpdatedAt!==ack.timestamp ||
      !await binding.cloud.refreshOwnedItineraryProjection(baseline,admitted) || !admitted())return;
   const verified=context()?.trip;
   const mode=window.TravelMateTripContext?.explicitDayMode(verified,binding.day)||'auto';
   if(verified?.cloudRevision!==ack.revision || mode!==binding.value)return;
   const focused=document.querySelector('[data-wave-plan-day-mode]')===document.activeElement;
   enhance();
   if(focused && document.activeElement===document.body)
    document.querySelector('[data-wave-plan-day-mode]')?.focus({preventScroll:true});
  }catch(error){
   // No acknowledgement can replace an absent owner proof.
  }finally{
   if(dayModeAck===binding)dayModeAck=null;
  }
 }
 window.addEventListener('travelmate:trip-synced',refreshDayModeAfterAck);
 function planToday(){
  const now=new Date();
  return window.TravelMateToday?.localDateKey(now)||window.TravelMateTripContext?.localDateKey(now);
 }


 function dayScopeKey(c) {
  return JSON.stringify([location.pathname,c.trip.id,c.trip.ownerId,c.userId]);
 }
 function planDayStorageKey(c) {
  if (!c.userId || !c.trip.ownerId || !current(c) ||
      window.TravelMateCloud?.currentUserId?.()!==c.userId) return null;
  return 'travelmate:plan-day:'+dayScopeKey(c);
 }
 function rememberedPlanDay(c) {
  const key=planDayStorageKey(c);
  try { return key ? localStorage.getItem(key) : null; }
  catch (_) { return null; }
 }
 function rememberPlanDay(c,day) {
  const key=planDayStorageKey(c);
  if (!key) return;
  try { localStorage.setItem(key,day); }
  catch (_) { /* History still keeps the day when storage is unavailable. */ }
 }
 function savePlanDay(c,day,open) {
  if (!current(c) || document.body.dataset.tripView !== 'plan') return;
  try {
   const scope=dayScopeKey(c), prev=history.state?.travelMatePlanDay;
   if (prev?.scope===scope && prev.day===day && prev.open===open) return;
   history.replaceState({...history.state,travelMatePlanDay:{scope,day,open}},'');
  } catch (_) { /* Same-document navigation still preserves the selected day. */ }
 }
 function assembleDaySummary(root,c,day,items,open) {
  const disclosure=el('details','v121-plan-day-panel v121-day-intelligence');
  disclosure.dataset.planDaySummary='';disclosure.open=open;
  const heading=el('summary','','סיכום היום');heading.dataset.planSummaryFocus='heading';
  const body=el('div','v121-day-summary-content');
  disclosure.append(heading,body);
  const activeDay=()=>root.isConnected && day===selectedDate && !root.closest('[inert]') &&
    document.body.dataset.tripView==='plan' && current(c) && context()?.trip.ownerId===c.trip.ownerId;
  function field(parent,key,value,tag='span') {
   const node=el(tag,'',value);node.dataset.planDayField=key;parent.append(node);return node;
  }
  function itemTitle(item){return item.title||'פעילות';}
  const modes=window.TravelMateTripContext;
  const validTime=item=>/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time||'');
  const soft=item=>['window','flexible'].includes(modes?.scheduleMode(item));
  const pending=items.filter(item=>!item.done);
  const timed=pending.filter(item=>validTime(item)&&!soft(item));
  const asMinutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
  const destination=[c.trip.city,c.trip.country].filter(Boolean).join(' · ')||c.trip.name||'';
  body.append(el('h2','',new Intl.DateTimeFormat('he-IL',{dateStyle:'full',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'))));
  field(body,'destination',destination,'p');
  const counts=el('dl','v121-day-summary-counts');
  for (const [label,key,count] of [
   ['מתוזמנות','scheduled',timed.length],['הושלמו','completed',items.length-pending.length],
   ['גמישות','flexible',pending.filter(soft).length],['ללא שעה','untimed',pending.filter(item=>!validTime(item)).length]
  ]) {
   const cell=el('div');cell.append(el('dt','',label));field(cell,key,String(count),'dd');counts.append(cell);
  }
  body.append(counts);
  const nextItems=timed.map(item=>({...item,scheduleMode:modes?.scheduleMode(item)}));
  function openControl(item,label,key) {
   if(uniquePlanRecord(c.trip.activities,item.id)!==item)return el('span','',label);
   const control=btn(label,()=>{
    if(!activeDay()||active || !disclosure.open)return;
    details(item.id,control);
   });
   rowFocusScopes.set(control,{scope:c,day,route:location.href,id:String(item.id),open:true});
   control.dataset.planDayActivity=String(item.id);
   control.dataset.planSummaryFocus=key+':'+String(item.id);
   return control;
  }
  const next=el('div','v121-day-summary-next');
  const nextLabel=el('strong');next.append(nextLabel);
  const nextText=field(next,'next','');
  function paintNext(){
   const reference=planToday();
   const focus=day<reference?null:window.TravelMateToday?.currentOrNext(nextItems,day===reference?new Date():0);
   nextLabel.textContent=focus?.state==='current'?'מתקיימת כעת':'הפעילות הבאה';
   nextText.textContent=focus?focus.time+' · '+itemTitle(focus):'אין פעילות קרובה להצגה';
  }
  paintNext();
  body.append(next);
  const agenda=el('ul','v121-day-summary-agenda');
  for (const item of items) {
   const li=el('li');
   const timing=validTime(item)?item.time:'ללא שעה';
   const suffix=item.done?' · הושלמה':soft(item)?' · גמישה':'';
   li.append(openControl(item,timing+' · '+itemTitle(item)+suffix,'agenda'));agenda.append(li);
  }
  if(items.length)body.append(agenda);
  const issues=el('div','v121-day-summary-conflicts');
  issues.append(el('strong','','חפיפות בתוכנית'));
  const pairs=[];
  // Charge a cross-midnight collision to the later start, never to both days.
  const yesterday=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  if(yesterday>=c.trip.start && timed.length){
   const visible=planDisplayRows(c.trip);
   for(const first of c.trip.activities||[]){
    if(first?.date!==yesterday || first.done || !visible.has(first) ||
       uniquePlanRecord(c.trip.activities,first.id)!==first || !validTime(first) || soft(first))continue;
    const end=asMinutes(first.time)+Number(first.duration)-1440;
    if(!Number.isFinite(end)||end<=0)continue;
    for(const second of timed){
     if(asMinutes(second.time)>=end)break;
     if(Number.isFinite(Number(second.duration)) && Number(second.duration)>0)pairs.push([first,second]);
    }
   }
  }
  for(let a=0;a<timed.length;a++){
   const first=timed[a],start=asMinutes(first.time),duration=Number(first.duration);
   if(!Number.isFinite(duration)||duration<=0)continue;
   for(let b=a+1;b<timed.length;b++){
    const second=timed[b],secondDuration=Number(second.duration);
    if(asMinutes(second.time)>=start+duration)break;
    if(Number.isFinite(secondDuration)&&secondDuration>0)pairs.push([first,second]);
   }
  }
  field(issues,'collisions',pairs.length?String(pairs.length):'אין חפיפה מאומתת');
  for(const [first,second] of pairs){
   const pair=el('div','v121-day-summary-pair'),key='collision:'+JSON.stringify([first.id,second.id]);
   const previousDay=first.date!==day;
   const lead=previousDay ? el('span','',first.date+' · '+first.time+' · '+itemTitle(first))
     : openControl(first,first.time+' · '+itemTitle(first),key);
   pair.append(lead,openControl(second,second.time+' · '+itemTitle(second),key));
   issues.append(pair);
  }
  body.append(issues);
  const finance=el('div','v121-day-summary-finance');
  const reader=window.TravelMateBudgetRead;
  function paintFinance() {
   finance.replaceChildren();
   if(!disclosure.open || !activeDay() || (retiredFinance && current(retiredFinance)))return;
   const m=reader?.dailySnapshot?.(day);
   if(!(m?.tripId===String(c.trip.id) && m.ownerId===c.trip.ownerId && m.userId===c.userId &&
       m.generation===c.generation && m.epoch===c.epoch && m.expensesReady)){
    finance.append(el('p','','נתוני תקציב אינם זמינים בחשבון או במצב הסנכרון הנוכחי.'));return;
   }
   finance.append(el('strong','','הוצאות ביום שנבחר'));
   if(m.day) {
    field(finance,'expenses',String(m.day.count));
    field(finance,'daily-total',reader.money(m.day.total,m.currency),'bdi');
    const categories=el('dl','v121-day-summary-categories');
    for(const group of m.day.categories){
     const row=el('div');row.dataset.planDayCategory=group.name;
     row.append(el('dt','',group.name),el('dd','',reader.money(group.amount,m.currency)));categories.append(row);
    }
    finance.append(categories);
   } else finance.append(el('p','','אין עדיין אישור לנתוני ההוצאות של היום.'));
   const footer=el('p');
   footer.append(el('strong','','יתרה לכל הטיול'));
   field(footer,'remaining',m.mode==='unlimited'?'ללא מגבלה':m.mode==='unset'?'לא הוגדר תקציב':reader.money(m.remaining,m.currency),'bdi');
   finance.append(footer);
   if (m.fxQuoteStatus==='stale')field(finance,'fx','נתוני המרה ישנים. סכומים הדורשים המרה יופיעו לאחר עדכון השערים.','p');
   else if(m.fxPending || m.day?.total==null&&m.day)field(finance,'fx', 'חסרים נתוני המרה לסכומים מסוימים.','p');
  }
  let openingBudget=false;
  const budget=btn('פתיחת התקציב',async ()=>{
   if(openingBudget || !disclosure.open || !activeDay() || active || !window.TravelMateBudget40?.isAvailable())return;
   const prior=context();
   const stillCurrent=()=>{
    const now=context();
    return disclosure.open && activeDay() && !active && now?.trip.cloudRevision===prior.trip.cloudRevision;
   };
   openingBudget=true;
   budget.setAttribute('aria-busy','true');
   try {
    if(!reader?.dailySnapshot?.(day)?.expensesReady && prior.trip.syncStatus==='synced' && navigator.onLine)
     await window.TravelMateCloud?.refreshOwnedItineraryProjection?.(prior.trip,stillCurrent,true);
   } catch (_) {
    // Budget will show its existing unavailable state if proof cannot be obtained.
   } finally {
    openingBudget=false;
    budget.removeAttribute('aria-busy');
   }
   if(stillCurrent()){
    savePlanDay(c,day,true);window.TravelMateHistory.navigate('budget');
   }
  });
  budget.dataset.planDayBudget='';budget.dataset.planSummaryFocus='budget';body.append(finance,budget);
  const controller=new AbortController(), opts={signal:controller.signal};
  daySummaryController=controller;
  const afterAttach=()=>{
   reader?.subscribe(paintFinance,opts);
   window.addEventListener('travelmate:financial-context-retired',()=>{
    retiredFinance=c;
    finance.replaceChildren();
   },opts);
   disclosure.addEventListener('toggle',()=>{
    if(!activeDay())return;
    summaryOpen=disclosure.open;savePlanDay(c,day,summaryOpen);paintFinance();
   },opts);
   paintFinance();
  };
  return {disclosure,afterAttach,paintNext};
 }
 const rowFocusScopes=new WeakMap(), dateFocusScopes=new WeakMap();
 const dayCollapseState=new WeakMap();
 // Lazy Plan assets can replace a focused shortcut, including the return target of 25.
 const planShortcuts=new WeakMap();
 function restorePlanShortcut(prior){
  if(!prior || active || document.activeElement!==document.body || document.body.dataset.tripView!=='plan' ||
     prior.route!==location.href || prior.day!==selectedDate || !contactTrip(prior.scope))return;
  const target=document.querySelector('#plan .v121-plan-native '+prior.selector);
  const live=planShortcuts.get(target);
  if(!live || live.key!==prior.key || live.route!==prior.route || live.day!==prior.day ||
     !sameProjection(prior.scope,live.scope) || live.scope.trip.ownerId!==prior.scope.trip.ownerId ||
     target.disabled || !target.getClientRects().length || target.closest('[hidden],[inert]'))return;
  target.focus({preventScroll:true});
 }
 function enhance(){
  var plan=document.querySelector('#plan'),c=context();if(!plan||!c)return;plan.classList.add('v121-plan');var trip=c.trip,dates=planDates(trip);
  const scopeKey=dayScopeKey(c), sameDayScope=scopeKey===selectedScope;
  if(scopeKey!==selectedScope){
   selectedScope=scopeKey;
   const saved=history.state?.travelMatePlanDay;
   selectedDate=saved?.scope===scopeKey?saved.day:rememberedPlanDay(c);
   summaryOpen=saved?.scope===scopeKey && saved.open===true;
  }
  var today=planToday();if(!dates.includes(selectedDate))selectedDate=dates.includes(today)?today:dates[0];
  daySummaryController?.abort();
  daySummaryController=null;
  planClockController?.abort();planClockController=new AbortController();

  var previousFocus=savedActivityFocus, previousAction=planActionFocus;
  savedActivityFocus=null;planActionFocus=null;
  var retainAction=previousAction && previousAction.element===document.activeElement &&
    previousAction.element.getClientRects().length && !active && current(previousAction.scope) &&
    c.trip.ownerId===previousAction.scope.trip.ownerId && previousAction.day===selectedDate &&
    previousAction.route===location.href && document.body.dataset.tripView==='plan';
  var retainFocus=previousFocus && previousFocus.element===document.activeElement && current(previousFocus.scope) &&
    (!previousFocus.route || (!active && previousFocus.route===location.href && previousFocus.day===selectedDate)) &&
    document.body.dataset.tripView==='plan' && c.trip.ownerId===previousFocus.scope.trip.ownerId;
  stopPlanContactExpiry();const headerFocus=releasePlanHeader(sameDayScope);var old=plan.querySelector('.v121-plan-native'),root=el('section','v121-plan-native');root.dataset.waveScreen='07';var header=el('header','v121-plan-heading'),back=btn('',returnFromPlan,'v121-plan-back');back.append(icon('chevron-right'));back.setAttribute('aria-label',legacyPlaceVisit && current(legacyPlaceVisit.scope)?'חזרה למקום השמור':'חזרה לסקירת הטיול');var title=el('div');title.append(el('h1','','תוכנית'),el('small','',selectedDate||''));var menu=el('details','v121-plan-menu'),summary=el('summary');summary.append(icon('ellipsis'));menu.open=Boolean(old?.querySelector('.v121-plan-menu')?.open);summary.setAttribute('aria-label','כלי תוכנית');menu.append(summary);
  dayCollapseState.get(old)?.();
  const oldSummary=old?.querySelector('[data-plan-day-summary]');
  const sameSummary=sameDayScope && oldSummary && old.querySelector('[data-wave-plan-date][aria-pressed=true]')?.dataset.wavePlanDate===selectedDate;
  const summaryFocus=sameSummary && !active && oldSummary.contains(document.activeElement)
    ? document.activeElement.dataset.planSummaryFocus : null;
  if(sameSummary && document.body.dataset.tripView==='plan')summaryOpen=oldSummary.open;
  const oldControl=document.activeElement, rowFocus=rowFocusScopes.get(oldControl);
  const shortcut=old?.contains(oldControl) && !oldControl.closest('[hidden],[inert]') && planShortcuts.get(oldControl);
  const restoreVisit=sameDayScope && !active && old?.contains(oldControl) &&
   oldControl?.dataset?.verifySavedVisits===selectedDate && selectedDate && document.body.dataset.tripView==='plan';
  const oldDate=dateFocusScopes.get(oldControl);
  const retainDate=oldDate && old?.contains(oldControl) && !active && sameDayScope &&
    document.body.dataset.tripView==='plan' && oldDate.route===location.href && current(oldDate.scope) &&
    oldDate.scope.trip.ownerId===c.trip.ownerId && dates.includes(oldDate.day);
  const retainRowFocus=rowFocus && old?.contains(oldControl) && !active &&
    current(rowFocus.scope) && c.trip.ownerId===rowFocus.scope.trip.ownerId &&
    rowFocus.day===selectedDate && rowFocus.route===location.href &&
    document.body.dataset.tripView==='plan' && !oldControl.closest('[hidden],[inert]');
  var add=btn('הוספת פעילות',()=>editor(null,add,selectedDate));add.dataset.wavePlanAdd='';var smart=btn('טיול חכם',()=>window.TravelMateSmart28?.open(smart));smart.dataset.wavePlanSmart='';var calendar=btn('לוח שנה',()=>openTripCalendar(calendar));calendar.dataset.wavePlanCalendar='';var exportDay=btn('ייצוא ליומן',()=>openTripCalendar(exportDay,true));
  exportDay.dataset.wavePlanExport='';exportDay.disabled=!window.TravelMateCalendarExport || !window.TravelMateCalendarExportUI;
  var free=btn('זמן פנוי',()=>openFreeTime(c,selectedDate,free));
  free.dataset.wavePlanFreeTime='';free.dataset.v121TargetScreen='55';
  free.disabled=!window.TravelMatePlaces40?.canOpenFreeTimeFromPlan?.(c,selectedDate);
  var flexible=btn('מסלול גמיש',()=>{});
  flexible.dataset.v121Unavailable='true';flexible.dataset.v121TargetScreen='75';flexible.setAttribute('aria-disabled','true');
  var jumpToday=btn('מעבר להיום',()=>{
   if(!jumpToday.isConnected || !menu.open || active || root.closest('[inert]') ||
      document.body.dataset.tripView!=='plan' || !current(c))return;
   const latest=context(), day=planToday();
   if(latest.trip.ownerId!==trip.ownerId || !planDates(latest.trip).includes(day))return;
   if(c.userId){
    const lease=window.TravelMateCloud?.currentSessionLease?.();
    if(lease?.actor!==c.userId || lease.generation!==c.generation || !(lease.expiresAt>Date.now()))return;
   }
   selectedDate=day;
   rememberPlanDay(c,day);
   collapsedDays.delete(day);
   menu.open=false;
   enhance();
   const target=plan.querySelector('[data-wave-plan-day-section="'+day+'"] > summary');
   target?.focus({preventScroll:true});
   target?.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  jumpToday.dataset.wavePlanTodayJump='';
  jumpToday.disabled=!dates.includes(today);
  jumpToday.style.setProperty('--v121-plan-min','44px');
  menu.append(jumpToday);
  const shortcutScope={scope:c,day:selectedDate,route:location.href};
  planShortcuts.set(summary,{...shortcutScope,selector:'.v121-plan-menu > summary'});
  planShortcuts.set(smart,{...shortcutScope,selector:'[data-wave-plan-smart]'});
  menu.append(add,smart,calendar,exportDay,free,flexible);var tools=el('div','v121-plan-trip-controls');tools.dataset.v121PlanTripControls='';title.className='v121-plan-title';header.append(back,tools,title,menu);var image=getComputedStyle(document.querySelector('#overview')).getPropertyValue('--tm-destination-image');if(image&&image!=='none')header.style.backgroundImage='linear-gradient(#ffffff88,#ffffffee),'+image;
  var chips=el('nav','v121-plan-dates');chips.setAttribute('aria-label','ימי הטיול');dates.forEach(date=>{var d=new Date(date+'T12:00:00Z'),b=btn('',()=>{if(!b.isConnected||root.closest('[inert]')||document.body.dataset.tripView!=='plan'||!current(c))return;selectedDate=date;rememberPlanDay(c,date);enhance();document.querySelector('[data-wave-plan-date="'+date+'"]')?.focus();});b.append(el('small','',new Intl.DateTimeFormat('he-IL',{weekday:'short',timeZone:'UTC'}).format(d)),el('b','',String(d.getUTCDate())),el('small','',new Intl.DateTimeFormat('he-IL',{month:'short',timeZone:'UTC'}).format(d)));b.setAttribute('aria-pressed',String(date===selectedDate));b.dataset.wavePlanDate=date;dateFocusScopes.set(b,{day:date,route:location.href,scope:c});chips.append(b);});
  var datesWrap=el('div','v121-plan-date-controls');
  function syncDateScroll(){
    var max=Math.max(0,chips.scrollWidth-chips.clientWidth), fromStart=Math.abs(chips.scrollLeft);
    earlier.setAttribute('aria-disabled',String(fromStart<=1));
    later.setAttribute('aria-disabled',String(fromStart>=max-1));
  }
  function dateScroll(key,label,glyph,sign){
    var control=btn('',()=>{
      if(!current(c)||control.getAttribute('aria-disabled')==='true')return;
      chips.scrollBy({left:sign*Math.floor(chips.clientWidth*0.75),behavior:'instant'});
      syncDateScroll();
    },'v121-plan-date-scroll');
    control.dataset.waveDateScroll=key;control.setAttribute('aria-label',label);control.append(icon(glyph));return control;
  }
  var earlier=dateScroll('earlier','גלילה לימים מוקדמים יותר','chevron-right',1),
      later=dateScroll('later','גלילה לימים מאוחרים יותר','chevron-left',-1);
  datesWrap.append(earlier,chips,later);
  chips.addEventListener('scroll',syncDateScroll,{passive:true});
  planDateResize?.disconnect();
  planDateResize=null;
  if(typeof ResizeObserver==='function'){
    planDateResize=new ResizeObserver(syncDateScroll);
    planDateResize.observe(chips);
  }
  var actions=el('div','v121-plan-actions'),next=btn('',()=>{
   if(!current(c)||!next.isConnected||root.closest('[inert]'))return;
   const focus=displayedFocus();
   if(!focus){paintTodayFocus();return;}
   if(todayData?.focus===focus){
    const origin=planShortcuts.get(next);
    window.TravelMateScreen25?.open(next,()=>restorePlanShortcut(origin));
    return;
   }
   if(!planDates(context().trip).includes(focus.date))return;
   selectedDate=focus.date;
   rememberPlanDay(c,selectedDate);
   collapsedDays.delete(selectedDate);
   enhance();
   const rendered=plan.querySelector('.v121-plan-native');
   if(focus.kind==='place')focusSavedPlanTarget(String(focus.id),c,true);
   else {
    const row=rendered && savedPlanTarget(rendered,String(focus.id),false);
    if(row)details(focus.id,row);
   }
  });
  next.dataset.wavePlanToday='';
  function admittedToday(){
   const data=window.TravelMateNext25Source?.snapshot();
   return data?.tripId===String(trip.id)&&data.ownerId===trip.ownerId&&data.userId===c.userId&&data.epoch===c.epoch ? data:null;
  }
  let todayData=admittedToday();
  const pin=btn('הצמדה',()=>{
   if(!pin.isConnected||root.closest('[inert]')||!current(c)||!contactTrip(c)||!displayedFocus())return;
   pinnedNext=pinnedNext?null:{scope:c,route:location.href};
   paintTodayFocus();
  });
  pin.dataset.wavePlanTodayPin='';
  function displayedFocus(){
   const api=window.TravelMateToday, latest=contactTrip(c);
   if(!api||!latest)return null;
   const display=api.forDisplay(latest,window);
   function visible(focus){
    if(focus.kind!=='place'){
     const row=uniquePlanRecord(display.activities,focus.id);
     return row && row.date===focus.date && (row.title||'פעילות')===focus.title &&
       api.normalizedTime(row.time)===focus.time && !row.done ? focus : null;
    }
    if(pendingSavedVisits(latest,focus.date))return null;
    const row=legacyScheduledPlace(display,focus.id);
    return row && row.date===focus.date && row.name===focus.title && row.time===focus.time && !row.done ? focus : null;
   }
   if(todayData?.focus)return visible(todayData.focus);
   const currentDay=planToday();
   for(const day of dates){
    if(day<=currentDay)continue;
    const focus=api.currentOrNext(api.agenda(display,day),0,day);
    if(focus)return visible({...focus,state:'next'});
   }
   return null;
  }
  function activityLine(glyph,value){
   var line=el('small');line.append(icon(glyph),document.createTextNode(value));return line;
  }
  var copy=el('span','v121-plan-next-copy');
  const todayLabel=el('small'),todayTitle=el('strong'),todayTime=el('bdi');
  copy.append(todayLabel,todayTitle,todayTime);
  function paintTodayFocus(){
   const focus=displayedFocus();
   if(pinnedNext && (!focus || !current(pinnedNext.scope) || pinnedNext.scope.trip.ownerId!==trip.ownerId ||
      pinnedNext.route!==location.href || !contactTrip(c)))pinnedNext=null;
   next.hidden=!focus;
   pin.hidden=!focus||!contactTrip(c);
   if(focus){
    const key=JSON.stringify([focus.kind,focus.id,focus.date,focus.time,focus.title,focus.duration]);
    planShortcuts.set(next,{...shortcutScope,key,selector:'[data-wave-plan-today]'});
    planShortcuts.set(pin,{...shortcutScope,key,selector:'[data-wave-plan-today-pin]'});
   }else{
    planShortcuts.delete(next);
    planShortcuts.delete(pin);
   }
   pin.setAttribute('aria-pressed',String(Boolean(pinnedNext)));
   pin.textContent=pinnedNext?'ביטול הצמדה':'הצמדה';
   if(pinnedNext)actions.dataset.planNextPinned='';
   else delete actions.dataset.planNextPinned;
   todayLabel.textContent=focus?.state==='current'?'הפעילות כעת':'הפעילות הבאה';
   if(focus?.date && dates.includes(focus.date) && (focus.date!==selectedDate || focus.date!==planToday())){
    const date=new Date(focus.date+'T12:00:00Z');
    todayLabel.textContent+=' · '+new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'short',timeZone:'UTC'}).format(date);
   }
   todayTitle.textContent=focus?.title||'אין פעילות קרובה להצגה';
   todayTime.hidden=!focus?.time;
   todayTime.textContent=todayTime.hidden?'':focus.time;
  }
  paintTodayFocus();
  next.append(copy,icon('chevron-left'));
  var addVisible=btn('+ פעילות',()=>editor(null,addVisible,selectedDate));addVisible.dataset.wavePlanAdd='';actions.append(next,pin,addVisible);var list=el('section','v121-plan-list');list.setAttribute('aria-label','פעילויות ביום שנבחר');
  if(!selectedDate){
   for(const control of [add,addVisible,calendar,exportDay,smart,next])control.disabled=true;
  }
  const visible=planDisplayRows(trip,true);
  const activityRows=Array.isArray(trip.activities)?trip.activities:[],activityCounts=new Map();
  for(const row of activityRows){
   const key=String(row?.id??'').trim();
   activityCounts.set(key,(activityCounts.get(key)||0)+1);
  }
  var dayItems=activityRows.filter(a=>selectedDate && a?.date===selectedDate && visible.has(a) &&
    ['string','number'].includes(typeof a.id) && String(a.id)!=='' && String(a.id)===String(a.id).trim() &&
    activityCounts.get(String(a.id))===1).sort((a,b)=>String(a.time).localeCompare(String(b.time))),completed=dayItems.filter(a=>a.done).length;
  var progress=el('div','v121-plan-progress'),fill=el('span','v121-plan-progress-fill');progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','התקדמות הפעילויות ביום שנבחר');progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax',String(dayItems.length||1));progress.setAttribute('aria-valuenow',String(completed));progress.setAttribute('aria-valuetext',dayItems.length?completed+' מתוך '+dayItems.length+' פעילויות הושלמו':'אין פעילויות ביום שנבחר');fill.style.width=(dayItems.length?completed/dayItems.length*100:0)+'%';progress.append(fill);
  const photoTrip=contactTrip(c);
  const transitions=photoTrip
    ? window.TravelMateTripContext?.transitionAssessmentsForDate(trip,selectedDate)||{} : {};
  const transitionFor=item=>transitions['activity:'+item.id];
  const riskyItems=dayItems.filter(item=>transitionFor(item)?.risk);
  dayItems.forEach(item=>{var row=el('article','v121-plan-row');row.dataset.waveActivityId=item.id;row.dataset.wavePlanTime=item.time||'';
   var state=item.done?'done':'scheduled';
   if(!item.done && selectedDate===today){
    if(todayData?.current?.kind==='activity'&&String(todayData.current.id)===String(item.id))state='current';
    else if(todayData?.upcoming?.kind==='activity'&&String(todayData.upcoming.id)===String(item.id))state='next';
   }
   row.dataset.activityState=state;
   var timing=el('div','v121-plan-timing');timing.append(el('strong','',item.time||'ללא שעה'),el('small','',Number(item.duration||0)+' דק׳'));var done=btn('',async()=>{if(window.TravelMatePlanner.candidateAdmission){
     var status=row.querySelector('[data-plan-write-status]');
     if(!status){status=el('small');status.dataset.planWriteStatus='';status.setAttribute('role','status');row.append(status);}
     submitActivityControl(done,status,()=>!!selectedPlanRecord(done,context(),item.id),
       view=>window.TravelMatePlanner.setActivityDone(c,item.id,!item.done,view),()=>{
         enhance();[...document.querySelectorAll('.v121-plan-row')].find(n=>n.dataset.waveActivityId===String(item.id))?.querySelector('.v121-plan-done')?.focus();
       });
     return;
    }
    if(done.getAttribute('aria-busy')==='true')return;
    const canToggle=scope=>{
     const record=selectedPlanRecord(done,scope,item.id);
     return !!record && Boolean(record.done)===Boolean(item.done);
    };
    const stillCurrent=()=>canToggle(context());
    if(!stillCurrent())return;
    done.setAttribute('aria-busy','true');
    try{
     const scope=await refreshActivityOwner(c,stillCurrent);
     if(!canToggle(scope) || !stillCurrent())throw Error('ACTIVITY_CONTEXT_CHANGED');
     // A successful commit changes done itself. Only the row binding must survive it.
     await window.TravelMatePlanner.setActivityDone(scope,item.id,!item.done,{
       current:()=>!!selectedPlanRecord(done,context(),item.id)
     });
    }
    catch(error){done.title='לא נשמר: '+error.message;}
    finally{done.removeAttribute('aria-busy');}
   });done.className='v121-plan-done';var dot=el('span','',item.done?'✓':state==='current'?'●':state==='next'?'›':'○');dot.setAttribute('aria-hidden','true');done.append(dot);done.setAttribute('aria-label','סימון הפעילות כהושלמה');done.setAttribute('aria-pressed',String(!!item.done));var open=btn('',()=>details(item.id,open),'v121-plan-open');open.dataset.waveActivityOpen='';
   // A passive refresh may replace either control before the first click.
   const focusScope={scope:c,day:selectedDate,route:location.href,id:String(item.id)};
   rowFocusScopes.set(done,focusScope);
   rowFocusScopes.set(open,{...focusScope,open:true});
   const photoItem=photoTrip && uniquePlanRecord(photoTrip.activities,item.id);
   const explicit=photoItem && belongsToPlan(photoItem,photoTrip) && planPhotoUrl(photoItem.image);
   const linkedImage=latest=>{
    const record=latest && uniquePlanRecord(latest.activities,item.id);
    return record && belongsToPlan(record,latest) && planPhotoUrl(linkedPlanPlace(latest,record)?.image);
   };
   appendPlanPhoto(open,c,explicit||linkedImage(photoTrip),item.title||'הפעילות',explicit?linkedImage:null);
   var copy=el('span','v121-plan-copy');var route=routeInfo(trip,item,visible);
   const schedule=window.TravelMateTripContext?.scheduleMode(item)||item.scheduleMode;
   const timingLabel=schedule==='fixed'?'זמן קבוע':schedule==='window'?'חלון זמן':'זמן גמיש';
   const timingLine=activityLine('clock',Number(item.duration||0)+' דק׳ · '+timingLabel);
   const hour=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
   if(schedule==='window' && hour.test(item.timeWindowStart) && hour.test(item.timeWindowEnd) &&
      item.timeWindowStart<item.timeWindowEnd){
    const range=el('bdi','',item.timeWindowStart+'–'+item.timeWindowEnd);
    range.dir='ltr';
    timingLine.append(document.createTextNode(' · '),range);
   }
   copy.append(el('strong','',item.title),
    activityLine('location-dot',item.locationName||activityCategory(item.category,'פעילות')),timingLine);
   const transition=transitionFor(item);
   if(transition?.risk){
    copy.append(activityLine('route','הערכת מעבר · חסרות '+transition.shortfallMinutes+
      ' דקות · מרווח '+transition.bufferMinutes+' דקות'));
   }
   var routeLine=activityLine('route',route.mode+' · '+route.duration);routeLine.className='v121-plan-route';copy.append(routeLine);
   var stateText={done:'הושלמה',current:'בעיצומה',next:'הפעילות הבאה',scheduled:'בהמשך התוכנית'};
   copy.append(el('small','v121-plan-state',stateText[state]));var arrow=el('span','v121-plan-arrow');arrow.append(icon('chevron-left'));open.append(copy,arrow);open.setAttribute('aria-label','פרטי הפעילות '+item.title);row.append(timing,done,open);list.append(row);});
  const limitedVisits=Boolean(pendingSavedVisits(trip,selectedDate));
  if(limitedVisits){
    const waitingDate=selectedDate;
    const recovery=savedVisitRecovery(c,waitingDate,()=>!active && waitingDate===selectedDate,enhance,planClockController.signal);
    recovery.classList.add('v121-plan-empty');
    list.append(recovery);
  }else for(const item of trip.savedPlaces||[]){
    if(item?.date!==selectedDate || !visible.has(item) || legacyScheduledPlace(trip,item.id,dates)!==item)continue;
    const row=el('article','v121-plan-row');
    row.dataset.waveSavedPlaceId=String(item.id);
    row.dataset.wavePlanTime=item.time;
    row.tabIndex=-1;
    row.setAttribute('aria-label','מקום שמור בתוכנית: '+item.name);
    const timing=el('div','v121-plan-timing');
    timing.append(el('strong','',item.time));
    const copy=el('span','v121-plan-copy');
    copy.append(el('strong','',item.name),activityLine('location-dot',item.address||activityCategory(item.category,'מקום שמור')));
    const previous=old && savedPlanTarget(old,String(item.id),true)?.querySelector('details');
    addSavedPlaceContacts(copy,c,String(item.id),root,previous);
    const card=el('span','v121-plan-open');
    const photoPlace=photoTrip && legacyScheduledPlace(photoTrip,item.id,dates);
    appendPlanPhoto(card,c,photoPlace && belongsToPlan(photoPlace,photoTrip) && planPhotoUrl(photoPlace.image),item.name);
    card.append(copy);
    row.append(timing,icon('bookmark'),card);
    const next=[...list.children].find(node=>node.dataset.wavePlanTime>item.time);
    list.insertBefore(row,next||null);
   }
  if(!list.children.length)list.append(el('p','v121-plan-empty',selectedDate?
    'אין פעילויות שמורות ביום הזה. אפשר להוסיף פעילות.':'יש לבדוק את תאריכי הטיול לפני עריכת התוכנית.'));
  const day=selectedDate,section=el('details','v121-plan-day-panel');
  section.dataset.wavePlanDaySection=day||'';
  section.open=!collapsedDays.has(day);
  section.append(el('summary','','פעילויות ביום שנבחר'),progress,list);
  let previousOpen=section.open;
  function rememberDayCollapse(){
   if(section.open===previousOpen||!section.isConnected||!current(c)||
      context()?.trip.ownerId!==c.trip.ownerId)return;
   previousOpen=section.open;
   if(previousOpen)collapsedDays.delete(day);else collapsedDays.add(day);
  }
  dayCollapseState.set(root,rememberDayCollapse);
  section.addEventListener('toggle',rememberDayCollapse);
  const daily=day && document.body.dataset.tripView==='plan' && c.userId===c.trip.ownerId
    ? assembleDaySummary(root,c,day,dayItems,summaryOpen):null;
  root.append(header,datesWrap);
  const feedback=el('p','v121-plan-sync-notice');
  feedback.setAttribute('role','status');
  function syncFeedback(){
   const message=planSyncMessage(c);
   if(!message){feedback.remove();return;}
   if(feedback.textContent!==message)feedback.textContent=message;
   if(!feedback.parentNode)datesWrap.after(feedback);
  }
  syncFeedback();
  root.append(planningMode(c,day),actions);
  if(riskyItems.length)root.append(el('p','','סיכון מעבר · '+riskyItems.length));
  if(daily)root.append(daily.disclosure);
  root.append(section);
  if(old)old.replaceWith(root);else plan.prepend(root);attachPlanHeader(root,c,tools,headerFocus);
  if(document.body.dataset.tripView==='plan'){
    // A keyboard user can explore dates without selecting one. Keep the focused date visible.
    var selectedChip=retainDate ? chips.querySelector('[data-wave-plan-date="'+oldDate.day+'"]') :
      chips.querySelector('[aria-pressed=true]');
    if(selectedChip){
      var strip=chips.getBoundingClientRect(), chip=selectedChip.getBoundingClientRect();
      chips.scrollLeft+=getComputedStyle(chips).direction==='rtl'?chip.right-strip.right:chip.left-strip.left;
    }
  }
  syncDateScroll();
  if(restoreVisit && document.activeElement===document.body && !root.closest('[inert],[hidden]')){
    const target=list.querySelector('[data-verify-saved-visits],[data-wave-saved-place-id]');
    (target?.getClientRects().length ? target : section.querySelector('summary')).focus({preventScroll:true});
  }
  if(retainDate && (document.activeElement===document.body || document.activeElement===oldControl) &&
     !root.closest('[inert],[hidden]')){
    const replacement=chips.querySelector('[data-wave-plan-date="'+oldDate.day+'"]');
    if(replacement?.getClientRects().length)replacement.focus({preventScroll:true});
  }
  if(daily){
   savePlanDay(c,day,summaryOpen);
   daily.afterAttach();
   if(summaryFocus && document.activeElement===document.body && current(c)){
    const target=daily.disclosure.querySelector('[data-plan-summary-focus="'+CSS.escape(summaryFocus)+'"]');
    if(target?.getClientRects().length && !target.closest('[inert],[hidden]'))target.focus({preventScroll:true});
   }
  }
  if(document.body.dataset.tripView==='plan'){
   function updatePlanClock(){
    if(!root.isConnected||!current(c)||context()?.trip.ownerId!==trip.ownerId||document.body.dataset.tripView!=='plan')return;
    todayData=admittedToday();
    paintTodayFocus();
    daily?.paintNext();
    const isToday=day===planToday();
    jumpToday.disabled=!planDates(context().trip).includes(planToday());
    for(const row of list.querySelectorAll('[data-wave-activity-id]')){
     if(row.dataset.activityState==='done')continue;
     const matches=entry=>entry?.kind==='activity'&&String(entry.id)===row.dataset.waveActivityId;
     const state=isToday&&matches(todayData?.current)?'current':isToday&&matches(todayData?.upcoming)?'next':'scheduled';
     row.dataset.activityState=state;
     row.querySelector('.v121-plan-state').textContent={current:'בעיצומה',next:'הפעילות הבאה',scheduled:'בהמשך התוכנית'}[state];
    }
   }
   // Screen 07 does not load the legacy Today renderer. Keep one minute
   // refresh per attached Plan view, and recheck immediately on foregrounding.
   const clock=planClockController, options={signal:clock.signal};
   window.addEventListener('travelmate:local-trips-updated',syncFeedback,options);
   window.addEventListener('storage',event=>{
    if(event.key && event.key!=='travelmate-trips' && event.key!=='travelmate-trips-user:'+c.userId)return;
    const latest=context();
    if(!root.isConnected || !sameProjection(c,latest) || latest.trip.ownerId!==trip.ownerId)return;
    const admitted=planDisplayRows(latest.trip,true);
    if(activityRows.some(row=>visible.has(row) && planReferenceId(row.id) &&
       !admitted.has(uniquePlanRecord(latest.trip.activities,row.id))))enhance();
   },options);
   let timer;
   function updateClock(){
    clearTimeout(timer);
    if(clock.signal.aborted||document.hidden||!root.isConnected)return;
    updatePlanClock();
    timer=setTimeout(updateClock,60000-Date.now()%60000+25);
   }
   clock.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
   window.addEventListener('travelmate:trip-finance-authority-changed',()=>{
    const latest=context();
    if(!root.isConnected || !sameProjection(c,latest) || latest.trip.ownerId!==trip.ownerId)return;
    if(limitedVisits!==Boolean(pendingSavedVisits(latest.trip,day)))enhance();
    else updateClock();
   },options);
   document.addEventListener('travelmate:today-minute',updateClock,options);
   document.addEventListener('visibilitychange',updateClock,options);
   updateClock();
  }
  if(shortcut)restorePlanShortcut(shortcut);
  if(retainAction && document.activeElement===document.body){
   const opener=previousAction.element;
   const target=opener.hasAttribute('data-wave-plan-free-time')?free:
     opener.closest('.v121-plan-menu')?add:addVisible;
   if(!target.disabled && target.getClientRects().length && !target.closest('[hidden],[inert]')){
    target.focus({preventScroll:true});
    if(document.activeElement===target)planActionFocus={...previousAction,element:target};
   }
  }
  if(retainRowFocus && !active && document.activeElement===document.body &&
     uniquePlanRecord(rowFocus.scope.trip.activities,rowFocus.id) && uniquePlanRecord(trip.activities,rowFocus.id)){
   const control=rowFocus.open?'[data-wave-activity-open]':'.v121-plan-done';
   const matches=list.querySelectorAll('[data-wave-activity-id="'+CSS.escape(rowFocus.id)+'"] '+control);
   const replacement=matches[0];
   if(matches.length===1 && !replacement.disabled && replacement.getClientRects().length &&
      !replacement.closest('[hidden],[inert]')){
    replacement.focus({preventScroll:true});
   }
  }
  if(retainFocus && document.activeElement===document.body) {
   var replacement=savedPlanTarget(root,previousFocus.id,previousFocus.isPlace);
   replacement?.focus({preventScroll:true});
   if(replacement && document.activeElement===replacement)savedActivityFocus={...previousFocus,element:replacement};
  }
 }

 document.addEventListener('click',function(e){if(document.body.dataset.tripView!=='plan')return;var edit=e.target.closest('[data-edit]'),add=e.target.closest('[data-add-date]');if(edit||add){e.preventDefault();e.stopImmediatePropagation();var row=edit&&edit.closest('[data-activity-id]');editor(row?row.dataset.activityId:null,edit||add,add?.dataset.addDate);}},true);
 document.addEventListener('travelmate:planner-rendered',enhance);document.addEventListener('travelmate:planner-ready',enhance);window.addEventListener('travelmate:feature-ready',enhance);
 window.addEventListener('travelmate:viewchange',()=>{if(document.body.dataset.tripView!=='plan')legacyPlaceVisit=null;retire(false);enhance();});window.addEventListener('travelmate:account-context-changed',retirePresentation);window.addEventListener('pagehide',event=>retirePresentation(event.persisted?'SUSPENDED':'TERMINATED'));
 window.TravelMateActivityPresentation=Object.freeze({open:details,edit:editor,retire:retirePresentation,
  singleCalendarControl,calendarRecord,openSavedActivity,legacyScheduledPlace,openLegacySavedPlace,freeTimeWindows,
  returnToFreeTimeDraft:function(scope,slot){returnFromFreeTime(scope,slot.date,null,slot);},
  openCalendarExport:function(trigger){openTripCalendar(trigger,true);return !!active && active.root.dataset.waveScreen==='45';}});document.dispatchEvent(new Event('travelmate:wave20-ready'));
})();
