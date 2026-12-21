(function () {
  'use strict';
  if (document.body.classList.contains('home-page') || !document.querySelector('.workspace')) return;
  document.body.classList.add('tm-new-design');

  var hero = document.querySelector('.hero');
  if (hero) {
    function syncDestinationBackground() {
      // The V12.1 custom trip owns its local catalog and clears it on retirement.
      var image = hero.style.getPropertyValue('--tm-destination-image');
      if (document.body.id === 'v121-trip' && hero.classList.contains('custom-hero')) {
        if (hero.inert || hero.dataset.destinationImage !== 'approved-local' || !image || image === 'none') {
          document.body.style.removeProperty('--trip-bg-image');
          return;
        }
      } else image = image || hero.style.backgroundImage || getComputedStyle(hero).backgroundImage;
      if (image === 'none' && window.TravelMateDestinationImages) image = 'url("' + window.TravelMateDestinationImages.fallback + '")';
      var matches = image.match(/url\((['"]?)(.*?)\1\)/);
      if (matches && matches[2]) document.body.style.setProperty('--trip-bg-image', 'url("' + matches[2] + '")');
    }
    syncDestinationBackground();
    new MutationObserver(syncDestinationBackground).observe(hero, { attributes: true, attributeFilter: ['style', 'data-destination-image'] });
  }

  var mapTrigger = document.querySelector('.custom-hero .share[data-maps]');
  if (mapTrigger) {
    function currentMapQuery() {
      var mapCity = document.querySelector('[data-city]');
      var mapCountry = document.querySelector('[data-country]');
      return [mapCity && mapCity.textContent.trim(), mapCountry && mapCountry.textContent.trim()].filter(Boolean).join(', ');
    }
    var mapDialog = document.createElement('section');
    mapDialog.className = 'trip-map-dialog';
    mapDialog.hidden = true;
    mapDialog.setAttribute('role', 'dialog');
    mapDialog.setAttribute('aria-modal', 'true');
    mapDialog.setAttribute('aria-labelledby', 'trip-map-title');
    mapDialog.innerHTML = '<div><header><div><span>מפת היעד</span><h2 id="trip-map-title"></h2></div><button type="button" data-trip-map-close aria-label="סגירת המפה"><i class="fa-solid fa-xmark"></i></button></header><iframe title="מפת היעד" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></div>';
    document.body.appendChild(mapDialog);
    var mapFrame = mapDialog.querySelector('iframe');
    function closeMap() { mapDialog.hidden = true; mapTrigger.focus(); }
    mapTrigger.addEventListener('click', function (event) {
      event.preventDefault();
      var mapQuery = currentMapQuery();
      mapDialog.querySelector('h2').textContent = mapQuery;
      mapFrame.title = 'מפת ' + mapQuery;
      var frameUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(mapQuery) + '&output=embed';
      if (mapFrame.src !== frameUrl) mapFrame.src = frameUrl;
      mapDialog.hidden = false;
      mapDialog.querySelector('[data-trip-map-close]').focus();
    });
    mapDialog.querySelector('[data-trip-map-close]').addEventListener('click', closeMap);
    mapDialog.addEventListener('click', function (event) { if (event.target === mapDialog) closeMap(); });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && !mapDialog.hidden) closeMap(); });
  }

  var sidebar = document.querySelector('.sidebar');
  if (!sidebar) return;

  var content = document.querySelector('.content');
  var budgetSlot = content?.querySelector('#budget[data-v121-budget-route]');
  var budgetDock = budgetSlot && document.querySelector('[data-v121-dock]');
  var budgetShortcut = budgetDock?.querySelector('[data-v121-view="budget"]');
  var moreShortcut = budgetDock?.querySelector('[data-mobile-menu]');
  budgetShortcut?.remove();
  var budgetEntry = null;
  var viewParams = new URLSearchParams(window.location.search);
  var currentView = viewParams.get('view') || 'overview';
  if (currentView === 'car-rental') currentView = 'transport';
  var overviewClasses = ['trip-overview-summary', 'trip-today', 'trip-home-actions'];
  var placesHub = document.querySelector('[data-places-hub]');
  var placesViews = { places: true, transport: true, getaways: true, 'destination-info': true };
  function isPlacesView(view) { return Boolean(placesViews[view]); }

  function pageUrl(view) {
    var url = new URL(window.location.href);
    url.hash = '';
    url.searchParams.set('view', view);
    return url.href;
  }

  function sectionView(section) {
    if (section.id) return section.id;
    if (section.hasAttribute('data-screen06-today-brief')) return 'overview';
    for (var index = 0; index < overviewClasses.length; index += 1) {
      if (section.classList.contains(overviewClasses[index])) return 'overview';
    }
    return '';
  }

  function syncTripPages() {
    sidebar.querySelectorAll('nav a[href^="#"], .trip-sidebar-more a[href^="#"]').forEach(function (link) {
      var view = link.getAttribute('href').slice(1);
      link.href = pageUrl(view);
    });
    if (placesHub) {
      placesHub.querySelectorAll('a[href^="#"]').forEach(function (link) {
        var view = link.getAttribute('href').slice(1);
        link.href = pageUrl(view);
      });
    }
    sidebar.querySelectorAll('nav a').forEach(function (link) {
      var linkUrl;
      try { linkUrl = new URL(link.href, window.location.href); } catch (error) { return; }
      var linkView = link.dataset.view || linkUrl.searchParams.get('view') || linkUrl.hash.slice(1);
      var selected = linkView === currentView || (linkView === 'places' && isPlacesView(currentView));
      link.classList.toggle('active', selected);
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    sidebar.querySelectorAll('.trip-sidebar-more a[data-view]').forEach(function (link) {
      var selected = link.dataset.view === currentView;
      link.classList.toggle('active', selected);
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (placesHub) {
      placesHub.hidden = !isPlacesView(currentView);
      placesHub.querySelectorAll('a[data-view]').forEach(function (link) {
        var selected = link.dataset.view === currentView;
        link.classList.toggle('active', selected);
        if (selected) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
    }
    if (!content) return;
    content.querySelectorAll(':scope > section, :scope > [data-v121-budget-route]').forEach(function (section) {
      if (section.classList.contains('hero')) {
        section.hidden = Boolean(budgetSlot && currentView === 'budget');
        return;
      }
      section.hidden = sectionView(section) !== currentView;
    });
    document.body.dataset.tripView = currentView;
    document.body.dataset.tripPrimaryView = isPlacesView(currentView) ? 'places' : currentView;
    if (budgetShortcut && moreShortcut) {
      if (currentView === 'budget' && moreShortcut.parentNode === budgetDock) {
        budgetShortcut.hidden = false;
        moreShortcut.replaceWith(budgetShortcut);
      } else if (currentView !== 'budget' && budgetShortcut.parentNode === budgetDock) {
        budgetShortcut.replaceWith(moreShortcut);
      }
    }
  }

  function activateView(view, pushHistory) {
    if (view === 'car-rental') view = 'transport';
    if (!view) view = 'overview';
    if (pushHistory && window.TravelMateHistory && typeof window.TravelMateHistory.navigate === 'function') {
      window.TravelMateHistory.navigate(view);
      return;
    }
    if (!document.getElementById(view)) {
      var featureLoader = window.TravelMateFeatures;
      if (featureLoader && featureLoader.has && featureLoader.has(view)) {
        featureLoader.load(view).then(function () {
          var requested = new URLSearchParams(location.search).get('view');
          var selected = budgetSlot && view === 'memories' ? requested === view :
            (!window.TravelMateHistory || window.TravelMateHistory.currentView() === view);
          if (document.getElementById(view) && selected) activateView(view, false);
        });
        return;
      }
      view = 'overview';
    }
    var previousView = currentView;
    currentView = view;
    syncTripPages();
    if (budgetSlot) {
      if (view === 'budget') {
        if (window.TravelMateBudget40) window.TravelMateBudget40.mount(budgetSlot);
        else if (!budgetSlot.hasChildNodes()) {
          var status = document.createElement('p');
          status.setAttribute('role', 'status');
          status.textContent = 'התקציב אינו זמין כעת.';
          budgetSlot.append(status);
        }
      } else if (previousView === 'budget') {
        window.TravelMateBudget40?.unmount();
        if (view === 'overview' && budgetEntry?.isConnected) budgetEntry.focus();
        budgetEntry = null;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
    window.TravelMateEvents.emit(window.TravelMateEvents.names.viewChange, {
      view: view,
      previousView: previousView,
      source: pushHistory ? 'navigation' : 'history'
    });
  }

  function viewFromLink(link) {
    try {
      var url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== window.location.pathname) return '';
      return url.searchParams.get('view') || url.hash.slice(1);
    } catch (error) { return ''; }
  }

  // Feature shortcuts use the same router and history as sidebar navigation.
  window.TravelMateNavigation = { open: function (view) { activateView(view, true); } };

  document.querySelectorAll('.trip-home-actions a[href^="#"], .overview-control-center a[href^="#"], .trip-today a[href^="#"]').forEach(function (link) {
    link.href = pageUrl(link.getAttribute('href').slice(1));
  });
  if (placesHub) {
    placesHub.querySelectorAll('a[href^="#"]').forEach(function (link) {
      link.href = pageUrl(link.getAttribute('href').slice(1));
    });
  }
  sidebar.querySelectorAll('.trip-sidebar-more a[href^="#"]').forEach(function (link) {
    link.href = pageUrl(link.getAttribute('href').slice(1));
  });
  if (window.TravelMateHistory && typeof window.TravelMateHistory.bindView === 'function') {
    window.TravelMateHistory.bindView(function (view) { activateView(view, false); });
  } else {
    syncTripPages();
  }
  document.addEventListener('click', function (event) {
    var link = event.target.closest('.sidebar nav a, .trip-home-actions a, .overview-control-center a, .places-hub-nav a, .trip-today a, .trip-sidebar-more-menu a, [data-overview-budget] > a');
    if (!link || event.defaultPrevented || (event.button != null && event.button !== 0) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var view = viewFromLink(link);
    if (!view) return;
    event.preventDefault();
    if (budgetSlot && view === 'budget' && currentView !== 'budget') budgetEntry = link;
    var openBudgetConverter = link.hasAttribute('data-budget-converter-open');
    activateView(view, true);
    var more = link.closest('.trip-sidebar-more');
    if (more) more.removeAttribute('open');
    if (openBudgetConverter && budgetSlot) window.TravelMateBudget40?.show('32');
    else if (openBudgetConverter && window.TravelMateFeatures && window.TravelMateFeatures.load) {
      window.TravelMateFeatures.load('budget').then(function () {
        var attempts = 0;
        function focusConverter() {
          var input = document.querySelector('[data-currency-converter] [data-converter-amount]');
          if (input) {
            input.scrollIntoView({ behavior: 'smooth', block: 'center' });
            input.focus({ preventScroll: true });
            input.select();
            return;
          }
          attempts += 1;
          if (attempts < 12) setTimeout(focusConverter, 80);
        }
        focusConverter();
      });
    }
  });
  window.addEventListener('travelmate:feature-ready', function (event) {
    if (event.detail && event.detail.view === currentView) syncTripPages();
  });
  new MutationObserver(syncTripPages).observe(sidebar, { childList: true, subtree: true });
  if (content) new MutationObserver(syncTripPages).observe(content, { childList: true });

  return;
  if (document.querySelector('[data-floating-logout]')) return;

  var logout = document.createElement('button');
  logout.type = 'button';
  logout.className = 'trip-logout';
  logout.dataset.tripLogout = '';
  logout.setAttribute('aria-label', 'התנתקות');
  logout.innerHTML = '<i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i><span class="tip">התנתקות</span>';
  sidebar.appendChild(logout);

  var dialog = document.createElement('section');
  dialog.className = 'trip-logout-dialog';
  dialog.hidden = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'trip-logout-title');
  dialog.innerHTML = '<div><h2 id="trip-logout-title">התנתקות</h2><p>לצאת מהחשבון ולחזור למסך הראשי?</p><div class="trip-logout-actions"><button type="button" data-trip-logout-cancel>ביטול</button><button type="button" data-trip-logout-confirm><i class="fa-solid fa-right-from-bracket"></i> התנתקות</button></div></div>';
  document.body.appendChild(dialog);

  function close() { dialog.hidden = true; logout.focus(); }
  logout.addEventListener('click', function () { dialog.hidden = false; dialog.querySelector('[data-trip-logout-cancel]').focus(); });
  dialog.querySelector('[data-trip-logout-cancel]').addEventListener('click', close);
  dialog.addEventListener('click', function (event) { if (event.target === dialog) close(); });
  dialog.querySelector('[data-trip-logout-confirm]').addEventListener('click', async function () {
    var button = this;
    button.disabled = true;
    try {
      if (window.TravelMateCloud && typeof window.TravelMateCloud.signOut === 'function') await window.TravelMateCloud.signOut();
    } finally {
      window.location.href = new URL('../../index.html', window.location.href).href;
    }
  });
  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-trip-logout]')) {
      dialog.hidden = false;
      return;
    }
    if (event.target.closest('[data-trip-logout-cancel]') || event.target === dialog) close();
  }, true);
  logout.dataset.tripLogoutReady = 'true';
})();