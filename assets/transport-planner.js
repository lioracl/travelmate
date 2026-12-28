(function () {
  'use strict';

  if (!document.querySelector('.workspace main.content')) return;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, function (char) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]; });
  }
  function getStaticTrip() {
    var countryNode = document.querySelector('.destination-mini strong');
    var heroText = document.querySelector('#overview .hero-copy p');
    var country = countryNode ? countryNode.textContent.trim() : '';
    var route = heroText ? heroText.textContent.split('·')[0].trim() : country;
    return { city: route.split(/,| ו/)[0].trim() || country, country: country, start: '' };
  }
  function latestTrip(trip) {
    if (!window.TravelMateTripStore || !trip) return trip;
    return window.TravelMateTripStore.getTrip(trip.id) || trip;
  }
  function itineraryPlaces(trip) {
    var names = [];
    function add(value) { var name = String(value || '').trim(); if (name && name.length > 1 && names.indexOf(name) === -1) names.push(name); }
    if (document.body.dataset.screenId === '06') {
      // A rendered Plan or a previous trip snapshot may still contain retired rows.
      var current = transportContext()?.trip;
      if (!current) return [];
      add(current.name || current.title);
      admittedRows(current, current.activities).concat(admittedRows(current, current.savedPlaces)).forEach(function (row) {
        add(row.name || row.title || row.placeName || row.destinationName);
      });
      return names.slice(0, 80);
    }
    function scan(value, depth) {
      if (!value || depth > 5) return;
      if (Array.isArray(value)) { value.forEach(function (item) { scan(item, depth + 1); }); return; }
      if (typeof value !== 'object') return;
      add(value.name || value.title || value.placeName || value.destinationName);
      ['activities','savedPlaces','items','places','schedule','days','plan','itinerary','proposal','autoPlan'].forEach(function (key) { if (value[key]) scan(value[key], depth + 1); });
    }
    scan(latestTrip(trip), 0);
    document.querySelectorAll('.planned-activity .activity-copy strong,.saved-place h3,.auto-place-preview-item strong').forEach(function (node) { add(node.textContent); });
    return names.slice(0, 80);
  }
  async function resolveDestination(query, trip) {
    var context = [query, trip.city, trip.country].filter(Boolean).join(', ');
    try {
      var response = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(context), { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('search failed');
      var results = await response.json();
      if (!results[0]) return context;
      return results[0].display_name || (results[0].lat + ',' + results[0].lon);
    } catch (error) { return context; }
  }
  async function getTrip() {
    if (window.travelMateTripReady) {
      try { return await window.travelMateTripReady; } catch (error) {}
    }
    return getStaticTrip();
  }
  function link(url, icon, title, text, source) {
    return '<a class="transport-result" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer"><span class="transport-result-icon"><i class="fa-solid ' + icon + '"></i></span><span><strong>' + escapeHtml(title) + '</strong><small>' + escapeHtml(text) + '</small></span><em>' + escapeHtml(source) + ' <i class="fa-solid fa-arrow-up-right-from-square"></i></em></a>';
  }
  function googleTransit(origin, destination) {
    return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(origin) + '&destination=' + encodeURIComponent(destination) + '&travelmode=transit';
  }
  function rome2rio(origin, destination) {
    function pathPart(value) { return encodeURIComponent(value.trim().replace(/\s+/g, '-')); }
    return 'https://www.rome2rio.com/map/' + pathPart(origin) + '/' + pathPart(destination);
  }
  function uber(origin, destination) {
    return 'https://m.uber.com/ul/?action=setPickup&pickup%5Bformatted_address%5D=' + encodeURIComponent(origin) + '&dropoff%5Bformatted_address%5D=' + encodeURIComponent(destination);
  }
  function officialSearch(city, country) {
    return 'https://www.google.com/search?q=' + encodeURIComponent('official public transport fares ' + city + ' ' + country);
  }
  function fareSources(city, country) {
    var key = (city + ' ' + country).toLowerCase();
    if (/פראג|prague|צכ|czech/.test(key)) return { public: 'https://pid.cz/en/tickets-and-fare/', rail: 'https://www.cd.cz/en/', taxi: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('official taxi ' + city) };
    if (/רומא|rome|איטל|italy/.test(key)) return { public: 'https://www.atac.roma.it/en/tickets-and-passes', rail: 'https://www.trenitalia.com/en.html', taxi: 'https://romamobilita.it/en/moving-rome/taxi' };
    if (/טוקיו|tokyo|יפן|japan/.test(key)) return { public: 'https://www.tokyometro.jp/en/ticket/index.html', rail: 'https://www.japanrailpass.net/en/', taxi: 'https://www.gotokyo.org/en/plan/getting-around/taxis/' };
    if (/תל אביב|tel aviv|ישראל|israel/.test(key)) return { public: 'https://pti.org.il/', rail: 'https://www.rail.co.il/', taxi: 'https://www.gov.il/he/departments/topics/taxis/govil-landing-page' };
    return { public: officialSearch(city, country), rail: 'https://www.openstreetmap.org/search?query=' + encodeURIComponent('train station ' + city + ' ' + country), taxi: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('taxi ' + city + ' ' + country) };
  }
  function addNavigation() {
    var modules = document.querySelector('.modules');
    if (modules && !modules.querySelector('[href="#transport"]')) {
      var card = document.createElement('a');
      card.className = 'module';
      card.href = '#transport';
      card.innerHTML = '<span class="icon"><i class="fa-solid fa-train-subway"></i></span><strong>תחבורה חכמה</strong><small>מסלולים, רכבות, מטרו, אוטובוסים ומוניות</small>';
      modules.appendChild(card);
    }
  }
  function applyV121Presentation(section, trip) {
    if (document.body.dataset.screenId !== '06') return;
    section.classList.remove('section');
    section.dataset.v121Transport = '';
    var heading = section.querySelector('.section-head');
    heading.innerHTML = '<button class="trip-action-back" type="button" aria-label="חזרה לסקירת הטיול"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      '<div><p>' + escapeHtml([trip.city, trip.country].filter(Boolean).join(', ')) + '</p><h1>תחבורה ומקטעי נסיעה</h1><p>פרטים וכלים בהקשר של הטיול</p></div>';
    if (/טוקיו|tokyo|יפן|japan/i.test([trip.city, trip.country].join(' '))) heading.classList.add('v121-transport-tokyo');
    var headerSlot = document.createElement('div');
    headerSlot.className = 'v121-transport-trip-controls';
    heading.prepend(headerSlot);
    var panel = document.createElement('div');
    panel.className = 'v121-transport-index';
    panel.innerHTML = '<div class="v121-transport-tabs" role="group" aria-label="סוגי תחבורה">' +
      '<button type="button" disabled>טיסות</button><button type="button" data-mode="rail" aria-pressed="false">רכבות</button><button type="button" data-mode="public" aria-pressed="true">תחבורה מקומית</button></div>' +
      '<div class="v121-transport-rows"><h2>כלי תחבורה</h2>' +
      '<a href="#transport-search"><i class="fa-solid fa-route" aria-hidden="true"></i> חיפוש מסלול</a>' +
      '<button type="button" disabled><i class="fa-solid fa-file-lines" aria-hidden="true"></i> פרטי הזמנה · לא זמין</button>' +
      '<a href="#transport-sources"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i> מקורות ותעריפים</a>' +
      '<a href="#transport-rental"><i class="fa-solid fa-car-side" aria-hidden="true"></i> השכרת רכב</a></div>' +
      '<button type="button" class="v121-transport-add" disabled>הוסף מקטע נסיעה</button>' +
      '<p class="v121-transport-note">הוספת מקטע וסטטוס בזמן אמת אינם זמינים במסך זה.</p>';
    heading.after(panel);
    var form = section.querySelector('[data-transport-form]');
    form.id = 'transport-search';
    var layout=section.querySelector('.transport-layout');
    layout.hidden=true;
    section.querySelector('.fare-guide').id = 'transport-sources';
    form.elements.mode.value = 'public';
    var tabs = [...panel.querySelectorAll('[data-mode]')];
    function syncMode() { tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === form.elements.mode.value))); }
    tabs.forEach(button => button.addEventListener('click', () => { form.elements.mode.value = button.dataset.mode; syncMode(); }));
    form.elements.mode.addEventListener('change', syncMode);
    var links = [...panel.querySelectorAll('a')], openLink = null;
    function reveal(link) {
      openLink = link;
      links.forEach(item => {
        var target = section.querySelector(item.getAttribute('href'));
        var expanded = item === link;
        item.setAttribute('aria-expanded',String(expanded));
        if (!target) return;
        target.hidden = !expanded;
        if (target.matches('details')) target.open = expanded;
      });
      layout.hidden = !link || link.getAttribute('href') === '#transport-rental';
    }
    links.forEach(link => {
      link.setAttribute('aria-controls',link.hash.slice(1));
      link.addEventListener('click',event => {
        event.preventDefault();
        var target = section.querySelector(link.getAttribute('href'));
        if (!target) return;
        if (openLink === link) {reveal(null);return;}
        reveal(link);
        target.scrollIntoView({block:'start'});
        target.querySelector('input, a, summary')?.focus({preventScroll:true});
      });
    });
    reveal(null);
    section.addEventListener('keydown',event => {
      if (event.key !== 'Escape' || !openLink) return;
      var trigger = openLink;
      event.preventDefault();
      event.stopPropagation();
      reveal(null);
      trigger.focus();
    });
  }
  function wireV121Header(section) {
    var slot = section.querySelector('.v121-transport-trip-controls');
    var mount = window.TravelMateAppShell?.mountTripHeader;
    if (!slot || !mount) return;
    var release = null, retired = false;
    function unmount() { release?.(); release = null; }
    function sync() {
      if (retired || !slot.isConnected || document.body.dataset.tripView !== 'transport') {
        unmount();
        return;
      }
      if (!release) release = mount(slot);
    }
    function retire() { retired = true; unmount(); }
    window.addEventListener('travelmate:viewchange', sync);
    window.addEventListener('travelmate:mate-dock-returned', function () {
      if (!slot.querySelector('[data-trip-profile-avatar]')) unmount();
      sync();
    });
    window.addEventListener('travelmate:account-context-changed', retire);
    window.addEventListener('pagehide', unmount);
    window.addEventListener('pageshow', sync);
    sync();
  }
  function createSection(trip) {
    if (document.getElementById('transport')) return document.getElementById('transport');
    var city = trip.city || trip.destination || trip.country || '';
    var country = trip.country || '';
    var sources = fareSources(city, country);
    var placeOptions = itineraryPlaces(trip).map(function (name) { return '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>'; }).join('');
    var section = document.createElement('section');
    section.id = 'transport';
    section.className = 'section transport-section';
    section.innerHTML = '<div class="section-head"><div><p>מסלול, מפעילים ותעריפים במקום אחד</p><h1>תחבורה ציבורית ומחירים</h1></div></div>' +
      '<div class="transport-layout"><article class="transport-card transport-search-card"><div class="transport-title"><span><i class="fa-solid fa-route"></i></span><div><h2>איך מגיעים?</h2><p>חיפוש מעודכן לפי נקודת יציאה, יעד ותאריך.</p></div></div>' +
      '<form class="transport-form" data-transport-form><label>מאיפה?<input name="origin" value="' + escapeHtml(city) + ' מרכז העיר" placeholder="מלון, תחנה או כתובת" required></label><div class="transport-destination-fields"><label>לאן? חיפוש חופשי<input name="destination" placeholder="אטרקציה, תחנה או כתובת"></label><label>או בחירה מהתוכנית<select name="savedDestination"><option value="">בחר מקום ששמרת…</option>' + placeOptions + '</select></label></div><label>תאריך נסיעה<input name="date" type="date" value="' + escapeHtml(trip.start || '') + '"></label><label>שעה<input name="time" type="time" value="09:00"></label><label>מה להציג?<select name="mode"><option value="all">כל האפשרויות</option><option value="public">מטרו ואוטובוסים</option><option value="rail">רכבות</option><option value="taxi">מוניות</option></select></label><button type="submit"><i class="fa-solid fa-magnifying-glass"></i> חיפוש מסלול ומחיר</button></form>' +
      '<div class="transport-results" data-transport-results><div class="transport-empty"><i class="fa-solid fa-location-arrow"></i><strong>מלא יעד ולחץ על חיפוש</strong><span>נפתח לך מסלול חי והשוואת מחירים בשירותים אמינים.</span></div></div></article>' +
      '<aside class="transport-card fare-guide"><div class="transport-title"><span><i class="fa-solid fa-ticket"></i></span><div><h2>מדריך מחירים</h2><p>' + escapeHtml(city + (country ? ', ' + country : '')) + '</p></div></div>' +
      '<a class="fare-row" href="' + escapeHtml(sources.public) + '" target="_blank" rel="noopener"><i class="fa-solid fa-bus-simple"></i><div><strong>מטרו ואוטובוסים <i class="fa-solid fa-arrow-up-right-from-square"></i></strong><p>כרטיסים, אזורי תעריף וכרטיס יומי במקור הרשמי או הפתוח המתאים ליעד.</p></div></a>' +
      '<a class="fare-row" href="' + escapeHtml(sources.rail) + '" target="_blank" rel="noopener"><i class="fa-solid fa-train"></i><div><strong>רכבות <i class="fa-solid fa-arrow-up-right-from-square"></i></strong><p>לוחות זמנים, סוגי רכבות ומחירים אצל מפעיל הרכבות של היעד.</p></div></a>' +
      '<a class="fare-row" href="' + escapeHtml(sources.taxi) + '" target="_blank" rel="noopener"><i class="fa-solid fa-taxi"></i><div><strong>מוניות <i class="fa-solid fa-arrow-up-right-from-square"></i></strong><p>תעריפים, כללי נסיעה ושירותי מוניות מורשים באזור.</p></div></a>' +
      '<a class="official-fares" href="' + escapeHtml(officialSearch(city, country)) + '" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-building-columns"></i><span><strong>איתור אתר התחבורה הרשמי</strong><small>למחירים, כרטיסים והנחות עדכניים</small></span></a>' +
      '<p class="transport-note"><i class="fa-solid fa-circle-info"></i> המחיר הסופי נקבע אצל המפעיל. TravelMate מציג קישורים והשוואות ואינו מוכר כרטיסים.</p></aside></div>';
    var main = document.querySelector('main.content');
    var anchor = document.getElementById('car-rental') || main.querySelector('.external-resources');
    applyV121Presentation(section, trip);
    main.insertBefore(section, anchor || null);
    wireV121Header(section);
    return section;
  }
  function mergeCarRental(section) {
    var carRental = document.getElementById('car-rental');
    if (!carRental || carRental.closest('.transport-car-panel')) return;
    var panel = document.createElement('details');
    panel.className = 'transport-car-panel';
    if (section.hasAttribute('data-v121-transport')) {panel.id='transport-rental';panel.hidden=true;}
    panel.innerHTML = '<summary><span class="transport-car-icon"><i class="fa-solid fa-car-side"></i></span><span><strong>השכרת רכב</strong><small>חיפוש רכב, רישיון, ביטוח, אגרות וחניה</small></span><i class="fa-solid fa-chevron-down transport-car-chevron"></i></summary>';
    panel.appendChild(carRental);
    section.appendChild(panel);
    carRental.hidden = false;
    carRental.classList.add('transport-car-rental');
  }
  function transportContext() {
    var c=window.TravelMateNext25Source?.snapshot(), cloud=window.TravelMateCloud;
    var params=new URLSearchParams(location.search);
    if (!c || !c.userId || c.userId!==cloud?.currentUserId?.() || c.epoch==null ||
        c.tripId!==params.get('id') || params.getAll('id').length!==1 || params.getAll('owner').length>1 ||
        (params.has('owner') && c.ownerId!==params.get('owner'))) return null;
    var row=window.TravelMateTripStore?.getRouteTrip(c.tripId,c.ownerId);
    if (!row || row.deleted || row.deletedAt || row.deleted_at || row.deletePending ||
        String(row.id)!==c.tripId || String(row.ownerId)!==c.ownerId) return null;
    // A masked owner projection omits the row identity and retirement flags.
    // As in Lodging, wait for the existing owner proof before listing those rows.
    if (c.userId===c.ownerId && (row.cloudRevision!=null || row.cloudUpdatedAt || row.syncStatus==='synced') &&
        cloud.budgetProjectionState?.(c.tripId,c.ownerId,row.cloudRevision)!=='available') return null;
    return {user:c.userId,owner:c.ownerId,id:c.tripId,epoch:c.epoch,
      generation:cloud.currentIdentityGeneration?.(),trip:row};
  }

  function admittedRows(trip, rows) {
    if (!trip || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending) return [];
    // Count duplicates in the full collection before projecting away the nested identity.
    return window.TravelMateToday?.admittedRows?.(trip, rows) || [];
  }

  function canonicalSegments(trip) {
    var segments=[];
    admittedRows(trip, trip?.activities).forEach(function(item){
      if(!/^(?:transport|תחבורה)$/i.test(String(item.category||'').trim()) ||
         typeof item.title!=='string' || !item.title.trim() ||
         typeof item.date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date))return;
      var day=Date.parse(item.date+'T00:00:00Z');
      if(!Number.isFinite(day) || new Date(day).toISOString().slice(0,10)!==item.date)return;
      var segment={id:String(item.id),label:item.title.trim(),date:item.date};
      ['origin','destination'].forEach(function(key){
        if(typeof item[key]==='string' && item[key].trim())segment[key]=item[key].trim();
      });
      segments.push(segment);
    });
    return segments;
  }

  window.TravelMateTransportSegments=Object.freeze({
    contains:function(trip,id){return canonicalSegments(trip).some(segment=>segment.id===id);}
  });

  function segmentLabel(item,segments) {
    var matches=segments.filter(row=>row.label===item.label);
    if(matches.length<2)return item.label;
    var index=1+matches.findIndex(row=>row.id===item.id);
    return [item.label,'מקטע '+index,item.date,item.origin && 'מוצא '+item.origin,
      item.destination && 'יעד '+item.destination].filter(Boolean).join(' · ');
  }
  function wireSavedSegments(section) {
    if(document.body.dataset.screenId!=='06')return;
    var list=document.createElement('section'), items=document.createElement('div'), detail=null;
    var title=document.createElement('h2');title.textContent='מקטעי תחבורה שמורים';
    var receipt=document.createElement('p');receipt.setAttribute('role','status');receipt.dataset.transportExpenseReceipt='';
    list.dataset.transportSegments='';list.append(title,receipt,items);section.append(list);
    var saved=null;
    function clearResult(){saved=null;receipt.textContent='';}
    function liveContext(){
      if(!section.isConnected || document.body.dataset.tripView!=='transport')return null;
      var c=transportContext();
      return c && c.user===c.owner && Number.isSafeInteger(c.generation) ? c : null;
    }
    function close(restore,reason){
      var old=detail;if(!old)return;
      detail=null;old.release?.();old.slot.remove();
      old.background.forEach(function(entry){entry.node.hidden=entry.hidden;entry.node.inert=entry.inert;});
      // Account replacement and page teardown already own navigation.
      if(reason==='retire')window.TravelMateHistory?.retireOverlay('transport-item');
      else if(reason!=='history')window.TravelMateHistory?.closeOverlay('transport-item');
      if((restore || ((reason==='history' || reason==='return') && old.sameTrip())) && liveContext()){
        refresh();
        if(!restore){title.focus({preventScroll:true});return;}
        var attribute=old.mode==='document'?'transportDocument':'transportExpense';
        var opener=[...items.querySelectorAll('button')].find(node=>node.dataset[attribute]===old.itemId);
        (opener||title).focus({preventScroll:true});
      }
    }
    function open(item,mode,initial) {
      var navigation=window.TravelMateHistory;
      if(detail || !initial || !navigation)return;
      var cloud=window.TravelMateCloud, revision=JSON.stringify(item);
      function sameTrip(now=liveContext()){
        return now && cloud===window.TravelMateCloud && now.owner===initial.owner && now.id===initial.id &&
          now.epoch===initial.epoch && now.generation===initial.generation;
      }
      function current(){
        var now=liveContext();
        return sameTrip(now) && canonicalSegments(now.trip).some(segment=>JSON.stringify(segment)===revision);
      }
      if(!current())return;
      clearResult();
      var display=segmentLabel(item,canonicalSegments(initial.trip));
      var slot=document.createElement('section');slot.dataset.transportItemDetail='';slot.dir='rtl';
      slot.setAttribute('role','dialog');slot.setAttribute('aria-modal','true');slot.setAttribute('aria-label',mode==='document'?'מסמך למקטע התחבורה':'הוצאה למקטע התחבורה');
      var background=[...section.children].map(node=>({node,hidden:node.hidden,inert:node.inert}));
      background.forEach(function(entry){entry.node.hidden=true;entry.node.inert=true;});
      section.append(slot);
      var source={ownerId:initial.owner,tripId:initial.id,kind:'transportActivity',itemId:item.id,
        current,back:function(){close(Boolean(current()),'return');}};
      var release=mode==='document'?window.TravelMateVault40?.mountRelatedDocument(slot,source):
        window.TravelMateBudget40?.openTransportDraft(slot,{...source,label:item.label,sourceLabel:display,date:item.date,finish:function(result){
          if(current())saved={id:item.id,revision:revision,result:result};
        }});
      if(!release){
        slot.remove();background.forEach(function(entry){entry.node.hidden=entry.hidden;entry.node.inert=entry.inert;});
        return;
      }
      detail={slot,release,background,itemId:item.id,current,sameTrip,mode};
      navigation.pushOverlay('transport-item',function(){close(Boolean(current()),'history');});
    }
    function refresh(){
      if(detail){if(!detail.current())close(false);else return;}
      var scope=liveContext(), segments=canonicalSegments(scope?.trip);
      var focused=document.activeElement?.dataset.transportExpense, focusedDocument=document.activeElement?.dataset.transportDocument;
      if(saved){
        var status=saved.result(), match=segments.find(row=>JSON.stringify(row)===saved.revision);
        if(status==='verifying' && section.isConnected && document.body.dataset.tripView==='transport'){
          receipt.textContent='ממתינים לאימות התקציב.';
          if(focused===saved.id){
            receipt.tabIndex=-1;
            receipt.focus({preventScroll:true});
            focused=null;
          }
        }else if(status==='available' && match){
          if(document.activeElement===receipt)focused=saved.id;
          var message='ההוצאה נשמרה במכשיר עבור '+segmentLabel(match,segments)+'. ניתן לבדוק את הסנכרון בתקציב.';
          if(receipt.textContent!==message)receipt.textContent=message;
        }else{
          if(document.activeElement===receipt && document.body.dataset.tripView==='transport')
            title.focus({preventScroll:true});
          clearResult();
        }
      }
      items.replaceChildren();
      title.tabIndex=-1;
      if((focused || focusedDocument) && !segments.some(row=>row.id===(focused || focusedDocument)) &&
         document.body.dataset.tripView==='transport')title.focus({preventScroll:true});
      if(!segments.length){
        var empty=document.createElement('p');empty.textContent=scope?'אין מקטע תחבורה שמור וזמין בטיול זה.':'מקטעי הנסיעה אינם זמינים עד לאימות נתוני הטיול.';items.append(empty);return;
      }
      segments.forEach(function(item){
        var row=document.createElement('article'), label=document.createElement('strong'), info=document.createElement('p');
        var expense=document.createElement('button');
        label.textContent=item.label;info.textContent=[item.date,item.origin,item.destination].filter(Boolean).join(' · ');
        expense.type='button';expense.textContent='הוצאה עבור '+item.label;expense.dataset.transportExpense=item.id;
        expense.addEventListener('click',function(){if(items.contains(expense))open(item,'expense',scope);});
        var documents=document.createElement('button');documents.type='button';documents.dataset.transportDocument=item.id;
        documents.textContent='מסמכי הנסיעה עבור '+item.label;
        var display=segmentLabel(item,segments);
        if(display!==item.label){
          info.textContent=display.slice(item.label.length+' · '.length);
          expense.setAttribute('aria-label','הוצאה עבור '+display);
          documents.setAttribute('aria-label','מסמכי הנסיעה עבור '+display);
        }
        documents.addEventListener('click',function(){if(items.contains(documents))open(item,'document',scope);});
        row.append(label,info,expense,documents);items.append(row);
        if(focused===item.id)expense.focus({preventScroll:true});
        if(focusedDocument===item.id)documents.focus({preventScroll:true});
      });
    }
    ['travelmate:activities-updated','travelmate:planner-rendered','travelmate:places-updated'].forEach(function(name){document.addEventListener(name,refresh);});
    ['travelmate:viewchange','travelmate:feature-ready','travelmate:trip-synced','travelmate:trip-finance-authority-changed','travelmate:local-trips-updated','pageshow']
      .forEach(function(name){window.addEventListener(name,refresh);});
    window.addEventListener('travelmate:trip-cloud-refreshed',function(){if(saved)refresh();});
    window.addEventListener('storage',function(event){
      if(saved && (!event.key || event.key==='travelmate-trips' || event.key==='travelmate-trips-user:'+window.TravelMateCloud?.currentUserId?.()))refresh();
    });
    window.addEventListener('travelmate:canonical-trip-replaced',function(){close(false);clearResult();refresh();});
    ['travelmate:account-context-changed','travelmate:trip-write-forbidden','pagehide']
      .forEach(function(name){window.addEventListener(name,function(){
        close(false,name==='travelmate:trip-write-forbidden' ? undefined : 'retire');
        clearResult();items.replaceChildren();
      });});
    section.addEventListener('keydown',function(event){
      if(event.key==='Escape' && detail?.slot.contains(event.target) && !event.defaultPrevented){
        event.preventDefault();event.stopPropagation();close(Boolean(detail.current()));
      }
    });
    refresh();
  }

  function wireDateToPlan(section, form) {
    if (document.body.dataset.screenId!=='06') return;
    var input=form.elements.date, picked='', busy=false;
    var button=document.createElement('button'), status=document.createElement('p');
    button.type='button';button.dataset.transportPlanDate='';
    button.textContent='פתיחת התוכנית לפי תאריך החיפוש';
    status.setAttribute('role','status');
    status.textContent='פתיחת התוכנית לפי תאריך החיפוש אינה משנה מקטעים שמורים.';
    form.append(button,status);
    var context=transportContext;
    function validDay(scope,date) {
      if (!scope || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
      var day=Date.parse(date+'T00:00:00Z'), first=Date.parse(scope.trip.start+'T00:00:00Z'), days=Number(scope.trip.days);
      return Number.isFinite(day) && Number.isFinite(first) && new Date(day).toISOString().slice(0,10)===date &&
        Number.isInteger(days) && days>0 && day>=first && day<first+Math.min(days,60)*86400000 &&
        (!scope.trip.end || date<=scope.trip.end);
    }
    function update() {button.disabled=busy || picked!==input.value || !validDay(context(),picked);}
    function pick(){picked=input.value;update();}
    input.addEventListener('input',pick);
    input.addEventListener('change',pick);
    update();
    button.addEventListener('click',async function(){
      var origin=context(), date=picked, navigation=window.TravelMateHistory;
      if (button.disabled || document.body.dataset.tripView!=='transport' ||
          !navigation || !validDay(origin,date)) return;
      busy=true;update();
      function current(){
        var c=context();
        return section.isConnected && c?.user===origin.user && c.owner===origin.owner && c.id===origin.id &&
          c.epoch===origin.epoch && c.generation===origin.generation && validDay(c,date);
      }
      try {
        if (!await window.TravelMateFeatures?.load('plan') || !current() || picked!==date || input.value!==date ||
            document.body.dataset.tripView!=='transport') return;
        var opened=await new Promise(function(resolve){
          var waiting=new AbortController(), options={signal:waiting.signal}, entered=false;
          var timer=setTimeout(function(){finish(false);},6000);
          function finish(ok){clearTimeout(timer);waiting.abort();resolve(ok);}
          function check(){
            if (waiting.signal.aborted || !entered) return;
            if (!current() || document.body.dataset.tripView!=='plan') {finish(false);return;}
            var planner=window.TravelMatePlanner, plan=planner?.context();
            if (!plan || String(plan.trip.id)!==origin.id || String(plan.trip.ownerId)!==origin.owner ||
                plan.userId!==origin.user || plan.epoch!==origin.epoch) return;
            var chips=document.querySelectorAll('#plan .v121-plan-native [data-wave-plan-date]');
            var chip=[...chips].find(node=>node.dataset.wavePlanDate===date);
            if (!chip || chip.disabled || !chip.getClientRects().length) return;
            if (chip.getAttribute('aria-pressed')!=='true') chip.click();
            var activeChip=document.querySelector('#plan .v121-plan-native [data-wave-plan-date="'+date+'"][aria-pressed="true"]');
            if (activeChip) {activeChip.focus({preventScroll:true});finish(true);}
          }
          window.addEventListener('travelmate:viewchange',function(event){
            if (event.detail?.view==='plan') {entered=true;queueMicrotask(check);}
            else if (entered) finish(false);
          },options);
          window.addEventListener('travelmate:feature-ready',check,options);
          document.addEventListener('travelmate:planner-ready',check,options);
          document.addEventListener('travelmate:planner-rendered',check,options);
          ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','pagehide'].forEach(function(name){
            window.addEventListener(name,function(){finish(false);},options);
          });
          navigation.navigate('plan');
          if (document.body.dataset.tripView==='plan') {entered=true;queueMicrotask(check);}
        });
        if (!opened || !current()) {
          if (current() && document.body.dataset.tripView==='plan') {
            navigation.navigate('transport');
            status.textContent='התאריך הזה אינו זמין בתוכנית הטיול.';
            button.focus({preventScroll:true});
          }
          return;
        }
        var entry=history.state;
        navigation.pushOverlay('transport-date-plan',function(){
          // Native Back has already reached the underlying Plan entry. A
          // programmatic section change still owns the overlay entry here.
          var target=history.state;
          if (!current() || target?.travelMateHistory!==entry?.travelMateHistory ||
              target?.travelMateView!=='plan' || target.travelMateOverlay) return;
          queueMicrotask(function(){
            if (!current() || document.body.dataset.tripView!=='plan') return;
            navigation.navigate('transport');
            if (button.isConnected && document.body.dataset.tripView==='transport') button.focus({preventScroll:true});
          });
        });
      } finally {busy=false;update();}
    });
  }
  function wire(section, trip) {
    var form = section.querySelector('[data-transport-form]');
    var results = section.querySelector('[data-transport-results]');
    var destinationInput = form.elements.destination;
    var savedDestination = form.elements.savedDestination;
    wireDateToPlan(section,form);
    wireSavedSegments(section);
    function replaceDestinations(places) {
      var selected = savedDestination.value;
      savedDestination.innerHTML = '<option value="">בחר מקום מהתוכנית…</option>' + places.map(function (name) { return '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>'; }).join('');
      if (places.indexOf(selected) >= 0) savedDestination.value = selected;
      else if (selected && destinationInput.value === selected) destinationInput.value = '';
    }
    function refreshDestinations() { replaceDestinations(itineraryPlaces(trip)); }
    if (document.body.dataset.screenId === '06') {
      ['travelmate:trip-synced','travelmate:local-trips-updated','travelmate:canonical-trip-replaced','pageshow']
        .forEach(function (name) { window.addEventListener(name, refreshDestinations); });
      ['travelmate:account-context-changed','travelmate:trip-write-forbidden','pagehide']
        .forEach(function (name) { window.addEventListener(name, function () { replaceDestinations([]); }); });
    }
    refreshDestinations();
    ['travelmate:planner-rendered','travelmate:places-updated','travelmate:activities-updated','travelmate:trip-synced'].forEach(function (eventName) {
      document.addEventListener(eventName, refreshDestinations);
    });
    savedDestination.onchange = function () { if (savedDestination.value) destinationInput.value = savedDestination.value; };
    destinationInput.oninput = function () { if (savedDestination.value && destinationInput.value !== savedDestination.value) savedDestination.value = ''; destinationInput.setCustomValidity(''); };
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var data = new FormData(form);
      var origin = String(data.get('origin') || '').trim();
      var destination = String(data.get('destination') || data.get('savedDestination') || '').trim();
      if (!destination) { destinationInput.setCustomValidity('יש להזין יעד או לבחור מקום מהתוכנית.'); destinationInput.reportValidity(); return; }
      var submitButton = form.querySelector('button[type="submit"]');
      var originalButton = submitButton.innerHTML;
      submitButton.disabled = true;
      submitButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> מאתר את היעד…';
      destination = await resolveDestination(destination, latestTrip(trip));
      trip = latestTrip(trip);
      var context = [trip.city, trip.country].filter(Boolean).join(', ');
      if (context && origin.indexOf(trip.country || '---') === -1) origin += ', ' + context;
      if (context && destination.indexOf(trip.country || '---') === -1) destination += ', ' + context;
      var mode = data.get('mode');
      var items = [];
      if (mode === 'all' || mode === 'public') items.push(link(googleTransit(origin, destination), 'fa-train-subway', 'מטרו, אוטובוסים ורכבות מקומיות', 'מסלול חי, זמני יציאה והחלפות', 'Google Maps'));
      if (mode === 'all' || mode === 'rail') items.push(link(rome2rio(origin, destination), 'fa-train', 'רכבות ואוטובוסים בין־עירוניים', 'חלופות מסלול וטווחי מחיר משוערים', 'Rome2Rio'));
      if (mode === 'all' || mode === 'rail') items.push(link('https://www.omio.com/', 'fa-ticket', 'השוואת כרטיסי רכבת ואוטובוס', 'בדיקת זמינות ומחיר לתאריך שבחרת', 'Omio'));
      if (mode === 'all' || mode === 'taxi') items.push(link(uber(origin, destination), 'fa-taxi', 'מונית ומחיר נסיעה', 'קבלת הצעת מחיר זמינה לפני הזמנה', 'Uber'));
      results.innerHTML = '<div class="transport-results-head"><strong>אפשרויות מ־' + escapeHtml(origin) + ' אל ' + escapeHtml(destination) + '</strong><span>' + escapeHtml(String(data.get('date') || 'היום')) + ' · ' + escapeHtml(String(data.get('time') || '')) + '</span></div>' + items.join('');
      submitButton.disabled = false;
      submitButton.innerHTML = originalButton;
    });
  }
  async function init() {
    var trip = await getTrip();
    if (!trip) return;
    addNavigation();
    var section = createSection(trip);
    mergeCarRental(section);
    wire(section, trip);
  }
  init();
})();
