(function (root, factory) {
  'use strict';
  var create = factory();
  if (typeof module === 'object' && module.exports) module.exports = create;
  if (root && !(root.TravelMateSettings && root.TravelMateSettings.getVoicePreferences)) {
    root.TravelMateSettings = Object.assign(root.TravelMateSettings || {}, create(root));
  }
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';
  var styles = Object.freeze([
    { id: 'auto', label: 'אוטומטי', rate: 1, pitch: 1, volume: 1 },
    { id: 'calm', label: 'רגוע', rate: 0.8, pitch: 0.9, volume: 0.85 },
    { id: 'friendly', label: 'ידידותי', rate: 1, pitch: 1.2, volume: 1 },
    { id: 'professional', label: 'מקצועי', rate: 1.1, pitch: 0.8, volume: 1 },
    { id: 'energetic', label: 'נמרץ', rate: 1.2, pitch: 1.1, volume: 1 },
    { id: 'clear', label: 'ברור', rate: 0.9, pitch: 1.1, volume: 1 }
  ].map(function (style) { return Object.freeze(style); }));
  return function createSettings(win) {
    function identity() {
      var cloud = win.TravelMateCloud;
      return String((cloud?.currentUserId ? cloud.currentUserId() : win.localStorage.getItem('travelmate-active-user')) || '');
    }
    function account() { try { return identity(); } catch (_) { return ''; } }
    function key(id = account()) { return 'travelmate-settings:' + encodeURIComponent(id || 'guest') + ':mate-voice'; }
    function bind() {
      var cloud = win.TravelMateCloud, store = win.localStorage;
      function generation() { return cloud?.currentIdentityGeneration?.(); }
      var epoch = generation(), id = identity();
      function current() {
        return identity() === id && generation() === epoch && win.TravelMateCloud === cloud && win.localStorage === store;
      }
      return { id:id, store:store, key:key(id), current:current };
    }
    function normalize(value) {
      value = value && typeof value === 'object' ? value : {};
      return Object.freeze({ enabled: value.enabled !== false, autoSend: value.autoSend !== false, style: styles.some(function (style) { return style.id === value.style; }) ? value.style : 'auto', voiceURI: typeof value.voiceURI === 'string' ? value.voiceURI.slice(0, 500) : '' });
    }
    function get() {
      try {
        var scope = bind(), value = normalize(JSON.parse(scope.store.getItem(scope.key) || '{}'));
        if (scope.current()) return value;
      } catch (_) {}
      return normalize({});
    }
    function publish() {
      var id = account(), prefs = get();
      if (account() === id) win.dispatchEvent(new win.CustomEvent('travelmate:voice-preferences-changed', { detail: { accountId:id, preferences:prefs } }));
    }
    function set(patch, options) {
      try {
        var scope = bind(), storage = scope.store, k = scope.key;
        if (options?.accountId !== undefined && String(options.accountId) !== scope.id) return null;
        var raw = storage.getItem(k), previous;
        try { previous = normalize(JSON.parse(raw || '{}')); }
        catch (_) { previous = normalize({}); }
        var next = normalize({
          autoSend: typeof patch?.autoSend === 'boolean' ? patch.autoSend : previous.autoSend,
          enabled: typeof patch?.enabled === 'boolean' ? patch.enabled : previous.enabled,
          style: patch?.style !== undefined ? patch.style : previous.style,
          voiceURI: patch?.voiceURI !== undefined ? patch.voiceURI : previous.voiceURI
        });
        var encoded = JSON.stringify(next);
        // Never re-resolve the storage key mid-write. A stale account or intervening edit retires the action.
        if (storage.getItem(k) !== raw || !scope.current()) return null;
        storage.setItem(k, encoded);
        if (storage.getItem(k) !== encoded || !scope.current()) return null;
        publish();
        return storage.getItem(k) === encoded && scope.current() ? next : null;
      } catch (error) { return null; }
    }
    win.addEventListener('travelmate:account-context-changed', publish);
    win.addEventListener('storage', function (event) { if (!event.key || event.key === key() || event.key === 'travelmate-active-user' && !(win.TravelMateCloud && win.TravelMateCloud.isAuthV2 && win.TravelMateCloud.isAuthV2())) publish(); });
    return { getVoicePreferences: get, setVoicePreferences: set, getVoiceStyles: function () { return styles; } };
  };
});
