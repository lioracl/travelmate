(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && !root.TravelMateSmartTripDecisions) root.TravelMateSmartTripDecisions = Object.freeze(api);
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';

  // Pure, opt-in decision core. It does not read location, call providers or persist trips.
  function finite(value) {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    var number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function minute(value) {
    var match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }
  function clock(value) {
    var total = Math.max(0, Math.floor(value));
    return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
  function localDate(now) {
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  }
  function mode(item, context) {
    if (context && typeof context.scheduleMode === 'function') return context.scheduleMode(item);
    var value = String(item && (item.scheduleMode || item.timingMode || item.flexibility) || '').toLowerCase();
    return /^(fixed|booked|reservation)$/.test(value) ? 'fixed' : /^(flexible|free)$/.test(value) ? 'flexible' : /^(window|time-window|time_window)$/.test(value) ? 'window' : 'planned';
  }
  // A flexible primary field must not hide a booking or time window in an older field.
  // This veto applies only to moves, leaving the shared scheduling model unchanged.
  function allowsTimeMove(record, timing) {
    if (!record || record.done === true || timing === 'fixed' || timing === 'window') return false;
    return ![record.scheduleMode, record.timingMode, record.flexibility].some(function (value) {
      return /^(fixed|booked|reservation|window|time-window|time_window)$/.test(String(value ?? '').trim().toLowerCase());
    });
  }
  function records(trip, date, context) {
    var selectedDay = Date.parse(date + 'T00:00:00Z'), result = [];
    function collect(record, kind) {
      if (!record || record.done === true) return;
      var start = minute(record.time), timing = mode(record, context);
      if (start === null) return;
      if (record.date !== date) {
        if (timing !== 'fixed' || !(record.date < date)) return;
        var priorDay = Date.parse(record.date + 'T00:00:00Z');
        if (!Number.isFinite(priorDay) || !Number.isFinite(selectedDay) ||
            new Date(priorDay).toISOString().slice(0, 10) !== record.date) return;
        // Compare calendar dates in minutes independently of local DST transitions.
        start += (priorDay - selectedDay) / 60000;
        if (start + (finite(record.duration) ?? 60) <= 0) return;
      }
      result.push({kind:kind,record:record,start:start,scheduleMode:timing});
    }
    (trip.activities || []).forEach(function (record) { collect(record, 'activity'); });
    (trip.savedPlaces || []).forEach(function (record) { collect(record, 'place'); });
    return result.sort(function (a, b) { return a.start - b.start || String(a.record.id || '').localeCompare(String(b.record.id || '')); });
  }
  function analyze(options) {
    options = options || {};
    var trip = options.trip;
    if (!trip || !trip.id) return Object.freeze({ date: '', recommendations: Object.freeze([]), alternatives: Object.freeze([]) });
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    if (!Number.isFinite(now.getTime())) return Object.freeze({ date: '', recommendations: Object.freeze([]), alternatives: Object.freeze([]) });
    var today = localDate(now), date = String(options.date || today), isToday = date === today;
    // A day selected from Plan is a calendar date, not a snapshot of today's clock.
    if (!isToday) {
      var stamp = Date.parse(date + 'T00:00:00Z');
      if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0,10) !== date || date < today)
        return Object.freeze({date:date,recommendations:Object.freeze([]),alternatives:Object.freeze([])});
    }
    var current = isToday ? now.getHours() * 60 + now.getMinutes() : 0;
    var horizon = isToday ? current + 180 : 1439;
    var context = options.context || {}, schedule = records(trip, date, context), findings = [];
    var entries = schedule.filter(function (entry) { return entry.start >= 0; });
    var fixed = schedule.filter(function (entry) { return entry.scheduleMode === 'fixed'; });
    function add(key, priority, title, reason, source, confidence, action, anchorId) {
      if (findings.some(function (item) { return item.key === key; })) return;
      findings.push(Object.freeze({
        key: key, priority: priority, title: title, reason: reason,
        provenance: source, confidence: confidence, anchorId: String(anchorId || ''),
        advisory: true, action: Object.freeze(action)
      }));
    }
    var occupiedUntil = -1;
    for (var i = 0; i < fixed.length; i += 1) {
      var next = fixed[i];
      if (next.start >= 0 && next.start < occupiedUntil) {
        add('overlap:' + String(next.record.id), 100, 'שתי התחייבויות חופפות', 'הזמנים הקבועים בתוכנית חופפים. נדרש תיקון ידני; TravelMate לא ישנה הזמנות.', 'trip:explicit-fixed-times', 'high', { type: 'open-plan', href: '#plan' }, next.record.id);
      }
      var duration = finite(next.record.duration);
      occupiedUntil = Math.max(occupiedUntil, next.start + Math.max(0, duration === null ? 60 : duration));
    }
    var nextFixed = fixed.find(function (entry) { return entry.start >= current; }) || null;
    if (isToday && nextFixed) {
      var route = options.routingById && options.routingById[String(nextFixed.record.id)] || null;
      var routeMinutes = finite(route && route.minutes);
      if (routeMinutes !== null && routeMinutes < 0) routeMinutes = null;
      var buffer = Math.max(0, finite(nextFixed.record.arrivalBufferMinutes) === null ? 10 : finite(nextFixed.record.arrivalBufferMinutes));
      if (routeMinutes !== null && routeMinutes >= 0 && nextFixed.start - current < routeMinutes + buffer) {
        add('late:' + String(nextFixed.record.id), 95, 'ייתכן איחור להתחייבות הקרובה', 'נשארו ' + Math.max(0, nextFixed.start - current) + ' דקות, לעומת ' + Math.round(routeMinutes + buffer) + ' דקות למעבר ולמרווח הגעה.', 'routing:' + String(route.source || 'estimate'), route.source === 'live' ? 'high' : 'medium', { type: 'open-plan', href: '#plan' }, nextFixed.record.id);
      }
      if (routeMinutes === null) {
        add('routing-unknown:' + String(nextFixed.record.id), 50, 'זמן ההגעה אינו ידוע כרגע', (options.offline === true ? 'אין מסלול זמין במצב לא מקוון. ' : 'זמן הדרך לא אומת. ') + 'לא ניתן לקבוע אם תספיק בזמן.', options.offline === true ? 'device:offline-no-route' : 'routing:unknown', 'low', { type: 'open-plan', href: '#plan' }, nextFixed.record.id);
      }
    }
    var opening = options.openingById || {};
    entries.forEach(function (entry) {
      if (entry.start < current - 15 || entry.start > horizon) return;
      var recordKey = entry.kind + ':' + String(entry.record.id);
      var assessed = options.openingByKey?.[recordKey];
      var evidence = options.openingByKey ?
        assessed?.confidence === 'parsed' && { status: assessed.state, source: assessed.source } :
        opening[String(entry.record.id)];
      if (!evidence || !/^(closed|closing)$/.test(String(evidence.status || '')) || !evidence.source) return;
      add('opening:' + (options.openingByKey ? recordKey : String(entry.record.id)), 90, evidence.status === 'closed' ? 'המקום מסומן כסגור' : 'המקום עשוי להיסגר בקרוב', 'בדוק את שעות הפתיחה המעודכנות לפני היציאה. המידע עשוי להשתנות.', 'opening:' + String(evidence.source), 'medium', { type: 'open-plan', href: '#plan' }, entry.record.id);
    });
    var weather = options.weather || {}, weatherByKey = options.weatherByKey && typeof options.weatherByKey === 'object' ? options.weatherByKey : {};
    function wetWeather(evidence) {
      if (!evidence || evidence.ready !== true) return false;
      var code = finite(evidence.weatherCode), rain = finite(evidence.precipitationProbability);
      return (code !== null && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95)) || (rain !== null && rain >= 60);
    }
    for (var outdoor of entries) {
      if (outdoor.start < current || outdoor.start > horizon ||
          !/^(parks|park|beaches|beach|viewpoints|viewpoint|hiking|trail)$/.test(String(outdoor.record.category || '').toLowerCase())) continue;
      var weatherKey = outdoor.kind + ':' + String(outdoor.record.id), hourlyWeather = weatherByKey[weatherKey] || null;
      var hasHourlyRainEvidence = hourlyWeather?.ready === true &&
        (Number.isFinite(hourlyWeather.weatherCode) || Number.isFinite(hourlyWeather.precipitationProbability));
      if (hasHourlyRainEvidence) {
        if (!wetWeather(hourlyWeather)) continue;
        add('weather:' + String(outdoor.record.id), 65, 'גשם צפוי בזמן הפעילות', 'התחזית לשעת הפעילות מצביעה על גשם או מזג אוויר רטוב. כדאי להכין חלופה מקורה.', 'weather:' + String(hourlyWeather.source || 'hourly'), 'medium', { type: 'open-places', href: '#places' }, outdoor.record.id);
      } else if (isToday && outdoor.start <= current + 60 && wetWeather(weather)) {
        add('weather:' + String(outdoor.record.id), 65, 'מזג האוויר עלול להפריע לפעילות', 'מזג האוויר הנוכחי עלול להשפיע על פעילות שמתחילה בקרוב. כדאי להכין חלופה מקורה.', 'weather:' + String(weather.source || 'current'), 'low', { type: 'open-places', href: '#places' }, outdoor.record.id);
      } else continue;
      break;
    }
    var liveTransitions = isToday && options.transitionById && typeof options.transitionById === 'object' ? options.transitionById : {};
    function plannedTransitions(candidate) {
      return context.transitionAssessmentsForDate?.(candidate, date, {bufferMinutes:10,
        travelLookup:function (from, to, fromKind, toKind) {
          var leg = liveTransitions[toKind + ':' + String(to.id)];
          // A moved time can reuse travel duration only if the original leg still exists.
          if (leg?.source !== 'live' || leg.date !== date || leg.fromKind !== fromKind ||
              leg.fromId !== String(from.id) || leg.toKind !== toKind || leg.toId !== String(to.id) ||
              !Number.isFinite(leg.travelMinutes) || leg.travelMinutes < 0) return null;
          return {minutes:leg.travelMinutes,mode:leg.mode,modeSource:leg.modeSource,
            source:leg.source,provider:leg.provider,distanceKm:leg.distanceKm};
        }
      }) || {};
    }
    var assessments = plannedTransitions(trip);
    if (typeof context.transitionPairsForDate !== 'function') {
      // Older analysis callers supply assessed rows instead of the canonical pair resolver.
      assessments = Object.fromEntries(Object.entries(assessments).map(function ([key, assessment]) {
        var live = liveTransitions[key];
        return [key, live?.date === date && live.source === 'live' ? live : assessment];
      }));
    }
    Object.keys(assessments).forEach(function (key) {
      var assessment = assessments[key];
      if (!assessment?.risk) return;
      var destination = entries.find(function (entry) { return entry.kind + ':' + String(entry.record.id) === key; });
      if (!destination || destination.start < current || destination.start > horizon) return;
      add('transition:' + key, 85, 'מרווח מעבר צפוף', 'המעבר בתוכנית קצר בכ־' + Math.round(assessment.shortfallMinutes || 0) + ' דקות מהנדרש לפי הנתונים הזמינים.', 'routing:' + String(assessment.source || 'estimate'), assessment.source === 'live' ? 'high' : 'medium', { type: 'open-plan', href: '#plan' }, destination.record.id);
    });
    if (context && typeof context.freeTimeWindowsForDate === 'function') {
      var start = isToday ? clock(current) : '09:00';
      var windows = context.freeTimeWindowsForDate(trip, date, { startTime: start, endTime: '22:00', minimumMinutes: 45, bufferMinutes: 10 }) || [];
      var currentDay = typeof context.availableMinutesForNearby === 'function' && date === localDate(now);
      var available = currentDay ? null
        : windows.find(function (window) { return finite(window.durationMinutes) !== null && window.durationMinutes >= 45; });
      var freeMinutes = currentDay ? context.availableMinutesForNearby(trip, now, windows) : finite(available?.durationMinutes);
      var fit = freeMinutes === null ? null : context.classifyNearbyTimeFit?.({ availableMinutes: freeMinutes, outboundMinutes: 0 });
      if (freeMinutes !== null && (fit ? fit.status === 'green' : freeMinutes >= 45))
        add('free:' + String(currentDay ? start : available.startTime), 40, 'נפתח חלון זמן פנוי', 'יש כ־' + Math.round(freeMinutes) + ' דקות פנויות לפי התוכנית. אפשר לחפש מקום בלי להפעיל מסנן זמן.', 'trip:planned-window', 'medium', { type: 'open-places', href: '#places' }, '');
    }
    var alternatives = [], alternativeSeen = {};
    function movable(entry) { return entry && entry.kind === 'activity' && entry.record.id != null && String(entry.record.id).trim() !== '' && activity(trip, entry.record.id) === entry.record && entry.start >= current && allowsTimeMove(entry.record, entry.scheduleMode); }
    function cloneWithTime(entry, newTime) {
      return Object.assign({}, trip, { activities: (trip.activities || []).map(function (record) { return record === entry.record ? Object.assign({}, record, { time: newTime }) : record; }) });
    }
    function riskMap(transitionAssessments) {
      var map = {};
      Object.keys(transitionAssessments).forEach(function (key) {
        if (transitionAssessments[key]?.risk) map[key] = true;
      });
      return map;
    }
    var baselineRisks = riskMap(assessments);
    function collides(entry, newStart) {
      var duration = Math.max(1, finite(entry.record.duration) === null ? 60 : finite(entry.record.duration));
      var newEnd = newStart + duration;
      return entries.some(function (other) {
        if (other === entry) return false;
        var otherDuration = Math.max(1, finite(other.record.duration) === null ? 60 : finite(other.record.duration));
        return newStart < other.start + otherDuration && newEnd > other.start;
      });
    }
    function verifiedMove(entry, newStart, targetRiskKey) {
      if (!movable(entry) || !Number.isFinite(newStart) || newStart < current || newStart >= 1440 || collides(entry, newStart)) return null;
      var duration = Math.max(1, finite(entry.record.duration) === null ? 60 : finite(entry.record.duration));
      if (newStart + duration > 1440) return null;
      var newTime = clock(newStart);
      if (newStart === entry.start) return null;
      var candidate = cloneWithTime(entry, newTime), after = riskMap(plannedTransitions(candidate));
      if (targetRiskKey && after[targetRiskKey]) return null;
      if (Object.keys(after).some(function (key) { return !baselineRisks[key]; })) return null;
      return newTime;
    }
    function offer(entry, newStart, reason, provenance, confidence, targetRiskKey) {
      if (alternatives.length >= 3) return;
      var newTime = verifiedMove(entry, newStart, targetRiskKey), key;
      if (!newTime) return;
      key = 'move:' + String(entry.record.id) + ':' + newTime;
      if (alternativeSeen[key]) return;
      alternativeSeen[key] = true;
      alternatives.push(Object.freeze({ key: key, kind: 'move-activity', activityId: String(entry.record.id), title: String(entry.record.title || entry.record.name || 'פעילות'), oldTime: String(entry.record.time), newTime: newTime, reason: reason, provenance: provenance, confidence: confidence, advisory: true }));
    }
    if (typeof context.transitionAssessmentsForDate === 'function') {
      findings.filter(function (finding) { return finding.key.indexOf('transition:activity:') === 0; }).forEach(function (finding) {
        var transitionKey = finding.key.slice('transition:'.length), evidence = assessments[transitionKey];
        if (!evidence?.risk) return;
        var entry = entries.find(function (candidate) { return candidate.kind + ':' + String(candidate.record.id) === transitionKey; });
        var shortfall = Math.max(0, finite(evidence.shortfallMinutes) || 0), shift = Math.max(5, Math.ceil(shortfall / 5) * 5);
        if (entry) offer(entry, entry.start + shift, 'דחייה של ' + shift + ' דקות מפנה את מרווח המעבר החסר לפי הנתונים הזמינים.', finding.provenance, finding.confidence, transitionKey);
      });
    }
    (Array.isArray(windows) ? windows : []).forEach(function (window) {
      if (alternatives.length >= 3) return;
      var windowStart = minute(window.startTime), windowDuration = finite(window.durationMinutes), windowEnd = minute(window.endTime);
      if (windowStart === null) return;
      if (windowEnd === null && windowDuration !== null) windowEnd = windowStart + windowDuration;
      if (windowEnd === null) return;
      entries.filter(movable).forEach(function (entry) {
        if (alternatives.length >= 3) return;
        var duration = Math.max(1, finite(entry.record.duration) === null ? 60 : finite(entry.record.duration));
        var candidateStart = Math.max(windowStart, Math.ceil((current + 15) / 5) * 5);
        // Entries are time-ordered. Advance across occupied intervals before validating the move.
        for (var other of entries) {
          if (other === entry) continue;
          if (other.start >= candidateStart + duration) break;
          var otherEnd = other.start + Math.max(1, finite(other.record.duration) === null ? 60 : finite(other.record.duration));
          if (otherEnd > candidateStart) candidateStart = Math.ceil(otherEnd / 5) * 5;
        }
        if (candidateStart + duration > windowEnd || Math.abs(candidateStart - entry.start) < 15) return;
        offer(entry, candidateStart, 'הפעילות יכולה לעבור לחלון פנוי בתוכנית בלי ליצור סיכון מעבר חדש. מזג האוויר ושעות הפתיחה לשעה החדשה עדיין דורשים אימות.', 'trip:planned-window', 'medium', '');
      });
    });
    findings.sort(function (a, b) { return b.priority - a.priority || a.key.localeCompare(b.key); });
    var top = Object.freeze(findings.slice(0, 3));
    return Object.freeze({ date: date, recommendations: top, alternatives: Object.freeze(alternatives.slice(0, 3)) });
  }
  function scheduleFingerprint(trip) { return JSON.stringify([trip.activities || [], trip.savedPlaces || []]); }
  function ensureTrip(trip, token) {
    if (!trip || String(trip.id) !== String(token.tripId) || String(trip.ownerId || '') !== String(token.ownerId || '')) throw new Error('SMART_TRIP_ACCOUNT_OR_TRIP_CHANGED');
  }
  function activity(trip, id) {
    var matches = (trip.activities || []).filter(function (item) { return item && String(item.id) === String(id); });
    return matches.length === 1 ? matches[0] : null;
  }
  function previewMove(trip, activityId, newTime, options) {
    options = options || {};
    if (!trip || !trip.id || (trip.ownerId && String(options.ownerId || '') !== String(trip.ownerId))) throw new Error('SMART_TRIP_ACCOUNT_OR_TRIP_CHANGED');
    var record = activity(trip, activityId);
    if (!record || !allowsTimeMove(record, mode(record, options.context))) throw new Error('SMART_TRIP_ACTIVITY_NOT_MOVABLE');
    var start = minute(record.time), target = minute(newTime);
    if (start === null || target === null || clock(target) !== newTime || target === start) throw new Error('SMART_TRIP_INVALID_TIME');
    return Object.freeze({ state: 'preview', tripId: String(trip.id), ownerId: String(trip.ownerId || ''), activityId: String(activityId), oldTime: String(record.time), newTime: String(newTime), fingerprint: JSON.stringify(record), scheduleFingerprint: scheduleFingerprint(trip) });
  }
  function confirmMove(preview) {
    if (!preview || preview.state !== 'preview') throw new Error('SMART_TRIP_CONFIRM_REQUIRED');
    return Object.freeze(Object.assign({}, preview, { state: 'confirmed' }));
  }
  function applyMove(trip, confirmed) {
    if (!confirmed || confirmed.state !== 'confirmed') throw new Error('SMART_TRIP_CONFIRM_REQUIRED');
    ensureTrip(trip, confirmed);
    var record = activity(trip, confirmed.activityId);
    if (scheduleFingerprint(trip) !== confirmed.scheduleFingerprint || !record || JSON.stringify(record) !== confirmed.fingerprint || !allowsTimeMove(record, mode(record))) throw new Error('SMART_TRIP_STALE_PREVIEW');
    var updated = Object.assign({}, record, { time: confirmed.newTime });
    var next = Object.assign({}, trip, { activities: trip.activities.map(function (item) { return item === record ? updated : item; }) });
    return Object.freeze({ state: 'applied', trip: next, undoToken: Object.freeze({ state: 'undoable', tripId: confirmed.tripId, ownerId: confirmed.ownerId, activityId: confirmed.activityId, oldTime: confirmed.oldTime, newTime: confirmed.newTime, fingerprint: JSON.stringify(updated), scheduleFingerprint: scheduleFingerprint(next) }) });
  }
  function undoMove(trip, token) {
    if (!token || token.state !== 'undoable') throw new Error('SMART_TRIP_UNDO_UNAVAILABLE');
    ensureTrip(trip, token);
    var record = activity(trip, token.activityId);
    if (scheduleFingerprint(trip) !== token.scheduleFingerprint || !record || JSON.stringify(record) !== token.fingerprint) throw new Error('SMART_TRIP_UNDO_CONFLICT');
    var restored = Object.assign({}, record, { time: token.oldTime });
    return Object.freeze({ state: 'undone', trip: Object.assign({}, trip, { activities: trip.activities.map(function (item) { return item === record ? restored : item; }) }) });
  }
  return Object.freeze({ analyze: analyze, allowsTimeMove: allowsTimeMove, previewMove: previewMove, confirmMove: confirmMove, applyMove: applyMove, undoMove: undoMove });
});
