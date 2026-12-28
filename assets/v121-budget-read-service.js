(function (global) {
  'use strict';
  function money(value, currency) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'ממתין לשער';
    if (!currency) return String(value) + ' · מטבע לא ידוע';
    try { return new Intl.NumberFormat('he-IL', {style:'currency',currency:currency}).format(value); }
    catch (error) { return 'מטבע לא זמין'; }
  }
  function currency(value) { return typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : null; }
  function routeContext() {
    try {
      var params = new URLSearchParams(location.search);
      var cloud = global.TravelMateCloud, actor = cloud?.currentUserId?.();
      if (!actor || params.has('invite') || (params.has('owner') && params.get('owner') !== actor)) return null;
      var admitted = global.TravelMateNext25Source && global.TravelMateNext25Source.snapshot();
      var store = global.TravelMateTripStore;
      if (!admitted || global.TravelMateNext25Source.ownerBudgetCurrent?.() !== true || !store || admitted.userId !== actor || admitted.ownerId !== actor || admitted.epoch == null ||
          params.getAll('id').length !== 1 || String(admitted.tripId) !== params.get('id') ||
          params.getAll('owner').length > 1 ||
          (params.has('owner') && String(admitted.ownerId) !== params.get('owner'))) return null;
      var ownerId = String(admitted.ownerId), userId = String(admitted.userId), tripId = String(admitted.tripId);
      var generation = cloud?.currentIdentityGeneration?.();
      if (!Number.isSafeInteger(generation)) return null;
      var trip = store.getRouteTrip(tripId, params.get('owner'));
      if (!trip || String(trip.ownerId) !== ownerId || trip.deletedAt || trip.deleted_at || trip.deletePending) return null;
      var authority = typeof cloud.budgetProjectionState === 'function' ?
        cloud.budgetProjectionState(tripId,ownerId,trip.cloudRevision) : 'available';
      return {ownerId:ownerId, userId:userId, tripId:tripId, epoch:admitted.epoch, generation:generation, shared:false,
        authority:authority, trip:authority === 'available' ? trip : null};
    } catch (error) { return null; }
  }
  function same(a, b) { return !!a && !!b && ['ownerId','userId','tripId','epoch','generation'].every(function(k){return a[k] === b[k];}); }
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
  function cachedQuote(code) {
    try {
      if (!currency(code)) return null;
      var q = JSON.parse(localStorage.getItem('travelmate-eur-rates:' + code) || 'null');
      var now = Date.now(), publishedAt = ratePublishedAt(q?.date), age = now - q?.savedAt;
      if (!q || (q.base != null && q.base !== 'EUR') || !Number.isFinite(q.savedAt) || age < 0 ||
          !Number.isFinite(publishedAt) || publishedAt > q.savedAt || typeof q.source !== 'string' || !q.source.trim() ||
          !q.rates || Array.isArray(q.rates) || !Object.hasOwn(q.rates, 'ILS') ||
          (Object.hasOwn(q.rates, 'EUR') && q.rates.EUR !== 1) ||
          !Object.entries(q.rates).every(([id, value]) => currency(id) && Number.isFinite(value) && value > 0)) return null;
      var status = rateIsStale(publishedAt, now) ? 'stale' :
        age >= 43200000 || (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'estimated' : 'current';
      return { data:q, status:status };
    } catch (error) { return null; }
  }
  function convert(amount, from, to, q) {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || !currency(from) || !currency(to)) return null;
    if (from === to || amount === 0) return amount;
    var a = from === 'EUR' ? 1 : q && q.rates[from], b = to === 'EUR' ? 1 : q && q.rates[to];
    var result = typeof a === 'number' && Number.isFinite(a) && a > 0 && typeof b === 'number' && Number.isFinite(b) && b > 0 ? amount / a * b : null;
    return Number.isFinite(result) ? result : null;
  }
  // Sum converted values without rounding individual FX estimates to display units.
  function accumulator() {
    var sum = 0, residual = 0;
    return function (amount) {
      var next = sum + amount;
      residual += Math.abs(sum) >= Math.abs(amount) ? (sum - next) + amount : (amount - next) + sum;
      sum = next;
      return sum + residual;
    };
  }
  function budgetDifference(limit, total) {
    if (limit == null || total == null) return null;
    var difference = limit - total;
    // Ignore floating-point residue below half the expense editor's smallest step.
    return Math.abs(difference) < 0.005 &&
      Math.abs(difference) <= Number.EPSILON * Math.max(Math.abs(limit), Math.abs(total)) ? 0 : difference;
  }
  var categoryNames = ['לינה','אוכל','תחבורה','אטרקציות','קניות'];
  var categoryIcons = ['fa-bed','fa-utensils','fa-bus','fa-star','fa-bag-shopping'];
  function categoryIndex(name) {
    var raw = String(name || '').split('/')[0].trim();
    return categoryNames.indexOf(raw);
  }
  function expenseAmount(value) {
    if (typeof value !== 'number' &&
        (typeof value !== 'string' || !/^[0-9]+(?:\.[0-9]+)?$/.test(value))) return null;
    var amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }
  function calendarDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    var time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? time / 86400000 : null;
  }
  function model(c, requestedDate, forConverter) {
    if (!c) return null;
    if (c.authority !== 'available') return freeze({
      ownerId:c.ownerId, userId:c.userId, tripId:c.tripId, epoch:c.epoch, generation:c.generation, shared:false,
      mode:c.authority, limit:null, spent:null, remaining:null, expenses:[], categories:[], expensesReady:false
    });
    var trip = c.trip;
    var local = null;
    try { local = currency(global.TravelMateCurrencyMetadata?.lookup(trip.country)); }
    catch (error) { /* A missing or failed lookup never consults the legacy presenter. */ }
    var display = currency(trip.budgetCurrency) || currency(trip.budgetFx && trip.budgetFx.enteredCurrency) || 'ILS';
    var records = Array.isArray(trip.expenses) ? trip.expenses : null;
    var currencies = new Set(display === 'EUR' ? [] : [display]);
    (records || []).forEach(function (expense) {
      var code = currency(expense?.currency);
      if (code && code !== 'EUR' && expenseAmount(expense.amount) > 0) currencies.add(code);
    });
    function coverage(candidate) {
      var rates = candidate.data.rates;
      if (display !== 'EUR' && !Object.hasOwn(rates, display)) return -1;
      return Array.from(currencies).filter(function (code) { return Object.hasOwn(rates, code); }).length;
    }
    var rank = { current:2, estimated:1, stale:0 };
    var localQuote = cachedQuote(local), displayQuote = local === display ? null : cachedQuote(display);
    var candidates = [localQuote, displayQuote].filter(Boolean).sort(function (a, b) {
      return rank[b.status] - rank[a.status] ||
        coverage(b) - coverage(a) || ratePublishedAt(b.data.date) - ratePublishedAt(a.data.date);
    });
    var fx = candidates[0];
    var q = fx?.status === 'current' ? fx.data : null;
    // Screen 32 may need a different pair than the expense totals. Keep the same
    // admitted route and cache read. Never promote a stale or estimated fallback.
    var alternate = forConverter && candidates[1]?.status === 'current' ? candidates[1] : null;
    var origin = alternate === localQuote ? local : display;
    var converterAlternate = alternate && (origin === 'EUR' || Object.hasOwn(alternate.data.rates,origin))
      ? alternate.data : null;
    var cats = categoryNames.map(function(name, i){return {name:name, icon:categoryIcons[i], amount:records ? 0 : null};});
    var now = new Date();
    var today = calendarDay(now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0'));
    var start = calendarDay(trip.start), end = calendarDay(trip.end);
    var phase = today == null || start == null || end == null || end < start ? null :
      today < start ? 'before' : today > end ? 'after' : 'active';
    var spent = records ? 0 : null, todaySpent = 0, preTripSpent = 0, paceSpent = 0;
    var addTotal = accumulator(), addToday = accumulator(), addPreTrip = accumulator(), addPace = accumulator(), byCategory = [];
    var expensesDated = records !== null;
    var selectedDay = calendarDay(requestedDate);
    // The day breakdown shares the admitted trip, FX quote and category rules of Budget.
    var daily = selectedDay != null && records !== null && trip.syncStatus === 'synced' && !trip.syncMutationId
      ? {date:requestedDate, count:0, total:0, categories:[]} : null;
    var addDaily = accumulator(), dailyCategories = new Map();
    (records || []).forEach(function(e){
      if (!e || typeof e !== 'object') { spent = null; return; }
      var code = currency(e.currency);
      var value = convert(expenseAmount(e.amount), code, display, q), index = categoryIndex(e.category);
      if (index < 0) {
        var name = String(e.category || 'אחר').split('/')[0].trim() || 'אחר';
        index = cats.findIndex(function(cat){return cat.name === name;});
        if (index < 0) { index = cats.length; cats.push({name:name,icon:'fa-wallet',amount:0}); }
      }
      var date = calendarDay(e.date);
      if (daily && date === selectedDay) {
        daily.count++;
        if (daily.total != null) daily.total = value == null ? null : addDaily(value);
        var group = dailyCategories.get(index);
        if (!group) {
          group = {name:cats[index].name, amount:0, add:accumulator()};
          dailyCategories.set(index, group);
        }
        if (group.amount != null) group.amount = value == null ? null : group.add(value);
      }
      if (value == null) { spent = null; cats[index].amount = null; return; }
      if (spent != null) spent = addTotal(value);
      if (cats[index].amount != null) cats[index].amount = (byCategory[index] || (byCategory[index] = accumulator()))(value);
      if (date == null) { expensesDated = false; return; }
      if (date === today) todaySpent = addToday(value);
      if (!phase) return;
      if (date < start) preTripSpent = addPreTrip(value);
      else if (date <= today && date <= end) paceSpent = addPace(value);
    });
    if (!Number.isFinite(spent)) spent = null;
    var declared = trip.budgetSpecified === true || (trip.budgetSpecified !== false && typeof trip.budget === 'number' && trip.budget > 0);
    var validBudget = typeof trip.budget === 'number' && Number.isFinite(trip.budget) && trip.budget >= 0;
    var mode = trip.budgetUnlimited === true ? 'unlimited' : !declared ? 'unset' : validBudget && trip.budget === 0 ? 'zero' : 'amount';
    var limit = mode !== 'unlimited' && declared && validBudget ? convert(trip.budget,'EUR',display,q) : null;
    var remaining = budgetDifference(limit, spent);
    var percent = spent != null && limit > 0 ? spent / limit * 100 : spent === 0 && limit === 0 ? 0 : null;
    if (remaining === 0 && limit > 0) percent = 100;
    cats.forEach(function(cat){cat.percent = spent > 0 && Number.isFinite(cat.amount) ? cat.amount / spent * 100 : spent === 0 && cat.amount === 0 ? 0 : null;});
    var datesKnown = spent != null && expensesDated;
    var daysRemaining = phase ? Math.max(0,end-Math.max(today,start)+1) : null;
    var elapsed = phase === 'active' || phase === 'after' ? Math.min(today,end)-start+1 : null;
    var dailyAverage = datesKnown && elapsed != null ? paceSpent / elapsed : null;
    // Recorded costs outside the elapsed trip days remain part of spending, not the pace.
    var forecast = phase === 'after' ? spent : phase === 'active' && dailyAverage != null ?
      spent + dailyAverage * (daysRemaining-1) : null;
    if (!Number.isFinite(forecast)) forecast = null;
    var limited = (mode === 'amount' || mode === 'zero') && limit != null;
    var leadingCategory = spent == null ? null : cats.reduce(function (leader, cat) {
      return cat.amount > (leader?.amount ?? 0) ? cat : leader;
    }, null);
    var smartSummary = {
      phase:phase, todaySpent:datesKnown && today != null ? todaySpent : null,
      leadingCategory:leadingCategory, preTripSpent:datesKnown && phase ? preTripSpent : null,
      dailyAllowance:limited && remaining != null && daysRemaining > 0 ? Math.max(0, remaining) / daysRemaining : null,
      forecast:forecast, variance:limited ? budgetDifference(limit, forecast) : null
    };
    if (daily) {
      if (!Number.isFinite(daily.total)) daily.total = null;
      daily.categories = Array.from(dailyCategories.values(), function (group) {
        return {name:group.name, amount:Number.isFinite(group.amount) ? group.amount : null};
      });
    }
    var secondary=currency(trip.secondaryCurrency);
    var secondarySpent=q&&secondary&&secondary!==display?convert(spent,display,secondary,q):null;
    return freeze({ownerId:c.ownerId, userId:c.userId, tripId:c.tripId, epoch:c.epoch, generation:c.generation, shared:c.shared, tripTitle:String(trip.name || trip.city || ''), mode:mode, currency:display, localCurrency:local,
      ...(forConverter ? {converterAlternate:converterAlternate} : {}),
      secondaryCurrency:secondary, secondarySpent:secondarySpent, quote:q, limit:limit, spent:spent, remaining:remaining, day:daily,
      percent:percent, fxPending:spent == null, expensesReady:records !== null, categories:cats,
      fxQuoteStatus:fx?.status || 'unavailable', fxEstimate:fx && !q ? fx.data : null,
      dailyAverage:dailyAverage, daysRemaining:daysRemaining, smartSummary:smartSummary,
      expenses:(records || []).filter(function(e){return e && typeof e === 'object';}).slice().reverse().map(function(e){
        var localKey = typeof e.receiptLocalKey === 'string' ? e.receiptLocalKey : '';
        var remotePath = typeof e.receiptPath === 'string' ? e.receiptPath : '';
        return {
          id:typeof e.id === 'string' || typeof e.id === 'number' ? e.id : null,
          note:typeof e.note === 'string' ? e.note : '',
          category:typeof e.category === 'string' ? e.category : '',
          date:typeof e.date === 'string' ? e.date : '',
          amount:expenseAmount(e.amount),
          currency:currency(e.currency),
          hasReceipt:Boolean(e.receiptName || localKey || remotePath),
          hasReceiptFileReference:Boolean(localKey || remotePath && !e.receiptPending),
          receiptPending:e.receiptPending===true && Boolean(localKey),
          receiptRestricted:localKey ? !localKey.startsWith(c.userId + ':') :
            Boolean(remotePath && !remotePath.startsWith(c.userId + '/'))
        };
      })});
  }

  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.values(value).forEach(freeze);
    return Object.freeze(value);
  }
  function snapshot() { return model(routeContext()); }
  function converterSnapshot(expected) {
    var c=routeContext();
    return same(expected,c) ? model(c,undefined,true) : null;
  }
  // A second route read could bind detail controls to a newer expense than the one displayed.
  function detailSnapshot(expected) {
    var c=routeContext();
    return same(expected,c) ? {model:model(c),trip:c.trip} : null;
  }
  function dailySnapshot(day) { return model(routeContext(),day); }
  function currentModel(expected) {
    var current = routeContext();
    return same(expected,current) ? model(current) : null;
  }
  function subscribe(callback, options) {
    var controller = new AbortController();
    var signal = options?.signal;
    function dispose() {
      if (controller.signal.aborted) return;
      controller.abort();
      signal?.removeEventListener('abort', dispose);
    }
    if (signal?.aborted) { dispose(); return dispose; }
    signal?.addEventListener('abort', dispose, {once:true});
    var scope = {signal:controller.signal};
    var admitted = routeContext();
    var invalidated = false;
    function notify(event) {
      if (controller.signal.aborted || invalidated) return;
      var next = routeContext();
      invalidated = event.type === 'travelmate:account-context-changed' ||
        event.type === 'travelmate:canonical-trip-replaced' ||
        (admitted && !same(admitted, next));
      if (!invalidated && next) admitted = next;
      var view = invalidated ? null : model(next);
      if (event.type === 'storage' && !invalidated && (!view || ![view.currency,view.localCurrency].includes(event.key.slice('travelmate-eur-rates:'.length)))) return;
      callback(view, event.type);
      if (invalidated) dispose();
    }
    ['travelmate:account-context-changed','travelmate:canonical-trip-replaced',
      'travelmate:trip-synced','travelmate:local-trips-updated','travelmate:trip-cloud-refreshed',
      'travelmate:local-storage-ready','travelmate:trip-finance-authority-changed',
      'travelmate:currency-rates-updated','online','offline'].forEach(function (name) { global.addEventListener(name, notify, scope); });
    global.addEventListener('storage', function (event) {
      // The other tab's content is never a price. Read only this route's current canonical quote.
      if (!event.isTrusted || !/^travelmate-eur-rates:[A-Z]{3}$/.test(event.key)) return;
      try { if (event.storageArea !== global.localStorage) return; } catch (error) { return; }
      notify(event);
    }, scope);
    return dispose;
  }
  global.TravelMateBudgetRead = Object.freeze({
    converterSnapshot:converterSnapshot,
    snapshot:snapshot, detailSnapshot:detailSnapshot, dailySnapshot:dailySnapshot, subscribe:subscribe, routeContext:routeContext, convert:convert,
    money:money, context:routeContext, same:same, model:currentModel, categoryIndex:categoryIndex
  });
})(window);
