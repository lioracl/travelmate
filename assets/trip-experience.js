(function () {
  'use strict';
  if (!/\/trip\//.test(location.pathname.replace(/\\/g, '/'))) return;
  if (!window.TravelMateLocalTextMemories) {
    window.TravelMateLocalTextMemories = Object.freeze({
      read: readLocalTextMemories, add: addLocalTextMemory, remove: removeLocalTextMemory
    });
  }
  if (document.currentScript?.dataset?.travelmateMemoryOnly === 'true') return;
  var fxOnly = document.currentScript?.dataset?.travelmateFxOnly === 'true';
  if (!window.TravelMateFx) {
    var budgetFlights = new Map(), budgetRetrievals = new Map(), budgetFailures = new Map(), budgetLease = 0;
    window.TravelMateFx = Object.freeze({
      refreshBudget: refreshBudgetRate,
      retireBudget: function () { budgetLease++; }
    });
  }
  if (fxOnly || window.__travelMateTripExperienceLoaded) return;
  window.__travelMateTripExperienceLoaded = true;

  var cloud = window.TravelMateCloud;
  var legacyBudget = !document.querySelector('#budget[data-v121-budget-route]');
  var lifecycleGeneration = 0;
  var experienceBaseline = null;
  var experienceAccountId = String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '');
  var experienceAvailable = true;
  var state = { trip: null, rate: null, rates: {}, ilsRates: { ILS: 1 }, rateDate: '', rateSource: '', rateSourceUrl: '', rateStale: false, fee: 2.5, expenses: [], budgetCategories: [], memories: [], albumUrl: '', localCurrency: 'EUR', secondaryCurrency: 'ILS', budgetUnlimited: false };
  function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }
  function memoryKey(ownerId, tripId) {
    return 'travelmate-experience:' + ownerId + ':' + tripId + ':memories';
  }
  function memoryRows(key) {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(rows)) throw new Error('LOCAL_MEMORY_STATE_INVALID');
    return rows;
  }
  function localTextRow(row) {
    return row?.localTextOnly === true;
  }
  function textMemoryScope(scope) {
    const owner = window.TravelMateNext25Source?.snapshot();
    const cloud = window.TravelMateCloud;
    if (!scope || !owner?.userId || owner.userId !== owner.ownerId || owner.userId !== scope.userId || scope.userId.includes(':') ||
        String(owner.tripId) !== scope.tripId || owner.epoch !== scope.epoch ||
        new URLSearchParams(location.search).get('id') !== scope.tripId ||
        cloud?.currentUserId?.() !== scope.userId || !Number.isSafeInteger(scope.generation) ||
        cloud.currentIdentityGeneration?.() !== scope.generation) return null;
    const trip = window.TravelMateTripStore?.getTrip(scope.tripId,scope.userId);
    return trip && String(trip.id) === scope.tripId && trip.ownerId === scope.userId
      ? memoryKey(scope.userId,scope.tripId) : null;
  }
  function readLocalTextMemories(scope) {
    const key = textMemoryScope(scope);
    if (!key) throw new Error('LOCAL_MEMORY_UNAVAILABLE');
    return memoryRows(key).filter(localTextRow);
  }
  async function changeLocalTextMemory(scope, isCurrent, change) {
    const key = textMemoryScope(scope);
    if (!key || !navigator.locks?.request || !isCurrent()) throw new Error('LOCAL_MEMORY_UNAVAILABLE');
    // This is the existing per-owner memory mirror. Local text never enters TripStore or its sync queue.
    return navigator.locks.request(key, () => {
      if (textMemoryScope(scope) !== key || !isCurrent()) throw new Error('MEMORY_CONTEXT_CHANGED');
      const bytes = JSON.stringify(change(memoryRows(key)));
      localStorage.setItem(key, bytes);
      if (localStorage.getItem(key) !== bytes) throw new Error('LOCAL_MEMORY_SAVE_UNCONFIRMED');
    });
  }
  function addLocalTextMemory(scope, value, isCurrent) {
    const note = typeof value === 'string' ? value.trim() : '';
    if (!note || note.length > 500) return Promise.reject(new Error('INVALID_MEMORY_NOTE'));
    const now = new Date();
    const memory = {id:crypto.randomUUID(), note, date:now.toISOString(), localDate:localDateValue(now),
      attachments:[], localTextOnly:true};
    return changeLocalTextMemory(scope, isCurrent, rows => rows.concat(memory));
  }
  function removeLocalTextMemory(scope, id, isCurrent) {
    return changeLocalTextMemory(scope, isCurrent, rows => {
      const index = rows.findIndex(row => localTextRow(row) && row.id === id);
      if (index < 0 || rows.filter(row => row?.id === id).length !== 1 || !Array.isArray(rows[index].attachments) ||
          rows[index].attachments.length) throw new Error('LOCAL_MEMORY_DELETE_DENIED');
      return rows.filter((row, at) => at !== index);
    });
  }
  function readJson(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); } catch (error) { return fallback; } }
  function writeJson(key, value) {
    if (!experienceAvailable || experienceAccountId !== experienceContext().userId) return false;
    try {
      if (key === storageKey('memories') && Array.isArray(value)) {
        // Use the same lock as Screen 46 so a concurrent mirror refresh cannot overwrite a note.
        const context = experienceContext();
        const canonical = JSON.stringify(value.filter(row => !localTextRow(row)));
        const merge = () => {
          if (!experienceIsCurrent(context) || key !== storageKey('memories')) return;
          const rows = JSON.parse(canonical).concat(memoryRows(key).filter(localTextRow));
          localStorage.setItem(key, JSON.stringify(rows));
        };
        if (navigator.locks?.request) {
          navigator.locks.request(key, merge).catch(() => {});
          return true;
        }
        merge();
        return true;
      }
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) { return false; }
  }
  function experienceContext() { return { generation: lifecycleGeneration, userId: String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || ''), trip: state.trip }; }
  function experienceIsCurrent(context) { return experienceAvailable && context.generation === lifecycleGeneration && state.trip && context.trip && String(context.trip.id) === String(state.trip.id) && String(context.trip.ownerId || '') === String(state.trip.ownerId || '') && context.userId === String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || ''); }
  function assertExperienceCurrent(context) { if (!experienceIsCurrent(context)) throw new Error('AUTH_CONTEXT_CHANGED'); }
  function tripId() { return String(state.trip && state.trip.id || new URLSearchParams(location.search).get('id') || location.pathname); }
  function activeOwnerId() { return String(state.trip && state.trip.ownerId || (window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || ''); }
  function legacyStorageKey(name) { return 'travelmate-experience:' + tripId() + ':' + name; }
  function storageKey(name) { var owner = activeOwnerId() || 'guest'; return name === 'memories' ? memoryKey(owner, tripId()) : 'travelmate-experience:' + owner + ':' + tripId() + ':' + name; }
  function legacyMatchesCanonical(name, value) {
    var fields = { 'budget-unlimited': 'budgetUnlimited', 'secondary-currency': 'secondaryCurrency', expenses: 'expenses', 'budget-categories': 'budgetCategories', memories: 'memories', 'album-url': 'photoAlbumUrl', 'currency-fee': 'currencyFee' };
    var field = fields[name];
    if (!field || !state.trip || !Object.prototype.hasOwnProperty.call(state.trip, field)) return false;
    try { return JSON.stringify(state.trip[field]) === JSON.stringify(value); } catch (error) { return false; }
  }
  function readExperienceJson(name, fallback) {
    var ownedKey = storageKey(name);
    if (localStorage.getItem(ownedKey) !== null) {
      const value = readJson(ownedKey, fallback);
      return name === 'memories' && Array.isArray(value) ? value.filter(row => !localTextRow(row)) : value;
    }
    var owner = activeOwnerId();
    var tripOwner = String(state.trip && state.trip.ownerId || '');
    if (!owner || !tripOwner || owner !== tripOwner) return fallback;
    var migrationKey = 'travelmate-experience-migrated:' + owner + ':' + tripId() + ':' + name;
    if (localStorage.getItem(migrationKey) === '1') return fallback;
    var snapshot = readJson('travelmate-trips-user:' + owner, []);
    var canonicalTrip = Array.isArray(snapshot) ? snapshot.find(function (item) { return item && String(item.id) === tripId() && String(item.ownerId || '') === owner; }) : null;
    if (!canonicalTrip) return fallback;
    var legacyKey = legacyStorageKey(name);
    if (localStorage.getItem(legacyKey) === null) return fallback;
    var value = readJson(legacyKey, fallback);
    if (!legacyMatchesCanonical(name, value)) return fallback;
    try {
      const bytes = JSON.stringify(value);
      const setMigrated = () => {
        localStorage.setItem(ownedKey, bytes);
        localStorage.setItem(migrationKey, '1');
      };
      if (name === 'memories' && navigator.locks?.request) {
        const context = experienceContext();
        navigator.locks.request(ownedKey, () => {
          if (experienceIsCurrent(context) && localStorage.getItem(ownedKey) === null) setMigrated();
        }).catch(() => {});
      } else setMigrated();
    } catch (error) {}
    return value;
  }
  function localDateValue(date) { var value = date || new Date(); return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0'); }
  function selectedReceiptFile(form) { return form.receiptCamera && form.receiptCamera.files[0] || form.receiptFile && form.receiptFile.files[0] || null; }
  function money(value, currency) { return new Intl.NumberFormat('he-IL', { style: 'currency', currency: currency }).format(Number(value || 0)); }
  function currencySymbol(currency) { var part = new Intl.NumberFormat('he-IL', { style: 'currency', currency: currency }).formatToParts(0).find(function (item) { return item.type === 'currency'; }); return part ? part.value : currency; }
  function clean(value) { return String(value || '').replace(/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}]/gu, '').trim(); }
  function countryCurrency(country) {
    return window.TravelMateCurrencyMetadata.legacyLookup(country) || 'EUR';
  }
  function localFromEuros(euros) { return Number(euros || 0) * Number(state.localCurrency === 'EUR' ? 1 : state.rates[state.localCurrency] || 0); }
  function localRateInIls() { var localRate = state.localCurrency === 'EUR' ? 1 : Number(state.rates[state.localCurrency] || 0); return localRate && state.rate ? state.rate / localRate : 0; }
  function experienceBudgetDeclared(trip) {
 if(!trip||trip.budgetUnlimited===true||trip.budgetSpecified===false)return false;
 if(trip.budgetSpecified===true)return typeof trip.budget==='number'&&Number.isFinite(trip.budget)&&trip.budget>=0;
 return Number(trip.budget||0)>0;
}
  function inferBudget() { if (state.trip && state.trip.budgetUnlimited === true) return 0; if (experienceBudgetDeclared(state.trip)) return Number(state.trip.budget); if (state.trip && state.trip.budgetSpecified != null) return 0; var explicit = Number(state.trip && state.trip.budget || String(document.querySelector('[data-budget]') && document.querySelector('[data-budget]').textContent || '').replace(/[^0-9.]/g, '') || 0); if (explicit) return explicit; var text = document.querySelector('.budget-card') && document.querySelector('.budget-card').textContent || document.getElementById('budget') && document.getElementById('budget').textContent || ''; var match = text.match(/מתוך\s*([\d,.]+)\s*€/i) || text.match(/([\d,.]+)\s*€/); return match ? Number(match[1].replace(/,/g, '')) : 0; }
  function toast(message) { var old = document.querySelector('.trip-experience-toast'); if (old) old.remove(); var node = document.createElement('div'); node.className = 'trip-experience-toast'; node.textContent = message; document.body.appendChild(node); setTimeout(function () { node.remove(); }, 2800); }
  function safeExpenses() { return state.expenses.map(function (expense) { var copy = Object.assign({}, expense); delete copy.receiptData; return copy; }); }
  // Inline bytes belong only to the existing owner-scoped local mirror.
  // Canonical metadata and every cloud save continue to use safeExpenses().
  function saveTripData(admitCompletion, receiptOnly, albumUrl, memoriesOnly, budgetWriteCurrent) {
    if (!experienceAvailable || !state.trip || experienceAccountId !== String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '')) return;
    var context = experienceContext(), store = window.TravelMateTripStore;
    function editedTrip() {
      if (memoriesOnly) return Object.assign({}, state.trip, { memories: state.memories.filter(row => !localTextRow(row)) });
      if (albumUrl !== undefined) return Object.assign({}, state.trip, { photoAlbumUrl: albumUrl });
      return Object.assign({}, state.trip, { expenses: safeExpenses(), budgetCategories: state.budgetCategories,
        memories: state.memories.filter(row => !localTextRow(row)), photoAlbumUrl: state.albumUrl, currencyFee: state.fee,
        secondaryCurrency: state.secondaryCurrency, budgetUnlimited: state.budgetUnlimited });
    }
    if (budgetWriteCurrent && !budgetWriteCurrent()) { var retired = new Error('BUDGET_QUOTE_RETIRED'); retired.localWriteOutcome = 'NOT_WRITTEN'; throw retired; }
    var draft = editedTrip(), submitted = JSON.stringify(draft);
    if (!new URLSearchParams(location.search).get('id')) {
      state.trip = draft;
      if (albumUrl !== undefined) { state.albumUrl = albumUrl; return state.trip; }
      writeJson(storageKey('budget-unlimited'), state.budgetUnlimited);
      return state.trip;
    }
    if (!store || !store.saveTripFields || !experienceBaseline) return;
    var binding = store.captureEditScope?.(state.trip);
    var baselineAtSubmit = experienceBaseline;
    function adopt(saved) {
      if (!experienceIsCurrent(context) || experienceBaseline !== baselineAtSubmit || JSON.stringify(editedTrip()) !== submitted ||
          admitCompletion && !admitCompletion() || !saved || String(saved.id) !== String(draft.id) ||
          String(saved.ownerId || '') !== String(draft.ownerId || '') || binding && !binding.admitted(saved)) {
        // Falsy means known refusal to the synchronous receipt owner. A write with
        // an unverified outcome must keep its cleanup intent protected instead.
        if (receiptOnly) throw new Error('RECEIPT_CANONICAL_SAVE_UNCONFIRMED');
        return;
      }
      state.trip = JSON.parse(JSON.stringify(saved));
      experienceBaseline = JSON.parse(JSON.stringify(saved));
      if (memoriesOnly) { state.memories = saved.memories || []; return state.trip; }
      if (albumUrl !== undefined) { state.albumUrl = saved.photoAlbumUrl || ''; return state.trip; }
      state.expenses = state.expenses.some(function (expense) { return expense.receiptData; }) ? localReceiptExpenses(saved.expenses || [], state.expenses) : saved.expenses || [];
      state.budgetCategories = saved.budgetCategories || state.budgetCategories;
      state.memories = saved.memories || []; state.albumUrl = saved.photoAlbumUrl || '';
      state.fee = saved.currencyFee == null ? state.fee : saved.currencyFee; state.secondaryCurrency = saved.secondaryCurrency || state.secondaryCurrency; state.budgetUnlimited = saved.budgetUnlimited === true;
      writeJson(storageKey('budget-unlimited'), state.budgetUnlimited);
      return state.trip;
    }
    if (receiptOnly && window.TravelMateCloud?.editTripFields) {
      if (!binding) throw new Error('RECEIPT_AUTHORITY_UNAVAILABLE');
      // The owned Budget service stays owner-only. The legacy shared editor may
      // change expense metadata through the existing verified member-write API.
      var committed = draft.ownerId === binding.options.userId
        ? store.commitOwnedExpenses(draft, baselineAtSubmit, binding.options)
        : store.saveTripFields(draft, baselineAtSubmit, ['expenses'], binding.options);
      return committed && typeof committed.then === 'function' ? committed.then(adopt) : adopt(committed);
    }
    var fields = budgetWriteCurrent ? ['budget','budgetFx','budgetUnlimited','budgetSpecified'] : memoriesOnly ? ['memories'] : albumUrl !== undefined ? ['photoAlbumUrl'] : ['expenses', 'budgetCategories', 'memories', 'photoAlbumUrl', 'currencyFee', 'secondaryCurrency', 'budgetUnlimited', 'budgetSpecified', 'budget', 'budgetFx'];
    var saveOptions = binding?.options || {userId:experienceAccountId};
    if (budgetWriteCurrent) saveOptions = Object.assign({}, saveOptions, {budgetWriteCurrent:budgetWriteCurrent});
    var saved = store.saveTripFields(draft, experienceBaseline, fields, saveOptions);
    return saved && typeof saved.then === 'function' ? saved.then(adopt) : adopt(saved);
  }

  async function admitExperienceEdit(albumUrl) {
    var context = experienceContext();
    try {
      if (await saveTripData(null, false, albumUrl)) return experienceIsCurrent(context);
    } catch (error) {
      if (!experienceIsCurrent(context)) return false;
    }
    if (experienceIsCurrent(context)) toast('השמירה לא אושרה. אפשר לבדוק את העריכה לפני ניסיון נוסף.');
    return false;
  }

  var pendingAlbumEdit = null;
  async function saveAlbumLink(url) {
    var context = experienceContext();
    if (!experienceIsCurrent(context) || (pendingAlbumEdit && experienceIsCurrent(pendingAlbumEdit))) return false;
    pendingAlbumEdit = context;
    try {
      if (!await admitExperienceEdit(url) || !experienceIsCurrent(context)) return false;
      writeJson(storageKey('album-url'), state.albumUrl);
      renderAlbumActions();
      renderSummary();
      return true;
    } finally {
      if (pendingAlbumEdit === context) pendingAlbumEdit = null;
    }
  }

  // The receipt service owns construction of expense-scoped storage paths.
  var receiptService = window.TravelMateExpenseService?.create({
    state: state, cloud: cloud, experienceContext: experienceContext, experienceIsCurrent: experienceIsCurrent,
    tripId: tripId, activeOwnerId: activeOwnerId, storageKey: storageKey, saveTripData: function () { return saveTripData(null, true); },
    adoptTrip: function (trip) { experienceBaseline = JSON.parse(JSON.stringify(trip)); },
    writeJson: writeJson, renderExpenseList: renderExpenseList
  });
  var { privateStorageAccess, receiptBlob, persistReceiptRemoval,
    migrateInlineReceipts, syncPendingReceipts, flushReceiptCleanup } = receiptService || {};
  function localReceiptExpenses(expenses, previous) {
    return receiptService ? receiptService.localReceiptExpenses(expenses, previous) : expenses;
  }

  function setupCollapsibleSections() {
    document.querySelectorAll('.tm-collapse-button').forEach(function (button) { button.remove(); });
    document.querySelectorAll('.tm-collapsible,.tm-collapsed').forEach(function (section) {
      section.classList.remove('tm-collapsible', 'tm-collapsed');
      delete section.dataset.collapsibleReady;
    });
    return;
    document.querySelectorAll('.content > .section[id]').forEach(function (section) {
      if (section.classList.contains('hero') || section.dataset.collapsibleReady) return;
      var head = section.querySelector(':scope > .section-head'); if (!head) return;
      section.dataset.collapsibleReady = 'true'; section.classList.add('tm-collapsible');
      var button = document.createElement('button'); button.type = 'button'; button.className = 'tm-collapse-button'; button.innerHTML = '<i class="fa-solid fa-chevron-up"></i><span>סגור אזור</span>'; button.setAttribute('aria-controls', section.id);
      var key = storageKey('collapsed:' + section.id);
      function setCollapsed(collapsed) { section.classList.toggle('tm-collapsed', collapsed); button.setAttribute('aria-expanded', String(!collapsed)); button.querySelector('span').textContent = collapsed ? 'פתח אזור' : 'סגור אזור'; writeJson(key, collapsed); }
      button.onclick = function () { setCollapsed(!section.classList.contains('tm-collapsed')); }; head.appendChild(button); setCollapsed(readJson(key, false));
    });
    expandHashSection();
  }
  function expandHashSection() { var target = location.hash && document.querySelector(location.hash); if (!target || !target.classList.contains('tm-collapsed')) return; target.classList.remove('tm-collapsed'); var button = target.querySelector('.tm-collapse-button'); if (button) { button.setAttribute('aria-expanded', 'true'); button.querySelector('span').textContent = 'סגור אזור'; } writeJson(storageKey('collapsed:' + target.id), false); }
  window.addEventListener('hashchange', expandHashSection);

  async function fetchRateJson(url, timeout) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeout || 6000) : null;
    try {
      var response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller ? controller.signal : undefined });
      if (!response.ok) throw new Error('rate-http-' + response.status);
      return await response.json();
    } finally { if (timer) clearTimeout(timer); }
  }
  function applyCachedRates(cached, stale) {
    state.rates = cached?.rates || {};
    state.ilsRates = { ILS: 1 };
    state.rate = cached?.rates.ILS ?? null;
    state.rateDate = cached?.date || '';
    state.rateSource = cached?.source || '';
    var trustedLinks = ['https://www.exchangerate-api.com/docs/free','https://www.exchangerate-api.com/','https://frankfurter.dev/'];
    state.rateSourceUrl = trustedLinks.includes(cached?.sourceUrl) ? cached.sourceUrl : '';
    state.rateRetrievedAt = cached?.savedAt ?? null;
    state.rateStale = Boolean(cached && stale);
    state.rateEstimated = Boolean(cached && (stale || Date.now() - cached.savedAt >= 43200000 ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)));
    state.rateUnavailable = !cached;
  }
  async function loadRate() {
    if (typeof legacyBudget !== 'undefined' && !legacyBudget && document.body?.dataset.tripView === 'budget') {
      return window.TravelMateFx.refreshBudget();
    }
    return loadCanonicalRate(null);
  }
  async function loadCanonicalRate(consumer) {
    var scope = consumer ? consumer.scope : state.trip, code = consumer ? consumer.code : state.localCurrency;
    var route = typeof location === 'undefined' ? null : location.href;
    var running = consumer ? budgetFlights.get(code) : state.rateRequest;
    if (running && running.scope === scope) {
      if (!consumer?.reconnected || running.reconnected) return running.promise;
      // A reconnect may arrive before an interrupted request reports failure.
      // Coalesce those signals and never retry a failed cache write or lock.
      if (!running.recovery) running.recovery = running.promise.then(function () {
        if (running.providersFailed && consumer.current() && (typeof navigator === 'undefined' || navigator.onLine !== false))
          return loadCanonicalRate(consumer);
      });
      return running.recovery;
    }
    if (consumer && running) {
      // Retired requests cannot publish. Wait for their transport before using the same currency again.
      await running.promise;
      if (consumer.current()) return loadCanonicalRate(consumer);
      return;
    }
    function stillCurrent() {
      if (consumer) return consumer.current();
      return state.trip === scope && state.localCurrency === code && (route === null || location.href === route) &&
        (typeof experienceAvailable === 'undefined' || (experienceAvailable && experienceAccountId === experienceContext().userId));
    }
    function present(q, estimated) {
      if (!stillCurrent()) return;
      if (consumer) return;
      applyCachedRates(q, q && rateIsStale(ratePublishedAt(q.date), Date.now()));
      if (q && estimated) state.rateEstimated = true;
      renderCurrency(!q);
      renderCurrencyConverter();
    }
    var cacheKey = 'travelmate-eur-rates:' + code;
    var cached = readJson(cacheKey, null);
    if (!validQuote(cached, Date.now(), code)) cached = null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return present(cached, true);
    if (cached && Date.now() - cached.savedAt < 43200000 && !rateIsStale(ratePublishedAt(cached.date), Date.now())) {
      return present(cached, false);
    }
    // A recent retrieval can contain an old publication. Keep request throttling and freshness separate.
    var previousRetrieval = consumer ? budgetRetrievals.get(code) : state.rateRetrievedAt;
    if (cached && Date.now() - cached.savedAt < 43200000 && previousRetrieval === cached.savedAt && !consumer?.reconnected) {
      return present(cached, true);
    }
    var failed = consumer && budgetFailures.get(code);
    if (failed && failed.scope === scope && !consumer.reconnected && Date.now() < failed.retryAt) return;
    var request = { scope:scope, reconnected:consumer?.reconnected };
    request.promise = refresh();
    if (consumer) budgetFlights.set(code, request);
    else state.rateRequest = request;
    try { await request.promise; }
    finally {
      if (consumer) budgetFlights.delete(code);
      else if (state.rateRequest === request) state.rateRequest = null;
    }
    async function refresh() {
      var symbols = ['ILS','USD','GBP','JPY','CHF','CZK','PLN','HUF','RON','CAD','AUD','NZD','DKK','SEK','NOK','TRY','CNY','KRW','INR','THB','MXN','BRL','ZAR',code].filter(function (item, index, list) { return item !== 'EUR' && list.indexOf(item) === index; }).join(',');
      var providers = [
        ['https://open.er-api.com/v6/latest/EUR','ExchangeRate-API','https://www.exchangerate-api.com/docs/free'],
        ['https://api.exchangerate-api.com/v4/latest/EUR','ExchangeRate-API','https://www.exchangerate-api.com/'],
        ['https://api.frankfurter.dev/v1/latest?base=EUR&symbols=' + encodeURIComponent(symbols),'ECB דרך Frankfurter','https://frankfurter.dev/']
      ];
      var best = cached, fetched = false;
      for (var [url, source, sourceUrl] of providers) {
        if (!stillCurrent()) return;
        if (consumer && typeof navigator !== 'undefined' && navigator.onLine === false) break;
        try {
          var data = await fetchRateJson(url, 6500);
          var openEndpoint = url.includes('open.er-api.com');
          if (openEndpoint && data.result !== 'success') continue;
          var base = openEndpoint ? data.base_code : data.base;
          var publication = openEndpoint ? data.time_last_update_utc : data.date;
          var q = { base:base, rate:data.rates?.ILS, rates:data.rates, date:publication, source:source, sourceUrl:sourceUrl, savedAt:Date.now() };
          if (base !== 'EUR' || !validQuote(q, q.savedAt, code) ||
              (openEndpoint && data.time_last_update_unix != null &&
                data.time_last_update_unix * 1000 !== ratePublishedAt(publication))) continue;
          if (!best || ratePublishedAt(q.date) >= ratePublishedAt(best.date)) { best = q; fetched = true; }
          if (!rateIsStale(ratePublishedAt(best.date), q.savedAt)) break;
        } catch (error) { /* Try the next existing provider. */ }
      }
      // Serialize only the final cache decision, never the network call or an account write.
      if (fetched && typeof navigator !== 'undefined' && navigator.locks?.request) {
        try { return await navigator.locks.request(cacheKey, {mode:'exclusive'}, commitQuote); }
        catch (error) { return; } // No second write if the shared lock failed.
      }
      commitQuote();
      function commitQuote() {
        if (!stillCurrent()) return;
        // A second presenter or tab may have refreshed the same currency while transport was pending.
        var latest = readJson(cacheKey, null), now = Date.now();
        if (validQuote(latest, now, code) && (!best ||
            ratePublishedAt(latest.date) > ratePublishedAt(best.date) ||
            (ratePublishedAt(latest.date) === ratePublishedAt(best.date) && now - latest.savedAt < 43200000 &&
              (!cached || latest.savedAt > cached.savedAt)))) {
          return present(latest, now - latest.savedAt >= 43200000);
        }
        if (consumer) {
          if (fetched) budgetFailures.delete(code);
          else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            request.providersFailed = true;
            budgetFailures.set(code, {scope:scope, retryAt:Date.now()+30000});
          }
          if (best && (fetched || typeof navigator === 'undefined' || navigator.onLine !== false)) {
            budgetRetrievals.set(code, best.savedAt);
          }
        }
        if (fetched && (consumer ? consumer.save(cacheKey, best) : writeJson(cacheKey, best))) {
          window.dispatchEvent(new Event('travelmate:currency-rates-updated'));
        }
        present(best, !fetched);
      }
    }
  }
  function ratePublishedAt(date) {
    if (typeof date !== 'string') return NaN;
    var ms = Date.parse(date);
    if (!Number.isFinite(ms)) return NaN;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return new Date(ms).toISOString().slice(0, 10) === date ? ms : NaN;
    var utc = new Date(ms).toUTCString();
    return date === utc || date === utc.replace(/ GMT$/, ' +0000') || date === new Date(ms).toISOString() ? ms : NaN;
  }
  function rateIsStale(publishedAt, now) {
    return Math.floor(now / 86400000) - Math.floor(publishedAt / 86400000) > 7;
  }
  function validQuote(q, now, code) {
    var published = ratePublishedAt(q?.date);
    return q && (q.base == null || q.base === 'EUR') && Number.isFinite(q.savedAt) && q.savedAt <= now &&
      Number.isFinite(published) && published <= q.savedAt && typeof q.source === 'string' && q.source.trim() &&
      q.rates && typeof q.rates === 'object' && !Array.isArray(q.rates) && Object.hasOwn(q.rates, 'ILS') &&
      (!Object.hasOwn(q.rates, 'EUR') || q.rates.EUR === 1) &&
      (code === 'EUR' || Object.hasOwn(q.rates, code)) &&
      Object.entries(q.rates).every(([code, value]) => /^[A-Z]{3}$/.test(code) && Number.isFinite(value) && value > 0);
  }
  function refreshBudgetRate(reconnected) {
    var reader = window.TravelMateBudgetRead;
    var scope = reader?.context();
    if (document.body?.dataset.tripView !== 'budget' || !scope) { budgetLease++; return; }
    var snapshot = reader.snapshot();
    var code = snapshot?.localCurrency || snapshot?.currency;
    if (!/^[A-Z]{3}$/.test(code || '')) return;
    var route = location.pathname + location.search, lease = budgetLease;
    function current() {
      if (lease !== budgetLease || reader !== window.TravelMateBudgetRead || document.body?.dataset.tripView !== 'budget' ||
          route !== location.pathname + location.search || !reader.same(scope, reader.context())) return false;
      // Identity belongs to the route context. A presentation may contain only a currency.
      var live = reader.snapshot(), latest = reader.context();
      return reader.same(scope, latest) && (latest.authority == null || latest.authority === 'available') &&
        (live?.localCurrency || live?.currency) === code;
    }
    return loadCanonicalRate({
      scope: JSON.stringify([lease, scope.ownerId, scope.userId, scope.tripId, scope.epoch, scope.generation, route, code]),
      code: code,
      reconnected: reconnected === true,
      current: current,
      // commitQuote verifies this lease before its final cache comparison.
      save: function (key, quote) {
        try { localStorage.setItem(key, JSON.stringify(quote)); return true; }
        catch (error) { return false; }
      }
    });
  }

  function positiveFxRate(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return 0;
    var rate = Number(value);
    return Number.isFinite(rate) && rate > 0 ? rate : 0;
  }
  function currencyRateInIls(code) {
    if (code === 'ILS') return 1;
    if (Object.hasOwn(state.ilsRates, code)) return positiveFxRate(state.ilsRates[code]);
    var base = positiveFxRate(state.rate);
    if (code === 'EUR') return base;
    var currencyRate = positiveFxRate(state.rates[code]);
    return currencyRate ? positiveFxRate(base / currencyRate) : 0;
  }
  function convertCurrency(amount, from, to) { if (from === to) return Number(amount || 0); var fromRate = currencyRateInIls(from); var toRate = currencyRateInIls(to); return fromRate && toRate ? Number(amount || 0) * fromRate / toRate : 0; }
  function currencyConversionReady(from, to) { return from === to || Boolean(currencyRateInIls(from) && currencyRateInIls(to)); }
  function secondaryMoneyFromEuros(euros) {
    var converted = convertCurrency(Number(euros || 0), 'EUR', state.secondaryCurrency);
    return currencyConversionReady('EUR', state.secondaryCurrency) && Number.isFinite(converted) &&
      Number.isFinite(euros) && state.secondaryCurrency !== state.localCurrency ? '<small class="budget-secondary-amount">≈ ' + money(converted, state.secondaryCurrency) + '</small>' : '';
  }
  function shekels(euros) { return Number(euros || 0) * Number(state.rate || 0) * (1 + state.fee / 100); }
  function referenceShekels(euros) { return Number(euros || 0) * Number(state.rate || 0); }
  function renderBudgetCategoryIls() {
    document.querySelectorAll('#budget [data-expenses] .expense').forEach(function (row) {
      var euroNode = row.querySelector('div span');
      if (!euroNode) return;
      if (!row.dataset.euroAmount) {
        var match = euroNode.textContent.match(/[\d,.]+/);
        row.dataset.euroAmount = match ? String(Number(match[0].replace(/,/g, ''))) : '0';
      }
      if (state.localCurrency !== 'EUR' && state.rates[state.localCurrency]) euroNode.textContent = money(localFromEuros(row.dataset.euroAmount), state.localCurrency);
      var insight = row.querySelector('[data-category-ils]');
      if (!insight) {
        insight = document.createElement('small');
        insight.dataset.categoryIls = '';
        insight.className = 'budget-category-ils';
        euroNode.insertAdjacentElement('afterend', insight);
      }
      insight.textContent = state.rate ? 'כ־' + money(referenceShekels(row.dataset.euroAmount), 'ILS') + ' לפי השער היציג' : 'מעדכן סכום בשקלים…';
    });
  }
  function renderLocalBudgetTotals() {
    if (!legacyBudget) return;
    document.querySelectorAll('[data-budget]').forEach(function (node) {
      if (!node.dataset.euroAmount) {
        var raw = Number(String(node.textContent || '').replace(/[^0-9.]/g, ''));
        node.dataset.euroAmount = String(raw || Number(state.trip && state.trip.budget || 0));
      }
      var parent = node.parentElement;
      if (state.budgetUnlimited) {
        node.textContent = '\u05dc\u05dc\u05d0 \u05d4\u05d2\u05d1\u05dc\u05d4';
        if (parent) {
          parent.classList.add('is-unlimited-budget');
          if (parent.firstChild && parent.firstChild.nodeType === 3) parent.firstChild.nodeValue = '';
        }
        return;
      }
      if (parent) parent.classList.remove('is-unlimited-budget');
      var localAmount = state.localCurrency === 'EUR' ? Number(node.dataset.euroAmount) : localFromEuros(node.dataset.euroAmount);
      if (pendingLocalConversion(Number(node.dataset.euroAmount))) {
        node.textContent = 'ממתין לשער';
        if (parent && parent.firstChild?.nodeType === 3) parent.firstChild.nodeValue = '';
        return;
      }
      node.textContent = Math.round(localAmount).toLocaleString('he-IL');
      if (parent && parent.firstChild && parent.firstChild.nodeType === 3) parent.firstChild.nodeValue = currencySymbol(state.localCurrency);
    });
  }
  function formatRateDate(value) {
    if (!value) return 'עדכון אחרון';
    var parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) return String(value).slice(0, 10);
    try { return new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(parsed)); }
    catch (error) { return new Date(parsed).toISOString().slice(0, 10); }
  }
  function renderCurrency(failed) {
    if (!legacyBudget) return;
    document.querySelectorAll('[data-currency-insight]').forEach(function (host) {
      var amount = Number(host.dataset.euros || 0);
      var unlimitedBudget = state.budgetUnlimited && Boolean(host.closest('#budget, .budget-card'));
      if (unlimitedBudget) amount = state.expenses.reduce(function (sum, expense) { return sum + expenseInEuros(expense); }, 0);
      var localAmount = state.localCurrency === 'EUR' ? amount : localFromEuros(amount);
      var localRate = localRateInIls();
      host.innerHTML = state.rate && !pendingLocalConversion(amount) && !(unlimitedBudget && pendingExpenseConversions()) ? '<div><span><b>' + money(localAmount, state.localCurrency) + '</b> · כ־' + money(shekels(amount), 'ILS') + ' כולל עמלת המרה של ' + state.fee.toLocaleString('he-IL') + '%</span><small>המטבע המקומי: ' + state.localCurrency + ' · ' + (localRate ? money(1, state.localCurrency) + ' = ₪' + localRate.toFixed(4) + ' · ' : '') + (state.rateStale ? 'אומדן ישן מ־7 ימים · ' : state.rateEstimated ? 'אומדן משער שמור · ' : '') + escapeHtml(formatRateDate(state.rateDate)) + ' · <a href="' + escapeHtml(state.rateSourceUrl || 'https://frankfurter.dev/') + '" target="_blank" rel="noopener">' + escapeHtml(state.rateSource || 'מקור שערי המטבע') + '</a></small></div><button type="button" data-fee-edit>שינוי עמלה</button>' : '<div><span>' + (failed ? 'לא ניתן לעדכן את שער המטבע כרגע' : 'מעדכן את שער המטבע המקומי…') + '</span><small>התקציב המקורי נשמר בבטחה עד לעדכון השער</small></div>';
      if (unlimitedBudget && host.querySelector('div>span')) host.querySelector('div>span').innerHTML = '<b>ללא הגבלה</b> · מעקב הוצאות פעיל';
      var button = host.querySelector('[data-fee-edit]'); if (button) button.onclick = editFee;
    }); renderLocalBudgetTotals(); updateTotalBudgetEditor(); renderBudgetCategoryIls(); renderExpenseList();
  }
  async function editFee() { var value = prompt('מה עמלת ההמרה של הכרטיס שלך באחוזים?', String(state.fee)); if (value === null) return; var fee = Number(String(value).replace(',', '.')); if (!Number.isFinite(fee) || fee < 0 || fee > 20) return toast('יש להזין עמלה בין 0% ל־20%.'); state.fee = fee; if (!await admitExperienceEdit()) return; writeJson(storageKey('currency-fee'), fee); renderCurrency(); }
  function injectCurrencyCards() {
    var budget = inferBudget(); if (state.trip.budget == null && state.trip.budgetSpecified == null && state.trip.budgetUnlimited !== true) state.trip.budget = budget;
    document.querySelectorAll('.budget-card:not(.overview-status-card)').forEach(function (card) { if (card.querySelector('[data-currency-insight]')) return; var cardText = card.textContent || ''; var amountMatch = cardText.match(/€\s*([\d,.]+)/) || cardText.match(/([\d,.]+)\s*€/); var cardAmount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : budget; var host = document.createElement('div'); host.className = 'currency-insight compact'; host.dataset.currencyInsight = ''; host.dataset.euros = String(cardAmount); card.appendChild(host); });
    var section = document.getElementById('budget'); if (section && !section.querySelector(':scope > [data-currency-insight]')) { var host = document.createElement('div'); host.className = 'currency-insight'; host.dataset.currencyInsight = ''; host.dataset.euros = String(budget); var head = section.querySelector('.section-head'); if (head) head.insertAdjacentElement('afterend', host); else section.prepend(host); } renderCurrency(); createTotalBudgetEditor();
  }

  function budgetEditorEuros(localValue) {
    if (typeof localValue !== 'number' && (typeof localValue !== 'string' || !localValue.trim())) return null;
    var amount = Number(localValue);
    if (!Number.isFinite(amount) || amount < 0) return null;
    if (state.localCurrency === 'EUR' || amount === 0) return amount;
    var rawRate = state.rates?.[state.localCurrency];
    if (typeof rawRate !== 'number' && (typeof rawRate !== 'string' || !rawRate.trim())) return null;
    var rate = Number(rawRate);
    var quotedAt = typeof state.rateDate === 'string' ? Date.parse(state.rateDate) : NaN;
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(quotedAt) || quotedAt > Date.now() ||
        Math.floor(Date.now() / 86400000) - Math.floor(quotedAt / 86400000) > 7 ||
        !Number.isFinite(state.rateRetrievedAt) || state.rateRetrievedAt > Date.now() || Date.now() - state.rateRetrievedAt >= 43200000 ||
        state.rateEstimated || (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        typeof state.rateSource !== 'string' || !state.rateSource.trim()) return null;
    var euros = amount / rate;
    return Number.isFinite(euros) ? euros : null;
  }
  function budgetQuoteCurrent(fx, euros) {
    if (!fx || state.localCurrency !== fx.enteredCurrency ||
        budgetEditorEuros(fx.enteredAmount) !== euros) return false;
    if (fx.enteredCurrency === 'EUR' || fx.enteredAmount === 0) return true;
    return Number(state.rates[fx.enteredCurrency]) === fx.eurToEnteredCurrencyRate &&
      state.rateDate === fx.rateDate && state.rateRetrievedAt === fx.retrievedAt &&
      state.rateSource === fx.source && (state.rateSourceUrl || null) === fx.sourceUrl;
  }
  function budgetEditorDisplay(euros) {
    if (typeof euros !== 'number' || !Number.isFinite(euros) || euros < 0) return '';
    if (state.localCurrency === 'EUR' || euros === 0) return euros;
    var rawRate = state.rates?.[state.localCurrency];
    if (typeof rawRate !== 'number' && (typeof rawRate !== 'string' || !rawRate.trim())) return '';
    var rate = Number(rawRate), value = euros * rate;
    // Never prefill a local amount with an EUR fallback or an unusable quote.
    return rate > 0 && Number.isFinite(value) && value > 0 && budgetEditorEuros(value) !== null ? value : '';
  }

  function createTotalBudgetEditor() {
    var section = document.getElementById('budget'); var hero = section && section.querySelector('.budget-hero');
    if (!hero || hero.querySelector('[data-total-budget-form]')) return;
    var form = document.createElement('form'); form.className = 'total-budget-editor'; form.dataset.totalBudgetForm = '';
    form.innerHTML = '<label><span>עריכת התקציב הכולל</span><div><b>' + escapeHtml(state.localCurrency) + '</b><input name="total" type="number" min="0" step="any" inputmode="decimal" required><button type="submit"><i class="fa-solid fa-check"></i> שמירה</button></div><small>התקציב הוא מסגרת בלבד. הגרפים יישארו ריקים עד שתזין הוצאה בפועל.</small></label>';
    var modePicker = document.createElement('fieldset'); modePicker.className = 'budget-limit-mode';
    modePicker.innerHTML = '<legend>\u05e1\u05d5\u05d2 \u05d4\u05ea\u05e7\u05e6\u05d9\u05d1</legend><label><input type="radio" name="budgetMode" value="limited"><span><i class="fa-solid fa-wallet"></i><b>\u05ea\u05e7\u05e6\u05d9\u05d1 \u05de\u05d5\u05d2\u05d3\u05e8</b><small>\u05de\u05e2\u05e7\u05d1 \u05d0\u05d7\u05e8 \u05d1\u05d9\u05e6\u05d5\u05e2 \u05de\u05d5\u05dc \u05e1\u05db\u05d5\u05dd \u05d9\u05e2\u05d3</small></span></label><label><input type="radio" name="budgetMode" value="unlimited"><span><i class="fa-solid fa-infinity"></i><b>\u05dc\u05dc\u05d0 \u05d4\u05d2\u05d1\u05dc\u05d4</b><small>\u05d4\u05e1\u05db\u05d5\u05dd \u05d4\u05de\u05e6\u05d8\u05d1\u05e8 \u05e2\u05d5\u05dc\u05d4 \u05e2\u05dd \u05db\u05dc \u05d4\u05d5\u05e6\u05d0\u05d4</small></span></label>';
    form.prepend(modePicker);
    var euros = experienceBudgetDeclared(state.trip) ? Number(state.trip.budget) : Number(state.trip.budget || inferBudget()); form.total.value = budgetEditorDisplay(euros);
    var settingsToggle = document.createElement('button'); settingsToggle.type = 'button'; settingsToggle.className = 'budget-settings-toggle'; settingsToggle.innerHTML = '<i class="fa-solid fa-sliders"></i><span>הגדרות תקציב</span><i class="fa-solid fa-chevron-down"></i>';
    var compactBudget = Boolean(window.matchMedia && window.matchMedia('(max-width:620px)').matches); form.hidden = compactBudget; settingsToggle.hidden = !compactBudget; settingsToggle.setAttribute('aria-expanded', String(!compactBudget)); settingsToggle.onclick = function () { form.hidden = !form.hidden; settingsToggle.setAttribute('aria-expanded', String(!form.hidden)); settingsToggle.classList.toggle('open', !form.hidden); if (!form.hidden) form.querySelector('input:not([type="radio"])').focus(); };
    hero.append(settingsToggle, form);
    function applyBudgetMode() { var unlimited = form.elements.budgetMode.value === 'unlimited'; form.classList.toggle('is-unlimited', unlimited); form.total.disabled = unlimited; form.total.required = !unlimited; }
    form.elements.budgetMode.value = state.budgetUnlimited ? 'unlimited' : 'limited'; applyBudgetMode();
    form.addEventListener('change', function (event) { if (event.target.name === 'budgetMode') applyBudgetMode(); });
    form.onsubmit = function (event) {
      event.preventDefault();
      if (form.budgetPending || !experienceAvailable || !state.trip || experienceAccountId !== String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '')) return;
      var saveIdentity = JSON.stringify([experienceAccountId, state.trip.ownerId || '', String(state.trip.id || '')]);
      var uncertainMessage = 'לא ניתן לאשר שהתקציב נשמר. השליחה החוזרת נעצרה כדי לא לשנות שמירה שתוצאתה אינה ודאית.';
      if (form.budgetUncertainSaves && form.budgetUncertainSaves.has(saveIdentity)) { toast(uncertainMessage); return; }
      var editingTrip = state.trip, editingAccount = experienceAccountId, priorUnlimited = state.budgetUnlimited;
      var editingGeneration = lifecycleGeneration, editingRoute = location.pathname + location.search;
      function currentBudgetContext() {
        return experienceAvailable && lifecycleGeneration === editingGeneration && experienceAccountId === editingAccount &&
          location.pathname + location.search === editingRoute && state.trip &&
          String(state.trip.id) === String(editingTrip.id) && String(state.trip.ownerId || '') === String(editingTrip.ownerId || '') &&
          editingAccount === String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '');
      }
      var priorBudget = {};
      ['budget', 'budgetSpecified', 'budgetFx'].forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(editingTrip, key)) priorBudget[key] = editingTrip[key];
      });
      function restoreUnconfirmedBudget() {
        if (!currentBudgetContext() || state.trip !== editingTrip) return;
        ['budget', 'budgetSpecified', 'budgetFx'].forEach(function (key) {
          if (Object.prototype.hasOwnProperty.call(priorBudget, key)) editingTrip[key] = priorBudget[key];
          else delete editingTrip[key];
        });
        state.budgetUnlimited = priorUnlimited;
      }
      var unlimited = form.elements.budgetMode.value === 'unlimited';
      var euroValue = unlimited ? null : budgetEditorEuros(form.total.value);
      if (!unlimited && euroValue === null) {
        toast('לא ניתן לשמור תקציב במטבע המקומי בלי שער המרה ומקור מתוארך. התקציב הקודם לא השתנה.');
        return;
      }
      state.budgetUnlimited = unlimited;
      state.trip.budgetSpecified = !unlimited;
      if (!unlimited) {
        state.trip.budget = euroValue;
        state.trip.budgetFx = {
          enteredAmount: Number(form.total.value),
          enteredCurrency: state.localCurrency,
          storedCurrency: 'EUR',
          eurToEnteredCurrencyRate: state.localCurrency === 'EUR' ? 1 : euroValue === 0 ? null : Number(state.rates[state.localCurrency]),
          rateDate: state.localCurrency === 'EUR' ? null : state.rateDate,
          source: state.localCurrency === 'EUR' ? 'identity' : euroValue === 0 ? 'zero-amount' : state.rateSource,
          retrievedAt: state.localCurrency === 'EUR' || euroValue === 0 ? null : state.rateRetrievedAt,
          sourceUrl: state.localCurrency === 'EUR' || euroValue === 0 ? null : state.rateSourceUrl || null,
          stale: false,
          rounding: 'entered numeric local amount; stored EUR unrounded'
        };
        if (state.localCurrency !== 'EUR' && euroValue === 0) state.trip.budgetFx.rateDate = null;
      }
      function finish(savedBudget) {
        form.budgetPending = false;
        if (!currentBudgetContext() || savedBudget && state.trip !== savedBudget) return;
        if (!savedBudget) { restoreUnconfirmedBudget(); toast('התקציב לא נשמר. יש לבדוק שהטיול והחשבון עדיין זמינים.'); return; }
        if (!unlimited) {
          document.querySelectorAll('[data-budget]').forEach(function (node) { node.dataset.euroAmount = String(state.trip.budget); });
          document.querySelectorAll('[data-currency-insight]').forEach(function (node) { node.dataset.euros = String(state.trip.budget); });
        }
        renderLocalBudgetTotals(); renderCurrency(); renderBudgetCharts();
        toast(unlimited ? 'התקציב הוגדר ללא הגבלה.' : 'התקציב הכולל נשמר.');
      }
      function reject(error) {
        form.budgetPending = false;
        var uncertain = !error || error.localWriteOutcome !== 'NOT_WRITTEN';
        if (uncertain) {
          if (!form.budgetUncertainSaves) form.budgetUncertainSaves = new Set();
          form.budgetUncertainSaves.add(saveIdentity);
        }
        if (!currentBudgetContext()) return;
        restoreUnconfirmedBudget();
        toast(uncertain ? uncertainMessage : 'התקציב לא נשמר. ניתן לנסות שוב לאחר שהאחסון יהיה זמין.');
      }
      form.budgetPending = true;
      try {
        var quoteAtSubmit = unlimited ? null : Object.freeze(Object.assign({}, state.trip.budgetFx));
        var result = saveTripData(function () { return currentBudgetContext() && state.trip === editingTrip; }, false, undefined, false, function () {
          return currentBudgetContext() && state.trip === editingTrip && (unlimited || budgetQuoteCurrent(quoteAtSubmit,euroValue));
        });
        if (result && typeof result.then === 'function') return result.then(finish, reject);
        finish(result);
      } catch (error) { reject(error); }
    };
  }
  function updateTotalBudgetEditor() { var form = document.querySelector('[data-total-budget-form]'); if (!form || document.activeElement === form.total) return; if (form.elements.budgetMode) form.elements.budgetMode.value = state.budgetUnlimited ? 'unlimited' : 'limited'; form.classList.toggle('is-unlimited', state.budgetUnlimited); form.total.disabled = state.budgetUnlimited; form.total.required = !state.budgetUnlimited; var euros = Number(state.trip && state.trip.budget || 0); var value = budgetEditorDisplay(euros); if (value === '' || experienceBudgetDeclared(state.trip) || value || !form.total.value) form.total.value = value; }

  function createCurrencyConverter() {
    var section = document.getElementById('budget'); if (!section || section.querySelector('[data-currency-converter]')) return;
    var card = document.createElement('section'); card.className = 'currency-converter'; card.dataset.currencyConverter = '';
    var codes = [state.localCurrency,'ILS','USD','EUR','GBP','JPY','CHF','CZK','PLN','HUF','RON','CAD','AUD'].filter(function (code,index,list) { return list.indexOf(code) === index; });
    var options = codes.map(function (code) { return '<option value="' + code + '">' + code + ' · ' + currencySymbol(code) + '</option>'; }).join('');
    card.innerHTML = '<header><div><small>כלי מהיר בזמן הטיול</small><h2>המרת מטבע מהירה</h2><p>המרה דו־כיוונית בין המטבע המקומי, שקל, דולר, אירו ומטבעות נפוצים.</p></div><i class="fa-solid fa-arrow-right-arrow-left"></i></header><div class="currency-converter-grid"><label><span>סכום</span><input data-converter-amount type="number" min="0" step="0.01" inputmode="decimal" value="100"></label><label><span>ממטבע</span><select data-converter-from>' + options + '</select></label><button type="button" data-converter-swap aria-label="החלפת המטבעות"><i class="fa-solid fa-right-left"></i></button><label><span>למטבע</span><select data-converter-to>' + options + '</select></label></div><div class="currency-converter-result" data-converter-result>מעדכן שערים…</div><footer><span data-converter-source>מקור השערים: בנק ישראל, בהשלמת ECB</span><a href="https://www.boi.org.il/roles/markets/exchangerates/" target="_blank" rel="noopener">לשערים היציגים של בנק ישראל</a></footer>';
    var smartSummary = section.querySelector('[data-budget-smart-summary]');
    var hero = section.querySelector('.budget-hero');
    if (smartSummary) smartSummary.insertAdjacentElement('afterend', card);
    else if (hero) hero.insertAdjacentElement('afterend', card);
    else section.prepend(card);
    card.querySelector('[data-converter-from]').value = state.localCurrency; card.querySelector('[data-converter-to]').value = state.localCurrency === 'ILS' ? 'EUR' : 'ILS';
    card.addEventListener('input', renderCurrencyConverter); card.addEventListener('change', renderCurrencyConverter);
    card.querySelector('[data-converter-swap]').onclick = function () { var from = card.querySelector('[data-converter-from]'); var to = card.querySelector('[data-converter-to]'); var old = from.value; from.value = to.value; to.value = old; renderCurrencyConverter(); };
  }
  function renderCurrencyConverter() {
    var card = document.querySelector('[data-currency-converter]'); if (!card) return;
    var input = card.querySelector('[data-converter-amount]'), raw = input.value.trim(), amount = Number(raw);
    var from = card.querySelector('[data-converter-from]').value, to = card.querySelector('[data-converter-to]').value;
    var result = card.querySelector('[data-converter-result]'), source = card.querySelector('[data-converter-source]');
    var sourceLink = card.querySelector('footer a'), identity = from === to;
    var date = Date.parse(state.rateDate), provenance = typeof state.rateSource === 'string' &&
      state.rateSource.trim() && Number.isFinite(date) && date <= Date.now();
    var status = input.validity?.badInput || !Number.isFinite(amount) || amount < 0 ? 'invalid' : raw ? 'ready' : 'empty';
    if (status === 'ready' && (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) ||
        !identity && !provenance)) status = 'unavailable';

    if (status === 'ready') {
      var unit = convertCurrency(1, from, to), converted = convertCurrency(amount, from, to);
      var unitText = new Intl.NumberFormat('he-IL', { maximumSignificantDigits: 6 }).format(unit);
      result.innerHTML = currencyConversionReady(from, to) && unit > 0 && Number.isFinite(unit) && Number.isFinite(converted)
        ? '<small><bdi>' + money(amount, from) + '</bdi>' + (identity ? ' שווה' : ' שווה בקירוב') +
          '</small><strong><bdi>' + money(converted, to) + '</bdi></strong><span><bdi dir="ltr">1 ' +
          from + ' = ' + unitText + ' ' + to + '</bdi></span>' +
          (identity ? '' : '<span>לפי שער יציג, לפני עמלת חברת האשראי</span>')
        : '';
      if (!result.innerHTML) status = 'unavailable';
    }
    if (status !== 'ready') {
      result.innerHTML = '<span>' + {empty:'יש להזין סכום להמרה.',invalid:'יש להזין סכום תקין שאינו שלילי.',
        unavailable:'אין שער מאומת להמרה. לא מוצג סכום משוער.'}[status] + '</span>';
    }
    card.dataset.quoteState = status;
    if (source) source.textContent = status !== 'ready' ? '' : identity ? 'המרה באותו מטבע · שער 1' :
      (state.rateStale ? 'שער שמור מהמכשיר, ישן מ־7 ימים · ' : state.rateEstimated ? 'אומדן משער שמור · ' : '') +
      'מקור: ' + state.rateSource + ' · ' + formatRateDate(state.rateDate);
    if (sourceLink) {
      sourceLink.hidden = status !== 'ready' || identity || !state.rateSourceUrl;
      sourceLink.href = state.rateSourceUrl || 'https://frankfurter.dev/';
      sourceLink.textContent = 'מידע על מקור השערים';
    }
  }

  function createBudgetTools() {
    var section = document.getElementById('budget'); if (!section || section.querySelector('[data-expense-workspace]')) return;
    var legacyExpenses = section.querySelector('[data-expenses],.expense-list'); if (legacyExpenses) legacyExpenses.hidden = true;
    var panel = document.createElement('div'); panel.className = 'expense-workspace'; panel.dataset.expenseWorkspace = '';
    panel.innerHTML = '<div class="expense-workspace-head"><div><small>מעקב מדויק</small><h2>הוצאות וקבלות</h2><p>צלם קבלה, סרוק אותה, בחר קטגוריה והוסף אותה ישירות לתקציב.</p></div><button type="button" data-expense-toggle><i class="fa-solid fa-camera"></i> צילום קבלה / הוצאה</button></div><div class="budget-columns-editor"><div><strong>עמודות התקציב</strong><small>אפשר לשנות שם וסכום, למחוק או להוסיף קטגוריה.</small></div><div data-budget-columns></div><button type="button" data-budget-column-add><i class="fa-solid fa-plus"></i> קטגוריה חדשה</button></div><form class="receipt-form" data-receipt-form hidden><div class="receipt-source-actions"><label class="receipt-source receipt-source-camera"><input name="receiptCamera" type="file" accept="image/*" capture="environment"><i class="fa-solid fa-camera"></i><span><strong>צילום במצלמה</strong><small>פתח את מצלמת הטלפון וצלם את הקבלה.</small></span></label><label class="receipt-source receipt-source-file"><input name="receiptFile" type="file" accept="image/*,application/pdf"><i class="fa-solid fa-file-arrow-up"></i><span><strong>העלאה מקובץ</strong><small>בחר תמונה או PDF שכבר שמורים במכשיר.</small></span></label></div><div class="receipt-preview" data-receipt-preview hidden></div><div class="receipt-grid"><label>כמה שולם?<input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required></label><label>מטבע<select name="currency"><option value="EUR">אירו (€)</option><option value="ILS">שקל (₪)</option><option value="USD">דולר ($)</option><option value="GBP">ליש״ט (£)</option></select></label><label>קטגוריה<select name="category" data-expense-category></select></label><label>תאריך<input name="date" type="date"></label><label class="wide">מה נקנה / בית עסק<input name="note" maxlength="160" required placeholder="לדוגמה: ארוחת ערב במסעדה"></label></div><p class="receipt-scan-status" data-receipt-status></p><div class="receipt-actions"><button type="button" data-receipt-scan><i class="fa-solid fa-wand-magic-sparkles"></i> סריקה חכמה</button><button type="submit"><i class="fa-solid fa-wallet"></i> הוסף לתקציב בקטגוריה</button></div></form><div class="expense-live-summary" data-expense-summary></div><section class="expense-records" data-expense-records aria-label="הוצאות וקבלות שנשמרו"></section>';
    section.appendChild(panel);
    var charts = document.createElement('section');
    charts.className = 'budget-charts';
    charts.dataset.budgetCharts = '';
    charts.innerHTML = '<header><div><small>תמונת מצב קצרה</small><h3>מתוכנן לעומת ביצוע</h3><p>הגרף מתעדכן אוטומטית מכל הוצאה שנשמרת.</p></div><div class="budget-chart-actions"><button type="button" data-budget-chart-details aria-expanded="false"><i class="fa-solid fa-chart-column"></i> פירוט</button><button type="button" data-budget-chart-edit><i class="fa-solid fa-sliders"></i> עריכת תקציב</button></div></header><div class="budget-compact-visual"><div class="budget-chart-meter" data-budget-chart-meter><div><strong>0%</strong><span>נוצל</span></div><span class="budget-meter-track"><i></i></span></div><div class="budget-chart-summary" data-budget-chart-summary></div></div><div class="budget-chart-bars" data-budget-chart-bars></div>';
    panel.insertAdjacentElement('afterend', charts);
    charts.insertAdjacentElement('afterend', panel.querySelector('[data-expense-records]'));
    var chartDetailsButton = charts.querySelector('[data-budget-chart-details]');
    chartDetailsButton.onclick = function () {
      var open = !charts.classList.contains('mobile-details-open');
      charts.classList.toggle('mobile-details-open', open);
      chartDetailsButton.setAttribute('aria-expanded', String(open));
      chartDetailsButton.innerHTML = '<i class="fa-solid fa-chart-column"></i> ' + (open ? 'הסתר פירוט' : 'פירוט');
    };
    charts.querySelector('[data-budget-chart-edit]').onclick = function () {
      charts.classList.toggle('editing');
      var editor = panel.querySelector('.budget-columns-editor');
      if (charts.classList.contains('editing')) {
        charts.classList.add('mobile-details-open');
        chartDetailsButton.setAttribute('aria-expanded', 'true');
        chartDetailsButton.innerHTML = '<i class="fa-solid fa-chart-column"></i> הסתר פירוט';
      }
      if (editor) {
        editor.hidden = !charts.classList.contains('editing');
        if (!editor.hidden) editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    };
    panel.querySelector('.budget-columns-editor').hidden = true;
    var form = panel.querySelector('[data-receipt-form]');
    var currencySelect = form.currency;
    if (!currencySelect.querySelector('option[value="' + state.localCurrency + '"]')) {
      var localOption = document.createElement('option');
      localOption.value = state.localCurrency;
      localOption.textContent = 'מטבע מקומי (' + state.localCurrency + ')';
      currencySelect.prepend(localOption);
    }
    currencySelect.value = state.localCurrency; renderBudgetColumns();
    var receiptScan = { sequence: 0, revisions: { amount: 0, currency: 0, category: 0, date: 0, note: 0 } };
    function trackReceiptEdit(event) {
      Object.keys(receiptScan.revisions).forEach(function (field) {
        if (event.target === form[field]) receiptScan.revisions[field] += 1;
      });
    }
    form.addEventListener('input', trackReceiptEdit);
    form.addEventListener('change', trackReceiptEdit);
    form.addEventListener('reset', function () {
      receiptScan.sequence += 1;
      retryAttempt = null;
      delete form.dataset.editingId;
      delete form.dataset.receiptDraftId;
      panel.querySelector('[data-receipt-status]').textContent = '';
      previewReceipt(null, panel);
    });
    function toggleForm() {
      if (expenseSavePending) return;
      var opening = form.hidden;
      form.reset();
      form.hidden = !opening;
      if (opening) {
        form.date.value = localDateValue();
        form.currency.value = state.localCurrency;
        form.amount.focus();
      }
    }
    panel.querySelector('[data-expense-toggle]').onclick = toggleForm; var legacyButton = section.querySelector('.section-head .pill-btn'); if (legacyButton) legacyButton.onclick = toggleForm; form.date.value = localDateValue();
    function changeReceiptFile(input, otherInput) {
      receiptScan.sequence += 1;
      if (input.files[0]) otherInput.value = '';
      previewReceipt(selectedReceiptFile(form), panel);
    }
    form.receiptCamera.onchange = function () { changeReceiptFile(form.receiptCamera, form.receiptFile); };
    form.receiptFile.onchange = function () { changeReceiptFile(form.receiptFile, form.receiptCamera); };
    panel.querySelector('[data-receipt-scan]').onclick = function () {
      if (!expenseSavePending) return scanReceipt(form, panel, receiptScan);
    };
    panel.querySelector('[data-budget-column-add]').onclick = function () { state.budgetCategories.push({ id: Date.now(), name: 'קטגוריה חדשה', amount: 0 }); persistBudgetColumns(); };
    var expenseSavePending = false;
    var retryAttempt = null;
    form.onsubmit = async function (event) {
      event.preventDefault();
      if (expenseSavePending || form.hidden || !form.reportValidity()) return;
      if (!receiptService) { toast('שמירת הוצאות אינה זמינה כעת.'); return; }
      var amount = Number(form.amount.value);
      if (!Number.isFinite(amount) || amount <= 0 || !form.note.value.trim()) return;
      var context = experienceContext(); if (!experienceIsCurrent(context)) return;
      var file = selectedReceiptFile(form); var status = panel.querySelector('[data-receipt-status]'); var editing = expenseById(form.dataset.editingId || form.dataset.receiptDraftId);
      editing = editing && JSON.parse(JSON.stringify(editing));
      if (file && file.size > 5 * 1024 * 1024) { status.textContent = 'כדי לשמור את הקבלה בענן יש לבחור קובץ עד 5MB.'; return; }
      var expenseInput = { amount: amount, currency: form.currency.value, category: form.category.value, date: form.date.value, note: form.note.value.trim() };
      receiptScan.sequence += 1;
      expenseSavePending = true;
      var submitButton = form.querySelector('button[type="submit"]');
      submitButton.disabled = true; form.setAttribute('aria-busy', 'true');
      try {
      status.textContent = file ? 'שומר את הקבלה…' : '';
      var draftId = editing ? editing.id : Number(form.dataset.receiptDraftId) || Date.now();
      var inputSignature = JSON.stringify(expenseInput);
      if (!retryAttempt || !experienceIsCurrent(retryAttempt.context) || retryAttempt.id !== draftId ||
          retryAttempt.file !== file || retryAttempt.inputSignature !== inputSignature) {
        retryAttempt = { id: draftId, context: context, inputSignature: inputSignature, file: file };
      }
      var attempt = retryAttempt;
      form.dataset.receiptDraftId = String(attempt.id);
      var saved = await receiptService.saveExpense(context, attempt, expenseInput, editing, file);
      if (!experienceIsCurrent(context)) return;
      form.reset(); form.date.value = localDateValue(); form.hidden = true; renderExpenseList(); renderBudgetColumns(); renderSummary(); toast(saved.receiptPending ? 'ההוצאה נשמרה. הקבלה שמורה במכשיר וממתינה לסנכרון פרטי.' : editing ? 'ההוצאה עודכנה.' : 'ההוצאה והקבלה נוספו לקטגוריית ' + saved.category + '.');
      } catch (saveError) {
        if (experienceIsCurrent(context)) status.textContent = 'פרטי ההוצאה לא נשמרו. הטיוטה נשארה פתוחה; נסה שוב.';
      } finally {
        expenseSavePending = false; submitButton.disabled = false; form.removeAttribute('aria-busy');
      }
    };
    renderExpenseList();
    renderBudgetCharts();
  }
  function defaultBudgetCategories() {
    var budget = inferBudget();
    return [
      { name: 'לינה', share: .4, children: ['מלונות', 'דירות ואירוח'] },
      { name: 'אוכל', share: .22, children: ['מסעדות', 'בתי קפה', 'סופרמרקט'] },
      { name: 'תחבורה', share: .15, children: ['רכבת', 'אוטובוס', 'מטרו', 'מוניות'] },
      { name: 'אטרקציות', share: .13, children: ['מוזיאונים', 'סיורים', 'כרטיסי כניסה'] },
      { name: 'רזרבה', share: .1, children: [] }
    ].map(function (item, index) {
      var total = Math.round(budget * item.share);
      return { id: 'default-' + index, name: item.name, amount: total, subcategories: item.children.map(function (name, childIndex) { return { id: 'sub-' + index + '-' + childIndex, name: name, amount: Math.round(total / item.children.length) }; }) };
    });
  }
  async function persistBudgetColumns() { if (!await admitExperienceEdit()) return; writeJson(storageKey('budget-categories'), state.budgetCategories); writeJson(storageKey('expenses'), state.expenses); renderBudgetColumns(); renderExpenseList(); renderBudgetCharts(); }
  function expenseCategoryParts(value) {
    var parts = String(value || '').split('/').map(function (part) { return part.trim(); }).filter(Boolean);
    return { category: parts[0] || '\u05d0\u05d7\u05e8', subcategory: parts[1] || '' };
  }
  function budgetExpenseTotals() {
    var totals = Object.create(null);
    state.expenses.forEach(function (expense) {
      var parts = expenseCategoryParts(expense.category);
      var euros = expenseInEuros(expense);
      totals[parts.category] = totals[parts.category] || { total: 0, subcategories: Object.create(null) };
      totals[parts.category].total += euros;
      if (parts.subcategory) totals[parts.category].subcategories[parts.subcategory] = (totals[parts.category].subcategories[parts.subcategory] || 0) + euros;
    });
    return totals;
  }
  function budgetTiming() {
    var trip = state.trip || {};
    var start = trip.start ? new Date(trip.start + 'T00:00:00') : null;
    var end = trip.end ? new Date(trip.end + 'T00:00:00') : null;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var totalDays = start && end ? Math.max(1, Math.round((end - start) / 86400000) + 1) : Math.max(1, Number(trip.days || 1));
    var elapsedDays = 1;
    if (start) {
      var effective = today < start ? start : end && today > end ? end : today;
      elapsedDays = Math.max(1, Math.min(totalDays, Math.round((effective - start) / 86400000) + 1));
    }
    var tripStarted = !start || today >= start;
    var tripEnded = Boolean(end && today > end);
    var remainingDays = start && today < start ? totalDays : tripEnded ? 0 : Math.max(1, totalDays - elapsedDays + 1);
    return { totalDays: totalDays, elapsedDays: elapsedDays, remainingDays: remainingDays, today: localDateValue(), tripStarted: tripStarted, tripEnded: tripEnded };
  }
  function budgetSmartMetrics() {
    var totals = budgetExpenseTotals();
    var timing = budgetTiming();
    var spentEuros = state.expenses.reduce(function (sum, expense) { return sum + expenseInEuros(expense); }, 0);
    var todayEuros = state.expenses.filter(function (expense) { return expense.date === timing.today; }).reduce(function (sum, expense) { return sum + expenseInEuros(expense); }, 0);
    var tripStart = String(state.trip && state.trip.start || '');
    var tripEnd = String(state.trip && state.trip.end || '');
    var paceSpentEuros = state.expenses.reduce(function (sum, expense) {
      if (!timing.tripStarted) return sum;
      var expenseDate = String(expense && expense.date || '');
      var inTripPace = !tripStart || !expenseDate || (expenseDate >= tripStart && expenseDate <= timing.today && (!tripEnd || expenseDate <= tripEnd));
      return sum + (inTripPace ? expenseInEuros(expense) : 0);
    }, 0);
    var committedEuros = Math.max(0, spentEuros - paceSpentEuros);
    var averageEuros = timing.tripStarted ? paceSpentEuros / Math.max(1, timing.elapsedDays) : 0;
    var futurePaceDays = timing.tripEnded || !timing.tripStarted ? 0 : Math.max(0, timing.totalDays - timing.elapsedDays);
    var projectedEuros = state.expenses.length
      ? timing.tripEnded ? spentEuros : committedEuros + paceSpentEuros + averageEuros * futurePaceDays
      : 0;
    var plannedEuros = Number(state.trip && state.trip.budget || 0);
    var hasLimit = !state.budgetUnlimited && state.trip?.budgetUnlimited !== true && Number.isFinite(plannedEuros) &&
      (state.trip?.budgetSpecified == null ? plannedEuros > 0 :
        state.trip.budgetSpecified === true && typeof state.trip.budget === 'number' && plannedEuros >= 0);
    if (!hasLimit) plannedEuros = 0;
    var remainingEuros = Math.max(0, plannedEuros - spentEuros);
    var overrunEuros = hasLimit ? Math.max(0, spentEuros - plannedEuros) : 0;
    var safeTodayEuros = plannedEuros && !overrunEuros && !timing.tripEnded ? remainingEuros / Math.max(1, timing.remainingDays) : 0;
    var top = Object.keys(totals).map(function (name) { return { name: name, euros: totals[name].total }; }).sort(function (a, b) { return b.euros - a.euros; })[0] || null;
    return {
      timing: timing,
      spentEuros: spentEuros,
      todayEuros: todayEuros,
      averageEuros: averageEuros,
      projectedEuros: projectedEuros,
      hasLimit: hasLimit,
      plannedEuros: plannedEuros,
      remainingEuros: remainingEuros,
      overrunEuros: overrunEuros,
      safeTodayEuros: safeTodayEuros,
      usedPercent: plannedEuros > 0 ? Math.round(spentEuros / plannedEuros * 100) : null,
      topCategory: top
    };
  }
  function budgetLocal(euros) { return state.localCurrency === 'EUR' ? Number(euros || 0) : localFromEuros(euros); }
  function budgetDualAmount(euros) {
    var local = budgetLocal(euros);
    return '<strong>' + money(local, state.localCurrency) + '</strong>' + secondaryMoneyFromEuros(euros);
  }
  function renderBudgetSmartSummary() {
    var section = document.getElementById('budget'); if (!section) return;
    var host = section.querySelector('[data-budget-smart-summary]');
    if (!host) {
      host = document.createElement('section');
      host.className = 'budget-smart-summary';
      host.dataset.budgetSmartSummary = '';
      var hero = section.querySelector('.budget-hero');
      if (hero) hero.insertAdjacentElement('afterend', host); else section.prepend(host);
    }
    if (pendingBudgetAmounts()) { host.innerHTML = '<header><h2>סיכום התקציב ממתין לשער</h2></header><p role="status">' + state.expenses.length + ' הוצאות נשמרו במטבע המקורי. סיכום מלא, יתרה וקצב הוצאות יהיו זמינים לאחר טעינת שערי המטבע.</p>'; return; }
    var metrics = budgetSmartMetrics();
    var unlimited = state.budgetUnlimited;
    var count = state.expenses.length;
    var top = metrics.topCategory;
    var topText = top ? escapeHtml(top.name) + ' · ' + money(budgetLocal(top.euros), state.localCurrency) : 'עדיין אין קטגוריה מובילה';
    var narrative = '';
    if (!count) {
      narrative = unlimited ? 'המעקב פתוח ללא תקרת תקציב. לאחר שתוסיף הוצאה ראשונה יוצגו כאן ממוצע יומי, הקטגוריה המובילה ותחזית לסוף הטיול.' : 'עדיין לא נרשמו הוצאות. לאחר ההוצאה הראשונה נחשב כמה נשאר, מה הקצב היומי ומה צפוי עד סוף הטיול.';
    } else if (!metrics.timing.tripStarted) {
      narrative = 'נרשמו ' + count + ' הוצאות עוד לפני תחילת הטיול בסך ' + money(budgetLocal(metrics.spentEuros), state.localCurrency) + '. הן נספרות בהוצאה הכוללת, אבל תחזית הקצב היומי תתחיל רק ביום הראשון של הטיול.';
    } else if (metrics.timing.tripEnded) {
      if (unlimited) {
        narrative = 'הטיול הסתיים עם ' + count + ' הוצאות בסך ' + money(budgetLocal(metrics.spentEuros), state.localCurrency) + '. הממוצע לאורך הטיול היה ' + money(budgetLocal(metrics.averageEuros), state.localCurrency) + ' ליום.';
      } else if (metrics.hasLimit) {
        var finalDelta = metrics.plannedEuros - metrics.spentEuros;
        narrative = 'הטיול הסתיים. הוצאת ' + money(budgetLocal(metrics.spentEuros), state.localCurrency) + ' מתוך ' + money(budgetLocal(metrics.plannedEuros), state.localCurrency) + '. ' + (finalDelta >= 0 ? 'נשארו מהמסגרת ' : 'החריגה מהמסגרת הייתה ') + money(Math.abs(budgetLocal(finalDelta)), state.localCurrency) + '.';
      } else {
        narrative = 'הטיול הסתיים עם ' + count + ' הוצאות בסך ' + money(budgetLocal(metrics.spentEuros), state.localCurrency) + '.';
      }
    } else if (unlimited) {
      narrative = 'נרשמו ' + count + ' הוצאות. הממוצע עד עכשיו הוא ' + money(budgetLocal(metrics.averageEuros), state.localCurrency) + ' ליום' + (metrics.projectedEuros ? ', ובקצב הזה ההוצאה המשוערת לכל הטיול היא ' + money(budgetLocal(metrics.projectedEuros), state.localCurrency) + '.' : '.');
    } else if (metrics.hasLimit && metrics.plannedEuros === 0) {
      narrative = 'הוגדרה מסגרת אפס. כל הוצאה מעבר לאפס נחשבת לחריגה.';
    } else if (metrics.plannedEuros) {
      var delta = metrics.plannedEuros - metrics.projectedEuros;
      narrative = 'הוצאת ' + metrics.usedPercent + '% מהתקציב. בקצב הנוכחי אתה צפוי לסיים ' + (delta >= 0 ? 'מתחת לתקציב בכ־' : 'מעל התקציב בכ־') + money(Math.abs(budgetLocal(delta)), state.localCurrency) + '.';
    } else {
      narrative = 'נרשמו ' + count + ' הוצאות. הגדר תקציב כולל כדי לקבל יתרה, יעד יומי ותחזית מול המסגרת.';
    }
    var cards = [
      '<article><span>הוצא עד עכשיו</span>' + budgetDualAmount(metrics.spentEuros) + '<em>' + count + ' הוצאות</em></article>',
      '<article><span>היום</span>' + budgetDualAmount(metrics.todayEuros) + '<em>' + (metrics.todayEuros ? 'נרשם היום' : 'עדיין לא נרשמה הוצאה היום') + '</em></article>',
      '<article><span>ממוצע ליום</span>' + budgetDualAmount(metrics.averageEuros) + '<em>' + (metrics.timing.tripStarted ? metrics.timing.elapsedDays + ' ימים במעקב' : 'יחושב מתחילת הטיול') + '</em></article>'
    ];
    if (metrics.hasLimit) {
      if (metrics.overrunEuros > 0) {
        cards.push('<article class="budget-overrun-card"><span>חריגה מהתקציב</span>' + budgetDualAmount(metrics.overrunEuros) + '<em>' + (metrics.usedPercent == null ? 'מסגרת אפס' : metrics.usedPercent + '% מהמסגרת נוצלו') + '</em></article>');
      } else if (metrics.timing.tripEnded) {
        cards.push('<article><span>נותר מהתקציב</span>' + budgetDualAmount(metrics.remainingEuros) + '<em>יתרה סופית לאחר סיום הטיול</em></article>');
      } else {
        cards.push('<article><span>אפשר להוציא ליום</span>' + budgetDualAmount(metrics.safeTodayEuros) + '<em>לפי היתרה ו־' + metrics.timing.remainingDays + ' ימים שנותרו</em></article>');
      }
    } else {
      cards.push('<article><span>קטגוריה מובילה</span><strong>' + topText + '</strong><em>מתוך כל ההוצאות שנרשמו</em></article>');
    }
    host.innerHTML = '<header><div><small>' + (unlimited ? 'מעקב הוצאות ללא תקרה' : 'סיכום חכם של התקציב') + '</small><h2>' + (unlimited ? 'כמה הוצאתי עד עכשיו?' : 'איפה אני עומד עכשיו?') + '</h2></div><span class="budget-mode-badge"><i class="fa-solid ' + (unlimited ? 'fa-infinity' : 'fa-wallet') + '"></i>' + (unlimited ? ' ללא הגבלה' : metrics.hasLimit ? ' תקציב מוגדר' : ' לא הוגדר תקציב') + '</span></header><div class="budget-smart-grid">' + cards.join('') + '</div><p class="budget-smart-narrative"><i class="fa-solid fa-wand-magic-sparkles"></i><span>' + escapeHtml(narrative) + '</span></p>';
  }

  function renderBudgetCharts() {
    var bars = document.querySelector('[data-budget-chart-bars]');
    var summary = document.querySelector('[data-budget-chart-summary]');
    if (!bars || !summary) return;
    if (pendingBudgetAmounts()) {
      bars.innerHTML = '';
      summary.innerHTML = '<p role="status">סיכום ההוצאות והיתרה ממתינים לשער. ההוצאות נשמרו במטבע המקורי.</p>';
      var pendingCopy = document.querySelector('#budget .budget-hero>div:first-child');
      if (pendingCopy) pendingCopy.innerHTML = '<p>סכומי התקציב ממתינים לשער המרה.</p>';
      ['[data-budget-chart-meter]', '[data-budget-hero-meter]'].forEach(function (selector) {
        var meter = document.querySelector(selector);
        if (!meter) return;
        var value = meter.querySelector('strong'), track = meter.querySelector('i');
        var caption = meter.querySelector('small') || meter.querySelector('span:not(.budget-meter-track)');
        if (value) value.textContent = '—';
        if (track) track.style.width = '0%';
        if (caption) caption.textContent = 'ממתין לשער';
        meter.setAttribute('aria-label', 'ניצול התקציב ממתין לשער המרה');
        meter.classList.toggle('is-over-budget', false);
      });
      document.getElementById('budget')?.classList.toggle('budget-overrun-active', false);
      renderBudgetSmartSummary(); return;
    }
    var totals = budgetExpenseTotals();
    var palette = ['#2f9a72', '#e29b52', '#6688c8', '#b16fa5', '#d46b64', '#6f9ca8', '#8a7bc2'];
    var smartMetrics = budgetSmartMetrics();
    var totalPlanned = smartMetrics.plannedEuros, totalSpent = smartMetrics.spentEuros;
    var totalSpentLocal = budgetLocal(totalSpent);
    var totalPlannedLocal = state.localCurrency === 'EUR' ? totalPlanned : localFromEuros(totalPlanned);
    var unlimited = state.budgetUnlimited, hasLimit = smartMetrics.hasLimit;
    var usedPercent = smartMetrics.usedPercent;
    var overrun = smartMetrics.overrunEuros > 0;
    var meterPercent = Math.min(100, Math.max(0, usedPercent));
    if (overrun && usedPercent == null) meterPercent = 100;
    var meterText = usedPercent == null ? '—' : usedPercent + '%';
    var budgetDifference = overrun ? smartMetrics.overrunEuros : smartMetrics.remainingEuros;
    var budgetDifferenceLocal = budgetLocal(budgetDifference);
    var meterLabel = !hasLimit ? 'לא הוגדרה מסגרת' : usedPercent == null ?
      (overrun ? 'חריגה מהתקציב בסך ' + money(budgetDifferenceLocal, state.localCurrency) : 'מסגרת אפס') :
      (overrun ? 'חריגה מהתקציב: ' : '') + 'נוצלו ' + usedPercent + ' אחוזים מהתקציב';
    var averageSpentLocal = budgetLocal(smartMetrics.averageEuros);
    summary.innerHTML = !hasLimit
      ? '<div><span>מצב</span><strong>' + (unlimited ? 'ללא הגבלה' : 'לא הוגדר') + '</strong></div><div><span>הצטבר עד עכשיו</span><strong>' + money(totalSpentLocal, state.localCurrency) + '</strong></div><div><span>ממוצע ליום</span><strong>' + money(averageSpentLocal, state.localCurrency) + '</strong></div>'
      : '<div><span>מתוכנן</span><strong>' + money(totalPlannedLocal, state.localCurrency) + '</strong></div><div><span>בוצע</span><strong>' + money(totalSpentLocal, state.localCurrency) + '</strong></div><div class="' + (overrun ? 'budget-overrun-value' : '') + '"><span>' + (overrun ? 'חריגה' : 'נותר') + '</span><strong>' + money(budgetDifferenceLocal, state.localCurrency) + '</strong></div>';
    (!hasLimit ? [null, totalSpent, smartMetrics.averageEuros] : [totalPlanned, totalSpent, budgetDifference]).forEach(function (euros, index) {
      var card = summary.children[index];
      if (card && euros != null) card.insertAdjacentHTML('beforeend', secondaryMoneyFromEuros(euros));
    });
    var chartHeader = summary.closest('.budget-charts') && summary.closest('.budget-charts').querySelector('header');
    if (chartHeader && !chartHeader.querySelector('[data-budget-secondary-picker]')) {
      chartHeader.insertAdjacentHTML('beforeend', '<label class="budget-secondary-picker"><span>מטבע משני</span><select data-budget-secondary-picker><option value="ILS">ILS</option><option value="EUR">EUR</option><option value="USD">USD</option><option value="GBP">GBP</option></select></label>');
      chartHeader.querySelector('[data-budget-secondary-picker]').value = state.secondaryCurrency;
      chartHeader.querySelector('[data-budget-secondary-picker]').onchange = async function (event) { state.secondaryCurrency = event.target.value; if (!await admitExperienceEdit()) return; writeJson(storageKey('secondary-currency'), state.secondaryCurrency); renderExpenseList(); renderBudgetColumns(); };
    }
    var compactMeter = document.querySelector('[data-budget-chart-meter]');
    if (compactMeter) {
      compactMeter.classList.toggle('is-unlimited', unlimited);
      compactMeter.classList.toggle('is-over-budget', overrun);
      compactMeter.querySelector('strong').textContent = unlimited ? money(totalSpentLocal, state.localCurrency) : meterText;
      compactMeter.querySelector('span:not(.budget-meter-track)').textContent = unlimited ? 'מצטבר' : overrun ? 'חריגה' : 'נוצל';
      compactMeter.querySelector('.budget-meter-track i').style.width = unlimited ? '100%' : meterPercent + '%';
      compactMeter.setAttribute('aria-label', unlimited ? 'הוצאות מצטברות ללא הגבלת תקציב' : meterLabel);
    }
    var legacyRing = document.querySelector('#budget .budget-ring');
    if (legacyRing) {
      legacyRing.outerHTML = '<div class="budget-hero-meter" data-budget-hero-meter aria-label="ניצול התקציב"><div><strong>0%</strong><small>נוצל</small></div><span><i></i></span></div>';
    }
    var heroMeter = document.querySelector('[data-budget-hero-meter]');
    if (heroMeter) {
      heroMeter.classList.toggle('is-unlimited', unlimited);
      heroMeter.classList.toggle('is-over-budget', overrun);
      heroMeter.querySelector('strong').textContent = unlimited ? '∞' : meterText;
      heroMeter.querySelector('small').textContent = unlimited ? 'ללא הגבלה' : overrun ? 'חריגה' : 'נוצל';
      heroMeter.querySelector('i').style.width = unlimited ? '100%' : meterPercent + '%';
      heroMeter.setAttribute('aria-label', unlimited ? 'תקציב ללא הגבלה' : meterLabel);
    }
    var heroCopy = document.querySelector('#budget .budget-hero>div:first-child');
    if (heroCopy) heroCopy.innerHTML = '<span>נרשם עד עכשיו</span><strong>' + money(totalSpentLocal, state.localCurrency) + '</strong><p>' + (unlimited ? 'ללא הגבלה · הסכום עולה עם כל הוצאה שנשמרת לאורך הטיול' : hasLimit ? overrun ? 'חריגה של ' + money(budgetDifferenceLocal, state.localCurrency) + ' מעל מסגרת של ' + money(totalPlannedLocal, state.localCurrency) : 'נותרו ' + money(budgetDifferenceLocal, state.localCurrency) + ' מתוך ' + money(totalPlannedLocal, state.localCurrency) : 'הגדר תקציב כולל כדי לעקוב אחר היתרה') + '</p>';
    var budgetSection = document.getElementById('budget');
    if (budgetSection) {
      budgetSection.classList.toggle('budget-unlimited-active', unlimited);
      budgetSection.classList.toggle('budget-overrun-active', overrun);
    }
    renderBudgetSmartSummary();
    var activeCategories = state.budgetCategories.filter(function (item) { return state.expenses.some(function (expense) { return expenseCategoryParts(expense.category).category === item.name; }); });
    bars.innerHTML = activeCategories.length ? activeCategories.map(function (item, index) {
      var expenseTotal = totals[item.name] ? totals[item.name].total : 0;
      var planned = Math.max(0, Number(item.amount || 0));
      var percent = unlimited ? (totalSpent ? Math.round(expenseTotal / totalSpent * 100) : 0) : planned ? Math.round(expenseTotal / planned * 100) : expenseTotal ? 100 : 0;
      var meterWidth = unlimited ? percent : Math.min(100, Math.max(0, percent));
      var categoryOverrun = !unlimited && planned > 0 && expenseTotal > planned;
      var color = item.color || palette[index % palette.length];
      item.color = color;
      var spentLocal = state.localCurrency === 'EUR' ? expenseTotal : localFromEuros(expenseTotal);
      var plannedLocal = state.localCurrency === 'EUR' ? planned : localFromEuros(planned);
      return '<article class="budget-chart-row' + (categoryOverrun ? ' is-over-budget' : '') + '"><div class="budget-chart-label"><span class="budget-chart-dot" style="--chart-color:' + escapeHtml(color) + '"></span><strong>' + escapeHtml(item.name) + '</strong><small>' + (unlimited ? (pendingExpenseConversions(state.expenses.filter(function (expense) { return expenseCategoryParts(expense.category).category === item.name; })) ? 'ממתין לשער' : money(spentLocal, state.localCurrency)) + ' · ' + percent + '% מההוצאות' : money(spentLocal, state.localCurrency) + ' מתוך ' + money(plannedLocal, state.localCurrency) + (categoryOverrun ? ' · חריגה' : '')) + '</small></div><div class="budget-chart-track"><i style="width:' + meterWidth + '%;--chart-color:' + escapeHtml(color) + '"></i></div><b>' + percent + '%</b><label class="budget-chart-color" title="צבע הקטגוריה"><input type="color" value="' + escapeHtml(color) + '" data-budget-chart-color="' + escapeHtml(item.id) + '"><span>צבע</span></label></article>';
    }).join('') : '<div class="budget-chart-empty"><i class="fa-solid fa-chart-pie"></i><strong>הגרף עדיין ריק</strong><span>לאחר הוספת הוצאה או קבלה, הקטגוריה המתאימה תופיע כאן אוטומטית.</span></div>';
    bars.querySelectorAll('[data-budget-chart-color]').forEach(function (input) {
      input.onchange = function () {
        var item = state.budgetCategories.find(function (entry) { return String(entry.id) === input.dataset.budgetChartColor; });
        if (item) { item.color = input.value; persistBudgetColumns(); }
      };
    });
  }
  function renderBudgetColumns() {
    var host = document.querySelector('[data-budget-columns]'); var select = document.querySelector('[data-expense-category]'); if (!host) return;
    state.budgetCategories.forEach(function (item) {
      if (Array.isArray(item.subcategories)) return;
      var suggestions = /תחבור/.test(item.name) ? ['רכבת', 'אוטובוס', 'מטרו', 'מוניות'] : /אוכל/.test(item.name) ? ['מסעדות', 'בתי קפה', 'סופרמרקט'] : /לינה/.test(item.name) ? ['מלונות', 'דירות ואירוח'] : /אטרק/.test(item.name) ? ['מוזיאונים', 'סיורים', 'כרטיסי כניסה'] : [];
      item.subcategories = suggestions.map(function (name, index) { return { id: 'sub-' + item.id + '-' + index, name: name, amount: Math.round(Number(item.amount || 0) / suggestions.length) }; });
    });
    host.innerHTML = state.budgetCategories.map(function (item) {
      var children = item.subcategories.map(function (sub) { return '<div class="budget-subcategory-row"><i class="fa-solid fa-turn-up"></i><input data-budget-sub-name="' + escapeHtml(item.id) + '" data-sub-id="' + escapeHtml(sub.id) + '" value="' + escapeHtml(sub.name) + '" aria-label="שם תת קטגוריה"><label><span>' + escapeHtml(state.localCurrency) + '</span><input data-budget-sub-amount="' + escapeHtml(item.id) + '" data-sub-id="' + escapeHtml(sub.id) + '" type="number" min="0" step="1" value="' + Number(sub.amount || 0) + '" aria-label="סכום תת קטגוריה"></label><button type="button" data-budget-sub-delete="' + escapeHtml(item.id) + '" data-sub-id="' + escapeHtml(sub.id) + '" aria-label="מחיקת תת קטגוריה"><i class="fa-solid fa-xmark"></i></button></div>'; }).join('');
      var totals = budgetExpenseTotals(); var spent = totals[item.name] ? totals[item.name].total : 0; var spentLocal = state.localCurrency === 'EUR' ? spent : localFromEuros(spent);
      return '<details class="budget-category-editor"><summary><span><i class="fa-solid fa-chevron-down"></i><strong>' + escapeHtml(item.name) + '</strong></span><small>' + item.subcategories.length + ' \u05ea\u05ea\u05d9\u05be\u05e1\u05e2\u05d9\u05e4\u05d9\u05dd</small><b>' + money(spentLocal, state.localCurrency) + ' \u05d4\u05d5\u05e6\u05d0\u05d5</b></summary><div class="budget-category-body"><div class="budget-column-row"><input data-budget-name="' + escapeHtml(item.id) + '" value="' + escapeHtml(item.name) + '" aria-label="\u05e9\u05dd \u05e7\u05d8\u05d2\u05d5\u05e8\u05d9\u05d4"><label><span>' + escapeHtml(state.localCurrency) + '</span><input data-budget-amount="' + escapeHtml(item.id) + '" type="number" min="0" step="1" value="' + Number(item.amount || 0) + '" aria-label="\u05e1\u05db\u05d5\u05dd \u05de\u05ea\u05d5\u05db\u05e0\u05df"></label><button type="button" data-budget-delete="' + escapeHtml(item.id) + '" aria-label="\u05de\u05d7\u05d9\u05e7\u05ea \u05e7\u05d8\u05d2\u05d5\u05e8\u05d9\u05d4"><i class="fa-solid fa-trash"></i></button></div><div class="budget-subcategories">' + children + '</div><button class="budget-add-subcategory" type="button" data-budget-sub-add="' + escapeHtml(item.id) + '"><i class="fa-solid fa-plus"></i> \u05d4\u05d5\u05e1\u05e4\u05ea \u05ea\u05ea\u05be\u05e1\u05e2\u05d9\u05e3</button></div></details>';
    }).join('');
    if (select) { var selected = select.value; select.innerHTML = state.budgetCategories.map(function (item) { return '<optgroup label="' + escapeHtml(item.name) + '"><option>' + escapeHtml(item.name) + '</option>' + item.subcategories.map(function (sub) { return '<option value="' + escapeHtml(item.name + ' / ' + sub.name) + '">' + escapeHtml(sub.name) + '</option>'; }).join('') + '</optgroup>'; }).join('') + '<option>אחר</option>'; if ([].slice.call(select.options).some(function (option) { return option.value === selected; })) select.value = selected; }
    host.querySelectorAll('[data-budget-name]').forEach(function (input) { input.onchange = function () { var item = state.budgetCategories.find(function (entry) { return String(entry.id) === input.dataset.budgetName; }); if (item && input.value.trim()) { var oldName = item.name; var newName = input.value.trim(); state.expenses.forEach(function (expense) { var parts = expenseCategoryParts(expense.category); if (parts.category === oldName) expense.category = newName + (parts.subcategory ? ' / ' + parts.subcategory : ''); }); item.name = newName; persistBudgetColumns(); } }; });
    host.querySelectorAll('[data-budget-amount]').forEach(function (input) { input.onchange = function () { var item = state.budgetCategories.find(function (entry) { return String(entry.id) === input.dataset.budgetAmount; }); if (item) { item.amount = Math.max(0, Number(input.value || 0)); persistBudgetColumns(); } }; });
    host.querySelectorAll('[data-budget-delete]').forEach(function (button) { button.onclick = function () { if (state.budgetCategories.length <= 1) return toast('יש להשאיר לפחות קטגוריה אחת.'); var removed = state.budgetCategories.find(function (entry) { return String(entry.id) === button.dataset.budgetDelete; }); if (removed) state.expenses.forEach(function (expense) { if (expenseCategoryParts(expense.category).category === removed.name) expense.category = 'אחר'; }); state.budgetCategories = state.budgetCategories.filter(function (entry) { return String(entry.id) !== button.dataset.budgetDelete; }); persistBudgetColumns(); }; });
    host.querySelectorAll('[data-budget-sub-add]').forEach(function (button) { button.onclick = function () { var item = state.budgetCategories.find(function (entry) { return String(entry.id) === button.dataset.budgetSubAdd; }); if (!item) return; item.subcategories.push({ id: 'sub-' + Date.now(), name: 'תת־סעיף חדש', amount: 0 }); persistBudgetColumns(); }; });
    host.querySelectorAll('[data-budget-sub-name]').forEach(function (input) { input.onchange = function () { var item = state.budgetCategories.find(function (entry) { return String(entry.id) === input.dataset.budgetSubName; }); var sub = item && item.subcategories.find(function (entry) { return String(entry.id) === input.dataset.subId; }); if (sub && input.value.trim()) { var oldName = sub.name; var newName = input.value.trim(); state.expenses.forEach(function (expense) { var parts = expenseCategoryParts(expense.category); if (parts.category === item.name && parts.subcategory === oldName) expense.category = item.name + ' / ' + newName; }); sub.name = newName; persistBudgetColumns(); } }; });
    host.querySelectorAll('[data-budget-sub-amount]').forEach(function (input) { input.onchange = function () { var item = state.budgetCategories.find(function (entry) { return String(entry.id) === input.dataset.budgetSubAmount; }); var sub = item && item.subcategories.find(function (entry) { return String(entry.id) === input.dataset.subId; }); if (sub) { sub.amount = Math.max(0, Number(input.value || 0)); item.amount = item.subcategories.reduce(function (sum, entry) { return sum + Number(entry.amount || 0); }, 0); persistBudgetColumns(); } }; });
    host.querySelectorAll('[data-budget-sub-delete]').forEach(function (button) { button.onclick = function () { var item = state.budgetCategories.find(function (entry) { return String(entry.id) === button.dataset.budgetSubDelete; }); if (!item) return; var removed = item.subcategories.find(function (entry) { return String(entry.id) === button.dataset.subId; }); if (removed) state.expenses.forEach(function (expense) { var parts = expenseCategoryParts(expense.category); if (parts.category === item.name && parts.subcategory === removed.name) expense.category = item.name; }); item.subcategories = item.subcategories.filter(function (entry) { return String(entry.id) !== button.dataset.subId; }); if (item.subcategories.length) item.amount = item.subcategories.reduce(function (sum, entry) { return sum + Number(entry.amount || 0); }, 0); persistBudgetColumns(); }; });
    renderBudgetCharts();
  }
  function compressedReceipt(file) { return new Promise(function (resolve) { var reader = new FileReader(); reader.onload = function () { var image = new Image(); image.onload = function () { var scale = Math.min(1, 1200 / Math.max(image.width, image.height)); var canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale)); canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); resolve(canvas.toDataURL('image/jpeg', .72)); }; image.onerror = function () { resolve(''); }; image.src = reader.result; }; reader.onerror = function () { resolve(''); }; reader.readAsDataURL(file); }); }
  function storedReceipt(file) { if (file.type.indexOf('image/') === 0) return compressedReceipt(file); return new Promise(function (resolve) { var reader = new FileReader(); reader.onload = function () { resolve(String(reader.result || '')); }; reader.onerror = function () { resolve(''); }; reader.readAsDataURL(file); }); }
  function previewReceipt(file, panel) {
    var preview = panel.querySelector('[data-receipt-preview]');
    if (!preview) return;
    var oldUrl = preview.dataset.objectUrl;
    delete preview.dataset.objectUrl;
    preview.hidden = true;
    preview.innerHTML = '';
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    if (!file) return;
    var url = URL.createObjectURL(file);
    preview.dataset.objectUrl = url;
    preview.hidden = false;
    preview.innerHTML = '<img src="' + url + '" alt="תצוגה מקדימה של הקבלה"><span dir="auto" title="' + escapeHtml(file.name) + '">' + escapeHtml(file.name) + '</span>';
  }
  function fileToBase64(file) { return new Promise(function (resolve, reject) { var reader = new FileReader(); reader.onload = function () { resolve(String(reader.result).split(',')[1]); }; reader.onerror = reject; reader.readAsDataURL(file); }); }
  function loadTesseract() { if (window.Tesseract) return Promise.resolve(window.Tesseract); if (window.__travelMateTesseract) return window.__travelMateTesseract; window.__travelMateTesseract = new Promise(function (resolve, reject) { var script = document.createElement('script'); script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'; script.onload = function () { resolve(window.Tesseract); }; script.onerror = reject; document.head.appendChild(script); }); return window.__travelMateTesseract; }
  function receiptFromText(text) {
    var normalized = String(text || '').replace(/,/g, '.'); var lines = normalized.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean); var totalLines = lines.filter(function (line) { return /total|amount|grand|סה.?כ|סך.?הכל|לתשלום/i.test(line); }); var source = totalLines.length ? totalLines.join(' ') : normalized; var amounts = (source.match(/\d{1,6}(?:[ .]\d{3})*(?:\.\d{2})/g) || []).map(function (value) { return Number(value.replace(/\s/g, '')); }).filter(function (value) { return value > 0 && value < 1000000; }); var amount = amounts.length ? Math.max.apply(Math, amounts) : 0;
    var currency = /₪|ILS|NIS|ש.?ח/i.test(normalized) ? 'ILS' : /€|EUR/i.test(normalized) ? 'EUR' : /£|GBP/i.test(normalized) ? 'GBP' : /\$|USD/i.test(normalized) ? 'USD' : 'EUR'; var dateMatch = normalized.match(/\b(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})\b/); var date = ''; if (dateMatch) { var year = Number(dateMatch[3]); if (year < 100) year += 2000; date = String(year).padStart(4, '0') + '-' + dateMatch[2].padStart(2, '0') + '-' + dateMatch[1].padStart(2, '0'); }
    var merchant = lines.find(function (line) { return line.length > 2 && !/^\d|invoice|receipt|קבלה|חשבונית/i.test(line); }) || ''; var category = /hotel|hostel|מלון|לינה/i.test(normalized) ? 'לינה' : /taxi|uber|train|bus|metro|מונית|רכבת|אוטובוס/i.test(normalized) ? 'תחבורה' : /restaurant|cafe|food|מסעד|קפה|אוכל/i.test(normalized) ? 'אוכל' : /museum|ticket|כרטיס|מוזיאון|אטרקציה/i.test(normalized) ? 'אטרקציות' : /shop|store|קניות|חנות/i.test(normalized) ? 'קניות' : 'אחר'; return { amount: amount, currency: currency, merchant: merchant.slice(0, 160), date: date, category: category };
  }
  function applyReceipt(form, receipt, untouched) {
    // Amount and currency describe one value. Preserve both if either was edited during the scan.
    if (untouched('amount') && untouched('currency')) {
      if (receipt.amount) form.amount.value = Number(receipt.amount).toFixed(2);
      if (receipt.currency && form.currency.querySelector('option[value="' + receipt.currency + '"]')) form.currency.value = receipt.currency;
    }
    if (untouched('category') && receipt.category && [].slice.call(form.category.options).some(function (option) { return option.value === receipt.category; })) form.category.value = receipt.category;
    if (untouched('date') && receipt.date) form.date.value = receipt.date;
    if (untouched('note') && receipt.merchant) form.note.value = receipt.merchant;
  }
  async function localReceiptScan(file, status, current) {
    status.textContent = 'הענן לא זמין — מבצע סריקה מקומית במכשיר…';
    var tesseract = await loadTesseract();
    if (!current()) return null;
    var result = await tesseract.recognize(file, 'heb+eng', { logger: function (progress) {
      if (current() && progress.status === 'recognizing text') status.textContent = 'סורק במכשיר… ' + Math.round(progress.progress * 100) + '%';
    } });
    return receiptFromText(result.data && result.data.text);
  }
  async function scanReceipt(form, panel, receiptScan) {
    var context = experienceContext(), file = selectedReceiptFile(form), editingId = form.dataset.editingId;
    var sequence = ++receiptScan.sequence;
    var revisions = Object.assign({}, receiptScan.revisions);
    var route = location.pathname + location.search;
    function untouched(field) { return receiptScan.revisions[field] === revisions[field]; }
    function current() {
      return sequence === receiptScan.sequence && experienceIsCurrent(context) && !form.hidden &&
        location.pathname + location.search === route && form.dataset.editingId === editingId &&
        selectedReceiptFile(form) === file;
    }
    if (!current()) return;
    var status = panel.querySelector('[data-receipt-status]'); if (!file) { status.textContent = 'צלם קבלה או העלה קובץ לפני הסריקה.'; return; } if (file.size > 5 * 1024 * 1024) { status.textContent = 'לסריקה חכמה יש לבחור תמונה עד 5MB.'; return; } status.textContent = 'סורק את הקבלה…';
    try {
      if (!cloud) throw new Error('cloud-unavailable');
      var client = await cloud.getClient();
      if (!current()) return;
      var data = await fileToBase64(file);
      if (!current()) return;
      var result = await client.functions.invoke('travel-assistant', { body: { receipt: { mimeType: file.type || 'image/jpeg', data: data } } });
      if (!current()) return;
      if (result.error || !result.data || !result.data.receipt) throw result.error || new Error('scan-failed');
      applyReceipt(form, result.data.receipt, untouched); status.textContent = 'הסריקה הושלמה. בדוק את הסכום והפרטים לפני השמירה.';
    } catch (error) {
      if (!current()) return;
      try {
        var localReceipt = await localReceiptScan(file, status, current);
        if (!localReceipt || !current()) return;
        applyReceipt(form, localReceipt, untouched); status.textContent = localReceipt.amount ? 'הסריקה המקומית הושלמה. בדוק את הפרטים לפני השמירה.' : 'הטקסט זוהה, אך הסכום לא היה ברור. הזן אותו ידנית.';
      } catch (localError) { if (current()) status.textContent = 'הסריקה החכמה לא זמינה כרגע. אפשר לראות את הקבלה ולהקליד את הפרטים ידנית.'; }
    }
  }
  function pendingExpenseConversions(expenses) { return (expenses || state.expenses).some(function (expense) { var amount = Number(expense.amount || 0); if (!expense.currency || expense.currency === 'EUR' || amount === 0) return false; var raw = state.rates[expense.currency]; var rate = (typeof raw === 'number' || (typeof raw === 'string' && raw.trim())) ? Number(raw) : 0; return !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(amount / rate); }); }
  function pendingLocalConversion(euros) {
    if (!Number.isFinite(euros)) return true;
    if (!euros || state.localCurrency === 'EUR') return false;
    var rate = positiveFxRate(state.rates[state.localCurrency]);
    return !rate || !Number.isFinite(euros * rate);
  }
  function pendingBudgetAmounts() {
    if (pendingExpenseConversions()) return true;
    var frame = !state.budgetUnlimited && state.trip?.budgetSpecified !== false ? Number(state.trip?.budget || 0) : 0;
    var spent = state.expenses.reduce(function (sum, expense) { return sum + expenseInEuros(expense); }, 0);
    return pendingLocalConversion(frame) || pendingLocalConversion(spent);
  }
  function expenseInEuros(expense) { var amount = Number(expense.amount || 0); if (expense.currency === 'EUR' || !expense.currency) return amount; var raw = state.rates[expense.currency]; var rate = (typeof raw === 'number' || (typeof raw === 'string' && raw.trim())) ? Number(raw) : 0; var converted = Number.isFinite(rate) && rate > 0 ? amount / rate : NaN; return Number.isFinite(converted) ? converted : 0; }
  function renderExpenseList() {
    var summary = document.querySelector('[data-expense-summary]'); if (!summary) return; var total = state.expenses.reduce(function (sum, expense) { return sum + expenseInEuros(expense); }, 0);
    var localTotal = state.localCurrency === 'EUR' ? total : localFromEuros(total);
    summary.innerHTML = '<div><small>נרשם עד עכשיו</small><strong>' + money(localTotal, state.localCurrency) + '</strong><span>' + (state.rate ? 'כ־' + money(shekels(total), 'ILS') + ' כולל עמלה' : 'ההמרה לשקלים מתעדכנת') + '</span></div><b>' + state.expenses.length + ' הוצאות</b>';
    var summaryConversion = summary.querySelector('span');
    var secondaryTotal = convertCurrency(total, 'EUR', state.secondaryCurrency);
    if (summaryConversion) summaryConversion.textContent = currencyConversionReady('EUR', state.secondaryCurrency) ? 'כ־' + money(secondaryTotal, state.secondaryCurrency) + (state.rateEstimated ? ' · אומדן מתאריך ' + formatRateDate(state.rateDate) : ' לפי שער עדכני') : 'שערי המטבע מתעדכנים…';
    if (pendingExpenseConversions() || pendingLocalConversion(total)) { summary.querySelector('strong').textContent = 'ממתין לשער'; if (summaryConversion) summaryConversion.textContent = 'ההוצאות נשמרו במטבע המקורי; הסכום הכולל עדיין אינו זמין.'; }
    var records = document.querySelector('[data-expense-records]');
    if (records) {
      var codes = [state.secondaryCurrency, 'ILS', 'EUR', 'USD', 'GBP', state.localCurrency].filter(function (code, index, list) { return code && list.indexOf(code) === index; });
      var grouped = state.expenses.reduce(function (result, expense) { var category = expenseCategoryParts(expense.category).category; (result[category] = result[category] || []).push(expense); return result; }, Object.create(null));
      var categoryHtml = Object.keys(grouped).map(function (category) {
        var items = grouped[category].slice().reverse(); var categoryTotal = items.reduce(function (sum, expense) { return sum + expenseInEuros(expense); }, 0); var categoryLocal = state.localCurrency === 'EUR' ? categoryTotal : localFromEuros(categoryTotal);
        var rows = items.map(function (expense) {
          var hasReceipt = Boolean(expense.receiptPath || expense.receiptData || expense.receiptLocalKey); var parts = expenseCategoryParts(expense.category); var receiptLabel = expense.receiptName || 'ללא קבלה מצורפת'; var secondary = convertCurrency(Number(expense.amount || 0), expense.currency || 'EUR', state.secondaryCurrency);
          var secondaryText = secondary && state.secondaryCurrency !== (expense.currency || 'EUR') ? '<small class="expense-secondary">כ־' + money(secondary, state.secondaryCurrency) + '</small>' : '';
          return '<details class="expense-record" data-expense-id="' + escapeHtml(expense.id) + '"><summary><span class="expense-record-icon"><i class="fa-solid ' + (hasReceipt ? 'fa-receipt' : 'fa-wallet') + '"></i></span><span class="expense-record-title"><strong>' + escapeHtml(expense.note || 'הוצאה') + '</strong><small>' + escapeHtml(parts.subcategory || parts.category) + ' · ' + escapeHtml(expense.date || 'ללא תאריך') + '</small></span><span class="expense-record-price"><b>' + money(expense.amount, expense.currency || 'EUR') + '</b>' + secondaryText + '</span><i class="fa-solid fa-chevron-down expense-record-chevron"></i></summary><div class="expense-record-body"><dl><div><dt>מחיר כולל</dt><dd>' + money(expense.amount, expense.currency || 'EUR') + secondaryText + '</dd></div><div><dt>מטבע</dt><dd>' + escapeHtml(expense.currency || 'EUR') + '</dd></div><div><dt>קטגוריה</dt><dd>' + escapeHtml(expense.category || 'אחר') + '</dd></div><div><dt>תאריך</dt><dd>' + escapeHtml(expense.date || 'לא הוזן') + '</dd></div><div class="wide"><dt>קובץ קבלה</dt><dd class="expense-receipt-name">' + escapeHtml(receiptLabel) + (expense.receiptPending ? '<small> שמור במכשיר · ממתין לסנכרון פרטי</small>' : '') + '</dd></div></dl>' + (!hasReceipt && expense.receiptName ? '<p class="expense-receipt-warning">שם הקובץ הישן נשמר, אך תוכן הקבלה לא נשמר בעבר. יש לצרף אותה מחדש כדי לצפות או להוריד.</p>' : '') + '<div class="expense-record-actions"><button type="button" data-expense-edit="' + escapeHtml(expense.id) + '"><i class="fa-solid fa-pen"></i> עריכת הוצאה</button>' + (hasReceipt ? '<button type="button" data-expense-view="' + escapeHtml(expense.id) + '"><i class="fa-solid fa-eye"></i> צפייה בקבלה</button><button type="button" data-expense-download="' + escapeHtml(expense.id) + '"><i class="fa-solid fa-download"></i> הורדת קבלה</button>' : '') + '<button type="button" class="danger" data-expense-delete="' + escapeHtml(expense.id) + '"><i class="fa-solid fa-trash"></i> מחיקת הוצאה</button></div></div></details>';
        }).join('');
        return '<details class="expense-category-group"><summary><span><i class="fa-solid fa-chevron-down"></i><strong>' + escapeHtml(category) + '</strong><small>' + items.length + ' הוצאות</small></span><b>' + (pendingExpenseConversions(items) || pendingLocalConversion(categoryTotal) ? 'ממתין לשער' : money(categoryLocal, state.localCurrency)) + '</b></summary><div class="expense-category-items">' + rows + '</div></details>';
      }).join('');
      records.innerHTML = state.expenses.length ? '<header><div><small>מתחת לתכנון מול ביצוע</small><strong>הוצאות וקבלות לפי קטגוריה</strong></div><label class="expense-secondary-picker"><span>מטבע משני</span><select data-expense-secondary-currency>' + codes.map(function (code) { return '<option value="' + code + '"' + (code === state.secondaryCurrency ? ' selected' : '') + '>' + code + '</option>'; }).join('') + '</select></label></header>' + categoryHtml : '<div class="expense-record-empty"><i class="fa-solid fa-receipt"></i><strong>עדיין אין קבלות</strong><span>קבלה שתסרוק ותשמור תופיע כאן לפי הקטגוריה שלה.</span></div>';
      var secondarySelect = records.querySelector('[data-expense-secondary-currency]'); if (secondarySelect) secondarySelect.onchange = async function () { state.secondaryCurrency = secondarySelect.value; if (!await admitExperienceEdit()) return; writeJson(storageKey('secondary-currency'), state.secondaryCurrency); renderExpenseList(); };
      records.querySelectorAll('[data-expense-view]').forEach(function (button) { button.onclick = function () { openExpenseReceipt(button.dataset.expenseView); }; });
      records.querySelectorAll('[data-expense-download]').forEach(function (button) { button.onclick = function () { downloadExpenseReceipt(button.dataset.expenseDownload); }; });
      records.querySelectorAll('[data-expense-edit]').forEach(function (button) { button.onclick = function () { editExpense(button.dataset.expenseEdit); }; });
      records.querySelectorAll('[data-expense-delete]').forEach(function (button) { button.onclick = function () { deleteExpense(button.dataset.expenseDelete); }; });
    }
    renderBudgetCharts();
  }
  function expenseById(id) { return state.expenses.find(function (expense) { return String(expense.id) === String(id); }); }
  var activeReceiptModal = null;
  var receiptPreviewRequest = 0;
  function releaseReceiptModal(modal) {
    if (!modal) return;
    var url = modal.dataset.objectUrl;
    modal.remove();
    delete modal.dataset.objectUrl;
    if (url) URL.revokeObjectURL(url);
    if (modal === activeReceiptModal) {
      activeReceiptModal = null;
      document.body.classList.remove('receipt-preview-open');
    }
  }
  function closeReceiptPreview() {
    receiptPreviewRequest += 1;
    releaseReceiptModal(activeReceiptModal);
  }
  function renderReceiptModal(modal, expense, blob) {
    var url = modal.dataset.objectUrl;
    var type = String(expense.receiptType || blob.type || '').toLowerCase();
    var name = expense.receiptName || ('receipt-' + expense.id + (type.indexOf('pdf') >= 0 ? '.pdf' : '.jpg'));
    modal.className = 'receipt-preview-backdrop';
    modal.dataset.receiptModal = '';
    modal.innerHTML = '<article class="receipt-preview" role="dialog" aria-modal="true" aria-labelledby="receipt-preview-title"><header><div><small>קבלה שמורה ומוגנת</small><h3 id="receipt-preview-title">' + escapeHtml(name) + '</h3></div><button type="button" data-receipt-preview-close aria-label="סגירה"><i class="fa-solid fa-xmark"></i></button></header><div class="receipt-preview-stage" data-receipt-preview-stage></div><footer><button type="button" data-receipt-preview-download><i class="fa-solid fa-download"></i> הורדה למכשיר</button><a href="' + url + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> פתיחה חיצונית</a></footer></article>';
    var stage = modal.querySelector('[data-receipt-preview-stage]');
    if (type.indexOf('pdf') >= 0 || /\.pdf$/i.test(name)) {
      var frame = document.createElement('iframe');
      frame.src = url + '#view=FitH';
      frame.title = 'תצוגה מקדימה של ' + name;
      stage.appendChild(frame);
    } else if (type.indexOf('image/') === 0 || /\.(jpe?g|png|webp|gif|heic)$/i.test(name)) {
      var image = document.createElement('img');
      image.src = url;
      image.alt = 'קבלה: ' + name;
      stage.appendChild(image);
    } else {
      stage.innerHTML = '<div class="receipt-preview-fallback"><i class="fa-solid fa-file-shield"></i><strong>לא ניתן להציג סוג קובץ זה בתוך האפליקציה</strong><span>אפשר להוריד אותו או לפתוח אותו ביישום מתאים.</span></div>';
    }
    modal.addEventListener('click', function (event) {
      if (modal !== activeReceiptModal) return;
      if (event.target === modal || event.target.closest('[data-receipt-preview-close]')) closeReceiptPreview();
      if (event.target.closest('[data-receipt-preview-download]')) downloadExpenseReceipt(expense.id);
    });
  }
  function showReceiptPreview(expense, blob) {
    var previous = activeReceiptModal;
    var modal = document.createElement('section');
    modal.dataset.objectUrl = URL.createObjectURL(blob);
    try {
      renderReceiptModal(modal, expense, blob);
      document.body.appendChild(modal);
      document.body.classList.add('receipt-preview-open');
      activeReceiptModal = modal;
    } catch (error) {
      releaseReceiptModal(modal);
      throw error;
    }
    releaseReceiptModal(previous);
  }
  function receiptReadIsCurrent(context, request, route, expense) {
    if (request !== receiptPreviewRequest || route !== location.pathname + location.search || !experienceIsCurrent(context)) return false;
    var current = expenseById(expense.id);
    return Boolean(current && current.receiptPath === expense.receiptPath &&
      current.receiptData === expense.receiptData && current.receiptLocalKey === expense.receiptLocalKey);
  }
  async function openExpenseReceipt(id) {
    var context = experienceContext(), route = location.pathname + location.search;
    if (!experienceIsCurrent(context)) return;
    var request = ++receiptPreviewRequest;
    var expense = expenseById(id);
    if (!expense || (!expense.receiptPath && !expense.receiptData && !expense.receiptLocalKey)) return toast('קובץ הקבלה אינו זמין.');
    expense = Object.assign({}, expense);
    try {
      var blob = await receiptBlob(expense);
      if (!receiptReadIsCurrent(context, request, route, expense)) return;
      if (!blob) throw new Error('RECEIPT_NOT_FOUND');
      showReceiptPreview(expense, blob);
    } catch (error) {
      if (receiptReadIsCurrent(context, request, route, expense))
        toast('לא הצלחנו לפתוח את הקבלה. ודא שהחשבון מחובר או נסה מהמכשיר שבו היא נשמרה.');
    }
  }
  async function downloadExpenseReceipt(id) {
    var context = experienceContext(), route = location.pathname + location.search, request = receiptPreviewRequest;
    if (!experienceIsCurrent(context)) return;
    var expense = expenseById(id);
    if (!expense || (!expense.receiptPath && !expense.receiptData && !expense.receiptLocalKey)) return toast('קובץ הקבלה אינו זמין.');
    expense = Object.assign({}, expense);
    try {
      var blob = await receiptBlob(expense);
      if (!receiptReadIsCurrent(context, request, route, expense)) return;
      if (!blob) throw new Error('RECEIPT_NOT_FOUND');
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = expense.receiptName || ('receipt-' + expense.id + (String(expense.receiptType).indexOf('pdf') >= 0 ? '.pdf' : '.jpg'));
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    } catch (error) {
      if (receiptReadIsCurrent(context, request, route, expense))
        toast('לא הצלחנו להוריד את הקבלה. נסה מהמכשיר שבו היא נשמרה.');
    }
  }
  function editExpense(id) {
    var expense = expenseById(id), form = document.querySelector('[data-receipt-form]');
    if (!expense || !form || form.getAttribute('aria-busy') === 'true') return;
    var expenseId = String(expense.id);
    if (form.hidden || form.dataset.editingId !== expenseId) form.reset();
    form.dataset.editingId = expenseId;
    form.amount.value = expense.amount || '';
    form.currency.value = expense.currency || state.localCurrency;
    form.category.value = expense.category || 'אחר';
    form.date.value = expense.date || localDateValue();
    form.note.value = expense.note || '';
    form.hidden = false;
    var status = document.querySelector('[data-receipt-status]');
    if (status) status.textContent = expense.receiptName ? 'הקבלה הקיימת תישמר, אלא אם תצלם או תעלה קובץ חדש.' : 'ערוך את הפרטים ושמור את ההוצאה.';
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function deleteExpense(id) { var context = experienceContext(); if (!experienceIsCurrent(context)) return; var expense = expenseById(id); if (!expense || !window.confirm('למחוק את ההוצאה ואת הקבלה המצורפת?')) return; try { await persistReceiptRemoval(context, expense); } catch (error) { return toast('מחיקת הקבלה מהאחסון הפרטי נכשלה. נסה שוב.'); } if (!experienceIsCurrent(context)) return; renderExpenseList(); renderBudgetColumns(); renderSummary(); toast('ההוצאה הוסרה במכשיר. ניקוי הקבלה ממתין לאימות.'); }

  function createMemoriesSection() {
    var content = document.querySelector('.content'); if (!content || document.getElementById('memories')) return; var section = document.createElement('section'); section.id = 'memories'; section.className = 'section trip-memories';
    section.innerHTML = '<div class="section-head"><div><p>תמונות, רגעים וסיפור המסע</p><h1>אלבום וסיכום הטיול</h1></div></div><div class="memory-layout"><article class="album-card"><span class="memory-icon"><i class="fa-brands fa-google"></i></span><h2>אלבום Google Photos</h2><p>הדבק קישור לאלבום משותף של הטיול. הקישור נשמר עם הטיול, והתמונות נשארות ב־Google Photos.</p><form data-album-form><input name="url" type="url" inputmode="url" placeholder="https://photos.app.goo.gl/…"><button type="submit">שמירת קישור</button></form><div class="album-actions" data-album-actions></div><small>חיבור מלא לבחירת תמונות דורש הרשאת Google Photos Picker; קישור משותף הוא החיבור הפשוט והפרטי ביותר כעת.</small></article><article class="memory-card"><span class="memory-icon"><i class="fa-solid fa-pen-fancy"></i></span><h2>רגע מהטיול</h2><form data-memory-form><textarea name="note" maxlength="500" placeholder="מה תרצה לזכור מהיום?"></textarea><label class="memory-file-picker"><input name="attachments" type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"><i class="fa-solid fa-paperclip"></i><span><strong>הוספת תמונות או מסמכים</strong><small>עד 5 קבצים, 25MB לכל קובץ · נשמר ישירות עם הרגע, ללא הכספת</small></span></label><div class="memory-file-selection" data-memory-file-selection hidden></div><p class="memory-upload-status" data-memory-upload-status></p><button type="submit">שמירת רגע</button></form><div class="memory-list" data-memory-list></div></article></div><article class="trip-summary-card"><div><small>יומן מסע אוטומטי</small><h2>סיכום הטיול</h2><p>נבנה מהיעד, הזיכרונות וההוצאות ששמרת.</p></div><div class="trip-summary-text" data-trip-summary></div><div class="trip-summary-actions"><button type="button" data-summary-refresh><i class="fa-solid fa-rotate"></i> רענון</button><button type="button" data-summary-ai><i class="fa-solid fa-wand-magic-sparkles"></i> שדרוג עם Mate</button><button type="button" data-summary-copy><i class="fa-regular fa-copy"></i> העתקה</button></div></article>';
    var external = content.querySelector('.external-resources'); if (external) content.insertBefore(section, external); else content.appendChild(section);
    var albumForm = section.querySelector('[data-album-form]');
    albumForm.url.value = state.albumUrl;
    albumForm.onsubmit = async function (event) {
      event.preventDefault();
      var url = event.target.url.value.trim();
      if (url && !/^https:\/\/(photos\.app\.goo\.gl|photos\.google\.com)\//i.test(url)) return toast('יש להזין קישור תקין של Google Photos.');
      if (await saveAlbumLink(url)) toast('קישור האלבום נשמר עם הטיול.');
    };
    var memoryForm = section.querySelector('[data-memory-form]');
    memoryForm.attachments.onchange = function () { renderSelectedMemoryFiles(memoryForm); };
    memoryForm.onsubmit = async function (event) {
      event.preventDefault();
      var context = experienceContext(); if (!experienceIsCurrent(context)) return;
      var files = Array.prototype.slice.call(memoryForm.attachments.files || []);
      var note = memoryForm.note.value.trim();
      var status = section.querySelector('[data-memory-upload-status]');
      if (!note && !files.length) return toast('כתוב זיכרון או בחר קובץ לצירוף.');
      if (files.length > 5) return toast('אפשר לצרף עד 5 קבצים לכל רגע.');
      if (files.some(function (file) { return file.size > 25 * 1024 * 1024; })) return toast('כל קובץ יכול להיות בגודל של עד 25MB.');
      var submit = memoryForm.querySelector('button[type="submit"]');
      submit.disabled = true; status.textContent = files.length ? 'מעלה את הקבצים ושומר את הרגע…' : 'שומר את הרגע…';
      try {
        var memoryId = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);
        var attachments = [];
        for (var index = 0; index < files.length; index += 1) { attachments.push(await storeMemoryAttachment(files[index], memoryId)); if (!experienceIsCurrent(context)) return; }
        var memoryNow = new Date();
        state.memories.push({ id: memoryId, note: note || 'קובץ מצורף', date: memoryNow.toISOString(), localDate: localDateValue(memoryNow), attachments: attachments });
        if (!await admitExperienceEdit()) return; writeJson(storageKey('memories'), state.memories); memoryForm.reset(); renderSelectedMemoryFiles(memoryForm); status.textContent = ''; renderMemories(); renderSummary(); toast('הרגע והקבצים נשמרו.');
      } catch (error) { if (experienceIsCurrent(context)) status.textContent = 'לא הצלחנו לשמור את הקובץ. בדוק את החיבור ונסה שוב.'; }
      finally { if (experienceIsCurrent(context)) submit.disabled = false; }
    };
    section.querySelector('[data-summary-refresh]').onclick = renderSummary; section.querySelector('[data-summary-ai]').onclick = function () { var prompt = buildSummaryPrompt(); if (prompt) window.TravelMateEvents.emit(window.TravelMateEvents.names.askAi, { prompt: prompt, source: 'trip-summary' }); }; section.querySelector('[data-summary-copy]').onclick = function () { var text = section.querySelector('[data-trip-summary]').innerText; navigator.clipboard && navigator.clipboard.writeText(text).then(function () { toast('סיכום הטיול הועתק.'); }); };
    renderAlbumActions(); renderMemories(); renderSummary(); setupCollapsibleSections();
  }
  function renderAlbumActions() {
    var host = document.querySelector('[data-album-actions]');
    if (!host) return;
    host.innerHTML = state.albumUrl ? '<a href="' + escapeHtml(state.albumUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> פתיחת האלבום</a><button type="button" data-album-remove>הסרת קישור</button>' : '<a href="https://photos.google.com/" target="_blank" rel="noopener"><i class="fa-solid fa-plus"></i> יצירת אלבום ב־Google Photos</a>';
    var remove = host.querySelector('[data-album-remove]');
    if (remove) remove.onclick = async function () {
      if (!remove.isConnected || !await saveAlbumLink('')) return;
      var form = document.querySelector('[data-album-form]');
      if (form) form.url.value = state.albumUrl;
    };
  }
  function renderSelectedMemoryFiles(form) { var host = document.querySelector('[data-memory-file-selection]'); if (!host) return; var files = Array.prototype.slice.call(form.attachments.files || []); host.hidden = !files.length; host.innerHTML = files.map(function (file) { return '<span><i class="fa-solid ' + (file.type.indexOf('image/') === 0 ? 'fa-image' : 'fa-file') + '"></i>' + escapeHtml(file.name) + ' <small>' + Math.max(1, Math.round(file.size / 1024)) + 'KB</small></span>'; }).join(''); }
  function safeFileName(name) { return String(name || 'file').normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-120) || 'file'; }
  function memoryDatabase() { return new Promise(function (resolve, reject) { var request = indexedDB.open('travelmate-memory-files', 1); request.onupgradeneeded = function () { if (!request.result.objectStoreNames.contains('files')) request.result.createObjectStore('files'); }; request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { reject(request.error); }; }); }
  async function putLocalMemoryFile(key, file) {
    var database = await memoryDatabase();
    try {
      await new Promise(function (resolve, reject) {
        var transaction = database.transaction('files', 'readwrite');
        transaction.oncomplete = function () { resolve(); };
        transaction.onerror = transaction.onabort = function () { reject(transaction.error || new Error('MEMORY_SAVE_FAILED')); };
        transaction.objectStore('files').put(file, key);
      });
    } finally { database.close(); }
  }
  async function getLocalMemoryFile(key) {
    var database = await memoryDatabase();
    try {
      return await new Promise(function (resolve, reject) {
        var request = database.transaction('files').objectStore('files').get(key);
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
      });
    } finally { database.close(); }
  }
  async function deleteLocalMemoryFile(key) { var database = await memoryDatabase(); return new Promise(function (resolve, reject) { var transaction = database.transaction('files', 'readwrite'); transaction.objectStore('files').delete(key); transaction.oncomplete = function () { database.close(); resolve(); }; transaction.onerror = transaction.onabort = function () { database.close(); reject(transaction.error || new Error('MEMORY_DELETE_FAILED')); }; }); }
  async function storeMemoryAttachment(file, memoryId) {
    var context = experienceContext(); assertExperienceCurrent(context);
    try {
      var access = await privateStorageAccess();
      assertExperienceCurrent(context);
      if (context.userId !== String(access.session.user.id)) throw new Error('AUTH_CONTEXT_CHANGED');
      var path = access.session.user.id + '/memories/' + encodeURIComponent(tripId()) + '/' + memoryId + '/' + Date.now() + '-' + safeFileName(file.name);
      var result = await access.client.storage.from('travel-documents').upload(path, file, { contentType: 'application/octet-stream', cacheControl: '0', upsert: false });
      assertExperienceCurrent(context);
      if (result.error) throw result.error;
      return { name: file.name, type: file.type || 'application/octet-stream', size: file.size, storagePath: path, cloud: true };
    } catch (error) {
      assertExperienceCurrent(context);
      var key = (activeOwnerId() || 'guest') + ':' + tripId() + ':' + memoryId + ':' + Date.now() + ':' + Math.random().toString(36).slice(2);
      await putLocalMemoryFile(key, file);
      assertExperienceCurrent(context);
      return { name: file.name, type: file.type || 'application/octet-stream', size: file.size, localKey: key, local: true };
    }
  }
  async function openMemoryAttachment(attachment) {
    var context = experienceContext(); if (!experienceIsCurrent(context)) return;
    try {
      var url = '';
      if (attachment.cloud) {
        var access = await privateStorageAccess();
        if (!experienceIsCurrent(context)) return;
        var signed = await access.client.storage.from('travel-documents').createSignedUrl(attachment.storagePath, 300);
        if (signed.error || !signed.data) throw signed.error || new Error('missing-url'); url = signed.data.signedUrl;
      } else {
        var blob = await getLocalMemoryFile(attachment.localKey);
        if (!experienceIsCurrent(context)) return;
        if (!blob) throw new Error('missing-file');
        url = URL.createObjectURL(blob);
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      }
      if (!experienceIsCurrent(context)) return;
      var link = document.createElement('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener'; link.click();
    } catch (error) { if (experienceIsCurrent(context)) toast('הקובץ אינו זמין במכשיר הזה כרגע.'); }
  }
  async function removeMemory(memoryId) {
    var context = experienceContext(); if (!experienceIsCurrent(context)) return;
    if (memoryId == null || !String(memoryId).trim()) return;
    var matches = state.memories.filter(function (item) { return item?.id != null && String(item.id) === String(memoryId); });
    if (matches.length !== 1) return;
    var memory = matches[0];
    // Storage has no conditional retirement of a file's last durable reference.
    // Keep attached files and their metadata together until that can be verified.
    if (memory.attachments != null && (!Array.isArray(memory.attachments) || memory.attachments.length)) {
      toast('הרגע והקבצים נשמרו. מחיקת רגע עם קבצים מצורפים ממתינה לאימות בטוח של הסרת ההפניות.');
      return;
    }
    if (localTextRow(memory)) return;
    var prior = state.memories;
    var retained = prior.filter(function (item) { return item !== memory; });
    state.memories = retained;
    try {
      if (!await saveTripData(null, false, undefined, true)) throw new Error('MEMORY_SAVE_UNCONFIRMED');
    } catch (error) {
      if (experienceIsCurrent(context) && state.memories === retained) {
        state.memories = prior;
        toast('לא התקבל אישור לשמירת השינוי ברשימת הרגעים.');
      }
      return;
    }
    if (!experienceIsCurrent(context)) return;
    writeJson(storageKey('memories'), state.memories); renderMemories(); renderSummary();
  }
  function memoryDateLabel(memory) {
    var local = String(memory && memory.localDate || '');
    var value = /^\d{4}-\d{2}-\d{2}$/.test(local) ? new Date(local + 'T12:00:00') : new Date(memory && memory.date || Date.now());
    return new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium' }).format(value);
  }
  function renderMemories() {
    var host = document.querySelector('[data-memory-list]'); if (!host) return;
    host.innerHTML = state.memories.length ? state.memories.slice().reverse().map(function (memory) {
      var attachments = Array.isArray(memory.attachments) ? memory.attachments : [];
      return '<article><header><span>' + memoryDateLabel(memory) + '</span><button type="button" data-memory-delete="' + escapeHtml(memory.id) + '" aria-label="מחיקת הרגע"><i class="fa-solid fa-trash"></i></button></header><p>' + escapeHtml(memory.note) + '</p>' + (attachments.length ? '<div class="memory-attachments">' + attachments.map(function (attachment, index) { return '<button type="button" data-memory-id="' + escapeHtml(memory.id) + '" data-memory-attachment="' + index + '"><i class="fa-solid ' + (String(attachment.type).indexOf('image/') === 0 ? 'fa-image' : 'fa-file-lines') + '"></i><span>' + escapeHtml(attachment.name) + '<small>' + (attachment.local ? 'נשמר במכשיר' : 'נשמר בענן הפרטי') + '</small></span></button>'; }).join('') + '</div>' : '') + '</article>';
    }).join('') : '<div class="trip-experience-empty">עדיין לא נשמרו רגעים.</div>';
    host.querySelectorAll('[data-memory-attachment]').forEach(function (button) { button.onclick = function () { var memory = state.memories.find(function (item) { return String(item.id) === String(button.dataset.memoryId); }); if (memory && memory.attachments[Number(button.dataset.memoryAttachment)]) openMemoryAttachment(memory.attachments[Number(button.dataset.memoryAttachment)]); }; });
    host.querySelectorAll('[data-memory-delete]').forEach(function (button) { button.onclick = function () { if (confirm('למחוק את הרגע ואת הקבצים שצורפו אליו?')) removeMemory(button.dataset.memoryDelete); }; });
  }
  function canUseExperienceSummary(context) {
    return experienceIsCurrent(context) && String(context.trip?.ownerId || '') === context.userId;
  }
  // Match the accepted Analytics and Replay amount contract, even when neither module is loaded.
  function expenseAmount(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    var amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }
  function summaryExpenses() {
    return state.expenses.filter(function (item) { return expenseAmount(item?.amount) !== null; });
  }
  function summaryCurrency(item) {
    var code = typeof item.currency === 'string' && item.currency.trim().toUpperCase();
    return /^[A-Z]{3}$/.test(code) ? code : null;
  }
  function summaryTotal(expenses, target) {
    if (!/^[A-Z]{3}$/.test(target)) return null;
    var total = 0;
    for (var expense of expenses) {
      var amount = expenseAmount(expense.amount), code = summaryCurrency(expense);
      if (amount === null || !code) return null;
      if (amount !== 0 && code !== target) {
        var from = code === 'EUR' ? 1 : state.rates?.[code];
        var to = target === 'EUR' ? 1 : state.rates?.[target];
        if (!Number.isFinite(from) || from <= 0 || !Number.isFinite(to) || to <= 0) return null;
        amount = amount / from * to;
      }
      total += amount;
      if (!Number.isFinite(total)) return null;
    }
    return total;
  }
  function summaryText() {
    var context = experienceContext();
    if (!experienceIsCurrent(context)) return '';
    var trip = context.trip;
    if (!canUseExperienceSummary(context)) return [trip.city, trip.country].filter(Boolean).join(', ');
    var expenses = summaryExpenses();
    var lines = ['הטיול ל' + [trip.city, trip.country].filter(Boolean).join(', ') +
      (trip.start && trip.end ? ' התקיים בין ' + trip.start + ' ל־' + trip.end + '.' : '.')];
    if (state.memories.length) lines.push('הרגעים שנשמרו: ' + state.memories.slice(-5).map(function (item) { return item.note; }).join(' · ') + '.');
    if (expenses.length) {
      var localTotal = summaryTotal(expenses, state.localCurrency);
      var amountText = localTotal == null ? '. הסכום הכולל ממתין לשער המרה או לזיהוי המטבע' :
        ' בסכום משוער של ' + money(localTotal, state.localCurrency);
      if (localTotal != null && Number.isFinite(state.rate) && state.rate > 0) {
        var euros = summaryTotal(expenses, 'EUR');
        var ils = euros == null ? null : shekels(euros);
        if (Number.isFinite(ils)) amountText += ' — כ־' + money(ils, 'ILS') + ' כולל עמלת ההמרה שהוגדרה';
      }
      lines.push('נרשמו ' + expenses.length + ' הוצאות' + amountText + '.');
    }
    if (state.albumUrl) lines.push('אלבום התמונות מחובר וזמין לפתיחה מהאפליקציה.');
    if (!state.memories.length && !expenses.length) lines.push('ככל שתשמור זיכרונות והוצאות, הסיכום יהפוך עשיר ומדויק יותר.');
    return lines.join('\n\n');
  }
  function renderSummary() { var host = document.querySelector('[data-trip-summary]'); if (host) host.textContent = summaryText(); }
  function buildSummaryPrompt() { if (!canUseExperienceSummary(experienceContext())) return ''; return 'כתוב סיכום מסע מרגש אך אמיתי לטיול ב' + [state.trip.city, state.trip.country].filter(Boolean).join(', ') + '. השתמש רק בפרטים הבאים. זיכרונות: ' + state.memories.map(function (item) { return item.note; }).join(' | ') + '. הוצאות: ' + summaryExpenses().map(function (item) { return item.category + ' ' + item.amount + ' ' + (summaryCurrency(item) || 'מטבע לא ידוע'); }).join(' | ') + '. כלול פתיחה קצרה, רגעים בולטים, נתון תקציבי וסיום אישי. אל תמציא מקומות או אירועים שלא סופקו.'; }

  async function init() {
    var generation = lifecycleGeneration;
    var readyTrip = null;
    try { readyTrip = window.travelMateTripReady ? await window.travelMateTripReady : null; } catch (error) {}
    if (generation !== lifecycleGeneration) return;
    state.trip = readyTrip ? JSON.parse(JSON.stringify(readyTrip)) : null;
    if (!state.trip) { var heroTitle = clean(document.querySelector('.hero h1') && document.querySelector('.hero h1').textContent); var heroSubtitle = clean(document.querySelector('.hero .hero-copy p') && document.querySelector('.hero .hero-copy p').textContent); state.trip = { id: new URLSearchParams(location.search).get('id') || location.pathname, city: document.querySelector('[data-city]') && clean(document.querySelector('[data-city]').textContent) || heroSubtitle.split('·')[0].trim() || heroTitle || 'היעד', country: document.querySelector('[data-country]') && clean(document.querySelector('[data-country]').textContent) || heroTitle, budget: 0 }; }
    experienceBaseline = JSON.parse(JSON.stringify(state.trip));
    state.localCurrency = countryCurrency(state.trip.country);
    state.budgetUnlimited = typeof state.trip.budgetUnlimited === 'boolean' ? state.trip.budgetUnlimited : readJson(storageKey('budget-unlimited'), false) === true;
    state.secondaryCurrency = state.trip.secondaryCurrency || readJson(storageKey('secondary-currency'), state.localCurrency === 'ILS' ? 'EUR' : 'ILS');
    window.TravelMateCurrency = {
      code: function () { return state.localCurrency; },
      formatFromEuros: function (euros) {
        var value = state.localCurrency === 'EUR' ? Number(euros || 0) : localFromEuros(euros);
        return Number(euros || 0) === 0 || value ? money(value, state.localCurrency) : money(euros, 'EUR');
      }
    };
    state.expenses = localReceiptExpenses(Array.isArray(state.trip.expenses) ? state.trip.expenses : readExperienceJson('expenses', []), []); state.budgetCategories = Array.isArray(state.trip.budgetCategories) ? state.trip.budgetCategories : readExperienceJson('budget-categories', null) || defaultBudgetCategories(); state.memories = Array.isArray(state.trip.memories) ? state.trip.memories : readExperienceJson('memories', []); state.albumUrl = typeof state.trip.photoAlbumUrl === 'string' ? state.trip.photoAlbumUrl : readExperienceJson('album-url', ''); state.fee = Number(state.trip.currencyFee != null ? state.trip.currencyFee : readExperienceJson('currency-fee', 2.5));
    if (legacyBudget) {
      injectCurrencyCards();
      createBudgetTools();
      createCurrencyConverter();
    }
    createMemoriesSection();
    setupCollapsibleSections();
    loadRate();
    if (legacyBudget) {
      if (receiptService) {
        migrateInlineReceipts();
        // An ACK can arrive before the first recovery finishes. Serialize these
        // wakeups so a busy receipt worker never drops the matching retry.
        var receiptTail = Promise.resolve(), lastAck = null;
        function resumeReceipts(event) {
          var scope = experienceContext(), generation = cloud?.currentIdentityGeneration?.();
          var ack = event?.type === 'travelmate:trip-synced' ? event.detail : null;
          if (!experienceIsCurrent(scope)) return;
          function matched() {
            if (!ack || String(ack.id) !== String(scope.trip.id) || ack.ownerId !== scope.trip.ownerId ||
                !ack.mutationId || !Number.isSafeInteger(ack.revision) || ack.revision < 1 || !ack.timestamp ||
                !Number.isSafeInteger(generation) || cloud.currentIdentityGeneration() !== generation) return false;
            var row = window.TravelMateTripStore?.getTrip(scope.trip.id, scope.trip.ownerId);
            return row && row.syncStatus === 'synced' && !row.syncMutationId &&
              row.cloudRevision === ack.revision && row.cloudUpdatedAt === ack.timestamp &&
              (row.expenses || []).some(expense => expense.receiptPending && expense.receiptLocalKey);
          }
          if (event?.type === 'travelmate:trip-synced') {
            if (!matched()) return;
            var key = JSON.stringify([scope.userId,scope.generation,generation,ack.ownerId,ack.id,ack.revision,ack.timestamp]);
            if (lastAck === key) return;
            lastAck = key;
          }
          receiptTail = receiptTail.then(async function () {
            if (!experienceIsCurrent(scope)) return;
            if (ack) {
              if (!matched() || !cloud.assertTripWriteAuthority) return;
              await cloud.assertTripWriteAuthority(scope.userId, scope.trip.ownerId, scope.trip.id, generation);
              if (!experienceIsCurrent(scope) || !matched()) return;
            }
            await syncPendingReceipts();
          }).catch(function () { /* Original bytes and retry intent remain available. */ });
        }
        resumeReceipts();
        window.addEventListener('online', resumeReceipts);
        window.addEventListener('online', flushReceiptCleanup);
        window.addEventListener('travelmate:trip-synced', resumeReceipts);
        window.addEventListener('travelmate:trip-synced', flushReceiptCleanup);
        flushReceiptCleanup();
      }
    }
  }
  window.addEventListener('online', function () { if (experienceAvailable && state.trip) loadRate(); });
  window.addEventListener('offline', function () { if (experienceAvailable && state.trip) loadRate(); });

  function refreshFromCanonicalTrip(detail) {
    var route = new URLSearchParams(location.search), tripIdValue = route.get('id');
    if (!tripIdValue || !detail || route.has('invite') || route.getAll('id').length!==1 || route.getAll('owner').length>1) return;
    var activeOwner = String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '');
    var expectedOwner = route.get('owner') ?? (String(state.trip?.id) === tripIdValue ? String(state.trip.ownerId || '') : activeOwner);
    if (detail.userId && String(detail.userId) !== activeOwner || !activeOwner && expectedOwner) return;
    function matches(item) {
      return item && !item.deletedAt && !item.deletePending &&
        String(item.id) === tripIdValue && String(item.ownerId || '') === expectedOwner;
    }
    var candidates = detail.trip ? [detail.trip] : Array.isArray(detail.trips) ? detail.trips : [];
    if (candidates.filter(matches).length !== 1) {
      if (detail.trip && String(detail.trip.id) === tripIdValue) closeReceiptPreview();
      return;
    }
    var store = window.TravelMateTripStore, canonical = store?.getTrip?.(tripIdValue, expectedOwner);
    if (!matches(canonical)) return;
    var incoming = canonical;
    if (state.trip && (String(state.trip.id) !== String(incoming.id) || String(state.trip.ownerId || '') !== String(incoming.ownerId || ''))) {
      closeReceiptPreview();
      var form = document.querySelector('[data-receipt-form]');
      if (form) {
        form.reset();
        form.hidden = true;
      }
    }
    lifecycleGeneration += 1;
    state.trip = JSON.parse(JSON.stringify(incoming));
    experienceBaseline = JSON.parse(JSON.stringify(incoming));
    experienceAccountId = activeOwner;
    state.localCurrency = countryCurrency(state.trip.country);
    state.budgetUnlimited = typeof state.trip.budgetUnlimited === 'boolean' ? state.trip.budgetUnlimited : false;
    state.secondaryCurrency = state.trip.secondaryCurrency || (state.localCurrency === 'ILS' ? 'EUR' : 'ILS');
    state.expenses = localReceiptExpenses(Array.isArray(state.trip.expenses) ? state.trip.expenses : [], []);
    state.budgetCategories = Array.isArray(state.trip.budgetCategories) ? state.trip.budgetCategories : defaultBudgetCategories();
    state.memories = Array.isArray(state.trip.memories) ? state.trip.memories : [];
    state.albumUrl = typeof state.trip.photoAlbumUrl === 'string' ? state.trip.photoAlbumUrl : '';
    state.fee = Number(state.trip.currencyFee != null ? state.trip.currencyFee : 2.5);
    experienceAvailable = true;
    loadRate();
    // A canonical replacement is authoritative, including removed optional fields.
    var mirrors = { expenses: state.expenses, memories: state.memories, 'budget-categories': state.budgetCategories, 'album-url': state.albumUrl, 'currency-fee': state.fee, 'secondary-currency': state.secondaryCurrency, 'budget-unlimited': state.budgetUnlimited };
    var mirrorNames = legacyBudget ? Object.keys(mirrors) : ['memories', 'album-url'];
    mirrorNames.forEach(function (name) { writeJson(storageKey(name), mirrors[name]); });
    if (legacyBudget) document.querySelectorAll('[data-budget]').forEach(function (node) { node.dataset.euroAmount = String(Number(incoming.budget || 0)); });
    document.querySelectorAll('[data-currency-insight]').forEach(function (node) { node.dataset.euros = String(Number(incoming.budget || 0)); });
    var budgetForm = document.querySelector('[data-total-budget-form]'); if (budgetForm) budgetForm.total.value = budgetEditorDisplay(Number(incoming.budget || 0));
    renderLocalBudgetTotals();
    renderCurrency(); renderExpenseList(); renderBudgetColumns(); renderMemories(); renderAlbumActions(); renderSummary(); renderBudgetCharts();
    var albumForm = document.querySelector('[data-album-form]'); if (albumForm) albumForm.url.value = state.albumUrl;
    window.dispatchEvent(new CustomEvent('travelmate:experience-canonical-refreshed', { detail: { tripId: tripIdValue, ownerId: incoming.ownerId || activeOwner || null, source: detail.source || 'canonical' } }));
  }
  window.addEventListener('travelmate:account-context-changed', function (event) {
    closeReceiptPreview();
    lifecycleGeneration += 1;
    state.trip = null; state.expenses = []; state.memories = []; state.budgetCategories = []; state.albumUrl = ''; state.budgetUnlimited = false;
    experienceAvailable = false;
    document.querySelectorAll('[data-memory-form], [data-album-form], [data-receipt-form]').forEach(function (form) { form.reset(); if (form.dataset) { delete form.dataset.editingId; delete form.dataset.receiptDraftId; } });
    var receiptForm = document.querySelector('[data-receipt-form]');
    if (receiptForm) receiptForm.hidden = true;
    document.querySelectorAll('[data-memory-upload-status], [data-receipt-status], [data-memory-file-selection]').forEach(function (node) { node.textContent = ''; });
    document.querySelectorAll('[data-memory-form] button[type="submit"]').forEach(function (button) { button.disabled = false; });
    document.querySelectorAll('.trip-experience-toast').forEach(function (node) { node.remove(); });
    renderExpenseList(); renderMemories(); renderAlbumActions(); renderSummary(); renderBudgetColumns(); renderBudgetCharts();
    refreshFromCanonicalTrip({ trips: event.detail && event.detail.trips || [], source: 'account-switch' });
  });
  window.addEventListener('travelmate:canonical-trip-replaced', function (event) { refreshFromCanonicalTrip(event.detail || {}); });
  window.addEventListener('travelmate:viewchange', function (event) {
    if (event.detail && event.detail.view !== 'budget') closeReceiptPreview();
  });
  window.addEventListener('pagehide', closeReceiptPreview);
  if (!legacyBudget) window.addEventListener('travelmate:local-trips-updated', function () {
    var context = experienceContext();
    if (!experienceIsCurrent(context)) return;
    var trip = window.TravelMateTripStore?.getTrip(context.trip.id, context.trip.ownerId);
    if (!trip || String(trip.ownerId || '') !== String(context.trip.ownerId || '')) return;
    // Keep the summary projection current without reinitializing the Budget owner.
    state.expenses = Array.isArray(trip.expenses) ? trip.expenses : [];
    renderSummary();
  });
  init();
})();
