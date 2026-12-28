(function(w){
'use strict';
if(!w||!w.document||!/\/trip\/custom\//.test(w.location.pathname))return;
function t(v){return String(v==null?'':v).trim()}
function e(v){return t(v).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
var suspended=false, readinessRequest=0;
function tripScope(){
 var query=new URLSearchParams(location.search),id=query.get('id'),requestedOwner=query.get('owner');
 var store=w.TravelMateTripStore,cloud=w.TravelMateCloud,source=w.TravelMateNext25Source;
 if(suspended||!id||!store?.getTrip||query.getAll('id').length!==1||
    query.getAll('owner').length>1||query.has('invite'))return null;
 var hasActiveActor=typeof cloud?.currentUserId==='function';
 var activeActor=hasActiveActor?String(cloud.currentUserId()||''):null;
 var admitted=source?.snapshot?.();
 if((source||document.body?.dataset?.screenId==='06')&&!admitted)return null;
 var actor=String(admitted?.userId ?? activeActor ?? '');
 var owner=String(admitted?.ownerId ?? actor);
 if(admitted&&String(admitted.tripId)!==id||hasActiveActor&&activeActor!==actor||
    requestedOwner!==null&&requestedOwner!==owner||owner&&!actor)return null;
 var trip=store.getTrip(id,owner);
 if(!trip||String(trip.id)!==id||String(trip.ownerId||'')!==owner||trip.deletePending||trip.deletedAt)return null;
 return {trip,actor,owner,epoch:admitted?.epoch,generation:cloud?.currentIdentityGeneration?.(),route:location.href};
}
function sameScope(a,b){
 return b&&a.route===b.route&&a.epoch===b.epoch&&a.generation===b.generation&&
   a.actor===b.actor&&a.owner===b.owner&&String(a.trip.id)===String(b.trip.id);
}
function lodging(x){
 var qualifies=w.TravelMateLodging41Source?.isLodgingRecord;
 return !!qualifies && readinessRows(x).some(qualifies);
}
function readinessRows(x){
 var admit=w.TravelMateToday?.admittedRows;
 if(!admit)return [];
 return admit(x,x.activities).concat(admit(x,x.savedPlaces)).filter(function(row){return !row.ignored});
}
function planned(x){return readinessRows(x).some(function(row){return !!row.date})}
function docs(x){var h=w.TravelMateDocumentHealth;if(h&&String(h.tripId||'')===String(x.id||'')){return{ready:Number(h.count||0)>0,unknown:false,detail:Number(h.count||0)>0?Number(h.count)+' מסמכים שמורים בכספת':'אין מסמכים שמורים בכספת'}}return{unknown:true,detail:'מצב הכספת זמין לאחר טעינת מסך המסמכים'}}
async function offline(x,current){
 var unknown={unknown:true,detail:'לא ניתן לאמת כרגע את מטמון האופליין'};
 var channel,timer,expired=false;
 try{
  if(!w.TravelMateTripStore?.getTrip(x.id,String(x.ownerId||'')))return{ready:false,detail:'הטיול אינו שמור במאגר המקומי'};
  var worker=w.navigator?.serviceWorker?.controller;
  if(!worker||!w.caches?.match||!w.MessageChannel)return unknown;
  var entry=new URL('index.html',w.location.href).href;
  channel=new w.MessageChannel();
  function valid(){return !expired&&worker===w.navigator.serviceWorker.controller&&(!current||current())}
  var timeout=new Promise(function(resolve){timer=setTimeout(function(){expired=true;resolve(unknown)},1500)});
  async function check(){
   var build=await new Promise(function(resolve){
    channel.port1.onmessage=function(event){resolve(event.data)};
    channel.port1.onmessageerror=function(){resolve(null)};
    worker.postMessage({type:'GET_BUILD'},[channel.port2]);
   });
   if(!valid()||typeof build?.sha!=='string'||typeof build.cacheRevision!=='string'||!/^travelmate-smart-v\d+-(?:20\d{6}-\d+|[a-f0-9]{40}|snapshot-[a-f0-9]{64})$/.test(build?.cacheRevision)||
      build.cacheRevision.replace(/^travelmate-smart-v[0-9]+-/,'')!==build.sha)return unknown;
   var hit=await w.caches.match(entry,{ignoreSearch:true,cacheName:build.cacheRevision});
   if(!valid())return unknown;
   return hit?.ok?{ready:true,detail:'הטיול שמור מקומית והעמוד נמצא במטמון',worker:worker}:
     {ready:false,detail:'הטיול שמור מקומית, אבל עמוד הטיול עדיין לא נמצא במטמון'};
  }
  return await Promise.race([check(),timeout]);
 }catch(_){return unknown}
 finally{expired=true;clearTimeout(timer);channel?.port1.close()}
}
function weather(){var a=document.querySelector('[data-weather-summary]'),b=document.querySelector('[data-weather-temperature]'),s=t(a&&a.textContent);return !s||/טוען|לא הצלחנו/.test(s)?'':[t(b&&b.textContent),s].filter(Boolean).join(' · ')}
function free(x,now){
 var c=w.TravelMateTripContext;
 if(typeof c?.availableMinutesUntilNextFixed!=='function'||typeof c.availableMinutesForNearby!=='function')return null;
 var limit=c.availableMinutesUntilNextFixed(x,now,30);
 if(!Number.isFinite(limit)||limit<45)return null;
 var gap=c.availableMinutesForNearby(x,now);
 return Number.isFinite(gap)&&gap>=45?Math.min(limit,gap):null;
}
function smart(){var c=document.querySelector('[data-smart-trip-mode]');if(!c||c.hidden)return null;var h=c.querySelector('h2'),a=c.querySelector('[data-smart-trip-action]'),href=a?.getAttribute('href');return h&&href?.startsWith('#')?{title:t(h.textContent),reason:t(c.dataset.profileReason),href:href,label:t(a.textContent)||'לפתיחה',action:a}:null}
function activateSmartSuggestion(trigger){
 var suggestion=trigger._todayBriefSuggestion,current=smart();
 if(trigger.isConnected&&suggestion&&sameScope(suggestion.scope,tripScope())&&current?.action===suggestion.action&&current.action.isConnected)current.action.click();
}
function phase(x,now){var api=w.TravelMateToday;if(!api||!api.model)return{small:'היום בטיול',title:'מה חשוב עכשיו'};var m=api.model(x,now),p=String(m.phase||'').toLowerCase();if(p==='before')return{small:'לפני הטיול',title:m.daysUntilStart===1?'מחר יוצאים לדרך':'עוד '+m.daysUntilStart+' ימים יוצאים לדרך'};if(p==='after')return{small:'אחרי הטיול',title:'הטיול הסתיים — הכול נשאר כאן'};if(m.currentOrNext&&m.currentOrNext.state==='current')return{small:'עכשיו',title:t(m.currentOrNext.title)};if(m.currentOrNext&&m.currentOrNext.state==='next')return{small:'הבא היום',title:(t(m.currentOrNext.time)?t(m.currentOrNext.time)+' · ':'')+t(m.currentOrNext.title)};return{small:'היום בטיול',title:'היום פתוח וגמיש'}}
function ensureBrief(){var day=document.querySelector('[data-trip-today]'),b=document.querySelector('[data-today-brief]');if(b)return b;if(!day)return null;b=document.createElement('section');b.className='today-brief';b.dataset.todayBrief='';b.setAttribute('aria-labelledby','today-brief-title');day.insertAdjacentElement('beforebegin',b);document.body.classList.add('today-brief-active');return b}
var briefRender=null;
function briefIdentity(scope){
 return {route:scope.route,epoch:scope.epoch,generation:scope.generation,
   actor:scope.actor,owner:scope.owner,trip:{id:scope.trip.id}};
}
function render(){
 var scope=tripScope(),b=ensureBrief();if(!b){briefRender=null;return;}if(!scope){briefRender=null;b.innerHTML='';return;}
 var x=scope.trip,now=new Date(),p=phase(x,now),signals=[],wx=weather(),f=free(x,now),s=smart();
 var today=typeof w.TravelMateToday?.localDateKey==='function'?w.TravelMateToday.localDateKey(now):null;
 var expenses=scope.actor===scope.owner&&today&&Array.isArray(x.expenses)
   ? x.expenses.filter(function(a){return typeof a?.date==='string'&&a.date.slice(0,10)===today}) : [];
 if(wx){
  var reading=e(wx).replace(/-?\d+°/g,'<bdi dir="ltr">$&</bdi>');
  signals.push('<button type="button" data-brief-weather><i class="fa-solid fa-cloud-sun" aria-hidden="true"></i><span>'+reading+'</span></button>');
 }
 if(f!==null&&f>=45)signals.push('<span><i class="fa-regular fa-hourglass-half" aria-hidden="true"></i>'+Math.round(f)+' דקות פנויות</span>');
 if(expenses.length)signals.push('<a href="#budget"><i class="fa-solid fa-wallet" aria-hidden="true"></i>'+expenses.length+' הוצאות היום</a>');
 var rec=s?'<div class="today-brief__suggestion"><span><small>הצעה אחת של Mate</small><strong>'+e(s.title)+'</strong>'+(s.reason?'<small>'+e(s.reason)+'</small>':'')+'</span><a data-brief-smart href="'+e(s.href)+'">'+e(s.label)+'</a></div>':'';
 // Keep the dialog's opener mounted so a refresh cannot break focus restoration.
 var header=b.firstElementChild;
 if(!header){
  b.innerHTML='<header><div><small></small><h2 id="today-brief-title"></h2></div><button class="today-brief__check" type="button" data-readiness-open aria-haspopup="dialog"><i class="fa-solid fa-list-check" aria-hidden="true"></i><span>בדיקת מוכנות</span></button></header>';
  header=b.firstElementChild;
 }
 header.querySelector('small').textContent=p.small;
 header.querySelector('h2').textContent=p.title;
 var markup=(signals.length?'<div class="today-brief__signals">'+signals.join('')+'</div>':'')+rec;
 var previous=briefRender, sameTrip=previous&&previous.element===b&&sameScope(previous.scope,scope);
 if(!sameTrip||previous.markup!==markup){
  var active=document.activeElement, focused=sameTrip&&active&&
    ['[data-brief-weather]','a[href="#budget"]','[data-brief-smart]'].find(function(selector){return b.querySelector(selector)===active});
  while(header.nextElementSibling)header.nextElementSibling.remove();
  header.insertAdjacentHTML('afterend',markup);
  if(focused)(b.querySelector(focused)||header.querySelector('[data-readiness-open]')).focus({preventScroll:true});
  briefRender={element:b,scope:briefIdentity(scope),markup:markup};
 }
 var recommendation=b.querySelector('[data-brief-smart]');
 if(recommendation)recommendation._todayBriefSuggestion={scope:briefIdentity(scope),action:s.action};
}
function ensureDialog(){var d=document.querySelector('[data-readiness]');if(d)return d;d=document.createElement('section');d.className='trip-readiness';d.dataset.readiness='';d.hidden=true;d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-labelledby','readiness-title');d.innerHTML='<div class="trip-readiness__sheet"><header><div><small>Trip Health Check</small><h2 id="readiness-title">הטיול מוכן?</h2><p data-readiness-summary></p></div><button type="button" data-readiness-close aria-label="סגירה"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header><ol data-readiness-list></ol><footer><small>הבדיקה משתמשת רק במידע שכבר שמור ב־TravelMate. היא לא מפעילה GPS ולא משנה את התוכנית.</small></footer></div>';document.body.appendChild(d);return d}
function row(x){var icon=x.unknown?'fa-minus':x.ready?'fa-check':'fa-arrow-left';return'<li><span class="trip-readiness__state"><i class="fa-solid '+icon+'" aria-hidden="true"></i></span><div><strong>'+e(x.title)+'</strong><small>'+e(x.detail)+'</small></div>'+(x.href?'<a href="'+e(x.href)+'">'+e(x.action)+'</a>':'')+'</li>'}
async function profile(){if(navigator.onLine===false||!w.TravelMateCloud||!w.TravelMateUserProfile)return{unknown:true};try{var s=await w.TravelMateCloud.getSession(),u=s&&s.user;if(!u)return{unknown:true};var q=w.TravelMateUserProfile.preferenceSummary(w.TravelMateUserProfile.fromUser(u).preferences);return{ready:!q.isEmpty,detail:q.completionLabel}}catch(err){return{unknown:true}}}
function briefBudgetReady(x) {
 if(x.budgetUnlimited===true)return true;
 if(x.budgetSpecified===false)return false;
 if(x.budgetSpecified===true)return typeof x.budget==='number'&&Number.isFinite(x.budget)&&x.budget>=0;
 return Number(x.budget||0)>0;
}
async function open(trigger){
 var scope=tripScope();if(!scope)return;
 var request=++readinessRequest,x=scope.trip,d=ensureDialog();
 function current(){return request===readinessRequest&&sameScope(scope,tripScope())&&trigger.isConnected!==false}
 var profileTimer,results;
 try{
  var limit=new Promise(function(resolve){profileTimer=setTimeout(function(){resolve({unknown:true})},1500)});
  results=await Promise.all([Promise.race([profile(),limit]),offline(x,current)]);
 }finally{clearTimeout(profileTimer)}
 var pr=results[0],off=results[1];
 var latest=tripScope();
 if(request!==readinessRequest||!sameScope(scope,latest)||trigger.isConnected===false)return;
 x=latest.trip;
 if(off.ready&&off.worker!==w.navigator?.serviceWorker?.controller)off={unknown:true,detail:'לא ניתן לאמת כרגע את מטמון האופליין'};
 var ownsTrip=scope.actor===scope.owner;
 var doc=ownsTrip?docs(x):{unknown:true,detail:'המסמכים זמינים לפי הרשאת הכספת'};
 var items=[
 {title:'תוכנית בסיסית',ready:planned(x),detail:planned(x)?'יש פריטים מתוכננים':'כדאי להוסיף לפחות פעילות אחת',href:'#plan',action:'לתוכנית'},
 {title:'לינה וכתובת',ready:lodging(x),detail:lodging(x)?'מקום לינה נמצא בטיול':'שמירת הלינה עוזרת לניווט',href:'#places',action:'למקומות'},
 ownsTrip?{title:'תקציב ומטבע',ready:briefBudgetReady(x),detail:x.budgetUnlimited===true?'הוגדר ללא הגבלה':x.budgetSpecified===true&&x.budget===0?'הוגדר תקציב 0':briefBudgetReady(x)&&Number(x.budget)>0?'מסגרת התקציב הוגדרה':'בחר מסגרת או ללא הגבלה',href:'#budget',action:'לתקציב'}:{title:'תקציב ומטבע',unknown:true,detail:'התקציב זמין לפי הרשאת התקציב'},
 {title:'מסמכים חשובים',ready:doc.ready,unknown:doc.unknown,detail:doc.detail,href:'#documents',action:'למסמכים'},
 {title:'העדפות אישיות',ready:pr.ready,unknown:pr.unknown,detail:pr.unknown?'הבדיקה זמינה כשפרטי החשבון טעונים':pr.detail},
 {title:'זמינות אופליין',ready:off.ready,unknown:off.unknown,detail:off.detail}];
 var known=items.filter(function(a){return!a.unknown}),missing=known.filter(function(a){return!a.ready}).length;d.querySelector('[data-readiness-summary]').textContent=missing?'נשארו '+missing+' דברים שכדאי להשלים.':known.length<items.length?'חלק מהבדיקות עדיין לא אומתו.':'הבסיס לטיול מוכן.';d.querySelector('[data-readiness-list]').innerHTML=items.map(row).join('');d.hidden=false;d._trigger=trigger;d.querySelector('[data-readiness-close]').focus()
}
function retire(){
 readinessRequest++;
 var b=document.querySelector('[data-today-brief]');briefRender=null;
 if(b)b.innerHTML='';
 var d=document.querySelector('[data-readiness]');
 if(d){d.hidden=true;d._trigger=null;d.querySelector('[data-readiness-summary]').textContent='';
  d.querySelector('[data-readiness-list]').innerHTML='';}
}
function close(){readinessRequest++;var d=document.querySelector('[data-readiness]');if(!d||d.hidden)return;var trigger=d._trigger;d._trigger=null;d.hidden=true;if(trigger)trigger.focus()}
function start(){render();document.addEventListener('click',function(ev){var a=ev.target.closest('[data-readiness-open]');if(a){ev.preventDefault();open(a);return}if(ev.target.closest('[data-readiness-close]')){close();return}if(ev.target.closest('[data-brief-weather]')){var wv=document.querySelector('[data-weather-top-widget]');if(wv)wv.click();return}var suggestion=ev.target.closest('[data-brief-smart]');if(suggestion){ev.preventDefault();activateSmartSuggestion(suggestion);return}var link=ev.target.closest('.today-brief a[href^="#"],.trip-readiness a[href^="#"]');if(link&&w.TravelMateNavigation&&w.TravelMateNavigation.open){ev.preventDefault();var view=link.getAttribute('href').slice(1);close();w.TravelMateNavigation.open(view)}});document.addEventListener('keydown',function(ev){var d=document.querySelector('[data-readiness]');if(ev.key==='Escape'){close();return}if(ev.key!=='Tab'||!d||d.hidden)return;var f=[].slice.call(d.querySelectorAll('button,a[href]')).filter(function(n){return!n.disabled});if(!f.length)return;var first=f[0],last=f[f.length-1];if(ev.shiftKey&&document.activeElement===first){ev.preventDefault();last.focus()}else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first.focus()}});['travelmate:planner-rendered','travelmate:places-updated','travelmate:activities-updated','travelmate:smart-trip-updated','travelmate:today-minute'].forEach(function(n){document.addEventListener(n,render)});w.addEventListener('travelmate:weather-context-change',render);w.addEventListener('travelmate:local-trips-updated',render);w.addEventListener('focus',render);w.addEventListener('travelmate:account-context-changed',retire);
 // Overview has a boundary clock of its own and may not load the Plan minute ticker.
 document.addEventListener('travelmate:overview-clock',render);
 // Weather updates the existing label in its own connectivity listener.
 // Sample it after all listeners, without triggering another forecast request.
 function syncWeatherLabel(){
  var previous=briefRender;
  if(!previous||document.body.dataset.screenId!=='06')return;
  w.requestAnimationFrame(function(){
   if(briefRender&&sameScope(previous.scope,tripScope()))render();
  });
 }
 w.addEventListener('online',syncWeatherLabel);
 w.addEventListener('offline',syncWeatherLabel);
 w.addEventListener('pagehide',function(){suspended=true;retire()});
 w.addEventListener('pageshow',function(){suspended=false;render()});
 var tries=0,settle=w.setInterval(function(){tries+=1;render();if(tries>=16||smart())w.clearInterval(settle)},250)}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start()
})(typeof window==='undefined'?null:window);