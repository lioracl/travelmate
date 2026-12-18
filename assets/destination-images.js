(function () {
  'use strict';

  var CACHE_KEY = 'travelmate-destination-images-v7';
  var FALLBACK = 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1600&q=82';
  var PRAGUE_IMAGE = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/22/Prague_castle_panorama.jpg/1280px-Prague_castle_panorama.jpg';
  var PRAGUE_HERO_IMAGE = 'https://commons.wikimedia.org/wiki/Special:Redirect/file/Prague%20castle%20panorama.jpg';
  var HAIFA_IMAGE = 'https://commons.wikimedia.org/wiki/Special:Redirect/file/Haifa%20Bahai%20Gardens%20-%20landscape.jpg?width=2200';
  function pragueHeroImage() {
    var width = window.matchMedia && window.matchMedia('(max-width: 760px)').matches ? 1200 : 2200;
    return PRAGUE_HERO_IMAGE + '?width=' + width;
  }
  var pending = new Map();

  function normalize(value) {
    return String(value || '').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[׳״'".,]/g, '').replace(/\s+/g, ' ');
  }

  function key(city, country) { return normalize(city) + '|' + normalize(country); }
  function flagCode(country) {
    var aliases = {
      'יפן': 'JP', japan: 'JP', 'איטליה': 'IT', italy: 'IT', 'צכיה': 'CZ', 'צכית': 'CZ', czechia: 'CZ', 'czech republic': 'CZ',
      'ליטא': 'LT', lithuania: 'LT', 'ישראל': 'IL', israel: 'IL', 'גרמניה': 'DE', germany: 'DE', 'צרפת': 'FR', france: 'FR',
      'ספרד': 'ES', spain: 'ES', 'פורטוגל': 'PT', portugal: 'PT', 'יוון': 'GR', greece: 'GR', 'בריטניה': 'GB', 'אנגליה': 'GB', 'united kingdom': 'GB', uk: 'GB',
      'ארצות הברית': 'US', 'ארהב': 'US', usa: 'US', 'united states': 'US', 'קנדה': 'CA', canada: 'CA', 'הולנד': 'NL', netherlands: 'NL',
      'בלגיה': 'BE', belgium: 'BE', 'אוסטריה': 'AT', austria: 'AT', 'שוויץ': 'CH', switzerland: 'CH', 'פולין': 'PL', poland: 'PL',
      'הונגריה': 'HU', hungary: 'HU', 'קרואטיה': 'HR', croatia: 'HR', 'תאילנד': 'TH', thailand: 'TH', 'וייטנאם': 'VN', vietnam: 'VN',
      'הודו': 'IN', india: 'IN', 'סין': 'CN', china: 'CN', 'דרום קוריאה': 'KR', 'south korea': 'KR', 'טורקיה': 'TR', turkey: 'TR',
      'קפריסין': 'CY', cyprus: 'CY', 'גאורגיה': 'GE', georgia: 'GE', 'מקסיקו': 'MX', mexico: 'MX', 'ברזיל': 'BR', brazil: 'BR',
      'ארגנטינה': 'AR', argentina: 'AR', 'אוסטרליה': 'AU', australia: 'AU', 'ניו זילנד': 'NZ', 'new zealand': 'NZ'
    };
    var normalized = normalize(country);
    var code = /^[a-z]{2}$/i.test(normalized) ? normalized.toUpperCase() : aliases[normalized];
    return code || '';
  }
  function flag(country) {
    var code = flagCode(country);
    return code ? String.fromCodePoint.apply(String, code.split('').map(function (letter) { return 127397 + letter.charCodeAt(0); })) : '🌍';
  }
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch (error) { return {}; } }
  function writeCache(cache) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (error) {} }
  function cached(city, country) { return readCache()[key(city, country)] || ''; }

  function wikipediaImage(language, city) {
    var params = new URLSearchParams({ action: 'query', format: 'json', origin: '*', titles: city, prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '1400', redirects: '1' });
    return fetch('https://' + language + '.wikipedia.org/w/api.php?' + params).then(function (response) {
      if (!response.ok) return '';
      return response.json();
    }).then(function (data) {
      var pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      return pages[0] && pages[0].thumbnail ? pages[0].thumbnail.source : '';
    }).catch(function () { return ''; });
  }

  function englishCityName(city) {
    var params = new URLSearchParams({ action: 'query', format: 'json', origin: '*', titles: city, prop: 'langlinks', lllang: 'en', lllimit: '1', redirects: '1' });
    return fetch('https://he.wikipedia.org/w/api.php?' + params).then(function (response) { return response.ok ? response.json() : null; }).then(function (data) {
      var pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      return pages[0] && pages[0].langlinks && pages[0].langlinks[0] ? pages[0].langlinks[0]['*'] : city;
    }).catch(function () { return city; });
  }

  function commonsCityImage(city, searchHint) {
    var params = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: searchHint || city + ' cityscape', gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '1400' });
    return fetch('https://commons.wikimedia.org/w/api.php?' + params).then(function (response) { return response.ok ? response.json() : null; }).then(function (data) {
      var blocked = /map|flag|coat|logo|locator|route|diagram|icon|plan|seal|emblem/i;
      var pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      var match = pages.find(function (page) { var info = page.imageinfo && page.imageinfo[0]; return info && /^image\/(jpeg|webp)$/i.test(info.mime || '') && !blocked.test(page.title || ''); });
      return match && match.imageinfo[0] ? match.imageinfo[0].thumburl || match.imageinfo[0].url : '';
    }).catch(function () { return ''; });
  }

  function resolve(city, country) {
    if (/^(פראג|prague)$/i.test(String(city || '').trim())) return Promise.resolve(PRAGUE_IMAGE);
    if (/^(חיפה|haifa)$/i.test(String(city || '').trim())) return Promise.resolve(HAIFA_IMAGE);
    var cacheKey = key(city, country);
    var saved = cached(city, country);
    if (saved) return Promise.resolve(saved);
    if (pending.has(cacheKey)) return pending.get(cacheKey);
    var normalizedCity = normalize(city);
    var featuredSearch = /^(חיפה|haifa)$/.test(normalizedCity) ? 'Haifa Bahai Gardens panoramic cityscape' :
      (flagCode(country) === 'IL' && /^(תל אביב|tel aviv|tel-aviv)$/.test(normalizedCity) ? 'Tel Aviv skyline Azrieli Towers' : '');
    var request = englishCityName(city).then(function (englishCity) {
      return commonsCityImage(englishCity, featuredSearch);
    }).then(function (url) {
      return url || wikipediaImage('he', city);
    }).then(function (url) {
      return url || wikipediaImage('en', city);
    }).then(function (url) {
      if (url) { var cache = readCache(); cache[cacheKey] = url; writeCache(cache); }
      pending.delete(cacheKey);
      return url || FALLBACK;
    });
    pending.set(cacheKey, request);
    return request;
  }

  function setDestinationImage(element, url) {
    var image = "url('" + url.replace(/'/g, '%27') + "')";
    if (element.classList.contains('custom-hero')) {
      // The trip canvas paints this image; Hero only carries its source.
      element.style.setProperty('--tm-destination-image', image);
    } else {
      element.style.backgroundImage = image;
    }
  }

  function apply(element, city, country) {
    if (!element) return Promise.resolve(FALLBACK);
    var v121 = typeof document !== 'undefined' && document.body && document.body.dataset.screenId === '06';
    // Screen06 has no approved production photo catalog or canonical manual /
    // destination-local-time selection contract yet. Do not treat a search result
    // or the generic travel fallback as owner-approved destination photography.
    if (v121) {
      element.style.removeProperty('--tm-destination-image');
      element.dataset.destinationImage = 'unavailable';
      return Promise.resolve('');
    }
    if (/^(פראג|prague)$/i.test(String(city || '').trim()) && element.classList.contains('custom-hero')) {
      var pragueHeroUrl = pragueHeroImage();
      setDestinationImage(element, pragueHeroUrl);
      element.dataset.destinationImage = 'ready';
      return Promise.resolve(pragueHeroUrl);
    }
    var saved = cached(city, country);
    if (saved) setDestinationImage(element, saved);
    return resolve(city, country).then(function (url) {
      if (element.isConnected) {
        setDestinationImage(element, url);
        element.dataset.destinationImage = 'ready';
      }
      return url;
    });
  }

  window.TravelMateDestinationImages = { fallback: FALLBACK, cached: cached, resolve: resolve, apply: apply, flag: flag, flagCode: flagCode };
})();
