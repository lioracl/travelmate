(function () {
  'use strict';
  if (!document.body.classList.contains('home-page')) return;
  if (window.TravelMateProfile40) return;

  // Read-only Profile uses the admitted Home snapshot and existing user-profile formatter.
  // profile-wizard.js owns real editing; cloud-sync.js owns Auth and mutations;
  // Screen 37 uses only the read interface of TravelMateLearnedProfile.
  // Appearance and voice style use their existing device-local owners.
  // Only the canonical Home overlay entry is used; no URL/router/store is added.
  var screens = ['17', '18', '36', '37', '38', '39', '40', '50', '59', '67', '68'];
  var titles = { '17': 'פרופיל', '18': 'הגדרות', '36': 'עריכת הפרופיל', '37': 'מה MATE למד עליי', '38': 'הגדרות קול ודיבור', '39': 'הגדרות מראה וצבע', '40': 'אבטחה, פרטיות ונתונים', '50':'מצב לא מקוון וסנכרון', '59':'אודות, עזרה וגרסה', '67': 'תמונה ואווטאר', '68': 'הקול של MATE' };
  var marks = { '18': 'gear', '36': 'circle-user', '37': 'heart', '38': 'microphone', '39': 'paint-brush', '40': 'shield-halved', '67': 'camera', '68': 'microphone' };
  var accents = [['blue', 'כחול', '#187aee'], ['purple', 'סגול', '#7f4de4'], ['pink', 'ורוד', '#e64b87'], ['orange', 'כתום', '#eea821'], ['green', 'ירוק', '#17b77e']];
  var session = null, renderCleanups = [], sleeping = false, mateOpening = null;
  function retireMateOpening() {
    if (mateOpening) window.removeEventListener('popstate', mateOpening);
    mateOpening = null;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(name) {
    if (name === 'waveform') {
      var wave = el('i', 'pf40-waveform'); wave.setAttribute('aria-hidden', 'true');
      for (var bar = 0; bar < 5; bar++) wave.append(el('span'));
      return wave;
    }
    var n = el('i', 'fa-solid fa-' + name); n.setAttribute('aria-hidden', 'true'); return n;
  }
  function scope() {
    try {
      var d = window.TravelMateHomeOwner?.snapshot();
      if (!d || d.ready !== true || !Number.isSafeInteger(d.generation) || d.generation < 0) return null;
      return { id: d.tripList?.phase==='signed-out'?'':String(d.user?.id || ''), generation: d.generation };
    } catch (_) { return null; }
  }
  var profileShortcutKey='travelmate:trip-profile-shortcut';
  var claimingTripShortcut=false, shortcutRetry=null;
  function retryTripShortcut() {
    if (shortcutRetry!==null) return;
    shortcutRetry=setTimeout(()=>{shortcutRetry=null;claimTripShortcut();},100);
  }
  function matchesMateSettingsOrigin(before, hint) {
    if (!before || before.key !== hint.entry) return false;
    if (before.url !== null) return before.url === hint.route;
    try {
      var route = new URL(hint.route), tripPage = new URL('trip/custom/index.html', location.href);
      return route.origin === tripPage.origin && route.pathname === tripPage.pathname &&
        route.searchParams.get('id') === hint.trip && route.searchParams.get('owner') === hint.user;
    } catch (_) { return false; }
  }
  async function claimTripShortcut() {
    if (claimingTripShortcut || sleeping || session || new URLSearchParams(location.search).get('screen')!=='01') return;
    var hint;
    try { hint=JSON.parse(sessionStorage.getItem(profileShortcutKey)); } catch (_) {return;}
    if (hint?.phase!=='open' || !(hint.origin==='mate'?['38','68']:['17','18','59']).includes(hint.screen) || hint.expires<Date.now()) return;
    var identity=scope(), cloud=window.TravelMateCloud;
    if (!identity) {retryTripShortcut();return;}
    if (!identity.id || identity.id!==hint.user) return;
    if (!document.querySelector('[data-v121-home] .v121-home-dock') || !window.TravelMateUserProfile) {retryTripShortcut();return;}
    claimingTripShortcut=true;
    try {
      var verified=await cloud?.getSession?.(), token=verified?.access_token?.split('.')[1];
      var claims=token && JSON.parse(atob(token.replace(/-/g,'+').replace(/_/g,'/'))), lineage=claims?.session_id;
      if(hint.origin==='mate'){
        var entry=window.navigation?.currentEntry, before=entry && window.navigation.entries().find(item=>item.index===entry.index-1);
        if(!matchesMateSettingsOrigin(before, hint) || claims?.sub!==identity.id ||
           !(Math.min(Number(claims.exp),Number(verified.expires_at || claims.exp))*1000>Date.now()))return;
      }
      if (!same(identity,scope()) || session || sleeping || hint.expires<Date.now() || cloud!==window.TravelMateCloud ||
          typeof lineage!=='string' || !lineage || lineage!==hint.lineage || verified?.user?.id!==identity.id ||
          new URLSearchParams(location.search).get('screen')!=='01') return;
      var trip=window.TravelMateTripStore?.getTrip(hint.trip,identity.id);
      if (trip?.ownerId!==identity.id || String(trip.id)!==hint.trip) return;
      if (open(hint.screen,document.querySelector('[data-v121-home] h1'))) {
        session.tripShortcut=hint;
        sessionStorage.removeItem(profileShortcutKey);
      } else retryTripShortcut();
    } catch (_) {}
    finally { claimingTripShortcut=false; }
  }
  function returnToTripShortcut(old, fromOverlay) {
    function returnIfCurrent() {
      if (session || sleeping || !same(old.identity,scope()) || history.state?.travelMateHomeOverlay ||
          new URLSearchParams(location.search).get('screen')!=='01') return;
      try {
        sessionStorage.setItem(profileShortcutKey,JSON.stringify({...old.tripShortcut,phase:'return',expires:Date.now()+10000}));
      } catch (_) { return; }
      history.back();
    }
    if (fromOverlay) window.addEventListener('popstate',returnIfCurrent,{once:true});
    else queueMicrotask(returnIfCurrent);
  }

  function same(a, b) { return !!a && !!b && a.id === b.id && a.generation === b.generation; }
  function refresh() {
    if (!session) return false;
    if (sleeping || !session.root.isConnected) { close(true, false); return false; }
    if (!same(session.identity, scope())) {
      var entry = history.state;
      close(false, false);
      // The account event can publish this snapshot before navigation resets its entry.
      // Reconcile a standalone revocation only if that same entry survives the dispatch.
      Promise.resolve().then(function () {
        if (!session && !sleeping && entry && history.state === entry) window.TravelMateHomeNavigation?.closeOverlay('profile40');
      });
      return false;
    }
    return true;
  }
  function on(n, type, fn) {
    var admitted = session;
    function handler(e) { if (session === admitted && refresh()) fn(e); }
    n.addEventListener(type, handler);
    renderCleanups.push(function () { n.removeEventListener(type, handler); });
  }
  function btn(key, text, fn, cls) {
    var b = el('button', cls || '', text); b.type = 'button';
    b.dataset.pf40Command = key; b.dataset.homeAction = 'profile40:' + key;
    b.dataset.actionState = 'DEMO_ONLY';
    on(b, 'click', fn); return b;
  }
  function say(text, state) {
    if (!session) return;
    session.root.dataset.actionState = state || 'DEMO_ONLY';
    var n = session.root.querySelector('[data-pf40-status]');
    if (n) n.textContent = text;
  }
  function unavailable(label, state) {
    say(label + ' — אינו זמין בהדגמה. פעולה בחשבון דורשת חיבור Auth מאומת; לא נשלחה בקשה ולא נשמר שינוי.', state || 'UNAVAILABLE_AUTH');
  }
  function blocked(key, text, glyph, cls, state) {
    var b = btn(key, '', function () { unavailable(text, state); }, cls);
    if (glyph) b.append(icon(glyph)); b.append(el('span', '', text));
    b.dataset.pf40Unavailable = ''; b.dataset.actionState = state || 'UNAVAILABLE_AUTH';
    b.setAttribute('aria-disabled', 'true'); b.setAttribute('aria-describedby', 'pf40-status');
    return b;
  }
  function picture(name, alt) { var im = el('img'); im.src = 'assets/v121-media/' + name + '.jpg'; im.alt = alt || ''; return im; }
  function card(title, cls) { var n = el('section', 'pf40-card ' + (cls || '')); if (title) n.append(el('h2', '', title)); return n; }
  function info(text, tone) { var n = el('p', 'pf40-info ' + (tone || '')); n.append(icon('circle-info'), el('span', '', text)); return n; }
  function row(key, title, sub, glyph, fn, tail, cls) {
    var b = btn(key, '', fn, 'pf40-row ' + (cls || ''));
    if (glyph) b.append(icon(glyph));
    var copy = el('span', 'pf40-row-copy'); copy.append(el('strong', '', title)); if (sub) copy.append(el('small', '', sub));
    b.append(copy, el('span', tail ? 'pf40-pill' : 'pf40-chevron', tail || '‹')); return b;
  }
  function unavailableRow(key, title, sub, glyph, tail, state) {
    var b = row(key, title, sub, glyph, function () { unavailable(title, state); }, tail);
    b.dataset.pf40Unavailable = ''; b.dataset.actionState = state || 'UNAVAILABLE_AUTH';
    b.setAttribute('aria-disabled', 'true'); b.setAttribute('aria-describedby', 'pf40-status'); return b;
  }
  function show(id, focusKey, returning) {
    if (!refresh() || screens.indexOf(String(id)) < 0) return false;
    id = String(id);
    if (id === '40' && !privacyAvailable(session.identity)) return false;
    if (!returning && id !== session.screen) session.stack.push({ screen: session.screen, focus: focusKey || document.activeElement?.dataset.pf40Command });
    session.editorLease?.retire();
    session.screen = id; render();
    if (returning && focusKey) session.root.querySelector('[data-pf40-command="' + focusKey + '"]')?.focus();
    return true;
  }
  function back() {
    if (!refresh()) return;
    var previous = session.stack.pop();
    if (previous) show(previous.screen, previous.focus, true);
    else if (session.tripShortcut) close();
    else if (['36', '37', '67'].includes(session.screen)) show('17', null, true);
    else if (session.screen === '68') show('38', 'voice-style', true);
    else if (['38', '39', '40', '50', '59'].includes(session.screen)) show('18', null, true);
    else close();
  }
  function leave(id) {
    // Navigation owns overlay dismissal and any queued History transition.
    // Drafts are kept across subviews and erased when this local session closes.
    if (!refresh()) return;
    window.TravelMateHomeNavigation.navigate(id);
  }
  function header() {
    var id = session.screen, h = el('header', 'pf40-header' + (id === '17' ? ' pf40-cover' : ''));
    if (id === '17') {
      var gear = btn('settings', '', function () { show('18', 'settings'); }, 'pf40-cover-tool'); gear.setAttribute('aria-label', 'הגדרות'); gear.append(icon('gear'));
      var bell = blocked('notifications', 'התראות', 'bell', 'pf40-cover-tool'); bell.setAttribute('aria-label', 'התראות'); bell.querySelector('span').hidden = true;
      h.append(gear, el('h1', '', titles[id]), bell);
    } else {
      h.append(icon(id === '59' ? 'circle-question' : marks[id]));
      var tools = el('div', 'pf40-tools'), b = btn('back', '', back, 'pf40-round'); b.setAttribute('aria-label', 'חזרה'); b.append(icon('chevron-right'));
      var account = accountProfile();
      var avatar = btn('header-profile', account?.initials || '•', function () {
        if (['40','67'].includes(id)) back(); else show('17', 'header-profile');
      }, 'pf40-round pf40-initial'); avatar.setAttribute('aria-label', 'פרופיל');
      if (account?.avatarUrl) {
        var image = el('img'); image.alt = '';
        on(image, 'error', function () { image.remove(); avatar.textContent = account.initials || '•'; });
        avatar.replaceChildren(image); image.src = account.avatarUrl;
      }
      var alerts = blocked('notifications', 'התראות', 'bell', 'pf40-round'); alerts.setAttribute('aria-label', 'התראות'); alerts.querySelector('span').hidden = true;
      tools.append(b, avatar, alerts);
      h.append(tools, el('small', 'pf40-context', 'מחוץ לטיול · לא נבחר יעד פעיל'), el('h1', '', titles[id]), el('p', 'pf40-subtitle', (id === '36' || id === '67') ? 'המראה וההעדפות שמלווים את הטיול' : id === '18' ? 'קול, מראה ופרטיות — לפי הבחירה שלך' : id === '68' ? 'קול, סגנון ולשון דיבור — לפי הבחירה שלך' : id === '59' ? 'עזרה, גרסה ומשוב' : 'פרטים וכלים בהקשר שלך'));
    }
    h.querySelector('h1').tabIndex = -1; return h;
  }
  function paintDock() {
    var nav = session.dock; nav.replaceChildren();
    var settings = ['18', '38', '39', '40', '50', '59', '68'].includes(session.screen);
    [['dock-home', 'house', 'בית', function () { leave('19'); }],
      ['dock-places', 'location-dot', 'מקומות', function () { unavailable('מקומות מחוץ לטיול', 'UNAVAILABLE_SCREEN'); }],
      ['dock-new', 'plus', 'טיול חדש', function () { unavailable('טיול חדש', 'UNAVAILABLE_SCREEN'); }],
      ['dock-trips', 'suitcase', 'הטיולים שלי', function () { leave('01'); }],
      ['dock-account', settings ? 'gear' : 'circle-user', settings ? 'הגדרות' : 'פרופיל', function () { show(settings ? '18' : '17', 'dock-account'); }]
    ].forEach(function (item, i) {
      var b = btn(item[0], '', item[3], i === 2 ? 'v121-home-new' : '');
      b.append(icon(item[1]), el('small', '', item[2]));
      if (i === 4) b.setAttribute('aria-current', 'page');
      if (i === 1 || i === 2) { b.setAttribute('aria-disabled', 'true'); b.setAttribute('aria-describedby', 'pf40-status'); }
      nav.append(b);
    });
    session.root.append(nav);
  }

  function avatarEntry(key, classes) {
    return btn(key, 'עריכת תמונה ואווטאר', function () { show('67', key); }, classes);
  }
  function accountProfile() {
    var data = window.TravelMateHomeOwner?.snapshot(), identity = session.identity;
    if (!data?.ready || !identity.id || data.generation !== identity.generation ||
        String(data.user?.id || '') !== identity.id) return null;
    return window.TravelMateUserProfile.fromUser(data.user);
  }
  function profileAvatar(account) {
    var avatar = el('div', 'pf40-edit-avatar pf40-avatar-preview');
    var initials = el('span', '', account?.initials || '•');
    initials.dataset.pf40AvatarInitials = '';
    avatar.append(initials);
    if (account?.avatarUrl) {
      var image = el('img');
      image.alt = 'תמונת הפרופיל שלך';
      image.hidden = true;
      avatar.append(image);
      on(image, 'load', function () { image.hidden = false; initials.hidden = true; });
      on(image, 'error', function () { image.remove(); });
      image.src = account.avatarUrl;
    }
    return avatar;
  }
  function avatarPicker(main) {
    var box = card('', 'pf40-edit pf40-avatar-picker');
    var account=accountProfile(), avatar=profileAvatar(account), image=avatar.querySelector('img');
    var unavailableControls = el('div', 'pf40-photo-choices');
    unavailableControls.append(blocked('avatar-camera', 'צילום', 'camera', '', 'UNAVAILABLE_PERMISSION'),
      blocked('avatar-upload', 'העלאה', 'image', '', 'UNAVAILABLE_PERMISSION'),
      blocked('avatar-generate', 'אווטאר', 'circle-user', '', 'UNAVAILABLE_SCREEN'));
    var returnLabel = session.stack.at(-1)?.screen === '36' ? 'חזרה לעריכת הפרופיל' : 'חזרה לפרופיל';
    var backButton = btn('avatar-cancel', returnLabel, back, 'pf40-cta');
    backButton.prepend(icon('chevron-right'));
    box.append(avatar, el('h2', '', 'תמונת הפרופיל שלך'), unavailableControls,
      accountEditorEntry(), backButton, el('p', 'pf40-note', 'בחירת תמונה לחשבון נעשית באשף הפרופיל.'));
    if (image && account.avatarUrl) {
      var use=btn('avatar-use-existing', 'השתמש בתמונה הקיימת וחזור', function () {
        if (!refresh() || accountProfile()?.avatarUrl!==account.avatarUrl || !image.naturalWidth) return;
        back();
      },'pf40-cta');
      function syncUse() { use.disabled=!image.naturalWidth; }
      on(image,'load',syncUse);
      on(image,'error',syncUse);
      syncUse();
      box.insertBefore(use,backButton);
    }
    main.append(box);
  }

  function ownedProfileTrips(data, identity) {
    if (!data?.ready || !identity.id || data.generation !== identity.generation ||
        data.user?.id !== identity.id || data.tripList?.showTrips !== true || !Array.isArray(data.trips)) return null;
    var byId = new Map();
    data.trips.forEach(function (t) {
      if (t?.ownerId !== identity.id || typeof t.id !== 'string' || !t.id.trim() || t.id !== t.id.trim()) return;
      byId.set(t.id, byId.has(t.id) || t.deleted || t.deletedAt || t.deleted_at || t.deletePending ? null : t);
    });
    return Array.from(byId.values()).filter(Boolean);
  }
  function profileCardKey(t) {
    return [t.id, t.ownerId, t.city, t.country, t.name, t.start, t.end, t.image, t.imageUrl];
  }
  function profile(main) {
    var data = window.TravelMateHomeOwner?.snapshot(), identity = session.identity;
    var user = data?.ready && data.generation === identity.generation && identity.id &&
      String(data.user?.id || '') === identity.id ? data.user : null;
    var owner = window.TravelMateUserProfile;
    var account = user ? owner.fromUser({user_metadata:user.user_metadata}) : null;
    var available = ownedProfileTrips(data, identity);
    var tripsAvailable = !!user && available !== null;
    var trips = tripsAvailable ? available : [];
    session.profileKey = JSON.stringify(available && trips.map(profileCardKey));
    var interests = account?.preferences.interests || [];
    var items = account ? owner.preferenceSummary(account.preferences).items : [];
    var interestArt = {
      culture:['landmark','temple'], nature:['leaf','park'], food:['utensils','food'],
      shopping:['bag-shopping','shopping'], history:['landmark'], nightlife:['moon'],
      photography:['camera'], relaxation:['spa'], beaches:['umbrella-beach'], museums:['building-columns'],
      families:['users'], hiking:['person-hiking'], technology:['microchip']
    };
    function sourced(node, source) {
      node.dataset.pf40Source = source;
      return node;
    }
    function interestList(compact) {
      var list = el('ul', compact ? 'pf40-tags' : 'pf40-interest-grid');
      list.setAttribute('aria-label', 'תחומי עניין שנבחרו בפרופיל');
      (compact ? interests.slice(0, 5) : interests).forEach(function (key) {
        var art = interestArt[key] || ['heart'];
        var item = el('li', compact ? 'pf40-tag' : '');
        item.dataset.interest = key;
        var label = sourced(el('span', '', owner.preferenceLabels.interests[key]), 'account.preferences.interests');
        label.prepend(icon(art[0]));
        if (!compact && art[1]) {
          var illustration = sourced(picture(art[1], ''), 'category-art:' + art[1]);
          item.append(illustration);
        }
        item.append(label); list.append(item);
      });
      return list;
    }
    var summary = card('', 'pf40-profile-summary');
    var avatar = el('div', 'pf40-avatar-photo');
    var initials = el('span','pf40-edit-avatar',account?.initials || '•');
    initials.setAttribute('aria-hidden','true');
    avatar.append(sourced(initials, account?.initials ? 'account.initials' : 'empty:initials'));
    if (account?.avatarUrl) {
      var image = el('img');
      image.alt = 'תמונת הפרופיל';
      image.hidden = true;
      avatar.append(sourced(image, 'account.avatarUrl'));
      on(image,'load',function () {image.hidden=false;initials.hidden=true;});
      on(image,'error',function () {image.remove();initials.hidden=false;});
      image.src=account.avatarUrl;
    }
    var portraitControl = btn('avatar-cover', '', function(){show('67','avatar-cover');}, 'pf40-camera');
    portraitControl.setAttribute('aria-label','תמונה ואווטאר');
    portraitControl.append(icon('camera'));
    avatar.append(portraitControl);
    var firstName=account?.firstName&&!account.firstName.includes('@')?account.firstName:'';
    var displayName=account?.name&&!account.name.includes('@')?account.name:'';
    var caption = sourced(el('p','pf40-bio',account?account.greeting+(firstName?', '+firstName:''):'פרטי החשבון אינם זמינים כרגע.'), 'identityAdmission');
    caption.id = 'pf40-demo-label';
    summary.append(avatar, sourced(el('h2','pf40-name',displayName || 'הפרופיל שלי'), displayName ? 'account.name' : 'empty:name'), caption);
    if (interests.length) summary.append(interestList(true));
    var stats=el('div','pf40-stats pf40-account-stats');
    [
      ['מקומות שביקרתי', 'location-dot', null, 'visited'],
      ['טיולים', 'suitcase', tripsAvailable ? trips.length : null, 'trips'],
      ['תמונות', 'camera', null, 'photos'],
      ['דירוג ממוצע', 'heart', null, 'rating']
    ].forEach(function (item) {
      var missing = item[2] === null;
      var value = sourced(el('strong', missing ? 'pf40-missing' : '', missing ? 'אין נתון' : String(item[2])),
        missing ? 'unavailable:' + item[3] : 'ownedTrips.length');
      var n = el('div'); n.append(icon(item[1]), value, el('small','',item[0])); stats.append(n);
    });
    summary.append(stats);main.append(summary);
    var recent=card('', 'pf40-section'), head=el('div','pf40-section-head');
    head.append(el('h2','','טיולים אחרונים'),btn('all-trips','הצג הכל',function () {leave('01');}));
    var grid=el('div','pf40-recent-grid');
    var ordered=[...trips].sort((a,b)=>String(b.start||'').localeCompare(String(a.start||''))).slice(0,3);
    var format = new Intl.DateTimeFormat('he-IL', {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'});
    ordered.forEach(function (trip,index) {
      var title = [trip.city, trip.country].filter(Boolean).join(', ') || trip.name || 'טיול';
      var visible = profileCardKey(trip);
      var button=btn('recent-'+index,'',function () {
        var current = ownedProfileTrips(window.TravelMateHomeOwner?.snapshot(), identity)
          ?.find(function (row) { return row.id === trip.id; });
        if (!button.isConnected || !current || !profileCardKey(current).every(function (v, i) { return v === visible[i]; })) {
          say('פרטי הטיול השתנו או שאינם זמינים. חזרו לרשימת הטיולים ובחרו מחדש.', 'UNAVAILABLE_OWNER');
          return;
        }
        var url=new URL('trip/custom/index.html',location.href);
        url.searchParams.set('id',String(trip.id));url.searchParams.set('owner',identity.id);
        location.href=url.href;
      },'pf40-trip pf40-account-trip');
      button.title = trip.name || title;
      var imageField = ['image','imageUrl'].find(function (field) {
        var value = trip[field];
        return typeof value === 'string' && /^\/?assets\/v121-media\/[a-z0-9-]+\.jpg$/.test(value);
      });
      if (imageField) {
        var photo = el('img'); photo.alt = '';
        on(photo, 'error', function (event) { event.currentTarget.remove(); });
        photo.src = '/' + trip[imageField].replace(/^\//, '');
        button.append(sourced(photo, 'trip.' + imageField));
      }
      var copy = el('span', 'pf40-account-trip-copy');
      var name = el('strong', '', title); name.prepend(icon('location-dot'));
      var dates = [trip.start, trip.end].filter(Boolean);
      var days = dates.map(function (value) { return new Date(value + 'T00:00:00Z'); });
      var dateLabel = dates.join(' · ');
      if (days.length && days.every(function (day, i) { return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === dates[i]; })) {
        if (days.length === 1) dateLabel = format.format(days[0]);
        else if (format.formatRange && days[0] <= days[1]) dateLabel = format.formatRange(days[0],days[1]);
      }
      copy.append(sourced(name, trip.city || trip.country ? 'trip.city,country' : trip.name ? 'trip.name' : 'empty:tripName'));
      if (dates.length) copy.append(sourced(el('small','',dateLabel), 'trip.start,end'));
      button.setAttribute('aria-label', [title, trip.name !== title && trip.name, dateLabel].filter(Boolean).join(' · '));
      button.append(copy);
      grid.append(button);
    });
    recent.append(head,ordered.length?grid:sourced(el('p','pf40-bio',tripsAvailable?'אין טיולים להצגה.':'רשימת הטיולים אינה זמינה.'), tripsAvailable?'ownedTrips.length':'unavailable:trips'));
    main.append(recent);
    var prefs=card('', 'pf40-section'), prefHead=el('div','pf40-section-head');
    prefHead.append(el('h2','','העדפות טיול'));
    prefs.append(prefHead);
    var preferences = el('dl','pf40-account-preferences');
    [
      ['lodging','סוג לינה','bed'], ['budget','תקציב','coins'], ['tripStyle','סגנון טיול','suitcase'],
      ['transport','תחבורה מועדפת','plane'], ['duration','משך טיול','calendar-days'], ['companions','מטיילים עם','users']
    ].forEach(function (tile) {
      var item = items.find(function (entry) { return entry.key === tile[0]; });
      var field = el('div');
      var unset = account && (tile[0] === 'tripStyle' || tile[0] === 'transport');
      field.append(icon(tile[2]), el('dt','',tile[1]), sourced(el('dd','',item ? item.valueLabel : unset ? 'טרם הוגדר' : 'לא זמין'),
        (item ? 'account.preferences.' : unset ? 'empty:' : 'unavailable:') + tile[0]));
      preferences.append(field);
    });
    prefs.append(preferences);
    var other = items.filter(function (item) { return !['interests','tripStyle','transport'].includes(item.key); });
    if (other.length) {
      var details = el('details','pf40-other-prefs');
      details.append(el('summary','','העדפות נוספות'));
      var list = el('dl');
      other.forEach(function (item) {
        list.append(el('dt','',item.label), sourced(el('dd','',item.valueLabel), 'account.preferences.' + item.key));
      });
      details.append(list); prefHead.append(details);
    }
    prefHead.append(btn('edit','עריכה',function(){show('36','edit');}));
    var interestsCard = card('תחומי עניין', 'pf40-section');
    interestsCard.append(interests.length ? interestList(false) : sourced(el('p','pf40-bio',
      account ? 'טרם נבחרו תחומי עניין.' : 'תחומי העניין אינם זמינים.'), account ? 'empty:interests' : 'unavailable:interests'));
    var learned = card('', 'pf40-section'), learnedHead = el('div','pf40-section-head');
    learnedHead.append(el('h2','','מה MATE למד עליי'),btn('learned','בדיקת העדפות',function(){show('37','learned');}));
    var groups = el('ul','pf40-learned-grid');
    [['star','הצעות לבדיקה'],['check','העדפות שאושרו'],['clock-rotate-left','הצעות שנדחו']].forEach(function (group) {
      var tile = el('li');
      tile.append(icon(group[0]), el('strong','',group[1]), sourced(el('small','','לא נטען בפרופיל'), 'unavailable:learned'));
      groups.append(tile);
    });
    learned.append(learnedHead, groups);
    var avatarButton = avatarEntry('avatar-edit','pf40-cta secondary'); avatarButton.prepend(icon('camera'));
    main.append(prefs,interestsCard,learned,avatarButton);
  }
  function field(form, key, label, value, placeholder) {
    var l = el('label', 'pf40-field', label), n = el('input'); n.type = 'text'; n.name = key; n.dataset.pf40Field = key; n.value = value; n.maxLength = 80; n.autocomplete = 'off';
    if (placeholder) n.placeholder = placeholder;
    if (key === 'displayName') { n.required = true; n.setAttribute('aria-describedby', 'pf40-status'); }
    on(n, 'input', function () { session.draft[key] = n.value; session.draft.dirty = true; form.dataset.dirty = 'true'; });
    l.append(n); form.append(l); return n;
  }
  function accountEditorEntry() {
    var button=btn('edit-account-profile','עריכת פרופיל ותמונה בחשבון',function () {
      var active=session, screen=active.screen;
      var lease=window.TravelMateProfileWizard?.openAccountEditor(button,{
        account:active.identity.id,identityGeneration:active.identity.generation,
        current:function () { return session===active && active.screen===screen && button.isConnected; },
        onClose:function () {
          if(session!==active || !active.editorNeedsRefresh || active.screen!==screen || !refresh())return;
          active.editorNeedsRefresh=false;
          render();
          active.root.querySelector('[data-pf40-command="edit-account-profile"]')?.focus();
        }
      });
      if(!lease){say('עריכת פרופיל זמינה בחשבון מאומת.', 'UNAVAILABLE_AUTH');return;}
      active.editorLease=lease;
    },'pf40-cta');
    button.disabled=!session.identity.id;
    button.dataset.actionState=session.identity.id?'PRODUCT':'UNAVAILABLE_AUTH';
    return button;
  }
  function editor(main) {
    var account = accountProfile();
    if (!session.draft) {
      session.draft = {
        displayName: account?.name || '', addressAs: '', pace: account?.preferences.pace || '',
        previewName: '', dirty: false
      };
    }
    var draft = session.draft, box = card('', 'pf40-edit');
    box.append(profileAvatar(account), el('h2', '', 'תמונת הפרופיל שלך'));
    var choices = el('div', 'pf40-photo-choices');
    var avatar = btn('avatar', '', function () { show('67','avatar'); }, 'is-selected');
    avatar.append(icon('circle-user'), el('span', '', 'אווטאר'));
    choices.append(
      blocked('camera', 'צילום', 'camera', '', 'UNAVAILABLE_PERMISSION'),
      blocked('upload', 'העלאה', 'image', '', 'UNAVAILABLE_PERMISSION'),
      avatar
    );
    box.append(choices);
    var form = el('form'); form.dataset.dirty = String(draft.dirty);
    form.setAttribute('aria-label', 'תצוגה מקדימה של עריכת פרופיל');
    field(form, 'displayName', 'שם לתצוגה', draft.displayName);
    field(form, 'addressAs', 'איך תרצו שנפנה אליכם?', draft.addressAs, 'אפשר להשאיר ריק');
    var label = el('label', 'pf40-field', 'קצב טיול'), select = el('select');
    select.name = 'pace'; select.dataset.pf40Field = 'pace';
    var helper = window.TravelMateUserProfile;
    select.append(el('option', '', 'לא נבחר קצב'));
    select.children[0].value = '';
    (helper?.preferenceOptions.pace || []).forEach(function (value) {
      var option = el('option', '', helper.preferenceLabels.pace[value]); option.value = value; select.append(option);
    });
    select.value = draft.pace;
    on(select, 'change', function () { draft.pace = select.value; draft.dirty = true; form.dataset.dirty = 'true'; });
    label.append(select); form.append(label);
    var preview = el('p', 'pf40-editor-preview', draft.previewName);
    preview.dataset.pf40PreviewName = ''; preview.hidden = !draft.previewName;
    var actions = el('div', 'pf40-edit-actions');
    var save = btn('save', '', function () {}, 'pf40-cta'); save.type = 'submit';
    save.append(icon('check'), el('span', '', 'הצגת טיוטה'));
    var cancel = btn('cancel', '', function () { session.draft = null; back(); }, 'pf40-cta secondary');
    cancel.append(icon('xmark'), el('span', '', 'ביטול'));
    actions.append(save, cancel); form.append(actions, preview);
    on(form, 'submit', function (event) {
      event.preventDefault();
      var name = draft.displayName.trim().replace(/\s+/g, ' ');
      if (!name || name.length > 80 || draft.addressAs.length > 80) {
        say('יש להזין שם לתצוגה, עד 80 תווים.', 'VALIDATION_ERROR');
        form.querySelector('[data-pf40-field="displayName"]').focus();return;
      }
      draft.previewName = name;
      preview.textContent = name; preview.hidden = false;
      say('טיוטה לתצוגה מקומית. לא נשמר שינוי בחשבון.', 'LOCAL_DRAFT');
    });
    form.append(el('p', 'pf40-edit-note', 'טיוטה זו מקומית. עריכת החשבון נעשית באשף הפרופיל.'));
    box.append(form,accountEditorEntry());main.append(box);
  }

  function learning(main) {
    var active = session, identity = active.identity, cloud = window.TravelMateCloud;
    var box = card('מה MATE למד עליי', 'pf40-learning');
    box.append(el('span', 'pf40-consent', 'בהסכמה בלבד'));
    var status = el('p', 'pf40-learning-status');
    status.setAttribute('role', 'status');
    var items = el('ul', 'pf40-learned-items');
    items.id = 'pf40-learned-items'; items.dataset.pf40LearnedItems = ''; items.hidden = true;
    var supported = identity.id && typeof window.TravelMateFeatures?.ensureLearnedProfile === 'function';
    var groups = [
      ['pending-learning', 'העדפות שהוצעו', 'יש לאשר כל הצעה בנפרד', 'star', 'suggested'],
      ['confirmed-learning', 'אושרו בעבר', 'משמשות את MATE כשהלמידה פעילה והבסיס עדיין תקף', 'check', 'confirmed'],
      ['rejected-learning', 'נדחו', 'אינן משמשות להתאמה', 'clock-rotate-left', 'rejected']
    ];
    var rows = [], selected = null, sequence = 0;
    function current() {
      return session === active && active.screen === '37' && main.isConnected && refresh() &&
        cloud?.currentUserId?.() === identity.id && cloud?.currentIdentityGeneration?.() === identity.generation;
    }
    function paint() {
      items.replaceChildren();
      items.hidden = !selected || status.dataset.pf40LearningState !== 'READY';
      for (var entry of buttons) entry.button.setAttribute('aria-expanded', String(!items.hidden && selected === entry.state));
      if (items.hidden) return;
      var labels = window.TravelMateUserProfile.preferenceLabels.interests;
      var matches = rows.filter(function (item) { return item.reviewState === selected && Object.hasOwn(labels, item.value); });
      for (var item of matches) {
        var label = labels[item.value];
        if (item.reviewState === 'confirmed' && !item.evidenceActive) label += ' · לא פעילה';
        items.append(el('li', '', label));
      }
      if (!matches.length) items.append(el('li', '', 'אין העדפות בקבוצה הזו.'));
    }
    function showState(state, text) {
      status.dataset.pf40LearningState = state; status.textContent = text; paint();
    }
    async function load() {
      if (!current()) return;
      var request = ++sequence;
      rows = [];
      showState('LOADING', 'טוען את ההעדפות השמורות…');
      try {
        var owner = await window.TravelMateFeatures.ensureLearnedProfile();
        if (request !== sequence || !current()) return;
        if (!owner?.list) throw new Error('LEARNED_PROFILE_UNAVAILABLE');
        var learned = await owner.list(identity.id);
        if (request !== sequence || !current()) return;
        rows = learned.filter(function (item) { return item.userId === identity.id; });
        showState('READY', rows.length ? 'ההעדפות השמורות בחשבון.' : 'אין העדפות נלמדות שמורות בחשבון.');
      } catch (_) {
        if (request !== sequence || !current()) return;
        showState('ERROR', navigator.onLine === false ?
          'ההעדפות הנלמדות אינן זמינות ללא חיבור.' :
          'טעינת ההעדפות נכשלה. אפשר לנסות שוב.');
      }
    }
    var buttons = groups.map(function (entry) {
      var state = entry[4];
      var b = supported ? row(entry[0], entry[1], entry[2], entry[3], function () {
        selected = selected === state ? null : state; paint();
      }) : unavailableRow(entry[0], entry[1], entry[2], entry[3]);
      if (supported) {
        b.setAttribute('aria-expanded', 'false');
        b.setAttribute('aria-controls', items.id);
      }
      box.append(b); return {button:b, state:state};
    });
    box.append(items, status); main.append(box);
    var check = supported ? btn('check-learning', 'רענון העדפות שמורות', load, 'pf40-cta') :
      blocked('check-learning', 'רענון העדפות שמורות', 'star', 'pf40-cta');
    if (supported) check.prepend(icon('star'));
    var remove = blocked('delete-learning', 'מחיקת הלמידה אינה זמינה', 'xmark', 'pf40-cta white', 'UNAVAILABLE_SCREEN');
    main.append(check, remove, info('המסך מציג העדפות שמורות. אישור, תיקון ומחיקה אינם זמינים כאן.', 'warning'));
    if (identity.id) {
      var demo = card('הדגמת ניהול העדפה', 'pf40-learning');
      var sample = el('p', '', 'העדפה לדוגמה: מוזיאונים');
      var demoStatus = el('p', '', 'התרגול מקומי ואינו משנה העדפות בחשבון.');
      demoStatus.setAttribute('role', 'status');
      var confirmExample = btn('approve-learning-demo', 'אישור העדפה לדוגמה', function () {
        if (!current()) return;
        confirmExample.disabled = true;
        demoStatus.textContent = 'ההעדפה לדוגמה אושרה בתצוגה זו.';
      }, 'pf40-cta');
      var deleteExample = btn('delete-learning-demo', 'מחיקת העדפה לדוגמה', function () {
        if (!current()) return;
        sample.hidden = true;
        confirmExample.disabled = deleteExample.disabled = true;
        demoStatus.textContent = 'ההעדפה לדוגמה הוסרה מהתצוגה.';
      }, 'pf40-cta white');
      demo.append(sample, confirmExample, deleteExample, demoStatus);
      main.append(demo);
    }
    if (supported) {
      renderCleanups.push(function () { sequence++; rows = []; items.replaceChildren(); });
      Promise.resolve().then(load);
    }
  }

  function localVoiceOwner(identity) {
    var owner=window.TravelMateSettings;
    return identity.id && window.TravelMateCloud?.currentUserId?.() === identity.id &&
      typeof owner?.getVoicePreferences === 'function' && typeof owner?.setVoicePreferences === 'function' ? owner : null;
  }
  function voice(main) {
    var box = card('אופן הדיבור עם MATE'), mode = el('div', 'pf40-chips');
    var push = btn('push-to-talk', 'דיבור בלחיצה', function () { say('דיבור בלחיצה נבחר בתצוגה בלבד. המיקרופון כבוי; לא התבקשה הרשאה.', 'DEMO_ONLY'); }); push.setAttribute('aria-pressed', 'true');
    var continuous = blocked('continuous', 'שיחה רציפה', null, '', 'UNAVAILABLE_PERMISSION'); continuous.setAttribute('aria-pressed', 'false'); mode.append(push, continuous); box.append(mode);
    box.append(unavailableRow('microphone', 'הפעלת מיקרופון', 'רק בלחיצה והרשאה מפורשת', 'microphone', 'כבוי', 'UNAVAILABLE_PERMISSION'));
    var identity = session.identity, preferenceOwner = localVoiceOwner(identity);
    var voiceLabel = el('label','pf40-voice-consent pf40-voice-options-row');
    voiceLabel.append(el('span','','הפעלת אפשרויות קול'));
    var enabled = el('input');
    enabled.type = 'checkbox';
    enabled.dataset.voiceEnabled = '';
    enabled.disabled = !preferenceOwner;
    enabled.checked = preferenceOwner?.getVoicePreferences().enabled === true;
    enabled.setAttribute('aria-describedby','pf40-status');
    on(enabled,'change',function () {
      if (!preferenceOwner || localVoiceOwner(identity) !== preferenceOwner) {
        enabled.checked = false;
        enabled.disabled = true;
        say('הגדרות הקול השתנו. חזרו להגדרות ופתחו אותן מחדש.', 'LOCAL_NOT_SAVED');
        return;
      }
      var requested = enabled.checked;
      var saved = preferenceOwner.setVoicePreferences({enabled:requested},{accountId:identity.id});
      if (!enabled.isConnected || !same(identity,scope())) return;
      enabled.checked = preferenceOwner.getVoicePreferences().enabled === true;
      if (saved?.enabled !== requested || enabled.checked !== requested)
        say('ההעדפה לא נשמרה. בדקו את החשבון או את אחסון הדפדפן ונסו שוב.', 'LOCAL_NOT_SAVED');
      else say('העדפת הקול נשמרה במכשיר.', 'LOCAL_SAVED');
    });
    on(window,'travelmate:voice-preferences-changed',function (event) {
      if (event.detail?.accountId !== identity.id || !preferenceOwner || localVoiceOwner(identity) !== preferenceOwner) return;
      var current = preferenceOwner.getVoicePreferences();
      enabled.checked = current.enabled === true;
      var label = preferenceOwner.getVoiceStyles().find(option=>option.id===current.style);
      var hint = styles?.querySelector('small');
      if (hint && label) hint.textContent = 'סגנון במכשיר: '+label.label;
    });
    voiceLabel.append(enabled);
    box.append(voiceLabel);
    var selection=preferenceOwner?.getVoicePreferences().style;
    var style=preferenceOwner?.getVoiceStyles().find(option=>option.id===selection);
    var styles = row('voice-style', 'בחירת קול וסגנון', style ? 'סגנון במכשיר: '+style.label : 'הגדרות סגנון השיחה', 'gear', function () {
      if (!show('68', 'voice-style')) return;
      var options = window.TravelMateSettings?.getVoiceStyles?.() || [];
      if (options.length) say('סגנונות זמינים: ' + options.map(function (option) { return option.label; }).join(' · '), 'UI_ONLY');
    }); box.append(styles, unavailableRow('read-aloud', 'הקראה', 'עצור הקראה נפרד מסיום שיחה', 'comments', null, 'UNAVAILABLE_PERMISSION'));
    main.append(box, info('שיחה רציפה היא אפשרות מושבתת בלבד: אם אינה נתמכת, לא תוצג כהבטחה.', 'purple'));
  }
  function voiceStyle(main) {
    var panel = card('אותו MATE, בדרך שמתאימה לך', 'pf40-voice-style');
    var identity = session.identity, owner = localVoiceOwner(identity);
    var available = !!owner;
    var saved = available ? owner.getVoicePreferences().style : session.voiceStyle;
    function readSelection() {
      if (!available || !choices.isConnected || !same(identity,scope()) || localVoiceOwner(identity) !== owner) return null;
      var current = owner.getVoicePreferences().style;
      choices.querySelectorAll('button').forEach(function (item) {
        item.setAttribute('aria-pressed', String(item.dataset.pf40Command === 'voice-style-' + current));
      });
      return current;
    }
    panel.append(el('p', 'pf40-voice-scope', available ? 'סגנון השיחה נשמר במכשיר לחשבון הנוכחי' : 'שמירת סגנון שיחה אינה זמינה כעת.'));
    var languageLabel = el('label', 'pf40-voice-field', 'לשון הדיבור של העוזר');
    var language = el('select');
    [['neutral', 'ניסוח ניטרלי'], ['feminine', 'לשון נקבה'], ['masculine', 'לשון זכר']].forEach(function (pair) {
      var option = el('option', '', pair[1]); option.value = pair[0]; language.append(option);
    });
    language.value = session.voiceLanguage;
    on(language, 'change', function () { session.voiceLanguage = language.value; say('בחירת לשון זמנית בתצוגה.', 'UI_ONLY'); });
    languageLabel.append(language); panel.append(languageLabel);
    var voiceLabel = el('label', 'pf40-voice-field', 'קול מועדף'), defaultVoice = el('select');
    defaultVoice.disabled = true; defaultVoice.append(el('option', '', 'ברירת המחדל במכשיר'));
    voiceLabel.append(defaultVoice); panel.append(voiceLabel);
    panel.append(el('h2', '', 'סגנון השיחה'));
    var choices = el('div', 'pf40-chips'); choices.setAttribute('role', 'group'); choices.setAttribute('aria-label', 'סגנון השיחה');
    var styles = window.TravelMateSettings?.getVoiceStyles?.() || [];
    styles.forEach(function (style) {
      var option = btn('voice-style-' + style.id, style.label, function () {
        if (!available || localVoiceOwner(identity) !== owner) {
          say('שמירת סגנון שיחה אינה זמינה כעת.', 'LOCAL_NOT_SAVED');
          return;
        }
        var result = owner.setVoicePreferences({style:style.id}, {accountId:identity.id});
        if (!option.isConnected || !same(identity,scope())) return;
        var stored = readSelection();
        if (stored !== style.id || result?.style !== style.id) {
          say('לא ניתן לשמור את סגנון השיחה במכשיר.', 'LOCAL_NOT_SAVED');
          return;
        }
        say('סגנון ' + style.label + ' נשמר במכשיר.', 'LOCAL_SAVED');
      });
      option.setAttribute('aria-pressed', String(saved === style.id)); option.disabled = !available; choices.append(option);
    });
    on(window,'travelmate:voice-preferences-changed',function (event) {
      if (event.detail?.accountId === identity.id) readSelection();
    });
    if (styles.length) panel.append(choices);
    else panel.append(info('סגנונות הקול עדיין אינם זמינים.'));
    var consent = el('label', 'pf40-voice-consent', 'שיחה רציפה'), continuous = el('input');
    continuous.type = 'checkbox'; continuous.disabled = true; consent.append(continuous); panel.append(consent);
    var preview = btn('mate-modes', 'צפייה במצבי MATE', function () {
      var features=window.TravelMateFeatures, events=window.TravelMateEvents;
      if (!features?.load || !events?.names?.askAi || !identity.id) {
        say('פתיחת MATE אינה זמינה כעת.', 'UI_ONLY');
        return;
      }
      // Trip settings already have a verified return path. Do not race it with a Home assistant.
      if (session.tripShortcut) {
        if (session.tripShortcut.origin === 'mate') close();
        else say('חזרו לטיול ופתחו בו את MATE כדי להמשיך באותו הקשר.', 'UI_ONLY');
        return;
      }
      var route = location.href, ask = events.names.askAi, opener = session.opener;
      function current() {
        var focused = document.activeElement;
        if (focused && focused !== document.body && focused !== document.documentElement && focused !== opener) return false;
        if (document.body.classList.contains('about-open') || Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')).some(function (n) {
          return !n.closest('[hidden],[inert],[aria-hidden="true"]') && n.getClientRects().length && getComputedStyle(n).visibility === 'visible';
        })) return false;
        return mateOpening === launch && !session && !sleeping && location.href === route && !history.state?.travelMateHomeOverlay &&
          features === window.TravelMateFeatures && events === window.TravelMateEvents && events.names?.askAi === ask &&
          same(identity,scope());
      }
      function failed() {
        if (!current()) return;
        var message = 'פתיחת MATE אינה זמינה כעת.';
        window.dispatchEvent(new CustomEvent('travelmate:ui-notice',{detail:{message:message}}));
        if (current() && open('68', opener) && session?.screen === '68') {
          say(message, 'UNAVAILABLE_SCREEN');
          session.root.querySelector('[data-pf40-command="mate-modes"]')?.focus();
        }
      }
      async function launch() {
        try {
          if (!current()) return;
          var ready = await features.load('assistant');
          if (ready === false) failed();
          else if (current()) events.emit(ask,{source:'voice-settings'});
        } catch (_) { failed(); }
        finally { if (mateOpening === launch) retireMateOpening(); }
      }
      var returning = history.state?.travelMateHomeOverlay === 'profile40';
      retireMateOpening();
      mateOpening = launch;
      if (returning) window.addEventListener('popstate', launch, { once: true });
      close();
      if (!returning) launch();
    }, 'pf40-cta');
    preview.prepend(icon('microphone')); panel.append(preview);
    panel.append(info('הגדרות הקול, השיחה הרציפה ולשון הדיבור עדיין מוגבלות במסך זה.')); main.append(panel);
  }
  function modes(parent) {
    var n = el('div', 'pf40-chips'); [['light', 'בהיר', 'sun'], ['dark', 'כהה', 'moon'], ['system', 'אוטומטי', 'desktop']].forEach(function (p) {
      var b = btn('mode-' + p[0], '', function () { setAppearance('theme', p[0], 'mode-' + p[0]); }); b.append(icon(p[2]), el('span', '', p[1])); b.setAttribute('aria-pressed', String(session.previewTheme === p[0])); n.append(b);
    }); parent.append(n);
  }
  function otherAccent(key) {
    var palette = window.TravelMateTheme?.accents;
    if (!palette || !Object.prototype.hasOwnProperty.call(palette, key) || accents.some(function (p) { return p[0] === key; })) return null;
    return palette[key].label;
  }
  function refreshAccentLabel(active) {
    var current = otherAccent(active.previewAccent), previous = otherAccent(active.restoreAccent);
    var helper = active.root.querySelector('[data-pf40-accent-summary]');
    if (helper) helper.textContent = current ? 'הצבע הנוכחי הוא ' + current :
      previous ? 'אפשר לחזור לצבע ' + previous + ' במסך מראה' : 'בחרו צבע אישי למראה האפליקציה';
    var heading = active.root.querySelector('[data-pf40-accent-heading]');
    if (heading) heading.textContent = current ? 'צבעי הממשק · ' + current : 'צבעי הממשק';
    var restore = active.root.querySelector('[data-pf40-command="restore-device-accent"]');
    if (!restore) return;
    var moveFocus = document.activeElement === restore && !previous;
    restore.hidden = !previous;
    restore.disabled = !previous;
    restore.querySelector('strong').textContent = previous ? 'חזרה לצבע ' + previous : '';
    if (moveFocus) heading?.focus({preventScroll:true});
  }
  function setAppearance(kind, value, focusKey) {
    var owner = window.TravelMateTheme, result = null;
    var key = kind === 'theme' ? 'previewTheme' : 'previewAccent';
    var active = session, previous = active[key], restore = active.restoreAccent;
    session[key] = value;
    try { result = kind === 'theme' ? owner?.set?.(value) : owner?.setAccent?.(value); } catch (_) {}
    if (session !== active || !refresh()) return;
    if (kind === 'accent' && result?.value === value && owner?.getAccent?.() === value) {
      // Theme events are synchronous. A choice outside the five reference swatches
      // can only be restored by an explicit action in this settings session.
      active.restoreAccent = otherAccent(value) ? null : otherAccent(previous) ? previous : restore;
    }
    if (owner && result?.value !== value) {
      session[key] = (kind === 'theme' ? owner.getPreference?.() : owner.getAccent?.()) || previous;
    }
    paintAppearance(session);
    updateAppearanceControls(session);
    if (owner && result?.value !== value) say('לא ניתן להחיל את בחירת המראה. ההגדרה הנוכחית נשמרה בתצוגה.', 'LOCAL_NOT_APPLIED');
    else if (result?.persisted === true) say('המראה הוחל ונשמר במכשיר בלבד. לא סונכרן לחשבון או לענן.', 'LOCAL_SAVED');
    else if (owner) say('המראה הוחל לתצוגה הנוכחית אך לא נשמר במכשיר. לא בוצע סנכרון לחשבון או לענן.', 'LOCAL_NOT_SAVED');
    else say('תצוגה מקדימה זמנית בלבד. בעל הגדרות המראה אינו זמין; לא נשמר שינוי.', 'DEMO_ONLY');
    session.root.querySelector('[data-pf40-command="' + focusKey + '"]')?.focus();
  }
  function swatches(parent, compact) {
    var n = el('div', 'pf40-swatches' + (compact ? ' is-compact' : '')); n.setAttribute('aria-label', 'צבע הדגשה במכשיר');
    accents.forEach(function (p) { var b = btn('accent-' + p[0], '', function () { setAppearance('accent', p[0], 'accent-' + p[0]); }); b.setAttribute('aria-label', p[1]); b.setAttribute('aria-pressed', String(session.previewAccent === p[0])); b.style.setProperty('--swatch', p[2]); markSwatch(b, session.previewAccent === p[0]); n.append(b); }); parent.append(n);
  }
  function appearance(main) {
    var box = card('צבעי הממשק'), chips = el('div', 'pf40-chips');
    var heading = box.querySelector('h2');
    heading.dataset.pf40AccentHeading = '';
    heading.tabIndex = -1;
    accents.forEach(function (p) { var b = btn('color-' + p[0], p[1], function () { setAppearance('accent', p[0], 'color-' + p[0]); }); b.setAttribute('aria-pressed', String(session.previewAccent === p[0])); chips.append(b); }); box.append(chips);
    box.append(row('display-mode', 'מצב תצוגה', 'בהיר / כהה / מערכת', 'gear', function () { session.modeExpanded = !session.modeExpanded; render(); session.root.querySelector('[data-pf40-command="display-mode"]')?.focus(); }, session.previewTheme === 'dark' ? 'כהה' : session.previewTheme === 'system' ? 'מערכת' : 'בהיר'));
    box.querySelector('[data-pf40-command="display-mode"]').setAttribute('aria-expanded', String(session.modeExpanded));
    if (session.modeExpanded) modes(box);
    box.append(unavailableRow('text-size', 'גודל טקסט', 'לפי הגדרות נגישות', 'circle-info', null, 'UNAVAILABLE_PERMISSION')); swatches(box);
    box.append(row('restore-device-accent', '', 'בחירה מחדש במכשיר הזה', 'palette', function () {
      var prior = session.restoreAccent;
      if (session.screen !== '39' || !otherAccent(prior) || window.TravelMateTheme?.getAccent?.() !== session.previewAccent) return;
      setAppearance('accent', prior, 'restore-device-accent');
    }));
    main.append(box, info('Accent אינו משנה משמעות סכנה/הצלחה. טקסט על Accent מחויב בניגודיות AA.'));
  }
  function toggle(parent, key, title, glyph) {
    // No consent is inferred from the frozen mockup's blue switches.
    var label = el('label', 'pf40-toggle'), copy = el('span', '', title), input = el('input'); input.type = 'checkbox'; input.checked = false; input.dataset.pf40Field = key; input.setAttribute('aria-describedby', 'pf40-status');
    if (glyph) copy.prepend(icon(glyph)); label.append(copy, input);
    on(input, 'change', function () { input.checked = false; unavailable(title, 'UNAVAILABLE_PERMISSION'); }); parent.append(label);
  }
  function settings(main) {
    var voiceOwner=localVoiceOwner(session.identity), style=voiceOwner?.getVoicePreferences().style;
    var voiceLabel=voiceOwner?.getVoiceStyles().find(item=>item.id===style)?.label;
    var voiceBox = card('', 'pf40-settings-card'), hero = row('voice', 'קול ו־MATE', 'העדפות קול, שפה והעוזר המטייל החכם', 'microphone', function () { show('38', 'voice'); }); voiceBox.append(hero);
    voiceBox.append(unavailableRow('voice-language', 'שפת תגובה קולית', '', 'volume-high', 'עברית', 'UNAVAILABLE_PERMISSION'), row('mate-style', 'MATE', 'סגנון השיחה במכשיר', 'waveform', function () { show('68', 'mate-style'); }, voiceLabel)); toggle(voiceBox, 'continuousVoice', 'מצב דיבור מתמשך', 'waveform'); main.append(voiceBox);
    var look = card('', 'pf40-settings-card'); look.append(row('appearance', 'מראה', 'ערכת נושא, צבעים ותצוגה', 'palette', function () { show('39', 'appearance'); }));
    var themeRow = el('div', 'pf40-inline-setting'); themeRow.append(el('span', '', 'ערכת נושא')); modes(themeRow); look.append(themeRow);
    var accentRow = el('div', 'pf40-inline-setting'); var copy = el('span', '', 'צבע הדגשה של האפליקציה'); var helper = el('small'); helper.dataset.pf40AccentSummary = ''; copy.append(helper); accentRow.append(copy); swatches(accentRow, true); look.append(accentRow); main.append(look);
    var alerts = card('', 'pf40-settings-card'); alerts.append(unavailableRow('alert-settings', 'התראות', 'התראות, עדכוני טיול והמלצות בזמן אמת', 'bell')); toggle(alerts, 'recommendations', 'המלצות ויעדים חדשים', 'bell'); toggle(alerts, 'transportUpdates', 'עדכוני טיסות ותחבורה', 'plane'); toggle(alerts, 'offers', 'מבצעים והצעות מיוחדות', 'ticket'); main.append(alerts);
    var privacy = card('', 'pf40-settings-card'); privacy.append((privacyAvailable(session.identity) ? row('privacy', 'פרטיות', 'נתונים והעדפות פרטיות', 'shield-halved', function () { show('40','privacy'); }) : unavailableRow('privacy', 'פרטיות', 'ניהול נתונים, הרשאות ואבטחה', 'shield-halved', null, 'UNAVAILABLE_SCREEN')), unavailableRow('location', 'הרשאות מיקום', 'כדי להציע מקומות קרובים וחוויות מותאמות', 'lock', 'ללא הרשאה', 'UNAVAILABLE_PERMISSION')); toggle(privacy, 'usageSharing', 'שיתוף נתוני שימוש', 'chart-simple'); main.append(privacy);
    var offline = card('', 'pf40-settings-card'); offline.append(row('offline', 'מצב לא מקוון', 'סטטוס מקומי ותור סנכרון', 'cloud-arrow-down', function(){show('50','offline');}), unavailableRow('offline-maps', 'הורדת מפות לא מקוון', 'בחרו יעדים להורדה', 'download', null, 'UNAVAILABLE_SCREEN'), unavailableRow('saved-plans', 'תוכניות שמורות', 'גישה לתוכניות ולמקומות ללא חיבור', 'file-lines', null, 'UNAVAILABLE_SCREEN')); main.append(offline);
    var about = card('', 'pf40-settings-card pf40-about'); about.append(row('about', 'אודות', 'גרסה, עזרה ומשוב', 'circle-info', function(){show('59','about');}), row('version', 'גרסת אפליקציה', '', 'file-lines', function(){show('59','version');}), row('help', 'עזרה ותמיכה', '', 'circle-question', function(){show('59','help');})); main.append(about);
    var cta = btn('voice-cta', '', function () { show('68', 'voice-cta'); }, 'pf40-cta secondary'); cta.append(icon('microphone'), el('span', '', 'קול ולשון הדיבור של MATE')); main.append(cta);
  }
  function privacyAvailable(identity) {
    var cloud = window.TravelMateCloud;
    return !!identity?.id && cloud?.currentUserId?.() === identity.id &&
      cloud.currentIdentityGeneration?.() === identity.generation;
  }
  function privacyScreen(main) {
    var box = card('פרטיות ואבטחה', 'pf40-privacy');
    box.append(
      unavailableRow('privacy-verify', 'אימות חשבון', 'מצב האימות ושינויו זמינים במרכז האבטחה', 'lock', null, 'UNAVAILABLE_SCREEN'),
      unavailableRow('privacy-devices', 'מכשירים מחוברים', 'רשימת המכשירים אינה זמינה כאן', 'user', null, 'UNAVAILABLE_SCREEN'),
      row('privacy-data', 'נתונים במכשיר', 'סטטוס מקומי ותור הסנכרון', 'file-lines', function () { show('50','privacy-data'); }),
      row('privacy-learning', 'הגדרות למידה', 'צפייה בהעדפות הנלמדות של החשבון', 'star', function () { show('37','privacy-learning'); })
    );
    main.append(box, info('ניקוי נתונים במכשיר הוא פעולה נפרדת מיציאה מהחשבון. הניקוי אינו זמין כאן.', 'warning'));
  }

  function offlineScreen(main) {
    var box = card('סטטוס הנתונים','pf40-offline');
    var counters = {};
    for (const [key, label] of [['pending','ממתינים לסנכרון'],['unknown','ללא אישור מהשרת'],
        ['failed','הסנכרון נכשל'],['conflict','דורשים יישוב התנגשות']]) {
      var line = el('p','',label+': '), value = el('strong','','—');
      if (key === 'pending') value.dataset.localPending = '';
      else value.dataset.localState = key;
      counters[key] = value;
      line.append(value);
      box.append(line);
    }
    var availability = el('p');
    function refreshLocal(announce) {
      var owner = scope(), trips = null;
      try {
        const local = window.TravelMateCloud?.localStorageStatus?.();
        if (owner?.id && same(session?.identity,owner) && local?.state === 'READY' && String(local.userId || '') === owner.id)
          trips = window.TravelMateTripStore?.getTrips();
        if (!same(owner,scope())) trips = null;
      } catch (_) { trips = null; }
      for (const key of Object.keys(counters)) {
        counters[key].textContent = Array.isArray(trips) ? String(trips.filter(function (trip) {
          return trip && String(trip.ownerId || '') === owner.id && (trip.syncConflict ? 'conflict' : trip.syncStatus) === key;
        }).length) : '—';
      }
      var network = navigator.onLine ? 'הדפדפן מחובר לרשת' : 'לא מקוון';
      availability.textContent = network+' · '+(Array.isArray(trips) ? 'סטטוס מקומי לפי הטיולים של החשבון הנוכחי' : 'נתונים מקומיים אינם זמינים');
      if (announce) say(availability.textContent+'. לא הופעל סנכרון.', 'UI_ONLY');
    }
    var button = btn('offline-refresh','רענן סטטוס מקומי',function(){refreshLocal(true);},'pf40-cta');
    button.dataset.actionState = 'PRODUCT';
    box.append(availability,el('p','','זמן סנכרון, מפות וקבצים זמינים יוצגו כשיהיה להם מקור מאומת.'),button);
    main.append(box,info('המסך קורא סטטוס מקומי. קבצים אינם נפתחים והרשאות אינן משתנות.'));
    refreshLocal(false);
  }
  function aboutScreen(main) {
    var brand = card('TravelMate','pf40-about-brand');
    brand.append(el('p','','כל הטיול שלך במקום אחד'));
    var controls = card('', 'pf40-settings-card pf40-about-actions');
    controls.append(row('about-usage','איך משתמשים?','מדריך למסכים ולפעולות','circle-question',function () {
      say('הטיולים שלי פותח את רשימת הטיולים. הגדרות פותח את כלי החשבון. לחצו על חזרה כדי לשוב להגדרות.','UI_ONLY');
    }),privacyAvailable(session.identity)
      ? row('about-privacy','פרטיות ונתונים','אילו נתונים נשמרים','lock',function () { show('40','about-privacy'); })
      : unavailableRow('about-privacy','פרטיות ונתונים','גישה זמינה בהקשר חשבון מאומת','lock',null,'UNAVAILABLE_AUTH'),
    row('about-version','גרסת היישום','הגרסה בפועל לפי סביבת ההרצה','circle-info',function () {
      var source = window.TravelMateSystemStatus?.();
      say(source?.version ? 'גרסת ווב '+source.version+' · '+source.runtime : 'גרסת הווב אינה זמינה.', 'UI_ONLY');
    }),unavailableRow('about-contact','צור קשר','ערוץ תמיכה אינו מחובר במסך זה','envelope',null,'UNAVAILABLE_SCREEN'));
    controls.querySelectorAll('.pf40-chevron').forEach(function (node) { node.dir='ltr'; node.setAttribute('aria-hidden','true'); });
    main.append(brand,controls);
  }
  function clearRender() {
    renderCleanups.splice(0).forEach(function (fn) { fn(); });
    if (session) session.root.querySelectorAll('input,textarea,select').forEach(function (n) { n.value = ''; n.checked = false; });
  }
  function paintAppearance(s) {
    var root = s.root;
    root.dataset.previewTheme = s.previewTheme;
    root.dataset.previewAccent = s.previewAccent;
    root.dataset.renderTheme = s.previewTheme === 'system' ? (document.documentElement?.dataset.theme || 'light') : s.previewTheme;
    var color = accents.find(function (p) { return p[0] === s.previewAccent; }) || accents[0];
    var palette = window.TravelMateTheme?.accents?.[s.previewAccent];
    root.style.setProperty('--pf40-accent', palette ? palette.primary : color[2]);
  }
  function render() {
    clearRender(); var s = session, root = s.root;
    // Keep the leased physical dock out of replaceChildren, then reattach once.
    s.dock.remove(); root.replaceChildren(); root.dataset.waveScreen = s.screen; root.dataset.actionState = 'DEMO_ONLY';
    paintAppearance(s);
    // Stop completed local actions before legacy document-level feature loaders.
    ['click', 'change', 'input', 'submit'].forEach(function (type) { on(root, type, function (e) { e.stopPropagation(); }); });
    var screenHeader = header();
    if (s.screen === '17') {
      screenHeader.querySelector('h1').id = 'pf40-account-profile-heading';
      root.setAttribute('aria-labelledby', 'pf40-account-profile-heading');
      root.removeAttribute('aria-label');
    } else if (root.getAttribute('aria-labelledby')) {
      root.removeAttribute('aria-labelledby');
      root.setAttribute('aria-label', 'פרופיל והגדרות — הדגמה מקומית');
    }
    root.append(screenHeader); var main = el('div', 'pf40-main');
    ({ '17': profile, '18': settings, '36': editor, '37': learning, '38': voice, '39': appearance, '40': privacyScreen, '50': offlineScreen, '59': aboutScreen, '67': avatarPicker, '68': voiceStyle })[s.screen](main);
    var status = el('p', 'pf40-status'); status.id = 'pf40-status'; status.dataset.pf40Status = ''; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
    var product = ['17','18','36','37','40','50','67'].includes(s.screen);
    main.append(status);
    if (s.screen !== '17') {
      var demo = el('p', 'pf40-foot', s.screen === '59' ? 'הגרסה המוצגת נקראת ממקור גרסה קנוני לפי סביבת ההרצה.' : product ? (s.screen === '50' ? 'תמונת מצב מקומית בלבד · ללא שליחה לשרת' : s.screen === '36' ? 'תצוגה מקדימה של פרופיל החשבון' : s.screen === '37' ? 'העדפות נלמדות · תצוגת קריאה לחשבון הנוכחי' : s.screen === '40' ? 'נתונים והעדפות בחשבון הנוכחי' : s.screen === '67' ? 'תצוגה של תמונת החשבון הנוכחי' : 'העדפות זמינות נשמרות במכשיר') : 'TravelMate V3 · Rome Blue C1 · דוגמת ממשק · ללא נתוני חשבון');
      demo.id = 'pf40-demo-label'; main.append(demo);
    }
    root.setAttribute('aria-label',product ? titles[s.screen] : 'פרופיל והגדרות — הדגמה מקומית');
    if(product) { delete root.dataset.v121Synthetic;root.dataset.actionState='PRODUCT'; }
    else root.dataset.v121Synthetic='true';
    root.append(main);
    if (s.screen === '18' || s.screen === '39') refreshAccentLabel(s);
    else s.restoreAccent = null;
    paintDock(); root.scrollTop = 0; root.querySelector('h1').focus({ preventScroll: true });
  }
  function open(id, trigger) {
    id = String(id || '17');
    if (screens.indexOf(id) < 0 || sleeping) return false;
    if (session) return refresh() ? show(id) : false;
    var identity = scope(), nav = window.TravelMateHomeNavigation, host = document.querySelector('[data-v121-home]'), dock = host?.querySelector('.v121-home-dock');
    if (id === '40' && !privacyAvailable(identity)) return false;
    if (!identity || !nav || !host || !dock || dock.dataset.mateLease === 'true' || !window.TravelMateUserProfile) return false;
    retireMateOpening();
    var root = el('section', 'pf40'); root.setAttribute('dir', 'rtl'); root.setAttribute('lang', 'he'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'פרופיל והגדרות — הדגמה מקומית'); root.setAttribute('aria-describedby', 'pf40-demo-label'); root.dataset.v121Synthetic = 'true';

    session = { identity: identity, root: root, host: host, dock: dock, dockParent: dock.parentNode, dockNext: dock.nextSibling, dockChildren: Array.from(dock.childNodes), opener: trigger || document.activeElement, stack: [], screen: id, hidden: [], previewTheme: document.documentElement?.dataset.theme === 'dark' ? 'system' : 'light', previewAccent: 'blue', modeExpanded: false, voiceLanguage: 'neutral', voiceStyle: 'auto', draft: null };
    Array.from(host.children).concat(Array.from(document.body.children).filter(function (n) { return n !== host; })).forEach(function (n) {
      if (n === dock) return;
      session.hidden.push({ node: n, hidden: n.hidden, inert: n.inert }); n.inert = true; if (n.parentNode === host) n.hidden = true;
    });
    if (window.TravelMateTheme) {
      session.previewTheme = window.TravelMateTheme.getPreference?.() || window.TravelMateTheme.get?.() || session.previewTheme;
      session.previewAccent = window.TravelMateTheme.getAccent?.() || session.previewAccent;
    }
    dock.dataset.profileLease = 'true'; host.append(root); render();
    nav.pushOverlay('profile40', function () { close(false); }); return true;
  }
  function close(updateHistory, restoreFocus) {
    if (!session) return;
    session.editorLease?.retire();
    clearRender(); var old = session; session = null;
    old.draft = null; old.stack.length = 0;
    old.dock.replaceChildren.apply(old.dock, old.dockChildren); delete old.dock.dataset.profileLease;
    old.dockParent.insertBefore(old.dock, old.dockNext?.parentNode === old.dockParent ? old.dockNext : null);
    old.hidden.forEach(function (r) { r.node.hidden = r.hidden; r.node.inert = r.inert; }); old.root.remove();
    var fromOverlay=history.state?.travelMateHomeOverlay==='profile40';
    var returning=old.tripShortcut && restoreFocus!==false && same(old.identity,scope()) &&
      (updateHistory!==false || !fromOverlay);
    if (returning) returnToTripShortcut(old,fromOverlay);
    if (updateHistory !== false) window.TravelMateHomeNavigation?.closeOverlay('profile40');
    if (restoreFocus !== false && old.opener?.isConnected && !old.opener.disabled &&
        !old.opener.closest('[hidden],[inert]') && same(old.identity, scope())) old.opener.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', function (e) {
    if (!session || !refresh() || session.editorLease?.isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); back(); }
    if (e.key === 'Tab') {
      var controls = Array.from(session.root.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')).filter(function (n) {
        return !n.disabled && !(n.tabIndex < 0) && !n.closest('[hidden],[inert]') && n.getClientRects().length;
      });
      var first = controls[0], last = controls[controls.length - 1], current = document.activeElement;
      if (!controls.includes(current) || current === (e.shiftKey ? first : last)) {
        e.preventDefault();
        ((e.shiftKey ? last : first) || session.root.querySelector('h1'))?.focus();
      }
    }
  }, true);
  window.addEventListener('beforeunload', function (e) { if (session?.draft?.dirty) { e.preventDefault(); e.returnValue = ''; } });
  // The account navigation owns the replacement entry and its focus.
  window.addEventListener('travelmate:account-context-changed', function () { retireMateOpening(); close(false, false); });
  function refreshProfile() {
    if (!refresh() || session.screen !== '17') return;
    var rows = ownedProfileTrips(window.TravelMateHomeOwner?.snapshot(), session.identity);
    if (JSON.stringify(rows && rows.map(profileCardKey)) === session.profileKey) return;
    var key = document.activeElement?.dataset.pf40Command;
    // A recent-N button could now open another trip. Return to the list action instead.
    render();
    if (key) Array.from(session.root.querySelectorAll('button')).find(function (n) {
      return n.dataset.pf40Command === (key.startsWith('recent-') ? 'all-trips' : key);
    })?.focus();
  }
  window.addEventListener('travelmate:home-auth', refreshProfile);
  window.addEventListener('travelmate:home-rendered', refreshProfile);
  window.addEventListener('travelmate:home-auth', ()=>queueMicrotask(claimTripShortcut));
  window.addEventListener('pageshow', ()=>queueMicrotask(claimTripShortcut));
  window.addEventListener('travelmate:profile-change', function (event) {
    if (session?.screen !== '67' || !refresh() || event.detail?.user?.id !== session.identity.id) return;
    if (session.editorLease?.isOpen()) { session.editorNeedsRefresh=true; return; }
    var focused = document.activeElement?.dataset.pf40Command;
    render();
    if (focused) session.root.querySelector('[data-pf40-command="' + focused + '"]')?.focus();
  });
  function markSwatch(button, selected) {
    var check = button.querySelector('.pf40-swatch-check');
    if (selected && !check) {
      check = icon('check');
      check.classList.add('pf40-swatch-check');
      button.append(check);
    } else if (!selected && check) check.remove();
  }
  function updateAppearanceControls(active) {
    refreshAccentLabel(active);
    active.root.querySelectorAll('button').forEach(function (button) {
      var key = button.dataset.pf40Command, pressed;
      if (!key) return;
      if (key.startsWith('mode-')) pressed = key === 'mode-' + active.previewTheme;
      else if (key.startsWith('color-') || key.startsWith('accent-')) {
        pressed = key === 'color-' + active.previewAccent || key === 'accent-' + active.previewAccent;
        if (key.startsWith('accent-')) markSwatch(button, pressed);
      } else if (key === 'display-mode') {
        var label = button.querySelector('.pf40-pill');
        if (label) label.textContent = active.previewTheme === 'dark' ? 'כהה' : active.previewTheme === 'system' ? 'מערכת' : 'בהיר';
      }
      if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed));
    });
  }
  function syncAppearance(event) {
    if (!refresh()) return;
    var owner = window.TravelMateTheme, active = session;
    if (event?.type === 'travelmate:accent-change') active.restoreAccent = null;
    active.previewTheme = owner?.getPreference?.() || active.previewTheme;
    active.previewAccent = owner?.getAccent?.() || active.previewAccent;
    paintAppearance(active);
    if (['18', '39'].includes(active.screen)) updateAppearanceControls(active);
  }
  window.addEventListener('travelmate:theme-change', syncAppearance);
  window.addEventListener('travelmate:accent-change', syncAppearance);
  window.addEventListener('pagehide', function () { sleeping = true; retireMateOpening(); clearTimeout(shortcutRetry);shortcutRetry=null;close(false, false); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) { sleeping = false; window.TravelMateHomeNavigation?.closeOverlay('profile40'); } });
  window.TravelMateHomeNavigation?.bind(function () { retireMateOpening(); if (session) close(false, false); });
  queueMicrotask(claimTripShortcut);
  window.TravelMateProfile40 = Object.freeze({ open: open, show: show, close: close, refresh: refresh, isOpen: function () { return !!session; } });
})();
