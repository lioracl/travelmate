(function mountHome(candidate) {
  'use strict';
  // A disposable same-version host must explicitly mount the candidate. Ordinary
  // pages never construct this adapter or install an asynchronous public writer.
  if (typeof module === 'object' && module.exports && !candidate) {
    module.exports = { openHomeWrites, mountCandidate(store, sync) {
      const reader = window.TravelMateCloud;
      if (!reader || window.TravelMateTripStore || window.TravelMateHomeOwner ||
          ['upsertLocalTrip','upsertLocalTripWithOutcome','saveTrip','queueTripSave','deleteTrip',
           'removeLocalTrip','syncLocalTrips'].some(key => typeof reader[key] === 'function'))
        throw new Error('MIXED_WRITER_COHORT');
      mountHome(openHomeWrites(store, sync));
    }};
    return;
  }

  function openHomeWrites(store, sync) {
    const versions = new WeakMap();
    function assertCurrent(context, current) {
      store.verify(context);
      if (current && !current()) throw new Error('CREATION_STALE');
    }
    function list() {
      const ctx = store.identity();
      return store.inspect(ctx).filter(row => !row.deleted).map(row => {
        const trip = JSON.parse(JSON.stringify(row.trip));
        versions.set(trip, { ctx, row });
        return trip;
      });
    }
    function bind() {
      const ctx = store.identity();
      store.verify(ctx);
      return ctx;
    }
    async function create(record, trip, ctx, current) {
      assertCurrent(ctx,current);
      if (trip.id !== record.tripId || trip.id !== record.attemptId || trip.ownerId !== ctx.actor)
        throw new Error('CREATION_IDENTITY_CHANGED');
      let saved;
      try {
        saved = await store.admit({kind:'save', id:trip.id, ownerId:ctx.actor, attemptId:record.attemptId,
          revision:0, version:0, context:ctx, trip}, current);
      } catch (failure) {
        // Determine absence under the storage lock before offering the same attempt again.
        assertCurrent(ctx,current);
        const evidence=await store.creationEvidence(ctx,trip.id,record.attemptId);
        assertCurrent(ctx,current);
        if (!evidence.value) failure.localWriteOutcome='NOT_WRITTEN';
        throw failure;
      }
      assertCurrent(ctx,current);
      if (saved.projection !== 'CURRENT') throw Object.assign(new Error('PROJECTION_PENDING'),{localWriteOutcome:'PARTIAL'});
      return saved.value;
    }
    async function proof(record, ctx) {
      const result=await store.creationEvidence(ctx,record.tripId,record.attemptId);
      assertCurrent(ctx);
      return result;
    }
    async function send(ref, ctx, current) {
      assertCurrent(ctx,current);
      const ack=await sync.retry(ref,() => { assertCurrent(ctx,current); return true; });
      assertCurrent(ctx,current);
      if (ack.projection!=='CURRENT') throw new Error('PROJECTION_PENDING');
    }
    async function edit(original, changes, current) {
      const base=versions.get(original);
      if (!base || !Object.keys(changes).length ||
          Object.keys(changes).some(k=>!['name','city','start','end','days','description','isActive'].includes(k)))
        throw new Error('INVALID_HOME_EDIT');
      assertCurrent(base.ctx,current);
      const row=base.row;
      if (row.pending.some(intent=>intent.version===1 && intent.attemptId===row.id))
        throw new Error('CREATION_PENDING');
      const next=Object.assign({},row.trip,changes);
      const payload=JSON.stringify(next);
      const prior=row.pending.at(-1);
      if (!base.edit || base.edit.payload!==payload) {
        const resume=prior && prior.kind==='save' && JSON.stringify(prior.payload)===payload;
        base.edit={payload,attemptId:resume ? prior.attemptId : globalThis.crypto.randomUUID(),
          version:resume ? prior.version-1 : row.version,revision:row.revision};
      }
      const result=await store.admit({kind:'save',id:row.id,ownerId:base.ctx.actor,
        attemptId:base.edit.attemptId,context:base.ctx,version:base.edit.version,
        revision:base.edit.revision,trip:next},current);
      assertCurrent(base.ctx,current);
      if (result.projection!=='CURRENT') throw Object.assign(new Error('PROJECTION_PENDING'),{receipt:result.value});
      if (navigator.onLine === false) return {local:'CONFIRMED',remote:'PENDING',receipt:result.value,trip:next};
      await send(result.value,base.ctx,current);
      return {local:'CONFIRMED',remote:'CONFIRMED',receipt:result.value,trip:next};
    }
    return Object.freeze({bind,list,create,proof,send,edit,verify:store.verify});
  }




  // Destination 02B state start
  function createDestinationStep02B(options) {
    var destinations = [
      { id: 'tokyo', city: 'טוקיו', country: 'יפן' },
      { id: 'santorini', city: 'סנטוריני', country: 'יוון' },
      { id: 'rome', city: 'רומא', country: 'איטליה' },
      { id: 'paris', city: 'פריז', country: 'צרפת' },
      { id: 'phuket', city: 'פוקט', country: 'תאילנד' },
      { id: 'new-york', city: 'ניו יורק', country: 'ארה״ב' }
    ];
    var owner = String(options.owner() || ''), generation = options.generation();
    var selected = '', query = '', favorites = new Set(), favoriteError = null;
    function normalize(value) { return String(value || '').normalize('NFKC').trim().toLocaleLowerCase('he'); }
    function refreshFavorites() {
      if (!owner || !options.loadFavorites) { favoriteError = null; return; }
      try {
        var loaded = options.loadFavorites(owner, generation);
        if (!Array.isArray(loaded)) throw new Error('FAVORITES_UNAVAILABLE');
        favorites = new Set(loaded); favoriteError = null;
      } catch (error) { favoriteError = error; }
    }
    refreshFavorites();
    function reconcile() {
      var nextOwner = String(options.owner() || ''), nextGeneration = options.generation();
      if (owner !== nextOwner || generation !== nextGeneration) {
        owner = nextOwner; generation = nextGeneration;
        selected = ''; query = ''; favorites.clear();
      }
      refreshFavorites();
    }
    function visible() {
      var filter = normalize(query);
      return destinations.filter(function (item) {
        return !filter || normalize(item.city + ' ' + item.country + ' ' + item.id).includes(filter);
      }).map(function (item) { return item.id; });
    }
    function destination() {
      reconcile();
      var chosen = destinations.find(function (item) { return item.id === selected; });
      if (chosen) return { city: chosen.city, country: chosen.country };
      var parts = query.split(',').map(function (value) { return value.trim(); });
      return parts.length === 2 && parts[0] && parts[1] ? { city: parts[0], country: parts[1] } : null;
    }
    return {
      reconcile: reconcile,
      search: function (value) { reconcile(); query = String(value || ''); selected = ''; },
      select: function (id) {
        reconcile();
        if (destinations.some(function (item) { return item.id === id; })) { selected = id; query = ''; }
      },
      toggleFavorite: function (id) {
        reconcile();
        if (!destinations.some(function (item) { return item.id === id; })) return false;
        if (owner && options.saveFavorite) {
          if (favoriteError) return false;
          try {
            var saved = options.saveFavorite(id, !favorites.has(id), owner, generation);
            if (!Array.isArray(saved)) throw new Error('FAVORITES_UNAVAILABLE');
            favorites = new Set(saved); favoriteError = null; return true;
          } catch (error) { favoriteError = error; return false; }
        }
        if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
        return true;
      },
      newDraft: function () { reconcile(); selected = ''; query = ''; },
      destination: destination,
      snapshot: function () {
        reconcile();
        return { selected: selected, query: query, favorites: Array.from(favorites),
          favoriteAvailable: !favoriteError, visible: visible() };
      }
    };
  }
  function passDestination02BToExistingForm(destination, form) {
    if (!destination || !destination.city || !destination.country || !form || !form.elements) return false;
    form.elements.country.value = destination.country;
    form.elements.city.value = destination.city;
    return true;
  }
  // Destination 02B state end

  // Dates 03 state start
  function validWizardDate03(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
    var parts = value.split('-').map(Number);
    if (parts[0] < 1900 || parts[1] < 1 || parts[1] > 12) return null;
    var date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return date.getUTCFullYear() === parts[0] && date.getUTCMonth() === parts[1] - 1 &&
      date.getUTCDate() === parts[2] ? date : null;
  }
  function validateWizardDates03(start, end) {
    var departure = validWizardDate03(start), arrival = validWizardDate03(end);
    if (!departure || !arrival) return { ok: false, reason: 'INVALID_DATE' };
    var now = new Date(), today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    if (departure < today) return { ok: false, reason: 'PAST_DATE' };
    var days = Math.round((arrival - departure) / 86400000) + 1;
    if (days < 1) return { ok: false, reason: 'DATE_ORDER' };
    if (days > 60) return { ok: false, reason: 'DURATION_LIMIT' };
    return { ok: true, days: days };
  }
  function createDatesStep03(options) {
    var owner = String(options.owner() || ''), generation = options.generation();
    var start = '', end = '', flexible = false;
    var month;
    function clear() {
      var today = new Date();
      start = ''; end = ''; flexible = false;
      month = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1));
    }
    clear();
    function reconcile() {
      var nextOwner = String(options.owner() || ''), nextGeneration = options.generation();
      if (owner !== nextOwner || generation !== nextGeneration) {
        owner = nextOwner; generation = nextGeneration; clear();
      }
    }
    function snapshot() {
      reconcile();
      var result = validateWizardDates03(start, end);
      return { start: start, end: end, days: result.ok ? result.days : 0,
        flexible: flexible, month: month.getUTCFullYear() + '-' + String(month.getUTCMonth() + 1).padStart(2, '0') };
    }
    return {
      reconcile: reconcile,
      snapshot: snapshot,
      clear: clear,
      setDates: function (departure, arrival) {
        reconcile();
        if (!validateWizardDates03(departure, arrival || departure).ok) return false;
        var edited = departure !== start ? departure : arrival && arrival !== end ? arrival : '';
        if (edited) month = new Date(edited.slice(0, 7) + '-01T12:00:00Z');
        start = departure; end = arrival || ''; return true;
      },
      select: function (value) {
        reconcile();
        if (!validateWizardDates03(value, value).ok) return false;
        if (!start || end || value < start || !validateWizardDates03(start, start).ok) { start = value; end = ''; return true; }
        if (!validateWizardDates03(start, value).ok) return false;
        end = value; return true;
      },
      shiftMonth: function (offset) {
        reconcile();
        var next = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
        // Keep the month within the four-digit civil dates supported by the inputs.
        if (next.getUTCFullYear() >= 1900 && next.getUTCFullYear() <= 9999) month = next;
      },
      flexible: function (value) { reconcile(); flexible = Boolean(value); }
    };
  }
  // Dates 03 state end

  // Preferences 04 state start
  function createPreferencesStep04(options) {
    var choices = { interest: ['nature', 'food', 'culture', 'attractions', 'restful-stay', 'shopping', 'nightlife', 'museums', 'family-fun', 'beaches', 'wellness', 'history', 'adventure'], companion: ['solo', 'couple', 'family', 'friends'], style: ['economy', 'balanced', 'luxury'], pace: ['relaxed', 'balanced', 'active'], currency: ['ILS', 'EUR', 'USD'] };
    var owner = String(options.owner() || ''), generation = options.generation();
    var interests = [], companion = '', style = '', pace = '', budgetText = '', unlimited = false, currency = 'ILS', mate = false;
    function clear() { interests = []; companion = ''; style = ''; pace = ''; budgetText = ''; unlimited = false; currency = 'ILS'; mate = false; }
    function reconcile() {
      var nextOwner = String(options.owner() || ''), nextGeneration = options.generation();
      if (owner !== nextOwner || generation !== nextGeneration) { owner = nextOwner; generation = nextGeneration; clear(); }
    }
    function snapshot() {
      reconcile();
      var validBudget = budgetText === '' || (/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(budgetText) && Number.isFinite(Number(budgetText)));
      return { interests: interests.slice(), companion: companion, style: style, pace: pace,
        budget: unlimited || budgetText === '' || !validBudget ? null : Number(budgetText), budgetText: budgetText,
        budgetValid: unlimited || validBudget,
        budgetSpecified: !unlimited && budgetText !== '' && validBudget,
        budgetUnlimited: unlimited, budgetCurrency: currency, mate: mate };
    }
    function selectValue(group, value, assign) {
      reconcile(); if (choices[group].indexOf(value) < 0) return false;
      assign(value); return true;
    }
    return {
      reconcile: reconcile, clear: clear, snapshot: snapshot,
      toggleInterest: function (value) {
        reconcile(); if (choices.interest.indexOf(value) < 0) return false;
        interests = interests.indexOf(value) < 0 ? interests.concat(value) : interests.filter(function (item) { return item !== value; });
        return true;
      },
      selectCompanion: function (value) { return selectValue('companion', value, function (next) { companion = next; }); },
      selectStyle: function (value) { return selectValue('style', value, function (next) { style = next; }); },
      selectPace: function (value) { return selectValue('pace', value, function (next) { pace = next; }); },
      setBudget: function (value) {
        reconcile(); var text = String(value).trim();
        budgetText = text;
        return text === '' || (/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text) && Number.isFinite(Number(text)));
      },
      setUnlimited: function (value) { reconcile(); unlimited = Boolean(value); },
      setCurrency: function (value) { return selectValue('currency', value, function (next) { currency = next; }); },
      setMate: function (value) { reconcile(); mate = Boolean(value); }
    };
  }
  // Preferences 04 state end

  // Summary 05 state start
  function summaryFacts05(draft) {
    var preference = draft.preferences;
    var format = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    var start = new Date(draft.dates.start + 'T12:00:00Z'), end = new Date(draft.dates.end + 'T12:00:00Z');
    var money = { ILS: '₪', EUR: '€', USD: '$' };
    return {
      destination: draft.destination.city + ', ' + draft.destination.country,
      dates: format.formatRange ? format.formatRange(start, end) : format.format(start) + ' – ' + format.format(end),
      duration: draft.dates.days + ' ימים',
      budget: preference.budgetUnlimited ? 'ללא הגבלה' : preference.budget === null ? 'לא הוגדר' :
        String(preference.budget) + ' ' + (money[preference.budgetCurrency] || preference.budgetCurrency),
      mate: preference.mate ? 'נבחרו הצעות אופציונליות' : 'לא נבחר'
    };
  }
  // Summary 05 state end

  // Creation budget adapter start
  function creationBudget05(preference, read, now) {
    var currency = preference.budgetCurrency;
    if (['EUR','ILS','USD'].indexOf(currency) < 0) throw new Error('FX_UNAVAILABLE');
    var result = { budget: null, budgetSpecified: false, budgetUnlimited: preference.budgetUnlimited === true, budgetCurrency: currency };
    if (result.budgetUnlimited) {
      if (preference.budgetSpecified !== false || preference.budget !== null) throw new Error('INVALID_BUDGET');
      return result;
    }
    if (preference.budgetSpecified === false && preference.budget === null) return result;
    if (preference.budgetSpecified !== true || typeof preference.budget !== 'number' || !Number.isFinite(preference.budget) || preference.budget < 0) throw new Error('INVALID_BUDGET');
    var needsRate = currency !== 'EUR' && preference.budget !== 0;
    var rate = needsRate || currency === 'EUR' ? 1 : null, quote = null;
    if (needsRate) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('FX_UNAVAILABLE');
      try { quote = JSON.parse(read('travelmate-eur-rates:' + currency)); }
      catch (error) { throw new Error('FX_UNAVAILABLE'); }
      var rates = quote?.rates;
      if (!Number.isFinite(now) || !quote || (quote.base != null && quote.base !== 'EUR') ||
          !rates || typeof rates !== 'object' || Array.isArray(rates) || !Object.hasOwn(rates, 'ILS') ||
          (Object.hasOwn(rates, 'EUR') && rates.EUR !== 1) ||
          !Object.entries(rates).every(([code, value]) => /^[A-Z]{3}$/.test(code) && Number.isFinite(value) && value > 0) ||
          !Number.isFinite(quote.savedAt) ||
          quote.savedAt < 0 || quote.savedAt > now || now - quote.savedAt >= 43200000 ||
          typeof quote.source !== 'string' || !quote.source.trim() || typeof quote.date !== 'string' || !Number.isFinite(Date.parse(quote.date)) ||
          typeof quote.sourceUrl !== 'string' || !/^https:\/\//.test(quote.sourceUrl)) throw new Error('FX_UNAVAILABLE');
      var quoteDate = new Date(quote.date), quoteUrl;
      try { quoteUrl = new URL(quote.sourceUrl); } catch (error) { throw new Error('FX_UNAVAILABLE'); }
      var isoDate=/^\d{4}-\d{2}-\d{2}$/.test(quote.date) && quoteDate.toISOString().slice(0,10)===quote.date;
      var primaryDate=/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (0[1-9]|[12]\d|3[01]) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} ([01]\d|2[0-3]):[0-5]\d:[0-5]\d \+0000$/.test(quote.date) &&
        quoteDate.toUTCString().replace('GMT','+0000')===quote.date;
      var publishedAt = quoteDate.getTime();
      if ((!isoDate && !primaryDate && quoteDate.toISOString() !== quote.date) ||
          publishedAt > quote.savedAt || Math.floor(now / 86400000) - Math.floor(publishedAt / 86400000) > 7 ||
          quoteUrl.protocol!=='https:' || !quoteUrl.hostname || quoteUrl.username || quoteUrl.password) throw new Error('FX_UNAVAILABLE');
      rate = rates[currency];
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) throw new Error('FX_UNAVAILABLE');
    }
    var euros = needsRate ? preference.budget / rate : preference.budget;
    if (!Number.isFinite(euros)) throw new Error('INVALID_BUDGET');
    result.budget = euros; result.budgetSpecified = true;
    result.budgetFx = { enteredAmount: preference.budget, enteredCurrency: currency, storedCurrency: 'EUR', eurToEnteredCurrencyRate: rate,
      rateDate: quote ? quote.date : null, retrievedAt: quote ? quote.savedAt : null,
      source: quote ? quote.source : currency === 'EUR' ? 'identity' : 'zero-amount',
      sourceUrl: quote ? quote.sourceUrl : null,
      stale: false, rounding: 'entered numeric local amount; stored EUR unrounded' };
    return result;
  }
  // Creation budget adapter end

  // Creation journal start
  function createWizardJournal(deps) {
    var owner = deps.owner, key = 'travelmate-creation-journal:v1:' + encodeURIComponent(owner);
    function fail() { throw new Error('CREATION_JOURNAL_UNAVAILABLE'); }
    function exact(value, keys) { return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === keys.slice().sort().join(','); }
    function validId(id) { return typeof id === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(id); }
    function validate(j) {
      var keys=['version','ownerId','revision','activeAttemptId','records'];
      if (deps.candidate) keys.push('epoch');
      if (!exact(j,keys) || j.version !== (deps.candidate ? 2 : 1) ||
          deps.candidate && (!deps.candidateEpoch || j.epoch!==deps.candidateEpoch) || j.ownerId !== owner || !Number.isSafeInteger(j.revision) || j.revision < 0 || !Array.isArray(j.records)) fail();
      var seen = new Set(), active = [];
      j.records.forEach(function (r) {
        if (!exact(r,['attemptId','tripId','revision','local','remote','disposition']) || !validId(r.attemptId) || r.tripId !== r.attemptId || seen.has(r.attemptId) ||
            !Number.isSafeInteger(r.revision) || r.revision < 0 || ['PREPARED','WRITING','NOT_WRITTEN','PARTIAL','UNKNOWN','CONFIRMED'].indexOf(r.local) < 0 ||
            ['NONE','IN_FLIGHT','CONFIRMED','UNKNOWN','REJECTED'].indexOf(r.remote) < 0 || ['ACTIVE','ACKNOWLEDGED'].indexOf(r.disposition) < 0 ||
            r.remote !== 'NONE' && r.local !== 'CONFIRMED') fail();
        seen.add(r.attemptId); if (r.disposition === 'ACTIVE') active.push(r.attemptId);
      });
      if (active.length > 1 || (active[0] || null) !== j.activeAttemptId) fail();
      return j;
    }
    function locked(action) {
      if (!owner || !deps.locks || typeof deps.locks.request !== 'function') return Promise.reject(new Error('CREATION_LOCKS_UNAVAILABLE'));
      return deps.locks.request('travelmate-create:' + owner, { mode: 'exclusive' }, function (lock) {
        if (!lock || lock.name !== 'travelmate-create:' + owner || lock.mode !== 'exclusive') throw new Error('CREATION_LOCKS_UNAVAILABLE');
        deps.assertCurrent();
        var raw = deps.storage.getItem(key);
        var j = raw === null ? {version:deps.candidate ? 2 : 1,ownerId:owner,revision:0,activeAttemptId:null,records:[]} : validate(JSON.parse(raw));
        if (raw===null && deps.candidate) j.epoch=deps.candidateEpoch;
        deps.assertCurrent();
        function commit() {
          j.revision++; validate(j); var text = JSON.stringify(j);
          deps.assertCurrent(); deps.storage.setItem(key,text);
          if (deps.storage.getItem(key) !== text) fail();
          deps.assertCurrent();
        }
        return action(j,commit);
      });
    }
    function active(j, r) {
      var current = j.records.find(function (x) { return x.attemptId === r.attemptId; });
      if (!current || j.activeAttemptId !== r.attemptId || current.revision !== r.revision || current.disposition !== 'ACTIVE') throw new Error('CREATION_STALE');
      return current;
    }
    function clone(r) { return r ? JSON.parse(JSON.stringify(r)) : null; }
    return {
      position: function () { return locked(function (j) { return j.revision; }); },
      inspect: function () { return locked(function (j) { return clone(j.records.find(function (r) { return r.attemptId === j.activeAttemptId; })); }); },
      begin: function (expectedRevision) { return locked(function (j,commit) {
        if (expectedRevision !== undefined && j.revision !== expectedRevision) throw new Error('CREATION_PENDING');
        if (j.activeAttemptId) throw new Error('CREATION_PENDING');
        var id = deps.randomId(); if (!validId(id) || j.records.some(function (r) { return r.attemptId === id; }) || deps.canonical(id)) fail();
        var r = {attemptId:id,tripId:id,revision:0,local:'PREPARED',remote:'NONE',disposition:'ACTIVE'};
        j.records.push(r); j.activeAttemptId=id; commit(); return clone(r);
      }); },
      advance: function (r, local, remote) { return locked(function (j,commit) {
        var x=active(j,r), allowed = x.local === 'PREPARED' && local === 'WRITING' && remote === 'NONE' ||
          x.local === 'NOT_WRITTEN' && local === 'WRITING' && remote === 'NONE' ||
          x.local === 'WRITING' && ['NOT_WRITTEN','PARTIAL','UNKNOWN','CONFIRMED'].indexOf(local)>=0 && remote === 'NONE' ||
          x.local === 'CONFIRMED' && local === 'CONFIRMED' && (x.remote === 'NONE' && remote === 'IN_FLIGHT' || x.remote === 'IN_FLIGHT' && ['CONFIRMED','UNKNOWN','REJECTED'].indexOf(remote)>=0);
        if (!allowed) throw new Error('CREATION_INVALID_TRANSITION');
        x.local=local;x.remote=remote;x.revision++;commit();return clone(x);
      }); },
      // Commit and invoke synchronous effects in one exclusive turn. The network
      // promise is returned as data, so the lock is never held while it settles.
      writeLocal: function (r, effect) { return locked(async function (j,commit) {
        var x=active(j,r);
        if (['PREPARED','NOT_WRITTEN'].indexOf(x.local)<0 || x.remote!=='NONE' || deps.canonical(x.tripId)) throw new Error('CREATION_UNRESOLVED');
        x.local='WRITING';x.revision++;commit();
        var error=null;
        try {
          deps.assertCurrent();
          var receipt=effect();
          if (receipt && typeof receipt.then === 'function') {
            receipt=await receipt;
            deps.assertCurrent();
          }
          // Preserve the existing receipt API; Home supplies a normalized primitive.
          var state=typeof receipt==='string' ? receipt : receipt && receipt.state;
          if (state!=='CONFIRMED_SUCCESS') throw new Error('LOCAL_SAVE_UNCONFIRMED');
          x.local='CONFIRMED';
        } catch (failure) {
          error=failure;
          var outcome;
          try { outcome=failure && failure.localWriteOutcome; } catch (ignored) { outcome=null; }
          x.local=['NOT_WRITTEN','PARTIAL'].indexOf(outcome)>=0 ? outcome : 'UNKNOWN';
        }
        x.revision++;commit();
        return {record:clone(x),error:error};
      }); },
      resolveCandidate: function (record, context) {
        return locked(async function (j,commit) {
          var x=active(j,record);
          if (!deps.candidate || context.actor !== owner) throw new Error('CREATION_UNRESOLVED');
          var proof=await deps.candidate.proof(record,context);
          deps.assertCurrent();
          if (proof.value === null) {
            // An absent durable row proves a previously interrupted local admission
            // did not complete. Never release a record that already proved a write.
            if (x.remote !== 'NONE' || !['WRITING','UNKNOWN','PREPARED','NOT_WRITTEN'].includes(x.local))
              throw new Error('CREATION_UNRESOLVED');
            x.local='NOT_WRITTEN';
          } else {
            if (x.remote === 'REJECTED') throw new Error('TRIP_CONFLICT');
            if (proof.projection !== 'CURRENT' && x.remote !== 'NONE') throw new Error('PROJECTION_PENDING');
            x.local=proof.projection === 'CURRENT' ? 'CONFIRMED' : 'PARTIAL';
            if (proof.value.confirmed) x.remote='CONFIRMED';
            else if (x.remote === 'IN_FLIGHT') x.remote='UNKNOWN';
          }
          x.revision++;commit();
          return {record:clone(x),proof:proof.value};
        });
      },

      startRemote: function (r, effect) { return locked(function (j,commit) {
        var x=active(j,r);
        if (x.local!=='CONFIRMED' || (x.remote!=='NONE' && !(deps.candidate && x.remote==='UNKNOWN'))) throw new Error('CREATION_UNRESOLVED');
        x.remote='IN_FLIGHT';x.revision++;commit();
        deps.assertCurrent();
        var request;
        try { request=Promise.resolve(effect()); } catch (error) { request=Promise.reject(error); }
        // Observe rejection immediately, even if lock delivery is delayed.
        request.catch(function () {});
        return {record:clone(x),request:request};
      }); },
      settleRemote: function (r, remote, verify) { return locked(function (j,commit) {
        var x=active(j,r);
        if (x.local!=='CONFIRMED' || x.remote!=='IN_FLIGHT' ||
            ['CONFIRMED','REJECTED','UNKNOWN'].indexOf(remote)<0 || typeof verify!=='function') throw new Error('CREATION_INVALID_TRANSITION');
        var admitted=false;
        try { admitted=verify()===true; } catch (ignored) { admitted=false; }
        // The check and journal transition share this synchronous exclusive turn.
        x.remote=admitted ? remote : 'UNKNOWN';x.revision++;commit();return clone(x);
      }); },
      ack: function (r, verify) { return locked(function (j,commit) {
        var x=active(j,r), trip=deps.canonical(x.tripId);
        deps.assertCurrent();
        if (verify && !verify(trip)) throw new Error('CREATION_STALE');
        if (x.remote==='REJECTED' || !trip || String(trip.id)!==x.tripId || String(trip.ownerId||'')!==owner || trip.deleted || trip.deletedAt || trip.deletePending || trip.syncConflict || trip.syncStatus==='conflict') throw new Error('CREATION_UNRESOLVED');
        x.disposition='ACKNOWLEDGED';x.revision++;j.activeAttemptId=null;commit();return clone(x);
      }); },
      releaseUnwritten: function (r) { return locked(function (j,commit) {
        var x=active(j,r);if (['PREPARED','NOT_WRITTEN'].indexOf(x.local)<0 || x.remote!=='NONE' || deps.canonical(x.tripId)) throw new Error('CREATION_UNRESOLVED');
        x.disposition='ACKNOWLEDGED';x.revision++;j.activeAttemptId=null;commit();return clone(x);
      }); }
    };
  }
  // Creation journal end


  var closeAppButton = document.querySelector('[data-close-app]');
  if (closeAppButton) closeAppButton.addEventListener('click', function () {
    closeAppButton.disabled = true;
    closeAppButton.innerHTML = '<i class="fa-solid fa-power-off"></i> סוגר…';
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App && window.Capacitor.Plugins.App.exitApp) {
        window.Capacitor.Plugins.App.exitApp();
        return;
      }
      if (navigator.app && navigator.app.exitApp) {
        navigator.app.exitApp();
        return;
      }
      window.close();
    } catch (error) {}
    setTimeout(function () {
      if (document.hidden) return;
      closeAppButton.disabled = false;
      closeAppButton.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i> סגור ממסך היישומים';
      closeAppButton.title = 'בדפדפן רגיל מערכת ההפעלה אינה מאפשרת לאתר לסגור את החלון בעצמו';
    }, 450);
  });

  var form = document.querySelector('[data-destination-form]');
  var list = document.querySelector('[data-trip-list]');
  var addButton = list && list.querySelector('.add-destination');
  var cloud = window.TravelMateCloud;
  var routeVersion = 0;
  var homeEditRouteVersion = 0;
  var homeEditRoute = location.href;
  function observeHomeEditRoute() {
    if (homeEditRoute === location.href) return;
    homeEditRoute = location.href;
    homeEditRouteVersion++;
  }
  function bindHomeEditRoute() {
    window.TravelMateHomeNavigation?.bind(observeHomeEditRoute);
  }
  if (window.TravelMateHomeNavigation) bindHomeEditRoute();
  else document.addEventListener('DOMContentLoaded', bindHomeEditRoute, {once:true});
  window.addEventListener('pagehide', function () { homeEditRouteVersion++; });
  window.addEventListener('popstate', observeHomeEditRoute);
  window.addEventListener('hashchange', observeHomeEditRoute);
  if (candidate) {
    cloud = Object.assign(Object.create(cloud), { homeAdmission:candidate,
      getCachedTrips:candidate.list, getLocalTrips:candidate.list, getLocalTripsStrict:candidate.list });
    ['pagehide','popstate','hashchange'].forEach(function (event) {
      window.addEventListener(event, function () { routeVersion++; });
    });
  }
  function homeRouteGuard(additional) {
    var route=location.href, version=routeVersion;
    var context=cloud.homeAdmission.bind();
    return function () {
      try { cloud.homeAdmission.verify(context); } catch (_) { return false; }
      return route===location.href && version===routeVersion && (!additional || additional());
    };
  }
  var currentSession = null;
  var reconcileCreationSession = null;
  var sessionGeneration = 0;
  var storageUnavailable = false;
  var ownerExpenseRetry = null;
  var tripListSession = null;
  var tripListLoad = { phase: 'initial' };
  var tripListExpiryTimer;
  var tripListSignedOut = false;
  var authSubscriptionPending = false;
  var authSubscribed = false;
  var passwordChangeMode = false;
  var renderedTrips = new Map();
  var staticActivityKey = 'travelmate-static-trip-activity';
  var pendingShortcut = new URLSearchParams(location.search).get('shortcut') || '';
  var destinationImageObserver = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      destinationImageObserver.unobserve(entry.target);
      applyDestinationCardImage(entry.target);
    });
  }, { rootMargin: '240px 0px' }) : null;

  function applyDestinationCardImage(card) {
    if (!card || card.dataset.destinationImageRequested === 'true') return;
    var images = window.TravelMateDestinationImages;
    if (!images) return;
    card.dataset.destinationImageRequested = 'true';
    images.apply(card, card.dataset.destinationCity || '', card.dataset.destinationCountry || '');
  }

  function queueDestinationCardImage(shell, trip) {
    var card = shell && shell.querySelector('.trip-card');
    if (!card || !window.TravelMateDestinationImages) return;
    card.dataset.destinationCity = trip.city || '';
    card.dataset.destinationCountry = trip.country || '';
    if (destinationImageObserver) destinationImageObserver.observe(card);
    else applyDestinationCardImage(card);
  }

  (function initHomeHeaderUtilities() {
    var sidebar = document.querySelector('.home-sidebar');
    var menu = sidebar && sidebar.querySelector('[data-home-more-menu]');
    var toggle = sidebar && sidebar.querySelector('[data-home-more-toggle]');
    var navigation = sidebar && sidebar.querySelector('nav');
    var archive = navigation && navigation.querySelector('.home-archive-action');
    var mobileHeader = window.matchMedia('(max-width:600px)');
    if (!sidebar || !menu || !toggle) return;

    function syncArchivePlacement() {
      if (!archive || !navigation) return;
      if (mobileHeader.matches) {
        var aboutAction = menu.querySelector('[data-about-open]');
        menu.insertBefore(archive, aboutAction || menu.querySelector('.trip-logout'));
      } else {
        navigation.insertBefore(archive, toggle);
      }
    }

    function collectInjectedUtilities() {
      sidebar.querySelectorAll(':scope > .security-center-launcher, :scope > .admin-center-launcher, :scope > .trip-logout').forEach(function (action) {
        menu.appendChild(action);
      });
      var utilityOrder = [
        '[data-cloud-account-open]',
        '.admin-center-launcher',
        '.security-center-launcher',
        '.home-archive-action',
        '[data-about-open]',
        '.trip-logout'
      ];
      utilityOrder.forEach(function (selector) {
        var action = menu.querySelector(selector);
        if (action) menu.appendChild(action);
      });
    }

    function closeMenu() {
      menu.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
    }

    toggle.addEventListener('click', function () {
      var opening = !menu.classList.contains('is-open');
      menu.classList.toggle('is-open', opening);
      toggle.setAttribute('aria-expanded', String(opening));
    });
    menu.addEventListener('click', function (event) {
      if (event.target.closest('button, a')) closeMenu();
    });
    document.addEventListener('click', function (event) {
      if (!sidebar.contains(event.target)) closeMenu();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !menu.classList.contains('is-open')) return;
      closeMenu();
      toggle.focus();
    });
    mobileHeader.addEventListener('change', function () {
      syncArchivePlacement();
      closeMenu();
    });

    syncArchivePlacement();
    collectInjectedUtilities();
    new MutationObserver(collectInjectedUtilities).observe(sidebar, { childList: true });
  })();

  function handlePwaShortcut(trips) {
    if (!pendingShortcut) return;
    var shortcut = pendingShortcut;
    pendingShortcut = '';
    history.replaceState(null, '', location.pathname + location.hash);
    if (shortcut === 'new') {
      var newTripButton = document.querySelector('[data-modal="destination"]');
      if (newTripButton) newTripButton.click();
      return;
    }
    var available = Array.isArray(trips) ? trips.slice() : [];
    var now = localDateString();
    var trip = available.find(function (item) { return item.start <= now && item.end >= now; }) ||
      available.find(function (item) { return item.end >= now; }) || available[0];
    if (!trip) return setMessage('כדי להשתמש בקיצור יש ליצור או לסנכרן טיול תחילה.', true);
    var views = { today: 'plan', places: 'places', documents: 'documents' };
    var view = views[shortcut] || 'overview';
    location.href = homeTripHref(trip) + '&view=' + view + '#' + view;
  }

  (function initHomeCarousel() {
    var carousel = document.querySelector('[data-home-carousel]');
    if (!carousel || carousel.hasAttribute('data-v121-home-carousel-source')) return;
    var track = carousel.querySelector('.carousel-track');
    var extraDestinationImages = [
      'photo-1502602898657-3e91760cbb34','photo-1493976040374-85c8e12f0c0e','photo-1533104816931-20fa691ff6ca','photo-1516483638261-f4dbaf036963',
      'photo-1505765050516-f72dcac9c60e','photo-1528127269322-539801943592','photo-1548013146-72479768bada','photo-1469474968028-56623f02e42e',
      'photo-1507525428034-b723cf961d3e','photo-1510414842594-a61c69b5ae57','photo-1483683804023-6ccdb62f86ef','photo-1494526585095-c41746248156',
      'photo-1512100356356-de1b84283e18','photo-1530789253388-582c481c54b0','photo-1500534314209-a25ddb2bd429','photo-1518548419970-58e3b4079ab2',
      'photo-1516426122078-c23e76319801','photo-1501785888041-af3ef285b470','photo-1526772662000-3f88f10405ff'
    ];
    extraDestinationImages.forEach(function (imageId) {
      var slide = document.createElement('article');
      slide.className = 'destination-slide';
      slide.dataset.carouselSlide = '';
      slide.dataset.slideImage = "url('https://images.unsplash.com/" + imageId + "?auto=format&fit=crop&w=900&q=84')";
      track.appendChild(slide);
    });
    var slides = Array.from(carousel.querySelectorAll('[data-carousel-slide]'));
    var dotsHost = carousel.querySelector('[data-carousel-dots]');
    var activeIndex = Math.max(0, slides.findIndex(function (slide) { return slide.classList.contains('active'); }));
    var timer;
    slides.forEach(function (_, index) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', 'הצגת יעד ' + (index + 1));
      dot.addEventListener('click', function () { showSlide(index); restart(); });
      dotsHost.appendChild(dot);
    });
    function ensureSlideImage(slide) {
      if (!slide.dataset.slideImage || slide.dataset.slideImageLoaded === 'true') return;
      slide.style.setProperty('--slide-image', slide.dataset.slideImage);
      slide.dataset.slideImageLoaded = 'true';
    }
    function showSlide(index) {
      activeIndex = (index + slides.length) % slides.length;
      slides.forEach(function (slide, slideIndex) {
        var offset = slideIndex - activeIndex;
        if (offset > slides.length / 2) offset -= slides.length;
        if (offset < -slides.length / 2) offset += slides.length;
        var distance = Math.abs(offset);
        if (distance <= 1) ensureSlideImage(slide);
        slide.style.setProperty('--slide-offset', offset);
        slide.style.setProperty('--slide-x', (offset * 118) + 'px');
        slide.style.setProperty('--slide-scale', slideIndex === activeIndex ? '1.12' : String(Math.max(.72, 1 - distance * .08)));
        slide.style.setProperty('--slide-rotate', (offset * -1.4) + 'deg');
        slide.style.zIndex = String(50 - distance);
        slide.style.opacity = distance > 4 ? '0' : String(Math.max(.38, 1 - distance * .13));
        slide.style.visibility = distance > 4 ? 'hidden' : 'visible';
        slide.classList.toggle('active', slideIndex === activeIndex);
        slide.setAttribute('aria-hidden', slideIndex === activeIndex ? 'false' : 'true');
      });
      Array.from(dotsHost.children).forEach(function (dot, dotIndex) {
        dot.classList.toggle('active', dotIndex === activeIndex);
      });
    }
    function restart() {
      clearInterval(timer);
      timer = null;
      if (document.hidden || document.body.classList.contains('is-authenticated')) return;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        timer = setInterval(function () { showSlide(activeIndex + 1); }, 3800);
      }
    }
    var previousButton = carousel.querySelector('[data-carousel-previous]');
    var nextButton = carousel.querySelector('[data-carousel-next]');
    if (previousButton) previousButton.addEventListener('click', function () { showSlide(activeIndex - 1); restart(); });
    if (nextButton) nextButton.addEventListener('click', function () { showSlide(activeIndex + 1); restart(); });
    window.addEventListener('travelmate:home-auth', function (event) {
      if (event.detail && event.detail.authenticated) {
        clearInterval(timer);
        timer = null;
      } else restart();
    });
    document.addEventListener('visibilitychange', restart);
    showSlide(activeIndex);
    restart();
  })();

  function daysBetween(start, end) { return (homeDateTime(end) - homeDateTime(start)) / 86400000 + 1; }
  function formatDate(value) { return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value + 'T12:00:00')); }
  function escapeText(value) { return String(value || '').replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }

  function countryFlag(country) {
    var normalized = String(country || '').trim().toLowerCase().replace(/[׳״'".]/g, '');
    var aliases = {
      'יפן': 'JP', 'japan': 'JP', 'איטליה': 'IT', 'italy': 'IT', 'צכיה': 'CZ', 'צכית': 'CZ', 'czechia': 'CZ', 'czech republic': 'CZ',
      'גרמניה': 'DE', 'germany': 'DE', 'צרפת': 'FR', 'france': 'FR', 'ספרד': 'ES', 'spain': 'ES', 'פורטוגל': 'PT', 'portugal': 'PT',
      'יוון': 'GR', 'greece': 'GR', 'בריטניה': 'GB', 'אנגליה': 'GB', 'united kingdom': 'GB', 'uk': 'GB', 'ארצות הברית': 'US', 'ארהב': 'US', 'usa': 'US', 'united states': 'US',
      'קנדה': 'CA', 'canada': 'CA', 'הולנד': 'NL', 'netherlands': 'NL', 'בלגיה': 'BE', 'belgium': 'BE', 'אוסטריה': 'AT', 'austria': 'AT',
      'שווייץ': 'CH', 'שוויץ': 'CH', 'switzerland': 'CH', 'פולין': 'PL', 'poland': 'PL', 'הונגריה': 'HU', 'hungary': 'HU', 'קרואטיה': 'HR', 'croatia': 'HR',
      'תאילנד': 'TH', 'thailand': 'TH', 'וייטנאם': 'VN', 'vietnam': 'VN', 'הודו': 'IN', 'india': 'IN', 'סין': 'CN', 'china': 'CN', 'דרום קוריאה': 'KR', 'south korea': 'KR',
      'טורקיה': 'TR', 'turkey': 'TR', 'קפריסין': 'CY', 'cyprus': 'CY', 'גאורגיה': 'GE', 'georgia': 'GE', 'ישראל': 'IL', 'israel': 'IL',
      'מקסיקו': 'MX', 'mexico': 'MX', 'ברזיל': 'BR', 'brazil': 'BR', 'ארגנטינה': 'AR', 'argentina': 'AR', 'אוסטרליה': 'AU', 'australia': 'AU', 'ניו זילנד': 'NZ', 'new zealand': 'NZ'
    };
    var code = /^[a-z]{2}$/i.test(normalized) ? normalized.toUpperCase() : aliases[normalized];
    return code ? String.fromCodePoint.apply(String, code.split('').map(function (letter) { return 127397 + letter.charCodeAt(0); })) : '🌍';
  }
  function todayValue() { var now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()); }
  function localDateString(value) { var date = value || new Date(); return String(date.getFullYear()) + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'); }
  function dateState(trip) {
    var today = todayValue();
    var start = trip.start ? new Date(trip.start + 'T00:00:00') : null;
    var end = trip.end ? new Date(trip.end + 'T23:59:59') : null;
    var activationDate = start ? new Date(start) : null;
    if (activationDate) activationDate.setDate(activationDate.getDate() - 7);
    if (trip.isActive === false) return { active: false, label: 'לא פעיל', icon: 'fa-pause' };
    if (trip.isActive === true) return { active: true, label: 'פעיל ידנית', icon: 'fa-circle-check' };
    if (activationDate && today < activationDate) return { active: false, label: 'ממתין לתאריך', icon: 'fa-clock' };
    if (start && today < start) return { active: true, label: 'מתחיל בתוך שבוע', icon: 'fa-hourglass-half' };
    if (end && today > end) return { active: false, label: 'הטיול הסתיים', icon: 'fa-box-archive' };
    return { active: true, label: 'מתרחש עכשיו', icon: 'fa-location-dot', now: true };
  }
  function personalHomeSummary(owned,actor,visible) {
    const summary={nextTrip:'—',todayActivities:'—'};
    if(!visible || !actor)return summary;
    const now=new Date(), today=localDateString(now);
    const active=row=>row && !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending;
    const eligible=owned.filter(trip=>active(trip) && trip.ownerId===actor);
    const current=adaptiveHomeContext(eligible,now);
    // An active trip and a future one can coexist. Use the same arrival ordering in both views.
    const future=current.type==='current'?adaptiveHomeContext(eligible.filter(t=>t.start>today),now):current;
    if(future.type==='upcoming')summary.nextTrip=future.trip.name || future.trip.city || future.trip.country || '—';
    if(current.type==='current'){
      const trip=current.trip, rows=trip.activities;
      // A reduced projection is not evidence of an empty itinerary.
      if(!Array.isArray(rows))return summary;
      if(trip.days!=null){
        // adaptiveHomeContext admits canonical dates only. Count calendar days without DST shifts.
        const offset=(Date.parse(today+'T00:00:00Z')-Date.parse(trip.start+'T00:00:00Z'))/86400000;
        if(!Number.isSafeInteger(offset) || offset<0)return summary;
        if(!['number','string'].includes(typeof trip.days) || !/^[1-9]\d*$/.test(String(trip.days)) ||
          !Number.isSafeInteger(Number(trip.days)) || offset>=Number(trip.days))return summary;
      }
      const counts=new Map();
      for(const row of rows){
        const id=String(row?.id??'').trim();
        counts.set(id,(counts.get(id)||0)+1);
      }
      summary.todayActivities=rows.filter(row=>active(row) && row.date===today &&
        ['string','number'].includes(typeof row.id) && String(row.id).trim()===String(row.id) &&
        String(row.id)!=='' && counts.get(String(row.id))===1 && (row.ownerId==null || row.ownerId===actor) &&
        (row.tripId==null || (['string','number'].includes(typeof row.tripId) && String(row.tripId)===String(trip.id)))).length;
    }
    return summary;
  }

  function readStaticActivity() { try { return JSON.parse(localStorage.getItem(staticActivityKey) || '{}'); } catch (error) { return {}; } }
  function writeStaticActivity(value) { localStorage.setItem(staticActivityKey, JSON.stringify(value)); }

  function ensureArchive() {
    var archive = document.querySelector('[data-trip-archive]');
    if (archive || !list) return archive;
    var heading = document.createElement('div');
    heading.className = 'trip-area-head';
    heading.innerHTML = '<h2>טיולים פעילים</h2><span data-active-count>0</span>';
    list.insertAdjacentElement('beforebegin', heading);
    archive = document.createElement('section');
    archive.className = 'trip-archive';
    archive.id = 'trip-archive';
    archive.dataset.tripArchive = '';
    archive.innerHTML = '<button class="trip-archive-toggle" type="button" data-archive-toggle aria-expanded="false"><i class="fa-solid fa-box-archive"></i><span><strong>ארכיון הטיולים</strong><small>טיול עתידי יופעל אוטומטית שבוע לפני היציאה</small></span><b data-archive-count>0</b><i class="fa-solid fa-chevron-down"></i></button><div class="modules trip-archive-list" data-archive-list hidden></div>';
    list.insertAdjacentElement('afterend', archive);
    archive.querySelector('[data-archive-toggle]').addEventListener('click', function (event) {
      var expanded = event.currentTarget.getAttribute('aria-expanded') === 'true';
      event.currentTarget.setAttribute('aria-expanded', String(!expanded));
      archive.querySelector('[data-archive-list]').hidden = expanded;
    });
    return archive;
  }

  function openArchiveFromNavigation(event) {
    if (event) event.preventDefault();
    var archive = ensureArchive();
    if (!archive) return;
    var toggle = archive.querySelector('[data-archive-toggle]');
    var archiveList = archive.querySelector('[data-archive-list]');
    toggle.setAttribute('aria-expanded', 'true');
    archiveList.hidden = false;
    archive.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cardShell(trip, isStatic, href, background) {
    var state = dateState(trip);
    var shell = document.createElement('article');
    shell.className = 'trip-card-shell' + (isStatic ? ' static-trip-card' : ' cloud-trip-card');
    shell.dataset.tripId = String(trip.id);
    shell.dataset.tripKind = isStatic ? 'static' : 'cloud';
    shell.dataset.start = trip.start || '';
    shell.dataset.end = trip.end || '';
    shell.dataset.days = trip.days || '';
    if (!isStatic) {
      shell.dataset.cloudTrip = String(trip.id);
      shell.dataset.tripOwner = String(trip.ownerId || '');
    }
    shell.innerHTML = '<a class="trip-card" href="' + escapeText(href) + '" style="background-image:url(\'' + escapeText(background) + '\')"><span class="trip-overlay"></span><span class="trip-flag trip-country-flag" aria-label="דגל ' + escapeText(trip.country) + '">' + countryFlag(trip.country) + '</span><span class="trip-copy"><span class="trip-date-state' + (state.now ? ' now' : '') + '"><i class="fa-solid ' + state.icon + '" aria-hidden="true"></i> ' + escapeText(state.label) + '</span><h2>' + escapeText(trip.country) + '</h2><p><i class="fa-solid fa-location-dot" aria-hidden="true"></i> ' + escapeText(trip.city) + '</p><span class="tag">' + (trip.start ? formatDate(trip.start) + ' – ' + formatDate(trip.end) : '') + '</span> <span class="tag">' + escapeText(trip.days) + ' ימים</span><strong>פתיחת הטיול <i class="fa-solid fa-arrow-left" aria-hidden="true"></i></strong></span></a><div class="trip-card-action-rail">' + (!isStatic ? '<button class="trip-edit-dates" type="button" data-trip-edit-dates aria-label="עריכת תאריכי הטיול"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i><span>תאריכים</span></button><button class="trip-delete" type="button" data-trip-delete aria-label="מחיקת הטיול"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>מחיקה</span></button>' : '') + '<button class="trip-activity-toggle' + (state.active ? ' active' : '') + '" type="button" data-trip-activity aria-pressed="' + String(state.active) + '"><i class="fa-solid ' + (state.active ? 'fa-circle-check' : 'fa-circle') + '" aria-hidden="true"></i><span>' + escapeText(state.active ? 'פעיל' : state.label) + '</span></button></div>';
    return shell;
  }

  function homeTripKey(id, ownerId) {
    return JSON.stringify([String(id), String(ownerId || '')]);
  }

  function tripFromHomeCard(shell) {
    if (!shell?.isConnected || !Object.hasOwn(shell.dataset, 'tripOwner')) return;
    return renderedTrips.get(homeTripKey(shell.dataset.tripId, shell.dataset.tripOwner));
  }

  function homeTripHref(trip) {
    return 'trip/custom/index.html?id=' + encodeURIComponent(trip.id) +
      (trip.ownerId ? '&owner=' + encodeURIComponent(trip.ownerId) : '');
  }

  function tripCard(trip) {
    var images = window.TravelMateDestinationImages;
    var background = images && images.cached(trip.city, trip.country) || images && images.fallback || 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1200&q=80';
    return cardShell(trip, false, homeTripHref(trip), background);
  }

  function tripIdentity(trip) {
    function clean(value) { return String(value || '').trim().toLowerCase().replace(/\s+/g, ' '); }
    return [clean(trip.country), clean(trip.city), clean(trip.start), clean(trip.end)].join('|');
  }

  function removeShadowedStaticTrips(trips) {
    var cloudIds = new Set(trips.map(function (trip) { return String(trip.id); }));
    var cloudIdentities = new Set(trips.map(tripIdentity));
    document.querySelectorAll('[data-trip-kind="static"]').forEach(function (shell) {
      var staticTrip = staticTripFromShell(shell);
      if (cloudIds.has(String(staticTrip.id)) || cloudIdentities.has(tripIdentity(staticTrip))) shell.remove();
    });
  }

  function renderTrips(trips) {
    if (!list) return;
    document.querySelectorAll('[data-cloud-trip]').forEach(function (node) {
      var card = node.querySelector('.trip-card');
      if (destinationImageObserver && card) destinationImageObserver.unobserve(card);
      node.remove();
    });
    var archiveList = ensureArchive().querySelector('[data-archive-list]');
    renderedTrips = new Map();
    var ambiguous = new Set();
    trips.forEach(function (trip) {
      var key = homeTripKey(trip.id, trip.ownerId);
      if (ambiguous.has(key)) return;
      if (renderedTrips.has(key)) { renderedTrips.delete(key); ambiguous.add(key); }
      else renderedTrips.set(key, trip);
    });
    var canonicalTrips = Array.from(renderedTrips.values());
    removeShadowedStaticTrips(canonicalTrips);
    canonicalTrips.forEach(function (trip) {
      var active = dateState(trip).active;
      var shell = tripCard(trip);
      (active ? list : archiveList).insertBefore(shell, active ? addButton : null);
      queueDestinationCardImage(shell, trip);
    });
    updateCounts();
    renderAdaptiveHome(canonicalTrips);
    handlePwaShortcut(canonicalTrips);
    window.dispatchEvent(new Event('travelmate:home-rendered'));
  }

  function prepareStaticTrips() {
    if (!list) return;
    var activity = readStaticActivity();
    [].slice.call(list.querySelectorAll('a.trip-card')).forEach(function (link, index) {
      if (link.closest('.trip-card-shell')) return;
      var id = link.dataset.staticId || 'featured-' + index;
      var trip = {
        id: id,
        country: link.dataset.country || link.querySelector('h2').textContent.trim(),
        city: link.querySelector('p').textContent.trim(),
        start: link.dataset.start || '', end: link.dataset.end || '', days: link.dataset.days || '',
        isActive: Object.prototype.hasOwnProperty.call(activity, id) ? activity[id] : undefined
      };
      var background = (link.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/) || [])[1] || '';
      link.replaceWith(cardShell(trip, true, link.getAttribute('href'), background.replace(/&amp;/g, '&')));
    });
  }

  function staticTripFromShell(shell, activeValue) {
    var link = shell.querySelector('.trip-card');
    return {
      id: shell.dataset.tripId,
      country: link.querySelector('h2').textContent.trim(), city: link.querySelector('p').textContent.trim(),
      start: shell.dataset.start || '', end: shell.dataset.end || '', days: shell.dataset.days || '', isActive: activeValue
    };
  }

  function organizeStaticTrips() {
    if (!list) return;
    var archiveList = ensureArchive().querySelector('[data-archive-list]');
    var activity = readStaticActivity();
    [].slice.call(document.querySelectorAll('[data-trip-kind="static"]')).forEach(function (shell) {
      var id = shell.dataset.tripId;
      var activeValue = Object.prototype.hasOwnProperty.call(activity, id) ? activity[id] : undefined;
      var active = dateState(staticTripFromShell(shell, activeValue)).active;
      (active ? list : archiveList).insertBefore(shell, active ? addButton : null);
    });
    updateCounts();
  }

  function updateCounts() {
    if (!list) return;
    var archive = ensureArchive();
    var archiveList = archive.querySelector('[data-archive-list]');
    var activeCount = list.querySelectorAll(':scope > .trip-card-shell').length;
    var archiveCount = archiveList.querySelectorAll(':scope > .trip-card-shell').length;
    document.querySelector('[data-active-count]').textContent = String(activeCount);
    archive.querySelector('[data-archive-count]').textContent = String(archiveCount);
    var empty = archiveList.querySelector('.trip-archive-empty');
    if (!archiveCount && !empty) {
      empty = document.createElement('div'); empty.className = 'trip-archive-empty'; empty.textContent = 'הארכיון ריק כרגע.'; archiveList.appendChild(empty);
    }
    if (archiveCount && empty) empty.remove();
  }

  async function saveHomeTripChange(trip, changes, visible) {
    var session = currentSession, route = location.href, version = homeEditRouteVersion;
    function current() {
      return visible() && session === currentSession && route === location.href && version === homeEditRouteVersion;
    }
    if (!current()) return false;
    if (session || trip.ownerId) {
      if (!session || !cloud.editOwnedHomeFields) throw new Error('TRIP_AUTHORITY_UNAVAILABLE');
      var actor = cloud.currentUserId(), generation = cloud.currentIdentityGeneration();
      var fields = {...changes};
      delete fields.days; // The canonical boundary derives days from the admitted date pair.
      var receipt = await cloud.editOwnedHomeFields(trip,fields,actor,generation,current,false);
      return current() && receipt?.saved === true;
    }
    return Boolean(await cloud.upsertLocalTrip(Object.assign({},trip,changes))) && current();
  }
  // Editing includes archived trips. Validate civil dates without the wizard’s future-only rule.
  function homeDateTime(value) {
    if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    var time = Date.parse(value+'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? time : NaN;
  }
  var closeTripDateEditor;
  var legacyDateEditStatus;
  function reportDateEditRetirement() {
    if (!window.dispatchEvent(new CustomEvent('travelmate:home-date-edit-retired', { cancelable: true }))) return;
    if (legacyDateEditStatus?.isConnected) {
      legacyDateEditStatus.textContent = 'עריכת התאריכים בוטלה בעקבות שינוי בחשבון.';
    }
  }
  function homeModalFocusables(panel) {
    return [].slice.call(panel.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(function (node) {
      return node.isConnected && node.tabIndex >= 0 && !node.matches(':disabled') &&
        !node.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') &&
        node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
    });
  }

  function homeOtherDialogHasFocus(panel) {
    var active = document.activeElement;
    var dialog = active?.closest?.('[aria-modal="true"],dialog[open]');
    return Boolean(dialog && dialog !== panel && !dialog.contains(panel) &&
      !dialog.closest('[hidden],[inert],[aria-hidden="true"],.modal-backdrop:not(.open)') &&
      dialog.getClientRects().length);
  }

  function editTripDates(trip, opener) {
    if (closeTripDateEditor) closeTripDateEditor();
    if (!legacyDateEditStatus) {
      legacyDateEditStatus = document.createElement('div');
      legacyDateEditStatus.setAttribute('role', 'status');
      legacyDateEditStatus.dataset.homeDateEditCancelled = '';
      document.getElementById('main-content')?.prepend(legacyDateEditStatus);
    }
    legacyDateEditStatus.textContent = '';
    var actor = cloud.currentUserId();
    var generation = cloud.currentIdentityGeneration();
    if (String(trip.ownerId || '') !== String(actor || '') || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending) {
      reportDateEditRetirement();
      return;
    }
    var openingUrl=location.href, openingRouteVersion=homeEditRouteVersion;
    var routeCurrent;
    try { if (cloud.homeAdmission) routeCurrent = homeRouteGuard(); }
    catch (error) { return; }
    var submitting = false;
    var backdrop = document.createElement('section');
    backdrop.className = 'trip-date-editor-backdrop';
    backdrop.innerHTML = '<form class="trip-date-editor" role="dialog" aria-modal="true" aria-labelledby="trip-date-editor-title"><button class="trip-date-editor-close" type="button" aria-label="סגירה"><i class="fa-solid fa-xmark"></i></button><div><small>עדכון הטיול</small><h2 id="trip-date-editor-title">עריכת תאריכים</h2><p>' + escapeText(trip.city) + ', ' + escapeText(trip.country) + '</p></div><label><span>תאריך יציאה</span><input type="date" name="start" value="' + escapeText(trip.start) + '" required></label><label><span>תאריך חזרה</span><input type="date" name="end" value="' + escapeText(trip.end) + '" required></label><p class="trip-date-editor-error" role="alert"></p><button class="trip-date-editor-save" type="submit"><i class="fa-solid fa-calendar-check"></i> שמירת התאריכים</button></form>';
    document.body.appendChild(backdrop);
    document.body.classList.add('trip-date-editor-open');
    var editor = backdrop.querySelector('.trip-date-editor');
    var save = editor.querySelector('.trip-date-editor-save');
    function current() {
      return editor.isConnected && openingUrl === location.href && openingRouteVersion === homeEditRouteVersion &&
        cloud.currentUserId() === actor &&
        cloud.currentIdentityGeneration() === generation && (!routeCurrent || routeCurrent());
    }
    function retire() {
      leave();
      reportDateEditRetirement();
    }
    function onAccountChange(event) {
      if (event.detail?.storageReady === false || cloud.currentUserId() !== actor ||
          cloud.currentIdentityGeneration() !== generation) retire();
      else if (!current()) leave();
    }
    function onStorage(event) {
      if (cloud.cacheChangeType(event.key) === 'account') retire();
    }
    function leave(){close(false);}
    function close(restore) {
      if (closeTripDateEditor !== close) return;
      var returnFocus=restore!==false && current() && location.href===openingUrl;
      closeTripDateEditor = null;
      window.removeEventListener('travelmate:account-context-changed', onAccountChange);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('popstate', leave);
      document.removeEventListener('keydown', onDateKeydown);
      document.body.classList.remove('trip-date-editor-open');
      backdrop.remove();
      if(!returnFocus)return;
      function matches(button){
        var row=tripFromHomeCard(button?.closest('.trip-card-shell'));
        return row && String(row.id)===String(trip.id) && String(row.ownerId||'')===String(trip.ownerId||'') &&
          !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending && !button.disabled && !button.closest('[hidden],[inert]') && button.getClientRects().length;
      }
      if(matches(opener)){opener.focus();return;}
      var buttons=Array.from(document.querySelectorAll('[data-trip-edit-dates]')).filter(matches);
      if(buttons.length===1)buttons[0].focus();
    }
    closeTripDateEditor = close;
    window.addEventListener('travelmate:account-context-changed', onAccountChange);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', leave);
    window.addEventListener('popstate', leave);
    editor.querySelector('.trip-date-editor-close').addEventListener('click', close);
    backdrop.addEventListener('click', close);
    editor.addEventListener('click', function (event) { event.stopPropagation(); });
    function onDateKeydown(event) {
      if (event.defaultPrevented || !current() || homeOtherDialogHasFocus(editor)) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      var focusable = homeModalFocusables(editor);
      if (!focusable.length) { event.preventDefault(); return; }
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      else if (!editor.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    }
    document.addEventListener('keydown', onDateKeydown);
    editor.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (!current()) { close(); return; }
      if (submitting) return;
      var start = editor.elements.start.value;
      var end = editor.elements.end.value;
      var days = daysBetween(start, end);
      var error = editor.querySelector('.trip-date-editor-error');
      if (!Number.isSafeInteger(days)) { error.textContent = 'יש לבחור תאריכי יציאה וחזרה תקינים.'; return; }
      if (days < 1) { error.textContent = 'תאריך החזרה חייב להיות אחרי תאריך היציאה.'; return; }
      if (days > 60) { error.textContent = 'אפשר להגדיר טיול של עד 60 ימים.'; return; }
      if(start===trip.start && end===trip.end){close();return;}
      submitting = true;
      error.textContent = '';
      save.disabled = editor.elements.start.disabled = editor.elements.end.disabled = true;
      try {
        if (cloud.homeAdmission) {
          var receipt=await cloud.homeAdmission.edit(trip,{start:start,end:end,days:days},current);
          if (current()) {
            hydrateCachedTrips(); close();
            if (receipt.remote==='PENDING') setMessage('השינוי נשמר במכשיר וממתין לסנכרון.');
          }
          return;
        }
        var saved = await saveHomeTripChange(trip,{start:start,end:end,days:days},current);
        if (!current()) return;
        if (saved) { hydrateCachedTrips(); close(); }
        else error.textContent = 'שמירת התאריכים לא אושרה.';
      } catch (failure) {
        if (current()) error.textContent = failure.message==='TRIP_DATE_RANGE_REVIEW'
          ? 'יש פריטים מחוץ לטווח החדש. בחרו טווח שכולל אותם או בדקו אותם בעריכת פרטי הטיול.'
          : cloud.homeAdmission ? 'השמירה לא הושלמה: '+failure.message : 'שמירת התאריכים לא אושרה.';
      } finally {
        submitting = false;
        if (current()) save.disabled = editor.elements.start.disabled = editor.elements.end.disabled = false;
      }
    });
    editor.elements.start.focus();
  }

  document.addEventListener('click', async function (event) {
    var deleteButton = event.target.closest('[data-trip-delete]');
    if (deleteButton) {
      event.preventDefault(); event.stopPropagation();
      var deleteShell = deleteButton.closest('.trip-card-shell');
      var tripToDelete = tripFromHomeCard(deleteShell);
      if (cloud && cloud.homeAdmission) { setMessage('מחיקה אינה זמינה במצב הבדיקה.',true); return; }
      if (!tripToDelete || deleteButton.disabled) return;
      var actor = cloud.currentUserId(), generation = cloud.currentIdentityGeneration();
      var deleteRoute = location.href, deleteVersion = homeEditRouteVersion, deleteSession = sessionGeneration;
      deleteButton.disabled = true;
      try {
        await window.TravelMateHomeOwner.remove(tripToDelete.id, {
          userId: tripToDelete.ownerId, generation: generation,
          isCurrent: function () { return tripFromHomeCard(deleteShell) === tripToDelete; }
        });
      } catch (error) {
        if (actor !== cloud.currentUserId() || generation !== cloud.currentIdentityGeneration() ||
            deleteRoute !== location.href || deleteVersion !== homeEditRouteVersion || deleteSession !== sessionGeneration) return;
        window.alert('המחיקה לא אושרה. בדקו שהחשבון והחיבור פעילים ונסו שוב.');
      } finally {
        if (deleteButton.isConnected) deleteButton.disabled = false;
      }
      return;
    }
    var editDates = event.target.closest('[data-trip-edit-dates]');
    if (editDates) {
      event.preventDefault();
      event.stopPropagation();
      var editShell = editDates.closest('.trip-card-shell');
      var editTrip = tripFromHomeCard(editShell);
      if (editTrip) editTripDates(editTrip, editDates);
      return;
    }
    var button = event.target.closest('[data-trip-activity]');
    if (!button) return;
    var shell = button.closest('.trip-card-shell');
    var id = shell.dataset.tripId;
    var nextActive = button.getAttribute('aria-pressed') !== 'true';
    if (shell.dataset.tripKind === 'static') {
      var values = readStaticActivity();
      values[id] = nextActive;
      writeStaticActivity(values);
      var link = shell.querySelector('.trip-card');
      var replacement = cardShell(staticTripFromShell(shell, nextActive), true, link.getAttribute('href'), (link.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/) || [, ''])[1]);
      shell.replaceWith(replacement);
      organizeStaticTrips();
      return;
    }
    var trip = tripFromHomeCard(shell);
    if (!trip) return;
    if (cloud.homeAdmission) {
      var current=homeRouteGuard(function(){return button.isConnected;});
      try {
        var receipt=await cloud.homeAdmission.edit(trip,{isActive:nextActive},current);
        if(current()) {
          hydrateCachedTrips();
          if(receipt.remote==='PENDING') setMessage('השינוי נשמר במכשיר וממתין לסנכרון.');
        }
      }
      catch(failure) { if(current()) setMessage('השמירה לא הושלמה: '+failure.message,true); }
      return;
    }
    try {
      if (await saveHomeTripChange(trip,{isActive:nextActive},function () { return button.isConnected; })) hydrateCachedTrips();
    } catch (failure) { if (button.isConnected) setMessage('שמירת השינוי לא אושרה.',true); }
  });

  function createAccountPanel() {
    var backdrop = document.createElement('section');
    backdrop.className = 'cloud-account-backdrop';
    backdrop.dataset.cloudAccountBackdrop = '';
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    var panel = document.createElement('div');
    panel.className = 'cloud-account';
    panel.dataset.cloudAccount = '';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'cloud-account-title');
    panel.innerHTML = '<div class="cloud-account-copy"><h2 id="cloud-account-title">התחברות</h2><small data-cloud-message role="status" aria-live="polite" data-message-state="info">התחברו כדי לשמור את כל הטיולים בענן הפרטי.</small></div><form data-cloud-auth-form><label class="cloud-auth-field"><span>דואר אלקטרוני</span><span class="cloud-auth-input"><i class="fa-regular fa-envelope" aria-hidden="true"></i><input name="email" type="email" autocomplete="email" required placeholder="הזן אימייל"></span></label><label class="cloud-auth-field"><span>סיסמה</span><span class="cloud-auth-input"><i class="fa-solid fa-lock" aria-hidden="true"></i><input name="password" type="password" autocomplete="current-password" required placeholder="הזן את הסיסמה"></span></label><label class="cloud-auth-field" data-native-signup-confirm hidden><span>אימות סיסמה</span><span class="cloud-auth-input"><i class="fa-solid fa-lock" aria-hidden="true"></i><input name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" disabled placeholder="הקלידו שוב את הסיסמה"></span></label><button class="cloud-login-submit" type="submit">להתחבר</button><div class="cloud-auth-secondary" aria-label="אפשרויות התחברות נוספות"><button type="button" class="cloud-create-account" data-cloud-signup>צריך חשבון?</button><button type="button" class="cloud-create-account" data-cloud-forgot>שכחתי סיסמה</button><button type="button" class="cloud-create-account" data-cloud-resend>לא קיבלתי מייל · שלח שוב</button></div></form><form data-cloud-password-form hidden><input name="newPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="סיסמה חדשה · לפחות 8 תווים"><input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required placeholder="אימות הסיסמה החדשה"><button type="submit"><i class="fa-solid fa-key"></i> שמירת סיסמה חדשה</button><button type="button" class="secondary" data-cloud-password-cancel>ביטול</button></form><div class="cloud-account-session" data-cloud-session hidden><span><i class="fa-solid fa-circle-check"></i> מחובר/ת בתור <strong data-cloud-email></strong></span><section class="cloud-avatar-editor" data-cloud-avatar-editor aria-labelledby="cloud-avatar-title"><span class="cloud-avatar-preview" data-cloud-avatar-preview data-user-avatar hidden aria-hidden="true"></span><div class="cloud-avatar-copy"><strong id="cloud-avatar-title">הפרופיל שלי</strong><small>תמונה והעדפות נסיעה נשמרות בחשבון הקיים. עיבוד התמונה מתבצע במכשיר; לאחר שמירה האווטר זמין דרך כתובת ציבורית.</small></div><div class="cloud-avatar-actions"><button type="button" class="secondary" data-profile-wizard-open>עריכת פרופיל</button><button type="button" class="secondary" data-cloud-avatar-remove>הסרת תמונה</button><label class="cloud-avatar-pick cloud-avatar-legacy" hidden>בחירת תמונה<input type="file" data-cloud-avatar-input accept="image/jpeg,image/png,image/webp"></label><button type="button" data-cloud-avatar-upload hidden disabled>שמירת תמונה</button></div><small class="cloud-avatar-status" data-cloud-avatar-status role="status" aria-live="polite"></small></section><form class="cloud-profile-form" data-cloud-profile-form><label class="cloud-auth-field"><span>שם תצוגה</span><span class="cloud-auth-input"><i class="fa-regular fa-user" aria-hidden="true"></i><input name="displayName" type="text" maxlength="80" autocomplete="name" placeholder="איך לפנות אליך?"></span></label><button type="submit" class="secondary" data-cloud-profile-save><i class="fa-solid fa-user-check"></i> שמירת שם</button></form><button type="button" data-cloud-sync-now><i class="fa-solid fa-arrows-rotate"></i> סנכרון עכשיו</button><button type="button" class="secondary" data-cloud-change-password><i class="fa-solid fa-key"></i> שינוי סיסמה</button><button type="button" class="secondary" data-cloud-signout>יציאה</button></div>';
    var smartProfile = panel.querySelector('[data-cloud-avatar-editor]');
    smartProfile.classList.add('cloud-smart-profile');
    smartProfile.dataset.smartProfile = '';
    smartProfile.innerHTML = '<div class="cloud-smart-profile-head"><span class="cloud-avatar-preview" data-cloud-avatar-preview data-user-avatar hidden aria-hidden="true"></span><div><small data-smart-profile-greeting></small><strong id="cloud-avatar-title" data-smart-profile-name>הפרופיל שלי</strong><span data-smart-profile-email></span></div></div><section class="cloud-declared-preferences" aria-labelledby="cloud-declared-title"><div><small>מה שסיפרת ל־TravelMate</small><h3 id="cloud-declared-title">העדפות הנסיעה המוצהרות שלך</h3></div><p data-smart-profile-completion></p><div class="cloud-preference-chips" data-smart-profile-preferences></div><p data-smart-profile-empty hidden>עדיין לא הוגדרו העדפות נסיעה.</p><p class="cloud-learning-state" data-smart-profile-learning></p></section><section class="cloud-learned-profile" data-learned-profile-host aria-label="העדפות נלמדות"><p class="cloud-learned-loading">העדפות נלמדות נטענות לאחר פתיחת החשבון.</p></section><p class="cloud-profile-privacy"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i><span>ההעדפות בשליטתך. Mate מקבל העדפות מוצהרות, ורק העדפות נלמדות שאישרת במפורש כשהלמידה פעילה. מסמכים, הערות פרטיות, הודעות פרטיות ו־GPS אינם משמשים ללמידה.</span></p><div class="cloud-avatar-actions"><button type="button" class="secondary cloud-profile-edit" data-profile-wizard-open><i class="fa-solid fa-image" aria-hidden="true"></i> תמונה ואווטר</button><button type="button" class="secondary cloud-profile-interests" data-profile-interests-open><i class="fa-solid fa-heart" aria-hidden="true"></i> העדפות ותחומי עניין</button><button type="button" class="secondary" data-cloud-avatar-remove>הסרת תמונה</button><label class="cloud-avatar-pick cloud-avatar-legacy" hidden>בחירת תמונה<input type="file" data-cloud-avatar-input accept="image/jpeg,image/png,image/webp"></label><button type="button" data-cloud-avatar-upload hidden disabled>שמירת תמונה</button></div><small class="cloud-avatar-status" data-cloud-avatar-status role="status" aria-live="polite"></small>';
    var legacyProfileForm = panel.querySelector('[data-cloud-profile-form]');
    if (legacyProfileForm) legacyProfileForm.remove();
    panel.classList.add('cloud-account-split');
    panel.insertAdjacentHTML('afterbegin', '<button class="cloud-account-close" type="button" data-cloud-account-close aria-label="סגירת חלון ההתחברות"><i class="fa-solid fa-xmark"></i></button>');
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    return panel;
  }

  var accountPanel = createAccountPanel();
  if (window.TravelMateTheme && window.TravelMateTheme.refreshAccentChoices) window.TravelMateTheme.refreshAccentChoices();
  var authForm = accountPanel.querySelector('[data-cloud-auth-form]');
  var passwordForm = accountPanel.querySelector('[data-cloud-password-form]');
  var avatarInput = accountPanel.querySelector('[data-cloud-avatar-input]');
  var avatarUpload = accountPanel.querySelector('[data-cloud-avatar-upload]');
  var avatarRemove = accountPanel.querySelector('[data-cloud-avatar-remove]');
  var avatarPreview = accountPanel.querySelector('[data-cloud-avatar-preview]');
  var avatarStatus = accountPanel.querySelector('[data-cloud-avatar-status]');
  var pendingAvatarFile = null;
  var pendingAvatarPreviewUrl = '';
  var avatarBusy = false;
  var avatarRenderGeneration = 0;

  var sessionPanel = accountPanel.querySelector('[data-cloud-session]');
  var message = accountPanel.querySelector('[data-cloud-message]');
  var accountBackdrop = accountPanel.closest('[data-cloud-account-backdrop]');
  var accountOpenButtons = [].slice.call(document.querySelectorAll('[data-cloud-account-open]'));
  var lastAccountOpenButton = null;
  authForm.addEventListener('input', function (event) {
    accountBackdrop.__travelMateSignInFocusGeneration = (accountBackdrop.__travelMateSignInFocusGeneration || 0) + 1;
    if (['email','password','passwordConfirm'].includes(event.target.name)) clearAccountNotice();
  });

  async function openAccountModal(event) {
    var admit = arguments[1];
    var opening = accountBackdrop.__travelMateOpening = {};
    lastAccountOpenButton = event && event.currentTarget ? event.currentTarget : lastAccountOpenButton;
    if (window.TravelMateFeatures && typeof window.TravelMateFeatures.ensureAccount === 'function') {
      try { await window.TravelMateFeatures.ensureAccount(); }
      catch (error) { console.error('TravelMate account feature failed to load', error); }
    }
    if(accountBackdrop.__travelMateOpening!==opening || (admit && !admit()))return false;
    if (window.TravelMateSecurity && window.TravelMateSecurity.resumeCaptcha) window.TravelMateSecurity.resumeCaptcha();
    accountBackdrop.__travelMateSignInFocusGeneration = (accountBackdrop.__travelMateSignInFocusGeneration || 0) + 1;
    accountBackdrop.hidden = false;
    accountBackdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('cloud-account-open');
    var firstField = accountPanel.querySelector('form:not([hidden]) input');
    var firstControl = firstField || accountPanel.querySelector('[data-cloud-account-close]');
    if (firstControl) firstControl.focus();
  }

  function clearAccountNotice() {
    var notice = accountBackdrop.__travelMateAuthNotice;
    accountBackdrop.__travelMateAuthNotice = null;
    if (notice && message.textContent === notice) setMessage('');
  }

  function clearAuthFormSecrets() {
    clearAccountNotice();
    var form = accountPanel.querySelector('[data-cloud-auth-form]');
    if (form?.elements?.password) form.elements.password.value = '';
    if (form?.elements?.passwordConfirm) form.elements.passwordConfirm.value = '';
    var status = accountPanel.querySelector('[data-cloud-message]');
    if (status?.dataset?.signupValidation === status?.textContent && status?.textContent) setMessage('');
  }

  function closeAccountModal() {
    if (accountPanel.dataset?.passwordEditing) return finishPasswordChange(true);
    var wasOpen = !accountBackdrop.hidden;
    if (wasOpen) clearAuthFormSecrets();
    accountBackdrop.__travelMateOpening = null;
    accountBackdrop.__travelMateSignInFocusGeneration = (accountBackdrop.__travelMateSignInFocusGeneration || 0) + 1;
    if (window.TravelMateSecurity && window.TravelMateSecurity.pauseCaptcha) window.TravelMateSecurity.pauseCaptcha();
    accountBackdrop.hidden = true;
    accountBackdrop.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('cloud-account-open');
    if (wasOpen) {
      var returnButton = document.querySelector?.('[data-home-account-entry]') || lastAccountOpenButton;
      if (returnButton?.isConnected) returnButton.focus({ preventScroll: true });
    }
  }

  accountOpenButtons.forEach(function (button) {
    button.addEventListener('click', openAccountModal);
  });
  accountPanel.querySelector('[data-cloud-account-close]').addEventListener('click', closeAccountModal);
  accountBackdrop.addEventListener('click', function (event) {
    if (event.target === accountBackdrop) closeAccountModal();
  });
  document.addEventListener('keydown', function (event) {
    if (accountBackdrop.hidden) return;
    if (event.defaultPrevented || homeOtherDialogHasFocus(accountPanel)) return;
    if (event.key === 'Escape') { event.preventDefault(); closeAccountModal(); return; }
    if (event.key !== 'Tab') return;
    var focusable = homeModalFocusables(accountPanel);
    if (!focusable.length) { event.preventDefault(); return; }
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    else if (!accountPanel.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  });

  function setMessage(value, error, signupValidation) {
    accountBackdrop.__travelMateAuthNotice = null;
    if (signupValidation) message.dataset.signupValidation = value;
    else delete message.dataset.signupValidation;
    var state = error ? 'error' : /התקבלה|נשלח|אושר|מסונכרן|הכול מסונכרן/.test(value) ? 'success' : 'info';
    message.textContent = value;
    message.classList.toggle('error', Boolean(error));
    message.dataset.messageState = state;
    message.setAttribute('role', error ? 'alert' : 'status');
  }

  function authMessage(error) {
    var value = String(error && (error.message || error.code) || '');
    if (/email not confirmed/i.test(value)) return 'החשבון עדיין לא אומת. לחץ על „לא קיבלתי מייל” כדי לשלוח שוב.';
    if (/email address not authorized/i.test(value)) return 'Supabase אינו מורשה לשלוח לכתובת הזו. יש להגדיר SMTP פרטי או להשתמש בכתובת של חבר צוות הפרויקט.';
    if (/rate limit|too many requests|over_email_send_rate_limit/i.test(value)) return 'הגעת למגבלת השליחה של Supabase. המתן כשעה ונסה שוב, או הגדר SMTP פרטי.';
    if (/CAPTCHA_REQUIRED|captcha|verification.*failed/i.test(value)) return 'יש להשלים את בדיקת האבטחה לפני הפעולה. אם הבדיקה לא נטענה, בדוק את החיבור ונסה שוב.';
    if (/invalid login/i.test(value)) return 'כתובת הדוא״ל או הסיסמה אינן נכונות. אם טרם אימתת את החשבון, שלח שוב את מייל האימות.';
    if (/AVATAR_CONFLICT/i.test(value)) return 'תמונת הפרופיל השתנתה במכשיר או בחלון אחר. המצב העדכני נטען; אפשר לבחור שוב תמונה אם רוצים להחליף אותה.';
    if (/AVATAR_OFFLINE/i.test(value)) return 'שינוי תמונת פרופיל דורש חיבור לרשת.';
    if (/AUTH_CONTEXT_CHANGED/i.test(value)) return 'החשבון השתנה בזמן הפעולה. לא בוצע שינוי בחשבון החדש.';
    return 'לא הצלחנו להשלים את הפעולה. נסו שוב בעוד רגע.';
  }

  function personalizedUser(user) {
    var shared = window.TravelMateUserProfile;
    if (shared && typeof shared.fromUser === 'function') return shared.fromUser(user);
    var metadata = user && user.user_metadata || {};
    var email = String(user && user.email || '').trim();
    var rawName = String(metadata.display_name || metadata.full_name || metadata.name || '').trim();
    var emailName = email ? email.split('@')[0].replace(/[._-]+/g, ' ').trim() : '';
    var name = rawName || emailName;
    var firstName = name ? name.split(/\s+/)[0] : '';
    var hour = new Date().getHours();
    var greeting = hour < 5 ? 'לילה טוב' : hour < 12 ? 'בוקר טוב' : hour < 17 ? 'צהריים טובים' : 'ערב טוב';
    var initials = name ? name.split(/\s+/).slice(0, 2).map(function (part) { return part.charAt(0); }).join('').toUpperCase() : (email ? email.charAt(0).toUpperCase() : '');
    return { name: name, firstName: firstName, greeting: greeting, initials: initials, avatarUrl: '' };
  }

  function paintAvatar(avatar, user, profile) {
    avatar.hidden = !user;
    avatar.textContent = user ? profile.initials : '';
    avatar.classList.toggle('has-image', Boolean(user && profile.avatarUrl));
    avatar.style.backgroundImage = user && profile.avatarUrl ? 'url("' + profile.avatarUrl.replace(/"/g, '%22') + '")' : '';
    avatar.dataset.avatarUrl = user && profile.avatarUrl ? profile.avatarUrl : '';
    var renderGeneration = String(++avatarRenderGeneration);
    avatar.dataset.avatarGeneration = renderGeneration;
    avatar.setAttribute('aria-label', user && profile.name ? 'משתמש: ' + profile.name : 'משתמש מחובר');
    if (user && profile.avatarUrl && typeof window.Image === 'function') {
      var expected = profile.avatarUrl;
      var probe = new window.Image();
      probe.onerror = function () { if (avatar.dataset.avatarGeneration === renderGeneration && avatar.dataset.avatarUrl === expected) { avatar.classList.remove('has-image'); avatar.style.backgroundImage = ''; avatar.dataset.avatarUrl = ''; avatar.textContent = profile.initials || ''; } };
      probe.src = expected;
    }
  }

  function renderPersonalization(session) {
    var user = session && session.user;
    var profile = personalizedUser(user);
    document.querySelectorAll('[data-account-label]').forEach(function (label) {
      label.textContent = user ? profile.greeting + (profile.firstName ? ', ' + profile.firstName : '') : 'התחברות';
    });
    document.querySelectorAll('[data-user-avatar]').forEach(function (avatar) { paintAvatar(avatar, user, profile); });
    document.querySelectorAll('[data-cloud-account-open]').forEach(function (button) {
      var icon = button.querySelector('[data-account-icon]');
      if (icon) icon.hidden = Boolean(user);
    });
    renderSmartProfile(session);
  }

  function refreshLocalGreeting() {
    if(document.hidden)return;
    const day=localDateString();
    if(lastGreetingDay!==day){
      lastGreetingDay=day;
      if(['01','19','20'].includes(document.body.dataset.homeScreen))
        window.dispatchEvent(new CustomEvent('travelmate:home-rendered',{detail:{localDayChanged:true}}));
    }
    if(!currentSession || !currentSession.user)return;
    var profile=personalizedUser(currentSession.user);
    var text=profile.greeting+(profile.firstName?' '+profile.firstName:'');
    document.querySelectorAll('[data-account-label],[data-smart-profile-greeting],[data-home-greeting]').forEach(function(node){node.textContent=text;});
  }
  var lastGreetingDay=localDateString();
  document.addEventListener('visibilitychange',refreshLocalGreeting);
  window.addEventListener('pageshow',refreshLocalGreeting);
  setInterval(refreshLocalGreeting,60000);

  function renderSmartProfile(session) {
    var host = accountPanel && accountPanel.querySelector('[data-smart-profile]');
    var user = session && session.user;
    if (!host || !user) return;
    var profile = personalizedUser(user);
    var helper = window.TravelMateUserProfile;
    var summary = helper && typeof helper.preferenceSummary === 'function' ? helper.preferenceSummary(profile.preferences) : { items: [], isEmpty: true, learningEnabled: false };
    var greeting = host.querySelector('[data-smart-profile-greeting]');
    var name = host.querySelector('[data-smart-profile-name]');
    var email = host.querySelector('[data-smart-profile-email]');
    var list = host.querySelector('[data-smart-profile-preferences]');
    var completion = host.querySelector('[data-smart-profile-completion]');
    var empty = host.querySelector('[data-smart-profile-empty]');
    var learning = host.querySelector('[data-smart-profile-learning]');
    greeting.textContent = profile.greeting + (profile.firstName ? ', ' + profile.firstName : '');
    name.textContent = profile.name || 'הפרופיל שלי';
    email.textContent = String(user.email || '');
    list.replaceChildren();
    completion.textContent = summary.completionLabel || '';
    summary.items.forEach(function (item) {
      var chip = document.createElement('span');
      var label = document.createElement('small');
      var value = document.createElement('strong');
      label.textContent = item.label;
      value.textContent = item.valueLabel;
      chip.append(label, value);
      list.appendChild(chip);
    });
    empty.hidden = !summary.isEmpty;
    learning.classList.toggle('is-enabled', summary.learningEnabled === true);
    learning.textContent = summary.learningEnabled === true ? 'התאמה עתידית: הצטרפת במפורש' : 'התאמה עתידית: כבויה עד להצטרפות מפורשת';
  }

  function adaptiveHomeContext(trips,now) {
    var shared = window.TravelMateUserProfile;
    if (shared && typeof shared.selectHomeContext === 'function') {
      const eligible=(Array.isArray(trips)?trips:[]).filter(trip=>trip && !trip.deleted && !trip.deletedAt &&
        !trip.deleted_at && !trip.deletePending && homeDateTime(trip.start)<=homeDateTime(trip.end));
      return shared.selectHomeContext(eligible, now || new Date());
    }
    return { type: 'empty', trip: null };
  }

  function renderAdaptiveHome(trips) {
    var host = document.querySelector('[data-home-personal-summary]');
    if (!host) return;
    var user = currentSession && currentSession.user;
    host.hidden = !user;
    if (!user) return;
    var profile = personalizedUser(user);
    var context = adaptiveHomeContext(trips || Array.from(renderedTrips.values()));
    var greeting = host.querySelector('[data-home-greeting]');
    var kicker = host.querySelector('[data-home-context-kicker]');
    var copy = host.querySelector('[data-home-context]');
    var action = host.querySelector('[data-home-context-action]');
    if (greeting) greeting.textContent = profile.greeting + (profile.firstName ? ', ' + profile.firstName : '');
    if (!kicker || !copy || !action) return;
    var trip = context.trip;
    if (context.type === 'current' && trip) {
      kicker.textContent = 'הפרופיל שלי';
      copy.textContent = 'הטיול ל־' + trip.city + ' מתקיים עכשיו' + (context.daysRemaining ? ' · נשארו ' + context.daysRemaining + ' ימים' : ' · זה היום האחרון') + '.';
      action.href = homeTripHref(trip);
      action.innerHTML = 'חזרה לטיול <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>';
      return;
    }
    if (context.type === 'upcoming' && trip) {
      kicker.textContent = 'הפרופיל שלי';
      copy.textContent = 'הטיול ל־' + trip.city + ' מתחיל ' + (context.daysUntil === 1 ? 'מחר' : 'בעוד ' + context.daysUntil + ' ימים') + '.';
      action.href = homeTripHref(trip);
      action.innerHTML = 'להמשך התכנון <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>';
      return;
    }
    if (context.type === 'recent' && trip) {
      kicker.textContent = 'הפרופיל שלי';
      copy.textContent = 'הטיול האחרון ל־' + trip.city + ' הסתיים ' + (context.daysAgo === 1 ? 'אתמול' : 'לפני ' + context.daysAgo + ' ימים') + '. אפשר להשלים זיכרונות ופרטים שנשארו.';
      action.href = homeTripHref(trip);
      action.innerHTML = 'פתיחת הטיול <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>';
      return;
    }
    kicker.textContent = 'הפרופיל שלי';
    copy.textContent = 'אין כרגע טיול אישי פעיל. אפשר לבחור יעד חדש ולהתחיל לתכנן.';
    action.href = '#active-trips';
    action.innerHTML = 'לטיולים שלי <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>';
  }

  function notifyTripList() {
    window.dispatchEvent(new Event('travelmate:home-rendered'));
  }

  function resetTripList(session, phase) {
    clearTimeout(tripListExpiryTimer);
    tripListLoad = { phase: phase };
    tripListSession = null;
    if (!session?.user?.id) return;
    var owner = String(session.user.id), token = session.access_token;
    var claims;
    try {
      var part = token?.split('.')[1];
      claims = part && JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    } catch (_) {}
    if (claims?.sub && claims.sub !== owner) return;
    var expiry = Math.min(session.expires_at == null ? Infinity : Number(session.expires_at) * 1000,
      claims?.exp == null ? Infinity : Number(claims.exp) * 1000);
    var scope = tripListSession = { owner: owner, session: session, token: token, cloud: cloud,
      identity: cloud.currentIdentityGeneration?.(), epoch: sessionGeneration, expiry: expiry };
    function watchExpiry() {
      var remaining = scope.expiry - Date.now();
      if (tripListSession !== scope) return;
      if (remaining > 0) tripListExpiryTimer = setTimeout(watchExpiry, Math.min(remaining, 2147483647));
      else notifyTripList();
    }
    if (Number.isFinite(expiry) && expiry > Date.now()) watchExpiry();
  }

  function currentTripListScope(scope) {
    return Boolean(scope && scope === tripListSession && !storageUnavailable && !passwordChangeMode &&
      scope.cloud === cloud && scope.session === currentSession && scope.token === currentSession?.access_token &&
      scope.owner === cloud.currentUserId?.() && scope.identity === cloud.currentIdentityGeneration?.() &&
      scope.epoch === sessionGeneration && Date.now() < scope.expiry);
  }

  function tripListPresentation() {
    var current = currentTripListScope(tripListSession), offline = navigator.onLine === false;
    if (storageUnavailable || currentSession && !current) {
      var retry = storageUnavailable && !offline && !passwordChangeMode && cloud?.canRetryOwnerExpense?.();
      return { phase: 'unavailable', showTrips: false, retry: Boolean(retry) };
    }
    if (offline) {
      var status = cloud.localStorageStatus?.();
      var cachedOwner = !currentSession && !tripListSignedOut && status?.state === 'READY' &&
        status.userId && status.userId === cloud.currentUserId?.();
      return { phase: 'offline', showTrips: Boolean(current || cachedOwner) };
    }
    if (!current) return { phase: currentSession ? 'unavailable' : tripListLoad.phase, showTrips: false };
    if (cloud.homeAdmission) return { phase: 'local', showTrips: true };
    var phase = tripListLoad.phase;
    return { phase: phase, showTrips: true, retry: typeof cloud.syncLocalTrips === 'function' &&
      (phase === 'failed' || phase === 'unconfirmed'), retryPending: phase === 'loading' && tripListLoad.fromRetry };
  }

  function hydrateCachedTrips() {
    var trips = cloud && cloud.getCachedTrips ? cloud.getCachedTrips() : [];
    document.body.classList.toggle('has-cached-trips', trips.length > 0);
    renderTrips(trips);
  }

  function suspendUnavailableStorage() {
    if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.retire();
    storageUnavailable = true;
    sessionGeneration += 1;
    currentSession = null;
    resetTripList(null, 'unavailable');
    clearPasswordReceipt();
    retirePasswordForm();
    document.body.classList.remove('is-authenticated');
    document.body.classList.remove('has-cached-trips');
    renderPersonalization(null);
    renderTrips([]);
    authForm.hidden = true;
    passwordForm.hidden = true;
    sessionPanel.hidden = true;
    accountPanel.querySelector('[data-cloud-email]').textContent = '';
    setMessage('לא ניתן לקרוא את נתוני הטיול המקומיים כרגע. נסו שוב כשהאחסון יהיה זמין.', true);
  }

  function setSession(session, options) {
    if (cloud && cloud.localStorageStatus && cloud.localStorageStatus().state === 'UNAVAILABLE') {
      suspendUnavailableStorage();
      return;
    }
    if (reconcileCreationSession && !reconcileCreationSession(session)) {
      if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.retire();
      return;
    }
    storageUnavailable = false;
    sessionGeneration += 1;
    currentSession = session;
    tripListSignedOut = !session && (tripListSignedOut || options?.signedOut === true);
    resetTripList(session, !session ? 'signed-out' : options?.skipSync ? 'unconfirmed' : 'loading');
    if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.accept(session);
    // A same-account SDK event can precede the result. Rendering Home closes the dialog.
    if (passwordOwner(passwordChangeMode)) return;
    if (passwordReceipt && !passwordOwner(passwordReceipt.view)) clearPasswordReceipt();
    retirePasswordForm();
    var user = session && session.user;
    var profile = personalizedUser(user);
    document.body.classList.toggle('is-authenticated', Boolean(session));
    renderPersonalization(session);
    hydrateCachedTrips();
    renderAdaptiveHome(Array.from(renderedTrips.values()));
    window.dispatchEvent(new CustomEvent('travelmate:home-auth', { detail: { authenticated: Boolean(session) } }));
    authForm.hidden = Boolean(session);
    nativeAuthTabs.hidden = Boolean(session);
    accountPanel.querySelector('#cloud-account-title').textContent = session ? 'החשבון שלי' :
      v121AuthMode === 'signup' ? 'יצירת חשבון — אופציונלית' : v121AuthMode === 'recovery' ? 'שחזור גישה' : 'התחברות';
    accountPanel.querySelector('[data-cloud-account-close]').setAttribute('aria-label', session ? 'סגירת חלון החשבון' : 'סגירת חלון ההתחברות');
    passwordForm.hidden = true;
    sessionPanel.hidden = !session;
    accountPanel.querySelector('[data-cloud-email]').textContent = session && session.user ? session.user.email : '';
    clearPendingAvatar();
    updateAvatarControls();
    accountOpenButtons.forEach(function (button) {
      var label = session ? 'החשבון שלי' : 'התחברות';
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
      if (button.classList.contains('landing-login')) {
        var accountLabel = button.querySelector('[data-account-label]');
        if (accountLabel) { var accountProfile = session ? personalizedUser(session.user) : null; accountLabel.textContent = accountProfile ? accountProfile.greeting + (accountProfile.firstName ? ', ' + accountProfile.firstName : '') : label; }
      }
      else {
        var tip = button.querySelector('.tip');
        if (tip) tip.textContent = label;
      }
    });
    if (session) {
      closeAccountModal();
      if (options?.passwordDismissed) return;
      var pendingInvite = sessionStorage.getItem('travelmate-pending-invite');
      if (pendingInvite) {
        sessionStorage.removeItem('travelmate-pending-invite');
        location.href = pendingInvite;
        return;
      }
      if (!options || !options.skipSync) synchronize();
    }
    else {
      hydrateCachedTrips();
      setMessage('התחברו כדי לשמור את כל הטיולים בענן הפרטי.');
    }
  }

  var passwordReceipt;
  function passwordOwner(view, session = currentSession) {
    return Boolean(view && view.api === cloud && view.owner && view.owner === session?.user?.id &&
      view.owner === cloud.currentUserId() && view.generation === cloud.currentIdentityGeneration() &&
      cloud.localStorageStatus?.().state === 'READY');
  }

  function clearPasswordReceipt() {
    passwordReceipt?.node.remove();
    passwordReceipt = null;
  }

  function showPasswordReceipt(view) {
    if (!passwordOwner(view) || passwordChangeMode) return;
    clearPasswordReceipt();
    var node = document.createElement('p');
    passwordReceipt = { view, node };
    node.dataset.passwordUpdated = '';
    node.setAttribute('role', 'status');
    node.dir = 'rtl';
    document.body.appendChild(node);
    node.textContent = 'הסיסמה עודכנה בהצלחה.';
    setTimeout(function () {
      if (passwordReceipt?.node === node) clearPasswordReceipt();
    }, 6000);
  }

  function passwordPending(busy) {
    var button = passwordForm.querySelector('button[type="submit"]');
    button.disabled = busy;
    if (busy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
    passwordForm.elements.newPassword.readOnly = busy;
    passwordForm.elements.confirmPassword.readOnly = busy;
    passwordForm.querySelector('[data-cloud-password-cancel]').textContent = busy ? 'סגירה בלי להמתין לתשובה' : 'ביטול';
  }

  function retirePasswordForm() {
    if (!passwordChangeMode) return;
    accountPanel.querySelector('#cloud-account-title').textContent = passwordChangeMode.title;
    passwordChangeMode = false;
    setMessage('');
    passwordForm.hidden = true;
    passwordForm.reset();
    passwordPending(false);
    delete accountPanel.dataset.passwordEditing;
  }

  function showPasswordForm(session, isRecovery) {
    var view = { api: cloud, owner: session?.user?.id, generation: cloud.currentIdentityGeneration() };
    if (!passwordOwner(view, session)) return;
    if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.retire();
    clearPasswordReceipt();
    retirePasswordForm();
    clearAuthFormSecrets();
    currentSession = session;
    passwordChangeMode = view;
    var title = accountPanel.querySelector('#cloud-account-title');
    view.title = title.textContent;
    title.textContent = isRecovery ? 'בחירת סיסמה חדשה' : 'שינוי סיסמה';
    accountPanel.dataset.passwordEditing = 'true';
    authForm.hidden = true;
    sessionPanel.hidden = true;
    passwordForm.hidden = false;
    passwordForm.reset();
    for (var field of passwordForm.querySelectorAll('input')) field.setAttribute('aria-label', field.placeholder);
    passwordPending(false);
    setMessage(isRecovery ? 'קישור השחזור אושר. בחרו סיסמה חדשה לחשבון.' : 'בחרו סיסמה חדשה לחשבון.');
    void openAccountModal(null, function () { return passwordChangeMode === view && passwordOwner(view); });
  }

  function finishPasswordChange(dismissOnly) {
    var restore = passwordOwner(passwordChangeMode);
    retirePasswordForm();
    if (!restore) return closeAccountModal();
    // Escape, backdrop and X restore local controls without following an invite or starting sync.
    setSession(currentSession, dismissOnly === true ? { passwordDismissed: true, skipSync: true } : undefined);
  }

  async function synchronize(fromRetry) {
    var scope = tripListSession;
    if (!currentTripListScope(scope) || cloud.homeAdmission || navigator.onLine === false ||
        typeof cloud.syncLocalTrips !== 'function') return;
    if (tripListLoad.scope === scope && tripListLoad.phase === 'loading') return;
    var request = tripListLoad = { scope: scope, phase: 'loading', fromRetry: fromRetry === true };
    notifyTripList();
    setMessage('מסנכרן/ת את הטיולים…');
    function isCurrent() {
      return tripListLoad === request && currentTripListScope(scope);
    }
    try {
      var trips = await scope.cloud.syncLocalTrips({automatic: !request.fromRetry});
      if (!isCurrent()) return;
      var conflict = trips.some(trip => trip.syncConflict || trip.syncStatus === 'conflict');
      var incomplete = trips.some(trip => trip.syncMutationId || ['pending','unknown','failed'].includes(trip.syncStatus));
      request.phase = conflict ? 'conflict' : incomplete ? 'unconfirmed' : 'confirmed';
      renderTrips(trips);
      if (!passwordChangeMode) {
        if (conflict) setMessage('התנגשות בין גרסאות. השינויים במכשיר נשמרו לבדיקה.', true);
        else if (incomplete) setMessage('הסנכרון נכשל או שטרם התקבל אישור. השינויים במכשיר נשמרו.', true);
        else setMessage('הכול מסונכרן · ' + trips.length + ' טיולים זמינים בכל המכשירים');
      }
    } catch (error) {
      if (!isCurrent()) return;
      request.phase = 'failed';
      console.error('TravelMate trip sync failed', error);
      var missingTable = /travel_trips|schema cache|does not exist/i.test(String(error && error.message || ''));
      if (!passwordChangeMode) setMessage(missingTable ? 'טבלת סנכרון הטיולים עדיין לא הופעלה ב־Supabase.' : 'הסנכרון נכשל זמנית. הטיולים נשארו שמורים במכשיר.', true);
      notifyTripList();
    }
  }

  function focusInvalidSignIn(error, generation) {
    if (generation !== (accountBackdrop.__travelMateSignInFocusGeneration || 0) || accountBackdrop.hidden || authForm.hidden || !error) return;
    if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(String(error.message || ''))) authForm.elements.password.focus();
  }

  function beginAccountFeedback(text) {
    var focus=accountBackdrop.__travelMateSignInFocusGeneration;
    var mode=v121AuthMode, generation=sessionGeneration, api=cloud;
    var token=accountBackdrop.__travelMateFeedback={};
    function report(value,error) {
      setMessage(value,error);
      accountBackdrop.__travelMateAuthNotice=value;
    }
    report(text);
    syncAccountSubmit();
    function current() {
      return accountBackdrop.__travelMateFeedback===token && api===cloud && generation===sessionGeneration &&
        mode===v121AuthMode && accountBackdrop.__travelMateSignInFocusGeneration===focus;
    }
    function writable() { return current() && message.textContent===text; }
    function finish() {
      if (accountBackdrop.__travelMateFeedback!==token) return;
      if (message.textContent===text) setMessage('');
      accountBackdrop.__travelMateFeedback=null;
      syncAccountSubmit();
    }
    return {current:current,writable:writable,report:report,finish:finish};
  }

  function syncAccountSubmit() {
    var submit=authForm.querySelector?.('.cloud-login-submit');
    if(!submit)return;
    var pending=Boolean(accountBackdrop.__travelMateFeedback);
    var waiting=v121AuthMode==='recovery' && authForm.querySelector('[data-cloud-forgot]').disabled;
    var resend=accountPanel.querySelector('[data-cloud-resend]');
    resend.disabled=pending || Boolean(accountBackdrop.__travelMateResendCooldown);
    submit.disabled=pending || waiting;
    if(pending)submit.setAttribute('aria-busy','true');
    else submit.removeAttribute('aria-busy');
    submit.textContent=pending?'ממתינים לסיום הפעולה…':waiting?'אפשר לשלוח שוב תוך דקה':
      isHomeDemonstration(['23','24'])?'המשך בהדגמה':v121AuthMode==='login'?'התחבר לחשבון':
      v121AuthMode==='signup'?'צור חשבון':'שלח קישור לשחזור';
  }

  function isHomeDemonstration(screens) {
    if (window.TravelMateWave60PreviewEnabled !== true) return false;
    return screens.includes(new URLSearchParams(window.location.search).get('screen'));
  }
  function stopDemoAuthentication() {
    if (!isHomeDemonstration(['23','24'])) return false;
    setMessage('ההדגמה הסתיימה. לא נשלחו פרטים ולא בוצעה פעולה בחשבון.');
    return true;
  }

  authForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (accountBackdrop.__travelMateFeedback) return;
    if (v121AuthMode === 'signup') { accountPanel.querySelector('[data-cloud-signup]').click(); return; }
    if (v121AuthMode === 'recovery') { accountPanel.querySelector('[data-cloud-forgot]').click(); return; }
    if (stopDemoAuthentication()) return;
    var submitButton = authForm.querySelector('.cloud-login-submit');
    var focusGeneration = accountBackdrop.__travelMateSignInFocusGeneration || 0;
    if (!cloud || !cloud.homeAdmission) cloud = window.TravelMateCloud || cloud;
    if (!cloud || typeof cloud.signIn !== 'function') {
      setMessage('שירות ההתחברות עדיין נטען. נסו שוב בעוד רגע.', true);
      return;
    }
    if(submitButton.disabled)return;
    var feedback=beginAccountFeedback('מתחבר/ת…');
    try {
      var result = await cloud.signIn(authForm.elements.email.value.trim(), authForm.elements.password.value);
      if (result.error && feedback.writable()) { feedback.report(authMessage(result.error), true); focusInvalidSignIn(result.error, focusGeneration); }
    } catch (error) {
      console.error('TravelMate sign in failed', error);
      if (feedback.writable()) {
        feedback.report(authMessage(error), true);
        focusInvalidSignIn(error, focusGeneration);
      }
    } finally {
      feedback.finish();
    }
  });

  function clearPendingAvatar() {
    pendingAvatarFile = null;
    if (pendingAvatarPreviewUrl) { URL.revokeObjectURL(pendingAvatarPreviewUrl); pendingAvatarPreviewUrl = ''; }
    if (avatarInput) avatarInput.value = '';
  }
  function setAvatarStatus(value, error) {
    if (!avatarStatus) return;
    avatarStatus.textContent = value || '';
    avatarStatus.classList.toggle('error', Boolean(error));
    avatarStatus.setAttribute('role', error ? 'alert' : 'status');
  }
  function updateAvatarControls() {
    if (!avatarInput || !avatarUpload || !avatarRemove) return;
    var user = currentSession && currentSession.user;
    var online = typeof navigator === 'undefined' || navigator.onLine !== false;
    var profile = personalizedUser(user);
    avatarInput.disabled = avatarBusy || !user || !online;
    avatarUpload.disabled = avatarBusy || !user || !online || !pendingAvatarFile;
    avatarRemove.disabled = avatarBusy || !user || !online || !profile.avatarUrl;
    if (user && !online) setAvatarStatus('כדי לשנות תמונת פרופיל יש להתחבר לרשת.', false);
  }
  if (avatarInput) avatarInput.addEventListener('change', function () {
    var file = avatarInput.files && avatarInput.files[0];
    clearPendingAvatar();
    if (!file) { renderPersonalization(currentSession); updateAvatarControls(); return; }
    var check = cloud && cloud.validateAvatarFile ? cloud.validateAvatarFile(file) : { ok: false, error: 'שירות האווטר עדיין נטען.' };
    if (!check.ok) { setAvatarStatus(check.error, true); renderPersonalization(currentSession); updateAvatarControls(); return; }
    var previewUrl = URL.createObjectURL(file);
    pendingAvatarPreviewUrl = previewUrl;
    var profile = personalizedUser(currentSession && currentSession.user);
    if (avatarPreview) { avatarPreview.hidden = false; avatarPreview.textContent = profile.initials || ''; avatarPreview.classList.remove('has-image'); avatarPreview.style.backgroundImage = ''; }
    if (typeof window.Image !== 'function') { pendingAvatarFile = file; if (avatarPreview) { avatarPreview.classList.add('has-image'); avatarPreview.style.backgroundImage = 'url("' + previewUrl.replace(/"/g, '%22') + '")'; } setAvatarStatus('התמונה מוכנה לתצוגה מקדימה. לחץ על „שמירת תמונה” כדי לעדכן.', false); updateAvatarControls(); return; }
    var probe = new window.Image();
    probe.onload = function () { if (pendingAvatarPreviewUrl !== previewUrl) return; pendingAvatarFile = file; if (avatarPreview) { avatarPreview.classList.add('has-image'); avatarPreview.style.backgroundImage = 'url("' + previewUrl.replace(/"/g, '%22') + '")'; } setAvatarStatus('התמונה מוכנה לתצוגה מקדימה. לחץ על „שמירת תמונה” כדי לעדכן.', false); updateAvatarControls(); };
    probe.onerror = function () { if (pendingAvatarPreviewUrl !== previewUrl) return; clearPendingAvatar(); renderPersonalization(currentSession); setAvatarStatus('לא הצלחנו לקרוא את קובץ התמונה. נסו קובץ אחר.', true); updateAvatarControls(); };
    probe.src = previewUrl;
    updateAvatarControls();
  });
  if (avatarUpload) avatarUpload.addEventListener('click', async function () {
    if (!pendingAvatarFile || !cloud || typeof cloud.uploadAvatar !== 'function' || !currentSession || !currentSession.user) return;
    var ownerId = String(currentSession.user.id);
    avatarBusy = true; avatarUpload.setAttribute('aria-busy', 'true'); updateAvatarControls();
    setAvatarStatus('מעלה את תמונת הפרופיל…', false);
    try {
      var result = await cloud.uploadAvatar(pendingAvatarFile);
      if (!currentSession || !currentSession.user || String(currentSession.user.id) !== ownerId) return;
      if (result.error) { if (result.data && result.data.user && String(result.data.user.id) === ownerId) { currentSession.user = result.data.user; clearPendingAvatar(); renderPersonalization(currentSession); window.dispatchEvent(new CustomEvent('travelmate:profile-change', { detail: { user: currentSession.user } })); } setAvatarStatus(result.rollbackError ? 'העדכון נכשל וגם ניקוי הקובץ החדש לא הושלם. נסו שוב מאוחר יותר.' : authMessage(result.error), true); return; }
      if (!result.data || !result.data.user || String(result.data.user.id) !== ownerId) { setAvatarStatus('החשבון השתנה בזמן העדכון. התמונה לא הוחלה במסך הנוכחי.', true); return; }
      currentSession.user = result.data.user;
      clearPendingAvatar(); renderPersonalization(currentSession); updateAvatarControls();
      window.dispatchEvent(new CustomEvent('travelmate:profile-change', { detail: { user: currentSession.user } }));
      setAvatarStatus(result.cleanupError ? 'התמונה נשמרה. ניקוי הגרסה הקודמת לא הושלם.' : 'תמונת הפרופיל נשמרה.', Boolean(result.cleanupError));
    } catch (error) { if (currentSession && currentSession.user && String(currentSession.user.id) === ownerId) { console.error('TravelMate avatar upload failed', error); setAvatarStatus(authMessage(error), true); } }
    finally { avatarBusy = false; avatarUpload.removeAttribute('aria-busy'); updateAvatarControls(); }
  });
  if (avatarRemove) avatarRemove.addEventListener('click', async function () {
    if (!cloud || typeof cloud.removeAvatar !== 'function' || !currentSession || !currentSession.user) return;
    var ownerId = String(currentSession.user.id);
    avatarBusy = true; avatarRemove.setAttribute('aria-busy', 'true'); updateAvatarControls(); setAvatarStatus('מסיר את תמונת הפרופיל…', false);
    try {
      var result = await cloud.removeAvatar();
      if (!currentSession || !currentSession.user || String(currentSession.user.id) !== ownerId) return;
      if (result.error) { if (result.data && result.data.user && String(result.data.user.id) === ownerId) { currentSession.user = result.data.user; renderPersonalization(currentSession); window.dispatchEvent(new CustomEvent('travelmate:profile-change', { detail: { user: currentSession.user } })); } setAvatarStatus(authMessage(result.error), true); return; }
      if (!result.data || !result.data.user || String(result.data.user.id) !== ownerId) { setAvatarStatus('החשבון השתנה בזמן העדכון. השינוי לא הוחל במסך הנוכחי.', true); return; }
      currentSession.user = result.data.user;
      clearPendingAvatar(); renderPersonalization(currentSession); updateAvatarControls();
      window.dispatchEvent(new CustomEvent('travelmate:profile-change', { detail: { user: currentSession.user } }));
      setAvatarStatus(result.cleanupError ? 'האווטר הוסר מהפרופיל, אך ניקוי הקובץ הישן לא הושלם.' : 'תמונת הפרופיל הוסרה. מוצגים כעת ראשי התיבות.', Boolean(result.cleanupError));
    } catch (error) { if (currentSession && currentSession.user && String(currentSession.user.id) === ownerId) { console.error('TravelMate avatar removal failed', error); setAvatarStatus(authMessage(error), true); } }
    finally { avatarBusy = false; avatarRemove.removeAttribute('aria-busy'); updateAvatarControls(); }
  });
  window.addEventListener('online', updateAvatarControls);
  window.addEventListener('offline', updateAvatarControls);

  var v121AuthMode = 'login';
  function setV121AuthMode(mode) {
    var next = ['login','signup','recovery'].indexOf(mode)>=0 ? mode : 'login';
    if (v121AuthMode !== next) {
      accountBackdrop.__travelMateSignInFocusGeneration = (accountBackdrop.__travelMateSignInFocusGeneration || 0) + 1;
      clearAuthFormSecrets();
    }
    v121AuthMode = next;
    accountPanel.dataset.v121AuthMode=v121AuthMode;
    accountPanel.querySelector('#cloud-account-title').textContent=v121AuthMode==='login'?'התחברות':v121AuthMode==='signup'?'יצירת חשבון — אופציונלית':'שחזור גישה';
    authForm.elements.password.closest('label').hidden=v121AuthMode==='recovery';
    authForm.elements.password.required=v121AuthMode!=='recovery';
    authForm.elements.password.disabled=v121AuthMode==='recovery';
    authForm.elements.password.autocomplete=v121AuthMode==='signup'?'new-password':'current-password';
    var confirm=authForm.elements.passwordConfirm,confirmLabel=accountPanel.querySelector('[data-native-signup-confirm]');if(confirm&&confirmLabel){confirmLabel.hidden=v121AuthMode!=='signup';confirm.disabled=v121AuthMode!=='signup';confirm.required=v121AuthMode==='signup';if(confirm.disabled)confirm.value='';}
    accountPanel.querySelectorAll('[data-native-auth-mode]').forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.nativeAuthMode===v121AuthMode));});
    syncAccountSubmit();
    if(window.TravelMateHomeNavigation){var screen=v121AuthMode==='login'?'23':'24';var current=window.TravelMateHomeNavigation.snapshot();if(current.screen!==screen||(screen==='24'&&current.authMode!==v121AuthMode))window.TravelMateHomeNavigation.navigate(screen,null,{authMode:v121AuthMode});}
  }
  var nativeAuthTabs=document.createElement('div');nativeAuthTabs.className='cloud-native-auth-tabs';nativeAuthTabs.setAttribute('aria-label','הרשמה ושחזור');[['signup','הרשמה'],['recovery','שחזור גישה']].forEach(function(pair){var b=document.createElement('button');b.type='button';b.dataset.nativeAuthMode=pair[0];b.textContent=pair[1];b.addEventListener('click',function(){setV121AuthMode(pair[0]);});nativeAuthTabs.append(b);});if(typeof accountPanel.insertBefore==='function')accountPanel.insertBefore(nativeAuthTabs,authForm);else accountPanel.appendChild(nativeAuthTabs);
  var nativeLoginBack=document.createElement('button'); nativeLoginBack.type='button';nativeLoginBack.className='cloud-native-login-back';nativeLoginBack.textContent='חזרה להתחברות';nativeLoginBack.addEventListener('click',function(){setV121AuthMode('login');});accountPanel.querySelector('.cloud-auth-secondary').append(nativeLoginBack);
  accountPanel.querySelector('[data-cloud-signup]').addEventListener('click', async function (event) {
    if(v121AuthMode!=='signup'){setV121AuthMode('signup');return;}
    if(accountBackdrop.__travelMateFeedback)return;
    if (stopDemoAuthentication()) return;
    if (!authForm.reportValidity()) return;
    if(authForm.elements.passwordConfirm&&authForm.elements.passwordConfirm.value!==authForm.elements.password.value){setMessage('הסיסמאות אינן תואמות.',true,true);authForm.elements.passwordConfirm.focus();return;}
    if (authForm.elements.password.value.length < 8) {
      setMessage('ליצירת חשבון חדש נדרשת סיסמה של לפחות 8 תווים.', true, true);
      authForm.elements.password.focus();
      return;
    }
    var button = event.currentTarget;
    if(button.disabled)return;
    button.disabled = true;
    var feedback=beginAccountFeedback('יוצר/ת חשבון…');
    try {
      var result = await cloud.signUp(authForm.elements.email.value.trim(), authForm.elements.password.value, cloud.authRedirectUrl());
      if (!feedback.writable())return;
      if (result.error) feedback.report(authMessage(result.error), true);
      else if (!result.data.session && result.data.user && Array.isArray(result.data.user.identities) && !result.data.user.identities.length) feedback.report('כבר קיים חשבון עם הכתובת הזו. לחץ על „לא קיבלתי מייל” לשליחה חוזרת, או נסה להתחבר.');
      else if (!result.data.session) feedback.report('בקשת ההרשמה התקבלה. בדוק גם בספאם; אם המייל לא הגיע, לחץ על „שלח שוב”.');
    } catch (error) {
      if(feedback.writable())feedback.report(authMessage(error), true);
    } finally {
      feedback.finish();
      button.disabled = false;
    }
  });
  accountPanel.querySelector('[data-cloud-forgot]').addEventListener('click', async function (event) {
    if(v121AuthMode!=='recovery'){setV121AuthMode('recovery');return;}
    if(accountBackdrop.__travelMateFeedback)return;
    if (stopDemoAuthentication()) return;
    if (!authForm.elements.email.reportValidity()) return;
    var button = event.currentTarget;
    if(button.disabled)return;
    button.disabled = true;
    var feedback=beginAccountFeedback('שולח קישור לאיפוס הסיסמה…');
    try {
      var result = await cloud.resetPassword(authForm.elements.email.value.trim(), cloud.authRedirectUrl());
      if (result.error) {
        if(feedback.writable())feedback.report(authMessage(result.error), true);
        button.disabled = false;
        return;
      }
      if(feedback.writable())feedback.report('קישור לאיפוס הסיסמה נשלח. בדוק גם בתיקיות ספאם וקידומי מכירות.');
      button.textContent='שחזור · אפשר שוב בעוד דקה';
      setTimeout(function () {
        button.disabled = false;
        button.textContent = 'שכחתי סיסמה';
        syncAccountSubmit();
      }, 60000);
    } catch (error) {
      if(feedback.writable())feedback.report(authMessage(error), true);
      button.disabled = false;
    } finally {
      feedback.finish();
    }
  });
  accountPanel.querySelector('[data-cloud-resend]').addEventListener('click', async function (event) {
    if(accountBackdrop.__travelMateFeedback)return;
    if (stopDemoAuthentication()) return;
    if (!authForm.elements.email.reportValidity()) return;
    var button = event.currentTarget;
    if(button.disabled)return;
    var field=authForm.elements.email, address=field.value.trim();
    button.disabled = true;
    var feedback=beginAccountFeedback('שולח שוב את מייל האימות…');
    function sameForm(){
      return feedback.current() && authForm.elements.email===field && field.value.trim()===address;
    }
    var sent = false;
    try {
      var result = await cloud.resendSignup(address, cloud.authRedirectUrl());
      if (result.error) { if(sameForm() && feedback.writable())feedback.report(authMessage(result.error), true); return; }
      sent = true;
      if(sameForm() && feedback.writable())feedback.report('מייל אימות נוסף נשלח. בדוק גם בתיקיות ספאם וקידומי מכירות.');
      accountBackdrop.__travelMateResendCooldown=true;
      button.textContent = 'מייל אימות · אפשר שוב תוך דקה';
      setTimeout(function () {
        accountBackdrop.__travelMateResendCooldown=false;
        button.disabled=Boolean(accountBackdrop.__travelMateFeedback);
        button.textContent='לא קיבלתי מייל · שלח שוב';
      }, 60000);
    } catch (error) {
      if(sameForm() && feedback.writable())feedback.report(authMessage(error), true);
    } finally {
      feedback.finish();
      if (!sent) button.disabled = false;
    }
  });
  accountPanel.querySelector('[data-cloud-signout]').addEventListener('click', function () { cloud.signOut(); });
  accountPanel.querySelector('[data-cloud-sync-now]').addEventListener('click', synchronize);
  accountPanel.querySelector('[data-cloud-change-password]').addEventListener('click', function () { showPasswordForm(currentSession, false); });
  accountPanel.querySelector('[data-cloud-password-cancel]').addEventListener('click', finishPasswordChange);
  passwordForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    var view = passwordChangeMode;
    function current() {
      return passwordChangeMode === view && !passwordForm.hidden && !accountBackdrop.hidden && passwordOwner(view);
    }
    if (!current() || view.saving) return;
    var first = passwordForm.elements.newPassword, confirm = passwordForm.elements.confirmPassword;
    if (first.value !== confirm.value) {
      setMessage('הסיסמאות אינן זהות. בדקו והקלידו אותן שוב.', true);
      confirm.focus();
      return;
    }
    view.saving = true;
    passwordPending(true);
    setMessage('שומר את הסיסמה החדשה…');
    var result;
    try {
      result = await view.api.updatePassword(first.value);
    } catch {
      // A transport failure leaves the outcome unconfirmed. Never resend automatically.
      result = null;
    }
    if (!current()) return;
    view.saving = false;
    passwordPending(false);
    if (result?.error || result?.data?.user?.id !== view.owner) {
      setMessage(result?.error ? authMessage(result.error) : 'לא התקבל אישור לשינוי הסיסמה. בדקו את מצב החשבון לפני ניסיון נוסף.', true);
      if (document.activeElement === document.body) first.focus();
      return;
    }
    finishPasswordChange();
    showPasswordReceipt(view);
  });

  if (form) {
    var today = new Date();
    var next = new Date(today);
    next.setDate(next.getDate() + 7);
    form.elements.start.value = localDateString(today);
    form.elements.end.value = localDateString(next);
    var creation = null, creationLifecycle = 0, creationPresentation = 0;
    var creationTerminated = false;
    var creationPath = location.pathname;
    var creationModal = form.closest('.modal-backdrop');
    function creationOwner() { return String(currentSession && currentSession.user && currentSession.user.id || ''); }
    function creationGeneration() { return cloud && cloud.currentIdentityGeneration ? cloud.currentIdentityGeneration() : sessionGeneration; }
    var destinationPanel = creationModal && typeof creationModal.querySelector === 'function' && creationModal.querySelector('[data-wizard-destination-step]');
    var destinationSearch = destinationPanel && destinationPanel.querySelector('[data-wizard-destination-search]');
    var destinationStatus = destinationPanel && destinationPanel.querySelector('[data-wizard-destination-status]');
    var destinationContinue = destinationPanel && destinationPanel.querySelector('[data-wizard-destination-continue]');
    var datesPanel = creationModal && typeof creationModal.querySelector === 'function' && creationModal.querySelector('[data-wizard-dates-step]');
    var datesStep03 = datesPanel && createDatesStep03({
      owner: function () { return cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner(); },
      generation: creationGeneration
    });
    var preferencesPanel = creationModal && typeof creationModal.querySelector === 'function' &&
      creationModal.querySelector('[data-wizard-preferences-step]');
    var preferencesStep04 = preferencesPanel && createPreferencesStep04({
      owner: function () { return cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner(); },
      generation: creationGeneration
    });
    var summaryPanel = creationModal && typeof creationModal.querySelector === 'function' &&
      creationModal.querySelector('[data-wizard-summary-step]');
    var wizardStage = 'destination', preferencesRevision = 0;
    var summaryPreferenceEdit = null;
    function wizardStorageUnavailable() { return typeof storageUnavailable !== 'undefined' && storageUnavailable; }
    function wizardDraftIdentity() {
      var projected = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner();
      return { ownerId: draftOwner, generation: draftGeneration, revision: draftRevision,
        active: !creationTerminated && !draftSuspended && !wizardStorageUnavailable() &&
          location.pathname === creationPath && projected === draftOwner &&
          creationGeneration() === draftGeneration && form.isConnected !== false &&
          (!draftOwner || currentSession && currentSession.user && String(currentSession.user.id) === projected) &&
          (!draftLineage || !creationLineage(currentSession) || draftLineage === creationLineage(currentSession)) };
    }
    function publishDraftIdentity() {
      if (typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function')
        window.dispatchEvent(new CustomEvent('travelmate:wizard-draft-changed', { detail: wizardDraftIdentity() }));
    }
    function wizardTripPreferences() {
      var identity = wizardDraftIdentity();
      if (!identity.active || (wizardStage !== 'preferences' && wizardStage !== 'summary')) return null;
      return { ownerId: identity.ownerId, generation: identity.generation, revision: identity.revision,
        selectionRevision: preferencesRevision,
        selection: preferencesStep04.snapshot() };
    }
    function wizardSessionContinuity() {
      return typeof wizardContinuity !== 'undefined' && wizardContinuity ? wizardContinuity.snapshot() : {known:false, revision:0};
    }
    window.TravelMateWizardDraft = Object.freeze({ current: wizardDraftIdentity, tripPreferences: wizardTripPreferences, continuity: wizardSessionContinuity });
    function publishWizardStage(selected) {
      if (!creationModal || !creationModal.dataset) return;
      creationModal.dataset.wizardStage = wizardStage;
      if (wizardStage === 'preferences' || wizardStage === 'summary') watchDepartureDay(datesStep03.snapshot().start);
      if ((wizardStage === 'dates' || wizardStage === 'preferences' || wizardStage === 'summary') && selected && /^(יפן|japan)$/i.test(String(selected.country || '').trim()))
        creationModal.dataset.wizardHero = 'japan';
      else delete creationModal.dataset.wizardHero;
      if (typeof creationModal.dispatchEvent === 'function' && typeof CustomEvent === 'function')
        creationModal.dispatchEvent(new CustomEvent('travelmate:wizard-stage-changed', { detail: { stage: wizardStage } }));
    }
    var destinationTitle = destinationPanel && creationModal.querySelector('#destination-title');
    var destinationSubtitle = destinationPanel && creationModal.querySelector('[data-wizard-subtitle]');
    var destinationStep02B = destinationPanel && createDestinationStep02B({
      owner: function () { return cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner(); },
      generation: creationGeneration,
      loadFavorites: function (owner, generation) {
        if (!cloud || !cloud.getDestinationFavorites) throw new Error('FAVORITES_UNAVAILABLE');
        return cloud.getDestinationFavorites(owner, generation).ids;
      },
      saveFavorite: function (id, liked, owner, generation) {
        if (!cloud || !cloud.setDestinationFavorite) throw new Error('FAVORITES_UNAVAILABLE');
        return cloud.setDestinationFavorite(id, liked, owner, generation).ids;
      }
    });
    function renderDestinationStep02B() {
      if (!destinationStep02B) return;
      if (draftSuspended || wizardStorageUnavailable()) { destinationContinue.disabled = true; return; }
      var state = destinationStep02B.snapshot();
      if (destinationSearch && destinationSearch.value !== state.query) destinationSearch.value = state.query;
      if (destinationSearch) destinationSearch.disabled = Boolean(creation && !creation.navigated);
      destinationPanel.querySelectorAll('[data-wizard-destination-card]').forEach(function (card) {
        var id = card.dataset.wizardDestinationCard;
        card.hidden = state.visible.indexOf(id) === -1;
        card.classList.toggle('is-selected', state.selected === id);
        var select = card.querySelector('[data-wizard-select]');
        if (select) { select.setAttribute('aria-pressed', String(state.selected === id)); select.disabled = Boolean(creation && !creation.navigated); }
        var heart = card.querySelector('[data-wizard-favorite]');
        if (heart) {
          var liked = state.favorites.indexOf(id) !== -1;
          heart.disabled = !state.favoriteAvailable;
          heart.setAttribute('aria-pressed', String(liked));
          heart.setAttribute('aria-label', (liked ? 'הסירו את ' : 'הוסיפו את ') + card.dataset.city + (liked ? ' מהמועדפים' : ' למועדפים'));
          var icon = heart.querySelector('i');
          if (icon) icon.className = liked ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
        }
        // V12.1 supplies these exact card images locally, even when offline.
        if (window.TravelMateHomeNavigation && ['tokyo','santorini','new-york'].indexOf(id) >= 0) {
          card.style.removeProperty('--tm-destination-image');
          card.dataset.destinationImage = 'approved-local';
          card.dataset.wizardImageRequested = 'true';
          return;
        }
        if (window.TravelMateHomeNavigation && ['paris','rome','phuket'].indexOf(id) >= 0) {
          card.style.removeProperty('--tm-destination-image');
          card.dataset.destinationImage = 'unavailable';
          card.dataset.wizardImageRequested = 'true';
          return;
        }
        if (window.TravelMateDestinationImages && !card.dataset.wizardImageRequested) {
          card.dataset.wizardImageRequested = 'true';
          window.TravelMateDestinationImages.apply(card, card.dataset.city, card.dataset.country);
        }
      });
      var selected = destinationStep02B.destination();
      destinationContinue.disabled = !selected || creationTerminated ||
        Boolean(cloud && cloud.currentUserId && String(cloud.currentUserId() || '') !== creationOwner());
      if (destinationStatus) destinationStatus.textContent = !state.favoriteAvailable ?
        'לא ניתן לשמור מועדפים כרגע. נסו שוב כשהאחסון זמין.' : state.query && !state.visible.length && !selected ?
        'לא נמצא יעד. כדי להזין יעד ידני, הקלידו עיר ומדינה מופרדות בפסיק.' : '';
    }
    function renderWizardProgress(current) {
      if (!creationModal.querySelectorAll) return;
      creationModal.querySelectorAll('.wizard-destination-progress li').forEach(function (item, index) {
        if (index === current) item.setAttribute('aria-current', 'step');
        else item.removeAttribute('aria-current');
        if (index < current) item.setAttribute('data-complete', 'true');
        else item.removeAttribute('data-complete');
        item.setAttribute('aria-label', 'שלב ' + (index + 1) + ' מתוך 4' +
          (index < current ? ' — הושלם' : index === current ? ' — נוכחי' : ''));
      });
    }
    function showDestinationStep02B() {
      if (!destinationStep02B) return;
      // Each stage entry replaces the presentation, including Back and return.
      retireCreationPresentation();
      wizardStage = 'destination';
      destinationStep02B.reconcile();
      destinationPanel.hidden = false;
      if (datesPanel) datesPanel.hidden = true;
      if (preferencesPanel) preferencesPanel.hidden = true;
      if (summaryPanel) summaryPanel.hidden = true;
      form.hidden = true;
      renderWizardProgress(0);
      if (destinationTitle) destinationTitle.textContent = 'לאן רוצים לטוס?';
      if (destinationSubtitle) destinationSubtitle.textContent = 'בחרו יעד כדי להתחיל לתכנן את הטיול שלכם';
      renderDestinationStep02B();
      publishWizardStage(null);
    }
    function wizardDatesCurrent() {
      if (!datesStep03 || !wizardDraftIdentity().active) return false;
      var projected = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner();
      return draftOwner === projected && draftGeneration === creationGeneration() &&
        (!currentSession || !currentSession.user || String(currentSession.user.id) === projected) &&
        (!creation || ownedCreation(creation));
    }
    function wizardDatesActive() {
      return wizardDatesCurrent() && wizardStage === 'dates' && !datesPanel.hidden &&
        creationModal.classList.contains('open');
    }
    function wizardPreferencesActive() {
      return preferencesStep04 && wizardDatesCurrent() && wizardStage === 'preferences' &&
        !preferencesPanel.hidden && creationModal.classList.contains('open') &&
        Boolean(datesStep03.snapshot().days) && Boolean(destinationStep02B.destination());
    }
    function wizardSummaryCurrent() {
      var preference = preferencesStep04 && preferencesStep04.snapshot();
      return summaryPanel && wizardDatesCurrent() && Boolean(destinationStep02B.destination()) &&
        Boolean(datesStep03.snapshot().days) && preference && preference.budgetValid &&
        Boolean(preference.companion && preference.style && preference.pace);
    }
    function wizardSummaryActive() {
      return wizardStage === 'summary' && wizardSummaryCurrent() && !summaryPanel.hidden &&
        creationModal.classList.contains('open');
    }
    function showWizardHistoryStep(step, returning) {
      // History must not restore a summary built from the last accepted range during an invalid edit.
      if (pendingDateFields && (step === 'preferences' || step === 'summary')) step = 'dates';
      if (step === 'summary' && wizardSummaryCurrent()) showSummaryStep05();
      else if ((step === 'summary' || step === 'preferences') && preferencesPanel &&
          datesStep03.snapshot().days && destinationStep02B.destination()) {
        showPreferencesStep04(returning);
      } else if (step !== 'destination' && destinationStep02B.destination()) {
        showDatesStep03();
        if (returning) datesPanel.querySelector('[data-wizard-dates-continue]:enabled')?.focus();
      } else {
        showDestinationStep02B();
        destinationSearch.focus();
      }
      return wizardStage;
    }

    function visibleWizardTarget(node) {
      return node?.isConnected && !node.closest('[hidden],[inert],[aria-hidden="true"],:disabled,[aria-disabled="true"]') &&
        node.getClientRects().length && getComputedStyle(node).visibility === 'visible' &&
        node.checkVisibility?.({ opacityProperty: true }) !== false;
    }
    function wizardHistoryController() {
      var opening = wizardOpening, revision = draftRevision, route = location.href;
      return {
        current:function () {
          return location.href === route && wizardOpening === opening && draftRevision === revision && wizardDatesCurrent();
        },
        visible:function () { return creationModal.classList.contains('open'); },
        show:showWizardHistoryStep,
        dismiss:function () {
          if (creationModal.classList.contains('open')) creationModal.querySelector('[data-close]')?.click();
        },
        reopen:function () {
          if (!visibleWizardTarget(opening?.opener)) return false;
          reopeningWizardHistory = true;
          try { opening.opener.click(); } finally { reopeningWizardHistory = false; }
          return creationModal.classList.contains('open');
        }
      };
    }

    function advanceWizardStep(step, show) {
      var navigation = window.TravelMateHomeNavigation;
      navigation?.pushWizardStep?.(wizardStage, step, wizardHistoryController());
      show();
    }

    function renderWizardDuration(field, days) {
      if (!field) return;
      field.textContent = days ? days + (days === 1 ? ' יום' : ' ימים') : '—';
      if (!days || !field.ownerDocument) return;
      var nights = days - 1;
      var nightLabel = field.ownerDocument.createElement('span');
      nightLabel.className = 'wizard-duration-nights';
      nightLabel.textContent = nights + (nights === 1 ? ' לילה' : ' לילות');
      field.append(' ', nightLabel);
    }
    function showSummaryStep05() {
      if (!wizardSummaryCurrent()) return;
      var selected = destinationStep02B.destination(), dates = datesStep03.snapshot();
      var preferences = preferencesStep04.snapshot();
      var facts = summaryFacts05({ destination: selected, dates: dates, preferences: preferences });
      creationPresentation += 1;
      wizardStage = 'summary';
      destinationPanel.hidden = true; datesPanel.hidden = true; preferencesPanel.hidden = true;
      summaryPanel.hidden = false; form.hidden = true;
      Object.keys(facts).forEach(function (name) {
        var field = summaryPanel.querySelector('[data-wizard-summary-' + name + '-value]');
        if (name === 'duration') renderWizardDuration(field, dates.days);
        else if (field) field.textContent = facts[name];
      });
      function choiceLabel(group, value) {
        var choice = preferencesPanel.querySelector('[data-wizard-' + group + '="' + value + '"]');
        return choice ? choice.textContent.trim() : '';
      }
      summaryPanel.querySelector('[data-wizard-summary-companion]').textContent = choiceLabel('companion', preferences.companion);
      var budgetCard = summaryPanel.querySelector('[data-wizard-summary-preferences="budget"]');
      if (budgetCard?.ownerDocument) {
        var tier = budgetCard.querySelector('[data-wizard-summary-budget-tier]');
        if (!tier) {
          tier = budgetCard.ownerDocument.createElement('small');
          tier.id = 'wizard-summary-budget-tier';
          tier.dataset.wizardSummaryBudgetTier = '';
          budgetCard.append(tier);
          budgetCard.setAttribute('aria-describedby', tier.id + ' wizard-summary-budget-value');
        }
        tier.textContent = choiceLabel('style', preferences.style);
      }
      var styleValue = summaryPanel.querySelector('[data-wizard-summary-style]');
      var interests = preferences.interests.map(function (value) { return choiceLabel('interest', value); }).filter(Boolean);
      styleValue.hidden = true;
      var interestValue = summaryPanel.querySelector('[data-wizard-summary-interests]');
      interestValue.textContent = interests.length ? interests.join(', ') : 'לא נבחרו';
      interestValue.id = 'wizard-summary-interest-values';
      summaryPanel.querySelector('[data-wizard-summary-preferences="style"]')?.setAttribute?.('aria-describedby', interestValue.id);
      summaryPanel.querySelector('[data-wizard-summary-pace]').textContent = choiceLabel('pace', preferences.pace);
      if (destinationTitle) destinationTitle.textContent = 'סיכום לפני יצירת הטיול';
      if (destinationSubtitle) destinationSubtitle.textContent = 'בדקו את הפרטים לפני אישור יצירת הטיול';
      renderWizardProgress(3);
      var summaryPresentation = creationPresentation;
      publishWizardStage(selected);
      if (summaryPresentation === creationPresentation && wizardSummaryActive())
        var summaryFocus = typeof window !== 'undefined' && window.TravelMateHomeNavigation ? summaryPanel.querySelector('[data-wizard-summary-destination]') : summaryPanel.querySelector('[data-wizard-summary-back]');
        if (summaryFocus) summaryFocus.focus();
      refreshSummaryCreation();
    }

    var wizardSubmitBusy = false, summaryRefresh = 0, candidatePosition = null, recoveryChoice = null;
    function recoveryIdentity(trip) {
      return trip && JSON.stringify([trip.ownerId,trip.id,trip.start,trip.end,trip.updatedAt,
        trip.cloudRevision,trip.syncMutationId,trip.syncStatus]);
    }
    function summaryStatus(message) {
      var node = summaryPanel && summaryPanel.querySelector('[data-wizard-summary-status]');
      if (node) node.textContent = message;
    }
    function canonicalWizardTrip(id, owner) {
      if (!cloud.getLocalTripsStrict) throw new Error('LOCAL_STORAGE_CONTRACT_UNAVAILABLE');
      var rows=cloud.getLocalTripsStrict();
      if (!Array.isArray(rows) || rows.readFailure) throw new Error('LOCAL_STORAGE_CONTRACT_UNAVAILABLE');
      var matches=rows.filter(function(t){return String(t.id)===id;});
      if (!matches.length) return null;
      if(matches.length!==1 || String(matches[0].ownerId||'')!==owner) throw new Error('CREATION_UNRESOLVED');
      return matches[0];
    }
    function wizardJournal() {
      var owner = creationOwner(), generation = creationGeneration();
      var proof=cloud.homeAdmission && cloud.homeAdmission.bind(), route=creationPresentation;
      function admit() {
        if (proof) {
          cloud.homeAdmission.verify(proof);
          if (creationPresentation!==route || proof.actor!==owner || proof.generation!==generation)
            throw new Error('CREATION_STALE');
        }
        var ready = cloud && cloud.localStorageStatus && cloud.localStorageStatus();
        if (!owner || creationTerminated || !cloud.currentIdentityGeneration || creationOwner() !== owner || creationGeneration() !== generation || !cloud.currentUserId || String(cloud.currentUserId() || '') !== owner || !ready || ready.state !== 'READY' || String(ready.userId || '') !== owner) throw new Error('AUTH_CONTEXT_CHANGED');
      }
      admit();
      return createWizardJournal({owner:owner,candidate:cloud.homeAdmission,candidateEpoch:proof && proof.epoch,storage:localStorage,locks:navigator.locks,assertCurrent:admit,
        randomId:function () { if (!window.crypto || !window.crypto.randomUUID) throw new Error('CREATION_ID_UNAVAILABLE'); return window.crypto.randomUUID(); },
        canonical:function (id) {
          return canonicalWizardTrip(id,owner);
        }
      });
    }
    function creationBlockedMessage(error) {
      if (!creationOwner()) return 'יצירת טיול זמינה בחשבון מחובר בלבד. הטיוטה נשארת בדף; התחברות לא תעביר טיוטת אורח לחשבון.';
      if (/LOCKS/.test(String(error && error.message))) return 'הדפדפן אינו מאפשר נעילה בטוחה בין לשוניות. יצירת הטיול אינה זמינה כאן; לא נשלחה שמירה.';
      return /FX|BUDGET/.test(String(error && error.message)) ?
        'אין שער מטבע שמור ותקף לסכום שנבחר. הבחירה נשמרה; אין אפשרות ליצור את הטיול כעת.' :
        'היצירה חסומה עד לאימות החשבון, האחסון וניסיון היצירה הקודם. אין לנסות ליצור שוב טיול שתוצאת שמירתו אינה ידועה.';
    }
    var quoteExpiryTimer = null;
    function cancelQuoteExpiry() {
      if (quoteExpiryTimer !== null) window.clearTimeout(quoteExpiryTimer);
      quoteExpiryTimer = null;
    }
    function watchSummaryQuote(fx, refresh, presentation) {
      if (!fx || !Number.isFinite(fx.retrievedAt) || typeof window.setTimeout !== 'function') return;
      // Wake on the earlier of the two existing budget checks. Revalidate the current quote.
      var day = 86400000;
      var until = Math.min(fx.retrievedAt + 43200000, (Math.floor(Date.parse(fx.rateDate) / day) + 8) * day);
      quoteExpiryTimer = window.setTimeout(function () {
        if (refresh !== summaryRefresh || presentation !== creationPresentation || wizardSubmitBusy) return;
        quoteExpiryTimer = null;
        if (wizardSummaryActive()) refreshSummaryCreation();
        else expiredWizardRange('summary');
      }, Math.max(1, Math.ceil(until - Date.now())));
    }
    async function refreshSummaryCreation(restoreCreateFocus, released) {
      if (!summaryPanel || !wizardSummaryActive()) return;
      cancelQuoteExpiry();
      var refresh=++summaryRefresh, presentation=creationPresentation;
      var button=summaryPanel.querySelector('[data-wizard-summary-create]');
      var recover=summaryPanel.querySelector('[data-wizard-summary-recover]'), release=summaryPanel.querySelector('[data-wizard-summary-release]');
      function returnFocus(control) {
        if (restoreCreateFocus && document.activeElement === document.body && !control.hidden && !control.disabled)
          control.focus();
      }
      var keep=summaryPanel.querySelector('[data-wizard-summary-keep]');
      recoveryChoice=null;
      if (keep) keep.hidden=true;
      button.disabled=true; recover.hidden=true; release.hidden=true;
      if(wizardSubmitBusy) { summaryStatus('ממתינים לתוצאת השמירה. אין צורך ללחוץ שוב.'); return; }
      if (creation && creation.journal && creation.navigated) { summaryStatus('הטיול נשמר במכשיר. פותחים את סקירת הטיול.'); return; }
      try {
        var journal=wizardJournal();
        if (cloud.homeAdmission && (!candidatePosition || candidatePosition.draft!==draftRevision)) {
          var initialPosition=await journal.position();
          if(refresh!==summaryRefresh || presentation!==creationPresentation || !wizardSummaryActive())return;
          candidatePosition={draft:draftRevision,revision:initialPosition};
        }
        var record=await journal.inspect();
        if(refresh!==summaryRefresh || presentation!==creationPresentation || !wizardSummaryActive())return;
        if(record) {
          release.hidden=!(['PREPARED','NOT_WRITTEN'].includes(record.local)&&record.remote==='NONE');
          var retry=creation && creation.journal && creation.draftRevision===draftRevision && creation.record.attemptId===record.attemptId && record.local==='NOT_WRITTEN' && record.remote==='NONE';
          if (retry) retry=creation.input===JSON.stringify({destination:destinationStep02B.destination(),dates:datesStep03.snapshot(),preferences:preferencesStep04.snapshot()}) &&
            JSON.stringify(creation.money)===JSON.stringify(creationBudget05(preferencesStep04.snapshot(),function(k){return localStorage.getItem(k);},Date.now()));
          var saved = canonicalWizardTrip(record.tripId, creationOwner());
          recoveryChoice={presentation,owner:creationOwner(),generation:creationGeneration(),
            id:record.tripId,revision:record.revision,identity:recoveryIdentity(saved),keep:false};
          if (!release.hidden) release.setAttribute('aria-describedby','wizard-summary-unavailable');
          if(!retry) {
            recover.setAttribute('aria-describedby','wizard-summary-unavailable');
            recover.textContent='בדיקת השמירה ופתיחת הטיול אם נשמר';
            recover.hidden=false; release.hidden=!(['PREPARED','NOT_WRITTEN'].includes(record.local)&&record.remote==='NONE');
            if (saved && !saved.deleted && !saved.deletedAt && !saved.deletePending &&
                !saved.syncConflict && saved.syncStatus !== 'conflict') {
              var dates = datesStep03.snapshot();
              var other = !creation?.input || creation.record?.attemptId !== record.attemptId ||
                saved.start !== dates.start || saved.end !== dates.end ||
                creation.input !== JSON.stringify({destination:destinationStep02B.destination(),
                  dates:dates,preferences:preferencesStep04.snapshot()});
              var confirmed = record.local === 'CONFIRMED' && record.remote === 'CONFIRMED';
              var result = confirmed ? 'השמירה במכשיר ובענן אושרה.' :
                record.local === 'CONFIRMED' ? 'הטיול נשמר במכשיר. השמירה בענן טרם אומתה.' :
                'נמצא עותק במכשיר. השלמת השמירה טרם אומתה.';
              var range = [saved.start,saved.end].every(v => /^\d{4}-\d{2}-\d{2}$/.test(v)) ?
                ' \u2066' + saved.start + ' – ' + saved.end + '\u2069' : '';
              recover.textContent = other ? 'פתיחת הטיול הקודם ויציאה מהטיוטה' : 'בדיקה ופתיחת הטיול שנשמר';
              summaryStatus('הטיול הקודם' + range + ' · מזהה \u2066' + record.tripId + '\u2069. ' + result +
                (other ? ' פתיחתו תסגור את הטיוטה המוצגת בלי לשמור את השינויים בה.' : ''));
              if (keep && other && confirmed && !cloud.homeAdmission) {
                recoveryChoice.keep=true;
                keep.hidden=false;
              }
            } else if (!release.hidden) {
              summaryStatus('הניסיון הקודם לא נכתב. אפשר לשחרר אותו וליצור טיול מהפרטים הנוכחיים.');
            } else {
              summaryStatus('לא ניתן לאמת שהטיול נשמר. אפשר לבדוק שוב. יצירת טיול נוסף חסומה כדי למנוע כפילות.');
            }
            returnFocus(release.hidden ? recover : release);
            return;
          }
        }
        var money = creationBudget05(preferencesStep04.snapshot(),function(k){return localStorage.getItem(k);},Date.now());
        watchSummaryQuote(money.budgetFx, refresh, presentation);
        button.disabled=false;
        summaryStatus(retry ? 'הטיול לא נשמר. הפרטים נשארו בטופס. אפשר לנסות שוב עם אותם פרטים.' :
          released ? 'הניסיון שלא נכתב שוחרר. אפשר ליצור טיול מהפרטים המוצגים.' :
          'יצירה תשמור טיול חדש מהפרטים המוצגים.');
        returnFocus(button);
      } catch(error) { if(refresh===summaryRefresh && presentation===creationPresentation && wizardSummaryActive())summaryStatus(creationBlockedMessage(error)); }
    }
    function releaseWizardSubmission(submission) {
      if (wizardSubmitBusy !== submission) return;
      wizardSubmitBusy = false;
      // Re-read current ownership and journal state; never apply the retired result.
      if (!wizardSummaryActive()) {
        expiredWizardRange('summary');
        return;
      }
      var samePresentation=submission.presentation===creationPresentation;
      refreshSummaryCreation(samePresentation && submission.restoreCreateFocus, samePresentation && submission.released);
    }
    function retireAcknowledgedCreation(attempt, record, receipt) {
      // Journal completion owns bookkeeping; presentation owns UI and navigation.
      if (!attempt || !attempt.journal || !ownedCreation(attempt) ||
          attempt.record.attemptId !== record.attemptId || attempt.trip.id !== record.tripId ||
          !receipt || receipt.attemptId !== record.attemptId || receipt.tripId !== record.tripId ||
          receipt.revision !== record.revision + 1 || receipt.disposition !== 'ACKNOWLEDGED') return;
      creationLifecycle += 1;
      creation = null;
    }
    async function recoverSummaryCreation(releaseOnly, keepDraft) {
      var shown = recoveryChoice;
      if (!wizardSummaryActive() || wizardSubmitBusy || !shown || shown.presentation !== creationPresentation ||
          keepDraft && !shown.keep) return;
      var trigger=summaryPanel.querySelector(releaseOnly?'[data-wizard-summary-release]':'[data-wizard-summary-recover]');
      if (keepDraft) trigger=summaryPanel.querySelector('[data-wizard-summary-keep]');
      var submission={presentation:creationPresentation,restoreCreateFocus:document.activeElement===trigger};
      wizardSubmitBusy=submission;var presentation=creationPresentation, attempt=creation;
      summaryStatus(releaseOnly?'בודקים את הניסיון הקודם…':'בודקים אם הטיול נשמר…');
      try {
        var owner=creationOwner(),journal=wizardJournal(),record=await journal.inspect();
        function matches(trip) {
          return presentation===creationPresentation && wizardSummaryActive() && shown.owner===creationOwner() &&
            shown.generation===creationGeneration() && recoveryIdentity(trip)===shown.identity;
        }
        if (!record || record.tripId!==shown.id || record.revision!==shown.revision ||
            !matches(canonicalWizardTrip(record.tripId,owner))) return;
        if (cloud.homeAdmission) {
          var ctx=cloud.homeAdmission.bind();
          var current=function () { return presentation===creationPresentation && wizardSummaryActive() && creationOwner()===owner && creationGeneration()===ctx.generation; };
          var resolved=await journal.resolveCandidate(record,ctx);
          if (!current()) return;
          record=resolved.record;
          if (!releaseOnly && (!resolved.proof || record.local!=='CONFIRMED')) throw new Error('CREATION_UNRESOLVED');
          if (!releaseOnly && !resolved.proof.confirmed) {
            if (navigator.onLine===false) { summaryStatus('הטיול נשמר במכשיר וממתין לסנכרון.'); return; }
            var dispatch=await journal.startRemote(record,function(){return cloud.homeAdmission.send(resolved.proof.receipt,ctx,current);});
            try { await dispatch.request; }
            catch (failure) {
              await journal.advance(dispatch.record,'CONFIRMED',failure.message==='TRIP_CONFLICT'?'REJECTED':'UNKNOWN');
              throw failure;
            }
            if (!current()) return;
            record=(await journal.resolveCandidate(dispatch.record,ctx)).record;
            if (!current() || record.remote!=='CONFIRMED') return;
          }
        }
        var receipt = releaseOnly ? await journal.releaseUnwritten(record) :
          await journal.ack(record,cloud.homeAdmission ? undefined : matches);
        if (cloud.homeAdmission) {
          cloud.homeAdmission.verify(ctx);
          if (!current()) return;
          if (releaseOnly) candidatePosition=null;
        }
        retireAcknowledgedCreation(attempt, record, receipt);
        if(presentation!==creationPresentation || !wizardSummaryActive())return;
        if (keepDraft) return;
        if (!releaseOnly) {
          var saved=canonicalWizardTrip(record.tripId,owner);
          if (!cloud.homeAdmission && !matches(saved)) return;
          if (!saved || saved.deleted || saved.deletedAt || saved.deletePending || saved.syncConflict || saved.syncStatus==='conflict') throw new Error('CREATION_UNRESOLVED');
          if(presentation!==creationPresentation || !wizardSummaryActive() || creationOwner()!==owner)return;
        }
        if(releaseOnly)submission.released=true;
        else location.href='trip/custom/index.html?id='+encodeURIComponent(record.tripId)+'&owner='+encodeURIComponent(owner);
      } catch(error) { if(presentation===creationPresentation && wizardSummaryActive())summaryStatus(creationBlockedMessage(error)); }
      finally { releaseWizardSubmission(submission); }
    }
    async function createSummaryTrip() {
      if(!wizardSummaryActive() || wizardSubmitBusy)return;
      var submission={presentation:creationPresentation,restoreCreateFocus:document.activeElement===summaryPanel.querySelector('[data-wizard-summary-create]')};
      wizardSubmitBusy=submission;var presentation=creationPresentation, revision=draftRevision;
      refreshSummaryCreation();
      try {
        var selected=destinationStep02B.destination(), dates=datesStep03.snapshot(), preference=preferencesStep04.snapshot();
        if(!selected || !selected.city || !selected.country || !dates.days || dates.days<1 || dates.days>60 || !preference.budgetValid || !preference.companion || !preference.style || !preference.pace)throw new Error('INVALID_DRAFT');
        var validDates=validateWizardDates03(dates.start,dates.end);
        if (!validDates.ok || validDates.days!==dates.days) throw new Error('INVALID_DRAFT');
        var money=creationBudget05(preference,function(k){return localStorage.getItem(k);},Date.now());
        var input=JSON.stringify({destination:selected,dates:dates,preferences:preference});
        var contextAtSubmit=cloud.homeAdmission && cloud.homeAdmission.bind();
        var journal=wizardJournal(), record;
        if(creation && creation.journal) {
          record=await journal.inspect();
          if(!record || creation.draftRevision!==revision || creation.input!==input || JSON.stringify(creation.money)!==JSON.stringify(money) || record.attemptId!==creation.record.attemptId || record.local!=='NOT_WRITTEN' || record.remote!=='NONE')throw new Error('CREATION_PENDING');
          creation.record=record;
        } else {
          if (cloud.homeAdmission && (!candidatePosition || candidatePosition.draft!==revision)) throw new Error('CREATION_STALE');
          record=await journal.begin(cloud.homeAdmission ? candidatePosition.revision : undefined);
          if (contextAtSubmit) cloud.homeAdmission.verify(contextAtSubmit);
          if(presentation!==creationPresentation || revision!==draftRevision || !wizardSummaryActive())return;
          var trip=Object.assign({id:record.tripId,ownerId:creationOwner(),country:selected.country,city:selected.city,start:dates.start,end:dates.end,days:dates.days,
            interests:preference.interests.slice(),companion:preference.companion,style:preference.style,pace:preference.pace,type:preference.style,mate:preference.mate,
            savedPlaces:[],activities:[],dayNotes:{}},money);
          creation={trip:trip,owner:creationOwner(),lineage:creationLineage(currentSession),generation:creationGeneration(),lifecycle:creationLifecycle,
            candidateContext:contextAtSubmit,
            busy:false,local:false,localState:'NOT_WRITTEN',attached:false,remoteAttempted:false,navigated:false,blocked:false,journal:journal,record:record,draftRevision:revision,input:input,money:money,
            tripIdentity:creationTripIdentity(trip)};
        }
        if(presentation!==creationPresentation || revision!==draftRevision || !wizardSummaryActive())return;
        summaryStatus('ממתינים לתוצאת השמירה. אין צורך ללחוץ שוב.');
        await executeCreation(creation,presentation,summaryPanel.querySelector('[data-wizard-summary-status]'));
      } catch(error) {if(presentation===creationPresentation && wizardSummaryActive())summaryStatus(creationBlockedMessage(error));}
      finally { releaseWizardSubmission(submission); }
    }

    function renderPreferencesStep04() {
      if (!preferencesPanel) return;
      var state = preferencesStep04.snapshot();
      ['interest', 'companion', 'style', 'pace'].forEach(function (name) {
        preferencesPanel.querySelectorAll('[data-wizard-' + name + ']').forEach(function (button) {
          var value = button.dataset['wizard' + name[0].toUpperCase() + name.slice(1)];
          var pressed = name === 'interest' ? state.interests.indexOf(value) !== -1 : state[name] === value;
          button.setAttribute('aria-pressed', String(pressed));
        });
      });
      preferencesPanel.querySelector('[data-wizard-interest-count]').textContent = String(state.interests.length);
      var amount = preferencesPanel.querySelector('[data-wizard-budget]');
      if (amount.value !== state.budgetText) amount.value = state.budgetText;
      amount.disabled = state.budgetUnlimited;
      preferencesPanel.querySelector('[data-wizard-unlimited]').checked = state.budgetUnlimited;
      preferencesPanel.querySelector('[data-wizard-currency]').value = state.budgetCurrency;
      preferencesPanel.querySelector('[data-wizard-mate]').checked = state.mate;
      preferencesPanel.querySelector('[data-wizard-preferences-continue]').disabled = !wizardPreferencesActive() ||
        !state.companion || !state.style || !state.pace || !state.budgetValid;
    }
    function showPreferencesStep04(returning) {
      if (!preferencesPanel || !wizardDatesCurrent() || !datesStep03.snapshot().days || !destinationStep02B.destination()) return;
      var field = wizardStage === 'summary' && summaryPreferenceEdit?.presentation === creationPresentation
        ? summaryPreferenceEdit.field : null;
      summaryPreferenceEdit = null;
      retireCreationPresentation();
      wizardStage = 'preferences';
      destinationPanel.hidden = true; datesPanel.hidden = true; preferencesPanel.hidden = false; form.hidden = true;
      if (summaryPanel) summaryPanel.hidden = true;
      var destination = destinationStep02B.destination(), dates = datesStep03.snapshot();
      preferencesPanel.querySelector('[data-wizard-preferences-destination]').textContent = destination.city + ', ' + destination.country;
      var dateFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' });
      preferencesPanel.querySelector('[data-wizard-preferences-dates]').textContent =
        dateFormat.format(new Date(dates.start + 'T12:00:00Z')) + ' – ' +
        dateFormat.format(new Date(dates.end + 'T12:00:00Z'));
      if (destinationTitle) destinationTitle.textContent = 'העדפות ותקציב';
      if (destinationSubtitle) destinationSubtitle.textContent = 'בחרו את סגנון הטיול שמתאים לכם';
      renderWizardProgress(2);
      var message = preferencesPanel.querySelector('[data-wizard-preferences-status]');
      if (message.textContent === expiredDateMessage) message.textContent = '';
      renderPreferencesStep04();
      var target = preferencesPanel.querySelector(returning ? '[data-wizard-preferences-continue]:enabled' : '[data-wizard-interest]');
      if (field === 'budget') {
        var unlimited = preferencesPanel.querySelector('[data-wizard-unlimited]');
        if (!unlimited.checked) preferencesPanel.querySelector('[data-wizard-budget-details]').open = true;
        target = unlimited.checked ? unlimited : preferencesPanel.querySelector('[data-wizard-budget]');
      } else if (field === 'mate') {
        target = preferencesPanel.querySelector('[data-wizard-mate]');
      } else if (field === 'style') {
        var firstInterest = preferencesStep04.snapshot().interests[0];
        var matchingInterest = Array.from(preferencesPanel.querySelectorAll('[data-wizard-interest]')).find(function (choice) {
          return choice.dataset.wizardInterest === firstInterest;
        });
        target = matchingInterest || preferencesPanel.querySelector('[data-wizard-interest]');
        var disclosure = target?.closest('details');
        if (disclosure) disclosure.open = true;
      } else if (['companion','pace'].includes(field)) {
        target = preferencesPanel.querySelector('[data-wizard-' + field + '][aria-pressed="true"]') || target;
      }
      target?.focus();
      publishWizardStage(destinationStep02B.destination());
    }
    var pendingDateFields = null, departureTimer = null;
    function cancelDepartureTimer() {
      if (departureTimer !== null) window.clearTimeout(departureTimer);
      departureTimer = null;
    }
    function watchDepartureDay(start, reason) {
      cancelDepartureTimer();
      var today = localDateString();
      if (typeof window.setTimeout !== 'function' || (start && start < today) || (reason === 'input' && start !== today)) return;
      var now = new Date(), day = validWizardDate03(start);
      var next = day && new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1);
      var distant = next && next - now > 2147483647;
      if (wizardStage === 'dates') {
        // A restored distant month has no day to retire until the user engages the picker.
        if (pendingDateFields || (reason === 'open' && distant && datesStep03.snapshot().month !== today.slice(0, 7))) return;
        next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      } else if (!next || distant) return;
      var presentation = creationPresentation;
      var timer = departureTimer = window.setTimeout(function () {
        if (timer !== departureTimer || presentation !== creationPresentation) return;
        departureTimer = null;
        refreshWizardDay();
      }, Math.max(1, next - now));
    }
    function refreshWizardDay() {
      if (!wizardDatesCurrent() || !creationModal.classList.contains('open')) return;
      if (wizardDatesActive()) {
        if (datesPanel.querySelector('[data-wizard-dates-departure]').min !== localDateString()) renderDatesStep03();
      } else if (wizardStage === 'preferences' || wizardStage === 'summary') {
        expiredWizardRange(wizardStage);
        watchDepartureDay(datesStep03.snapshot().start);
      }
    }
    function setWizardCommand(command, disabled, correction) {
      var focused = disabled && document.activeElement === command;
      command.disabled = disabled;
      if (focused && (document.activeElement === document.body || document.activeElement === command) &&
          document.visibilityState === 'visible' && creationModal.classList.contains('open')) correction?.focus();
    }
    function renderDatesStep03(reason) {
      if (!datesPanel) return;
      var state = datesStep03.snapshot();
      var today = localDateString();
      if (!pendingDateFields && state.start && state.start < today) {
        pendingDateFields = {start: state.start, end: state.end};
        datesPanel.querySelector('[data-wizard-dates-status]').textContent = expiredDateMessage;
      }
      var fields = pendingDateFields || state;
      watchDepartureDay(state.start, reason);
      var startInput = datesPanel.querySelector('[data-wizard-dates-departure]');
      var endInput = datesPanel.querySelector('[data-wizard-dates-return]');
      var rangeStatus = datesPanel.querySelector('[data-wizard-dates-status]');
      var rangeStatusId = 'v121-wizard-date-range-status';
      if (rangeStatus && pendingDateFields) {
        rangeStatus.id = rangeStatusId;
        [startInput, endInput].forEach(function (input) {
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', rangeStatusId);
        });
      } else if (rangeStatus?.id === rangeStatusId) {
        [startInput, endInput].forEach(function (input) {
          input.removeAttribute('aria-invalid');
          input.removeAttribute('aria-describedby');
        });
        rangeStatus.removeAttribute('id');
      }
      startInput.min = today; endInput.min = fields.start > today ? fields.start : today;
      if (startInput.value !== fields.start) startInput.value = fields.start;
      if (endInput.value !== fields.end) endInput.value = fields.end;
      renderWizardDuration(datesPanel.querySelector('[data-wizard-dates-duration]'), pendingDateFields ? 0 : state.days);
      datesPanel.querySelector('[data-wizard-dates-flexible]').checked = state.flexible;
      var previousMonth = datesPanel.querySelector('[data-wizard-dates-prev]');
      var nextMonth = datesPanel.querySelector('[data-wizard-dates-next]');
      setWizardCommand(previousMonth, state.month === '1900-01', nextMonth);
      setWizardCommand(nextMonth, state.month === '9999-12', previousMonth);
      var monthDate = new Date(state.month + '-01T12:00:00Z');
      datesPanel.querySelector('[data-wizard-dates-month]').textContent =
        new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthDate);
      var first = monthDate.getUTCDay(), count = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)).getUTCDate();
      var cells = [];
      for (var blank = 0; blank < first; blank += 1) cells.push('<span aria-hidden="true"></span>');
      for (var day = 1; day <= count; day += 1) {
        var value = state.month + '-' + String(day).padStart(2, '0');
        var within = !pendingDateFields && state.start && state.end && value > state.start && value < state.end;
        var edge = !pendingDateFields && (value === state.start || value === state.end);
        var label = new Intl.DateTimeFormat('he-IL', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(value + 'T12:00:00Z'));
        cells.push('<button type="button" data-wizard-date="' + value + '" aria-label="' + label + '" aria-pressed="' + String(Boolean(edge)) + '" class="' + (edge ? 'is-edge' : within ? 'is-in-range' : '') + '"' + (value < today ? ' disabled' : '') + '>' + day + '</button>');
      }
      var calendar = datesPanel.querySelector('[data-wizard-dates-calendar]');
      var focused = document.activeElement;
      var dateToRefocus = focused?.dataset?.wizardDate && calendar.contains(focused) ? focused.dataset.wizardDate : null;
      calendar.innerHTML = cells.join('');
      if (dateToRefocus && document.activeElement === document.body) {
        var replacement = Array.from(calendar.querySelectorAll('[data-wizard-date]:enabled')).find(function (button) {
          return button.dataset.wizardDate === dateToRefocus;
        });
        if (replacement) replacement.focus({preventScroll:true});
        else if (dateToRefocus < today && wizardDatesActive() && document.visibilityState === 'visible') startInput.focus();
      }
      setWizardCommand(datesPanel.querySelector('[data-wizard-dates-continue]'),
        Boolean(pendingDateFields) || !state.days || !wizardDatesActive(), startInput);
    }
    function showDatesStep03() {
      if (!datesPanel || !destinationStep02B || !wizardDatesCurrent()) return;
      var selected = destinationStep02B.destination();
      if (!passDestination02BToExistingForm(selected, form)) return;
      retireCreationPresentation();
      wizardStage = 'dates';
      destinationPanel.hidden = true; datesPanel.hidden = false; form.hidden = true;
      if (preferencesPanel) preferencesPanel.hidden = true;
      if (summaryPanel) summaryPanel.hidden = true;
      datesPanel.querySelector('[data-wizard-dates-destination]').textContent = selected.city + ', ' + selected.country;
      if (destinationTitle) destinationTitle.textContent = 'מתי נוסעים?';
      if (destinationSubtitle) destinationSubtitle.textContent = 'בחרו תאריכי יציאה וחזרה';
      renderWizardProgress(1);
      renderDatesStep03('open');
      var datesFocus = window.TravelMateHomeNavigation ? datesPanel.querySelector('[data-wizard-dates-back]') : datesPanel.querySelector('[data-wizard-dates-departure]');
      if (datesFocus) datesFocus.focus();
      publishWizardStage(selected);
    }
    if (datesPanel) {
      datesPanel.addEventListener('click', function (event) {
        if (!wizardDatesActive()) return;
        if (event.target.closest('[data-wizard-dates-back]')) {
          if (!window.TravelMateHomeNavigation?.leaveWizardStep?.('destination')) {
            showDestinationStep02B(); destinationSearch.focus();
          }
          return;
        }
        if (event.target.closest('[data-wizard-dates-continue]')) {
          refreshWizardDay();
          var state = datesStep03.snapshot(), destination = destinationStep02B.destination();
          if (pendingDateFields ||
              datesPanel.querySelector('[data-wizard-dates-departure]').value !== state.start ||
              datesPanel.querySelector('[data-wizard-dates-return]').value !== state.end) return;
          if (!state.days || !destination || !passDestination02BToExistingForm(destination, form)) return;
          form.elements.start.value = state.start; form.elements.end.value = state.end;
          var datesPresentation = creationPresentation;
          creationModal.dispatchEvent(new CustomEvent('travelmate:wizard-dates-ready', { detail: {
            city: destination.city, country: destination.country, start: state.start, end: state.end,
            days: state.days, flexible: state.flexible, owner: draftOwner, generation: draftGeneration
          } }));
          if (datesPresentation !== creationPresentation || !wizardDatesActive()) return;
          if (preferencesPanel) advanceWizardStep('preferences', showPreferencesStep04);
          if (!preferencesPanel) datesPanel.querySelector('[data-wizard-dates-status]').textContent = 'שלב ההעדפות אינו זמין כעת.';
          return;
        }
        if (event.target.closest('[data-wizard-dates-prev]')) datesStep03.shiftMonth(-1);
        else if (event.target.closest('[data-wizard-dates-next]')) datesStep03.shiftMonth(1);
        else {
          var dateButton = event.target.closest('[data-wizard-date]');
          if (!dateButton) return;
          if (dateButton.dataset.wizardDate < localDateString()) {
            refreshWizardDay();
            return;
          }
          preferencesRevision += 1;
          // With no selection highlighted, never combine a tap with an earlier, hidden draft.
          var value = dateButton.dataset.wizardDate;
          var repairing = Boolean(pendingDateFields);
          var accepted = repairing ? datesStep03.setDates(value, '') : datesStep03.select(value);
          if (accepted) pendingDateFields = null;
          datesPanel.querySelector('[data-wizard-dates-status]').textContent = accepted ?
            (repairing ? 'נבחר תאריך יציאה. בחרו גם תאריך חזרה.' : '') : 'משך הטיול יכול להיות עד 60 ימים.';
        }
        renderDatesStep03();
      });
      // A history navigation can arrive before the picker commits its change event.
      function syncDateFields(committed) {
        if (!wizardDatesActive()) return;
        var start = datesPanel.querySelector('[data-wizard-dates-departure]').value;
        var end = datesPanel.querySelector('[data-wizard-dates-return]').value;
        var previous = pendingDateFields || datesStep03.snapshot();
        if (previous.start === start && previous.end === end) {
          if (committed && !pendingDateFields) watchDepartureDay(start);
          return;
        }
        var accepted = datesStep03.setDates(start, end);
        pendingDateFields = accepted ? null : {start:start,end:end};
        preferencesRevision += 1;
        datesPanel.querySelector('[data-wizard-dates-status]').textContent = accepted ? '' : 'בחרו תאריכים תקינים לפי הסדר, לטיול של עד 60 ימים.';
        renderDatesStep03(committed ? 'change' : 'input');
      }
      ['[data-wizard-dates-departure]', '[data-wizard-dates-return]'].forEach(function (selector) {
        var field = datesPanel.querySelector(selector);
        field.addEventListener('focus', function () {
          if (!wizardDatesActive()) return;
          refreshWizardDay();
          if (departureTimer === null && !pendingDateFields) watchDepartureDay(datesStep03.snapshot().start);
        });
        field.addEventListener('input', function () { syncDateFields(false); });
        field.addEventListener('change', function () { syncDateFields(true); });
      });
      datesPanel.querySelector('[data-wizard-dates-flexible]').addEventListener('change', function (event) {
         if (wizardDatesActive()) { datesStep03.flexible(event.target.checked); preferencesRevision += 1; }
      });
    }
    var expiredDateMessage = 'תאריך היציאה עבר. יש לעדכן את תאריכי הטיול.';
    function expiredWizardRange(stage, event) {
      if (wizardStage !== stage || wizardSubmitBusy || (creation && (creation.busy || creation.navigated)) || !wizardDatesCurrent() ||
          !creationModal.classList.contains('open')) return;
      var panel = stage === 'summary' ? summaryPanel : preferencesPanel;
      if (!panel || panel.hidden) return;
      var range = datesStep03.snapshot();
      if (validateWizardDates03(range.start, range.end).reason !== 'PAST_DATE') return;
      if (stage === 'summary') {
        setWizardCommand(summaryPanel.querySelector('[data-wizard-summary-create]'), true,
          summaryPanel.querySelector('[data-wizard-summary-dates]'));
        summaryStatus(expiredDateMessage);
      } else {
        setWizardCommand(preferencesPanel.querySelector('[data-wizard-preferences-continue]'), true,
          preferencesPanel.querySelector('[data-wizard-preferences-back]'));
        preferencesPanel.querySelector('[data-wizard-preferences-status]').textContent = expiredDateMessage;
      }
      // Only explicit Back or Edit Dates can move the user out of a stale step.
      if (event && event.target.closest(stage === 'summary'
          ? '[data-wizard-summary-dates],[data-wizard-summary-back]' : '[data-wizard-preferences-back]') &&
          !window.TravelMateHomeNavigation?.leaveWizardStep?.('dates')) showDatesStep03();
    }
    if (preferencesPanel) {
      preferencesPanel.addEventListener('click', function (event) {
        if (!wizardPreferencesActive()) {
          if (preferencesPanel.hidden === false) expiredWizardRange('preferences', event);
          return;
        }
        if (event.target.closest('[data-wizard-preferences-back]')) {
          if (!window.TravelMateHomeNavigation?.leaveWizardStep?.('dates')) showDatesStep03();
          return;
        }
        var choice = event.target.closest('[data-wizard-interest],[data-wizard-companion],[data-wizard-style],[data-wizard-pace]');
        if (choice) {
          preferencesPanel.querySelector('[data-wizard-preferences-status]').textContent = '';
          if (choice.hasAttribute('data-wizard-interest')) preferencesStep04.toggleInterest(choice.dataset.wizardInterest);
          else if (choice.hasAttribute('data-wizard-companion')) preferencesStep04.selectCompanion(choice.dataset.wizardCompanion);
          else if (choice.hasAttribute('data-wizard-style')) preferencesStep04.selectStyle(choice.dataset.wizardStyle);
          else preferencesStep04.selectPace(choice.dataset.wizardPace);
          preferencesRevision += 1; renderPreferencesStep04(); return;
        }
        if (event.target.closest('[data-wizard-preferences-continue]')) {
          var selected = destinationStep02B.destination(), dates = datesStep03.snapshot(), preferences = preferencesStep04.snapshot();
          if (!selected || !dates.days || !preferences.companion || !preferences.style || !preferences.pace || !preferences.budgetValid) return;
          var preferencesPresentation = creationPresentation;
          creationModal.dispatchEvent(new CustomEvent('travelmate:wizard-preferences-ready', { detail: {
            city: selected.city, country: selected.country, start: dates.start, end: dates.end, days: dates.days,
            flexible: dates.flexible, interests: preferences.interests, companion: preferences.companion,
            style: preferences.style, pace: preferences.pace, budget: preferences.budget,
            budgetUnlimited: preferences.budgetUnlimited, budgetSpecified: preferences.budgetSpecified,
            budgetCurrency: preferences.budgetCurrency,
            mate: preferences.mate, owner: draftOwner, generation: draftGeneration
          } }));
          if (preferencesPresentation !== creationPresentation || !wizardPreferencesActive()) return;
          if (summaryPanel) advanceWizardStep('summary', showSummaryStep05);
          if (wizardPreferencesActive()) preferencesPanel.querySelector('[data-wizard-preferences-status]').textContent =
            'הבחירות מוכנות במסך זה. שלב הסיכום עדיין אינו זמין.';
        }
      });
      preferencesPanel.addEventListener('input', function (event) {
        if (!wizardPreferencesActive() || !event.target.matches('[data-wizard-budget]')) return;
        var status = preferencesPanel.querySelector('[data-wizard-preferences-status]');
        status.textContent = preferencesStep04.setBudget(event.target.value) ? '' : 'יש להזין סכום תקין שאינו שלילי.';
        preferencesRevision += 1; renderPreferencesStep04();
      });
      preferencesPanel.addEventListener('change', function (event) {
        if (!wizardPreferencesActive()) return;
        preferencesPanel.querySelector('[data-wizard-preferences-status]').textContent = '';
        if (event.target.matches('[data-wizard-unlimited]')) preferencesStep04.setUnlimited(event.target.checked);
        else if (event.target.matches('[data-wizard-currency]')) preferencesStep04.setCurrency(event.target.value);
        else if (event.target.matches('[data-wizard-mate]')) preferencesStep04.setMate(event.target.checked);
        preferencesRevision += 1; renderPreferencesStep04();
      });
    }
    function refreshVisibleBudgetQuote(event) {
      if (wizardSubmitBusy || !wizardSummaryActive()) return;
      var preference = preferencesStep04.snapshot();
      if (preference.budgetCurrency === 'EUR' || !(preference.budget > 0) || preference.budgetUnlimited) return;
      if (event.type === 'storage' && event.key !== null &&
          event.key !== 'travelmate-eur-rates:' + preference.budgetCurrency) return;
      refreshSummaryCreation();
    }
    window.addEventListener('online', refreshVisibleBudgetQuote);
    window.addEventListener('offline', refreshVisibleBudgetQuote);
    window.addEventListener('storage', refreshVisibleBudgetQuote);
    document.addEventListener('visibilitychange', function (event) {
      if (document.visibilityState !== 'visible') return;
      refreshWizardDay();
      if (wizardStage === 'summary') refreshVisibleBudgetQuote(event);
    });
    if (summaryPanel) summaryPanel.addEventListener('click', function (event) {
      if (!wizardSummaryActive()) {
        if (summaryPanel.hidden === false) expiredWizardRange('summary', event);
        return;
      }
      if (event.target.closest('[data-wizard-summary-create]')) { createSummaryTrip(); return; }
      if (event.target.closest('[data-wizard-summary-keep]')) { recoverSummaryCreation(false,true); return; }
      if (event.target.closest('[data-wizard-summary-recover]')) { recoverSummaryCreation(false); return; }
      if (event.target.closest('[data-wizard-summary-release]')) { recoverSummaryCreation(true); return; }
      if (!event.target.closest('[data-wizard-summary-destination],[data-wizard-summary-dates],[data-wizard-summary-preferences],[data-wizard-summary-back]')) return;
      retireCreationPresentation();
      var preferenceButton = event.target.closest('[data-wizard-summary-preferences]');
      if (preferenceButton?.dataset) {
        var field = preferenceButton.dataset.wizardSummaryPreferences;
        if (!field && preferenceButton.querySelector('[data-wizard-summary-budget-value]')) field = 'budget';
        summaryPreferenceEdit = {presentation:creationPresentation,field:field};
      }
      var destinationEdit = event.target.closest('[data-wizard-summary-destination]');
      var datesEdit = event.target.closest('[data-wizard-summary-dates]');
      var returnTo = destinationEdit ? function () {
        showDestinationStep02B(); destinationSearch.focus();
      } : datesEdit ? showDatesStep03 : showPreferencesStep04;
      var navigation = event.target.ownerDocument?.defaultView?.TravelMateHomeNavigation;
      if (!navigation?.leaveWizardStep?.(destinationEdit ? 'destination' : datesEdit ? 'dates' : 'preferences')) returnTo();
    });
    if (destinationStep02B) {
      destinationSearch.addEventListener('input', function () {
        if (!wizardDraftIdentity().active) return;
        destinationStep02B.search(destinationSearch.value); renderDestinationStep02B();
      });
      destinationPanel.addEventListener('click', function (event) {
        if (!wizardDraftIdentity().active || wizardStage !== 'destination' || destinationPanel.hidden ||
            !creationModal.classList.contains('open')) return;
        var favorite = event.target.closest('[data-wizard-favorite]');
        if (favorite) {
          var savedFavorite = destinationStep02B.toggleFavorite(favorite.dataset.wizardFavorite);
          renderDestinationStep02B();
          if (!savedFavorite && destinationStatus)
            destinationStatus.textContent = 'לא ניתן לאשר את שמירת המועדף. בדקו שוב לפני ניסיון נוסף.';
          return;
        }
        var select = event.target.closest('[data-wizard-select]');
        if (select) { destinationStep02B.select(select.dataset.wizardSelect); preferencesRevision += 1; renderDestinationStep02B(); }
      });
      destinationContinue.addEventListener('click', function () {
        if (!wizardDraftIdentity().active) return;
        if (creationTerminated || location.pathname !== creationPath || form.isConnected === false) return;
        if (cloud && cloud.currentUserId && String(cloud.currentUserId() || '') !== creationOwner()) return;
        if (creation && !ownedCreation(creation)) { invalidateCreation(); return; }
        if (creation && (creation.busy || creation.blocked)) {
          destinationStatus.textContent = creation.message || 'יש להמתין לתוצאת השמירה הקודמת לפני יצירת טיול נוסף.';
          return;
        }
        var selected = creation && !creation.navigated ? creation.trip : destinationStep02B.destination();
        if (!passDestination02BToExistingForm(selected, form)) { renderDestinationStep02B(); return; }
        if (datesPanel) { advanceWizardStep('dates', showDatesStep03); return; }
        destinationPanel.hidden = true;
        form.hidden = false;
        if (destinationTitle) destinationTitle.textContent = 'פרטי הטיול';
        if (destinationSubtitle) destinationSubtitle.textContent = 'השלימו את הפרטים לפני יצירת הטיול';
        form.elements.start.focus();
      });
      var destinationBack = form.querySelector('[data-wizard-back]');
      if (destinationBack) destinationBack.addEventListener('click', function () { showDestinationStep02B(); destinationSearch.focus(); });
    }
    var creationLineage = function (session) {
      try {
        var payload = String(session && session.access_token || '').split('.')[1];
        var claims = JSON.parse(window.atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
        return claims.session_id ? String(session.user.id) + ':' + String(claims.session_id) : '';
      } catch (error) { return ''; }
    };
    // Non-secret continuity evidence. Only accepted session ingress can establish it.
    var wizardContinuity = (function () {
      var proof = null, revision = 0, notifying = false, pendingNotice = false;
      function same(a, b) {
        return a === b || !!(a && b && a.provider === b.provider && a.owner === b.owner &&
          a.generation === b.generation && a.lineage === b.lineage);
      }
      function read(session) {
        try {
          if (!cloud || window.TravelMateCloud !== cloud || typeof cloud.currentUserId !== 'function' ||
              typeof cloud.currentIdentityGeneration !== 'function' || typeof cloud.localStorageStatus !== 'function' ||
              wizardStorageUnavailable() || creationTerminated || draftSuspended ||
              location.pathname !== creationPath || form.isConnected === false || !session || !session.user) return null;
          var owner = cloud.currentUserId(), generation = cloud.currentIdentityGeneration();
          var storage = cloud.localStorageStatus(), payload = String(session.access_token || '').split('.')[1];
          var claims = JSON.parse(window.atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
          if (typeof owner !== 'string' || !owner || session.user.id !== owner ||
              !Number.isSafeInteger(generation) || generation < 0 || !storage || storage.state !== 'READY' ||
              storage.userId !== owner || (storage.generation !== undefined && storage.generation !== generation) ||
              typeof claims.session_id !== 'string' || !claims.session_id.trim()) return null;
          var after = cloud.localStorageStatus();
          if (window.TravelMateCloud !== cloud || currentSession !== session ||
              cloud.currentUserId() !== owner || cloud.currentIdentityGeneration() !== generation ||
              !after || after.state !== 'READY' || after.userId !== owner ||
              (after.generation !== undefined && after.generation !== generation)) return null;
          return {provider:cloud, owner:owner, generation:generation, lineage:claims.session_id};
        } catch (error) { return null; }
      }
      function publish() {
        if (notifying) { pendingNotice = true; return; }
        notifying = true;
        try {
          do {
            pendingNotice = false;
            if (typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function')
              window.dispatchEvent(new CustomEvent('travelmate:wizard-continuity-changed', {detail:null}));
          } while (pendingNotice);
        } finally { notifying = false; }
      }
      function commit(next) {
        if (same(proof, next)) return;
        proof = next; revision += 1; publish();
      }
      return {
        retire:function () { commit(null); },
        accept:function (session) {
          var ticket = revision, previous = proof, accepted = currentSession;
          var next = read(session);
          if (ticket === revision && previous === proof && accepted === currentSession && session === currentSession) commit(next);
        },
        snapshot:function () {
          var ticket = revision, previous = proof;
          if (previous) {
            var now = read(currentSession);
            if (ticket === revision && previous === proof && !same(previous, now)) commit(null);
          }
          return {known:!!proof, revision:revision};
        }
      };
    })();
    function ownedCreation(attempt) {
      return creation === attempt && attempt.lifecycle === creationLifecycle &&
        attempt.owner === creationOwner() && attempt.generation === creationGeneration() &&
        (!cloud.currentUserId || String(cloud.currentUserId() || '') === attempt.owner) &&
        (!attempt.lineage || attempt.lineage === creationLineage(currentSession)) &&
        !creationTerminated && location.pathname === creationPath && form.isConnected !== false;
    }
    function creationTripIdentity(trip) {
      return JSON.stringify({id:trip.id,ownerId:trip.ownerId,country:trip.country,city:trip.city,start:trip.start,end:trip.end,
        days:trip.days,interests:trip.interests,companion:trip.companion,style:trip.style,pace:trip.pace,type:trip.type,
        mate:trip.mate,budget:trip.budget,budgetSpecified:trip.budgetSpecified,budgetUnlimited:trip.budgetUnlimited,
        budgetCurrency:trip.budgetCurrency,budgetFx:trip.budgetFx});
    }
    function assertCreationTrip(attempt) {
      if (creationTripIdentity(attempt.trip) !== attempt.tripIdentity ||
          String(attempt.trip.id) !== String(attempt.journal ? attempt.record.tripId : attempt.tripId) ||
          String(attempt.trip.ownerId || '') !== attempt.owner) {
        attempt.blocked = true;
        throw new Error('CREATION_IDENTITY_CHANGED');
      }
    }
    function normalizedRemoteResult(raw, attempt) {
      var saved, reason;
      try {
        saved = raw && raw.saved;
        if (saved !== true) reason = raw && raw.reason;
      } catch (readError) { throw new Error('REMOTE_RESULT_UNCERTAIN'); }
      assertCreationTrip(attempt);
      return {saved:saved===true,reason:typeof reason==='string' && reason ? reason : null};
    }
    function currentCreation(attempt, presentation) {
      return ownedCreation(attempt) && (presentation == null || presentation === creationPresentation) &&
        (!creationModal || creationModal.classList.contains('open')) &&
        (!attempt.journal || wizardSummaryActive() && attempt.draftRevision === draftRevision);
    }
    var draftOwner = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner();
    var draftLineage = creationLineage(currentSession);
    var draftGeneration = creationGeneration();
    var draftRevision = 0, draftSuspended = false;
    var draftDefaults = {};
    ['start','end','budget','type'].forEach(function (name) { draftDefaults[name] = form.elements[name].value; });
    if (form.elements.budget.defaultValue != null) draftDefaults.budget = form.elements.budget.defaultValue;
    var defaultType = Array.from(form.elements.type.options || []).find(function (option) { return option.defaultSelected; }) ||
      form.elements.type.options && form.elements.type.options[0];
    if (defaultType) draftDefaults.type = defaultType.value;
    function clearEditableDraft(render) {
      draftRevision += 1; retireCreationPresentation();
      wizardStage = 'destination';
      if (destinationStep02B) destinationStep02B.newDraft();
      if (datesStep03) datesStep03.clear();
      pendingDateFields = null;
      if (preferencesStep04) {
        preferencesStep04.clear();
        preferencesRevision += 1;
        if (render !== false) renderPreferencesStep04();
      }
      if (summaryPanel) {
        summaryPanel.hidden = true;
        if (render !== false) summaryPanel.querySelectorAll(
          '[data-wizard-summary-destination-value],[data-wizard-summary-dates-value],[data-wizard-summary-duration-value],' +
          '[data-wizard-summary-budget-value],[data-wizard-summary-mate-value],[data-wizard-summary-companion],' +
          '[data-wizard-summary-style],[data-wizard-summary-pace],[data-wizard-summary-interests]'
        ).forEach(function (field) { field.textContent = ''; });
      }
      ['country','city'].forEach(function (name) { form.elements[name].value = ''; });
      Object.keys(draftDefaults).forEach(function (name) { form.elements[name].value = draftDefaults[name]; });
      if (render !== false && datesPanel) {
        datesPanel.querySelector('[data-wizard-dates-status]').textContent = '';
        renderDatesStep03();
        if (creationModal && creationModal.classList.contains('open')) showDestinationStep02B();
        else publishWizardStage(null);
      }
      if (render !== false && destinationStep02B) renderDestinationStep02B();
      publishDraftIdentity();
    }
    function invalidateCreation() {
      creationLifecycle += 1; creation = null; draftSuspended = false;
      wizardSubmitBusy = false; summaryRefresh += 1;
      draftOwner = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner();
      draftGeneration = creationGeneration();
      draftLineage = creationOwner() === draftOwner ? creationLineage(currentSession) : ''; // Bind only a session belonging to this draft's account.
      clearEditableDraft();
    }
    // One consumer transition for getSession, Auth notifications and projection changes.
    reconcileCreationSession = function (session, event) {
      var projected = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : String(session && session.user && session.user.id || '');
      var incoming = String(session && session.user && session.user.id || '');
      if (incoming && incoming !== projected) return false;
      if (draftOwner !== projected || draftGeneration !== creationGeneration() || event === 'SIGNED_OUT') invalidateCreation();
      if (incoming) {
        var lineage = creationLineage(session);
        if (draftLineage && lineage && draftLineage !== lineage) invalidateCreation();
        draftOwner = incoming;
        if (lineage) draftLineage = lineage;
      }
      return true;
    };
    function localAttemptCopy(attempt) {
      if (!cloud.getLocalTripsStrict && window.TravelMateCloud === cloud) throw new Error('LOCAL_STORAGE_CONTRACT_UNAVAILABLE');
      var trips = cloud.getLocalTripsStrict ? cloud.getLocalTripsStrict() : cloud.getLocalTrips();
      if (trips.readFailure) throw trips.readFailure;
      var sameId = trips.filter(function (item) { return String(item.id) === attempt.trip.id; });
      var copy = sameId.find(function (item) { return String(item.ownerId || '') === attempt.owner; });
      if (!copy && sameId.length) throw new Error('TRIP_EDIT_FORBIDDEN');
      return copy;
    }
    function admitLocalAttempt(attempt) {
      if (!ownedCreation(attempt)) throw new Error('AUTH_CONTEXT_CHANGED');
      var copy = localAttemptCopy(attempt);
      if (!copy && attempt.localState !== 'NOT_WRITTEN') throw new Error(attempt.localState === 'UNKNOWN' ? 'LOCAL_WRITE_UNKNOWN' : 'TRIP_DELETED');
      if (copy && (copy.deleted || copy.deletedAt || copy.deletePending)) throw new Error('TRIP_DELETED');
      if (copy && (copy.syncConflict || copy.syncStatus === 'conflict')) throw new Error('TRIP_CONFLICT');
      return copy;
    }
    var wizardAwaitingStorage = '';
    function retireCreationPresentation() {
      creationPresentation += 1;
      wizardAwaitingStorage = '';
      cancelQuoteExpiry();
      cancelDepartureTimer();
    }
    function resumeWizardAfterStorage() {
      if (!wizardAwaitingStorage || wizardStage !== wizardAwaitingStorage || !wizardDatesCurrent() ||
          !creationModal.classList.contains('open')) return;
      wizardAwaitingStorage = '';
      if (wizardStage === 'dates') {
        if (!datesPanel.hidden) renderDatesStep03();
        return;
      }
      if (wizardStage === 'preferences' && !preferencesPanel.hidden) renderPreferencesStep04();
      refreshWizardDay();
      if (wizardSummaryActive()) refreshSummaryCreation();
    }
    // The storage signal can precede restoration of the same session.
    window.addEventListener('travelmate:home-auth', resumeWizardAfterStorage);
    window.addEventListener("travelmate:account-context-changed", function (event) {
      var change = event.detail || {};
      if (change.storageReady === false && String(change.userId || '') === draftOwner &&
          (!change.previousUserId || String(change.previousUserId) === draftOwner) &&
          creationGeneration() === draftGeneration) {
        draftSuspended = true;
        retireCreationPresentation();
        if (wizardStage === 'dates' && datesPanel && !datesPanel.hidden) {
          wizardAwaitingStorage = wizardStage;
          datesPanel.querySelector('[data-wizard-dates-continue]').disabled = true;
        } else if (wizardStage === 'preferences' && preferencesPanel && !preferencesPanel.hidden) {
          wizardAwaitingStorage = wizardStage;
          preferencesPanel.querySelector('[data-wizard-preferences-continue]').disabled = true;
        } else if (wizardStage === 'summary' && summaryPanel && !summaryPanel.hidden) {
          wizardAwaitingStorage = wizardStage;
          summaryPanel.querySelector('[data-wizard-summary-create]').disabled = true;
          summaryStatus('יצירת הטיול ממתינה לחזרת האחסון ולאימות החשבון.');
        }
        publishDraftIdentity();
        return;
      }
      if (String(change.userId || '') !== draftOwner || creationGeneration() !== draftGeneration ||
          change.previousUserId && String(change.previousUserId) !== draftOwner) {
        invalidateCreation(); return;
      }
      if (draftSuspended && change.storageReady !== false) {
        draftSuspended = false;
        publishDraftIdentity();
        resumeWizardAfterStorage();
      }
    });
    window.addEventListener('travelmate:local-storage-ready', function () {
      if (!draftSuspended) return;
      var projected = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner();
      if (projected !== draftOwner || creationGeneration() !== draftGeneration) { invalidateCreation(); return; }
      var status = cloud && cloud.localStorageStatus ? cloud.localStorageStatus() : null;
      if (status && (status.state !== 'READY' || String(status.userId || '') !== draftOwner)) return;
      draftSuspended = false; publishDraftIdentity();
      if (!wizardStorageUnavailable() && creationModal.classList.contains('open')) {
        if (wizardAwaitingStorage) resumeWizardAfterStorage();
        else if (wizardStage === 'dates') renderDatesStep03();
        else if (wizardStage === 'preferences') renderPreferencesStep04();
        else if (wizardStage === 'summary') showSummaryStep05();
        else renderDestinationStep02B();
      }
    });
    window.addEventListener('pagehide', function (event) {
      retireCreationPresentation();
      if (event.persisted) draftSuspended = true;
      else creationTerminated = true;
      clearEditableDraft(false);
    });
    var initialWizardPageShow = true;
    window.addEventListener('pageshow', function (event) {
      if (!event.persisted && initialWizardPageShow && !creationTerminated) clearEditableDraft();
      initialWizardPageShow = false;
      if (event.persisted && !creationTerminated) {
        var projected = cloud && cloud.currentUserId ? String(cloud.currentUserId() || '') : creationOwner();
        if (projected !== draftOwner || creationGeneration() !== draftGeneration) { invalidateCreation(); return; }
        draftSuspended = false;
        clearEditableDraft();
      }
    });
    window.addEventListener('popstate', function () {
      if (location.pathname !== creationPath) { creationTerminated = true; retireCreationPresentation(); }
    });
    if (creationModal) {
      var wizardDockEntry = '[data-home-action="nav:02"]';
      var wizardListEntry = '.v121-home-searchbar [data-home-action="+ טיול חדש"]';
      var wizardClick, wizardOpening, reopeningWizardHistory = false, wizardVisibility = 0;
      document.addEventListener('click', function (event) {
        // Home delegates to the template trigger. Keep the visible control that initiated the click.
        var target = event.target.closest?.(wizardDockEntry + ',' + wizardListEntry + ',[data-modal="destination"]');
        if (reopeningWizardHistory || !visibleWizardTarget(target)) return;
        wizardClick = target;
        setTimeout(function () { if (wizardClick === target) wizardClick = null; }, 0);
      }, true);
      function wizardVisibilityChanged() {
        var revision = ++wizardVisibility;
        if (creationModal.classList.contains('open')) {
          var generation = creationGeneration(), route = location.href;
          // The existing MATE handoff may reopen this same source without another click.
          if (wizardClick || !wizardOpening || wizardOpening.generation !== generation || wizardOpening.route !== route) {
            wizardOpening = { opener: wizardClick, generation: generation, route: route };
          }
          wizardClick = null;
          return;
        }
        var opening = wizardOpening;
        if (!opening || (!opening.opener && !window.TravelMateHomeNavigation)) return;
        queueMicrotask(function () {
          if (revision !== wizardVisibility || creationTerminated || location.pathname !== creationPath ||
              opening.generation !== creationGeneration() || creationModal.classList.contains('open') ||
              Array.from(document.querySelectorAll('[aria-modal="true"]:not(.modal-backdrop),.modal-backdrop.open')).some(visibleWizardTarget)) return;
          var opener = opening.route === location.href ? opening.opener : null;
          var home = document.querySelector('[data-v121-home]');
          var correspondingEntry = opener?.matches(wizardListEntry) ? wizardListEntry : wizardDockEntry;
          var otherEntry = correspondingEntry === wizardListEntry ? wizardDockEntry : wizardListEntry;
          var targets = [opener, home?.querySelector(correspondingEntry), home?.querySelector(otherEntry), home?.querySelector('h1')];
          targets.some(function (target) {
            if (!visibleWizardTarget(target)) return false;
            target.focus();
            return document.activeElement === target;
          });
        });
      }
      creationModal.addEventListener('travelmate:destination-visibility', function () {
        var explicitOpen = wizardClick && creationModal.classList.contains('open');
        retireCreationPresentation();
        wizardVisibilityChanged();
        if (draftSuspended || wizardStorageUnavailable()) return;
        // Only completed navigation admits a genuinely new explicit draft.
        if (!creationTerminated && location.pathname === creationPath && creationModal.classList.contains('open') && creation && creation.navigated && ownedCreation(creation)) {
          invalidateCreation();
          if (destinationStep02B) destinationStep02B.newDraft();
        }
        if (creationModal.classList.contains('open')) {
          if (wizardStage === 'summary' && wizardSummaryCurrent()) showSummaryStep05();
          else if (wizardStage === 'preferences' && preferencesStep04 && datesStep03.snapshot().days && destinationStep02B.destination()) showPreferencesStep04();
          else if (wizardStage === 'dates' && datesStep03 && destinationStep02B.destination()) showDatesStep03();
          else showDestinationStep02B();
          if (explicitOpen) window.TravelMateHomeNavigation?.startWizardStep?.(wizardStage, wizardHistoryController());
        }
      });
      function exitWizardHistory(event) {
        if (!window.TravelMateHomeNavigation?.leaveWizardStep?.('home')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      creationModal.addEventListener('click', function (event) {
        if (event.target === creationModal || event.target.closest('[data-close]')) {
          retireCreationPresentation();
          exitWizardHistory(event);
        }
      }, true);
      creationModal.addEventListener('click', function (event) {
        if (!datesPanel || !event.target.closest('[data-wizard-cancel]')) return;
        if (!creationModal.classList.contains('open') || creationModal.dataset.wizardStage !== wizardStage) return;
        if (!wizardDraftIdentity().active) return;
        if (creation && !creation.navigated && !creation.journal) {
          var status = destinationStatus || datesPanel.querySelector('[data-wizard-dates-status]');
          if (status) status.textContent = 'ניסיון יצירה קודם עדיין מחייב בדיקה; ביטול הטיוטה לא ימחק אותו.';
          return;
        }
        clearEditableDraft();
        if (creationModal.classList.contains('open') && destinationSearch) destinationSearch.focus();
      });
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && creationModal.classList.contains('open')) {
          retireCreationPresentation();
          if (!event.defaultPrevented && creationModal.contains?.(event.target)) exitWizardHistory(event);
        }
      }, true);
    }
    publishDraftIdentity();
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var error = form.querySelector('[data-form-error]');
      if (!cloud || cloud.homeAdmission || creationTerminated || location.pathname !== creationPath || form.isConnected === false) return;
      // Screen 03 hands its owned draft to Screen 04. Only the final Summary may invoke creation.
      if (datesPanel) return;
      // An unavailable session is not permission to rebind a projected account's draft.
      if (cloud.currentUserId && String(cloud.currentUserId() || '') !== creationOwner()) return;
      if (creation && !ownedCreation(creation)) { invalidateCreation(); return; }
      if (creation && creation.blocked) { error.textContent = creation.message || ''; return; }
      if (creation && (creation.busy || creation.navigated)) return;
      if (creation) ['country','city','start','end','budget','type'].forEach(function (name) { form.elements[name].value = creation.trip[name]; });
      if (!form.elements.country.value.trim() || !form.elements.city.value.trim()) { form.reportValidity(); return; }
      var days = daysBetween(form.elements.start.value, form.elements.end.value);
      if (!Number.isSafeInteger(days)) { error.textContent = 'יש לבחור תאריכי יציאה וחזרה תקינים.'; return; }
      if (days < 1) { error.textContent = 'תאריך החזרה חייב להיות אחרי תאריך היציאה.'; return; }
      if (days > 60) { error.textContent = 'אפשר לבנות כרגע טיול של עד 60 ימים.'; return; }
      if (!creation) {
        var trip = { id: String(Date.now()), country: form.elements.country.value.trim(), city: form.elements.city.value.trim(), start: form.elements.start.value, end: form.elements.end.value, budget: Number(form.elements.budget.value || 2500), type: form.elements.type.value, days: days, savedPlaces: [], activities: [], dayNotes: {} };
        var owner = creationOwner();
        if (owner) trip.ownerId = owner;
        creation = { trip: trip, owner: owner, lineage: creationLineage(currentSession), generation: creationGeneration(), lifecycle: creationLifecycle, busy: false, local: false, localState: 'NOT_WRITTEN', attached: false, remoteAttempted: false, navigated: false, blocked: false, tripId:trip.id, tripIdentity:creationTripIdentity(trip) };
      }
      await executeCreation(creation, creationPresentation, error);
    });
    // Both explicit entry points use this existing creation authority.
    async function executeCreation(attempt, presentation, error) {
      if (!currentCreation(attempt, presentation)) return;
      attempt.busy = true;
      // Screen 05 already announced the pending save in this same live region.
      if (!attempt.journal) error.textContent = '';
      try {
        if (!attempt.journal && !attempt.attached) {
          attempt.attached = true;
          try {
            if (window.TravelMateTripIntelligence) window.TravelMateTripIntelligence.attachPendingToTrip(attempt.trip);
          } catch (attachError) { attempt.blocked = true; attempt.localState = 'UNKNOWN'; throw attachError; }
        }
        if (creationTripIdentity(attempt.trip) !== attempt.tripIdentity) {
          attempt.blocked = true;
          if (attempt.journal) {
            var held = await attempt.journal.writeLocal(attempt.record, function () {
              var changed = new Error('CREATION_IDENTITY_CHANGED');
              changed.localWriteOutcome = 'UNKNOWN';
              throw changed;
            });
            attempt.record = held.record;
            attempt.localState = held.record.local;
          } else attempt.localState = 'UNKNOWN';
          throw new Error('CREATION_IDENTITY_CHANGED');
        }
        if (!currentCreation(attempt)) return;
        assertCreationTrip(attempt);
        var existing = admitLocalAttempt(attempt);
        if (!attempt.local) {
          if (existing) {
            attempt.trip = Object.assign({}, attempt.trip, existing);
            assertCreationTrip(attempt);
          }
          var priorLocalState = attempt.localState;
          attempt.localState = 'WRITING';
          try {
            if (attempt.journal) {
              var localResult = await attempt.journal.writeLocal(attempt.record, async function () {
                if (!currentCreation(attempt, presentation)) throw new Error('CREATION_STALE');
                assertCreationTrip(attempt);
                try {
                  var verifiedMoney=creationBudget05(preferencesStep04.snapshot(),function(k){return localStorage.getItem(k);},Date.now());
                  if (JSON.stringify(verifiedMoney)!==JSON.stringify(attempt.money)) throw new Error('FX_UNAVAILABLE');
                } catch (budgetError) { budgetError.localWriteOutcome='NOT_WRITTEN';throw budgetError; }
                if (!attempt.attached && attempt.trip.mate && window.TravelMateTripIntelligence) {
                  attempt.attached = true;
                  try { window.TravelMateTripIntelligence.attachPendingToTrip(attempt.trip); }
                  catch (attachError) {
                    var uncertainAttach = new Error('ATTACHMENT_UNCERTAIN');
                    uncertainAttach.localWriteOutcome = 'UNKNOWN';
                    throw uncertainAttach;
                  }
                }
                assertCreationTrip(attempt);
                if (!currentCreation(attempt, presentation)) throw new Error('CREATION_STALE');
                if (cloud.homeAdmission) {
                  return cloud.homeAdmission.create(attempt.record,attempt.trip,attempt.candidateContext,
                    function () { return currentCreation(attempt,presentation); }).then(function (ref) {
                      if (!currentCreation(attempt,presentation)) throw new Error('CREATION_STALE');
                      attempt.admission=ref;
                      return 'CONFIRMED_SUCCESS';
                    });
                }
                if (!cloud.upsertLocalTripWithOutcome) throw new Error('LOCAL_STORAGE_CONTRACT_UNAVAILABLE');
                var receipt;
                try { receipt = await cloud.upsertLocalTripWithOutcome(attempt.trip, attempt.owner); }
                catch (localAdapterError) {
                  var claimed;
                  try { claimed=localAdapterError && localAdapterError.localWriteOutcome; } catch (ignored) { claimed=null; }
                  var classified=new Error('LOCAL_SAVE_UNCONFIRMED');
                  if (creationTripIdentity(attempt.trip) !== attempt.tripIdentity) attempt.blocked=true;
                  classified.localWriteOutcome=!attempt.blocked && currentCreation(attempt,presentation) &&
                    ['NOT_WRITTEN','PARTIAL'].indexOf(claimed)>=0 ? claimed : 'UNKNOWN';
                  throw classified;
                }
                var state;
                try { state=receipt && receipt.state; }
                catch (readError) {
                  var uncertainResult=new Error('LOCAL_RESULT_UNCERTAIN');
                  uncertainResult.localWriteOutcome='UNKNOWN';
                  throw uncertainResult;
                }
                assertCreationTrip(attempt);
                if (!currentCreation(attempt, presentation)) throw new Error('CREATION_STALE');
                return typeof state==='string' ? state : null;
              });
              attempt.record = localResult.record;
              attempt.localState = localResult.record.local;
              if (localResult.error) throw localResult.error;
            } else if (cloud.upsertLocalTripWithOutcome) {
              var receipt = cloud.upsertLocalTripWithOutcome(attempt.trip, attempt.owner);
              if (receipt && typeof receipt.then === 'function') receipt = await receipt;
              var legacyState;
              try { legacyState=receipt && receipt.state; }
              catch (readError) { throw new Error('LOCAL_RESULT_UNCERTAIN'); }
              assertCreationTrip(attempt);
              if (legacyState !== 'CONFIRMED_SUCCESS') {
                var unconfirmed = new Error('LOCAL_SAVE_UNCONFIRMED');
                unconfirmed.localWriteOutcome = 'UNKNOWN';
                throw unconfirmed;
              }
            } else if (window.TravelMateCloud === cloud) throw new Error('LOCAL_STORAGE_CONTRACT_UNAVAILABLE');
            else if (!existing) {
              var local = cloud.upsertLocalTrip(attempt.trip);
              if (local && typeof local.then === 'function') local = await local;
              if (!local) throw new Error('LOCAL_SAVE_UNCONFIRMED');
            }
            assertCreationTrip(attempt);
            attempt.localState = 'CONFIRMED';
          } catch (localError) {
            var localOutcome;
            try { localOutcome=localError && localError.localWriteOutcome; } catch (ignored) { localOutcome=null; }
            if (creationTripIdentity(attempt.trip) !== attempt.tripIdentity) { attempt.blocked=true; localOutcome='UNKNOWN'; }
            attempt.localState = ['NOT_WRITTEN','PARTIAL'].indexOf(localOutcome)>=0 ? localOutcome : 'UNKNOWN';
            if (attempt.localState === 'NOT_WRITTEN' && priorLocalState !== 'NOT_WRITTEN') attempt.localState = priorLocalState;
            if (!attempt.journal && !localError.localWriteOutcome && priorLocalState === 'NOT_WRITTEN' && ownedCreation(attempt)) {
              try { if (!localAttemptCopy(attempt)) attempt.localState = 'NOT_WRITTEN'; } catch (readError) {}
            }
            throw localError;
          }
          attempt.local = true;
        }
        if (!currentCreation(attempt)) return;
        assertCreationTrip(attempt);
        if (attempt.owner && !attempt.remoteAttempted && navigator.onLine !== false) {
          admitLocalAttempt(attempt);
          attempt.remoteAttempted = true;
          var result;
          if (attempt.journal) {
            var remoteResult = await attempt.journal.startRemote(attempt.record, function () {
              if (!currentCreation(attempt, presentation)) throw new Error('CREATION_STALE');
              assertCreationTrip(attempt);
              admitLocalAttempt(attempt);
              if (cloud.homeAdmission) return cloud.homeAdmission.send(attempt.admission,attempt.candidateContext,
                function () { return currentCreation(attempt,presentation); }).then(function () { return {saved:true}; });
              return cloud.saveTrip(attempt.trip, attempt.owner);
            });
            attempt.record = remoteResult.record;
            try {
              result = await remoteResult.request;
              result = normalizedRemoteResult(result,attempt);
            }
            catch (remoteError) {
              var state = cloud.homeAdmission && remoteError.message === 'TRIP_CONFLICT' ? 'REJECTED' : 'UNKNOWN';
              attempt.record = await attempt.journal.advance(attempt.record, 'CONFIRMED', state);
              throw remoteError;
            }
            var desiredRemote = result.saved === true ? 'CONFIRMED' : result.reason ? 'REJECTED' : 'UNKNOWN';
            attempt.record = await attempt.journal.settleRemote(attempt.record, desiredRemote, function () {
              assertCreationTrip(attempt);
              return true;
            });
            if (attempt.record.remote !== desiredRemote) throw new Error('CREATION_IDENTITY_CHANGED');
          } else result = normalizedRemoteResult(await cloud.saveTrip(attempt.trip, attempt.owner),attempt);
          // Settlement belongs to the attempt even while its session is temporarily unavailable.
          // Effect admission below still requires current account, lineage and presentation.
          if (!result || result.saved !== true) {
            var rejection = new Error(result && result.reason || 'CLOUD_SAVE_UNCONFIRMED');
            rejection.definitiveSaveRejection = Boolean(result && result.reason);
            throw rejection;
          }
        }
        if (!currentCreation(attempt, presentation)) return;
        assertCreationTrip(attempt);
        admitLocalAttempt(attempt);
        if (attempt.journal) {
          if (cloud.homeAdmission && attempt.record.remote !== 'CONFIRMED') {
            summaryStatus('הטיול נשמר במכשיר וממתין לסנכרון.');
            return;
          }
          var acknowledgedRecord = attempt.record;
          attempt.record = await attempt.journal.ack(acknowledgedRecord);
          if (!currentCreation(attempt, presentation)) {
            retireAcknowledgedCreation(attempt, acknowledgedRecord, attempt.record);
            return;
          }
          admitLocalAttempt(attempt);
        }
        location.href = 'trip/custom/index.html?id=' + encodeURIComponent(attempt.trip.id) + (attempt.owner ? '&owner=' + encodeURIComponent(attempt.owner) : '');
        attempt.navigated = true;
      } catch (saveError) {
        // This private settlement cannot authorize effects or revive a retired attempt.
        var code='', definitive=false;
        try {
          var reported=saveError && (saveError.code || saveError.message);
          if (typeof reported==='string') code=reported;
          definitive=Boolean(saveError && saveError.definitiveSaveRejection===true);
        } catch (ignored) { code='RESULT_UNCERTAIN'; }
        attempt.blocked = attempt.blocked || creationTripIdentity(attempt.trip)!==attempt.tripIdentity || definitive ||
          /CREATION_IDENTITY_CHANGED|AUTH_CONTEXT_CHANGED|AUTH_REQUIRED|MFA_REQUIRED|DELETED|SIGNED_OUT|STALE_AFTER_CONFLICT_RESOLUTION|TRIP_CONFLICT|TRIP_EDIT_FORBIDDEN|42501/.test(code);
        attempt.message = attempt.blocked
          ? 'השמירה לא אושרה בהקשר הנוכחי. הפרטים נשמרו בטופס; יש לבדוק את החשבון והטיול לפני המשך.'
          : attempt.local
            ? 'הטיול נשמר במכשיר, אך השמירה בענן לא אושרה. לחיצה נוספת תפתח את העותק המקומי בלי לשלוח שמירה נוספת.'
            : 'לא ניתן לאשר שמירה במכשיר. הפרטים נשמרו לניסיון חוזר באותו טיול.';
        if (currentCreation(attempt, presentation)) error.textContent = attempt.message;
      } finally {
        attempt.busy = false;
      }
    }
  }

  prepareStaticTrips();
  organizeStaticTrips();
  document.querySelectorAll('a[href="#trip-archive"]').forEach(function (link) {
    link.addEventListener('click', openArchiveFromNavigation);
  });
  function openArchiveRoute() {
    if (location.hash === '#trip-archive') openArchiveFromNavigation();
  }
  openArchiveRoute();
  window.addEventListener('hashchange', openArchiveRoute);

  if (!cloud) {
    setMessage('חיבור הענן אינו זמין כרגע. הטיולים נשמרים במכשיר בלבד.', true);
    return;
  }
  function restoreSession(skipSync) {
    hydrateCachedTrips();
    var generation = sessionGeneration;
    cloud.getSession().then(function (session) {
      if (generation === sessionGeneration) setSession(session, { skipSync: skipSync === true });
    }).catch(function () {
      if (generation !== sessionGeneration) return;
      if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.retire();
      if (cloud.localStorageStatus && cloud.localStorageStatus().state === 'UNAVAILABLE') {
        suspendUnavailableStorage(); return;
      }
      if (!currentSession) resetTripList(null, 'unavailable');
      hydrateCachedTrips();
      setMessage('חיבור הענן אינו זמין כרגע. הטיולים השמורים זמינים במכשיר.', true);
    });
    if (authSubscribed || authSubscriptionPending) return;
    authSubscriptionPending = true;
    cloud.onAuthChange(function (event, session, metadata) {
      if (metadata && metadata.storageReady === false ||
          cloud.localStorageStatus && cloud.localStorageStatus().state === 'UNAVAILABLE') {
        suspendUnavailableStorage(); return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        if (reconcileCreationSession && !reconcileCreationSession(session, event)) {
          if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.retire();
          return;
        }
        // Retire session reads and sync completions started before this recovery event.
        sessionGeneration += 1;
        showPasswordForm(session, true);
        return;
      }
      if (typeof reconcileCreationSession === 'function' && !reconcileCreationSession(session, event)) {
        if (typeof wizardContinuity !== 'undefined' && wizardContinuity) wizardContinuity.retire();
        return;
      }
      setSession(session, { signedOut: event === 'SIGNED_OUT' });
    }).then(function () { authSubscribed = true; }).catch(function () {
      // Reconnection can load the SDK and subscribe again.
    }).finally(function () { authSubscriptionPending = false; });
  }
  restoreSession();
  window.addEventListener('travelmate:account-context-changed', function (event) {
    var change = event.detail || {};
    if (change.storageReady === false || change.previousUserId !== change.userId) {
      suspendUnavailableStorage();
      if (change.storageReady !== false) restoreSession(true);
    }
  });
  window.addEventListener('travelmate:local-storage-ready', function () {
    if (storageUnavailable) restoreSession(true);
  });
  window.addEventListener('online', restoreSession);
  window.addEventListener('offline', notifyTripList);
  window.addEventListener('travelmate:local-trips-updated', hydrateCachedTrips);
  window.addEventListener('storage', function (event) {
    var change = cloud.cacheChangeType(event.key);
    if (change === 'account') setSession(null, { signedOut: true });
    else if (change === 'trips') hydrateCachedTrips();
  });
  window.addEventListener('travelmate:user-profile-ready', function () {
    if (!currentSession) return;
    renderPersonalization(currentSession);
    renderAdaptiveHome(Array.from(renderedTrips.values()));
  });
  // V12.1 presenters use this owner; they never keep a second trip store.
  window.TravelMateHomeOwner = Object.freeze({
    isDemonstration: isHomeDemonstration,
    retryTripList: async function (visible) {
      if (!tripListPresentation().retry) return;
      if (!storageUnavailable) return synchronize(true);
      if (ownerExpenseRetry || typeof visible !== 'function') return;
      var generation = sessionGeneration, route = location.href, version = homeEditRouteVersion;
      var current = function () {
        return version === homeEditRouteVersion && visible() && location.href === route && storageUnavailable &&
          !passwordChangeMode && sessionGeneration === generation;
      };
      ownerExpenseRetry = current;
      try {
        var trip = await cloud.retryOwnerExpense(current);
        if (current() && cloud.currentUserId() === trip.ownerId)
          location.href = homeTripHref(trip) + '&view=budget#budget';
      } catch (_) { /* Keep both inputs and the unavailable state on failed proof. */ }
      finally { ownerExpenseRetry = null; }
    },
    snapshot: function () {
      var user=cloud && cloud.currentUserId && cloud.currentUserId();
      var owned=Array.from(renderedTrips.values()).filter(function(trip){return String(trip.ownerId||'')===String(user||'');});
      var list=tripListPresentation(), ready=sessionGeneration>0&&!storageUnavailable;
      return {ready:ready,tripList:list,generation:cloud&&cloud.currentIdentityGeneration?cloud.currentIdentityGeneration():sessionGeneration,trips:owned.map(function(trip){return Object.assign(JSON.parse(JSON.stringify(trip)),{v121Active:dateState(trip).active});}),user:currentSession&&currentSession.user&&String(currentSession.user.id)===String(user)?JSON.parse(JSON.stringify(currentSession.user)):null,
        summaryOwner:user,summary:personalHomeSummary(owned,user,ready && list.showTrips===true)};
    },
    openAccount: function(mode,admit){if(mode)setV121AuthMode(mode);return openAccountModal(null,admit);},
    closeAccount: closeAccountModal,
    authMode: function(){return v121AuthMode;},
    editDates: function (id, opener) { var trip = renderedTrips.get(homeTripKey(id, cloud.currentUserId())); if (trip) editTripDates(trip, opener); },
    update: async function (id, fields, scope) {
      var user = cloud && cloud.currentUserId && cloud.currentUserId();
      var original = renderedTrips.get(homeTripKey(id, user));
      var nativeGeneration=cloud.currentIdentityGeneration && cloud.currentIdentityGeneration();
      if (!original || String(original.ownerId || '') !== String(user || '')) throw new Error('TRIP_OWNER_CHANGED');
      if(sessionGeneration===0||storageUnavailable)throw new Error('TRIP_CONTEXT_LOADING');
      if(scope&&(scope.userId!==String(user||'')||scope.generation!==nativeGeneration))throw new Error('TRIP_OWNER_CHANGED');
      var allowed = ['name','city','start','end','description','isActive'];
      if (Object.keys(fields).some(function (key) { return allowed.indexOf(key) < 0; })) throw new Error('INVALID_HOME_FIELD');
      // The two dates form one range, including when the other endpoint was refreshed in another tab.
      var editsRange = Object.hasOwn(fields,'start') || Object.hasOwn(fields,'end');
      var compare = editsRange ? Object.keys(fields).concat('start','end') : Object.keys(fields);
      if (scope?.values && compare.some(function(key){
        return String(original[key] ?? '') !== String(scope.values[key] ?? '');
      })) throw new Error('TRIP_EDIT_CONFLICT');
      var retryUnchanged = !Object.keys(fields).length;
      if (retryUnchanged) {
        if (scope && scope.mutationId !== original.syncMutationId) throw new Error('TRIP_EDIT_CONFLICT');
        if (original.syncStatus === 'failed' || original.syncStatus === 'unknown') {
          if (!scope || !scope.mutationId || cloud.homeAdmission) throw new Error('HOME_SYNC_PENDING');
        } else {
          if (original.syncStatus === 'pending' || original.syncConflict || original.syncStatus === 'conflict')
            throw new Error('HOME_SYNC_PENDING');
          return JSON.parse(JSON.stringify(original));
        }
      }
      var next = Object.assign({}, original, fields);
      if (editsRange) {
        next.days = daysBetween(next.start, next.end);
        if (!(next.days >= 1 && next.days <= 60)) throw new Error('INVALID_TRIP_DATES');
      }
      var startingSession = sessionGeneration, route = location.href, version = homeEditRouteVersion;
      function editIsCurrent() {
        return route === location.href && version === homeEditRouteVersion &&
          startingSession === sessionGeneration && user === cloud.currentUserId() &&
          nativeGeneration === (cloud.currentIdentityGeneration && cloud.currentIdentityGeneration()) &&
          (!scope || !scope.isCurrent || scope.isCurrent());
      }
      if (!editIsCurrent()) throw new Error('TRIP_EDIT_STALE');
      if (cloud.homeAdmission) {
        var current=homeRouteGuard(editIsCurrent);
        var changes=Object.assign({},fields);
        if (next.days!==original.days) changes.days=next.days;
        var outcome=await cloud.homeAdmission.edit(original,changes,current);
        if (!current()) throw new Error('CREATION_STALE');
        if (outcome.remote!=='CONFIRMED') throw new Error('HOME_SYNC_PENDING');
        hydrateCachedTrips();
        return outcome.trip;
      }
      if (!currentSession || (retryUnchanged ? !cloud.saveTrip : !cloud.editOwnedHomeFields)) throw new Error('HOME_SYNC_PENDING');
      var outcome = retryUnchanged ? await cloud.saveTrip(original,user,true) :
        await cloud.editOwnedHomeFields(original,fields,user,nativeGeneration,editIsCurrent,true);
      if (!editIsCurrent()) throw new Error('TRIP_EDIT_STALE');
      if (!outcome || outcome.saved !== true) throw new Error('HOME_SYNC_PENDING');
      hydrateCachedTrips();
      return JSON.parse(JSON.stringify(next));
    },
    remove: async function (id, scope) {
      if (cloud.homeAdmission || isHomeDemonstration(['21'])) throw new Error('HOME_DELETE_UNAVAILABLE');
      var user = cloud.currentUserId(), nativeGeneration = cloud.currentIdentityGeneration();
      var key = homeTripKey(id, user), trip = renderedTrips.get(key);
      var session = sessionGeneration, route = location.href, version = homeEditRouteVersion;
      function current() {
        return user && currentSession?.user?.id === user && !storageUnavailable &&
          session > 0 && sessionGeneration === session && cloud.currentUserId() === user &&
          cloud.currentIdentityGeneration() === nativeGeneration;
      }
      function admitted() {
        return current() && trip?.ownerId === user && renderedTrips.get(key) === trip &&
          scope?.userId === user && scope.generation === nativeGeneration &&
          location.href === route && homeEditRouteVersion === version && scope.isCurrent?.() === true;
      }
      if (!admitted()) throw new Error('TRIP_OWNER_CHANGED');
      var title = trip.name || [trip.city, trip.country].filter(Boolean).join(', ');
      if (!window.confirm('למחוק את הטיול' + (title ? ' ״' + title + '״' : '') + '? לא ניתן לבטל פעולה זו.')) return false;
      if (!admitted()) throw new Error('TRIP_OWNER_CHANGED');
      await cloud.deleteTrip(trip, user, admitted);
      if (!current()) throw new Error('TRIP_OWNER_CHANGED');
      renderedTrips.delete(key);
      renderTrips(Array.from(renderedTrips.values()));
      return true;
    }
  });
  window.addEventListener('travelmate:profile-change', function (event) {
    if (!currentSession) return;
    if (event.detail && event.detail.user) {
      if (String(event.detail.user.id) !== String(currentSession.user.id)) return;
      currentSession.user = event.detail.user;
    }
    renderPersonalization(currentSession);
    renderAdaptiveHome(Array.from(renderedTrips.values()));
  });
})();
