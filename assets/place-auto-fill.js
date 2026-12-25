(function () {
  'use strict';

  var featureScript = document.currentScript;
  var featureUrl = new URL(featureScript.src, location.href);
  var featureVersion = featureUrl.searchParams.get('v');
  var smartScript = document.createElement('script');
  smartScript.src = new URL('smart-plan-tools.js', featureUrl).href + (featureVersion ? '?v=' + encodeURIComponent(featureVersion) : '');
  document.head.appendChild(smartScript);

  var endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
  ];
  var categoryLabels = {
    attractions: 'אטרקציות ותרבות',
    museums: 'מוזיאונים וגלריות',
    food: 'מסעדות ובתי קפה',
    kosher: 'מסעדות ובתי קפה כשרים',
    nature: 'טבע ופארקים',
    shopping: 'קניות',
    hotels: 'מלונות ולינה'
  };
  var categoryQueries = {
    attractions: ['nwr["tourism"~"attraction|viewpoint|zoo|theme_park"]{around};'],
    museums: ['nwr["tourism"~"museum|gallery"]{around};'],
    food: ['nwr["amenity"~"restaurant|cafe|fast_food"]{around};'],
    kosher: [
      'nwr["amenity"~"restaurant|cafe|fast_food"]["diet:kosher"~"yes|only",i]{around};',
      'nwr["amenity"~"restaurant|cafe|fast_food"]["cuisine"~"kosher",i]{around};'
    ],
    nature: [
      'nwr["leisure"~"park|garden|nature_reserve"]{around};',
      'nwr["natural"~"beach|peak|wood"]{around};'
    ],
    shopping: ['nwr["shop"]{around};'],
    hotels: ['nwr["tourism"~"hotel|hostel|guest_house|apartment|motel|chalet"]{around};']
  };
  var dialog;
  var state = { trip: null, origin: null, candidates: [], proposal: [], replacementTarget: null };
  var placeImageCache = new Map();
  var placeImageCacheLimit = 120;
  var overpassCache = new Map();
  var overpassCacheLifetime = 120000;
  var overpassCacheLimit = 12;
  var representativeImages = {
    attractions: [
      'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1200&q=82'
    ],
    museums: [
      'https://images.unsplash.com/photo-1561214115-f2f134cc4912?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1564399579883-451a5d44ec08?auto=format&fit=crop&w=1200&q=82'
    ],
    food: [
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=1200&q=82'
    ],
    kosher: [
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=1200&q=82'
    ],
    nature: [
      'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1200&q=82'
    ],
    shopping: [
      'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1472851294608-062f824d29cc?auto=format&fit=crop&w=1200&q=82'
    ],
    hotels: [
      'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=82',
      'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=1200&q=82'
    ]
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function getTrips() {
    return window.TravelMateTripStore ? window.TravelMateTripStore.getTrips() : [];
  }

  function currentTrip() {
    var route = new URLSearchParams(location.search);
    return window.TravelMateTripStore?.getRouteTrip?.(route.get('id'),route.get('owner')) || null;
  }

  async function saveTrip(trip, baseline, scope) {
    var store = window.TravelMateTripStore;
    if (!store || !scope?.current(currentTrip())) return false;
    try {
      var saved = await store.saveTripFields(trip, baseline, ['savedPlaces', 'activities'], scope.options);
      if (!scope.admitted(saved) || !scope.current(currentTrip())) return false;
    } catch (error) {
      if (scope.current(currentTrip()) && window.showDayToast) window.showDayToast('שמירת המקומות לא אושרה. אפשר לבדוק את העריכה ולנסות שוב.');
      return false;
    }
    window.TravelMateEvents.emit(window.TravelMateEvents.names.placesUpdated, { tripId: trip.id, ownerId: trip.ownerId, source: 'auto-places' });
    return true;
  }

  function dateOptions(trip) {
    var start = new Date(trip.start + 'T12:00:00');
    return Array.from({ length: Number(trip.days || 0) }, function (_, index) {
      var date = new Date(start.getTime() + index * 86400000);
      return {
        value: date.toISOString().slice(0, 10),
        label: 'יום ' + (index + 1) + ' · ' + new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long' }).format(date)
      };
    });
  }

  function distance(latA, lonA, latB, lonB) {
    var radius = 6371000;
    var pointA = Number(latA) * Math.PI / 180;
    var pointB = Number(latB) * Math.PI / 180;
    var deltaPoint = (Number(latB) - Number(latA)) * Math.PI / 180;
    var deltaLongitude = (Number(lonB) - Number(lonA)) * Math.PI / 180;
    var value = Math.sin(deltaPoint / 2) ** 2 +
      Math.cos(pointA) * Math.cos(pointB) * Math.sin(deltaLongitude / 2) ** 2;
    return 2 * radius * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
  }

  function fetchWithTimeout(url, options, timeout, externalSignal) {
    var controller = new AbortController();
    var abortFromOutside = function () { controller.abort(); };
    var timer = setTimeout(function () { controller.abort(); }, timeout || 16000);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', abortFromOutside, { once: true });
    }
    return fetch(url, Object.assign({}, options || {}, { signal: controller.signal }))
      .finally(function () {
        clearTimeout(timer);
        if (externalSignal) externalSignal.removeEventListener('abort', abortFromOutside);
      });
  }

  async function geocode(query) {
    var response = await fetchWithTimeout(
      'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(query),
      { headers: { Accept: 'application/json' } },
      10000
    );
    if (!response.ok) throw new Error('לא הצלחנו לאתר את נקודת המוצא.');
    var data = await response.json();
    if (!data[0]) throw new Error('לא נמצאה כתובת מתאימה. נסה לכתוב עיר ורחוב.');
    return { lat: Number(data[0].lat), lon: Number(data[0].lon), label: data[0].display_name || query };
  }

  function gpsPosition() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject(new Error('המכשיר אינו תומך בקבלת מיקום.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(function (position) {
        resolve({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          label: 'המיקום הנוכחי'
        });
      }, function () {
        reject(new Error('לא התקבל אישור למיקום. אפשר לבחור מרכז יעד או כתובת.'));
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    });
  }

  function safeSearchTerm(value) {
    return String(value || '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  function queryFor(categories, radius, origin, freeTerm) {
    var around = '(around:' + Number(radius) + ',' + origin.lat + ',' + origin.lon + ')';
    var parts = [];
    categories.forEach(function (category) {
      (categoryQueries[category] || []).forEach(function (part) {
        parts.push(part.replace('{around}', around));
      });
    });
    var term = safeSearchTerm(freeTerm);
    if (term) {
      parts.push('nwr["name"~"' + term + '",i]' + around + ';');
      parts.push('nwr["brand"~"' + term + '",i]' + around + ';');
    }
    if (!parts.length) parts = categoryQueries.attractions.map(function (part) { return part.replace('{around}', around); });
    return '[out:json][timeout:30];(' + parts.join('') + ');out center tags 180;';
  }

  async function overpass(query) {
    var cached = overpassCache.get(query);
    if (cached && Date.now() - cached.savedAt < overpassCacheLifetime) {
      overpassCache.delete(query);
      overpassCache.set(query, cached);
      return cached.data;
    }
    if (cached) overpassCache.delete(query);

    var controllers = endpoints.map(function () { return new AbortController(); });
    function abortAll() { controllers.forEach(function (controller) { controller.abort(); }); }

    var requests = endpoints.map(function (endpoint, index) {
      return new Promise(function (resolve, reject) {
        var started = false;
        var delayTimer = null;
        function abortBeforeStart() {
          if (started) return;
          clearTimeout(delayTimer);
          reject(new DOMException('Mirror cancelled', 'AbortError'));
        }
        function startRequest() {
          if (started) return;
          started = true;
          controllers[index].signal.removeEventListener('abort', abortBeforeStart);
          if (controllers[index].signal.aborted) {
            reject(new DOMException('Mirror cancelled', 'AbortError'));
            return;
          }
          fetchWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: 'data=' + encodeURIComponent(query)
          }, 18000, controllers[index].signal).then(function (response) {
            if (!response.ok) throw new Error('שירות המקומות אינו זמין.');
            return response.json();
          }).then(function (data) {
            controllers.forEach(function (controller, controllerIndex) {
              if (controllerIndex !== index) controller.abort();
            });
            resolve(data);
          }, reject);
        }
        controllers[index].signal.addEventListener('abort', abortBeforeStart, { once: true });
        if (index === 0) startRequest();
        else delayTimer = setTimeout(startRequest, 900 * index);
      });
    });

    try {
      var data = await Promise.any(requests);
      var now = Date.now();
      overpassCache.forEach(function (entry, key) {
        if (!entry || now - entry.savedAt >= overpassCacheLifetime) overpassCache.delete(key);
      });
      if (overpassCache.has(query)) overpassCache.delete(query);
      while (overpassCache.size >= overpassCacheLimit) overpassCache.delete(overpassCache.keys().next().value);
      overpassCache.set(query, { savedAt: now, data: data });
      return data;
    } catch (error) {
      throw new Error('לא הצלחנו לקבל כרגע מקומות מהאזור. בדוק את החיבור ונסה שוב.');
    } finally {
      abortAll();
    }
  }

  function categoryFor(tags) {
    if (tags.tourism && /hotel|hostel|guest_house|apartment|motel|chalet/.test(tags.tourism)) return 'hotels';
    if (/yes|only/i.test(tags['diet:kosher'] || '') || /kosher/i.test(tags.cuisine || '')) return 'kosher';
    if (tags.tourism && /museum|gallery/.test(tags.tourism)) return 'museums';
    if (tags.amenity && /restaurant|cafe|fast_food/.test(tags.amenity)) return 'food';
    if (tags.shop) return 'shopping';
    if (tags.leisure || tags.natural) return 'nature';
    return 'attractions';
  }

  function commonsFileUrl(value) {
    var file = String(value || '').replace(/^File:/i, '').trim();
    if (!file || /^Category:/i.test(file)) return '';
    return 'https://commons.wikimedia.org/wiki/Special:Redirect/file/' + encodeURIComponent(file) + '?width=1200';
  }

  function imageFromTags(tags) {
    if (/^https?:\/\//i.test(tags.image || '')) return tags.image;
    return commonsFileUrl(tags.wikimedia_commons);
  }

  async function wikipediaPlaceImage(reference) {
    var parts = String(reference || '').split(':');
    if (parts.length < 2) return '';
    var language = parts.shift().replace(/[^a-z-]/gi, '') || 'en';
    var title = parts.join(':');
    var params = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', titles: title,
      prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '1200', redirects: '1'
    });
    try {
      var response = await fetchWithTimeout('https://' + language + '.wikipedia.org/w/api.php?' + params, { headers: { Accept: 'application/json' } }, 9000);
      var data = await response.json();
      var pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      return pages[0] && pages[0].thumbnail ? pages[0].thumbnail.source : '';
    } catch (error) { return ''; }
  }

  async function wikipediaSearchImage(place, language) {
    var params = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', generator: 'search',
      gsrsearch: place.name, gsrlimit: '4', prop: 'pageimages',
      piprop: 'thumbnail', pithumbsize: '1200'
    });
    try {
      var response = await fetchWithTimeout('https://' + language + '.wikipedia.org/w/api.php?' + params, { headers: { Accept: 'application/json' } }, 9000);
      var data = await response.json();
      var pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      var match = pages.find(function (page) { return page.thumbnail && page.thumbnail.source; });
      return match ? match.thumbnail.source : '';
    } catch (error) { return ''; }
  }

  async function wikidataPlaceImage(entity) {
    if (!/^Q\d+$/i.test(String(entity || ''))) return '';
    var params = new URLSearchParams({
      action: 'wbgetclaims', format: 'json', origin: '*', entity: entity, property: 'P18'
    });
    try {
      var response = await fetchWithTimeout('https://www.wikidata.org/w/api.php?' + params, { headers: { Accept: 'application/json' } }, 9000);
      var data = await response.json();
      var claim = data && data.claims && data.claims.P18 && data.claims.P18[0];
      var file = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value;
      return commonsFileUrl(file);
    } catch (error) { return ''; }
  }

  async function commonsPlaceImage(place) {
    var params = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', generator: 'search',
      gsrsearch: place.name, gsrnamespace: '6', gsrlimit: '8',
      prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '1200'
    });
    try {
      var response = await fetchWithTimeout('https://commons.wikimedia.org/w/api.php?' + params, { headers: { Accept: 'application/json' } }, 9000);
      var data = await response.json();
      var blocked = /map|flag|logo|diagram|icon|plan|seal|coat of arms/i;
      var pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      var match = pages.find(function (page) {
        var info = page.imageinfo && page.imageinfo[0];
        return info && /^image\/(jpeg|png|webp)$/i.test(info.mime || '') && !blocked.test(page.title || '');
      });
      return match && match.imageinfo[0] ? match.imageinfo[0].thumburl || match.imageinfo[0].url : '';
    } catch (error) { return ''; }
  }

  function representativeImage(place) {
    var list = representativeImages[place.categoryKey] || representativeImages.attractions;
    var hash = Array.from(String(place.name || '')).reduce(function (sum, character) {
      return (sum * 31 + character.charCodeAt(0)) >>> 0;
    }, 7);
    return list[hash % list.length];
  }

  async function resolvePlaceImage(place) {
    if (place.image && place.imageResolutionVersion === 2) return place.image;
    var cacheKey = [place.name, place.lat, place.lon].join('|').toLowerCase();
    if (placeImageCache.has(cacheKey)) { var cachedImage = placeImageCache.get(cacheKey); placeImageCache.delete(cacheKey); placeImageCache.set(cacheKey, cachedImage); return cachedImage; }
    var image = await wikipediaPlaceImage(place.wikipedia);
    if (!image) image = await wikidataPlaceImage(place.wikidata);
    if (!image) image = await commonsPlaceImage(place);
    if (!image) image = await wikipediaSearchImage(place, 'en');
    if (!image && state.trip && /צכ|czech/i.test(state.trip.country || '')) image = await wikipediaSearchImage(place, 'cs');
    image = image || representativeImage(place);
    while (placeImageCache.size >= placeImageCacheLimit) placeImageCache.delete(placeImageCache.keys().next().value);
    placeImageCache.set(cacheKey, image);
    place.image = image;
    place.imageResolutionVersion = 2;
    return place.image;
  }

  async function enrichPlaceImages(places) {
    var queue = (places || []).slice();
    var workers = Array.from({ length: Math.min(4, queue.length) }, async function () {
      while (queue.length) await resolvePlaceImage(queue.shift());
    });
    await Promise.all(workers);
  }

  function normalizeCandidates(data, origin) {
    var seen = {};
    return (data.elements || []).map(function (item) {
      var tags = item.tags || {};
      var lat = item.lat || (item.center && item.center.lat);
      var lon = item.lon || (item.center && item.center.lon);
      var name = tags['name:he'] || tags['name:en'] || tags.name || tags.brand;
      if (!lat || !lon || !name) return null;
      var key = String(name).toLowerCase().trim();
      if (seen[key]) return null;
      seen[key] = true;
      var category = categoryFor(tags);
      var website = tags.website || tags['contact:website'] || '';
      var address = [
        tags['addr:street:he'] || tags['addr:street:en'] || tags['addr:street'],
        tags['addr:housenumber'],
        tags['addr:city']
      ].filter(Boolean).join(' ');
      var details = [address, tags.opening_hours ? 'שעות: ' + tags.opening_hours : '', tags.cuisine ? 'סגנון: ' + tags.cuisine.replace(/;/g, ', ') : ''].filter(Boolean);
      var rating = Number(tags.rating || tags.stars || tags['review:rating'] || 0);
      if (!Number.isFinite(rating) || rating < 1 || rating > 5) rating = 0;
      var informationScore = [website, address, tags.opening_hours, tags.phone || tags['contact:phone'], tags.wikipedia, tags.wikidata].filter(Boolean).length;
      var fee = String(tags.fee || '').toLowerCase();
      var costEstimate = fee === 'no' ? 0 : (category === 'hotels' ? 0 : category === 'food' || category === 'kosher' ? 25 : category === 'shopping' ? 35 : 15);
      return {
        name: name,
        categoryKey: category,
        category: categoryLabels[category] || 'מקום',
        description: details.join(' · ') || 'מקום שנבחר אוטומטית לפי ההעדפות והמרחק',
        lat: Number(lat),
        lon: Number(lon),
        distance: distance(origin.lat, origin.lon, lat, lon),
        rating: rating,
        informationScore: informationScore,
        openingHours: tags.opening_hours || '',
        phone: tags.phone || tags['contact:phone'] || '',
        address: address,
        costEstimate: costEstimate,
        freeEntry: fee === 'no',
        wheelchair: /yes|limited/i.test(tags.wheelchair || ''),
        familyFriendly: /playground|zoo|theme_park|park|garden/.test([tags.leisure, tags.tourism].filter(Boolean).join('|')) || /yes/i.test(tags.kids_area || tags.child_friendly || ''),
        indoor: /museum|gallery|shopping_centre/.test([tags.tourism, tags.shop].filter(Boolean).join('|')) || /indoor|yes/i.test(tags.indoor || ''),
        image: imageFromTags(tags),
        imageResolutionVersion: imageFromTags(tags) ? 2 : 0,
        wikipedia: tags.wikipedia || '',
        wikidata: tags.wikidata || '',
        officialUrl: /^https?:/i.test(website) ? website : '',
        ratingsUrl: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(name + ' ' + lat + ',' + lon),
        sourceUrl: 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=17/' + lat + '/' + lon
      };
    }).filter(Boolean).sort(function (first, second) { return first.distance - second.distance; });
  }

  function selectedSettings() {
    var form = dialog.querySelector('[data-auto-place-form]');
    var settings = {
      categories: [].slice.call(form.querySelectorAll('[name="category"]:checked')).map(function (input) { return input.value; }),
      freeTerm: form.elements.freeTerm.value.trim(),
      originMode: form.elements.originMode.value,
      originText: form.elements.originText.value.trim(),
      radius: Number(form.elements.radius.value),
      perDay: Number(form.elements.perDay.value),
      startTime: form.elements.startTime.value || '09:30',
      gap: Number(form.elements.gap.value),
      duration: Number(form.elements.duration.value),
      sortBy: form.elements.sortBy.value,
      minimumRating: Number(form.elements.minimumRating.value || 0),
      requireWebsite: form.elements.requireWebsite.checked,
      requireHours: form.elements.requireHours.checked,
      pace: form.elements.pace.value,
      dailyBudget: Number(form.elements.dailyBudget.value || 0),
      weatherAware: form.elements.weatherAware.checked,
      familyFriendly: form.elements.familyFriendly.checked,
      wheelchair: form.elements.wheelchair.checked,
      preferFree: form.elements.preferFree.checked,
      checkin: form.elements.checkin ? form.elements.checkin.value : '',
      checkout: form.elements.checkout ? form.elements.checkout.value : '',
      smartTimes: form.elements.smartTimes.checked,
      dates: [].slice.call(form.querySelectorAll('[name="date"]:checked')).map(function (input) { return input.value; }),
      keepExisting: form.elements.keepExisting.checked
    };
    if (settings.pace === 'relaxed') { settings.perDay = 2; settings.duration = Math.max(settings.duration, 120); settings.gap = Math.max(settings.gap, 45); }
    if (settings.pace === 'balanced') { settings.perDay = 3; }
    if (settings.pace === 'intensive') { settings.perDay = 5; settings.duration = Math.min(settings.duration, 90); settings.gap = Math.min(settings.gap, 30); }
    return settings;
  }

  function lodgingSearchUrl(provider, place) {
    var settings = state.settings || {};
    var destination = [place && place.name, state.trip && state.trip.city, state.trip && state.trip.country].filter(Boolean).join(', ');
    if (provider === 'booking') {
      var booking = new URLSearchParams({ ss: destination, checkin: settings.checkin || '', checkout: settings.checkout || '', group_adults: '2', no_rooms: '1' });
      return 'https://www.booking.com/searchresults.html?' + booking.toString();
    }
    var airbnb = new URLSearchParams({ query: destination, checkin: settings.checkin || '', checkout: settings.checkout || '', date_picker_type: 'calendar' });
    airbnb.append('refinement_paths[]', '/homes');
    return 'https://www.airbnb.com/s/homes?' + airbnb.toString();
  }

  function lodgingHeaderHtml() {
    if (!state.settings || state.settings.categories.indexOf('hotels') < 0) return '';
    return '<section class="auto-place-lodging-providers"><div><i class="fa-solid fa-bed"></i><span><strong>השוואת לינה לתאריכים שבחרת</strong><small>' + escapeHtml(state.settings.checkin) + ' — ' + escapeHtml(state.settings.checkout) + '</small></span></div><nav><a target="_blank" rel="noopener" href="' + escapeHtml(lodgingSearchUrl('booking')) + '"><i class="fa-solid fa-hotel"></i> חיפוש ב־Booking</a><a target="_blank" rel="noopener" href="' + escapeHtml(lodgingSearchUrl('airbnb')) + '"><i class="fa-solid fa-house"></i> חיפוש ב־Airbnb</a></nav><p>המחירים והזמינות נבדקים באתר הספק. תוצאות מקומיות מוצגות למטה כדי שתוכל להשוות ולבחור.</p></section>';
  }

  async function resolveOrigin(settings, trip) {
    if (settings.originMode === 'gps') return gpsPosition();
    if (settings.originMode === 'custom') {
      if (!settings.originText) throw new Error('יש לכתוב כתובת או שם מקום לנקודת המוצא.');
      return geocode(settings.originText + ', ' + trip.city + ', ' + trip.country);
    }
    return geocode(trip.city + ', ' + trip.country);
  }

  function addMinutes(time, amount) {
    var parts = time.split(':').map(Number);
    var total = parts[0] * 60 + parts[1] + amount;
    return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  function timeMinutes(time) {
    var parts = String(time || '00:00').split(':').map(Number);
    return (parts[0] || 0) * 60 + (parts[1] || 0);
  }

  function preferredTime(place, settings) {
    var minimum = timeMinutes(settings.startTime);
    var target = minimum;
    if (settings.smartTimes) {
      if (place.categoryKey === 'food' || place.categoryKey === 'kosher') target = Math.max(minimum, 12 * 60 + 30);
      else if (place.categoryKey === 'shopping') target = Math.max(minimum, 16 * 60);
      else if (place.categoryKey === 'museums') target = Math.max(minimum, 10 * 60);
      else if (place.categoryKey === 'nature') target = Math.max(minimum, 9 * 60);
      else if (place.categoryKey === 'hotels') target = Math.max(minimum, 15 * 60);
    }
    return String(Math.floor(target / 60)).padStart(2, '0') + ':' + String(target % 60).padStart(2, '0');
  }

  function occupiedFor(date, trip, proposal) {
    return (trip.activities || []).filter(function (item) { return item.date === date && !item.canceled; })
      .map(function (item) { return { start: timeMinutes(item.time), end: timeMinutes(item.time) + Number(item.duration || 60) }; })
      .concat((trip.savedPlaces || []).filter(function (item) { return item.date === date && !item.canceled; })
        .map(function (item) { return { start: timeMinutes(item.time), end: timeMinutes(item.time) + Number(item.duration || 90) }; }))
      .concat((proposal || []).filter(function (item) { return item.date === date && item.time; })
        .map(function (item) { return { start: timeMinutes(item.time), end: timeMinutes(item.time) + Number(item.duration || 90) }; }));
  }

  function nextFreeTime(date, preferred, duration, gap, trip, scheduled) {
    var cursor = timeMinutes(preferred);
    var occupied = occupiedFor(date, trip, scheduled);
    while (cursor < 22 * 60) {
      var end = cursor + duration;
      var conflict = occupied.some(function (slot) { return cursor < slot.end + gap && end + gap > slot.start; });
      if (!conflict) return String(Math.floor(cursor / 60)).padStart(2, '0') + ':' + String(cursor % 60).padStart(2, '0');
      cursor += 15;
    }
    return addMinutes(preferred, 15);
  }

  function buildProposal(candidates, settings, trip) {
    var existingNames = {};
    (trip.savedPlaces || []).forEach(function (place) { existingNames[String(place.name).toLowerCase()] = true; });
    (trip.activities || []).forEach(function (activity) { existingNames[String(activity.title || '').toLowerCase()] = true; });
    var available = candidates.filter(function (place) {
      if (existingNames[String(place.name).toLowerCase()]) return false;
      if (settings.minimumRating && (!place.rating || place.rating < settings.minimumRating)) return false;
      if (settings.requireWebsite && !place.officialUrl) return false;
      if (settings.requireHours && !place.openingHours) return false;
      if (settings.wheelchair && !place.wheelchair) return false;
      if (settings.familyFriendly && !place.familyFriendly) return false;
      return true;
    });
    available.sort(function (first, second) {
      var firstPreference = (settings.preferFree && first.freeEntry ? 3 : 0) + (settings.weatherAware && state.rainyDates && state.rainyDates.length && first.indoor ? 2 : 0);
      var secondPreference = (settings.preferFree && second.freeEntry ? 3 : 0) + (settings.weatherAware && state.rainyDates && state.rainyDates.length && second.indoor ? 2 : 0);
      if (firstPreference !== secondPreference) return secondPreference - firstPreference;
      if (settings.sortBy === 'rating') return (second.rating || 0) - (first.rating || 0) || second.informationScore - first.informationScore || first.distance - second.distance;
      if (settings.sortBy === 'information') return second.informationScore - first.informationScore || first.distance - second.distance;
      if (settings.sortBy === 'random') return Math.random() - 0.5;
      if (settings.sortBy === 'distance') return first.distance - second.distance;
      return (second.rating || 0) - (first.rating || 0) || second.informationScore - first.informationScore || first.distance - second.distance;
    });
    var needed = settings.dates.length * settings.perDay;
    var chosen = [];
    var categories = settings.categories.length ? settings.categories : Object.keys(categoryLabels);
    while (available.length && chosen.length < needed) {
      var desired = categories[chosen.length % categories.length];
      var index = available.findIndex(function (place) { return place.categoryKey === desired; });
      if (index < 0) index = 0;
      chosen.push(available.splice(index, 1)[0]);
    }
    var result = chosen.map(function (place, index) {
      var dayIndex = index % settings.dates.length;
      return Object.assign({}, place, {
        id: 'auto-place-' + Date.now() + '-' + index,
        date: settings.dates[dayIndex],
        time: '',
        duration: settings.duration,
        autoGenerated: true,
        autoSearchCategory: place.categoryKey,
        autoRadius: settings.radius,
        autoOrigin: state.origin,
        selected: true
      });
    });
    settings.dates.forEach(function (date) {
      var day = result.filter(function (place) { return place.date === date; });
      var cursor = state.origin;
      day.forEach(function (_, index) {
        var remaining = day.slice(index);
        remaining.sort(function (first, second) {
          return distance(cursor.lat, cursor.lon, first.lat, first.lon) - distance(cursor.lat, cursor.lon, second.lat, second.lon);
        });
        var nearest = remaining[0];
        var currentIndex = result.indexOf(day[index]);
        var nearestIndex = result.indexOf(nearest);
        var currentTime = result[currentIndex].time;
        var legDistance = distance(cursor.lat, cursor.lon, nearest.lat, nearest.lon);
        result[currentIndex] = nearest;
        result[nearestIndex] = day[index];
        result[currentIndex].time = currentTime;
        result[currentIndex].travelFromPreviousMinutes = Math.max(5, Math.round(legDistance / 75));
        cursor = nearest;
      });
    });
    var scheduled = [];
    settings.dates.forEach(function (date) {
      result.filter(function (place) { return place.date === date; }).forEach(function (place) {
        var preferred = preferredTime(place, settings);
        place.time = nextFreeTime(date, preferred, settings.duration, settings.gap + Number(place.travelFromPreviousMinutes || 0), trip, scheduled);
        scheduled.push(place);
      });
    });
    if (settings.dailyBudget) {
      settings.dates.forEach(function (date) {
        var spent = 0;
        result.filter(function (place) { return place.date === date; }).forEach(function (place) {
          spent += place.costEstimate || 0;
          if (spent > settings.dailyBudget) place.selected = false;
        });
      });
    }
    return result;
  }

  async function weatherFor(origin, dates) {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + origin.lat + '&longitude=' + origin.lon +
      '&daily=precipitation_probability_max&timezone=auto&forecast_days=16';
    try {
      var response = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 10000);
      var data = await response.json();
      var rainy = [];
      (data.daily && data.daily.time || []).forEach(function (date, index) {
        if (dates.indexOf(date) >= 0 && Number(data.daily.precipitation_probability_max[index] || 0) >= 45) rainy.push(date);
      });
      return rainy;
    } catch (error) { return []; }
  }

  async function findProposalWithRetries(settings, status) {
    var lastError = null;
    var result = { candidates: [], proposal: [], attempts: 0 };
    for (var attempt = 1; attempt <= 3; attempt++) {
      result.attempts = attempt;
      var expandedRadius = Math.round(Number(settings.radius) * (1 + (attempt - 1) * 0.5));
      status.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> מחפש מקומות — ניסיון ' + attempt + ' מתוך 3' +
        (attempt > 1 ? ' · מרחיב את אזור החיפוש' : '') + '…';
      try {
        var data = await overpass(queryFor(settings.categories, expandedRadius, state.origin, settings.freeTerm));
        result.candidates = normalizeCandidates(data, state.origin);
        result.proposal = buildProposal(result.candidates, settings, state.trip);
        if (result.proposal.length) return result;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError && !result.candidates.length) throw lastError;
    return result;
  }

  function renderPreview() {
    var preview = dialog.querySelector('[data-auto-place-preview]');
    var actions = dialog.querySelector('[data-auto-place-preview-actions]');
    if (!state.proposal.length) {
      preview.innerHTML = lodgingHeaderHtml() + '<div class="auto-place-empty"><i class="fa-solid fa-map-location-dot"></i><strong>לא נמצאו מספיק מקומות מתאימים</strong><span>נסה להגדיל את המרחק או לבחור סוגי מקום נוספים. לחיפוש מלונות אפשר להמשיך ישירות לספקים שמעל.</span></div>';
      actions.hidden = true;
      return;
    }
    var groups = {};
    state.proposal.forEach(function (place) {
      (groups[place.date] = groups[place.date] || []).push(place);
    });
    var dates = dateOptions(state.trip);
    preview.innerHTML = lodgingHeaderHtml() + state.settings.dates.map(function (date) {
      var label = (dates.find(function (item) { return item.value === date; }) || {}).label || date;
      var dayPlaces = groups[date] || [];
      return '<section class="auto-place-preview-day" data-auto-preview-date="' + escapeHtml(date) + '"><header><strong>' + escapeHtml(label) + '</strong><span data-auto-day-count>' + dayPlaces.length + ' פעילויות</span><button type="button" data-auto-replace-day="' + escapeHtml(date) + '"><i class="fa-solid fa-rotate"></i> החלף את הפעילויות ביום</button></header>' +
        (dayPlaces.length ? '' : '<p class="auto-place-preview-empty-day" data-auto-empty-day>עדיין לא נמצא מקום מתאים ליום הזה. אפשר להרחיב את הרדיוס או להפחית סינון.</p>') +
        dayPlaces.map(function (place) {
          var index = state.proposal.indexOf(place);
          var rating = place.rating ? '<span class="auto-place-rating"><i class="fa-solid fa-star"></i>' + place.rating.toFixed(1) + '</span>' : '<span class="auto-place-rating muted">ללא דירוג זמין</span>';
          var daySelect = dates.map(function (item) { return '<option value="' + escapeHtml(item.value) + '"' + (item.value === place.date ? ' selected' : '') + '>' + escapeHtml(item.label) + '</option>'; }).join('');
          var costLabel = window.TravelMateCurrency && window.TravelMateCurrency.formatFromEuros ? window.TravelMateCurrency.formatFromEuros(place.costEstimate || 0) : '€' + (place.costEstimate || 0);
          return '<article class="auto-place-preview-item' + (place.selected === false ? ' excluded' : '') + '" data-auto-preview-index="' + index + '"><button type="button" class="auto-place-choice" data-auto-place-toggle="' + index + '" aria-pressed="' + (place.selected === false ? 'false' : 'true') + '" aria-label="בחירת המקום"><span><i class="fa-solid fa-check"></i></span></button>' +
            '<img class="auto-place-preview-image" src="' + escapeHtml(place.image || '') + '" alt="" loading="lazy" onerror="this.hidden=true">' +
            '<span class="auto-place-preview-time"><input type="time" value="' + escapeHtml(place.time) + '" data-auto-place-time="' + index + '" aria-label="שעת הפעילות"></span><span class="auto-place-preview-copy"><strong>' + escapeHtml(place.name) +
            '</strong><small>' + escapeHtml(place.category) + ' · ' + (place.distance < 1000 ? Math.round(place.distance) + ' מ׳' : (place.distance / 1000).toFixed(1) + ' ק״מ') +
            '</small><span class="auto-place-meta">' + rating + '<span><i class="fa-solid fa-person-walking"></i> כ־' + (place.travelFromPreviousMinutes || 5) + ' דק׳ מהתחנה הקודמת</span><span><i class="fa-solid fa-coins"></i> כ־' + escapeHtml(costLabel) + '</span>' + (place.officialUrl ? '<span><i class="fa-solid fa-globe"></i> אתר רשמי</span>' : '') + (place.openingHours ? '<span><i class="fa-regular fa-clock"></i> שעות זמינות</span>' : '') + '</span></span>' +
            '<button type="button" class="auto-place-details-button" data-auto-place-details="' + index + '" aria-expanded="false"><i class="fa-solid fa-circle-info"></i><span>פרטים</span></button><label class="auto-place-day-select"><span>העבר ליום אחר</span><select data-auto-place-date="' + index + '" aria-label="העברת המקום ליום אחר">' + daySelect + '</select></label>' +
            '<div class="auto-place-details" data-auto-place-details-panel="' + index + '" hidden><p>' + escapeHtml(place.description) + '</p><dl>' +
            (place.address ? '<div><dt>כתובת</dt><dd>' + escapeHtml(place.address) + '</dd></div>' : '') +
            (place.openingHours ? '<div><dt>שעות פתיחה</dt><dd>' + escapeHtml(place.openingHours) + '</dd></div>' : '') +
            (place.phone ? '<div><dt>טלפון</dt><dd>' + escapeHtml(place.phone) + '</dd></div>' : '') +
            '</dl><div class="auto-place-detail-links">' +
            '<a href="' + escapeHtml(place.ratingsUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-star"></i> דירוגים ב־Google</a>' +
            (place.officialUrl ? '<a href="' + escapeHtml(place.officialUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> אתר המקום</a>' : '') +
            (place.categoryKey === 'hotels' ? '<a href="' + escapeHtml(lodgingSearchUrl('booking', place)) + '" target="_blank" rel="noopener"><i class="fa-solid fa-hotel"></i> Booking לתאריכים</a><a href="' + escapeHtml(lodgingSearchUrl('airbnb', place)) + '" target="_blank" rel="noopener"><i class="fa-solid fa-house"></i> Airbnb לתאריכים</a>' : '') +
            '<a href="' + escapeHtml(place.sourceUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-map"></i> מפה</a></div></div></article>';
        }).join('') + '</section>';
    }).join('');
    var mapPlaces = state.proposal.slice();
    if (mapPlaces.length) {
      var mapParams = new URLSearchParams({
        api: '1',
        origin: state.origin.lat + ',' + state.origin.lon,
        destination: mapPlaces[mapPlaces.length - 1].lat + ',' + mapPlaces[mapPlaces.length - 1].lon,
        travelmode: 'walking'
      });
      if (mapPlaces.length > 1) mapParams.set('waypoints', mapPlaces.slice(0, -1).map(function (place) { return place.lat + ',' + place.lon; }).join('|'));
      preview.insertAdjacentHTML('beforeend', '<section class="auto-place-map"><header><strong><i class="fa-solid fa-map-location-dot"></i> מפת המסלול המוצע</strong><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?' + escapeHtml(mapParams.toString()) + '">פתיחה במפה</a></header><div class="auto-place-map-points">' + mapPlaces.map(function (place, index) { return '<a target="_blank" rel="noopener" href="' + escapeHtml(place.sourceUrl) + '"><b>' + (index + 1) + '</b><span>' + escapeHtml(place.name) + '</span></a>'; }).join('') + '</div></section>');
    }
    actions.hidden = false;
  }

  async function createPreview(event) {
    event.preventDefault();
    var scope = state.editScope;
    function currentPreview() { return scope && scope === state.editScope && scope.current(currentTrip()); }
    if (!currentPreview()) return;
    var settings = selectedSettings();
    var status = dialog.querySelector('[data-auto-place-status]');
    if (!settings.dates.length) {
      status.textContent = 'יש לבחור לפחות יום אחד למילוי.';
      return;
    }
    if (!settings.categories.length && !settings.freeTerm) {
      status.textContent = 'יש לבחור לפחות סוג מקום אחד או לכתוב חיפוש חופשי.';
      return;
    }
    if (settings.categories.indexOf('hotels') >= 0 && (!settings.checkin || !settings.checkout || settings.checkout <= settings.checkin)) {
      status.textContent = 'לחיפוש מלונות יש לבחור תאריך כניסה ותאריך יציאה מאוחר יותר.';
      return;
    }
    status.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> מאתר מקומות ובונה מסלול מוצע…';
    dialog.querySelector('[data-auto-place-build]').disabled = true;
    try {
      var origin = await resolveOrigin(settings, state.trip);
      if (!currentPreview()) return;
      state.origin = origin;
      var rainy = settings.weatherAware ? await weatherFor(origin, settings.dates) : [];
      if (!currentPreview()) return;
      state.rainyDates = rainy;
      var searchResult = await findProposalWithRetries(settings, status);
      if (!currentPreview()) return;
      state.candidates = searchResult.candidates;
      state.proposal = searchResult.proposal;
      state.settings = settings;
      status.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> מתאים תמונה אמיתית לכל מקום…';
      await enrichPlaceImages(state.proposal);
      if (!currentPreview()) return;
      renderPreview();
      var previewBody = dialog.querySelector('.auto-place-dialog-body');
      if (previewBody) previewBody.scrollTop = 0;
      status.textContent = 'נבנתה הצעה סביב ' + state.origin.label + (state.rainyDates.length ? ' · ימים עם סיכוי לגשם הותאמו למקומות מקורים.' : '') + ' בדוק ואשר את המקומות הרצויים.';
    } catch (error) {
      if (!currentPreview()) return;
      state.proposal = [];
      renderPreview();
      status.textContent = error.message || 'לא הצלחנו לבנות את התוכנית.';
    } finally {
      if (currentPreview()) dialog.querySelector('[data-auto-place-build]').disabled = false;
    }
  }

  async function applyProposal() {
    var selected = state.proposal.filter(function (place) {
      return place.selected !== false;
    });
    if (!selected.length) {
      dialog.querySelector('[data-auto-place-status]').textContent = 'יש להשאיר לפחות מקום אחד מסומן.';
      return;
    }
    var fresh = currentTrip();
    var scope = state.editScope;
    if (!fresh || !scope?.current(fresh)) return;
    var baseline = JSON.parse(JSON.stringify(fresh));
    await enrichPlaceImages(selected);
    if (scope !== state.editScope || !scope.current(currentTrip())) return;
    if (state.replacementTarget && state.replacementTarget.type === 'activity') {
      var activity = (fresh.activities || []).find(function (item) { return String(item.id) === String(state.replacementTarget.id); });
      if (!activity) return;
      var replacement = selected[0];
      Object.assign(activity, {
        title: replacement.name,
        category: replacement.category,
        description: replacement.description,
        lat: replacement.lat,
        lon: replacement.lon,
        officialUrl: replacement.officialUrl,
        ratingsUrl: replacement.ratingsUrl,
        sourceUrl: replacement.sourceUrl,
        image: replacement.image,
        date: state.replacementTarget.date,
        time: state.replacementTarget.time,
        duration: state.replacementTarget.duration,
        done: false,
        canceled: false
      });
      if (!await saveTrip(fresh, baseline, scope)) return;
      window.TravelMateEvents.emit(window.TravelMateEvents.names.activitiesUpdated, { tripId: fresh.id, source: 'auto-places' });
      closeDialog();
      if (window.showDayToast) window.showDayToast('הפעילות הוחלפה מתוך חיפוש המקומות המלא.');
      return;
    }
    if (state.replacementTarget && state.replacementTarget.type === 'place') {
      var placeIndex = (fresh.savedPlaces || []).findIndex(function (item) { return String(item.id) === String(state.replacementTarget.id); });
      if (placeIndex < 0) return;
      var placeReplacement = Object.assign({}, selected[0], {
        id: fresh.savedPlaces[placeIndex].id,
        date: state.replacementTarget.date,
        time: state.replacementTarget.time,
        duration: state.replacementTarget.duration,
        autoGenerated: true,
        selected: true
      });
      fresh.savedPlaces[placeIndex] = placeReplacement;
      if (!await saveTrip(fresh, baseline, scope)) return;
      window.TravelMateEvents.emit(window.TravelMateEvents.names.activitiesUpdated, { tripId: fresh.id, source: 'auto-places' });
      closeDialog();
      if (window.showDayToast) window.showDayToast('המקום הוחלף מתוך חיפוש המקומות המלא.');
      return;
    }
    fresh.savedPlaces = fresh.savedPlaces || [];
    if (!state.settings.keepExisting) {
      var selectedDates = state.settings.dates;
      fresh.savedPlaces = fresh.savedPlaces.filter(function (place) {
        return !place.autoGenerated || selectedDates.indexOf(place.date) < 0;
      });
    }
    var existing = {};
    fresh.savedPlaces.forEach(function (place) { existing[String(place.name).toLowerCase() + '|' + place.date] = true; });
    selected.forEach(function (place) {
      if (!existing[String(place.name).toLowerCase() + '|' + place.date]) fresh.savedPlaces.push(place);
    });
    if (!await saveTrip(fresh, baseline, scope)) return;
    closeDialog();
    if (window.showDayToast) window.showDayToast('הימים מולאו אוטומטית במקומות שבחרת.');
  }

  function refreshPreviewDayState() {
    dialog.querySelectorAll('[data-auto-preview-date]').forEach(function (section) {
      var items = section.querySelectorAll('.auto-place-preview-item');
      var count = section.querySelector('[data-auto-day-count]');
      var empty = section.querySelector('[data-auto-empty-day]');
      if (count) count.textContent = items.length + ' פעילויות';
      if (!items.length && !empty) {
        section.insertAdjacentHTML('beforeend', '<p class="auto-place-preview-empty-day" data-auto-empty-day>עדיין לא נמצא מקום מתאים ליום הזה.</p>');
      } else if (items.length && empty) {
        empty.remove();
      }
    });
  }

  async function replacePreviewDay(date) {
    var used = {};
    state.proposal.forEach(function (place) { used[String(place.name).toLowerCase()] = true; });
    var alternatives = state.candidates.filter(function (place) { return !used[String(place.name).toLowerCase()]; });
    var dayPlaces = state.proposal.filter(function (place) { return place.date === date; });
    dayPlaces.forEach(function (oldPlace) {
      var index = state.proposal.indexOf(oldPlace);
      var replacementIndex = alternatives.findIndex(function (place) { return place.categoryKey === oldPlace.categoryKey; });
      if (replacementIndex < 0) replacementIndex = 0;
      if (!alternatives[replacementIndex]) return;
      state.proposal[index] = Object.assign({}, alternatives.splice(replacementIndex, 1)[0], {
        id: oldPlace.id,
        date: oldPlace.date,
        time: oldPlace.time,
        duration: oldPlace.duration,
        travelFromPreviousMinutes: oldPlace.travelFromPreviousMinutes,
        autoGenerated: true,
        autoSearchCategory: oldPlace.categoryKey,
        autoRadius: state.settings.radius,
        autoOrigin: state.origin,
        selected: true
      });
    });
    await enrichPlaceImages(state.proposal.filter(function (place) { return place.date === date; }));
    renderPreview();
  }

  function buildDialog(trip) {
    var tripDates = dateOptions(trip);
    var defaultCheckin = tripDates.length ? tripDates[0].value : '';
    var defaultCheckoutDate = tripDates.length ? new Date(tripDates[tripDates.length - 1].value + 'T12:00:00') : new Date();
    defaultCheckoutDate.setDate(defaultCheckoutDate.getDate() + 1);
    var defaultCheckout = defaultCheckoutDate.toISOString().slice(0, 10);
    dialog = document.createElement('section');
    dialog.className = 'auto-place-backdrop';
    dialog.hidden = true;
    dialog.innerHTML = '<div class="auto-place-dialog" role="dialog" aria-modal="true" aria-labelledby="auto-place-title">' +
      '<header><div><small>תכנון בלי הוספה ידנית</small><h2 id="auto-place-title">מילוי ימים אוטומטי</h2><p>בחר מה לחפש, מאיפה מתחילים וכמה פעילויות יהיו בכל יום.</p></div><button type="button" data-auto-place-close aria-label="סגירה"><i class="fa-solid fa-xmark"></i></button></header>' +
      '<div class="auto-place-dialog-body"><form data-auto-place-form><section><h3><span>1</span> מה מעניין אותך?</h3><div class="auto-place-categories">' +
      Object.keys(categoryLabels).map(function (key) { return '<label><input type="checkbox" name="category" value="' + key + '"' + (key === 'attractions' || key === 'museums' ? ' checked' : '') + '><span><i class="fa-solid fa-check"></i>' + categoryLabels[key] + '</span></label>'; }).join('') +
      '</div><div class="auto-place-stay-dates" data-auto-stay-dates hidden><div><i class="fa-solid fa-bed"></i><span><strong>תאריכי השהייה</strong><small>התאריכים יעברו אוטומטית לחיפוש ב־Booking וב־Airbnb</small></span></div><div class="auto-place-grid"><label class="auto-place-field"><span>כניסה</span><input name="checkin" type="date" value="' + escapeHtml(defaultCheckin) + '"></label><label class="auto-place-field"><span>יציאה</span><input name="checkout" type="date" value="' + escapeHtml(defaultCheckout) + '"></label></div></div><label class="auto-place-field wide"><span>חיפוש חופשי נוסף</span><input name="freeTerm" type="search" placeholder="לדוגמה: בתי כנסת, שווקים או פארקי שעשועים"></label></section>' +
      '<section><h3><span>2</span> נקודת מוצא ומרחק</h3><div class="auto-place-origins"><label><input type="radio" name="originMode" value="destination" checked><span><i class="fa-solid fa-city"></i><strong>מרכז היעד</strong><small>' + escapeHtml(trip.city) + '</small></span></label><label><input type="radio" name="originMode" value="gps"><span><i class="fa-solid fa-location-crosshairs"></i><strong>המיקום שלי</strong><small>GPS בזמן השימוש</small></span></label><label><input type="radio" name="originMode" value="custom"><span><i class="fa-solid fa-hotel"></i><strong>כתובת או מלון</strong><small>נקודת מוצא קבועה</small></span></label></div>' +
      '<label class="auto-place-field wide" data-auto-origin-text hidden><span>שם המלון, כתובת או מקום</span><input name="originText" placeholder="לדוגמה: Hotel Central, Prague"></label><div class="auto-place-grid"><label class="auto-place-field"><span>מרחק מרבי</span><select name="radius"><option value="1000">1 ק״מ</option><option value="3000" selected>3 ק״מ</option><option value="5000">5 ק״מ</option><option value="10000">10 ק״מ</option><option value="20000">20 ק״מ</option></select></label><label class="auto-place-field"><span>פעילויות בכל יום</span><select name="perDay"><option value="1">1</option><option value="2">2</option><option value="3" selected>3</option><option value="4">4</option><option value="5">5</option></select></label></div></section>' +
      '<section><h3><span>3</span> איך לבחור את המקומות?</h3><div class="auto-place-grid"><label class="auto-place-field"><span>סדר עדיפות</span><select name="sortBy"><option value="recommended" selected>מומלצים — דירוג, מידע ומרחק</option><option value="rating">דירוג גבוה קודם</option><option value="distance">הכי קרוב קודם</option><option value="information">הכי הרבה מידע קודם</option><option value="random">גיוון והפתעה</option></select></label><label class="auto-place-field"><span>דירוג מינימלי, כשקיים במקור</span><select name="minimumRating"><option value="0" selected>ללא סינון</option><option value="3.5">3.5 ומעלה</option><option value="4">4.0 ומעלה</option><option value="4.5">4.5 ומעלה</option></select></label><label class="auto-place-field"><span>קצב הטיול</span><select name="pace"><option value="relaxed">רגוע — 2 פעילויות</option><option value="balanced" selected>מאוזן — 3 פעילויות</option><option value="intensive">עמוס — 5 פעילויות</option><option value="custom">לפי הבחירה שלי</option></select></label><label class="auto-place-field"><span>תקציב יומי משוער לאדם</span><select name="dailyBudget"><option value="0" selected>ללא מגבלה</option><option value="25">עד €25</option><option value="50">עד €50</option><option value="100">עד €100</option><option value="200">עד €200</option></select></label></div><div class="auto-place-switches"><label><input type="checkbox" name="requireWebsite"><span><i class="fa-solid fa-globe"></i><b>רק עם אתר רשמי</b></span></label><label><input type="checkbox" name="requireHours"><span><i class="fa-regular fa-clock"></i><b>רק עם שעות פתיחה</b></span></label><label><input type="checkbox" name="weatherAware" checked><span><i class="fa-solid fa-cloud-sun"></i><b>התאמה למזג האוויר</b></span></label><label><input type="checkbox" name="familyFriendly"><span><i class="fa-solid fa-children"></i><b>מתאים למשפחה</b></span></label><label><input type="checkbox" name="wheelchair"><span><i class="fa-solid fa-wheelchair"></i><b>נגיש לכיסא גלגלים</b></span></label><label><input type="checkbox" name="preferFree"><span><i class="fa-solid fa-piggy-bank"></i><b>העדף מקומות חינמיים</b></span></label></div><p class="auto-place-note"><i class="fa-solid fa-circle-info"></i> המסלול יסודר אוטומטית לפי קרבה וזמן מעבר. דירוג ומאפייני נגישות מוצגים רק כאשר מקור המקומות מספק אותם.</p></section>' +
      '<section><h3><span>4</span> ימים ושעות</h3><div class="auto-place-days">' + dateOptions(trip).map(function (date) { return '<label><input type="checkbox" name="date" value="' + date.value + '" checked><span>' + escapeHtml(date.label) + '</span></label>'; }).join('') + '</div><div class="auto-place-grid three"><label class="auto-place-field"><span>השעה המוקדמת ביותר</span><input type="time" name="startTime" value="09:30"></label><label class="auto-place-field"><span>משך פעילות</span><select name="duration"><option value="60">שעה</option><option value="90" selected>שעה וחצי</option><option value="120">שעתיים</option><option value="180">3 שעות</option></select></label><label class="auto-place-field"><span>זמן מעבר</span><select name="gap"><option value="15">15 דקות</option><option value="30" selected>30 דקות</option><option value="45">45 דקות</option><option value="60">שעה</option></select></label></div><div class="auto-place-switches single"><label><input type="checkbox" name="smartTimes" checked><span><i class="fa-solid fa-clock"></i><b>בחר שעות חכמות לפי סוג המקום והזמן הפנוי ביום</b></span></label></div><label class="auto-place-keep"><input type="checkbox" name="keepExisting" checked><span><i class="fa-solid fa-lock"></i><strong>שמור את מה שכבר תכננתי</strong><small>המילוי האוטומטי בודק את הפעילויות הקיימות ומחפש חלונות פנויים ללא חפיפה.</small></span></label></section>' +
      '<p class="auto-place-status" data-auto-place-status role="status">התוכנית תוצג לבדיקה לפני שהיא נשמרת.</p><button class="auto-place-build" type="submit" data-auto-place-build><i class="fa-solid fa-wand-magic-sparkles"></i> בנה לי הצעה</button></form>' +
      '<div class="auto-place-preview" data-auto-place-preview></div></div><footer data-auto-place-preview-actions hidden><button type="button" data-auto-place-back>שינוי ההגדרות</button><button type="button" class="primary" data-auto-place-apply><i class="fa-solid fa-calendar-check"></i> מילוי הימים שסומנו</button></footer></div>';
    document.body.appendChild(dialog);
    dialog.querySelector('[data-auto-place-form]').addEventListener('submit', createPreview);
    function updateStayDatesVisibility() {
      var hotelInput = dialog.querySelector('[name="category"][value="hotels"]');
      dialog.querySelector('[data-auto-stay-dates]').hidden = !hotelInput.checked;
    }
    dialog.querySelectorAll('[name="category"]').forEach(function (input) { input.addEventListener('change', updateStayDatesVisibility); });
    updateStayDatesVisibility();
    dialog.querySelectorAll('.auto-place-switches label').forEach(function (label) {
      var input = label.querySelector('input[type="checkbox"]');
      if (!input) return;
      label.addEventListener('click', function (event) {
        event.preventDefault();
        input.checked = !input.checked;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    dialog.querySelectorAll('[name="originMode"]').forEach(function (input) {
      input.addEventListener('change', function () {
        dialog.querySelector('[data-auto-origin-text]').hidden = input.form.elements.originMode.value !== 'custom';
      });
    });
    dialog.querySelector('[data-auto-place-close]').addEventListener('click', closeDialog);
    dialog.querySelector('[data-auto-place-back]').addEventListener('click', function () {
      state.proposal = [];
      dialog.querySelector('[data-auto-place-preview]').innerHTML = '';
      dialog.querySelector('[data-auto-place-preview-actions]').hidden = true;
      dialog.querySelector('[data-auto-place-form]').hidden = false;
      dialog.querySelector('[data-auto-place-status]').textContent = 'אפשר לשנות את ההגדרות ולבנות הצעה חדשה.';
    });
    dialog.querySelector('[data-auto-place-apply]').addEventListener('click', async function (event) {
      var button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      try { await applyProposal(); } finally { button.disabled = false; }
    });
    dialog.addEventListener('change', function (event) {
      var dateInput = event.target.closest('[data-auto-place-date]');
      var timeInput = event.target.closest('[data-auto-place-time]');
      if (!dateInput && !timeInput) return;
      var index = Number((dateInput || timeInput).dataset.autoPlaceDate || (dateInput || timeInput).dataset.autoPlaceTime);
      var place = state.proposal[index];
      if (!place) return;
      var requestedDate = dateInput ? dateInput.value : place.date;
      var requestedTime = timeInput ? timeInput.value : place.time;
      var others = state.proposal.filter(function (_, itemIndex) { return itemIndex !== index; });
      var safeTime = nextFreeTime(requestedDate, requestedTime, Number(place.duration || state.settings.duration || 90), Number(state.settings.gap || 30), state.trip, others);
      place.date = requestedDate;
      place.time = safeTime;
      var item = (dateInput || timeInput).closest('[data-auto-preview-index]');
      var timeField = item && item.querySelector('[data-auto-place-time]');
      if (timeField) timeField.value = safeTime;
      if (dateInput && item) {
        var destinationDay = dialog.querySelector('[data-auto-preview-date="' + requestedDate + '"]');
        if (destinationDay) destinationDay.appendChild(item);
        refreshPreviewDayState();
      }
      dialog.querySelector('[data-auto-place-status]').textContent = safeTime === requestedTime ?
        'היום והשעה עודכנו בהצעה.' : 'השעה שבחרת הייתה תפוסה, לכן הפעילות הועברה אוטומטית לחלון הפנוי הקרוב: ' + safeTime + '.';
    });
    dialog.addEventListener('click', function (event) {
      var externalLink = event.target.closest('.auto-place-detail-links a,.auto-place-map a');
      if (externalLink) {
        event.stopPropagation();
        return;
      }
      var toggle = event.target.closest('[data-auto-place-toggle]');
      if (toggle) {
        event.preventDefault();
        event.stopPropagation();
        var toggleIndex = Number(toggle.dataset.autoPlaceToggle);
        var toggledPlace = state.proposal[toggleIndex];
        if (!toggledPlace) return;
        toggledPlace.selected = toggledPlace.selected === false;
        toggle.setAttribute('aria-pressed', String(toggledPlace.selected !== false));
        var toggledItem = toggle.closest('.auto-place-preview-item');
        if (toggledItem) toggledItem.classList.toggle('excluded', toggledPlace.selected === false);
        return;
      }
      var replaceDay = event.target.closest('[data-auto-replace-day]');
      if (replaceDay) {
        replacePreviewDay(replaceDay.dataset.autoReplaceDay);
        return;
      }
      var button = event.target.closest('[data-auto-place-details]');
      if (!button) return;
      var panel = dialog.querySelector('[data-auto-place-details-panel="' + button.dataset.autoPlaceDetails + '"]');
      if (!panel) return;
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
      var label = button.querySelector('span');
      if (label) label.textContent = panel.hidden ? 'פרטים' : 'סגירה';
    });
  }

  function openDialog() {
    state.trip = currentTrip();
    if (!state.trip) return;
    state.editScope = window.TravelMateTripStore.captureEditScope(state.trip);
    if (!dialog) buildDialog(state.trip);
    state.replacementTarget = null;
    state.candidates = [];
    state.proposal = [];
    var form = dialog.querySelector('[data-auto-place-form]');
    form.hidden = false;
    form.querySelectorAll('[name="category"]').forEach(function (input) { input.checked = input.value === 'attractions' || input.value === 'museums'; });
    form.querySelectorAll('[name="date"]').forEach(function (input) { input.checked = true; });
    form.elements.pace.value = 'balanced';
    dialog.querySelector('[data-auto-place-preview]').innerHTML = '';
    dialog.querySelector('[data-auto-place-preview-actions]').hidden = true;
    dialog.querySelector('[data-auto-place-status]').textContent = 'התוכנית תוצג לבדיקה לפני שהיא נשמרת.';
    dialog.querySelector('#auto-place-title').textContent = 'מילוי ימים אוטומטי';
    dialog.querySelector('[data-auto-place-apply]').innerHTML = '<i class="fa-solid fa-calendar-check"></i> מילוי הימים שסומנו';
    dialog.hidden = false;
    document.body.classList.add('auto-place-open');
    var dialogBody = dialog.querySelector('.auto-place-dialog-body');
    if (dialogBody) dialogBody.scrollTop = 0;
    dialog.querySelector('[data-auto-place-close]').focus();
  }

  function openActivityReplacement(activityId) {
    var trip = currentTrip();
    var activity = trip && (trip.activities || []).find(function (item) { return String(item.id) === String(activityId); });
    if (!activity) return;
    state.trip = trip;
    state.editScope = window.TravelMateTripStore.captureEditScope(trip);
    if (!dialog) buildDialog(trip);
    state.replacementTarget = { type: 'activity', id: activity.id, date: activity.date, time: activity.time || '09:30', duration: Number(activity.duration || 90) };
    state.candidates = [];
    state.proposal = [];
    var form = dialog.querySelector('[data-auto-place-form]');
    form.hidden = false;
    form.querySelectorAll('[name="category"]').forEach(function (input) { input.checked = input.value === activityCategory(activity.category); });
    form.querySelectorAll('[name="date"]').forEach(function (input) { input.checked = input.value === activity.date; });
    form.elements.perDay.value = '1';
    form.elements.pace.value = 'custom';
    form.elements.startTime.value = activity.time || '09:30';
    var requestedDuration = String(activity.duration || 90);
    form.elements.duration.value = [].some.call(form.elements.duration.options, function (option) { return option.value === requestedDuration; }) ? requestedDuration : '90';
    form.elements.keepExisting.checked = true;
    form.elements.freeTerm.value = '';
    dialog.querySelector('#auto-place-title').textContent = 'החלפת פעילות באמצעות חיפוש מקומות';
    dialog.querySelector('[data-auto-place-status]').textContent = 'בחר סוג מקום והעדפות. היום והשעה של הפעילות יישמרו.';
    dialog.querySelector('[data-auto-place-preview]').innerHTML = '';
    dialog.querySelector('[data-auto-place-preview-actions]').hidden = true;
    dialog.querySelector('[data-auto-place-apply]').innerHTML = '<i class="fa-solid fa-rotate"></i> החלף בפעילות שסומנה';
    dialog.hidden = false;
    document.body.classList.add('auto-place-open');
    dialog.querySelector('[data-auto-place-close]').focus();
  }

  function openPlaceReplacement(placeId) {
    var trip = currentTrip();
    var place = trip && (trip.savedPlaces || []).find(function (item) { return String(item.id) === String(placeId); });
    if (!place) return;
    state.trip = trip;
    state.editScope = window.TravelMateTripStore.captureEditScope(trip);
    if (!dialog) buildDialog(trip);
    state.replacementTarget = { type: 'place', id: place.id, date: place.date, time: place.time || '09:30', duration: Number(place.duration || 90) };
    state.candidates = [];
    state.proposal = [];
    var form = dialog.querySelector('[data-auto-place-form]');
    form.hidden = false;
    form.querySelectorAll('[name="category"]').forEach(function (input) { input.checked = input.value === activityCategory(place.autoSearchCategory || place.category); });
    form.querySelectorAll('[name="date"]').forEach(function (input) { input.checked = input.value === place.date; });
    form.elements.perDay.value = '1';
    form.elements.pace.value = 'custom';
    form.elements.startTime.value = place.time || '09:30';
    form.elements.keepExisting.checked = true;
    form.elements.freeTerm.value = '';
    dialog.querySelector('#auto-place-title').textContent = 'החלפת מקום באמצעות חיפוש מלא';
    dialog.querySelector('[data-auto-place-status]').textContent = 'בחר סוג מקום והעדפות. היום והשעה הקיימים יישמרו.';
    dialog.querySelector('[data-auto-place-preview]').innerHTML = '';
    dialog.querySelector('[data-auto-place-preview-actions]').hidden = true;
    dialog.querySelector('[data-auto-place-apply]').innerHTML = '<i class="fa-solid fa-rotate"></i> החלף במקום שסומן';
    dialog.hidden = false;
    document.body.classList.add('auto-place-open');
    dialog.querySelector('[data-auto-place-close]').focus();
  }

  function closeDialog() {
    if (!dialog) return;
    state.editScope = null;
    dialog.hidden = true;
    document.body.classList.remove('auto-place-open');
  }

  async function replacementFor(placeId) {
    var trip = currentTrip();
    if (!trip) return;
    var scope = window.TravelMateTripStore.captureEditScope(trip), baseline = JSON.parse(JSON.stringify(trip));
    var place = (trip.savedPlaces || []).find(function (item) { return item.id === placeId; });
    if (!place) return;
    var origin = place.lat && place.lon ? { lat: Number(place.lat), lon: Number(place.lon), label: place.name } :
      (place.autoOrigin || await geocode(trip.city + ', ' + trip.country));
    var radius = Number(place.autoRadius || 3000);
    var category = place.autoSearchCategory || 'attractions';
    var statusEvent = new CustomEvent('travelmate:auto-place-replacing', { detail: { id: placeId, loading: true } });
    document.dispatchEvent(statusEvent);
    try {
      var data = await overpass(queryFor([category], radius, origin, ''));
      var candidates = normalizeCandidates(data, origin);
      var used = {};
      (trip.savedPlaces || []).forEach(function (item) { used[String(item.name).toLowerCase()] = true; });
      var replacement = candidates.find(function (candidate) { return !used[String(candidate.name).toLowerCase()]; });
      if (!replacement) throw new Error('לא נמצא מקום חלופי באזור. נסה להגדיל את המרחק במילוי האוטומטי.');
      await resolvePlaceImage(replacement);
      Object.assign(place, replacement, {
        id: placeId,
        date: place.date,
        time: place.time,
        duration: place.duration || 90,
        autoGenerated: true,
        autoSearchCategory: category,
        autoRadius: radius,
        autoOrigin: origin,
        done: false,
        canceled: false
      });
      if (!await saveTrip(trip, baseline, scope)) return;
      if (window.showDayToast) window.showDayToast('הפעילות הוחלפה אוטומטית ב־' + replacement.name);
    } catch (error) {
      alert(error.message || 'לא הצלחנו להחליף את הפעילות.');
    } finally {
      document.dispatchEvent(new CustomEvent('travelmate:auto-place-replacing', { detail: { id: placeId, loading: false } }));
    }
  }

  function activityCategory(value) {
    var text = String(value || '').toLowerCase();
    if (/אוכל|מסעד|קפה|food|restaurant/.test(text)) return 'food';
    if (/מוז|תרבות|museum|culture/.test(text)) return 'museums';
    if (/טבע|פארק|nature|park/.test(text)) return 'nature';
    if (/קניות|shop/.test(text)) return 'shopping';
    return 'attractions';
  }

  async function replacementForActivity(activityId) {
    var trip = currentTrip();
    if (!trip) return;
    var scope = window.TravelMateTripStore.captureEditScope(trip), baseline = JSON.parse(JSON.stringify(trip));
    var activity = (trip.activities || []).find(function (item) { return item.id === activityId; });
    if (!activity) return;
    document.dispatchEvent(new CustomEvent('travelmate:auto-activity-replacing', { detail: { id: activityId, loading: true } }));
    try {
      var origin = activity.lat && activity.lon ? { lat: activity.lat, lon: activity.lon, label: activity.title } : await geocode(trip.city + ', ' + trip.country);
      var category = activityCategory(activity.category);
      var data = await overpass(queryFor([category], 5000, origin, ''));
      var used = {};
      (trip.activities || []).forEach(function (item) { used[String(item.title).toLowerCase()] = true; });
      (trip.savedPlaces || []).forEach(function (item) { used[String(item.name).toLowerCase()] = true; });
      var replacement = normalizeCandidates(data, origin).find(function (candidate) { return !used[String(candidate.name).toLowerCase()]; });
      if (!replacement) throw new Error('לא נמצאה פעילות חלופית מתאימה באזור.');
      await resolvePlaceImage(replacement);
      Object.assign(activity, {
        title: replacement.name,
        category: replacement.category,
        description: replacement.description,
        lat: replacement.lat,
        lon: replacement.lon,
        officialUrl: replacement.officialUrl,
        ratingsUrl: replacement.ratingsUrl,
        sourceUrl: replacement.sourceUrl,
        image: replacement.image,
        done: false
      });
      if (!await saveTrip(trip, baseline, scope)) return;
      window.TravelMateEvents.emit(window.TravelMateEvents.names.activitiesUpdated, { tripId: trip.id, source: 'auto-places' });
    } catch (error) {
      alert(error.message || 'לא הצלחנו להחליף את הפעילות.');
    } finally {
      document.dispatchEvent(new CustomEvent('travelmate:auto-activity-replacing', { detail: { id: activityId, loading: false } }));
    }
  }

  async function replacementForDay(date) {
    var trip = currentTrip();
    if (!trip) return;
    var activities = (trip.activities || []).filter(function (item) { return item.date === date; });
    var places = (trip.savedPlaces || []).filter(function (item) { return item.date === date; });
    if (!activities.length && !places.length) {
      openDialog();
      return;
    }
    if (!confirm('להחליף אוטומטית את כל הפעילויות והמקומות ביום הזה?')) return;
    for (var activityIndex = 0; activityIndex < activities.length; activityIndex++) {
      await replacementForActivity(activities[activityIndex].id);
    }
    for (var placeIndex = 0; placeIndex < places.length; placeIndex++) {
      await replacementFor(places[placeIndex].id);
    }
    window.TravelMateEvents.emit(window.TravelMateEvents.names.activitiesUpdated, { tripId: trip.id, source: 'auto-places' });
  }

  function install() {
    var places = document.getElementById('places');
    if (!places || !currentTrip() || places.querySelector('[data-auto-place-open]')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'auto-place-launch';
    button.dataset.autoPlaceOpen = '';
    button.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span><strong>מילוי ימים אוטומטי</strong><small>בחר סוגי מקומות, מרחק וכמות פעילויות ליום</small></span><i class="fa-solid fa-arrow-left"></i>';
    var heading = places.querySelector('.section-head');
    if (heading) heading.insertAdjacentElement('afterend', button); else places.prepend(button);
    button.addEventListener('click', openDialog);
    enrichExistingPlaceImages();
  }

  async function enrichExistingPlaceImages() {
    var trip = currentTrip();
    if (!trip || !trip.savedPlaces) return;
    var scope = window.TravelMateTripStore.captureEditScope(trip), baseline = JSON.parse(JSON.stringify(trip));
    var missing = trip.savedPlaces.filter(function (place) {
      return place && place.name && place.autoGenerated && place.imageResolutionVersion !== 2;
    });
    if (!missing.length) return;
    missing.forEach(function (place) { place.image = ''; });
    await enrichPlaceImages(missing);
    if (missing.some(function (place) { return place.image; })) await saveTrip(trip, baseline, scope);
  }

  window.TravelMateAutoPlaces = { open: openDialog, replace: openPlaceReplacement, replaceQuick: replacementFor, replaceActivity: openActivityReplacement, replaceActivityQuick: replacementForActivity, replaceDay: replacementForDay };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && dialog && !dialog.hidden) closeDialog(); });
})();
