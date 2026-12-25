(function () {
  'use strict';

  var STORAGE_KEY = 'travelmate-theme';
  var ACCENT_KEY = 'travelmate-accent';
  var SURFACE_KEY = 'travelmate-surface-theme';
  var SURFACE_THEMES = Object.freeze({
    classic: Object.freeze({ label: 'Classic' }),
    'ice-aqua': Object.freeze({ label: 'Ice Aqua' }),
    'pearl-blue': Object.freeze({ label: 'Pearl Blue' }),
    'warm-sand': Object.freeze({ label: 'Warm Sand' }),
    'soft-lilac': Object.freeze({ label: 'Soft Lilac' }),
    'nordic-slate': Object.freeze({ label: 'Nordic Slate' })
  });
  var LEGACY_ACCENTS = Object.freeze({ forest: 'emerald', violet: 'plum', coral: 'sunset' });
  var ACCENTS = Object.freeze({
    ocean: Object.freeze({ label: 'אוקיינוס', primary: '#147D92', strong: '#0F6F82', dark: '#0B5869', soft: '#D7EDF2' }),
    emerald: Object.freeze({ label: 'אמרלד', primary: '#176B52', strong: '#145D47', dark: '#0E4C3A', soft: '#D8ECE4' }),
    teal: Object.freeze({ label: 'טורקיז', primary: '#0B6F73', strong: '#095F63', dark: '#074E51', soft: '#D8ECEC' }),
    sunset: Object.freeze({ label: 'שקיעה', primary: '#A34E3C', strong: '#8F4233', dark: '#743328', soft: '#F3DED8' }),
    plum: Object.freeze({ label: 'שזיף', primary: '#674177', strong: '#59376A', dark: '#492D58', soft: '#E8DDED' }),
    pink: Object.freeze({ label: 'ורוד', primary: '#A23D6F', strong: '#8F345F', dark: '#74294D', soft: '#F4DCE8' }),
    blue: Object.freeze({ label: 'כחול', primary: '#1468CF', strong: '#105AB4', dark: '#0D488F', soft: '#EAF3FF' }),
    purple: Object.freeze({ label: 'סגול', primary: '#7440CD', strong: '#6235AE', dark: '#4D298A', soft: '#F1EAFE' }),
    orange: Object.freeze({ label: 'כתום', primary: '#915600', strong: '#7B4900', dark: '#623A00', soft: '#FFF2DC' }),
    green: Object.freeze({ label: 'ירוק', primary: '#087D55', strong: '#066A48', dark: '#055439', soft: '#E4F7EF' })
  });
  var root = document.documentElement;
  var systemTheme = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var themePreference = readThemePreference(), currentAccent;

  function normalizeSurfaceTheme(value) {
    return Object.prototype.hasOwnProperty.call(SURFACE_THEMES, value) ? value : 'classic';
  }
  function readSurfaceTheme() {
    try { var saved = localStorage.getItem(SURFACE_KEY); return saved === null ? 'ice-aqua' : normalizeSurfaceTheme(saved); } catch (error) { return 'classic'; }
  }
  function decorateSurfaceChoices(surface) {
    document.querySelectorAll('[data-surface-choice]').forEach(function (button) {
      var selected = button.dataset.surfaceChoice === surface;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }
  function applySurfaceTheme(value) {
    var surface = normalizeSurfaceTheme(value);
    root.dataset.surfaceTheme = surface;
    decorateSurfaceChoices(surface);
    window.dispatchEvent(new CustomEvent('travelmate:surface-theme-change', { detail: { surfaceTheme: surface } }));
  }
  function saveSurfaceTheme(value) {
    var surface = normalizeSurfaceTheme(value);
    try { localStorage.setItem(SURFACE_KEY, surface); } catch (error) {}
    applySurfaceTheme(surface);
  }

  function normalizeAccent(accent) {
    if (Object.prototype.hasOwnProperty.call(ACCENTS, accent)) return accent;
    if (Object.prototype.hasOwnProperty.call(LEGACY_ACCENTS, accent)) return LEGACY_ACCENTS[accent];
    return 'ocean';
  }

  function readThemePreference() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
    } catch (error) {}
    return 'light';
  }
  function readTheme() {
    return themePreference === 'system' ? (systemTheme && systemTheme.matches ? 'dark' : 'light') : themePreference;
  }

  function readAccent() {
    var saved = '';
    try { saved = localStorage.getItem(ACCENT_KEY) || ''; } catch (error) {}
    var accent = normalizeAccent(saved);
    if (saved && saved !== accent) {
      try { localStorage.setItem(ACCENT_KEY, accent); } catch (error) {}
    }
    return accent;
  }

  function decorateAccentChoices(accent) {
    document.querySelectorAll('[data-accent-choice]').forEach(function (button) {
      var choice = normalizeAccent(button.dataset.accentChoice);
      var palette = ACCENTS[choice];
      if (palette) {
        button.style.setProperty('--accent-swatch', palette.primary);
        button.style.setProperty('--accent-swatch-soft', palette.soft);
        if (!button.getAttribute('title')) button.setAttribute('title', palette.label);
      }
      var selected = choice === accent;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  function applyAccent(accent) {
    accent = normalizeAccent(accent);
    currentAccent = accent;
    var palette = ACCENTS[accent];
    root.dataset.accent = accent;
    root.style.setProperty('--tm-brand-primary', palette.primary);
    root.style.setProperty('--tm-brand-primary-strong', palette.strong);
    root.style.setProperty('--tm-brand-primary-dark', palette.dark);
    root.style.setProperty('--tm-brand-soft', palette.soft);
    root.style.setProperty('--tm-action-primary', palette.primary);
    root.style.setProperty('--tm-action-primary-hover', palette.strong);
    root.style.setProperty('--tm-action-primary-active', palette.dark);
    root.style.setProperty('--tm-accent-soft', palette.soft);
    root.style.setProperty('--tm-accent-soft-text', palette.dark);
    root.style.setProperty('--tm-accent-swatch', palette.primary);
    decorateAccentChoices(accent);
    window.dispatchEvent(new CustomEvent('travelmate:accent-change', { detail: { accent: accent, palette: palette } }));
  }

  function saveAccent(accent) {
    accent = normalizeAccent(accent);
    var persisted = false;
    try { localStorage.setItem(ACCENT_KEY, accent); persisted = true; } catch (error) {}
    applyAccent(accent);
    return { value: accent, persisted: persisted };
  }

  function applyTheme(theme) {
    theme = theme === 'dark' ? 'dark' : 'light';
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
      var dark = theme === 'dark';
      var label = dark ? 'מעבר למצב בהיר' : 'מעבר למצב כהה';
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(dark));
      button.setAttribute('title', label);
      button.innerHTML = '<i class="fa-regular ' + (dark ? 'fa-sun' : 'fa-moon') + '" aria-hidden="true"></i><span class="tip">' + label + '</span>';
    });
    document.querySelectorAll('[data-theme-choice]').forEach(function (button) {
      var selected = button.dataset.themeChoice === themePreference;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    window.dispatchEvent(new CustomEvent('travelmate:theme-change', { detail: { theme: theme } }));
  }

  function saveTheme(theme) {
    themePreference = ['light', 'dark', 'system'].includes(theme) ? theme : 'light';
    var persisted = false;
    try { localStorage.setItem(STORAGE_KEY, themePreference); persisted = true; } catch (error) {}
    applyTheme(readTheme());
    return { value: themePreference, persisted: persisted };
  }

  function createToggle() {
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) { button.remove(); });
    decorateAccentChoices(readAccent());
    decorateSurfaceChoices(readSurfaceTheme());
  }

  applySurfaceTheme(readSurfaceTheme());
  applyTheme(readTheme());
  applyAccent(readAccent());
  if (systemTheme && systemTheme.addEventListener) systemTheme.addEventListener('change', function () {
    if (themePreference === 'system') applyTheme(readTheme());
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', createToggle);
  } else {
    createToggle();
  }

  document.addEventListener('click', function (event) {
    var surface = event.target.closest('[data-surface-choice]');
    if (surface) saveSurfaceTheme(surface.dataset.surfaceChoice);
    var choice = event.target.closest('[data-accent-choice]');
    if (choice) saveAccent(choice.dataset.accentChoice);
  });

  // Changes in another tab update presentation only; do not overwrite its preferences.
  window.addEventListener?.('storage', function (event) {
    try { if (event.storageArea !== localStorage) return; } catch (error) { return; }
    if (event.key === null || event.key === STORAGE_KEY) {
      themePreference = readThemePreference();
      applyTheme(readTheme());
    }
    if (event.key === null || event.key === ACCENT_KEY) applyAccent(readAccent());
    if (event.key === null || event.key === SURFACE_KEY) applySurfaceTheme(readSurfaceTheme());
  });

  window.TravelMateTheme = {
    getSurfaceTheme: readSurfaceTheme,
    setSurfaceTheme: saveSurfaceTheme,
    surfaceThemes: SURFACE_THEMES,
    normalizeSurfaceTheme: normalizeSurfaceTheme,
    refreshSurfaceChoices: function () { decorateSurfaceChoices(readSurfaceTheme()); },
    get: readTheme,
    getPreference: function () { return themePreference; },
    set: saveTheme,
    getAccent: function () { return currentAccent; },
    setAccent: saveAccent,
    accents: ACCENTS,
    normalizeAccent: normalizeAccent,
    refreshAccentChoices: function () { decorateAccentChoices(readAccent()); }
  };
})();
