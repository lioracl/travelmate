(function(){
'use strict';
if(window.TravelMateFixedReminders)return;
var DEFAULT_LEAD=45,TICK_MS=30000,FIRED_KEY='travelmate-fixed-reminders-fired-v1',timer=0,activeTripIdentity=null;
function selectTrip(id,trips,ownerId,ownerKnown){var matches=(Array.isArray(trips)?trips:[]).filter(function(trip){return trip&&String(trip.id)===String(id)});if(ownerKnown)return matches.find(function(trip){return String(trip.ownerId||'')===String(ownerId||'')})||null;return matches.length===1?matches[0]:null}
function setActiveTripIdentity(trip){if(!trip||trip.id==null)return;activeTripIdentity={id:String(trip.id),ownerId:String(trip.ownerId||''),ownerKnown:Object.prototype.hasOwnProperty.call(trip,'ownerId')}}
function currentTrip(){
  var store=window.TravelMateTripStore,params=new URLSearchParams(location.search);
  var ids=params.getAll('id'),owners=params.getAll('owner');
  if(!store||ids.length!==1||!ids[0].trim()||owners.length>1||(owners.length===1&&!owners[0].trim()))return null;
  var id=ids[0],owner=owners[0];
  if(activeTripIdentity&&activeTripIdentity.id===id){
    if(owner&&activeTripIdentity.ownerKnown&&activeTripIdentity.ownerId!==owner)return null;
    return selectTrip(id,store.getTrips?store.getTrips():[],owner||activeTripIdentity.ownerId,Boolean(owner)||activeTripIdentity.ownerKnown);
  }
  var cloud=window.TravelMateCloud;
  var authorized=cloud&&cloud.getCachedTrips?cloud.getCachedTrips():(store.getTrips?store.getTrips():[]);
  return selectTrip(id,authorized,owner,Boolean(owner));
}
function scheduleMode(record){var raw=String(record&&record.scheduleMode||'planned').toLowerCase();if(raw==='fixed'||raw==='booked'||raw==='reservation')return'fixed';if(raw==='window'||raw==='time-window'||raw==='time_window')return'window';if(raw==='flexible'||raw==='free')return'flexible';return'planned'}
function eventTime(record){if(scheduleMode(record)!=='fixed')return null;var date=String(record&&record.date||''),time=String(record&&record.time||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{1,2}:\d{2}$/.test(time))return null;var value=new Date(date+'T'+time.padStart(5,'0')+':00');return Number.isFinite(value.getTime())?value:null}
function leadMinutes(record){var value=Math.round(Number(record&&record.reminderLeadMinutes||DEFAULT_LEAD));return Number.isFinite(value)?Math.min(180,Math.max(5,value)):DEFAULT_LEAD}
function enabled(record){return Boolean(record&&record.reminderEnabled)&&!record.done&&scheduleMode(record)==='fixed'&&Boolean(eventTime(record))}
function futureFixed(record,now){var when=eventTime(record),moment=now instanceof Date?now:new Date(now||Date.now());return Boolean(record&&!record.done&&scheduleMode(record)==='fixed'&&when&&when.getTime()>moment.getTime())}
function recordTitle(record){return String(record&&record.title||record&&record.name||'התחייבות קבועה')}
function rowKind(row){return row&&row.matches('.saved-place')?'place':'activity'}
function rowRecord(row,trip){if(!row||!trip)return null;if(rowKind(row)==='place')return (trip.savedPlaces||[]).find(function(item){return String(item.id)===String(row.dataset.savedPlaceId)});return (trip.activities||[]).find(function(item){return String(item.id)===String(row.dataset.activityId)})}
function firedKey(trip,kind,record){return JSON.stringify([String(trip&&trip.ownerId||''),String(trip&&trip.id||''),String(kind||''),String(record&&record.id||''),String(record&&record.date||''),String(record&&record.time||''),String(leadMinutes(record))])}
// Retain only unresolved deltas across a storage outage. Never replace an unreadable ledger.
var pendingFired=new Map(),lastFired={},shownKeys=new Set(),waitingForWorker=new Map();
function readFired(){
  try{
    var value=JSON.parse(localStorage.getItem(FIRED_KEY)||'{}');
    return value&&typeof value==='object'&&!Array.isArray(value)?value:null;
  }catch(error){return null}
}
function syncFired(now){
  var stored=readFired(),map=stored||Object.assign({},lastFired);
  var cutoff=now.getTime()-30*86400000,changed=pendingFired.size>0;
  pendingFired.forEach(function(value,key){if(value===null)delete map[key];else map[key]=value});
  Object.keys(map).forEach(function(key){if(Number(map[key]||0)<cutoff){delete map[key];changed=true}});
  lastFired=map;
  if(stored&&changed){
    try{localStorage.setItem(FIRED_KEY,JSON.stringify(map));pendingFired.clear()}catch(error){/* retry only the ledger on the next tick */}
  }
  return map;
}
function activeReminders(trip,now){
  var entries=new Map();
  function collect(kind,record){
    if(!enabled(record))return;
    var when=eventTime(record),delta=when.getTime()-now.getTime(),lead=leadMinutes(record),key=firedKey(trip,kind,record);
    if(delta<0||delta>lead*60000||entries.has(key))return;
    entries.set(key,{kind:kind,record:record,when:when,leadMinutes:lead,key:key});
  }
  (trip.activities||[]).forEach(function(record){collect('activity',record)});
  (trip.savedPlaces||[]).forEach(function(record){collect('place',record)});
  return Array.from(entries.values()).sort(function(a,b){return a.when-b.when});
}
function dueReminders(trip,now){
  if(!trip)return[];
  now=now instanceof Date?now:new Date(now||Date.now());
  var fired=syncFired(now);
  return activeReminders(trip,now).filter(function(entry){return !fired[entry.key]});
}
function updateRecord(trip,kind,recordId,on,lead,scope){
  var field=kind==='place'?'savedPlaces':'activities',draft=JSON.parse(JSON.stringify(trip));
  var record=(draft[field]||[]).find(function(item){return String(item.id)===String(recordId)});
  if(!record||!scope.current(currentTrip()))return null;
  record.reminderEnabled=Boolean(on);
  if(on)record.reminderLeadMinutes=lead;
  return window.TravelMateTripStore.saveTripFields(draft,trip,[field],scope.options);
}
function notifyCopy(message){if(window.showDayToast)window.showDayToast(message);else{var node=ensureBanner();node.querySelector('[data-fixed-reminder-title]').textContent='תזכורות';node.querySelector('[data-fixed-reminder-copy]').textContent=message;node.hidden=false}}
function reminderUrl(trip){
  var url=new URL(location.pathname,location.origin);
  url.searchParams.set('id',String(trip.id));
  url.searchParams.set('owner',String(trip.ownerId));
  url.searchParams.set('view','plan');
  return url.href;
}
function ensureBanner(){var existing=document.querySelector('[data-fixed-reminder-banner]');if(existing)return existing;var main=document.querySelector('main.content');if(!main)return document.createElement('div');var banner=document.createElement('aside');banner.className='fixed-reminder-banner';banner.dataset.fixedReminderBanner='';banner.hidden=true;banner.setAttribute('role','status');banner.setAttribute('aria-live','polite');banner.innerHTML='<i class="fa-solid fa-bell" aria-hidden="true"></i><div><strong data-fixed-reminder-title>תזכורת</strong><span data-fixed-reminder-copy></span></div><span class="fixed-reminder-banner__actions"><button type="button" data-fixed-reminder-open>פתח תוכנית</button><button type="button" data-fixed-reminder-dismiss aria-label="סגירת התזכורת"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>';var header=main.querySelector('.mobile-header');if(header&&header.nextSibling)main.insertBefore(banner,header.nextSibling);else main.prepend(banner);return banner}
function clearBanner(){
  shownKeys.clear();
  var banner=document.querySelector('[data-fixed-reminder-banner]');
  if(!banner)return;
  banner.hidden=true;
  banner.querySelector('[data-fixed-reminder-title]').textContent='';
  banner.querySelector('[data-fixed-reminder-copy]').textContent='';
}
function showBanner(entries){
  var banner=ensureBanner();
  if(!banner||!banner.isConnected)return false;
  var first=entries[0],title=banner.querySelector('[data-fixed-reminder-title]'),copy=banner.querySelector('[data-fixed-reminder-copy]');
  var heading=entries.length===1?recordTitle(first.record):'תזכורות ('+entries.length+')';
  var message=entries.map(function(entry){
    return (entries.length>1?recordTitle(entry.record)+' · ':'')+'מתחיל בעוד עד '+entry.leadMinutes+' דקות · '+String(entry.record.time||'');
  }).join(' • ');
  if(title.textContent!==heading)title.textContent=heading;
  if(copy.textContent!==message)copy.textContent=message;
  banner.hidden=false;
  return true;
}
function showSystem(entry,trip){
  if(!('Notification'in window)||Notification.permission!=='granted'||!trip.ownerId)return Promise.resolve(false);
  var scope=window.TravelMateTripStore.captureEditScope(trip);
  if(!scope.options.userId||scope.options.generation==null)return Promise.resolve(false);
  var pathname=location.pathname;
  function current(){
    if(location.pathname!==pathname||!scope.current(currentTrip()))return false;
    var params=new URL(location.href).searchParams;
    var ids=params.getAll('id'),owners=params.getAll('owner');
    return ids.length===1&&ids[0]===String(trip.id)&&
      (!owners.length||(owners.length===1&&owners[0]===String(trip.ownerId)));
  }
  if(!current())return Promise.resolve(false);
  var target=reminderUrl(trip);
  var title='TravelMate · '+recordTitle(entry.record);
  var body='התחייבות קבועה מתחילה בעוד עד '+entry.leadMinutes+' דקות · '+String(entry.record.time||'');
  var options={body:body,tag:'travelmate-fixed-'+entry.key,renotify:false,data:{url:target}};
  if(navigator.serviceWorker&&navigator.serviceWorker.ready){
    // A disable/re-enable cycle may reuse the same record key. Only its latest delivery is valid.
    waitingForWorker.set(entry.key,entry);
    return navigator.serviceWorker.ready.then(function(registration){
      if(waitingForWorker.get(entry.key)!==entry)return false;
      var live=currentTrip();
      if(!live||!current()||!activeReminders(live,new Date()).some(function(row){
        return row.key===entry.key&&'TravelMate · '+recordTitle(row.record)===title;
      }))return false;
      return registration.showNotification(title,options).then(function(){return true});
    }).catch(function(){return false}).finally(function(){
      if(waitingForWorker.get(entry.key)===entry)waitingForWorker.delete(entry.key);
    });
  }
  try{
    var note=new Notification(title,options);
    note.onclick=function(){
      if(!current())return;
      window.focus();
      var navigation=window.TravelMateNavigation;
      if(navigation&&navigation.open)navigation.open('plan');
    };
    return Promise.resolve(true);
  }catch(error){return Promise.resolve(false)}
}
function requestPermission(){if(!('Notification'in window))return Promise.resolve('unsupported');if(Notification.permission!=='default')return Promise.resolve(Notification.permission);try{return Promise.resolve(Notification.requestPermission()).catch(function(){return'denied'})}catch(error){return Promise.resolve('denied')}}
function tick(){
  var trip=currentTrip(),now=new Date();
  if(!trip){waitingForWorker.clear();clearBanner();return}
  var fired=syncFired(now),active=activeReminders(trip,now);
  waitingForWorker.forEach(function(_,key){
    if(!active.some(function(entry){return entry.key===key}))waitingForWorker.delete(key);
  });
  var display=active.filter(function(entry){return !fired[entry.key]||shownKeys.has(entry.key)});
  if(!display.length){if(shownKeys.size)clearBanner();return}
  if(!showBanner(display))return;
  shownKeys=new Set(display.map(function(entry){return entry.key}));
  var fresh=display.filter(function(entry){return !fired[entry.key]});
  if(!fresh.length)return;
  fresh.forEach(function(entry){pendingFired.set(entry.key,now.getTime())});
  syncFired(now);
  fresh.forEach(function(entry){showSystem(entry,trip)});
}
function scheduleTick(){clearInterval(timer);timer=setInterval(tick,TICK_MS);tick()}
function clearFired(trip,kind,record){var key=firedKey(trip,kind,record);waitingForWorker.delete(key);pendingFired.set(key,null);syncFired(new Date())}
function enhancePlan(){var trip=currentTrip(),plan=document.getElementById('plan');if(!trip||!plan)return;plan.querySelectorAll('.planned-activity,.saved-place').forEach(function(row){var record=rowRecord(row,trip),actions=row.querySelector('.activity-buttons,.saved-place-actions'),button=actions&&actions.querySelector('[data-fixed-reminder]'),when=eventTime(record),eligible=Boolean(record&&actions&&futureFixed(record));if(!eligible){if(button)button.remove();return}if(!button){button=document.createElement('button');button.type='button';button.className='tm-fixed-reminder-action';button.dataset.fixedReminder='';var details=actions.querySelector('[data-plan-details-toggle]');actions.insertBefore(button,details||null)}button.editScope=window.TravelMateTripStore.captureEditScope(trip);var on=enabled(record),lead=leadMinutes(record);button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',(on?'ביטול':'הפעלת')+' תזכורת עבור '+recordTitle(record));button.innerHTML='<i class="fa-'+(on?'solid':'regular')+' fa-bell" aria-hidden="true"></i><span>'+(on?'תזכורת '+lead+' דק׳':'תזכורת')+'</span>'})}
function refresh(){enhancePlan();tick()}
function reminderTarget(trip,kind,id){
  if(!['string','number'].includes(typeof id) || !String(id).trim() || String(id)!==String(id).trim())return null;
  var rows=trip?.[kind==='place'?'savedPlaces':'activities'];
  if(!Array.isArray(rows))return null;
  var matches=rows.filter(item=>item?.id!=null && String(item.id).trim()===String(id).trim());
  var item=matches[0];
  return matches.length===1 && String(item.id)===String(id) &&
    !item.deleted && !item.deletedAt && !item.deleted_at && !item.deletePending &&
    (item.ownerId==null || String(item.ownerId)===String(trip.ownerId)) &&
    (item.tripId==null || String(item.tripId)===String(trip.id)) ? item : null;
}
async function onReminderClick(button){
  var row=button.closest('.planned-activity,.saved-place'),trip=currentTrip(),record=rowRecord(row,trip);
  if(!trip||!record||scheduleMode(record)!=='fixed'||button.disabled)return;
  var kind=rowKind(row),turnOn=!enabled(record),lead=leadMinutes(record);
  if(turnOn&&!futureFixed(record)){notifyCopy('האירוע כבר התחיל או אינו עתידי; לא הופעלה תזכורת.');enhancePlan();return}
  var scope=button.editScope||window.TravelMateTripStore.captureEditScope(trip);
  if(!scope.current(trip))return;
  var id=record.id;
  if(reminderTarget(trip,kind,id)!==record)return;
  var intent=JSON.stringify(record);
  button.disabled=true;
  try{
    var permission=turnOn?await requestPermission():null;
    // Permission can outlive the event or the selected row. Never apply an old intent to a newer record.
    var latest=currentTrip();
    if(!scope.current(latest))return;
    var target=reminderTarget(latest,kind,id);
    if(button.isConnected===false || !target || JSON.stringify(target)!==intent || (turnOn&&!futureFixed(target))){
      notifyCopy('לא ניתן לאמת את התזכורת כעת. יש לבדוק את פרטי האירוע.');
      enhancePlan();return;
    }
    var saved=await updateRecord(trip,kind,id,turnOn,lead,scope);
    if(!scope.admitted(saved)||!scope.current(currentTrip()))return;
    var stored=reminderTarget(saved,kind,id);
    if(!stored||Boolean(stored.reminderEnabled)!==turnOn)return;
    if(!turnOn){clearFired(trip,kind,record);tick();notifyCopy('התזכורת בוטלה.')}
    else if(permission==='granted')notifyCopy('תזכורת הופעלה ל־'+lead+' דקות לפני כל עוד TravelMate פתוחה.');
    else if(permission==='denied')notifyCopy('תזכורת הופעלה בתוך TravelMate. הרשאת התראות מערכת חסומה במכשיר.');
    else notifyCopy('תזכורת הופעלה בתוך TravelMate כשהאפליקציה פתוחה.');
    enhancePlan();if(turnOn)tick();
  }catch(error){if(scope.current(currentTrip()))notifyCopy('שמירת התזכורת לא אושרה.')}
  finally{button.disabled=false;}
}
document.addEventListener('click',function(event){var button=event.target.closest('[data-fixed-reminder]');if(button){event.preventDefault();onReminderClick(button);return}if(event.target.closest('[data-fixed-reminder-open]')){clearBanner();var navigation=window.TravelMateNavigation;if(navigation&&navigation.open)navigation.open('plan');return}if(event.target.closest('[data-fixed-reminder-dismiss]')){clearBanner()}});
document.addEventListener('travelmate:planner-rendered',enhancePlan);
document.addEventListener('travelmate:places-updated',enhancePlan);
window.addEventListener('travelmate:viewchange',function(event){if(event.detail&&event.detail.view==='plan')requestAnimationFrame(enhancePlan)});
window.addEventListener('travelmate:feature-ready',function(event){if(event.detail&&event.detail.view==='plan')requestAnimationFrame(enhancePlan)});
window.addEventListener('travelmate:local-trips-updated',function(){enhancePlan();if(shownKeys.size||waitingForWorker.size)tick()});
window.addEventListener('travelmate:account-context-changed',function(){clearBanner();lastFired={};pendingFired.clear();waitingForWorker.clear()});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')refresh()});
window.TravelMateFixedReminders=Object.freeze({defaultLeadMinutes:DEFAULT_LEAD,scheduleMode:scheduleMode,eventTime:eventTime,enabled:enabled,futureFixed:futureFixed,dueReminders:dueReminders,firedKey:firedKey,selectTrip:selectTrip,refresh:refresh});
function startRuntime(){ensureBanner();enhancePlan();scheduleTick()}
function start(){var ready=window.travelMateTripReady;if(ready&&typeof ready.then==='function'){Promise.resolve(ready).then(function(trip){setActiveTripIdentity(trip);startRuntime()},function(){startRuntime()});return}var trip=currentTrip();if(trip)setActiveTripIdentity(trip);startRuntime()}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
