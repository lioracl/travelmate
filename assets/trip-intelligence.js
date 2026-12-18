(function () {
  'use strict';

  if (window.TravelMateTripIntelligence) return;

  var MODE = { NEW_TRIP: 'NEW_TRIP', EXISTING_TRIP: 'EXISTING_TRIP' };
  var TYPE_META = {
    'זוגי': { icon: 'fa-heart', prompt: 'דגש על קצב זוגי, חוויות רומנטיות, ערבים, מסעדות, תצפיות וזמן רגוע.' },
    'משפחתי': { icon: 'fa-people-roof', prompt: 'דגש על התאמה לילדים, תחבורה מעשית, הפסקות ואפשרויות ליום גשום.' },
    'סולו': { icon: 'fa-user', prompt: 'דגש על גמישות, תנועה בטוחה ונוחה, תרבות והזדמנויות חברתיות.' },
    'חברים': { icon: 'fa-user-group', prompt: 'דגש על חוויות משותפות, אוכל, בילוי ופעילויות לקבוצה.' }
  };
  var newTripSessionId = String(Date.now());
  var responseSequence = 0;
  var states = {};
  var lifecycleUserId = String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user')) || '');
  var lifecycleGeneration = 0;
  function emptyState(key) { return { key: key, context: null, fingerprint: '', recommendation: null, prompt: '', responseData: null, responseId: '', requestId: 0, pendingSave: false, stale: false, busy: false, returnFocus: null, status: 'new' }; }
  var state = emptyState('NEW_TRIP:' + newTripSessionId);
  states[state.key] = state;
  var ui = {};
  var nestedWizard = null;
  var declaredPreferences = window.TravelMateUserProfile && window.TravelMateUserProfile.normalizePreferences
    ? window.TravelMateUserProfile.normalizePreferences(null)
    : { pace: '', activityDensity: '', transport: '', tripStyle: '', interests: [] };
  var learnedPreferences = [];
  var learnedRefreshSequence = 0;
  var declaredReadSequence = 0;
  var latestLearnedRefresh = null;
  function invalidateLearnedPreferences() { learnedRefreshSequence += 1; latestLearnedRefresh = null; learnedPreferences = []; retireLearnedResponses(); }

  function setDeclaredPreferences(value) {
    legacyProfileBinding = null; legacyProfileReady = false;
    if (window.TravelMateUserProfile && window.TravelMateUserProfile.normalizePreferences) {
      declaredPreferences = window.TravelMateUserProfile.normalizePreferences(value);
      legacyProfileReady = true;
    } else {
      var neutral = { pace: '', activityDensity: '', transport: '', tripStyle: '', interests: [] };
      legacyProfileReady = legacyStable(declaredPreferences) === legacyStable(neutral);
    }
    return declaredPreferences;
  }

  function refreshDeclaredPreferences() {
    var generation = lifecycleGeneration, readId = ++declaredReadSequence;
    var service = window.TravelMateCloud, profile = window.TravelMateUserProfile;
    var claim = legacyIdentity();
    function current() { return generation === lifecycleGeneration && readId === declaredReadSequence &&
      service === window.TravelMateCloud && profile === window.TravelMateUserProfile && legacySameOwner(claim, legacyIdentity()); }
    if (!service || typeof service.getSession !== 'function') return Promise.resolve(declaredPreferences);
    return service.getSession().then(function (session) {
      if (!current()) return declaredPreferences;
      var user = session && session.user;
      if (String(user && user.id || '') !== claim.owner) { legacyProfileBinding = null; return declaredPreferences; }
      setDeclaredPreferences(profile && profile.fromUser ? profile.fromUser(user).preferences : null);
      legacyBindProfile(service, session, claim);
      return declaredPreferences;
    }).catch(function () { if (current()) legacyProfileBinding = null; return declaredPreferences; });
  }
  function declaredPreferenceLines(value) {
    var preferences = value || declaredPreferences;
    var helper = window.TravelMateUserProfile;
    if (!helper || typeof helper.preferenceSummary !== 'function') return [];
    return helper.preferenceSummary(preferences).items.map(function (item) { return item.label + ': ' + item.valueLabel; });
  }

  function learnedPreferenceLines(value) {
    var helper = window.TravelMateUserProfile;
    var labels = helper && helper.preferenceLabels && helper.preferenceLabels.interests || {};
    return (Array.isArray(value) ? value : []).filter(function (item) { return item && item.preferenceKey === 'interests' && item.reviewState === 'confirmed'; }).map(function (item) { return labels[item.value] || ''; }).filter(Boolean).slice(0, 6);
  }

  async function refreshLearnedPreferences(followLatest, refreshProfile) {
    var read = { generation: lifecycleGeneration };
    latestLearnedRefresh = read;
    read.promise = readLearnedPreferences(refreshProfile === true || Boolean(state.context && !legacyContexts.has(state.context)));
    var result = await read.promise;
    while (followLatest === true && latestLearnedRefresh && read !== latestLearnedRefresh &&
        read.generation === latestLearnedRefresh.generation) {
      read = latestLearnedRefresh;
      result = await read.promise;
    }
    return read === latestLearnedRefresh ? result : [];
  }
  async function readLearnedPreferences(publishProfile) {
    var generation = lifecycleGeneration, requestId = ++learnedRefreshSequence,
      profileRead = publishProfile ? ++declaredReadSequence : declaredReadSequence;
    retireLearnedResponses(); learnedPreferences = [];
    var cloud = window.TravelMateCloud, service = window.TravelMateLearnedProfile, helper = window.TravelMateUserProfile;
    var identity = legacyIdentity(), profileReady = false;
    function current() { return generation === lifecycleGeneration && requestId === learnedRefreshSequence &&
      profileRead === declaredReadSequence && cloud === window.TravelMateCloud && service === window.TravelMateLearnedProfile &&
      helper === window.TravelMateUserProfile && legacySameOwner(identity, legacyIdentity()); }
    // Optional personalization must not initialize a client for an otherwise neutral request.
    if (!service && !helper && legacyStable(declaredPreferences) ===
        legacyStable({ pace: '', activityDensity: '', transport: '', tripStyle: '', interests: [] })) return [];
    if (!cloud || typeof cloud.getSession !== 'function') return [];
    try {
      var session = await cloud.getSession(), user = session && session.user;
      if (!current()) return [];
      if (!identity || identity.owner !== lifecycleUserId || String(user && user.id || '') !== identity.owner) { legacyProfileBinding = null; return []; }
      var profile = helper && typeof helper.fromUser === 'function' ? helper.fromUser(user) : { preferences: null };
      if (!current()) return [];
      if (publishProfile) { setDeclaredPreferences(profile.preferences); legacyBindProfile(cloud, session, identity); }
      profileReady = legacyProfileCurrent(identity);
      if (!profileReady || !user || !service || typeof service.confirmedForMate !== 'function' ||
          !profile.preferences || profile.preferences.learningEnabled !== true) return [];
      if (typeof service.sync === 'function') { await service.sync(); if (!current()) return []; }
      var result = await service.confirmedForMate(String(user.id), true);
      if (!current()) return [];
      learnedPreferences = Array.isArray(result) ? result : [];
      return learnedPreferences;
    } catch (error) { if (current()) { learnedPreferences = []; if (!profileReady) legacyProfileBinding = null; } return []; }
  }
  // A learning read may follow its latest replacement; dispatched work cannot regain authority after a revision.
  function retireIntelligence(item, render) {
    if (!item) return;
    item.requestId += 1; item.busy = false; item.pendingSave = false;
    item.stale = true; item.status = 'stale'; item.authority = null;
    if (render !== false && item === state && ui.content) { renderState(); updateBannerState(); }
  }
  function retireLearnedResponses() {
    Object.keys(states).forEach(function (key) {
      var item = states[key];
      if (item.authority && item.authority.learning != null) retireIntelligence(item);
    });
  }
  function existingAuthorityFacts(trip) {
    return legacyStable([String(trip.id || ''), String(trip.ownerId || ''), String(trip.version || ''),
      intelligenceFacts(existingContext(trip))]);
  }
  function unpersonalizedContextCurrent(context) {
    if (legacyContexts.has(context) || window.TravelMateUserProfile || window.TravelMateLearnedProfile) return false;
    var neutral = legacyStable({ pace: '', activityDensity: '', transport: '', tripStyle: '', interests: [] });
    return legacyStable(declaredPreferences) === neutral && legacyStable(context.declaredPreferences) === neutral;
  }
  function intelligenceFacts(context) { return legacyFacts(Object.assign({}, context, { declaredPreferences: null })); }
  function captureIntelligenceAuthority(context) {
    var identity = legacyIdentity();
    if (!identity || identity.owner !== lifecycleUserId) return null;
    var existing = context.contextMode === MODE.EXISTING_TRIP, trip = existing && canonicalTrip(context.tripId);
    if (trip && String(trip.id) !== String(context.tripId)) return null;
    return { identity: identity, profile: window.TravelMateUserProfile, learned: window.TravelMateLearnedProfile,
      navo: window.TravelMateNavo, store: window.TravelMateTripStore, learning: null, declared: null,
      facts: intelligenceFacts(context), existing: existing, trip: trip ? existingAuthorityFacts(trip) : null };
  }
  function intelligenceAuthorityCurrent(context, willRefreshLearned) {
    var item = context && states[contextKey(context)];
    if (!item || item.context !== context) return true;
    var claim, identity, current = false;
    try {
      if (willRefreshLearned === true && !item.busy) {
        if (context.contextMode === MODE.EXISTING_TRIP) {
          var fresh = canonicalTrip(context.tripId);
          if (fresh) {
            if (String(fresh.id) !== String(context.tripId)) throw new Error('STALE_TRIP');
            item.canonicalRequired = true; Object.assign(context, existingContext(fresh));
          } else if (item.canonicalRequired) throw new Error('STALE_TRIP');
        }
        item.authority = captureIntelligenceAuthority(context);
      }
      claim = item.authority; identity = legacyIdentity();
      current = Boolean(claim && identity && identity.owner === lifecycleUserId && legacySameOwner(claim.identity, identity) &&
        claim.identity.route === identity.route && claim.profile === window.TravelMateUserProfile &&
        claim.learned === window.TravelMateLearnedProfile && claim.navo === window.TravelMateNavo &&
        claim.store === window.TravelMateTripStore && claim.facts === intelligenceFacts(context));
      if (current && claim.existing) {
        var trip = canonicalTrip(context.tripId);
        current = claim.trip == null ? !trip : Boolean(trip && claim.trip === existingAuthorityFacts(trip));
      }
      if (current && claim.learning != null) current = claim.learning === learnedRefreshSequence &&
        claim.declared === legacyStable(declaredPreferences) && claim.declared === legacyStable(context.declaredPreferences);
      if (current && willRefreshLearned !== true && claim.learning == null && item.busy) {
        current = legacyProfileCurrent(identity) || unpersonalizedContextCurrent(context);
        if (current && legacyContexts.has(context)) current = legacyStable(context.declaredPreferences) === legacyStable(declaredPreferences);
        else if (current) context.declaredPreferences = legacyData(declaredPreferences, [], 0);
        if (current) { claim.declared = legacyStable(declaredPreferences); claim.learning = learnedRefreshSequence; }
      }
    } catch (error) { current = false; }
    if (!current || item.authority !== claim || item.context !== context ||
        !legacySameOwner(identity, legacyIdentity())) { retireIntelligence(item, !legacyContexts.has(context)); return false; }
    return true;
  }
  function contextKey(context) { return context.contextMode + ':' + (context.tripId || context.sessionId || 'general'); }
  function wizardDraftSnapshot() {
    var owner = window.TravelMateWizardDraft;
    if (!owner || typeof owner.current !== 'function') return null;
    try { return owner.current(); }
    catch (error) { return { active: false }; }
  }
  function wizardDraftCurrent(context) {
    if (!context || context.contextMode !== MODE.NEW_TRIP) return true;
    var live = wizardDraftSnapshot();
    if (!live) return true; // Existing non-Wizard callers retain their established behavior.
    var selection = window.TravelMateWizardDraft?.tripPreferences?.();
    return live.active === true && String(context.draftOwnerId || '') === String(live.ownerId || '') &&
      context.draftGeneration === live.generation && context.draftRevision === live.revision &&
      (selection ? context.selectionRevision === selection.selectionRevision : context.selectionRevision == null);
  }
  function newResponseId() {
    responseSequence += 1;
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return 'navo-intelligence-' + window.crypto.randomUUID();
    return 'navo-intelligence-' + Date.now().toString(36) + '-' + responseSequence.toString(36);
  }
  function invalidateInFlightContext(item) {
    if (!item || !item.busy && !item.recommendation && !item.pendingSave) return;
    // A settled response from the old context must not retain busy or become current.
    item.requestId += 1;
    item.busy = false;
    item.pendingSave = false;
    item.stale = true;
    item.status = 'stale'; item.authority = null;
  }
  function bindContext(context) {
    var key = contextKey(context);
    if (state && state.key !== key) invalidateInFlightContext(state);
    if (!states[key]) states[key] = emptyState(key);
    var next = states[key];
    if (next.busy && next.context && next.context !== context) invalidateInFlightContext(next);
    state = next;
    state.context = context;
    return state;
  }

  function clean(value, limit) { return String(value == null ? '' : value).trim().slice(0, limit || 200); }
  function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }
  function daysBetween(start, end) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return 0;
    return Math.max(0, Math.round((new Date(end + 'T12:00:00') - new Date(start + 'T12:00:00')) / 86400000));
  }
  function supportedType(value) { return Object.prototype.hasOwnProperty.call(TYPE_META, value) ? value : ''; }
  function normalizeItinerary(items) {
    return Array.isArray(items) ? items.slice(0, 40).map(function (item) { return { date: clean(item.date, 10) || null, time: clean(item.time, 5) || null, title: clean(item.title || item.name, 160), category: clean(item.category, 60), duration: Number(item.duration || 0) || null, done: Boolean(item.done) }; }).filter(function (item) { return item.title; }) : [];
  }
  function normalizePlaces(items) {
    return Array.isArray(items) ? items.slice(0, 30).map(function (item) { return { name: clean(item.name || item.title, 160), category: clean(item.category, 60), date: clean(item.date, 10) || null, time: clean(item.time, 5) || null }; }).filter(function (item) { return item.name; }) : [];
  }
  function normalizeLodging(value) {
    var items = Array.isArray(value) ? value : value ? [value] : [];
    var result = items.slice(0, 3).map(function (item) { return { name: clean(item.name || item.title, 160), area: clean(item.area || item.address || item.locationName, 180), date: clean(item.date, 10) || null }; }).filter(function (item) { return item.name || item.area; });
    return result.length ? result : null;
  }
  function normalizeTransport(value) {
    if (!value || typeof value !== 'object') return null;
    var result = { mode: clean(value.mode || value.type, 60), origin: clean(value.origin || value.from, 120), destination: clean(value.destination || value.to, 120), carrier: clean(value.carrier || value.provider, 100), date: clean(value.date, 10) || null, time: clean(value.time, 5) || null };
    return Object.keys(result).some(function (key) { return result[key]; }) ? result : null;
  }
  function normalizeContext(input, mode) {
    input = input || {};
    var startDate = clean(input.startDate || input.start, 10);
    var endDate = clean(input.endDate || input.end, 10);
    var budget = Number(input.budget);
    var unlimited = input.budgetUnlimited === true;
    var specified = !unlimited && (input.budgetSpecified === true ||
      input.budgetSpecified == null && input.budget !== null && input.budget !== '');
    return {
      contextMode: mode || MODE.NEW_TRIP,
      draftOwnerId: mode === MODE.NEW_TRIP ? clean(input.draftOwnerId, 100) : null,
      draftGeneration: mode === MODE.NEW_TRIP ? input.draftGeneration : null,
      draftRevision: mode === MODE.NEW_TRIP ? input.draftRevision : null,
      selectionRevision: mode === MODE.NEW_TRIP ? input.selectionRevision : null,
      tripId: clean(input.tripId || input.id, 100) || null,
      sessionId: clean(input.sessionId, 100) || null,
      destination: clean(input.destination || input.city, 120),
      country: clean(input.country, 120),
      startDate: startDate || null,
      endDate: endDate || null,
      durationDays: Number(input.durationDays || input.days || daysBetween(startDate, endDate)) || null,
      budget: specified && Number.isFinite(budget) && budget >= 0 ? budget : null,
      budgetSpecified: specified && Number.isFinite(budget) && budget >= 0,
      budgetUnlimited: unlimited,
      currency: clean(input.currency, 12) || 'EUR',
      tripType: supportedType(clean(input.tripType || input.type, 40)) || null,
      preferences: Array.isArray(input.preferences) ? input.preferences.map(function (item) { return clean(item, 80); }).filter(Boolean).slice(0, 13) : [],
      companion: clean(input.companion, 40), style: clean(input.style, 40), pace: clean(input.pace, 40),
      declaredPreferences: input.declaredPreferences && typeof input.declaredPreferences === 'object'
        ? (window.TravelMateUserProfile && window.TravelMateUserProfile.normalizePreferences
          ? window.TravelMateUserProfile.normalizePreferences(input.declaredPreferences)
          : input.declaredPreferences)
        : declaredPreferences,
      learnedPreferences: Array.isArray(input.learnedPreferences) ? input.learnedPreferences.slice(0, 6) : learnedPreferences.slice(0, 6),
      itineraryContext: normalizeItinerary(input.itineraryContext || input.activities),
      savedPlacesContext: normalizePlaces(input.savedPlacesContext || input.savedPlaces),
      lodgingContext: normalizeLodging(input.lodgingContext),
      transportContext: normalizeTransport(input.transportContext)
    };
  }

  // Public NEW_TRIP data is validated by value; only private admitted snapshots own operations.
  var legacyContexts = new WeakMap();
  var legacyProfileBinding = null, legacyProfileReady = false;
  function legacySameOwner(a, b) {
    return Boolean(a && b && a.cloud === b.cloud && a.owner === b.owner && a.local === b.local &&
      a.generation === b.generation && a.lifecycle === b.lifecycle);
  }
  function legacyProfileCurrent(identity) {
    return Boolean(legacyProfileReady && identity && identity.owner === lifecycleUserId && legacyProfileBinding &&
      legacySameOwner(identity, legacyProfileBinding.identity) &&
      legacyStable(declaredPreferences) === legacyProfileBinding.facts);
  }
  function legacyBindProfile(service, session, claim) {
    var live = legacyIdentity(), owner = session && session.user && session.user.id || '';
    legacyProfileBinding = null;
    if (legacyProfileReady && live && service === live.cloud && owner === live.owner && live.owner === lifecycleUserId && legacySameOwner(live, claim)) {
      legacyProfileBinding = { identity: live, facts: legacyStable(declaredPreferences) };
    }
  }
  function legacyResetProfile(owner) {
    var live = legacyIdentity();
    legacyProfileBinding = legacyProfileReady && live && live.owner === owner && owner === lifecycleUserId
      ? { identity: live, facts: legacyStable(declaredPreferences) } : null;
  }

  function legacyStable(value) {
    if (Array.isArray(value)) return '[' + value.map(legacyStable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).filter(function (key) {
      return value[key] !== undefined;
    }).sort().map(function (key) { return JSON.stringify(key) + ':' + legacyStable(value[key]); }).join(',') + '}';
    return JSON.stringify(value);
  }
  function legacyData(value, seen, depth) {
    if (value == null || typeof value === 'string' || typeof value === 'boolean' ||
        typeof value === 'number' || value === undefined) return value;
    if (typeof value !== 'object' || depth > 12 || seen.indexOf(value) >= 0) throw new Error('INVALID_CONTEXT');
    var proto = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && proto !== null && Object.getPrototypeOf(proto) !== null) throw new Error('INVALID_CONTEXT');
    if (Object.getOwnPropertySymbols(value).length) throw new Error('INVALID_CONTEXT');
    var descriptors = Object.getOwnPropertyDescriptors(value), result = Array.isArray(value) ? [] : Object.create(null);
    if (Array.isArray(value) && (Object.keys(descriptors).length !== value.length + 1 ||
        Object.keys(descriptors).some(function (key) {
          return key !== 'length' && (!/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= value.length);
        }))) throw new Error('INVALID_ARRAY');
    seen.push(value);
    Object.keys(descriptors).forEach(function (key) {
      if (Array.isArray(value) && key === 'length') return;
      var field = descriptors[key];
      if (!Object.prototype.hasOwnProperty.call(field, 'value') ||
          /^(?:__proto__|prototype|constructor|toJSON|documents?|documentContents?|receiptText|vault|credentials?|passwords?|privateNotes?|rawGps|gpsHistory|aiNotes)$/i.test(key)) throw new Error('INVALID_CONTEXT');
      result[key] = legacyData(field.value, seen, depth + 1);
    });
    seen.pop(); return result;
  }
  function legacyText(value, limit) {
    if (value == null) return '';
    if (typeof value !== 'string' || value.trim().length > limit) throw new Error('INVALID_TEXT');
    return value.trim();
  }
  function legacyNumber(value) {
    if (typeof value === 'string') {
      value = value.trim();
      if (!value) return null;
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) throw new Error('INVALID_NUMBER');
      value = Number(value);
    }
    if (value == null) return null;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('INVALID_NUMBER');
    return value;
  }
  function legacyDate(value) {
    value = legacyText(value, 10);
    if (!value) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.slice(0, 4) === '0000') throw new Error('INVALID_DATE');
    var date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('INVALID_DATE');
    return value;
  }
  function legacyAlias(data, first, second, read) {
    var a = read(data[first]), b = read(data[second]);
    if (a != null && a !== '' && b != null && b !== '' && legacyStable(a) !== legacyStable(b)) throw new Error('AMBIGUOUS_CONTEXT');
    return a != null && a !== '' ? a : b;
  }
  function legacyCollection(value, kind) {
    if (value == null) return kind === 'transport' ? null : [];
    var items = kind === 'transport' ? [value] : kind === 'lodging' && !Array.isArray(value) ? [value] : value;
    var max = kind === 'itinerary' ? 40 : kind === 'places' ? 30 : kind === 'lodging' ? 3 : 1;
    if (!Array.isArray(items) || items.length > max) throw new Error('INVALID_COLLECTION');
    items.forEach(function (item) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('INVALID_ITEM');
      var title = legacyAlias(item, 'title', 'name', function (v) { return legacyText(v, 160); });
      if ((kind === 'itinerary' || kind === 'places') && !title) throw new Error('INVALID_ITEM');
      ['name','title'].forEach(function (key) { legacyText(item[key], 160); });
      ['category','mode','type'].forEach(function (key) { legacyText(item[key], 60); });
      ['origin','from','destination','to'].forEach(function (key) { legacyText(item[key], 120); });
      ['carrier','provider'].forEach(function (key) { legacyText(item[key], 100); });
      ['area','address','locationName'].forEach(function (key) { legacyText(item[key], 180); });
      legacyDate(item.date);
      var time = legacyText(item.time, 5);
      if (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('INVALID_TIME');
      if (item.duration != null) legacyNumber(item.duration);
      if (item.done != null && typeof item.done !== 'boolean') throw new Error('INVALID_ITEM');
      if (kind === 'transport') {
        [['mode','type',60],['origin','from',120],['destination','to',120],['carrier','provider',100]].forEach(function (pair) {
          legacyAlias(item, pair[0], pair[1], function (v) { return legacyText(v, pair[2]); });
        });
      }
    });
    return kind === 'transport' ? value : items;
  }
  function legacyProfileValid(profile, helper) {
    var own = Object.prototype.hasOwnProperty;
    function scalar(value, choices, limit) {
      if (typeof value !== 'string') return false;
      var text = legacyText(value, limit).replace(/\s+/g, ' ');
      return !text || !choices || (Array.isArray(choices) ? choices.indexOf(text) >= 0 : own.call(choices, text));
    }
    function list(value, choices, limit, exclusions) {
      return Array.isArray(value) && value.length <= limit && value.every(function (entry) {
        if (typeof entry !== 'string') return false;
        var text = legacyText(entry, 80).replace(/\s+/g, ' ');
        return exclusions ? /^[a-z][a-z0-9_-]{0,39}$/.test(text) : Boolean(text) && scalar(entry, choices, 80);
      });
    }
    var options = helper && helper.preferenceOptions;
    if (['pace','activityDensity','transport','tripStyle'].some(function (key) {
      return own.call(profile, key) && !scalar(profile[key], options && options[key], 40);
    })) return false;
    if (own.call(profile, 'interests') && !list(profile.interests, options && options.interests, 13)) return false;
    if (own.call(profile, 'learningEnabled') && typeof profile.learningEnabled !== 'boolean') return false;
    if (own.call(profile, 'profile2')) {
      var value = profile.profile2, groups = helper && helper.travelerGroups;
      if (!value || typeof value !== 'object' || Array.isArray(value) || !groups) return false;
      if (Object.keys(groups).some(function (key) {
        if (!own.call(value, key)) return false;
        var group = groups[key];
        return group.multi ? !list(value[key], group.options, 32, key === 'exclusions') : !scalar(value[key], group.options, 40);
      })) return false;
    }
    return true;
  }
  function legacyValidated(input, normalized) {
    try {
      var data = legacyData(input, [], 0);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      if (normalized && (data.contextMode !== MODE.NEW_TRIP || !Object.prototype.hasOwnProperty.call(data, 'destination') ||
          !Object.prototype.hasOwnProperty.call(data, 'tripType'))) return null;
      if (data.contextMode != null && data.contextMode !== MODE.NEW_TRIP) return null;
      function text120(v) { return legacyText(v, 120); }
      var destination = legacyAlias(data, 'destination', 'city', text120);
      var type = legacyAlias(data, 'tripType', 'type', function (v) { return legacyText(v, 40); });
      if (!destination || !supportedType(type)) return null;
      var start = legacyAlias(data, 'startDate', 'start', legacyDate), end = legacyAlias(data, 'endDate', 'end', legacyDate);
      if (!!start !== !!end || start && end < start) return null;
      var duration = legacyAlias(data, 'durationDays', 'days', legacyNumber);
      if (duration != null && !Number.isInteger(duration)) return null;
      var elapsed = start ? Math.round((new Date(end + 'T00:00:00Z') - new Date(start + 'T00:00:00Z')) / 86400000) : 0;
      if (duration && start && duration !== elapsed) return null;
      var budget = legacyNumber(data.budget), unlimited = data.budgetUnlimited === true;
      ['budgetSpecified','budgetUnlimited'].forEach(function (key) {
        if (data[key] != null && typeof data[key] !== 'boolean') throw new Error('INVALID_BUDGET');
      });
      if (unlimited && (budget != null || data.budgetSpecified === true) ||
          data.budgetSpecified === false && budget != null ||
          data.budgetSpecified === true && budget == null) return null;
      var currency = legacyText(data.currency, 12) || 'EUR';
      if (!/^[a-z]{3}$/i.test(currency)) return null;
      var id = legacyAlias(data, 'tripId', 'id', function (v) { return legacyText(v, 100); });
      if (id) return null;
      var preferences = data.preferences == null ? [] : data.preferences;
      if (!Array.isArray(preferences) || preferences.length > 13) return null;
      preferences = preferences.map(function (v) { if (typeof v !== 'string') throw new Error('INVALID_PREFERENCE'); return legacyText(v, 80); });
      var profile = data.declaredPreferences;
      if (profile != null) {
        if (typeof profile !== 'object' || Array.isArray(profile)) return null;
        var helper = window.TravelMateUserProfile;
        if (!legacyProfileValid(profile, helper)) return null;
        if (helper && typeof helper.normalizePreferences === 'function') profile = helper.normalizePreferences(profile);
        if (legacyStable(profile) !== legacyStable(declaredPreferences)) return null;
      }
      var learned = data.learnedPreferences;
      if (learned != null) {
        if (!Array.isArray(learned) || learned.length > 6) return null;
        learned.forEach(function (item) {
          if (!item || typeof item !== 'object' || Array.isArray(item) ||
              item.reviewState !== 'confirmed' || !legacyText(item.preferenceKey, 80) || !legacyText(item.value, 80) ||
              item.sourceScope != null && item.sourceScope !== 'cross_trip' || item.deleted === true || item.deletedAt != null && item.deletedAt !== '' ||
              item.deletePending === true || item.evidenceActive === false) throw new Error('INVALID_PROFILE');
          ['deleted','deletePending','evidenceActive'].forEach(function (key) {
            if (item[key] != null && typeof item[key] !== 'boolean') throw new Error('INVALID_PROFILE');
          });
          ['ownerId','userId','user_id'].forEach(function (key) {
            if (item[key] == null) return;
            var identity = legacyIdentity();
            if (!identity || !identity.owner || typeof item[key] !== 'string' || item[key] !== identity.owner) throw new Error('INVALID_PROFILE_OWNER');
          });
        });
      }
      function collectionAlias(a, b, kind) {
        if (data[a] != null && data[b] != null && legacyStable(data[a]) !== legacyStable(data[b])) throw new Error('AMBIGUOUS_CONTEXT');
        return legacyCollection(data[a] == null ? data[b] : data[a], kind);
      }
      var raw = {
        destination: destination, country: text120(data.country), startDate: start, endDate: end,
        durationDays: duration || elapsed || null, budget: budget,
        budgetSpecified: !unlimited && budget != null, budgetUnlimited: unlimited, currency: currency.toUpperCase(),
        tripType: type, sessionId: legacyText(data.sessionId, 100),
        draftOwnerId: legacyText(data.draftOwnerId, 100), draftGeneration: data.draftGeneration,
        draftRevision: data.draftRevision, selectionRevision: data.selectionRevision,
        preferences: preferences, companion: legacyText(data.companion, 40), style: legacyText(data.style, 40), pace: legacyText(data.pace, 40),
        declaredPreferences: declaredPreferences, learnedPreferences: normalized ? [] : learned || [],
        itineraryContext: collectionAlias('itineraryContext', 'activities', 'itinerary'),
        savedPlacesContext: collectionAlias('savedPlacesContext', 'savedPlaces', 'places'),
        lodgingContext: legacyCollection(data.lodgingContext, 'lodging'),
        transportContext: legacyCollection(data.transportContext, 'transport')
      };
      ['draftGeneration','draftRevision','selectionRevision'].forEach(function (key) {
        if (raw[key] != null && (!Number.isInteger(raw[key]) || raw[key] < 0)) throw new Error('INVALID_PROVENANCE');
      });
      var context = normalizeContext(raw, MODE.NEW_TRIP);
      context.declaredPreferences = legacyData(context.declaredPreferences, [], 0);
      if (context.draftOwnerId || context.draftGeneration != null || context.draftRevision != null || context.selectionRevision != null) {
        if (!document.querySelector('[data-destination-form]') || !liveContextCurrent(context, true)) return null;
      }
      return context;
    } catch (error) { return null; }
  }
  function publicNormalizeContext(input, mode) {
    if (mode === MODE.EXISTING_TRIP) return normalizeContext(input, mode);
    if (mode != null && mode !== '' && mode !== MODE.NEW_TRIP) return null;
    if (!legacyProfileCurrent(legacyIdentity())) return null;
    return legacyValidated(input, false);
  }
  function legacyWizardActive() {
    var owner = window.TravelMateWizardDraft;
    if (!owner) return false;
    try {
      if (typeof owner.current !== 'function') return true;
      var draft = owner.current();
      return !draft || typeof draft.active !== 'boolean' || draft.active;
    } catch (error) { return true; }
  }
  function legacyIdentity() {
    try {
      var cloud = window.TravelMateCloud;
      if (!cloud || typeof cloud.currentUserId !== 'function') return null;
      var owner = cloud.currentUserId(), local = localStorage.getItem('travelmate-active-user');
      if (owner != null && typeof owner !== 'string' || local != null && typeof local !== 'string') return null;
      owner = owner || ''; local = local || '';
      if (owner && local && owner !== local) return null;
      return { cloud: cloud, owner: owner, local: local,
        generation: typeof cloud.currentIdentityGeneration === 'function' ? cloud.currentIdentityGeneration() : null,
        lifecycle: lifecycleGeneration, route: String(location.href || location.pathname || '') + '|' + String(location.search || '') };
    } catch (error) { return null; }
  }
  function legacyFacts(context) { return fingerprint(Object.assign({}, context, { learnedPreferences: [] })); }
  function legacyContextCurrent(context, willRefreshLearned) {
    var lease = context && legacyContexts.get(context);
    if (!lease || lease.retired) return false;
    var live = legacyIdentity();
    if (!live || !legacyProfileCurrent(live) || document.querySelector('[data-destination-form]') || legacyWizardActive() ||
        live.cloud !== lease.identity.cloud || live.owner !== lease.identity.owner || live.local !== lease.identity.local ||
        live.generation !== lease.identity.generation || live.lifecycle !== lease.identity.lifecycle || live.route !== lease.identity.route ||
        legacyFacts(context) !== lease.facts || legacyStable(context.declaredPreferences) !== legacyStable(declaredPreferences) ||
        willRefreshLearned !== true && lease.learning != null && lease.learning !== learnedRefreshSequence) {
      lease.retired = true; return false;
    }
    return true;
  }
  function legacyOperationCurrent(context, willRefreshLearned) {
    return !legacyContexts.has(context) || legacyContextCurrent(context, willRefreshLearned);
  }
  function retireLegacy(item) {
    var lease = item && item.context && legacyContexts.get(item.context);
    if (!lease) return;
    lease.retired = true; item.requestId += 1; item.busy = false;
    item.pendingSave = false; item.stale = true; item.recommendation = null; item.responseData = null;
  }
  function publicOpen(context) {
    try {
      if (!context || typeof context !== 'object') return;
      var mode = Object.getOwnPropertyDescriptor(context, 'contextMode');
      if (!mode || !Object.prototype.hasOwnProperty.call(mode, 'value')) return;
      if (mode.value === MODE.EXISTING_TRIP) {
        var id = Object.getOwnPropertyDescriptor(context, 'tripId')?.value;
        var trip = typeof id === 'string' && id ? canonicalTrip(id) : null;
        if (trip) openSheet(existingContext(trip));
        return;
      }
      if (mode.value !== MODE.NEW_TRIP) return;
      // A live form keeps its existing draft/fingerprint authority and normalization.
      if (document.querySelector('[data-destination-form]')) {
        var formCopy = legacyData(context, [], 0);
        if (liveContextCurrent(formCopy, true)) openSheet(formCopy);
        return;
      }
      var next = legacyValidated(context, true);
      if (!next) return;
      if (legacyWizardActive() || next.draftOwnerId || next.draftGeneration != null ||
          next.draftRevision != null || next.selectionRevision != null) return;
      var identity = legacyIdentity();
      if (!legacyProfileCurrent(identity) || !window.TravelMateNavo || typeof window.TravelMateNavo.request !== 'function' ||
          !ui.backdrop || !ui.sheet || !ui.title || !ui.context) return;
      var prior = states[contextKey(next)], lease = prior && prior.context && legacyContexts.get(prior.context);
      if (lease && legacyContextCurrent(prior.context, prior.busy) && legacyFacts(next) === lease.facts) {
        openSheet(prior.context); return;
      }
      retireLegacy(state);
      if (prior !== state) retireLegacy(prior);
      states[contextKey(next)] = emptyState(contextKey(next));
      legacyContexts.set(next, { identity: identity, facts: legacyFacts(next), learning: null, retired: false });
      openSheet(next);
    } catch (error) { return; }
  }
  function legacyTargetData(trip) {
      if (!trip || typeof trip !== 'object' || Array.isArray(trip) || Object.getOwnPropertySymbols(trip).length) throw new Error('INVALID_TARGET');
      var proto = Object.getPrototypeOf(trip), fields = Object.getOwnPropertyDescriptors(trip);
      if (proto !== null && Object.getPrototypeOf(proto) !== null ||
          Object.keys(fields).some(function (key) { return !Object.prototype.hasOwnProperty.call(fields[key], 'value'); })) throw new Error('INVALID_TARGET');
      var projection = Object.create(null);
      ['id','ownerId','city','country','start','end','interests','preferences','type','budget','currency',
        'budgetCurrency','budgetFx','budgetSpecified','budgetUnlimited','companion','style','pace'].forEach(function (key) {
        var field = fields[key];
        if (!field) {
          if (proto && Object.getOwnPropertyDescriptor(proto, key)) throw new Error('INVALID_TARGET');
          return;
        }
        if (!Object.prototype.hasOwnProperty.call(field, 'value')) throw new Error('INVALID_TARGET');
        projection[key] = field.value;
      });
      return legacyData(projection, [], 0);
  }
  function legacyAttachmentCurrent(trip, context) {
    if (!legacyContexts.has(context)) return true;
    try {
      var data = legacyTargetData(trip), lease = legacyContexts.get(context);
      if (!data || typeof data !== 'object' || Array.isArray(data) || !lease.identity.owner ||
          !legacyText(data.id, 100) || legacyText(data.ownerId, 100) !== lease.identity.owner ||
          !legacyText(data.city, 120) || !legacyText(data.country, 120) ||
          data.city !== context.destination || data.country !== context.country ||
          !legacyDate(data.start) || !legacyDate(data.end) || data.end < data.start ||
          data.start !== context.startDate || data.end !== context.endDate) return false;
      if (data.type != null && supportedType(data.type) !== context.tripType) return false;
      var interests = data.interests == null ? [] : data.interests;
      if (data.preferences != null && legacyStable(data.preferences) !== legacyStable(interests)) return false;
      if (legacyStable(interests) !== legacyStable(context.preferences)) return false;
      var amount = legacyNumber(data.budget), currency = legacyText(data.currency, 12).toUpperCase(),
        budgetCurrency = legacyText(data.budgetCurrency, 12).toUpperCase(), fx = data.budgetFx;
      if (currency && !/^[A-Z]{3}$/.test(currency) || budgetCurrency && !/^[A-Z]{3}$/.test(budgetCurrency)) return false;
      var specified = data.budgetSpecified == null ? amount != null : data.budgetSpecified;
      var unlimited = data.budgetUnlimited === true;
      if (data.budgetSpecified != null && typeof data.budgetSpecified !== 'boolean' ||
          data.budgetUnlimited != null && typeof data.budgetUnlimited !== 'boolean' ||
          unlimited && (amount != null || specified) || !specified && amount != null || specified && amount == null) return false;
      if (fx != null) {
        if (typeof fx !== 'object' || Array.isArray(fx) || fx.stale === true || fx.storedCurrency !== 'EUR' ||
            ['EUR','ILS','USD'].indexOf(fx.enteredCurrency) < 0 || !specified ||
            typeof fx.enteredAmount !== 'number' || !Number.isFinite(fx.enteredAmount) || fx.enteredAmount < 0 ||
            typeof fx.eurToEnteredCurrencyRate !== 'number' || !Number.isFinite(fx.eurToEnteredCurrencyRate) || fx.eurToEnteredCurrencyRate <= 0 ||
            typeof data.budget !== 'number' || amount !== fx.enteredAmount / fx.eurToEnteredCurrencyRate ||
            budgetCurrency && budgetCurrency !== fx.enteredCurrency) return false;
        amount = fx.enteredAmount; currency = fx.enteredCurrency;
      } else {
        if (currency && budgetCurrency && currency !== budgetCurrency) return false;
        currency = budgetCurrency || currency || 'EUR';
      }
      if (!/^[a-z]{3}$/i.test(currency) || specified !== context.budgetSpecified || unlimited !== context.budgetUnlimited ||
          amount !== context.budget || currency.toUpperCase() !== context.currency) return false;
      return true;
    } catch (error) { return false; }
  }

  function fingerprint(context) {
    return JSON.stringify([context.contextMode, context.tripId, context.draftOwnerId, context.draftGeneration, context.draftRevision, context.selectionRevision, context.destination, context.country, context.startDate, context.endDate, context.durationDays, context.budget, context.budgetSpecified, context.budgetUnlimited, context.currency, context.tripType, context.preferences, context.companion, context.style, context.pace, context.declaredPreferences, context.learnedPreferences, context.itineraryContext, context.savedPlacesContext, context.lodgingContext, context.transportContext]);
  }
  function monthLabel(date) {
    if (!date) return '';
    try { return new Intl.DateTimeFormat('he-IL', { month: 'long' }).format(new Date(date + 'T12:00:00')); } catch (error) { return ''; }
  }
  function contextSummary(context) {
    return [context.tripType, context.durationDays ? context.durationDays + ' ימים' : '', monthLabel(context.startDate)].filter(Boolean).join(' · ');
  }
  function sanitizeRecommendationBody(value) {
    return String(value == null ? '' : value)
      .replace(/\u0000/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\t ]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  function recommendationFor(context, body, generatedAt) {
    return {
      title: clean(context.destination, 120) + ' — המלצות Mate',
      subtitle: contextSummary(context),
      body: sanitizeRecommendationBody(body),
      generatedAt: generatedAt || new Date().toISOString(),
      type: 'navo-recommendation'
    };
  }
  function updateBannerState() {
    if (!ui.bannerState) return;
    var labels = { 'new': 'חדש', saved: 'נשמר במסמכים', stale: 'דורש רענון' };
    ui.bannerState.textContent = labels[state.status] || labels.new;
    ui.bannerState.dataset.state = state.status;
  }
  function promptFor(context) {
    var typeInstruction = TYPE_META[context.tripType] ? TYPE_META[context.tripType].prompt : '';
    if (context.contextMode === MODE.EXISTING_TRIP) {
      return [
        'פעל כMate, יועץ הנסיעות של TravelMate. החזר המלצות תמציתיות בעברית בלבד.',
        'זהו טיול קיים. הערך ושפר את התכנון השמור; אל תתנהג כאילו התכנון מתחיל מאפס.',
        'יעד: ' + context.destination + (context.country ? ', ' + context.country : '') + '.',
        context.tripType ? 'סוג טיול: ' + context.tripType + '. ' + typeInstruction : '',
        context.startDate && context.endDate ? 'תאריכים: ' + context.startDate + ' עד ' + context.endDate + '; ' + context.durationDays + ' ימים.' : '',
        context.budget ? 'תקציב משוער: ' + context.budget + ' ' + context.currency + '.' : '',
        declaredPreferenceLines(context.declaredPreferences).length ? 'העדפות אישיות שהמשתמש הצהיר עליהן: ' + declaredPreferenceLines(context.declaredPreferences).join('; ') + '.' : '',
        learnedPreferenceLines(context.learnedPreferences).length ? 'העדפות נלמדות שאישרת במפורש: ' + learnedPreferenceLines(context.learnedPreferences).join(', ') + '.' : '',
        'סדר עדיפויות: החרגות מפורשות של המשתמש קודמות להעדפות המוצהרות הנוכחיות, אחריהן העדפות נלמדות שאושרו ולבסוף ברירות מחדל. אל תציע קטגוריה שהמשתמש החריג. אין לשנות מסלול או תקציב אוטומטית.',
        context.itineraryContext.length ? 'מסלול מתוכנן ומאומת: ' + JSON.stringify(context.itineraryContext) : 'אין מסלול מובנה זמין לבדיקה.',
        context.savedPlacesContext.length ? 'מקומות שכבר נשמרו: ' + JSON.stringify(context.savedPlacesContext) : '',
        context.lodgingContext ? 'לינה קיימת: ' + JSON.stringify(context.lodgingContext) : '',
        context.transportContext ? 'תחבורה קיימת: ' + JSON.stringify(context.transportContext) : '',
        'השתמש בכותרות: הטיול שלך בקצרה; מה מתאים במיוחד לטיול הזה; מה לא לפספס; מה כבר מכוסה במסלול רק אם המבנה המאומת מוכיח זאת; מה אולי חסר; לינה; אוכל ובילוי; התניידות; טיפ לעונה; טיפ של Mate.',
        'אל תוסיף דבר למסלול. אל תמציא מחירים, שעות פתיחה, סגירות, אירועים או מצב תחבורה בזמן אמת.'
      ].filter(Boolean).join('\n');
    }
    return [
      'פעל כMate, יועץ הנסיעות של TravelMate. החזר המלצות תמציתיות בעברית בלבד.',
      'מצב ההקשר: ' + context.contextMode + '.',
      'יעד: ' + context.destination + (context.country ? ', ' + context.country : '') + '.',
      context.tripType ? 'סוג טיול: ' + context.tripType + '. ' + typeInstruction : '',
      context.startDate && context.endDate ? 'תאריכים: ' + context.startDate + ' עד ' + context.endDate + '; ' + context.durationDays + ' ימים.' : '',
      context.budgetUnlimited ? 'תקציב הטיול: ללא הגבלה.' : context.budgetSpecified ? 'תקציב הטיול: ' + context.budget + ' ' + context.currency + '.' : '',
      context.preferences.length ? 'העדפות שהוגדרו לטיול הזה: ' + context.preferences.join(', ') + '.' : '',
      context.companion || context.style || context.pace ? 'הרכב, סגנון וקצב הטיול: ' + [context.companion, context.style, context.pace].filter(Boolean).join(', ') + '.' : '',
      declaredPreferenceLines(context.declaredPreferences).length ? 'העדפות אישיות שהמשתמש הצהיר עליהן: ' + declaredPreferenceLines(context.declaredPreferences).join('; ') + '.' : '',
      learnedPreferenceLines(context.learnedPreferences).length ? 'העדפות נלמדות שאישרת במפורש: ' + learnedPreferenceLines(context.learnedPreferences).join(', ') + '.' : '',
        'סדר עדיפויות: החרגות מפורשות של המשתמש קודמות להעדפות המוצהרות הנוכחיות, אחריהן העדפות נלמדות שאושרו ולבסוף ברירות מחדל. אל תציע קטגוריה שהמשתמש החריג. אין לשנות מסלול או תקציב אוטומטית.',
      'התייחס להעדפות המוצהרות כבחירה ישירה של המשתמש. העדפות נלמדות הן רק פריטים שהמשתמש אישר; במקרה של סתירה, ההעדפה המוצהרת גוברת. אל תשתמש בהן כדי לשנות מסלול, לתזמן, לדרג או לבצע פעולה בלי בקשה מפורשת.',
      'התמקד בהתאמת היעד, 4–6 דברים שלא כדאי לפספס, אזורי לינה, אוכל ובילוי, התניידות, קצב מומלץ, טיפ לעונה וטיפ אישי אחד של Mate.',
      'אל תטען שיש מסלול קיים. אל תמציא מחירים, שעות פתיחה, סגירות, אירועים או מצב תחבורה בזמן אמת. השתמש בכותרות קצרות ורשימות.'
    ].filter(Boolean).join('\n');
  }
  function renderAnswer(answer) {
    var navo = window.TravelMateNavo;
    return navo && navo.formatResponse ? navo.formatResponse(answer) : '<p>' + escapeHtml(answer).replace(/\n/g, '<br>') + '</p>';
  }
  function createSheet() {
    var backdrop = document.createElement('section');
    backdrop.className = 'navo-intelligence-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = '<div class="navo-intelligence-sheet" role="dialog" aria-modal="true" aria-labelledby="navo-intelligence-title"><header><span class="navo-intelligence-icon"><i class="fa-solid fa-compass"></i></span><div><h2 id="navo-intelligence-title">המלצות Mate</h2><p data-navo-context></p></div><button type="button" data-navo-close aria-label="סגירת המלצות Mate"><i class="fa-solid fa-xmark"></i></button></header><div class="navo-intelligence-status" data-navo-stale hidden><i class="fa-solid fa-triangle-exclamation"></i><span>הפרטים השתנו מאז יצירת ההמלצות</span><button type="button" data-navo-refresh>רענן המלצות</button></div><div class="navo-intelligence-content" data-navo-content tabindex="0"></div><footer><button type="button" data-navo-save><i class="fa-solid fa-file-circle-plus"></i> שמור למסמכים</button><button type="button" data-navo-ask><i class="fa-solid fa-comments"></i> שאל את Mate עוד</button></footer></div>';
    document.body.appendChild(backdrop);
    ui.backdrop = backdrop;
    ui.sheet = backdrop.firstElementChild;
    ui.title = backdrop.querySelector('#navo-intelligence-title');
    ui.context = backdrop.querySelector('[data-navo-context]');
    ui.content = backdrop.querySelector('[data-navo-content]');
    ui.stale = backdrop.querySelector('[data-navo-stale]');
    ui.save = backdrop.querySelector('[data-navo-save]');
    backdrop.querySelector('[data-navo-close]').addEventListener('click', closeSheet);
    backdrop.querySelector('[data-navo-refresh]').addEventListener('click', generate);
    ui.save.addEventListener('click', saveResponse);
    backdrop.querySelector('[data-navo-ask]').addEventListener('click', askMore);
    ui.content.addEventListener('click', function (event) { if (event.target.closest('[data-navo-continue]')) continueAnswer(); });
    backdrop.addEventListener('click', function (event) { if (event.target === backdrop) closeSheet(); });
    document.addEventListener('keydown', function (event) {
      if (backdrop.hidden || nestedWizard) return;
      if (event.key === 'Escape') { closeSheet(); return; }
      if (event.key !== 'Tab') return;
      var focusable = Array.from(ui.sheet.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled])')).filter(function (element) { return element.offsetParent !== null; });
      if (!focusable.length) return;
      var first = focusable[0]; var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
  }
  function openSheet(context, trigger) {
    if (!context || !(legacyContexts.has(context) ? legacyContextCurrent(context, true) : wizardDraftCurrent(context))) return;
    if (state.key === contextKey(context) && state.context && state.authority &&
        !liveContextCurrent(state.context, state.busy)) retireIntelligence(state);
    if (context.contextMode === MODE.EXISTING_TRIP && state.key === contextKey(context) && state.busy &&
        legacyFacts(state.context) === legacyFacts(context)) context = state.context;
    if (state.context !== context) retireLegacy(state);
    bindContext(context);
    if (state.recommendation && state.fingerprint !== fingerprint(context)) {
      state.stale = true; state.pendingSave = false;
    }
    state.returnFocus = trigger || document.activeElement;
    ui.title.textContent = context.destination + ' — המלצות Mate';
    ui.context.textContent = contextSummary(context);
    ui.backdrop.hidden = false;
    document.body.classList.add('navo-intelligence-open');
    ui.sheet.querySelector('[data-navo-close]').focus();
    if (!state.recommendation || !state.recommendation.body || state.stale) generate(); else renderState();
  }
  function closeSheet() {
    var restoreFocus = !state.context || state.context.contextMode !== MODE.NEW_TRIP ||
      (legacyContexts.has(state.context) ? legacyContextCurrent(state.context, true) : wizardDraftCurrent(state.context));
    if (nestedWizard) {
      var wizard = nestedWizard;
      nestedWizard = null;
      wizard.keyboard.abort();
      var foreground = document.activeElement?.closest('[aria-modal="true"]');
      restoreFocus = restoreFocus && wizard.dialog.classList.contains('open') &&
        (!foreground || ui.sheet.contains(foreground));
      ui.backdrop.removeAttribute('data-wizard-mate-modal');
      if (wizard.ariaModal === null) wizard.dialog.removeAttribute('aria-modal');
      else wizard.dialog.setAttribute('aria-modal', wizard.ariaModal);
      wizard.background.forEach(function (entry) { entry[0].inert = entry[1]; });
    }
    if (state.busy && legacyContexts.has(state.context)) retireLegacy(state);
    if (state.context && state.context.contextMode === MODE.NEW_TRIP && state.busy) {
      state.requestId += 1;
      state.busy = false; state.pendingSave = false; state.stale = true;
    }
    ui.backdrop.hidden = true;
    document.body.classList.remove('navo-intelligence-open');
    if (ui.backdrop.parentNode !== document.body) document.body.appendChild(ui.backdrop);
    if (restoreFocus && state.returnFocus && state.returnFocus.isConnected) state.returnFocus.focus();
  }
  function closeCurrentDraftSheet() {
    if (ui.backdrop.parentNode === document.body || !state.context ||
        state.context.contextMode !== MODE.NEW_TRIP) return false;
    closeSheet();
    return true;
  }
  function openForCurrentDraft(host) {
    var form = document.querySelector('[data-destination-form]');
    var context = form && formContext(form);
    var owner = window.TravelMateWizardDraft;
    var scoped = owner && typeof owner.tripPreferences === 'function' && owner.tripPreferences();
    if (!context || !scoped || !scoped.selection || scoped.selection.budgetValid !== true ||
        !wizardDraftCurrent(context) || !ui.backdrop.hidden) return false;
    if (host && (!form || !host.contains(form))) return false;
    var trigger = document.activeElement;
    if (host) host.appendChild(ui.backdrop);
    var dialog = host && host.closest('#modal-destination.open');
    if (dialog) {
      var background = [];
      for (var pane = ui.backdrop; pane !== dialog; pane = pane.parentElement) {
        Array.from(pane.parentElement.children).forEach(function (sibling) {
          if (sibling === pane || !(sibling instanceof HTMLElement)) return;
          background.push([sibling, sibling.inert]);
          sibling.inert = true;
        });
      }
      var keyboard = new AbortController();
      nestedWizard = { dialog: dialog, ariaModal: dialog.getAttribute('aria-modal'), background: background, keyboard: keyboard };
      dialog.removeAttribute('aria-modal');
      ui.backdrop.setAttribute('data-wizard-mate-modal', '');
      // Escape must reach the child before the Wizard's document capture handler.
      window.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape' || event.defaultPrevented || !dialog.classList.contains('open')) return;
        var foreground = document.activeElement?.closest('[aria-modal="true"]');
        if (foreground && !ui.sheet.contains(foreground)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeSheet();
      }, { capture: true, signal: keyboard.signal });
    }
    openSheet(context, trigger);
    return true;
  }
  function isOpen() { return !ui.backdrop.hidden; }
  function renderState() {
    ui.stale.hidden = !state.stale;
    var body = state.recommendation && state.recommendation.body || '';
    ui.content.innerHTML = body ? renderAnswer(body) : '<div class="navo-intelligence-empty"><i class="fa-solid fa-compass"></i><p>Mate יכין המלצות מותאמות לפרטי הטיול שבחרת.</p></div>';
    if (body && !state.stale && !state.busy && window.TravelMateNavo && window.TravelMateNavo.responseIncomplete(state.responseData)) {
      ui.content.insertAdjacentHTML('beforeend', '<button type="button" class="navo-intelligence-continue" data-navo-continue><i class="fa-solid fa-forward-step"></i> המשך תשובה</button>');
    }
    ui.save.disabled = !body || state.stale || state.busy ||
      (legacyContexts.has(state.context) && (state.status === 'saved' || state.status === 'unknown'));
    ui.backdrop.querySelector('[data-navo-ask]').disabled = !body || state.stale || state.busy;
  }
  async function generate() {
    if (state.busy || !liveContextCurrent(state.context, true)) return;
    var navo = window.TravelMateNavo;
    if (!navo || !navo.request) { ui.content.innerHTML = '<p class="navo-intelligence-error">Mate עדיין נטען. נסה שוב בעוד רגע.</p>'; return; }
    var activeState = state; var activeContext = activeState.context; var requestId = ++activeState.requestId;
    var legacyOperation = activeContext.contextMode === MODE.NEW_TRIP && legacyContexts.has(activeContext);
    activeState.busy = true; activeState.stale = false; activeState.pendingSave = false; ui.save.disabled = true;
    ui.stale.hidden = true; ui.content.innerHTML = '<div class="navo-intelligence-loading"><i class="fa-solid fa-spinner fa-spin"></i><p>Mate מכין המלצות שמתאימות לטיול שלך…</p></div>';
    try {
      var currentLearned = typeof refreshLearnedPreferences === 'function' ? await refreshLearnedPreferences(true) : (activeContext && activeContext.learnedPreferences || []);
      if (state !== activeState || activeState.requestId !== requestId || activeState.context !== activeContext ||
          !liveContextCurrent(activeContext, true) || (legacyOperation && !legacyOperationCurrent(activeContext, true))) return;
      // The refresh owns this new learned snapshot; compare live draft facts after adopting it.
      activeContext.learnedPreferences = currentLearned.slice(0, 6);
      if (legacyOperation) legacyContexts.get(activeContext).learning = learnedRefreshSequence;
      if (!liveContextCurrent(activeContext)) {
        activeState.recommendation = null; activeState.stale = true; activeState.pendingSave = false; renderState();
        return;
      }
      var contextFingerprint = fingerprint(activeContext);
      activeState.prompt = promptFor(activeContext);
      var result = await navo.request([{ role: 'user', content: activeState.prompt }], activeContext);
      if (state !== activeState || activeState.requestId !== requestId || activeState.context !== activeContext ||
          (legacyOperation && !legacyOperationCurrent(activeContext))) return;
      if (!liveContextCurrent(activeContext) || fingerprint(activeContext) !== contextFingerprint) {
        activeState.recommendation = null; activeState.stale = true; activeState.pendingSave = false; renderState();
        return;
      }
      activeState.recommendation = Object.assign(recommendationFor(activeContext, result.answer),
        {financialContext: result.financialContext === true});
      activeState.responseData = result.data || {}; activeState.responseId = newResponseId(); activeState.fingerprint = contextFingerprint; activeState.status = 'new';
      renderState(); updateBannerState();
    } catch (error) {
      if (state !== activeState || activeState.requestId !== requestId || activeState.context !== activeContext ||
          !liveContextCurrent(activeContext) || (legacyOperation && !legacyOperationCurrent(activeContext))) return;
      activeState.recommendation = null; activeState.stale = true; renderState();
      var message = /NAVO_AUTH_REQUIRED/.test(String(error && error.message)) ? 'כדי לקבל המלצות מMate צריך להתחבר לחשבון TravelMate.' : navo.friendlyError(error);
      ui.content.innerHTML = '<p class="navo-intelligence-error">' + escapeHtml(message) + '</p>';
    } finally {
      if (state === activeState && activeState.requestId === requestId && activeState.context === activeContext &&
          liveContextCurrent(activeContext) && (!legacyOperation || legacyOperationCurrent(activeContext))) {
        activeState.busy = false;
        if (activeState.recommendation && activeState.recommendation.body) renderState();
        ui.save.disabled = !(activeState.recommendation && activeState.recommendation.body) || activeState.stale;
      }
    }
  }
  async function continueAnswer() {
    if (state.busy || state.stale || !state.recommendation || !state.recommendation.body || !liveContextCurrent(state.context)) return;
    var activeState = state; var activeContext = state.context; var responseId = state.responseId;
    var legacyOperation = activeContext.contextMode === MODE.NEW_TRIP && legacyContexts.has(activeContext);
    var contextFingerprint = fingerprint(activeContext); var operationId = ++activeState.requestId;
    var previous = activeState.recommendation;
    var button = ui.content.querySelector('[data-navo-continue]');
    state.busy = true;
    if (button) { button.disabled = true; button.textContent = 'ממשיך…'; }
    var failure = '';
    try {
      var result = await window.TravelMateNavo.continueResponse(previous.body, [{ role: 'user', content: activeState.prompt }],
        activeContext, previous.financialContext);
      if (state !== activeState || activeState.requestId !== operationId || activeState.context !== activeContext ||
          activeState.responseId !== responseId || !liveContextCurrent(activeContext) || fingerprint(activeContext) !== contextFingerprint) return;
      activeState.recommendation = Object.assign(recommendationFor(activeContext, result.answer, previous.generatedAt),
        {financialContext: previous.financialContext || result.financialContext === true});
      activeState.responseData = result.data || {}; activeState.responseId = newResponseId();
      if (legacyOperation) { activeState.status = 'new'; activeState.pendingSave = false; }
    } catch (error) {
      if (state !== activeState || activeState.requestId !== operationId || activeState.context !== activeContext ||
          !liveContextCurrent(activeContext) || (legacyOperation && !legacyOperationCurrent(activeContext))) return;
      var authorizationErrors = ['AI_REQUEST_STALE', 'NAVO_AUTH_REQUIRED'];
      if (previous.financialContext && (authorizationErrors.includes(error?.code) || authorizationErrors.includes(error?.message))) {
        activeState.recommendation = null; activeState.responseData = null; activeState.pendingSave = false; activeState.stale = true;
      }
      failure = window.TravelMateNavo.friendlyError(error);
    } finally {
      if (state === activeState && activeState.requestId === operationId && activeState.context === activeContext &&
          liveContextCurrent(activeContext) && (!legacyOperation || legacyOperationCurrent(activeContext))) {
        state.busy = false;
        if (!liveContextCurrent(state.context)) {
          state.recommendation = null; state.pendingSave = false; state.stale = true;
        }
        renderState();
        if (failure && !state.stale) ui.content.insertAdjacentHTML('beforeend', '<p class="navo-intelligence-error">' + escapeHtml(failure) + '</p>');
      }
    }
  }
  function noteMetadata(context, recommendation, responseId) {
    return { title: recommendation.title, subtitle: recommendation.subtitle, type: recommendation.type, destination: context.destination, country: context.country, tripId: context.tripId || null, tripType: context.tripType, startDate: context.startDate, endDate: context.endDate, source: 'Mate', generatedAt: recommendation.generatedAt, responseId: responseId || '' };
  }
  function tripAttachmentIdentity(trip) {
    return JSON.stringify([String(trip.id), String(trip.ownerId), String(trip.city), String(trip.country),
      String(trip.start), String(trip.end), trip.interests, trip.companion, trip.style, trip.pace,
      trip.budget, trip.budgetSpecified, trip.budgetUnlimited, trip.budgetCurrency,
      trip.budgetFx && [trip.budgetFx.enteredAmount, trip.budgetFx.enteredCurrency, trip.budgetFx.storedCurrency]]);
  }
  function saveResponse() {
    var recommendation = state.recommendation;
    if (!recommendation || !recommendation.body || state.busy || state.stale ||
        state.status === 'unknown' || state.status === 'saved' || !liveContextCurrent(state.context)) return;
    if (state.context.tripId) {
      var attemptState = state, attemptContext = state.context, attemptGeneration = lifecycleGeneration;
      var attemptRequestId = state.requestId, tripId = String(attemptContext.tripId);
      var trip = canonicalTrip(tripId), ownerId = trip && String(trip.ownerId || '');
      var tripContext = trip && fingerprint(existingContext(trip));
      var tripVersion = trip && String(trip.version || '');
      var tripUpdatedAt = trip && String(trip.updatedAt || '');
      if (state !== attemptState || state.context !== attemptContext || state.requestId !== attemptRequestId ||
          state.stale || !liveContextCurrent(attemptContext) || !trip) return;
      // Claim the attempt before invoking an adapter that may reenter Save or have an uncertain effect.
      state.status = 'unknown';
      updateBannerState();
      ui.save.disabled = true;
      var saved = window.TravelMateNavo.saveNoteForTrip(tripId, recommendation.title, recommendation.body, noteMetadata(attemptContext, recommendation, state.responseId));
      function confirmNote(saved) {
        if (saved !== true) return;
        var currentTrip = canonicalTrip(tripId);
        if (state !== attemptState || state.context !== attemptContext || lifecycleGeneration !== attemptGeneration ||
            state.requestId !== attemptRequestId || state.stale || !liveContextCurrent(attemptContext) ||
            !trip || !currentTrip || !ownerId || String(currentTrip.id) !== tripId ||
            String(currentTrip.ownerId || '') !== ownerId ||
            fingerprint(existingContext(currentTrip)) !== tripContext ||
            String(currentTrip.version || '') !== tripVersion) return;
        // The real synchronous save changes updatedAt. Only accept that mutation when
        // the saved note can be identified in the same local trip projection.
        if (String(currentTrip.updatedAt || '') !== tripUpdatedAt &&
            !(Array.isArray(currentTrip.aiNotes) && currentTrip.aiNotes.some(function (note) {
              return String(note.responseId || '') === String(state.responseId || '') &&
                note.question === recommendation.title && note.answer === recommendation.body;
            }))) return;
        state.status = 'saved'; updateBannerState();
        ui.save.innerHTML = '<i class="fa-solid fa-check"></i> נשמר במסמכי הטיול';
      }
      if (saved && typeof saved.then === 'function') {
        saved.then(confirmNote, function () {
          if (state === attemptState && liveContextCurrent(attemptContext)) updateBannerState();
        });
      } else confirmNote(saved);
      return;
    }
    state.pendingSave = true;
    ui.save.innerHTML = '<i class="fa-solid fa-clock"></i> יישמר לאחר בניית הטיול';
    ui.save.disabled = true;
  }
  function askMore() {
    if (state.busy || state.stale || !state.recommendation || !state.recommendation.body || !liveContextCurrent(state.context)) return;
    closeSheet();
    window.TravelMateNavo.openConversation('המשך את המלצות היעד עבור הטיול הזה. שאל אותי במה להתמקד ואל תחזור על המידע שכבר נתת.', state.context);
  }
  function attachPendingToTrip(trip) {
    var wizardDraft = wizardDraftSnapshot();
    if (!state.pendingSave || state.stale || !state.recommendation || !state.recommendation.body || !trip ||
        !state.context || state.fingerprint !== fingerprint(state.context) ||
        !liveContextCurrent(state.context) || !legacyAttachmentCurrent(trip, state.context) || !legacyContexts.has(state.context) && wizardDraft &&
        String(trip.ownerId || '') !== String(state.context.draftOwnerId || '')) return false;
    if (String(trip.city || '') !== state.context.destination || String(trip.country || '') !== state.context.country ||
        String(trip.start || '') !== String(state.context.startDate || '') ||
        String(trip.end || '') !== String(state.context.endDate || '')) return false;
    if (JSON.stringify(trip.interests || []) !== JSON.stringify(state.context.preferences)) return false;
    if (state.context.companion && trip.companion !== state.context.companion ||
        state.context.style && trip.style !== state.context.style ||
        state.context.pace && trip.pace !== state.context.pace) return false;
    if (!legacyContexts.has(state.context) && window.TravelMateWizardDraft && typeof window.TravelMateWizardDraft.tripPreferences === 'function') {
      if (trip.budgetSpecified !== state.context.budgetSpecified ||
          trip.budgetUnlimited !== state.context.budgetUnlimited) return false;
      if (state.context.budgetSpecified && (!trip.budgetFx ||
          trip.budgetFx.enteredAmount !== state.context.budget ||
          trip.budgetFx.enteredCurrency !== state.context.currency)) return false;
      if (!state.context.budgetSpecified && (trip.budget !== null ||
          trip.budgetCurrency !== state.context.currency)) return false;
    }
    var context = normalizeContext(Object.assign({}, state.context || {},
      legacyContexts.has(state.context) ? legacyTargetData(trip) : trip), MODE.NEW_TRIP);
    context.tripId = String(trip.id);
    var recommendation = recommendationFor(context, state.recommendation.body, state.recommendation.generatedAt);
    var activeState = state; var activeContext = state.context; var responseId = state.responseId;
    var attachmentIdentity = tripAttachmentIdentity(trip);
    var legacyTarget = legacyContexts.has(activeContext) ? legacyStable(legacyTargetData(trip)) : null;
    // Consume the one attempt before calling an adapter that may reenter or have an uncertain effect.
    activeState.pendingSave = false; activeState.status = 'unknown';
    var added;
    try { added = window.TravelMateNavo && window.TravelMateNavo.appendNote(trip, recommendation.title, recommendation.body, noteMetadata(context, recommendation, responseId)); }
    catch (error) { if (state === activeState) activeState.stale = true; throw error; }
    if (state !== activeState || activeState.context !== activeContext || activeState.responseId !== responseId ||
        !liveContextCurrent(activeContext) || !legacyAttachmentCurrent(trip, activeContext)) return false;
    try { if (tripAttachmentIdentity(trip) !== attachmentIdentity ||
        legacyTarget !== null && legacyStable(legacyTargetData(trip)) !== legacyTarget) return false; }
    catch (error) { return false; }
    if (added !== true) { activeState.stale = true; return false; }
    activeState.status = 'saved';
    return true;
  }
  function formContext(form) {
    var draft = wizardDraftSnapshot();
    var owner = window.TravelMateWizardDraft;
    var scoped = owner && typeof owner.tripPreferences === 'function' ? owner.tripPreferences() : null;
    if (scoped && (!draft || draft.active !== true || scoped.ownerId !== draft.ownerId ||
        scoped.generation !== draft.generation || scoped.revision !== draft.revision)) return null;
    var selection = scoped && scoped.selection;
    if (selection && selection.budgetValid !== true) return null;
    return normalizeContext({ sessionId: 'new-trip-' + newTripSessionId + (draft ? ':' + draft.revision : ''),
      draftOwnerId: draft && draft.ownerId, draftGeneration: draft && draft.generation, draftRevision: draft && draft.revision,
      selectionRevision: scoped && scoped.selectionRevision,
      destination: form.elements.city.value, country: form.elements.country.value, startDate: form.elements.start.value, endDate: form.elements.end.value,
      budget: selection ? selection.budget : form.elements.budget.value,
      budgetSpecified: selection ? selection.budgetSpecified : undefined,
      budgetUnlimited: selection ? selection.budgetUnlimited : false,
      currency: selection ? selection.budgetCurrency : 'EUR', tripType: form.elements.type.value,
      preferences: selection ? selection.interests : [], companion: selection && selection.companion,
      style: selection && selection.style, pace: selection && selection.pace,
      declaredPreferences: declaredPreferences }, MODE.NEW_TRIP);
  }
  function liveContextCurrent(context, willRefreshLearned) {
    if (!intelligenceAuthorityCurrent(context, willRefreshLearned)) return false;
    if (context && legacyContexts.has(context)) return legacyContextCurrent(context, willRefreshLearned);
    if (!context || !wizardDraftCurrent(context)) return false;
    if (context.contextMode !== MODE.NEW_TRIP) return true;
    var form = document.querySelector('[data-destination-form]');
    var live = form && formContext(form);
    // Generation refreshes learned preferences before dispatch. All draft facts must already match.
    if (live && willRefreshLearned === true) live.learnedPreferences = context.learnedPreferences;
    return Boolean(live && fingerprint(live) === fingerprint(context));
  }
  function syncNewTrip(form) {
    var context = formContext(form);
    if (!context || !wizardDraftCurrent(context)) { ui.banner.hidden = true; return; }
    var ready = Boolean(context.destination && context.tripType);
    ui.banner.hidden = !ready;
    if (!ready) return;
    bindContext(context);
    ui.banner.querySelector('strong').textContent = 'Mate מכיר את ' + context.destination;
    ui.banner.querySelector('p').textContent = 'מה כדאי לדעת לטיול ' + context.tripType + (context.durationDays ? ' של ' + context.durationDays + ' ימים?' : '?');
    if (state.recommendation && state.fingerprint !== fingerprint(context)) { state.stale = true; state.pendingSave = false; state.status = 'stale'; ui.stale.hidden = false; updateBannerState(); }
    if (!ui.backdrop.hidden && state.stale && !state.busy) renderState();
  }
  function enhanceTripType(form) {
    var select = form.elements.type;
    var supported = Array.from(select.options).map(function (option) { return supportedType(option.value); }).filter(Boolean);
    if (!supported.length) return;
    var field = document.createElement('fieldset'); field.className = 'navo-trip-types'; field.innerHTML = '<legend>סוג הטיול</legend><div></div>';
    var controls = field.querySelector('div');
    supported.forEach(function (type) {
      var button = document.createElement('button'); button.type = 'button'; button.dataset.tripType = type; button.innerHTML = '<i class="fa-solid ' + TYPE_META[type].icon + '"></i><span>' + type + '</span>';
      button.addEventListener('click', function () { select.value = type; select.dispatchEvent(new Event('change', { bubbles: true })); }); controls.appendChild(button);
    });
    select.closest('label').classList.add('navo-native-trip-type'); select.closest('label').after(field);
    function render() { controls.querySelectorAll('button').forEach(function (button) { var selected = button.dataset.tripType === select.value; button.classList.toggle('is-selected', selected); button.setAttribute('aria-pressed', String(selected)); }); }
    select.addEventListener('change', render); render();
  }
  function formatHebrewDate(value) {
    var match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? match[3] + '.' + match[2] + '.' + match[1] : '';
  }
  function enhanceDateDisplays(form) {
    ['start', 'end'].forEach(function (name) {
      var input = form.elements[name];
      if (!input || input.dataset.navoDateDisplay) return;
      input.dataset.navoDateDisplay = 'true'; input.lang = 'he-IL'; input.dir = 'ltr';
      var display = document.createElement('small'); display.className = 'navo-date-display'; display.hidden = true; display.setAttribute('aria-live', 'polite');
      input.insertAdjacentElement('afterend', display);
      function render() { var date = formatHebrewDate(input.value); display.textContent = date ? 'התאריך שנבחר: ' + date : ''; display.hidden = !date; }
      input.addEventListener('input', render); input.addEventListener('change', render); render();
    });
  }
  function initNewTrip() {
    var form = document.querySelector('[data-destination-form]');
    if (!form || form.dataset.navoIntelligence) return;
    form.dataset.navoIntelligence = 'true';
    var cityField = form.elements.city.closest('label');
    var countryField = form.elements.country.closest('label');
    if (cityField && countryField) form.insertBefore(cityField, countryField);
    enhanceTripType(form);
    enhanceDateDisplays(form);
    var banner = document.createElement('aside'); banner.className = 'navo-trip-banner'; banner.hidden = true; banner.innerHTML = '<span><i class="fa-solid fa-compass"></i></span><div><strong></strong><p></p></div><button type="button"><i class="fa-solid fa-wand-magic-sparkles"></i> לצפייה בהמלצות</button>';
    var submit = form.querySelector('[type="submit"]'); form.insertBefore(banner, submit); ui.banner = banner;
    banner.querySelector('button').addEventListener('click', function () { openSheet(formContext(form)); });
    form.addEventListener('input', function () { syncNewTrip(form); }); form.addEventListener('change', function () { syncNewTrip(form); });
    syncNewTrip(form);
  }

  var existingTransientTypes = {};
  function canonicalTrip(tripId) {
    var route = new URLSearchParams(location.search), identity = legacyIdentity();
    if (!identity || route.getAll('id').length !== 1 || route.get('id') !== String(tripId) ||
        route.getAll('owner').length > 1 || route.has('invite')) return null;
    var actor = identity.owner, owner = route.get('owner') ?? actor;
    // A shared itinerary grant does not authorize sending private budget preferences.
    if (owner !== actor || actor && !Number.isSafeInteger(identity.generation)) return null;
    var trip = window.TravelMateTripStore?.getRouteTrip?.(tripId, owner);
    return trip && String(trip.id) === String(tripId) && String(trip.ownerId || '') === owner &&
      !trip.deletePending && !trip.deletedAt ? trip : null;
  }
  function existingContext(trip) {
    var savedPlaces = Array.isArray(trip.savedPlaces) ? trip.savedPlaces : [];
    var lodging = savedPlaces.filter(function (place) { return /מלון|לינה|hotel|hostel/i.test(String(place.category || '') + ' ' + String(place.name || '')); });
    var companionTypes = { solo: 'סולו', couple: 'זוגי', family: 'משפחתי', friends: 'חברים' };
    var amount = trip.budget, currency = trip.currency || 'EUR', fx = trip.budgetFx;
    if (trip.budgetUnlimited === true || trip.budgetSpecified === false || trip.budget == null || trip.budget === '') {
      currency = trip.budgetCurrency || currency;
    }
    if (trip.budgetSpecified === true && fx && fx.stale !== true && fx.storedCurrency === 'EUR' &&
        ['EUR', 'ILS', 'USD'].indexOf(fx.enteredCurrency) >= 0 &&
        typeof fx.enteredAmount === 'number' && Number.isFinite(fx.enteredAmount) && fx.enteredAmount >= 0 &&
        typeof fx.eurToEnteredCurrencyRate === 'number' && Number.isFinite(fx.eurToEnteredCurrencyRate) && fx.eurToEnteredCurrencyRate > 0 &&
        typeof trip.budget === 'number' && Number.isFinite(trip.budget) && trip.budget === fx.enteredAmount / fx.eurToEnteredCurrencyRate) {
      amount = fx.enteredAmount; currency = fx.enteredCurrency;
    }
    return normalizeContext({
      id: trip.id, destination: trip.city || trip.destination, country: trip.country,
      start: trip.start, end: trip.end, days: trip.days, budget: amount, currency: currency,
      budgetSpecified: trip.budgetSpecified, budgetUnlimited: trip.budgetUnlimited,
      type: supportedType(trip.type) || supportedType(existingTransientTypes[String(trip.id)]) || supportedType(companionTypes[trip.companion]),
      preferences: Array.isArray(trip.interests) ? trip.interests : trip.preferences,
      companion: trip.companion, style: trip.style, pace: trip.pace,
      declaredPreferences: declaredPreferences, activities: trip.activities, savedPlaces: savedPlaces,
      lodgingContext: lodging, transportContext: trip.transportContext || trip.transport || trip.transportation
    }, MODE.EXISTING_TRIP);
  }

  function updateExistingBanner(context) {
    if (!ui.banner) return;
    var hasType = Boolean(context.tripType);
    ui.banner.querySelector('strong').textContent = hasType ? 'Mate מכיר את ' + context.destination : 'התאם את ההמלצות לטיול שלך';
    ui.banner.querySelector('p').textContent = hasType ? 'יש לי המלצות מותאמות לטיול ' + context.tripType + (context.durationDays ? ' של ' + context.durationDays + ' ימים' : '') : 'בחרו סוג טיול כדי לקבל המלצות מותאמות ל־' + context.destination;
    ui.banner.querySelector('[data-navo-open]').hidden = !hasType;
    var setup = ui.banner.querySelector('[data-navo-existing-types]');
    setup.hidden = hasType;
    setup.querySelectorAll('button').forEach(function (button) { button.setAttribute('aria-pressed', String(button.dataset.tripType === context.tripType)); });
    updateBannerState();
  }
  function markExistingStale(context) {
    bindContext(context);
    if (state.recommendation && state.fingerprint !== fingerprint(context)) {
      state.stale = true; state.status = 'stale';
      ui.stale.hidden = false;
    }
    if (!ui.backdrop.hidden && state.context.tripId === context.tripId) {
      ui.title.textContent = context.destination + ' — המלצות Mate';
      ui.context.textContent = contextSummary(context);
      renderState();
    }
    updateExistingBanner(context);
  }
  function initExistingTrip() {
    var overview = document.querySelector('#overview');
    var tripId = new URLSearchParams(location.search).get('id');
    if (!overview || !tripId || !window.travelMateTripReady) return;
    var initial = legacyIdentity();
    function currentTrip() {
      return legacySameOwner(initial, legacyIdentity()) ? canonicalTrip(tripId) : null;
    }
    Promise.resolve(window.travelMateTripReady).then(function () {
      var trip = currentTrip();
      if (!trip) return;
      var context = existingContext(trip);
      bindContext(context);
      var banner = document.querySelector('[data-navo-trip-banner]') || document.createElement('aside');
      banner.className = 'navo-trip-banner navo-existing-trip-banner';
      banner.dataset.navoTripBanner = '';
      banner.removeAttribute('aria-busy');
      banner.innerHTML = '<span><i class="fa-solid fa-compass"></i></span><div><small class="navo-trip-state" data-navo-state></small><strong></strong><p></p><div class="navo-existing-type-setup" data-navo-existing-types></div></div><button type="button" data-navo-open><i class="fa-solid fa-wand-magic-sparkles"></i> לצפייה בהמלצות</button>';
      var types = banner.querySelector('[data-navo-existing-types]');
      Object.keys(TYPE_META).forEach(function (type) {
        var button = document.createElement('button'); button.type = 'button'; button.dataset.tripType = type; button.innerHTML = '<i class="fa-solid ' + TYPE_META[type].icon + '"></i> ' + type;
        button.addEventListener('click', function () {
          var latest = currentTrip();
          if (!latest) return;
          existingTransientTypes[String(tripId)] = type;
          markExistingStale(existingContext(latest));
        });
        types.appendChild(button);
      });
      if (!banner.isConnected) { var summary = document.querySelector('.trip-overview-summary'); (summary || overview).insertAdjacentElement('afterend', banner); }
      ui.banner = banner; ui.bannerState = banner.querySelector('[data-navo-state]');
      var openRequest = 0;
      ['travelmate:viewchange', 'pagehide', 'popstate', 'hashchange'].forEach(function (eventName) {
        window.addEventListener(eventName, function () { openRequest++; });
      });
      function overviewCurrent() {
        var view = document.body?.dataset?.tripView;
        return banner.isConnected && (!view || view === 'overview');
      }
      banner.querySelector('[data-navo-open]').addEventListener('click', async function () {
        if (!overviewCurrent() || !currentTrip()) return;
        var request = ++openRequest, route = legacyIdentity()?.route;
        var ready = await window.TravelMateFeatures?.ensureAssistant?.();
        if (request !== openRequest || !overviewCurrent() || route !== legacyIdentity()?.route) return;
        var latest = currentTrip();
        if (ready !== false && latest) openSheet(existingContext(latest));
      });
      updateExistingBanner(context);
      function refresh() { var latest = currentTrip(); if (latest) markExistingStale(existingContext(latest)); else banner.hidden = true; }
      ['travelmate:planner-rendered', 'travelmate:places-updated', 'travelmate:activities-updated'].forEach(function (eventName) { document.addEventListener(eventName, refresh); });
      window.addEventListener('focus', refresh);
      document.addEventListener('submit', function (event) { if (event.target.matches('[data-total-budget-form]')) setTimeout(refresh, 0); }, true);
    });
  }

  // Retire no-form operations on navigation, including a leave-and-return before a response.
  ['pagehide', 'popstate', 'hashchange'].forEach(function (eventName) {
    window.addEventListener(eventName, function () {
      var active = legacyContexts.has(state.context);
      Object.keys(states).forEach(function (key) { retireLegacy(states[key]); retireIntelligence(states[key]); });
      if (active && !ui.backdrop.hidden) closeSheet();
    });
  });
  createSheet();
  window.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || ui.backdrop.hidden || ui.backdrop.parentNode === document.body ||
        !state.context || state.context.contextMode !== MODE.NEW_TRIP) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeSheet();
  }, true);
  refreshDeclaredPreferences().then(function () {
    initNewTrip();
    initExistingTrip();
  });
  window.addEventListener('travelmate:wizard-draft-changed', function () {
    Object.keys(states).forEach(function (key) {
      var item = states[key];
      if (item && legacyContexts.has(item.context)) {
        if (!legacyContextCurrent(item.context, true)) retireLegacy(item);
        return;
      }
      if (!item || !item.context || item.context.contextMode !== MODE.NEW_TRIP || wizardDraftCurrent(item.context)) return;
      item.requestId += 1; item.pendingSave = false; item.recommendation = null;
      item.responseData = null; item.busy = false; item.stale = true;
    });
    if (state.context && state.context.contextMode === MODE.NEW_TRIP &&
        !(legacyContexts.has(state.context) ? legacyContextCurrent(state.context, true) : wizardDraftCurrent(state.context))) {
      if (ui.backdrop && !ui.backdrop.hidden) {
         closeSheet();
      }
      if (ui.banner) ui.banner.hidden = true;
    }
  });
  if (window.TravelMateCloud && typeof window.TravelMateCloud.onAuthChange === 'function') {
    var legacyAuthService = window.TravelMateCloud;
    window.TravelMateCloud.onAuthChange(function (event, session) {
      if (legacyAuthService !== window.TravelMateCloud) return;
      var profile = window.TravelMateUserProfile, legacyProfileClaim = legacyIdentity();
      declaredReadSequence += 1;
      if (legacyProfileClaim && legacyAuthService === window.TravelMateCloud &&
          String(session && session.user && session.user.id || '') === legacyProfileClaim.owner) {
        setDeclaredPreferences(profile && profile.fromUser ? profile.fromUser(session && session.user).preferences : null);
        legacyBindProfile(legacyAuthService, session, legacyProfileClaim);
      } else { legacyProfileBinding = null; invalidateLearnedPreferences(); return; }
      invalidateLearnedPreferences();
      if (session && session.user) refreshLearnedPreferences();
    }).catch(function () {});
  }
  window.addEventListener('travelmate:learned-profile-change', function () {
    invalidateLearnedPreferences(); refreshLearnedPreferences();
  });
  window.addEventListener('travelmate:profile-change', function () {
    invalidateLearnedPreferences(); refreshLearnedPreferences(false, true);
  });
  window.addEventListener('travelmate:account-context-changed', function (event) {
    var nextUserId = String(event.detail && event.detail.userId || '');
    if (nextUserId === lifecycleUserId) return;
    lifecycleUserId = nextUserId; lifecycleGeneration += 1;
    invalidateLearnedPreferences();
    Object.keys(states).forEach(function (key) { states[key].requestId += 1; });
    closeSheet();
    states = {}; existingTransientTypes = {};
    newTripSessionId = String(Date.now()) + ':' + lifecycleGeneration;
    state = emptyState('NEW_TRIP:' + newTripSessionId); states[state.key] = state;
    setDeclaredPreferences(null); legacyResetProfile(nextUserId); renderState();
    if (ui.banner) ui.banner.hidden = true;
  });
  window.addEventListener('travelmate:canonical-trip-replaced', function (event) {
    var changedId = event.detail && event.detail.tripId;
    Object.keys(states).forEach(function (key) {
      var item = states[key];
      if (item.context && item.context.contextMode === MODE.EXISTING_TRIP &&
          (!changedId || String(item.context.tripId) === String(changedId))) retireIntelligence(item);
    });
    var id = new URLSearchParams(location.search).get('id');
    var trip = id && canonicalTrip(id);
    if (trip && ui.banner) { ui.banner.hidden = false; markExistingStale(existingContext(trip)); }
  });
  window.TravelMateTripIntelligence = { MODE: MODE, normalizeContext: publicNormalizeContext, promptFor: promptFor, renderAnswer: renderAnswer, sanitizeRecommendationBody: sanitizeRecommendationBody, recommendationFor: recommendationFor, open: publicOpen, openForCurrentDraft: openForCurrentDraft, closeCurrentDraftSheet: closeCurrentDraftSheet, isOpen: isOpen, attachPendingToTrip: attachPendingToTrip, declaredPreferenceLines: declaredPreferenceLines, learnedPreferenceLines: learnedPreferenceLines, refreshLearnedPreferences: refreshLearnedPreferences };
})();
