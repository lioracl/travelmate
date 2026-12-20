(function(){
  'use strict';
  if(window.__travelMateLodgingManagerLoaded)return;
  window.__travelMateLodgingManagerLoaded=true;
  function current(){
    var route=new URLSearchParams(location.search);
    return window.TravelMateTripStore?.getRouteTrip?.(route.get('id'),route.get('owner'))||null;
  }
  function esc(value){return String(value||'').replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function safeUrl(value){try{var url=new URL(String(value||''),location.href);return/^https?:$/.test(url.protocol)?url.href:''}catch(error){return''}}
  async function persist(trip,baseline,scope){
    if(!scope.current(current()))return null;
    var saved=await window.TravelMateTripStore.saveTripFields(trip,baseline,['savedPlaces'],scope.options);
    if(!scope.admitted(saved)||!scope.current(current()))return null;
    window.TravelMateEvents.emit(window.TravelMateEvents.names.placesUpdated,{tripId:trip.id,ownerId:trip.ownerId,action:'lodging-updated',source:'lodging'});
    return saved;
  }
  function fallbackImage(trip){return window.TravelMateDestinationImages&&(window.TravelMateDestinationImages.cached(trip.city,trip.country)||window.TravelMateDestinationImages.fallback)||'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=82'}
  function wikidataImage(id){if(!id)return Promise.resolve('');return fetch('https://www.wikidata.org/wiki/Special:EntityData/'+encodeURIComponent(id)+'.json').then(function(response){return response.ok?response.json():null}).then(function(data){var entity=data&&data.entities&&data.entities[id],claim=entity&&entity.claims&&entity.claims.P18&&entity.claims.P18[0],name=claim&&claim.mainsnak&&claim.mainsnak.datavalue&&claim.mainsnak.datavalue.value;if(!name)return'';return'https://commons.wikimedia.org/wiki/Special:Redirect/file/'+encodeURIComponent(name)+'?width=900'}).catch(function(){return''})}
  function locate(query,trip,wantImage){var search=[query,trip.city,trip.country].filter(Boolean).join(', '),controller=new AbortController(),timer=setTimeout(function(){controller.abort()},8000);return fetch('https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&extratags=1&limit=1&q='+encodeURIComponent(search),{signal:controller.signal}).then(function(response){if(!response.ok)throw new Error('lookup');return response.json()}).then(function(results){var result=results&&results[0];if(!result)throw new Error('not-found');var lat=result.lat||'',lon=result.lon||'',maps='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(lat+','+lon),source='https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+'&mlon='+encodeURIComponent(lon)+'#map=17/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon);return(wantImage?wikidataImage(result.extratags&&result.extratags.wikidata):Promise.resolve('')).then(function(image){return{name:query,address:result.display_name||query,lat:lat,lon:lon,maps:maps,sourceUrl:source,image:image||fallbackImage(trip)}})}).catch(function(){return{name:query,address:query,lat:'',lon:'',maps:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(search),sourceUrl:'',image:fallbackImage(trip)}}).finally(function(){clearTimeout(timer)})}
  function anchorIdentity(row){
    var id=row&&row.id;
    return typeof id==='string'&&id.trim()?id:typeof id==='number'&&Number.isSafeInteger(id)?String(id):null;
  }
  function admittedAnchors(trip,match){
    var rows=Array.isArray(trip?.savedPlaces)?trip.savedPlaces:[],counts=new Map();
    rows.forEach(function(row){var id=anchorIdentity(row);if(id!==null)counts.set(id,(counts.get(id)||0)+1)});
    return rows.filter(function(row){
      var id=anchorIdentity(row);
      return row&&typeof row==='object'&&!Array.isArray(row)&&id!==null&&counts.get(id)===1&&
        !row.deleted&&!row.deletedAt&&!row.deleted_at&&!row.deletePending&&
        (row.ownerId==null||row.ownerId===String(trip.ownerId||''))&&
        (row.tripId==null||row.tripId===String(trip.id))&&match(row);
    });
  }
  function anchorFor(trip,match){
    var matches=admittedAnchors(trip,match);
    return matches.length===1?matches[0]:null;
  }
  function upsert(trip,match,data){
    if(trip.savedPlaces==null)trip.savedPlaces=[];
    if(!Array.isArray(trip.savedPlaces))throw new Error('LODGING_UNAVAILABLE');
    var matches=admittedAnchors(trip,match);
    if(matches.length>1)throw new Error('LODGING_AMBIGUOUS');
    if(matches.length===1){var existing=matches[0];Object.assign(existing,data,{id:existing.id});return}
    var id=anchorIdentity(data);
    if(id===null||trip.savedPlaces.some(function(row){return anchorIdentity(row)===id}))throw new Error('LODGING_AMBIGUOUS');
    trip.savedPlaces.push(data);
  }
  function formHtml(){return'<form class="lodging-setup" data-lodging-setup><header><span><i class="fa-solid fa-bed"></i></span><div><small>בסיס קבוע לכל ימי הטיול</small><h3>לינה ושדות תעופה</h3><p>אתרו לפי שם או כתובת. המלון יוצג תמיד בראש היום עם תמונה וניווט.</p></div></header><div class="lodging-fields"><label class="lodging-hotel-field"><span>שם המלון או הכתובת</span><input name="hotel" maxlength="220" autocomplete="street-address" placeholder="לדוגמה: Hotel Artemide, Rome"><small>יישמר כמקום לינה קבוע, ללא שעה.</small></label><label><span>שדה תעופה בהגעה</span><input name="arrivalAirport" maxlength="220" placeholder="שם או כתובת · היום הראשון"></label><label><span>שדה תעופה בחזרה</span><input name="departureAirport" maxlength="220" placeholder="שם או כתובת · היום האחרון"></label></div><div class="lodging-actions"><p data-lodging-status>אפשר למלא רק את השדות הרלוונטיים ולשמור.</p><button type="submit"><i class="fa-solid fa-map-location-dot"></i> איתור ושמירה במפה</button></div></form>'}
  function anchorCard(place,kind){var image=safeUrl(place.image),map=safeUrl(place.maps),label=kind==='hotel'?'מקום הלינה הקבוע':kind==='arrival'?'נמל התעופה בהגעה':'נמל התעופה בחזרה',icon=kind==='hotel'?'fa-hotel':'fa-plane';return'<article class="trip-anchor '+kind+'" data-trip-anchor="'+esc(place.id)+'">'+(image?'<img src="'+esc(image)+'" alt="תמונה של '+esc(place.name)+'" loading="lazy">':'<span class="trip-anchor-icon"><i class="fa-solid '+icon+'"></i></span>')+'<div><small>'+label+'</small><strong>'+esc(place.name)+'</strong><p>'+esc(place.address||place.description||'')+'</p></div>'+(map?'<a href="'+esc(map)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-diamond-turn-right"></i> ניווט</a>':'')+'</article>'}
  function render(){var trip=current(),days=document.querySelectorAll('[data-generated-days] .generated-day');document.querySelectorAll('[data-trip-anchor]').forEach(function(node){node.remove()});if(!trip||!days.length)return;var hotel=anchorFor(trip,function(item){return item.isTripBase===true}),arrival=anchorFor(trip,function(item){return item.travelAnchor==='arrival'}),departure=anchorFor(trip,function(item){return item.travelAnchor==='departure'});[hotel,arrival,departure].filter(Boolean).forEach(function(place){document.querySelectorAll('[data-saved-place-id="'+CSS.escape(place.id)+'"]').forEach(function(row){row.remove()})});days.forEach(function(day,index){var content=day.querySelector(':scope > div');if(!content)return;var host=document.createElement('div');host.className='trip-anchors';host.dataset.tripAnchor='host';if(hotel)host.insertAdjacentHTML('beforeend',anchorCard(hotel,'hotel'));if(index===0&&arrival)host.insertAdjacentHTML('beforeend',anchorCard(arrival,'arrival'));if(index===days.length-1&&departure)host.insertAdjacentHTML('beforeend',anchorCard(departure,'departure'));if(host.children.length){var heading=content.querySelector('.day-heading');if(heading)heading.insertAdjacentElement('afterend',host);else content.insertBefore(host,content.children[1]||null)}})}
  var lodgingFields=['hotel','arrivalAirport','departureAirport'];
  function lodgingInputValues(form){
    return lodgingFields.map(function(name){return form.elements[name].value;});
  }
  function lodgingAnchors(trip){
    return [
      anchorFor(trip,function(item){return item.isTripBase===true}),
      anchorFor(trip,function(item){return item.travelAnchor==='arrival'}),
      anchorFor(trip,function(item){return item.travelAnchor==='departure'})
    ];
  }
  function snapshotLodgingInput(row){
    return {value:row?.name||'',version:JSON.stringify(row??null)};
  }
  function refreshLodgingInputs(form,trip,submitted){
    var previous=form.savedLodgingValues||[], inputs=lodgingInputValues(form);
    form.savedLodgingValues=lodgingAnchors(trip).map(function(row,index){
      var saved=snapshotLodgingInput(row);
      var baseline=submitted?submitted[index]:previous[index]?.value;
      var dirty=baseline!==undefined&&inputs[index]!==baseline;
      if(!dirty)form.elements[lodgingFields[index]].value=saved.value;
      return dirty&&!submitted?previous[index]:saved;
    });
  }
  function install(){var trip=current(),section=document.getElementById('places');if(!section)return;if(!trip){section.querySelector('[data-lodging-setup]')?.remove();section.querySelector('[data-hotel-fix-form]')?.remove();return}var old=section.querySelector('[data-hotel-fix-form]');if(old)old.remove();var existing=section.querySelector('[data-lodging-setup]');if(existing?.editScope&&!existing.editScope.current(trip)){existing.remove();existing=null}if(!existing){var panel=section.querySelector('.place-planner,[data-nearby-places]'),wrap=document.createElement('div');wrap.innerHTML=formHtml();existing=wrap.firstElementChild;if(panel)panel.insertBefore(existing,panel.firstChild);else section.appendChild(existing)}if(!existing.querySelector('button[type="submit"]')?.disabled)refreshLodgingInputs(existing,trip);
if(!existing.dataset.disclosureReady){existing.dataset.disclosureReady='true';var lodgingToggle=document.createElement('button');lodgingToggle.type='button';lodgingToggle.className='lodging-toggle';lodgingToggle.innerHTML='<i class="fa-solid fa-chevron-down"></i><span>'+(lodgingAnchors(trip).some(Boolean)?'עריכת לינה ושדות תעופה':'הגדרת לינה ושדות תעופה')+'</span>';existing.querySelector('header').insertAdjacentElement('afterend',lodgingToggle);function setLodgingCollapsed(collapsed){existing.classList.toggle('is-collapsed',collapsed);lodgingToggle.setAttribute('aria-expanded',String(!collapsed));lodgingToggle.querySelector('i').className='fa-solid '+(collapsed?'fa-chevron-down':'fa-chevron-up')}lodgingToggle.addEventListener('click',function(){setLodgingCollapsed(!existing.classList.contains('is-collapsed'))});setLodgingCollapsed(Boolean(window.matchMedia&&window.matchMedia('(max-width:650px)').matches))}
if(!existing.dataset.submitReady){existing.dataset.submitReady='true';existing.editScope=window.TravelMateTripStore.captureEditScope(trip);existing.addEventListener('submit',function(event){event.preventDefault();var trip=current(),scope=existing.editScope;if(!scope.current(trip))return;var baseline=JSON.parse(JSON.stringify(trip));trip=JSON.parse(JSON.stringify(baseline));var submitted=lodgingInputValues(existing);var shown=existing.savedLodgingValues;
var fields=['hotel','arrival','departure'].map(function(kind,index){return {kind:kind,index:index,value:submitted[index].trim()}}).filter(function(field){return field.value&&submitted[field.index]!==shown[field.index].value}),button=existing.querySelector('button[type="submit"]'),status=existing.querySelector('[data-lodging-status]');if(button.disabled)return;if(!fields.length){status.textContent=submitted.some(function(value){return value.trim()})?'אין שינויים לשמירה.':'יש להזין שם מלון או לפחות שדה תעופה אחד.';return}
var latest=lodgingAnchors(baseline).map(snapshotLodgingInput);
if(fields.some(function(field){return latest[field.index].version!==shown[field.index].version})){
  status.textContent='פרטי המקום השתנו מאז פתיחת הטופס. הטיוטה נשמרה.';return;
}
button.disabled=true;status.textContent='מאתר כתובות ותמונות…';Promise.all(fields.map(function(field){return locate(field.value,trip,field.kind==='hotel').then(function(found){if(!scope.current(current()))throw new Error('LODGING_UNAVAILABLE');if(field.kind==='hotel')upsert(trip,function(item){return item.isTripBase===true},{id:'hotel-base-'+Date.now(),name:found.name,address:found.address,description:found.address,category:'מלון ולינה',isTripBase:true,date:trip.start,time:'00:00',lat:found.lat,lon:found.lon,maps:found.maps,ratingsUrl:found.maps,sourceUrl:found.sourceUrl,image:found.image});else upsert(trip,function(item){return item.travelAnchor===field.kind},{id:'airport-'+field.kind+'-'+Date.now(),name:found.name,address:found.address,description:found.address,category:'נמל תעופה',travelAnchor:field.kind,date:field.kind==='arrival'?trip.start:trip.end,time:field.kind==='arrival'?'00:01':'23:58',lat:found.lat,lon:found.lon,maps:found.maps,ratingsUrl:found.maps,sourceUrl:found.sourceUrl})})})).then(async function(){var saved=await persist(trip,baseline,scope);if(!saved||!existing.isConnected)return;trip=saved;refreshLodgingInputs(existing,trip,submitted);render();status.textContent='המקומות אותרו ונקבעו בראש הימים המתאימים.';if(window.showDayToast)window.showDayToast('הלינה ושדות התעופה נשמרו במפה.')}).catch(function(){if(scope.current(current())&&existing.isConnected)status.textContent='השמירה לא אושרה. הפרטים נשארו בטופס.'}).finally(function(){button.disabled=false})});}render()}
  function activate(view){if(view==='places')install();if(view==='plan')render()}
  activate(document.body.dataset.tripView||new URLSearchParams(location.search).get('view')||'overview');setTimeout(function(){activate(document.body.dataset.tripView||new URLSearchParams(location.search).get('view')||'overview')},500);window.addEventListener('travelmate:viewchange',function(event){activate(event.detail&&event.detail.view)});document.addEventListener('travelmate:planner-rendered',render);document.addEventListener('travelmate:places-updated',render)
})();
