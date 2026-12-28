(function () {
  'use strict';

  var endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  var categoryRegistry = [
    { key:'all', he:'הכול', en:'All', icon:'fa-border-all', group:'all', featured:true, tags:[] },
    { key:'restaurants', he:'מסעדות', quickHe:'מסעדות ובתי קפה', en:'Restaurants and cafes', aliases:['מסעדה','בית קפה','בתי קפה','restaurant','cafe'], icon:'fa-utensils', group:'food', featured:true, tags:[['amenity','restaurant|cafe']] },
    { key:'cafes', he:'בתי קפה', en:'Cafes', icon:'fa-mug-hot', group:'food', featured:true, tags:[['amenity','cafe']] },
    { key:'bakeries', he:'מאפיות', en:'Bakeries', icon:'fa-bread-slice', group:'food', tags:[['shop','bakery']] },
    { key:'fast_food', he:'מזון מהיר', en:'Fast food', icon:'fa-burger', group:'food', tags:[['amenity','fast_food']] },
    { key:'bars', he:'ברים ופאבים', en:'Bars and pubs', icon:'fa-martini-glass-citrus', group:'food', featured:true, tags:[['amenity','bar|pub']] },
    { key:'nightclubs', he:'מועדוני לילה', en:'Nightclubs', aliases:['מועדון','חיי לילה','nightlife'], icon:'fa-music', group:'food', featured:true, tags:[['amenity','nightclub']] },
    { key:'hotels', he:'מלונות', en:'Hotels', aliases:['מלון','hotel'], icon:'fa-hotel', group:'accommodation', featured:true, tags:[['tourism','hotel|hostel|guest_house|apartment|camp_site']] },
    { key:'hostels', he:'אכסניות', en:'Hostels', icon:'fa-bed', group:'accommodation', tags:[['tourism','hostel']] },
    { key:'guest_houses', he:'בתי הארחה', en:'Guest houses', icon:'fa-house', group:'accommodation', tags:[['tourism','guest_house']] },
    { key:'apartments', he:'דירות אירוח', en:'Serviced apartments', icon:'fa-building', group:'accommodation', tags:[['tourism','apartment']] },
    { key:'campgrounds', he:'אתרי קמפינג', en:'Campgrounds', icon:'fa-campground', group:'accommodation', tags:[['tourism','camp_site']] },
    { key:'supermarkets', he:'סופרמרקטים', en:'Supermarkets', aliases:['סופר','סופרמרקט','מכולת','grocery'], icon:'fa-cart-shopping', group:'shopping', featured:true, tags:[['shop','supermarket|convenience']] },
    { key:'malls', he:'קניונים', quickHe:'קניות', en:'Shopping malls', aliases:['קניון','shopping'], icon:'fa-bag-shopping', group:'shopping', featured:true, tags:[['shop','mall|department_store']] },
    { key:'markets', he:'שווקים', en:'Markets', icon:'fa-store', group:'shopping', tags:[['amenity','marketplace']] },
    { key:'clothing', he:'אופנה וקניות', en:'Clothing', icon:'fa-shirt', group:'shopping', tags:[['shop','clothes|shoes|fashion|jewelry']] },
    { key:'attractions', he:'אטרקציות', en:'Attractions', icon:'fa-camera', group:'attractions', featured:true, tags:[['tourism','attraction']] },
    { key:'museums', he:'מוזיאונים וגלריות', en:'Museums and galleries', aliases:['מוזיאון','גלריה'], icon:'fa-landmark', group:'attractions', tags:[['tourism','museum|gallery']] },
    { key:'historic', he:'אתרים היסטוריים', en:'Historic sites', icon:'fa-monument', group:'attractions', tags:[['historic','*']] },
    { key:'viewpoints', he:'תצפיות', en:'Viewpoints', icon:'fa-binoculars', group:'attractions', tags:[['tourism','viewpoint']] },
    { key:'parks', he:'פארקים וגנים', en:'Parks and gardens', icon:'fa-tree', group:'attractions', tags:[['leisure','park|garden']] },
    { key:'zoos', he:'גני חיות ואקווריומים', en:'Zoos and aquariums', icon:'fa-fish', group:'attractions', tags:[['tourism','zoo|aquarium']] },
    { key:'theme_parks', he:'פארקי שעשועים', en:'Theme parks', icon:'fa-ticket', group:'attractions', tags:[['tourism','theme_park']] },
    { key:'beaches', he:'חופים', en:'Beaches', icon:'fa-umbrella-beach', group:'attractions', tags:[['natural','beach']] },
    { key:'rail', he:'רכבת ומטרו', quickHe:'תחבורה', en:'Rail and metro', icon:'fa-train-subway', group:'transport', featured:true, tags:[['railway','station|halt|subway_entrance|tram_stop']] },
    { key:'bus', he:'אוטובוסים', en:'Bus stations', icon:'fa-bus', group:'transport', tags:[['amenity','bus_station'],['highway','bus_stop']] },
    { key:'airports', he:'שדות תעופה', en:'Airports', icon:'fa-plane', group:'transport', tags:[['aeroway','aerodrome|terminal']] },
    { key:'ferries', he:'מעבורות', en:'Ferry terminals', icon:'fa-ship', group:'transport', tags:[['amenity','ferry_terminal']] },
    { key:'car_rental', he:'השכרת רכב', en:'Car rental', icon:'fa-car', group:'transport', tags:[['amenity','car_rental']] },
    { key:'parking', he:'חניה', en:'Parking', icon:'fa-square-parking', group:'transport', tags:[['amenity','parking']] },
    { key:'pharmacies', he:'בתי מרקחת', en:'Pharmacies', aliases:['בית מרקחת','פארם','pharmacy'], icon:'fa-prescription-bottle-medical', group:'essentials', featured:true, tags:[['amenity','pharmacy']] },
    { key:'medical', he:'בתי חולים ומרפאות', en:'Hospitals and clinics', icon:'fa-hospital', group:'essentials', tags:[['amenity','hospital|clinic|doctors']] },
    { key:'money', he:'כספומטים ובנקים', en:'ATMs and banks', icon:'fa-building-columns', group:'essentials', tags:[['amenity','atm|bank']] },
    { key:'toilets', he:'שירותים ציבוריים', en:'Public toilets', icon:'fa-restroom', group:'essentials', tags:[['amenity','toilets']] },
    { key:'fuel', he:'דלק וטעינה', en:'Fuel and EV charging', icon:'fa-charging-station', group:'essentials', tags:[['amenity','fuel|charging_station']] },
    { key:'police', he:'משטרה', en:'Police', icon:'fa-shield-halved', group:'essentials', tags:[['amenity','police']] },
    { key:'tourist_info', he:'מידע לתייר', en:'Tourist information', icon:'fa-circle-info', group:'essentials', tags:[['tourism','information']] }
  ];
  var categoryByKey = categoryRegistry.reduce(function (all, item) { all[item.key] = item; return all; }, {});
  var groupLabels = { all:'מומלצים', food:'אוכל ושתייה', accommodation:'לינה', shopping:'קניות', attractions:'אטרקציות', transport:'תחבורה', essentials:'שימושי בדרך' };
  var labels = { food:'אוכל ושתייה', accommodation:'לינה', attractions:'אטרקציה ותרבות', transport:'תחבורה', essentials:'שימושי בדרך', shopping:'קניות', kosher:'מסומן ככשר', other:'מקום' };
  var contextualMoodLabels={food:'אוכל',coffee:'קפה',quiet:'שקט',culture:'תרבות',view:'נוף ותצפית',shopping:'קניות'};
  function personalizationFor(results){var panel=results&&results.closest&&results.closest('[data-nearby-places]');return panel&&panel.dataset.personalizedSuggestions!=='dismissed'&&panel._travelMatePersonalization||null}
  function personalFitHtml(place,primaryCategory,results){var service=window.TravelMatePersonalizedSuggestions,context=personalizationFor(results),reason=service&&service.reasonForPlace?service.reasonForPlace(place,primaryCategory,context):null;return reason?'<span class="nearby-personal-fit" data-personal-source="'+reason.source+'"><i class="fa-solid fa-sparkles" aria-hidden="true"></i>'+escapeHtml(reason.text)+'</span>':''}
  var mapLibraryPromise, resultCache = new Map(), cacheLifetime = 120000, resultCacheLimit = 12;
  var rtlPluginUrl = 'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js';
  window.TravelMatePlaceCategories = categoryRegistry;

  function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }
  function normalizedCategoryText(value) { return String(value || '').trim().toLocaleLowerCase().replace(/[׳״'"`]/g, '').replace(/\s+/g, ' '); }
  function categoryMatches(item, query) { var needle=normalizedCategoryText(query);if(!needle)return false;return [item.he,item.quickHe,item.en,item.key].concat(item.aliases||[]).some(function(value){var haystack=normalizedCategoryText(value);return Boolean(haystack)&&(haystack.indexOf(needle)!==-1||needle.indexOf(haystack)!==-1);}); }
  function categoryButton(item, extraClass) { return '<button type="button" data-nearby-category-chip="'+item.key+'" class="'+(extraClass||'')+'"><i class="fa-solid '+item.icon+'"></i><span>'+escapeHtml(item.quickHe||item.he)+'</span></button>'; }
  function safeExternalUrl(value) { var raw=String(value||'').trim();if(!raw)return '';if(/^www\./i.test(raw))raw='https://'+raw;try{var url=new URL(raw);return /^https?:$/.test(url.protocol)?url.href:''}catch(error){return ''} }
  function safeImageUrl(value) { return /^https?:\/\//i.test(String(value || '').trim()) ? safeExternalUrl(value) : ''; }
  function distance(latA, lonA, latB, lonB) { var radius = 6371000, pointA = latA * Math.PI / 180, pointB = latB * Math.PI / 180, deltaPoint = (latB - latA) * Math.PI / 180, deltaLongitude = (lonB - lonA) * Math.PI / 180, value = Math.sin(deltaPoint / 2) * Math.sin(deltaPoint / 2) + Math.cos(pointA) * Math.cos(pointB) * Math.sin(deltaLongitude / 2) * Math.sin(deltaLongitude / 2); return 2 * radius * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)); }
  function categoryFor(tags) { if (/yes|only/i.test(tags['diet:kosher'] || '') || /kosher/i.test(tags.cuisine || '')) return 'kosher'; if (tags.amenity && /restaurant|cafe|fast_food|bar|pub|nightclub/.test(tags.amenity) || tags.shop === 'bakery') return 'food'; if (tags.tourism && /hotel|hostel|guest_house|apartment|camp_site/.test(tags.tourism)) return 'accommodation'; if (tags.shop || tags.amenity === 'marketplace') return 'shopping'; if (tags.railway || tags.aeroway || tags.highway === 'bus_stop' || /bus_station|ferry_terminal|car_rental|parking/.test(tags.amenity || '')) return 'transport'; if (/pharmacy|hospital|clinic|doctors|atm|bank|toilets|fuel|charging_station|police/.test(tags.amenity || '') || tags.tourism === 'information') return 'essentials'; if (tags.tourism || tags.historic || tags.leisure || tags.natural === 'beach') return 'attractions'; return 'other'; }
  function aroundClause(radius, lat, lon) { return '(around:' + Number(radius) + ',' + Number(lat) + ',' + Number(lon) + ')'; }

  function tagClause(tag, area) { var value = tag[1]; return value === '*' ? 'nwr["' + tag[0] + '"]' + area + ';' : 'nwr["' + tag[0] + '"~"^(' + value + ')$"]' + area + ';'; }
  function categoryParts(category, area) {
    var selected = categoryByKey[category];
    if (selected && selected.key !== 'all') return selected.tags.map(function (tag) { return tagClause(tag, area); });
    return categoryRegistry.filter(function (item) { return item.featured && item.key !== 'all'; }).reduce(function (parts, item) { return parts.concat(item.tags.map(function (tag) { return tagClause(tag, area); })); }, []);
  }

  function semanticParts(term, around) {
    var normalized = String(term || '').toLowerCase().trim();
    if (!normalized) return [];
    if (/מוז(?:יאון|יאונים|יונים|אינים|אונים)|museum|museums/.test(normalized)) return ['nwr["tourism"~"museum|gallery"]' + around + ';'];
    if (/מסעד.*כשר|kosher.*restaurant|restaurant.*kosher/.test(normalized)) return ['nwr["amenity"~"restaurant|fast_food"]["diet:kosher"~"yes|only",i]' + around + ';','nwr["amenity"~"restaurant|fast_food"]["cuisine"~"kosher",i]' + around + ';'];
    if (/קפה.*כשר|בית.*קפה.*כשר|kosher.*caf/.test(normalized)) return ['nwr["amenity"="cafe"]["diet:kosher"~"yes|only",i]' + around + ';','nwr["amenity"="cafe"]["cuisine"~"kosher",i]' + around + ';'];
    if (/מסעד|restaurant|food/.test(normalized)) return ['nwr["amenity"~"restaurant|fast_food"]' + around + ';'];
    if (/בתי?.*קפה|קפה|caf[eé]/.test(normalized)) return ['nwr["amenity"="cafe"]' + around + ';'];
    if (/פארק|גינ[הו]ת?|park|garden/.test(normalized)) return ['nwr["leisure"~"park|garden"]' + around + ';'];
    if (/בית.*כנסת|בתי.*כנסת|synagogue/.test(normalized)) return ['nwr["amenity"="place_of_worship"]["religion"="jewish"]' + around + ';'];
    if (/בית.*מרקחת|pharmacy/.test(normalized)) return ['nwr["amenity"="pharmacy"]' + around + ';'];
    if (/סופר|מכולת|supermarket|grocery/.test(normalized)) return ['nwr["shop"~"supermarket|convenience"]' + around + ';'];
    if (/קניון|mall|shopping center|shopping centre/.test(normalized)) return ['nwr["shop"="mall"]' + around + ';'];
    if (/אטרקצי|אתרי.*חובה|attraction|sight/.test(normalized)) return ['nwr["tourism"~"attraction|museum|gallery|viewpoint|zoo|theme_park"]' + around + ';'];
    var safeTerm = normalized.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);
    if (!safeTerm) return [];
    return ['nwr["name"~"' + safeTerm + '",i]' + around + ';', 'nwr["brand"~"' + safeTerm + '",i]' + around + ';', 'nwr["operator"~"' + safeTerm + '",i]' + around + ';'];
  }

  function kosherParts(category,area){var amenity=category==='cafes'?'cafe':'restaurant|fast_food';return ['nwr["amenity"~"'+amenity+'"]["diet:kosher"~"yes|only",i]'+area+';','nwr["amenity"~"'+amenity+'"]["cuisine"~"kosher",i]'+area+';'];}
  function normalizeCategoryKeys(categories){return (Array.isArray(categories)?categories:[categories]).filter(function(key,index,list){return key&&key!=='all'&&categoryByKey[key]&&list.indexOf(key)===index;});}
  function queryPartsFor(categories,area,freeTerm,kosher){var keys=normalizeCategoryKeys(categories),parts=[];if(freeTerm)parts=parts.concat(semanticParts(freeTerm,area));if(keys.length)keys.forEach(function(key){parts=parts.concat(kosher&&/^(restaurants|cafes)$/.test(key)?kosherParts(key,area):categoryParts(key,area));});if(!parts.length)parts=categoryParts('all',area);return parts.filter(function(part,index,list){return list.indexOf(part)===index;});}
  function queryFor(categories, radius, lat, lon, freeTerm, kosher) { var around = aroundClause(radius, lat, lon), parts = queryPartsFor(categories,around,freeTerm,kosher); return '[out:json][timeout:25];(' + parts.join('') + ');out center tags 150;'; }
  function queryForBounds(categories, bounds, freeTerm, kosher) { var box = '(' + [bounds.getSouth().toFixed(6),bounds.getWest().toFixed(6),bounds.getNorth().toFixed(6),bounds.getEast().toFixed(6)].join(',') + ')', parts = queryPartsFor(categories,box,freeTerm,kosher); return '[out:json][timeout:25];(' + parts.join('') + ');out center tags 150;'; }
  function isAbortError(error) { return Boolean(error && error.name === 'AbortError'); }
  function fetchWithTimeout(url, options, timeout, externalSignal, read) { var controller = new AbortController(), abortFromOutside = function () { controller.abort(); }, timer = setTimeout(function () { controller.abort(); }, timeout || 12000), settings = Object.assign({}, options || {}, { signal: controller.signal }); if (externalSignal) { if (externalSignal.aborted) controller.abort(); else externalSignal.addEventListener('abort', abortFromOutside, { once:true }); } return fetch(url, settings).then(read).finally(function () { clearTimeout(timer); if (externalSignal) externalSignal.removeEventListener('abort', abortFromOutside); }); }
  function readResultCache(query) { var cached = resultCache.get(query); if (!cached) return null; if (Date.now() - cached.savedAt >= cacheLifetime) { resultCache.delete(query); return null; } resultCache.delete(query); resultCache.set(query, cached); return cached.data; } function writeResultCache(query, data) { var now = Date.now(); resultCache.forEach(function (entry, key) { if (!entry || now - entry.savedAt >= cacheLifetime) resultCache.delete(key); }); if (resultCache.has(query)) resultCache.delete(query); while (resultCache.size >= resultCacheLimit) resultCache.delete(resultCache.keys().next().value); resultCache.set(query, { savedAt: now, data: data }); }
  function requestOverpass(endpoint, query, signal, explicit) {
    var options={method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},
      body:'data='+encodeURIComponent(query)};
    if (explicit) Object.assign(options,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    return fetchWithTimeout(endpoint,options,12000,signal,async function(response) {
      if (!response.ok) {
        var failure=new Error('שירות המקומות החזיר שגיאה.');
        failure.status=response.status;
        throw failure;
      }
      var data=await response.json();
      if (explicit && (!Array.isArray(data?.elements) || data.remark)) throw new Error('INVALID_PLACES_RESPONSE');
      return data;
    });
  }
  async function overpassPlaces(query, searchSignal, explicit, current, cache = true) { var cached = cache && readResultCache(query); if (cached) return cached; if (searchSignal && searchSignal.aborted) throw new DOMException('Search aborted','AbortError'); if (explicit) {
      for (var index=0;index<endpoints.length;index++) {
        if (searchSignal?.aborted || current()!==true) throw new DOMException('Search aborted','AbortError');
        try {
          var result=await requestOverpass(endpoints[index],query,searchSignal,true);
          if (searchSignal?.aborted || current()!==true) throw new DOMException('Search aborted','AbortError');
          if (cache) writeResultCache(query,result);
          return result;
        } catch (error) {
          // Do not evade a provider quota, follow redirects or reissue a rejected query.
          var canRetry=error?.name==='AbortError' || error instanceof TypeError ||
            [408,502,503,504].includes(error?.status);
          if (searchSignal?.aborted || navigator.onLine===false || !canRetry || index===endpoints.length-1)
            throw error;
        }
      }
    } var controllers=endpoints.map(function(){return new AbortController()}),abortAll=function(){controllers.forEach(function(controller){controller.abort()})};if(searchSignal)searchSignal.addEventListener('abort',abortAll,{once:true});var requests = endpoints.map(function (endpoint,index) { return new Promise(function(resolve,reject){ var started=false,delayTimer=null,abortBeforeStart=function(){if(started)return;clearTimeout(delayTimer);reject(new DOMException('Mirror cancelled','AbortError'))};function start(){if(started)return;started=true;controllers[index].signal.removeEventListener('abort',abortBeforeStart);if(controllers[index].signal.aborted){reject(new DOMException('Mirror cancelled','AbortError'));return}requestOverpass(endpoint,query,controllers[index].signal,false).then(function(data){controllers.forEach(function(controller,controllerIndex){if(controllerIndex!==index)controller.abort()});resolve(data)},reject)}controllers[index].signal.addEventListener('abort',abortBeforeStart,{once:true});if(index===0)start();else delayTimer=setTimeout(start,900*index) }); }); try { var data = await Promise.any(requests); if(cache && !searchSignal?.aborted)writeResultCache(query,data); return data; } catch (error) { if(searchSignal&&searchSignal.aborted)throw new DOMException('Search aborted','AbortError');throw new Error('שירות המקומות עמוס כרגע. אפשר לנסות שוב בעוד רגע או לפתוח את החיפוש ב־Google Maps.'); } finally { if(searchSignal)searchSignal.removeEventListener('abort',abortAll);abortAll(); } }
  async function nativeCurrentPosition(cap, admitted) {
    requireGpsScope(admitted);
    var geo=cap.Plugins&&cap.Plugins.Geolocation||cap.registerPlugin('Geolocation');
    var guidance='לא ניתן אישור למיקום. פתחו הגדרות Android ← אפליקציות ← TravelMate ← הרשאות ← מיקום.';
    try {
      var permission=await geo.checkPermissions();
      requireGpsScope(admitted);
      if(permission.location!=='granted'&&permission.coarseLocation!=='granted') {
        if(permission.location==='denied'&&permission.coarseLocation==='denied')throw new Error(guidance);
        permission=await geo.requestPermissions({permissions:['location']});
      }
      if(permission.location!=='granted'&&permission.coarseLocation!=='granted')throw new Error(guidance);
      requireGpsScope(admitted);
      var position = await geo.getCurrentPosition({enableHighAccuracy:permission.location==='granted',timeout:12000,maximumAge:15000});
      requireGpsScope(admitted);
      return position;
    } catch(error) {
      requireGpsScope(admitted);
      if(error?.name==='AbortError'||error?.message===guidance)throw error;
      throw new Error(error&&/0003|permission|denied/i.test(String(error.code)+' '+error.message)?guidance:'המיקום אינו זמין כרגע. בדקו ששירותי המיקום מופעלים או בחרו נקודה במפה.');
    }
  }
  function captureGpsScope(panel, clearLocation) {
    var cloud=window.TravelMateCloud, actor=cloud?.currentUserId?.(), generation=cloud?.currentIdentityGeneration?.();
    var route=location.href, view=document.body?.dataset.tripView;
    var controller=new AbortController();
    var events=['travelmate:account-context-changed','travelmate:viewchange','hashchange','popstate','pagehide'];
    function current(){
      return !controller.signal.aborted && panel.isConnected!==false && location.href===route &&
        document.body?.dataset.tripView===view && cloud===window.TravelMateCloud &&
        actor===cloud?.currentUserId?.() && generation===cloud?.currentIdentityGeneration?.();
    }
    function close(){
      events.forEach(function(event){window.removeEventListener(event,retire);});
    }
    function retire(event){
      if(event.type==='travelmate:account-context-changed' || event.type==='pagehide' || !current()){
        close();
        controller.abort();
        clearLocation();
      }
    }
    events.forEach(function(event){window.addEventListener(event,retire);});
    return {current:current,signal:controller.signal,close:close};
  }
  function requireGpsScope(admitted) {
    if (admitted && !admitted()) throw new DOMException('Search aborted', 'AbortError');
  }
  function currentPosition(admitted) {
    var cap=window.Capacitor;
    if(cap&&cap.isNativePlatform&&cap.isNativePlatform()&&cap.getPlatform()==='android')return nativeCurrentPosition(cap,admitted);
    return new Promise(function (resolve, reject) {
      requireGpsScope(admitted);
      if (!window.isSecureContext) { reject(new Error('כדי להשתמש ב־GPS יש לפתוח את האפליקציה מאתר מאובטח. אפשר להשתמש בחיפוש בעיר היעד או במפה.')); return; }
      if (!navigator.geolocation) { reject(new Error('הדפדפן אינו תומך במיקום GPS. אפשר לחפש בעיר היעד או לבחור נקודה במפה.')); return; }
      function current() {
        try { requireGpsScope(admitted); return true; }
        catch (error) { reject(error); return false; }
      }
      navigator.geolocation.getCurrentPosition(function (position) {
        if (current()) resolve(position);
      }, function (error) {
        if (!current()) return;
        var message = error.code === 1 ? 'לא ניתן אישור למיקום. אפשר לאפשר מיקום עבור TravelMate בהגדרות הפרטיות של המכשיר או הדפדפן.' : error.code === 3 ? 'קבלת המיקום ארכה יותר מדי. כדאי לנסות שוב במקום פתוח או להשתמש במפה.' : 'המיקום אינו זמין כרגע. אפשר לנסות שוב או לבחור נקודה במפה.';
        reject(new Error(message));
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
    });
  }

  function gpsSearchRadius(accuracy) { return Math.round(Math.min(140, Math.max(30, Number(accuracy || 30) * 1.6))); }
  function normalizePlaceName(value) { return String(value || '').trim().toLocaleLowerCase().replace(/[\s\-_.,'״׳()]+/g, ' '); }
  function osmId(item) { return item && item.type && item.id ? 'osm:' + item.type + ':' + item.id : ''; }
  function wikipediaUrl(tags) { var value = tags.wikipedia || ''; if (!value) return ''; var parts = value.split(':'); var language = parts.length > 1 ? parts.shift() : 'en'; return 'https://' + encodeURIComponent(language) + '.wikipedia.org/wiki/' + encodeURIComponent(parts.join(':').replace(/ /g, '_')); }
  function poiCategory(tags) { return tags.amenity || tags.tourism || tags.shop || tags.leisure || tags.historic || tags.railway || tags.aeroway || tags.building || 'מקום'; }
  function poiScore(place, radius) { var named = place.name ? 34 : 0, useful = /restaurant|cafe|museum|hotel|hostel|attraction|park|viewpoint|station|airport|monument|memorial|shop|supermarket/i.test(place.category) ? 18 : 8, exact = Math.max(0, 34 * (1 - place.distance / Math.max(radius, 1))), metadata = (place.website ? 6 : 0) + (place.address ? 4 : 0) + (place.wikidata ? 4 : 0); return named + useful + exact + metadata; }
  function reverseAddress(result) { if (!result) return ''; return result.display_name || Object.values(result.address || {}).filter(Boolean).slice(0, 5).join(', '); }
  function reverseGeocode(lat, lon, signal) {
    var url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&extratags=1&namedetails=1&zoom=18&lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon);
    return fetchWithTimeout(url, {headers:{Accept:'application/json','Accept-Language':'he,en;q=0.8'},
      redirect:'error',referrerPolicy:'no-referrer',credentials:'omit'}, 9000, signal, function(response) {
      if (response.status === 429) throw new Error('RATE_LIMIT');
      if (!response.ok) throw new Error('REVERSE_FAILED');
      return response.json();
    });
  }
  async function precisePoiSearch(lat, lon, accuracy) { var radius = gpsSearchRadius(accuracy), around = aroundClause(radius, lat, lon), query = '[out:json][timeout:20];(nwr["name"]["amenity"]' + around + ';nwr["name"]["tourism"]' + around + ';nwr["name"]["shop"]' + around + ';nwr["name"]["leisure"]' + around + ';nwr["name"]["historic"]' + around + ';nwr["name"]["railway"]' + around + ';nwr["name"]["aeroway"]' + around + ';nwr["name"]["building"]' + around + ';);out center tags 40;'; var data = await overpassPlaces(query); return (data.elements || []).map(function (item) { var tags = item.tags || {}, itemLat = Number(item.lat || item.center && item.center.lat), itemLon = Number(item.lon || item.center && item.center.lon), name = tags['name:he'] || tags.name || tags['name:en'] || tags.brand; if (!name || !Number.isFinite(itemLat) || !Number.isFinite(itemLon)) return null; var place = { id: osmId(item), name: name, localName: tags.name || '', lat: itemLat, lon: itemLon, distance: distance(lat, lon, itemLat, itemLon), category: poiCategory(tags), type: categoryFor(tags), address: addressFromTags(tags), description: detailsFromTags(tags), website: safeExternalUrl(tags.website || tags['contact:website']), phone: tags.phone || tags['contact:phone'] || '', image:safeImageUrl(tags.image), commons:tags.wikimedia_commons || '', wikidata: tags.wikidata || '', wikipedia: wikipediaUrl(tags), source: 'OpenStreetMap', openingHours: tags.opening_hours || '' }; place.score = poiScore(place, radius); return place; }).filter(Boolean).sort(function (a, b) { return b.score - a.score || a.distance - b.distance; }).slice(0, 5); }
  var placeMediaCache = new Map(), placeMediaCacheLimit = 120;
  function claimValue(entity, property) { var claim = entity && entity.claims && entity.claims[property] && entity.claims[property][0]; return claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value || ''; }
  function commonsImageUrl(value) { var file = String(value || '').replace(/^File:/i, '').trim(); return file ? 'https://commons.wikimedia.org/wiki/Special:Redirect/file/' + encodeURIComponent(file) + '?width=720' : ''; }
  async function fetchWikipediaThumbnail(value) { try { var url = new URL(value); if (!/\.wikipedia\.org$/i.test(url.hostname)) return ''; var title = decodeURIComponent(url.pathname.replace(/^\/wiki\//, '')).replace(/_/g, ' '), params = new URLSearchParams({ action:'query',format:'json',origin:'*',prop:'pageimages',piprop:'thumbnail',pithumbsize:'720',redirects:'1',titles:title }), response = await fetchWithTimeout(url.origin + '/w/api.php?' + params, {}, 7000); if (!response.ok) return null; var data = await response.json(), page = Object.values(data.query && data.query.pages || {})[0]; var image = safeExternalUrl(page && page.thumbnail && page.thumbnail.source); return image ? { image:image, imageSource:'Wikipedia', imageAttribution:'Wikipedia / Wikimedia Commons' } : null; } catch (error) { return null; } }
  async function fetchNamedPlaceThumbnail(place) {
    var name = String(place && place.name || '').trim();
    var lat = osmCoordinate(place?.lat,90), lon = osmCoordinate(place?.lon,180); if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    async function lookup(language) {
      try {
        var params = new URLSearchParams({ action:'query',format:'json',origin:'*',generator:'search',gsrsearch:name,gsrnamespace:'0',gsrlimit:'6',prop:'coordinates|pageimages',piprop:'thumbnail',pithumbsize:'720',colimit:'6' });
        var response = await fetchWithTimeout('https://' + language + '.wikipedia.org/w/api.php?' + params, {}, 7000);
        if (!response.ok) return null;
        var data = await response.json(), pages = Object.values(data.query && data.query.pages || {});
        var nearby = pages.filter(function (page) {
          var point = page.coordinates && page.coordinates[0];
          return point && distance(lat, lon, osmCoordinate(point.lat,90), osmCoordinate(point.lon,180)) <= 1200 && page.thumbnail && page.thumbnail.source;
        }).sort(function (a, b) {
          var ap = a.coordinates[0], bp = b.coordinates[0];
          return distance(lat, lon, osmCoordinate(ap.lat,90), osmCoordinate(ap.lon,180)) - distance(lat, lon, osmCoordinate(bp.lat,90), osmCoordinate(bp.lon,180));
        })[0];
        var image = safeExternalUrl(nearby && nearby.thumbnail && nearby.thumbnail.source); return image ? { image:image, imageSource:'Wikipedia', imageAttribution:'Wikipedia / Wikimedia Commons' } : null;
      } catch (error) { return ''; }
    }
    return await lookup('he') || await lookup('en');
  }
  async function fetchCommonsNamedImage(place) {
    var name = String(place && place.name || '').trim();
    if (!name) return null;
    try {
      var params = new URLSearchParams({ action:'query',format:'json',origin:'*',generator:'search',gsrsearch:name,gsrnamespace:'6',gsrlimit:'8',prop:'imageinfo',iiprop:'url|mime',iiurlwidth:'720' });
      var response = await fetchWithTimeout('https://commons.wikimedia.org/w/api.php?' + params, {}, 7000);
      if (!response.ok) return null;
      var data = await response.json(), pages = Object.values(data.query && data.query.pages || {});
      var blocked = /map|flag|logo|diagram|icon|plan|seal|coat of arms/i;
      var match = pages.find(function (page) {
        var info = page.imageinfo && page.imageinfo[0];
        return info && /^image\/(jpeg|png|webp)$/i.test(info.mime || '') && !blocked.test(page.title || '');
      });
      var info = match && match.imageinfo && match.imageinfo[0], image = safeExternalUrl(info && (info.thumburl || info.url));
      return image ? { image:image, imageSource:'Wikimedia Commons', imageAttribution:'Wikimedia Commons' } : null;
    } catch (error) { return null; }
  }
  function placeMediaKey(place) { if(place.id)return JSON.stringify(['id',place.source||'',place.id]); if(place.wikidata)return JSON.stringify(['wikidata',place.wikidata]); if(place.wikipedia)return JSON.stringify(['wikipedia',place.wikipedia]); var name=String(place.name||'').trim(),lat=osmCoordinate(place.lat,90),lon=osmCoordinate(place.lon,180); return name&&Number.isFinite(lat)&&Number.isFinite(lon)?JSON.stringify(['geo',name,lat,lon]):null; }
  async function enrichWikidata(place) { var cacheKey = placeMediaKey(place); if (cacheKey && placeMediaCache.has(cacheKey)) { var cachedMedia = placeMediaCache.get(cacheKey); placeMediaCache.delete(cacheKey); placeMediaCache.set(cacheKey, cachedMedia); Object.assign(place, await cachedMedia); return place; } var mediaRequest = (async function () { var media = { website:place.website || '', image:place.image || '' }; if (place.wikidata && (!media.website || !media.image)) try { var response = await fetchWithTimeout('https://www.wikidata.org/wiki/Special:EntityData/' + encodeURIComponent(place.wikidata) + '.json', { headers: { Accept: 'application/json' } }, 7000); if (response.ok) { var entity = (await response.json()).entities[place.wikidata]; if (!media.website) media.website = safeExternalUrl(claimValue(entity, 'P856')); if (!media.image) media.image = commonsImageUrl(claimValue(entity, 'P18')); } } catch (error) {} if (!media.image && place.wikipedia) { var wikipediaMedia = await fetchWikipediaThumbnail(place.wikipedia); if (wikipediaMedia) Object.assign(media, wikipediaMedia); } if (!media.image && place.commons) { media.image = commonsImageUrl(place.commons); if (media.image) { media.imageSource='Wikimedia Commons'; media.imageAttribution='Wikimedia Commons'; } } if (!media.image) { var commonsMedia = await fetchCommonsNamedImage(place); if (commonsMedia) Object.assign(media, commonsMedia); } if (!media.image) { var namedMedia = await fetchNamedPlaceThumbnail(place); if (namedMedia) Object.assign(media, namedMedia); } if (media.image && !media.imageSource) media.imageSource = place.wikidata ? 'Wikidata / Wikimedia Commons' : 'OpenStreetMap'; return media; })(); if (cacheKey) { while (placeMediaCache.size >= placeMediaCacheLimit) placeMediaCache.delete(placeMediaCache.keys().next().value); placeMediaCache.set(cacheKey, mediaRequest); } Object.assign(place, await mediaRequest); return place; }
  function gpsMapsUrl(place, lat, lon) { return googleMapsUrl([place && place.name, place && place.address, (Number.isFinite(osmCoordinate(place?.lat,90))?osmCoordinate(place.lat,90):lat) + ',' + (Number.isFinite(osmCoordinate(place?.lon,180))?osmCoordinate(place.lon,180):lon)].filter(Boolean).join(', ')); }
  function resultFallbackHtml(place) { var category=categoryByKey[place.type]||{},label=category.quickHe||category.he||place.category||'מקום';return '<span class="tm-place-card__fallback"><i class="fa-solid '+escapeHtml(category.icon||'fa-location-dot')+'" aria-hidden="true"></i><b>'+escapeHtml(label)+'</b></span>'; }
  function resultMediaHtml(place) { return '<div class="nearby-result-media tm-place-card__media' + (place.image ? '' : ' is-fallback') + '" data-nearby-result-media>' + (place.image ? '<img src="' + escapeHtml(place.image) + '" alt="תמונה של ' + escapeHtml(place.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : resultFallbackHtml(place)) + '</div>'; }
  function gpsResultHtml(place, origin, accuracy, index) { var mapUrl = gpsMapsUrl(place, origin.lat, origin.lon), osmUrl = 'https://www.openstreetmap.org/?mlat=' + place.lat + '&mlon=' + place.lon + '#map=19/' + place.lat + '/' + place.lon, distanceText = Math.round(place.distance) + ' מ׳', official = safeExternalUrl(place.website); return '<article class="nearby-result gps-place-result" data-gps-candidate="' + index + '"' + placeDataAttributes(place) + ' data-gps-accuracy="' + Math.round(accuracy) + '">' + resultMediaHtml(place) + '<div><span class="nearby-type">' + escapeHtml(place.category) + ' · OpenStreetMap</span><h3>' + escapeHtml(place.name) + '</h3><p>' + escapeHtml(place.address || place.description) + '</p><small class="gps-place-quality">מרחק משוער: ' + distanceText + ' · דיוק GPS: כ־' + Math.round(accuracy) + ' מ׳</small><div class="nearby-links">' + (official ? '<a href="' + escapeHtml(official) + '" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> אתר</a>' : '') + (place.wikipedia ? '<a href="' + escapeHtml(place.wikipedia) + '" target="_blank" rel="noopener"><i class="fa-brands fa-wikipedia-w"></i> Wikipedia</a>' : '') + '<a class="google-rating-link" href="' + escapeHtml(mapUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> ניווט</a><a href="' + escapeHtml(osmUrl) + '" target="_blank" rel="noopener">מקור</a></div></div><span class="nearby-distance">' + distanceText + '</span></article>'; }
  function gpsFallbackHtml(reverse, lat, lon, accuracy) { var address = reverseAddress(reverse), mapUrl = googleMapsUrl(lat + ',' + lon), fallbackPlace = { name:'המיקום הנוכחי שלי',type:'other',image:'' }; return '<article class="nearby-result gps-place-result gps-place-fallback" data-gps-fallback data-place-lat="' + lat + '" data-place-lon="' + lon + '" data-place-name="המיקום הנוכחי שלי" data-place-category="מיקום GPS" data-place-address="' + escapeHtml(address) + '" data-place-source="GPS / Nominatim" data-gps-accuracy="' + Math.round(accuracy) + '">' + resultMediaHtml(fallbackPlace) + '<div><span class="nearby-type">מיקום GPS</span><h3>לא זוהה מקום חד־משמעי</h3><p>' + escapeHtml(address || 'אפשר לשמור את הנקודה המדויקת ולתת לה שם.') + '</p><label class="gps-place-name">שם המקום<input type="text" value="המיקום הנוכחי שלי" maxlength="120" data-gps-place-name></label><small class="gps-place-quality">דיוק GPS: כ־' + Math.round(accuracy) + ' מ׳</small><div class="nearby-links"><a class="google-rating-link" href="' + escapeHtml(mapUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> פתיחה במפה</a></div></div></article>'; }
  async function identifyGpsPlace(position, status, results) { var lat = Number(position.coords.latitude), lon = Number(position.coords.longitude), accuracy = Math.max(1, Number(position.coords.accuracy || 0)), reverse = null, candidates = [], warnings = []; status.textContent = 'המיקום התקבל. מזהה את המקום המדויק…'; var settled = await Promise.allSettled([reverseGeocode(lat, lon), precisePoiSearch(lat, lon, accuracy)]); if (settled[0].status === 'fulfilled') reverse = settled[0].value; else warnings.push(settled[0].reason); if (settled[1].status === 'fulfilled') candidates = settled[1].value; else warnings.push(settled[1].reason); candidates = await Promise.all(candidates.map(enrichWikidata)); var origin = { lat: lat, lon: lon }; results.innerHTML = '<div class="gps-place-heading"><div><span>זיהוי לפי המיקום הנוכחי</span><h3>' + (candidates.length === 1 ? 'המקום הסביר ביותר' : candidates.length ? 'בחרו את המקום המתאים' : 'שמירת נקודת GPS') + '</h3></div><small>המיקום נשמר רק לאחר אישור מפורש.</small></div>' + candidates.map(function (place, index) { return gpsResultHtml(place, origin, accuracy, index); }).join('') + gpsFallbackHtml(reverse, lat, lon, accuracy); results.dispatchEvent(new CustomEvent('travelmate:nearby-results-rendered',{bubbles:true})); status.classList.toggle('is-warning', accuracy > 80); status.textContent = (accuracy > 80 ? 'דיוק המיקום נמוך יחסית (כ־' + Math.round(accuracy) + ' מ׳). כדאי לבדוק את המועמדים לפני ההוספה.' : candidates.length ? 'נמצאו ' + candidates.length + ' מקומות אפשריים בטווח המדויק.' : 'לא נמצא POI חד־משמעי, אבל אפשר לשמור את נקודת ה־GPS.') + (warnings.length ? ' מקור מידע אחד לא היה זמין.' : ''); window.dispatchEvent(new CustomEvent('travelmate:gps-results-rendered', { detail: { candidates: candidates.length, accuracy: accuracy } })); }

  function requestGpsConsent(panel, options = {}) {
    const {onceOnly = false, signal, status} = options;
    if (signal?.aborted) return Promise.resolve('denied');
    return new Promise(function (resolve) {
      try {
        if (!onceOnly && sessionStorage.getItem('travelmate-gps-consent-mode') === 'session') {
          resolve('session');
          return;
        }
      } catch (error) {}
      panel.querySelector('[data-gps-consent]')?.dispatchEvent(new Event('nearby:cancel-gps-consent'));
      var card = document.createElement('section');
      card.className = 'gps-consent-card';
      card.dataset.gpsConsent = '';
      card.innerHTML = '<i class="fa-solid fa-location-dot"></i><div><strong>איך לאפשר שימוש במיקום?</strong><p>TravelMate משתמשת במיקום רק לאחר בקשה מפורשת, לחיפוש מקומות קרובים ולחישוב מסלול באמצעות שירותי OpenStreetMap. אין מעקב ברקע. לאחר הבחירה ייתכן שיופיע גם חלון ההרשאה של Android, iPhone או הדפדפן.</p><span><button type="button" data-gps-once>אישור חד־פעמי</button><button type="button" data-gps-session>אישור רק בזמן השימוש באפליקציה</button><button type="button" data-gps-deny>סירוב</button></span></div>';
      (status || panel.querySelector('[data-nearby-status]')).insertAdjacentElement('afterend', card);
      function abort() { finish('denied'); }
      function finish(value) {
        if (card.isConnected===false && !signal?.aborted) value = 'denied';
        signal?.removeEventListener('abort', abort);
        card.remove();
        if (value === 'session') try { sessionStorage.setItem('travelmate-gps-consent-mode', 'session'); } catch (error) {}
        resolve(value);
      }
      const once=card.querySelector('[data-gps-once]');
      once.addEventListener('click', function (event) {
        if (!onceOnly || event.isTrusted) finish('once');
      });
      const session=card.querySelector('[data-gps-session]');
      if (onceOnly) session.remove();
      else session.addEventListener('click', function () { finish('session'); });
      card.querySelector('[data-gps-deny]').addEventListener('click', abort);
      card.addEventListener('nearby:cancel-gps-consent', abort, {once:true});
      signal?.addEventListener('abort', abort, {once:true});
      if (onceOnly) {
        once.focus({preventScroll:true});
        once.scrollIntoView({block:'center',behavior:'instant'});
      }
    });
  }

  function enableRtlText(MapLibre,signal) {
    const status=MapLibre.getRTLTextPluginStatus?.();
    if(!MapLibre.setRTLTextPlugin)return Promise.reject(new Error('RTL_PLUGIN_UNSUPPORTED'));
    if(status==='loaded')return Promise.resolve(MapLibre);
    return new Promise(function(resolve,reject){
      let timer,finished=false;
      function finish(error){
        if(finished)return;
        finished=true;
        clearTimeout(timer);
        signal?.removeEventListener('abort',cancel);
        if(error)reject(error);else resolve(MapLibre);
      }
      function cancel(){finish(new Error('MAP_CANCELED'));}
      if(signal?.aborted){cancel();return;}
      signal?.addEventListener('abort',cancel,{once:true});
      // MapLibre owns the shared plugin. Stop this view's wait without unloading another view's renderer.
      function check(){
        if(finished)return;
        try {
          const current=MapLibre.getRTLTextPluginStatus?.();
          if(current==='loaded'){finish();return;}
          if(current==='error'||Date.now()-started>10000){finish(new Error('RTL_PLUGIN_FAILED:'+current));return;}
          timer=setTimeout(check,80);
        }catch(error){finish(error);}
      }
      let started;
      try{
        const load=status==='loading'?undefined:MapLibre.setRTLTextPlugin(rtlPluginUrl,false);
        Promise.resolve(load).then(()=>{if(!finished){started=Date.now();check();}},finish);
      }catch(error){finish(error);}
    });
  }
  function loadMapLibrary(signal) {
    if (mapLibraryPromise) return mapLibraryPromise;
    const pending = new Promise(function (resolve, reject) {
      function authorizeRtl(){
        if(signal?.aborted)throw new Error('MAP_CANCELED');
        return enableRtlText(window.maplibregl,signal);
      }
      if (window.maplibregl) {
        Promise.resolve().then(authorizeRtl).then(resolve, reject);
        return;
      }
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.css';
      var script = document.createElement('script');
      script.src = 'https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.js';
      function finish() {
        clearTimeout(timer);
        signal?.removeEventListener('abort',fail);
        script.onload = script.onerror = null;
      }
      function fail() {
        finish();
        script.remove();
        css.remove();
        reject(new Error('לא הצלחנו לטעון את המפה. בדוק את החיבור לאינטרנט ונסה שוב.'));
      }
      var timer = setTimeout(fail, 12000);
      script.onload = function () {
        finish();
        Promise.resolve().then(authorizeRtl).then(resolve, reject);
      };
      script.onerror = fail;
      signal?.addEventListener('abort',fail,{once:true});
      document.head.appendChild(css);
      document.head.appendChild(script);
    }).catch(function (error) {
      if(mapLibraryPromise===pending)mapLibraryPromise = null;
      throw error;
    });
    mapLibraryPromise=pending;
    return pending;
  }
  function keepHebrewOrEnglishLabels(map) { var localizedName = ['coalesce', ['get', 'name:he'], ['get', 'name'], ['get', 'name:ar'], ['get', 'name:nonlatin'], ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], '']; map.getStyle().layers.forEach(function (layer) { if (layer.type === 'symbol' && layer.layout && layer.layout['text-field'] && !/^highway-shield|road_shield/.test(layer.id)) { try { map.setLayoutProperty(layer.id, 'text-field', localizedName); } catch (error) {} } }); }

  async function wikipediaPlaces(language, lat, lon, radius, searchSignal) {
    var params = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'geosearch', ggsprimary: 'all', ggsnamespace: '0', ggsradius: String(Math.min(Number(radius), 10000)), ggslimit: '15', ggscoord: lat + '|' + lon, prop: 'coordinates|pageimages|description|info|pageprops', ppprop: 'wikibase_item', inprop: 'url', piprop: 'thumbnail', pithumbsize: '360', redirects: '1' });
    try { var response = await fetchWithTimeout('https://' + language + '.wikipedia.org/w/api.php?' + params, {}, 10000, searchSignal); if (!response.ok) return []; var data = await response.json(); return Object.values((data.query && data.query.pages) || {}).map(function (page) { var point = page.coordinates && page.coordinates[0]; if (!point) return null; return { id:'wikipedia:'+language+':'+page.pageid,name: page.title, lat: point.lat, lon: point.lon, type: 'attractions',category:'attraction', distance: distance(lat, lon, point.lat, point.lon), description: page.description || 'מידע נוסף מוויקיפדיה', image: page.thumbnail && page.thumbnail.source, imageSource: page.thumbnail && page.thumbnail.source ? 'Wikipedia' : '', imageAttribution: page.thumbnail && page.thumbnail.source ? 'Wikipedia / Wikimedia Commons' : '', wikidata:page.pageprops && page.pageprops.wikibase_item || '', wikipedia:page.fullurl,source: 'Wikipedia', address: '' }; }).filter(Boolean); } catch (error) { if(isAbortError(error))throw error;return []; }
  }

  async function wikipediaGroupsWithinBudget(lat, lon, radius, searchSignal, budgetMs) {
    var controller = new AbortController();
    var timer;
    var abortFromSearch = function () { controller.abort(); };
    if (searchSignal) {
      if (searchSignal.aborted) controller.abort();
      else searchSignal.addEventListener('abort', abortFromSearch, { once: true });
    }
    try {
      return await Promise.race([
        Promise.all([wikipediaPlaces('he', lat, lon, radius, controller.signal), wikipediaPlaces('en', lat, lon, radius, controller.signal)]),
        new Promise(function (resolve) {
          timer = setTimeout(function () {
            resolve([[], []]);
            controller.abort();
          }, budgetMs || 1800);
        })
      ]);
    } finally {
      clearTimeout(timer);
      if (searchSignal) searchSignal.removeEventListener('abort', abortFromSearch);
    }
  }

  function addressFromTags(tags) { var street = tags['addr:street:he'] || tags['addr:street'] || tags['addr:street:en'] || ''; return [street, tags['addr:housenumber'], tags['addr:city:he'] || tags['addr:city'] || tags['addr:city:en']].filter(Boolean).join(' '); }
  function detailsFromTags(tags) { var details = [], address = addressFromTags(tags); if (address) details.push(address); if (tags.opening_hours) details.push('שעות: ' + tags.opening_hours); if (tags.cuisine) details.push('סגנון: ' + tags.cuisine.replace(/;/g, ', ')); if (tags.phone || tags['contact:phone']) details.push('טלפון: ' + (tags.phone || tags['contact:phone'])); if (/yes|only/i.test(tags['diet:kosher'] || '') || /kosher/i.test(tags.cuisine || '')) details.push('מסומן ככשר ב־OpenStreetMap — מומלץ לבדוק תעודה עדכנית'); return details.join(' · ') || 'פרטי המקום, מיקום מדויק וקישורים למידע נוסף'; }
  function googleMapsUrl(query) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query); }
  function osmCoordinate(value, limit) { if ((typeof value!=='number'&&typeof value!=='string') || (typeof value==='string'&&!value.trim()))return NaN; var n=Number(value); return Number.isFinite(n)&&Math.abs(n)<=limit?n:NaN; }
  function placeFromOsm(item, origin) { var tags=item.tags||{},lat=osmCoordinate(item.lat??item.center?.lat,90),lon=osmCoordinate(item.lon??item.center?.lon,180),name=tags['name:he']||tags.name||tags['name:en']||tags['brand:en']||tags.brand; if(!name||!Number.isFinite(lat)||!Number.isFinite(lon))return null; return { id:osmId(item),name:name,localName:tags.name||'',englishName:tags['name:en']||'',officialName:tags.official_name||'',lat:lat,lon:lon,type:categoryFor(tags),category:poiCategory(tags),distance:origin?distance(origin.lat,origin.lon,lat,lon):0,description:detailsFromTags(tags),address:addressFromTags(tags),website:safeExternalUrl(tags.website||tags['contact:website']),phone:tags.phone||tags['contact:phone']||'',image:safeImageUrl(tags.image),commons:tags.wikimedia_commons||'',wikidata:tags.wikidata||'',wikipedia:wikipediaUrl(tags),source:'OpenStreetMap',openingHours:tags.opening_hours||'',isKosher:/yes|only/i.test(tags['diet:kosher']||'')||/kosher/i.test(tags.cuisine||'')}; }
  function placeAliases(place) { return (place.aliases || []).concat([place.name,place.localName,place.englishName,place.officialName]).filter(Boolean).map(normalizePlaceName); }
  function canonicalPlaceId(place) {
    if (/^osm:(node|way|relation):\d+$/.test(place.id || '')) return place.id;
    if (/^Q\d+$/.test(place.wikidata || '')) return 'wikidata:'+place.wikidata;
    if (place.id) return place.id;
    return 'geo:'+Number(place.lat).toFixed(5)+','+Number(place.lon).toFixed(5)+':'+normalizePlaceName(place.category||place.type)+':'+normalizePlaceName(place.name);
  }
  function samePhysicalPlace(first, second) {
    if (first.id && first.id === second.id) return true;
    if (first.wikidata && first.wikidata === second.wikidata) return true;
    // Two distinct OSM objects may be adjacent businesses; names and proximity cannot merge them.
    if (/^osm:/.test(first.id || '') && /^osm:/.test(second.id || '')) return false;
    if (first.id && second.id && first.source === second.source) return false;
    if (!Number.isFinite(Number(first.lat)) || !Number.isFinite(Number(first.lon)) || !Number.isFinite(Number(second.lat)) || !Number.isFinite(Number(second.lon))) return false;
    if (distance(first.lat,first.lon,second.lat,second.lon) > 30) return false;
    if (first.type !== second.type && first.category !== second.category) return false;
    var aliases = new Set(placeAliases(first));
    return placeAliases(second).some(function (alias) { return aliases.has(alias); });
  }
  function mergePhysicalPlaces(first, second) {
    var preferred = /^osm:/.test(second.id || '') && !/^osm:/.test(first.id || '') ? second : first;
    var other = preferred === first ? second : first;
    var merged = Object.assign({},preferred);
    ['localName','englishName','officialName','wikidata','wikipedia','website','phone','image','imageSource','imageAttribution','commons','address'].forEach(function (key) { if (!merged[key] && other[key]) merged[key] = other[key]; });
    merged.aliases = Array.from(new Set((first.aliases || []).concat(second.aliases || [],placeAliases(first),placeAliases(second))));
    merged.nameAliases = Array.from(new Set((first.nameAliases || []).concat(second.nameAliases || [],[first.name,second.name]).filter(Boolean)));
    merged.providerIds = Array.from(new Set((first.providerIds || []).concat(second.providerIds || []).filter(Boolean)));
    merged.distance = Math.min(Number(first.distance) || 0,Number(second.distance) || 0);
    return merged;
  }
  function canonicalPlaces(candidates) {
    var places=[];
    candidates.forEach(function (source) {
      var candidate=Object.assign({},source,{id:canonicalPlaceId(source),providerIds:[source.id].filter(Boolean),nameAliases:[source.name,source.localName,source.englishName,source.officialName].filter(Boolean)});
      var index=places.findIndex(function (existing) { return samePhysicalPlace(existing,candidate); });
      if (index < 0) places.push(candidate);
      else places[index]=mergePhysicalPlaces(places[index],candidate);
    });
    return places;
  }
  function prepareResultDetails(results) {
    results.querySelectorAll('.nearby-result[data-place-id]').forEach(function (card) {
      card.removeAttribute('role');
      card.removeAttribute('tabindex');
      card.removeAttribute('aria-label');
      var heading=card.querySelector('h3');
      if (!heading || card.querySelector('[data-nearby-details]')) return;
      var button=document.createElement('button');
      button.type='button';
      button.className='nearby-open-details';
      button.dataset.nearbyDetails='';
      button.setAttribute('aria-label','פתיחת פרטי '+(card.dataset.placeName || heading.textContent.trim())+' במפה');
      button.innerHTML='<i class="fa-solid fa-location-dot" aria-hidden="true"></i> פרטי המקום במפה';
      heading.insertAdjacentElement('afterend',button);
    });
  }
  function placeDataAttributes(place) { return ' data-place-id="'+escapeHtml(place.id)+'" data-place-name="'+escapeHtml(place.name)+'" data-place-category="'+escapeHtml(place.category)+'" data-place-address="'+escapeHtml(place.address)+'" data-place-lat="'+Number(place.lat)+'" data-place-lon="'+Number(place.lon)+'" data-place-source="'+escapeHtml(place.source)+'" data-place-phone="'+escapeHtml(place.phone)+'" data-place-wikidata="'+escapeHtml(place.wikidata)+'" data-place-wikipedia="'+escapeHtml(place.wikipedia)+'" data-place-commons="'+escapeHtml(place.commons||'')+'" data-place-image="'+escapeHtml(place.image)+'" data-place-image-source="'+escapeHtml(place.imageSource||'')+'" data-place-image-attribution="'+escapeHtml(place.imageAttribution||'')+'" data-place-opening-hours="'+escapeHtml(place.openingHours||'')+'"'; }
  function resultToolsHtml(count) { return '<div class="nearby-result-tools"><label><span>סינון תוצאות</span><select data-nearby-result-filter><option value="all">הכול</option><option value="near">עד קילומטר</option><option value="website">עם אתר רשמי</option><option value="kosher">מסומן ככשר</option><option value="image">עם תמונה</option></select></label><label><span>סידור לפי</span><select data-nearby-result-sort><option value="distance">הקרובים ביותר</option><option value="info">הכי הרבה מידע</option><option value="name">שם המקום</option></select></label><strong data-nearby-visible-count>' + count + ' תוצאות</strong></div><div class="nearby-filter-empty" data-nearby-filter-empty hidden>אין תוצאות שמתאימות לסינון שבחרת. אפשר לבחור סינון אחר.</div>'; }
  function wireResultTools(results) {
    var filter = results.querySelector('[data-nearby-result-filter]'), sort = results.querySelector('[data-nearby-result-sort]'), count = results.querySelector('[data-nearby-visible-count]'), empty = results.querySelector('[data-nearby-filter-empty]');
    if (!filter || !sort) return;
    function apply() {
      var cards = [].slice.call(results.querySelectorAll('.nearby-result'));
      var originalOrder = cards.slice();
      cards.sort(function (first, second) {
        if (sort.value === 'name') return first.dataset.resultName.localeCompare(second.dataset.resultName, 'he');
        if (sort.value === 'info') return Number(second.dataset.info) - Number(first.dataset.info) || Number(first.dataset.distance) - Number(second.dataset.distance);
        return Number(first.dataset.distance) - Number(second.dataset.distance);
      });
      if (cards.some(function (card, index) { return card !== originalOrder[index]; })) {
        var ordered = document.createDocumentFragment();
        cards.forEach(function (card) { ordered.appendChild(card); });
        results.appendChild(ordered);
      }
      var visible = 0;
      cards.forEach(function (card) {
        var show = filter.value === 'all' || filter.value === 'near' && Number(card.dataset.distance) <= 1000 || filter.value === 'website' && card.dataset.hasSite === '1' || filter.value === 'kosher' && card.dataset.kosher === '1' || filter.value === 'image' && card.dataset.hasImage === '1';
        if (card.hidden === show) card.hidden = !show;
        if (show) visible += 1;
      });
      count.textContent = visible + (visible === 1 ? ' תוצאה' : ' תוצאות');
      empty.hidden = visible !== 0;
    }
    filter.addEventListener('change', apply); sort.addEventListener('change', apply); apply();
  }

  function wireResultImages(results, places) {
    var byId = {}; places.forEach(function (place) { byId[place.id] = place; });
    function showFallback(media, place, card) { media.classList.add('is-fallback'); media.classList.remove('is-loading'); media.innerHTML = resultFallbackHtml(place); card.dataset.hasImage = '0'; card.classList.remove('has-image'); }
    function load(card) {
      var place = byId[card.dataset.placeId], media = card.querySelector('[data-nearby-result-media]');
      if (!place || !media || media.dataset.loaded === '1') return;
      media.dataset.loaded = '1';
      if (place.image) { var existingImage = media.querySelector('img'); if (existingImage) existingImage.addEventListener('error', function () { showFallback(media, place, card); }, { once:true }); return; }
      media.classList.add('is-loading');
      enrichWikidata(place).then(function () {
        media.classList.remove('is-loading');
        if (!place.image) return;
        var image = document.createElement('img');
        image.alt = 'תמונה של ' + place.name;
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('load', function () { media.replaceChildren(image); media.classList.remove('is-fallback'); card.dataset.hasImage = '1'; card.dataset.placeImage = place.image; card.dataset.placeImageSource = place.imageSource || ''; card.dataset.placeImageAttribution = place.imageAttribution || ''; card.classList.add('has-image'); });
        image.addEventListener('error', function () { showFallback(media, place, card); });
        image.src = place.image;
      });
    }
    var cards = [].slice.call(results.querySelectorAll('.nearby-result[data-place-id]'));
    cards.forEach(function (card) { card.classList.add('tm-place-card'); var content = card.querySelector(':scope > div:not([data-nearby-result-media])'); if (content) content.classList.add('tm-place-card__content'); });
    cards.slice(0, 6).forEach(load);
    if (!('IntersectionObserver' in window)) { cards.slice(6, 12).forEach(load); return; }
    var observer = new IntersectionObserver(function (entries) { entries.forEach(function (entry) { if (!entry.isIntersecting) return; observer.unobserve(entry.target); load(entry.target); }); }, { rootMargin:'240px 0px' });
    cards.slice(6).forEach(function (card) { observer.observe(card); });
  }

  function renderPlaces(data, wikiPlaces, lat, lon, status, results, accuracy, warnings, searchTerm, category, destinationName, deferEnhance) {
    var osmPlaces = (data.elements || []).map(function (item) { return placeFromOsm(item,{lat:lat,lon:lon}); }).filter(Boolean);
    var places = canonicalPlaces(wikiPlaces.concat(osmPlaces)).sort(function (placeA, placeB) { return placeA.distance - placeB.distance; }).slice(0, 100);
    var fitService=window.TravelMatePersonalizedSuggestions,fitContext=personalizationFor(results);if(fitService&&fitService.rankPlaces&&fitContext)places=fitService.rankPlaces(places,fitContext,true);
    var displayTerm = searchTerm || (categoryByKey[category]&&categoryByKey[category].he) || 'מקומות מומלצים';
    var broadGoogleQuery = displayTerm + ' ' + (destinationName || '') + ' ' + lat + ',' + lon;
    var googleSummary = '<div class="nearby-google-summary"><div><i class="fa-brands fa-google"></i><span><strong>ציונים וביקורות עדכניים</strong><small>פתח את כל תוצאות “' + escapeHtml(displayTerm) + '” ב־Google Maps</small></span></div><a href="' + googleMapsUrl(broadGoogleQuery) + '" target="_blank" rel="noopener">פתיחה ב־Google Maps</a></div>';
    status.classList.toggle('is-error', !places.length && warnings.length > 0);
    status.textContent = !places.length ? (warnings.length ? (navigator.onLine === false ? 'אין חיבור לרשת. אפשר לעיין במקומות שנשמרו ולנסות שוב כשהחיבור יחזור.' : 'לא הצלחנו לטעון מקומות כרגע. אפשר לנסות שוב או לבחור אזור אחר.') : 'לא נמצאו מקומות באזור הזה. נסו קטגוריה אחרת או הגדילו את הרדיוס.') : (places.length === 1 ? 'נמצא מקום אחד בסביבת האזור שבחרת.' : 'נמצאו ' + places.length + ' מקומות בסביבת האזור שבחרת.') + (wikiPlaces.length ? ' חלק מהתוצאות כוללות תמונה ומידע מוויקיפדיה.' : '') + (warnings.length ? ' מקור מידע אחד לא היה זמין, אך מוצגות תוצאות מהמקורות האחרים.' : '') + (accuracy ? ' דיוק המיקום: כ־' + Math.round(accuracy) + ' מטר.' : '');
    if (!places.length) { results.innerHTML = googleSummary + '<div class="nearby-empty"><strong>'+ (warnings.length?'לא הצלחנו לטעון תוצאות מהמאגר הפתוח.':'לא נמצאו מקומות במאגר הפתוח באזור שנבחר.') +'</strong><span>אפשר לנסות אזור רחב יותר במפה או לפתוח את החיפוש המלא ב־Google Maps, כולל ציונים וביקורות.</span></div>'; return; }
    results.innerHTML = googleSummary + resultToolsHtml(places.length) + places.map(function (place) { var distanceText = place.distance < 1000 ? Math.round(place.distance) + ' מ׳' : (place.distance / 1000).toFixed(1) + ' ק״מ', preciseQuery = [place.name, place.address, place.lat + ',' + place.lon].filter(Boolean).join(', '), googleMaps = googleMapsUrl(preciseQuery), osm = 'https://www.openstreetmap.org/?mlat=' + place.lat + '&mlon=' + place.lon + '#map=17/' + place.lat + '/' + place.lon, officialUrl = safeExternalUrl(place.website||place.url), infoScore = (place.image ? 2 : 0) + (officialUrl ? 2 : 0) + (place.address ? 1 : 0); return '<article class="nearby-result' + (place.image ? ' has-image' : '') + '" tabindex="0" role="button" aria-label="' + escapeHtml('פתיחת פרטי ' + place.name) + '"'+placeDataAttributes(place)+' data-distance="' + Math.round(place.distance) + '" data-result-name="' + escapeHtml(place.name.toLowerCase()) + '" data-has-site="' + (officialUrl ? '1' : '0') + '" data-has-image="' + (place.image ? '1' : '0') + '" data-kosher="' + (place.isKosher ? '1' : '0') + '" data-info="' + infoScore + '">' + resultMediaHtml(place) + '<div><span class="nearby-type">' + (labels[place.type]||labels.other) + ' · ' + place.source + '</span>' + personalFitHtml(place,category,results) + '<h3 dir="auto">' + escapeHtml(place.name) + '</h3><p dir="auto">' + escapeHtml(place.description) + '</p><div class="nearby-links">' + (officialUrl ? '<a href="' + escapeHtml(officialUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> אתר</a>' : '') + (place.wikipedia?'<a href="'+escapeHtml(place.wikipedia)+'" target="_blank" rel="noopener">Wikipedia</a>':'') + '<a class="google-rating-link" href="' + googleMaps + '" target="_blank" rel="noopener"><i class="fa-brands fa-google"></i> Google Maps</a><a href="' + osm + '" target="_blank" rel="noopener">מקור</a><button type="button" data-nearby-share><i class="fa-solid fa-share-nodes"></i> שיתוף</button></div></div><span class="nearby-distance">' + distanceText + '</span></article>'; }).join('');
    prepareResultDetails(results);
    wireResultTools(results);
    wireResultImages(results, places);
    if(!deferEnhance)results.dispatchEvent(new CustomEvent('travelmate:nearby-results-rendered',{bubbles:true}));
    return places;
  }

  async function applyContextualResults(results, places, request, searchSignal, scopeCurrent) {
    var helper=window.TravelMateTripContext,opening=window.TravelMateOpeningHours,routing=window.TravelMateRouting,origin={lat:request.lat,lon:request.lon},next=request.nextFixedActivity&&request.nextFixedActivity.record,available=request.timeFit===false?null:request.availableMinutes,moodLabel=contextualMoodLabels[request.mood]||'',requested=new Date(request.requestedAt);
    function estimateTravelMinutes(from,to){
      if (!helper?.estimateTravelMinutes || !helper.nearbyDestination) return null;
      return helper.estimateTravelMinutes(from,helper.nearbyDestination(to));
    }
    var preliminary=(places||[]).map(function(place){
      return {place:place,outbound:estimateTravelMinutes(origin,place),onward:next?estimateTravelMinutes(place,next):null};
    });
    var points=[origin].concat(preliminary.slice(0,6).map(function(item){return item.place})),nextPoint=next&&helper&&helper.coordinates?helper.coordinates(next):null;if(nextPoint)points.push(next);
    var connection=navigator.connection||navigator.mozConnection||navigator.webkitConnection||null,canLiveRoute=navigator.onLine!==false&&!(connection&&connection.saveData)&&!(connection&&/^(slow-2g|2g)$/i.test(String(connection.effectiveType||''))),liveMatrix=null;
    if((searchSignal&&searchSignal.aborted)||(scopeCurrent&&!scopeCurrent()))return places;
    function paintGuidance(){
    function timedLeg(leg) {
      var minutes = leg && leg.minutes;
      if (typeof minutes !== 'number' && (typeof minutes !== 'string' || !minutes.trim())) return null;
      return Number.isFinite(Number(minutes)) && Number(minutes) >= 0 ? leg : null;
    }
    function liveLeg(first,second){return timedLeg(liveMatrix&&liveMatrix.leg?liveMatrix.leg(first,second):null)}
    var ids={},green=0,yellow=0,red=0,assessed=preliminary.map(function(seed){
      var outbound=liveLeg(origin,seed.place)||timedLeg(seed.outbound),onward=next?(liveLeg(seed.place,next)||timedLeg(seed.onward)):null,openingStatus=opening&&seed.place.openingHours&&outbound?opening.statusAtMinutes(seed.place.openingHours,requested,Number(outbound.minutes||0)):{state:'unknown'};
      var fit=helper.classifyNearbyTimeFit({availableMinutes:available,outboundMinutes:outbound&&outbound.minutes,onwardMinutes:next?onward&&onward.minutes:0,travelKnown:Boolean(outbound&&(!next||onward)),openingState:openingStatus.state});
      if(fit.status==='green')green++;else if(fit.status==='yellow')yellow++;else red++;
      var item={place:seed.place,outbound:outbound,onward:onward,opening:openingStatus,fit:fit,live:Boolean(outbound&&outbound.source==='live'&&(!next||onward&&onward.source==='live'))};ids[seed.place.id]=item;return item;
    });
    var allLive=assessed.length>0&&assessed.every(function(item){return item.live});results.dataset.contextualRouting=allLive?'live':'estimate';results.dataset.contextualGreenCount=String(green);results.dataset.contextualYellowCount=String(yellow);results.dataset.contextualRedCount=String(red);
    [].slice.call(results.querySelectorAll('.nearby-result[data-place-id]')).forEach(function(card){
      var item=ids[card.dataset.placeId];if(!item)return;
      var old=card.querySelector('.contextual-nearby__reason');if(old)old.remove();
      var reason=document.createElement('p'),label=item.fit.status==='green'?'מתאים עכשיו':item.fit.status==='yellow'?'זמן צפוף או לא מאומת':'לא מתאים עכשיו',travelText=item.outbound?' · '+(item.outbound.source==='live'?'הגעה במסלול חי כ־':'הגעה משוערת כ־')+item.outbound.minutes+' דק׳':' · זמן הגעה לא אומת',openingText=item.opening.state==='closed'?' · סגור בזמן ההגעה לפי OpenStreetMap':item.opening.state==='open'?' · פתוח בזמן ההגעה לפי OpenStreetMap':' · שעות פתיחה לא אומתו';
      reason.className='contextual-nearby__reason';reason.textContent=label+travelText+(item.onward?' · המשך כ־'+item.onward.minutes+' דק׳':'')+openingText+(item.fit.usableMinutes!==null?' · כ־'+Math.floor(item.fit.usableMinutes)+' דק׳ לביקור':item.fit.constrained?' · זמן הביקור לא אומת בחלון של '+Math.round(Number(available))+' דק׳':' · ללא מגבלת זמן קבועה')+(moodLabel?' · העדפת „'+moodLabel+'”':'')+'. הכוונה בלבד; אפשר לבחור בכל מקום.';
      card.dataset.contextualNearby='true';card.dataset.contextualTimeFit=item.fit.status;card.dataset.contextualRouting=item.live?'live':'estimate';
      var arrival = item.outbound ? requested.getHours()*60 + requested.getMinutes() + Number(item.outbound.minutes) : NaN;
      var rounded = Math.ceil(arrival/15)*15;
      if (rounded < 1440) card.dataset.contextualSuggestedTime = helper.clockTime(rounded);
      else delete card.dataset.contextualSuggestedTime;
      var content=card.querySelector('.tm-place-card__content')||card.querySelector('div');if(content)content.appendChild(reason);
    });
    var route=request.miniRoute&&helper&&helper.buildMiniRoute?helper.buildMiniRoute(assessed.filter(function(item){return item.fit.status==='green'}).map(function(item){return item.place}),request,liveMatrix&&liveMatrix.leg?liveLeg:null):null;
    renderContextualMiniRoute(results,route,request);
    }
    // Keep the unscoped results usable while the route is pending. Only publish trip details after validation.
    if (!scopeCurrent) paintGuidance();
    if(canLiveRoute&&routing&&routing.matrix&&points.length>1){try{liveMatrix=await routing.matrix(points,{mode:'walk',signal:searchSignal})}catch(error){if(error&&error.name==='AbortError')throw error}}
    if((searchSignal&&searchSignal.aborted)||(scopeCurrent&&!scopeCurrent()))return places;
    if(scopeCurrent || liveMatrix)paintGuidance();
    return places;
  }

  function renderContextualMiniRoute(results,route,request){
    var previous=results.querySelector('[data-contextual-mini-route-result]');if(previous)previous.remove();results.removeAttribute('data-contextual-mini-route-ready');if(!request||!request.miniRoute)return;
    var section=document.createElement('section');section.className='contextual-mini-route';section.dataset.contextualMiniRouteResult='';
    if(!route){section.classList.add('is-empty');section.innerHTML='<div><i class="fa-solid fa-route" aria-hidden="true"></i><span><strong>לא נמצא רצף בטוח של 2–3 תחנות</strong><small>כל המקומות עדיין מוצגים וזמינים לבחירה. אפשר להרחיב את החלון או לבחור פחות מקומות.</small></span></div>';results.dataset.contextualMiniRouteReady='false';}
    else{var next=request.nextFixedActivity&&request.nextFixedActivity.record,nextTitle=next&&(next.title||next.name)||'',items=route.stops.map(function(stop,index){var name=escapeHtml(stop.place.name||'מקום '+(index+1));return '<li><b>'+(index+1)+'</b><span><strong dir="auto">'+name+'</strong><small>כ־'+stop.travelMinutes+' דק׳ מעבר · כ־'+stop.visitMinutes+' דק׳ במקום</small></span></li>'}).join('');section.innerHTML='<header><span><i class="fa-solid fa-route" aria-hidden="true"></i><strong>מסלול קצר מוצע · '+route.stops.length+' תחנות</strong></span><b>כ־'+route.totalEstimatedMinutes+' דק׳</b></header><ol>'+items+'</ol><p>המסלול מותאם לחלון של '+Math.round(route.availableMinutes)+' דק׳'+(nextTitle?' לפני „'+escapeHtml(nextTitle)+'”':'')+'. '+(route.source==='live'?'זמני המעבר מבוססים על ניתוב הליכה חי.':'זמני המעבר הם הערכת מרחק.')+' שעות פתיחה מסומנות רק כאשר נתון OpenStreetMap ניתן לפענוח בביטחון.</p>';results.dataset.contextualMiniRouteReady='true';route.stops.forEach(function(stop,index){var card=results.querySelector('.nearby-result[data-place-id="'+CSS.escape(String(stop.place.id))+'"]');if(card)card.dataset.contextualRouteStop=String(index+1)})}
    var anchor=results.querySelector('.nearby-google-summary');if(anchor)anchor.insertAdjacentElement('afterend',section);else results.prepend(section)
  }

  var drawerSequence = 0;
  function enhanceSearchControls(panel) {
    var categorySelect = panel.querySelector('[data-nearby-category]');
    categorySelect.innerHTML = categoryRegistry.map(function(item){return '<option value="'+item.key+'">'+escapeHtml(item.he)+'</option>';}).join('');
    var modeBar=document.createElement('div');modeBar.className='nearby-mode-bar';modeBar.dataset.nearbyModes='';modeBar.innerHTML='<button type="button" class="active" data-nearby-mode="destination"><i class="fa-solid fa-city"></i> בעיר היעד</button><button type="button" data-nearby-mode="gps"><i class="fa-solid fa-location-crosshairs"></i> לידי</button><button type="button" data-nearby-mode="map"><i class="fa-solid fa-map"></i> במפה</button>';
    var quickKeys=['attractions','restaurants','hotels','supermarkets'];
    var categoryBlock=document.createElement('section');categoryBlock.className='nearby-category-selector';categoryBlock.setAttribute('aria-label','בחירת סוג מקום');
    var personalized=document.createElement('section');personalized.className='nearby-personalized';personalized.dataset.nearbyPersonalized='';personalized.hidden=true;personalized.innerHTML='<div class="nearby-personalized-head"><span><i class="fa-solid fa-sparkles" aria-hidden="true"></i><strong>בשבילך</strong></span><small data-nearby-personalized-summary></small><button type="button" data-nearby-personalized-hide>הסתר כרגע</button></div><div class="nearby-personalized-chips" data-nearby-personalized-chips aria-label="קטגוריות מותאמות אישית"></div>';
    var categorySearch=document.createElement('label');categorySearch.className='nearby-category-search';categorySearch.innerHTML='<span>חיפוש סוג מקום</span><div><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-nearby-category-search name="travelmate-category-filter" placeholder="חיפוש סוג מקום..." autocomplete="one-time-code" autocapitalize="off" spellcheck="false"></div>';
    var selectedCategory=document.createElement('div');selectedCategory.className='nearby-selected-category';selectedCategory.setAttribute('aria-live','polite');selectedCategory.innerHTML='<p><span>קטגוריות נבחרות:</span> <strong data-nearby-selected-category>הכול</strong></p><button type="button" data-nearby-clear-categories><i class="fa-solid fa-rotate-left"></i> איפוס בחירה</button>';
    var searchResults=document.createElement('div');searchResults.className='nearby-category-search-results';searchResults.dataset.nearbyCategorySearchResults='';searchResults.hidden=true;
    var chips=document.createElement('div');chips.className='nearby-category-chips';chips.setAttribute('aria-label','קטגוריות מהירות');chips.innerHTML=quickKeys.map(function(key){return categoryButton(categoryByKey[key],'');}).join('')+'<button type="button" data-nearby-more><i class="fa-solid fa-ellipsis"></i><span>עוד</span></button>';
    var drawer=document.createElement('div');drawer.className='nearby-category-drawer';drawer.hidden=true;drawer.innerHTML='<header><strong>כל הקטגוריות</strong><button type="button" data-nearby-drawer-close aria-label="סגירת קטגוריות"><i class="fa-solid fa-xmark"></i></button></header>';Object.keys(groupLabels).filter(function(group){return group!=='all';}).forEach(function(group){drawer.insertAdjacentHTML('beforeend','<section><strong>'+groupLabels[group]+'</strong><div>'+categoryRegistry.filter(function(item){return item.group===group;}).map(function(item){return '<button type="button" data-nearby-category-chip="'+item.key+'"><i class="fa-solid '+item.icon+'"></i>'+escapeHtml(item.he)+'</button>';}).join('')+'</div></section>');});drawer.insertAdjacentHTML('beforeend','<label class="nearby-kosher-filter"><input type="checkbox" data-nearby-kosher><span><strong>כשר</strong><small>סינון משני למסעדות ובתי קפה לפי סימון ב־OpenStreetMap</small></span></label>');
    var categoryHeading=document.createElement('div');categoryHeading.className='nearby-category-heading';categoryHeading.innerHTML='<strong>מה מחפשים?</strong><small>בחרו סוג מקום לפני בחירת האזור</small>';
    do { drawer.id = 'nearby-category-drawer-' + (++drawerSequence); } while (document.getElementById(drawer.id));
    var more = chips.querySelector('[data-nearby-more]');
    more.setAttribute('aria-controls',drawer.id);
    more.setAttribute('aria-expanded','false');
    categoryBlock.append(personalized,categoryHeading,categorySearch,selectedCategory,chips,searchResults,drawer);
    var locationBlock=document.createElement('section');locationBlock.className='nearby-location-selector';locationBlock.setAttribute('aria-label','בחירת אזור חיפוש');locationBlock.innerHTML='<div class="nearby-location-heading"><strong>איפה לחפש?</strong><small data-nearby-location-summary>בעיר היעד</small></div>';
    locationBlock.appendChild(modeBar);
    var intro=panel.querySelector('.place-planner-intro,.nearby-copy')||panel.firstElementChild;intro.insertAdjacentElement('afterend',categoryBlock);categoryBlock.insertAdjacentElement('afterend',locationBlock);
    var form = document.createElement('form');
    form.className = 'nearby-free-search';
    form.setAttribute('data-nearby-free-form', '');
    form.innerHTML = '<label><span>שם מקום (אופציונלי)</span><input type="search" data-nearby-place-name-input name="travelmate-place-filter" placeholder="לדוגמה: מוזיאון הלובר" autocomplete="one-time-code" autocapitalize="off" spellcheck="false"><i class="fa-solid fa-magnifying-glass nearby-header-search-icon" aria-hidden="true"></i></label>';
    var executeButton=document.createElement('button');executeButton.type='button';executeButton.className='nearby-execute-search primary';executeButton.dataset.nearbyExecuteSearch='';executeButton.innerHTML='<i class="fa-solid fa-magnifying-glass-location"></i><span>חפש מקומות בעיר היעד</span>';
    var resetResults=document.createElement('button');resetResults.type='button';resetResults.className='nearby-reset-results';resetResults.dataset.nearbyResetResults='';resetResults.innerHTML='<i class="fa-solid fa-eraser"></i> ניקוי תוצאות';resetResults.disabled=true;
    var executeActions=document.createElement('div'),hotelForm=panel.querySelector('[data-hotel-fix-form]');executeActions.className='nearby-execute-actions';executeActions.append(executeButton,resetResults);locationBlock.append(form,executeActions);if(hotelForm)panel.append(hotelForm);
    return {form:form,modeBar:modeBar,chips:chips,drawer:drawer,personalized:personalized,categoryHeading:categoryHeading,categorySearch:categorySearch.querySelector('[data-nearby-category-search]'),searchResults:searchResults,selectedCategory:selectedCategory.querySelector('[data-nearby-selected-category]'),clearCategories:selectedCategory.querySelector('[data-nearby-clear-categories]'),locationSummary:locationBlock.querySelector('[data-nearby-location-summary]'),executeButton:executeButton,resetResults:resetResults};
  }

  function consumeSmartTripCategoryHint(hint) {
    // Only the current route owner consumes stored hints. A trip id alone is not an account scope.
    var key=hint?.category;
    if(typeof key!=='string'||key==='all'||!Object.hasOwn(categoryByKey,key))return '';
    if(Object.hasOwn(hint,'savedAt')){
      var savedAt=hint.savedAt;
      if(!Number.isFinite(savedAt)||savedAt<=0||savedAt>Date.now()||Date.now()-savedAt>600000)return '';
    }
    return key;
  }

  function initNearbyPanel(panel) {
    if (!panel || panel.isConnected===false || (panel.ownerDocument && panel.ownerDocument!==document) ||
        panel.dataset.nearbyInitialized === 'true') return;
    // The category and map container can arrive before their children. Do not
    // replace fields or install listeners until the whole local surface exists.
    if (!['category','map-shell','map-button','map','map-search','map-hint','radius','status','results','search']
        .every(key=>panel.querySelector('[data-nearby-'+key+']'))) return;
    panel.dataset.nearbyInitialized = 'true';
    panel.dataset.categoryRegistryCount = String(categoryRegistry.length);
    var controls=enhanceSearchControls(panel),gpsButton=panel.querySelector('[data-nearby-search]'),mapButton=panel.querySelector('[data-nearby-map-button]'),radiusSelect=panel.querySelector('[data-nearby-radius]'),mapShell=panel.querySelector('[data-nearby-map-shell]'),mapElement=panel.querySelector('[data-nearby-map]'),mapSearch=panel.querySelector('[data-nearby-map-search]'),mapHint=panel.querySelector('[data-nearby-map-hint]'),status=panel.querySelector('[data-nearby-status]'),results=panel.querySelector('[data-nearby-results]'),resultsRegion=document.createElement('section'),freeForm=controls.form,placeNameSearchInput=freeForm.querySelector('[data-nearby-place-name-input]'),categorySelect=panel.querySelector('[data-nearby-category]'),initialCategory=categoryByKey[categorySelect.value]&&categorySelect.value!=='all'?categorySelect.value:'',selectedCategoryKeys=initialCategory?[initialCategory]:[],selectedSearchMode='destination',searchLocationContext={type:'destination',label:panel.dataset.destinationName||'עיר היעד',point:null},map,centerMarker,userMarker,poiMarkers=[],selectedPoint,lastPoint,lastGps,searchSequence=0,destinationSequence=0,gpsRequestPending=false,currentSearchController,currentPlaces=[],manualMode=false,manualSelectionSequence=0,detailSelectionSequence=0;
    resultsRegion.className='nearby-results-region';resultsRegion.setAttribute('aria-label','מצב ותוצאות חיפוש');status.before(resultsRegion);resultsRegion.append(status,results);status.setAttribute('role','status');status.setAttribute('aria-live','polite');function syncStatusState(){var text=status.textContent||'',state=status.classList.contains('is-error')?'error':status.classList.contains('is-warning')?'warning':/מחפש|מקבל|מאתר|טוען|פותח מפה/.test(text)?'searching':/לא נמצאו|אין חיבור|לא הצלחנו/.test(text)?'empty':/נמצא מקום אחד|נמצאו|המיקום התקבל/.test(text)?'success':'idle';status.dataset.state=state;}new MutationObserver(syncStatusState).observe(status,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['class']});syncStatusState();
    var detail=document.createElement('aside');detail.className='nearby-map-detail';detail.dataset.nearbyMapDetail='';detail.hidden=true;mapShell.appendChild(detail);
    mapButton.classList.add('tm-master-button');mapSearch.classList.add('primary');panel.dataset.discoveryMode=selectedSearchMode;panel.dataset.searchMode=selectedSearchMode;panel.dataset.locationContext=searchLocationContext.type;
    gpsButton.innerHTML = '<i class="fa-solid fa-location-crosshairs"></i> הוסף מקום לפי המיקום שלי';
    gpsButton.setAttribute('aria-label', 'זיהוי והוספת מקום לפי המיקום הנוכחי');
    function destinationPoint() {
      return checkedPoint(panel.dataset.destinationLat, panel.dataset.destinationLon);
    }
    function checkedPoint(rawLat, rawLon) {
      function numeric(v) { return typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''); }
      if (!numeric(rawLat) || !numeric(rawLon)) return null;
      var lat = Number(rawLat), lon = Number(rawLon);
      return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? {lat: lat, lon: lon} : null;
    }
    function requestDestination(){var known=destinationPoint();if(known)return Promise.resolve(known);return new Promise(function(resolve){var settled=false,timer;function finish(value){if(settled)return;settled=true;clearTimeout(timer);panel.removeEventListener('nearby:destination-ready',ready);resolve(value&&checkedPoint(value.lat,value.lon))}function ready(event){finish(event.detail||null)}timer=setTimeout(function(){finish(null)},7500);panel.addEventListener('nearby:destination-ready',ready);panel.dispatchEvent(new CustomEvent('nearby:destination-request'));});}
    function selectedCategoryLabel(){if(!selectedCategoryKeys.length)return 'כל הקטגוריות';if(selectedCategoryKeys.length===1)return categoryByKey[selectedCategoryKeys[0]].he;return selectedCategoryKeys.length+' קטגוריות';}
    function updateExecuteLabel(){var category=selectedCategoryLabel(),context=selectedSearchMode==='gps'?'לידי':selectedSearchMode==='map'?'באזור המפה':'בעיר היעד';controls.executeButton.querySelector('span').textContent='חפש '+category+' '+context;}
    function syncCategoryControls(){categorySelect.value=selectedCategoryKeys[0]||'all';controls.selectedCategory.textContent=selectedCategoryKeys.length?selectedCategoryKeys.map(function(key){return categoryByKey[key].he;}).join(' · '):'הכול';controls.clearCategories.disabled=!selectedCategoryKeys.length;panel.dataset.selectedCategories=selectedCategoryKeys.join(',');panel.dataset.selectedCategory=selectedCategoryKeys[0]||'all';panel.querySelectorAll('[data-nearby-category-chip]').forEach(function(button){var selected=selectedCategoryKeys.indexOf(button.dataset.nearbyCategoryChip)>-1;button.classList.toggle('active',selected);button.toggleAttribute('data-selected',selected);button.setAttribute('aria-pressed',String(selected));});updateExecuteLabel();if(map&&!mapShell.hidden)mapHint.textContent='נבחרו '+selectedCategoryLabel()+'. הזיזו את המפה ולחצו „חיפוש באזור הזה”.';}
    function toggleCategory(key){if(!categoryByKey[key]||key==='all')return;var index=selectedCategoryKeys.indexOf(key);if(index>-1)selectedCategoryKeys.splice(index,1);else selectedCategoryKeys.push(key);syncCategoryControls();}
    function showCategoryDrawer(open) {
      var returnFocus = !open && controls.drawer.contains(document.activeElement);
      controls.drawer.hidden = !open;
      var more = controls.chips.querySelector('[data-nearby-more]');
      more.setAttribute('aria-expanded',String(open));
      if (returnFocus) more.focus();
    }
    panel.addEventListener('keydown',function(event) {
      if (event.key === 'Escape' && !controls.drawer.hidden &&
          (controls.drawer.contains(event.target) || event.target.closest('[data-nearby-more]'))) {
        event.preventDefault();
        event.stopPropagation();
        showCategoryDrawer(false);
      }
    });
    function clearCategories(){selectedCategoryKeys=[];syncCategoryControls();}
    panel.addEventListener('travelmate:smart-category',function(event){var key=consumeSmartTripCategoryHint(event.detail);if(!key)return;selectedCategoryKeys=[key];syncCategoryControls();showCategoryDrawer(false);status.classList.remove('is-error','is-warning');status.textContent='נבחרה '+categoryByKey[key].he+' לפי Smart Trip Mode. החיפוש יתחיל רק כשתלחץ על חיפוש.';});
    function selectSearchMode(mode){
      if(!/^(destination|gps|map)$/.test(mode))return;
      if(mode!==selectedSearchMode)destinationSequence+=1;
      if(mode!==selectedSearchMode && gpsRequestPending){
        searchSequence+=1;
        currentSearchController?.abort();
        panel.querySelector('[data-gps-consent]')?.dispatchEvent(new Event('nearby:cancel-gps-consent'));
      }
      selectedSearchMode=mode;panel.dataset.discoveryMode=mode;panel.dataset.searchMode=mode;if(radiusSelect)radiusSelect.value=mode==='gps'?'1000':mode==='destination'?'3000':radiusSelect.value;controls.modeBar.querySelectorAll('button').forEach(function(button){button.classList.toggle('active',button.dataset.nearbyMode===mode);button.setAttribute('aria-pressed',String(button.dataset.nearbyMode===mode));});if(mode==='gps'){searchLocationContext={type:'gps',label:'המיקום הנוכחי',point:lastGps};controls.locationSummary.textContent='ליד המיקום הנוכחי';status.textContent='המיקום יתבקש רק לאחר לחיצה על „חפש מקומות”.';}else if(mode==='map'){searchLocationContext={type:'map',label:'האזור המוצג במפה',point:selectedPoint};controls.locationSummary.textContent='באזור המוצג במפה';panel.dataset.mapOpenReason='browse';if(mapShell.hidden)mapButton.click();else setManualMode(false);}else{searchLocationContext={type:'destination',label:panel.dataset.destinationName||'עיר היעד',point:destinationPoint()};controls.locationSummary.textContent='בעיר היעד';status.textContent=''; /* idle: controls already explain how to search */}panel.dataset.locationContext=searchLocationContext.type;updateExecuteLabel();}
    panel.addEventListener('click',function(event){if(event.target.closest('[data-nearby-personalized-hide]')){personalizedDismissed=true;try{sessionStorage.setItem(personalizedDismissKey,'1')}catch(error){}controls.personalized.hidden=true;panel.dataset.personalizedSuggestions='dismissed';refreshPersonalFitBadges();return}var chip=event.target.closest('[data-nearby-category-chip]');if(chip)toggleCategory(chip.dataset.nearbyCategoryChip);if(event.target.closest('[data-nearby-clear-categories]'))clearCategories();if(event.target.closest('[data-nearby-more]'))showCategoryDrawer(controls.drawer.hidden);if(event.target.closest('[data-nearby-drawer-close]'))showCategoryDrawer(false);var mode=event.target.closest('[data-nearby-mode]');if(mode)selectSearchMode(mode.dataset.nearbyMode);});
    controls.categorySearch.addEventListener('input',function(){var query=controls.categorySearch.value.trim();if(!query){controls.searchResults.hidden=true;controls.searchResults.innerHTML='';return;}var matches=categoryRegistry.filter(function(item){return item.key!=='all'&&categoryMatches(item,query);});controls.searchResults.innerHTML=matches.length?matches.map(function(item){return categoryButton(item,selectedCategoryKeys.indexOf(item.key)>-1?'active':'');}).join(''):'<p>לא נמצאה קטגוריה מתאימה</p>';controls.searchResults.hidden=false;syncCategoryControls();});
    controls.resetResults.addEventListener('click',function(){searchSequence+=1;if(currentSearchController)currentSearchController.abort();currentSearchController=null;manualSelectionSequence+=1;detailSelectionSequence+=1;currentPlaces=[];results.innerHTML='';clearPoiMarkers();detail.hidden=true;controls.resetResults.disabled=true;panel.dispatchEvent(new CustomEvent('travelmate:nearby-results-reset'));status.classList.remove('is-error','is-warning');status.textContent='התוצאות נוקו. אפשר לבחור קטגוריות, אזור ולחפש מחדש.';});
    syncCategoryControls();selectSearchMode(selectedSearchMode);
    var personalizedDismissKey='travelmate-personalized-suggestions:hidden:'+location.pathname+location.search,personalizedDismissed=false;try{personalizedDismissed=sessionStorage.getItem(personalizedDismissKey)==='1'}catch(error){}
    var personalizationGeneration=0;
    function refreshPersonalFitBadges(){var service=window.TravelMatePersonalizedSuggestions,context=personalizationFor(results),primary=panel.dataset.lastQueryCategory||'all';[].slice.call(results.querySelectorAll('.nearby-result[data-place-id]')).forEach(function(card){card.querySelectorAll('.nearby-personal-fit').forEach(function(node){node.remove()});if(!service||!context)return;var place=currentPlaces.find(function(item){return String(item.id)===String(card.dataset.placeId)}),html=place?personalFitHtml(place,primary,results):'';var type=card.querySelector('.nearby-type');if(type&&html)type.insertAdjacentHTML('afterend',html)})}
    async function hydratePersonalization(){
      var generation=++personalizationGeneration,service=window.TravelMatePersonalizedSuggestions;if(!service||typeof service.current!=='function'){controls.personalized.hidden=true;return}
      panel._travelMatePersonalization=null;controls.personalized.hidden=true;var oldChips=controls.personalized.querySelector('[data-nearby-personalized-chips]'),oldSummary=controls.personalized.querySelector('[data-nearby-personalized-summary]');if(oldChips)oldChips.replaceChildren();if(oldSummary)oldSummary.textContent='';delete panel.dataset.personalizedInterests;refreshPersonalFitBadges();var context=await service.current();if(generation!==personalizationGeneration||!panel.isConnected)return;panel._travelMatePersonalization=context;
      var keys=service.categoriesFor(context,[],5).filter(function(key){return categoryByKey[key]});if(!context||context.isEmpty||!keys.length){controls.personalized.hidden=true;panel.dataset.personalizedSuggestions='empty';return}
      var summary=controls.personalized.querySelector('[data-nearby-personalized-summary]'),host=controls.personalized.querySelector('[data-nearby-personalized-chips]');if(summary)summary.textContent=service.summary(context);if(host)host.innerHTML=keys.map(function(key){return categoryButton(categoryByKey[key],'is-personalized')}).join('');
      if(personalizedDismissed){controls.personalized.hidden=true;panel.dataset.personalizedSuggestions='dismissed';refreshPersonalFitBadges();return}controls.personalized.hidden=false;panel.dataset.personalizedSuggestions='ready';panel.dataset.personalizedInterests=context.interests.map(function(item){return item.key}).join(',');syncCategoryControls();refreshPersonalFitBadges();
    }
    hydratePersonalization();window.addEventListener('travelmate:home-auth',hydratePersonalization);window.addEventListener('travelmate:profile-change',hydratePersonalization);window.addEventListener('travelmate:learned-profile-change',hydratePersonalization);window.addEventListener('travelmate:learned-profile-ready',hydratePersonalization);

    function clearPoiMarkers(){poiMarkers.forEach(function(item){item.marker.remove();});poiMarkers=[];}
    function markerElement(place){var node=document.createElement('button');node.type='button';node.className='tm-poi-marker';node.dataset.markerPlaceId=place.id;node.title=place.name;var card=results.querySelector('.nearby-result[data-place-id="'+CSS.escape(place.id)+'"]'),fit=card&&card.dataset.contextualTimeFit;if(fit)node.dataset.contextualTimeFit=fit;node.setAttribute('aria-label',place.name+(fit?' · '+(fit==='green'?'מתאים עכשיו':fit==='yellow'?'זמן צפוף או לא מאומת':'לא מתאים עכשיו'):''));node.innerHTML='<i class="fa-solid '+((categoryByKey[selectedCategoryKeys[0]]||{}).icon||'fa-location-dot')+'"></i>';return node;}
    function setManualMode(active){manualMode=Boolean(active);mapShell.classList.toggle('is-manual-mode',manualMode);mapButton.classList.toggle('active',manualMode);mapButton.setAttribute('aria-pressed',String(manualMode));mapHint.textContent=manualMode?'לחצו על נקודה במפה. אפשר לבחור מחדש או לבטל לפני השמירה.':'הזיזו את המפה ולחצו „חיפוש באזור הזה” כדי להציג מקומות.';if(manualMode){detail.hidden=true;status.classList.remove('is-error');status.textContent='מצב בחירת נקודה פעיל — לחצו על מקום כלשהו במפה.';}}
    function cancelManualSelection(){manualSelectionSequence+=1;detailSelectionSequence+=1;manualMode=false;mapShell.classList.remove('is-manual-mode');mapButton.classList.remove('active');mapButton.setAttribute('aria-pressed','false');if(centerMarker){centerMarker.remove();centerMarker=null;}detail.hidden=true;mapHint.textContent='בחירת הנקודה בוטלה. אפשר לחפש באזור המפה או לבחור סמן קיים.';}
    async function selectManualPoint(lat,lon){if(!manualMode)return;var selectionId=++manualSelectionSequence;detailSelectionSequence+=1;selectedPoint=lastPoint={lat:Number(lat),lon:Number(lon)};if(centerMarker)centerMarker.setLngLat([lon,lat]);else centerMarker=new window.maplibregl.Marker({color:'#e76f51'}).setLngLat([lon,lat]).addTo(map);mapHint.textContent='הנקודה נבחרה. מאתר כתובת…';var reverse=null;try{reverse=await reverseGeocode(lat,lon);}catch(error){}if(selectionId!==manualSelectionSequence||!manualMode)return;var named=reverse&&reverse.namedetails||{},name=named['name:he']||named.name||'מיקום שנבחר במפה',address=reverse&&reverse.display_name||'',manualPlace={id:'manual:'+Number(lat).toFixed(6)+','+Number(lon).toFixed(6),name:name,lat:Number(lat),lon:Number(lon),type:'other',category:'manual',address:address,description:address||'נקודה שנבחרה ידנית במפה',website:'',phone:'',source:'OpenStreetMap'};detail.innerHTML='<button type="button" class="nearby-detail-close" data-nearby-manual-cancel aria-label="ביטול בחירת נקודה"><i class="fa-solid fa-xmark"></i></button><article class="nearby-result map-place-result manual-map-result"'+placeDataAttributes(manualPlace)+'>'+resultMediaHtml(manualPlace)+'<div class="tm-place-card__content"><span class="nearby-type">נקודה שנבחרה במפה</span><label class="nearby-manual-name"><span>שם המקום</span><input data-nearby-manual-name dir="auto" value="'+escapeHtml(name)+'" maxlength="160"></label><p dir="auto">'+escapeHtml(address||'לא נמצאה כתובת. עדיין אפשר לשמור את הנקודה.')+'</p><small dir="ltr">'+Number(lat).toFixed(6)+', '+Number(lon).toFixed(6)+'</small><div class="nearby-links"><a href="'+escapeHtml(googleMapsUrl(lat+','+lon))+'" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> ניווט ב־Google Maps</a><button type="button" data-nearby-manual-reselect><i class="fa-solid fa-location-crosshairs"></i> בחירה מחדש</button><button type="button" data-nearby-manual-cancel>ביטול</button></div></div></article>';detail.hidden=false;detail.dispatchEvent(new CustomEvent('travelmate:nearby-results-rendered',{bubbles:true}));mapHint.textContent=address?'הכתובת אותרה. אפשר לשנות שם ולשמור.':'הנקודה נבחרה. אפשר לתת לה שם ולשמור.';}
    async function showPlace(place,sourceNode){var selectionId=++detailSelectionSequence;manualSelectionSequence+=1;place=await enrichWikidata(place);if(selectionId!==detailSelectionSequence)return;panel.querySelectorAll('.nearby-result.is-selected').forEach(function(node){node.classList.remove('is-selected');});if(sourceNode&&sourceNode.isConnected)sourceNode.classList.add('is-selected');poiMarkers.forEach(function(item){item.element.classList.toggle('selected',item.place.id===place.id);});var maps=googleMapsUrl([place.name,place.address,place.lat+','+place.lon].filter(Boolean).join(', ')),osm='https://www.openstreetmap.org/?mlat='+place.lat+'&mlon='+place.lon+'#map=18/'+place.lat+'/'+place.lon,official=safeExternalUrl(place.website),distanceText=lastGps?Math.round(distance(lastGps.lat,lastGps.lon,place.lat,place.lon))+' מ׳ מהמיקום שלך':'';detail.innerHTML='<button type="button" class="nearby-detail-close" data-nearby-detail-close aria-label="סגירה"><i class="fa-solid fa-xmark"></i></button><article class="nearby-result map-place-result"'+placeDataAttributes(place)+'>'+resultMediaHtml(place)+'<div class="tm-place-card__content"><span class="nearby-type">'+escapeHtml((labels[place.type]||labels.other)+' · OpenStreetMap')+'</span><h3 dir="auto">'+escapeHtml(place.name)+'</h3><p dir="auto">'+escapeHtml(place.address||place.description)+'</p>'+(distanceText?'<small>'+distanceText+'</small>':'')+(place.phone?'<a class="nearby-phone" dir="auto" href="tel:'+escapeHtml(place.phone)+'">'+escapeHtml(place.phone)+'</a>':'')+'<div class="nearby-links">'+(official?'<a href="'+escapeHtml(official)+'" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> אתר רשמי</a>':'')+(place.wikipedia?'<a href="'+escapeHtml(place.wikipedia)+'" target="_blank" rel="noopener">Wikipedia</a>':'')+'<a class="google-rating-link" href="'+escapeHtml(maps)+'" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> ניווט ב־Google Maps</a><a href="'+escapeHtml(osm)+'" target="_blank" rel="noopener">OpenStreetMap</a></div></div></article>';detail.hidden=false;detail.dispatchEvent(new CustomEvent('travelmate:nearby-results-rendered',{bubbles:true}));}
    function renderMapMarkers(places){if(!map)return;clearPoiMarkers();places.slice(0,100).forEach(function(place){var element=markerElement(place),marker=new window.maplibregl.Marker({element:element,anchor:'bottom'}).setLngLat([place.lon,place.lat]).addTo(map);if(results.querySelector('.nearby-result.is-selected[data-place-id="'+CSS.escape(place.id)+'"]'))element.classList.add('selected');element.addEventListener('click',function(event){event.stopPropagation();if(manualMode)selectManualPoint(place.lat,place.lon);else showPlace(place,results.querySelector('[data-place-id="'+CSS.escape(place.id)+'"]'));});poiMarkers.push({marker:marker,element:element,place:place});});}
    function syncResultSelection(event){var button=event.target.closest('[data-nearby-details]'),card=button&&button.closest('.nearby-result[data-place-id]');if(!card)return;var place=currentPlaces.find(function(item){return item.id===card.dataset.placeId;});if(place){if(mapShell.hidden){panel.dataset.mapOpenReason='browse';mapButton.click();}if(map&&!mapShell.hidden)map.easeTo({center:[place.lon,place.lat],zoom:Math.max(map.getZoom(),15)});showPlace(place,card);}}
    results.addEventListener('click',function(event){var share=event.target.closest('[data-nearby-share]');if(!share){syncResultSelection(event);return;}var card=share.closest('.nearby-result'),name=card.dataset.placeName||card.querySelector('h3').textContent.trim(),link=card.querySelector('.google-rating-link'),url=link&&link.href||location.href,payload={title:name,text:'מקום שמצאתי ב־TravelMate: '+name,url:url};if(navigator.share)navigator.share(payload).catch(function(){});else if(navigator.clipboard)navigator.clipboard.writeText(url).then(function(){status.textContent='הקישור הועתק ואפשר לשתף אותו.';}).catch(function(){status.textContent='לא הצלחנו להעתיק את הקישור. אפשר לפתוח אותו ולשתף מהדפדפן.';});});detail.addEventListener('input',function(event){if(event.target.matches('[data-nearby-manual-name]')){var card=detail.querySelector('.manual-map-result');card.dataset.placeName=event.target.value.trim()||'מיקום שנבחר במפה';}});detail.addEventListener('click',function(event){if(event.target.closest('[data-nearby-manual-cancel]'))cancelManualSelection();else if(event.target.closest('[data-nearby-manual-reselect]')){detail.hidden=true;mapHint.textContent='לחצו על נקודה חדשה במפה.';}else if(event.target.closest('[data-nearby-detail-close]'))detail.hidden=true;});

    async function searchAt(lat, lon, accuracy, contextualRequest, contextualScope, gpsScope) {
      var requestId = ++searchSequence;
      if (gpsScope && !gpsScope.current()) return;
      var automaticGuidance = !contextualRequest && searchLocationContext.type==='gps' && window.TravelMateTripContext;
      var scope = contextualScope || (automaticGuidance && captureGuidanceScope(automaticGuidance, new Date()));
      if (results.dataset) {
        for (var key of ['contextualRouting','contextualGreenCount','contextualYellowCount','contextualRedCount','contextualMiniRouteReady']) delete results.dataset[key];
      }
      if(currentSearchController)currentSearchController.abort();currentSearchController=new AbortController();var searchController=currentSearchController,searchSignal=searchController.signal;
      function abortLocationSearch(){searchController.abort();}
      gpsScope?.signal.addEventListener('abort',abortLocationSearch,{once:true});
      function currentSearch(){return requestId===searchSequence && !searchSignal.aborted && (!gpsScope || gpsScope.current());}
      gpsButton.disabled = true; mapSearch.disabled = true; controls.executeButton.disabled=true; placeNameSearchInput.disabled = true; status.classList.remove('is-error'); status.textContent = 'מחפש מקומות מדויקים ומכין קישורים לציונים ב־Google…'; results.innerHTML = ''; lastPoint = { lat: Number(lat), lon: Number(lon) };panel.dataset.lastQueryCategories=selectedCategoryKeys.join(',');panel.dataset.lastQueryCategory=selectedCategoryKeys[0]||'all';
      try {
        var selectedRadius=Number(panel.querySelector('[data-nearby-radius]').value||1000),radius=selectedRadius,categories=contextualRequest&&Array.isArray(contextualRequest.categories)?normalizeCategoryKeys(contextualRequest.categories):selectedCategoryKeys.slice(),primaryCategory=categories[0]||'all',freeTerm=contextualRequest?'':placeNameSearchInput.value.trim(),kosher=contextualRequest?false:panel.querySelector('[data-nearby-kosher]').checked,includeWiki = !contextualRequest && !freeTerm && (!categories.length || categories.indexOf('attractions')>-1);
        var settled = await Promise.allSettled([overpassPlaces(queryFor(categories, radius, lat, lon, freeTerm,kosher),searchSignal,false,null,!gpsScope), includeWiki ? wikipediaGroupsWithinBudget(lat, lon, radius, searchSignal, 1800) : Promise.resolve([[], []])]);
        if (!currentSearch()) return;
        var osmData = settled[0].status === 'fulfilled' ? settled[0].value : { elements: [] }, wikiGroups = settled[1].status === 'fulfilled' ? settled[1].value : [[], []], warnings = settled.filter(function (item) { return item.status === 'rejected'; }), wikiSeen = {}, wikiCombined = wikiGroups[0].concat(wikiGroups[1]).filter(function (place) { var key = place.name.toLowerCase(); if (wikiSeen[key]) return false; wikiSeen[key] = true; return true; });
        currentPlaces=renderPlaces(osmData,wikiCombined,lat,lon,status,results,accuracy,warnings,freeTerm,primaryCategory,panel.dataset.destinationName,false)||[];renderMapMarkers(currentPlaces);
        controls.resetResults.disabled=!currentPlaces.length;
        if (!scope || !scope.current() || !currentPlaces.length) return;
        var guidanceRequest = contextualRequest || automaticGuidance.buildNearbyRequest({
          trip:scope.trip, now:scope.now, position:{lat:lat,lon:lon}, bufferMinutes:30
        });
        if (guidanceRequest) {
          var guidedPlaces=await applyContextualResults(results,currentPlaces,guidanceRequest,searchSignal,scope.current);
          if(!currentSearch())return;
          if(!scope.current()){
            // The POIs still match the search, but travel hints from the old itinerary no longer apply.
            for (var key of ['contextualRouting','contextualGreenCount','contextualYellowCount','contextualRedCount']) delete results.dataset[key];
            results.querySelectorAll('.contextual-nearby__reason').forEach(function(reason){reason.remove()});
            results.querySelectorAll('[data-contextual-nearby]').forEach(function(card){
              for (var name of ['contextualNearby','contextualTimeFit','contextualRouting','contextualSuggestedTime']) delete card.dataset[name];
            });
            renderContextualMiniRoute(results,null,null);
            return;
          }
          currentPlaces=guidedPlaces;
          results.dispatchEvent(new CustomEvent('travelmate:nearby-results-rendered',{bubbles:true}));
          var routingCopy=results.dataset.contextualRouting==='live'?' זמני ההליכה חושבו במסלול חי.':' זמני הדרך הם הערכת מרחק.';status.textContent='נמצאו '+currentPlaces.length+' מקומות: '+results.dataset.contextualGreenCount+' מתאימים, '+results.dataset.contextualYellowCount+' צפופים או לא מאומתים, '+results.dataset.contextualRedCount+' לא מתאימים עכשיו. כל המקומות זמינים לבחירה.'+(Number(results.dataset.contextualGreenCount)===0?' לא אומתה התאמה בטוחה לחלון הזמן או לשעות הפתיחה; המקומות לא הוסתרו.':'')+routingCopy+(warnings.length?' חלק ממקורות החיפוש אינם זמינים.':'');}renderMapMarkers(currentPlaces);controls.resetResults.disabled=!currentPlaces.length;
      } catch (error) { if (!isAbortError(error)&&currentSearch()) { status.classList.add('is-error'); status.textContent = error.message || 'לא הצלחנו לטעון מקומות כרגע.'; } }
      finally { gpsScope?.signal.removeEventListener('abort',abortLocationSearch);if(currentSearchController===searchController)currentSearchController=null;if (requestId === searchSequence) { gpsButton.disabled = false; controls.executeButton.disabled=false; placeNameSearchInput.disabled = false; mapSearch.disabled = !selectedPoint; } }
    }

    function captureGuidanceScope(helper,now,requestedTrip){
      var route=location.search,params=new URLSearchParams(route),id=params.get('id'),owner=params.get('owner');
      var cloud=window.TravelMateCloud,store=window.TravelMateTripStore;
      var actor=cloud?.currentUserId?.()||'',generation=cloud?.currentIdentityGeneration?.();
      if(!id || params.getAll('id').length!==1 || params.getAll('owner').length>1 || params.has('invite') ||
         (owner!==null && owner!==actor) || !helper.buildNearbyRequest || !helper.nextFixedActivity)return null;
      function matches(row){
        return row && String(row.id)===id && String(row.ownerId||'')===actor &&
          !row.deletePending && !row.deleted && !row.deletedAt && !row.deleted_at;
      }
      var trip=store?.getRouteTrip?.(id,owner);
      if(!matches(trip) || (requestedTrip && !matches(requestedTrip)))return null;
      var next=JSON.stringify(helper.nextFixedActivity(trip,now)), minute=Math.floor(now.getTime()/60000);
      function current(){
        if(Math.floor(new Date().getTime()/60000)!==minute)return false;
        if(route!==location.search || cloud!==window.TravelMateCloud || store!==window.TravelMateTripStore ||
           helper!==window.TravelMateTripContext || actor!==(cloud?.currentUserId?.()||'') ||
           generation!==cloud?.currentIdentityGeneration?.())return false;
        var latest=store.getRouteTrip(id,owner);
        return matches(latest) && JSON.stringify(helper.nextFixedActivity(latest,now))===next;
      }
      return {trip:trip,now:now,current:current};
    }

    var displayedGpsScope;
    function gpsRequestScope(){
      var scope=captureGpsScope(panel,function(){
        if(displayedGpsScope!==scope)return;
        displayedGpsScope=null;
        lastGps=lastPoint=selectedPoint=null;
        searchSequence++;
        manualSelectionSequence++;
        detailSelectionSequence++;
        currentSearchController?.abort();
        searchLocationContext.point=null;
        currentPlaces=[];
        results.replaceChildren();
        status.textContent='';
        detail.replaceChildren();
        detail.hidden=true;
        controls.resetResults.disabled=true;
        gpsButton.disabled=false;
        controls.executeButton.disabled=false;
        placeNameSearchInput.disabled=false;
        mapSearch.disabled=true;
        clearPoiMarkers();
        mapShell.hidden=true;
        var retiredMap=map;
        map=centerMarker=userMarker=null;
        delete panel._travelMateMap;
        retiredMap?.remove();
      });
      return scope;
    }
    function rememberGpsScope(scope){
      displayedGpsScope?.close();
      displayedGpsScope=scope;
    }

    async function executeGpsSearch(){
      if(gpsRequestPending)return;
      gpsRequestPending=true;
      var gpsSequence=searchSequence, gpsScope=gpsRequestScope();
      function admitted(){return gpsSequence===searchSequence&&gpsScope.current();}
      try {
        var permissionMode=await requestGpsConsent(panel,{signal:gpsScope.signal});
        if(!admitted())return;
        if(permissionMode==='denied'){
          status.classList.remove('is-error');
          status.textContent='החיפוש לפי GPS בוטל. המפה עדיין זמינה סביב יעד הטיול.';
          return;
        }
        gpsButton.disabled=true;
        controls.executeButton.disabled=true;
        gpsButton.setAttribute('aria-busy','true');
        status.classList.remove('is-error','is-warning');
        status.textContent=permissionMode==='session'?'מקבל מיקום בזמן שהאפליקציה פתוחה…':'מקבל מיקום חד־פעמי מהמכשיר…';
        results.innerHTML='';
        try{
          var position=await currentPosition(admitted);
          if(!admitted())return;
          rememberGpsScope(gpsScope);
          lastGps=lastPoint={lat:position.coords.latitude,lon:position.coords.longitude};
          searchLocationContext={type:'gps',label:'המיקום הנוכחי',point:lastGps};
          panel.dataset.locationContext=searchLocationContext.type;
          if(map){
            map.easeTo({center:[lastGps.lon,lastGps.lat],zoom:15});
            if(userMarker)userMarker.setLngLat([lastGps.lon,lastGps.lat]);
            else userMarker=new window.maplibregl.Marker({color:'#1976d2'}).setLngLat([lastGps.lon,lastGps.lat]).addTo(map);
          }
          await searchAt(lastGps.lat,lastGps.lon,position.coords.accuracy,null,null,gpsScope);
        }catch(error){
          if(!admitted() || isAbortError(error))return;
          status.classList.add('is-error');
          status.textContent=navigator.onLine===false?'אין כרגע חיבור לרשת. המיקום לא נשמר; אפשר לנסות שוב כשהחיבור יחזור.':error&&error.message||'לא הצלחנו לזהות את המקום כרגע. אפשר לנסות שוב או לבחור נקודה במפה.';
        }finally{
          gpsButton.disabled=false;
          controls.executeButton.disabled=false;
          gpsButton.removeAttribute('aria-busy');
        }
      }finally{
        if(displayedGpsScope!==gpsScope)gpsScope.close();
        gpsRequestPending=false;
      }
    }
    async function executePlacesSearch(){panel.dataset.searchExecutedWithCategories=selectedCategoryKeys.join(',');panel.dataset.searchExecutedWithCategory=selectedCategoryKeys[0]||'all';if(selectedSearchMode==='gps'){await executeGpsSearch();return;}if(selectedSearchMode==='map'){if(mapShell.hidden){panel.dataset.mapOpenReason='browse';mapButton.click();return;}if(mapSearch.disabled){status.textContent='הזיזו את המפה או בחרו נקודה, ואז לחצו „חיפוש באזור הזה”.';return;}mapSearch.click();return;}var attempt=++destinationSequence, generation=searchSequence;
      var point=searchLocationContext.point||destinationPoint()||await requestDestination();
      if(attempt!==destinationSequence || generation!==searchSequence || selectedSearchMode!=='destination')return;
      if(!point){status.classList.add('is-error');status.textContent='לא הצלחנו לאתר את יעד הטיול. אפשר לבחור „במפה” ולסמן אזור.';return;}searchLocationContext={type:'destination',label:panel.dataset.destinationName||'עיר היעד',point:point};panel.dataset.locationContext=searchLocationContext.type;await searchAt(point.lat,point.lon);}
    freeForm.addEventListener('submit',function(event){event.preventDefault();executePlacesSearch();});
    controls.executeButton.addEventListener('click',executePlacesSearch);
    gpsButton.addEventListener('click',executeGpsSearch);
    panel.addEventListener('travelmate:contextual-nearby',async function(event){
      var detail=event.detail||{},helper=window.TravelMateTripContext,now=detail.now instanceof Date?detail.now:new Date();
      if(gpsRequestPending || !detail.trip || !helper)return;
      var scope=captureGuidanceScope(helper,now,detail.trip);
      if(!scope)return;
      var timeFit=Boolean(detail.miniRoute)||detail.timeFit!==false;
      var provided=detail.availableMinutes===null||detail.availableMinutes===undefined||detail.availableMinutes===''?NaN:Number(detail.availableMinutes);
      var available=Number.isFinite(provided)?Math.round(provided):null;
      panel.dataset.contextualMood=String(detail.mood||'');
      var fixedAvailable=helper.availableMinutesUntilNextFixed?helper.availableMinutesUntilNextFixed(scope.trip,now,detail.bufferMinutes||30):null;
      if(available===null)available=fixedAvailable;
      else if(fixedAvailable!==null&&Number.isFinite(Number(fixedAvailable)))available=Math.min(available,Number(fixedAvailable));
      gpsRequestPending=true;
      var gpsSequence=searchSequence, gpsScope=gpsRequestScope();
      function admitted(){return gpsSequence===searchSequence&&gpsScope.current()&&scope.current();}
      try{
        var permissionMode=await requestGpsConsent(panel,{signal:gpsScope.signal});
        if(gpsSequence!==searchSequence || !gpsScope.current())return;
        if(!scope.current()){status.textContent='חלון הזמן או הטיול השתנו. אפשר לחפש שוב.';return;}
        if(permissionMode==='denied'){
          status.classList.remove('is-error');
          status.textContent='החיפוש לפי מיקום בוטל. אפשר להמשיך בחיפוש רגיל בעיר היעד או במפה.';
          return;
        }
        status.classList.remove('is-error','is-warning');
        status.textContent='מקבל מיקום חד־פעמי כדי למצוא משהו קרוב…';
        var position=await currentPosition(admitted);
        if(gpsSequence!==searchSequence || !gpsScope.current())return;
        if(!scope.current()){status.textContent='חלון הזמן או הטיול השתנו. אפשר לחפש שוב.';return;}
        var request=helper.buildNearbyRequest({
          trip:scope.trip,now:now,position:{lat:position.coords.latitude,lon:position.coords.longitude},
          availableMinutes:available,timeFit:timeFit,bufferMinutes:detail.bufferMinutes||30,mood:detail.mood||'',
          categories:Array.isArray(detail.categories)?normalizeCategoryKeys(detail.categories):[],
          miniRoute:Boolean(detail.miniRoute),routeStops:detail.routeStops
        });
        if(!request)return;
        rememberGpsScope(gpsScope);
        lastGps=lastPoint={lat:request.lat,lon:request.lon};
        panel.dataset.contextualNearbyToday=helper.localDateKey(now);
        panel.dataset.contextualNearbyTime=helper.clockTime(now.getHours()*60+now.getMinutes());
        await searchAt(request.lat,request.lon,position.coords.accuracy,request,scope,gpsScope);
      }catch(error){
        if(!admitted())return;
        status.classList.add('is-error');
        status.textContent='לא הצלחנו לקבל מיקום. אפשר להמשיך בחיפוש רגיל בעיר היעד או במפה.';
      }finally{if(displayedGpsScope!==gpsScope)gpsScope.close();gpsRequestPending=false;}
    });
    mapButton.addEventListener('click',async function(){var browseRequest=panel.dataset.mapOpenReason==='browse';delete panel.dataset.mapOpenReason;if(!mapShell.hidden){if(browseRequest)setManualMode(false);else setManualMode(true);return;}mapShell.hidden=false;status.classList.remove('is-error');status.textContent='מאתר את יעד הטיול ופותח מפה. לא תתבקש הרשאת GPS.';try{var pair=await Promise.all([loadMapLibrary(),requestDestination()]),MapLibre=pair[0],start=lastGps||pair[1]||{lat:31.7683,lon:35.2137};if(!map){map=new MapLibre.Map({container:mapElement,style:'https://tiles.openfreemap.org/styles/liberty',center:[start.lon,start.lat],zoom:14,attributionControl:false});panel._travelMateMap=map;map.addControl(new MapLibre.NavigationControl(),'top-left');map.addControl(new MapLibre.AttributionControl({compact:true}),'bottom-right');map.on('style.load',function(){keepHebrewOrEnglishLabels(map);panel.dataset.rtlPluginStatus=MapLibre.getRTLTextPluginStatus?MapLibre.getRTLTextPluginStatus():'unsupported';renderMapMarkers(currentPlaces);});map.on('click',function(event){if(manualMode)selectManualPoint(event.lngLat.lat,event.lngLat.lng);});map.on('moveend',function(){mapSearch.disabled=false;if(!manualMode)mapHint.textContent='המפה מוכנה. חפשו '+selectedCategoryLabel()+' באזור המוצג.';});}setTimeout(function(){map?.resize();},50);if(browseRequest){setManualMode(false);status.textContent='הזיזו או הגדילו את המפה ולחצו „חיפוש באזור הזה”.';}else setManualMode(true);}catch(error){mapShell.hidden=true;status.classList.add('is-error');status.textContent=String(error&&error.message||error).replace('RTL_PLUGIN_FAILED:','לא הצלחנו לטעון תמיכה מלאה בעברית במפה: ');}});
    mapSearch.addEventListener('click',async function(){if(!map)return;var bounds=map.getBounds(),diagonal=distance(bounds.getSouth(),bounds.getWest(),bounds.getNorth(),bounds.getEast());if(map.getZoom()<12||diagonal>30000){status.classList.add('is-error');status.textContent='האזור המוצג גדול מדי. הגדילו את המפה לשכונה או למרכז עיר ונסו שוב.';return;}var requestId=++searchSequence;if(currentSearchController)currentSearchController.abort();currentSearchController=new AbortController();var searchController=currentSearchController,searchSignal=searchController.signal,center=map.getCenter(),categories=selectedCategoryKeys.slice(),primaryCategory=categories[0]||'all',freeTerm=placeNameSearchInput.value.trim(),kosher=panel.querySelector('[data-nearby-kosher]').checked;panel.dataset.lastQueryCategories=categories.join(',');panel.dataset.lastQueryCategory=primaryCategory;panel.dataset.searchExecutedWithCategories=categories.join(',');panel.dataset.searchExecutedWithCategory=primaryCategory;searchLocationContext={type:'map',label:'האזור המוצג במפה',point:{lat:center.lat,lon:center.lng}};panel.dataset.locationContext=searchLocationContext.type;mapSearch.disabled=true;clearPoiMarkers();detail.hidden=true;status.classList.remove('is-error');status.textContent='מחפש '+selectedCategoryLabel()+' באזור המפה…';results.innerHTML='';try{var data=await overpassPlaces(queryForBounds(categories,bounds,freeTerm,kosher),searchSignal);if(requestId!==searchSequence)return;currentPlaces=renderPlaces(data,[],center.lat,center.lng,status,results,0,[],freeTerm,primaryCategory,panel.dataset.destinationName)||[];renderMapMarkers(currentPlaces);controls.resetResults.disabled=!currentPlaces.length;mapHint.textContent='נמצאו '+currentPlaces.length+' מקומות. בחרו סמן או פריט ברשימה.';}catch(error){if(!isAbortError(error)&&requestId===searchSequence){status.classList.add('is-error');status.textContent=navigator.onLine===false?'אין חיבור לרשת. המפה נשארת זמינה, אך חיפוש מקומות דורש אינטרנט.':error.message;}}finally{if(currentSearchController===searchController)currentSearchController=null;if(requestId===searchSequence)mapSearch.disabled=false;}});
    panel.addEventListener('nearby:search', function (event) { var point = event.detail && checkedPoint(event.detail.lat,event.detail.lon); if (point){searchLocationContext={type:'destination',label:panel.dataset.destinationName||'עיר היעד',point:{lat:Number(point.lat),lon:Number(point.lon)}};panel.dataset.locationContext=searchLocationContext.type;searchAt(Number(point.lat), Number(point.lon));} });
    return true;
  }
  function initNearbyPanels(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9) return 0;
    var initialized = 0;
    if (root.matches && root.matches('[data-nearby-places]') && initNearbyPanel(root)) initialized += 1;
    if (root.querySelectorAll) root.querySelectorAll('[data-nearby-places]').forEach(function (panel) {
      if (initNearbyPanel(panel)) initialized += 1;
    });
    return initialized;
  }
  function announceMountedPanels(count) {
    // Script readiness has legacy consumers, including media backfill. Mount only wakes the category handoff.
    if (count > 0) window.dispatchEvent(new CustomEvent('travelmate:nearby-panel-mounted'));
  }
  var cacheOnly = document.currentScript?.dataset.travelmateNearbyCacheOnly==='true';
  if (!cacheOnly) {
    var nearbyInitializedCount = initNearbyPanels(document);
    if (!nearbyInitializedCount) {
      var nearbyInitObserver = new MutationObserver(function (mutations) {
        var initialized = 0;
        var pending = new Set();
        mutations.forEach(function (mutation) {
          if (!mutation.addedNodes.length) return;
          var panel=mutation.target.closest?.('[data-nearby-places]');
          if (panel) pending.add(panel);
          mutation.addedNodes.forEach(function (node) {
            if(node.isConnected!==false) initialized += initNearbyPanels(node);
          });
        });
        pending.forEach(function (panel) {
          if (initNearbyPanel(panel)) initialized++;
        });
        if (initialized) nearbyInitObserver.disconnect();
        announceMountedPanels(initialized);
      });
      if (!document.querySelector?.('[data-nearby-places][data-nearby-initialized="true"]'))
        nearbyInitObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  function destinationQuery(point, category, radius, term) {
    if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon) ||
        Math.abs(point.lat)>90 || Math.abs(point.lon)>180 ||
        !Number.isInteger(radius) || radius<5 || radius>5000) return null;
    const selected=Array.isArray(category)?category:[category];
    if(!selected.length || selected.length>categoryRegistry.length)return null;
    const keys=selected.flatMap(key=>key==='shopping'
      ? categoryRegistry.filter(item=>item.group==='shopping').map(item=>item.key) : [key]);
    if(keys.some(key=>typeof key!=='string'||!Object.hasOwn(categoryByKey,key)))return null;
    return queryFor(normalizeCategoryKeys(keys),radius,point.lat,point.lon,term,false);
  }
  function readDestinationCache(point, category, radius, term) {
    return destinationResults(readResultCache(destinationQuery(point,category,radius,term)),point,radius);
  }
  async function lookupDestination(point, category, radius, signal, current) {
    // Text entered in the Places UI stays local, even on cache miss and fallback.
    var key=destinationQuery(point,category,radius,'');
    if (!key || signal?.aborted || current()!==true) return [];
    var cached=readResultCache(key);
    if (cached || navigator.onLine===false) return destinationResults(cached,point,radius);
    return destinationResults(await overpassPlaces(key,signal,true,current),point,radius);
  }
  function destinationResults(data, point, radius) {
    if (!Array.isArray(data?.elements)) return [];
    var places=data.elements.map(item=>item && placeFromOsm(item,point)).filter(place=>place &&
      /^osm:(?:node|way|relation):[1-9]\d*$/.test(place.id) &&
      Math.abs(place.lat)<=90 && Math.abs(place.lon)<=180 && place.distance<=radius);
    return canonicalPlaces(places).sort((a,b)=>a.distance-b.distance).slice(0,100).map(place=>{
      var commonsFile=/^File:\s*(\S.*)$/i.exec(place.commons);
      var image=commonsFile ? commonsImageUrl(commonsFile[1]) : '';
      const result={
        sourceId:place.id, providerIds:Object.freeze(place.providerIds), source:place.source,
        wikidata:/^Q[1-9]\d*$/.test(place.wikidata) ? place.wikidata : '',
        name:String(place.name), address:place.address, description:place.description,
        category:place.type, lat:place.lat, lon:place.lon, openingHours:place.openingHours,
        sourceUrl:'https://www.openstreetmap.org/'+place.id.slice(4).replace(':','/'),
        officialUrl:place.website, image, imageSource:image ? 'Wikimedia Commons' : '',
        imageAttribution:image ? commonsFile[1] : ''
      };
      // The saved record uses broad categories. Keep subtypes only on the
      // returned item for display filters, out of spreads and serialized data.
      const subtype=place.category;
      const kind=subtype==='park'||subtype==='garden'?'parks':
        subtype==='cafe'?'cafes':subtype==='restaurant'?'restaurants':null;
      if(kind)Object.defineProperty(result,'resultCategory',{value:kind});
      return Object.freeze(result);
    });
  }
  async function lookupSelectedArea(point, category, radius, signal, current) {
    const query=destinationQuery(point,category,radius,'');
    const admitted=()=>!signal.aborted && navigator.onLine!==false && current()===true;
    if(!query || !admitted())return null;
    // A point selected on the map is private, just like a one-time GPS fix.
    const data=await overpassPlaces(query,signal,true,admitted,false);
    return admitted()?{point,places:destinationResults(data,point,radius)}:null;
  }

  async function lookupCurrentArea(panel, status, category, radius, signal, current) {
    function admitted() { return !signal.aborted && navigator.onLine !== false && current() === true; }
    if (!admitted()) return null;
    if (await requestGpsConsent(panel,{onceOnly:true,signal,status}) !== 'once' || !admitted()) return null;
    var position=await currentPosition(admitted);
    if (!admitted()) return null;
    var point={lat:position.coords.latitude,lon:position.coords.longitude};
    var query=destinationQuery(point,category,radius,'');
    if (!query) throw new Error('INVALID_PLACES_POSITION');
    // Exact location queries never enter the shared destination result cache.
    var places=destinationResults(await overpassPlaces(query,signal,true,admitted,false),point,radius);
    return admitted() ? {point,places} : null;
  }

  async function mountResultMap(container, places, signal, current, choose, manual, publicCenter) {
    function admitted() {
      return !signal.aborted && navigator.onLine !== false && container.isConnected && current() === true;
    }
    var first=publicCenter || manual?.point || places[0];
    if (!first || !admitted()) return false;
    var MapLibre=await loadMapLibrary(publicCenter ? signal : undefined);
    if (!admitted()) return false;
    var canvas=manual?document.createElement('div'):container;
    if(manual){canvas.className='p40-manual-map-canvas';container.append(canvas);}
    var map=new MapLibre.Map({container:canvas,style:'https://tiles.openfreemap.org/styles/liberty',
      center:[first.lon,first.lat],zoom:publicCenter?11:14,attributionControl:false});
    function removeMap(){
      signal.removeEventListener('abort',removeMap);
      if(publicCenter)map.off('error',failed);
      map.remove();
      if(manual)canvas.remove();
    }
    signal.addEventListener('abort',removeMap,{once:true});
    function failed(){ if(admitted())publicCenter.onFailure(); }
    if(publicCenter)map.on('error',failed);
    map.addControl(new MapLibre.NavigationControl(),'top-left');
    map.addControl(new MapLibre.AttributionControl({compact:true}),'bottom-right');
    map.on('style.load',function(){if(admitted())keepHebrewOrEnglishLabels(map);});
    // Keep the list visible until MapLibre reports its first complete render.
    var painted=await new Promise(function(resolve){
      function finish(ready){
        clearTimeout(deadline);
        map.off('load',loaded);
        signal.removeEventListener('abort',canceled);
        resolve(ready);
      }
      function loaded(){finish(true);}
      function canceled(){finish(false);}
      var deadline=setTimeout(canceled,12000);
      map.on('load',loaded);
      signal.addEventListener('abort',canceled,{once:true});
    });
    if(!painted || !admitted()){
      if(!signal.aborted)removeMap();
      return false;
    }
    places.forEach(function(place,index){
      var marker=document.createElement('button');
      marker.type='button';
      marker.className='tm-poi-marker';
      marker.dataset.markerPlaceId=place.sourceId;
      marker.setAttribute('aria-label',String(index+1)+' · פרטי '+place.name);
      marker.textContent=String(index+1);
      marker.addEventListener('click',function(event){if(event.isTrusted && admitted())choose(place,marker);});
      new MapLibre.Marker({element:marker}).setLngLat([place.lon,place.lat]).addTo(map);
    });
    if(manual){
      function select(raw){
        if(!admitted())return;
        var lat=osmCoordinate(raw?.lat,90),lon=osmCoordinate(raw?.lng,180);
        if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
        manual.choose({lat,lon});
      }
      map.on('click',function(event){if(event.originalEvent?.isTrusted)select(event.lngLat);});
      var center=document.createElement('button');center.type='button';center.className='p40-button';
      center.textContent='בחירת מרכז המפה';
      center.addEventListener('click',function(event){if(event.isTrusted)select(map.getCenter());},{signal});
      container.append(center);
    }
    return true;
  }

  window.TravelMateNearby = {
    reverseGeocode,
    lookupSelectedArea:lookupSelectedArea,
    lookupCurrentArea:lookupCurrentArea,
    mountResultMap:mountResultMap,
    categories: categoryRegistry,
    readDestinationCache:readDestinationCache,
    lookupDestination:lookupDestination,
    init: function(root) {
      var initialized = initNearbyPanels(root);
      if (initialized && nearbyInitObserver) nearbyInitObserver.disconnect();
      announceMountedPanels(initialized);
      return initialized;
    },
    resolveMedia: function (place) { return enrichWikidata(Object.assign({}, place || {})); },
    invalidateMedia: function (place) { var key = place && placeMediaKey(place); if (key) placeMediaCache.delete(key); }
  };
  window.dispatchEvent(new CustomEvent('travelmate:nearby-ready'));
  window.TravelMateNearbyTest = { applyContextualResults: applyContextualResults, renderPlaces: renderPlaces, gpsSearchRadius: gpsSearchRadius, normalizePlaceName: normalizePlaceName, poiScore: poiScore, canonicalPlaces: canonicalPlaces, wireResultTools: wireResultTools, enableRtlText: enableRtlText, keepHebrewOrEnglishLabels: keepHebrewOrEnglishLabels, categoryCount: categoryRegistry.length };
})();
