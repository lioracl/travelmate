(function () {
  'use strict';

  if (window.TravelMateNavo) return;

  var cloud = window.TravelMateCloud;
  var state = { open: false, busy: false, session: null, messages: [], lifecycleGeneration: 0 };
  var financialReplies = new WeakMap(), financialRows = new WeakMap(), continuationScopes = new WeakMap();
  var financialExpiryTimer;
  var loginAttempt = null, mateIdentityGeneration = -1;
  function cancelPendingLogin() { var attempt = loginAttempt; if (attempt) { loginAttempt = null; attempt.abort(); } }
  var pageLock = null;
  var notesRoute = location.search, notesRouteEpoch = 0, notesPageHidden = false, notesReadiness = null;
  var notesArchiveView = null;
  var sharedNotesRead=null, sharedNotesRequest=0, sharedNotesExpiry=0;
  var tripContext = collectTripContext();
  var storageKey = conversationStorageKey();
  var lifecycleUserId = currentAuthUserId();

  function selectedTripId(){var p=new URLSearchParams(location.search);return p.get('id')||(document.body.classList.contains('home-page')&&p.get('screen')==='22'?p.get('trip'):null);}
  function conversationStorageKey(userId) {
    var owner = userId || currentAuthUserId() || 'guest';
    var contextId = tripContext && (tripContext.id || tripContext.tripId || tripContext.sessionId);
    if (selectedTripId()) {
      var routeOwner=new URLSearchParams(location.search).get('owner') || owner;
      return 'travelmate-ai-chat:trip-v2:'+JSON.stringify([owner,routeOwner,selectedTripId(),contextId || 'general']);
    }
    return 'travelmate-ai-chat:' + owner + ':' + (contextId || 'general');
  }

  function escapeText(value) { return String(value || '').replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }
  function trimText(value, limit) { return String(value || '').trim().slice(0, limit); }

  function summarizeExpenses(expenses) {
    var totals = Object.create(null);
    var categories = Object.create(null);
    (Array.isArray(expenses) ? expenses : []).slice(0, 200).forEach(function (expense) {
      var amount = Number(expense?.amount);
      if (!Number.isFinite(amount) || amount < 0) return;
      var currency = trimText(expense && expense.currency || 'EUR', 8).toUpperCase();
      var category = trimText(expense && expense.category || 'אחר', 60) || 'אחר';
      if (amount && /^[A-Z]{3}$/.test(currency)) totals[currency] = Number(((totals[currency] || 0) + amount).toFixed(2));
      categories[category] = (categories[category] || 0) + 1;
    });
    return {
      count: Array.isArray(expenses) ? expenses.length : 0,
      totals: Object.keys(totals).slice(0, 8).map(function (currency) { return { currency: currency, amount: totals[currency] }; }),
      categories: Object.keys(categories).sort(function (a, b) { return categories[b] - categories[a]; }).slice(0, 8).map(function (category) { return { category: category, count: categories[category] }; })
    };
  }

  function currentContextRows(rows, trip) {
    if (!Array.isArray(rows)) return [];
    // A duplicate ID is ambiguous even when its other occurrence is foreign or deleted.
    // Preserve older id-less rows; never reinterpret malformed explicit identities.
    function identity(row) {
      var id=row&&row.id;
      return typeof id==='string'&&id.trim()?id:
        typeof id==='number'&&Number.isSafeInteger(id)?String(id):null;
    }
    var counts=new Map();
    rows.forEach(function(row){var id=identity(row);if(id!==null)counts.set(id,(counts.get(id)||0)+1);});
    return rows.filter(function (row) {
      var id=identity(row);
      return row && typeof row==='object' && !Array.isArray(row) &&
        (row.id == null || (id!==null && counts.get(id)===1)) &&
        !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending &&
        (row.ownerId == null || row.ownerId === String(trip.ownerId || '')) &&
        (row.tripId == null || row.tripId === String(trip.id));
    });
  }

  function collectTripContext() {
    var id = selectedTripId();
    if (!id && document.body.classList.contains('home-page')) return null;
    var trip = captureAiNoteScope(id)?.trip;
    if (trip) {
      return {
        id: String(trip.id), country: trimText(trip.country, 80), city: trimText(trip.city, 80),
        start: trip.start, end: trip.end, days: Number(trip.days || 1), type: trimText(trip.type, 40),
        activities: currentContextRows(trip.activities,trip).slice(0, 40).map(function (item) { return { date: item.date, time: item.time, title: trimText(item.title, 160), category: trimText(item.category, 60), duration: Number(item.duration || 0), done: Boolean(item.done) }; }),
        savedPlaces: currentContextRows(trip.savedPlaces,trip).slice(0, 30).map(function (item) { return { name: trimText(item.name, 160), category: trimText(item.category, 60), date: item.date }; })
      };
    }
    var heading = document.querySelector('h1');
    if (heading && !/לאן נוסעים|הטיולים שלי/.test(heading.textContent)) return { page: trimText(document.title, 120), destination: trimText(heading.textContent, 160) };
    return null;
  }

  function restoreMessages() {
    try {
      var restored = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
      if (Array.isArray(restored)) state.messages = restored.filter(validMessage).slice(-16);
    } catch (error) {}
  }

  function validMessage(message) { return message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string'; }
  function persistMessages() { try { sessionStorage.setItem(storageKey, JSON.stringify(state.messages.filter(message=>!financialReplies.has(message)).slice(-16))); } catch (error) {} }

  function createUi() {
    var orb = document.querySelector('.ai-orb') || document.createElement('button');
    orb.className = 'ai-orb'; orb.type = 'button'; orb.setAttribute('aria-label', 'פתיחת העוזר האישי'); orb.setAttribute('aria-expanded', 'false');
    orb.innerHTML = '<span class="ai-orb-ring"></span><i class="fa-solid fa-wand-magic-sparkles"></i><span class="ai-orb-badge">AI</span>';
    orb.removeAttribute('data-ai-shell');
    var panel = document.createElement('aside');
    panel.className = 'ai-panel'; panel.hidden = true; panel.id = 'travelmate-ai-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'העוזר האישי של TravelMate'); orb.setAttribute('aria-controls', panel.id);
    panel.innerHTML = '<header class="ai-panel-header"><span class="ai-avatar"><i class="fa-solid fa-compass"></i></span><div class="ai-panel-title"><strong>Mate · העוזר האישי שלך</strong><small data-ai-status role="status" aria-live="polite">מוכן לעזור בכל שאלה</small></div><div class="ai-panel-actions"><button class="ai-icon-button" type="button" data-ai-clear title="שיחה חדשה" aria-label="שיחה חדשה"><i class="fa-solid fa-rotate"></i></button><button class="ai-icon-button" type="button" data-ai-close title="סגירה" aria-label="סגירת העוזר"><i class="fa-solid fa-xmark"></i></button></div></header><div class="ai-context-bar"><i class="fa-solid fa-location-dot"></i><span data-ai-context></span><button type="button" data-ai-privacy>מה נשלח?</button></div><div class="ai-chat" data-ai-chat aria-live="polite"></div><div><div class="ai-quick-prompts" data-ai-prompts></div><form class="ai-composer" data-ai-form><div class="ai-composer-row"><button class="ai-voice" type="button" data-ai-voice aria-label="הכתבה קולית" title="הכתבה קולית"><i class="fa-solid fa-microphone"></i></button><textarea name="message" rows="1" maxlength="4000" placeholder="שאל אותי על הטיול או על כל נושא…" aria-label="הודעה לעוזר"></textarea><button type="submit" data-ai-send aria-label="שליחת הודעה"><i class="fa-solid fa-arrow-up"></i></button></div><div class="ai-composer-note"><span>Enter לשליחה · Shift+Enter לשורה חדשה</span><span>AI עשוי לטעות</span></div></form></div>';
    if (!orb.isConnected) document.body.appendChild(orb); document.body.appendChild(panel);
    return { orb: orb, panel: panel, chat: panel.querySelector('[data-ai-chat]'), form: panel.querySelector('[data-ai-form]'), input: panel.querySelector('textarea'), status: panel.querySelector('[data-ai-status]'), prompts: panel.querySelector('[data-ai-prompts]') };
  }

  var ui;

  var keyboardBaseline = { width: window.innerWidth, height: window.innerHeight };
  function syncVisualViewport() {
    var viewport = window.visualViewport;
    var height = viewport ? viewport.height : window.innerHeight;
    var offsetTop = viewport ? viewport.offsetTop : 0;
    document.documentElement.style.setProperty('--ai-viewport-height', Math.round(height) + 'px');
    document.documentElement.style.setProperty('--ai-viewport-top', Math.round(offsetTop) + 'px');
    // Android adjustResize can shrink innerHeight and visualViewport together.
    // Preserve pre-focus height; reset on orientation/width changes.
    if (Math.abs(keyboardBaseline.width - window.innerWidth) > 80 ||
        (!state.open && document.activeElement !== ui.input) || height > keyboardBaseline.height) {
      keyboardBaseline = { width: window.innerWidth, height: window.innerHeight };
    }
    var resizedWithInput = document.activeElement === ui.input && keyboardBaseline.height - height > 120;
    document.body.classList.toggle('ai-keyboard-open', state.open && (window.innerHeight - height > 120 || resizedWithInput));
  }

  function lockPageScroll() {
    if (pageLock) return;
    pageLock = {
      scrollY: window.scrollY,
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
      overflow: document.body.style.overflow
    };
    document.documentElement.classList.add('ai-assistant-open');
    document.body.classList.add('ai-assistant-open');
    document.body.style.position = 'fixed';
    document.body.style.top = -pageLock.scrollY + 'px';
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
    document.body.style.overflow = 'hidden';
  }

  function unlockPageScroll() {
    if (!pageLock) return;
    var scrollY = pageLock.scrollY;
    document.body.style.position = pageLock.position;
    document.body.style.top = pageLock.top;
    document.body.style.left = pageLock.left;
    document.body.style.right = pageLock.right;
    document.body.style.width = pageLock.width;
    document.body.style.overflow = pageLock.overflow;
    document.documentElement.classList.remove('ai-assistant-open');
    document.body.classList.remove('ai-assistant-open', 'ai-keyboard-open');
    pageLock = null;
    window.scrollTo(0, scrollY);
  }

  function contextLabel() {
    if (tripContext && tripContext.city) return 'מכיר את הטיול ל' + tripContext.city + ' · ללא מסמכים או GPS';
    if (tripContext && tripContext.destination) return 'מכיר את המסך הנוכחי · ללא מסמכים או GPS';
    return 'מצב כללי · אפשר לשאול על כל נושא';
  }

  function quickPrompts() {
    return tripContext && (tripContext.city || tripContext.destination)
      ? ['תכנן יום', 'מסעדה קרובה', 'מזג האוויר', 'שינוי התוכנית']
      : ['עזור לי לבחור יעד', 'בנה רשימת אריזה', 'איך לחסוך בטיול?', 'תן לי רעיון מגניב לסופ״ש'];
  }

  function renderPrompts() {
    ui.prompts.innerHTML = '';
    quickPrompts().forEach(function (prompt) { var button = document.createElement('button'); button.type = 'button'; button.textContent = prompt; button.addEventListener('click', function () { sendMessage(prompt); }); ui.prompts.appendChild(button); });
  }

  function decodeTextEntities(content) {
    var named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
    return String(content || '')
      .replace(/&(amp|quot|apos|lt|gt);/gi, function (match, name) { return named[name.toLowerCase()]; })
      .replace(/&#(x[0-9a-f]+|\d+);/gi, function (match, value) {
        var code = /^x/i.test(value) ? parseInt(value.slice(1), 16) : parseInt(value, 10);
        try { return code >= 0 && code <= 1114111 ? String.fromCodePoint(code) : match; } catch (error) { return match; }
      });
  }

  function formatAssistantText(content) {
    var lines = decodeTextEntities(content).replace(/\r\n?/g, '\n').split('\n');
    var html = [];
    var listOpen = false;
    function inline(value) {
      return escapeText(value)
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    }
    function closeList() { if (listOpen) { html.push('</ul>'); listOpen = false; } }
    lines.forEach(function (line) {
      var heading = line.match(/^#{1,3}\s+(.+)$/);
      var bullet = line.match(/^\s*[-*\u2022]\s+(.+)$/);
      if (bullet) {
        if (!listOpen) { html.push('<ul>'); listOpen = true; }
        html.push('<li>' + inline(bullet[1]) + '</li>');
      } else if (heading) {
        closeList(); html.push('<h3>' + inline(heading[1]) + '</h3>');
      } else if (line.trim()) {
        closeList(); html.push('<p>' + inline(line) + '</p>');
      } else closeList();
    });
    closeList();
    return html.join('');
  }

  function financialReplyCurrent(scope) {
    return scope && requestIsCurrent(scope.request) && activeCloud() === scope.request.service &&
      scope.request.cloudGeneration === scope.request.service.currentIdentityGeneration?.() &&
      hasFinancial(assistantRequestContext(scope.context, scope.session));
  }

  function retireFinancialReplies() {
    clearTimeout(financialExpiryTimer);
    var retired = false, deadline = Infinity;
    function keep(message) {
      var scope = financialReplies.get(message);
      if (!scope) return true;
      if (!financialReplyCurrent(scope)) { retired = true; return false; }
      deadline = Math.min(deadline, Number(scope.session.expires_at) * 1000);
      return true;
    }
    state.messages = state.messages.filter(keep);
    if (ui) Array.from(ui.chat.children).forEach(function (row) {
      var message = financialRows.get(row);
      if (message && !keep(message)) row.remove();
    });
    if (retired) {
      window.TravelMateVoice?.cancel('mate');
      persistMessages();
    }
    if (deadline < Infinity)
      financialExpiryTimer = setTimeout(retireFinancialReplies, Math.min(2147483647, Math.max(0, deadline - Date.now())));
  }

  function addMessage(role, content, options) {
    var row = document.createElement('div'); row.className = 'ai-message ' + role;
    var avatar = document.createElement('span'); avatar.className = 'ai-message-avatar'; avatar.innerHTML = role === 'user' ? '<i class="fa-solid fa-user"></i>' : '<i class="fa-solid fa-compass"></i>';
    var bubble = document.createElement('div'); bubble.className = 'ai-bubble';
    if (options && options.html) bubble.innerHTML = content;
    else if (role === 'assistant') bubble.innerHTML = formatAssistantText(content);
    else bubble.textContent = content;
    row.appendChild(avatar); row.appendChild(bubble); ui.chat.appendChild(row);
    var message = options?.responseState?.message;
    if (financialReplies.has(message)) financialRows.set(row, message);
    if (role === 'assistant' && !(options && (options.temporary || options.welcome))) addMessageTools(bubble, options && options.responseState || { content: content });
    ui.chat.scrollTop = ui.chat.scrollHeight;
    return row;
  }

  var confirmedNoteButtons = new WeakMap();
  function refreshSavedReplies() {
    ui?.chat?.querySelectorAll?.('.ai-message-tools button:disabled').forEach(function (button) {
      confirmedNoteButtons.get(button)?.();
    });
  }
  function addMessageTools(bubble, responseState) {
    var content = responseState.content;
    var origin = { generation: state.lifecycleGeneration, userId: currentAuthUserId(), storageKey: storageKey,
      route: location.search, homeKey: window.TravelMateHomeNavigation ? selectedTripId() || 'general' : null };
    function canUseReply() {
      if (!bubble.isConnected || !requestIsCurrent(origin)) return false;
      var scope = financialReplies.get(responseState.message);
      if (!scope || financialReplyCurrent(scope)) return true;
      retireFinancialReplies();
      return false;
    }
    var originContext = responseState.context || tripContext;
    var originTripId = originContext && (originContext.id || originContext.tripId) || currentTripId();
    var question = responseState.question;
    var tools = document.createElement('div'); tools.className = 'ai-message-tools';
    var speak = document.createElement('button'); speak.type = 'button'; speak.innerHTML = '<i class="fa-solid fa-volume-high"></i> הקראה';
    speak.dataset.aiRead = '';
    speak.addEventListener('click', function () { if (canUseReply() && window.TravelMateVoice) window.TravelMateVoice.speak(content, { owner: 'mate', lang: 'he-IL' }); });
    var copy = document.createElement('button'); copy.type = 'button'; copy.innerHTML = '<i class="fa-regular fa-copy"></i> העתקה';
    var copying;
    copy.setAttribute('aria-live', 'polite');
    copy.addEventListener('click', async function () {
      if (!state.open || !canUseReply() || copying?.token === mateOpenToken) return;
      var service = activeCloud(), generation = service?.currentIdentityGeneration?.();
      var attempt = copying = { token:mateOpenToken, epoch:notesRouteEpoch };
      copy.textContent = 'העתקה';
      var copied = false;
      try {
        await navigator.clipboard.writeText(content);
        copied = true;
      } catch (_) { /* Permission denied or clipboard unavailable. */ }
      if (copying !== attempt) return;
      copying = null;
      if (state.open && attempt.token === mateOpenToken && attempt.epoch === notesRouteEpoch &&
          copy.isConnected && service === activeCloud() && generation === service?.currentIdentityGeneration?.() &&
          canUseReply()) copy.textContent = copied ? 'הועתק' : 'לא הועתק';
    });
    tools.appendChild(speak); tools.appendChild(copy);
    var tripId = originTripId;
    var noteScope = captureAiNoteScope(tripId);
    if (noteScope && typeof question === 'string' && question.trim()) {
      var saveNote = document.createElement('button');
      saveNote.type = 'button';
      saveNote.innerHTML = '<i class="fa-solid fa-file-circle-plus"></i> \u05e9\u05de\u05d5\u05e8 \u05d1\u05de\u05e1\u05de\u05db\u05d9\u05dd';
      var saveStatus = document.createElement('span');
      saveStatus.setAttribute('role', 'status');
      var saveLabel = saveNote.innerHTML;
      function inArchive(trip) {
        return window.TravelMateTripStore?.mateNotesForTrip?.(trip)?.some(function (note) {
          return note.question === question && note.answer === content;
        });
      }
      function refreshAfterRemoval() {
        var live = noteScope.current();
        if (live && inArchive(live) === false && canUseReply()) {
          confirmedNoteButtons.delete(saveNote);
          saveNote.innerHTML = saveLabel;
          saveNote.disabled = false;
        }
      }
      saveNote.addEventListener('click', async function () {
        if (saveNote.disabled || !state.open || !canUseReply()) return;
        saveNote.disabled = true;
        saveStatus.textContent = '';
        var token = mateOpenToken;
        function stillCurrent() { return state.open && token === mateOpenToken && canUseReply(); }
        var saved;
        try {
          saved = await saveTripAnswer(tripId, question, content, undefined, stillCurrent, noteScope);
          // Storage deduplication also sees retired rows and ambiguous IDs. Documents does not.
          var live = stillCurrent() && noteScope.current();
          if (!live || !inArchive(live)) throw new Error('TRIP_SAVE_UNCONFIRMED');
        }
        catch (error) {
          // The same chat can reopen before a cancelled write settles.
          if (saveNote.isConnected && canUseReply()) {
            saveNote.disabled = false;
            if (stillCurrent()) saveStatus.textContent = error?.code === 'ITINERARY_AUTHORITY_UNAVAILABLE'
              ? 'השמירה לא אושרה. אפשר לנסות שוב לאחר טעינת הטיול.'
              : 'השמירה לא אושרה.';
          }
          return;
        }
        if (!stillCurrent()) return;
        confirmedNoteButtons.set(saveNote, refreshAfterRemoval);
        if (saved) {
          saveNote.innerHTML = '<i class="fa-solid fa-check"></i> \u05e0\u05e9\u05de\u05e8 \u05d1\u05de\u05e1\u05de\u05db\u05d9 \u05d4\u05d8\u05d9\u05d5\u05dc';
          saveNote.disabled = true;
        } else saveNote.textContent = '\u05db\u05d1\u05e8 \u05e0\u05e9\u05de\u05e8';
      });
      tools.appendChild(saveNote);
      tools.appendChild(saveStatus);
    }
    if (responseIncomplete(responseState.data) && responseState.messages && responseState.context !== undefined) {
      var continueButton = document.createElement('button');
      continueButton.type = 'button';
      continueButton.className = 'ai-continue-response';
      continueButton.innerHTML = '<i class="fa-solid fa-forward-step"></i> המשך תשובה';
      continueButton.addEventListener('click', async function () {
        if (responseState.continuing || !canUseReply()) return;
        var generation = state.lifecycleGeneration;
        responseState.continuing = true; continueButton.disabled = true; continueButton.textContent = 'ממשיך…';
        try {
          var continued = await continueResponse(responseState.content, responseState.messages, responseState.context, financialReplies.has(responseState.message));
          if (!canUseReply()) return;
          var continuedScope = continuationScopes.get(continued);
          if (continuedScope && !financialReplyCurrent(continuedScope)) return;
          responseState.content = continued.answer; responseState.data = continued.data;
          if (responseState.message) responseState.message.content = responseState.content;
          if (responseState.message && continuedScope) {
            financialReplies.set(responseState.message, continuedScope);
            financialRows.set(bubble.parentElement, responseState.message);
          }
          persistMessages();
          bubble.innerHTML = formatAssistantText(responseState.content);
          addMessageTools(bubble, responseState);
          ui.chat.scrollTop = ui.chat.scrollHeight;
          retireFinancialReplies();
        } catch (error) {
          if (generation !== state.lifecycleGeneration) return;
          continueButton.disabled = false; continueButton.innerHTML = '<i class="fa-solid fa-forward-step"></i> המשך תשובה';
          setStatus(friendlyError(error));
        } finally { responseState.continuing = false; }
      });
      tools.appendChild(continueButton);
    }
    bubble.appendChild(tools);
  }

  function currentTripId() {
    return selectedTripId() || tripContext && (tripContext.id || tripContext.tripId);
  }

  function captureAiNoteScope(id) {
    var currentId = currentTripId();
    if (!id || currentId && String(currentId) !== String(id)) return null;
    var route = location.search;
    var params = new URLSearchParams(route);
    var actor = String(currentAuthUserId() || '');
    var generation = state.lifecycleGeneration;
    var service = activeCloud(), authGeneration = service?.currentIdentityGeneration?.();
    var routeEpoch = notesRouteEpoch;
    var owner = params.has('owner') ? params.get('owner') : actor ? undefined : '';
    if (notesPageHidden || params.has('invite') || params.getAll('id').length > 1 ||
        params.getAll('owner').length > 1 || params.has('owner') && (!actor || !owner)) return null;
    if (params.getAll('screen').includes('22') && document.body.classList.contains('home-page')) {
      // The Home editor uses the trip alias. Every supplied key must identify this same trip.
      if (params.getAll('screen').length !== 1 || params.getAll('trip').length > 1 ||
          (params.has('trip') && params.get('trip') !== String(id)) ||
          (params.has('id') && params.get('id') !== String(id))) return null;
    }
    var store = window.TravelMateTripStore;
    function lookup() {
      var row = store?.getRouteTrip?.(id, owner);
      return row && String(row.id) === String(id) && !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending ? row : null;
    }
    var trip = lookup();
    if (!trip) return null;
    var tripOwner = String(trip.ownerId || '');
    var membership=tripOwner && actor!==tripOwner ? sharedNotesRead : null;
    if(tripOwner && actor!==tripOwner && !membership?.current())return null;
    function current() {
      if (notesPageHidden || routeEpoch !== notesRouteEpoch || route !== location.search ||
          generation !== state.lifecycleGeneration || actor !== String(currentAuthUserId() || '') ||
          service !== activeCloud() || service?.currentIdentityGeneration?.() !== authGeneration ||
          store !== window.TravelMateTripStore || membership && (membership!==sharedNotesRead || !membership.current())) return null;
      var live = lookup();
      return live && String(live.ownerId || '') === tripOwner ? live : null;
    }
    return { trip: trip, current: current, actor: actor, generation: authGeneration,
      lineage: service?.currentSessionLease?.()?.lineage };
  }

  function archiveTripReady(id) {
    var ready = window.travelMateTripReady;
    if (!ready) return true;
    if (notesReadiness?.promise !== ready) {
      var attempt = { promise: ready, tripId: null };
      notesReadiness = attempt;
      Promise.resolve(ready).then(function (trip) {
        if (notesReadiness !== attempt || window.travelMateTripReady !== ready) return;
        // Readiness permits a new Store lookup. Its older row supplies no note data or permissions.
        attempt.tripId = trip?.id ?? null;
        renderAiNotesArchive();
      }, function () {});
    }
    return notesReadiness.tripId !== null && String(notesReadiness.tripId) === String(id);
  }

  function refreshAiNotesRoute() {
    if (notesRoute !== location.search) {
      notesRoute = location.search;
      notesRouteEpoch += 1;
    }
    renderAiNotesArchive();
  }

  function retireSharedNotes() {
    sharedNotesRequest++;
    clearTimeout(sharedNotesExpiry);
    sharedNotesRead?.close();
    sharedNotesRead=null;
    if(notesArchiveView?.shared){
      notesArchiveView.archive.onclick=null;
      notesArchiveView.archive.replaceChildren();
      notesArchiveView=null;
    }
  }
  // The Documents copy may outlive the open MATE panel. Its owner
  // projection needs its own expiry even when #documents is hidden.
  function watchOwnedNotes(view) {
    var service=activeCloud(), identity=view.identity, timer, stop, ownerPaint;
    var opened=service?.currentSessionLease?.(), deadline=opened?.expiresAt;
    function current(){
      var lease=service?.currentSessionLease?.();
      return notesArchiveView===view && activeCloud()===service &&
        identity.lineage && lease?.lineage===identity.lineage &&
        lease.actor===identity.actor && lease.generation===identity.generation &&
        deadline>Date.now() && lease.expiresAt>Date.now();
    }
    function clearOwnerView(){
      view.archive.onclick=null;
      view.archive.innerHTML='';
      if (notesArchiveView===view) notesArchiveView=null;
    }
    // Never publish owner rows on a legacy surface that cannot observe expiry.
    if (!current() || typeof service.onSessionLeaseChange!=='function' ||
        typeof setTimeout!=='function' || typeof clearTimeout!=='function') {
      clearOwnerView();
      return;
    }
    function check(){
      if(notesArchiveView!==view)return;
      if(timer!=null)clearTimeout(timer);
      if(current()){
        deadline=Math.min(deadline,service.currentSessionLease()?.expiresAt||0);
        var remaining=deadline-Date.now();
        if(remaining>0){
          timer=setTimeout(check,Math.min(remaining,2147483647));
          return;
        }
      }
      retireOwnerCopy();
    }
    function retireOwnerCopy(){
      if(notesArchiveView!==view)return;
      view.unwatch();
      clearOwnerView();
    }
    // Same-document marker writes need not deliver a storage or SDK event.
    // Retire this populated owner copy only. Never read a trip or renew a grant here.
    function checkOwnerPaint(){
      if(notesArchiveView!==view)return;
      if(!view.archive.isConnected || !current())return retireOwnerCopy();
      ownerPaint=window.requestAnimationFrame(checkOwnerPaint);
    }
    view.unwatch=function(){
      if(ownerPaint!=null)window.cancelAnimationFrame(ownerPaint);
      if(timer!=null)clearTimeout(timer);
      stop?.();
      window.removeEventListener('travelmate:financial-context-retired',retireOwnerCopy);
      window.removeEventListener('focus',check);
      document.removeEventListener('visibilitychange',check);
    };
    view.currentLease=current;
    stop=service?.onSessionLeaseChange?.(check);
    window.addEventListener('travelmate:financial-context-retired',retireOwnerCopy);
    window.addEventListener('focus',check);
    document.addEventListener('visibilitychange',check);
    check();
    if(notesArchiveView===view && typeof window.requestAnimationFrame==='function' &&
        typeof window.cancelAnimationFrame==='function')ownerPaint=window.requestAnimationFrame(checkOwnerPaint);
  }
  function renderAiNotesArchive(verified) {
    var tripId = currentTripId();
    var documents = document.getElementById('documents');
    if (!documents) return;
    var archive = documents.querySelector('[data-ai-notes-archive]');
    if (!tripId && !archive) return;
    notesArchiveView?.unwatch?.();
    if (!archive) {
      archive = document.createElement('article');
      archive.className = 'ai-notes-archive';
      archive.dataset.aiNotesArchive = '';
      archive.dataset.documentGroup = 'mate';
      var host = documents.querySelector('.vault-library') || documents.querySelector('.doc-list') || documents;
      host.parentNode.insertBefore(archive, host.nextSibling);
    }
    var readiness = window.travelMateTripReady;
    var ready=!notesPageHidden && archiveTripReady(tripId);
    var owner=new URLSearchParams(location.search).get('owner');
    var shared=!!owner && owner!==String(currentAuthUserId()||'');
    if(!ready || !shared){
      if(sharedNotesRead)retireSharedNotes();
    }else if(verified!==sharedNotesRead || !sharedNotesRead?.current()){
      var read=window.TravelMateTripContext?.captureRouteRead?.(window,retireSharedNotes);
      if(!read || !sharedNotesRead || sharedNotesRead.key!==read.key)retireSharedNotes();
      if(!read){archive.onclick=null;archive.replaceChildren();return}
      read=sharedNotesRead||read;sharedNotesRead=read;
      var attempt=++sharedNotesRequest;
      archive.onclick=null;archive.replaceChildren();notesArchiveView=null;
      read.verify().then(function(row){
        if(sharedNotesRequest!==attempt || sharedNotesRead!==read)return;
        if(!row || !read.current() || readiness!==window.travelMateTripReady || !archive.isConnected){retireSharedNotes();return}
        clearTimeout(sharedNotesExpiry);
        sharedNotesExpiry=setTimeout(retireSharedNotes,Math.min(2147483647,Math.max(0,read.expiresAt()-Date.now())));
        renderAiNotesArchive(read);
      });
      return;
    }
    var identity=ready ? captureAiNoteScope(tripId) : null;
    function currentArchive() {
      return archive.isConnected && window.travelMateTripReady === readiness &&
        notesArchiveView===view && (!view.currentLease || view.currentLease()) && identity && identity.current();
    }
    var trip = identity && identity.trip;
    var previous = notesArchiveView, focusedId, focusControl, expanded = new Set();
    if (identity && previous?.archive === archive && previous.readiness === readiness && previous.identity?.current()) {
      var active = document.activeElement;
      if (active && archive.contains(active)) {
        focusedId = active.closest('[data-ai-note-id]')?.dataset.aiNoteId;
        focusControl = ['summary', '[data-copy-ai-note]', '[data-delete-ai-note]'].find(function (selector) {
          return active.matches(selector);
        });
      }
      Array.from(archive.querySelectorAll?.('[data-ai-note-id]') || []).forEach(function (row) {
        if (row.open) expanded.add(row.dataset.aiNoteId);
      });
    } else {
      archive.onclick = null;
      archive.innerHTML = '';
    }
    function safeNotes(row) {
      return window.TravelMateTripStore?.mateNotesForTrip?.(row) || [];
    }
    var notes = safeNotes(trip);
    var view=notesArchiveView = { archive: archive, identity: identity, readiness: readiness, shared:shared };
    if (notes.length && !shared && trip.ownerId) {
      watchOwnedNotes(view);
      if (notesArchiveView!==view) return;
    }
    var dateFormat = new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium', timeStyle: 'short' });
    archive.innerHTML = '<header><span><i class="fa-solid fa-compass"></i></span><div><small>Mate \u00b7 \u05e0\u05d2\u05d9\u05e9 \u05ea\u05de\u05d9\u05d3 \u05d5\u05dc\u05dc\u05d0 \u05db\u05e1\u05e4\u05ea</small><h3>\u05e9\u05d0\u05dc\u05d5\u05ea \u05d5\u05ea\u05e9\u05d5\u05d1\u05d5\u05ea \u05e9\u05de\u05d5\u05e8\u05d5\u05ea</h3><p>\u05e0\u05e9\u05de\u05e8 \u05d1\u05e0\u05e4\u05e8\u05d3 \u05de\u05d4\u05de\u05e1\u05de\u05db\u05d9\u05dd \u05d4\u05de\u05d5\u05e6\u05e4\u05e0\u05d9\u05dd. \u05db\u05dc \u05e9\u05d5\u05e8\u05d4 \u05e0\u05e4\u05ea\u05d7\u05ea \u05d5\u05e0\u05e1\u05d2\u05e8\u05ea \u05d1\u05dc\u05d7\u05d9\u05e6\u05d4.</p></div><b>' + notes.length + '</b></header><div class="ai-notes-list">' +
      (notes.length ? notes.map(function (note, index) {
        var kindLabel = note.type === 'navo-recommendation' ? 'המלצה ' : 'שאלה ';
        var date = new Date(typeof note.createdAt === 'string' || typeof note.createdAt === 'number' ? note.createdAt : '');
        var dateLabel = Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'תאריך לא זמין';
        var subtitle = typeof note.subtitle === 'string' && note.subtitle ? '<small class="ai-note-subtitle">' + escapeText(note.subtitle) + '</small>' : '';
        return '<details data-ai-note-id="' + escapeText(note.id) + '"><summary><span><small>' + kindLabel + (index + 1) + '</small><strong>' + escapeText(note.question) + '</strong>' + subtitle + '<small>' + escapeText(dateLabel) + '</small></span><b class="ai-note-toggle"><span>\u05e4\u05ea\u05d9\u05d7\u05d4</span><i class="fa-solid fa-chevron-down"></i></b></summary><div class="ai-note-answer">' + formatAssistantText(note.answer) + '</div><footer><button type="button" data-copy-ai-note><i class="fa-regular fa-copy"></i> \u05d4\u05e2\u05ea\u05e7\u05d4</button><button type="button" data-delete-ai-note><i class="fa-regular fa-trash-can"></i> \u05de\u05d7\u05d9\u05e7\u05d4</button></footer></details>';
      }).join('') : '<div class="ai-notes-empty"><i class="fa-regular fa-bookmark"></i><span>\u05e2\u05d3\u05d9\u05d9\u05df \u05dc\u05d0 \u05e9\u05de\u05e8\u05ea \u05ea\u05e9\u05d5\u05d1\u05d5\u05ea. \u05dc\u05d7\u05e5 \u201e\u05e9\u05de\u05d5\u05e8 \u05d1\u05de\u05e1\u05de\u05db\u05d9\u05dd\u201c \u05de\u05ea\u05d7\u05ea \u05dc\u05ea\u05e9\u05d5\u05d1\u05d4 \u05e9\u05dc Mate.</span></div>') + '</div>';
    if (expanded.size || focusedId && focusControl) {
      Array.from(archive.querySelectorAll('[data-ai-note-id]')).forEach(function (row) {
        if (expanded.has(row.dataset.aiNoteId)) row.open = true;
        if (focusControl && row.dataset.aiNoteId === focusedId) row.querySelector(focusControl)?.focus({ preventScroll: true });
      });
    }
    archive.onclick = async function (event) {
      var row = event.target.closest('[data-ai-note-id]');
      if(shared){
        var read=sharedNotesRead;
        if(!read || read!==verified || !await read.verify() || sharedNotesRead!==read || !read.current()){
          if(sharedNotesRead===read)retireSharedNotes();
          return;
        }
      }
      var live = currentArchive();
      if (!row || row.isConnected === false || !live) return;
      var note = notes.find(function (item) { return item.id === row.dataset.aiNoteId; });
      function stillSelected(parent) {
        return safeNotes(parent).find(function (item) {
          return item.id === note.id && JSON.stringify(item) === JSON.stringify(note);
        });
      }
      if (!note || !stillSelected(live)) return;
      if (event.target.closest('[data-copy-ai-note]')) navigator.clipboard && navigator.clipboard.writeText(note.question + '\n\n' + note.answer);
      if (event.target.closest('[data-delete-ai-note]')) {
        try {
          await persistTripWithNote(tripId, function (latest) {
            var currentNotes = latest.aiNotes || [];
            var selected = stillSelected(latest);
            if (!selected) return false;
            var index = currentNotes.indexOf(selected);
            if (index === -1) return false;
            latest.aiNotes = currentNotes.slice(0, index).concat(currentNotes.slice(index + 1));
            return true;
          }, currentArchive, identity);
        } catch (error) { if (ui && currentArchive()) setStatus('המחיקה לא אושרה.'); }
      }
    };
    if (window.TravelMateDocuments && typeof window.TravelMateDocuments.refresh === 'function') window.TravelMateDocuments.refresh();
  }

  function responseIncomplete(data) {
    return Boolean(data && (data.truncated === true || data.complete === false));
  }

  function withoutBudget(context) {
    if (!context || typeof context !== 'object') return context;
    if (Array.isArray(context)) return context.map(withoutBudget);
    var clean=Object.create(null);
    Object.keys(context).forEach(function(key){
      // Only user-authored message text can carry a user's free-form prompt.
      // Never let a structured suggestion inherit raw private data from its caller.
      var normalized=key.replace(/[_-]/g,'').toLowerCase();
      if (/^(budget|expense|receipt|document|vault|password|credential|accesstoken|refreshtoken|authorization|gps|ainotes)/.test(normalized) ||
          /^(session|latitude|longitude|lat|lon|lng|coordinates|merchant|note|notes|ownerid|userid)$/.test(normalized)) return;
      clean[key]=withoutBudget(context[key]);
    });
    return clean;
  }
  // Only an admitted owner projection can contribute finance. Bound its contents
  // before serializing. A missing projection never means that the budget is zero.
  function ownerSummary(trip) {
    var summary = { budgetUnlimited: Boolean(trip.budgetUnlimited) };
    if (typeof trip.budget==='number' && Number.isFinite(trip.budget) && trip.budget>=0) summary.budget=trip.budget;
    if (Array.isArray(trip.expenses)) {
      return { ...summary, expenseSummary: summarizeExpenses(trip.expenses) };
    }
    return summary;
  }
  function assistantRequestContext(context,session) {
    var clean=withoutBudget(context);
    if(!clean || !session?.user?.id || !(Number(session.expires_at)*1000>Date.now()))return clean;
    var id=String(clean.id||clean.tripId||''),trip;
    if(window.TravelMateNext25Source?.ownerBudgetCurrent?.()){
      var scope=window.TravelMateBudgetRead?.context();
      if(scope && !scope.shared && scope.tripId===id)trip=scope.trip;
    }else if(document.body.classList.contains('home-page') && id && String(selectedTripId())===id){
      trip=captureAiNoteScope(id)?.current();
    }
    if(!id || !trip || String(trip.id)!==id || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
       trip.ownerId!==session.user.id || currentAuthUserId()!==session.user.id)return clean;
    return Object.assign(clean,ownerSummary({
      budget:trip.budget,budgetUnlimited:trip.budgetUnlimited===true,
      expenses:Array.isArray(trip.expenses)?currentContextRows(trip.expenses,trip):null
    }));
  }
  function hasFinancial(projection) {
    return projection && Object.prototype.hasOwnProperty.call(projection,'budgetUnlimited');
  }
  function sameRecommendationInputs(trip, context) {
    if (!trip) return false;
    if (context?.contextMode !== 'EXISTING_TRIP') return true;
    // The banner embeds itinerary data in both its prompt and structured context.
    // Reject the whole submission if it was derived from stale or unowned records.
    var activities=currentContextRows(trip.activities,trip), places=currentContextRows(trip.savedPlaces,trip);
    if (activities.length!==(trip.activities?.length||0) || places.length!==(trip.savedPlaces?.length||0)) return false;
    var transport=trip.transportContext || trip.transport || trip.transportation;
    if (transport && typeof transport==='object' && !Array.isArray(transport) &&
        !currentContextRows([transport],trip).length) return false;
    var keys=['itineraryContext','savedPlacesContext','lodgingContext','transportContext'];
    if (!keys.some(key=>Object.prototype.hasOwnProperty.call(context,key))) return true;
    var api=window.TravelMateTripIntelligence;
    if (typeof api?.normalizeContext!=='function') return false;
    var current=api.normalizeContext({
      activities:activities, savedPlaces:places, transportContext:transport,
      lodgingContext:places.filter(place=>/מלון|לינה|hotel|hostel/i.test(String(place.category||'')+' '+String(place.name||'')))
    },'EXISTING_TRIP');
    return current && keys.every(key=>JSON.stringify(current[key])===JSON.stringify(context[key]));
  }
  async function invokeAssistant(client, messages, contextOverride, session, request) {
    var timer, result, read, owned;
    var service=request.service, owner=new URLSearchParams(location.search).get('owner');
    var supplied=contextOverride || tripContext;
    var id=supplied?.id ?? supplied?.tripId;
    if (supplied?.contextMode==='EXISTING_TRIP' || id!=null) {
      if (!id || id!==selectedTripId() || supplied.tripId!=null && supplied.tripId!==id ||
          supplied.ownerId!=null && supplied.ownerId!==(owner ?? session.user.id)) throw new Error('AI_REQUEST_STALE');
      if (!owner || owner===session.user.id) {
        owned=captureAiNoteScope(id);
        if (!owned || String(owned.trip.ownerId||'')!==session.user.id) throw new Error('AI_REQUEST_STALE');
      } else if (supplied.contextMode==='EXISTING_TRIP') throw new Error('AI_REQUEST_STALE');
    }
    async function currentSession() {
      var fresh=await service.getSession(), lease=service.currentSessionLease?.();
      if (!requestIsCurrent(request) || (request.panelCurrent && !request.panelCurrent()) ||
          !fresh?.user?.id || fresh.user.id!==session.user.id ||
          !fresh.access_token || fresh.access_token!==session.access_token ||
          !(Number.isSafeInteger(fresh.expires_at) && fresh.expires_at*1000>Date.now()) ||
          (service.currentSessionLease && (!lease?.lineage || lease.actor!==fresh.user.id ||
            lease.generation!==request.cloudGeneration || !(lease.expiresAt>Date.now()))) ||
          read && !read.current() || owned && !sameRecommendationInputs(owned.current(),supplied))
        throw new Error('AI_REQUEST_STALE');
      return fresh;
    }
    try {
      if (owner && owner!==session.user.id) {
        read=window.TravelMateTripContext?.captureRouteRead(window,function(){read?.close()});
        if (!read || !await read.verify()) throw new Error('AI_REQUEST_STALE');
      }
      var fresh=await currentSession();
      var body={messages:messages.filter(validMessage).map(({role,content})=>({role,content})),
        context:assistantRequestContext(supplied,fresh),locale:document.documentElement.lang || 'he'};
      var requiresBudget=messages.some(message=>financialReplies.has(message)) ||
        supplied?.contextMode==='EXISTING_TRIP' && typeof supplied.budget==='number';
      var financial = hasFinancial(body.context);
      if (requiresBudget && !financial) throw new Error('AI_REQUEST_STALE');
      var deadline = new Promise(function (resolve, reject) {
        timer = setTimeout(function () { reject(new Error('AI_TIMEOUT')); }, 30000);
      });
      try {
        result = await Promise.race([client.functions.invoke('travel-assistant', {body:body}), deadline]);
      } catch (error) {
        await currentSession();
        throw error;
      }
      fresh=await currentSession();
      if (result.error) {
        var errorBody;
        try { errorBody = await Promise.race([result.error.context.clone().json(),deadline]); }
        catch (_) { /* Preserve the SDK error when no structured reason is available. */ }
        await currentSession();
        if (errorBody) result.error.travelMateCode = [errorBody.error,errorBody.providerCode,errorBody.providerStatus].filter(Boolean).join(':');
      }
      if (financial) {
        var scope = {request:request, context:{id:supplied.id || supplied.tripId},
          session:{user:{id:fresh.user.id}, expires_at:fresh.expires_at}};
        if (!financialReplyCurrent(scope)) throw new Error('AI_REQUEST_STALE');
        request.financialScope = scope;
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      read?.close();
    }
    return result;
  }

  function renderHistory() {
    retireFinancialReplies();
    ui.chat.innerHTML = '';
    if (!state.messages.length) addMessage('assistant', tripContext && (tripContext.city || tripContext.destination) ? 'היי, אני Mate 👋\nאני מכיר את הטיול שמופיע כאן ויכול לעזור לתכנן, לבדוק עומס, להציע רעיונות — וגם לענות על שאלות כלליות.' : 'היי, אני Mate 👋\nהעוזר האישי שלך ב־TravelMate. אפשר לשאול אותי על יעדים, תכנון, תקציב, אריזה — או על כל נושא אחר.', {welcome:true});
    state.messages.forEach(function (message, index) {
      // The retained history can start mid-turn. Never borrow a later question.
      var previous = state.messages[index - 1];
      var question = previous?.role === 'user' ? previous.content : '';
      addMessage(message.role, message.content, message.role === 'assistant' ?
        { responseState: { content: message.content, question: question, message:message } } : undefined);
    });
  }

  var tripHistory = window.TravelMateHistory || null;
  var mateOpenToken = 0;
  var handoffOperation = null, handoffSequence = 0, panelOwner = null;
  var handoffLifecycle = 0, handoffNavigationRevision = 0;
  var nativeOpenTrigger=null;
  function restoreNativeFocus(){
    var token=mateOpenToken,generation=state.lifecycleGeneration,owner=lifecycleUserId,route=location.href,target=nativeOpenTrigger;
    Promise.resolve().then(function(){
      if(token!==mateOpenToken||generation!==state.lifecycleGeneration||owner!==lifecycleUserId||route!==location.href||state.open||!ui.panel.hidden)return;
      var other = document.activeElement?.closest?.('[aria-modal="true"],dialog[open]');
      if (other && other !== ui.panel && !ui.panel.contains(other) &&
          !other.closest('[hidden],[inert],[aria-hidden="true"],.modal-backdrop:not(.open)') &&
          other.getClientRects().length && getComputedStyle(other).visibility === 'visible') return;
      function eligible(node) {
        return node && node !== document.body && node !== document.documentElement && node.isConnected &&
          !node.matches?.(':disabled') && !node.closest?.('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') &&
          node.getClientRects().length && (typeof getComputedStyle !== 'function' || getComputedStyle(node).visibility === 'visible');
      }
      if(eligible(target)){
        target.focus();
        if(document.activeElement===target)return;
      }
      if(eligible(ui.orb))ui.orb.focus();
    });
  }
  function setOpen(open, fromHistory, admit) {
    if(open&&!state.open&&document.activeElement&&!ui.panel.contains(document.activeElement))nativeOpenTrigger=document.activeElement;
    if (open && handoffOperation &&
        (handoffOperation.navigation.traversal === 'PENDING' || handoffOperation.phase === 'UNKNOWN')) return false;
    if (open && !tripHistory && handoffOperation && !state.open) {
      if (panelOwner !== handoffOperation || handoffOperation.owner !== lifecycleUserId ||
          handoffOperation.generation !== state.lifecycleGeneration) {
        var successor = prepareHomeHandoff(handoffOperation);
        return !!successor && successor.commit() === true;
      }
      return false;
    }
    if (open && !tripHistory && !handoffOperation && !state.open) {
      var previousEntry;
      try { previousEntry = history.state; } catch (error) { return false; }
      // A retired handoff marker may belong to preserved navigation or Forward.
      // A fresh explicit opening owns a new entry; it must not adopt that old one.
      if (previousEntry && previousEntry.travelMateOverlay === 'ai' && previousEntry.travelMateHandoff != null) {
        var fresh = prepareHomeHandoff(null);
        return !!fresh && fresh.commit() === true;
      }
    }
    if (!open && !fromHistory && handoffOperation && handoffOperation.cancel) {
      handoffOperation.cancel();
      return false;
    }
    var token = ++mateOpenToken, route = location.pathname, overlayAdded = false;
    function authorized() {
      if (token !== mateOpenToken) return false;
      try { return !admit || admit(); } catch (error) { return false; }
    }
    function rollback() {
      if (token !== mateOpenToken) return false;
      if (state.open) {
        state.open = false; ui.panel.hidden = true; ui.orb.setAttribute('aria-expanded', 'false');
        unlockPageScroll();
      }
      if (overlayAdded && location.pathname === route) {
        if (tripHistory && history.state && history.state.travelMateOverlay === 'ai') tripHistory.closeOverlay('ai');
        else if (!tripHistory && history.state && history.state.travelMateOverlay === 'ai') history.back();
      }
      return false;
    }
    if (!open) cancelPendingLogin();
    if (!open && window.TravelMateVoice) window.TravelMateVoice.cancel('mate');
    if (open && !state.open && !fromHistory) {
      if (tripHistory) {
        tripHistory.pushOverlay('ai', function () {
          setOpen(false, true);
        });
        overlayAdded = true;
      } else if (!(history.state && history.state.travelMateOverlay === 'ai')) {
        var overlayState = Object.assign({}, history.state || {}, { travelMateTrip: true, travelMateOverlay: 'ai' });
        history.pushState(overlayState, '', location.href);
        overlayAdded = true;
      }
    }
    if (open && !authorized()) return rollback();
    if (!open && state.open && !fromHistory) {
      if (tripHistory) {
        state.open = false; ui.panel.hidden = true; ui.orb.setAttribute('aria-expanded', 'false');
        unlockPageScroll(); if (document.contains(ui.orb)) restoreNativeFocus();
        tripHistory.closeOverlay('ai');
        return;
      }
      if (history.state && history.state.travelMateOverlay === 'ai') {
        if (document.contains(ui.orb)) restoreNativeFocus();
        history.back();
        return;
      }
    }
    try {
      state.open = open; ui.panel.hidden = !open; ui.orb.setAttribute('aria-expanded', String(open));
      if (open) {
        lockPageScroll(); syncVisualViewport();
        if (!authorized()) return rollback();
        ui.input.focus();
        if (!authorized()) return rollback();
        ui.chat.scrollTop = ui.chat.scrollHeight; setTimeout(syncVisualViewport, 120);
      } else { unlockPageScroll(); if (document.contains(ui.orb)) restoreNativeFocus(); }
    } catch (error) {
      if (admit) rollback();
      throw error;
    }
    return open && state.open && !ui.panel.hidden;
  }
  // A prepared UI handoff survives removal of the launcher by modal-close listeners.
  // It carries no provider request and cannot cross an account lifecycle change.
  window.TravelMateMateHandoff = Object.freeze({
    pushExistingProposalDetail:function(panel,key){
      if(!tripHistory || !state.open || panel!==ui.panel || panel.hidden || panel.dataset.waveScreen!=='14' ||
        !key || history.state?.travelMateOverlay!=='ai' || history.state.travelMateMateProposalDetail)return false;
      try{history.pushState({...history.state,travelMateMateProposalDetail:key},'',location.href);return true;}
      catch(_){return false;}
    },
    availability: function () { return { available: !!tripHistory || !!homeNavigationCapability(), reason: mateNavigationUnavailable }; },
    prepare: function (options) {
      if (state.open || !ui.panel.isConnected || handoffOperation) return null;
      if (tripHistory) {
        var legacyGeneration = state.lifecycleGeneration, legacyOwner = lifecycleUserId;
        var legacyUsed = false, legacyCommitted = false;
        function legacyCurrent() { return legacyGeneration === state.lifecycleGeneration &&
          legacyOwner === lifecycleUserId && ui.panel.isConnected; }
        return Object.freeze({
          commit: function (admit) {
            if (legacyUsed || state.open || !legacyCurrent()) return false;
            legacyUsed = true;
            legacyCommitted = !!setOpen(true, false, function () {
              return legacyCurrent() && (!admit || admit());
            });
            return legacyCommitted && legacyCurrent();
          },
          opened: function () { return legacyCommitted && legacyCurrent() && state.open && !ui.panel.hidden; }
        });
      }
      var sourceModal = options && options.sourceModal;
      if (!sourceModal) {
        var dates = document.getElementById('modal-destination');
        if (dates && dates.classList.contains('open') && dates.dataset.wizardStage === 'dates') sourceModal = dates;
      }
      return prepareHomeHandoff(null, sourceModal, options && options.onSourceReturn);
    }
  });
  var mateNavigationUnavailable = 'לא ניתן לעבור ל־MATE בדפדפן זה כרגע. המסך והטיוטה נשמרו; אפשר להמשיך בבחירת התאריכים.';
  function homeNavigationCapability() {
    try {
      var navigation = window.navigation, entry = navigation && navigation.currentEntry;
      if (!navigation || typeof navigation.entries !== 'function' || typeof navigation.traverseTo !== 'function' ||
          typeof navigation.addEventListener !== 'function' || typeof navigation.removeEventListener !== 'function' ||
          !entry || !entry.key || !entry.id || entry.sameDocument !== true || entry.url !== location.href) return null;
      var entries = navigation.entries();
      if (!Array.isArray(entries) || !entries.some(function (candidate) {
        return candidate.key === entry.key && candidate.id === entry.id && candidate.sameDocument === true;
      })) return null;
      // Verify passive observation before the modal owner releases Dates.
      // This probe neither navigates nor requests a provider.
      var probe = function () {};
      navigation.addEventListener('currententrychange', probe);
      navigation.removeEventListener('currententrychange', probe);
      return { navigation: navigation, entry: { key: entry.key, id: entry.id, url: entry.url } };
    } catch (error) { return null; }
  }
  function prepareHomeHandoff(replacedOperation, sourceModal, onSourceReturn) {
    var capability = homeNavigationCapability();
    if (!capability) return null;
    var navigation = capability.navigation, start = capability.entry;
    var source = replacedOperation && replacedOperation.api === navigation && replacedOperation.entry &&
      sameEntry(start, replacedOperation.entry) ? replacedOperation.source : start;
    var generation = state.lifecycleGeneration, owner = lifecycleUserId, lifecycle = handoffLifecycle;
    var projection = window.TravelMateCloud, projectionGeneration, projectionAvailable = true, used = false, committed = false;
    try { projectionGeneration = projection && projection.currentIdentityGeneration ? projection.currentIdentityGeneration() : null; }
    catch (error) { projectionAvailable = false; }
    var operation = { id: ++handoffSequence, api: navigation, source: source, start: start, entry: null,
      phase: 'PREPARED', cancelled: false, route: location.pathname, url: location.href, owner: owner,
      generation: generation, token: mateOpenToken, sourceRelinquished: false, restoreClaimed: false,
      navigation: { traversal: 'NONE' }, pending: null, resolve: null, receipt: null };
    try {
      var modalOwner = window.TravelMateModalHandoff;
      operation.modalLease = modalOwner && modalOwner.captureFocusLease ? modalOwner.captureFocusLease(ui.panel, sourceModal) : null;
    } catch (error) { return null; }
    if (!operation.modalLease) return null;
    function sameEntry(a, b) { return !!a && !!b && a.key === b.key && a.id === b.id && a.url === b.url; }
    function ownsOperation() { return handoffOperation === operation; }
    function observe() {
      try {
        if (window.navigation !== navigation) return null;
        var entry = navigation.currentEntry;
        return entry && entry.sameDocument === true ? { key: entry.key, id: entry.id, url: entry.url } : null;
      } catch (error) { return null; }
    }
    function sourceExists() {
      try { return navigation.entries().some(function (entry) {
        return entry.sameDocument === true && sameEntry(entry, source);
      }); } catch (error) { return false; }
    }
    function contextCurrent() {
      try {
        return projectionAvailable && window.TravelMateCloud === projection &&
          (!projection || !projection.currentUserId || String(projection.currentUserId() || '') === owner) &&
          (!projection || !projection.currentIdentityGeneration || projection.currentIdentityGeneration() === projectionGeneration) &&
          lifecycle === handoffLifecycle && generation === state.lifecycleGeneration && owner === lifecycleUserId &&
          location.href === operation.url && location.pathname === operation.route;
      } catch (error) { return false; }
    }
    function current() {
      return ui.panel.isConnected && contextCurrent() && !operation.sourceRelinquished && operation.modalLease && operation.modalLease.current() && sameEntry(observe(), operation.entry || start) &&
        !document.querySelector('.modal-backdrop.open');
    }
    function admitted(admit) { try { return current() && (!admit || admit()); } catch (error) { return false; } }
    function takeFocusLease() { var lease = operation.modalLease; operation.modalLease = null; return lease; }
    function discardFocusLease() { var lease = takeFocusLease(); if (lease) lease.release(); }
    function release() {
      if (panelOwner !== operation) return;
      var pendingLogin = loginAttempt, releaseToken = mateOpenToken;
      var releaseGeneration = state.lifecycleGeneration, releaseOwner = lifecycleUserId;
      panelOwner = null; state.open = false; ui.panel.hidden = true; ui.orb.setAttribute('aria-expanded', 'false');
      unlockPageScroll();
      if (pendingLogin) {
        if (loginAttempt === pendingLogin) cancelPendingLogin();
        else pendingLogin.abort();
      }
      if (releaseToken === mateOpenToken && releaseGeneration === state.lifecycleGeneration &&
          releaseOwner === lifecycleUserId && !panelOwner && !state.open && window.TravelMateVoice) window.TravelMateVoice.cancel('mate');
    }
    function settle() {
      if (operation.navigation.traversal === 'PENDING') return { pending: operation.pending };
      if (operation.phase === 'SETTLED') return operation.receipt;
      operation.phase = 'SETTLED';
      try { navigation.removeEventListener('currententrychange', changed); } catch (error) {}
      if (handoffOperation === operation) handoffOperation = null;
      operation.receipt = Object.freeze({ operationId: operation.id, uiReleased: !state.open && !panelOwner && ui.panel.hidden,
        navigationSettled: true, sourceRestorable: !operation.sourceRelinquished && sameEntry(observe(), source) &&
          !!operation.modalLease && operation.modalLease.current(),
        navigationRevision: handoffNavigationRevision });
      if (committed || !sourceModal || !operation.receipt.sourceRestorable) discardFocusLease();
      if (operation.resolve) operation.resolve(operation.receipt);
      return operation.receipt;
    }
    function focusLauncher(modalLease) {
      if (!modalLease) return;
      // A focus lease follows the exact source entry, not the number of native
      // notifications describing its traversal. Departure revokes it permanently.
      var revoked = false, disposed = false;
      function observeFocusEntry() { if (!sameEntry(observe(), source)) revoked = true; }
      function disposeFocus() {
        if (disposed) return;
        disposed = true;
        modalLease.release();
        try { navigation.removeEventListener('currententrychange', observeFocusEntry); } catch (error) {}
        window.removeEventListener('pagehide', cancelFocus);
      }
      function cancelFocus() { revoked = true; disposeFocus(); }
      try { navigation.addEventListener('currententrychange', observeFocusEntry); }
      catch (error) { disposeFocus(); return; }
      window.addEventListener('pagehide', cancelFocus);
      requestAnimationFrame(function () {
        if (disposed) return;
        try {
          if (revoked || !modalLease.current()) return;
          var active = document.activeElement;
          // A newer modal may already have closed and restored another control.
          // Do not take focus back from that completed owner either.
          if (active && active !== document.body && active !== document.documentElement &&
              active !== ui.orb && !ui.panel.contains(active)) return;
          if (contextCurrent() && operation.token === mateOpenToken && !handoffOperation && !panelOwner && !state.open &&
              sameEntry(observe(), source) &&
              !document.querySelector('.modal-backdrop.open') && modalLease.current()) {
            if (sourceModal && typeof onSourceReturn === 'function' && onSourceReturn()) return;
            if (document.contains(ui.orb)) restoreNativeFocus();
          }
        } finally { disposeFocus(); }
      });
    }
    function closeNavigation() {
      if (operation.navigation.traversal === 'PENDING') return { pending: operation.pending };
      // All cancellation and exception paths share this authority check. Release
      // callbacks may have admitted a successor before cleanup reaches here.
      if (!ownsOperation()) { operation.sourceRelinquished = true; return settle(); }
      // Read capability facts first, then decide authority. Even a throwing
      // accessor can synchronously replace this operation before returning.
      var entry = observe(), sourceAvailable = sourceExists(), traverse, methodKnown = true;
      try { traverse = navigation.traverseTo; } catch (error) { methodKnown = false; }
      if (!ownsOperation()) { operation.sourceRelinquished = true; return settle(); }
      if (!entry) { operation.phase = 'UNKNOWN'; discardFocusLease(); return wait(); }
      if (!sameEntry(entry, operation.entry) || operation.sourceRelinquished || !sourceAvailable) {
        operation.sourceRelinquished = true; return settle();
      }
      if (!methodKnown) { operation.phase = 'UNKNOWN'; discardFocusLease(); return wait(); }
      // Revalidate after observable API reads, before acquiring an obligation.
      var latest = observe();
      if (!ownsOperation()) { operation.sourceRelinquished = true; return settle(); }
      if (!latest) { operation.phase = 'UNKNOWN'; discardFocusLease(); return wait(); }
      if (!sameEntry(latest, entry)) {
        operation.sourceRelinquished = true; return settle();
      }
      operation.navigation.traversal = 'PENDING'; operation.phase = 'WAITING_NAVIGATION';
      wait();
      var result;
      try {
        result = traverse.call(navigation, source.key);
        if (!result || !result.committed || typeof result.committed.then !== 'function' ||
            !result.finished || typeof result.finished.then !== 'function') {
          // A malformed result is not proof that a request did not execute.
          operation.phase = 'UNKNOWN'; operation.sourceRelinquished = true;
          discardFocusLease();
          return { pending: operation.pending };
        }
      } catch (error) {
        // The native API reports expected failures through its result promises.
        // An unexpected synchronous failure cannot certify no side effects.
        operation.phase = 'UNKNOWN'; operation.sourceRelinquished = true; discardFocusLease(); return { pending: operation.pending };
      }
      var commitValid = false;
      Promise.resolve(result.committed).then(function (destination) {
        commitValid = sameEntry(destination, source);
        if (!commitValid) operation.sourceRelinquished = true;
      }, function () { operation.sourceRelinquished = true; });
      Promise.resolve(result.finished).then(function (destination) {
        operation.navigation.traversal = 'SETTLED';
        if (!commitValid || !sameEntry(destination, source) || !sameEntry(observe(), source)) operation.sourceRelinquished = true;
        release();
        var focusLease = committed && !operation.sourceRelinquished ? takeFocusLease() : null;
        settle();
        // Only a previously active panel owns explicit-close focus. A cancelled
        // opening leaves focus restoration to its eligible source modal receipt.
        if (focusLease) focusLauncher(focusLease);
      }, function () {
        operation.navigation.traversal = 'SETTLED'; operation.sourceRelinquished = true;
        release(); settle();
      });
      return { pending: operation.pending };
    }
    function finishFailedCreation() {
      release();
      if (operation.navigation.traversal === 'PENDING') return { pending: operation.pending };
      if (!ownsOperation()) { operation.sourceRelinquished = true; return settle(); }
      if (operation.entry) return closeNavigation();
      // Both a thrown write and a cancelled native navigate may prove no write.
      // If identity is unreadable or changed without an acquired entry, stay closed.
      var remainingEntry = observe();
      if (!ownsOperation()) { operation.sourceRelinquished = true; return settle(); }
      if (sameEntry(remainingEntry, start)) return settle();
      operation.phase = 'UNKNOWN'; operation.sourceRelinquished = true; return wait();
    }
    function wait() {
      if (!operation.pending) operation.pending = new Promise(function (resolve) { operation.resolve = resolve; });
      return { pending: operation.pending };
    }
    function changed(event) {
      handoffNavigationRevision += 1;
      // A released/replaced writer cannot adopt entries created by its successor.
      // An already-issued traversal still settles only through its own promises.
      if (!ownsOperation()) { operation.sourceRelinquished = true; return; }
      var entry = observe();
      if (operation.phase === 'SETTLED' || !entry) return;
      if (operation.phase === 'NAV_WRITING' && !operation.entry && sameEntry(event && event.from, start)) {
        if (panelOwner !== operation) { operation.sourceRelinquished = true; return; }
        operation.entry = entry;
        if (entry.url !== operation.url || (!replacedOperation && entry.key === start.key)) operation.sourceRelinquished = true;
        if (!operation.sourceRelinquished && owner && projectionGeneration != null &&
            sourceModal?.id === 'modal-destination' && sourceModal.dataset.wizardStage === 'dates' &&
            typeof onSourceReturn === 'function' && typeof projection?.currentUserId === 'function' &&
            contextCurrent()) {
          operation.confirmWizardReturn = window.TravelMateHomeNavigation?.reserveWizardReturn?.(event, operation.id);
        }
        return;
      }
      // Consume the reservation on the first subsequent entry change, including
      // unrelated writes. Closing the panel and restoring focus remain owned here.
      var confirm = operation.confirmWizardReturn;
      if (confirm) {
        operation.confirmWizardReturn = null;
        var lease = operation.modalLease;
        if (committed && !operation.sourceRelinquished && sameEntry(entry, source) &&
            (operation.phase === 'ACTIVE' || operation.phase === 'WAITING_NAVIGATION')) {
          confirm(event, function () {
            return typeof projection.currentUserId === 'function' &&
              typeof projection.currentIdentityGeneration === 'function' &&
              operation.token === mateOpenToken && contextCurrent() && lease?.current() &&
              sourceModal.isConnected && sourceModal.dataset.wizardStage === 'dates';
          });
        }
      }
      if (operation.navigation.traversal === 'PENDING') {
        if (!sameEntry(entry, source)) operation.sourceRelinquished = true;
        return; // Only the specific API result can settle this obligation.
      }
      if (operation.phase === 'NAV_WRITING' || operation.phase === 'OPENING_UI') {
        if (!sameEntry(entry, operation.entry)) operation.sourceRelinquished = true;
        return;
      }
      if (operation.phase === 'ACTIVE' || operation.phase === 'UNKNOWN') {
        if (!sameEntry(entry, operation.entry)) {
          var focus = operation.phase === 'ACTIVE' && contextCurrent() && sameEntry(entry, source);
          operation.sourceRelinquished = true; release();
          var focusLease = focus ? takeFocusLease() : null;
          settle(); if (focusLease) focusLauncher(focusLease);
        }
      }
    }
    operation.cancel = function () {
      operation.cancelled = true; release();
      if (operation.phase === 'NAV_WRITING') return;
      if (handoffOperation !== operation) { operation.sourceRelinquished = true; return settle(); }
      return closeNavigation();
    };
    operation.navigationChanged = function () {
      // Legacy events only revoke context. They never acknowledge API requests.
      if (location.href !== operation.url) operation.sourceRelinquished = true;
      if (operation.phase === 'UNKNOWN' && operation.navigation.traversal === 'NONE') {
        var now = observe();
        if (operation.sourceRelinquished || now && !sameEntry(now, operation.entry)) {
          operation.sourceRelinquished = true; release(); settle();
        }
      }
      if (operation.phase === 'ACTIVE' && operation.sourceRelinquished) { release(); settle(); }
    };
    return Object.freeze({
      commit: function (admit) {
        if (used) return false; used = true;
        if (!operation.modalLease || !operation.modalLease.sourceClosed()) { operation.sourceRelinquished = true; return settle(); }
        if (state.open || !admitted(admit)) return settle();
        operation.token = ++mateOpenToken; handoffOperation = operation; panelOwner = operation;
        operation.phase = 'NAV_WRITING';
        try {
          navigation.addEventListener('currententrychange', changed);
          var navigationState = Object.assign({}, history.state || {}, {
            travelMateTrip: true, travelMateOverlay: 'ai', travelMateHandoff: operation.id
          });
          if (replacedOperation && sameEntry(observe(), replacedOperation.entry)) history.replaceState(navigationState, '', location.href);
          else history.pushState(navigationState, '', location.href);
          if (!operation.entry) return finishFailedCreation();
          if (handoffOperation !== operation) { operation.sourceRelinquished = true; return settle(); }
          if (operation.cancelled || !admitted(admit) || panelOwner !== operation) { release(); return closeNavigation(); }
          operation.phase = 'OPENING_UI'; state.open = true; ui.panel.hidden = false; ui.orb.setAttribute('aria-expanded', 'true');
          lockPageScroll(); syncVisualViewport(); ui.input.focus();
          if (operation.cancelled || !admitted(admit) || panelOwner !== operation) { release(); return closeNavigation(); }
          operation.phase = 'ACTIVE'; committed = true;
          ui.chat.scrollTop = ui.chat.scrollHeight; setTimeout(syncVisualViewport, 120); return true;
        } catch (error) { return finishFailedCreation(); }
      },
      claimSourceRestore: function (receipt) {
        if (!receipt || receipt !== operation.receipt || operation.restoreClaimed || !receipt.uiReleased ||
            !receipt.navigationSettled || !receipt.sourceRestorable || operation.sourceRelinquished ||
            operation.navigation.traversal === 'PENDING' || !sameEntry(observe(), source) ||
            operation.token !== mateOpenToken || lifecycle !== handoffLifecycle ||
            receipt.navigationRevision !== handoffNavigationRevision || !contextCurrent() ||
            handoffOperation || panelOwner || state.open || !ui.panel.hidden ||
            !operation.modalLease || !operation.modalLease.current()) return false;
        operation.restoreClaimed = true; return true;
      },
      dispose: function () { if (operation.phase === 'PREPARED' || operation.phase === 'SETTLED') discardFocusLease(); },
      opened: function () { return committed && current() && panelOwner === operation && state.open && !ui.panel.hidden; }
    });
  }
  window.addEventListener('popstate', function () {
    handoffNavigationRevision += 1;
    if (handoffOperation) handoffOperation.navigationChanged();
  });
  window.addEventListener('hashchange', function () {
    handoffNavigationRevision += 1;
    if (handoffOperation) handoffOperation.navigationChanged();
  });
  window.addEventListener('pagehide', function () { handoffLifecycle += 1; });

  function setBusy(busy) { state.busy = busy; ui.input.disabled = busy; ui.form.querySelector('[data-ai-send]').disabled = busy; ui.panel.setAttribute('aria-busy', String(busy)); if (window.TravelMateVoice) window.TravelMateVoice.setProcessing(busy); }
  var assistantStatus = 'מוכן לעזור בכל שאלה';
  function setStatus(value) { assistantStatus = value; renderVoiceState(window.TravelMateVoice && window.TravelMateVoice.getSnapshot()); }
  function renderVoiceState(snapshot) {
    ui.status.textContent = snapshot && snapshot.message || assistantStatus;
    if (!snapshot) return;
    ui.panel.dataset.voiceState = snapshot.phase;
    var privacy = ui.panel.querySelector('.ai-voice-privacy');
    if (privacy) privacy.textContent = snapshot.provider === 'android-native' ? 'הכתבה מופעלת רק בלחיצה דרך ספק הזיהוי של Android, שעשוי להשתמש ברשת. TravelMate אינו שומר קובצי קול. הקראה משתמשת בקולות שהמכשיר מסמן כמקומיים; אפשר להמשיך להקליד.' : 'הכתבה מופעלת רק בלחיצה ועשויה לעבור דרך ספק הדפדפן; אינה מובטחת ללא רשת. הקראה משתמשת רק בקול שהמכשיר מסמן כמקומי. אפשר להמשיך להקליד.';
    var mic = ui.panel.querySelector('[data-ai-voice]');
    mic.disabled = state.busy || !snapshot.enabled || !snapshot.canRecognize || snapshot.phase === 'offline' || snapshot.stopping;
    mic.classList.toggle('listening', snapshot.phase === 'listening');
    mic.setAttribute('aria-pressed', String(snapshot.phase === 'listening'));
    mic.setAttribute('aria-label', snapshot.phase === 'listening' ? 'סיום הכתבה' : mic.disabled ? 'הכתבה קולית אינה זמינה' : 'הכתבה קולית');
    mic.title = mic.disabled ? 'הכתבה אינה זמינה כעת; אפשר להמשיך בהקלדה' : 'הכתבה קולית';
    var controls = ui.panel.querySelector('[data-ai-voice-controls]');
    if (controls) {
      var voiceActive = ['listening','speaking','paused'].includes(snapshot.phase);
      controls.hidden = !voiceActive && !ui.panel.classList.contains('v121-mate');
      controls.querySelector('[data-voice-pause]').hidden = snapshot.phase !== 'speaking' || !snapshot.canPause;
      controls.querySelector('[data-voice-resume]').hidden = snapshot.phase !== 'paused' || !snapshot.canPause;
      controls.querySelector('[data-voice-stop]').textContent = snapshot.phase === 'listening' ? 'ביטול הכתבה' : 'עצירת הקראה';
      controls.querySelector('[data-voice-stop]').disabled = !voiceActive;
      controls.querySelector('[data-voice-stop]').setAttribute('aria-label', snapshot.phase === 'listening' ? 'ביטול הכתבה' : 'עצירת הקראה');
    }
  }
  function typingRow() { return addMessage('assistant', '<span class="ai-typing" aria-label="Mate חושב"><i></i><i></i><i></i></span>', { html: true, temporary: true }); }

  function activeCloud() { return window.TravelMateCloud || cloud; }
  function currentAuthUserId() {
    var service = activeCloud();
    if (service && service.isAuthV2 && service.isAuthV2()) return service.currentUserId();
    return String((state.session && state.session.user && state.session.user.id) || localStorage.getItem('travelmate-active-user') || '');
  }
  function requestIsCurrent(context) {
    if (!context || notesPageHidden || context.generation !== state.lifecycleGeneration ||
        context.routeEpoch !== undefined && context.routeEpoch !== notesRouteEpoch ||
        context.route !== undefined && context.route !== location.search ||
        context.service && (context.service !== activeCloud() ||
          context.cloudGeneration !== context.service.currentIdentityGeneration?.())) return false;
    if (context.userId !== undefined && String(currentAuthUserId() || '') !== String(context.userId || '')) return false;
    if (window.TravelMateHomeNavigation && context.homeKey !== (selectedTripId() || 'general')) return false;
    return context.storageKey === storageKey;
  }

  async function getSession() {
    var service = activeCloud();
    if (!service) return null;
    var generation = state.lifecycleGeneration;
    try {
      var session = await service.getSession();
      if (generation !== state.lifecycleGeneration) return null;
      if (!(service.isAuthV2 && service.isAuthV2()) && session && session.expires_at && session.expires_at * 1000 < Date.now() + 60000) {
        var client = await service.getClient();
        if (generation !== state.lifecycleGeneration) return null;
        var refreshed = await client.auth.refreshSession();
        if (generation !== state.lifecycleGeneration) return null;
        session = refreshed.data && refreshed.data.session || session;
      }
      if (String(session && session.user && session.user.id || '') !== String(service.isAuthV2 && service.isAuthV2() ? service.currentUserId() : localStorage.getItem('travelmate-active-user') || '')) return null;
      state.session = session;
      return state.session;
    } catch (error) { return null; }
  }

  function friendlyError(error) {
    var status = Number(error && (error.context && error.context.status || error.status) || 0);
    var message = [error && error.travelMateCode, error && error.message, error && error.name].filter(Boolean).join(':');
    if (/AI_NOT_CONFIGURED/i.test(message)) return 'שירות ה־AI עדיין לא הוגדר במלואו. אפשר לנסות שוב לאחר עדכון השירות.';
    if (/USAGE_CHECK_FAILED/i.test(message)) return 'בדיקת מכסת השימוש של Mate נכשלה. נסה לצאת ולהיכנס מחדש לחשבון.';
    if (/AI_PROVIDER_ERROR|EMPTY_AI_RESPONSE/i.test(message)) return 'ספק ה־AI אינו זמין כרגע או לא החזיר תשובה תקינה. אפשר לנסות שוב בעוד רגע.';
    if (/AI_TIMEOUT|AbortError|TimeoutError/i.test(message)) return 'Mate לא קיבל תשובה בזמן. בדוק את החיבור ונסה שוב — השיחה נשמרה.';
    if (status === 401 || /JWT|Unauthorized|AUTH_REQUIRED|NAVO_AUTH_REQUIRED/i.test(message)) return 'כדי לדבר איתי צריך להתחבר לחשבון TravelMate.';
    if (status === 429 || /DAILY_LIMIT_REACHED|RATE_LIMIT|429/i.test(message)) return 'הגעת למגבלת השימוש היומית בעוזר. אפשר לחזור ולשאול אותי מחר.';
    var nativeAndroid = window.TravelMateVoice && window.TravelMateVoice.getSnapshot().provider === 'android-native';
    if (status === 403 || /ORIGIN_NOT_ALLOWED/i.test(message) || nativeAndroid && /FunctionsFetchError|Failed to (?:send|fetch)|NetworkError/i.test(message)) return 'Mate לא הצליח להתחבר לשירות ה־AI מהאפליקציה. נדרש לבדוק את הרשאת החיבור של גרסת Android.';
    if (status === 404 || /FUNCTION_NOT_FOUND/i.test(message)) return 'שירות ה־AI עדיין לא הופעל. נדרשת הפעלה של השירות כדי לקבל תשובות.';
    return 'לא הצלחתי להתחבר כרגע. בדוק את החיבור ונסה שוב בעוד רגע.';
  }

  function appendAiNote(trip, question, answer, metadata) {
    if (!trip || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
        trip.aiNotes != null && !Array.isArray(trip.aiNotes) ||
        typeof question !== 'string' || !question.trim() || typeof answer !== 'string' || !answer.trim() ||
        metadata?.tripId != null && metadata.tripId !== String(trip.id) ||
        metadata?.ownerId != null && metadata.ownerId !== String(trip.ownerId || '') ||
        metadata?.deleted || metadata?.deletedAt || metadata?.deleted_at || metadata?.deletePending) return false;
    if (!trip.aiNotes) trip.aiNotes = [];
    var responseId = metadata && metadata.responseId ? String(metadata.responseId) : '';
    if (responseId && trip.aiNotes.some(function (note) { return note && String(note.responseId || '') === responseId; })) return false;
    if (!responseId && trip.aiNotes.some(function (note) { return note && note.question === question && note.answer === answer; })) return false;
    var prefix = 'navo-note-' + Date.now(), id = prefix, serial = 0;
    var taken = new Set(trip.aiNotes.map(note => typeof note?.id === 'string' ? note.id.trim() : null));
    while (taken.has(id)) id = prefix + '-' + (++serial);
    var note = { id: id, question: question, answer: answer, createdAt: new Date().toISOString() };
    for (var field of ['title','subtitle','type','destination','country','tripId','tripType','startDate','endDate',
                       'source','generatedAt','responseId','ownerId']) {
      if (metadata && Object.prototype.hasOwnProperty.call(metadata,field)) note[field] = metadata[field];
    }
    trip.aiNotes.unshift(note);
    return true;
  }

  function saveTripAnswer(id, question, answer, metadata, current, identity = captureAiNoteScope(id)) {
    var trip = identity?.current();
    if (!trip || !current()) throw new Error('TRIP_AUTHORITY_UNAVAILABLE');
    var service = activeCloud();
    if (!identity.actor && !trip.ownerId) {
      return persistTripWithNote(id, function (draft) { return appendAiNote(draft, question, answer, metadata); },
        current, identity);
    }
    if (String(trip.ownerId || '') !== identity.actor || !service?.appendOwnedMateAnswer)
      throw new Error('TRIP_AUTHORITY_UNAVAILABLE');
    var note = { id:trip.id, ownerId:trip.ownerId, aiNotes: [] };
    if (!appendAiNote(note, question, answer, metadata)) throw new Error('INVALID_MATE_ANSWER');
    return service.appendOwnedMateAnswer(trip, note.aiNotes[0], identity.actor, identity.generation,
      identity.lineage, function () { return current() && Boolean(identity.current()); }).then(function (saved) {
      if (!current() || !identity.current() || typeof saved !== 'boolean') throw new Error('TRIP_SAVE_UNCONFIRMED');
      renderAiNotesArchive();
      return saved;
    });
  }

  function persistTripWithNote(id, update, current, identity) {
    var store = window.TravelMateTripStore;
    if (identity === undefined) identity = captureAiNoteScope(id);
    var trip = identity && identity.current();
    if (!trip || String(trip.id) !== String(id) || !store?.captureEditScope || !store.updateTrip || !current())
      throw new Error('TRIP_AUTHORITY_UNAVAILABLE');
    var scope = store.captureEditScope(trip), changed = false;
    var admission = store.updateTrip(id, function (row) {
      if (!current() || !identity.current() || !scope.current(row)) throw new Error('AUTH_CONTEXT_CHANGED');
      var draft = { id:row.id, ownerId:row.ownerId, aiNotes:row.aiNotes };
      changed = update(draft);
      if (!changed) return false;
      row.aiNotes = draft.aiNotes;
      return row;
    }, scope.options);
    function finish(saved) {
      if (!current() || !identity.current() || !scope.admitted(saved)) throw new Error('TRIP_SAVE_UNCONFIRMED');
      renderAiNotesArchive();
      return changed;
    }
    return admission && typeof admission.then === 'function' ? admission.then(finish) : finish(admission);
  }

  function mergeContinuation(original, continuation) {
    var first = String(original || '').trim();
    var next = String(continuation || '').trim();
    if (!next || first.indexOf(next) !== -1) return first;
    var maxOverlap = Math.min(800, first.length, next.length);
    for (var length = maxOverlap; length >= 12; length -= 1) {
      if (first.slice(-length) === next.slice(0, length)) return first + next.slice(length);
    }
    return first + '\n\n' + next;
  }

  async function continueResponse(previousAnswer, messages, context, financial) {
    var continuationAnchor = String(previousAnswer || '').slice(-3500);
    var previous={role:'assistant',content:continuationAnchor};
    if (financial) financialReplies.set(previous, true);
    var continuationMessages = (messages || []).concat([
      previous,
      { role: 'user', content: 'התשובה הקודמת נקטעה. המשך בדיוק מהמקום שבו נעצרת, ללא חזרה על כותרות או מידע שכבר נכתב.' }
    ]);
    var result = await requestWithContext(continuationMessages, context);
    var extra = result.answer;
    if (!extra) throw new Error('EMPTY_AI_RESPONSE');
    var answer = { answer: mergeContinuation(previousAnswer, extra), data: result.data || {}, financialContext:result.financialContext };
    if (result.financialContext) continuationScopes.set(answer, continuationScopes.get(result));
    return answer;
  }

  async function requestWithContext(messages, context) {
    var requestGeneration = state.lifecycleGeneration, requestRoute = location.search, requestEpoch = notesRouteEpoch;
    var service = activeCloud(), cloudGeneration = service?.currentIdentityGeneration?.();
    var session = await getSession();
    if (requestGeneration !== state.lifecycleGeneration || requestRoute !== location.search) throw new Error('AI_REQUEST_STALE');
    if (!session || !session.user) throw new Error('NAVO_AUTH_REQUIRED');
    var requestContext = { generation: requestGeneration, routeEpoch: requestEpoch, userId: String(session.user.id), storageKey: conversationStorageKey(session.user.id), route: requestRoute, homeKey: window.TravelMateHomeNavigation ? selectedTripId() || 'general' : null };
    if (!requestIsCurrent(requestContext)) throw new Error('AI_REQUEST_STALE');
    requestContext.service=service;requestContext.cloudGeneration=cloudGeneration;
    var client = await service.getClient();
    if (!requestIsCurrent(requestContext)) throw new Error('AI_REQUEST_STALE');
    var result = await invokeAssistant(client, messages, context, session, requestContext);
    if (!requestIsCurrent(requestContext)) throw new Error('AI_REQUEST_STALE');
    if (result.error) throw result.error;
    var answer = String(result.data && result.data.answer || '').trim();
    if (!answer) throw new Error('EMPTY_AI_RESPONSE');
    var scope = requestContext.financialScope;
    if (scope && !financialReplyCurrent(scope)) throw new Error('AI_REQUEST_STALE');
    var reply = { answer: answer, data: result.data || {}, financialContext:!!scope };
    if (scope) continuationScopes.set(reply, scope);
    return reply;
  }

  function showInlineLogin(content) {
    cancelPendingLogin();
    var row = addMessage('assistant', '<form class="ai-login-card ai-inline-login" data-ai-login><strong>התחברות ל־Mate</strong><p>Mate מוגן בחשבון TravelMate כדי שמפתח ה־AI לא ייחשף בטלפון.</p><input type="email" name="email" autocomplete="email" placeholder="כתובת דוא״ל" aria-label="כתובת דוא״ל להתחברות ל־Mate" required><input type="password" name="password" autocomplete="current-password" placeholder="סיסמת החשבון" aria-label="סיסמת החשבון להתחברות ל־Mate" required><button type="submit">התחברות והמשך</button><small data-ai-login-status></small></form>', { html: true, temporary: true });
    var form = row.querySelector('[data-ai-login]');
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var service = activeCloud();
      var status = form.querySelector('[data-ai-login-status]');
      var button = form.querySelector('button');
      if (!service || !service.signIn) { status.textContent = 'שירות ההתחברות עדיין נטען. נסה שוב בעוד רגע.'; return; }
      button.disabled = true; status.textContent = 'מתחבר…';
      var v2 = service.isAuthV2 && service.isAuthV2(), attempt = v2 ? new AbortController() : null;
      if (v2) { cancelPendingLogin(); loginAttempt = attempt; }
      try {
        var result = await service.signIn(form.elements.email.value.trim(), form.elements.password.value,
          v2 ? { signal: attempt.signal, isCurrent: function () { return loginAttempt === attempt && state.open; } } : undefined);
        if (result.error) throw result.error;
        if (v2) {
          var committed = await service.getSession();
          if (attempt.signal.aborted || loginAttempt !== attempt || !state.open || !committed || !result.data.session || committed.access_token !== result.data.session.access_token) return;
        }
        state.session = result.data && result.data.session;
        form.innerHTML = '<strong>התחברת בהצלחה</strong><p>השאלה הוחזרה לשדה. לחץ על שליחה ו־Mate יענה מיד.</p>';
        ui.input.value = content; autoGrow(); ui.input.focus(); setStatus('מחובר · מוכן לענות');
      } catch (error) {
        if (v2 && (attempt.signal.aborted || loginAttempt !== attempt || !state.open || !document.contains(form))) return;
        status.textContent = 'הדוא״ל או הסיסמה אינם נכונים. אפשר לנסות שוב.';
        button.disabled = false;
      } finally { if (loginAttempt === attempt) loginAttempt = null; }
    });
  }

  function contextualNearbyIntent(content) {
    var helper = window.TravelMateTripContext;
    var tripId = currentTripId();
    if (!tripId || !helper || typeof helper.parseMateNearbyIntent !== 'function') return null;
    var intent = helper.parseMateNearbyIntent(content);
    if (!intent) return null;
    // Explicit local intent stays local even if the destination cannot be admitted.
    var origin = location.search, params = new URLSearchParams(origin), epoch=notesRouteEpoch;
    var store=window.TravelMateTripStore, service=activeCloud(), actor=String(currentAuthUserId() || '');
    var owner=params.get('owner'), generation=service?.currentIdentityGeneration?.();
    var token=mateOpenToken, lifecycle=state.lifecycleGeneration, lease=service?.currentSessionLease?.();
    function current(phase) {
      if (notesPageHidden || lifecycle!==state.lifecycleGeneration || service!==activeCloud() ||
          generation!==service?.currentIdentityGeneration?.() || actor!==String(currentAuthUserId()||'') ||
          store!==window.TravelMateTripStore || helper!==window.TravelMateTripContext ||
          params.getAll('id').length!==1 || params.get('id')!==String(tripId) ||
          params.getAll('owner').length>1 || params.has('invite') || (owner!==null && owner!==actor)) return null;
      if (phase==='origin' && (!state.open || token!==mateOpenToken)) return null;
      if (phase==='places') {
        var target=new URLSearchParams(origin);
        target.set('view','places');
        if (notesRouteEpoch>epoch+1 || target.toString()!==new URLSearchParams(location.search).toString()) return null;
      } else if (origin!==location.search || epoch!==notesRouteEpoch) return null;
      if (actor) {
        var live=service?.currentSessionLease?.();
        if (!lease?.lineage || live?.lineage!==lease.lineage || live.actor!==actor ||
            live.generation!==generation || !(live.expiresAt>Date.now())) return null;
      }
      var trip=store?.getRouteTrip?.(tripId,owner);
      return trip && String(trip.id)===String(tripId) && String(trip.ownerId||'')===actor &&
        !trip.deleted && !trip.deletedAt && !trip.deleted_at && !trip.deletePending ? trip : null;
    }
    return {intent:intent, current:current};
  }

  function waitForNearbyPanel(action) {
    return new Promise(function (resolve, reject) {
      var deadline = Date.now() + 6000;
      function check() {
        var panel = document.querySelector('#places [data-nearby-places]');
        // When the assistant overlay is closing, navigate() queues Places until popstate.
        var current=action.current('places');
        if (!current && !action.current('closing')) { reject(new Error('AI_REQUEST_STALE')); return; }
        if (current && document.body.dataset.tripView==='places' && panel &&
            panel.dataset.nearbyInitialized === 'true' && window.TravelMateNearby) { resolve(panel); return; }
        if (Date.now() >= deadline) { reject(new Error('NEARBY_NOT_READY')); return; }
        setTimeout(check, 30);
      }
      check();
    });
  }

  async function openContextualNearby(action) {
    var features = window.TravelMateFeatures;
    var navigation = window.TravelMateNavigation;
    if (!features || typeof features.load !== 'function' || !navigation || typeof navigation.open !== 'function') throw new Error('NEARBY_NOT_READY');
    if (!action.current('origin')) throw new Error('AI_REQUEST_STALE');
    var loaded = await features.load('places');
    if (loaded === false) throw new Error('NEARBY_NOT_READY');
    if (!action.current('origin') || features!==window.TravelMateFeatures || navigation!==window.TravelMateNavigation)
      throw new Error('AI_REQUEST_STALE');
    navigation.open('places');
    var panel = await waitForNearbyPanel(action), trip=action.current('places');
    if (!trip || !panel || panel.isConnected===false || document.body.dataset.tripView!=='places' ||
        features!==window.TravelMateFeatures || navigation!==window.TravelMateNavigation)
      throw new Error('AI_REQUEST_STALE');
    var detail = { trip: trip, now: new Date(), bufferMinutes: 30, source: 'mate', mood: action.intent.mood || '', categories: Array.isArray(action.intent.categories) ? action.intent.categories.slice() : [], miniRoute: Boolean(action.intent.miniRoute), routeStops: Number(action.intent.routeStops || 0) };
    if (Number.isFinite(action.intent.availableMinutes)) detail.availableMinutes = action.intent.availableMinutes;
    panel.dispatchEvent(new CustomEvent('travelmate:contextual-nearby', { detail: detail }));
  }

  async function sendMessage(forcedText) {
    if (state.busy) return;
    var content = trimText(forcedText || ui.input.value, 4000); if (!content) return;
    var requestGeneration = state.lifecycleGeneration, requestRoute = location.search, requestEpoch = notesRouteEpoch;
    var requestContext = null;
    setOpen(true); ui.input.value = ''; autoGrow();
    var requestPanel = mateOpenToken;
    function stillOpen() {
      return state.open && !notesPageHidden && requestPanel===mateOpenToken &&
        requestGeneration===state.lifecycleGeneration && requestEpoch===notesRouteEpoch && requestRoute===location.search;
    }
    function finishMessage() {
      if (requestGeneration!==state.lifecycleGeneration) return;
      setBusy(false);
      if (stillOpen() && (document.activeElement===ui.input || document.activeElement===document.body)) ui.input.focus();
    }
    state.messages.push({ role: 'user', content: content }); state.messages = state.messages.slice(-16); persistMessages(); addMessage('user', content);
    var nearbyAction = contextualNearbyIntent(content);
    if (nearbyAction) {
      var confirmation = nearbyAction.intent.miniRoute ? 'פותח את Places כדי לבנות מסלול קצר של עד ' + nearbyAction.intent.routeStops + ' תחנות. המיקום יתבקש רק דרך מסך ההסכמה הקיים, ושום מקום לא יישמר או יתווסף לתוכנית אוטומטית.' : 'פותח את Places לחיפוש קרוב. המיקום יתבקש רק דרך מסך ההסכמה הקיים, ושום מקום לא יישמר או יתווסף לתוכנית אוטומטית.';
      state.messages.push({ role: 'assistant', content: confirmation }); state.messages = state.messages.slice(-16); persistMessages();
      addMessage('assistant', confirmation, { responseState: { content: confirmation, question: content } });
      setBusy(true); setStatus('פותח את Places…');
      try {
        await openContextualNearby(nearbyAction);
        if (requestGeneration === state.lifecycleGeneration) setStatus('החיפוש עבר ל־Places');
      } catch (error) {
        if (requestGeneration !== state.lifecycleGeneration || !state.open || requestRoute!==location.search) return;
        if (error.message==='AI_REQUEST_STALE') { setStatus('פרטי הטיול השתנו. יש לפתוח את הטיול מחדש.'); return; }
        addMessage('assistant', 'לא הצלחתי לפתוח את החיפוש הקרוב כרגע. אפשר להמשיך לשאול אותי כרגיל או לפתוח את Places ידנית.');
        setStatus('חיפוש Places אינו זמין כרגע');
      } finally { finishMessage(); }
      return;
    }
    setBusy(true); setStatus('חושב על התשובה…'); var typing = typingRow();
    try {
      var service = activeCloud(), cloudGeneration = service?.currentIdentityGeneration?.();
      var session = await getSession();
      if (!stillOpen()) { typing.remove(); return; }
      if (!session || !session.user) {
        typing.remove(); showInlineLogin(content);
        setStatus('נדרשת התחברות'); return;
      }
      requestContext = { generation: requestGeneration, routeEpoch: requestEpoch, userId: String(session.user.id), storageKey: conversationStorageKey(session.user.id), route: requestRoute, homeKey: window.TravelMateHomeNavigation ? selectedTripId() || 'general' : null };
      if (!requestIsCurrent(requestContext)) { typing.remove(); return; }
      requestContext.service=service;requestContext.cloudGeneration=cloudGeneration;
      requestContext.panelCurrent=stillOpen;
      var client = await service.getClient();
      if (!stillOpen() || !requestIsCurrent(requestContext)) { typing.remove(); return; }
      var result = await invokeAssistant(client, state.messages.slice(-12), null, session, requestContext);
      if (!stillOpen() || !requestIsCurrent(requestContext)) { typing.remove(); return; }
      if (result.error) {
        if (!requestIsCurrent(requestContext)) { typing.remove(); return; }
        throw result.error;
      }
      var answer = String(result.data && result.data.answer || '').trim() || 'לא התקבלה תשובה. נסה לנסח את השאלה מחדש.';
      var assistantMessage = { role: 'assistant', content: answer };
      var scope = requestContext.financialScope;
      if (scope && !financialReplyCurrent(scope)) { typing.remove(); return; }
      if (scope) financialReplies.set(assistantMessage, scope);
      var responseState = { id: 'navo-response-' + Date.now(), content: answer, question: content, data: result.data || {}, messages: state.messages.slice(-12), context: tripContext ? JSON.parse(JSON.stringify(tripContext)) : null, message: assistantMessage };
      typing.remove(); state.messages.push(assistantMessage); state.messages = state.messages.slice(-16); persistMessages(); addMessage('assistant', answer, { responseState: responseState }); retireFinancialReplies(); setStatus('מחובר · ההקשר של הטיול פעיל');
    } catch (error) {
      typing.remove();
      if (!stillOpen() || requestContext && !requestIsCurrent(requestContext)) return;
      if (error?.message==='AI_REQUEST_STALE') { setStatus('יש לבדוק את פרטי הטיול והחיבור לפני שאלה נוספת.'); return; }
      addMessage('assistant', '<div class="ai-login-card ai-error-card">' + escapeText(friendlyError(error)) + '</div>', { html: true, temporary: true }); setStatus('החיבור ל־AI אינו זמין');
    } finally { finishMessage(); }
  }

  function autoGrow() { ui.input.style.height = 'auto'; ui.input.style.height = Math.min(ui.input.scrollHeight, 110) + 'px'; }

  function setupVoice() {
    var voice = window.TravelMateVoice, button = ui.panel.querySelector('[data-ai-voice]');
    ui.status.id = 'mate-voice-status'; button.setAttribute('aria-describedby', 'mate-voice-status');
    var controls = document.createElement('div'); controls.className = 'ai-voice-controls'; controls.dataset.aiVoiceControls = ''; controls.hidden = true;
    controls.innerHTML = '<button type="button" data-voice-pause>השהיה</button><button type="button" data-voice-resume hidden>המשך הקראה</button><button type="button" data-voice-stop>עצירת הקראה</button>';
    ui.form.appendChild(controls);
    var privacy = document.createElement('small'); privacy.className = 'ai-voice-privacy';
    privacy.textContent = 'הכתבה מופעלת רק בלחיצה ועשויה לעבור דרך ספק הדפדפן; אינה מובטחת ללא רשת. הקראה משתמשת רק בקול שהמכשיר מסמן כמקומי. אפשר להמשיך להקליד.';
    ui.form.appendChild(privacy);
    if (!voice) {
      button.disabled = true;
      button.setAttribute('aria-label', 'הכתבה קולית אינה זמינה');
      button.title = 'הכתבה אינה זמינה במכשיר זה; אפשר להמשיך בהקלדה';
      privacy.textContent = 'הכתבה והקראה אינן זמינות במכשיר זה. אפשר להמשיך בהקלדה.';
      return;
    }
    button.addEventListener('click', function () {
      if (voice.getSnapshot().phase === 'listening') voice.stopListening();
      else {
        var dictationGeneration = state.lifecycleGeneration, dictationSent = false;
        voice.startListening({
          onResult: function (text) { if (state.open && !state.busy && dictationGeneration === state.lifecycleGeneration) { ui.input.value = text; autoGrow(); } },
          onComplete: function (text) {
            if (dictationSent || !state.open || state.busy || dictationGeneration !== state.lifecycleGeneration) return;
            var settings = window.TravelMateSettings;
            if (settings && settings.getVoicePreferences().autoSend) {
              dictationSent = true; sendMessage(text);
            } else { ui.input.focus(); }
          }
        });
      }
    });
    controls.querySelector('[data-voice-pause]').addEventListener('click', voice.pause);
    controls.querySelector('[data-voice-resume]').addEventListener('click', voice.resume);
    controls.querySelector('[data-voice-stop]').addEventListener('click', function () { voice.cancel('mate'); ui.input.focus(); });
    voice.subscribe(renderVoiceState);
  }

  var homeTripRoute = null;
  function synchronizeHomeTripContext(force) {
    if (!ui || !window.TravelMateHomeNavigation) return;
    var route = selectedTripId() ? location.search : 'general';
    if (!force && route === homeTripRoute) return;
    tripContext = collectTripContext();
    var nextKey = conversationStorageKey();
    var changed = homeTripRoute !== null && (route !== homeTripRoute || nextKey !== storageKey);
    homeTripRoute = route;
    if (changed) {
      state.lifecycleGeneration += 1; mateOpenToken += 1; handoffLifecycle += 1;
      cancelPendingLogin();
      if (handoffOperation) handoffOperation.navigationChanged();
      setOpen(false, true); setBusy(false);
      ui.input.value = ''; autoGrow();
      if (window.TravelMateVoice) window.TravelMateVoice.cancel('mate');
      storageKey = nextKey; state.messages = [];
      restoreMessages(); renderHistory(); renderAiNotesArchive();
      setStatus('מוכן לעזור בכל שאלה');
    }
    ui.panel.querySelector('[data-ai-context]').textContent = contextLabel();
    renderPrompts();
  }
  function applyAccountContext(event, session) {
    var previousUserId = lifecycleUserId;
    var nextUserId = String((session && session.user && session.user.id) || '');
    state.session = session || null;
    var service = activeCloud(), v2 = service && service.isAuthV2 && service.isAuthV2();
    var identityGeneration = v2 ? service.currentIdentityGeneration() : -1;
    if (previousUserId === nextUserId && (!v2 || mateIdentityGeneration === identityGeneration)) return;
    mateIdentityGeneration = identityGeneration;
    lifecycleUserId = nextUserId;
    state.lifecycleGeneration += 1;
    if (!ui) { renderAiNotesArchive(); return; }
    setBusy(false);
    ui.input.value = ''; autoGrow();
    if (window.TravelMateVoice) window.TravelMateVoice.cancel();
    tripContext = collectTripContext();
    var nextKey = conversationStorageKey(session && session.user ? session.user.id : 'guest');
    if (nextKey === storageKey) { renderHistory(); renderAiNotesArchive(); ui.panel.querySelector('[data-ai-context]').textContent = contextLabel(); renderPrompts(); return; }
    storageKey = nextKey;
    state.messages = [];
    restoreMessages();
    renderHistory();
    renderAiNotesArchive();
    setStatus('מוכן לעזור בכל שאלה');
    window.dispatchEvent(new CustomEvent('travelmate:ai-account-context-changed', { detail: { event: event, userId: session && session.user ? String(session.user.id) : null, generation: state.lifecycleGeneration } }));
  }
  ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','travelmate:local-trips-updated',
    'travelmate:trip-write-forbidden','travelmate:viewchange','popstate','focus','pageshow'].forEach(function (event) {
    window.addEventListener(event, retireFinancialReplies);
  });
  document.addEventListener('visibilitychange', retireFinancialReplies);
  window.addEventListener('travelmate:local-trips-updated', renderAiNotesArchive);
  window.addEventListener('travelmate:local-trips-updated', refreshSavedReplies);
  window.addEventListener('travelmate:trip-synced', refreshSavedReplies);
  ['offline','travelmate:trip-write-forbidden','travelmate:account-context-changed','travelmate:canonical-trip-replaced'].forEach(function(name){
    window.addEventListener(name,retireSharedNotes);
  });
  ['online','focus'].forEach(function(name){window.addEventListener(name,function(){
    var owner=new URLSearchParams(location.search).get('owner');
    if(owner && owner!==String(currentAuthUserId()||''))renderAiNotesArchive();
  })});
  ['travelmate:viewchange', 'travelmate:invite-accepted', 'popstate'].forEach(function (event) {
    window.addEventListener(event, refreshAiNotesRoute);
  });
  window.addEventListener('pagehide', function () {
    notesPageHidden = true;
    notesRouteEpoch += 1;
    renderAiNotesArchive();
  });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    notesPageHidden = false;
    refreshAiNotesRoute();
  });
  window.addEventListener('travelmate:account-context-changed', function (event) {
    var userId = event.detail && event.detail.userId;
    applyAccountContext('ACCOUNT_CHANGED', userId ? { user: { id: userId } } : null);
  });
  function installExistingMateShortcuts(){
    var section=document.createElement('div');
    section.className='ai-quick-prompts';section.hidden=true;
    section.setAttribute('role','group');section.setAttribute('aria-label','קיצורי MATE');
    var pendingReview=null;
    function retireReview(){
      if(!pendingReview)return;
      pendingReview.control.disabled=false;
      pendingReview=null;
    }
    async function requestReview(control,open,unavailable){
      retireReview();
      var request=pendingReview={control:control},token=mateOpenToken,generation=state.lifecycleGeneration;
      function current(){
        return pendingReview===request && token===mateOpenToken && generation===state.lifecycleGeneration && scope();
      }
      control.disabled=true;
      try{
        if(!await open(current) && current())setStatus(unavailable);
      }catch(_){if(current())setStatus('לא ניתן לאמת את התוכנית כרגע.');}
      finally{if(pendingReview===request)retireReview();}
    }
    ui.panel.querySelector('[data-ai-clear]').addEventListener('click',retireReview);
    var actions=[['14-01','בדיקת הצעה ואישור'],['14-03','סגנון דיבור'],['14-04','הגדרות קול']];
    actions.forEach(function(action){
      var control=document.createElement('button');
      control.type='button';control.dataset.mateExistingAction=action[0];control.textContent=action[1];
      control.addEventListener('click',async function(){
        if(!scope() || control.disabled || control.getAttribute('aria-disabled')==='true')return;
        if(action[0]==='14-01')return requestReview(control,
          current=>window.TravelMateSmart28?.openMateProposal(control,ui.panel,current),'הקיצור אינו זמין בהקשר הנוכחי.');
        retireReview();
        control.disabled=true;
        try{
          var opened=await window.TravelMateOverview06?.openMateSettings(action[0]==='14-03'?'68':'38',control,ui.panel);
          if(!opened && scope())setStatus('הקיצור אינו זמין בהקשר הנוכחי.');
        }finally{control.disabled=false;}
      });
      section.append(control);
    });
    const remove=document.createElement('button');
    remove.type='button';remove.textContent='בחירת פעילות להסרה';remove.dataset.mateRemove='';
    remove.addEventListener('click',async event=>{
      if(!event.isTrusted || !scope() || remove.disabled)return;
      return requestReview(remove,current=>window.TravelMateMate30?.selectRemoval(remove,ui.panel,current),
        'אין פעילות גמישה שניתן להסיר בבטחה כרגע.');
    });
    section.append(remove);
    function scope(){
      var admitted=window.TravelMateNext25Source?.snapshot();
      return !ui.panel.hidden && ui.panel.dataset.waveScreen==='14' && admitted?.userId &&
        admitted.userId===admitted.ownerId && admitted.userId===currentAuthUserId();
    }
    function refresh(){
      section.hidden=!scope();section.style.display=section.hidden?'none':'';
      if(section.hidden)retireReview();
      section.firstElementChild.setAttribute('aria-disabled',String(!window.TravelMateSmart28?.hasMateProposal()));
      // The native presenter moves the prompt container into the Screen14 scroll region.
      if(ui.prompts.parentNode && section.previousElementSibling!==ui.prompts)ui.prompts.after(section);
    }
    var observer=new MutationObserver(refresh);
    observer.observe(ui.panel,{attributes:true,attributeFilter:['hidden','data-wave-screen']});
    refresh();
  }
  function activateAssistant() {
    if (window.__travelMateAiAssistantLoaded) return true;
    if (ui) return false;
    tripContext = collectTripContext();
    storageKey = conversationStorageKey();
    ui = createUi();
    installExistingMateShortcuts();
    if (window.TravelMateHomeNavigation) window.TravelMateHomeNavigation.bind(function () { synchronizeHomeTripContext(false); });
    ui.panel.querySelector('[data-ai-context]').textContent = contextLabel();
    renderPrompts();
    restoreMessages();
    renderHistory();
    setupVoice();
    if (activeCloud() && activeCloud().onAuthChange) Promise.resolve(activeCloud().onAuthChange(applyAccountContext)).catch(function () { setStatus('החיבור לחשבון אינו זמין כרגע. אפשר להמשיך להשתמש בכלים המקומיים.'); });
    ui.orb.addEventListener('click', function () { var open = !state.open; if (open && window.TravelMateHomeNavigation) synchronizeHomeTripContext(true); setOpen(open); });
    ui.panel.querySelector('[data-ai-close]').addEventListener('click', function () { setOpen(false); });
    ui.panel.querySelector('[data-ai-clear]').addEventListener('click', function () {
      state.lifecycleGeneration += 1;
      cancelPendingLogin();
      if (window.TravelMateVoice) window.TravelMateVoice.cancel('mate');
      setBusy(false);
      state.messages = [];
      persistMessages();
      renderHistory();
      setStatus('שיחה חדשה');
    });
    window.addEventListener('pagehide', cancelPendingLogin);
    ui.panel.querySelector('[data-ai-privacy]').addEventListener('click', function () { addMessage('assistant', 'אני שולח ל־Google Gemini רק את השאלה, היסטוריית השיחה הקצרה ותקציר הטיול: יעד, תאריכים, פעילויות, מקומות ששמרת, מסגרת התקציב וסיכום הוצאות מצומצם לפי מטבע וקטגוריה. הערות להוצאות, קבלות, מסמכים, סיסמאות, GPS ופרטי הכספת אינם נשלחים. במסלול החינמי Google עשויה להשתמש בתוכן לשיפור מוצריה.'); });
    ui.form.addEventListener('submit', function (event) { event.preventDefault(); sendMessage(); });
    ui.panel.querySelector('.ai-quick-prompts').addEventListener('focusin', function (event) { var button = event.target.closest('button'); if (button) button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }); });
    ui.input.addEventListener('input', autoGrow);
    ui.input.addEventListener('focus', function () { setTimeout(syncVisualViewport, 80); setTimeout(syncVisualViewport, 320); });
    ui.input.addEventListener('blur', function () { setTimeout(syncVisualViewport, 120); });
    ui.input.addEventListener('keydown', function (event) { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); } });
    window.addEventListener('travelmate:ask-ai', function (event) {
      var prompt = trimText(event.detail && event.detail.prompt, 4000);
      var requestedContext = event.detail && event.detail.context;
      if (window.TravelMateHomeNavigation) {
        var homeId = selectedTripId(), requestedId = requestedContext && (requestedContext.id || requestedContext.tripId);
        if (requestedId && String(requestedId) !== String(homeId || '')) return;
        if (!requestedContext || homeId) synchronizeHomeTripContext(true);
        if (homeId) requestedContext = collectTripContext();
      }
      if (requestedContext) {
        if (window.TravelMateVoice) window.TravelMateVoice.cancel('mate');
        tripContext = withoutBudget(requestedContext);
        var nextKey = conversationStorageKey(state.session && state.session.user ? state.session.user.id : undefined);
        if (nextKey !== storageKey) {
          state.lifecycleGeneration += 1; cancelPendingLogin(); setBusy(false);
          storageKey = nextKey;
          state.messages = [];
          restoreMessages();
          renderHistory();
        }
        ui.panel.querySelector('[data-ai-context]').textContent = contextLabel();
        renderPrompts();
      }
      setOpen(true);
      if (prompt) { ui.input.value = prompt; autoGrow(); }
      ui.input.focus();
    });
    if (!window.TravelMateHistory) window.addEventListener('popstate', function () {
      if (state.open && !(history.state && history.state.travelMateOverlay === 'ai')) { setOpen(false, true); }
    });
    document.addEventListener('keydown', function (event) {
      if (!state.open) return;
      if (['14','62'].includes(ui.panel.dataset.waveScreen) && event.target.closest?.('[data-security-dialog],.trip-notification-panel')) return;
      if (event.key === 'Escape') { setOpen(false); return; }
      if (event.key !== 'Tab') return;
      var focusable = [].slice.call(ui.panel.querySelectorAll('button:not([disabled]):not([hidden]),a[href],input:not([disabled]):not([hidden]),select:not([disabled]):not([hidden]),textarea:not([disabled]):not([hidden]),[tabindex]:not([tabindex="-1"])')).filter(function (node) { return node.isConnected && node.tabIndex >= 0 && !node.matches(':disabled') && !node.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') && node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible'; });
      if (!focusable.length) return;
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (!ui.panel.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    });
    document.addEventListener('touchmove', function (event) {
      if (!state.open) return;
      if (['14','62'].includes(ui.panel.dataset.waveScreen) && event.target.closest?.('[data-security-dialog],.trip-notification-panel')) return;
      if (ui.panel.dataset.waveScreen === '62' && event.target.closest?.('.m62-history')) return;
      if (!event.target.closest('.ai-chat, .ai-quick-prompts, .ai-composer textarea, .v121-mate-content')) event.preventDefault();
    }, { passive: false });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncVisualViewport);
      window.visualViewport.addEventListener('scroll', syncVisualViewport);
    } else window.addEventListener('resize', syncVisualViewport);
    syncVisualViewport();
    window.__travelMateAiAssistantLoaded = true;
    window.dispatchEvent(new CustomEvent('travelmate:navo-ready'));
    return true;
  }
  window.TravelMateNavo = {
    activateAssistant: activateAssistant,
    request: requestWithContext,
    friendlyError: friendlyError,
    formatResponse: formatAssistantText,
    responseIncomplete: responseIncomplete,
    continueResponse: continueResponse,
    appendNote: appendAiNote,
    saveNoteForTrip: function (tripId, question, answer, metadata) {
      var generation = state.lifecycleGeneration, originalRoute = location.search;
      return saveTripAnswer(tripId, question, answer, metadata,
        function () { return generation === state.lifecycleGeneration && location.search === originalRoute; });
    },
    openConversation: function (prompt, context) {
      window.TravelMateEvents.emit(window.TravelMateEvents.names.askAi, { prompt: prompt, context: context, source: 'mate-conversation' });
    }
  };
  renderAiNotesArchive();
  if (!window.__travelMateArchiveOnlyLoad) activateAssistant();
})();
