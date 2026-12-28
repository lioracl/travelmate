(function(){
'use strict';
var scheduled=0,observer=null,preparedDays=new WeakSet(),openingStatusMap=Object.create(null),openingStatusTripId='';
function context(){return window.TravelMateTripContext||null}
function currentTrip(){
  var route=new URLSearchParams(location.search);
  return window.TravelMateTripStore?.getRouteTrip?.(route.get('id'),route.get('owner'))||null
}
function localDateKey(value){
  var helper=context();
  if(helper&&helper.localDateKey)return helper.localDateKey(value);
  var date=value instanceof Date?value:new Date(value||Date.now());
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
function recordFor(row,trip){
  if(!trip)return null;
  if(row.matches('.saved-place'))return (trip.savedPlaces||[]).find(function(item){return String(item.id)===String(row.dataset.savedPlaceId)});
  return (trip.activities||[]).find(function(item){return String(item.id)===String(row.dataset.activityId)})
}
function recordKind(row){return row.matches('.saved-place')?'place':'activity'}
function safeUrl(value){
  var raw=String(value||'').trim();if(!raw)return'';
  try{var url=new URL(raw,location.href);return /^https?:$/.test(url.protocol)?url.href:''}catch(error){return''}
}
function navigationUrl(record,trip){
  if(!record)return'';
  var direct=safeUrl(record.maps||record.googleMapsUrl||record.directionsUrl);
  if(direct)return direct;
  var helper=context(),point=helper&&helper.coordinates?helper.coordinates(record):null,destination='';
  if(point)destination=point.lat+','+point.lon;
  else destination=[record.address,record.locationName,record.name||record.title,trip&&trip.city,trip&&trip.country].filter(Boolean).join(', ');
  return destination?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination):''
}
function scheduleMode(record){
  var helper=context();return helper&&helper.scheduleMode?helper.scheduleMode(record):'planned'
}
function dayMode(trip,date){
  var helper=context();return helper&&helper.dayMode?helper.dayMode(trip,date):'unclassified'
}
function dayModeLabel(mode){
  return mode==='scheduled'?'יום מתוזמן':mode==='balanced'?'יום מאוזן':mode==='flexible'?'יום גמיש':''
}
function dayModeOverride(trip,date){
  var helper=context();return helper&&helper.explicitDayMode?helper.explicitDayMode(trip,date):''
}
async function saveDayMode(trip,date,select){
  var store=window.TravelMateTripStore;
  if(!trip||!date||!(store&&store.saveTripFields)||select.disabled)return;
  var scope=select.editScope||store.captureEditScope(trip),value=select.value;
  if(!scope.current(trip))return;
  var draft=JSON.parse(JSON.stringify(trip));
  draft.dayModes=Object.assign({},draft.dayModes||{});
  if(value==='auto')delete draft.dayModes[date];else draft.dayModes[date]=value;
  select.disabled=true;
  try{
    var saved=await store.saveTripFields(draft,trip,['dayModes'],scope.options);
    if(!scope.current(currentTrip()))return;
    if(!scope.admitted(saved))throw new Error('TRIP_SAVE_UNCONFIRMED');
    delete select.dataset.unsavedMode;
    schedule();
  }catch(error){
    if(scope.current(currentTrip())){
      select.dataset.unsavedMode=value;
      if(window.showDayToast)window.showDayToast('בחירת אופי היום טרם נשמרה.');
    }
  }finally{select.disabled=false;}
}
function ensureToolbar(plan,trip){
  var toolbar=plan.querySelector('.planner-toolbar'),actions=toolbar&&toolbar.querySelector('.planner-toolbar-actions');
  if(!toolbar||!actions||toolbar.dataset.planUxToolbar==='true')return;
  toolbar.dataset.planUxToolbar='true';
  var add=actions.querySelector('[data-new-activity]');if(add)add.classList.add('primary');
  var calendar=actions.querySelector('[data-open-trip-calendar]'),more=actions.querySelector('.planner-more'),menu=more&&more.querySelector('.planner-more-menu');
  if(calendar){calendar.classList.remove('primary');if(menu)menu.insertBefore(calendar,menu.firstChild)}
  var today=document.createElement('button');today.type='button';today.className='planner-action';today.dataset.planJumpToday='';
  today.innerHTML='<i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i><span>היום</span>';
  if(more)actions.insertBefore(today,more);else actions.appendChild(today);
  var key=localDateKey(new Date()),hasToday=Boolean(trip&&String(trip.start||'')<=key&&String(trip.end||'')>=key);
  today.disabled=!hasToday;today.title=hasToday?'מעבר ליום הנוכחי בטיול':'הטיול אינו מתקיים היום';
  today.addEventListener('click',function(){
    var card=plan.querySelector('.generated-day[data-day-date="'+key+'"]');
    if(!card)return;
    if(card.classList.contains('day-collapsed')){var badge=card.querySelector('.badge');if(badge)badge.click()}
    markDateSelection(key);card.scrollIntoView({behavior:'smooth',block:'start'})
  })
}
function makeToggle(row,actions){
  var button=actions.querySelector('[data-plan-details-toggle]');if(button)return button;
  button=document.createElement('button');button.type='button';button.className='tm-plan-details-toggle';button.dataset.planDetailsToggle='';
  button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','פתיחת כל פרטי הפעילות');
  button.innerHTML='<i class="fa-solid fa-chevron-down" aria-hidden="true"></i><span>פרטים</span>';
  actions.appendChild(button);return button
}
function makeNavigation(actions,record,trip){
  if(actions.querySelector('.tm-plan-nav-action'))return;
  var href=navigationUrl(record,trip);if(!href)return;
  var link=document.createElement('a');link.className='tm-plan-nav-action';link.href=href;link.target='_blank';link.rel='noopener noreferrer';
  link.setAttribute('aria-label','ניווט אל '+String(record&&record.name||record&&record.title||'הפעילות'));
  link.innerHTML='<i class="fa-solid fa-route" aria-hidden="true"></i><span>ניווט</span>';
  actions.insertBefore(link,actions.firstChild)
}
function syncDone(row){
  var button=row.querySelector('[data-toggle-done],[data-toggle-saved-done]');if(!button)return;
  var done=row.classList.contains('done');button.setAttribute('aria-pressed',String(done));
  button.setAttribute('aria-label',done?'סומן כהושלם. לחיצה תחזיר למתוכנן':'סימון כהושלם')
}
function makeActivityMedia(row,record){
  if(row.matches('.saved-place')||row.querySelector('.tm-plan-activity-media'))return;
  var media=document.createElement('span');media.className='tm-plan-activity-media';
  var image=safeUrl(record&&record.image);
  if(image){
    var img=document.createElement('img');img.src=image;img.alt='תמונה של '+String(record.title||'הפעילות');img.loading='lazy';
    img.addEventListener('error',function(){media.classList.add('tm-plan-image-placeholder');media.innerHTML='<i class="fa-solid fa-location-dot" aria-hidden="true"></i>'});
    media.appendChild(img)
  }else{
    media.classList.add('tm-plan-image-placeholder');media.innerHTML='<i class="fa-solid fa-location-dot" aria-hidden="true"></i>'
  }
  var copy=row.querySelector('.activity-copy');if(copy)row.insertBefore(media,copy)
}
function addLocation(row,record){
  var host=row.querySelector('.activity-copy,.saved-place-content');if(!host||host.querySelector('.tm-plan-location'))return;
  var value=String(record&&(record.address||record.locationName)||'').trim();if(!value)return;
  var line=document.createElement('span');line.className='tm-plan-location';
  line.innerHTML='<i class="fa-solid fa-location-dot" aria-hidden="true"></i><span></span>';line.querySelector('span').textContent=value;
  var strong=host.querySelector('strong,h3');if(strong&&strong.nextSibling)host.insertBefore(line,strong.nextSibling);else host.appendChild(line)
}
function detailRow(icon,text){
  var p=document.createElement('p');p.innerHTML='<i class="'+icon+'" aria-hidden="true"></i><span></span>';p.querySelector('span').textContent=text;return p
}
function detailLink(icon,label,href){
  var a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';
  a.innerHTML='<i class="'+icon+'" aria-hidden="true"></i><span></span>';a.querySelector('span').textContent=label;return a
}
function addSecondaryDetails(row,record){
  if(row.querySelector('.tm-plan-secondary-details')||!record)return;
  var details=document.createElement('section');details.className='tm-plan-secondary-details';details.setAttribute('aria-label','פרטים נוספים');
  var address=String(record.address||'').trim(),description=String(record.description||record.note||record.notes||'').trim();
  var phone=String(record.phone||record.telephone||'').trim(),hours=String(record.openingHours||record.opening_hours||'').trim();
  var rating=record.rating||record.googleRating||'',reviews=record.reviewCount||record.ratingsCount||'';
  if(address)details.appendChild(detailRow('fa-solid fa-location-dot',address));
  if(description)details.appendChild(detailRow('fa-regular fa-note-sticky',description));
  if(hours)details.appendChild(detailRow('fa-regular fa-clock',hours));
  if(rating)details.appendChild(detailRow('fa-solid fa-star','ציון '+rating+(reviews?' · '+reviews+' ביקורות':'')));
  var nav=document.createElement('nav'),official=safeUrl(record.website||record.officialUrl),ratings=safeUrl(record.ratingsUrl||record.googleMapsUrl);
  if(official)nav.appendChild(detailLink('fa-solid fa-globe','אתר רשמי',official));
  if(ratings&&!row.querySelector('.google-rating-link')){var reviewLink=detailLink('fa-brands fa-google','ציונים וביקורות',ratings);reviewLink.className='google-rating-link';reviewLink.dataset.planSecondaryReviews='';nav.appendChild(reviewLink)}
  if(phone){var tel=document.createElement('a');tel.href='tel:'+phone.replace(/[^+\d]/g,'');tel.innerHTML='<i class="fa-solid fa-phone" aria-hidden="true"></i><span></span>';tel.querySelector('span').textContent=phone;nav.appendChild(tel)}
  if(nav.childNodes.length)details.appendChild(nav);
  if(!row.matches('.saved-place')){
    var calendar=document.createElement('button');calendar.type='button';calendar.className='saved-calendar-link';
    calendar.dataset.calendarExportActivity='';calendar.innerHTML='<i class="fa-solid fa-calendar-plus" aria-hidden="true"></i><span>הוסף ליומן</span>';
    calendar.addEventListener('click',function(){var exporter=window.TravelMateCalendarExportUI;if(exporter)exporter.open(currentTrip(),record,calendar)});
    nav.appendChild(calendar);if(!nav.parentNode)details.appendChild(nav)
  }
  if(!details.childNodes.length)return;
  row.appendChild(details)
}
function setPlanText(node,text){if(node&&node.textContent!==text)node.textContent=text}
function addStatus(row,label,type){
  var host=row.querySelector('.activity-copy,.saved-place-content');if(!host)return;
  var existing=host.querySelector('.tm-plan-state-badge'),className='tm-plan-state-badge '+(type==='now'?'is-now':'is-next');
  if(label&&existing?.className===className&&existing.textContent===label)return;
  if(existing)existing.remove();
  if(!label)return;
  var badge=document.createElement('span');badge.className=className;badge.textContent=label;host.appendChild(badge)
}
function statusMap(trip){
  var map=Object.create(null),today=localDateKey(new Date());
  if(!trip||String(trip.start||'')>today||String(trip.end||'')<today)return map;
  var now=new Date(),current=now.getHours()*60+now.getMinutes(),records=[];
  (trip.activities||[]).forEach(function(record){records.push({kind:'activity',record:record})});
  (trip.savedPlaces||[]).forEach(function(record){records.push({kind:'place',record:record})});
  records=records.filter(function(entry){var mode=scheduleMode(entry.record);return String(entry.record.date||'')===today&&!entry.record.done&&mode!=='flexible'&&mode!=='window'}).map(function(entry){
    var parts=String(entry.record.time||'').split(':').map(Number),start=Number.isFinite(parts[0])?parts[0]*60+(parts[1]||0):null;
    return{kind:entry.kind,record:entry.record,start:start,duration:Number(entry.record.duration||60)}
  }).filter(function(entry){return entry.start!==null}).sort(function(a,b){return a.start-b.start});
  var active=records.find(function(entry){return entry.start<=current&&entry.start+entry.duration>current});
  var next=records.find(function(entry){return entry.start>current});
  if(active)map[active.kind+':'+active.record.id]={label:'עכשיו',type:'now'};
  if(next)map[next.kind+':'+next.record.id]={label:'הבא',type:'next'};
  return map
}
function transitionMap(trip){
  var helper=context(),map=Object.create(null);
  if(!helper||typeof helper.transitionAssessmentsForDate!=='function'||!trip)return map;
  var snapshot=window.TravelMatePlanLiveRouting?.getSnapshot();
  var authorized=snapshot && snapshot.tripId===String(trip.id) && snapshot.ownerId===String(trip.ownerId||'');
  if(trip.ownerId && trip.ownerId!==window.TravelMateCloud?.currentUserId?.() && !authorized)return map;
  var dates=new Set();
  (trip.activities||[]).forEach(function(record){if(record&&record.date)dates.add(String(record.date))});
  (trip.savedPlaces||[]).forEach(function(record){if(record&&record.date)dates.add(String(record.date))});
  dates.forEach(function(date){
    var current=helper.transitionAssessmentsForDate(trip,date);
    Object.keys(current||{}).forEach(function(key){map[key]=current[key]})
  });
  if(authorized)Object.assign(map,snapshot.transitions);
  return map
}
function travelModeLabel(mode){
  var helper=context();if(helper&&typeof helper.travelModeLabel==='function')return helper.travelModeLabel(mode);
  return mode==='walk'?'\u05d4\u05dc\u05d9\u05db\u05d4':mode==='bike'?'\u05d0\u05d5\u05e4\u05e0\u05d9\u05d9\u05dd':mode==='drive'?'\u05e8\u05db\u05d1':mode==='taxi'?'\u05de\u05d5\u05e0\u05d9\u05ea':mode==='metro'?'\u05de\u05d8\u05e8\u05d5':mode==='rail'?'\u05e8\u05db\u05d1\u05ea':'\u05ea\u05d7\u05d1\u05d5\u05e8\u05d4 \u05e6\u05d9\u05d1\u05d5\u05e8\u05d9\u05ea'
}
function addTransition(row,transition){
  var host=row.querySelector('.activity-copy,.saved-place-content');if(!host)return;
  var existing=host.querySelector('.tm-plan-transition');
  row.classList.toggle('tm-plan-travel-risk',Boolean(transition&&transition.risk));
  if(!transition){if(existing)existing.remove();return}
  var className='tm-plan-transition'+(transition.risk?' is-risk':' is-ok'),source=transition.source||'estimate';
  var prefix=transition.source==='live'?'\u05de\u05e1\u05dc\u05d5\u05dc \u05d7\u05d9':transition.source==='manual'?'זמן מעבר':'הערכת מעבר';
  var text=prefix+' · כ־'+transition.travelMinutes+' דק׳ · '+travelModeLabel(transition.mode)+(transition.bufferMinutes?' + '+transition.bufferMinutes+' דק׳ מרווח':'');
  if(transition.risk)text+=' · חסרות כ־'+transition.shortfallMinutes+' דק׳';
  else if(transition.latestDepartureTime)text+=' · כדאי לצאת עד '+transition.latestDepartureTime;
  else text+=' · נשארו '+transition.gapMinutes+' דק׳ בין הפעילויות';
  if(existing?.className===className&&existing.dataset.transitionSource===source&&existing.querySelector('span')?.textContent===text)return;
  if(existing)existing.remove();
  var line=document.createElement('span');line.className=className;line.dataset.transitionSource=source;
  line.innerHTML='<i class="fa-solid '+(transition.risk?'fa-triangle-exclamation':'fa-route')+'" aria-hidden="true"></i><span></span>';
  line.querySelector('span').textContent=text;
  host.appendChild(line)
}
function addOpeningStatus(row,status){
  var host=row.querySelector('.activity-copy,.saved-place-content'),existing=row.querySelector('.tm-plan-opening-status');
  if(!host||!status){if(existing)existing.remove();row.removeAttribute('data-plan-opening-status');return}
  if(row.dataset.planOpeningStatus!==(status.state||'unknown'))row.dataset.planOpeningStatus=status.state||'unknown';
  if(status.state!=='closed'&&status.state!=='closing'){if(existing)existing.remove();return}
  var className='tm-plan-opening-status '+(status.state==='closed'?'is-closed':'is-closing');
  if(existing?.className===className)return;
  if(existing)existing.remove();
  var line=document.createElement('span');line.className=className;
  line.innerHTML='<i class="fa-solid '+(status.state==='closed'?'fa-door-closed':'fa-clock')+'" aria-hidden="true"></i><span></span>';
  line.querySelector('span').textContent=status.state==='closed'?'\u05dc\u05e4\u05d9 OpenStreetMap: \u05e6\u05e4\u05d5\u05d9 \u05dc\u05d4\u05d9\u05d5\u05ea \u05e1\u05d2\u05d5\u05e8 \u05d1\u05d6\u05de\u05df \u05d4\u05d4\u05d2\u05e2\u05d4':'\u05dc\u05e4\u05d9 OpenStreetMap: \u05e2\u05e9\u05d5\u05d9 \u05dc\u05d4\u05d9\u05e1\u05d2\u05e8 \u05d1\u05de\u05d4\u05dc\u05da \u05d4\u05e4\u05e2\u05d9\u05dc\u05d5\u05ea';
  host.appendChild(line)
}
function enhanceRow(row,trip,statuses,transitions){
  var record=recordFor(row,trip),actions=row.querySelector('.activity-buttons,.saved-place-actions');if(!record||!actions)return;
  if(row.dataset.planUxEnhanced!=='true'){
    row.dataset.planUxEnhanced='true';row.classList.add('tm-plan-item');row.dataset.planExpanded='false';
    makeActivityMedia(row,record);addLocation(row,record);addSecondaryDetails(row,record);makeNavigation(actions,record,trip);makeToggle(row,actions)
  }
  var secondaryReview=row.querySelector('[data-plan-secondary-reviews]');
  if(secondaryReview&&[].some.call(row.querySelectorAll('.google-rating-link'),function(link){return link!==secondaryReview&&!link.closest('.tm-plan-secondary-details')}))secondaryReview.remove();
  row.dataset.planScheduleMode=scheduleMode(record);
  syncDone(row);
  var key=recordKind(row)+':'+record.id,status=statuses[key];addStatus(row,status&&status.label,status&&status.type);
  addTransition(row,transitions&&transitions[key]);
  addOpeningStatus(row,String(trip.id||'')===String(openingStatusTripId||'')&&openingStatusMap&&openingStatusMap[key])
}
function dayRecords(trip,date){
  var list=[];
  (trip.activities||[]).forEach(function(record){if(String(record.date||'')===date)list.push(record)});
  (trip.savedPlaces||[]).forEach(function(record){if(String(record.date||'')===date)list.push(record)});
  return list
}
function enhanceDay(card,index,trip,today,transitions,display){
  var date=String(card.dataset.dayDate||card.dataset.tripDate||'');if(!date)return;
  var records=dayRecords(display,date),done=records.filter(function(record){return !!record.done}).length,total=records.length;
  card.classList.toggle('tm-plan-day-current',date===today&&String(trip.start||'')<=today&&String(trip.end||'')>=today);
  card.classList.toggle('tm-plan-day-future',date>today);card.classList.toggle('tm-plan-day-past',date<today);
  var heading=card.querySelector('.day-heading'),summary=heading&&heading.querySelector('.day-summary');
  setPlanText(summary,total?(done+' מתוך '+total+' הושלמו'+(done<total?' · '+(total-done)+' נותרו':'')):'אין פעילויות ביום הזה');
  if(heading){
    var meta=heading.querySelector('.tm-plan-day-kind');if(!meta){meta=document.createElement('span');meta.className='tm-plan-day-kind';heading.querySelector('div').appendChild(meta)}
    setPlanText(meta,date===today&&card.classList.contains('tm-plan-day-current')?'היום':date<today?'עבר':'עתידי');
    var mode=dayMode(display,date),modeText=dayModeLabel(mode),modeBadge=heading.querySelector('.tm-plan-day-mode');
    if(modeText){
      if(!modeBadge){modeBadge=document.createElement('span');modeBadge.className='tm-plan-day-mode';heading.querySelector('div').appendChild(modeBadge)}
      setPlanText(modeBadge,modeText);modeBadge.dataset.dayMode=mode
    }else if(modeBadge)modeBadge.remove();
    var modeSelect=heading.querySelector('.tm-plan-day-mode-select');
    if(!modeSelect){
      modeSelect=document.createElement('select');
      modeSelect.className='tm-plan-day-mode-select';
      modeSelect.setAttribute('aria-label','בחירת אופי היום');
      modeSelect.innerHTML='<option value="auto">אופי יום · אוטומטי</option><option value="flexible">אופי יום · גמיש</option><option value="balanced">אופי יום · מאוזן</option><option value="scheduled">אופי יום · מתוזמן</option>';
      modeSelect.addEventListener('click',function(event){event.stopPropagation()});
      modeSelect.addEventListener('keydown',function(event){event.stopPropagation()});
      modeSelect.addEventListener('change',function(event){event.stopPropagation();saveDayMode(currentTrip(),date,modeSelect)});
      heading.appendChild(modeSelect)
    }
    if (modeSelect.editScope && !modeSelect.editScope.current(trip)) delete modeSelect.dataset.unsavedMode;
    modeSelect.editScope=window.TravelMateTripStore.captureEditScope(trip);
    if (!modeSelect.disabled) modeSelect.value=modeSelect.dataset.unsavedMode || dayModeOverride(trip,date)||'auto';
    var dayTransitions=transitions||{},riskCount=Object.keys(dayTransitions).filter(function(key){return dayTransitions[key]&&dayTransitions[key].date===date&&dayTransitions[key].risk}).length;
    var riskBadge=heading.querySelector('.tm-plan-day-travel-risk');
    if(riskCount){
      if(!riskBadge){riskBadge=document.createElement('span');riskBadge.className='tm-plan-day-travel-risk';heading.querySelector('div').appendChild(riskBadge)}
      setPlanText(riskBadge,'סיכון מעבר · '+riskCount)
    }else if(riskBadge)riskBadge.remove()
  }
  var content=card.querySelector(':scope > div'),empty=content&&content.querySelector('.tm-plan-empty-day');
  if(!total&&content){
    if(!empty){empty=document.createElement('div');empty.className='tm-plan-empty-day';empty.innerHTML='<span>אין פעילויות ביום הזה</span><button type="button" data-plan-empty-add="'+date+'"><i class="fa-solid fa-plus" aria-hidden="true"></i> הוסף פעילות</button>';var note=content.querySelector('.day-note');content.insertBefore(empty,note||null)}
  }else if(empty)empty.remove();
  if(!preparedDays.has(card)&&date>=today){
    preparedDays.add(card);
    var activeTrip=String(trip.start||'')<=today&&String(trip.end||'')>=today;
    var focus=activeTrip?today:(String(trip.start||'')>today?String(trip.start):'');
    var shouldCollapse=Boolean(focus&&date!==focus&&card.dataset.planExplicitOpen!=='true');
    if(shouldCollapse&&!card.classList.contains('day-collapsed')){var badge=card.querySelector('.badge');if(badge)setTimeout(function(){if(card.dataset.planExplicitOpen!=='true'&&!card.classList.contains('day-collapsed'))badge.click()},0)}
    if(!shouldCollapse&&card.classList.contains('day-collapsed')){var openBadge=card.querySelector('.badge');if(openBadge)setTimeout(function(){openBadge.click()},0)}
  }
}
function enhancePastStrip(plan,trip){
  var strip=plan.querySelector('.past-days-strip');if(!strip)return;
  var buttons=[].slice.call(strip.querySelectorAll('[data-open-past-day]')),label=strip.querySelector(':scope > span');
  if(label)label.dataset.count=String(buttons.length);
  buttons.forEach(function(button){
    var date=button.dataset.openPastDay,records=dayRecords(trip,date),done=records.filter(function(record){return !!record.done}).length;
    button.dataset.progress=records.length?(done+'/'+records.length+' הושלמו'):'אין פעילויות'
  })
}
function nextPlanItem(trip,now){
  var today=window.TravelMateToday;if(!today||!trip)return null;
  var date=today.localDateKey(now),focus=today.currentOrNext(today.agenda(trip,date),now);
  if(focus)return focus;
  var dates=[].concat(trip.activities||[],trip.savedPlaces||[]).map(function(item){return String(item.date||'')}).filter(function(value){return value>date}).sort();
  for(var index=0;index<dates.length;index+=1){
    if(index&&dates[index]===dates[index-1])continue;
    focus=today.currentOrNext(today.agenda(trip,dates[index]),0);if(focus)return focus
  }
  return null
}
function ensureNextBanner(plan,trip){
  if(plan.querySelector('.v121-plan-native')){
    plan.querySelector('[data-plan-next]')?.remove();
    return;
  }
  var focus=nextPlanItem(trip,new Date()),banner=plan.querySelector('[data-plan-next]');
  if(!banner){
    banner=document.createElement('section');banner.className='tm-plan-next';banner.dataset.planNext='';banner.setAttribute('aria-label','עכשיו והבא בתוכנית');
    banner.innerHTML='<div><small data-plan-next-label></small><strong data-plan-next-title></strong><span data-plan-next-time></span></div><button type="button" data-plan-next-open>פרטים</button><button type="button" data-plan-next-pin aria-pressed="false" aria-label="הצמדת הפעילות הבאה">הצמדה</button>';
    var toolbar=plan.querySelector('.planner-toolbar');if(toolbar)toolbar.insertAdjacentElement('afterend',banner);else plan.prepend(banner);
    banner.querySelector('[data-plan-next-pin]').onclick=function(){var pinned=banner.classList.toggle('is-pinned');this.setAttribute('aria-pressed',String(pinned));this.textContent=pinned?'ביטול הצמדה':'הצמדה'};
    banner.querySelector('[data-plan-next-open]').onclick=function(){
      var item=banner._planFocus;if(!item)return;
      if(window.TravelMatePlanner)window.TravelMatePlanner.openDay(item.date);
      var rows=plan.querySelectorAll(item.kind==='place'?'[data-saved-place-id]':'[data-activity-id]'),row=[].slice.call(rows).find(function(node){return String(item.kind==='place'?node.dataset.savedPlaceId:node.dataset.activityId)===String(item.id)});
      if(!row)return;markDateSelection(item.date);apply();setExpanded(row,true);row.scrollIntoView({behavior:'smooth',block:'center'});var toggle=row.querySelector('[data-plan-details-toggle]');if(toggle)toggle.focus({preventScroll:true})
    }
  }
  banner.hidden=!focus;banner._planFocus=focus;
  if(!focus){
    delete banner.dataset.signature;
    banner.querySelector('[data-plan-next-label]').textContent='';
    banner.querySelector('[data-plan-next-title]').textContent='';
    banner.querySelector('[data-plan-next-time]').textContent='';
    return
  }
  var label=focus.state==='current'?'עכשיו':'הבא בתוכנית',time=focus.date+' · '+(focus.time==='23:59'?'ללא שעה':focus.time),signature=[focus.kind,focus.id,label,focus.title,time].join('|');
  if(banner.dataset.signature===signature)return;banner.dataset.signature=signature;
  banner.querySelector('[data-plan-next-label]').textContent=label;banner.querySelector('[data-plan-next-title]').textContent=focus.title;banner.querySelector('[data-plan-next-time]').textContent=time
}

var dateSelection=null,dateEpoch=0,dateProvider=null,datePlannerScopes=new WeakMap();
function dateScope(trip){
  var cloud=window.TravelMateCloud,actor=String(cloud&&cloud.currentUserId?cloud.currentUserId():localStorage.getItem('travelmate-active-user')||'');
  if(cloud!==dateProvider){dateProvider=cloud;dateEpoch+=1;dateSelection=null}
  var status=cloud&&cloud.localStorageStatus?cloud.localStorageStatus():null;
  if(!trip||!actor||String(trip.ownerId||'')!==actor||status&&status.state!=='READY')return '';
  return JSON.stringify([actor,String(trip.id||''),String(trip.start||''),String(trip.end||''),Number(trip.days||0),cloud&&cloud.currentIdentityGeneration?cloud.currentIdentityGeneration():null,dateEpoch])
}
function clearDateSelection(){
  dateEpoch+=1;dateSelection=null;
  var strip=document.querySelector('#plan [data-plan-date-navigation]');if(strip)strip.remove()
}
function selectPlanDate(button){
  var plan=document.getElementById('plan'),trip=currentTrip(),scope=dateScope(trip),date=button.dataset.planDateSelect;
  if(document.body.dataset.tripView!=='plan'||!plan||!button.isConnected||!dateSelection||!scope||scope!==dateSelection.scope||button.closest('[data-plan-date-navigation]').dataset.scope!==scope||dateSelection.dates.indexOf(date)<0)return;
  var card=[].find.call(plan.querySelectorAll('.generated-day[data-day-date]'),function(node){return node.dataset.dayDate===date});
  if(!card||date<String(trip.start)||date>String(trip.end))return;
  var planner=window.TravelMatePlanner;if(!planner||planner!==dateSelection.planner||typeof planner.openDay!=='function')return;
  var past=[].find.call(plan.querySelectorAll('[data-open-past-day]'),function(node){return node.dataset.openPastDay===date});
  if(past&&!card.classList.contains('past-trip-day-open'))past.click();
  if(!planner.openDay(date))return;
  dateSelection.date=date;ensureDateSelection(plan,trip);
  card=[].find.call(plan.querySelectorAll('.generated-day[data-day-date]'),function(node){return node.dataset.dayDate===date});
  if(card)card.scrollIntoView({block:'start',behavior:'auto'})
}
function markDateSelection(date){
  var trip=currentTrip(),plan=document.getElementById('plan'),scope=dateScope(trip);if(!plan||!dateSelection||scope!==dateSelection.scope||dateSelection.dates.indexOf(date)<0)return;
  dateSelection.date=date;ensureDateSelection(plan,trip)
}
function ensureDateSelection(plan,trip){
  var scope=dateScope(trip),strip=plan.querySelector('[data-plan-date-navigation]'),dates=[].map.call(plan.querySelectorAll('.generated-day[data-day-date]'),function(node){return String(node.dataset.dayDate||'')}).filter(function(date,index,all){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=String(trip.start||'')&&date<=String(trip.end||'')&&all.indexOf(date)===index}).sort();
  var planner=window.TravelMatePlanner,ready=Boolean(planner&&typeof planner.openDay==='function');
  if(ready){var bound=datePlannerScopes.get(planner);if(bound&&bound!==scope)scope='';else if(scope&&!bound)datePlannerScopes.set(planner,scope)}
  if(!scope||!dates.length){if(strip)strip.remove();dateSelection=null;return}
  var signature=JSON.stringify(dates);
  if(!dateSelection||dateSelection.scope!==scope||dateSelection.signature!==signature||dateSelection.planner!==window.TravelMatePlanner){
    var today=localDateKey(new Date());dateSelection={scope:scope,signature:signature,dates:dates,planner:window.TravelMatePlanner,date:dates.indexOf(today)>=0?today:dates[0]}
  }
  if(!strip||strip.dataset.scope!==scope||strip.dataset.planDateSignature!==signature){
    if(strip)strip.remove();strip=document.createElement('nav');strip.className='tm-plan-dates';strip.dataset.planDateNavigation='';strip.dataset.scope=scope;strip.dataset.planDateSignature=signature;strip.setAttribute('aria-label','בחירת יום בטיול');
    dates.forEach(function(date){
      var value=new Date(date+'T12:00:00'),button=document.createElement('button');button.type='button';button.className='tm-plan-date';button.dataset.planDateSelect=date;
      button.setAttribute('aria-label',value.toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long',year:'numeric'}));
      [value.toLocaleDateString('he-IL',{weekday:'short'}),String(value.getDate()),value.toLocaleDateString('he-IL',{month:'short'})].forEach(function(text,index){var label=document.createElement(index===1?'strong':'span');label.textContent=text;button.appendChild(label)});
      button.addEventListener('click',function(){selectPlanDate(button)});strip.appendChild(button)
    });
    strip.addEventListener('keydown',function(event){
      var buttons=[].slice.call(strip.querySelectorAll('[data-plan-date-select]')),index=buttons.indexOf(document.activeElement),next=index;
      if(index<0)return;
      var rtl=getComputedStyle(strip).direction==='rtl';
      if(event.key==='ArrowLeft')next=index+(rtl?1:-1);else if(event.key==='ArrowRight')next=index+(rtl?-1:1);else if(event.key==='Home')next=0;else if(event.key==='End')next=buttons.length-1;else return;
      event.preventDefault();buttons[Math.max(0,Math.min(buttons.length-1,next))].focus()
    });
    var banner=plan.querySelector('[data-plan-next]'),toolbar=plan.querySelector('.planner-toolbar');
    if(toolbar)toolbar.before(strip);else if(banner)banner.before(strip);else plan.prepend(strip)
  }
  strip.querySelectorAll('[data-plan-date-select]').forEach(function(button){var active=button.dataset.planDateSelect===dateSelection.date;button.classList.toggle('primary',active);button.setAttribute('aria-pressed',String(active));button.disabled=!ready})
}
['travelmate:account-context-changed','travelmate:home-auth','travelmate:trip-write-forbidden'].forEach(function(name){window.addEventListener(name,clearDateSelection)});

function apply(){
  if(document.body.dataset.tripView!=='plan')return;
  var plan=document.getElementById('plan'),trip=currentTrip();if(!plan)return;if(!trip){var strip=plan.querySelector('[data-plan-date-navigation]');if(strip)strip.remove();return}
  // Keep raw edit scope and date selection. Only presentation uses the
  // scoped projection, including progress recomputed after planner-rendered.
  var display=window.TravelMateToday.forDisplay(trip,window);
  plan.dataset.planUxReady='true';ensureToolbar(plan,trip);ensureNextBanner(plan,display);ensureDateSelection(plan,trip);
  var today=localDateKey(new Date()),statuses=statusMap(display),transitions=transitionMap(display);
  [].slice.call(plan.querySelectorAll('.generated-day')).forEach(function(card,index){enhanceDay(card,index,trip,today,transitions,display)});
  plan.querySelectorAll('.planned-activity,.saved-place').forEach(function(row){enhanceRow(row,display,statuses,transitions)});
  enhancePastStrip(plan,display)
}
function schedule(){if(scheduled)return;scheduled=requestAnimationFrame(function(){scheduled=0;apply()})}
function setExpanded(row,open){
  var plan=row.closest('#plan');if(!plan)return;
  if(open)plan.querySelectorAll('.tm-plan-item.tm-plan-expanded').forEach(function(other){if(other!==row)setExpanded(other,false)});
  row.classList.toggle('tm-plan-expanded',open);row.dataset.planExpanded=String(open);
  var toggle=row.querySelector('[data-plan-details-toggle]');if(toggle){
    toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'סגירת פרטי הפעילות':'פתיחת כל פרטי הפעילות');
    var icon=toggle.querySelector('i');if(icon)icon.className=open?'fa-solid fa-chevron-up':'fa-solid fa-chevron-down'
  }
}
function collapseOtherOpenDays(targetDate){
  if(!(window.matchMedia&&window.matchMedia('(max-width:700px)').matches))return;
  var plan=document.getElementById('plan'),target=plan&&plan.querySelector('.generated-day[data-day-date="'+targetDate+'"]');
  if(!plan||!target||target.classList.contains('day-collapsed'))return;
  [].slice.call(plan.querySelectorAll('.generated-day')).forEach(function(card){
    if(String(card.dataset.dayDate||'')===String(targetDate)||card.classList.contains('day-collapsed')||card.classList.contains('current-trip-day')||card.classList.contains('tm-plan-day-current'))return;
    var badge=card.querySelector('.badge');if(badge)badge.click()
  })
}
document.addEventListener('click',function(event){
  var toggle=event.target.closest('[data-plan-details-toggle]');
  if(toggle){var row=toggle.closest('.tm-plan-item');if(!row)return;event.preventDefault();setExpanded(row,!row.classList.contains('tm-plan-expanded'));return}
  var emptyAdd=event.target.closest('[data-plan-empty-add]');
  if(emptyAdd){var emptyCard=emptyAdd.closest('.generated-day'),headerAdd=emptyCard&&emptyCard.querySelector('.day-add[data-add-date]');if(headerAdd)headerAdd.click();return}
  if(event.target.closest('[data-add-date]'))return;
  var dayToggle=event.target.closest('[data-toggle-day]');
  if(dayToggle)setTimeout(function(){collapseOtherOpenDays(dayToggle.dataset.toggleDay);var card=dayToggle.closest('.generated-day');if(card&&!card.classList.contains('day-collapsed'))markDateSelection(dayToggle.dataset.toggleDay)},0);
  var pastToggle=event.target.closest('[data-open-past-day]');if(pastToggle)markDateSelection(pastToggle.dataset.openPastDay)
});
window.addEventListener('travelmate:plan-live-routing',schedule);
window.addEventListener('travelmate:plan-live-routing-retired',function(){
  var plan=document.getElementById('plan');
  if(plan){
    plan.querySelectorAll('.tm-plan-transition,.tm-plan-day-travel-risk').forEach(function(node){node.remove()});
    plan.querySelectorAll('.tm-plan-travel-risk').forEach(function(row){row.classList.remove('tm-plan-travel-risk')});
  }
  schedule()
});
window.addEventListener('travelmate:plan-opening-hours',function(event){var detail=event.detail||{},trip=currentTrip();if(!trip||String(detail.tripId||'')!==String(trip.id||''))return;openingStatusTripId=String(detail.tripId||'');openingStatusMap=detail.statuses||Object.create(null);schedule()});
document.addEventListener('travelmate:planner-rendered',schedule);
document.addEventListener('travelmate:places-updated',schedule);
window.addEventListener('travelmate:viewchange',schedule);
window.addEventListener('focus',schedule);
setInterval(function(){if(document.visibilityState==='visible'&&document.body.dataset.tripView==='plan')schedule()},60000);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')schedule()});
function start(){
  schedule();var plan=document.getElementById('plan');if(plan&&window.MutationObserver){observer=new MutationObserver(schedule);observer.observe(plan,{childList:true,subtree:true})}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start()
})();
