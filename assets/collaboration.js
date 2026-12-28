(function () {
  'use strict';

  if (!window.travelMateTripReady || !window.TravelMateCloud) return;
  var cloud = window.TravelMateCloud;
  var state = { trip: null, session: null, members: [], messages: [], unsubscribe: null, activated: false, activating: false, accessCheckPromise: null, lastAccessCheckAt: 0 };
  var ui, connectionEpoch = 0, connection = null, reconnectTimer, revokedIdentity;
  var inviteEpoch = 0;
  var inviteDock = null;
  var releaseInviteHeader = null;
  var chatDock = null;
  var chatEpoch = 0;
  var restoreChatHeader = null;
  var pendingActivityShare = null;
  var publicPlaceShare = null;
  var PLACE_MESSAGE_PREFIX = '[[TM_PLACE_V1]]';
  var MESSAGE_LIMIT = 100;

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function initials(name) {
    return String(name || 'מטייל').trim().split(/\s+/).slice(0, 2).map(function (part) { return part.charAt(0); }).join('').toUpperCase();
  }

  function memberName(userId) {
    var member = state.members.find(function (item) { return String(item.user_id) === String(userId); });
    return member ? member.display_name : 'מטייל';
  }

  function roleLabel(role) {
    return role === 'owner' ? 'מנהל הטיול' : role === 'viewer' ? 'צפייה בלבד' : 'יכול לערוך';
  }

  function currentMember() {
    if (!state.activated || !connectionCurrent(connection)) return null;
    return state.members.find(function (item) { return String(item.user_id) === String(state.session.user.id); }) || null;
  }

  function isOwner() {
    return Boolean(state.session && String(state.trip.ownerId) === String(state.session.user.id));
  }

  function cleanPlace(place) {
    if (window.TravelMatePlaceActions && window.TravelMatePlaceActions.clean) return window.TravelMatePlaceActions.clean(place);
    place = place || {};
    return {
      name: String(place.name || 'מקום').trim().slice(0, 160),
      category: String(place.category || '').trim().slice(0, 100),
      description: String(place.description || '').trim().slice(0, 280),
      lat: String(place.lat || '').trim().slice(0, 30),
      lon: String(place.lon || '').trim().slice(0, 30),
      officialUrl: String(place.officialUrl || '').slice(0, 500),
      ratingsUrl: String(place.ratingsUrl || place.maps || '').slice(0, 500)
    };
  }

  function encodePlaceMessage(place) {
    return PLACE_MESSAGE_PREFIX + JSON.stringify(cleanPlace(place));
  }

  function decodePlaceMessage(body) {
    if (String(body || '').indexOf(PLACE_MESSAGE_PREFIX) !== 0) return null;
    try { return cleanPlace(JSON.parse(String(body).slice(PLACE_MESSAGE_PREFIX.length))); }
    catch (error) { return null; }
  }

  function applyV121Presentation(section) {
    if (document.body.dataset.screenId !== '06') return;
    section.classList.remove('section');
    section.dataset.v121Group = '';
    var head = section.querySelector('.collaboration-heading');
    head.innerHTML = '<button type="button" class="trip-action-back" aria-label="חזרה לסקירת הטיול"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      '<div><h1>שיתוף ומשתתפים</h1><p>TravelMate · קבוצת הטיול</p></div>' +
      '<button type="button" data-v121-members-search aria-label="חיפוש משתתפים" aria-expanded="false" aria-controls="v121-members-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>';
    var hero = document.createElement('div');
    hero.className = 'v121-group-hero';
    if (/טוקיו|tokyo|יפן|japan/i.test([state.trip.city,state.trip.country].join(' '))) hero.classList.add('v121-group-japan');
    var tripTitle = document.createElement('small');
    tripTitle.textContent = state.trip.name || state.trip.city || '';
    var heroTitle = document.createElement('strong');
    heroTitle.textContent = 'נוסעים ביחד';
    hero.append(tripTitle,heroTitle);head.after(hero);
    var connectivity = document.createElement('p');
    connectivity.className = 'v121-member-search-status';
    connectivity.dataset.groupConnectivity = '';
    connectivity.setAttribute('role','status');
    connectivity.hidden = true;
    hero.after(connectivity);
    var members=section.querySelector('.members-card'), count=members.querySelector('[data-member-count]');
    var stats=document.createElement('div');stats.className='v121-group-stats';
    var countCard=document.createElement('div');countCard.append(count,document.createTextNode('משתתפים'));
    var pending=document.createElement('div');pending.innerHTML='<strong>—</strong>הזמנות ממתינות';
    stats.append(countCard,pending);members.before(stats);
    members.querySelector('h2').textContent='מי משתתף?';
    var actions=members.querySelector('header');
    members.append(actions.querySelector('[data-create-invite]'));
    var invite=members.querySelector('[data-create-invite]');invite.querySelector('i').setAttribute('aria-hidden','true');
    invite.lastChild.textContent=' הזמן משתתף';
    var filter=document.createElement('input');filter.type='search';filter.id='v121-members-search';filter.hidden=true;
    filter.setAttribute('aria-label','חיפוש משתתפים');filter.placeholder='חיפוש משתתפים';
    actions.after(filter);
    var search=head.querySelector('[data-v121-members-search]');
    var list=members.querySelector('[data-member-list]');
    var searchStatus=document.createElement('p');
    searchStatus.className='v121-member-search-status';
    searchStatus.setAttribute('role','status');searchStatus.hidden=true;
    list.after(searchStatus);
    function filterMembers() {
      var query=filter.value.trim().toLocaleLowerCase(), matches=0;
      for (var row of list.children) {
        row.hidden=!row.querySelector('.member-copy').textContent.toLocaleLowerCase().includes(query);
        if (!row.hidden) matches++;
      }
      searchStatus.hidden=filter.hidden || !query || matches!==0;
      searchStatus.textContent=searchStatus.hidden ? '' : 'אין משתתפים שמתאימים לחיפוש.';
    }
    function showSearch(open) {
      filter.hidden=!open;
      search.setAttribute('aria-expanded',String(open));
      if (open) filter.focus(); else {filter.value='';search.focus();}
      filterMembers();
    }
    search.addEventListener('click',()=>showSearch(filter.hidden));
    filter.addEventListener('input',filterMembers);
    filter.addEventListener('keydown',event=>{
      if (event.key!=='Escape') return;
      event.preventDefault();event.stopPropagation();showSearch(false);
    });
    const chat=section.querySelector('.chat-card');
    const entry=document.createElement('button');
    entry.type='button';
    entry.disabled=true;
    entry.className='v121-group-chat-entry';
    entry.textContent='שיחות הטיול';
    entry.setAttribute('aria-expanded','false');
    entry.setAttribute('aria-controls','v121-group-chat');
    chat.id='v121-group-chat';
    chat.dataset.waveScreen='58';
    chat.hidden=true;
    chat.before(entry);
    entry.addEventListener('click',openChat58);
    const documents=document.createElement('button');
    documents.type='button';
    documents.className='v121-group-chat-entry';
    documents.textContent='מסמכי הטיול';
    documents.dataset.groupVault='';
    documents.hidden=true;
    documents.style.display='none';
    documents.addEventListener('click',function(){void openGroupVault(documents);});
    entry.after(documents);

    const chatHeader=chat.querySelector('header');
    chatHeader.className='v121-chat-hero';
    if (/טוקיו|tokyo|יפן|japan/i.test([state.trip.city,state.trip.country].join(' '))) chatHeader.classList.add('v121-chat-japan');
    const chatStatus=chatHeader.querySelector('[data-chat-status]');
    chatHeader.innerHTML='<button type="button" class="v121-chat-back" aria-label="חזרה למשתתפים"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>' +
      '<div data-chat58-tools></div><small data-chat-trip-context></small><h2 tabindex="-1">שיחות הטיול</h2><p>מקום, פעילות או רגע — משתפים בשליטה</p>';
    chatHeader.querySelector('[data-chat-trip-context]').textContent=[state.trip.city,state.trip.name||state.trip.country].filter(Boolean).join(' · ');
    chatHeader.querySelector('button').addEventListener('click',()=>closeChat58());
    // Keep the existing status node for the collaboration owner.
    const summary=document.createElement('div');
    summary.className='v121-chat-summary';
    summary.innerHTML='<i class="fa-solid fa-users" aria-hidden="true"></i><div><strong data-chat-trip-name></strong><small data-chat-member-count></small></div>';
    summary.querySelector('[data-chat-trip-name]').textContent=state.trip.name||state.trip.city||'קבוצת הטיול';
    summary.append(chatStatus);
    const sharing=document.createElement('section');
    sharing.className='v121-chat-sharing';
    sharing.setAttribute('aria-labelledby','v121-chat-sharing-title');
    sharing.innerHTML='<h3 id="v121-chat-sharing-title">מה משתפים?</h3><div class="v121-chat-share-actions">' +
      '<button type="button" disabled aria-describedby="v121-chat-no-gps"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> המיקום הנוכחי</button>' +
      '<button type="button" data-chat-share-source="plan"><i class="fa-regular fa-calendar" aria-hidden="true"></i> מהתוכנית</button>' +
      '<button type="button" data-chat-share-source="saved"><i class="fa-regular fa-heart" aria-hidden="true"></i> מקום שמור</button>' +
      '</div><p id="v121-chat-no-gps">המיקום הנוכחי אינו זמין. השיתוף נעשה בפעולה מפורשת.</p>';
    const composer=chat.querySelector('[data-group-composer]');
    composer.elements.message.placeholder='כתבו הודעה...';
    composer.querySelector('[data-chat-share-place]').hidden=true;
    chatHeader.after(summary);
    composer.before(sharing);
    chat.addEventListener('keydown',event=>{
      if (event.key!=='Escape' || !ui.placeDialog.hidden) return;
      event.preventDefault();event.stopPropagation();closeChat58();
    });
    const inviteDialog=section.querySelector('[data-invite-dialog]');
    const inviteCard=inviteDialog.firstElementChild;
    inviteDialog.dataset.waveScreen='57';
    inviteCard.setAttribute('role','dialog');
    inviteCard.setAttribute('aria-modal','false');
    const inviteTitle=inviteCard.querySelector('h2');
    inviteTitle.id='v121-invite-title';
    inviteTitle.textContent='הזמנה ושיתוף קישור';
    inviteCard.setAttribute('aria-labelledby',inviteTitle.id);

    const header=document.createElement('header');
    header.className='v121-invite-header';
    if (/טוקיו|tokyo|יפן|japan/i.test([state.trip.city,state.trip.country].join(' '))) header.classList.add('v121-invite-japan');
    const context=document.createElement('small');
    context.textContent=[state.trip.city,state.trip.name||state.trip.country].filter(Boolean).join(' · ');
    const back=inviteCard.querySelector('[data-invite-close]');
    back.setAttribute('aria-label','חזרה למשתתפים');
    back.firstElementChild.className='fa-solid fa-chevron-right';
    back.firstElementChild.setAttribute('aria-hidden','true');
    const description=inviteCard.querySelector(':scope > p');
    description.textContent='מזמינים חברים, עם הרשאות ברורות';
    const bar=document.createElement('div');
    bar.className='v121-invite-bar';
    const tools=document.createElement('div');
    tools.dataset.inviteTools='';
    bar.append(tools,back);
    header.append(bar,context,inviteTitle,description);

    const content=document.createElement('div');
    content.className='v121-invite-content';
    const form=document.createElement('section');
    form.className='v121-invite-form';
    const formTitle=document.createElement('h3');
    formTitle.textContent='שיתוף טיול';
    const role=inviteCard.querySelector('label');
    const roleField=role.querySelector('select');
    role.firstChild.nodeValue='הרשאת מצטרף';
    roleField.value='viewer';
    const generate=inviteCard.querySelector('[data-invite-generate]');
    generate.lastChild.nodeValue=' יצירת קישור הזמנה';
    const result=inviteCard.querySelector('[data-invite-result]');
    result.querySelector('input').setAttribute('aria-label','קישור הזמנה');
    const status=inviteCard.querySelector('[data-invite-status]');
    status.setAttribute('role','status');
    const note=document.createElement('p');
    note.className='v121-invite-note';
    note.textContent='שליחה בדוא״ל אינה זמינה. הקישור נוצר רק לאחר לחיצה מפורשת.';
    form.append(formTitle,role,generate,result,status);
    content.append(form,note);
    inviteCard.replaceChildren(header,content);
    inviteDialog.addEventListener('keydown',event=>{
      if (event.key==='Escape') {event.preventDefault();event.stopPropagation();closeInvite();}
    });
    chat.querySelector('h2').textContent='שיחות הטיול';
  }

  function createInterface() {
    var modules = document.querySelector('.modules');
    if (modules && !modules.querySelector('[href="#group"]')) {
      modules.insertAdjacentHTML('beforeend', '<a class="module collaboration-module" href="#group"><span class="icon"><i class="fa-solid fa-comments"></i></span><strong>הקבוצה</strong><small>חברים, סנכרון וצ׳אט משותף</small></a>');
    }
    var section = document.createElement('section');
    section.id = 'group';
    section.className = 'section collaboration-section';
    section.innerHTML = '<div class="section-head collaboration-heading"><div><p>כל המטיילים במקום אחד</p><h1>הקבוצה של הטיול</h1></div><span class="collaboration-live" hidden><i></i> סנכרון חי</span></div>' +
      '<div class="collaboration-signed-out" data-group-signed-out hidden><i class="fa-solid fa-user-lock"></i><div><strong>צריך להתחבר כדי לשתף את הטיול</strong><p>אפשר להתחבר דרך אזור המסמכים ולאחר מכן לחזור לכאן.</p></div><a href="#documents">מעבר להתחברות</a></div>' +
      '<div class="collaboration-grid" data-group-content hidden>' +
        '<article class="group-card members-card"><header><div><span>חברי הטיול</span><h2><span data-member-count>0</span> מטיילים</h2></div><button type="button" data-create-invite><i class="fa-solid fa-user-plus"></i> הזמנה</button></header><div class="member-list" data-member-list></div><p class="group-privacy"><i class="fa-solid fa-lock"></i> רק חברי הטיול יכולים לראות את התוכנית והשיחות.</p></article>' +
        '<article class="group-card chat-card"><header><div><span>שיחה קבוצתית</span><h2>הודעות</h2></div><span class="chat-online" data-chat-status>ממתין לחיבור</span></header><div class="group-chat" data-group-chat aria-live="polite"></div><form class="group-composer" data-group-composer><button type="button" class="composer-place-button" data-chat-share-place aria-label="שיתוף מקום בקבוצה" title="שיתוף מקום"><i class="fa-solid fa-location-dot"></i></button><textarea name="message" maxlength="2000" rows="1" placeholder="כתיבת הודעה לקבוצה…" aria-label="הודעה לקבוצה" required></textarea><button type="submit" aria-label="שליחת הודעה"><i class="fa-solid fa-paper-plane"></i></button></form></article>' +
      '</div>' +
      '<div class="invite-dialog" data-invite-dialog hidden><div class="invite-card"><button type="button" class="invite-close" data-invite-close aria-label="סגירה"><i class="fa-solid fa-xmark"></i></button><i class="fa-solid fa-people-roof invite-hero-icon"></i><h2>הזמנת מטיילים</h2><p>בחר הרשאה וצור קישור שאפשר לשלוח ב־WhatsApp.</p><label>הרשאה<select data-invite-role><option value="editor">יכול לערוך את הטיול</option><option value="viewer">צפייה בלבד</option></select></label><button type="button" class="invite-create" data-invite-generate><i class="fa-solid fa-link"></i> יצירת קישור מאובטח</button><div class="invite-result" data-invite-result hidden><input type="text" readonly data-invite-url><div><button type="button" data-invite-share><i class="fa-brands fa-whatsapp"></i> שיתוף</button><button type="button" data-invite-copy><i class="fa-solid fa-copy"></i> העתקה</button></div><small>הקישור תקף לשבעה ימים ועד 20 מצטרפים.</small></div><p class="invite-status" data-invite-status></p></div></div>' +
      '<div class="chat-place-dialog" data-chat-place-dialog hidden><div class="chat-place-picker"><button type="button" class="invite-close" data-chat-place-close aria-label="סגירה"><i class="fa-solid fa-xmark"></i></button><span class="chat-place-hero"><i class="fa-solid fa-map-location-dot"></i></span><h2>שיתוף מקום בקבוצה</h2><p>לחיצה על מקום תשלח אותו לקבוצה ככרטיס עם אפשרות ניווט.</p><div class="chat-place-list" data-chat-place-list></div><a href="#places" data-chat-place-go><i class="fa-solid fa-map-location-dot" aria-hidden="true"></i> מעבר למקומות</a></div></div>' +
      '<div class="collaboration-toast" data-collaboration-toast role="status"></div>';
    applyV121Presentation(section);
    var external = document.querySelector('.external-resources');
    if (external) external.insertAdjacentElement('beforebegin', section);
    else document.querySelector('main.content').appendChild(section);
    return {
      section: section,
      signedOut: section.querySelector('[data-group-signed-out]'),
      connectivity: section.querySelector('[data-group-connectivity]'),
      content: section.querySelector('[data-group-content]'),
      members: section.querySelector('[data-member-list]'),
      memberCount: section.querySelector('[data-member-count]'),
      inviteButton: section.querySelector('[data-create-invite]'),
      chat: section.querySelector('[data-group-chat]'),
      chatPage: section.querySelector('[data-wave-screen="58"]'),
      chatEntry: section.querySelector('[aria-controls="v121-group-chat"]'),
      vaultButton: section.querySelector('[data-group-vault]'),
      chatStatus: section.querySelector('[data-chat-status]'),
      liveBadge: section.querySelector('.collaboration-live'),
      composer: section.querySelector('[data-group-composer]'),
      sharePlaceButton: section.querySelector('[data-chat-share-place]'),
      placeDialog: section.querySelector('[data-chat-place-dialog]'),
      placeList: section.querySelector('[data-chat-place-list]'),
      dialog: section.querySelector('[data-invite-dialog]'),
      inviteRole: section.querySelector('[data-invite-role]'),
      inviteResult: section.querySelector('[data-invite-result]'),
      inviteUrl: section.querySelector('[data-invite-url]'),
      inviteStatus: section.querySelector('[data-invite-status]'),
      toast: section.querySelector('[data-collaboration-toast]')
    };
  }

  function toast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { ui.toast.classList.remove('show'); }, 3000);
  }

  function renderMembers() {
    ui.memberCount.textContent = state.members.length;
    ui.members.innerHTML = '';
    state.members.forEach(function (member) {
      var row = document.createElement('div');
      row.className = 'group-member';
      var mine = state.session && String(member.user_id) === String(state.session.user.id);
      var controls = '';
      if (isOwner() && member.role !== 'owner') {
        controls = '<select data-member-role="' + escapeHtml(member.user_id) + '" aria-label="הרשאת ' + escapeHtml(member.display_name) + '"><option value="editor"' + (member.role === 'editor' ? ' selected' : '') + '>עורך</option><option value="viewer"' + (member.role === 'viewer' ? ' selected' : '') + '>צופה</option></select><button type="button" data-remove-member="' + escapeHtml(member.user_id) + '" aria-label="הסרת המטייל"><i class="fa-solid fa-user-minus"></i></button>';
      }
      row.innerHTML = '<span class="member-avatar">' + escapeHtml(initials(member.display_name)) + '</span><span class="member-copy"><strong>' + escapeHtml(member.display_name) + (mine ? ' · אתה' : '') + '</strong><small>' + roleLabel(member.role) + '</small></span><span class="member-controls">' + controls + '</span>';
      ui.members.appendChild(row);
    });
    ui.section.querySelector('#v121-members-search')?.dispatchEvent(new Event('input'));
    ui.inviteButton.hidden = !state.activated || !isOwner();
    var me = currentMember();
    if (ui.chatEntry) ui.chatEntry.disabled = !me;
    if (ui.vaultButton) {
      ui.vaultButton.hidden=!canOpenGroupVault(connection);
      ui.vaultButton.style.display=ui.vaultButton.hidden ? 'none' : '';
    }
    if (ui.chatPage) {
      ui.chatPage.querySelector('[data-chat-member-count]').textContent=state.members.length+' משתתפים';
      ui.chatPage.querySelectorAll('[data-chat-share-source]').forEach(button=>{button.disabled=!me;});
      if (!me) closeChat58(false);
    }
    var accessRevoked = Boolean(state.session && !isOwner() && !me);
    var sharedUnavailable = !state.activated && state.trip.ownerId && state.trip.ownerId !== cloud.currentUserId?.();
    document.body.classList.toggle('trip-viewer', Boolean(accessRevoked || sharedUnavailable || me && me.role === 'viewer'));
    ui.composer.querySelector('textarea').disabled = !me;
    ui.composer.querySelectorAll('button').forEach(function (button) { button.disabled = !me; });
    ui.sharePlaceButton.disabled = !me;
  }

  function messageNode(message) {
    var mine = state.session && String(message.sender_user_id) === String(state.session.user.id);
    var article = document.createElement('article');
    var senderKey = String(message.sender_user_id || 'guest');
    var senderHash = 0;
    for (var senderIndex = 0; senderIndex < senderKey.length; senderIndex += 1) {
      senderHash = ((senderHash << 5) - senderHash + senderKey.charCodeAt(senderIndex)) | 0;
    }
    article.className = 'group-message sender-tone-' + (Math.abs(senderHash) % 6) + (mine ? ' mine' : '');
    article.dataset.messageId = message.id;
    var time = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' }).format(new Date(message.created_at));
    var place = decodePlaceMessage(message.body);
    if (place) {
      article.classList.add('place-message');
      article.__travelMatePlace = place;
      article.innerHTML = '<span class="message-sender">' + escapeHtml(mine ? 'אתה' : memberName(message.sender_user_id)) + '</span><div class="message-place-card"><span class="message-place-pin"><i class="fa-solid fa-location-dot"></i></span><div class="message-place-copy"><small>' + escapeHtml(place.category || 'מקום משותף') + '</small><strong>' + escapeHtml(place.name) + '</strong>' + (place.description ? '<p>' + escapeHtml(place.description) + '</p>' : '') + '</div><div class="message-place-actions"><button type="button" data-message-place-navigate><i class="fa-solid fa-route"></i> ניווט</button><button type="button" data-message-place-share><i class="fa-brands fa-whatsapp"></i> שיתוף</button></div></div><time>' + escapeHtml(time) + '</time>';
    } else {
      article.innerHTML = '<span class="message-sender">' + escapeHtml(mine ? 'אתה' : memberName(message.sender_user_id)) + '</span><p>' + escapeHtml(message.body) + '</p><time>' + escapeHtml(time) + '</time>';
    }
    return article;
  }

  function renderMessages() {
    ui.chat.innerHTML = '';
    if (!state.messages.length) {
      ui.chat.innerHTML = '<div class="chat-empty"><i class="fa-regular fa-comments"></i><strong>השיחה מתחילה כאן</strong><span>שלח הודעה ראשונה לחברי הטיול.</span></div>';
      return;
    }
    state.messages.forEach(function (message) { ui.chat.appendChild(messageNode(message)); });
    ui.chat.scrollTop = ui.chat.scrollHeight;
  }

  function groupIdentity() {
    var route = new URLSearchParams(location.search);
    return JSON.stringify([state.trip.ownerId, state.trip.id, cloud.currentUserId?.(),
      cloud.currentIdentityGeneration?.(), location.pathname, route.get('id'), route.get('owner')]);
  }

  function connectionCurrent(link) {
    return link && connection === link && groupIdentity() === link.identity &&
      Date.now() < link.expires && navigator.onLine !== false && isGroupView();
  }

  function canOpenGroupVault(link) {
    return state.activated && connectionCurrent(link) && link.actor===link.owner &&
      currentMember()?.role==='owner';
  }

  async function openGroupVault(button) {
    const link=connection, vault=window.TravelMateVault40;
    if (!button.isConnected || button.disabled || !ui.chatPage.hidden || !ui.dialog.hidden ||
        !canOpenGroupVault(link) || !vault?.isAvailable()) return;
    const scope=vault.context();
    if (!scope || scope.userId!==link.actor || scope.ownerId!==link.owner || scope.tripId!==link.trip) return;
    button.disabled=true;
    try {
      if (!await revalidateAccess(true) || !button.isConnected || !ui.chatPage.hidden || !ui.dialog.hidden ||
          !canOpenGroupVault(link) || window.TravelMateVault40!==vault || !vault.isAvailable() || !vault.same(scope,vault.context())) return;
      vault.open(button,'16');
    } finally {
      button.disabled=false;
    }
  }

  function memberIn(rows, link) {
    return rows.find(function (member) {
      return String(member.user_id) === link.actor && ['owner','editor','viewer'].includes(member.role);
    });
  }

  async function loadMembers(link = connection) {
    if (!connectionCurrent(link)) return false;
    const read=++link.memberRead;
    try {
      var members = await cloud.listTripMembers(link.owner, link.trip);
      if (!connectionCurrent(link)) return false;
      var member = memberIn(members, link);
      if (!member) { revokeMembership(link); return false; }
    } catch (error) {
      if (read!==link.memberRead) return false;
      throw error;
    }
    if (member.role === 'viewer' && currentMember()?.role === 'editor' && link.actor !== link.owner) {
      await refreshViewerAccess(link);
      return false;
    }
    // Do not let a delayed roster overwrite a newer one. Revocation and
    // downgrade above always take precedence over a successful display.
    if (read!==link.memberRead) return false;
    state.members = members;
    renderMembers();
    renderMessages();
    refreshPlacePicker();
    return true;
  }

  function markSharingDock() {
    const button=document.querySelector('[data-v121-dock] [data-mobile-menu]');
    const icon=button?.querySelector('i'), label=button?.querySelector('span');
    if (!icon || !label) return null;
    const saved={button,icon,label,iconClass:icon.className,text:label.textContent,aria:button.getAttribute('aria-label')};
    icon.className='fa-solid fa-users';
    label.textContent='שיתוף';
    button.setAttribute('aria-label','שיתוף ומשתתפים');
    return saved;
  }

  function restoreSharingDock(saved) {
    if (!saved) return;
    const {button,icon,label,iconClass,text,aria}=saved;
    icon.className=iconClass;
    label.textContent=text;
    if (aria === null) button.removeAttribute('aria-label');
    else button.setAttribute('aria-label',aria);
  }

  function startChatHeader() {
    const slot=ui.chatPage.querySelector('[data-chat58-tools]');
    // The canonical shell owns both controls and their restoration origin.
    return window.TravelMateAppShell?.mountTripHeader?.(slot) || null;
  }

  function openChat58() {
    if (!ui.chatPage.hidden || !isGroupView() || !currentMember() || !sameChatAccount()) return;
    ui.chatPage.hidden=false;
    ui.section.setAttribute('data-v121-chat-open','');
    ui.chatEntry.setAttribute('aria-expanded','true');
    chatDock=markSharingDock();
    restoreChatHeader=startChatHeader();
    window.TravelMateHistory?.pushOverlay('chat58',()=>closeChat58(ui.chatPage.contains(document.activeElement)||!ui.placeDialog.hidden,true));
    window.scrollTo(0,0);
    ui.chatPage.querySelector('h2').focus({preventScroll:true});
    ui.chat.scrollTop=ui.chat.scrollHeight;
  }

  // Only the four fields already shown in an activity preview can cross this handoff.
  function activityShareFields(trip,id) {
    if (!trip || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
        !id || id!==id.trim() || !Array.isArray(trip.activities)) return null;
    const rows=trip.activities.filter(row=>row?.id!=null && String(row.id).trim()===id);
    if (rows.length!==1 || String(rows[0].id)!==id ||
        window.TravelMateToday?.admittedRows?.(trip,rows)?.length!==1) return null;
    const {title,date,time,locationName}=rows[0];
    const fields=[title,date,time,locationName];
    return fields.every(value=>value==null || typeof value==='string') ? fields : null;
  }

  function openActivityShare(scope, id) {
    var trip=scope?.trip, actor=cloud.currentUserId?.(), generation=cloud.currentIdentityGeneration?.();
    var navigation=window.TravelMateHistory, route=new URLSearchParams(location.search);
    if (!trip || !actor || !Number.isSafeInteger(generation) || scope.userId!==actor || scope.generation!==generation ||
        route.get('id')!==String(trip.id) || route.get('owner')!==String(trip.ownerId) || !navigation) return false;
    const fields=activityShareFields(trip,String(id));
    if(!fields)return false;
    pendingActivityShare={actor:actor,generation:generation,id:String(id),trip:String(trip.id),owner:String(trip.ownerId),
      fields:fields,expires:Date.now()+15000};
    navigation.navigate('group');
    return true;
  }
  function consumeActivityShare() {
    var request=pendingActivityShare;
    pendingActivityShare=null;
    if (!request || request.expires<Date.now() || request.generation!==cloud.currentIdentityGeneration?.() ||
        request.actor!==cloud.currentUserId?.() || !connectionCurrent(connection) || !currentMember() ||
        request.owner!==connection.owner || request.trip!==connection.trip || !ui.chatPage.hidden) return;
    var trip=window.TravelMateTripStore?.getTrip(request.trip,request.owner);
    const fields=activityShareFields(trip,request.id);
    if (!fields || String(trip.ownerId)!==request.owner || String(trip.id)!==request.trip ||
        !fields.every((value,index)=>value===request.fields[index])) {
      toast('פרטי הפעילות השתנו. חזרו לתוכנית ובחרו אותה מחדש.');
      return;
    }
    var preview=fields
      .filter(function (value) { return typeof value==='string' && value.trim(); })
      .map(function (value) { return value.trim(); }).join(' · ').slice(0,600);
    if (!preview) return;
    openChat58();
    if (ui.chatPage.hidden) return;
    ui.composer.elements.message.value=preview;
    ui.chatStatus.textContent='טיוטת שיתוף פעילות · ההודעה תישלח רק לאחר בחירה בשליחה.';
  }
  function publicPlacePayload(place) {
    var source = /^osm:(node|way|relation):([1-9][0-9]*)$/.exec(place?.sourceId);
    if (!source || place.source !== 'OpenStreetMap') return null;
    var url = 'https://www.openstreetmap.org/' + source[1] + '/' + source[2];
    if (place.sourceUrl !== url) return null;
    function publicText(value, limit) {
      if (typeof value !== 'string' || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)) return '';
      var text = value.trim();
      return text.length <= limit ? text : '';
    }
    var title = publicText(place.name, 160), text = publicText(place.address, 280);
    return title && text ? Object.freeze({title:title, text:text, url:url}) : null;
  }

  function openPublicPlaceShare(request) {
    if (request?.kind !== 'PUBLIC_PLACE' || publicPlaceShare || !window.TravelMateHistory?.pushOverlayDetail) return false;
    var payload = publicPlacePayload(request.place);
    if (!payload) return false;
    var dialog = document.createElement('dialog');
    if (typeof dialog.showModal !== 'function') return false;
    var events = new AbortController(), expiryTimer, detailEntry, pending = false, closing = false;
    function current() {
      if (events.signal.aborted || request.actor !== cloud.currentUserId?.() ||
          request.generation !== cloud.currentIdentityGeneration?.() || !(request.expires > Date.now())) return false;
      var latest = request.readPlace();
      if (latest?.sourceId !== request.place.sourceId) return false;
      var outgoing = publicPlacePayload(latest);
      return outgoing?.title === payload.title && outgoing.text === payload.text && outgoing.url === payload.url;
    }
    function remove(restore) {
      if (events.signal.aborted) return;
      events.abort();
      clearTimeout(expiryTimer);
      publicPlaceShare = null;
      dialog.close();
      dialog.remove();
      if (restore) request.restoreFocus();
    }
    function onPreviewEntry() {
      return !!detailEntry && history.state?.travelMateOverlay === 'places40' &&
        history.state.travelMateOverlayDetail === detailEntry;
    }
    function dismiss() {
      if (closing || events.signal.aborted || !onPreviewEntry()) return;
      closing = true;
      history.back();
    }
    function watchContext() {
      if (!current()) {
        var throughHistory = !closing && onPreviewEntry() && document.body.dataset.tripView === 'places' &&
          cloud.currentUserId?.() === request.actor && cloud.currentIdentityGeneration?.() === request.generation;
        remove(false);
        if (throughHistory) history.back();
      }
    }
    function usable() {
      try {
        return typeof navigator.share === 'function' &&
          (typeof navigator.canShare !== 'function' || navigator.canShare(payload));
      } catch (error) { return false; }
    }
    if (!current()) return false;
    dialog.className = 'chat-place-picker';
    dialog.dir = 'rtl';
    dialog.dataset.waveScreen = '58';
    dialog.dataset.publicPlaceShare58 = '';
    dialog.setAttribute('aria-labelledby','public-place-share-heading');
    dialog.innerHTML = '<h2 id="public-place-share-heading" tabindex="-1">שיתוף מקום ציבורי</h2>' +
      '<div class="chat-place-list" data-public-place-share-preview><strong></strong><span></span><bdi></bdi></div>' +
      '<label>יעד השיתוף <select data-public-place-share-destination><option value="">בחירת יעד</option></select></label>' +
      '<p role="status" data-public-place-share-status></p>' +
      '<button type="button" data-public-place-share-cancel>ביטול</button> ' +
      '<button type="button" data-public-place-share-confirm disabled>פתיחת חלון השיתוף</button>';
    dialog.querySelector('strong').textContent = payload.title;
    dialog.querySelector('[data-public-place-share-preview] span').textContent = payload.text;
    dialog.querySelector('bdi').textContent = payload.url;
    var destination = dialog.querySelector('select'), confirm = dialog.querySelector('[data-public-place-share-confirm]');
    var status = dialog.querySelector('[data-public-place-share-status]');
    if (usable()) destination.add(new Option('בחירת נמען בממשק השיתוף של המכשיר','device'));
    else { destination.disabled = true; status.textContent = 'השיתוף אינו זמין במכשיר הזה.'; }
    destination.addEventListener('change',function () {
      confirm.disabled = pending || destination.value !== 'device' || !usable();
    });
    confirm.addEventListener('click',async function () {
      if (!current()) { watchContext(); return; }
      if (closing || pending || confirm.disabled || destination.value !== 'device' || !usable()) return;
      pending = true;
      confirm.disabled = destination.disabled = true;
      try {
        await navigator.share(payload);
        if (current()) dismiss();
      } catch (error) {
        if (!current()) return;
        if (error.name === 'AbortError') dismiss();
        else status.textContent = 'לא ניתן לפתוח את חלון השיתוף.';
      } finally {
        pending = false;
        if (current() && !closing) destination.disabled = confirm.disabled = !usable();
      }
    });
    dialog.addEventListener('cancel',function (event) { event.preventDefault(); dismiss(); });
    dialog.addEventListener('keydown',function (event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); }
    });
    dialog.querySelector('[data-public-place-share-cancel]').addEventListener('click',dismiss);
    var shown = window.TravelMateHistory.pushOverlayDetail('places40',function (open) {
      if (!open) { remove(true); return true; }
      if (!current()) return false;
      document.body.append(dialog);
      dialog.showModal();
      dialog.querySelector('h2').focus();
      return true;
    });
    if (!shown) { remove(false); return false; }
    detailEntry = history.state?.travelMateOverlayDetail;
    publicPlaceShare = dialog;
    ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','pagehide'].forEach(function (name) {
      window.addEventListener(name, function () { remove(false); }, {signal:events.signal});
    });
    ['travelmate:local-trips-updated','travelmate:viewchange'].forEach(function (name) {
      window.addEventListener(name, watchContext, {signal:events.signal});
    });
    expiryTimer = setTimeout(watchContext,Math.min(2147483647,request.expires-Date.now()));
    return true;
  }
  window.TravelMateCollaboration=Object.freeze({openActivityShare:openActivityShare,openPublicPlaceShare:openPublicPlaceShare});

  function closeChat58(restoreFocus=true, fromHistory=false) {
    if (!ui?.chatPage || ui.chatPage.hidden) return;
    chatEpoch++;
    closePlacePicker(false);
    restoreChatHeader?.();
    restoreChatHeader=null;
    ui.chatPage.hidden=true;
    ui.section.removeAttribute('data-v121-chat-open');
    ui.chatEntry.setAttribute('aria-expanded','false');
    ui.composer.elements.message.value='';
    setChatPending(false);
    restoreSharingDock(chatDock);
    chatDock=null;
    if (!fromHistory) window.TravelMateHistory?.closeOverlay('chat58');
    if (restoreFocus && isGroupView()) ui.chatEntry.focus({preventScroll:true});
  }

  function sameChatAccount() { return connectionCurrent(connection); }

  function setChatPending(pending) {
    ui.composer.elements.message.disabled=pending||!currentMember();
    ui.composer.querySelector('[type="submit"]').disabled=pending||!currentMember();
  }

  function invite57() {
    return ui.dialog.dataset.waveScreen === '57';
  }

  function inviteIdentity() {
    return JSON.stringify([state.trip.ownerId,state.trip.id,cloud.currentUserId?.() ?? state.session?.user.id,
      cloud.currentIdentityGeneration?.()]);
  }

  function canOpenInvite() {
    return state.activated && connectionCurrent(connection) && isOwner();
  }

  function clearInviteResult() {
    ui.inviteUrl.value = '';
    ui.inviteResult.hidden = true;
    ui.inviteStatus.textContent = '';
  }

  function openInvite() {
    if (!canOpenInvite()) return;
    inviteEpoch++;
    clearInviteResult();
    ui.dialog.hidden = false;
    if (!invite57()) { document.body.classList.add('invite-open'); return; }
    ui.inviteRole.value = 'viewer';
    document.body.classList.add('invite57-open');
    ui.content.inert = true;

    inviteDock=markSharingDock();
    releaseInviteHeader=window.TravelMateAppShell?.mountTripHeader?.(ui.dialog.querySelector('[data-invite-tools]'));
    window.TravelMateHistory?.pushOverlay('invite57',function () {
      closeInvite(ui.dialog.contains(document.activeElement),true);
    });
    ui.dialog.querySelector('[data-invite-close]').focus({preventScroll:true});
  }

  function closeInvite(restoreFocus = true, fromHistory = false) {
    if (ui.dialog.hidden) return;
    inviteEpoch++;
    releaseInviteHeader?.();
    releaseInviteHeader=null;
    ui.dialog.hidden = true;
    document.body.classList.remove('invite-open','invite57-open');
    clearInviteResult();
    if (!invite57()) return;
    ui.content.inert = false;
    ui.inviteRole.value = 'viewer';
    ui.dialog.querySelector('[data-invite-generate]').disabled = false;
    restoreSharingDock(inviteDock);
    inviteDock=null;
    if (!fromHistory) window.TravelMateHistory?.closeOverlay('invite57');
    if (restoreFocus !== false && isGroupView()) ui.inviteButton.focus({preventScroll:true});
  }

  function visibleInviteLink() {
    return !ui.dialog.hidden && !ui.inviteResult.hidden && Boolean(ui.inviteUrl.value) &&
      canOpenInvite();
  }

  async function generateInvite() {
    var button = ui.dialog.querySelector('[data-invite-generate]');
    if (button.disabled || ui.dialog.hidden || !canOpenInvite()) return;
    const epoch = inviteEpoch, identity = inviteIdentity();
    const owner = state.trip.ownerId, trip = state.trip.id, role = ui.inviteRole.value;
    function current() {
      return epoch === inviteEpoch && !ui.dialog.hidden && canOpenInvite() && identity === inviteIdentity();
    }
    button.disabled = true;
    ui.dialog.querySelector('[data-invite-close]')?.focus({preventScroll:true});
    ui.inviteStatus.textContent = 'יוצר קישור מאובטח…';
    try {
      var token = await cloud.createTripInvite(owner, trip, role);
      if (!current()) return;
      var link = new URL(location.href);
      link.searchParams.set('id', trip);
      link.searchParams.set('invite', token);
      link.hash = 'group';
      ui.inviteUrl.value = link.href;
      ui.inviteResult.hidden = false;
      ui.inviteStatus.textContent = 'הקישור מוכן לשיתוף.';
    } catch (error) {
      if (!current()) return;
      console.error('TravelMate invite creation failed', error);
      ui.inviteStatus.textContent = 'לא הצלחנו ליצור הזמנה. אפשר לנסות שוב.';
    } finally { if (current()) button.disabled = false; }
  }

  async function shareInvite() {
    if (!visibleInviteLink()) return;
    var data = { title: 'הצטרפות לטיול ב־TravelMate', text: 'הצטרף לטיול שלנו ל' + state.trip.city, url: ui.inviteUrl.value };
    if (navigator.share) {
      try { await navigator.share(data); } catch (error) {}
    } else {
      window.open('https://wa.me/?text=' + encodeURIComponent(data.text + '\n' + data.url), '_blank', 'noopener');
    }
  }

  async function copyInvite() {
    if (!visibleInviteLink()) return;
    var epoch = inviteEpoch;
    try {
      await navigator.clipboard.writeText(ui.inviteUrl.value);
      toast('קישור ההזמנה הועתק');
    } catch (error) {
      if (epoch !== inviteEpoch || !visibleInviteLink()) return;
      ui.inviteUrl.select();
      document.execCommand('copy');
      toast('קישור ההזמנה הועתק');
    }
  }

  function placeChoices(source) {
    const link=connection;
    if (!connectionCurrent(link) || !currentMember()) return null;
    let trip;
    try { trip=window.TravelMateTripStore?.getRouteTrip?.(link.trip,link.owner,'places'); }
    catch (_) { return null; }
    if (!trip || String(trip.id)!==link.trip || String(trip.ownerId)!==link.owner ||
        trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending) return null;
    // The owner’s reduced itinerary omits child scope and deletion fields.
    // A scoped Places read can already supply saved rows, but not plan entries.
    const remote=trip.cloudRevision!=null || trip.cloudUpdatedAt || trip.syncStatus==='synced';
    const reduced=link.actor===link.owner && remote &&
      cloud.budgetProjectionState?.(link.trip,link.actor,trip.cloudRevision)!=='available';
    if (reduced && (source==='plan' || !trip.savedPlaces?.length)) return null;
    const choices=[];
    function add(kind,rows) {
      const admitted=window.TravelMateToday?.admittedRows?.(trip,rows) || [];
      for (const row of admitted) {
        if (Object.hasOwn(row,'ownerId') && row.ownerId==null ||
            Object.hasOwn(row,'tripId') && row.tripId==null ||
            kind==='saved' && source==='plan' && !row.date) continue;
        const name=kind==='saved' ? row.name : row.locationName;
        if (typeof name!=='string' || !name.trim()) continue;
        const place=cleanPlace({...row,name});
        if (!place.name || source!=='plan' && choices.some(item=>
            item.place.name===place.name && item.place.lat===place.lat && item.place.lon===place.lon)) continue;
        choices.push({key:JSON.stringify([kind,row.id]),place});
      }
    }
    add('saved',trip.savedPlaces);
    if (source==='plan') add('activity',trip.activities);
    return choices;
  }

  function refreshPlacePicker() {
    const picker=ui?.picker;
    if (!picker || ui.placeDialog.hidden || picker.closing) return;
    const choices=placeChoices(picker.source);
    const signature=JSON.stringify(choices);
    if (signature===picker.signature) return;
    const focused=ui.placeList.contains(document.activeElement) && document.activeElement;
    picker.signature=signature;
    ui.placeList.replaceChildren();
    let restore;
    if (!choices?.length) {
      const note=document.createElement('div');
      note.className='chat-place-empty';
      note.setAttribute('role','status');
      note.textContent=choices ? 'אין מקומות לשיתוף ברשימה זו. אפשר לבחור מקור אחר.' :
        'עדיין לא ניתן לאמת את המקומות בטיול. אפשר לסגור ולנסות שוב.';
      ui.placeList.appendChild(note);
    }
    (choices || []).forEach(function ({key,place}, index) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.chatPlaceIndex = index;
      button.__travelMatePlace = place;
      button.__travelMateKey = key;
      button.innerHTML = '<span><i class="fa-solid fa-location-dot"></i></span><span><strong>' + escapeHtml(place.name) + '</strong><small>' + escapeHtml(place.category || place.description || 'מקום בתוכנית') + '</small></span><i class="fa-solid fa-paper-plane"></i>';
      ui.placeList.appendChild(button);
      if (key===focused?.__travelMateKey) restore=button;
    });
    if (focused) (restore || ui.placeDialog.querySelector('[data-chat-place-close]')).focus();
  }

  function openPlacePicker(source, trigger) {
    const epoch=chatEpoch;
    function display(open) {
      if (!open) { closePlacePicker(); return true; }
      if (epoch!==chatEpoch || !currentMember() || !connectionCurrent(connection) ||
          ui.chatPage?.hidden || !trigger.isConnected || ui.picker) return false;
      ui.picker={source,trigger};
      ui.placeDialog.hidden = false;
      document.body.classList.add('chat-place-open');
      refreshPlacePicker();
      ui.placeDialog.querySelector('[data-chat-place-close]').focus();
      return true;
    }
    if (ui.picker || ui.placeDialog.dataset.pending) return;
    if (!window.TravelMateHistory?.pushOverlayDetail?.('chat58',display))
      toast('לא ניתן לפתוח את בחירת המקום כעת. נסו שוב.');
  }

  function closePlacePicker(restoreFocus=true) {
    const trigger=ui.picker?.trigger;
    ui.picker=null;
    ui.placeDialog.hidden = true;
    ui.placeList.replaceChildren();
    document.body.classList.remove('chat-place-open');
    if (restoreFocus && trigger?.isConnected) trigger.focus();
  }

  function dismissPlacePicker() {
    if (!ui.picker || ui.picker.closing) return;
    if (history.state?.travelMateOverlay!=='chat58' || !history.state.travelMateOverlayDetail) {
      closePlacePicker();
      return;
    }
    ui.picker.closing=true;
    history.back();
  }

  async function sendBody(body) {
    var link = connection;
    if (!currentMember()) return null;
    var message = await cloud.sendTripMessage(link.owner, link.trip, body);
    if (!connectionCurrent(link) || !currentMember()) return null;
    if (!state.messages.some(function (item) { return String(item.id) === String(message.id); })) {
      state.messages.push(message);
      state.messages = state.messages.slice(-MESSAGE_LIMIT);
      renderMessages();
    }
    return message;
  }

  async function sendPlace(place, button) {
    const picker=ui.picker;
    if (!picker || picker.closing || ui.chatPage?.hidden || ui.placeDialog.hidden ||
        ui.placeDialog.dataset.pending || !ui.placeList.contains(button)) return;
    const choice=placeChoices(picker.source)?.find(item=>item.key===button.__travelMateKey);
    if (!choice || JSON.stringify(choice.place)!==JSON.stringify(place)) {
      refreshPlacePicker();
      toast('פרטי המקום השתנו. בחרו מקום מחדש.');
      return;
    }
    const epoch=chatEpoch;
    ui.placeDialog.dataset.pending='true';
    button.disabled = true;
    try {
      var message = await sendBody(encodePlaceMessage(place));
      if (!message || epoch !== chatEpoch || picker!==ui.picker) return;
      dismissPlacePicker();
      toast('המקום נשלח לקבוצה עם כפתור ניווט');
    } catch (error) {
      if (epoch===chatEpoch && picker===ui.picker) {
        console.error('TravelMate place message failed', error);
        toast('שליחת המקום נכשלה זמנית');
      }
    } finally { button.disabled = false; delete ui.placeDialog.dataset.pending; }
  }

  function bindEvents() {
    ui.inviteButton.addEventListener('click', openInvite);
    if (invite57()) document.addEventListener('click', function (event) {
      if (ui.dialog.hidden) return;
      if (inviteDock && inviteDock.button.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        closeInvite();
      } else if (event.target.closest('[data-v121-dock] .ai-orb')) closeInvite(false);
    }, true);

    ui.dialog.querySelector('[data-invite-close]').addEventListener('click', closeInvite);
    ui.dialog.addEventListener('click', function (event) { if (event.target === ui.dialog) closeInvite(); });
    ui.dialog.querySelector('[data-invite-generate]').addEventListener('click', generateInvite);
    ui.dialog.querySelector('[data-invite-share]').addEventListener('click', shareInvite);
    ui.dialog.querySelector('[data-invite-copy]').addEventListener('click', copyInvite);
    ui.sharePlaceButton.addEventListener('click',event=>openPlacePicker(undefined,event.currentTarget));
    ui.chatPage?.querySelectorAll('[data-chat-share-source]').forEach(button=>{
      button.addEventListener('click',()=>openPlacePicker(button.dataset.chatShareSource,button));
    });
    ui.placeDialog.setAttribute('role','dialog');
    ui.placeDialog.setAttribute('aria-modal','true');
    ui.placeDialog.setAttribute('aria-label','שיתוף מקום בקבוצה');
    ui.placeDialog.addEventListener('keydown',event=>{
      if (event.key==='Escape') {event.preventDefault();event.stopPropagation();dismissPlacePicker();}
      if (event.key==='Tab') {
        const controls=Array.from(ui.placeDialog.querySelectorAll('button:enabled,a[href]')).filter(n=>n.getClientRects().length);
        const from=event.shiftKey ? controls[0] : controls.at(-1);
        if (event.target===from) { event.preventDefault(); (event.shiftKey ? controls.at(-1) : controls[0])?.focus(); }
      }
    });
    ['travelmate:local-trips-updated','travelmate:trip-cloud-refreshed','travelmate:trip-synced',
      'travelmate:trip-finance-authority-changed','focus'].forEach(name=>window.addEventListener(name,refreshPlacePicker));
    if (ui.chatPage) document.addEventListener('click',event=>{
      if (ui.chatPage.hidden) return;
      if (chatDock?.button.contains(event.target)) {
        event.preventDefault();event.stopPropagation();closeChat58();
      } else if (event.target.closest('[data-v121-dock] .ai-orb')) closeChat58(false);
    },true);
    ui.placeDialog.querySelector('[data-chat-place-close]').addEventListener('click', dismissPlacePicker);
    ui.placeDialog.querySelector('[data-chat-place-go]').addEventListener('click',event=>{
      event.preventDefault();
      if (!ui.picker || ui.picker.closing || ui.placeDialog.dataset.pending ||
          !connectionCurrent(connection) || !currentMember()) return;
      window.TravelMateHistory.navigate('places');
    });
    ui.placeDialog.addEventListener('click', function (event) {
      if (event.target === ui.placeDialog) { dismissPlacePicker(); return; }
      var button = event.target.closest('[data-chat-place-index]');
      if (button) sendPlace(button.__travelMatePlace, button);
    });
    ui.chat.addEventListener('click', function (event) {
      var article = event.target.closest('.place-message');
      if (!currentMember() || !article || !article.__travelMatePlace) return;
      if (event.target.closest('[data-message-place-navigate]')) {
        if (window.TravelMatePlaceActions) window.TravelMatePlaceActions.navigate(article.__travelMatePlace);
        else document.dispatchEvent(new CustomEvent('travelmate:navigate-place', { detail: article.__travelMatePlace }));
      }
      if (event.target.closest('[data-message-place-share]')) {
        if (window.TravelMatePlaceActions) window.TravelMatePlaceActions.share(article.__travelMatePlace);
        else document.dispatchEvent(new CustomEvent('travelmate:share-place', { detail: article.__travelMatePlace }));
      }
    });
    ui.composer.addEventListener('submit', async function (event) {
      event.preventDefault();
      var textarea = ui.composer.elements.message;
      var body = textarea.value.trim();
      if (!body || textarea.disabled || !currentMember() || ui.chatPage?.hidden) return;
      const epoch=chatEpoch;
      if (ui.chatPage) setChatPending(true);
      else textarea.disabled=true;
      try {
        await sendBody(body);
        if (epoch===chatEpoch) textarea.value = '';
      } catch (error) {
        console.error('TravelMate message send failed', error);
        if (epoch===chatEpoch) toast('שליחת ההודעה נכשלה זמנית');
      } finally {
        if (epoch===chatEpoch && currentMember()) {setChatPending(false);textarea.focus();}
      }
    });
    ui.members.addEventListener('change', async function (event) {
      if (!canOpenInvite() || !event.target.matches('[data-member-role]')) return;
      try {
        await cloud.updateTripMember(state.trip.ownerId, state.trip.id, event.target.dataset.memberRole, event.target.value);
        toast('ההרשאה עודכנה');
      } catch (error) { toast('עדכון ההרשאה נכשל'); await loadMembers(); }
    });
    ui.members.addEventListener('click', async function (event) {
      var button = event.target.closest('[data-remove-member]');
      if (!canOpenInvite() || !button || !confirm('להסיר את המטייל מהטיול המשותף?')) return;
      try {
        await cloud.removeTripMember(state.trip.ownerId, state.trip.id, button.dataset.removeMember);
        await loadMembers();
        toast('המטייל הוסר מהטיול');
      } catch (error) { toast('לא הצלחנו להסיר את המטייל'); }
    });
  }

  function retireConnection(message) {
    connectionEpoch++;
    pendingActivityShare=null;
    clearTimeout(reconnectTimer);
    var unsubscribe = state.unsubscribe;
    clearTimeout(connection?.expiryTimer);
    connection = null;
    state.unsubscribe = null;
    state.activated = false;
    state.activating = false;
    state.accessCheckPromise = null;
    state.lastAccessCheckAt = 0;
    state.members = [];
    state.messages = [];
    unsubscribe?.();
    if (!ui) return;
    const focus = document.activeElement;
    const restoreFocus = isGroupView() && (focus === ui.chatEntry || ui.chatPage?.contains(focus));
    updateConnectivityNotice();
    chatEpoch++;
    closeChat58(false);
    closePlacePicker(false);
    ui.placeList.replaceChildren();
    closeInvite(false);
    ui.composer.elements.message.value = '';
    renderMembers();
    renderMessages();
    if (ui.liveBadge) ui.liveBadge.hidden = true;
    ui.chatStatus.textContent = message;
    if (restoreFocus) {
      const heading = ui.section.querySelector('.collaboration-heading h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({preventScroll:true});
      }
    }
  }

  function recoverConnection(link) {
    if (connection !== link) return;
    retireConnection('החיבור לקבוצה הופסק · בודק הרשאה מחדש');
    var epoch = connectionEpoch;
    reconnectTimer = setTimeout(function () {
      if (epoch === connectionEpoch) activateCollaboration();
    }, 600);
  }

  function revokeMembership(link) {
    if (!connectionCurrent(link)) return;
    revokedIdentity = link.identity;
    retireConnection('הגישה לטיול הוסרה');
    if (link.actor === link.owner) return;
    cloud.removeLocalTrip(state.trip.id, state.trip.ownerId);
    toast('הגישה שלך לטיול הוסרה · חוזר לרשימת הטיולים');
    setTimeout(function () {
      if (groupIdentity() === link.identity && isGroupView())
        location.replace(new URL('../../index.html', location.href).href);
    }, 600);
  }

  async function refreshViewerAccess(link) {
    retireConnection('ההרשאה שלך השתנתה לצפייה בלבד · מרענן…');
    cloud.removeLocalTrip(state.trip.id, state.trip.ownerId);
    try { await cloud.getTrip(state.trip.id, state.trip.ownerId); }
    catch (error) { console.error('TravelMate viewer refresh failed', error); }
    if (groupIdentity() === link.identity && isGroupView()) location.reload();
  }

  async function handleMembersChange(payload, link) {
    if (connection !== link) return;
    var eventType = String(payload?.eventType || '').toUpperCase();
    if (eventType === 'CHANNEL_LOST') { recoverConnection(link); return; }
    if (!connectionCurrent(link)) return;
    var row = eventType === 'DELETE' ? payload.old : payload.new;
    if (row?.trip_owner_id != null && String(row.trip_owner_id) !== link.owner ||
        row?.trip_id != null && String(row.trip_id) !== link.trip) return;
    var affectsCurrentUser = String(row?.user_id || '') === link.actor;
    if (affectsCurrentUser && eventType === 'DELETE') { revokeMembership(link); return; }
    if (affectsCurrentUser && eventType === 'UPDATE' && row.role === 'viewer' && link.actor !== link.owner) {
      await refreshViewerAccess(link);
      return;
    }
    if (!state.activated || eventType === 'DELETE' && !row?.user_id) { recoverConnection(link); return; }
    try { await loadMembers(link); }
    catch (error) { recoverConnection(link); }
  }

  async function revalidateAccess(force) {
    if (!state.activated) return activateCollaboration();
    var link = connection;
    if (!connectionCurrent(link)) { recoverConnection(link); return false; }
    if (state.accessCheckPromise) return state.accessCheckPromise;
    var now = Date.now();
    if (!force && now - state.lastAccessCheckAt < 15000) return true;
    state.lastAccessCheckAt = now;
    var check = loadMembers(link);
    state.accessCheckPromise = check;
    try { return await check; }
    catch (error) { recoverConnection(link); return false; }
    finally { if (state.accessCheckPromise === check) state.accessCheckPromise = null; }
  }

  async function startRealtime(link) {
    var unsubscribe = await cloud.subscribeToSharedTrip(link.owner, link.trip, {
      onMessage: function (message) {
        if (!connectionCurrent(link)) return;
        var messages = state.activated ? state.messages : link.messages;
        if (messages.some(function (item) { return String(item.id) === String(message.id); })) return;
        messages.push(message);
        if (state.activated) {
          state.messages = state.messages.slice(-MESSAGE_LIMIT);
          renderMessages();
        } else if (messages.length > MESSAGE_LIMIT) messages.shift();
      },
      onMembersChange: function (payload) {
        handleMembersChange(payload, link).catch(function () { recoverConnection(link); });
      },
      onTripUpdate: function () {
        if (!connectionCurrent(link) || !state.activated) return;
        toast('חבר בקבוצה עדכן את הטיול · מרענן…');
        setTimeout(function () { if (connectionCurrent(link)) location.reload(); }, 1200);
      }
    });
    if (!connectionCurrent(link)) { unsubscribe(); return false; }
    state.unsubscribe = unsubscribe;
    return true;
  }

  async function activateCollaboration() {
    updateConnectivityNotice();
    if (!ui || !isGroupView() || navigator.onLine === false || state.activated || state.activating ||
        revokedIdentity === groupIdentity()) return;
    clearTimeout(reconnectTimer);
    var epoch = ++connectionEpoch;
    state.activating = true;
    try {
      var generation = cloud.currentIdentityGeneration?.();
      var session = await cloud.getSession();
      if (epoch !== connectionEpoch || !isGroupView()) return;
      ui.signedOut.hidden = !!session?.user;
      if (!session?.user) return;
      var actor = String(session.user.id), expires = Number(session.expires_at) * 1000;
      if (actor !== cloud.currentUserId?.() || !Number.isSafeInteger(generation) ||
          generation !== cloud.currentIdentityGeneration?.() || !Number.isFinite(expires) || expires <= Date.now()) return;
      state.trip.ownerId = state.trip.ownerId || actor;
      var link = connection = {owner: String(state.trip.ownerId), trip: String(state.trip.id),
        actor: actor, identity: groupIdentity(), expires: expires, messages: [], memberRead: 0};

      // Do not subscribe without a fresh membership and do not publish any
      // collaboration rows until the adapter acknowledges the subscription.
      var members = await cloud.listTripMembers(link.owner, link.trip);
      if (!connectionCurrent(link)) return;
      if (!memberIn(members, link)) { revokeMembership(link); return; }
      if (!await startRealtime(link)) return;
      members = await cloud.listTripMembers(link.owner, link.trip);
      if (!connectionCurrent(link)) return;
      if (!memberIn(members, link)) { revokeMembership(link); return; }
      var messages = await cloud.listTripMessages(link.owner, link.trip);
      if (!connectionCurrent(link)) return;
      var ids = new Set(messages.map(function (item) { return String(item.id); }));
      state.messages = messages.concat(link.messages.filter(function (item) { return !ids.has(String(item.id)); })).slice(-MESSAGE_LIMIT);
      link.messages = [];
      state.members = members;
      state.session = session;
      state.activated = true;
      function watchExpiry() {
        var remaining = link.expires - Date.now();
        if (remaining <= 0) { recoverConnection(link); return; }
        link.expiryTimer = setTimeout(watchExpiry, Math.min(2147483647, remaining));
      }
      renderMembers();
      renderMessages();
      ui.content.hidden = false;
      if (ui.liveBadge) ui.liveBadge.hidden = false;
      ui.chatStatus.textContent = 'מחובר בזמן אמת';
      consumeActivityShare();
      watchExpiry();
    } catch (error) {
      if (epoch !== connectionEpoch) return;
      retireConnection('החיבור לקבוצה אינו זמין · נסה שוב');
      console.error('TravelMate collaboration failed', error);
    } finally {
      if (epoch === connectionEpoch) {
        if (!state.activated) {
          pendingActivityShare=null;
          if (connection) retireConnection('בודק את החיבור לקבוצה');
        }
        state.activating = false;
      }
    }
  }

  function isGroupView() {
    return (document.body.dataset.tripView || new URLSearchParams(location.search).get('view') || 'overview') === 'group';
  }

  function updateConnectivityNotice() {
    if (!ui?.connectivity) return;
    var offline = navigator.onLine === false;
    ui.connectivity.hidden = !offline;
    ui.connectivity.textContent = offline ? 'אין חיבור. שיתוף והזמנת משתתפים זמינים לאחר התחברות מחדש.' : '';
  }

  async function initialize() {
    state.trip = await window.travelMateTripReady;
    if (!state.trip) return;
    ui = createInterface();
    bindEvents();
    if (isGroupView()) activateCollaboration();
  }

  initialize();
  ['pagehide','offline'].forEach(function (event) {
    window.addEventListener(event, function () { retireConnection('החיבור לקבוצה הופסק'); });
  });
  window.addEventListener('travelmate:account-context-changed', function () {
    retireConnection('החיבור לקבוצה הופסק');
    void activateCollaboration();
  });
  window.addEventListener('travelmate:canonical-trip-replaced', function () {
    pendingActivityShare=null;
    if (ui?.dialog.dataset.waveScreen === '57' && !ui.dialog.hidden) closeInvite(false);
    closeChat58(false);
  });
  window.addEventListener('travelmate:viewchange', function (event) {
    if (event.detail?.view !== 'group') {
      retireConnection('החיבור לקבוצה הופסק');
      return;
    }
    if (!ui) return;
    void revalidateAccess(true);
  });
  window.addEventListener('online', function () { if (ui && isGroupView()) void revalidateAccess(true); });
  window.addEventListener('focus', function () { if (ui && isGroupView()) void revalidateAccess(false); });
  window.addEventListener('pageshow', function (event) { if (event.persisted && ui && isGroupView()) void revalidateAccess(true); });
  document.addEventListener('visibilitychange', function () {
    if (ui && document.visibilityState === 'visible' && isGroupView()) void revalidateAccess(false);
  });
})();
