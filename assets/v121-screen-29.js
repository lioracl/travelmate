(function () {
  'use strict';
  if (document.body.dataset.screenId !== '06') return;
  var dockParent = null, dockNext = null, leasedDock = null, headerRelease = null;
  function node(tag, className, text) {
    var item = document.createElement(tag);
    if (className) item.className = className;
    if (text != null) item.textContent = text;
    return item;
  }
  function icon(className) {
    var item = node('i', 'fa-solid ' + className);
    item.setAttribute('aria-hidden', 'true');
    return item;
  }

  var motionSession=null,scenarios=['sun','clouds','rain','snow','fog','night','storm'],
    atmospheres=['clear-day','clouds','rain','snow','fog','clear-night','storm'];
  function reviewEnabled(){var f=window.TravelMateOwnerReview;return location.hostname==='wave20.test'&&f?.synthetic===true&&f.isolated===true&&f.purpose==='WAVE40_OWNER_REVIEW';}
  function identityKey(){try{var q=new URLSearchParams(location.search);return JSON.stringify([window.TravelMateCloud?.currentUserId(),window.TravelMateCloud?.currentIdentityGeneration(),q.get('id'),q.get('owner'),window.TravelMateNext25Source?.snapshot()?.epoch]);}catch(_){return null;}}
  function stopMotion(ui){
    var s=motionSession;if(!s||(ui&&s.ui!==ui))return;
    motionSession=null;clearInterval(s.timer);s.controller.abort();s.viewport?.disconnect();s.observer.disconnect();s.removal.disconnect();s.media.removeEventListener('change',s.onReduced);
    s.scene.dataset.w29Motion='stopped';s.scene.hidden=true;delete s.scene.dataset.w29Scenario;
    s.root.querySelectorAll('[data-w29-scenario]').forEach(function(b){b.disabled=true;b.setAttribute('aria-pressed','false');});
    s.auto.checked=false;s.auto.disabled=true;s.root.querySelector('.v121-weather29-demo').textContent='תחזית';
    if(s.selected)s.root.querySelector('.v121-weather29-source').textContent=s.forecastNote;
  }
  function startMotion(ui){
    stopMotion();var root=ui.backdrop,scene=root.querySelector('[data-w29-atmosphere]'),auto=root.querySelector('.v121-weather29-auto input');
    if(!scene||root.hidden||!root.classList.contains('open'))return;
    var s={ui:ui,root:root,scene:scene,auto:auto,identity:identityKey(),controller:new AbortController(),media:matchMedia('(prefers-reduced-motion: reduce)'),timer:null,selected:null,forecastNote:root.querySelector('.v121-weather29-source').textContent};
    if(!s.identity)return;motionSession=s;
    function current(){if(motionSession!==s)return false;if(!root.isConnected||root.hidden||!root.classList.contains('open')||identityKey()!==s.identity){stopMotion(ui);return false;}return true;}
    function pause(){clearInterval(s.timer);s.timer=null;auto.checked=false;scene.dataset.w29Motion='paused';}
    // WeatherWidget has already classified the admitted forecast. Never derive a
    // second forecast here or invent one when the data owner has no observation.
    function refresh(){
      if(!current())return;
      var forecast=ui.button?.dataset.weatherAtmosphere;
      var atmosphere=s.selected?atmospheres[scenarios.indexOf(s.selected)]:forecast;
      scene.hidden=!atmosphere||atmosphere==='idle';
      if(!scene.hidden)scene.dataset.weatherAtmosphere=atmosphere;
      scene.dataset.w29Motion=scene.hidden||s.offscreen||document.hidden||s.media.matches?'paused':'running';
    }
    s.refresh=refresh;
    function syncVisibility(){
      if(!current())return;
      clearInterval(s.timer);s.timer=null;refresh();
      if(reviewEnabled()&&auto.checked&&!s.offscreen&&!s.media.matches&&!document.hidden){
        s.timer=setInterval(function(){if(current()&&!s.offscreen&&!document.hidden&&!s.media.matches)choose(scenarios[(scenarios.indexOf(s.selected)+1)%scenarios.length]);},2500);
      }
    }
    function choose(id){
      if(!current()||!reviewEnabled()||scenarios.indexOf(id)<0)return;
      s.selected=id;scene.dataset.w29Scenario=id;refresh();
      root.querySelectorAll('[data-w29-scenario]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.w29Scenario===id));});
      root.querySelector('.v121-weather29-demo').textContent='הדמיה';
      root.querySelector('.v121-weather29-source').textContent='הדמיה חזותית בלבד — התחזית, הטמפרטורה ונתוני הטיול אינם משתנים.';
    }
    root.querySelectorAll('[data-w29-scenario]').forEach(function(b){b.disabled=!reviewEnabled();if(b.disabled)return;delete b.dataset.v121Unavailable;b.removeAttribute('aria-disabled');delete b.dataset.featureFeedbackReady;b.title='הדמיה חזותית בלבד; אינה תחזית';b.addEventListener('click',function(){pause();choose(b.dataset.w29Scenario);},{signal:s.controller.signal});});
    auto.disabled=!reviewEnabled()||s.media.matches;var label=auto.closest('label');if(reviewEnabled()){delete label.dataset.v121Unavailable;label.removeAttribute('aria-disabled');delete label.dataset.featureFeedbackReady;label.title='הדמיה חזותית בלבד; תנועה אוטומטית נעצרת בסגירה';}
    auto.addEventListener('change',function(){if(!current()||!reviewEnabled())return;if(!auto.checked||s.media.matches){pause();refresh();return;}choose(s.selected||'sun');syncVisibility();},{signal:s.controller.signal});
    s.onReduced=function(){if(!current())return;auto.disabled=!reviewEnabled()||s.media.matches;if(s.media.matches)pause();syncVisibility();};s.media.addEventListener('change',s.onReduced);
    document.addEventListener('visibilitychange',syncVisibility,{signal:s.controller.signal});
    if(typeof IntersectionObserver==='function'){
      s.offscreen=true;
      s.viewport=new IntersectionObserver(function(entries){
        if(!current())return;
        s.offscreen=!entries[entries.length-1].isIntersecting;
        syncVisibility();
      });
      s.viewport.observe(scene);
    }
    s.observer=new MutationObserver(current);s.observer.observe(root,{attributes:true,attributeFilter:['class','hidden']});
    s.removal=new MutationObserver(function(){if(!root.isConnected)stopMotion(ui);});s.removal.observe(document.body,{childList:true,subtree:true});
    ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','pagehide'].forEach(function(name){window.addEventListener(name,function(){stopMotion(ui);},{signal:s.controller.signal});});
    refresh();
  }

  function decorate(ui, destination, requestRefresh) {
    // Return shared DOM before replacing the old dialog, including after a
    // previous failed return. Keep the lease until insertion succeeds.
    close(ui);
    ui.selectForecastDate=null;
    var root = ui.backdrop;
    root.classList.add('v121-weather29');
    root.replaceChildren();
    var page = node('div', 'v121-weather29-page');
    var hero = node('header', 'v121-weather29-hero');
    var actions = node('div', 'v121-weather29-actions');
    var back = node('button', 'v121-weather29-back');
    back.type = 'button'; back.dataset.weatherClose = '';
    back.setAttribute('aria-label', 'חזרה לסקירה'); back.append(icon('fa-chevron-right'));
    var tools = node('div','v121-weather29-trip-tools'); tools.dataset.w29TripTools='';
    actions.append(back,tools);
    var copy = node('div', 'v121-weather29-hero-copy');
    var trip = document.querySelector('[data-v121-title]');
    copy.append(node('small', '', trip && trip.textContent || destination.city), node('h2', '', 'מזג האוויר'), node('p', '', 'תחזית צבעונית וחיה, גם בתצוגה הנפתחת'));
    copy.querySelector('h2').id = 'weather-live-title';
    hero.append(actions, copy);
    var main = node('main', 'v121-weather29-main');
    var card = node('section', 'v121-weather29-card'); card.setAttribute('aria-label', 'תחזית מזג האוויר');
    var tag = node('span', 'v121-weather29-demo', 'תחזית');
    var city = node('h3', '', 'מזג האוויר ב' + destination.city); city.dataset.v121Weather29City = '';
    var updated = node('p', 'v121-weather29-updated', 'טוען תחזית…'); updated.dataset.weatherUpdated = '';
    var current = node('div', 'v121-weather29-current');
    var temperature = node('strong', '', '--°'); temperature.dataset.v121Weather29Temperature = '';
    var visual = node('span', 'v121-weather29-current-icon'); visual.dataset.v121Weather29Icon = '';
    var scene=node('span','weather-atmosphere');scene.dataset.w29Atmosphere='';scene.hidden=true;scene.setAttribute('aria-hidden','true');
    ['orb','stars','cloud cloud--one','cloud cloud--two','precip','mist mist--one','mist mist--two','flash'].forEach(function(part){scene.append(node('span',part.split(' ').map(function(cls){return 'weather-atmosphere__'+cls;}).join(' ')));});
    current.append(temperature, visual, scene);
    var summary = node('p', 'v121-weather29-summary', 'טוען תחזית…'); summary.dataset.v121Weather29Summary = '';
    var days = node('div', 'v121-weather29-days'); days.dataset.v121Weather29Days = '';
    var hourlyToggle = node('button', 'v121-weather29-hourly-toggle', 'תחזית לפי שעות ופרטים');
    hourlyToggle.type = 'button'; hourlyToggle.dataset.v121Weather29HourlyToggle = '';
    hourlyToggle.setAttribute('aria-expanded', 'true'); hourlyToggle.setAttribute('aria-controls', 'v121-weather29-hourly'); hourlyToggle.append(icon('fa-chevron-up'));
    var hourly = node('div', 'v121-weather29-hourly'); hourly.id = 'v121-weather29-hourly'; hourly.dataset.v121Weather29Hours = '';
    var metrics = node('div', 'v121-weather29-metrics'); metrics.dataset.v121Weather29Metrics = '';
    var note = node('p', 'v121-weather29-source', 'נתוני תחזית ממקור מזג האוויר. המידע עשוי להשתנות.');
    var controls = node('div', 'v121-weather29-source');
    controls.dataset.w29ForecastControls = '';
    controls.hidden = true;
    var attribution=node('a','','נתוני תחזית: Open-Meteo');
    attribution.href='https://open-meteo.com/';
    attribution.target='_blank';
    attribution.rel='noopener noreferrer';
    attribution.style.display='inline-flex';
    attribution.style.alignItems='center';
    attribution.style.minHeight='44px';
    var refresh=node('button','v121-weather29-retry','רענון תחזית');
    refresh.type='button';
    refresh.dataset.w29Refresh='';
    refresh.style.minHeight='44px';
    refresh.addEventListener('click',function(){
      if(!refresh.isConnected || controls.hidden || !root.classList.contains('open') || root.hidden ||
         root.closest('[inert]') || refresh.getAttribute('aria-disabled')==='true')return;
      requestRefresh();
    });
    var refreshStatus=node('p');
    refreshStatus.dataset.w29RefreshStatus='';
    refreshStatus.setAttribute('role','status');
    controls.append(attribution,refresh,refreshStatus);
    card.append(tag, city, updated, current, summary, days, hourlyToggle, hourly, metrics, note, controls);
    var scenario = node('section', 'v121-weather29-scenario'); scenario.setAttribute('aria-label', 'בדיקת מצבי מזג האוויר');
    scenario.append(node('h3', '', 'בדיקת מצבי מזג האוויר'));
    var choices = node('div', 'v121-weather29-choices');
    ['שמש','עננים','גשם','שלג','ערפל','לילה','סופה'].forEach(function (label,index) {
      var option = node('button', '', label); option.type = 'button'; option.disabled = !reviewEnabled(); if(!reviewEnabled())option.dataset.v121Unavailable = 'true';
      option.dataset.w29Scenario=scenarios[index];option.setAttribute('aria-pressed','false');option.title = 'הדמיה זמינה בסקירה סינתטית מבודדת בלבד'; choices.append(option);
    });
    var auto = node('label', 'v121-weather29-auto'); if(!reviewEnabled())auto.dataset.v121Unavailable = 'true'; auto.title = 'הדמיית תנועה אוטומטית אינה זמינה';
    var checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.disabled = !reviewEnabled();
    auto.append(checkbox, document.createTextNode(' תנועה אוטומטית'));
    var checker = node('button', 'v121-weather29-checker', 'בדיקת מידע לא זמין'); checker.type = 'button'; checker.disabled = true; checker.dataset.v121Unavailable = 'true'; checker.title = 'בדיקת מידע אינה זמינה';
    scenario.append(choices, auto, checker);
    main.append(card, scenario);
    page.append(hero, main); root.append(page);
    ui.content = main; ui.updated = updated;
    hourlyToggle.addEventListener('click', function () {
      var expanded = hourlyToggle.getAttribute('aria-expanded') !== 'true';
      hourlyToggle.setAttribute('aria-expanded', String(expanded)); hourly.hidden = !expanded;
      hourlyToggle.querySelector('i').className = 'fa-solid ' + (expanded ? 'fa-chevron-up' : 'fa-chevron-down');
    });
  }
  function setProvenance(ui, current, details, provenance) {
    ui.backdrop.querySelector('[data-v121-weather29-summary]').textContent =
      current.weather_code == null ? 'תחזית נוכחית אינה זמינה' :
      details.label + (provenance?.stale ? ' בתחזית הלא עדכנית' : provenance?.offline ? ' בתחזית השמורה' : provenance ? ' כעת' : ' בתחזית');
  }

  function captureForecastFocus(root) {
    var target=document.activeElement;
    if(!root.classList.contains('open')||root.hidden||root.closest('[inert]')||
       !root.contains(target))return null;
    var date=target.matches('[data-v121-weather29-day]')?target.dataset.forecastDate:null;
    var hour=target.matches('[data-v121-weather29-hour]')?target.dataset.forecastHour:null;
    if(!date&&!hour&&!target.matches('.v121-weather29-retry'))return null;
    return {target:target,identity:identityKey(),date:date,hour:hour};
  }

  function restoreForecastFocus(root, previous, target) {
    if(!previous||!previous.identity||previous.identity!==identityKey()||previous.target.isConnected||
       document.activeElement!==document.body||!root.isConnected||root.hidden||
       !root.classList.contains('open')||root.closest('[inert]'))return;
    target?.focus({preventScroll:true});
  }

  // Keep provider indices intact when malformed or repeated local hours are omitted.
  function forecastHours(stamps, date) {
    var slots=new Map(), list=[];
    if (!date || !Array.isArray(stamps)) return list;
    stamps.forEach(function(stamp,index) {
      if (typeof stamp!=='string' || stamp.slice(0,10)!==date || !/^T(?:[01]\d|2[0-3]):00$/.test(stamp.slice(10))) return;
      var time=stamp.slice(11);
      slots.set(time,slots.has(time)?-1:index);
    });
    ['09:00','12:00','15:00','18:00','21:00'].forEach(function(time) {
      if (slots.get(time)>=0) list.push([time,slots.get(time)]);
    });
    if (!list.length) Array.from(slots.keys()).sort().forEach(function(time) {
      var index=slots.get(time);
      if (index>=0 && list.length<5) list.push([time,index]);
    });
    return list;
  }

  function matchingForecastHour(hours, timestamp) {
    if(!timestamp)return null;
    var matches=Array.from(hours.querySelectorAll('[data-forecast-hour]')).filter(function(button){
      return button.dataset.forecastHour===timestamp;
    });
    return matches.length===1?matches[0]:null;
  }

  function render(ui, place, data, helpers) {
    var root = ui.backdrop, daily = data.daily || {}, hourly = data.hourly || {}, current = data.current || {};
    function number(value) {
      return (typeof value==='number'||typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value.trim()))&&Number.isFinite(Number(value))?Number(value):null;
    }
    function at(values,index){return Array.isArray(values)?number(values[index]):null;}
    function measured(value, unit) { return number(value)===null?'--'+unit:helpers.round(value)+unit; }
    var days = root.querySelector('[data-v121-weather29-days]');
    var hours = root.querySelector('[data-v121-weather29-hours]');
    var selectedHour=hours.querySelector('[aria-pressed="true"]')?.dataset.forecastHour;
    var metrics = root.querySelector('[data-v121-weather29-metrics]');
    var forecastDates=new Map();
    if(Array.isArray(daily.time))daily.time.forEach(function(date,index){
      if(typeof date!=='string'||forecastDates.size===7||forecastDates.has(date))return;
      var value=new Date(date+'T12:00:00Z');
      if(Number.isFinite(value.getTime())&&value.toISOString().slice(0,10)===date)forecastDates.set(date,index);
    });
    var selectedDate=days.querySelector('[aria-pressed="true"]')?.dataset.forecastDate;
    var selected=forecastDates.get(selectedDate)??forecastDates.values().next().value,provenance=helpers.provenance;
    root.querySelector('[data-v121-weather29-city]').textContent = 'מזג האוויר ב' + place.city;
    root.querySelector('[data-v121-weather29-temperature]').textContent = measured(current.temperature_2m, '°');
    root.querySelector('[data-v121-weather29-icon]').innerHTML = helpers.weatherSvg(helpers.weatherDetails(current.weather_code, current.is_day).icon);
    setProvenance(ui,current,helpers.weatherDetails(current.weather_code,current.is_day),provenance);
    ui.updated.textContent = [provenance?.label || 'עדכניות התחזית אינה ידועה', 'אזור זמן ' + (data.timezone_abbreviation || data.timezone || place.timezone || 'מקומי')].concat(provenance?.timestamps || []).join(' · ');
    root.querySelector('[data-w29-forecast-controls]').hidden=false;
    var previousFocus=captureForecastFocus(root), matchingDay=null;
    // Keep the first observation and the original provider indices, just
    // like the compact row. A repeated date is not reliable planning advice.
    var repeated=Array.from(forecastDates.keys()).filter(date=>daily.time.lastIndexOf(date)!==forecastDates.get(date));
    var warning=repeated.length?'* לתאריכים '+repeated.map(shortDate).join(', ')+' התקבלו כמה תחזיות. מוצגת התחזית הראשונה.':'';
    var note=root.querySelector('.v121-weather29-source');
    note.textContent=warning || 'נתוני תחזית ממקור מזג האוויר. המידע עשוי להשתנות.';
    if(motionSession?.ui===ui)motionSession.forecastNote=note.textContent;
    days.replaceChildren();
    forecastDates.forEach(function (index,date) {
      var localDate=new Date(date+'T12:00:00Z');
      var button = node('button', 'v121-weather29-day'); button.type = 'button'; button.dataset.v121Weather29Day = String(index);
      button.dataset.forecastDate=date;
      if(previousFocus?.date===date)matchingDay=button;
      button.setAttribute('aria-pressed', String(index === selected));
      var weekday = new Intl.DateTimeFormat('he-IL',{weekday:'long',timeZone:'UTC'}).format(localDate).replace('יום ','');
      var code=at(daily.weather_code,index);
      var visual = node('span', 'v121-weather29-day-icon');
      if(code!==null)visual.innerHTML=helpers.weatherSvg(helpers.weatherDetails(code,1).icon);
      button.append(node('small','',weekday+(repeated.includes(date)?'*':'')),visual,node('b','',measured(at(daily.temperature_2m_max,index),'°')));
      button.setAttribute('aria-label',weekday+' '+shortDate(date)+' · '+helpers.weatherDetails(code,1).label+' · '+measured(at(daily.temperature_2m_max,index),'°'));
      if(repeated.includes(date))button.setAttribute('aria-description','התקבלו כמה תחזיות. מוצגת התחזית הראשונה.');
      button.addEventListener('click',function(){selectDate(date);}); days.append(button);
    });
    function shortDate(date){return Number(date.slice(8))+'.'+Number(date.slice(5,7));}
    function selectDate(date){
      if(ui.selectForecastDate!==selectDate||!forecastDates.has(date)||selected===forecastDates.get(date))return;
      selected=forecastDates.get(date);
      updateSelected();
    }
    ui.selectForecastDate=selectDate;
    function updateSelected() {
      var date=(daily.time||[])[selected];
      var caption='תחזית לפי שעות ופרטים'+(date?' · '+shortDate(date):'');
      root.querySelector('[data-v121-weather29-hourly-toggle]').firstChild.textContent=caption;
      ui.button.querySelectorAll('[data-compact-date]').forEach(function(day){
        day.dataset.selected=String(day.dataset.compactDate===date);
      });
      if(date)ui.button.setAttribute('aria-description',warning?caption+' · '+warning:caption);
      else ui.button.removeAttribute('aria-description');
      days.querySelectorAll('button').forEach(function(button){button.setAttribute('aria-pressed',String(Number(button.dataset.v121Weather29Day)===selected));});
      var list = forecastHours(hourly.time, date);
      hours.replaceChildren();
      if(!list.length) hours.append(node('p','v121-weather29-hour-empty','תחזית לפי שעות עדיין אינה זמינה ליום זה.'));
      list.forEach(function(pair){
        var time=pair[0],index=pair[1],hour=node('button','v121-weather29-hour'); hour.type='button'; hour.dataset.v121Weather29Hour='';
        hour.dataset.forecastHour=hourly.time[index];
        hour.setAttribute('aria-pressed','false');
        var code=at(hourly.weather_code,index),visual=node('span');
        if(code!==null)visual.innerHTML=helpers.weatherSvg(helpers.weatherDetails(code,1).icon);
        hour.setAttribute('aria-label',time+' · '+helpers.weatherDetails(code,1).label+' · '+measured(at(hourly.temperature_2m,index),'°'));
        hour.append(node('time','',time),visual,node('b','',measured(at(hourly.temperature_2m,index),'°'))); hours.append(hour);
        hour.addEventListener('click',function(){
          hours.querySelectorAll('[data-v121-weather29-hour]').forEach(function(button){button.setAttribute('aria-pressed',String(button===hour));});
        });
      });
      metrics.replaceChildren();
      var high=at(daily.temperature_2m_max,selected),low=at(daily.temperature_2m_min,selected);
      var rain=at(daily.precipitation_probability_max,selected),wind=at(daily.wind_speed_10m_max,selected);
      var code=at(daily.weather_code,selected);
      var windUnit=({'km/h':'קמ״ש','m/s':'מ׳/ש׳','mph':'מייל/שעה','kn':'קשר'})[data.daily_units?.wind_speed_10m_max||'km/h'];
      function metric(label,value,glyph) {
        var detail=node('span'), copy=node('bdi','',label+': ');
        if(value?.endsWith('°')){
          var reading=node('bdi','',value);
          reading.dir='ltr';
          copy.append(reading);
        } else copy.append(value??'אין נתון');
        detail.append(icon(glyph),copy);metrics.append(detail);
      }
      metric('מצב',code===null?null:helpers.weatherDetails(code,1).label,'fa-cloud');
      metric('גבוהה',high===null?null:measured(high,'°'),'fa-temperature-high');
      metric('נמוכה',low===null?null:measured(low,'°'),'fa-temperature-low');
      metric('גשם',rain!==null&&rain>=0&&rain<=100?helpers.round(rain)+'%':null,'fa-droplet');
      metric('רוח',wind!==null&&wind>=0&&windUnit?helpers.round(wind)+' '+windUnit:null,'fa-flag');
    }
    updateSelected();
    matchingForecastHour(hours,selectedHour)?.setAttribute('aria-pressed','true');
    if(motionSession && motionSession.ui===ui){if(motionSession.selected)root.querySelector('.v121-weather29-source').textContent='הדמיה חזותית בלבד — התחזית, הטמפרטורה ונתוני הטיול אינם משתנים.';motionSession.refresh();}
    else if(root.classList.contains('open'))startMotion(ui);
    var focusTarget=matchingDay||matchingForecastHour(hours,previousFocus?.hour)||root.querySelector('[data-weather-close]');
    restoreForecastFocus(root,previousFocus,focusTarget);
  }
  function renderError(ui, retry) {
    var root=ui.backdrop,previousFocus=captureForecastFocus(root);
    stopMotion(ui);
    ui.selectForecastDate=null;
    ui.button.removeAttribute('aria-description');
    ui.button.querySelector('[data-v121-weather-days]')?.replaceChildren();
    root.querySelector('[data-v121-weather29-hourly-toggle]').firstChild.textContent='תחזית לפי שעות ופרטים';
    root.querySelector('[data-v121-weather29-temperature]').textContent='--°';
    root.querySelector('[data-v121-weather29-icon]').replaceChildren();
    root.querySelector('[data-v121-weather29-summary]').textContent='התחזית לא נטענה';
    ui.updated.textContent='אין נתוני מזג אוויר זמינים כעת';
    root.querySelector('[data-v121-weather29-days]').replaceChildren();
    root.querySelector('[data-v121-weather29-hours]').replaceChildren();
    root.querySelector('[data-v121-weather29-metrics]').replaceChildren();
    var note=root.querySelector('.v121-weather29-source');
    root.querySelector('[data-w29-forecast-controls]').hidden=true;
    note.textContent='בדקו את החיבור ונסו שוב.';
    var button=node('button','v121-weather29-retry','נסה שוב'); button.type='button';
    button.addEventListener('click',retry); note.append(button);
    restoreForecastFocus(root,previousFocus,button);
  }
  function mountHeader(ui,slot) {
    var ownedRoot = ui.backdrop, admitted = identityKey();
    var mount = window.TravelMateAppShell?.mountTripHeader;
    if (!mount) return function () {};
    var release = mount(slot);
    var visibleDialog = null, retired = false, previousInert = ownedRoot.inert;
    function currentHeader() {
      return !retired && slot.isConnected && ownedRoot.classList.contains('open') && identityKey() === admitted;
    }
    function syncDialog() {
      if (!currentHeader()) return;
      var next = document.querySelector('body > :is(.trip-notification-panel,[data-security-dialog],.pf40,#travelmate-ai-panel):not([hidden]):not([inert])');
      ownedRoot.inert = previousInert || Boolean(next);
      if (visibleDialog && !next && !ownedRoot.contains(document.activeElement)) {
        var selector = visibleDialog.matches('.trip-notification-panel') ? '.trip-notification-mobile' : '[data-trip-profile-avatar]';
        var opener = visibleDialog.id === 'travelmate-ai-panel' ? ownedRoot.querySelector('.ai-orb') : slot.querySelector(selector);
        if (opener && !opener.hidden) opener.focus({preventScroll:true});
      }
      visibleDialog = next;
    }
    function restoreHeader() {
      if (currentHeader() && !slot.querySelector('[data-trip-profile-avatar]')) { release(); release=mount(slot); }
    }
    window.addEventListener('travelmate:mate-dock-returned',restoreHeader);
    var observer = new MutationObserver(syncDialog);
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
    syncDialog();
    return function () {
      if (retired) return;
      retired = true; observer.disconnect(); window.removeEventListener('travelmate:mate-dock-returned',restoreHeader); ownedRoot.inert = previousInert; release();
    };
  }
  function open(ui) {
    var dock = document.querySelector('[data-v121-dock]');
    if(dock && dock.parentNode !== ui.backdrop.querySelector('.v121-weather29-page')) {
      if (leasedDock) close(ui);
      dockParent=dock.parentNode; dockNext=dock.nextSibling;
      leasedDock=dock;
      ui.backdrop.querySelector('.v121-weather29-page').append(dock);
    }
    var hero=document.querySelector('#overview');
    if(hero) ui.backdrop.style.setProperty('--tm-v121-weather-hero',getComputedStyle(hero).getPropertyValue('--tm-destination-image') || 'none');
    if (headerRelease) headerRelease();
    var slot=ui.backdrop.querySelector('[data-w29-trip-tools]');
    headerRelease=slot ? mountHeader(ui,slot) : null;
    startMotion(ui);
  }
  function close(ui) {
    // Cleanup precedes Dock return, even if its parent rejects insertion.
    stopMotion(ui);
    if (headerRelease) { var release=headerRelease; headerRelease=null; release(); }
    var dock=leasedDock || ui.backdrop.querySelector('[data-v121-dock]');
    if(dock && dockParent) dockParent.insertBefore(dock,dockNext && dockNext.parentNode===dockParent?dockNext:null);
    dockParent=null; dockNext=null; leasedDock=null;
  }
  window.TravelMateWeather29=Object.freeze({decorate:decorate,render:render,renderError:renderError,setProvenance:setProvenance,open:open,close:close});
})();
