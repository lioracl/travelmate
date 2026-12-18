(function(){
'use strict';
var visibleScope=null, expiryTimer=null, request=0;
function retire(){
  request++;
  visibleScope=null;
  clearTimeout(expiryTimer);
  var panel=document.getElementById('plan')?.querySelector('[data-free-time-panel]');
  if(panel){panel.hidden=true;panel.querySelector('[data-free-time-results]').textContent='';}
}
function captureScope(){
  var params=new URLSearchParams(location.search),cloud=window.TravelMateCloud,store=window.TravelMateTripStore;
  var id=params.get('id'),owner=params.get('owner');
  if(!id||params.getAll('id').length!==1||params.getAll('owner').length>1||params.has('invite')||
     !cloud?.currentUserId||!store?.getRouteTrip)return null;
  var actor=String(cloud.currentUserId()||''),generation=cloud.currentIdentityGeneration?.();
  if(actor&&!Number.isSafeInteger(generation))return null;
  var route=location.pathname+location.search,sequence=request;
  var page=window.TravelMateNext25Source,epoch=page?.snapshot()?.epoch;
  function lookup(){
    if(sequence!==request||route!==location.pathname+location.search||cloud!==window.TravelMateCloud||
       store!==window.TravelMateTripStore||actor!==String(cloud.currentUserId()||'')||
       generation!==cloud.currentIdentityGeneration?.()||page!==window.TravelMateNext25Source)return null;
    var storage=cloud.localStorageStatus?.();
    if(storage?.state!=='READY'||String(storage.userId||'')!==actor)return null;
    var trip=store.getRouteTrip(id,owner);
    if(!trip||String(trip.id)!==id||trip.deletedAt||trip.deleted_at||trip.deletePending)return null;
    var actualOwner=String(trip.ownerId||'');
    if(actualOwner!==(owner===null?actor:owner)||Boolean(actualOwner)!==Boolean(actor))return null;
    if(page){
      var active=page.snapshot();
      if(!active||active.epoch!==epoch||String(active.tripId)!==id||
         String(active.ownerId||'')!==actualOwner||String(active.userId||'')!==actor)return null;
    }
    return trip;
  }
  return {lookup:lookup, actor:actor, owner:owner===null?actor:owner, id:id, cloud:cloud, expires:Infinity, editable:false, slots:new WeakSet()};
}
async function authorize(scope){
  if(!scope?.lookup())return null;
  var shared=scope.owner!==scope.actor;
  if(scope.actor){
    var session=await scope.cloud.getSession();
    scope.expires=Number(session?.expires_at)*1000;
    if(session?.user?.id!==scope.actor||!Number.isFinite(scope.expires)||scope.expires<=Date.now()||!scope.lookup())return null;
  }
  scope.editable=!shared;
  if(shared){
    if(navigator.onLine===false)return null;
    var members=await scope.cloud.listTripMembers(scope.owner,scope.id);
    var matches=Array.isArray(members)?members.filter(function(m){return m?.user_id===scope.actor;}):[];
    if(matches.length!==1||!['viewer','editor'].includes(matches[0].role))return null;
    scope.editable=matches[0].role==='editor';
  }
  return scope.expires>Date.now()?scope.lookup():null;
}
function datesForTrip(trip){
  if(!trip||!trip.start||!trip.end)return[];
  var start=new Date(trip.start+'T12:00:00'),end=new Date(trip.end+'T12:00:00'),dates=[];
  if(Number.isNaN(start.getTime())||Number.isNaN(end.getTime()))return dates;
  for(var cursor=new Date(start);cursor<=end;cursor.setDate(cursor.getDate()+1)){
    dates.push([cursor.getFullYear(),String(cursor.getMonth()+1).padStart(2,'0'),String(cursor.getDate()).padStart(2,'0')].join('-'))
  }
  return dates
}
function formatDate(value){
  try{return new Intl.DateTimeFormat('he-IL',{weekday:'long',day:'numeric',month:'long'}).format(new Date(value+'T12:00:00'))}
  catch(error){return value}
}
function durationLabel(minutes){
  var hours=Math.floor(minutes/60),rest=minutes%60,parts=[];
  if(hours)parts.push(hours+' ש׳');
  if(rest)parts.push(rest+' דק׳');
  return parts.join(' ')||minutes+' דק׳'
}
function ensurePanel(plan){
  var panel=plan.querySelector('[data-free-time-panel]');
  if(panel)return panel;
  panel=document.createElement('section');
  panel.className='tm-free-time-panel';
  panel.dataset.freeTimePanel='';
  panel.hidden=true;
  panel.innerHTML='<div class="tm-free-time-head"><div><small>Plan 2.3</small><h3>חלונות זמן פנויים</h3><p>מבוסס על הפעילויות המתוזמנות וזמן המעבר המשוער. פעילויות גמישות וחלונות זמן אינם נחסמים אוטומטית.</p></div><button type="button" data-free-time-close aria-label="סגירת חלונות זמן"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div class="tm-free-time-results" data-free-time-results></div>';
  var toolbar=plan.querySelector('.planner-toolbar');
  if(toolbar&&toolbar.parentNode)toolbar.parentNode.insertBefore(panel,toolbar.nextSibling);else plan.insertBefore(panel,plan.firstChild);
  return panel
}
function render(plan,trip,scope){
  var helper=window.TravelMateTripContext;
  var panel=ensurePanel(plan),host=panel.querySelector('[data-free-time-results]'),dates=datesForTrip(trip),groups=[];
  dates.forEach(function(date){
    var windows=helper.freeTimeWindowsForDate(trip,date,{startTime:'09:00',endTime:'22:00',minimumMinutes:45,bufferMinutes:10});
    if(windows.length)groups.push({date:date,windows:windows})
  });
  if(!groups.length){
    host.innerHTML='<p class="tm-free-time-empty">לא נמצאו כרגע חלונות של 45 דקות ומעלה בין 09:00 ל־22:00.</p>';
    return
  }
  host.innerHTML='';
  groups.forEach(function(group){
    var article=document.createElement('article'),title=document.createElement('h4');
    article.className='tm-free-time-day';title.textContent=formatDate(group.date);article.appendChild(title);
    var list=document.createElement('div');list.className='tm-free-time-list';
    group.windows.forEach(function(windowInfo){
      var item=document.createElement('button');item.type='button';item.className='tm-free-time-window';
      scope.slots.add(item);item.disabled=!scope.editable;item.dataset.freeTimeDate=group.date;item.dataset.freeTimeStart=windowInfo.startTime;
      item.innerHTML='<strong></strong><span></span><i class="fa-solid fa-plus" aria-hidden="true"></i>';
      item.querySelector('strong').textContent=windowInfo.startTime+'–'+windowInfo.endTime;
      item.querySelector('span').textContent=durationLabel(windowInfo.durationMinutes)+' פנויים';
      list.appendChild(item)
    });
    article.appendChild(list);host.appendChild(article)
  })
}
function install(){
  var plan=document.getElementById('plan'),toolbar=plan&&plan.querySelector('.planner-toolbar'),actions=toolbar&&toolbar.querySelector('.planner-toolbar-actions');
  if(!plan||!actions||actions.querySelector('[data-free-time-open]'))return;
  var button=document.createElement('button');button.type='button';button.className='planner-action';button.dataset.freeTimeOpen='';
  button.innerHTML='<i class="fa-regular fa-clock" aria-hidden="true"></i><span>זמן פנוי</span>';
  actions.appendChild(button)
}
async function openPanel(plan){
  retire();
  var turn=request;
  try{
    var scope=captureScope();
    if(!await authorize(scope))return;
    var trip=scope.expires>Date.now()&&scope.lookup();
    if(!trip||!plan||plan!==document.getElementById('plan')||!window.TravelMateTripContext?.freeTimeWindowsForDate)return;
    render(plan,trip,scope);
    var panel=ensurePanel(plan);
    visibleScope=scope;panel.hidden=false;
    if(Number.isFinite(scope.expires))expiryTimer=setTimeout(retire,Math.min(scope.expires-Date.now(),2147483647));
    panel.scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(error){if(turn===request)retire();}
}
async function selectSlot(slot){
  var scope=visibleScope,plan=document.getElementById('plan'),panel=plan?.querySelector('[data-free-time-panel]');
  if(!scope||!panel||panel.hidden||!panel.contains(slot)||!scope.slots.has(slot)||slot.disabled)return;
  try{
    if(!await authorize(scope)||!scope.editable){if(visibleScope===scope)retire();return;}
    if(visibleScope!==scope||!scope.lookup()||scope.expires<=Date.now()||!panel.contains(slot)||panel.hidden)return;
    var add=plan.querySelector('[data-new-activity]');
    if(!add)return;
    add.click();
    if(!scope.lookup()||scope.expires<=Date.now())return;
    var composer=plan.querySelector('.planner-composer');
    if(composer?.elements){
      if(composer.elements.date)composer.elements.date.value=slot.dataset.freeTimeDate;
      if(composer.elements.time)composer.elements.time.value=slot.dataset.freeTimeStart;
      composer.elements.title?.focus();
    }
    window.dispatchEvent(new CustomEvent('travelmate:free-time-selected',{detail:{date:slot.dataset.freeTimeDate,time:slot.dataset.freeTimeStart}}));
  }catch(error){if(visibleScope===scope)retire();}
}
document.addEventListener('click',function(event){
  if(event.target.closest('[data-free-time-open]')){openPanel(document.getElementById('plan'));return;}
  if(event.target.closest('[data-free-time-close]')){retire();return;}
  var slot=event.target.closest('[data-free-time-date]');
  if(slot)selectSlot(slot);
});
['travelmate:account-context-changed','travelmate:canonical-trip-replaced','travelmate:local-trips-updated',
 'travelmate:trip-write-forbidden','travelmate:viewchange','offline','pagehide','popstate'].forEach(function(name){window.addEventListener(name,retire);});
document.addEventListener('travelmate:planner-rendered',function(){retire();install();});
window.addEventListener('travelmate:feature-ready',function(event){if(event.detail&&event.detail.view==='plan')install()});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
})();