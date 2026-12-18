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
function readFired(){try{var value=JSON.parse(localStorage.getItem(FIRED_KEY)||'{}');return value&&typeof value==='object'?value:{}}catch(error){return{}}}
function writeFired(value){try{localStorage.setItem(FIRED_KEY,JSON.stringify(value))}catch(error){}}
function pruneFired(map,now){var cutoff=now.getTime()-30*86400000,changed=false;Object.keys(map).forEach(function(key){if(Number(map[key]||0)<cutoff){delete map[key];changed=true}});if(changed)writeFired(map);return map}
function dueReminders(trip,now){now=now instanceof Date?now:new Date(now||Date.now());if(!trip)return[];var fired=pruneFired(readFired(),now),result=[];function collect(kind,record){if(!enabled(record))return;var when=eventTime(record),delta=when.getTime()-now.getTime(),lead=leadMinutes(record),key=firedKey(trip,kind,record);if(delta<0||delta>lead*60000||fired[key])return;result.push({kind:kind,record:record,when:when,leadMinutes:lead,key:key})}(trip.activities||[]).forEach(function(record){collect('activity',record)});(trip.savedPlaces||[]).forEach(function(record){collect('place',record)});return result.sort(function(a,b){return a.when-b.when})}
function markFired(entry,now){var map=readFired();map[entry.key]=(now instanceof Date?now:new Date()).getTime();writeFired(map)}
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
function showBanner(entry){var banner=ensureBanner(),record=entry.record;if(!banner||!banner.isConnected)return;banner.querySelector('[data-fixed-reminder-title]').textContent=recordTitle(record);banner.querySelector('[data-fixed-reminder-copy]').textContent='מתחיל בעוד עד '+entry.leadMinutes+' דקות · '+String(record.time||'');banner.hidden=false}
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
    return navigator.serviceWorker.ready.then(function(registration){
      if(!current())return false;
      return registration.showNotification(title,options).then(function(){return true});
    }).catch(function(){return false});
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
function tick(){var trip=currentTrip(),now=new Date();dueReminders(trip,now).forEach(function(entry){markFired(entry,now);showBanner(entry);showSystem(entry,trip)})}
function scheduleTick(){clearInterval(timer);timer=setInterval(tick,TICK_MS);tick()}
function clearFired(trip,kind,record){var map=readFired(),key=firedKey(trip,kind,record);if(map[key]){delete map[key];writeFired(map)}}
function enhancePlan(){var trip=currentTrip(),plan=document.getElementById('plan');if(!trip||!plan)return;plan.querySelectorAll('.planned-activity,.saved-place').forEach(function(row){var record=rowRecord(row,trip),actions=row.querySelector('.activity-buttons,.saved-place-actions'),button=actions&&actions.querySelector('[data-fixed-reminder]'),when=eventTime(record),eligible=Boolean(record&&actions&&futureFixed(record));if(!eligible){if(button)button.remove();return}if(!button){button=document.createElement('button');button.type='button';button.className='tm-fixed-reminder-action';button.dataset.fixedReminder='';var details=actions.querySelector('[data-plan-details-toggle]');actions.insertBefore(button,details||null)}button.editScope=window.TravelMateTripStore.captureEditScope(trip);var on=enabled(record),lead=leadMinutes(record);button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',(on?'ביטול':'הפעלת')+' תזכורת עבור '+recordTitle(record));button.innerHTML='<i class="fa-'+(on?'solid':'regular')+' fa-bell" aria-hidden="true"></i><span>'+(on?'תזכורת '+lead+' דק׳':'תזכורת')+'</span>'})}
function refresh(){enhancePlan();tick()}
async function onReminderClick(button){
  var row=button.closest('.planned-activity,.saved-place'),trip=currentTrip(),record=rowRecord(row,trip);
  if(!trip||!record||scheduleMode(record)!=='fixed'||button.disabled)return;
  var kind=rowKind(row),turnOn=!enabled(record),lead=leadMinutes(record);
  if(turnOn&&!futureFixed(record)){notifyCopy('האירוע כבר התחיל או אינו עתידי; לא הופעלה תזכורת.');enhancePlan();return}
  var scope=button.editScope||window.TravelMateTripStore.captureEditScope(trip);
  if(!scope.current(trip))return;
  button.disabled=true;
  try{
    var permission=turnOn?await requestPermission():null;
    var saved=await updateRecord(trip,kind,record.id,turnOn,lead,scope);
    if(!scope.admitted(saved)||!scope.current(currentTrip()))return;
    var stored=(saved[kind==='place'?'savedPlaces':'activities']||[]).find(function(item){return String(item.id)===String(record.id)});
    if(!stored||Boolean(stored.reminderEnabled)!==turnOn)return;
    if(!turnOn){clearFired(trip,kind,record);notifyCopy('התזכורת בוטלה.')}
    else if(permission==='granted')notifyCopy('תזכורת הופעלה ל־'+lead+' דקות לפני כל עוד TravelMate פתוחה.');
    else if(permission==='denied')notifyCopy('תזכורת הופעלה בתוך TravelMate. הרשאת התראות מערכת חסומה במכשיר.');
    else notifyCopy('תזכורת הופעלה בתוך TravelMate כשהאפליקציה פתוחה.');
    enhancePlan();if(turnOn)tick();
  }catch(error){if(scope.current(currentTrip()))notifyCopy('שמירת התזכורת לא אושרה.')}
  finally{button.disabled=false;}
}
document.addEventListener('click',function(event){var button=event.target.closest('[data-fixed-reminder]');if(button){event.preventDefault();onReminderClick(button);return}if(event.target.closest('[data-fixed-reminder-open]')){var banner=document.querySelector('[data-fixed-reminder-banner]');if(banner)banner.hidden=true;var navigation=window.TravelMateNavigation;if(navigation&&navigation.open)navigation.open('plan');return}if(event.target.closest('[data-fixed-reminder-dismiss]')){var dismiss=document.querySelector('[data-fixed-reminder-banner]');if(dismiss)dismiss.hidden=true}});
document.addEventListener('travelmate:planner-rendered',enhancePlan);
document.addEventListener('travelmate:places-updated',enhancePlan);
window.addEventListener('travelmate:viewchange',function(event){if(event.detail&&event.detail.view==='plan')requestAnimationFrame(enhancePlan)});
window.addEventListener('travelmate:feature-ready',function(event){if(event.detail&&event.detail.view==='plan')requestAnimationFrame(enhancePlan)});
window.addEventListener('travelmate:local-trips-updated',enhancePlan);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')refresh()});
window.TravelMateFixedReminders=Object.freeze({defaultLeadMinutes:DEFAULT_LEAD,scheduleMode:scheduleMode,eventTime:eventTime,enabled:enabled,futureFixed:futureFixed,dueReminders:dueReminders,firedKey:firedKey,selectTrip:selectTrip,refresh:refresh});
function startRuntime(){ensureBanner();enhancePlan();scheduleTick()}
function start(){var ready=window.travelMateTripReady;if(ready&&typeof ready.then==='function'){Promise.resolve(ready).then(function(trip){setActiveTripIdentity(trip);startRuntime()},function(){startRuntime()});return}var trip=currentTrip();if(trip)setActiveTripIdentity(trip);startRuntime()}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
